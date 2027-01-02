/**
 * Targeted Paragraph Repair Service (Phase 3 Repair)
 * Dịch sửa có mục tiêu chỉ những đoạn văn có lỗi nghiêm trọng (`severity === 'critical'`),
 * giữ nguyên 100% từng ký tự của các đoạn không liên quan và tự động rollback nếu phát sinh lỗi mới.
 */

import { GlossaryItem } from '../../types';
import { filterGlossaryForChapter } from '../../lib/glossaryMatch';
import { getIncludePinnedGlossaryPreference, hasActiveAICredentials } from '../../utils/aiProviderStorage';
import {
  LITERARY_TRANSLATION_FRAMING,
  getGenreStyleGuide,
  getToneStyleGuide,
  parseGeminiStructuredResponse,
  sanitizePromptInput,
} from '../../lib/text';
import { callGeminiDirect } from '../directGeminiClient';
import type { GeminiWaitStatusInfo } from '../gemini/types';
import {
  checkChapterTitleIntegrity,
  hasHanLeakInParagraph,
  mapTranslatedParagraphToSourceWindow,
  runDeterministicTranslationChecks,
  splitNonEmptyParagraphs,
  TITLE_DEFECT_PREFIX,
} from './translationValidation';
import {
  countHanCharacters,
  ensureChapterTitlePreserved,
  extractChapterTitle,
  isChapterTitleLine,
  isCleanVietnameseChapterTitle,
  isPlaceholderChapterTitle,
  reconcileTranslatedChapterTitleNumber,
  stripTitleDecorators,
} from '../../lib/chapterTitle';
import {
  analyzeStructureParity,
  extractParagraphSignature,
  normalizeTranslatedPunctuation,
  splitTitleAndBodyParagraphs,
} from './structureParity';
import {
  detectSafeAdditionsToRemove,
  detectSplitParagraphPairs,
  locateMissingSourceParagraphs,
} from './paragraphAlignment';
import { DirectQaCritiqueIssue, IChapterRequestBudget } from './types';
import { isChapterBudgetExhaustedError } from './requestBudget';
import { stripParagraphAnchors } from './paragraphAnchor';

export interface TargetedParagraphRepairParams {
  sourceText: string;
  translatedText: string;
  issues: DirectQaCritiqueIssue[];
  glossary: GlossaryItem[];
  genre: string;
  tone: string;
  description?: string;
  apiKeys: string[];
  model?: string;
  startKeyIndex?: number;
  signal?: AbortSignal;
  targetIssueIndices?: number[];
  chapterTitle?: string;
  onWaitStatus?: (info: GeminiWaitStatusInfo) => void;
  requestBudget?: IChapterRequestBudget;
}

export interface TargetedParagraphRepairResult {
  repairedTranslatedText: string;
  updatedIssues: DirectQaCritiqueIssue[];
  repairedParagraphIndices: number[];
  rejectedParagraphIndices: number[];
  rejectionReasons?: Record<number, string>;
  recoveredOmissionCount?: number;
  removedAdditionCount?: number;
  repairedTitleCount?: number;
  successKeyIndex: number;
}

interface ParagraphSpan {
  index: number;
  start: number;
  end: number;
  trimmed: string;
}

interface TargetedRepairAiResponse {
  repairedParagraph: string;
}

interface TargetedTitleRepairAiResponse {
  repairedTitle: string;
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

function isStructuralCountMismatchIssue(issue: DirectQaCritiqueIssue): boolean {
  return (
    (issue.type === 'omission' || issue.type === 'addition') &&
    issue.source === 'deterministic' &&
    Boolean(issue.description?.startsWith('[Cấu trúc 1-1]'))
  );
}

function isTitleDefectIssue(issue: DirectQaCritiqueIssue): boolean {
  return (
    issue.source === 'deterministic' &&
    Boolean(issue.description?.startsWith(TITLE_DEFECT_PREFIX))
  );
}

function hasSubtitleInTitle(cleanTitle: string): boolean {
  if (!cleanTitle) return false;
  return /[:\-—–(]/.test(cleanTitle);
}

function isTargetedRepairResponse(val: unknown): val is TargetedRepairAiResponse {
  return (
    typeof val === 'object' &&
    val !== null &&
    typeof (val as TargetedRepairAiResponse).repairedParagraph === 'string'
  );
}

function isTargetedTitleRepairResponse(val: unknown): val is TargetedTitleRepairAiResponse {
  return (
    typeof val === 'object' &&
    val !== null &&
    typeof (val as TargetedTitleRepairAiResponse).repairedTitle === 'string'
  );
}

function buildTargetedTitleRepairPayload(params: {
  sourceTitle: string;
  currentTitleOrOpening: string;
  relevantGlossary: GlossaryItem[];
  genre: string;
  tone: string;
  description?: string;
}) {
  const {
    sourceTitle,
    currentTitleOrOpening,
    relevantGlossary,
    genre,
    tone,
    description,
  } = params;

  const glossaryBlock =
    relevantGlossary.length > 0
      ? relevantGlossary
          .map((g) => `- ${sanitizePromptInput(g.chinese)} -> ${sanitizePromptInput(g.vietnamese)}`)
          .join('\n')
      : '(Không có thuật ngữ riêng trong tiêu đề)';

  const systemInstruction =
    `${LITERARY_TRANSLATION_FRAMING}` +
    `Bạn là biên tập viên dịch thuật văn học chuyên nghiệp.\n` +
    `Thể loại: ${genre || 'Tổng quát'}\n` +
    `Phong cách / Giọng văn: ${tone || 'Tự nhiên'}\n` +
    `${description ? `Bối cảnh truyện: ${sanitizePromptInput(description.slice(0, 300))}\n` : ''}` +
    `${getGenreStyleGuide(genre)}\n${getToneStyleGuide(tone)}\n` +
    `[NHIỆM VỤ BẮT BUỘC]\n` +
    `Chỉ dịch hoặc khôi phục DUY NHẤT dòng tiêu đề chương sang tiếng Việt thuần túy, trang nhã, 100% không còn chữ Hán. ` +
    `Không viết thêm nội dung thân truyện, không giải thích, không bọc ký tự trang trí ** hoặc ###.`;

  const prompt =
    `Hãy dịch DUY NHẤT tiêu đề chương dưới đây sang tiếng Việt chuẩn (ví dụ "Chương X: Tên phụ đề" hoặc nhãn đặc biệt "Lời mở đầu", "Ngoại truyện", "Vĩ thanh"):\n` +
    `- Tiêu đề gốc cần dịch: "${sanitizePromptInput(sourceTitle).slice(0, 200)}"\n` +
    `- Ngữ cảnh tham chiếu dòng đầu (CHỈ ĐỌC): "${sanitizePromptInput(currentTitleOrOpening).slice(0, 250)}"\n` +
    `--- TỪ ĐIỂN ÁP DỤNG ---\n${glossaryBlock}`;

  const schema = {
    type: 'OBJECT',
    properties: {
      repairedTitle: {
        type: 'STRING',
        description: 'Chỉ chứa duy nhất một dòng tiêu đề chương tiếng Việt sạch (0 chữ Hán, không chứa nội dung thân truyện).',
      },
    },
    required: ['repairedTitle'],
  };

  return { systemInstruction, prompt, schema };
}

/**
 * Quét vị trí bắt đầu/kết thúc từng đoạn (dòng khác rỗng) theo đúng chuẩn phân tách của `splitNonEmptyParagraphs`
 * để khi ghép lại giữ nguyên 100% các đoạn còn lại và toàn bộ dấu xuống dòng gốc.
 */
function scanParagraphSpans(text: string): ParagraphSpan[] {
  const spans: ParagraphSpan[] = [];
  const normalized = text || '';
  const lineRe = /[^\r\n]+/g;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = lineRe.exec(normalized)) !== null) {
    const raw = match[0];
    const trimmed = raw.trim();
    if (!trimmed) continue;

    const leadingWs = raw.indexOf(trimmed);
    const start = match.index + leadingWs;
    const end = start + trimmed.length;
    spans.push({
      index: idx++,
      start,
      end,
      trimmed,
    });
  }

  return spans;
}

function formatIssueSignature(issue: DirectQaCritiqueIssue): string {
  return `${issue.type}::${issue.expectedTerm?.chinese || ''}::${issue.description}`;
}

function buildTargetedRepairPayload(params: {
  sourceWindow: string;
  primarySourceParagraph: string;
  prevContext: string;
  targetParagraph: string;
  nextContext: string;
  issuesForParagraph: DirectQaCritiqueIssue[];
  relevantGlossary: GlossaryItem[];
  genre: string;
  tone: string;
  description?: string;
  correctiveFeedback?: string;
}) {
  const {
    sourceWindow,
    primarySourceParagraph,
    prevContext,
    targetParagraph,
    nextContext,
    issuesForParagraph,
    relevantGlossary,
    genre,
    tone,
    description,
    correctiveFeedback,
  } = params;

  const cleanGenre = sanitizePromptInput(genre || 'Tiên Hiệp');
  const cleanTone = sanitizePromptInput(tone || 'Trang nghiêm cổ phong');
  const cleanDesc = sanitizePromptInput(description || '');

  const glossaryBlock =
    relevantGlossary.length > 0
      ? relevantGlossary
          .map((g) => `- [${g.chinese}] -> [${g.vietnamese}] (Loại: ${g.type || 'other'}${g.note ? `, ${sanitizePromptInput(g.note)}` : ''})`)
          .join('\n')
      : '(Không có thuật ngữ cố định trong đoạn này)';

  const issueLines = issuesForParagraph
    .map((iss, i) => {
      const termHint = iss.expectedTerm
        ? ` [Bắt buộc dùng: ${iss.expectedTerm.chinese} -> ${iss.expectedTerm.vietnamese}]`
        : '';
      return `${i + 1}. [${iss.type.toUpperCase()}] ${sanitizePromptInput(iss.description)}${termHint}`;
    })
    .join('\n');

  const systemInstruction =
    LITERARY_TRANSLATION_FRAMING +
    'Bạn là biên tập viên hiệu đính Trung - Việt chuyên sửa lỗi cục bộ.\n' +
    'THỨ TỰ ƯU TIÊN TUYỆT ĐỐI:\n' +
    '- ƯU TIÊN #1: Trung thành 100% nguyên tác, bảng từ điển và cấu trúc câu/ngoặc thoại 1-1.\n' +
    '- ƯU TIÊN #2: Quy tắc dịch riêng của dự án > Quy chuẩn Tông giọng biên tập > Chỉ dẫn Thể loại chính.\n' +
    'QUY TẮC TUYỆT ĐỐI:\n' +
    '1. Chỉ viết lại DUY NHẤT [ĐOẠN CẦN SỬA] thành 1 đoạn văn tiếng Việt hoàn chỉnh.\n' +
    '2. KHÔNG lặp lại hay gộp [ĐOẠN TRƯỚC - CHỈ ĐỌC] và [ĐOẠN SAU - CHỈ ĐỌC].\n' +
    '3. Khắc phục triệt để các lỗi đã chỉ ra, tuân thủ 100% nguyên tác, bảng từ điển và xưng hô.\n' +
    `4. Giữ nguyên 1-1 cách ngắt câu, dấu câu ngữ khí (?, !, ..., —) và lời thoại trực tiếp trong ngoặc "..." khớp với [CÂU / ĐOẠN NGUỒN TRỌNG TÂM].\n` +
    `5. Giữ tông giọng ${cleanTone} (${getToneStyleGuide(cleanTone)}) và văn phong thể loại ${cleanGenre} (${getGenreStyleGuide(cleanGenre)}), KHÔNG để sót chữ Hán, dấu câu tiếng Trung hay ngoặc vuông [...].\n` +
    (cleanDesc ? `6. Quy tắc truyện (ƯU TIÊN CAO NHẤT VỀ XƯNG HÔ & CẤM KỴ): ${cleanDesc}\n` : '');

  const feedbackBlock = correctiveFeedback
    ? `\n\n--- PHẢN HỒI SỬA LẠI BẮT BUỘC (LƯỢT TRƯỚC VỪA BỊ TỪ CHỐI) ---\n${sanitizePromptInput(correctiveFeedback).slice(0, 240)}`
    : '';

  const prompt = `--- VĂN BẢN TIẾNG TRUNG ĐỐI CHIẾU ---
${sanitizePromptInput(sourceWindow)}

[CÂU / ĐOẠN NGUỒN TRỌNG TÂM]
${sanitizePromptInput(primarySourceParagraph)}

--- TỪ ĐIỂN BẮT BUỘC ---
${glossaryBlock}

--- NGỮ CẢNH BẢN DỊCH (CHỈ ĐỌC ĐỂ GIỮ MẠCH VĂN, KHÔNG TRẢ VỀ) ---
${prevContext ? `[ĐOẠN TRƯỚC - CHỈ ĐỌC]:\n${sanitizePromptInput(prevContext)}\n\n` : ''}[ĐOẠN CẦN SỬA]:
${sanitizePromptInput(targetParagraph)}
${nextContext ? `\n[ĐOẠN SAU - CHỈ ĐỌC]:\n${sanitizePromptInput(nextContext)}` : ''}

--- DANH SÁCH LỖI CẦN KHẮC PHỤC ---
${issueLines}${feedbackBlock}`;

  const schema = {
    type: 'OBJECT',
    properties: {
      repairedParagraph: {
        type: 'STRING',
        description: 'Chỉ chứa duy nhất đoạn văn tiếng Việt đã được sửa lỗi hoàn chỉnh (1 đoạn đơn, không kèm đoạn trước/sau).',
      },
    },
    required: ['repairedParagraph'],
  };

  return { systemInstruction, prompt, schema };
}

/**
 * Dịch lại chỉ các đoạn văn có lỗi nghiêm trọng thông qua callGeminiDirect,
 * kèm 1 đoạn trước và 1 đoạn sau làm ngữ cảnh chỉ-đọc (FR-016, FR-017, FR-018).
 * Bảo đảm 100% các đoạn không nằm trong repairedParagraphIndices giữ nguyên từng ký tự.
 */
export async function repairChapterCriticalIssuesDirect(
  params: TargetedParagraphRepairParams
): Promise<TargetedParagraphRepairResult> {
  const {
    sourceText,
    translatedText,
    issues = [],
    glossary = [],
    genre,
    tone,
    description,
    apiKeys,
    model = 'gemini-2.5-flash',
    startKeyIndex = 0,
    signal,
    targetIssueIndices,
    chapterTitle,
    onWaitStatus,
  } = params;

  const spans = scanParagraphSpans(translatedText || '');
  const sourceParas = splitNonEmptyParagraphs(sourceText || '');
  const transParas = spans.map((s) => s.trimmed);

  const srcSplitInit = splitTitleAndBodyParagraphs(sourceParas);
  const tgtSplitInit = splitTitleAndBodyParagraphs(transParas);

  const hasTargetedOmissionIssue = issues.some(
    (issue, idx) =>
      issue &&
      issue.type === 'omission' &&
      !isTitleDefectIssue(issue) &&
      issue.severity === 'critical' &&
      !issue.repaired &&
      (!Array.isArray(targetIssueIndices) ||
        targetIssueIndices.length === 0 ||
        targetIssueIndices.includes(idx))
  );
  const hasTargetedAdditionIssue = issues.some(
    (issue, idx) =>
      issue &&
      issue.type === 'addition' &&
      !isTitleDefectIssue(issue) &&
      issue.severity === 'critical' &&
      !issue.repaired &&
      (!Array.isArray(targetIssueIndices) ||
        targetIssueIndices.length === 0 ||
        targetIssueIndices.includes(idx))
  );

  const hasRecoverableOmissions =
    (sourceParas.length > spans.length || srcSplitInit.body.length > tgtSplitInit.body.length) &&
    hasTargetedOmissionIssue;
  const hasRepairableAdditions =
    (spans.length > sourceParas.length || tgtSplitInit.body.length > srcSplitInit.body.length) &&
    hasTargetedAdditionIssue;

  const selectedIndices = new Set<number>();
  if (Array.isArray(targetIssueIndices) && targetIssueIndices.length > 0) {
    for (const idx of targetIssueIndices) {
      if (Number.isInteger(idx) && idx >= 0 && idx < issues.length) {
        selectedIndices.add(idx);
      }
    }
  } else {
    issues.forEach((issue, idx) => {
      if (
        issue &&
        issue.severity === 'critical' &&
        typeof issue.paragraphIndex === 'number' &&
        issue.paragraphIndex >= 0 &&
        issue.paragraphIndex < spans.length
      ) {
        selectedIndices.add(idx);
      }
    });
  }

  const initTitleIntegrityIssues = checkChapterTitleIntegrity({
    sourceText: sourceText || '',
    translatedText: translatedText || '',
    chapterTitle,
  });
  const line0IsHanTitle =
    spans.length > 0 && isChapterTitleLine(spans[0].trimmed) && countHanCharacters(spans[0].trimmed) > 0;
  const hasExplicitSelectedTitleIssue = Array.from(selectedIndices).some((idx) => {
    const iss = issues[idx];
    return Boolean(
      iss &&
        !iss.repaired &&
        (isTitleDefectIssue(iss) || (line0IsHanTitle && iss.type === 'raw_leak' && iss.paragraphIndex === 0))
    );
  });
  const isUnscopedRepair = !Array.isArray(targetIssueIndices) || targetIssueIndices.length === 0;
  const needsTitleRepair =
    hasExplicitSelectedTitleIssue || (isUnscopedRepair && initTitleIntegrityIssues.length > 0);

  const hasAiCreds = hasActiveAICredentials(apiKeys);
  const srcTitleSeed = extractChapterTitle(sourceText || '');
  const metaTitleSeed =
    chapterTitle && !isPlaceholderChapterTitle(chapterTitle) ? stripTitleDecorators(chapterTitle) : '';
  const srcHasHanTitle = Boolean(srcTitleSeed && countHanCharacters(srcTitleSeed) > 0);
  const metaHasSubtitle = Boolean(metaTitleSeed && hasSubtitleInTitle(metaTitleSeed));

  const cleanDeterministicTitle =
    srcTitleSeed && isCleanVietnameseChapterTitle(srcTitleSeed)
      ? stripTitleDecorators(srcTitleSeed)
      : metaTitleSeed &&
        isCleanVietnameseChapterTitle(metaTitleSeed) &&
        (!srcHasHanTitle || metaHasSubtitle || !hasAiCreds)
      ? (srcTitleSeed
          ? reconcileTranslatedChapterTitleNumber(metaTitleSeed, srcTitleSeed)
          : metaTitleSeed)
      : '';
  const chineseTitleSeed =
    srcTitleSeed || metaTitleSeed || (line0IsHanTitle ? spans[0].trimmed : '') || '';
  const hasInitNumberMismatch = initTitleIntegrityIssues.some((t) => t.type === 'mistranslation');
  const deterministicNumberReconciledTitle = (() => {
    if (!hasInitNumberMismatch || spans.length === 0 || !isChapterTitleLine(spans[0].trimmed) || !chineseTitleSeed) {
      return '';
    }
    const candidate = reconcileTranslatedChapterTitleNumber(spans[0].trimmed, chineseTitleSeed);
    return candidate !== spans[0].trimmed &&
      countHanCharacters(candidate) === 0 &&
      isCleanVietnameseChapterTitle(candidate)
      ? candidate
      : '';
  })();
  const canRepairTitleDeterministically =
    needsTitleRepair && Boolean(cleanDeterministicTitle || deterministicNumberReconciledTitle);

  // Nhóm các lỗi cần sửa theo paragraphIndex (loại trừ lỗi cấu trúc và lỗi [Tiêu đề chương] để tránh viết đè đoạn thân)
  const issuesByParagraph = new Map<number, Array<{ issueIdx: number; issue: DirectQaCritiqueIssue }>>();
  for (const issueIdx of selectedIndices) {
    const issue = issues[issueIdx];
    if (!issue) continue;
    if (
      isStructuralCountMismatchIssue(issue) ||
      isTitleDefectIssue(issue) ||
      (line0IsHanTitle && issue.type === 'raw_leak' && issue.paragraphIndex === 0) ||
      (issue.type === 'addition' && hasRepairableAdditions)
    ) {
      continue;
    }
    const pIdx = issue.paragraphIndex;
    if (typeof pIdx !== 'number' || pIdx < 0 || pIdx >= spans.length) {
      continue;
    }
    const list = issuesByParagraph.get(pIdx) || [];
    list.push({ issueIdx, issue });
    issuesByParagraph.set(pIdx, list);
  }

  const hasRepairableTitleIssue =
    needsTitleRepair &&
    Boolean(cleanDeterministicTitle || deterministicNumberReconciledTitle || (chineseTitleSeed && hasAiCreds));

  if (
    (issuesByParagraph.size === 0 &&
      !hasRecoverableOmissions &&
      !hasRepairableAdditions &&
      !hasRepairableTitleIssue) ||
    (!hasAiCreds && !hasRepairableAdditions && !canRepairTitleDeterministically)
  ) {
    return {
      repairedTranslatedText: translatedText,
      updatedIssues: issues.map((it) => ({ ...it })),
      repairedParagraphIndices: [],
      rejectedParagraphIndices: [],
      successKeyIndex: startKeyIndex,
    };
  }

  const repairedParagraphIndices: number[] = [];
  const rejectedParagraphIndices: number[] = [];
  const rejectionReasons: Record<number, string> = {};
  const replacementByParagraph = new Map<number, string>();
  let currentKeyIndex = startKeyIndex;

  if (hasAiCreds) {
    for (const [pIdx, entries] of issuesByParagraph.entries()) {
    if (signal?.aborted) {
      rejectedParagraphIndices.push(pIdx);
      rejectionReasons[pIdx] = 'Quá trình sửa bị hủy theo yêu cầu.';
      continue;
    }

    const span = spans[pIdx];
    const prevContext = pIdx > 0 ? spans[pIdx - 1].trimmed : '';
    const nextContext = pIdx < spans.length - 1 ? spans[pIdx + 1].trimmed : '';

    const alignment = mapTranslatedParagraphToSourceWindow(pIdx, sourceParas, transParas);
    const primarySourcePara = sourceParas[alignment.primarySourceIndex] || sourceText || '';
    const sourceWindow =
      sourceParas.length > 0
        ? sourceParas.slice(alignment.windowStartIndex, alignment.windowEndIndex + 1).join('\n\n')
        : sourceText || '';

    const { entries: relevantGlossary } = filterGlossaryForChapter(sourceWindow, glossary || [], {
      includePinned: getIncludePinnedGlossaryPreference(),
    });
    const paragraphIssues = entries.map((e) => e.issue);
    const baselineViolations = runDeterministicTranslationChecks({
      sourceText: primarySourcePara,
      translatedText: span.trimmed,
      glossary,
    });
    const baselineSigs = new Set(baselineViolations.map(formatIssueSignature));
    const srcSig = extractParagraphSignature(primarySourcePara, 'zh');

    let repairedTextForPara: string | null = null;
    let lastRejectReason = 'Không đạt kiểm tra an toàn chất lượng.';
    let feedbackForRetry: string | undefined;

    for (let attempt = 1; attempt <= 2; attempt++) {
      if (signal?.aborted) {
        lastRejectReason = 'Quá trình sửa bị hủy theo yêu cầu.';
        break;
      }

      const { systemInstruction, prompt, schema } = buildTargetedRepairPayload({
        sourceWindow,
        primarySourceParagraph: primarySourcePara,
        prevContext,
        targetParagraph: span.trimmed,
        nextContext,
        issuesForParagraph: paragraphIssues,
        relevantGlossary,
        genre,
        tone,
        description,
        ...(feedbackForRetry ? { correctiveFeedback: feedbackForRetry } : {}),
      });

      try {
        if (params.requestBudget && !params.requestBudget.canSpend(1)) {
          break;
        }
        const response = await callGeminiDirect({
          apiKeys,
          model,
          prompt,
          systemInstruction,
          schema,
          temperature: 0.2,
          startKeyIndex: currentKeyIndex,
          signal,
          enableProactivePacing: true,
          autoWaitForCooldown: true,
          ...(onWaitStatus ? { onWaitStatus } : {}),
          ...(params.requestBudget
            ? params.requestBudget.buildProviderHooks('repair', 'leftover_han')
            : {}),
        });

        if (typeof response.successKeyIndex === 'number') {
          currentKeyIndex = response.successKeyIndex;
        }

        const parsed = parseGeminiStructuredResponse<TargetedRepairAiResponse>(response.text, {
          validator: isTargetedRepairResponse,
          contextName: 'targetedRepair',
        });

        const candidatePara = normalizeTranslatedPunctuation(
          stripParagraphAnchors(parsed.repairedParagraph)
        )
          .replace(/[\r\n]+/g, ' ')
          .trim();
        if (!candidatePara) {
          lastRejectReason = 'Bản sửa trả về rỗng.';
          feedbackForRetry = lastRejectReason;
          continue;
        }

        const candSig = extractParagraphSignature(candidatePara, 'vi');
        if (candSig.cjkPunctuationCount > 0) {
          lastRejectReason = 'Bản sửa còn sót dấu câu tiếng Trung.';
          feedbackForRetry = `${lastRejectReason} Hãy chuyển toàn bộ dấu câu sang chuẩn tiếng Việt.`;
          continue;
        }
        if (srcSig.hasDirectDialogue && !candSig.hasDirectDialogue) {
          lastRejectReason = 'Bản sửa làm mất dấu ngoặc lời thoại trực tiếp ("...").';
          feedbackForRetry = `${lastRejectReason} Bắt buộc giữ nguyên cặp dấu ngoặc kép "..." của lời thoại.`;
          continue;
        }

        const candidateViolations = runDeterministicTranslationChecks({
          sourceText: primarySourcePara,
          translatedText: candidatePara,
          glossary,
        });
        const newViolation = candidateViolations.find(
          (v) => !baselineSigs.has(formatIssueSignature(v))
        );
        if (newViolation || candidateViolations.length > baselineViolations.length) {
          lastRejectReason = newViolation
            ? `Phát sinh vi phạm mới: ${newViolation.description}`
            : 'Làm tăng số lỗi từ điển hoặc sót chữ Hán so với bản trước sửa.';
          feedbackForRetry = `${lastRejectReason} Hãy sửa mà giữ nguyên thuật ngữ bắt buộc và không để sót chữ Hán.`;
          continue;
        }

        // Nếu đang sửa lỗi terminology / raw_leak mục tiêu nhưng lượt 1 vẫn chưa khắc phục được, cho phép 1 lượt nhắc lại
        if (attempt === 1) {
          const unresolvedTargetedTerm = paragraphIssues.find(
            (iss) =>
              iss.type === 'terminology' &&
              iss.expectedTerm?.vietnamese &&
              !candidatePara.toLowerCase().includes(iss.expectedTerm.vietnamese.trim().toLowerCase())
          );
          if (unresolvedTargetedTerm?.expectedTerm) {
            lastRejectReason = `Chưa dùng đúng tên quy ước "${unresolvedTargetedTerm.expectedTerm.vietnamese}".`;
            feedbackForRetry = `Bắt buộc phải sử dụng chính xác tên "${unresolvedTargetedTerm.expectedTerm.vietnamese}" cho "${unresolvedTargetedTerm.expectedTerm.chinese}".`;
            continue;
          }
        }

        repairedTextForPara = candidatePara;
        break;
      } catch (err: any) {
        if (err?.name === 'AbortError' || signal?.aborted || isQuotaExhaustedError(err)) {
          throw err;
        }
        lastRejectReason = `Lỗi gọi AI khi sửa đoạn (${err?.message || 'không xác định'}).`;
        break;
      }
    }

    if (repairedTextForPara) {
      replacementByParagraph.set(pIdx, repairedTextForPara);
      repairedParagraphIndices.push(pIdx);
    } else {
      rejectedParagraphIndices.push(pIdx);
      rejectionReasons[pIdx] = lastRejectReason;
    }
  }
  }

  // Ghép ngược từ cuối về đầu theo đúng char offset để các đoạn không sửa giữ nguyên từng ký tự
  let repairedTranslatedText = translatedText;
  const sortedParaIndices = [...replacementByParagraph.keys()].sort((a, b) => b - a);
  for (const pIdx of sortedParaIndices) {
    const span = spans[pIdx];
    const replacement = replacementByParagraph.get(pIdx);
    if (!span || replacement === undefined) continue;
    repairedTranslatedText =
      repairedTranslatedText.slice(0, span.start) +
      replacement +
      repairedTranslatedText.slice(span.end);
  }

  const repairedSet = new Set(repairedParagraphIndices);
  const recoveredOmissionIssueIndices = new Set<number>();
  let recoveredOmissionCount = 0;

  // Pha riêng an toàn: khôi phục đoạn văn gốc bị bỏ sót hoàn toàn (omission) khi tổng số đoạn dịch < số đoạn gốc
  const currentSpans = scanParagraphSpans(repairedTranslatedText);
  let currentParagraphDelta =
    sourceParas.length > 0 && currentSpans.length > 0
      ? analyzeStructureParity(sourceText, repairedTranslatedText).paragraphCountDelta
      : 0;
  if (
    hasAiCreds &&
    !signal?.aborted &&
    sourceParas.length > currentSpans.length &&
    sourceParas.length > 0
  ) {
    const omissionCandidates = issues
      .map((issue, idx) => ({ issue, idx }))
      .filter(
        ({ issue, idx }) =>
          issue &&
          issue.type === 'omission' &&
          !isTitleDefectIssue(issue) &&
          issue.severity === 'critical' &&
          !issue.repaired &&
          !selectedIndices.has(idx) &&
          typeof issue.paragraphIndex !== 'number'
      );

    for (const { issue, idx } of omissionCandidates) {
      if (signal?.aborted) break;
      const hanExcerptMatch = /'([^']*[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]{4,}[^']*)'/.exec(
        issue.description || ''
      );
      const hanExcerpt = hanExcerptMatch?.[1]?.trim();
      if (!hanExcerpt) continue;

      const matchedSrcIndices = sourceParas
        .map((sp, sIdx) => ({ sp, sIdx }))
        .filter(({ sp }) => sp.includes(hanExcerpt) || hanExcerpt.includes(sp));
      if (matchedSrcIndices.length !== 1) continue;

      const omittedSrcIdx = matchedSrcIndices[0].sIdx;
      const omittedSrcPara = sourceParas[omittedSrcIdx];
      const latestSpans = scanParagraphSpans(repairedTranslatedText);
      const afterExcerptMatch = /ngay sau đoạn\s*'([^']+)'/i.exec(issue.description || '');
      const afterNeedle = afterExcerptMatch?.[1]?.trim().toLowerCase() || '';

      let insertAfterIdx = Math.min(latestSpans.length - 1, omittedSrcIdx - 1);
      if (afterNeedle) {
        const foundAnchor = latestSpans.findIndex((sp) =>
          sp.trimmed.toLowerCase().includes(afterNeedle)
        );
        if (foundAnchor >= 0) {
          insertAfterIdx = foundAnchor;
        }
      }

      const prevWindow = omittedSrcIdx > 0 ? sourceParas[omittedSrcIdx - 1] : '';
      const nextWindow = omittedSrcIdx + 1 < sourceParas.length ? sourceParas[omittedSrcIdx + 1] : '';
      const sourceWindow = [prevWindow, omittedSrcPara, nextWindow].filter(Boolean).join('\n\n');
      const { entries: relevantGlossary } = filterGlossaryForChapter(sourceWindow, glossary || [], {
      includePinned: getIncludePinnedGlossaryPreference(),
    });

      const prevTrans = insertAfterIdx >= 0 ? latestSpans[insertAfterIdx]?.trimmed || '' : '';
      const nextTrans =
        insertAfterIdx + 1 < latestSpans.length ? latestSpans[insertAfterIdx + 1]?.trimmed || '' : '';

      const { systemInstruction, prompt, schema } = buildTargetedRepairPayload({
        sourceWindow,
        primarySourceParagraph: omittedSrcPara,
        prevContext: prevTrans,
        targetParagraph: `(Đoạn này bị bỏ sót chưa có trong bản dịch. Hãy dịch trọn vẹn 1-1 từ [CÂU / ĐOẠN NGUỒN TRỌNG TÂM]: ${omittedSrcPara})`,
        nextContext: nextTrans,
        issuesForParagraph: [issue],
        relevantGlossary,
        genre,
        tone,
        description,
      });

      try {
        if (params.requestBudget && !params.requestBudget.canSpend(1)) {
          break;
        }
        const response = await callGeminiDirect({
          apiKeys,
          model,
          prompt,
          systemInstruction,
          schema,
          temperature: 0.2,
          startKeyIndex: currentKeyIndex,
          signal,
          enableProactivePacing: true,
          autoWaitForCooldown: true,
          ...(onWaitStatus ? { onWaitStatus } : {}),
          ...(params.requestBudget
            ? params.requestBudget.buildProviderHooks('repair', 'paragraph_mismatch')
            : {}),
        });
        if (typeof response.successKeyIndex === 'number') {
          currentKeyIndex = response.successKeyIndex;
        }
        const parsed = parseGeminiStructuredResponse<TargetedRepairAiResponse>(response.text, {
          validator: isTargetedRepairResponse,
          contextName: 'targetedRepair',
        });
        const insertedPara = normalizeTranslatedPunctuation(parsed.repairedParagraph)
          .replace(/[\r\n]+/g, ' ')
          .trim();
        if (!insertedPara) continue;

        const insertedSig = extractParagraphSignature(insertedPara, 'vi');
        const omittedSrcSig = extractParagraphSignature(omittedSrcPara, 'zh');
        if (
          insertedSig.cjkPunctuationCount > 0 ||
          (omittedSrcSig.hasDirectDialogue && !insertedSig.hasDirectDialogue)
        ) {
          continue;
        }

        const insertedCheck = runDeterministicTranslationChecks({
          sourceText: omittedSrcPara,
          translatedText: insertedPara,
          glossary,
        });
        if (hasHanLeakInParagraph(insertedPara) || insertedCheck.some((v) => v.type === 'raw_leak')) {
          continue;
        }

        let candidateWithInsert: string;
        if (insertAfterIdx < 0) {
          candidateWithInsert = latestSpans.length > 0 ? `${insertedPara}\n\n${repairedTranslatedText}` : insertedPara;
        } else {
          const anchorSpan = latestSpans[insertAfterIdx];
          candidateWithInsert =
            repairedTranslatedText.slice(0, anchorSpan.end) +
            `\n\n${insertedPara}` +
            repairedTranslatedText.slice(anchorSpan.end);
        }

        const nextParity = analyzeStructureParity(sourceText, candidateWithInsert);
        if (nextParity.paragraphCountDelta < currentParagraphDelta) {
          repairedTranslatedText = candidateWithInsert;
          currentParagraphDelta = nextParity.paragraphCountDelta;
          recoveredOmissionIssueIndices.add(idx);
          recoveredOmissionCount++;
        }
      } catch (omissionErr: any) {
        if (omissionErr?.name === 'AbortError' || signal?.aborted || isQuotaExhaustedError(omissionErr)) {
          throw omissionErr;
        }
        // Bỏ qua an toàn nếu gọi API phục hồi đoạn thiếu thất bại
      }
    }
  }

  // Pha bổ sung (Feature 178): Khôi phục đoạn thiếu bằng căn gióng cấu trúc nếu AI QA không cung cấp trích đoạn Hán (hoặc tắt AI QA)
  if (hasAiCreds && !signal?.aborted && hasTargetedOmissionIssue && currentParagraphDelta > 0) {
    const curParasForAlign = splitNonEmptyParagraphs(repairedTranslatedText);
    const srcSplit = splitTitleAndBodyParagraphs(sourceParas);
    const tgtSplit = splitTitleAndBodyParagraphs(curParasForAlign);
    const tgtOffset = tgtSplit.hasTitle ? 1 : 0;

    if (srcSplit.body.length > tgtSplit.body.length) {
      const missingLocations = locateMissingSourceParagraphs(
        srcSplit.body,
        tgtSplit.body,
        glossary
      );
      // Chèn từ cuối lên đầu để không làm dịch vị trí các đoạn đứng trước
      const orderedLocations = [...missingLocations].sort(
        (a, b) => b.sourceBodyIndex - a.sourceBodyIndex
      );

      for (const loc of orderedLocations) {
        if (signal?.aborted || currentParagraphDelta <= 0) break;
        const omittedSrcIdx = loc.sourceBodyIndex;
        const omittedSrcPara = loc.sourceParagraph;
        const prevWindow = omittedSrcIdx > 0 ? srcSplit.body[omittedSrcIdx - 1] : '';
        const nextWindow =
          omittedSrcIdx + 1 < srcSplit.body.length ? srcSplit.body[omittedSrcIdx + 1] : '';
        const sourceWindow = [prevWindow, omittedSrcPara, nextWindow].filter(Boolean).join('\n\n');
        const { entries: relevantGlossary } = filterGlossaryForChapter(sourceWindow, glossary || [], {
          includePinned: getIncludePinnedGlossaryPreference(),
        });

        const latestSpans = scanParagraphSpans(repairedTranslatedText);
        const insertAfterSpanIdx =
          loc.insertAfterTargetBodyIndex >= 0
            ? Math.min(latestSpans.length - 1, loc.insertAfterTargetBodyIndex + tgtOffset)
            : tgtOffset - 1;
        const prevTrans =
          insertAfterSpanIdx >= 0 ? latestSpans[insertAfterSpanIdx]?.trimmed || '' : '';
        const nextTrans =
          insertAfterSpanIdx + 1 < latestSpans.length
            ? latestSpans[insertAfterSpanIdx + 1]?.trimmed || ''
            : '';

        const { systemInstruction, prompt, schema } = buildTargetedRepairPayload({
          sourceWindow,
          primarySourceParagraph: omittedSrcPara,
          prevContext: prevTrans,
          targetParagraph: `(Đoạn này bị bỏ sót chưa có trong bản dịch. Hãy dịch trọn vẹn 1-1 từ [CÂU / ĐOẠN NGUỒN TRỌNG TÂM]: ${omittedSrcPara})`,
          nextContext: nextTrans,
          issuesForParagraph: [
            {
              type: 'omission',
              severity: 'critical',
              targetText: '',
              description: `Khôi phục đoạn gốc bị bỏ sót tại vị trí đoạn ${omittedSrcIdx + 1}.`,
            },
          ],
          relevantGlossary,
          genre,
          tone,
          description,
        });

        try {
          if (params.requestBudget && !params.requestBudget.canSpend(1)) {
            break;
          }
          const response = await callGeminiDirect({
            apiKeys,
            model,
            prompt,
            systemInstruction,
            schema,
            temperature: 0.2,
            startKeyIndex: currentKeyIndex,
            signal,
            enableProactivePacing: true,
            autoWaitForCooldown: true,
            ...(onWaitStatus ? { onWaitStatus } : {}),
            ...(params.requestBudget
              ? params.requestBudget.buildProviderHooks('repair', 'paragraph_mismatch')
              : {}),
          });
          if (typeof response.successKeyIndex === 'number') {
            currentKeyIndex = response.successKeyIndex;
          }
          const parsed = parseGeminiStructuredResponse<TargetedRepairAiResponse>(response.text, {
            validator: isTargetedRepairResponse,
            contextName: 'targetedRepair',
          });
          const insertedPara = normalizeTranslatedPunctuation(parsed.repairedParagraph)
            .replace(/[\r\n]+/g, ' ')
            .trim();
          if (!insertedPara || hasHanLeakInParagraph(insertedPara)) continue;

          const insertedSig = extractParagraphSignature(insertedPara, 'vi');
          const omittedSrcSig = extractParagraphSignature(omittedSrcPara, 'zh');
          if (
            insertedSig.cjkPunctuationCount > 0 ||
            (omittedSrcSig.hasDirectDialogue && !insertedSig.hasDirectDialogue)
          ) {
            continue;
          }

          let candidateWithInsert: string;
          if (insertAfterSpanIdx < 0) {
            candidateWithInsert =
              latestSpans.length > 0 ? `${insertedPara}\n\n${repairedTranslatedText}` : insertedPara;
          } else {
            const anchorSpan = latestSpans[insertAfterSpanIdx];
            candidateWithInsert =
              repairedTranslatedText.slice(0, anchorSpan.end) +
              `\n\n${insertedPara}` +
              repairedTranslatedText.slice(anchorSpan.end);
          }

          const nextParity = analyzeStructureParity(sourceText, candidateWithInsert);
          if (nextParity.paragraphCountDelta < currentParagraphDelta) {
            repairedTranslatedText = candidateWithInsert;
            currentParagraphDelta = nextParity.paragraphCountDelta;
            recoveredOmissionCount++;
          }
        } catch (alignOmissionErr: any) {
          if (alignOmissionErr?.name === 'AbortError' || signal?.aborted || isQuotaExhaustedError(alignOmissionErr)) {
            throw alignOmissionErr;
          }
        }
      }
    }
  }

  // Pha xử lý thừa đoạn an toàn (Feature 178): ưu tiên gộp đoạn bị tách đôi, chỉ xóa khi có bằng chứng an toàn cứng
  let removedAdditionCount = 0;
  const removedAdditionSpanIndices = new Set<number>();
  if (!signal?.aborted && hasTargetedAdditionIssue && currentParagraphDelta > 0) {
    const srcSplit = splitTitleAndBodyParagraphs(sourceParas);
    const curParasBeforeMerge = splitNonEmptyParagraphs(repairedTranslatedText);
    const tgtSplitBeforeMerge = splitTitleAndBodyParagraphs(curParasBeforeMerge);
    const tgtOffset = tgtSplitBeforeMerge.hasTitle ? 1 : 0;

    if (tgtSplitBeforeMerge.body.length > srcSplit.body.length) {
      // 1. Gộp các cặp đoạn bị tách đôi (tuyệt đối không xóa)
      const splitMerges = detectSplitParagraphPairs(
        srcSplit.body,
        tgtSplitBeforeMerge.body,
        glossary
      );
      for (const merge of splitMerges) {
        if (currentParagraphDelta <= 0) break;
        const latestSpans = scanParagraphSpans(repairedTranslatedText);
        const spanA = latestSpans[merge.firstTargetBodyIndex + tgtOffset];
        const spanB = latestSpans[merge.secondTargetBodyIndex + tgtOffset];
        if (!spanA || !spanB) continue;

        const candidateMerged =
          repairedTranslatedText.slice(0, spanA.start) +
          merge.mergedText +
          repairedTranslatedText.slice(spanB.end);
        const nextParity = analyzeStructureParity(sourceText, candidateMerged);
        if (nextParity.paragraphCountDelta < currentParagraphDelta) {
          repairedTranslatedText = candidateMerged;
          currentParagraphDelta = nextParity.paragraphCountDelta;
          removedAdditionCount++;
        }
      }

      // 2. Xóa các đoạn thừa có bằng chứng an toàn cứng (trùng lặp kề, nhiễu meta, hoặc AI addition an toàn)
      const curParasAfterMerge = splitNonEmptyParagraphs(repairedTranslatedText);
      const tgtSplitAfterMerge = splitTitleAndBodyParagraphs(curParasAfterMerge);
      const nextOffset = tgtSplitAfterMerge.hasTitle ? 1 : 0;

      if (tgtSplitAfterMerge.body.length > srcSplit.body.length && currentParagraphDelta > 0) {
        const aiAdditionBodyIndices = issues
          .filter(
            (iss) =>
              iss &&
              iss.source === 'ai_critique' &&
              iss.type === 'addition' &&
              iss.severity === 'critical' &&
              !iss.repaired &&
              typeof iss.paragraphIndex === 'number'
          )
          .map((iss) => (iss.paragraphIndex as number) - nextOffset)
          .filter((idx) => idx >= 0);

        const safeRemovals = detectSafeAdditionsToRemove({
          sourceBody: srcSplit.body,
          targetBody: tgtSplitAfterMerge.body,
          aiAdditionIndices: aiAdditionBodyIndices,
          glossary,
        });

        for (const rem of safeRemovals) {
          if (currentParagraphDelta <= 0) break;
          const latestSpans = scanParagraphSpans(repairedTranslatedText);
          const spanIdx = rem.targetBodyIndex + nextOffset;
          const targetSpan = latestSpans[spanIdx];
          if (!targetSpan) continue;

          let candidateRemoved: string;
          if (spanIdx === 0 && latestSpans.length > 1) {
            candidateRemoved = repairedTranslatedText.slice(latestSpans[1].start);
          } else if (spanIdx > 0) {
            const prevSpan = latestSpans[spanIdx - 1];
            candidateRemoved =
              repairedTranslatedText.slice(0, prevSpan.end) +
              repairedTranslatedText.slice(targetSpan.end);
          } else {
            continue;
          }

          const nextParity = analyzeStructureParity(sourceText, candidateRemoved);
          if (nextParity.paragraphCountDelta < currentParagraphDelta) {
            repairedTranslatedText = candidateRemoved;
            currentParagraphDelta = nextParity.paragraphCountDelta;
            removedAdditionCount++;
            removedAdditionSpanIndices.add(spanIdx);
          }
        }
      }
    }
  }

  // Pha sửa riêng tiêu đề (Feature 179 - H3): LUÔN chạy SAU các pha thân bài để giữ đúng offset span
  let repairedTitleCount = 0;
  const repairedTitleIssueIndices = new Set<number>();
  if (needsTitleRepair && !signal?.aborted) {
    const liveTitleDefects = checkChapterTitleIntegrity({
      sourceText: sourceText || '',
      translatedText: repairedTranslatedText,
      chapterTitle,
    });
    const postBodyTitle = extractChapterTitle(repairedTranslatedText);
    const explicitMissingFallback =
      liveTitleDefects.length === 0 &&
      hasExplicitSelectedTitleIssue &&
      !postBodyTitle &&
      Boolean(cleanDeterministicTitle);

    const isNumberMismatchOnTitle = liveTitleDefects[0]?.type === 'mistranslation';
    const liveNumberReconciledTitle =
      isNumberMismatchOnTitle && postBodyTitle && chineseTitleSeed
        ? (() => {
            const candidate = reconcileTranslatedChapterTitleNumber(postBodyTitle, chineseTitleSeed);
            return candidate !== postBodyTitle &&
              countHanCharacters(candidate) === 0 &&
              isCleanVietnameseChapterTitle(candidate)
              ? candidate
              : '';
          })()
        : '';

    if (
      (liveTitleDefects.length > 0 || explicitMissingFallback) &&
      (liveNumberReconciledTitle || cleanDeterministicTitle || (chineseTitleSeed && hasAiCreds))
    ) {
      let resolvedTitle = liveNumberReconciledTitle || cleanDeterministicTitle;
      if (!resolvedTitle && chineseTitleSeed && hasAiCreds) {
        const safeSeed = sanitizePromptInput(chineseTitleSeed)
          .replace(/[\r\n]+/g, ' ')
          .trim()
          .slice(0, 200);
        const latestSpansForCtx = scanParagraphSpans(repairedTranslatedText);
        const { entries: titleGlossary } = filterGlossaryForChapter(safeSeed, glossary || [], {
          includePinned: getIncludePinnedGlossaryPreference(),
        });
        const { systemInstruction, prompt, schema } = buildTargetedTitleRepairPayload({
          sourceTitle: safeSeed,
          currentTitleOrOpening: latestSpansForCtx[0]?.trimmed || '',
          relevantGlossary: titleGlossary,
          genre,
          tone,
          description,
        });
        try {
          const titleResponse =
            params.requestBudget && !params.requestBudget.canSpend(1)
              ? null
              : await callGeminiDirect({
                  apiKeys,
                  model,
                  prompt,
                  systemInstruction,
                  schema,
                  temperature: 0.2,
                  startKeyIndex: currentKeyIndex,
                  signal,
                  enableProactivePacing: true,
                  autoWaitForCooldown: true,
                  ...(onWaitStatus ? { onWaitStatus } : {}),
                  ...(params.requestBudget
                    ? params.requestBudget.buildProviderHooks('repair', 'paragraph_mismatch')
                    : {}),
                });
          if (!titleResponse) {
            throw new Error('CHAPTER_BUDGET_EXHAUSTED');
          }
          if (typeof titleResponse.successKeyIndex === 'number') {
            currentKeyIndex = titleResponse.successKeyIndex;
          }
          const parsedTitle = parseGeminiStructuredResponse<TargetedTitleRepairAiResponse>(
            titleResponse.text,
            {
              validator: isTargetedTitleRepairResponse,
              contextName: 'targetedTitleRepair',
            }
          );
          const candidateTitle = stripTitleDecorators(
            normalizeTranslatedPunctuation(stripParagraphAnchors(parsedTitle.repairedTitle))
              .replace(/[\r\n]+/g, ' ')
              .trim()
          );
          const reconciledCandidate =
            candidateTitle && chineseTitleSeed
              ? reconcileTranslatedChapterTitleNumber(candidateTitle, chineseTitleSeed)
              : candidateTitle;
          if (
            reconciledCandidate &&
            countHanCharacters(reconciledCandidate) === 0 &&
            isCleanVietnameseChapterTitle(reconciledCandidate)
          ) {
            resolvedTitle = reconciledCandidate;
          }
        } catch (titleErr: any) {
          if (isChapterBudgetExhaustedError(titleErr)) {
            // Cạn ngân sách: bỏ qua sửa tiêu đề tự động, giữ nguyên tiêu đề hiện có
          } else if (titleErr?.name === 'AbortError' || signal?.aborted || isQuotaExhaustedError(titleErr)) {
            throw titleErr;
          }
        }
      }

      if (resolvedTitle) {
        const latestSpans = scanParagraphSpans(repairedTranslatedText);
        const isHanLeakOnTitle = liveTitleDefects[0]?.type === 'raw_leak';
        const replaceInPlace = isHanLeakOnTitle || isNumberMismatchOnTitle;
        if (replaceInPlace && latestSpans.length > 0 && isChapterTitleLine(latestSpans[0].trimmed)) {
          repairedTranslatedText =
            repairedTranslatedText.slice(0, latestSpans[0].start) +
            resolvedTitle +
            repairedTranslatedText.slice(latestSpans[0].end);
          repairedTitleCount = 1;
        } else if (!replaceInPlace) {
          repairedTranslatedText =
            latestSpans.length > 0
              ? `${resolvedTitle}\n\n${repairedTranslatedText.trimStart()}`
              : resolvedTitle;
          repairedTitleCount = 1;
        }

        if (repairedTitleCount > 0) {
          issues.forEach((issue, idx) => {
            if (!issue || issue.repaired) return;
            if (isTitleDefectIssue(issue) || (line0IsHanTitle && issue.type === 'raw_leak' && issue.paragraphIndex === 0)) {
              repairedTitleIssueIndices.add(idx);
            }
          });
        }
      }
    }
  }

  // Bảo vệ tiêu đề sạch vốn có nếu sửa thân bài vô tình làm rơi dòng đầu
  const initialTitle = extractChapterTitle(translatedText || '');
  if (initialTitle && countHanCharacters(initialTitle) === 0) {
    repairedTranslatedText = ensureChapterTitlePreserved(translatedText, repairedTranslatedText);
  }

  const parityRestoredByOmissionRecovery = recoveredOmissionCount > 0 && currentParagraphDelta === 0;
  const parityRestoredByAdditionRepair = removedAdditionCount > 0 && currentParagraphDelta === 0;
  const updatedIssues: DirectQaCritiqueIssue[] = issues.map((issue, idx) => {
    if (repairedTitleIssueIndices.has(idx)) {
      return { ...issue, repaired: true };
    }
    if (issue && isTitleDefectIssue(issue)) {
      return { ...issue };
    }
    if (recoveredOmissionIssueIndices.has(idx)) {
      return { ...issue, repaired: true };
    }
    if (
      parityRestoredByOmissionRecovery &&
      issue &&
      issue.type === 'omission' &&
      issue.severity === 'critical'
    ) {
      return { ...issue, repaired: true };
    }
    if (
      parityRestoredByAdditionRepair &&
      issue &&
      issue.type === 'addition' &&
      issue.severity === 'critical'
    ) {
      return { ...issue, repaired: true };
    }
    if (
      issue &&
      issue.type === 'addition' &&
      typeof issue.paragraphIndex === 'number' &&
      removedAdditionSpanIndices.has(issue.paragraphIndex)
    ) {
      return { ...issue, repaired: true };
    }
    if (
      issue &&
      typeof issue.paragraphIndex === 'number' &&
      repairedSet.has(issue.paragraphIndex)
    ) {
      return { ...issue, repaired: true };
    }
    return { ...issue };
  });

  return {
    repairedTranslatedText: stripParagraphAnchors(repairedTranslatedText),
    updatedIssues,
    repairedParagraphIndices,
    rejectedParagraphIndices,
    ...(Object.keys(rejectionReasons).length > 0 ? { rejectionReasons } : {}),
    ...(recoveredOmissionCount > 0 ? { recoveredOmissionCount } : {}),
    ...(removedAdditionCount > 0 ? { removedAdditionCount } : {}),
    ...(repairedTitleCount > 0 ? { repairedTitleCount } : {}),
    successKeyIndex: currentKeyIndex,
  };
}
