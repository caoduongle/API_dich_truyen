/**
 * Pure Deterministic Chunk Merge Integrity Helpers (Feature 184)
 * - Xác thực 100% độ bao phủ nguồn sau khi phân tách (`assertSourceSplitCoverage`)
 * - Tính tương đồng ký tự bigram cho văn bản tiếng Trung (`calculateChineseBigramSimilarity`)
 * - Phát hiện ghi đè/lặp nguyên khối xuyên phân đoạn và xuyên nhánh con đệ quy (`detectCrossChunkOverwrite`)
 * - Phát hiện lặp khối bất thường trên văn bản phẳng đã ghép (`detectCrossBlockDuplicationInMergedText`)
 *
 * 0 API calls, không gây side-effect và không làm đột biến mảng đầu vào.
 */

import { GlossaryItem } from '../../types';
import { calculateTextSimilarity, verifySourceCoverage } from '../../lib/text';
import { isChapterTitleLine } from '../../lib/chapterTitle';
import {
  isSceneDividerParagraph,
  splitParagraphsPreservingOrder,
  splitTitleAndBodyParagraphs,
} from './structureParity';
import { scoreParagraphAlignment } from './paragraphAlignment';

export const MIN_OVERWRITE_CHARS = 40;
export const MIN_OVERWRITE_WORDS = 8;
export const MIN_SOURCE_CHARS = 12;
export const OUTPUT_DUPLICATE_THRESHOLD = 0.92;
export const SOURCE_DISTINCT_THRESHOLD = 0.55;

export interface ChunkOverwriteAnomaly {
  firstChunkIndex: number;
  secondChunkIndex: number;
  scope: 'whole_chunk' | 'paragraph_block';
  outputSimilarity: number;
  sourceSimilarity: number;
  primarySuspectIndex: number;
  suspectIndices: number[];
  matchedExcerpt: string;
}

export interface ChunkOverwriteDetectionResult {
  hasOverwrite: boolean;
  anomalies: ChunkOverwriteAnomaly[];
  suspectChunkIndices: number[];
}

export interface MergedBlockDuplicationAnomaly {
  firstParagraphIndex: number;
  secondParagraphIndex: number;
  outputSimilarity: number;
  sourceSimilarity: number;
  primarySuspectParagraphIndex: number;
  suspectParagraphIndices: number[];
  matchedExcerpt: string;
}

function normalizeForLengthCheck(text: string): string {
  return (text || '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeChineseForSimilarity(text: string): string {
  return (text || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

function isSubstantialBlock(text: string): boolean {
  const normalized = normalizeForLengthCheck(text);
  if (!normalized || normalized.length < MIN_OVERWRITE_CHARS) return false;
  if (isSceneDividerParagraph(normalized) || isChapterTitleLine(normalized)) return false;
  const wordCount = normalized.split(' ').filter(Boolean).length;
  return wordCount >= MIN_OVERWRITE_WORDS;
}

function hasDistinctNumericTokens(a: string, b: string): boolean {
  const numsA = normalizeForLengthCheck(a).match(/\d+/g);
  const numsB = normalizeForLengthCheck(b).match(/\d+/g);
  if (!numsA || !numsB) return false;
  return numsA.join('|') !== numsB.join('|');
}

function clampExcerpt(text: string, maxLen: number = 160): string {
  const clean = normalizeForLengthCheck(text);
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 3)}...` : clean;
}

/**
 * Xác thực bảo toàn 100% ký tự nguồn và không có phân đoạn rỗng sau khi tách.
 */
export function assertSourceSplitCoverage(
  originalText: string,
  chunks: string[],
  stageLabel: string = 'split'
): void {
  if (!Array.isArray(chunks) || chunks.length === 0) {
    throw new Error(`CHUNK_SPLIT_COVERAGE_ERROR [${stageLabel}]: Danh sách phân đoạn rỗng.`);
  }

  for (let i = 0; i < chunks.length; i++) {
    if (typeof chunks[i] !== 'string' || chunks[i].trim().length === 0) {
      throw new Error(
        `CHUNK_SPLIT_COVERAGE_ERROR [${stageLabel}]: Phân đoạn tại vị trí ${i + 1}/${chunks.length} bị rỗng.`
      );
    }
  }

  const report = verifySourceCoverage(originalText, chunks);
  if (!report.isComplete) {
    throw new Error(
      `CHUNK_SPLIT_COVERAGE_ERROR [${stageLabel}]: Thiếu hoặc sai lệch nội dung nguồn khi phân tách (dropped=${report.droppedCharsCount}, orig=${report.originalLength}, joined=${report.concatenatedLength}).`
    );
  }
}

/**
 * Hệ số tương đồng Dice theo character-bigram dành cho nguyên tác tiếng Trung (không có dấu cách giữa từ).
 */
export function calculateChineseBigramSimilarity(a: string, b: string): number {
  const normA = normalizeChineseForSimilarity(a);
  const normB = normalizeChineseForSimilarity(b);

  if (!normA && !normB) return 1;
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;
  if (normA.length < 2 || normB.length < 2) return 0;

  const bigramsA = new Map<string, number>();
  const totalA = normA.length - 1;
  for (let i = 0; i < totalA; i++) {
    const bg = normA.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) || 0) + 1);
  }

  const totalB = normB.length - 1;
  let intersection = 0;
  for (let i = 0; i < totalB; i++) {
    const bg = normB.slice(i, i + 2);
    const avail = bigramsA.get(bg) || 0;
    if (avail > 0) {
      intersection++;
      bigramsA.set(bg, avail - 1);
    }
  }

  return Math.min(1, Math.max(0, (2 * intersection) / (totalA + totalB)));
}

function scoreChunkAlignmentToSource(
  sourceChunk: string,
  outputChunk: string,
  chunkIndex: number,
  glossary?: GlossaryItem[]
): number {
  const srcParas = splitParagraphsPreservingOrder(sourceChunk);
  const outParas = splitParagraphsPreservingOrder(outputChunk);
  if (srcParas.length === 0 || outParas.length === 0) return -2;

  const compareCount = Math.min(srcParas.length, outParas.length);
  let totalScore = 0;
  for (let k = 0; k < compareCount; k++) {
    totalScore += scoreParagraphAlignment(srcParas[k], outParas[k], glossary);
  }
  let score = totalScore / compareCount;

  const countDelta = Math.abs(srcParas.length - outParas.length);
  if (countDelta === 0) {
    score += 0.4;
  } else {
    score -= Math.min(1.0, countDelta * 0.25);
  }

  if (
    chunkIndex === 0 &&
    isChapterTitleLine(srcParas[0]) &&
    isChapterTitleLine(outParas[0])
  ) {
    score += 0.3;
  }

  const ratio = outputChunk.trim().length / Math.max(1, sourceChunk.trim().length);
  if (ratio >= 1.3 && ratio <= 6.0) {
    score += 0.2;
  } else {
    score -= 0.4;
  }

  return score;
}

/**
 * Phát hiện ghi đè/trùng lặp nguyên khối chéo giữa các phân đoạn đầu ra
 * (hỗ trợ cả trùng toàn chunk `C, B, C` lẫn trùng đoạn con xuyên nhánh cây nhị phân `[[C, B], C]`).
 */
export function detectCrossChunkOverwrite(params: {
  sourceChunks: string[];
  outputChunks: string[];
  glossary?: GlossaryItem[];
}): ChunkOverwriteDetectionResult {
  const { sourceChunks, outputChunks, glossary } = params;
  if (
    !Array.isArray(sourceChunks) ||
    !Array.isArray(outputChunks) ||
    sourceChunks.length < 2 ||
    sourceChunks.length !== outputChunks.length
  ) {
    return {
      hasOverwrite: false,
      anomalies: [],
      suspectChunkIndices: [],
    };
  }

  const anomalies: ChunkOverwriteAnomaly[] = [];
  const flaggedPairs = new Set<string>();

  // Tầng 1: So sánh toàn phân đoạn (whole_chunk)
  for (let i = 0; i < outputChunks.length; i++) {
    const outI = outputChunks[i] || '';
    if (!isSubstantialBlock(outI)) continue;

    for (let j = i + 1; j < outputChunks.length; j++) {
      const outJ = outputChunks[j] || '';
      if (!isSubstantialBlock(outJ)) continue;

      const outSim = calculateTextSimilarity(outI, outJ, OUTPUT_DUPLICATE_THRESHOLD).similarity;
      if (outSim < OUTPUT_DUPLICATE_THRESHOLD) continue;
      if (hasDistinctNumericTokens(outI, outJ)) continue;

      if (
        normalizeChineseForSimilarity(sourceChunks[i] || '').length < MIN_SOURCE_CHARS ||
        normalizeChineseForSimilarity(sourceChunks[j] || '').length < MIN_SOURCE_CHARS
      ) {
        continue;
      }

      const srcSim = calculateChineseBigramSimilarity(sourceChunks[i] || '', sourceChunks[j] || '');
      if (srcSim >= SOURCE_DISTINCT_THRESHOLD) continue;

      const scoreI = scoreChunkAlignmentToSource(sourceChunks[i], outI, i, glossary);
      const scoreJ = scoreChunkAlignmentToSource(sourceChunks[j], outJ, j, glossary);
      const primarySuspectIndex = scoreI <= scoreJ ? i : j;
      const otherIndex = primarySuspectIndex === i ? j : i;

      flaggedPairs.add(`${i}:${j}`);
      anomalies.push({
        firstChunkIndex: i,
        secondChunkIndex: j,
        scope: 'whole_chunk',
        outputSimilarity: outSim,
        sourceSimilarity: Math.round(srcSim * 10000) / 10000,
        primarySuspectIndex,
        suspectIndices: [primarySuspectIndex, otherIndex],
        matchedExcerpt: clampExcerpt(outI),
      });
    }
  }

  // Tầng 2: So sánh xuyên khối đoạn văn (bắt cây đệ quy lệch tầng như [[C, B], C])
  const outParasCache = outputChunks.map((chunk) => splitParagraphsPreservingOrder(chunk || ''));
  const srcParasCache = sourceChunks.map((chunk) => splitParagraphsPreservingOrder(chunk || ''));

  for (let i = 0; i < outputChunks.length; i++) {
    const outParasI = outParasCache[i];
    const srcParasI = srcParasCache[i];
    if (outParasI.length === 0 || srcParasI.length === 0) continue;

    for (let j = i + 1; j < outputChunks.length; j++) {
      if (flaggedPairs.has(`${i}:${j}`)) continue;
      const outParasJ = outParasCache[j];
      const srcParasJ = srcParasCache[j];
      if (outParasJ.length === 0 || srcParasJ.length === 0) continue;

      let pairDetected = false;
      for (let pi = 0; pi < outParasI.length && !pairDetected; pi++) {
        const paraI = outParasI[pi];
        if (!isSubstantialBlock(paraI)) continue;

        for (let pj = 0; pj < outParasJ.length; pj++) {
          const paraJ = outParasJ[pj];
          if (!isSubstantialBlock(paraJ)) continue;

          const outSim = calculateTextSimilarity(paraI, paraJ, OUTPUT_DUPLICATE_THRESHOLD).similarity;
          if (outSim < OUTPUT_DUPLICATE_THRESHOLD) continue;
          if (hasDistinctNumericTokens(paraI, paraJ)) continue;

          const mappedSrcIdxI = Math.min(
            srcParasI.length - 1,
            Math.floor((pi * srcParasI.length) / Math.max(1, outParasI.length))
          );
          const mappedSrcIdxJ = Math.min(
            srcParasJ.length - 1,
            Math.floor((pj * srcParasJ.length) / Math.max(1, outParasJ.length))
          );
          const srcI = srcParasI[mappedSrcIdxI];
          const srcJ = srcParasJ[mappedSrcIdxJ];
          if (
            normalizeChineseForSimilarity(srcI || '').length < MIN_SOURCE_CHARS ||
            normalizeChineseForSimilarity(srcJ || '').length < MIN_SOURCE_CHARS
          ) {
            continue;
          }
          const srcSim = calculateChineseBigramSimilarity(srcI, srcJ);
          if (srcSim >= SOURCE_DISTINCT_THRESHOLD) continue;

          // Bảo vệ chống báo giả nếu nguyên tác thực sự có đoạn tương tự ở đâu đó trong chunk đối diện
          let hasLegitimateSourceMatch = false;
          for (const candidateSrcI of srcParasI) {
            if (calculateChineseBigramSimilarity(candidateSrcI, srcJ) >= SOURCE_DISTINCT_THRESHOLD) {
              hasLegitimateSourceMatch = true;
              break;
            }
          }
          if (!hasLegitimateSourceMatch) {
            for (const candidateSrcJ of srcParasJ) {
              if (calculateChineseBigramSimilarity(srcI, candidateSrcJ) >= SOURCE_DISTINCT_THRESHOLD) {
                hasLegitimateSourceMatch = true;
                break;
              }
            }
          }
          if (hasLegitimateSourceMatch) continue;

          const scoreI = scoreParagraphAlignment(srcI, paraI, glossary);
          const scoreJ = scoreParagraphAlignment(srcJ, paraJ, glossary);
          const primarySuspectIndex = scoreI <= scoreJ ? i : j;
          const otherIndex = primarySuspectIndex === i ? j : i;

          flaggedPairs.add(`${i}:${j}`);
          anomalies.push({
            firstChunkIndex: i,
            secondChunkIndex: j,
            scope: 'paragraph_block',
            outputSimilarity: outSim,
            sourceSimilarity: Math.round(srcSim * 10000) / 10000,
            primarySuspectIndex,
            suspectIndices: [primarySuspectIndex, otherIndex],
            matchedExcerpt: clampExcerpt(paraI),
          });
          pairDetected = true;
          break;
        }
      }
    }
  }

  const suspectChunkIndices = Array.from(
    new Set(anomalies.map((a) => a.primarySuspectIndex))
  ).sort((a, b) => a - b);

  return {
    hasOverwrite: anomalies.length > 0,
    anomalies,
    suspectChunkIndices,
  };
}

/**
 * Phát hiện lặp nguyên khối bất thường giữa 2 đoạn văn trong văn bản phẳng đã ghép
 * (dùng sau `parseAnchoredParagraphs` và trong `runDeterministicTranslationChecks`).
 */
export function detectCrossBlockDuplicationInMergedText(
  sourceText: string,
  translatedText: string,
  glossary?: GlossaryItem[]
): MergedBlockDuplicationAnomaly[] {
  const srcParas = splitParagraphsPreservingOrder(sourceText || '');
  const tgtParas = splitParagraphsPreservingOrder(translatedText || '');
  if (srcParas.length < 2 || tgtParas.length < 2) return [];

  const srcSplit = splitTitleAndBodyParagraphs(srcParas);
  const tgtSplit = splitTitleAndBodyParagraphs(tgtParas);

  const isExactBody = srcSplit.body.length === tgtSplit.body.length;
  const isNearBody = Math.abs(srcSplit.body.length - tgtSplit.body.length) <= 2;
  if (!isExactBody && !isNearBody) {
    return [];
  }

  const srcOffset = srcSplit.hasTitle ? 1 : 0;
  const tgtOffset = tgtSplit.hasTitle ? 1 : 0;

  const mapTargetToSource = (tgtIdx: number): string => {
    const bodyIdx = tgtIdx - tgtOffset;
    if (bodyIdx < 0) return srcParas[0] || '';
    if (isExactBody) {
      return srcSplit.body[bodyIdx] || '';
    }
    const mapped = Math.min(
      srcSplit.body.length - 1,
      Math.max(0, Math.round((bodyIdx * Math.max(0, srcSplit.body.length - 1)) / Math.max(1, tgtSplit.body.length - 1)))
    );
    return srcSplit.body[mapped] || '';
  };

  const anomalies: MergedBlockDuplicationAnomaly[] = [];
  for (let a = 0; a < tgtParas.length; a++) {
    if (a < tgtOffset || !isSubstantialBlock(tgtParas[a])) continue;
    for (let b = a + 1; b < tgtParas.length; b++) {
      if (b < tgtOffset || !isSubstantialBlock(tgtParas[b])) continue;

      const outSim = calculateTextSimilarity(tgtParas[a], tgtParas[b], OUTPUT_DUPLICATE_THRESHOLD).similarity;
      if (outSim < OUTPUT_DUPLICATE_THRESHOLD) continue;
      if (hasDistinctNumericTokens(tgtParas[a], tgtParas[b])) continue;

      const srcA = mapTargetToSource(a);
      const srcB = mapTargetToSource(b);
      if (!srcA || !srcB) continue;
      if (
        normalizeChineseForSimilarity(srcA).length < MIN_SOURCE_CHARS ||
        normalizeChineseForSimilarity(srcB).length < MIN_SOURCE_CHARS
      ) {
        continue;
      }

      const srcSim = calculateChineseBigramSimilarity(srcA, srcB);
      if (srcSim >= SOURCE_DISTINCT_THRESHOLD) continue;

      // Bỏ qua nếu bản nguồn có đoạn khác đủ giống cả hai (lặp tự nhiên trong truyện)
      const countOffsetDiff = Math.abs(srcOffset - tgtOffset);
      if (!isExactBody && countOffsetDiff > 0) {
        let srcHasDuplicate = false;
        for (let si = 0; si < srcSplit.body.length; si++) {
          if (
            si !== a - tgtOffset &&
            calculateChineseBigramSimilarity(srcSplit.body[si], srcA) >= SOURCE_DISTINCT_THRESHOLD &&
            calculateChineseBigramSimilarity(srcSplit.body[si], srcB) >= SOURCE_DISTINCT_THRESHOLD
          ) {
            srcHasDuplicate = true;
            break;
          }
        }
        if (srcHasDuplicate) continue;
      }

      const scoreA = scoreParagraphAlignment(srcA, tgtParas[a], glossary);
      const scoreB = scoreParagraphAlignment(srcB, tgtParas[b], glossary);
      const primarySuspectParagraphIndex = scoreA <= scoreB ? a : b;
      const otherIdx = primarySuspectParagraphIndex === a ? b : a;

      anomalies.push({
        firstParagraphIndex: a,
        secondParagraphIndex: b,
        outputSimilarity: outSim,
        sourceSimilarity: Math.round(srcSim * 10000) / 10000,
        primarySuspectParagraphIndex,
        suspectParagraphIndices: [primarySuspectParagraphIndex, otherIdx],
        matchedExcerpt: clampExcerpt(tgtParas[a]),
      });
    }
  }

  return anomalies;
}
