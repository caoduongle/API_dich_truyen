/**
 * Tiện ích định vị, cuộn và bôi chọn (native selection) đoạn trích trong phần tử HTMLTextAreaElement.
 */

export interface TextareaMatchLocation {
  start: number;
  end: number;
}

/**
 * Tìm vị trí bắt đầu và kết thúc của snippet trong văn bản với cơ chế chuẩn hóa thông minh:
 * 1. Exact match
 * 2. Lược bỏ dấu ngoặc kép ("...", “...”, '...'), dấu ngoặc «...», và dấu ba chấm (...)
 * 3. Chuẩn hóa khoảng trắng liên tiếp và so khớp đoạn đầu
 */
export function findSnippetLocationInText(
  fullText: string,
  targetText: string | null | undefined
): TextareaMatchLocation | null {
  if (!fullText || !targetText || targetText.trim() === '') {
    return null;
  }

  // 1. So khớp chính xác 100%
  const exactIndex = fullText.indexOf(targetText);
  if (exactIndex !== -1) {
    return { start: exactIndex, end: exactIndex + targetText.length };
  }

  // 2. Lược bỏ dấu ngoặc kép và dấu chấm lửng bao quanh nhiều lớp
  let trimmedSnippet = targetText.trim();
  let prev = '';
  while (trimmedSnippet !== prev) {
    prev = trimmedSnippet;
    trimmedSnippet = trimmedSnippet
      .replace(/^["'“”„«\s]+/, '')
      .replace(/["'“”»\s]+$/, '')
      .replace(/\.{2,}$|…+$/, '')
      .trim();
  }

  if (trimmedSnippet.length >= 3) {
    const trimmedIndex = fullText.indexOf(trimmedSnippet);
    if (trimmedIndex !== -1) {
      return { start: trimmedIndex, end: trimmedIndex + trimmedSnippet.length };
    }
  }

  // 3. So khớp linh hoạt khoảng trắng / xuống dòng (Regex with \s+)
  try {
    const words = trimmedSnippet
      .split(/\s+/)
      .filter((w) => w.length > 0)
      .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

    if (words.length > 0) {
      const pattern = words.join('\\s+');
      const regex = new RegExp(pattern, 'm');
      const match = regex.exec(fullText);
      if (match && typeof match.index === 'number') {
        return { start: match.index, end: match.index + match[0].length };
      }
    }
  } catch {
    // Fallback nếu có lỗi regex
  }

  // 4. So khớp đoạn đầu nếu snippet dài
  if (trimmedSnippet.length >= 10) {
    const headChunk = trimmedSnippet.slice(0, 35).trim();
    if (headChunk.length >= 6) {
      const headIndex = fullText.indexOf(headChunk);
      if (headIndex !== -1) {
        const approxLength = Math.min(trimmedSnippet.length, fullText.length - headIndex);
        return { start: headIndex, end: headIndex + approxLength };
      }
    }
  }

  return null;
}

export function findParagraphLocationInText(
  fullText: string,
  paragraphIndex: number
): TextareaMatchLocation | null {
  if (!fullText || !Number.isInteger(paragraphIndex) || paragraphIndex < 0) {
    return null;
  }

  const lineRe = /[^\r\n]+/g;
  let match: RegExpExecArray | null;
  let currentIdx = 0;

  while ((match = lineRe.exec(fullText)) !== null) {
    const raw = match[0];
    const trimmed = raw.trim();
    if (!trimmed) continue;

    if (currentIdx === paragraphIndex) {
      const leadingWs = raw.indexOf(trimmed);
      const start = match.index + leadingWs;
      return { start, end: start + trimmed.length };
    }
    currentIdx++;
  }

  // Nếu thiếu đoạn ở cuối văn bản, trỏ tới đoạn cuối cùng hiện có để người dùng xem ngay vị trí hụt
  if (currentIdx > 0 && paragraphIndex >= currentIdx) {
    return findParagraphLocationInText(fullText, currentIdx - 1);
  }

  return null;
}

function applySelectionAndScroll(
  textareaEl: HTMLTextAreaElement,
  start: number,
  end: number
): void {
  try {
    textareaEl.focus();
    textareaEl.setSelectionRange(start, end);
  } catch {
    // Tránh ngoại lệ nếu textarea bị ẩn hoặc không thể focus trong môi trường DOM đặc biệt
  }

  const textBefore = textareaEl.value.slice(0, start);
  const lineCount = textBefore.split('\n').length - 1;

  let lineHeight = 21;
  if (typeof window !== 'undefined' && window.getComputedStyle) {
    try {
      const computed = window.getComputedStyle(textareaEl);
      const parsedLineHeight = parseFloat(computed.lineHeight);
      if (!isNaN(parsedLineHeight) && parsedLineHeight > 0) {
        lineHeight = parsedLineHeight;
      } else {
        const parsedFontSize = parseFloat(computed.fontSize);
        if (!isNaN(parsedFontSize) && parsedFontSize > 0) {
          lineHeight = parsedFontSize * 1.5;
        }
      }
    } catch {
      // Giữ nguyên lineHeight mặc định nếu getComputedStyle gặp lỗi
    }
  }

  const bufferLines = 2;
  textareaEl.scrollTop = Math.max(0, (lineCount - bufferLines) * lineHeight);
}

/**
 * Định vị đoạn văn bản theo chỉ số đoạn (0-based) khi không có snippet trích dẫn.
 */
export function scrollAndSelectParagraphInTextarea(
  textareaEl: HTMLTextAreaElement | null | undefined,
  paragraphIndex: number | undefined
): boolean {
  if (!textareaEl || typeof paragraphIndex !== 'number' || !Number.isInteger(paragraphIndex) || paragraphIndex < 0) {
    return false;
  }

  const match = findParagraphLocationInText(textareaEl.value, paragraphIndex);
  if (!match) {
    return false;
  }

  applySelectionAndScroll(textareaEl, match.start, match.end);
  return true;
}

/**
 * Định vị đoạn văn bản trong textarea, cuộn mượt và bôi chọn đoạn khớp.
 *
 * @param textareaEl - Tham chiếu tới phần tử HTMLTextAreaElement cần thao tác.
 * @param targetText - Đoạn trích văn bản cần tìm kiếm và bôi chọn.
 * @returns boolean - `true` nếu tìm thấy và bôi chọn thành công; `false` nếu không tìm thấy hoặc input không hợp lệ.
 */
export function scrollAndSelectInTextarea(
  textareaEl: HTMLTextAreaElement | null | undefined,
  targetText: string | null | undefined
): boolean {
  if (!textareaEl || !targetText || targetText.trim() === '') {
    return false;
  }

  const match = findSnippetLocationInText(textareaEl.value, targetText);
  if (!match) {
    return false;
  }

  applySelectionAndScroll(textareaEl, match.start, match.end);
  return true;
}
