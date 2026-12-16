/**
 * Auto Review & Bounded Multi-Round Chapter Repair Service (Feature 178 / US4)
 * Tự động kiểm tra lại và sửa các đoạn lỗi theo số vòng giới hạn (mặc định tối đa 2 vòng),
 * bảo vệ nội dung người dùng đã sửa tay bằng contentFingerprint, dừng sớm khi sạch
 * hoặc không tiến triển và chuyển sang nhãn `needs_human_review`.
 */

import { Chapter, ChapterReviewEntry, GlossaryItem } from '../../types';
import { saveChapterToDB } from '../db';
import type { GeminiWaitStatusInfo } from '../gemini/types';
import {
  buildChapterReviewEntry,
  classifyChapterDefect,
  computeChapterContentFingerprint,
} from './defectClassifier';
import { qaCritiqueDirect } from './qaCritique';
import { repairChapterCriticalIssuesDirect } from './targetedRepair';
import {
  mergeAndDeduplicateQaIssues,
  runDeterministicTranslationChecks,
  splitNonEmptyParagraphs,
} from './translationValidation';
import {
  AutoReviewRoundResult,
  ChapterAutoReviewOutcome,
  DirectQaCritiqueIssue,
} from './types';

export interface RunAutoReviewChapterParams {
  chapter: Chapter;
  reviewEntry?: ChapterReviewEntry;
  glossary: GlossaryItem[];
  genre: string;
  tone: string;
  description?: string;
  apiKeys: string[];
  model: string;
  startKeyIndex?: number;
  maxRounds?: number;
  enableAiQaCritique: boolean;
  signal?: AbortSignal;
  onWaitStatus?: (info: GeminiWaitStatusInfo) => void;
  onLog?: (message: string, type?: 'info' | 'gemini' | 'success' | 'warn' | 'error') => void;
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name;
  return name === 'AbortError';
}

function isQuotaExhaustedError(err: unknown): boolean {
  if (!err) return false;
  const code = typeof err === 'object' ? (err as { code?: string }).code : undefined;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    code === 'ALL_KEYS_EXHAUSTED' ||
    msg.includes('ALL_KEYS_EXHAUSTED') ||
    msg.includes('Toàn bộ API Key đã hết hạn mức') ||
    msg.includes('Toàn bộ API Key đang tạm nghỉ') ||
    msg.includes('Toàn bộ API Key đang giãn cách')
  );
}

export async function runAutoReviewAndRepairChapter(
  params: RunAutoReviewChapterParams
): Promise<ChapterAutoReviewOutcome> {
  const {
    chapter,
    reviewEntry,
    glossary,
    genre,
    tone,
    description,
    apiKeys,
    model,
    startKeyIndex = 0,
    maxRounds = 2,
    enableAiQaCritique,
    signal,
    onWaitStatus,
    onLog,
  } = params;

  const safeMaxRounds = Math.max(1, Math.min(3, Math.floor(maxRounds || 2)));
  const usePolishedField = Boolean((chapter.polishedTranslation || '').trim());
  let currentText = usePolishedField ? chapter.polishedTranslation : chapter.rawTranslation || '';
  let currentKeyIndex = startKeyIndex;
  const logPrefix = `[Rà soát: ${chapter.title}]`;

  if (signal?.aborted) {
    return {
      chapterId: chapter.id,
      finalStatus: 'aborted',
      roundsExecuted: 0,
      totalRepairedSegments: 0,
      remainingCriticalCount: reviewEntry?.unresolvedCriticalCount ?? 0,
      updatedReviewEntry: reviewEntry || null,
      lastKeyIndex: currentKeyIndex,
    };
  }

  // 1. Bảo vệ sửa tay / sửa văn bản gốc qua contentFingerprint
  const liveFingerprint = computeChapterContentFingerprint(chapter.sourceText, currentText);
  const fingerprintChanged =
    Boolean(reviewEntry?.contentFingerprint) && reviewEntry!.contentFingerprint !== liveFingerprint;

  let workingIssues: DirectQaCritiqueIssue[] = [];
  const detInitial = runDeterministicTranslationChecks({
    sourceText: chapter.sourceText,
    translatedText: currentText,
    glossary,
    includeStructureParity: true,
    chapterTitle: chapter.title,
  });

  if (fingerprintChanged) {
    onLog?.(
      `${logPrefix} Phát hiện nội dung đã thay đổi thủ công, kiểm tra lại từ bản hiện tại...`,
      'info'
    );
    let aiIssuesOnNewContent: DirectQaCritiqueIssue[] = [];
    if (enableAiQaCritique && currentText.trim()) {
      try {
        const qaRes = await qaCritiqueDirect({
          sourceText: chapter.sourceText,
          translatedText: currentText,
          genre,
          tone,
          description,
          glossary,
          apiKeys,
          model,
          startKeyIndex: currentKeyIndex,
          signal,
          onWaitStatus,
        });
        aiIssuesOnNewContent = Array.isArray(qaRes.issues) ? qaRes.issues : [];
        if (typeof qaRes.successKeyIndex === 'number') {
          currentKeyIndex = qaRes.successKeyIndex;
        }
      } catch (err) {
        if (isAbortError(err) || signal?.aborted) {
          return {
            chapterId: chapter.id,
            finalStatus: 'aborted',
            roundsExecuted: 0,
            totalRepairedSegments: 0,
            remainingCriticalCount: reviewEntry?.unresolvedCriticalCount ?? 0,
            updatedReviewEntry: reviewEntry || null,
            lastKeyIndex: currentKeyIndex,
          };
        }
        if (isQuotaExhaustedError(err)) {
          return {
            chapterId: chapter.id,
            finalStatus: 'quota_exhausted',
            roundsExecuted: 0,
            totalRepairedSegments: 0,
            remainingCriticalCount: reviewEntry?.unresolvedCriticalCount ?? 0,
            reason: err instanceof Error ? err.message : String(err),
            updatedReviewEntry: reviewEntry || null,
            lastKeyIndex: currentKeyIndex,
          };
        }
      }
    }
    workingIssues = mergeAndDeduplicateQaIssues({
      deterministicIssues: detInitial,
      aiIssues: aiIssuesOnNewContent,
      translatedText: currentText,
    });
  } else {
    const storedActiveAi = (chapter.qaIssues || []).filter(
      (iss) => iss && iss.source === 'ai_critique' && !iss.repaired
    );
    workingIssues = mergeAndDeduplicateQaIssues({
      deterministicIssues: detInitial,
      aiIssues: storedActiveAi,
      translatedText: currentText,
    });
  }

  const initialClassification = classifyChapterDefect({
    sourceText: chapter.sourceText,
    translatedText: currentText,
    qaIssues: workingIssues,
    chapterStatus: chapter.status,
    chapterTitle: chapter.title,
  });

  if (initialClassification.severity === 'clean') {
    const cleanedChapter: Chapter = {
      ...chapter,
      qaIssues: workingIssues,
      updatedAt: new Date().toISOString(),
    };
    await saveChapterToDB(cleanedChapter);
    onLog?.(`${logPrefix} Bản hiện tại đã sạch lỗi, tự động gỡ khỏi danh sách rà soát.`, 'success');
    return {
      chapterId: chapter.id,
      finalStatus: 'resolved',
      roundsExecuted: 0,
      totalRepairedSegments: 0,
      remainingCriticalCount: 0,
      updatedChapter: cleanedChapter,
      updatedReviewEntry: null,
      lastKeyIndex: currentKeyIndex,
    };
  }

  if (initialClassification.severity === 'severe') {
    const severeEntry = buildChapterReviewEntry({
      chapterId: chapter.id,
      chapterTitle: chapter.title,
      sourceText: chapter.sourceText,
      translatedText: currentText,
      classification: initialClassification,
      previousEntry: reviewEntry,
    });
    return {
      chapterId: chapter.id,
      finalStatus: 'severe_retranslate',
      roundsExecuted: 0,
      totalRepairedSegments: 0,
      remainingCriticalCount: initialClassification.localIssues.length,
      reason: initialClassification.defectSummary,
      updatedReviewEntry: severeEntry,
      lastKeyIndex: currentKeyIndex,
    };
  }

  // 2. Vòng lặp tự động rà soát & sửa giới hạn (mặc định tối đa 2 vòng)
  let currentChapter: Chapter = chapter;
  let roundsExecuted = 0;
  let totalRepairedSegments = 0;
  let prevCriticalCount = initialClassification.localIssues.length;
  let lastReason = initialClassification.defectSummary;

  for (let round = 1; round <= safeMaxRounds; round++) {
    if (signal?.aborted) {
      const partialEntry = buildChapterReviewEntry({
        chapterId: chapter.id,
        chapterTitle: chapter.title,
        sourceText: chapter.sourceText,
        translatedText: currentText,
        classification: classifyChapterDefect({
          sourceText: chapter.sourceText,
          translatedText: currentText,
          qaIssues: workingIssues,
          chapterTitle: chapter.title,
        }),
        previousEntry: reviewEntry,
        autoRepairAttempts: (reviewEntry?.autoRepairAttempts || 0) + roundsExecuted,
      });
      return {
        chapterId: chapter.id,
        finalStatus: 'aborted',
        roundsExecuted,
        totalRepairedSegments,
        remainingCriticalCount: prevCriticalCount,
        updatedChapter: currentChapter,
        updatedReviewEntry: partialEntry,
        lastKeyIndex: currentKeyIndex,
      };
    }

    onLog?.(
      `${logPrefix} Vòng ${round}/${safeMaxRounds}: kiểm tra & sửa ${prevCriticalCount} lỗi cục bộ...`,
      'info'
    );

    try {
      const repairRes = await repairChapterCriticalIssuesDirect({
        sourceText: chapter.sourceText,
        translatedText: currentText,
        issues: workingIssues,
        glossary,
        genre,
        tone,
        description,
        apiKeys,
        model,
        startKeyIndex: currentKeyIndex,
        signal,
        chapterTitle: chapter.title,
        onWaitStatus,
      });

      roundsExecuted = round;
      if (typeof repairRes.successKeyIndex === 'number') {
        currentKeyIndex = repairRes.successKeyIndex;
      }

      const repairedThisRound =
        repairRes.repairedParagraphIndices.length +
        (repairRes.recoveredOmissionCount ?? 0) +
        (repairRes.removedAdditionCount ?? 0) +
        (repairRes.repairedTitleCount ?? 0);

      const candidateText = repairRes.repairedTranslatedText;
      const postDetIssues = runDeterministicTranslationChecks({
        sourceText: chapter.sourceText,
        translatedText: candidateText,
        glossary,
        includeStructureParity: true,
        chapterTitle: chapter.title,
      });
      const survivingAiIssues = repairRes.updatedIssues.filter(
        (iss) => iss && iss.source === 'ai_critique' && !iss.repaired
      );
      const nextIssues = mergeAndDeduplicateQaIssues({
        deterministicIssues: postDetIssues,
        aiIssues: survivingAiIssues,
        translatedText: candidateText,
      });
      const postClassification = classifyChapterDefect({
        sourceText: chapter.sourceText,
        translatedText: candidateText,
        qaIssues: nextIssues,
        chapterTitle: chapter.title,
      });

      // Không bao giờ chấp nhận bản sửa làm hỏng nặng thành severe
      if (postClassification.severity === 'severe') {
        lastReason = 'Bản sửa làm suy giảm cấu trúc chương, đã giữ nguyên bản trước sửa.';
        onLog?.(`${logPrefix} ${lastReason}`, 'warn');
        break;
      }

      const nextCriticalCount = postClassification.localIssues.length;
      const progressed = repairedThisRound > 0 || nextCriticalCount < prevCriticalCount;

      const roundSummary: AutoReviewRoundResult = {
        round,
        repairedParagraphIndices: repairRes.repairedParagraphIndices,
        rejectedParagraphIndices: repairRes.rejectedParagraphIndices,
        recoveredOmissionCount: repairRes.recoveredOmissionCount ?? 0,
        removedAdditionCount: repairRes.removedAdditionCount ?? 0,
        remainingCriticalCount: nextCriticalCount,
        progressed,
        rejectionReasons: repairRes.rejectionReasons,
      };

      if (roundSummary.progressed) {
        currentText = candidateText;
        workingIssues = nextIssues;
        totalRepairedSegments += repairedThisRound;

        const nextLines = splitNonEmptyParagraphs(currentText);
        currentChapter = {
          ...currentChapter,
          ...(usePolishedField
            ? { polishedTranslation: currentText }
            : { rawTranslation: currentText }),
          translatedLines: nextLines,
          qaIssues: workingIssues,
          updatedAt: new Date().toISOString(),
        };
        await saveChapterToDB(currentChapter);
      }

      if (postClassification.severity === 'clean' || nextCriticalCount === 0) {
        onLog?.(
          `${logPrefix} Đã sửa sạch lỗi sau vòng ${round} (${totalRepairedSegments} đoạn đã sửa).`,
          'success'
        );
        return {
          chapterId: chapter.id,
          finalStatus: 'resolved',
          roundsExecuted,
          totalRepairedSegments,
          remainingCriticalCount: 0,
          updatedChapter: currentChapter,
          updatedReviewEntry: null,
          lastKeyIndex: currentKeyIndex,
        };
      }

      const rejectionDetail = repairRes.rejectionReasons
        ? Object.values(repairRes.rejectionReasons)[0]
        : undefined;
      lastReason = rejectionDetail
        ? `${postClassification.defectSummary} (${rejectionDetail})`
        : postClassification.defectSummary;

      if (!roundSummary.progressed) {
        onLog?.(
          `${logPrefix} Dừng sớm tại vòng ${round} do không giảm thêm lỗi (${lastReason}).`,
          'warn'
        );
        break;
      }

      prevCriticalCount = nextCriticalCount;
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) {
        const abortEntry = buildChapterReviewEntry({
          chapterId: chapter.id,
          chapterTitle: chapter.title,
          sourceText: chapter.sourceText,
          translatedText: currentText,
          classification: classifyChapterDefect({
            sourceText: chapter.sourceText,
            translatedText: currentText,
            qaIssues: workingIssues,
            chapterTitle: chapter.title,
          }),
          previousEntry: reviewEntry,
          autoRepairAttempts: (reviewEntry?.autoRepairAttempts || 0) + roundsExecuted,
        });
        return {
          chapterId: chapter.id,
          finalStatus: 'aborted',
          roundsExecuted,
          totalRepairedSegments,
          remainingCriticalCount: prevCriticalCount,
          updatedChapter: currentChapter,
          updatedReviewEntry: abortEntry,
          lastKeyIndex: currentKeyIndex,
        };
      }
      if (isQuotaExhaustedError(err)) {
        const quotaMsg = err instanceof Error ? err.message : String(err);
        const quotaEntry = buildChapterReviewEntry({
          chapterId: chapter.id,
          chapterTitle: chapter.title,
          sourceText: chapter.sourceText,
          translatedText: currentText,
          classification: classifyChapterDefect({
            sourceText: chapter.sourceText,
            translatedText: currentText,
            qaIssues: workingIssues,
            chapterTitle: chapter.title,
          }),
          previousEntry: reviewEntry,
          autoRepairAttempts: (reviewEntry?.autoRepairAttempts || 0) + roundsExecuted,
          lastFailureReason: quotaMsg,
        });
        return {
          chapterId: chapter.id,
          finalStatus: 'quota_exhausted',
          roundsExecuted,
          totalRepairedSegments,
          remainingCriticalCount: prevCriticalCount,
          reason: quotaMsg,
          updatedChapter: currentChapter,
          updatedReviewEntry: quotaEntry,
          lastKeyIndex: currentKeyIndex,
        };
      }
      lastReason = err instanceof Error ? err.message : String(err);
      onLog?.(`${logPrefix} Lỗi vòng ${round}: ${lastReason}`, 'warn');
      break;
    }
  }

  const finalClassification = classifyChapterDefect({
    sourceText: chapter.sourceText,
    translatedText: currentText,
    qaIssues: workingIssues,
    chapterTitle: chapter.title,
  });
  const humanReviewEntry = buildChapterReviewEntry({
    chapterId: chapter.id,
    chapterTitle: chapter.title,
    sourceText: chapter.sourceText,
    translatedText: currentText,
    classification: finalClassification,
    previousEntry: reviewEntry,
    statusOverride: 'needs_human_review',
    lastFailureReason: lastReason,
    autoRepairAttempts: (reviewEntry?.autoRepairAttempts || 0) + roundsExecuted,
  });

  onLog?.(
    `${logPrefix} Chuyển trạng thái "Cần người xem" (${lastReason}).`,
    'warn'
  );

  return {
    chapterId: chapter.id,
    finalStatus: 'needs_human_review',
    roundsExecuted,
    totalRepairedSegments,
    remainingCriticalCount: finalClassification.localIssues.length,
    reason: lastReason,
    updatedChapter: currentChapter,
    updatedReviewEntry: humanReviewEntry,
    lastKeyIndex: currentKeyIndex,
  };
}
