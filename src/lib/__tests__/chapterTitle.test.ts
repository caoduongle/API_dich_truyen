import { describe, it, expect } from 'vitest';
import {
  countHanCharacters,
  parseChineseNumeral,
  stripTitleDecorators,
  isPlaceholderChapterTitle,
  isChapterTitleLine,
  isCleanVietnameseChapterTitle,
  extractChapterTitle,
  separateChapterTitleAndBody,
  ensureChapterTitlePreserved,
  ensureSourceTextIncludesChapterTitle,
  buildFallbackVietnameseTitle,
  resolveExportChapterTitle,
  isChineseNumeralChar,
  isPureChineseNumeral,
  findChapterNumberPrefixSpan,
  parseVietnameseNumeral,
  parseRomanNumeral,
  parseChapterNumberFromTitle,
  reconcileTranslatedChapterTitleNumber,
  ensureChapterNumberMatchesSource,
} from '../chapterTitle';

describe('chapterTitle leaf module (Feature 179 SSOT)', () => {
  describe('parseChineseNumeral', () => {
    it('parses Arabic, full-width NFKC digits, simplified & traditional Chinese numerals', () => {
      expect(parseChineseNumeral('12')).toBe(12);
      expect(parseChineseNumeral('１２')).toBe(12);
      expect(parseChineseNumeral('二')).toBe(2);
      expect(parseChineseNumeral('十')).toBe(10);
      expect(parseChineseNumeral('十二')).toBe(12);
      expect(parseChineseNumeral('二十')).toBe(20);
      expect(parseChineseNumeral('一百零五')).toBe(105);
      expect(parseChineseNumeral('一百二')).toBe(120);
      expect(parseChineseNumeral('二百三十')).toBe(230);
      expect(parseChineseNumeral('两千零五')).toBe(2005);
      expect(parseChineseNumeral('兩萬')).toBe(20000);
      expect(parseChineseNumeral('一万二')).toBe(12000);
    });

    it('parses positional digit sequences without unit characters', () => {
      expect(parseChineseNumeral('一零五')).toBe(105);
      expect(parseChineseNumeral('二零二五')).toBe(2025);
    });

    it('rejects malformed, zero, or overflowing inputs safely', () => {
      expect(parseChineseNumeral('')).toBeNull();
      expect(parseChineseNumeral('零')).toBeNull();
      expect(parseChineseNumeral('万万万万')).toBeNull();
      expect(parseChineseNumeral('一二万三千四百五十六万')).toBeNull();
      expect(parseChineseNumeral('abc')).toBeNull();
    });
  });

  describe('stripTitleDecorators & isPlaceholderChapterTitle', () => {
    it('strips markdown bold/hash/star wrappers while preserving narrative part labels', () => {
      expect(stripTitleDecorators('*** **Chương 5: Đại chiến (Thượng)** ***')).toBe(
        'Chương 5: Đại chiến (Thượng)'
      );
      expect(stripTitleDecorators('### Chương 5: Đại chiến (1/2) ###')).toBe(
        'Chương 5: Đại chiến'
      );
      expect(stripTitleDecorators('Chương 6: Hồi kết [Phần 2] (Hạ)')).toBe(
        'Chương 6: Hồi kết (Hạ)'
      );
    });

    it('recognizes import placeholders separately from genuine special headings', () => {
      expect(isPlaceholderChapterTitle('')).toBe(true);
      expect(isPlaceholderChapterTitle('Khởi đầu / Phần mở đầu')).toBe(true);
      expect(isPlaceholderChapterTitle('Phần 1')).toBe(true);
      expect(isPlaceholderChapterTitle('Lời mở đầu')).toBe(false);
      expect(isPlaceholderChapterTitle('Ngoại truyện 1')).toBe(false);
    });
  });

  describe('isChapterTitleLine & false-positive guards', () => {
    it('detects numbered, decorated, and special Vietnamese/Chinese titles', () => {
      expect(isChapterTitleLine('Chương 1: Khởi đầu')).toBe(true);
      expect(isChapterTitleLine('**Chương 12: Bí mật đêm thâu**')).toBe(true);
      expect(isChapterTitleLine('### Chương IV - Phản công')).toBe(true);
      expect(isChapterTitleLine('Lời mở đầu')).toBe(true);
      expect(isChapterTitleLine('Ngoại truyện 2: Năm tháng cũ')).toBe(true);
      expect(isChapterTitleLine('Vĩ thanh')).toBe(true);
      expect(isChapterTitleLine('Chương cuối: Hạ màn')).toBe(true);
      expect(isChapterTitleLine('楔子')).toBe(true);
      expect(isChapterTitleLine('番外：旧梦')).toBe(true);
      expect(isChapterTitleLine('第１２章 入城')).toBe(true);
    });

    it('rejects prose sentences, dialogue quotes, and overlong lines', () => {
      expect(isChapterTitleLine('Lời mở đầu của hắn khiến cả đại điện lặng ngắt.')).toBe(false);
      expect(isChapterTitleLine('Mở đầu câu chuyện này rất dài dòng.')).toBe(false);
      expect(isChapterTitleLine('Ngoại truyện này hay hơn chính truyện nhiều.')).toBe(false);
      expect(isChapterTitleLine('"Chương 1: Khởi đầu" là tên tập sách cũ.')).toBe(false);
      expect(isChapterTitleLine(`Chương 1: ${'a'.repeat(160)}`)).toBe(false);
    });

    it('checks cleanliness of Vietnamese titles via countHanCharacters', () => {
      expect(isCleanVietnameseChapterTitle('**Chương 3: Nhập thành**')).toBe(true);
      expect(isCleanVietnameseChapterTitle('Lời mở đầu')).toBe(true);
      expect(isCleanVietnameseChapterTitle('Chương 3: 入城')).toBe(false);
      expect(countHanCharacters('Chương 3: 入城')).toBe(2);
    });
  });

  describe('separateChapterTitleAndBody & ensureChapterTitlePreserved', () => {
    it('splits markdown-wrapped and special titles glued to the opening sentence', () => {
      expect(
        separateChapterTitleAndBody('**Chương 1: Khởi đầu**. Mặt trời vừa lên khỏi đỉnh núi.')
      ).toBe('Chương 1: Khởi đầu\n\nMặt trời vừa lên khỏi đỉnh núi.');
      expect(
        separateChapterTitleAndBody('Lời mở đầu: Đêm mưa. Tiếng sấm rền vang ngoài hiên.')
      ).toBe('Lời mở đầu: Đêm mưa\n\nTiếng sấm rền vang ngoài hiên.');
      expect(
        separateChapterTitleAndBody('Lời mở đầu của hắn. Tiếng sấm rền vang ngoài hiên.')
      ).toBe('Lời mở đầu của hắn. Tiếng sấm rền vang ngoài hiên.');
    });

    it('restores dropped title or Han-polluted title from Phase 1 into Phase 2', () => {
      const raw = 'Lời mở đầu: Bóng tối\n\nCơn gió lạnh lùa qua khe cửa.';
      expect(ensureChapterTitlePreserved(raw, 'Cơn gió lạnh lùa qua kẽ cửa gỗ.')).toBe(
        'Lời mở đầu: Bóng tối\n\nCơn gió lạnh lùa qua kẽ cửa gỗ.'
      );
      expect(ensureChapterTitlePreserved(raw, '序章：暗影\n\nCơn gió lạnh lùa qua kẽ cửa gỗ.')).toBe(
        'Lời mở đầu: Bóng tối\n\nCơn gió lạnh lùa qua kẽ cửa gỗ.'
      );
      expect(extractChapterTitle('*** **Chương 7: Thức tỉnh** ***\n\nNội dung')).toBe(
        'Chương 7: Thức tỉnh'
      );
    });
  });

  describe('ensureSourceTextIncludesChapterTitle', () => {
    it('injects separate metadata chapterTitle when sourceText omits heading and skips placeholders/duplicates', () => {
      const injected = ensureSourceTextIncludesChapterTitle('他推开门走了进去。', '第二章 罪与罚');
      expect(injected.injectedTitle).toBe(true);
      expect(injected.effectiveSourceText).toBe('第二章 罪与罚\n\n他推开门走了进去。');

      const alreadyHasTitle = ensureSourceTextIncludesChapterTitle(
        '第二章 罪与罚\n\n他推开门走了进去。',
        '第二章 罪与罚'
      );
      expect(alreadyHasTitle.injectedTitle).toBe(false);
      expect(alreadyHasTitle.effectiveSourceText).toBe('第二章 罪与罚\n\n他推开门走了进去。');

      const placeholderSkipped = ensureSourceTextIncludesChapterTitle(
        'Đoạn văn thứ nhất không có tiêu đề.',
        'Khởi đầu / Phần mở đầu'
      );
      expect(placeholderSkipped.injectedTitle).toBe(false);

      const defaultVietnameseSkipped = ensureSourceTextIncludesChapterTitle(
        '罗峰看着夜空。',
        'Chương 1'
      );
      expect(defaultVietnameseSkipped.injectedTitle).toBe(false);
      expect(defaultVietnameseSkipped.effectiveSourceText).toBe('罗峰看着夜空。');
    });
  });

  describe('buildFallbackVietnameseTitle & resolveExportChapterTitle', () => {
    it('guarantees 0 Han characters for complex Chinese titles and special headings', () => {
      expect(buildFallbackVietnameseTitle('第二章 罪与罚', 2)).toBe('Chương 2');
      expect(buildFallbackVietnameseTitle('第一百零五章 暗夜潜行', 105)).toBe('Chương 105');
      expect(buildFallbackVietnameseTitle('楔子', 1)).toBe('Lời mở đầu');
      expect(buildFallbackVietnameseTitle('番外二', 10)).toBe('Ngoại truyện 2');
      expect(buildFallbackVietnameseTitle('尾声', 99)).toBe('Vĩ thanh');
      expect(buildFallbackVietnameseTitle('终章 告别', 100)).toBe('Chương cuối');
    });

    it('resolves priority: translated body -> clean Vietnamese chapter_metadata -> 0-Han fallback', () => {
      const fromBody = resolveExportChapterTitle({
        index: 2,
        chapterTitle: '第二章 罪与罚',
        translatedText: '**Chương 2: Tội và Phạt**\n\nTrong phòng tối om.',
      });
      expect(fromBody.titleSource).toBe('translated_body');
      expect(fromBody.formattedTitle).toBe('Chương 2: Tội và Phạt');
      expect(fromBody.usedFallbackTitle).toBe(false);

      const fromMetadata = resolveExportChapterTitle({
        index: 8,
        chapterTitle: 'Chương 8: Chúng tinh vân tập',
        translatedText: 'Mọi người đều có mặt đông đủ.',
      });
      expect(fromMetadata.titleSource).toBe('chapter_metadata');
      expect(fromMetadata.formattedTitle).toBe('Chương 8: Chúng tinh vân tập');
      expect(fromMetadata.usedFallbackTitle).toBe(false);

      const fromFallback = resolveExportChapterTitle({
        index: 12,
        chapterTitle: '第十二章 入城',
        translatedText: 'Hắn bước qua cổng thành.',
      });
      expect(fromFallback.titleSource).toBe('fallback_numbered');
      expect(fromFallback.formattedTitle).toBe('Chương 12');
      expect(fromFallback.usedFallbackTitle).toBe(true);
      expect(countHanCharacters(fromFallback.formattedTitle)).toBe(0);
    });
  });

  describe('Feature 182: chapter-number prefix span, multi-system parsing & reconciliation', () => {
    it('identifies Chinese numeral characters and pure-numeral terms', () => {
      expect(isChineseNumeralChar('七')).toBe(true);
      expect(isChineseNumeralChar('拾')).toBe(true);
      expect(isChineseNumeralChar('２')).toBe(false);
      expect(isChineseNumeralChar('林')).toBe(false);

      expect(isPureChineseNumeral('十七')).toBe(true);
      expect(isPureChineseNumeral('二十七')).toBe(true);
      expect(isPureChineseNumeral('十三')).toBe(true);
      expect(isPureChineseNumeral('貳拾柒')).toBe(true);
      expect(isPureChineseNumeral('十七岁')).toBe(false);
      expect(isPureChineseNumeral('林七')).toBe(false);
      expect(isPureChineseNumeral('')).toBe(false);
    });

    it('parses Vietnamese, Sino-Vietnamese, and strict uppercase Roman numerals', () => {
      expect(parseVietnameseNumeral('bảy')).toBe(7);
      expect(parseVietnameseNumeral('mười bảy')).toBe(17);
      expect(parseVietnameseNumeral('hai mươi bảy')).toBe(27);
      expect(parseVietnameseNumeral('ba mươi bảy')).toBe(37);
      expect(parseVietnameseNumeral('một trăm linh bảy')).toBe(107);
      expect(parseVietnameseNumeral('một trăm lẻ bảy')).toBe(107);
      expect(parseVietnameseNumeral('một trăm mười bảy')).toBe(117);
      expect(parseVietnameseNumeral('một trăm hai mươi bảy')).toBe(127);
      expect(parseVietnameseNumeral('một trăm không bảy')).toBe(107);
      expect(parseVietnameseNumeral('hai trăm không năm')).toBe(205);
      expect(parseVietnameseNumeral('một nghìn không trăm không bảy')).toBe(1007);
      expect(parseVietnameseNumeral('một trăm không')).toBeNull();
      expect(parseVietnameseNumeral('một trăm không không')).toBeNull();
      expect(parseVietnameseNumeral('thập thất')).toBe(17);
      expect(parseVietnameseNumeral('nhị thập thất')).toBe(27);
      expect(parseVietnameseNumeral('một nghìn không trăm linh bảy')).toBe(1007);
      expect(parseVietnameseNumeral('mười bảy không')).toBeNull();
      expect(parseVietnameseNumeral('bảy năm')).toBeNull();

      expect(parseRomanNumeral('VII')).toBe(7);
      expect(parseRomanNumeral('XVII')).toBe(17);
      expect(parseRomanNumeral('XXVII')).toBe(27);
      expect(parseRomanNumeral('im')).toBeNull();
      expect(parseRomanNumeral('IIX')).toBeNull();
    });

    it('finds exact chapter prefix spans without swallowing unpunctuated subtitle words or special titles', () => {
      const cases: Array<[string, string | null, number | null]> = [
        ['第七章 熟人', '第七章', 7],
        ['第十七章 约定', '第十七章', 17],
        ['第二十七章 十七的秘密', '第二十七章', 27],
        ['第三十七章 迷雾', '第三十七章', 37],
        ['第七十七章', '第七十七章', 77],
        ['第九十七章', '第九十七章', 97],
        ['第一百零七章', '第一百零七章', 107],
        ['第一百一十七章', '第一百一十七章', 117],
        ['第一百二十七章', '第一百二十七章', 127],
        ['第貳拾柒章 暗夜', '第貳拾柒章', 27],
        ['第27章: Đêm tối', '第27章', 27],
        ['Chương mười bảy không ngủ', 'Chương mười bảy', 17],
        ['Chương bảy năm sau', 'Chương bảy', 7],
        ['Chương hai mươi bảy (Thượng): Đêm tối', 'Chương hai mươi bảy', 27],
        ['Chương thập thất: Đêm tối', 'Chương thập thất', 17],
        ['Chương XVII: Đêm tối', 'Chương XVII', 17],
        ['Chương thứ mười bảy: Đêm tối', 'Chương thứ mười bảy', 17],
        ['Chương thứ 27: Đêm tối', 'Chương thứ 27', 27],
        ['Chương im lặng', null, null],
        ['Lời mở đầu', null, null],
        ['Ngoại truyện: Ký ức', null, null],
        ['Vĩ thanh', null, null],
        ['Chương cuối: Hạ màn', null, null],
        ['Hậu ký', null, null],
      ];

      for (const [line, expectedSlice, expectedNum] of cases) {
        const span = findChapterNumberPrefixSpan(line);
        expect(span ? line.slice(span.start, span.end) : null).toBe(expectedSlice);
        expect(parseChapterNumberFromTitle(line)).toBe(expectedNum);
      }
      expect(isChapterTitleLine('Chương thứ mười bảy: Đêm tối')).toBe(true);
      expect(isChapterTitleLine('Chương thứ 27: Đêm tối')).toBe(true);
    });

    it('reconciles mismatched chapter numbers across Vietnamese/Sino/Arabic/Roman forms while preserving label, parts, and subtitles', () => {
      expect(reconcileTranslatedChapterTitleNumber('Chương mười bảy: Đêm tối', '第二十七章 暗夜')).toBe(
        'Chương 27: Đêm tối'
      );
      expect(reconcileTranslatedChapterTitleNumber('Chương 17: Đêm tối', '第二十七章 暗夜')).toBe(
        'Chương 27: Đêm tối'
      );
      expect(reconcileTranslatedChapterTitleNumber('Chương thập thất: Đêm tối', '第二十七章 暗夜')).toBe(
        'Chương 27: Đêm tối'
      );
      expect(reconcileTranslatedChapterTitleNumber('Chương XVII: Đêm tối', '第二十七章 暗夜')).toBe(
        'Chương 27: Đêm tối'
      );
      expect(reconcileTranslatedChapterTitleNumber('Chương thứ mười bảy: Đêm tối', '第二十七章 暗夜')).toBe(
        'Chương 27: Đêm tối'
      );
      expect(reconcileTranslatedChapterTitleNumber('Chương thứ 27: Đêm tối', '第二十七章 暗夜')).toBe(
        'Chương thứ 27: Đêm tối'
      );
      expect(reconcileTranslatedChapterTitleNumber('Chương mười bảy (Thượng): Đêm tối', '第二十七章 (上)')).toBe(
        'Chương 27 (Thượng): Đêm tối'
      );
      expect(reconcileTranslatedChapterTitleNumber('Hồi mười bảy: Sương mù', '第三十七章 迷雾')).toBe(
        'Hồi 37: Sương mù'
      );
      // Matching value 17 stays untouched
      expect(reconcileTranslatedChapterTitleNumber('Chương mười bảy: Ước hẹn', '第十七章 约定')).toBe(
        'Chương mười bảy: Ước hẹn'
      );
      // Special unnumbered titles stay untouched
      expect(reconcileTranslatedChapterTitleNumber('Lời mở đầu: Khởi nguyên', '序章')).toBe(
        'Lời mở đầu: Khởi nguyên'
      );

      expect(
        ensureChapterNumberMatchesSource(
          '第一百零七章 迷局\n\n夜风吹过。',
          'Chương mười bảy: Mê cục\n\nGió đêm thổi qua.'
        )
      ).toBe('Chương 107: Mê cục\n\nGió đêm thổi qua.');
      expect(
        ensureChapterNumberMatchesSource(
          '第七章 熟人\n\n他开门。',
          'Chương mười bảy: Người quen\n\nHắn mở cửa.'
        )
      ).toBe('Chương 7: Người quen\n\nHắn mở cửa.');

      const fallbackReconciled = resolveExportChapterTitle({
        index: 27,
        chapterTitle: '第二十七章 暗夜',
        sourceText: '第二十七章 暗夜\n\n正文',
        translatedText: 'Chương mười bảy: 暗夜\n\nNội dung',
      });
      expect(fallbackReconciled.titleSource).toBe('fallback_numbered');
      expect(fallbackReconciled.formattedTitle).toBe('Chương 27');
      expect(fallbackReconciled.usedFallbackTitle).toBe(true);
      expect(countHanCharacters(fallbackReconciled.formattedTitle)).toBe(0);
    });
  });
});
