/**
 * Module chuẩn hóa định dạng văn bản xuất bản chương truyện (Web, Audio, Align)
 */

import {
  buildFallbackVietnameseTitle,
  resolveExportChapterTitle,
  separateChapterTitleAndBody,
  TitleResolutionSource,
} from '../lib/chapterTitle';

export type ExportMode = 'web' | 'audio';

export interface ExportFileNameOptions {
  projectTitle: string;
  startIndex: number;
  endIndex: number;
  mode: ExportMode;
}

export interface FormattedChapterInput {
  index: number;
  chapterTitle: string;
  sourceText?: string;
  translatedText: string;
}

export interface WebExportResult {
  formattedTitle: string;
  cleanBody: string;
  fullOutput: string;
  titleSource?: TitleResolutionSource;
  usedFallbackTitle?: boolean;
}

export interface FallbackChapterNotice {
  index: number;
  originalTitle: string;
  fallbackTitle: string;
}

export interface ExportFileBuildReport {
  content: string;
  fallbackChapters: FallbackChapterNotice[];
}

const DIVIDER_LINE_REGEX = /^(?:[\*\-_=~#]{3,}|(?:\*\s*){3,})$/;

/**
 * Chuẩn hóa tiêu đề chương thành chuỗi tiếng Việt sạch (đảm bảo 0% chữ Hán,
 * không chứa tiền tố sao/thăng hay chỉ dấu chia phần kỹ thuật thừa).
 */
export function normalizeChapterTitle(title: string, defaultIndex: number): string {
  return buildFallbackVietnameseTitle(title, defaultIndex);
}

/**
 * Định dạng một chương truyện cho chế độ xuất bản Web
 * Chuẩn đầu ra:
 * *** [Tên chương]
 * [Nội dung dòng 1]
 * [Nội dung dòng 2]
 */
export function formatChapterForWeb(input: FormattedChapterInput): WebExportResult {
  const rawContent = separateChapterTitleAndBody((input.translatedText || '').trim());
  const rawLines = rawContent ? rawContent.split(/\r?\n/) : [];

  const resolvedTitle = resolveExportChapterTitle({
    index: input.index,
    chapterTitle: input.chapterTitle,
    translatedText: rawContent,
    sourceText: input.sourceText,
  });

  const cleanLines: string[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    if (i === resolvedTitle.extractedLineIndex) {
      continue;
    }

    const line = rawLines[i].trim();
    if (!line) {
      if (cleanLines.length > 0 && cleanLines[cleanLines.length - 1] !== '') {
        cleanLines.push('');
      }
      continue;
    }

    // Bỏ qua các dòng phân cách rác như *** hoặc ---
    if (DIVIDER_LINE_REGEX.test(line)) {
      continue;
    }

    cleanLines.push(rawLines[i].trimEnd());
  }

  // Chuẩn hóa phần thân nội dung
  let cleanBody = cleanLines.join('\n').trim();
  // Xóa các cụm dấu sao thừa phân cách trong thân
  cleanBody = cleanBody.replace(/(?:\*\s*){3,}/g, '').trim();

  const fullOutput = `*** ${resolvedTitle.formattedTitle}\n${cleanBody}`;

  return {
    formattedTitle: resolvedTitle.formattedTitle,
    cleanBody,
    fullOutput,
    titleSource: resolvedTitle.titleSource,
    usedFallbackTitle: resolvedTitle.usedFallbackTitle,
  };
}

/**
 * Định dạng một chương truyện cho chế độ xuất Audio (không cần tiền tố ***)
 */
export function formatChapterForAudio(input: FormattedChapterInput): string {
  const webResult = formatChapterForWeb(input);
  return `${webResult.formattedTitle}\n\n${webResult.cleanBody}`.trim();
}

/**
 * Ghép nối danh sách các chương thành nội dung của một tệp xuất bản hoàn chỉnh
 * đồng thời thu thập danh sách chương phải dùng tiêu đề dự phòng 0-Hán.
 */
export function buildExportFileContentWithReport(
  chapters: FormattedChapterInput[],
  mode: ExportMode
): ExportFileBuildReport {
  if (chapters.length === 0) {
    return { content: '', fallbackChapters: [] };
  }

  const fallbackChapters: FallbackChapterNotice[] = [];
  const formattedBlocks = chapters.map((c) => {
    const webRes = formatChapterForWeb(c);
    if (webRes.usedFallbackTitle) {
      fallbackChapters.push({
        index: c.index,
        originalTitle: c.chapterTitle || '',
        fallbackTitle: webRes.formattedTitle,
      });
    }
    if (mode === 'audio') {
      return `${webRes.formattedTitle}\n\n${webRes.cleanBody}`.trim();
    }
    return webRes.fullOutput;
  });

  return {
    content: formattedBlocks.join('\n\n'),
    fallbackChapters,
  };
}

/**
 * Ghép nối danh sách các chương thành nội dung của một tệp xuất bản hoàn chỉnh
 */
export function buildExportFileContent(chapters: FormattedChapterInput[], mode: ExportMode): string {
  return buildExportFileContentWithReport(chapters, mode).content;
}

/**
 * Định dạng tên tệp văn bản (.TXT) xuất bản theo số thứ tự chương chuẩn hóa
 * Quy ước:
 * - Đa chương: {Tên_truyện}_Chuong_{pad(start)}_den_Chuong_{pad(end)}_{SUFFIX}.txt
 * - Đơn chương: {Tên_truyện}_Chuong_{pad(index)}_{SUFFIX}.txt
 */
export function formatExportTxtFileName({
  projectTitle,
  startIndex,
  endIndex,
  mode,
}: ExportFileNameOptions): string {
  const sanitize = (str: string) => {
    const cleaned = (str || 'Truyen')
      .replace(/[\s\/:*?"<>|\\#%@;=\[\]]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '');
    return (cleaned || 'Truyen').substring(0, 30);
  };
  const cleanTitle = sanitize(projectTitle);
  const pad3 = (n: number) => String(Math.max(1, Math.floor(n))).padStart(3, '0');
  const suffix = mode === 'audio' ? '_AUDIO' : '_WEB';

  const s = Math.max(1, startIndex);
  const e = Math.max(s, endIndex);

  if (s === e) {
    return `${cleanTitle}_Chuong_${pad3(s)}${suffix}.txt`;
  }

  return `${cleanTitle}_Chuong_${pad3(s)}_den_Chuong_${pad3(e)}${suffix}.txt`;
}

