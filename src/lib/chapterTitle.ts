/**
 * Single Source of Truth xử lý tiêu đề chương tiếng Trung / tiếng Việt (Feature 179).
 *
 * Module lá thuần TypeScript: TUYỆT ĐỐI không import từ `src/lib/text.ts`
 * để tránh vòng phụ thuộc tròn khi `text.ts` re-export các hàm tiêu đề.
 */

export type TitleResolutionSource =
  | 'translated_body'
  | 'chapter_metadata'
  | 'fallback_numbered';

export interface ResolvedExportTitle {
  formattedTitle: string;
  titleSource: TitleResolutionSource;
  usedFallbackTitle: boolean;
  extractedLineIndex: number | null;
}

export interface SourceTitleInjectionResult {
  effectiveSourceText: string;
  injectedTitle: boolean;
  sourceTitle: string | null;
}

const HAN_CHAR_G_RE = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g;
const INVISIBLE_PROMPT_CHARS_RE =
  /[\u200B-\u200D\uFEFF\u200E\u200F\u202A-\u202E\u2060-\u2064\u206A-\u206F]/g;
const UNICODE_TAG_CHARS_RE = /[\u{E0000}-\u{E007F}]/gu;

const MAX_TITLE_LINE_LENGTH = 160;
const MAX_SOURCE_TITLE_PROMPT_LENGTH = 200;
const MAX_CHAPTER_NUMERAL = 999_999;

const PART_INDICATOR_REGEX_G =
  /[\(\[（【]\s*(?:\d+\s*[\/|／]\s*\d+|phần\s*\d+|đoạn\s*\d+)\s*[\)\]）】]/gi;
const LEADING_DECORATORS_RE = /^[\s*#\-—_=:]+/;
const TRAILING_DECORATORS_RE = /[\s*_#]+$/;
const OPENING_DIALOGUE_QUOTE_RE = /^["“«「『]/u;

const PLACEHOLDER_TITLES_RE =
  /^(?:khởi\s+đầu\s*\/\s*phần\s+mở\s+đầu|phần\s+\d+|chương\s+không\s+tên|không\s+tiêu\s+đề|untitled)$/iu;

const NUMBER_TOKEN_SRC =
  '(?:\\d+|[IVXLCDM]+|một|hai|ba|bốn|năm|sáu|bảy|tám|chín|mười|trăm|ngàn|vạn|nhất|nhị|tam|tứ|ngũ|lục|thất|bát|cửu|thập|[\\d零〇一二三四五六七八九十百千万兩萬壹贰叁貳參肆伍陆陸柒捌玖拾佰仟]+)';

const NUMBERED_TITLE_RE = new RegExp(
  `^(?:(?:Chương|Chapter|Hồi|Quyển|Tập)\\s+${NUMBER_TOKEN_SRC}|Thứ\\s+${NUMBER_TOKEN_SRC}(?:\\s*chương)?)(?=$|\\s|[:.\\-—–,()（\\[【])`,
  'iu'
);

const CHINESE_CHAPTER_TITLE_RE =
  /^第\s*([\d零〇一二三四五六七八九十百千万兩萬壹贰叁貳參肆伍陆陸柒捌玖拾佰仟]+)\s*[章节回卷](?:\s*(.*))?$/;

const CHINESE_SPECIAL_TITLE_RULES: Array<{
  pattern: RegExp;
  vietnameseLabel: string;
}> = [
  { pattern: /^(?:楔子|序章|序幕|引子)(?:\s*(.*))?$/, vietnameseLabel: 'Lời mở đầu' },
  { pattern: /^(?:番外篇|番外)(?:\s*(.*))?$/, vietnameseLabel: 'Ngoại truyện' },
  { pattern: /^尾声(?:\s*(.*))?$/, vietnameseLabel: 'Vĩ thanh' },
  { pattern: /^终章(?:\s*(.*))?$/, vietnameseLabel: 'Chương cuối' },
  { pattern: /^后记(?:\s*(.*))?$/, vietnameseLabel: 'Hậu ký' },
];

const SPECIAL_VN_TITLE_RE =
  /^(?:Lời mở đầu|Phần mở đầu|Mở đầu|Ngoại truyện|Phiên ngoại|Vĩ thanh|Chương cuối|Hậu ký)(?=$|\s*(?:[:.\-—–(\[（]|(?:\d+|[IVXLCDM]+)(?=$|\s|[:.\-—–(\[（])))/iu;

const SPECIAL_ZH_TITLE_RE =
  /^(?:楔子|序章|序幕|引子|番外篇|番外|尾声|终章|后记)(?=$|\s*(?:[:：.\-—–(\[（]|(?:[\d零〇一二三四五六七八九十百千万兩萬壹贰叁貳參肆伍陆陸柒捌玖拾佰仟]+)(?=$|\s|[:：.\-—–(\[（])))/;

const CHINESE_DIGIT_VALUES: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  壹: 1,
  二: 2,
  贰: 2,
  貳: 2,
  两: 2,
  兩: 2,
  三: 3,
  叁: 3,
  參: 3,
  四: 4,
  肆: 4,
  五: 5,
  伍: 5,
  六: 6,
  陆: 6,
  陸: 6,
  七: 7,
  柒: 7,
  八: 8,
  捌: 8,
  九: 9,
  玖: 9,
};

const CHINESE_UNIT_VALUES: Record<string, number> = {
  十: 10,
  拾: 10,
  百: 100,
  佰: 100,
  千: 1000,
  仟: 1000,
  万: 10000,
  萬: 10000,
};

function sanitizeInvisibleChars(text: string): string {
  if (!text || typeof text !== 'string') return '';
  return text.replace(INVISIBLE_PROMPT_CHARS_RE, '').replace(UNICODE_TAG_CHARS_RE, '');
}

/**
 * Đếm số ký tự chữ Hán (CJK Unified Ideographs + Extension A + Compatibility).
 */
export function countHanCharacters(text: string): number {
  if (!text || typeof text !== 'string') return 0;
  const matches = text.match(HAN_CHAR_G_RE);
  return matches ? matches.length : 0;
}

function parseChineseSectionUnderWan(chars: string[]): number | null {
  if (chars.length === 0) return 0;

  let section = 0;
  let currentDigit: number | null = null;
  let lastUnit = 0;
  let hadZeroPlaceholder = false;

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch in CHINESE_DIGIT_VALUES) {
      const val = CHINESE_DIGIT_VALUES[ch];
      if (val === 0) {
        hadZeroPlaceholder = true;
        currentDigit = null;
      } else {
        if (currentDigit !== null) {
          return null;
        }
        currentDigit = val;
      }
      continue;
    }

    if (ch in CHINESE_UNIT_VALUES) {
      const unit = CHINESE_UNIT_VALUES[ch];
      if (unit >= 10000) return null;
      const factor = currentDigit !== null ? currentDigit : unit === 10 ? 1 : null;
      if (factor === null) return null;
      section += factor * unit;
      currentDigit = null;
      lastUnit = unit;
      hadZeroPlaceholder = false;
      continue;
    }

    return null;
  }

  if (currentDigit !== null) {
    // Dạng rút gọn không ghi đơn vị cuối như 一百二 (= 120), 两千三 (= 2300)
    if (!hadZeroPlaceholder && lastUnit >= 100) {
      section += currentDigit * (lastUnit / 10);
    } else {
      section += currentDigit;
    }
  }

  return section;
}

/**
 * Chuyển đổi số chương Ả Rập hoặc chữ số Hán (giản thể, phồn thể, toàn giác NFKC,
 * dạng nhân hệ số và dạng ghép vị trí như 二零二五 -> 2025) sang số nguyên dương.
 */
export function parseChineseNumeral(raw: string): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const normalized = sanitizeInvisibleChars(raw).normalize('NFKC').trim();
  if (!normalized || normalized.length > 24) return null;

  if (/^\d+$/.test(normalized)) {
    const num = Number.parseInt(normalized, 10);
    return Number.isSafeInteger(num) && num >= 1 && num <= MAX_CHAPTER_NUMERAL ? num : null;
  }

  const chars = Array.from(normalized);
  if (chars.some((c) => !(c in CHINESE_DIGIT_VALUES) && !(c in CHINESE_UNIT_VALUES))) {
    return null;
  }

  const hasUnit = chars.some((c) => c in CHINESE_UNIT_VALUES);
  if (!hasUnit) {
    // Dạng ghép vị trí thuần chữ số như 二零二五 -> 2025, 一零五 -> 105
    const digitsOnly = chars.map((c) => String(CHINESE_DIGIT_VALUES[c])).join('');
    const num = Number.parseInt(digitsOnly, 10);
    return Number.isSafeInteger(num) && num >= 1 && num <= MAX_CHAPTER_NUMERAL ? num : null;
  }

  const wanIndices = chars
    .map((c, idx) => (c === '万' || c === '萬' ? idx : -1))
    .filter((idx) => idx >= 0);
  if (wanIndices.length > 1) {
    return null;
  }

  let total = 0;
  if (wanIndices.length === 1) {
    const wanIdx = wanIndices[0];
    const upperChars = chars.slice(0, wanIdx);
    const lowerChars = chars.slice(wanIdx + 1);
    if (upperChars.length === 0) return null;

    const upperVal = parseChineseSectionUnderWan(upperChars);
    let lowerVal = parseChineseSectionUnderWan(lowerChars);
    if (upperVal === null || lowerVal === null || upperVal <= 0) return null;
    if (lowerChars.length === 1 && (CHINESE_DIGIT_VALUES[lowerChars[0]] ?? 0) > 0) {
      lowerVal = CHINESE_DIGIT_VALUES[lowerChars[0]] * 1000;
    }
    total = upperVal * 10000 + lowerVal;
  } else {
    const val = parseChineseSectionUnderWan(chars);
    if (val === null) return null;
    total = val;
  }

  return Number.isSafeInteger(total) && total >= 1 && total <= MAX_CHAPTER_NUMERAL ? total : null;
}

/**
 * Gỡ bỏ ký tự trang trí/Markdown thừa và chỉ dấu chia phần kỹ thuật (1/2), [Phần 1],
 * đồng thời giữ nguyên chỉ dấu nội dung hợp lệ như (Thượng), (Trung), (Hạ).
 */
export function stripTitleDecorators(title: string): string {
  if (!title || typeof title !== 'string') return '';
  let clean = sanitizeInvisibleChars(title).normalize('NFC').trim();
  if (!clean) return '';

  // Gỡ bọc Markdown/ký tự trang trí ở cả hai đầu lặp cho tới khi ổn định (vd: ### **Chương 1**)
  for (let i = 0; i < 4; i++) {
    const next = clean
      .replace(LEADING_DECORATORS_RE, '')
      .replace(TRAILING_DECORATORS_RE, '')
      .trim();
    if (next === clean) break;
    clean = next;
  }

  clean = clean.replace(PART_INDICATOR_REGEX_G, ' ').replace(/\s{2,}/g, ' ').trim();
  clean = clean.replace(TRAILING_DECORATORS_RE, '').trim();
  return clean;
}

/**
 * Kiểm tra xem tên chương có phải nhãn giữ chỗ kỹ thuật tạo khi nhập file hay không.
 */
export function isPlaceholderChapterTitle(title: string): boolean {
  const clean = stripTitleDecorators(title);
  if (!clean) return true;
  return PLACEHOLDER_TITLES_RE.test(clean);
}

/**
 * Kiểm tra một dòng có phải tiêu đề chương hợp lệ (đánh số hoặc tiêu đề đặc biệt),
 * có lớp bảo vệ chống nhận nhầm câu văn xuôi hoặc lời thoại.
 */
export function isChapterTitleLine(line: string): boolean {
  if (!line || typeof line !== 'string') return false;
  const trimmed = sanitizeInvisibleChars(line).trim();
  if (!trimmed || OPENING_DIALOGUE_QUOTE_RE.test(trimmed)) return false;

  const clean = stripTitleDecorators(trimmed);
  if (!clean || clean.length > MAX_TITLE_LINE_LENGTH) return false;
  if (OPENING_DIALOGUE_QUOTE_RE.test(clean)) return false;

  const normalizedForNum = clean.normalize('NFKC');
  if (NUMBERED_TITLE_RE.test(normalizedForNum)) {
    return true;
  }
  if (/^第\s*[\d零〇一二三四五六七八九十百千万兩萬壹贰叁貳參肆伍陆陸柒捌玖拾佰仟]+\s*[章节回卷]/.test(normalizedForNum)) {
    return true;
  }
  if (SPECIAL_VN_TITLE_RE.test(clean)) {
    return true;
  }
  if (SPECIAL_ZH_TITLE_RE.test(normalizedForNum)) {
    return true;
  }
  return false;
}

/**
 * Trả về true khi dòng là tiêu đề chương hợp lệ và hoàn toàn không chứa chữ Hán.
 */
export function isCleanVietnameseChapterTitle(line: string): boolean {
  if (!isChapterTitleLine(line)) return false;
  const clean = stripTitleDecorators(line);
  return clean.length > 0 && countHanCharacters(clean) === 0;
}

/**
 * Trích xuất tiêu đề chương sạch từ dòng không rỗng đầu tiên nếu hợp lệ.
 */
export function extractChapterTitle(text: string): string | null {
  if (!text || typeof text !== 'string') return null;
  const lines = text.trim().split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return null;
  if (isChapterTitleLine(lines[0])) {
    return stripTitleDecorators(lines[0]) || lines[0];
  }
  return null;
}

const DIVIDER_LINE_RE = /^(?:[*=~·—_-]{3,}|(?:\*\s*){3,})$/;

/**
 * Tự động phát hiện và tách dòng nếu tiêu đề chương bị dính liền với câu văn mở đầu
 * (kể cả khi phía trước có các dòng trống hoặc dòng phân cách trang trí như *** / ---).
 */
export function separateChapterTitleAndBody(text: string): string {
  if (!text || typeof text !== 'string') return '';
  const trimmed = text.trim();
  if (!trimmed) return '';

  const lines = trimmed.split('\n');
  if (lines.length === 0) return trimmed;

  let firstContentIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const candidate = lines[i].trim();
    if (!candidate || DIVIDER_LINE_RE.test(candidate)) {
      continue;
    }
    firstContentIdx = i;
    break;
  }
  if (firstContentIdx < 0) return trimmed;

  const rawFirstLine = lines[firstContentIdx].trim();
  const normalizedFirstLine = rawFirstLine
    .replace(/^\*{2}(.+?)\*{2}(?=\s|[.:?!\-—]|$)/, '$1')
    .replace(/^#{1,6}\s+/, '')
    .trim();

  const numberedPrefix =
    `(?:Chương|Chapter|Hồi|Quyển|Tập|Thứ\\s+\\d+\\s*chương|第\\s*[\\d零〇一二三四五六七八九十百千万兩萬]+\\s*[章节回卷])\\s*(?:\\d+|[IVXLCDM]+|[a-zA-ZÀ-ỹ0-9零〇一二三四五六七八九十百千万兩萬]+)?\\s*(?:[:.\\-—–]\\s*[^.!?\\n]+)?`;
  const specialPrefix =
    `(?:Lời mở đầu|Phần mở đầu|Mở đầu|Ngoại truyện|Phiên ngoại|Vĩ thanh|Chương cuối|Hậu ký|楔子|序章|序幕|引子|番外篇|番外|尾声|终章|后记)(?:\\s*(?:\\d+|[IVXLCDM]+))?(?:\\s*[:.\\-—–]\\s*[^.!?\\n]+)?`;

  const titleSeparationRegex = new RegExp(
    `^((?:${numberedPrefix})|(?:${specialPrefix}))([.?!\\-。？！])\\s+([A-ZÀ-Ỹ0-9"“'‘\\p{L}].*)$`,
    'u'
  );

  const match = normalizedFirstLine.match(titleSeparationRegex);
  if (match) {
    const detectedTitle = stripTitleDecorators(match[1]);
    const firstSentence = match[3].trim();
    if (detectedTitle && isChapterTitleLine(detectedTitle) && firstSentence) {
      const remainingLines = lines.slice(firstContentIdx + 1);
      return [detectedTitle, '', firstSentence, ...remainingLines].join('\n');
    }
  }

  return trimmed;
}

/**
 * Bảo toàn và khôi phục tiêu đề chương từ bản dịch thô (Phase 1) sang bản chuốt (Phase 2).
 * Nếu Phase 2 làm rơi tiêu đề hoặc để sót chữ Hán vào tiêu đề vốn đã sạch, tự động khôi phục từ Phase 1.
 */
export function ensureChapterTitlePreserved(rawText: string, polishedText: string): string {
  if (!rawText || typeof rawText !== 'string') {
    return separateChapterTitleAndBody(polishedText || '');
  }
  if (!polishedText || typeof polishedText !== 'string') return '';

  const rawTitle = extractChapterTitle(rawText);
  if (!rawTitle) {
    return separateChapterTitleAndBody(polishedText);
  }

  const cleanedPolished = separateChapterTitleAndBody(polishedText).trim();
  const polishedTitle = extractChapterTitle(cleanedPolished);

  if (!polishedTitle) {
    return [rawTitle, '', cleanedPolished].join('\n');
  }

  if (countHanCharacters(rawTitle) === 0 && countHanCharacters(polishedTitle) > 0) {
    const polishedLines = cleanedPolished.split('\n');
    const rest = polishedLines.slice(1).join('\n').trimStart();
    return rest ? [rawTitle, '', rest].join('\n') : rawTitle;
  }

  return cleanedPolished;
}

function sanitizeSourceTitleForInjection(title?: string): string {
  if (!title || typeof title !== 'string') return '';
  return sanitizeInvisibleChars(title)
    .normalize('NFC')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, MAX_SOURCE_TITLE_PROMPT_LENGTH);
}

/**
 * Bổ sung tiêu đề chương nguồn vào đầu ngữ cảnh dịch nếu phần thân đầu vào
 * chưa chứa dòng tiêu đề (phổ biến sau khi tách file TXT).
 */
export function ensureSourceTextIncludesChapterTitle(
  sourceText: string,
  chapterTitle?: string
): SourceTitleInjectionResult {
  const cleanSource = typeof sourceText === 'string' ? sourceText.trim() : '';
  const existingSourceTitle = extractChapterTitle(cleanSource);
  if (existingSourceTitle) {
    return {
      effectiveSourceText: sourceText,
      injectedTitle: false,
      sourceTitle: existingSourceTitle,
    };
  }

  const safeTitle = sanitizeSourceTitleForInjection(chapterTitle);
  // Chỉ ghép tiêu đề vào văn bản nguồn gửi AI khi tiêu đề chứa chữ Hán cần dịch;
  // tránh chen nhãn tiếng Việt mặc định (vd: "Chương 1") vào văn bản tiếng Trung gốc.
  if (!safeTitle || isPlaceholderChapterTitle(safeTitle) || countHanCharacters(safeTitle) === 0) {
    return {
      effectiveSourceText: sourceText,
      injectedTitle: false,
      sourceTitle: null,
    };
  }

  // Tránh nhân đôi nếu dòng đầu tuy không khớp mẫu tiêu đề nhưng trùng hệt tên chương
  const firstSourceLine = cleanSource.split(/\r?\n/)[0]?.trim() || '';
  if (
    firstSourceLine &&
    stripTitleDecorators(firstSourceLine).toLowerCase() ===
      stripTitleDecorators(safeTitle).toLowerCase()
  ) {
    return {
      effectiveSourceText: sourceText,
      injectedTitle: false,
      sourceTitle: stripTitleDecorators(firstSourceLine) || safeTitle,
    };
  }

  const combined = cleanSource ? `${safeTitle}\n\n${cleanSource}` : safeTitle;
  return {
    effectiveSourceText: combined,
    injectedTitle: true,
    sourceTitle: safeTitle,
  };
}

function stripAnyHanText(text: string): string {
  return text.replace(HAN_CHAR_G_RE, '').replace(/\s{2,}/g, ' ').trim();
}

/**
 * Sinh tiêu đề tiếng Việt sạch (đảm bảo tuyệt đối 0 ký tự chữ Hán)
 * từ tiêu đề gốc bất kỳ hoặc fallback sang `Chương <defaultIndex>`.
 */
export function buildFallbackVietnameseTitle(rawTitle: string, defaultIndex: number): string {
  const safeDefaultIndex = Math.max(1, Math.floor(Number.isFinite(defaultIndex) ? defaultIndex : 1));
  const clean = stripTitleDecorators(rawTitle).normalize('NFKC');

  if (!clean) {
    return `Chương ${safeDefaultIndex}`;
  }

  // 1. Tiêu đề đặc biệt tiếng Trung (楔子, 序章, 番外, 尾声, 终章, 后记)
  for (const rule of CHINESE_SPECIAL_TITLE_RULES) {
    const m = clean.match(rule.pattern);
    if (m) {
      const rest = (m[1] || '').trim().replace(/^[:：.\-—–\s]+/, '').trim();
      if (!rest) return rule.vietnameseLabel;
      const parsedNum = parseChineseNumeral(rest);
      if (parsedNum !== null && /^[\d零〇一二三四五六七八九十百千万兩萬壹贰叁貳參肆伍陆陸柒捌玖拾佰仟]+$/.test(rest)) {
        return `${rule.vietnameseLabel} ${parsedNum}`;
      }
      if (countHanCharacters(rest) === 0) {
        return `${rule.vietnameseLabel}: ${rest}`;
      }
      const leadingNumMatch = rest.match(/^([\d零〇一二三四五六七八九十百千万兩萬]+)(.*)$/);
      if (leadingNumMatch) {
        const leadingNum = parseChineseNumeral(leadingNumMatch[1]);
        const cleanSub = countHanCharacters(leadingNumMatch[2]) === 0
          ? leadingNumMatch[2].replace(/^[:：.\-—–\s]+/, '').trim()
          : '';
        if (leadingNum !== null) {
          return cleanSub
            ? `${rule.vietnameseLabel} ${leadingNum}: ${cleanSub}`
            : `${rule.vietnameseLabel} ${leadingNum}`;
        }
      }
      return rule.vietnameseLabel;
    }
  }

  // 2. Tiêu đề đánh số tiếng Trung: 第X章/节/回/卷
  const zhMatch = clean.match(CHINESE_CHAPTER_TITLE_RE);
  if (zhMatch) {
    const parsedNum = parseChineseNumeral(zhMatch[1]);
    const chapterNum = parsedNum !== null ? parsedNum : safeDefaultIndex;
    const rawSub = (zhMatch[2] || '').trim().replace(/^[:：.\-—–\s]+/, '').trim();
    if (rawSub && countHanCharacters(rawSub) === 0) {
      return `Chương ${chapterNum}: ${rawSub}`;
    }
    return `Chương ${chapterNum}`;
  }

  // 3. Nếu còn chữ Hán rải rác (ví dụ "Chương 5: 暗夜") -> tách giữ phần tiếng Việt hợp lệ hoặc rơi về Chương N
  if (countHanCharacters(clean) > 0) {
    const stripped = stripAnyHanText(clean).replace(/[:：.\-—–\s]+$/, '').trim();
    if (stripped && isCleanVietnameseChapterTitle(stripped)) {
      return stripped;
    }
    const embeddedArabic = stripped.match(/(?:Chương|Chapter|Hồi|Quyển|Tập)\s*(\d+)/i);
    if (embeddedArabic) {
      return `Chương ${embeddedArabic[1]}`;
    }
    return `Chương ${safeDefaultIndex}`;
  }

  // 4. Đã là tiếng Việt sạch (0 chữ Hán)
  const nfcClean = stripTitleDecorators(rawTitle);
  if (SPECIAL_VN_TITLE_RE.test(nfcClean) || NUMBERED_TITLE_RE.test(nfcClean.normalize('NFKC'))) {
    return nfcClean;
  }

  if (/^\d+/.test(nfcClean)) {
    return `Chương ${nfcClean}`;
  }

  return `Chương ${safeDefaultIndex}: ${nfcClean}`;
}

/**
 * Phân giải tiêu đề tiếng Việt sạch (0 chữ Hán) cho xuất bản TXT / Web Publish.
 * Thứ tự ưu tiên:
 * 1. Tiêu đề tiếng Việt sạch trích từ vùng đầu bản dịch (`translated_body`).
 * 2. Tiêu đề tiếng Việt sạch trên metadata `chapterTitle` (`chapter_metadata`).
 * 3. Tiêu đề dự phòng tất định 0 chữ Hán (`fallback_numbered`).
 */
export function resolveExportChapterTitle(input: {
  index: number;
  chapterTitle: string;
  translatedText: string;
  sourceText?: string;
}): ResolvedExportTitle {
  const safeIndex = Math.max(1, Math.floor(Number.isFinite(input.index) ? input.index : 1));
  const normalizedContent = separateChapterTitleAndBody((input.translatedText || '').trim());
  const rawLines = normalizedContent ? normalizedContent.split(/\r?\n/) : [];

  let extractedLineIndex: number | null = null;
  let detectedLine = '';

  // Chỉ kiểm tra các dòng đầu trước dòng thân thực sự đầu tiên
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i].trim();
    if (!line || DIVIDER_LINE_RE.test(line)) {
      continue;
    }
    if (isChapterTitleLine(line)) {
      extractedLineIndex = i;
      detectedLine = line;
    }
    break;
  }

  // 1. Ưu tiên tiêu đề tiếng Việt sạch từ bản dịch
  if (detectedLine && isCleanVietnameseChapterTitle(detectedLine)) {
    return {
      formattedTitle: stripTitleDecorators(detectedLine),
      titleSource: 'translated_body',
      usedFallbackTitle: false,
      extractedLineIndex,
    };
  }

  // 2. Fallback sang chapterTitle nếu đã là tiếng Việt sạch (và không phải placeholder kỹ thuật)
  const cleanMetaTitle = stripTitleDecorators(input.chapterTitle || '');
  if (
    cleanMetaTitle &&
    countHanCharacters(cleanMetaTitle) === 0 &&
    !isPlaceholderChapterTitle(cleanMetaTitle)
  ) {
    return {
      formattedTitle: buildFallbackVietnameseTitle(cleanMetaTitle, safeIndex),
      titleSource: 'chapter_metadata',
      usedFallbackTitle: false,
      extractedLineIndex,
    };
  }

  // 3. Fallback tất định 0 chữ Hán (chuyển số Hán từ dòng đầu bản dịch, metadata hoặc sourceText)
  const metaSeed =
    input.chapterTitle && !isPlaceholderChapterTitle(input.chapterTitle)
      ? input.chapterTitle
      : '';
  const sourceSeed = extractChapterTitle(input.sourceText || '') || '';
  const fallbackSeed = detectedLine || metaSeed || sourceSeed || '';
  const fallbackTitle = buildFallbackVietnameseTitle(fallbackSeed, safeIndex);
  return {
    formattedTitle: fallbackTitle,
    titleSource: 'fallback_numbered',
    usedFallbackTitle: true,
    extractedLineIndex,
  };
}
