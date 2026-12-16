import React, { useState, useEffect, useRef, useCallback } from 'react';
import { StoryProject, Chapter, ChapterMetadata, ChapterReviewEntry, GlossaryItem, PendingGlossaryItem } from '../types';
import { getChapterFromDB } from '../services/db';
import { LogEntry } from './useAutoTranslationQueue';
import type { ActiveQueuePhase } from './useChapterReviewQueue';
import { triggerDownload } from '../utils/download';
import { useNotifications } from '../context/NotificationContext';
import { isHanEquivalent } from '../lib/sinoNormalize';
import {
  executeSingleChapterTranslation,
  SingleChapterResult,
} from '../services/chapterTranslationService';
import {
  classifyChapterDefect,
  removeReviewEntries,
  upsertReviewEntry,
} from '../services/translation/defectClassifier';
import {
  buildChapterContinuityContext,
  resolvePreviousChapterId,
} from '../services/translation/translationValidation';
import { getDynamicPacingInterval } from '../utils/modelRegistry';
import { localQuotaTracker } from '../services/localQuotaTracker';
import { getStoredCustomLimits } from '../utils/customLimitsStorage';
import { getStoredAIProviderConfig, hasActiveAICredentials } from '../utils/aiProviderStorage';
import { OPENAI_COMPATIBLE_PRESETS } from '../config/aiProviders';



export interface UseTranslationProcessProps {
  activeProject: StoryProject;
  onUpdateProject: (updated: StoryProject) => void;
  apiKeys: string[];
  selectedModel: string;
  polishCycles: number;
  autoTranslateMode: 'resume' | 'from_scratch' | 'repolish';
  additionalInstructions: string;
  isExtractionDuringTranslationEnabled: boolean;
  rangeEnabled: boolean;
  rangeStart: number;
  rangeEnd: number;
  
  // Shared ref and state updaters
  currentApiKeyIndexRef: React.MutableRefObject<number>;
  addLog: (message: string, type?: LogEntry['type']) => void;
  setAutoDiscoveredBatch: React.Dispatch<React.SetStateAction<GlossaryItem[]>>;
  setLogs: React.Dispatch<React.SetStateAction<LogEntry[]>>;

  // Add the retry configuration prop
  skipFailedChapters: boolean;

  // Concurrency
  concurrency: number;

  enableAiQaCritique: boolean;
  enableSegmentTranslation: boolean;
  enableAutoTargetedRepair?: boolean;
  autoReviewAfterBatch?: boolean;
  activeQueuePhaseRef?: React.MutableRefObject<ActiveQueuePhase>;
  onRunPostBatchAutoReview?: (
    targetChapterIds?: string[],
    latestProjectSnapshot?: StoryProject
  ) => Promise<void>;
}

export function useTranslationProcess({
  activeProject,
  onUpdateProject,
  apiKeys,
  selectedModel,
  polishCycles,
  autoTranslateMode,
  additionalInstructions,
  isExtractionDuringTranslationEnabled,
  rangeEnabled,
  rangeStart,
  rangeEnd,
  currentApiKeyIndexRef,
  addLog,
  setAutoDiscoveredBatch,
  setLogs,
  skipFailedChapters,
  concurrency,
  enableAiQaCritique,
  enableSegmentTranslation,
  enableAutoTargetedRepair = false,
  autoReviewAfterBatch = true,
  activeQueuePhaseRef,
  onRunPostBatchAutoReview,
}: UseTranslationProcessProps) {
  const { showToast } = useNotifications();
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [currentChapterIndex, setCurrentChapterIndex] = useState<number>(-1);
  const [chaptersQueue, setChaptersQueue] = useState<ChapterMetadata[]>([]);
  const [processedCount, setProcessedCount] = useState<number>(0);
  const [processStartTime, setProcessStartTime] = useState<number | null>(null);
  const [estTimeStr, setEstTimeStr] = useState<string>('Đang tính toán...');

  const projectRef = useRef<StoryProject>(activeProject);
  const isPauseRequestedRef = useRef<boolean>(false);
  const currentAbortControllerRef = useRef<AbortController | null>(null);
  const activeAbortControllersRef = useRef<Map<string, AbortController>>(new Map());

  const paramsRef = useRef({
    apiKeys,
    selectedModel,
    polishCycles,
    autoTranslateMode,
    additionalInstructions,
    isExtractionDuringTranslationEnabled,
    skipFailedChapters,
    enableAiQaCritique,
    enableSegmentTranslation,
    enableAutoTargetedRepair,
    autoReviewAfterBatch,
    onRunPostBatchAutoReview,
  });

  useEffect(() => {
    projectRef.current = activeProject;
  }, [activeProject]);

  useEffect(() => {
    if (activeProject.translationQueueState) {
      const { queueIds, currentIndex, failedIds } = activeProject.translationQueueState;
      const queueIdSet = new Set(queueIds);
      const reconstructedQueue = (activeProject.chapters || []).filter(c => queueIdSet.has(c.id));
      if (reconstructedQueue.length > 0) {
        setChaptersQueue(reconstructedQueue);
        setCurrentChapterIndex(currentIndex);
        setProcessedCount(currentIndex >= 0 ? currentIndex : 0);
        
        if (currentIndex >= reconstructedQueue.length) {
          if (failedIds && failedIds.length > 0) {
            addLog(`[Khôi phục] Phát hiện phiên dịch trước đã hoàn tất với ${failedIds.length} chương lỗi cần dịch lại.`, 'warn');
          }
        } else {
          addLog(`[Khôi phục] Phát hiện tiến trình dịch tự động chưa hoàn thành từ phiên trước (Chương ${Math.min(reconstructedQueue.length, currentIndex + 1)}/${reconstructedQueue.length}). Bạn có thể nhấn Tiếp tục để tiếp diễn.`, 'info');
        }
      }
    } else {
      setChaptersQueue([]);
      setCurrentChapterIndex(-1);
      setProcessedCount(0);
    }
  }, [activeProject.id]);

  useEffect(() => {
    paramsRef.current = {
      apiKeys,
      selectedModel,
      polishCycles,
      autoTranslateMode,
      additionalInstructions,
      isExtractionDuringTranslationEnabled,
      skipFailedChapters,
      enableAiQaCritique,
      enableSegmentTranslation,
      enableAutoTargetedRepair,
      autoReviewAfterBatch,
      onRunPostBatchAutoReview,
    };
  }, [apiKeys, selectedModel, polishCycles, autoTranslateMode, additionalInstructions, isExtractionDuringTranslationEnabled, skipFailedChapters, enableAiQaCritique, enableSegmentTranslation, enableAutoTargetedRepair, autoReviewAfterBatch, onRunPostBatchAutoReview]);

  const triggerExportDownload = useCallback(async () => {
    addLog("ĐANG TIẾN HÀNH XUẤT SAO LƯU DỰ ÁN DẠNG CẤU TRÚC (.JSON) VỀ MÁY...", "warn");
    try {
      const proj = projectRef.current;
      const fullChapters: Chapter[] = [];
      if (proj.chapters && Array.isArray(proj.chapters)) {
        for (const meta of proj.chapters) {
          const chap = await getChapterFromDB(meta.id);
          if (chap) {
            fullChapters.push(chap);
          }
        }
      }

      const projectWithFullChapters = {
        ...proj,
        chapters: fullChapters
      };

      const jsonString = JSON.stringify(projectWithFullChapters, null, 2);
      const blob = new Blob([jsonString], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const cleanTitle = proj.title.replace(/[\s\/:*?"<>|]+/g, '_');
      triggerDownload(url, `DAT_AUTO_${cleanTitle}_${dateStr}_backup.json`);
      URL.revokeObjectURL(url);
      addLog("TẢI XUỐNG FILE .JSON BACKUP THÀNH CÔNG!", "success");
    } catch (e: any) {
      addLog(`Lỗi khi cố gắng tự động lưu xuống tệp JSON: ${e.message}`, 'error');
    }
  }, [addLog]);

  const prepareQueue = useCallback(() => {
    const chaps = projectRef.current.chapters || [];
    if (chaps.length === 0) {
      addLog("Bộ truyện không có chương nào để dịch. Hãy nạp file truyện trước.", "warn");
      return [];
    }

    let scopedChaps = chaps;
    if (rangeEnabled) {
      const startIdx = Math.max(0, rangeStart - 1);
      const endIdx = Math.min(chaps.length, rangeEnd);
      scopedChaps = chaps.slice(startIdx, endIdx);
      addLog(`Phạm vi giới hạn: thứ tự ${rangeStart} → ${rangeEnd} (${scopedChaps.length} chương)`, 'info');
    }

    if (paramsRef.current.autoTranslateMode === 'resume') {
      const queue = scopedChaps.filter(c => c.status !== 'completed');
      addLog(`Chế độ 'Tiếp tục dịch' (Resume): Tìm thấy ${queue.length}/${scopedChaps.length} chương cần dịch.`, 'info');
      return queue;
    } else if (paramsRef.current.autoTranslateMode === 'repolish') {
      addLog(`Chế độ 'Chỉ chuốt lại' (Repolish): Nạp toàn bộ ${scopedChaps.length} chương để chuốt lại văn phong từ bản thô.`, 'info');
      return [...scopedChaps];
    } else {
      addLog(`Chế độ 'Dịch từ đầu': Nạp sẵn sàng toàn bộ ${scopedChaps.length} chương.`, 'info');
      return [...scopedChaps];
    }
  }, [rangeEnabled, rangeStart, rangeEnd, addLog]);

  // ── HÀM DỊCH 1 CHƯƠNG (Ủy quyền cho chapterTranslationService) ──
  const translateSingleChapter = useCallback(async (
    chapterMeta: ChapterMetadata,
    glossarySnapshot: GlossaryItem[],
    signal: AbortSignal,
    logPrefix: string,
    startKeyIndex: number,
    projState: { genre: string; tone: string; description: string }
  ): Promise<SingleChapterResult> => {
    let previousChapterContinuity;
    const prevChapterId = resolvePreviousChapterId(projectRef.current.chapters || [], chapterMeta.id);
    if (prevChapterId) {
      try {
        const prevChapter = await getChapterFromDB(prevChapterId);
        previousChapterContinuity = buildChapterContinuityContext(prevChapter);
      } catch {
        previousChapterContinuity = undefined;
      }
    }

    return executeSingleChapterTranslation({
      chapterMeta,
      glossarySnapshot,
      signal,
      logPrefix,
      startKeyIndex,
      projState,
      apiKeys: paramsRef.current.apiKeys,
      selectedModel: paramsRef.current.selectedModel,
      polishCycles: paramsRef.current.polishCycles,
      autoTranslateMode: paramsRef.current.autoTranslateMode,
      additionalInstructions: paramsRef.current.additionalInstructions,
      isExtractionDuringTranslationEnabled: paramsRef.current.isExtractionDuringTranslationEnabled,
      enableAiQaCritique: paramsRef.current.enableAiQaCritique,
      enableSegmentTranslation: paramsRef.current.enableSegmentTranslation,
      enableAutoTargetedRepair: paramsRef.current.enableAutoTargetedRepair,
      ...(previousChapterContinuity ? { previousChapterContinuity } : {}),
      addLog,
    });
  }, [addLog]);

  // ── VÒNG LẶP DỊCH CHÍNH (batch mode) ──
  const runTranslationLoop = useCallback(async (queue: ChapterMetadata[], startIndex: number, initialFailedIds?: string[]) => {
    if (activeQueuePhaseRef?.current === 'reviewing') {
      addLog('Đang chạy rà soát & sửa đoạn, vui lòng đợi hoàn tất trước khi dịch lô mới.', 'warn');
      return;
    }
    if (activeQueuePhaseRef) {
      activeQueuePhaseRef.current = 'translating';
    }
    setIsProcessing(true);
    isPauseRequestedRef.current = false;

    // Adaptive concurrency: bắt đầu từ giá trị người dùng chọn
    let effectiveConcurrency = concurrency;
    const hasExplicitInitialFailedIds = Array.isArray(initialFailedIds);
    let accumulatedFailedIds: string[] = hasExplicitInitialFailedIds
      ? [...initialFailedIds]
      : [...(projectRef.current?.translationQueueState?.failedIds || [])];
    let accumulatedReviewQueue: ChapterReviewEntry[] = [
      ...(projectRef.current?.reviewQueue || []),
    ];
    let latestUpdatedProject: StoryProject = projectRef.current;
    const newlyFlaggedLocalIdsSet = new Set<string>();

    let i = startIndex;
    try {
    while (i < queue.length) {
      if (isPauseRequestedRef.current) break;

      // ── Adaptive Dynamic Pacing giữa các đợt dịch ──
      if (i > startIndex) {
        let customRpm: number | undefined;
        try {
          const stored = localStorage.getItem('gemini_quota_custom_limits');
          if (stored) {
            const parsedLimits = JSON.parse(stored);
            const firstLimit = Object.values(parsedLimits)[0] as any;
            if (firstLimit?.maxRpm && typeof firstLimit.maxRpm === 'number') {
              customRpm = firstLimit.maxRpm;
            }
          }
        } catch {}

        const pacingDelay = getDynamicPacingInterval(customRpm, paramsRef.current.selectedModel);
        if (pacingDelay > 0) {
          await new Promise(r => setTimeout(r, pacingDelay));
        }
      }

      // ── Cắt batch ──
      const batchSize = Math.min(effectiveConcurrency, queue.length - i);
      const batch = queue.slice(i, i + batchSize);

      setCurrentChapterIndex(i);

      // ── Snapshot glossary cho lô này từ projectRef.current ──
      const currentProj = projectRef.current;
      const glossarySnapshot = [...currentProj.glossary];
      const projState = {
        genre: currentProj.genre,
        tone: currentProj.tone,
        description: currentProj.description
      };

      // ── Stagger API key cho từng chương trong lô ──
      const cleanKeys = (paramsRef.current.apiKeys || []).filter((k: any) => typeof k === 'string' && k.trim().length > 0);
      if (cleanKeys.length > 0) {
        const healthyIdx = localQuotaTracker.findNextAvailableKeyIndex(
          cleanKeys,
          currentApiKeyIndexRef.current,
          getStoredCustomLimits(),
          Date.now(),
          { model: paramsRef.current.selectedModel }
        );
        if (healthyIdx !== -1) {
          currentApiKeyIndexRef.current = healthyIdx;
        }
      }
      const baseKeyIndex = currentApiKeyIndexRef.current;
      const keyCount = cleanKeys.length || 1;

      // ── Tạo AbortController cho từng chương ──
      const batchControllers = new Map<string, AbortController>();
      batch.forEach(chap => {
        const ctrl = new AbortController();
        batchControllers.set(chap.id, ctrl);
        activeAbortControllersRef.current.set(chap.id, ctrl);
      });

      if (batchSize > 1) {
        addLog(`══════════════════════════════════════════════════`, 'info');
        addLog(`Bắt đầu lô ${Math.floor(i / effectiveConcurrency) + 1}: Chương ${i + 1}–${i + batchSize} / tổng ${queue.length} (song song ${batchSize} luồng, effectiveConcurrency=${effectiveConcurrency})`, 'info');
      }

      // ── Chạy batch ──
      type BatchResult = { result: SingleChapterResult } | { error: any; chapterId: string };
      let batchResults: BatchResult[];

      if (effectiveConcurrency <= 1) {
        // ═══ CHẾ ĐỘ TUẦN TỰ (concurrency=1) ═══
        const chapterMeta = batch[0];
        const controller = batchControllers.get(chapterMeta.id)!;
        currentAbortControllerRef.current = controller;

        const logPrefix = batchSize > 1 ? `[${chapterMeta.title}]` : '';
        addLog(`--------------------------------------------------`, 'info');
        addLog(`${logPrefix} Xử lý [${i + 1}/${queue.length}]: ${chapterMeta.title} | Key xoay vòng: #${baseKeyIndex + 1}`, 'info');

        try {
          const result = await translateSingleChapter(
            chapterMeta, glossarySnapshot, controller.signal, logPrefix, baseKeyIndex, projState
          );
          batchResults = [{ result }];
        } catch (err: any) {
          // AbortError → break toàn bộ loop
          if (err.name === 'AbortError' || (err instanceof DOMException && err.name === 'AbortError')) {
            addLog("Đã hủy yêu cầu đang xử lý theo lệnh dừng của người dùng", "warn");
            batchControllers.forEach((_, id) => activeAbortControllersRef.current.delete(id));
            currentAbortControllerRef.current = null;
            break;
          }
          batchResults = [{ error: err, chapterId: chapterMeta.id }];
        } finally {
          activeAbortControllersRef.current.delete(chapterMeta.id);
          if (currentAbortControllerRef.current === controller) {
            currentAbortControllerRef.current = null;
          }
        }
      } else {
        // ═══ CHẾ ĐỘ SONG SONG (concurrency>1): Promise.allSettled ═══
        let batchAbortTriggered = false;
        const settled = await Promise.allSettled(
          batch.map((chap, batchIdx) => {
            const logPrefix = `[${chap.title}]`;
            const keyIdx = (baseKeyIndex + batchIdx) % keyCount;
            const ctrl = batchControllers.get(chap.id)!;

            addLog(`${logPrefix} Xử lý [${i + batchIdx + 1}/${queue.length}]: ${chap.title} | Key xoay vòng: #${keyIdx + 1}`, 'info');

            return translateSingleChapter(chap, glossarySnapshot, ctrl.signal, logPrefix, keyIdx, projState).catch((err) => {
              const errMsg: string = err?.message || String(err || '');
              const isExhausted =
                err?.code === 'ALL_KEYS_EXHAUSTED' ||
                errMsg.includes('ALL_KEYS_EXHAUSTED') ||
                errMsg.includes('Toàn bộ API Key đã hết hạn mức') ||
                errMsg.includes('Toàn bộ API Key đang tạm nghỉ') ||
                errMsg.includes('Toàn bộ API Key đang giãn cách');
              if (!batchAbortTriggered && (isExhausted || !paramsRef.current.skipFailedChapters)) {
                batchAbortTriggered = true;
                batchControllers.forEach((otherCtrl, otherId) => {
                  if (otherId !== chap.id && !otherCtrl.signal.aborted) {
                    otherCtrl.abort(err);
                  }
                });
              }
              throw err;
            });
          })
        );

        batchResults = settled.map((s, idx) => {
          const chap = batch[idx];
          activeAbortControllersRef.current.delete(chap.id);
          if (s.status === 'fulfilled') {
            return { result: s.value };
          } else {
            return { error: s.reason, chapterId: chap.id };
          }
        });
      }

      // ── XỬ LÝ KẾT QUẢ CẢ LÔ ──
      const batchNewGlossary: GlossaryItem[] = [];
      const batchNewPending: PendingGlossaryItem[] = [];
      const batchFailedIds: string[] = [];
      const batchCompletedChapterIds: string[] = [];
      const batchResolvedCleanIds: string[] = [];
      const batchReviewUpserts: ChapterReviewEntry[] = [];
      let batchSuccessCount = 0;
      let batchOverloadCount = 0;
      let allKeysExhausted = false;
      let hasDailyQuotaExhausted = false;
      let hasTransientRpmExhausted = false;
      let hasAbort = false;
      let lastSuccessKeyIndex = currentApiKeyIndexRef.current;

      const buildFallbackEntry = (
        chapterId: string,
        severity: 'severe' | 'local',
        summary: string,
        unresolvedCount: number,
        errorReason?: string
      ): ChapterReviewEntry => {
        const chapTitle = batch.find(b => b.id === chapterId)?.title || chapterId;
        const existingEntry = (projectRef.current?.reviewQueue || []).find(e => e.chapterId === chapterId);
        const nowIso = new Date().toISOString();
        return {
          chapterId,
          chapterTitle: chapTitle,
          severity,
          status: severity === 'severe' ? 'severe_retranslate' : 'pending_auto_repair',
          defectSummary: summary,
          defectCounts: [
            {
              type: severity === 'severe' ? 'execution_error' : 'other',
              count: Math.max(1, unresolvedCount),
              label: summary,
            },
          ],
          affectedParagraphIndices: [],
          unresolvedCriticalCount: Math.max(1, unresolvedCount),
          detectedAt: existingEntry?.detectedAt || nowIso,
          updatedAt: nowIso,
          contentFingerprint: existingEntry?.contentFingerprint || '',
          autoRepairAttempts: existingEntry?.autoRepairAttempts || 0,
          ...(errorReason ? { lastFailureReason: errorReason } : {}),
        };
      };

      for (const br of batchResults) {
        if ('result' in br) {
          const r = br.result;
          if (r.success) {
            batchSuccessCount++;
            lastSuccessKeyIndex = r.lastKeyIndex;

            // Gộp glossary mới (dedup với cả glossary snapshot + items đã gộp từ chương trước trong lô)
            const mergedSoFar = [...glossarySnapshot, ...batchNewGlossary];
            for (const item of r.newGlossaryItems) {
              const dupCn = mergedSoFar.find(g => isHanEquivalent(g.chinese, item.chinese));
              const dupVi = mergedSoFar.find(g => g.vietnamese.trim().toLowerCase() === item.vietnamese.trim().toLowerCase());
              if (!dupCn && !dupVi) {
                batchNewGlossary.push(item);
                mergedSoFar.push(item);
              }
            }
            batchNewPending.push(...r.newPendingItems);
            batchCompletedChapterIds.push(r.chapterId);

            const hasRemainingDefect =
              (r.unresolvedCriticalCount ?? 0) > 0 || Boolean(r.hasPartialFallback);
            const resolvedSeverity =
              r.defectSeverity ||
              (hasRemainingDefect
                ? r.updatedChapter
                  ? classifyChapterDefect({
                      sourceText: r.updatedChapter.sourceText,
                      translatedText: r.updatedChapter.polishedTranslation || r.updatedChapter.rawTranslation,
                      qaIssues: r.updatedChapter.qaIssues,
                      isPartialFallback: Boolean(r.hasPartialFallback),
                      chapterStatus: r.updatedChapter.status,
                    }).severity
                  : 'local'
                : 'clean');

            if (resolvedSeverity === 'severe') {
              batchFailedIds.push(r.chapterId);
              const chapTitle = batch.find(b => b.id === r.chapterId)?.title || r.chapterId;
              const reasonText =
                r.reviewEntry?.defectSummary ||
                r.unresolvedIssueSummary ||
                'bản dịch hỏng nghiêm trọng cần dịch lại toàn chương';
              batchReviewUpserts.push(
                r.reviewEntry ||
                  buildFallbackEntry(r.chapterId, 'severe', reasonText, r.unresolvedCriticalCount ?? 1, reasonText)
              );
              addLog(`[Lỗi nghiêm trọng - Cần dịch lại] Chương "${chapTitle}": ${reasonText}.`, 'error');
            } else if (resolvedSeverity === 'local') {
              const chapTitle = batch.find(b => b.id === r.chapterId)?.title || r.chapterId;
              const reasonText =
                r.reviewEntry?.defectSummary ||
                r.unresolvedIssueSummary ||
                (r.hasPartialFallback ? 'còn đoạn dùng phiên âm dự phòng' : `${r.unresolvedCriticalCount} lỗi cục bộ`);
              batchReviewUpserts.push(
                r.reviewEntry ||
                  buildFallbackEntry(r.chapterId, 'local', reasonText, r.unresolvedCriticalCount ?? 1)
              );
              newlyFlaggedLocalIdsSet.add(r.chapterId);
              addLog(`[Cần rà soát - Sửa đoạn] Chương "${chapTitle}" còn lỗi cục bộ (${reasonText}).`, 'warn');
            } else {
              newlyFlaggedLocalIdsSet.delete(r.chapterId);
              batchResolvedCleanIds.push(r.chapterId);
            }
          } else {
            batchFailedIds.push(r.chapterId);
            batchReviewUpserts.push(
              r.reviewEntry ||
                buildFallbackEntry(r.chapterId, 'severe', 'Không thể hoàn tất dịch chương', 1, 'Dịch chương thất bại')
            );
          }
        } else {
          // Error case
          const err = br.error;
          const errMsg: string = err?.message || String(err);
          const chapterId = br.chapterId;
          const chapTitle = batch.find(b => b.id === chapterId)?.title || chapterId;

          if (err?.name === 'AbortError' || (err instanceof DOMException && err?.name === 'AbortError')) {
            hasAbort = true;
            continue;
          }

          const isAllKeysExhausted =
            (err as any)?.code === 'ALL_KEYS_EXHAUSTED' ||
            errMsg.includes('Toàn bộ API Key đã hết hạn mức') ||
            errMsg.includes('Toàn bộ API Key đang tạm nghỉ') ||
            errMsg.includes('Toàn bộ API Key đang giãn cách') ||
            errMsg.includes('ALL_KEYS_EXHAUSTED');

          if (isAllKeysExhausted) {
            allKeysExhausted = true;
            const errCategory = (err as { category?: string })?.category;
            const isTransientRpmError =
              !errMsg.includes('hết hạn mức') &&
              (errCategory === 'RATE_LIMIT_RPM' ||
                (!errCategory &&
                  (errMsg.includes('tạm nghỉ do chạm hạn mức 429 RPM') ||
                    errMsg.includes('giãn cách chủ động'))));
            if (isTransientRpmError) {
              hasTransientRpmExhausted = true;
            } else {
              hasDailyQuotaExhausted = true;
            }
            batchFailedIds.push(chapterId);
            batchReviewUpserts.push(
              buildFallbackEntry(chapterId, 'severe', 'Dừng do hết hạn mức / nghẽn API', 1, errMsg)
            );
            addLog(`Dừng tiến trình tại chương "${chapTitle}" do toàn bộ API Key không thể hồi phục trong khung chờ an toàn (${errMsg}).`, 'error');
            continue;
          }

          const isOverload = !!(err as any)?.isOverload;
          if (isOverload) {
            batchOverloadCount++;
            addLog(`⚡ Chương "${chapTitle}" lỗi tạm thời do model quá tải (có thể dịch lại ngay sẽ thành công).`, 'warn');
          } else {
            addLog(`Lỗi xử lý chương "${chapTitle}": ${errMsg}`, 'error');
          }

          if (paramsRef.current.skipFailedChapters) {
            addLog(`Bỏ qua chương "${chapTitle}" lỗi và tiếp tục...`, 'warn');
            batchFailedIds.push(chapterId);
            batchReviewUpserts.push(
              buildFallbackEntry(chapterId, 'severe', isOverload ? 'Model quá tải tạm thời' : 'Lỗi xử lý chương', 1, errMsg)
            );
          } else {
            // Không skip → dừng toàn bộ
            batchFailedIds.push(chapterId);
            batchReviewUpserts.push(
              buildFallbackEntry(chapterId, 'severe', 'Lỗi xử lý chương', 1, errMsg)
            );
            setIsProcessing(false);
            if (activeQueuePhaseRef) {
              activeQueuePhaseRef.current = 'idle';
            }
            return;
          }
        }
      }

      // ── Cập nhật key index: Tịnh tiến sang key kế tiếp để xoay vòng đều giữa các key ──
      if (cleanKeys.length > 0) {
        const nextCandidate = batchSuccessCount > 0
          ? (lastSuccessKeyIndex + 1) % cleanKeys.length
          : (baseKeyIndex + batchSize) % cleanKeys.length;
        const nextHealthy = localQuotaTracker.findNextAvailableKeyIndex(
          cleanKeys,
          nextCandidate,
          getStoredCustomLimits(),
          Date.now(),
          { model: paramsRef.current.selectedModel }
        );
        currentApiKeyIndexRef.current = nextHealthy !== -1 ? nextHealthy : nextCandidate;
      }

      // ── Merge delta vào fresh projectRef.current ──
      const freshProj = projectRef.current;
      const completedSet = new Set(batchCompletedChapterIds);
      const updatedChapters = freshProj.chapters.map(c =>
        completedSet.has(c.id) ? { ...c, status: 'completed' as const, updatedAt: new Date().toISOString() } : c
      );

      const mergedGlossary = [...freshProj.glossary];
      if (batchNewGlossary.length > 0) {
        addLog(`Trích xuất sỉ thành công ${batchNewGlossary.length} thuật ngữ mới sạch kèm nguồn gốc vào bộ quy tắc gối đầu.`, 'success');
        setAutoDiscoveredBatch((prev) => [...prev, ...batchNewGlossary]);
        for (const item of batchNewGlossary) {
          const exists = mergedGlossary.some(g => isHanEquivalent(g.chinese, item.chinese));
          if (!exists) mergedGlossary.push(item);
        }
      }

      const mergedPending = [...(freshProj.pendingGlossary || [])];
      if (batchNewPending.length > 0) {
        addLog(`Phát hiện và đẩy sỉ ${batchNewPending.length} từ trùng/xung đột vào hàng chờ kiểm duyệt.`, 'warn');
        mergedPending.push(...batchNewPending);
      }

      const resolvedCleanSet = new Set(batchResolvedCleanIds);
      const existingFailedIds: string[] = hasExplicitInitialFailedIds
        ? []
        : (freshProj.translationQueueState?.failedIds || []);
      const survivingFailedIds = Array.from(
        new Set([...existingFailedIds, ...accumulatedFailedIds])
      ).filter((id) => !resolvedCleanSet.has(id));
      const allFailedIds: string[] = Array.from(new Set([...survivingFailedIds, ...batchFailedIds]));
      accumulatedFailedIds = allFailedIds;
      const nextIndex = i + batchSize;
      const isQueueFinished = nextIndex >= queue.length;

      const nextQueueState = (isQueueFinished && allFailedIds.length === 0) ? undefined : {
        queueIds: queue.map(c => c.id),
        currentIndex: isQueueFinished ? queue.length : nextIndex,
        mode: paramsRef.current.autoTranslateMode,
        skipFailedChapters: paramsRef.current.skipFailedChapters,
        failedIds: allFailedIds
      };

      let nextReviewQueue = removeReviewEntries(accumulatedReviewQueue, resolvedCleanSet);
      for (const entry of batchReviewUpserts) {
        nextReviewQueue = upsertReviewEntry(nextReviewQueue, entry, entry.chapterId);
      }
      accumulatedReviewQueue = nextReviewQueue;

      const nextProjectSnapshot: StoryProject = {
        ...freshProj,
        chapters: updatedChapters,
        glossary: mergedGlossary,
        pendingGlossary: mergedPending,
        translationQueueState: nextQueueState,
        reviewQueue: nextReviewQueue,
      };
      latestUpdatedProject = nextProjectSnapshot;
      projectRef.current = nextProjectSnapshot;
      onUpdateProject(nextProjectSnapshot);

      setProcessedCount((prev) => prev + batchSize);

      // ── Adaptive concurrency (chỉ khi concurrency > 1) ──
      if (concurrency > 1) {
        if (batchOverloadCount >= 1) {
          effectiveConcurrency = Math.max(1, Math.floor(effectiveConcurrency / 2));
          addLog(`⚠️ Phát hiện model quá tải (${batchOverloadCount} chương lỗi trong lô), tự động giảm số chương dịch song song xuống ${effectiveConcurrency} để tăng khả năng thành công.`, 'warn');
        } else if (batchSuccessCount === batchSize && effectiveConcurrency < concurrency) {
          effectiveConcurrency = Math.min(concurrency, effectiveConcurrency + 1);
          addLog(`✅ Model ổn định, tăng song song lên ${effectiveConcurrency}/${concurrency}.`, 'info');
        }
      }

      // ── Dừng nếu all keys exhausted hoặc abort ──
      if (allKeysExhausted) {
        if (hasDailyQuotaExhausted || !hasTransientRpmExhausted) {
          addLog("⚠️ TẤT CẢ API KEY ĐÃ CẠN KIỆT HẠN MỨC QUOTA! Tiến trình dừng an toàn để tránh lỗi dây chuyền.", 'error');
          triggerExportDownload();
        } else {
          addLog(
            "⏸️ ĐÃ TẠM DỪNG DO NGHẼN TỐC ĐỘ (429 RPM) KÉO DÀI QUÁ NGƯỠNG CHỜ AN TOÀN. Tiến độ đã được lưu — bạn có thể bấm Tiếp tục sau vài chục giây.",
            'warn'
          );
        }
        break;
      }
      if (hasAbort) {
        addLog("Đã hủy yêu cầu đang xử lý theo lệnh dừng của người dùng", "warn");
        break;
      }

      i += batchSize;
    }

    setIsProcessing(false);
    if (activeQueuePhaseRef && activeQueuePhaseRef.current === 'translating') {
      activeQueuePhaseRef.current = 'idle';
    }

    if (isPauseRequestedRef.current) {
      isPauseRequestedRef.current = false;
      addLog("Đã tạm dừng tiến trình dịch tự động an toàn.", "warn");
    } else if (i >= queue.length) {
      const localCount = accumulatedReviewQueue.filter(e => e.severity === 'local').length;
      if (accumulatedFailedIds.length > 0) {
        addLog(`TẤT CẢ CHƯƠNG TRONG HÀNG ĐỢI ĐÃ ĐƯỢC XỬ LÝ (Có ${accumulatedFailedIds.length} chương lỗi nghiêm trọng cần dịch lại).`, "warn");
      } else if (localCount > 0) {
        addLog(`TẤT CẢ CHƯƠNG TRONG HÀNG ĐỢI ĐÃ ĐƯỢC XỬ LÝ (Có ${localCount} chương cần rà soát/sửa đoạn).`, "warn");
      } else {
        addLog("TẤT CẢ CHƯƠNG TRONG HÀNG ĐỢI ĐÃ ĐƯỢC BIÊN DỊCH THÀNH CÔNG!", "success");
      }
      setCurrentChapterIndex(-1);

      const postBatchLocalIds = Array.from(newlyFlaggedLocalIdsSet);
      if (
        paramsRef.current.autoReviewAfterBatch &&
        postBatchLocalIds.length > 0 &&
        paramsRef.current.onRunPostBatchAutoReview
      ) {
        await paramsRef.current.onRunPostBatchAutoReview(postBatchLocalIds, latestUpdatedProject);
      }

      triggerExportDownload();
    }
    } finally {
      setIsProcessing(false);
      if (activeQueuePhaseRef && activeQueuePhaseRef.current === 'translating') {
        activeQueuePhaseRef.current = 'idle';
      }
    }
  }, [activeQueuePhaseRef, currentApiKeyIndexRef, onUpdateProject, triggerExportDownload, addLog, setAutoDiscoveredBatch, translateSingleChapter, concurrency]);

  const handleToggleProcessing = useCallback(async () => {
    if (!isProcessing && activeQueuePhaseRef?.current === 'reviewing') {
      const msg = "Đang chạy tự động rà soát & sửa đoạn. Vui lòng dừng hoặc đợi rà soát hoàn tất trước khi dịch mới.";
      showToast({ message: msg, type: 'warning' });
      addLog(msg, "warn");
      return;
    }
    if (isProcessing) {
      isPauseRequestedRef.current = true;
      addLog("Đang yêu cầu tạm dừng tiến trình dịch... Vui lòng chờ kết thúc chương hiện tại.", "warn");
      return;
    }

    const providerConfig = getStoredAIProviderConfig();
    const isOpenAIMode = providerConfig.providerMode === 'openai-compatible';
    const cleanKeys = (apiKeys || []).filter((k) => typeof k === 'string' && k.trim().length > 0);
    if (!hasActiveAICredentials(cleanKeys)) {
      const msg = isOpenAIMode
        ? "Vui lòng kiểm tra Base URL / API Key OpenAI-compatible trong Cấu hình AI để bắt đầu dịch!"
        : "Vui lòng thêm ít nhất một Gemini API Key cá nhân trong Cấu hình AI để bắt đầu dịch!";
      showToast({ message: msg, type: 'error' });
      addLog(`LỖI: ${msg}`, "error");
      return;
    }

    if (!isOpenAIMode && cleanKeys.length > 0) {
      const nextHealthy = localQuotaTracker.findNextAvailableKeyIndex(
        cleanKeys,
        currentApiKeyIndexRef.current,
        getStoredCustomLimits(),
        Date.now(),
        { model: selectedModel }
      );
      if (nextHealthy !== -1) {
        currentApiKeyIndexRef.current = nextHealthy;
      }
    }

    let queue = chaptersQueue;
    let startIdx = currentChapterIndex;
    const isResetRun = queue.length === 0 || processedCount >= queue.length;
    if (isResetRun) {
      const prepared = prepareQueue();
      if (prepared.length === 0) {
        showToast({ message: "Không tìm thấy chương truyện nào trong hàng đợi cần dịch thuật!", type: 'warning' });
        return;
      }
      queue = prepared;
      setChaptersQueue(prepared);
      startIdx = 0;
      setCurrentChapterIndex(0);
      setProcessedCount(0);
      setAutoDiscoveredBatch([]);
      setLogs([]);
      setProcessStartTime(Date.now());
      onUpdateProject({
        ...projectRef.current,
        translationQueueState: {
          queueIds: prepared.map(c => c.id),
          currentIndex: 0,
          mode: paramsRef.current.autoTranslateMode,
          skipFailedChapters: paramsRef.current.skipFailedChapters,
          failedIds: []
        }
      });
    } else {
      if (startIdx < 0) startIdx = 0;
      if (!processStartTime) setProcessStartTime(Date.now());
    }

    const modelBanner = isOpenAIMode
      ? `OpenAI-compatible (${OPENAI_COMPATIBLE_PRESETS[providerConfig.presetId]?.label || providerConfig.presetId}): '${providerConfig.model}'`
      : `'${selectedModel}'`;
    addLog(`BẮT ĐẦU TIẾN TRÌNH DỊCH TỰ ĐỘNG | Mô hình gốc: ${modelBanner}`, 'success');
    runTranslationLoop(queue, startIdx, isResetRun ? [] : undefined);
  }, [isProcessing, chaptersQueue, processedCount, currentChapterIndex, prepareQueue, setAutoDiscoveredBatch, setLogs, processStartTime, selectedModel, addLog, runTranslationLoop, onUpdateProject]);

  const handleStopTranslation = useCallback(() => {
    isPauseRequestedRef.current = true;
    setIsProcessing(false);
    addLog("ĐÃ YÊU CẦU: Dừng tiến trình dịch tự động ngay lập tức!", "warn");

    // Abort ongoing translation requests immediately
    currentAbortControllerRef.current?.abort();
    activeAbortControllersRef.current.forEach((ctrl) => ctrl.abort());
    activeAbortControllersRef.current.clear();

    addLog("Hệ thống lưu trữ dữ liệu vào IndexedDB...", 'info');
    triggerExportDownload();
  }, [triggerExportDownload, addLog]);

  const handleResetQueue = useCallback(() => {
    if (activeQueuePhaseRef?.current === 'reviewing') {
      addLog("Đang chạy rà soát & sửa đoạn, vui lòng dừng rà soát trước khi đặt lại hàng đợi.", "warn");
      return;
    }
    if (activeQueuePhaseRef && activeQueuePhaseRef.current === 'translating') {
      activeQueuePhaseRef.current = 'idle';
    }
    setIsProcessing(false);
    isPauseRequestedRef.current = false;
    setCurrentChapterIndex(-1);
    setChaptersQueue([]);
    setProcessedCount(0);
    setAutoDiscoveredBatch([]);
    setLogs([]);
    currentApiKeyIndexRef.current = 0;

    const updated = {
      ...projectRef.current,
      translationQueueState: undefined
    };
    onUpdateProject(updated);

    addLog("Đã reset trạng thái dịch tự động và cấu hình luân chuyển key.", "info");
  }, [onUpdateProject, setAutoDiscoveredBatch, setLogs, currentApiKeyIndexRef, addLog]);

  // Dự toán thời gian còn lại
  const remainingChapters = Math.max(0, chaptersQueue.length - processedCount);
  useEffect(() => {
    if (!isProcessing) {
      setEstTimeStr(chaptersQueue.length > 0 && processedCount >= chaptersQueue.length ? 'Đã hoàn thành!' : '--');
      return;
    }
    if (processedCount === 0 || !processStartTime) {
      const secsNeeded = remainingChapters * 25;
      const mins = Math.floor(secsNeeded / 60);
      setEstTimeStr(mins > 0 ? `~${mins} phút ${secsNeeded % 60} giây` : `~${secsNeeded % 60} giây`);
      return;
    }

    const elapsedMs = Date.now() - processStartTime;
    const estSecsNeeded = Math.round(((elapsedMs / processedCount) * remainingChapters) / 1000);
    if (estSecsNeeded <= 0) {
      setEstTimeStr('Sắp xong...');
    } else {
      const mins = Math.floor(estSecsNeeded / 60);
      setEstTimeStr(mins > 0 ? `~${mins} phút ${estSecsNeeded % 60} giây` : `~${estSecsNeeded % 60} giây`);
    }
  }, [isProcessing, processedCount, remainingChapters, processStartTime, chaptersQueue.length]);

  const handleRetryFailedChapters = useCallback(() => {
    if (activeQueuePhaseRef?.current === 'reviewing') {
      addLog("Đang chạy rà soát & sửa đoạn, vui lòng đợi hoàn tất trước khi dịch lại chương nghiêm trọng.", "warn");
      return;
    }
    const queueFailedIds = projectRef.current.translationQueueState?.failedIds || [];
    const severeReviewIds = (projectRef.current.reviewQueue || [])
      .filter((e) => e.severity === 'severe')
      .map((e) => e.chapterId);
    const failedIds = Array.from(new Set([...queueFailedIds, ...severeReviewIds]));
    if (failedIds.length === 0) return;

    const chaps = projectRef.current.chapters || [];
    const failedChaps = chaps.filter(c => failedIds.includes(c.id));
    if (failedChaps.length === 0) {
      addLog("Không tìm thấy chương lỗi nào trong dự án.", "warn");
      return;
    }

    addLog(`Chuẩn bị dịch lại ${failedChaps.length} chương lỗi...`, 'info');
    
    // Tự động quét và chọn key khả dụng kế tiếp để tránh kẹt lại ở key vừa gây lỗi
    const cleanKeys = (paramsRef.current.apiKeys || []).filter((k: any) => typeof k === 'string' && k.trim().length > 0);
    if (cleanKeys.length > 0) {
      const nextCandidate = (currentApiKeyIndexRef.current + 1) % cleanKeys.length;
      const nextHealthy = localQuotaTracker.findNextAvailableKeyIndex(
        cleanKeys,
        nextCandidate,
        getStoredCustomLimits(),
        Date.now(),
        { model: selectedModel }
      );
      currentApiKeyIndexRef.current = nextHealthy !== -1 ? nextHealthy : 0;
    }

    setChaptersQueue(failedChaps);
    setCurrentChapterIndex(0);
    setProcessedCount(0);
    setProcessStartTime(Date.now());
    setAutoDiscoveredBatch([]);
    setLogs([]);

    onUpdateProject({
      ...projectRef.current,
      translationQueueState: {
        queueIds: failedChaps.map(c => c.id),
        currentIndex: 0,
        mode: paramsRef.current.autoTranslateMode,
        skipFailedChapters: paramsRef.current.skipFailedChapters,
        failedIds: [] // reset failedIds for the retry queue run
      }
    });

    addLog(`BẮT ĐẦU DỊCH LẠI CÁC CHƯƠNG LỖI | Mô hình: '${selectedModel}'`, 'success');
    runTranslationLoop(failedChaps, 0, []);
  }, [runTranslationLoop, onUpdateProject, selectedModel, addLog, setAutoDiscoveredBatch, setLogs, currentApiKeyIndexRef]);

  return {
    isProcessing,
    setIsProcessing,
    currentChapterIndex,
    setCurrentChapterIndex,
    chaptersQueue,
    setChaptersQueue,
    processedCount,
    setProcessedCount,
    estTimeStr,
    handleToggleProcessing,
    handleStopTranslation,
    handleResetQueue,
    handleRetryFailedChapters,
    triggerExportDownload,
    prepareQueue,
    runTranslationLoop,
    translateSingleChapter,
  };
}
