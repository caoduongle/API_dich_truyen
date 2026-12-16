import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChapterReviewEntry, StoryProject } from '../types';
import { getChapterFromDB } from '../services/db';
import { localQuotaTracker } from '../services/localQuotaTracker';
import { getStoredCustomLimits } from '../utils/customLimitsStorage';
import { getStoredAIProviderConfig, hasActiveAICredentials } from '../utils/aiProviderStorage';
import { runAutoReviewAndRepairChapter } from '../services/translation/autoReviewRepair';
import {
  buildChapterReviewEntry,
  classifyChapterDefect,
  hydrateLegacyReviewQueueSync,
  removeReviewEntries,
  upsertReviewEntry,
} from '../services/translation/defectClassifier';
import { runDeterministicTranslationChecks } from '../services/translation/translationValidation';
import type { GeminiWaitStatusInfo } from '../services/gemini/types';
import type { LogEntry } from './useAutoTranslationQueue';

export type ActiveQueuePhase = 'idle' | 'translating' | 'reviewing';

export interface UseChapterReviewQueueProps {
  activeProject: StoryProject;
  onUpdateProject: (updated: StoryProject) => void;
  apiKeys: string[];
  selectedModel: string;
  enableAiQaCritique: boolean;
  autoReviewMaxRounds?: number;
  activeQueuePhaseRef: React.MutableRefObject<ActiveQueuePhase>;
  currentApiKeyIndexRef: React.MutableRefObject<number>;
  addLog: (message: string, type?: LogEntry['type']) => void;
}

export interface ReviewQueueProgress {
  current: number;
  total: number;
  currentChapterTitle: string;
}

export function useChapterReviewQueue({
  activeProject,
  onUpdateProject,
  apiKeys,
  selectedModel,
  enableAiQaCritique,
  autoReviewMaxRounds = 2,
  activeQueuePhaseRef,
  currentApiKeyIndexRef,
  addLog,
}: UseChapterReviewQueueProps) {
  const [isAutoReviewing, setIsAutoReviewing] = useState(false);
  const [reviewProgress, setReviewProgress] = useState<ReviewQueueProgress | null>(null);
  const [autoReviewError, setAutoReviewError] = useState<string | null>(null);

  const projectRef = useRef<StoryProject>(activeProject);
  const paramsRef = useRef({
    apiKeys,
    selectedModel,
    enableAiQaCritique,
    autoReviewMaxRounds,
  });
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    projectRef.current = activeProject;
  }, [activeProject]);

  useEffect(() => {
    paramsRef.current = {
      apiKeys,
      selectedModel,
      enableAiQaCritique,
      autoReviewMaxRounds,
    };
  }, [apiKeys, selectedModel, enableAiQaCritique, autoReviewMaxRounds]);

  const reviewEntries = useMemo<ChapterReviewEntry[]>(() => {
    if (activeProject.reviewQueue !== undefined) {
      return activeProject.reviewQueue;
    }
    return hydrateLegacyReviewQueueSync({
      chapters: activeProject.chapters || [],
      existingFailedIds: activeProject.translationQueueState?.failedIds || [],
    });
  }, [
    activeProject.reviewQueue,
    activeProject.chapters,
    activeProject.translationQueueState?.failedIds,
  ]);

  const severeEntries = useMemo(
    () => reviewEntries.filter((e) => e.severity === 'severe'),
    [reviewEntries]
  );

  const localEntries = useMemo(
    () => reviewEntries.filter((e) => e.severity === 'local'),
    [reviewEntries]
  );

  const handleStopAutoReview = useCallback(() => {
    abortControllerRef.current?.abort();
    addLog('Đã yêu cầu dừng quy trình tự động rà soát & sửa.', 'warn');
  }, [addLog]);

  const handleAutoReviewAndRepair = useCallback(
    async (targetChapterIds?: string[], overrideProjectSnapshot?: StoryProject) => {
      if (activeQueuePhaseRef.current === 'translating') {
        addLog('Đang chạy dịch hàng loạt, không thể chạy rà soát song song.', 'warn');
        return;
      }
      if (activeQueuePhaseRef.current === 'reviewing') {
        addLog('Tiến trình tự động rà soát & sửa đang chạy.', 'warn');
        return;
      }

      const cleanKeys = (paramsRef.current.apiKeys || []).filter(
        (k) => typeof k === 'string' && k.trim().length > 0
      );
      if (!hasActiveAICredentials(cleanKeys)) {
        const providerConfig = getStoredAIProviderConfig();
        const msg =
          providerConfig.providerMode === 'openai-compatible'
            ? 'Chưa cấu hình đủ thông tin OpenAI-compatible để tự động rà soát & sửa.'
            : 'Vui lòng thêm ít nhất một Gemini API Key để tự động rà soát & sửa.';
        setAutoReviewError(msg);
        addLog(`LỖI: ${msg}`, 'error');
        return;
      }

      let workingProject: StoryProject = overrideProjectSnapshot || projectRef.current;
      const baseQueue =
        workingProject.reviewQueue ??
        hydrateLegacyReviewQueueSync({
          chapters: workingProject.chapters || [],
          existingFailedIds: workingProject.translationQueueState?.failedIds || [],
        });

      const targetSet =
        Array.isArray(targetChapterIds) && targetChapterIds.length > 0
          ? new Set(targetChapterIds)
          : null;

      const targets = baseQueue.filter(
        (entry) =>
          entry.severity === 'local' &&
          (!targetSet
            ? entry.status === 'pending_auto_repair' || targetChapterIds === undefined
            : targetSet.has(entry.chapterId))
      );

      // Khi bấm "Tự động rà soát & sửa" không chỉ định ID cụ thể: xử lý toàn bộ chương local
      const effectiveTargets =
        targetSet === null
          ? baseQueue.filter((entry) => entry.severity === 'local')
          : targets;

      if (effectiveTargets.length === 0) {
        addLog('Không có chương lỗi cục bộ nào cần tự động rà soát & sửa.', 'info');
        return;
      }

      activeQueuePhaseRef.current = 'reviewing';
      setIsAutoReviewing(true);
      setAutoReviewError(null);
      const controller = new AbortController();
      abortControllerRef.current = controller;

      let workingReviewQueue = [...baseQueue];
      let resolvedCount = 0;
      let humanReviewCount = 0;
      let severeEscalatedCount = 0;
      let totalSegmentsFixed = 0;

      addLog(
        `BẮT ĐẦU TỰ ĐỘNG RÀ SOÁT & SỬA (${effectiveTargets.length} chương, tối đa ${paramsRef.current.autoReviewMaxRounds} vòng/chương)...`,
        'info'
      );

      try {
        for (let idx = 0; idx < effectiveTargets.length; idx++) {
          if (controller.signal.aborted) {
            addLog('Đã dừng tự động rà soát & sửa theo lệnh người dùng.', 'warn');
            break;
          }

          const entry = effectiveTargets[idx];
          setReviewProgress({
            current: idx + 1,
            total: effectiveTargets.length,
            currentChapterTitle: entry.chapterTitle,
          });

          const chapter = await getChapterFromDB(entry.chapterId);
          if (!chapter) {
            workingReviewQueue = removeReviewEntries(workingReviewQueue, [entry.chapterId]);
            workingProject = {
              ...workingProject,
              reviewQueue: workingReviewQueue,
            };
            projectRef.current = workingProject;
            onUpdateProject(workingProject);
            continue;
          }

          if (cleanKeys.length > 0) {
            const nextHealthy = localQuotaTracker.findNextAvailableKeyIndex(
              cleanKeys,
              currentApiKeyIndexRef.current,
              getStoredCustomLimits(),
              Date.now(),
              { model: paramsRef.current.selectedModel }
            );
            if (nextHealthy !== -1) {
              currentApiKeyIndexRef.current = nextHealthy;
            }
          }

          const outcome = await runAutoReviewAndRepairChapter({
            chapter,
            reviewEntry: entry,
            glossary: workingProject.glossary || [],
            genre: workingProject.genre,
            tone: workingProject.tone,
            description: workingProject.description,
            apiKeys: cleanKeys,
            model: paramsRef.current.selectedModel,
            startKeyIndex: currentApiKeyIndexRef.current,
            maxRounds: paramsRef.current.autoReviewMaxRounds,
            enableAiQaCritique: paramsRef.current.enableAiQaCritique,
            signal: controller.signal,
            onWaitStatus: (info: GeminiWaitStatusInfo) => {
              if (!info.silent) {
                const sec = Math.max(1, Math.ceil(info.waitMs / 1000));
                addLog(`[Rà soát: ${entry.chapterTitle}] Chờ hồi phục API (${sec}s)...`, 'warn');
              }
            },
            onLog: addLog,
          });

          if (cleanKeys.length > 0) {
            currentApiKeyIndexRef.current = (outcome.lastKeyIndex + 1) % cleanKeys.length;
          }
          totalSegmentsFixed += outcome.totalRepairedSegments;

          const latestProj = workingProject;
          let nextFailedIds = [...(latestProj.translationQueueState?.failedIds || [])];

          if (outcome.finalStatus === 'resolved') {
            resolvedCount++;
            workingReviewQueue = removeReviewEntries(workingReviewQueue, [entry.chapterId]);
            nextFailedIds = nextFailedIds.filter((id) => id !== entry.chapterId);
          } else if (outcome.finalStatus === 'severe_retranslate') {
            severeEscalatedCount++;
            workingReviewQueue = upsertReviewEntry(
              workingReviewQueue,
              outcome.updatedReviewEntry || null,
              entry.chapterId
            );
            if (!nextFailedIds.includes(entry.chapterId)) {
              nextFailedIds.push(entry.chapterId);
            }
          } else if (outcome.finalStatus === 'needs_human_review') {
            humanReviewCount++;
            workingReviewQueue = upsertReviewEntry(
              workingReviewQueue,
              outcome.updatedReviewEntry || null,
              entry.chapterId
            );
          } else if (
            outcome.finalStatus === 'aborted' ||
            outcome.finalStatus === 'quota_exhausted'
          ) {
            if (outcome.updatedReviewEntry) {
              workingReviewQueue = upsertReviewEntry(
                workingReviewQueue,
                outcome.updatedReviewEntry,
                entry.chapterId
              );
            }
            const nextQueueState = latestProj.translationQueueState
              ? { ...latestProj.translationQueueState, failedIds: nextFailedIds }
              : undefined;
            const pausedProject: StoryProject = {
              ...latestProj,
              reviewQueue: workingReviewQueue,
              ...(nextQueueState ? { translationQueueState: nextQueueState } : {}),
            };
            workingProject = pausedProject;
            projectRef.current = pausedProject;
            onUpdateProject(pausedProject);

            if (outcome.finalStatus === 'quota_exhausted') {
              const reasonMsg =
                outcome.reason ||
                'Toàn bộ API Key đã hết hạn mức. Đã bảo toàn phần danh sách rà soát còn lại.';
              setAutoReviewError(reasonMsg);
              addLog(`[Dừng rà soát] ${reasonMsg}`, 'error');
            } else {
              addLog('Đã hủy tự động rà soát & sửa; giữ nguyên các chương chưa xử lý.', 'warn');
            }
            break;
          }

          const nextQueueState = latestProj.translationQueueState
            ? { ...latestProj.translationQueueState, failedIds: nextFailedIds }
            : nextFailedIds.length > 0
            ? {
                queueIds: nextFailedIds,
                currentIndex: nextFailedIds.length,
                mode: 'resume',
                failedIds: nextFailedIds,
              }
            : undefined;

          const updatedProjSnapshot: StoryProject = {
            ...latestProj,
            reviewQueue: workingReviewQueue,
            ...(nextQueueState ? { translationQueueState: nextQueueState } : {}),
          };
          workingProject = updatedProjSnapshot;
          projectRef.current = updatedProjSnapshot;
          onUpdateProject(updatedProjSnapshot);
        }

        addLog(
          `HOÀN TẤT RÀ SOÁT & SỬA: Sạch lỗi ${resolvedCount} chương (${totalSegmentsFixed} đoạn đã sửa)` +
            (humanReviewCount > 0 ? `, còn ${humanReviewCount} chương cần người xem` : '') +
            (severeEscalatedCount > 0 ? `, ${severeEscalatedCount} chương lỗi nghiêm trọng` : '') +
            '.',
          humanReviewCount > 0 || severeEscalatedCount > 0 ? 'warn' : 'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setAutoReviewError(msg);
        addLog(`Lỗi khi tự động rà soát & sửa: ${msg}`, 'error');
      } finally {
        abortControllerRef.current = null;
        activeQueuePhaseRef.current = 'idle';
        setIsAutoReviewing(false);
        setReviewProgress(null);
      }
    },
    [activeQueuePhaseRef, addLog, currentApiKeyIndexRef, onUpdateProject]
  );

  const handleRevalidateEntry = useCallback(
    async (chapterId: string) => {
      const chap = await getChapterFromDB(chapterId);
      const latestProj = projectRef.current;
      if (!chap) {
        onUpdateProject({
          ...latestProj,
          reviewQueue: removeReviewEntries(latestProj.reviewQueue, [chapterId]),
        });
        return;
      }

      const effectiveText = (chap.polishedTranslation || chap.rawTranslation || '').trim();
      const detIssues = runDeterministicTranslationChecks({
        sourceText: chap.sourceText,
        translatedText: effectiveText,
        glossary: latestProj.glossary || [],
        includeStructureParity: true,
        chapterTitle: chap.title,
      });
      const classification = classifyChapterDefect({
        sourceText: chap.sourceText,
        translatedText: effectiveText,
        qaIssues: detIssues,
        chapterStatus: chap.status,
        chapterTitle: chap.title,
      });
      const prevEntry = (latestProj.reviewQueue || []).find((e) => e.chapterId === chapterId);
      const nextEntry = buildChapterReviewEntry({
        chapterId,
        chapterTitle: chap.title,
        sourceText: chap.sourceText,
        translatedText: effectiveText,
        classification,
        previousEntry: prevEntry,
      });
      onUpdateProject({
        ...latestProj,
        reviewQueue: upsertReviewEntry(latestProj.reviewQueue, nextEntry, chapterId),
      });
    },
    [onUpdateProject]
  );

  const handleDismissCleanEntries = useCallback(async () => {
    const latestProj = projectRef.current;
    const currentQueue = latestProj.reviewQueue || [];
    let nextQueue = [...currentQueue];
    for (const entry of currentQueue) {
      const chap = await getChapterFromDB(entry.chapterId);
      if (!chap) {
        nextQueue = removeReviewEntries(nextQueue, [entry.chapterId]);
        continue;
      }
      const effectiveText = (chap.polishedTranslation || chap.rawTranslation || '').trim();
      const detIssues = runDeterministicTranslationChecks({
        sourceText: chap.sourceText,
        translatedText: effectiveText,
        glossary: latestProj.glossary || [],
        includeStructureParity: true,
        chapterTitle: chap.title,
      });
      const classification = classifyChapterDefect({
        sourceText: chap.sourceText,
        translatedText: effectiveText,
        qaIssues: detIssues,
        chapterStatus: chap.status,
        chapterTitle: chap.title,
      });
      if (classification.severity === 'clean') {
        nextQueue = removeReviewEntries(nextQueue, [entry.chapterId]);
      }
    }
    onUpdateProject({ ...latestProj, reviewQueue: nextQueue });
  }, [onUpdateProject]);

  return {
    reviewEntries,
    severeEntries,
    localEntries,
    isAutoReviewing,
    reviewProgress,
    autoReviewError,
    handleAutoReviewAndRepair,
    handleStopAutoReview,
    handleRevalidateEntry,
    handleDismissCleanEntries,
  };
}
