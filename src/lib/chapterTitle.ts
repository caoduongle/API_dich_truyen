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

export interface ChapterNumberPrefixSpan {
  start: number;
  end: number;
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
  '(?:\\d+|[IVXLCDM]+|một|hai|ba|bốn|năm|sáu|bảy|bẩy|tám|chín|mười|trăm|nghìn|ngàn|vạn|nhất|nhị|tam|tứ|ngũ|lục|thất|bát|cửu|thập|[\\d零〇一二三四五六七八九十百千万兩萬壹贰叁貳參肆伍陆陸柒捌玖拾佰仟]+)';

const NUMBERED_TITLE_RE = new RegExp(
  `^(?:(?:Chương|Hồi|Quyển|Tập)\\s+(?:thứ\\s+)?${NUMBER_TOKEN_SRC}|Chapter\\s+${NUMBER_TOKEN_SRC}|Thứ\\s+${NUMBER_TOKEN_SRC}(?:\\s*chương)?)(?=$|\\s|[:.\\-—–,()（\\[【])`,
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

const VN_DIGIT_VALUES: Record<string, number> = {
  không: 0,
  một: 1,
  mốt: 1,
  hai: 2,
  ba: 3,
  bốn: 4,
  tư: 4,
  năm: 5,
  lăm: 5,
  nhăm: 5,
  sáu: 6,
  bảy: 7,
  bẩy: 7,
  tám: 8,
  chín: 9,
  nhất: 1,
  nhị: 2,
  tam: 3,
  tứ: 4,
  ngũ: 5,
  lục: 6,
  thất: 7,
  bát: 8,
  cửu: 9,
};

const VN_ZERO_PLACEHOLDERS = new Set<string>(['linh', 'lẻ']);

const VN_UNIT_VALUES: Record<string, number> = {
  mười: 10,
  mươi: 10,
  thập: 10,
  trăm: 100,
  bách: 100,
  nghìn: 1000,
  ngàn: 1000,
  thiên: 1000,
  vạn: 10000,
};

const STRICT_ROMAN_NUMERAL_RE =
  /^M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/;

const ROMAN_DIGIT_VALUES: Record<string, number> = {
  I: 1,
  V: 5,
  X: 10,
  L: 50,
  C: 100,
  D: 500,
  M: 1000,
};

const TITLE_PREFIX_DELIM_RE = /^[\s:：.\-—–,()（\[【*_#]/;
const CHINESE_PREFIX_AT_START_RE =
  /^第\s*([\d０-９零〇一二三四五六七八九十百千万两兩萬壹贰叁貳參肆伍陆陸柒捌玖拾佰仟]+)\s*[章节回卷]/;
const LABELED_PREFIX_AT_START_RE =
  /^(?:(Chương|Hồi|Quyển|Tập)(?:\s+thứ)?|(Chapter|Thứ))\s+/iu;
const ARABIC_TOKEN_RE = /^([\d０-９]+)(?=$|[\s:：.\-—–,()（\[【*_#])/;
const CHINESE_NUM_TOKEN_RE =
  /^([零〇一二三四五六七八九十百千万两兩萬壹贰叁貳參肆伍陆陸柒捌玖拾佰仟]+)(?=$|[\s:：.\-—–,()（\[【*_#])/;
const UPPER_ROMAN_TOKEN_RE = /^([IVXLCDM]+)(?=$|[\s:：.\-—–,()（\[【*_#])/;
const THU_CHUONG_SUFFIX_RE = /^\s*chương(?=$|[\s:：.\-—–,()（\[【*_#])/iu;

/**
 * Kiểm tra một ký tự có phải ký tự chữ số/đơn vị số Hán hay không (giản thể, phồn thể, chữ hoa tài chính).
 */
export function isChineseNumeralChar(ch: string): boolean {
  if (!ch || typeof ch !== 'string') return false;
  const norm = ch.normalize('NFKC');
  return norm.length === 1 && (norm in CHINESE_DIGIT_VALUES || norm in CHINESE_UNIT_VALUES);
}

/**
 * Kiểm tra toàn bộ chuỗi có phải thuần ký tự chữ số Hán (ví dụ: 十七, 二十七, 十三) hay không.
 */
export function isPureChineseNumeral(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  const norm = sanitizeInvisibleChars(text).normalize('NFKC').trim();
  if (!norm) return false;
  for (const ch of norm) {
    if (!isChineseNumeralChar(ch)) return false;
  }
  return true;
}

/**
 * Phân tích số La Mã viết hoa chuẩn (VII -> 7, XVII -> 17, XXVII -> 27).
 */
export function parseRomanNumeral(raw: string): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = sanitizeInvisibleChars(raw).trim();
  if (!trimmed || !STRICT_ROMAN_NUMERAL_RE.test(trimmed)) return null;

  let total = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const cur = ROMAN_DIGIT_VALUES[trimmed[i]];
    const next = i + 1 < trimmed.length ? ROMAN_DIGIT_VALUES[trimmed[i + 1]] : 0;
    total += cur < next ? -cur : cur;
  }
  return Number.isSafeInteger(total) && total >= 1 && total <= MAX_CHAPTER_NUMERAL ? total : null;
}

function parseVietnameseSectionUnderWan(tokens: string[]): number | null {
  if (tokens.length === 0) return 0;

  let section = 0;
  let currentDigit: number | null = null;
  let lastUnit = 0;
  let afterZeroPlaceholder = false;
  let afterTensUnit = false;

  for (const tok of tokens) {
    if (VN_ZERO_PLACEHOLDERS.has(tok)) {
      if (lastUnit < 100 || currentDigit !== null || afterZeroPlaceholder) {
        return null;
      }
      afterZeroPlaceholder = true;
      afterTensUnit = false;
      continue;
    }

    if (tok in VN_DIGIT_VALUES) {
      const val = VN_DIGIT_VALUES[tok];
      if (val === 0) {
        if (lastUnit < 100 || currentDigit !== null || afterZeroPlaceholder) {
          return null;
        }
        currentDigit = 0;
        afterZeroPlaceholder = true;
        afterTensUnit = false;
        continue;
      }

      if (afterTensUnit || afterZeroPlaceholder) {
        if (currentDigit !== null && !(afterZeroPlaceholder && currentDigit === 0)) {
          return null;
        }
        section += val;
        currentDigit = null;
        afterTensUnit = false;
        afterZeroPlaceholder = false;
        lastUnit = 1;
        continue;
      }
      if (currentDigit !== null) return null;
      if (lastUnit === 1) return null;
      currentDigit = val;
      continue;
    }

    if (tok in VN_UNIT_VALUES) {
      const unit = VN_UNIT_VALUES[tok];
      if (unit >= 10000) return null;

      if (tok === 'mươi') {
        if (currentDigit === null || currentDigit < 2) return null;
        if (lastUnit !== 0 && lastUnit < 100) return null;
      } else if (tok === 'mười') {
        if (currentDigit !== null) return null;
        if (lastUnit !== 0 && lastUnit < 100) return null;
      } else if (tok === 'thập') {
        if (currentDigit !== null && currentDigit < 2) return null;
        if (lastUnit !== 0 && lastUnit < 100) return null;
      } else {
        // trăm / bách / nghìn / ngàn / thiên
        if (currentDigit === null) return null;
        if (currentDigit === 0 && !afterZeroPlaceholder) return null;
        if (lastUnit !== 0 && lastUnit <= unit) return null;
      }

      const factor = currentDigit !== null ? currentDigit : 1;
      section += factor * unit;
      currentDigit = null;
      afterZeroPlaceholder = false;
      afterTensUnit = unit === 10;
      lastUnit = unit;
      continue;
    }

    return null;
  }

  if (afterZeroPlaceholder) return null;
  if (currentDigit !== null) {
    if (currentDigit === 0 || lastUnit === 1) return null;
    section += currentDigit;
  }

  return section;
}

function parseVietnameseNumeralTokens(tokens: string[]): number | null {
  if (tokens.length === 0) return null;

  const vanIndices = tokens
    .map((tok, idx) => (tok === 'vạn' ? idx : -1))
    .filter((idx) => idx >= 0);
  if (vanIndices.length > 1) return null;

  let total = 0;
  if (vanIndices.length === 1) {
    const vanIdx = vanIndices[0];
    const upper = tokens.slice(0, vanIdx);
    const lower = tokens.slice(vanIdx + 1);
    if (upper.length === 0) return null;

    const upperVal = parseVietnameseSectionUnderWan(upper);
    const lowerVal = parseVietnameseSectionUnderWan(lower);
    if (upperVal === null || lowerVal === null || upperVal <= 0) return null;
    total = upperVal * 10000 + lowerVal;
  } else {
    const val = parseVietnameseSectionUnderWan(tokens);
    if (val === null) return null;
    total = val;
  }

  return Number.isSafeInteger(total) && total >= 1 && total <= MAX_CHAPTER_NUMERAL ? total : null;
}

/**
 * Phân tích chữ số tiếng Việt và Hán-Việt phổ thông (bảy -> 7, mười bảy -> 17,
 * hai mươi bảy -> 27, một trăm linh bảy -> 107, thập thất -> 17, nhị thập thất -> 27).
 */
export function parseVietnameseNumeral(raw: string): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = sanitizeInvisibleChars(raw)
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  const tokens = cleaned.split(' ');
  if (tokens.length > 12) return null;
  return parseVietnameseNumeralTokens(tokens);
}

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

interface ParsedChapterPrefixDetail {
  span: ChapterNumberPrefixSpan;
  number: number;
  label: string;
}

function parseChapterPrefixDetail(line: string): ParsedChapterPrefixDetail | null {
  if (!line || typeof line !== 'string') return null;

  const trimmed = sanitizeInvisibleChars(line).trim();
  if (!trimmed || OPENING_DIALOGUE_QUOTE_RE.test(trimmed)) return null;

  const stripped = stripTitleDecorators(trimmed);
  if (!stripped || stripped.length > MAX_TITLE_LINE_LENGTH) return null;
  if (OPENING_DIALOGUE_QUOTE_RE.test(stripped)) return null;

  if (SPECIAL_VN_TITLE_RE.test(stripped) || SPECIAL_ZH_TITLE_RE.test(stripped.normalize('NFKC'))) {
    return null;
  }

  const leadingMatch = line.match(LEADING_DECORATORS_RE);
  const contentStart = leadingMatch ? leadingMatch[0].length : 0;
  const restFromStart = line.slice(contentStart);
  if (!restFromStart || OPENING_DIALOGUE_QUOTE_RE.test(restFromStart)) return null;

  // 1. Tiêu đề đánh số tiếng Trung: 第...章/节/回/卷
  const zhMatch = restFromStart.match(CHINESE_PREFIX_AT_START_RE);
  if (zhMatch) {
    const parsedNum = parseChineseNumeral(zhMatch[1]);
    if (parsedNum !== null) {
      return {
        span: { start: contentStart, end: contentStart + zhMatch[0].length },
        number: parsedNum,
        label: 'Chương',
      };
    }
    return null;
  }

  // 2. Tiêu đề đánh số tiếng Việt / tiếng Anh: Chương / Chapter / Hồi / Quyển / Tập / Thứ
  const labelMatch = restFromStart.match(LABELED_PREFIX_AT_START_RE);
  if (!labelMatch) return null;

  const rawLabel = labelMatch[1] || labelMatch[2];
  const isThu = rawLabel.toLowerCase() === 'thứ';
  const afterLabelOffset = contentStart + labelMatch[0].length;
  const restAfterLabel = line.slice(afterLabelOffset);

  const finalize = (numEndOffset: number, parsedNum: number): ParsedChapterPrefixDetail => {
    let end = numEndOffset;
    if (isThu) {
      const thuSuffix = line.slice(end).match(THU_CHUONG_SUFFIX_RE);
      if (thuSuffix) end += thuSuffix[0].length;
    }
    return {
      span: { start: contentStart, end },
      number: parsedNum,
      label: isThu ? 'Chương' : rawLabel,
    };
  };

  // 2a. Số Ả Rập (kể cả toàn giác NFKC)
  const arabicMatch = restAfterLabel.match(ARABIC_TOKEN_RE);
  if (arabicMatch) {
    const parsedNum = parseChineseNumeral(arabicMatch[1]);
    if (parsedNum !== null) {
      return finalize(afterLabelOffset + arabicMatch[0].length, parsedNum);
    }
    return null;
  }

  // 2b. Chữ số Hán đi kèm nhãn Chương/Hồi...
  const cnTokenMatch = restAfterLabel.match(CHINESE_NUM_TOKEN_RE);
  if (cnTokenMatch) {
    const parsedNum = parseChineseNumeral(cnTokenMatch[1]);
    if (parsedNum !== null) {
      return finalize(afterLabelOffset + cnTokenMatch[0].length, parsedNum);
    }
    return null;
  }

  // 2c. Số La Mã viết hoa chuẩn (tránh nhận nhầm từ tiếng Việt viết thường như "im")
  const romanMatch = restAfterLabel.match(UPPER_ROMAN_TOKEN_RE);
  if (romanMatch) {
    const parsedNum = parseRomanNumeral(romanMatch[1]);
    if (parsedNum !== null) {
      return finalize(afterLabelOffset + romanMatch[0].length, parsedNum);
    }
    return null;
  }

  // 2d. Số tiếng Việt / Hán-Việt theo ngữ pháp (dừng trước từ phụ đề không có dấu ':')
  const wordRegex = /([^\s:：.\-—–,()（\[【*_#]+)/g;
  const collected: Array<{ token: string; end: number }> = [];
  let match: RegExpExecArray | null;
  let lastEnd = 0;

  while ((match = wordRegex.exec(restAfterLabel)) !== null && collected.length < 8) {
    const gap = restAfterLabel.slice(lastEnd, match.index);
    if (lastEnd > 0 && /[:：.\-—–,()（\[【*_#]/.test(gap)) break;
    if (lastEnd === 0 && match.index > 0) break;
    const token = match[1].normalize('NFC').toLowerCase();
    const isKnownVocab =
      token in VN_DIGIT_VALUES || VN_ZERO_PLACEHOLDERS.has(token) || token in VN_UNIT_VALUES;
    if (!isKnownVocab) break;

    collected.push({ token, end: match.index + match[1].length });
    lastEnd = match.index + match[1].length;
  }

  let bestNum: number | null = null;
  let bestEndOffset = -1;
  const prefixTokens: string[] = [];

  for (let i = 0; i < collected.length; i++) {
    const tok = collected[i].token;
    prefixTokens.push(tok);
    const parsed = parseVietnameseNumeralTokens(prefixTokens);
    if (parsed !== null) {
      const endPos = afterLabelOffset + collected[i].end;
      const tail = line.slice(endPos);
      if (tail.length === 0 || TITLE_PREFIX_DELIM_RE.test(tail)) {
        bestNum = parsed;
        bestEndOffset = endPos;
      }
      continue;
    }

    // Cho phép tiếp tục chỉ khi vừa gặp từ nối số 0 ('linh', 'lẻ', 'không')
    if (!VN_ZERO_PLACEHOLDERS.has(tok) && tok !== 'không') {
      break;
    }
  }

  if (bestNum !== null && bestEndOffset > afterLabelOffset) {
    return finalize(bestEndOffset, bestNum);
  }

  return null;
}

/**
 * Xác định chính xác dải UTF-16 của phần chỉ số thứ tự chương ở đầu dòng tiêu đề
 * (không bao gồm dấu phân cách hay phụ đề phía sau). Trả về null với tiêu đề đặc biệt/văn xuôi.
 */
export function findChapterNumberPrefixSpan(line: string): ChapterNumberPrefixSpan | null {
  const detail = parseChapterPrefixDetail(line);
  return detail ? detail.span : null;
}

/**
 * Trích xuất giá trị số chương chuẩn hóa từ tiêu đề chương bất kỳ
 * (hỗ trợ số Ả Rập, Hán giản/phồn/tài chính, Việt, Hán-Việt và La Mã viết hoa).
 */
export function parseChapterNumberFromTitle(title: string): number | null {
  const detail = parseChapterPrefixDetail(title);
  return detail ? detail.number : null;
}

/**
 * Đối chiếu và khôi phục số chương trên tiêu đề dịch nếu lệch so với tiêu đề nguyên tác,
 * giữ nguyên nhãn loại (`Chương`/`Chapter`/`Hồi`/`Quyển`/`Tập`), dấu câu, `(Thượng)`/`(Hạ)` và phụ đề.
 */
export function reconcileTranslatedChapterTitleNumber(
  translatedTitle: string,
  sourceTitle: string
): string {
  if (!translatedTitle || !sourceTitle) return translatedTitle || '';
  const sourceNum = parseChapterNumberFromTitle(sourceTitle);
  const transDetail = parseChapterPrefixDetail(translatedTitle);
  if (sourceNum === null || !transDetail || transDetail.number === sourceNum) {
    return translatedTitle;
  }

  const label = transDetail.label;
  const replacement = `${label} ${sourceNum}`;
  return (
    translatedTitle.slice(0, transDetail.span.start) +
    replacement +
    translatedTitle.slice(transDetail.span.end)
  );
}

/**
 * Bảo đảm số chương trên dòng tiêu đề đầu tiên của bản dịch khớp với tiêu đề nguyên tác
 * (hoặc metadata `chapterTitle` khi phần thân nguồn không có dòng tiêu đề đánh số).
 */
export function ensureChapterNumberMatchesSource(
  sourceText: string,
  translatedText: string,
  chapterTitle?: string
): string {
  if (!translatedText || typeof translatedText !== 'string') return translatedText || '';

  const extractedSourceTitle = extractChapterTitle(sourceText || '');
  const metaTitle =
    chapterTitle && !isPlaceholderChapterTitle(chapterTitle)
      ? stripTitleDecorators(chapterTitle)
      : '';
  const sourceSeed =
    extractedSourceTitle && parseChapterNumberFromTitle(extractedSourceTitle) !== null
      ? extractedSourceTitle
      : metaTitle && parseChapterNumberFromTitle(metaTitle) !== null
        ? metaTitle
        : '';

  if (!sourceSeed) return translatedText;

  // Quét dòng nội dung đầu tiên (bỏ qua dòng trống / đường kẻ trang trí) và giữ nguyên newline gốc
  const lineRe = /[^\r\n]+/g;
  let match: RegExpExecArray | null;
  while ((match = lineRe.exec(translatedText)) !== null) {
    const rawLine = match[0];
    const trimmed = rawLine.trim();
    if (!trimmed || DIVIDER_LINE_RE.test(trimmed)) continue;

    if (!isChapterTitleLine(trimmed)) return translatedText;
    const reconciled = reconcileTranslatedChapterTitleNumber(rawLine, sourceSeed);
    if (reconciled === rawLine) return translatedText;

    return (
      translatedText.slice(0, match.index) +
      reconciled +
      translatedText.slice(match.index + rawLine.length)
    );
  }

  return translatedText;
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

  const extractedSrcTitle = extractChapterTitle(input.sourceText || '');
  const cleanMetaCandidate = stripTitleDecorators(input.chapterTitle || '');
  const sourceNumSeed =
    extractedSrcTitle && parseChapterNumberFromTitle(extractedSrcTitle) !== null
      ? extractedSrcTitle
      : cleanMetaCandidate &&
          !isPlaceholderChapterTitle(cleanMetaCandidate) &&
          parseChapterNumberFromTitle(cleanMetaCandidate) !== null
        ? cleanMetaCandidate
        : '';

  // 1. Ưu tiên tiêu đề tiếng Việt sạch từ bản dịch
  if (detectedLine && isCleanVietnameseChapterTitle(detectedLine)) {
    const rawFormatted = stripTitleDecorators(detectedLine);
    return {
      formattedTitle: sourceNumSeed
        ? reconcileTranslatedChapterTitleNumber(rawFormatted, sourceNumSeed)
        : rawFormatted,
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
    const rawFormatted = buildFallbackVietnameseTitle(cleanMetaTitle, safeIndex);
    return {
      formattedTitle: sourceNumSeed
        ? reconcileTranslatedChapterTitleNumber(rawFormatted, sourceNumSeed)
        : rawFormatted,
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
    formattedTitle: sourceNumSeed
      ? reconcileTranslatedChapterTitleNumber(fallbackTitle, sourceNumSeed)
      : fallbackTitle,
    titleSource: 'fallback_numbered',
    usedFallbackTitle: true,
    extractedLineIndex,
  };
}
