/**
 * Pure Paragraph Alignment & Structural Repair Helpers (Feature 178 / US2)
 * Thuật toán thuần túy (0 API calls) để:
 * 1. Định vị chính xác đoạn gốc bị thiếu khi bản dịch hụt số đoạn;
 * 2. Nhận diện cặp đoạn đích bị AI tách đôi từ 1 đoạn gốc (để gộp thay vì xóa);
 * 3. Chỉ cho phép xóa đoạn thừa khi có bằng chứng an toàn cứng (trùng lặp >= 0.85, nhiễu meta, hoặc AI-flagged addition đã kiểm chứng).
 */

import { GlossaryItem } from '../../types';
import { calculateTextSimilarity } from '../../lib/text';
import { extractParagraphSignature, isSceneDividerParagraph } from './structureParity';

export interface MissingParagraphLocation {
  sourceBodyIndex: number;
  sourceParagraph: string;
  /** Chỉ số trong targetBody đứng ngay trước vị trí cần chèn (-1 nếu chèn lên đầu body) */
  insertAfterTargetBodyIndex: number;
}

export interface SplitParagraphMergeCandidate {
  firstTargetBodyIndex: number;
  secondTargetBodyIndex: number;
  sourceBodyIndex: number;
  mergedText: string;
}

export interface SafeAdditionRemovalCandidate {
  targetBodyIndex: number;
  reason: 'adjacent_duplicate' | 'ai_meta_noise' | 'verified_ai_addition';
}

const AI_META_NOISE_RE =
  /^(?:\s*[-*•]?\s*)(?:dưới đây là bản dịch|ghi chú(?: của dịch giả)?|chú thích(?: của người dịch)?|lưu ý\s*:|bản dịch(?: hoàn chỉnh)?\s*:|tóm tắt chương|note\s*:|translator'?s note\s*:)/i;

function normalizeForDupCheck(text: string): string {
  return (text || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function scoreParagraphAlignment(
  sourcePara: string,
  targetPara: string,
  glossary: GlossaryItem[] = []
): number {
  const srcClean = (sourcePara || '').trim();
  const tgtClean = (targetPara || '').trim();
  if (!srcClean || !tgtClean) return -1;

  const srcIsDivider = isSceneDividerParagraph(srcClean);
  const tgtIsDivider = isSceneDividerParagraph(tgtClean);
  if (srcIsDivider && tgtIsDivider) return 1.5;
  if (srcIsDivider !== tgtIsDivider) return -1.2;

  const srcSig = extractParagraphSignature(srcClean, 'zh');
  const tgtSig = extractParagraphSignature(tgtClean, 'vi');

  let score = 0.25;

  // Khớp lời thoại trực tiếp
  if (srcSig.hasDirectDialogue === tgtSig.hasDirectDialogue) {
    score += 0.45;
  } else {
    score -= 0.45;
  }

  // Khớp dấu câu kết thúc
  if (
    srcSig.terminalKind !== 'other' &&
    tgtSig.terminalKind !== 'other'
  ) {
    score += srcSig.terminalKind === tgtSig.terminalKind ? 0.25 : -0.1;
  }

  // Tỷ lệ độ dài hợp lý Trung -> Việt (~1.5 - 5.2 lần số ký tự, đỉnh ~3.3)
  const ratio = tgtClean.length / Math.max(1, srcClean.length);
  if (ratio >= 1.5 && ratio <= 5.2) {
    score += 0.35 - Math.min(0.35, Math.abs(ratio - 3.3) * 0.12);
  } else {
    score -= Math.min(0.6, Math.abs(ratio - 3.3) * 0.12);
  }

  // Khớp thuật ngữ từ điển nếu đoạn nguồn chứa thuật ngữ
  if (glossary.length > 0) {
    const tgtLower = tgtClean.toLowerCase();
    for (const item of glossary) {
      if (!item?.chinese || !item?.vietnamese) continue;
      if (srcClean.includes(item.chinese)) {
        if (tgtLower.includes(item.vietnamese.trim().toLowerCase())) {
          score += 0.35;
          break;
        }
      }
    }
  }

  return score;
}

/**
 * Dùng quy hoạch động đối chiếu cấu trúc 1-1 để định vị các đoạn nguồn bị thiếu trong bản dịch.
 */
export function locateMissingSourceParagraphs(
  sourceBody: string[],
  targetBody: string[],
  glossary: GlossaryItem[] = []
): MissingParagraphLocation[] {
  const n = sourceBody.length;
  const m = targetBody.length;
  if (n <= m || n === 0) return [];

  if (m === 0) {
    return sourceBody.map((sourceParagraph, sourceBodyIndex) => ({
      sourceBodyIndex,
      sourceParagraph,
      insertAfterTargetBodyIndex: -1,
    }));
  }

  const NEG_INF = -1e9;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(NEG_INF));
  const choice: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  // choice: 1 = match (i-1, j-1), 2 = skip source (i-1)

  for (let i = 0; i <= n; i++) {
    dp[i][0] = i * -0.15;
    if (i > 0) choice[i][0] = 2;
  }

  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= Math.min(i, m); j++) {
      const matchScore = dp[i - 1][j - 1] + scoreParagraphAlignment(sourceBody[i - 1], targetBody[j - 1], glossary);
      const skipScore = dp[i - 1][j] - 0.15;

      if (matchScore >= skipScore) {
        dp[i][j] = matchScore;
        choice[i][j] = 1;
      } else {
        dp[i][j] = skipScore;
        choice[i][j] = 2;
      }
    }
  }

  const missingSourceIndices: number[] = [];
  let i = n;
  let j = m;
  const matchedTargetForSource = new Map<number, number>();

  while (i > 0 || j > 0) {
    if (j === 0 || choice[i][j] === 2) {
      missingSourceIndices.push(i - 1);
      i--;
    } else {
      matchedTargetForSource.set(i - 1, j - 1);
      i--;
      j--;
    }
  }

  missingSourceIndices.sort((a, b) => a - b);

  return missingSourceIndices.map((sIdx) => {
    let anchorTarget = -1;
    for (let prev = sIdx - 1; prev >= 0; prev--) {
      const mapped = matchedTargetForSource.get(prev);
      if (mapped !== undefined) {
        anchorTarget = mapped;
        break;
      }
    }
    return {
      sourceBodyIndex: sIdx,
      sourceParagraph: sourceBody[sIdx],
      insertAfterTargetBodyIndex: anchorTarget,
    };
  });
}

/**
 * Phát hiện các cặp đoạn đích liền kề thực chất là 1 đoạn nguồn bị AI tách làm đôi (cần GỘP chứ KHÔNG xóa).
 */
export function detectSplitParagraphPairs(
  sourceBody: string[],
  targetBody: string[],
  glossary: GlossaryItem[] = []
): SplitParagraphMergeCandidate[] {
  const n = sourceBody.length;
  const m = targetBody.length;
  if (m <= n || n === 0) return [];

  const NEG_INF = -1e9;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(NEG_INF));
  const choice: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  // 1 = 1-1 match, 2 = skip target (addition), 3 = merge 2 target paras into 1 source para

  dp[0][0] = 0;
  for (let j = 1; j <= m; j++) {
    dp[0][j] = j * -0.25;
    choice[0][j] = 2;
  }

  for (let i = 1; i <= n; i++) {
    for (let j = i; j <= m; j++) {
      // 1-1 match
      if (dp[i - 1][j - 1] > NEG_INF / 2) {
        const s1 = dp[i - 1][j - 1] + scoreParagraphAlignment(sourceBody[i - 1], targetBody[j - 1], glossary);
        if (s1 > dp[i][j]) {
          dp[i][j] = s1;
          choice[i][j] = 1;
        }
      }
      // skip target j-1
      if (dp[i][j - 1] > NEG_INF / 2) {
        const s2 = dp[i][j - 1] - 0.25;
        if (s2 > dp[i][j]) {
          dp[i][j] = s2;
          choice[i][j] = 2;
        }
      }
      // 1-to-2 merge (target j-2 and j-1)
      if (j >= 2 && dp[i - 1][j - 2] > NEG_INF / 2) {
        const tA = targetBody[j - 2];
        const tB = targetBody[j - 1];
        if (!isSceneDividerParagraph(tA) && !isSceneDividerParagraph(tB)) {
          const merged = `${tA.trim()} ${tB.trim()}`;
          const soloScoreA = scoreParagraphAlignment(sourceBody[i - 1], tA, glossary);
          const mergedScore = scoreParagraphAlignment(sourceBody[i - 1], merged, glossary);
          const sigA = extractParagraphSignature(tA, 'vi');
          const sigSrc = extractParagraphSignature(sourceBody[i - 1], 'zh');
          const sigMerged = extractParagraphSignature(merged, 'vi');
          const midSentenceContinuationBonus =
            sigA.terminalKind === 'other' &&
            sigSrc.terminalKind !== 'other' &&
            sigMerged.terminalKind === sigSrc.terminalKind
              ? 0.35
              : 0;
          // Chỉ chọn gộp nếu gộp thực sự cải thiện độ khớp cấu trúc hoặc nối tiếp câu bị ngắt dòng
          if (mergedScore + midSentenceContinuationBonus > soloScoreA) {
            const s3 = dp[i - 1][j - 2] + mergedScore + midSentenceContinuationBonus + 0.25;
            if (s3 > dp[i][j]) {
              dp[i][j] = s3;
              choice[i][j] = 3;
            }
          }
        }
      }
    }
  }

  const merges: SplitParagraphMergeCandidate[] = [];
  let i = n;
  let j = m;
  let remainingExcess = m - n;

  while (i > 0 || j > 0) {
    const c = choice[i][j];
    if (c === 3 && remainingExcess > 0) {
      merges.push({
        firstTargetBodyIndex: j - 2,
        secondTargetBodyIndex: j - 1,
        sourceBodyIndex: i - 1,
        mergedText: `${targetBody[j - 2].trim()} ${targetBody[j - 1].trim()}`,
      });
      remainingExcess--;
      i--;
      j -= 2;
    } else if (c === 1) {
      i--;
      j--;
    } else if (c === 2) {
      j--;
    } else {
      break;
    }
  }

  return merges.sort((a, b) => b.firstTargetBodyIndex - a.firstTargetBodyIndex);
}

/**
 * Kiểm tra an toàn cứng trước khi cho phép xóa đoạn thừa.
 * Tuyệt đối KHÔNG xóa nếu đoạn không thuộc các bằng chứng chắc chắn.
 */
export function detectSafeAdditionsToRemove(params: {
  sourceBody: string[];
  targetBody: string[];
  aiAdditionIndices?: number[];
  glossary?: GlossaryItem[];
}): SafeAdditionRemovalCandidate[] {
  const { sourceBody, targetBody, aiAdditionIndices = [], glossary = [] } = params;
  const maxRemovals = targetBody.length - sourceBody.length;
  if (maxRemovals <= 0 || sourceBody.length === 0) return [];

  const splitPairs = detectSplitParagraphPairs(sourceBody, targetBody, glossary);
  const splitProtectedIndices = new Set<number>();
  for (const sp of splitPairs) {
    splitProtectedIndices.add(sp.firstTargetBodyIndex);
    splitProtectedIndices.add(sp.secondTargetBodyIndex);
  }

  const aiFlaggedSet = new Set(aiAdditionIndices);
  const candidates: SafeAdditionRemovalCandidate[] = [];
  const selected = new Set<number>();

  // Ưu tiên 1: Trùng lặp kề nhau (similarity >= 0.85)
  for (let idx = 1; idx < targetBody.length && candidates.length < maxRemovals; idx++) {
    if (splitProtectedIndices.has(idx)) continue;
    const prevNorm = normalizeForDupCheck(targetBody[idx - 1]);
    const currNorm = normalizeForDupCheck(targetBody[idx]);
    if (!currNorm || !prevNorm) continue;
    if (
      currNorm === prevNorm ||
      calculateTextSimilarity(targetBody[idx - 1], targetBody[idx], 0.85).similarity >= 0.85
    ) {
      selected.add(idx);
      candidates.push({ targetBodyIndex: idx, reason: 'adjacent_duplicate' });
    }
  }

  // Ưu tiên 2: Câu nhiễu / meta-commentary rõ ràng của AI
  for (let idx = 0; idx < targetBody.length && candidates.length < maxRemovals; idx++) {
    if (selected.has(idx) || splitProtectedIndices.has(idx)) continue;
    if (AI_META_NOISE_RE.test(targetBody[idx])) {
      selected.add(idx);
      candidates.push({ targetBodyIndex: idx, reason: 'ai_meta_noise' });
    }
  }

  // Ưu tiên 3: AI QA chỉ đích danh 'addition', không thuộc cặp tách đôi và không chứa thuật ngữ bắt buộc duy nhất của nguồn
  for (let idx = 0; idx < targetBody.length && candidates.length < maxRemovals; idx++) {
    if (selected.has(idx) || splitProtectedIndices.has(idx) || !aiFlaggedSet.has(idx)) continue;

    const paraLower = targetBody[idx].toLowerCase();
    const otherParasLower = targetBody
      .filter((_, oIdx) => oIdx !== idx && !selected.has(oIdx))
      .join('\n')
      .toLowerCase();

    const losesRequiredGlossaryTerm = glossary.some((g) => {
      if (!g?.chinese || !g?.vietnamese) return false;
      const vi = g.vietnamese.trim().toLowerCase();
      if (!vi) return false;
      const inSource = sourceBody.some((sp) => sp.includes(g.chinese));
      return inSource && paraLower.includes(vi) && !otherParasLower.includes(vi);
    });

    if (!losesRequiredGlossaryTerm) {
      selected.add(idx);
      candidates.push({ targetBodyIndex: idx, reason: 'verified_ai_addition' });
    }
  }

  return candidates.sort((a, b) => b.targetBodyIndex - a.targetBodyIndex);
}
