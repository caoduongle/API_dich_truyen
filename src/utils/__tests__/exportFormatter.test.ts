import { describe, it, expect } from 'vitest';
import {
  normalizeChapterTitle,
  formatChapterForWeb,
  formatChapterForAudio,
  buildExportFileContent,
  buildExportFileContentWithReport,
  formatExportTxtFileName,
  FormattedChapterInput
} from '../exportFormatter';

describe('exportFormatter - Web and Audio export formatting', () => {
  describe('normalizeChapterTitle', () => {
    it('should keep standard Vietnamese title intact', () => {
      expect(normalizeChapterTitle('Chương 1: Khởi đầu mới', 1)).toBe('Chương 1: Khởi đầu mới');
    });

    it('should strip existing star and hash prefixes', () => {
      expect(normalizeChapterTitle('*** Chương 2: Bước ngoặt', 2)).toBe('Chương 2: Bước ngoặt');
      expect(normalizeChapterTitle('### Chương 3: Trùng phùng', 3)).toBe('Chương 3: Trùng phùng');
    });

    it('should convert Chinese title 第X章 into 0-Han Chương X (preserving clean Vietnamese subtitle only)', () => {
      expect(normalizeChapterTitle('第1章 穿越异界', 1)).toBe('Chương 1');
      expect(normalizeChapterTitle('第十二章 入城', 12)).toBe('Chương 12');
      expect(normalizeChapterTitle('第25章', 25)).toBe('Chương 25');
      expect(normalizeChapterTitle('楔子', 1)).toBe('Lời mở đầu');
    });

    it('should strip part indicators like (1/2) or [phần 1] while preserving (Thượng)/(Hạ)', () => {
      expect(normalizeChapterTitle('Chương 5: Đại chiến (1/2)', 5)).toBe('Chương 5: Đại chiến');
      expect(normalizeChapterTitle('Chương 6: Kết thúc [phần 2] (Hạ)', 6)).toBe('Chương 6: Kết thúc (Hạ)');
    });

    it('should preserve special headings intact and prefix bare custom titles with Chương N:', () => {
      expect(normalizeChapterTitle('Lời mở đầu', 1)).toBe('Lời mở đầu');
      expect(normalizeChapterTitle('Khởi đầu mới', 1)).toBe('Chương 1: Khởi đầu mới');
    });
  });

  describe('formatChapterForWeb', () => {
    it('should format chapter with *** prefix on its own line followed immediately by body', () => {
      const input: FormattedChapterInput = {
        index: 1,
        chapterTitle: 'Chương 1: Khởi đầu',
        translatedText: 'Ánh nắng ban mai chiếu rọi khắp ngọn núi.\nDiệp Trần mở mắt thức dậy.',
      };

      const result = formatChapterForWeb(input);

      expect(result.formattedTitle).toBe('Chương 1: Khởi đầu');
      expect(result.cleanBody).toBe('Ánh nắng ban mai chiếu rọi khắp ngọn núi.\nDiệp Trần mở mắt thức dậy.');
      expect(result.fullOutput).toBe(
        '*** Chương 1: Khởi đầu\nÁnh nắng ban mai chiếu rọi khắp ngọn núi.\nDiệp Trần mở mắt thức dậy.'
      );
    });

    it('should eliminate duplicate title line in the first line of content', () => {
      const input: FormattedChapterInput = {
        index: 2,
        chapterTitle: 'Chương 2: Bí cảnh',
        translatedText: 'Chương 2: Bí cảnh\nTrong hang động tối tăm, hắn bước từng bước cẩn thận.',
      };

      const result = formatChapterForWeb(input);

      expect(result.formattedTitle).toBe('Chương 2: Bí cảnh');
      expect(result.cleanBody).toBe('Trong hang động tối tăm, hắn bước từng bước cẩn thận.');
      expect(result.fullOutput).toBe(
        '*** Chương 2: Bí cảnh\nTrong hang động tối tăm, hắn bước từng bước cẩn thận.'
      );
    });

    it('should not strip normal body lines that happen to contain the word Chương', () => {
      const input: FormattedChapterInput = {
        index: 3,
        chapterTitle: 'Chương 3: Gặp gỡ',
        translatedText: 'Hắn nói: "Đây là một chương mới trong cuộc đời của ta."\nNàng khẽ gật đầu mỉm cười.',
      };

      const result = formatChapterForWeb(input);

      expect(result.formattedTitle).toBe('Chương 3: Gặp gỡ');
      expect(result.cleanBody).toBe(
        'Hắn nói: "Đây là một chương mới trong cuộc đời của ta."\nNàng khẽ gật đầu mỉm cười.'
      );
      expect(result.fullOutput).toBe(
        '*** Chương 3: Gặp gỡ\nHắn nói: "Đây là một chương mới trong cuộc đời của ta."\nNàng khẽ gật đầu mỉm cười.'
      );
    });

    it('should remove divider lines like *** or --- from the body', () => {
      const input: FormattedChapterInput = {
        index: 4,
        chapterTitle: 'Chương 4: Quyết chiến',
        translatedText: '***\nĐao kiếm chạm nhau tóe lửa.\n---\nKết quả đã rõ ràng.',
      };

      const result = formatChapterForWeb(input);

      expect(result.cleanBody).toBe('Đao kiếm chạm nhau tóe lửa.\nKết quả đã rõ ràng.');
    });

    it('recognizes markdown-wrapped, special, and leading-divider-preceded Vietnamese titles instead of falling back to Chinese metadata', () => {
      const mdResult = formatChapterForWeb({
        index: 5,
        chapterTitle: '第五章 入城（上）',
        translatedText: '\n\n***\n\n**Chương 5: Nhập thành (Thượng)**\n\nCổng thành mở ra.',
      });
      expect(mdResult.formattedTitle).toBe('Chương 5: Nhập thành (Thượng)');
      expect(mdResult.cleanBody).toBe('Cổng thành mở ra.');
      expect(mdResult.usedFallbackTitle).toBe(false);

      const specialResult = formatChapterForWeb({
        index: 1,
        chapterTitle: '楔子',
        translatedText: 'Lời mở đầu: Đêm mưa\n\nMưa rơi tí tách trên mái ngói.',
      });
      expect(specialResult.formattedTitle).toBe('Lời mở đầu: Đêm mưa');
      expect(specialResult.cleanBody).toBe('Mưa rơi tí tách trên mái ngói.');
    });

    it('never emits Chinese characters when title is missing in body or leaked in line 0, and sets fallback report flag', () => {
      const legacyMissing = formatChapterForWeb({
        index: 2,
        chapterTitle: '第二章 罪与罚',
        translatedText: 'Đêm tối buông xuống khắp thành thị.',
      });
      expect(legacyMissing.formattedTitle).toBe('Chương 2');
      expect(legacyMissing.formattedTitle).not.toMatch(/[\u4e00-\u9fff]/);
      expect(legacyMissing.usedFallbackTitle).toBe(true);
      expect(legacyMissing.titleSource).toBe('fallback_numbered');

      const brokenLine0 = formatChapterForAudio({
        index: 6,
        chapterTitle: '第六章 入城',
        translatedText: '第六章 入城\n\nHắn bước qua cổng thành.',
      });
      expect(brokenLine0).toBe('Chương 6\n\nHắn bước qua cổng thành.');
      expect(brokenLine0).not.toMatch(/[\u4e00-\u9fff]/);
    });

    it('respects user-edited Vietnamese chapterTitle when translatedText omits the title', () => {
      const editedMeta = formatChapterForWeb({
        index: 8,
        chapterTitle: 'Chương 8: Chúng tinh vân tập',
        translatedText: 'Mọi người tề tựu trước đại điện.',
      });
      expect(editedMeta.formattedTitle).toBe('Chương 8: Chúng tinh vân tập');
      expect(editedMeta.usedFallbackTitle).toBe(false);
      expect(editedMeta.titleSource).toBe('chapter_metadata');
    });

    it('reports fallback chapters via buildExportFileContentWithReport', () => {
      const report = buildExportFileContentWithReport(
        [
          { index: 1, chapterTitle: '第一章', translatedText: 'Chương 1: Khởi đầu\n\nNội dung.' },
          { index: 2, chapterTitle: '第二章 罪与罚', translatedText: 'Nội dung không có tiêu đề.' },
        ],
        'web'
      );
      expect(report.content).toBe(
        '*** Chương 1: Khởi đầu\nNội dung.\n\n*** Chương 2\nNội dung không có tiêu đề.'
      );
      expect(report.fallbackChapters).toEqual([
        { index: 2, originalTitle: '第二章 罪与罚', fallbackTitle: 'Chương 2' },
      ]);
    });

    it('splits glued title preceded by leading dividers and falls back to sourceText chapter number when metadata is empty/placeholder', () => {
      const gluedAfterDivider = formatChapterForWeb({
        index: 2,
        chapterTitle: '第二章 秘境',
        translatedText: '***\n\nChương 2: Bí cảnh. Hắn bước vào hang động.',
      });
      expect(gluedAfterDivider.formattedTitle).toBe('Chương 2: Bí cảnh');
      expect(gluedAfterDivider.cleanBody).toBe('Hắn bước vào hang động.');

      const fromSourceFallback = formatChapterForWeb({
        index: 3,
        chapterTitle: 'Phần 1',
        sourceText: '第十五章 入城\n\n他走进城门。',
        translatedText: 'Hắn bước qua cổng thành.',
      });
      expect(fromSourceFallback.formattedTitle).toBe('Chương 15');
      expect(fromSourceFallback.usedFallbackTitle).toBe(true);
      expect(fromSourceFallback.formattedTitle).not.toMatch(/[\u4e00-\u9fff]/);
    });
  });

  describe('buildExportFileContent', () => {
    it('should combine multiple chapters with \\n\\n for Web export mode', () => {
      const chapters: FormattedChapterInput[] = [
        {
          index: 1,
          chapterTitle: 'Chương 1: Khởi đầu',
          translatedText: 'Nội dung chương 1...',
        },
        {
          index: 2,
          chapterTitle: 'Chương 2: Tiếp diễn',
          translatedText: 'Nội dung chương 2...',
        },
      ];

      const output = buildExportFileContent(chapters, 'web');

      const expected =
        '*** Chương 1: Khởi đầu\nNội dung chương 1...\n\n*** Chương 2: Tiếp diễn\nNội dung chương 2...';

      expect(output).toBe(expected);
    });

    it('should combine chapters correctly for Audio export mode', () => {
      const chapters: FormattedChapterInput[] = [
        {
          index: 1,
          chapterTitle: 'Chương 1: Khởi đầu',
          translatedText: 'Nội dung chương 1...',
        },
        {
          index: 2,
          chapterTitle: 'Chương 2: Tiếp diễn',
          translatedText: 'Nội dung chương 2...',
        },
      ];

      const output = buildExportFileContent(chapters, 'audio');

      expect(output).toBe(
        'Chương 1: Khởi đầu\n\nNội dung chương 1...\n\nChương 2: Tiếp diễn\n\nNội dung chương 2...'
      );
    });
  });

  describe('formatExportTxtFileName', () => {
    it('should format filename for multiple chapters range with _den_ and _WEB suffix', () => {
      const filename = formatExportTxtFileName({
        projectTitle: 'Đài Phát Thanh Kinh Dị',
        startIndex: 1,
        endIndex: 20,
        mode: 'web',
      });
      expect(filename).toBe('Đài_Phát_Thanh_Kinh_Dị_Chuong_001_den_Chuong_020_WEB.txt');
    });

    it('should format filename for multiple chapters range with _AUDIO suffix', () => {
      const filename = formatExportTxtFileName({
        projectTitle: 'Đài Phát Thanh Kinh Dị',
        startIndex: 21,
        endIndex: 30,
        mode: 'audio',
      });
      expect(filename).toBe('Đài_Phát_Thanh_Kinh_Dị_Chuong_021_den_Chuong_030_AUDIO.txt');
    });

    it('should format single chapter filename without _den_ when startIndex equals endIndex', () => {
      const filename = formatExportTxtFileName({
        projectTitle: 'Đài Phát Thanh Kinh Dị',
        startIndex: 5,
        endIndex: 5,
        mode: 'web',
      });
      expect(filename).toBe('Đài_Phát_Thanh_Kinh_Dị_Chuong_005_WEB.txt');
    });

    it('should pad chapter numbers with 3 digits correctly for large numbers', () => {
      const filename = formatExportTxtFileName({
        projectTitle: 'Phàm Nhân Tu Tiên',
        startIndex: 101,
        endIndex: 120,
        mode: 'web',
      });
      expect(filename).toBe('Phàm_Nhân_Tu_Tiên_Chuong_101_den_Chuong_120_WEB.txt');
    });

    it('should sanitize special characters in project title', () => {
      const filename = formatExportTxtFileName({
        projectTitle: 'Truyện: Hay/Cực Phẩm? [Vip#1]',
        startIndex: 1,
        endIndex: 10,
        mode: 'web',
      });
      expect(filename).toBe('Truyện_Hay_Cực_Phẩm_Vip_1_Chuong_001_den_Chuong_010_WEB.txt');
    });

    it('should fallback to default title if empty or undefined', () => {
      const filename = formatExportTxtFileName({
        projectTitle: '',
        startIndex: 1,
        endIndex: 1,
        mode: 'audio',
      });
      expect(filename).toBe('Truyen_Chuong_001_AUDIO.txt');
    });
  });

  describe('Feature 182: chapter number healing on export', () => {
    it('corrects already-saved mismatched chapter number in Web and Audio exports while keeping matching and special titles untouched', () => {
      const mismatchedWeb = formatChapterForWeb({
        index: 37,
        chapterTitle: '第三十七章 迷雾',
        sourceText: '第三十七章 迷雾\n\n浓雾笼罩。',
        translatedText: 'Chương mười bảy: Sương mù\n\nSương dày bao phủ.',
      });
      expect(mismatchedWeb.formattedTitle).toBe('Chương 37: Sương mù');
      expect(mismatchedWeb.fullOutput).toBe('*** Chương 37: Sương mù\nSương dày bao phủ.');

      const mismatchedAudio = buildExportFileContent(
        [
          {
            index: 37,
            chapterTitle: '第三十七章 迷雾',
            sourceText: '第三十七章 迷雾\n\n浓雾笼罩。',
            translatedText: 'Chương mười bảy: Sương mù\n\nSương dày bao phủ.',
          },
          {
            index: 17,
            chapterTitle: '第十七章 约定',
            sourceText: '第十七章 约定\n\n他们约定。',
            translatedText: 'Chương mười bảy: Ước hẹn\n\nHọ đã ước hẹn.',
          },
          {
            index: 1,
            chapterTitle: '序章',
            sourceText: '序章\n\n夜色渐深。',
            translatedText: 'Lời mở đầu\n\nĐêm dần sâu.',
          },
        ],
        'audio'
      );
      expect(mismatchedAudio).toContain('Chương 37: Sương mù\n\nSương dày bao phủ.');
      expect(mismatchedAudio).toContain('Chương mười bảy: Ước hẹn\n\nHọ đã ước hẹn.');
      expect(mismatchedAudio).toContain('Lời mở đầu\n\nĐêm dần sâu.');
    });

    it('reconciles mismatched number in Step 3 fallback when translated title also leaks Han characters', () => {
      const res = formatChapterForWeb({
        index: 27,
        chapterTitle: '第二十七章 暗夜',
        sourceText: '第二十七章 暗夜\n\n正文',
        translatedText: 'Chương mười bảy: 暗夜\n\nNội dung.',
      });
      expect(res.formattedTitle).toBe('Chương 27');
      expect(res.usedFallbackTitle).toBe(true);
      expect(res.fullOutput).toBe('*** Chương 27\nNội dung.');
    });
  });
});

