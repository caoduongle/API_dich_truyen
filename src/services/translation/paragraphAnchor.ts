/**
 * Explicit 1-1 Paragraph Anchor Utilities (`<<P1>>`..`<<PN>>`)
 * Bảo toàn ranh giới và thứ tự từng đoạn văn qua GĐ1/GĐ2 cho mô hình nhẹ tốc độ cao
 * mà vẫn tương thích ngược 100% với JSON schema hiện có (`string`).
 */

export interface AnchoredParagraphEncoding {
  encodedText: string;
  sourceParagraphs: string[];
  expectedCount: number;
}

export interface AnchoredParagraphParseResult {
  paragraphs: string[];
  paragraphsByIndex: Record<number, string>;
  usedAnchors: boolean;
  missingIndices: number[];
  duplicateIndices: number[];
  extraCount: number;
}

const LINE_START_ANCHOR_RE = /^[ \t]*(?:\*{1,2}|_{1,2}|[-•][ \t]+)?<<\s*P(\d+)\s*>>(?:\*{1,2}|_{1,2})?[ \t]*/gm;
const ANY_ANCHOR_TOKEN_RE = /(?:\*{1,2}|_{1,2})?<<\s*P\d+\s*>>(?:\*{1,2}|_{1,2})?[ \t]*/g;
const CANDIDATE_ANCHOR_SCAN_RE = /(?:\*{1,2}|_{1,2})?<<\s*P(\d+)\s*>>(?:\*{1,2}|_{1,2})?[ \t]*/g;
const LINE_START_BULLET_PREFIX_RE = /(?:^|\n)[ \t]*[-•][ \t]+$/;
const SENTENCE_END_BEFORE_INLINE_RE = /[.!?;:,…"”'»」』)）\]】]$/;

function splitAnchorParagraphs(text: string): string[] {
  if (!text || typeof text !== 'string') return [];
  return text
    .replace(/\r\n/g, '\n')
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/**
 * Gỡ sạch toàn bộ thẻ neo `<<Pk>>` (kể cả ký tự Markdown `*`/`**`/`_` dính sát)
 * mà không làm hỏng cấu trúc xuống dòng.
 */
export function stripParagraphAnchors(text: string): string {
  if (!text || typeof text !== 'string') return '';
  return text.replace(ANY_ANCHOR_TOKEN_RE, '');
}

/**
 * Gắn nhãn neo `<<P1>>`..`<<PN>>` ở đầu từng đoạn văn không rỗng.
 */
export function encodeAnchoredParagraphs(text: string): AnchoredParagraphEncoding {
  const sourceParagraphs = splitAnchorParagraphs(text);
  const expectedCount = sourceParagraphs.length;
  if (expectedCount === 0) {
    return { encodedText: '', sourceParagraphs: [], expectedCount: 0 };
  }

  const encodedText = sourceParagraphs
    .map((para, idx) => `<<P${idx + 1}>> ${para}`)
    .join('\n\n');

  return {
    encodedText,
    sourceParagraphs,
    expectedCount,
  };
}

/**
 * Tách và đối chiếu đầu ra AI dựa trên thẻ neo `<<Pk>>` (`1 <= k <= expectedCount`).
 * - Đầu dòng: chấp nhận cả thẻ bọc Markdown (`*<<P89>>`, `**<<P89>>**`, `- <<P89>>`, `• <<P89>>`).
 * - Nội dòng: chỉ chấp nhận thẻ đứng sau dấu kết câu và tăng đơn điệu nghiêm ngặt
 *   (`parsedNum > lastMatched && parsedNum <= expectedCount`) để tránh cắt nhầm token hệ thống/game.
 */
export function parseAnchoredParagraphs(
  aiOutput: string,
  expectedCount: number
): AnchoredParagraphParseResult {
  const raw = typeof aiOutput === 'string' ? aiOutput : '';
  if (!raw.trim() || expectedCount <= 0) {
    return {
      paragraphs: [],
      paragraphsByIndex: {},
      usedAnchors: false,
      missingIndices: [],
      duplicateIndices: [],
      extraCount: 0,
    };
  }

  const normalized = raw.replace(/\r\n/g, '\n');
  const markers: Array<{
    oneBasedIndex: number;
    matchStart: number;
    contentStart: number;
  }> = [];
  let extraOutOfRangeMarkers = 0;

  CANDIDATE_ANCHOR_SCAN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CANDIDATE_ANCHOR_SCAN_RE.exec(normalized)) !== null) {
    const parsedNum = Number(match[1]);
    if (!Number.isInteger(parsedNum)) continue;

    const lineStartIdx = normalized.lastIndexOf('\n', match.index - 1) + 1;
    const prefixOnLine = normalized.slice(lineStartIdx, match.index);
    const isLineStart = /^[ \t]*(?:[-•][ \t]+)?$/.test(prefixOnLine);

    if (isLineStart) {
      let effectiveMatchStart = match.index;
      if (LINE_START_BULLET_PREFIX_RE.test(normalized.slice(lineStartIdx, match.index))) {
        effectiveMatchStart = lineStartIdx;
      }
      if (parsedNum >= 1 && parsedNum <= expectedCount) {
        markers.push({
          oneBasedIndex: parsedNum,
          matchStart: effectiveMatchStart,
          contentStart: match.index + match[0].length,
        });
      } else if (parsedNum > expectedCount) {
        extraOutOfRangeMarkers++;
      }
      continue;
    }

    // Thẻ nội dòng: chỉ nhận khi nằm sau dấu kết câu VÀ tăng đơn điệu nghiêm ngặt
    const lastAccepted = markers.length > 0 ? markers[markers.length - 1].oneBasedIndex : 0;
    const trimmedPrefix = prefixOnLine.replace(/[ \t]+$/, '');
    if (
      parsedNum >= 1 &&
      parsedNum <= expectedCount &&
      markers.length > 0 &&
      parsedNum > lastAccepted &&
      trimmedPrefix.length > 0 &&
      SENTENCE_END_BEFORE_INLINE_RE.test(trimmedPrefix)
    ) {
      markers.push({
        oneBasedIndex: parsedNum,
        matchStart: lineStartIdx + trimmedPrefix.length,
        contentStart: match.index + match[0].length,
      });
    }
  }

  if (markers.length === 0) {
    const plainParagraphs = splitAnchorParagraphs(stripParagraphAnchors(normalized));
    const paragraphsByIndex: Record<number, string> = {};
    plainParagraphs.forEach((p, idx) => {
      if (idx < expectedCount) paragraphsByIndex[idx] = p;
    });
    return {
      paragraphs: plainParagraphs,
      paragraphsByIndex,
      usedAnchors: false,
      missingIndices: [],
      duplicateIndices: [],
      extraCount: Math.max(0, plainParagraphs.length - expectedCount),
    };
  }

  const paragraphsByIndex: Record<number, string> = {};
  const seenCounts = new Map<number, number>();
  const duplicateSet = new Set<number>();

  // Nếu đoạn đầu tiên nằm ngay trước <<P2>> nhưng model lỡ quên ghi <<P1>>
  if (markers[0].oneBasedIndex === 2 && markers[0].matchStart > 0) {
    const leadingText = stripParagraphAnchors(normalized.slice(0, markers[0].matchStart))
      .replace(/\s*\n+\s*/g, ' ')
      .trim();
    if (leadingText) {
      paragraphsByIndex[0] = leadingText;
      seenCounts.set(0, 1);
    }
  }

  for (let i = 0; i < markers.length; i++) {
    const cur = markers[i];
    const zeroIdx = cur.oneBasedIndex - 1;
    const endPos = i + 1 < markers.length ? markers[i + 1].matchStart : normalized.length;
    const rawSegment = normalized.slice(cur.contentStart, endPos);
    const cleanedSegment = rawSegment
      .replace(LINE_START_ANCHOR_RE, '')
      .replace(/\s*\n+\s*/g, ' ')
      .trim();

    const prevCount = seenCounts.get(zeroIdx) || 0;
    seenCounts.set(zeroIdx, prevCount + 1);
    if (prevCount >= 1) {
      duplicateSet.add(zeroIdx);
    }

    if (cleanedSegment) {
      paragraphsByIndex[zeroIdx] = paragraphsByIndex[zeroIdx]
        ? `${paragraphsByIndex[zeroIdx]} ${cleanedSegment}`.trim()
        : cleanedSegment;
    } else if (paragraphsByIndex[zeroIdx] === undefined) {
      paragraphsByIndex[zeroIdx] = '';
    }
  }

  const missingIndices: number[] = [];
  const paragraphs: string[] = [];

  for (let idx = 0; idx < expectedCount; idx++) {
    const content = paragraphsByIndex[idx];
    if (typeof content === 'string' && content.length > 0) {
      paragraphs.push(content);
    } else {
      missingIndices.push(idx);
      delete paragraphsByIndex[idx];
    }
  }

  return {
    paragraphs,
    paragraphsByIndex,
    usedAnchors: true,
    missingIndices,
    duplicateIndices: Array.from(duplicateSet).sort((a, b) => a - b),
    extraCount: extraOutOfRangeMarkers,
  };
}
