/**
 * Chapter Defect Classifier & Review Queue Helpers (Feature 178)
 * Phân tách lỗi nghiêm trọng cấp chương (cần dịch lại toàn chương)
 * với lỗi cục bộ cấp đoạn (chỉ cần sửa đúng đoạn lỗi), tính vân tay nội dung,
 * làm sạch dữ liệu không tin cậy và tái tạo danh sách từ dự án cũ.
 */

import {
  Chapter,
  ChapterMetadata,
  ChapterReviewEntry,
  ChapterReviewStatus,
  ChapterStatus,
  DefectTypeCount,
  GlossaryItem,
  ReviewDefectType,
} from '../../types';
import { analyzeStructureParity, checkStructureParityIssues } from './structureParity';
import {
  checkChapterTitleIntegrity,
  hasHanLeakInParagraph,
  splitNonEmptyParagraphs,
} from './translationValidation';
import { ChapterDefectClassification, DirectQaCritiqueIssue } from './types';

export const NEAR_EMPTY_PARAGRAPH_RATIO_THRESHOLD = 0.1;
export const SEVERE_AFFECTED_RATIO_THRESHOLD = 0.5;

const DEFECT_LABEL_MAP: Record<ReviewDefectType, string> = {
  omission: 'thiếu đoạn',
  addition: 'thừa đoạn',
  repetition: 'lặp đoạn',
  terminology: 'thuật ngữ',
  mistranslation: 'dịch nghĩa',
  pronoun: 'xưng hô',
  raw_leak: 'sót chữ Hán',
  other: 'cấu trúc/khác',
  partial_fallback: 'phiên âm dự phòng',
  empty_output: 'bản dịch rỗng',
  execution_error: 'lỗi xử lý',
};

const VALID_DEFECT_TYPES = new Set<string>(Object.keys(DEFECT_LABEL_MAP));
const VALID_SEVERITIES = new Set(['severe', 'local']);
const VALID_STATUSES = new Set(['pending_auto_repair', 'needs_human_review', 'severe_retranslate']);

/**
 * Tính dấu vân tay nội dung nhẹ (FNV-1a 32-bit hex) trên cặp bản gốc + bản dịch
 * để phát hiện người dùng đã chỉnh sửa thủ công hoặc sửa văn bản gốc.
 */
export function computeChapterContentFingerprint(sourceText: string, translatedText: string): string {
  const input = `${(sourceText || '').trim()}\0${(translatedText || '').trim()}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function summarizeDefectCounts(counts: DefectTypeCount[]): string {
  if (counts.length === 0) return 'lỗi kiểm duyệt';
  return counts.map((c) => `${c.count} ${c.label}`).join(', ');
}

function clampString(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  return value.trim().slice(0, maxLen);
}

export interface ClassifyChapterDefectParams {
  sourceText: string;
  translatedText: string;
  qaIssues?: DirectQaCritiqueIssue[];
  isPartialFallback?: boolean;
  executionError?: string;
  executionSucceeded?: boolean;
  chapterStatus?: ChapterStatus;
  chapterTitle?: string;
  extraReasons?: string[];
}

/**
 * Phân loại mức độ lỗi ở cấp chương ('severe' | 'local' | 'clean').
 * Quy tắc ưu tiên 'severe' luôn thắng nếu thỏa đồng thời cả điều kiện 'severe' và 'local'.
 */
export function classifyChapterDefect(
  params: ClassifyChapterDefectParams
): ChapterDefectClassification {
  const {
    sourceText,
    translatedText,
    qaIssues = [],
    isPartialFallback = false,
    executionError,
    executionSucceeded = true,
    chapterStatus,
    chapterTitle,
    extraReasons = [],
  } = params;
  const cleanExtraReasons = Array.isArray(extraReasons)
    ? extraReasons.map((r) => (typeof r === 'string' ? r.trim() : '')).filter(Boolean)
    : [];

  const cleanSource = (sourceText || '').trim();
  const cleanTranslated = (translatedText || '').trim();
  const sourceParas = splitNonEmptyParagraphs(cleanSource);
  const translatedParas = splitNonEmptyParagraphs(cleanTranslated);

  // Chương chưa dịch hoặc vừa bị reset không được gắn cờ lỗi
  if (
    chapterStatus === 'not_started' &&
    !executionError &&
    executionSucceeded !== false &&
    !cleanTranslated
  ) {
    return {
      severity: 'clean',
      severeReasons: [],
      localIssues: [],
      affectedParagraphIndices: [],
      defectCounts: [],
      defectSummary: '',
      sourceParagraphCount: sourceParas.length,
      translatedParagraphCount: 0,
      affectedRatio: 0,
    };
  }

  const unresolvedCriticals = (qaIssues || []).filter(
    (iss) => iss && iss.severity === 'critical' && !iss.repaired
  );

  const severeReasons: string[] = [];
  if (executionSucceeded === false || (typeof executionError === 'string' && executionError.trim().length > 0)) {
    severeReasons.push(executionError?.trim() || 'Quá trình dịch chương thất bại hoặc bị gián đoạn');
  }
  if (cleanSource.length > 0 && cleanTranslated.length === 0) {
    severeReasons.push('Bản dịch trống hoàn toàn');
  } else if (
    sourceParas.length > 0 &&
    translatedParas.length / sourceParas.length < NEAR_EMPTY_PARAGRAPH_RATIO_THRESHOLD
  ) {
    severeReasons.push(
      `Bản dịch gần như trống (${translatedParas.length}/${sourceParas.length} đoạn)`
    );
  }

  // Đánh giá tỷ lệ đoạn bị ảnh hưởng bởi sót chữ Hán, thiếu đoạn hoặc phiên âm dự phòng
  const parity =
    cleanSource.length > 0 && cleanTranslated.length > 0
      ? analyzeStructureParity(cleanSource, cleanTranslated)
      : null;

  const hanLeakParaIndices = new Set<number>();
  translatedParas.forEach((para, idx) => {
    if (hasHanLeakInParagraph(para)) {
      hanLeakParaIndices.add(idx);
    }
  });
  for (const iss of unresolvedCriticals) {
    if (iss.type === 'raw_leak' && typeof iss.paragraphIndex === 'number' && iss.paragraphIndex >= 0) {
      hanLeakParaIndices.add(iss.paragraphIndex);
    }
  }

  const missingBodyCount =
    parity && parity.sourceBodyCount > 0
      ? Math.max(0, parity.sourceBodyCount - parity.targetBodyCount)
      : Math.max(0, sourceParas.length - translatedParas.length);
  const extraBodyCount =
    parity && parity.sourceBodyCount > 0
      ? Math.max(0, parity.targetBodyCount - parity.sourceBodyCount)
      : Math.max(0, translatedParas.length - sourceParas.length);
  const denominator = parity && parity.sourceBodyCount > 0 ? parity.sourceBodyCount : Math.max(1, sourceParas.length);

  const hanLeakRatio = sourceParas.length > 0 ? hanLeakParaIndices.size / denominator : 0;
  const missingRatio = sourceParas.length > 0 ? missingBodyCount / denominator : 0;
  const combinedSevereDefectRatio = Math.min(
    1,
    (hanLeakParaIndices.size + missingBodyCount) / denominator
  );

  // Khi có cờ partialFallback từ tầng cứu nguy: nếu làm hỏng/thiếu >= 50% hoặc hầu hết là Hán/thiếu đoạn -> severe
  const fallbackAffectedCount = isPartialFallback
    ? Math.max(hanLeakParaIndices.size + missingBodyCount, translatedParas.length === 0 ? denominator : 0)
    : 0;
  const fallbackRatio = isPartialFallback ? Math.min(1, fallbackAffectedCount / denominator) : 0;
  const affectedRatio = Math.max(hanLeakRatio, missingRatio, combinedSevereDefectRatio, fallbackRatio);

  if (cleanTranslated.length > 0 && sourceParas.length > 0) {
    if (hanLeakRatio >= SEVERE_AFFECTED_RATIO_THRESHOLD) {
      severeReasons.push(
        `Sót chữ Hán ở ${hanLeakParaIndices.size}/${denominator} đoạn (>= 50%)`
      );
    } else if (missingRatio >= SEVERE_AFFECTED_RATIO_THRESHOLD) {
      severeReasons.push(
        `Thiếu dịch ${missingBodyCount}/${denominator} đoạn so với bản gốc (>= 50%)`
      );
    } else if (combinedSevereDefectRatio >= SEVERE_AFFECTED_RATIO_THRESHOLD) {
      severeReasons.push(
        `Tỷ lệ đoạn thiếu/sót Hán chiếm ${(combinedSevereDefectRatio * 100).toFixed(0)}% (>= 50%)`
      );
    }
  }

  const titleIntegrityIssues =
    cleanTranslated.length > 0
      ? checkChapterTitleIntegrity({
          sourceText: cleanSource,
          translatedText: cleanTranslated,
          chapterTitle,
        })
      : [];

  const isSevere = severeReasons.length > 0;
  const hasDeterministicStructuralOrHanDefects =
    cleanTranslated.length > 0 &&
    (hanLeakParaIndices.size > 0 ||
      missingBodyCount > 0 ||
      extraBodyCount > 0 ||
      titleIntegrityIssues.length > 0);
  const hasLocalDefects =
    unresolvedCriticals.length > 0 ||
    isPartialFallback ||
    hasDeterministicStructuralOrHanDefects ||
    cleanExtraReasons.length > 0;

  if (!isSevere && !hasLocalDefects) {
    return {
      severity: 'clean',
      severeReasons: [],
      localIssues: [],
      affectedParagraphIndices: [],
      defectCounts: [],
      defectSummary: '',
      sourceParagraphCount: sourceParas.length,
      translatedParagraphCount: translatedParas.length,
      affectedRatio,
    };
  }

  // Tổng hợp loại lỗi và chỉ số đoạn bị ảnh hưởng
  const countMap = new Map<ReviewDefectType, number>();
  const indexSet = new Set<number>();

  if (executionSucceeded === false || executionError) {
    countMap.set('execution_error', 1);
  }
  if (cleanSource.length > 0 && cleanTranslated.length === 0) {
    countMap.set('empty_output', 1);
  }

  for (const iss of unresolvedCriticals) {
    const t: ReviewDefectType = VALID_DEFECT_TYPES.has(iss.type) ? iss.type : 'other';
    countMap.set(t, (countMap.get(t) || 0) + 1);
    if (typeof iss.paragraphIndex === 'number' && iss.paragraphIndex >= 0 && Number.isInteger(iss.paragraphIndex)) {
      indexSet.add(iss.paragraphIndex);
    }
  }

  if (isPartialFallback) {
    countMap.set('partial_fallback', 1);
  }

  // Đảm bảo nếu có sót Hán hoặc lệch số đoạn từ kiểm tra trực tiếp mà chưa có trong qaIssues thì vẫn ghi nhận đủ
  if (hanLeakParaIndices.size > 0 && !countMap.has('raw_leak')) {
    countMap.set('raw_leak', hanLeakParaIndices.size);
  }
  if (missingBodyCount > 0 && !countMap.has('omission')) {
    countMap.set('omission', missingBodyCount);
  }
  if (extraBodyCount > 0 && !countMap.has('addition')) {
    countMap.set('addition', extraBodyCount);
  }
  for (const pIdx of hanLeakParaIndices) {
    indexSet.add(pIdx);
  }
  if (titleIntegrityIssues.some((t) => t.type === 'omission')) {
    if (!countMap.has('omission')) {
      countMap.set('omission', 1);
    }
    indexSet.add(0);
  }
  if (titleIntegrityIssues.some((t) => t.type === 'raw_leak')) {
    if (!countMap.has('raw_leak')) {
      countMap.set('raw_leak', 1);
    }
    indexSet.add(0);
  }
  if (titleIntegrityIssues.some((t) => t.type === 'mistranslation')) {
    if (!countMap.has('mistranslation')) {
      countMap.set('mistranslation', 1);
    }
    indexSet.add(0);
  }

  const defectCounts: DefectTypeCount[] = Array.from(countMap.entries()).map(([type, count]) => ({
    type,
    count,
    label: DEFECT_LABEL_MAP[type] || type,
  }));

  const affectedParagraphIndices = Array.from(indexSet).sort((a, b) => a - b);
  const baseSummary = isSevere
    ? severeReasons[0] || summarizeDefectCounts(defectCounts)
    : summarizeDefectCounts(defectCounts);
  const defectSummary =
    cleanExtraReasons.length > 0
      ? [baseSummary, ...cleanExtraReasons].filter(Boolean).join('; ')
      : baseSummary;

  return {
    severity: isSevere ? 'severe' : 'local',
    severeReasons,
    localIssues: unresolvedCriticals,
    affectedParagraphIndices,
    defectCounts,
    defectSummary,
    sourceParagraphCount: sourceParas.length,
    translatedParagraphCount: translatedParas.length,
    affectedRatio,
  };
}

/**
 * Tạo hoặc cập nhật mục trong danh sách "Cần rà soát" từ kết quả phân loại.
 * Trả về `null` khi chương sạch lỗi (`severity === 'clean'`).
 */
export function buildChapterReviewEntry(params: {
  chapterId: string;
  chapterTitle: string;
  sourceText: string;
  translatedText: string;
  classification: ChapterDefectClassification;
  previousEntry?: ChapterReviewEntry;
  statusOverride?: ChapterReviewStatus;
  lastFailureReason?: string;
  autoRepairAttempts?: number;
  nowIso?: string;
}): ChapterReviewEntry | null {
  const {
    chapterId,
    chapterTitle,
    sourceText,
    translatedText,
    classification,
    previousEntry,
    statusOverride,
    lastFailureReason,
    autoRepairAttempts,
    nowIso = new Date().toISOString(),
  } = params;

  if (classification.severity === 'clean') {
    return null;
  }

  const firstIssueWithSnippet = classification.localIssues.find(
    (iss) => typeof iss.targetText === 'string' && iss.targetText.trim().length > 0
  );
  const firstTargetSnippet = firstIssueWithSnippet
    ? clampString(firstIssueWithSnippet.targetText, 180)
    : undefined;

  const status: ChapterReviewStatus =
    classification.severity === 'severe'
      ? 'severe_retranslate'
      : statusOverride || 'pending_auto_repair';

  const unresolvedCount = Math.max(
    classification.localIssues.length,
    classification.defectCounts.reduce((acc, item) => acc + item.count, 0)
  );

  return {
    chapterId,
    chapterTitle: clampString(chapterTitle, 300, chapterId),
    severity: classification.severity,
    status,
    defectSummary: clampString(classification.defectSummary, 500, 'cần kiểm tra lại'),
    defectCounts: classification.defectCounts,
    affectedParagraphIndices: classification.affectedParagraphIndices,
    ...(firstTargetSnippet ? { firstTargetSnippet } : {}),
    unresolvedCriticalCount: unresolvedCount,
    detectedAt: previousEntry?.detectedAt || nowIso,
    updatedAt: nowIso,
    contentFingerprint: computeChapterContentFingerprint(sourceText, translatedText),
    autoRepairAttempts:
      typeof autoRepairAttempts === 'number'
        ? autoRepairAttempts
        : previousEntry?.autoRepairAttempts || 0,
    ...(lastFailureReason
      ? { lastFailureReason: clampString(lastFailureReason, 500) }
      : status === 'needs_human_review' && previousEntry?.lastFailureReason
      ? { lastFailureReason: previousEntry.lastFailureReason }
      : {}),
  };
}

export function upsertReviewEntry(
  queue: ChapterReviewEntry[] | undefined,
  entry: ChapterReviewEntry | null,
  chapterId: string
): ChapterReviewEntry[] {
  const list = Array.isArray(queue) ? queue : [];
  const filtered = list.filter((item) => item && item.chapterId !== chapterId);
  if (!entry) return filtered;
  return [...filtered, entry];
}

export function removeReviewEntries(
  queue: ChapterReviewEntry[] | undefined,
  chapterIds: Iterable<string>
): ChapterReviewEntry[] {
  const list = Array.isArray(queue) ? queue : [];
  const toRemove = new Set(chapterIds);
  if (toRemove.size === 0) return list;
  return list.filter((item) => item && !toRemove.has(item.chapterId));
}

/**
 * Làm sạch danh sách rà soát đọc từ dữ liệu không tin cậy (JSON backup import / Google Drive Bundle).
 */
export function sanitizeReviewQueue(
  raw: unknown,
  validChapterIds: Set<string>
): ChapterReviewEntry[] {
  if (!Array.isArray(raw)) return [];

  const deduped = new Map<string, ChapterReviewEntry>();
  const nowIso = new Date().toISOString();

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const chapterId = typeof rec.chapterId === 'string' ? rec.chapterId.trim() : '';
    if (!chapterId || !validChapterIds.has(chapterId)) continue;

    const severity =
      typeof rec.severity === 'string' && VALID_SEVERITIES.has(rec.severity)
        ? (rec.severity as 'severe' | 'local')
        : 'local';

    const rawStatus =
      typeof rec.status === 'string' && VALID_STATUSES.has(rec.status)
        ? (rec.status as ChapterReviewStatus)
        : severity === 'severe'
        ? 'severe_retranslate'
        : 'pending_auto_repair';

    const status: ChapterReviewStatus =
      severity === 'severe'
        ? 'severe_retranslate'
        : rawStatus === 'severe_retranslate'
        ? 'pending_auto_repair'
        : rawStatus;

    const affectedParagraphIndices = Array.isArray(rec.affectedParagraphIndices)
      ? Array.from(
          new Set(
            rec.affectedParagraphIndices.filter(
              (n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0
            )
          )
        ).sort((a, b) => a - b)
      : [];

    const defectCounts: DefectTypeCount[] = Array.isArray(rec.defectCounts)
      ? rec.defectCounts
          .filter((dc): dc is Record<string, unknown> => Boolean(dc && typeof dc === 'object'))
          .map((dc) => {
            const type: ReviewDefectType =
              typeof dc.type === 'string' && VALID_DEFECT_TYPES.has(dc.type)
                ? (dc.type as ReviewDefectType)
                : 'other';
            const count =
              typeof dc.count === 'number' && Number.isFinite(dc.count) && dc.count >= 1
                ? Math.floor(dc.count)
                : 1;
            const label = clampString(dc.label, 80, DEFECT_LABEL_MAP[type]);
            return { type, count, label };
          })
      : [];

    const firstTargetSnippet = clampString(rec.firstTargetSnippet, 300);
    const lastFailureReason = clampString(rec.lastFailureReason, 500);

    const sanitized: ChapterReviewEntry = {
      chapterId,
      chapterTitle: clampString(rec.chapterTitle, 300, chapterId),
      severity,
      status,
      defectSummary: clampString(rec.defectSummary, 500, 'cần rà soát'),
      defectCounts,
      affectedParagraphIndices,
      ...(firstTargetSnippet ? { firstTargetSnippet } : {}),
      unresolvedCriticalCount:
        typeof rec.unresolvedCriticalCount === 'number' &&
        Number.isFinite(rec.unresolvedCriticalCount) &&
        rec.unresolvedCriticalCount >= 0
          ? Math.floor(rec.unresolvedCriticalCount)
          : defectCounts.reduce((acc, c) => acc + c.count, 0),
      detectedAt: clampString(rec.detectedAt, 64, nowIso),
      updatedAt: clampString(rec.updatedAt, 64, nowIso),
      contentFingerprint: clampString(rec.contentFingerprint, 64, ''),
      autoRepairAttempts:
        typeof rec.autoRepairAttempts === 'number' &&
        Number.isFinite(rec.autoRepairAttempts) &&
        rec.autoRepairAttempts >= 0
          ? Math.floor(rec.autoRepairAttempts)
          : 0,
      ...(lastFailureReason ? { lastFailureReason } : {}),
    };

    deduped.set(chapterId, sanitized);
  }

  return Array.from(deduped.values());
}

/**
 * Fallback đồng bộ nhẹ từ metadata + failedIds cũ khi chưa kịp đọc bản ghi Chapter đầy đủ từ IndexedDB.
 */
export function hydrateLegacyReviewQueueSync(params: {
  chapters: ChapterMetadata[];
  existingFailedIds?: string[];
  nowIso?: string;
}): ChapterReviewEntry[] {
  const { chapters, existingFailedIds = [], nowIso = new Date().toISOString() } = params;
  const failedSet = new Set(existingFailedIds);
  const entries: ChapterReviewEntry[] = [];

  for (const meta of chapters || []) {
    if (!meta || !meta.id) continue;
    if (failedSet.has(meta.id)) {
      entries.push({
        chapterId: meta.id,
        chapterTitle: clampString(meta.title, 300, meta.id),
        severity: 'severe',
        status: 'severe_retranslate',
        defectSummary: 'Chương lỗi từ phiên dịch trước',
        defectCounts: [{ type: 'execution_error', count: 1, label: DEFECT_LABEL_MAP.execution_error }],
        affectedParagraphIndices: [],
        unresolvedCriticalCount: 1,
        detectedAt: meta.updatedAt || nowIso,
        updatedAt: meta.updatedAt || nowIso,
        contentFingerprint: '',
        autoRepairAttempts: 0,
      });
    }
  }

  return entries;
}

/**
 * Kiểm tra nhanh từ metadata + failedIds xem bộ truyện cũ có cần đọc nội dung chương từ IndexedDB
 * để khởi tạo danh sách rà soát hay không (truyện 0% đã dịch và không có failedIds bỏ qua DB).
 */
export function needsChapterLoadForReviewHydration(
  chapters: ChapterMetadata[] | undefined,
  existingFailedIds?: string[]
): boolean {
  if (Array.isArray(existingFailedIds) && existingFailedIds.length > 0) {
    return true;
  }
  if (!Array.isArray(chapters) || chapters.length === 0) {
    return false;
  }
  return chapters.some((c) => Boolean(c && c.status !== 'not_started'));
}

/**
 * Đánh giá nhẹ 1 chương cũ để dựng mục rà soát (không chạy OpenCC / quét toàn bộ từ điển).
 */
export function evaluateLegacyChapterForReview(params: {
  chapter: Chapter;
  failedSet: Set<string>;
  nowIso: string;
}): { entry: ChapterReviewEntry | null; isSevere: boolean } {
  const { chapter: chap, failedSet, nowIso } = params;
  if (!chap || !chap.id) {
    return { entry: null, isSevere: false };
  }

  const effectiveTranslated = (chap.polishedTranslation || chap.rawTranslation || '').trim();
  const inLegacyFailed = failedSet.has(chap.id);

  // Bỏ qua chương chưa dịch nếu không nằm trong failedIds
  if (chap.status === 'not_started' && !inLegacyFailed && !effectiveTranslated) {
    return { entry: null, isSevere: false };
  }

  const storedIssues: DirectQaCritiqueIssue[] = Array.isArray(chap.qaIssues)
    ? chap.qaIssues
    : [];
  const lightweightIssues: DirectQaCritiqueIssue[] =
    chap.sourceText?.trim() && effectiveTranslated
      ? [
          ...checkChapterTitleIntegrity({
            sourceText: chap.sourceText,
            translatedText: effectiveTranslated,
            chapterTitle: chap.title,
          }),
          ...checkStructureParityIssues({
            sourceText: chap.sourceText,
            translatedText: effectiveTranslated,
          }),
        ]
      : [];

  // Gộp vấn đề lưu sẵn và kiểm tra cấu trúc/tiêu đề nhẹ (loại trùng theo type + paragraphIndex)
  const mergedIssues: DirectQaCritiqueIssue[] = [...storedIssues];
  for (const det of lightweightIssues) {
    const dup = mergedIssues.some(
      (existing) =>
        existing.type === det.type && existing.paragraphIndex === det.paragraphIndex
    );
    if (!dup) mergedIssues.push(det);
  }

  const classification = classifyChapterDefect({
    sourceText: chap.sourceText || '',
    translatedText: effectiveTranslated,
    qaIssues: mergedIssues,
    executionSucceeded: !(inLegacyFailed && !effectiveTranslated),
    chapterStatus: chap.status,
    chapterTitle: chap.title,
  });

  if (classification.severity === 'clean') {
    if (inLegacyFailed) {
      // Nếu nằm trong failedIds cũ nhưng không còn dấu hiệu chi tiết khác -> giữ mức severe an toàn
      const fallbackClassification = classifyChapterDefect({
        sourceText: chap.sourceText || '',
        translatedText: effectiveTranslated,
        qaIssues: [],
        executionSucceeded: false,
        executionError: 'Chương được đánh dấu lỗi từ phiên dịch trước',
        chapterStatus: chap.status,
        chapterTitle: chap.title,
      });
      const fallbackEntry = buildChapterReviewEntry({
        chapterId: chap.id,
        chapterTitle: chap.title,
        sourceText: chap.sourceText || '',
        translatedText: effectiveTranslated,
        classification: fallbackClassification,
        nowIso,
      });
      return {
        entry: fallbackEntry,
        isSevere: Boolean(fallbackEntry && fallbackEntry.severity === 'severe'),
      };
    }
    return { entry: null, isSevere: false };
  }

  const entry = buildChapterReviewEntry({
    chapterId: chap.id,
    chapterTitle: chap.title,
    sourceText: chap.sourceText || '',
    translatedText: effectiveTranslated,
    classification,
    nowIso,
  });
  return {
    entry,
    isSevere: Boolean(entry && entry.severity === 'severe'),
  };
}

/**
 * Tái tạo danh sách "Cần rà soát" cho dự án cũ (FR-015) từ các bản ghi Chapter đầy đủ trong IndexedDB.
 * Không gọi AI và bỏ qua quét đối chiếu toàn bộ bảng từ điển khi đổi truyện để tránh đơ giao diện;
 * giữ nguyên tham số `glossary` tùy chọn để tương thích ngược với caller cũ.
 */
export function hydrateLegacyReviewQueueFromChapters(params: {
  chapters: Chapter[];
  glossary?: GlossaryItem[];
  existingFailedIds?: string[];
  nowIso?: string;
}): {
  reviewQueue: ChapterReviewEntry[];
  severeFailedIds: string[];
} {
  const {
    chapters,
    existingFailedIds = [],
    nowIso = new Date().toISOString(),
  } = params;

  const failedSet = new Set(existingFailedIds);
  const reviewQueue: ChapterReviewEntry[] = [];
  const severeFailedIds: string[] = [];

  for (const chap of chapters || []) {
    const { entry, isSevere } = evaluateLegacyChapterForReview({
      chapter: chap,
      failedSet,
      nowIso,
    });
    if (entry) {
      reviewQueue.push(entry);
      if (isSevere) {
        severeFailedIds.push(entry.chapterId);
      }
    }
  }

  return { reviewQueue, severeFailedIds };
}

export interface AsyncLegacyHydrationOptions {
  chapters: Chapter[];
  existingFailedIds?: string[];
  nowIso?: string;
  chunkSize?: number;
  signal?: AbortSignal;
  yieldToMain?: () => Promise<void>;
}

export interface AsyncLegacyHydrationResult {
  reviewQueue: ChapterReviewEntry[];
  severeFailedIds: string[];
  completed: boolean;
}

const defaultYieldToMain = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

/**
 * Phiên bản bất đồng bộ chia lô cho `hydrateLegacyReviewQueueFromChapters`:
 * xử lý từng lô chương nhỏ rồi nhường vòng lặp sự kiện và hỗ trợ hủy ngang qua `AbortSignal`.
 */
export async function hydrateLegacyReviewQueueFromChaptersAsync(
  params: AsyncLegacyHydrationOptions
): Promise<AsyncLegacyHydrationResult> {
  const {
    chapters,
    existingFailedIds = [],
    nowIso = new Date().toISOString(),
    chunkSize = 25,
    signal,
    yieldToMain = defaultYieldToMain,
  } = params;

  if (signal?.aborted) {
    return { reviewQueue: [], severeFailedIds: [], completed: false };
  }

  const list = Array.isArray(chapters) ? chapters : [];
  const safeChunkSize = Number.isFinite(chunkSize) && chunkSize >= 1 ? Math.floor(chunkSize) : 25;
  const failedSet = new Set(existingFailedIds);
  const reviewQueue: ChapterReviewEntry[] = [];
  const severeFailedIds: string[] = [];

  for (let i = 0; i < list.length; i += safeChunkSize) {
    if (signal?.aborted) {
      return { reviewQueue: [], severeFailedIds: [], completed: false };
    }

    const end = Math.min(list.length, i + safeChunkSize);
    for (let j = i; j < end; j++) {
      const { entry, isSevere } = evaluateLegacyChapterForReview({
        chapter: list[j],
        failedSet,
        nowIso,
      });
      if (entry) {
        reviewQueue.push(entry);
        if (isSevere) {
          severeFailedIds.push(entry.chapterId);
        }
      }
    }

    if (end < list.length) {
      await yieldToMain();
      if (signal?.aborted) {
        return { reviewQueue: [], severeFailedIds: [], completed: false };
      }
    }
  }

  return { reviewQueue, severeFailedIds, completed: true };
}
