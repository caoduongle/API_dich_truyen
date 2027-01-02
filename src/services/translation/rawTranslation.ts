/**
 * Raw Translation Service (Phase 1)
 * Dịch thô sơ khởi và trích xuất thực thể/nhân vật từ văn bản tiếng Trung sang tiếng Việt
 */

import { callGeminiDirect } from '../directGeminiClient';
import { buildRawTranslationPayload } from '../ai/prompts';
import {
  parseGeminiStructuredResponseWithState,
  isRawTranslationResponse,
  RawTranslationResponse,
  separateChapterTitleAndBody,
  stripDuplicatedContinuityOverlap,
  validateTranslationOutput,
  calculateChineseCharRatio,
  countChineseCharacters,
  countParagraphs,
  splitTextAdaptively,
  splitTextByParagraphBalance,
  DiscoveredEntity,
  validateDiscoveredEntity,
  isChapterTitleLine,
} from '../../lib/text';
import { validateAndSnapBackEntities } from '../../lib/sinoNormalize';
import {
  buildFallbackVietnameseTitle,
  ensureChapterNumberMatchesSource,
} from '../../lib/chapterTitle';
import { patchLeftoverGlossaryTerms, substituteGlossaryTermsSafely } from '../../lib/glossaryMatch';
import { GlossaryItem } from '../../types';
import {
  DirectRawTranslationParams,
  DirectRawTranslationResult,
  TranslationFailureCause,
} from './types';
import {
  classifyTranslationOutcome,
  createLinkedAbortScope,
  isNonSplittableInfrastructureError,
} from './translationValidation';
import { RATE_LIMIT_RECOVERY_CONFIG, REQUEST_EFFICIENCY_CONFIG } from '../../config/constants';
import {
  computePreSplitPartCount,
  isChapterBudgetExhaustedError,
} from './requestBudget';
import {
  normalizeTranslatedPunctuation,
  realignParagraphStructure,
  splitParagraphsPreservingOrder,
  validateStrictStructureParity,
} from './structureParity';
import {
  encodeAnchoredParagraphs,
  parseAnchoredParagraphs,
  stripParagraphAnchors,
} from './paragraphAnchor';
import { mapWithConcurrencyLimit } from '../../lib/concurrency';
import {
  createEmptyTelemetry,
  mergeBranchTelemetry,
  recordSplitEvent,
} from './telemetry';
import {
  assertSourceSplitCoverage,
  detectCrossBlockDuplicationInMergedText,
  detectCrossChunkOverwrite,
} from './chunkMergeIntegrity';

const LEFTOVER_HAN_SEQ_RE = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]{2,}/;

class SurgicalRawRecoveryError extends Error {
  readonly kind: 'missing_anchor' | 'leftover_han' | 'duplicate_block';
  readonly sourceParagraphs: string[];
  readonly slotsByIndex: Record<number, string>;
  readonly repairIndices: number[];
  readonly discoveredEntities: DiscoveredEntity[];
  readonly successKeyIndex: number;

  constructor(
    message: string,
    payload: {
      kind: 'missing_anchor' | 'leftover_han' | 'duplicate_block';
      sourceParagraphs: string[];
      slotsByIndex: Record<number, string>;
      repairIndices: number[];
      discoveredEntities: DiscoveredEntity[];
      successKeyIndex: number;
    }
  ) {
    super(message);
    this.name = 'SurgicalRawRecoveryError';
    this.kind = payload.kind;
    this.sourceParagraphs = payload.sourceParagraphs;
    this.slotsByIndex = payload.slotsByIndex;
    this.repairIndices = payload.repairIndices;
    this.discoveredEntities = payload.discoveredEntities;
    this.successKeyIndex = payload.successKeyIndex;
  }
}

function sliceRawSourceChunks(
  fullText: string,
  fullRawSource: string | undefined,
  chunks: string[]
): Array<string | undefined> {
  if (!fullRawSource) return chunks.map(() => undefined);
  const processedParas = splitParagraphsPreservingOrder(fullText);
  const rawParas = splitParagraphsPreservingOrder(fullRawSource);
  if (
    processedParas.length === 0 ||
    processedParas.length !== rawParas.length ||
    chunks.length > processedParas.length
  ) {
    return chunks.map(() => undefined);
  }
  let cursor = 0;
  return chunks.map((chunk) => {
    const count = splitParagraphsPreservingOrder(chunk).length;
    const sliced = rawParas.slice(cursor, cursor + count);
    cursor += count;
    return count > 0 && sliced.length === count ? sliced.join('\n\n') : undefined;
  });
}

async function reconcileAndVerifyMergedRawChunks(options: {
  chunks: string[];
  rawChunkSlices: Array<string | undefined>;
  translatedChunks: string[];
  params: DirectRawTranslationParams;
  lastSuccessKey: number;
  anyPartial: boolean;
  isPreSplitMerge: boolean;
  retryDepth: number;
  effectiveMaxDepth: number;
  getRemainingDeadlineMs: () => number | undefined;
}): Promise<{
  resolvedChunks: string[];
  lastSuccessKey: number;
  isPartial: boolean;
  discoveredEntities: DiscoveredEntity[];
}> {
  const {
    chunks,
    rawChunkSlices,
    params,
    isPreSplitMerge,
    retryDepth,
    effectiveMaxDepth,
    getRemainingDeadlineMs,
  } = options;
  const resolvedChunks = [...options.translatedChunks];
  let keyIdx = options.lastSuccessKey;
  let partialFlag = options.anyPartial;
  const extraEntities: DiscoveredEntity[] = [];

  // Bước 1: Chạy detectCrossChunkOverwrite TRƯỚC khi cắt overlap ranh giới để không che lấp lỗi ghi đè [C, C]
  let check = detectCrossChunkOverwrite({
    sourceChunks: chunks,
    outputChunks: resolvedChunks,
    glossary: params.glossary,
  });

  if (check.hasOverwrite && !params.signal?.aborted) {
    const anomaly = check.anomalies[0];
    const candidates = anomaly.suspectIndices;
    let callsUsed = 0;
    let recovered = false;

    for (const slotIdx of candidates) {
      if (callsUsed >= 2 || params.signal?.aborted) break;
      if (params.requestBudget && !params.requestBudget.canSpend(1)) {
        partialFlag = true;
        break;
      }
      const remMs = getRemainingDeadlineMs();
      if (typeof remMs === 'number' && remMs <= 150) break;

      callsUsed++;
      try {
        const retryRes = await callRawDirectCore(
          {
            ...params,
            text: chunks[slotIdx],
            rawSourceText: rawChunkSlices[slotIdx],
            glossary: [...(params.glossary || [])],
            startKeyIndex: keyIdx,
            isRetry: true,
            surgicalAttempted: true,
            continuity: undefined,
            cumulativeTimeoutMs: remMs,
          },
          'chunk_overwrite'
        );
        const candidateChunks = [...resolvedChunks];
        candidateChunks[slotIdx] = retryRes.rawTranslation;
        const nextCheck = detectCrossChunkOverwrite({
          sourceChunks: chunks,
          outputChunks: candidateChunks,
          glossary: params.glossary,
        });
        if (nextCheck.anomalies.length < check.anomalies.length) {
          resolvedChunks[slotIdx] = retryRes.rawTranslation;
          keyIdx = retryRes.successKeyIndex;
          if (retryRes.discoveredEntities?.length) {
            extraEntities.push(...retryRes.discoveredEntities);
          }
          check = nextCheck;
        }
      } catch (retryErr: unknown) {
        if (isChapterBudgetExhaustedError(retryErr)) {
          partialFlag = true;
          break;
        }
        if (isNonSplittableInfrastructureError(retryErr)) {
          throw retryErr;
        }
      }

      if (!check.hasOverwrite) {
        recovered = true;
        break;
      }
    }

    // Nếu vẫn trùng lặp sau tối đa 2 lượt phục hồi cô lập: chia sâu THỰC SỰ RIÊNG slot lỗi 1 lần, không kéo sập nhánh sạch
    if (!recovered && check.hasOverwrite && !params.signal?.aborted) {
      const targetSlot = check.anomalies[0].primarySuspectIndex;
      const remMs = getRemainingDeadlineMs();
      const subChunks = splitTextAdaptively(chunks[targetSlot], 2);
      const canSplitSlot =
        (!params.requestBudget || params.requestBudget.canSpend(1)) &&
        retryDepth < effectiveMaxDepth &&
        subChunks.length > 1 &&
        (remMs === undefined || remMs > 200);

      if (canSplitSlot) {
        try {
          assertSourceSplitCoverage(chunks[targetSlot], subChunks, 'raw-overwrite-slot-split');
          const subRawSlices = sliceRawSourceChunks(
            chunks[targetSlot],
            rawChunkSlices[targetSlot],
            subChunks
          );
          const subResults = await mapWithConcurrencyLimit(
            subChunks,
            RATE_LIMIT_RECOVERY_CONFIG.DEFAULT_RESCUE_SPLIT_CONCURRENCY,
            async (subChunk, subIdx) => {
              const staggeredKey =
                Array.isArray(params.apiKeys) && params.apiKeys.length > 0
                  ? (keyIdx + subIdx) % params.apiKeys.length
                  : keyIdx;
              return rawWithContentSplitDirect(
                {
                  ...params,
                  text: subChunk,
                  rawSourceText: subRawSlices[subIdx],
                  glossary: [...(params.glossary || [])],
                  startKeyIndex: staggeredKey,
                  isRetry: true,
                  continuity: undefined,
                  cumulativeTimeoutMs: getRemainingDeadlineMs(),
                  concurrencyLimit: RATE_LIMIT_RECOVERY_CONFIG.DEFAULT_RESCUE_SPLIT_CONCURRENCY,
                },
                retryDepth + 1,
                true,
                'chunk_overwrite'
              );
            }
          );
          const deeperText = subResults.map((r) => r.rawTranslation).join('\n\n').trim();
          const candidateChunks = [...resolvedChunks];
          candidateChunks[targetSlot] = deeperText;
          const nextCheck = detectCrossChunkOverwrite({
            sourceChunks: chunks,
            outputChunks: candidateChunks,
            glossary: params.glossary,
          });
          if (nextCheck.anomalies.length < check.anomalies.length) {
            resolvedChunks[targetSlot] = deeperText;
            const lastSubKey =
              subResults.findLast((r) => !r.isPartial)?.successKeyIndex ??
              subResults[subResults.length - 1]?.successKeyIndex;
            if (typeof lastSubKey === 'number') {
              keyIdx = lastSubKey;
            }
            if (subResults.some((r) => r.isPartial)) {
              partialFlag = true;
            }
            for (const subRes of subResults) {
              if (subRes.discoveredEntities?.length) {
                extraEntities.push(...subRes.discoveredEntities);
              }
            }
            check = nextCheck;
          }
        } catch (deepErr: unknown) {
          if (isChapterBudgetExhaustedError(deepErr)) {
            partialFlag = true;
          } else if (isNonSplittableInfrastructureError(deepErr)) {
            throw deepErr;
          } else {
            partialFlag = true;
          }
        }
      }

      if (check.hasOverwrite) {
        // Giữ nguyên các nhánh anh em sạch; đánh dấu partial để hậu kiểm tất định gắn cảnh báo repetition
        partialFlag = true;
      }
    }
  }

  // Bước 2: Sau khi đã xác nhận không bị ghi đè, mới cắt đoạn lặp ngữ cảnh nối tiếp ở ranh giới pre-split
  if (isPreSplitMerge) {
    for (let i = 1; i < resolvedChunks.length; i++) {
      if (countParagraphs(resolvedChunks[i]) > countParagraphs(chunks[i])) {
        const prevTail = buildContinuityTail(resolvedChunks[i - 1], 500);
        if (prevTail) {
          resolvedChunks[i] = stripDuplicatedContinuityOverlap(resolvedChunks[i], prevTail);
        }
      }
    }
  }

  return {
    resolvedChunks,
    lastSuccessKey: keyIdx,
    isPartial: partialFlag,
    discoveredEntities: extraEntities,
  };
}

function buildContinuityTail(text: string | undefined, maxChars: number): string {
  if (!text || !text.trim()) return '';
  const tail = text
    .replace(/\r\n/g, '\n')
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(-2)
    .join('\n\n');
  return tail.length > maxChars ? tail.slice(-maxChars) : tail;
}

/**
 * Tầng Cứu nguy: Thay thế các thuật ngữ và chữ Hán bằng bản dịch từ điển hoặc phiên âm Hán-Việt
 */
export function fallbackSinoVietnameseLine(
  line: string,
  glossary: GlossaryItem[] = []
): string {
  const unbracketed = (line || '').replace(/\[([^\]]+)\]/g, '$1');
  const lines = unbracketed.split('\n');
  const firstNonEmptyIdx = lines.findIndex((l) => l.trim().length > 0);
  const hasChineseHeader =
    firstNonEmptyIdx >= 0 &&
    isChapterTitleLine(lines[firstNonEmptyIdx].trim()) &&
    countChineseCharacters(lines[firstNonEmptyIdx].trim()) > 0;
  const headerReplacement = hasChineseHeader
    ? buildFallbackVietnameseTitle(lines[firstNonEmptyIdx].trim(), 1)
    : null;

  if (!Array.isArray(glossary) || glossary.length === 0) {
    if (headerReplacement !== null && firstNonEmptyIdx >= 0) {
      lines[firstNonEmptyIdx] = headerReplacement;
      return lines.join('\n');
    }
    return unbracketed;
  }

  const normalizedGlossary = glossary.map((g) => ({
    ...g,
    vietnamese: (g.vietnamese || g.pinyin || '').trim(),
  }));

  const { substitutedText } = substituteGlossaryTermsSafely(unbracketed, normalizedGlossary, {
    minHanLength: 2,
  });

  const rescued = substitutedText.replace(/\[([^\]]+)\]/g, '$1');
  if (headerReplacement !== null && firstNonEmptyIdx >= 0) {
    const rescuedLines = rescued.split('\n');
    if (firstNonEmptyIdx < rescuedLines.length) {
      rescuedLines[firstNonEmptyIdx] = headerReplacement;
      return rescuedLines.join('\n');
    }
  }
  return rescued;
}

/**
 * Gọi Gemini API đơn lẻ cho 1 khối văn bản dịch thô
 */
export async function callRawDirectCore(
  params: DirectRawTranslationParams,
  callerRecoveryCause?: TranslationFailureCause
): Promise<DirectRawTranslationResult> {
  const {
    text,
    genre,
    tone,
    glossary,
    apiKeys,
    model,
    startKeyIndex = 0,
    description,
    enableSegmentTranslation,
    signal,
    isRetry,
  } = params;

  if (!text || !text.trim()) {
    throw new Error('Văn bản cần dịch không được để trống.');
  }

  // Chế độ dịch theo từng câu/dòng độc lập
  if (enableSegmentTranslation) {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const translatedParagraphs: string[] = [];
    let currentKeyIdx = startKeyIndex;
    const discoveredEntitiesAll: DiscoveredEntity[] = [];

    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
      const line = lines[lineIdx];
      if (!line) continue;
      const lineContinuity =
        lineIdx > 0
          ? {
              previousSourceTail: buildContinuityTail(lines[lineIdx - 1], 350),
              previousTranslationTail: buildContinuityTail(
                translatedParagraphs[translatedParagraphs.length - 1],
                500
              ),
              sourceKind: 'previous-chunk' as const,
            }
          : params.continuity;

      const res = await translateRawDirect({
        ...params,
        text: line,
        enableSegmentTranslation: false,
        startKeyIndex: currentKeyIdx,
        ...(lineContinuity ? { continuity: lineContinuity } : {}),
      });
      translatedParagraphs.push(res.rawTranslation);
      currentKeyIdx = res.successKeyIndex;
      if (Array.isArray(res.discoveredEntities)) {
        discoveredEntitiesAll.push(...res.discoveredEntities);
      }
    }

    return {
      rawTranslation: translatedParagraphs.join('\n\n'),
      discoveredEntities: discoveredEntitiesAll,
      successKeyIndex: currentKeyIdx,
    };
  }

  const sourceEncoding = encodeAnchoredParagraphs(text);
  const shouldUseAnchors = params.useParagraphAnchors !== false && sourceEncoding.expectedCount >= 2;

  const { systemInstruction, prompt, schema } = buildRawTranslationPayload({
    text,
    rawSourceText: params.rawSourceText,
    genre,
    tone,
    description,
    glossary,
    isRetry,
    useParagraphAnchors: shouldUseAnchors,
    ...(params.continuity ? { continuity: params.continuity } : {}),
  });

  const response = await callGeminiDirect({
    apiKeys,
    model,
    prompt,
    systemInstruction,
    schema,
    temperature: 0.3,
    startKeyIndex,
    signal,
    enableProactivePacing: true,
    autoWaitForCooldown: true,
    ...(params.onWaitStatus ? { onWaitStatus: params.onWaitStatus } : {}),
    ...(params.requestBudget
      ? params.requestBudget.buildProviderHooks('raw', callerRecoveryCause)
      : {}),
  });

  const parseResult = parseGeminiStructuredResponseWithState<RawTranslationResponse>(response.text, {
    validator: isRawTranslationResponse,
    contextName: 'rawTranslation',
  });

  if (parseResult.state === 'SCHEMA_INVALID') {
    throw new Error('Dữ liệu JSON từ AI trong ngữ cảnh [rawTranslation] không thỏa mãn cấu trúc yêu cầu.');
  }

  let finalRawTranslation = '';
  let finalDiscoveredEntitiesRaw: unknown[] = [];

  if (parseResult.state === 'VALID' && parseResult.data) {
    const parsed = parseResult.data;
    finalRawTranslation = parsed.rawTranslation || '';

    if (!finalRawTranslation || finalRawTranslation.trim() === '') {
      const altKey = parsed.translation || parsed.text || parsed.vietnamese || parsed.output || parsed.raw_translation;
      if (altKey && altKey.trim() !== '') {
        finalRawTranslation = altKey;
      }
    }

    if (Array.isArray(parsed.discoveredEntities)) {
      finalDiscoveredEntitiesRaw = parsed.discoveredEntities;
    }
  } else if (parseResult.state === 'PARSE_FAILED') {
    // Chỉ khi phản hồi KHÔNG phải là JSON (văn bản thuần prose từ model không hỗ trợ JSON schema)
    // thì mới cứu nguy bằng response.text nếu thỏa mãn điều kiện độ dài và không chứa syntax JSON
    const trimmedText = (response.text || '').trim();
    if (
      trimmedText.length > 30 &&
      !trimmedText.startsWith('{') &&
      !trimmedText.startsWith('[') &&
      !trimmedText.includes('"rawTranslation"') &&
      !trimmedText.includes('"translation"')
    ) {
      finalRawTranslation = response.text;
    } else {
      throw new Error('Không thể phân tích dữ liệu JSON trả về từ AI trong ngữ cảnh [rawTranslation].');
    }
  }

  let finalDiscoveredEntities = validateAndSnapBackEntities(finalDiscoveredEntitiesRaw, params.rawSourceText || text);
  const normalizedEntities: DiscoveredEntity[] = finalDiscoveredEntities
    .map((ent) => validateDiscoveredEntity(ent))
    .filter((ent): ent is DiscoveredEntity => ent !== null);

  // Giải mã & gỡ sạch nhãn neo <<Pk>> trước khi tách tiêu đề chương và chuẩn hóa dấu câu
  const anchorParsed = parseAnchoredParagraphs(finalRawTranslation, sourceEncoding.expectedCount);
  if (anchorParsed.usedAnchors) {
    const maxMissingSurgical = Math.min(8, Math.max(3, Math.floor(sourceEncoding.expectedCount * 0.08)));
    if (
      anchorParsed.missingIndices.length >= 1 &&
      anchorParsed.missingIndices.length <= maxMissingSurgical &&
      !params.surgicalAttempted &&
      shouldUseAnchors
    ) {
      throw new SurgicalRawRecoveryError(
        `PARAGRAPH_STRUCTURE_DIVERGENCE: Thiếu ${anchorParsed.missingIndices.length} đoạn neo trong phản hồi dịch thô.`,
        {
          kind: 'missing_anchor',
          sourceParagraphs: sourceEncoding.sourceParagraphs,
          slotsByIndex: anchorParsed.paragraphsByIndex,
          repairIndices: anchorParsed.missingIndices,
          discoveredEntities: normalizedEntities,
          successKeyIndex: response.successKeyIndex,
        }
      );
    }
    if (anchorParsed.missingIndices.length === 0 && anchorParsed.paragraphs.length > 0) {
      finalRawTranslation = anchorParsed.paragraphs.join('\n\n');
    } else {
      finalRawTranslation = stripParagraphAnchors(finalRawTranslation);
    }
  } else {
    finalRawTranslation = stripParagraphAnchors(finalRawTranslation);
  }

  finalRawTranslation = separateChapterTitleAndBody(finalRawTranslation);
  finalRawTranslation = ensureChapterNumberMatchesSource(
    params.rawSourceText || text,
    finalRawTranslation
  );
  finalRawTranslation = stripDuplicatedContinuityOverlap(
    finalRawTranslation,
    params.continuity?.previousTranslationTail
  );
  finalRawTranslation = normalizeTranslatedPunctuation(finalRawTranslation);
  finalRawTranslation = realignParagraphStructure(text, finalRawTranslation);

  // Feature 185 (FR-008): Vá trực tiếp chữ Hán còn sót khớp 100% mục trong từ điển (0 request) trước kiểm định
  if (countChineseCharacters(finalRawTranslation) > 0 && Array.isArray(glossary) && glossary.length > 0) {
    const patchRes = patchLeftoverGlossaryTerms(finalRawTranslation, glossary);
    if (patchRes.patchedCount > 0) {
      finalRawTranslation = patchRes.patchedText;
    }
  }

  try {
    validateTranslationOutput(finalRawTranslation);
  } catch (valErr: any) {
    const errMsg = valErr?.message || '';
    if (
      !params.surgicalAttempted &&
      errMsg.includes('UNTRANSLATED_CHINESE_LEFTOVER') &&
      sourceEncoding.expectedCount >= 4
    ) {
      const draftParas = splitParagraphsPreservingOrder(finalRawTranslation);
      if (draftParas.length === sourceEncoding.expectedCount) {
        const defectiveIndices: number[] = [];
        for (let idx = 0; idx < draftParas.length; idx++) {
          const para = draftParas[idx];
          const ratio = calculateChineseCharRatio(para);
          if (
            (para.length >= 20 && ratio > 0.1) ||
            (para.length >= 10 && ratio > 0.3) ||
            LEFTOVER_HAN_SEQ_RE.test(para)
          ) {
            defectiveIndices.push(idx);
          }
        }
        const maxLeftoverSurgical = Math.min(8, Math.max(4, Math.floor(sourceEncoding.expectedCount * 0.12)));
        if (
          defectiveIndices.length >= 1 &&
          defectiveIndices.length <= maxLeftoverSurgical &&
          defectiveIndices.length / draftParas.length <= 0.4 &&
          (draftParas.length >= 6 || anchorParsed.usedAnchors)
        ) {
          const slotsByIndex: Record<number, string> = {};
          draftParas.forEach((p, idx) => {
            slotsByIndex[idx] = p;
          });
          throw new SurgicalRawRecoveryError(errMsg, {
            kind: 'leftover_han',
            sourceParagraphs: sourceEncoding.sourceParagraphs,
            slotsByIndex,
            repairIndices: defectiveIndices,
            discoveredEntities: normalizedEntities,
            successKeyIndex: response.successKeyIndex,
          });
        }
      }
    }
    throw valErr;
  }

  if (!isRetry || anchorParsed.usedAnchors) {
    try {
      validateStrictStructureParity(text, finalRawTranslation);
    } catch (parityErr: any) {
      const msg = parityErr?.message || '';
      if (msg.includes('PARAGRAPH_STRUCTURE_DIVERGENCE')) {
        const srcParas = splitParagraphsPreservingOrder(text);
        const tgtParas = splitParagraphsPreservingOrder(finalRawTranslation);
        const srcCount = countParagraphs(text);
        const tgtCount = countParagraphs(finalRawTranslation);
        const delta = Math.abs(srcCount - tgtCount);
        const minHealthyLength = Math.max(200, Math.round(text.trim().length * 0.8));
        const hasTitlePreserved =
          !isChapterTitleLine(srcParas[0] || '') ||
          (tgtParas.length > 0 && isChapterTitleLine(tgtParas[0]));
        const maxAllowedDelta =
          srcCount >= 15
            ? Math.min(8, Math.floor(srcCount * 0.08))
            : srcCount >= 12
              ? 2
              : srcCount >= 8
                ? 1
                : 0;
        const canTolerateMinorVariance =
          maxAllowedDelta > 0 &&
          delta <= maxAllowedDelta &&
          hasTitlePreserved &&
          finalRawTranslation.trim().length >= minHealthyLength &&
          countChineseCharacters(finalRawTranslation) === 0;
        if (!canTolerateMinorVariance) {
          throw parityErr;
        }
      } else {
        throw parityErr;
      }
    }
  }

  // Phát hiện lặp nguyên khối giữa các neo <<Pk>> hoặc các đoạn có nguyên tác khác nhau (Feature 184)
  const dupAnomalies = detectCrossBlockDuplicationInMergedText(text, finalRawTranslation, glossary);
  if (dupAnomalies.length > 0) {
    const dupIndices = Array.from(
      new Set([
        ...(anchorParsed.usedAnchors ? anchorParsed.duplicateIndices : []),
        ...dupAnomalies.map((a) => a.primarySuspectParagraphIndex),
      ])
    )
      .filter((idx) => idx >= 0 && idx < sourceEncoding.expectedCount)
      .sort((a, b) => a - b);

    const draftParas = splitParagraphsPreservingOrder(finalRawTranslation);
    if (
      !params.surgicalAttempted &&
      sourceEncoding.expectedCount >= 3 &&
      draftParas.length === sourceEncoding.expectedCount &&
      dupIndices.length >= 1 &&
      dupIndices.length <= 4
    ) {
      const slotsByIndex: Record<number, string> = {};
      draftParas.forEach((p, idx) => {
        slotsByIndex[idx] = p;
      });
      throw new SurgicalRawRecoveryError(
        `CHUNK_OVERWRITE_DETECTED: Phát hiện ${dupAnomalies.length} cặp đoạn bị lặp nguyên khối bất thường.`,
        {
          kind: 'duplicate_block',
          sourceParagraphs: sourceEncoding.sourceParagraphs,
          slotsByIndex,
          repairIndices: dupIndices,
          discoveredEntities: normalizedEntities,
          successKeyIndex: response.successKeyIndex,
        }
      );
    }

    throw new Error(
      `CHUNK_OVERWRITE_DETECTED: Phát hiện ${dupAnomalies.length} cặp đoạn bị lặp nguyên khối bất thường trong bản dịch thô.`
    );
  }

  return {
    rawTranslation: stripParagraphAnchors(finalRawTranslation),
    discoveredEntities: normalizedEntities,
    successKeyIndex: response.successKeyIndex,
  };
}

/**
 * Dịch thô phân đoạn thích ứng đệ quy (Divide & Conquer) khi gặp phản hồi rỗng, bộ lọc an toàn hoặc sót chữ Hán
 */
export async function rawWithContentSplitDirect(
  params: DirectRawTranslationParams,
  retryDepth = 0,
  isPreSplit = false,
  recoveryCause?: TranslationFailureCause
): Promise<DirectRawTranslationResult> {
  const { text, apiKeys, startKeyIndex = 0, onSplitRetry } = params;

  if (params.signal?.aborted) {
    const abortErr = new Error('Quá trình dịch đã bị hủy bởi người dùng.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  const callStartTime = Date.now();
  let accumulatedWaitMs = 0;
  const wrappedOnWaitStatus: DirectRawTranslationParams['onWaitStatus'] = (info) => {
    if (typeof info.waitMs === 'number' && info.waitMs > 0) {
      accumulatedWaitMs += info.waitMs;
    }
    params.onWaitStatus?.(info);
  };
  const paramsWithWaitTracking: DirectRawTranslationParams = {
    ...params,
    onWaitStatus: wrappedOnWaitStatus,
  };
  const getActiveElapsedMs = () => Math.max(0, Date.now() - callStartTime - accumulatedWaitMs);

  const preSplitPlan =
    retryDepth === 0 && !isPreSplit
      ? computePreSplitPartCount({
          sourceText: text,
          model: params.model,
          stage: 'raw',
          maxBudgetAllowed: params.requestBudget
            ? params.requestBudget.getSnapshot().remainingRequests
            : undefined,
        })
      : { parts: 1, drivenByParagraphs: false };
  if (retryDepth === 0 && !isPreSplit && preSplitPlan.parts > 1) {
    const chunks = preSplitPlan.drivenByParagraphs
      ? splitTextByParagraphBalance(text, preSplitPlan.parts)
      : splitTextAdaptively(text, preSplitPlan.parts);
    if (chunks.length > 1) {
      assertSourceSplitCoverage(text, chunks, 'raw-pre-split');
      const rawChunkSlices = sliceRawSourceChunks(text, params.rawSourceText, chunks);
      const preSplitScope = createLinkedAbortScope(params.signal);
      const preSplitConcurrency =
        params.concurrencyLimit ?? RATE_LIMIT_RECOVERY_CONFIG.DEFAULT_RESCUE_SPLIT_CONCURRENCY;
      let firstFatalError: unknown = null;

      let results: DirectRawTranslationResult[];
      try {
        results = await mapWithConcurrencyLimit(
          chunks,
          preSplitConcurrency,
          async (chunk, i) => {
            if (preSplitScope.signal.aborted) {
              const abortErr = new Error('Quá trình dịch đã bị hủy bởi người dùng.');
              abortErr.name = 'AbortError';
              throw abortErr;
            }

            const elapsed = getActiveElapsedMs();
            const remainingDeadlineMs = typeof params.cumulativeTimeoutMs === 'number'
              ? Math.max(0, params.cumulativeTimeoutMs - elapsed)
              : undefined;

            const staggeredKey = Array.isArray(apiKeys) && apiKeys.length > 0
              ? (startKeyIndex + i) % apiKeys.length
              : startKeyIndex;

            const chunkContinuity =
              i > 0
                ? {
                    previousSourceTail: buildContinuityTail(chunks[i - 1], 350),
                    sourceKind: 'previous-chunk' as const,
                  }
                : params.continuity;

            try {
              return await rawWithContentSplitDirect(
                {
                  ...paramsWithWaitTracking,
                  signal: preSplitScope.signal,
                  glossary: [...(paramsWithWaitTracking.glossary || [])],
                  concurrencyLimit: RATE_LIMIT_RECOVERY_CONFIG.DEFAULT_RESCUE_SPLIT_CONCURRENCY,
                  text: chunk,
                  rawSourceText: rawChunkSlices[i],
                  startKeyIndex: staggeredKey,
                  cumulativeTimeoutMs: remainingDeadlineMs,
                  ...(chunkContinuity ? { continuity: chunkContinuity } : { continuity: undefined }),
                },
                0,
                true
              );
            } catch (branchErr: unknown) {
              if (
                !firstFatalError &&
                isNonSplittableInfrastructureError(branchErr) &&
                (branchErr as { name?: string })?.name !== 'AbortError'
              ) {
                firstFatalError = branchErr;
              }
              preSplitScope.abort(branchErr);
              throw branchErr;
            }
          }
        );
      } catch (err) {
        throw firstFatalError ?? err;
      } finally {
        preSplitScope.dispose();
      }

      const translatedChunks = results.map((r) => r.rawTranslation);
      const discoveredEntitiesAll = results.flatMap((r) => r.discoveredEntities || []);
      const anyPartial = results.some((r) => r.isPartial);
      const anyBudgetExhausted =
        results.some((r) => r.budgetExhausted) || Boolean(params.requestBudget?.isExhausted());
      const lastSuccessKey = results.findLast((r) => !r.isPartial)?.successKeyIndex ?? results[results.length - 1].successKeyIndex;

      const preSplitMaxDepth = Math.min(4, Math.max(1, params.maxDepth ?? 3));

      const reconciled = await reconcileAndVerifyMergedRawChunks({
        chunks,
        rawChunkSlices,
        translatedChunks,
        params: paramsWithWaitTracking,
        lastSuccessKey,
        anyPartial,
        isPreSplitMerge: true,
        retryDepth,
        effectiveMaxDepth: preSplitMaxDepth,
        getRemainingDeadlineMs: () =>
          typeof params.cumulativeTimeoutMs === 'number'
            ? Math.max(0, params.cumulativeTimeoutMs - getActiveElapsedMs())
            : undefined,
      });

      let accumulatedTelemetry = createEmptyTelemetry();
      for (const res of results) {
        accumulatedTelemetry = mergeBranchTelemetry(accumulatedTelemetry, res.telemetry);
      }
      accumulatedTelemetry.executionDurationMs = Date.now() - callStartTime;

      return {
        rawTranslation: ensureChapterNumberMatchesSource(
          params.rawSourceText || text,
          stripParagraphAnchors(separateChapterTitleAndBody(reconciled.resolvedChunks.join('\n\n').trim()))
        ),
        discoveredEntities: [...discoveredEntitiesAll, ...reconciled.discoveredEntities],
        successKeyIndex: reconciled.lastSuccessKey,
        isPartial: reconciled.isPartial,
        ...(anyBudgetExhausted ? { budgetExhausted: true } : {}),
        telemetry: accumulatedTelemetry,
      };
    }
  }

  // Feature 185: Chặn gửi lại nội dung y hệt đã bị CONTENT_BLOCKED / RECITATION_BLOCKED hoặc khi cạn ngân sách
  if (
    params.requestBudget?.hasRejectedContent(text) ||
    (params.requestBudget && !params.requestBudget.canSpend(1))
  ) {
    const isBudgetOut = Boolean(params.requestBudget?.isExhausted());
    const rescuedText = fallbackSinoVietnameseLine(text, params.glossary);
    const guardTelemetry = recordSplitEvent(createEmptyTelemetry(), {
      isFallback: true,
      failedKey: isBudgetOut ? `raw-budget-${retryDepth}` : `raw-rejected-dup-${retryDepth}`,
    });
    guardTelemetry.executionDurationMs = Date.now() - callStartTime;
    return {
      rawTranslation: ensureChapterNumberMatchesSource(
        params.rawSourceText || text,
        separateChapterTitleAndBody(rescuedText.trim())
      ),
      discoveredEntities: [],
      successKeyIndex: startKeyIndex,
      isPartial: true,
      ...(isBudgetOut ? { budgetExhausted: true } : {}),
      telemetry: guardTelemetry,
    };
  }

  try {
    const coreResult = await callRawDirectCore(paramsWithWaitTracking, recoveryCause);
    return {
      ...coreResult,
      isPartial: false,
      telemetry: {
        ...createEmptyTelemetry(),
        executionDurationMs: Date.now() - callStartTime,
      },
    };
  } catch (error: any) {
    // Feature 185 (FR-006): Không bao giờ làm sập chương hoặc mất các nhánh sạch khi cạn ngân sách
    if (isChapterBudgetExhaustedError(error)) {
      const rescuedText = fallbackSinoVietnameseLine(text, params.glossary);
      const budgetTelemetry = recordSplitEvent(createEmptyTelemetry(), {
        isFallback: true,
        failedKey: `raw-budget-caught-${retryDepth}`,
      });
      budgetTelemetry.executionDurationMs = Date.now() - callStartTime;
      return {
        rawTranslation: ensureChapterNumberMatchesSource(
          params.rawSourceText || text,
          separateChapterTitleAndBody(rescuedText.trim())
        ),
        discoveredEntities: [],
        successKeyIndex: startKeyIndex,
        isPartial: true,
        budgetExhausted: true,
        telemetry: budgetTelemetry,
      };
    }

    // Sửa phẫu thuật cục bộ theo lô (1 request duy nhất cho 1–4 đoạn lỗi) ở MỌI retryDepth (Feature 185 US3)
    if (
      !params.surgicalAttempted &&
      error instanceof SurgicalRawRecoveryError &&
      !params.signal?.aborted &&
      (!params.requestBudget || params.requestBudget.canSpend(1))
    ) {
      const remainingAtStart = typeof params.cumulativeTimeoutMs === 'number'
        ? params.cumulativeTimeoutMs - getActiveElapsedMs()
        : undefined;
      if (remainingAtStart === undefined || remainingAtStart > 200) {
        try {
          const repairedSlots: Record<number, string> = { ...error.slotsByIndex };
          const rawSrcParagraphs = params.rawSourceText
            ? splitParagraphsPreservingOrder(params.rawSourceText)
            : [];
          const surgicalEntities = [...error.discoveredEntities];
          let lastKey = error.successKeyIndex;
          let allRepairedCleanly = true;

          const surgicalCause: TranslationFailureCause =
            error.kind === 'leftover_han'
              ? 'leftover_han'
              : error.kind === 'duplicate_block'
              ? 'chunk_overwrite'
              : 'paragraph_mismatch';

          if (error.repairIndices.length === 1) {
            const idx = error.repairIndices[0];
            const targetSrcPara = error.sourceParagraphs[idx] || '';
            const matchingRawPara =
              rawSrcParagraphs.length === error.sourceParagraphs.length
                ? rawSrcParagraphs[idx]
                : undefined;

            const subRes = await callRawDirectCore(
              {
                ...paramsWithWaitTracking,
                text: targetSrcPara,
                rawSourceText: matchingRawPara,
                glossary: [...(paramsWithWaitTracking.glossary || [])],
                startKeyIndex: lastKey,
                isRetry: true,
                surgicalAttempted: true,
                useParagraphAnchors: false,
                continuity: undefined,
              },
              surgicalCause
            );
            const repairedText = stripParagraphAnchors(subRes.rawTranslation)
              .replace(/\n+/g, ' ')
              .trim();
            if (!repairedText) {
              allRepairedCleanly = false;
            } else {
              repairedSlots[idx] = repairedText;
              lastKey = subRes.successKeyIndex;
              if (subRes.discoveredEntities?.length) {
                surgicalEntities.push(...subRes.discoveredEntities);
              }
            }
          } else if (error.repairIndices.length >= 2) {
            const batchSource = error.repairIndices
              .map((idx) => error.sourceParagraphs[idx] || '')
              .join('\n\n');
            const batchRawSource =
              rawSrcParagraphs.length === error.sourceParagraphs.length
                ? error.repairIndices.map((idx) => rawSrcParagraphs[idx]).join('\n\n')
                : undefined;

            const subRes = await callRawDirectCore(
              {
                ...paramsWithWaitTracking,
                text: batchSource,
                rawSourceText: batchRawSource,
                glossary: [...(paramsWithWaitTracking.glossary || [])],
                startKeyIndex: lastKey,
                isRetry: true,
                surgicalAttempted: true,
                useParagraphAnchors: true,
                continuity: undefined,
              },
              surgicalCause
            );
            const batchParagraphs = splitParagraphsPreservingOrder(
              stripParagraphAnchors(subRes.rawTranslation)
            );
            if (batchParagraphs.length !== error.repairIndices.length) {
              allRepairedCleanly = false;
            } else {
              error.repairIndices.forEach((origIdx, pos) => {
                const cleanPara = (batchParagraphs[pos] || '').replace(/\n+/g, ' ').trim();
                if (!cleanPara) {
                  allRepairedCleanly = false;
                } else {
                  repairedSlots[origIdx] = cleanPara;
                }
              });
              lastKey = subRes.successKeyIndex;
              if (subRes.discoveredEntities?.length) {
                surgicalEntities.push(...subRes.discoveredEntities);
              }
            }
          }

          if (allRepairedCleanly) {
            const orderedParagraphs = error.sourceParagraphs.map((_, idx) => repairedSlots[idx] || '');
            if (orderedParagraphs.every((p) => p.length > 0)) {
              let stitched = orderedParagraphs.join('\n\n');
              stitched = separateChapterTitleAndBody(stitched);
              stitched = ensureChapterNumberMatchesSource(
                params.rawSourceText || text,
                stitched
              );
              stitched = normalizeTranslatedPunctuation(stitched);
              stitched = realignParagraphStructure(text, stitched);
              if (countChineseCharacters(stitched) > 0 && Array.isArray(params.glossary) && params.glossary.length > 0) {
                const patchRes = patchLeftoverGlossaryTerms(stitched, params.glossary);
                if (patchRes.patchedCount > 0) {
                  stitched = patchRes.patchedText;
                }
              }
              validateTranslationOutput(stitched);
              validateStrictStructureParity(text, stitched);
              const postStitchDups = detectCrossBlockDuplicationInMergedText(
                text,
                stitched,
                params.glossary
              );
              if (postStitchDups.length > 0) {
                throw new Error(
                  `CHUNK_OVERWRITE_DETECTED: Còn ${postStitchDups.length} cặp đoạn trùng lặp sau khi vá phẫu thuật.`
                );
              }
              return {
                rawTranslation: stitched,
                discoveredEntities: surgicalEntities,
                successKeyIndex: lastKey,
                isPartial: false,
                telemetry: {
                  ...createEmptyTelemetry(),
                  executionDurationMs: Date.now() - callStartTime,
                },
              };
            }
          }
        } catch (surgicalErr: any) {
          if (isChapterBudgetExhaustedError(surgicalErr)) {
            const rescuedText = fallbackSinoVietnameseLine(text, params.glossary);
            return {
              rawTranslation: ensureChapterNumberMatchesSource(
                params.rawSourceText || text,
                separateChapterTitleAndBody(rescuedText.trim())
              ),
              discoveredEntities: [],
              successKeyIndex: startKeyIndex,
              isPartial: true,
              budgetExhausted: true,
              telemetry: recordSplitEvent(createEmptyTelemetry(), {
                isFallback: true,
                failedKey: `raw-surgical-budget-${retryDepth}`,
              }),
            };
          }
          if (isNonSplittableInfrastructureError(surgicalErr)) {
            throw surgicalErr;
          }
          // Rơi xuống chiến lược chia đoạn đệ quy chuẩn nếu sửa phẫu thuật cục bộ chưa giải quyết hết
        }
      }
    }

    const outcome = classifyTranslationOutcome(error);
    if (outcome.isContentBlocked) {
      params.requestBudget?.markContentRejected(text);
    }
    if (
      outcome.reason === 'RECITATION_BLOCKED' ||
      (outcome.isContentBlocked &&
        retryDepth >= REQUEST_EFFICIENCY_CONFIG.CONTENT_BLOCKED_MAX_SPLIT_DEPTH) ||
      (params.requestBudget && !params.requestBudget.canSpend(1))
    ) {
      const isBudgetOut = Boolean(params.requestBudget?.isExhausted());
      onSplitRetry?.({
        stage: 'raw',
        depth: retryDepth,
        partsCount: 1,
        reason: isBudgetOut
          ? 'CHAPTER_BUDGET_EXHAUSTED'
          : outcome.reason === 'RECITATION_BLOCKED'
          ? 'RECITATION_BLOCKED'
          : 'CONTENT_BLOCKED_FALLBACK_RESCUE',
        tier: 'sino-fallback',
      });
      const rescuedText = fallbackSinoVietnameseLine(text, params.glossary);
      return {
        rawTranslation: ensureChapterNumberMatchesSource(
          params.rawSourceText || text,
          separateChapterTitleAndBody(rescuedText.trim())
        ),
        discoveredEntities: [],
        successKeyIndex: startKeyIndex,
        isPartial: true,
        ...(isBudgetOut ? { budgetExhausted: true } : {}),
        telemetry: recordSplitEvent(createEmptyTelemetry(), {
          isFallback: true,
          failedKey: `raw-capped-${retryDepth}`,
        }),
      };
    }

    if (!outcome.canSplitRetry || params.signal?.aborted || isNonSplittableInfrastructureError(error)) {
      throw error;
    }

    const effectiveMaxDepth = Math.min(4, Math.max(1, params.maxDepth ?? 3));

    if (retryDepth < effectiveMaxDepth) {
      const partsCount = 2;
      const chunks = splitTextAdaptively(text, partsCount);
      assertSourceSplitCoverage(text, chunks, 'raw-rescue-split');

      if (chunks.length > 1) {
        const rawChunkSlices = sliceRawSourceChunks(text, params.rawSourceText, chunks);
        onSplitRetry?.({
          stage: 'raw',
          depth: retryDepth,
          partsCount: chunks.length,
          reason: outcome.isContentBlocked ? 'CONTENT_BLOCKED' : (error?.message || 'UNTRANSLATED_CHINESE_LEFTOVER'),
          tier: 'split',
        });

        const splitScope = createLinkedAbortScope(params.signal);
        const splitConcurrency =
          retryDepth === 0
            ? (params.concurrencyLimit ?? RATE_LIMIT_RECOVERY_CONFIG.DEFAULT_RESCUE_SPLIT_CONCURRENCY)
            : RATE_LIMIT_RECOVERY_CONFIG.DEFAULT_RESCUE_SPLIT_CONCURRENCY;
        let firstFatalError: unknown = null;

        let results: DirectRawTranslationResult[];
        try {
          results = await mapWithConcurrencyLimit(
            chunks,
            splitConcurrency,
            async (chunk, i) => {
              if (splitScope.signal.aborted) {
                const abortErr = new Error('Quá trình dịch đã bị hủy bởi người dùng.');
                abortErr.name = 'AbortError';
                throw abortErr;
              }

              const elapsed = getActiveElapsedMs();
              const remainingDeadlineMs = typeof params.cumulativeTimeoutMs === 'number'
                ? Math.max(0, params.cumulativeTimeoutMs - elapsed)
                : undefined;

              if (typeof remainingDeadlineMs === 'number' && remainingDeadlineMs <= 100) {
                const rescuedText = fallbackSinoVietnameseLine(chunk, params.glossary);
                const timeoutTel = recordSplitEvent(createEmptyTelemetry(), {
                  isFallback: true,
                  failedKey: `raw-timeout-${retryDepth}`,
                });
                timeoutTel.executionDurationMs = Date.now() - callStartTime;
                return {
                  rawTranslation: separateChapterTitleAndBody(rescuedText.trim()),
                  discoveredEntities: [],
                  successKeyIndex: startKeyIndex,
                  isPartial: true,
                  telemetry: timeoutTel,
                };
              }

              // Đối với lỗi CONTENT_BLOCKED (tất định do nội dung), TUYỆT ĐỐI không xoay vòng key
              const staggeredKeyIndex = outcome.isContentBlocked
                ? startKeyIndex
                : (Array.isArray(apiKeys) && apiKeys.length > 0
                    ? (startKeyIndex + i) % apiKeys.length
                    : startKeyIndex);

              try {
                return await rawWithContentSplitDirect(
                  {
                    ...paramsWithWaitTracking,
                    signal: splitScope.signal,
                    glossary: [...(paramsWithWaitTracking.glossary || [])],
                    concurrencyLimit: RATE_LIMIT_RECOVERY_CONFIG.DEFAULT_RESCUE_SPLIT_CONCURRENCY,
                    text: chunk,
                    rawSourceText: rawChunkSlices[i],
                    startKeyIndex: staggeredKeyIndex,
                    isRetry: true,
                    cumulativeTimeoutMs: remainingDeadlineMs,
                    // Không truyền ngữ cảnh nhánh trước khi chia nhỏ để cô lập lỗi (như CONTENT_BLOCKED)
                    continuity: undefined,
                  },
                  retryDepth + 1,
                  true,
                  outcome.failureCause
                );
              } catch (branchErr: unknown) {
                if (
                  !firstFatalError &&
                  isNonSplittableInfrastructureError(branchErr) &&
                  (branchErr as { name?: string })?.name !== 'AbortError'
                ) {
                  firstFatalError = branchErr;
                }
                splitScope.abort(branchErr);
                throw branchErr;
              }
            }
          );
        } catch (splitErr) {
          throw firstFatalError ?? splitErr;
        } finally {
          splitScope.dispose();
        }

        const translatedChunks = results.map((r) => r.rawTranslation);
        const discoveredEntitiesAll = results.flatMap((r) => r.discoveredEntities || []);
        const anyPartial = results.some((r) => r.isPartial);
        const anyBudgetExhausted =
          results.some((r) => r.budgetExhausted) || Boolean(params.requestBudget?.isExhausted());
        const lastSuccessKey = results.findLast((r) => !r.isPartial)?.successKeyIndex ?? results[results.length - 1].successKeyIndex;

        const reconciled = await reconcileAndVerifyMergedRawChunks({
          chunks,
          rawChunkSlices,
          translatedChunks,
          params: paramsWithWaitTracking,
          lastSuccessKey,
          anyPartial,
          isPreSplitMerge: false,
          retryDepth,
          effectiveMaxDepth,
          getRemainingDeadlineMs: () =>
            typeof params.cumulativeTimeoutMs === 'number'
              ? Math.max(0, params.cumulativeTimeoutMs - getActiveElapsedMs())
              : undefined,
        });

        let accumulatedTelemetry = createEmptyTelemetry();
        accumulatedTelemetry = recordSplitEvent(accumulatedTelemetry, {
          failedKey: `depth-${retryDepth}`,
        });
        for (const res of results) {
          accumulatedTelemetry = mergeBranchTelemetry(accumulatedTelemetry, res.telemetry);
        }
        accumulatedTelemetry.executionDurationMs = Date.now() - callStartTime;

        return {
          rawTranslation: ensureChapterNumberMatchesSource(
            params.rawSourceText || text,
            stripParagraphAnchors(separateChapterTitleAndBody(reconciled.resolvedChunks.join('\n\n').trim()))
          ),
          discoveredEntities: [...discoveredEntitiesAll, ...reconciled.discoveredEntities],
          successKeyIndex: reconciled.lastSuccessKey,
          isPartial: reconciled.isPartial,
          ...(anyBudgetExhausted ? { budgetExhausted: true } : {}),
          telemetry: accumulatedTelemetry,
        };
      }
    }

    onSplitRetry?.({
      stage: 'raw',
      depth: retryDepth,
      partsCount: 1,
      reason: outcome.isContentBlocked ? 'CONTENT_BLOCKED_FALLBACK_RESCUE' : (error?.message || 'SINO_FALLBACK_RESCUE'),
      tier: 'sino-fallback',
    });

    const rescuedText = fallbackSinoVietnameseLine(text, params.glossary);
    const terminalTelemetry = recordSplitEvent(createEmptyTelemetry(), {
      isFallback: true,
      failedKey: `terminal-${retryDepth}`,
    });
    terminalTelemetry.executionDurationMs = Date.now() - callStartTime;

    return {
      rawTranslation: ensureChapterNumberMatchesSource(
        params.rawSourceText || text,
        separateChapterTitleAndBody(rescuedText.trim())
      ),
      discoveredEntities: [],
      successKeyIndex: startKeyIndex,
      isPartial: true,
      telemetry: terminalTelemetry,
    };
  }
}

/**
 * Thực thi dịch thô Giai đoạn 1 trực tiếp từ trình duyệt
 */
export async function translateRawDirect(
  params: DirectRawTranslationParams
): Promise<DirectRawTranslationResult> {
  return rawWithContentSplitDirect(params, 0);
}
