import { describe, it, expect } from 'vitest';
import {
  checkChapterTitleIntegrity,
  checkGlossaryCompliance,
  classifyTranslationOutcome,
  isAdaptiveSplitRetryableError,
  runDeterministicTranslationChecks,
  TITLE_DEFECT_PREFIX,
} from '../translationValidation';
import { GeminiRequestError } from '../../gemini/types';
import { GlossaryItem } from '../../../types';

describe('classifyTranslationOutcome', () => {
  it('returns SUCCESS when there is no error', () => {
    const outcome = classifyTranslationOutcome(null);
    expect(outcome.type).toBe('SUCCESS');
    expect(outcome.isRetryable).toBe(false);
    expect(outcome.canSplitRetry).toBe(false);
    expect(outcome.isContentBlocked).toBe(false);
  });

  describe('GeminiRequestError classification', () => {
    it('classifies CONTENT_BLOCKED as TERMINAL with canSplitRetry=true and isRetryable=false', () => {
      const err = new GeminiRequestError('Prompt was blocked by safety filters', {
        code: 'CONTENT_BLOCKED',
        category: 'CONTENT_BLOCKED',
        isRetryable: false,
      });

      const outcome = classifyTranslationOutcome(err);
      expect(outcome.type).toBe('TERMINAL');
      expect(outcome.isRetryable).toBe(false); // Do not retry same prompt / do not rotate key
      expect(outcome.canSplitRetry).toBe(true); // Can split into smaller segments
      expect(outcome.isContentBlocked).toBe(true);
    });

    it('classifies AUTH_FAILURE as TERMINAL with canSplitRetry=false', () => {
      const err = new GeminiRequestError('API key invalid', {
        code: 'AUTH_FAILURE',
        category: 'AUTH_FAILURE',
        isRetryable: false,
      });

      const outcome = classifyTranslationOutcome(err);
      expect(outcome.type).toBe('TERMINAL');
      expect(outcome.isRetryable).toBe(false);
      expect(outcome.canSplitRetry).toBe(false);
    });

    it('classifies RATE_LIMIT_RPM as RETRYABLE with canSplitRetry=false (infrastructure wait instead of split storm)', () => {
      const err = new GeminiRequestError('Rate limit exceeded', {
        code: 'UNRECOGNIZED',
        category: 'RATE_LIMIT_RPM',
        isRetryable: true,
      });

      const outcome = classifyTranslationOutcome(err);
      expect(outcome.type).toBe('RETRYABLE');
      expect(outcome.isRetryable).toBe(true);
      expect(outcome.canSplitRetry).toBe(false);
    });

    it('classifies SERVICE_OVERLOAD as RETRYABLE with canSplitRetry=false', () => {
      const err = new GeminiRequestError('Backend 503 unavailable', {
        code: 'UNRECOGNIZED',
        category: 'SERVICE_OVERLOAD',
        isRetryable: true,
      });

      const outcome = classifyTranslationOutcome(err);
      expect(outcome.type).toBe('RETRYABLE');
      expect(outcome.isRetryable).toBe(true);
      expect(outcome.canSplitRetry).toBe(false);
    });
  });

  describe('AbortError classification', () => {
    it('classifies AbortError as non-retryable TERMINAL', () => {
      const err = new Error('The user aborted the request.');
      err.name = 'AbortError';

      const outcome = classifyTranslationOutcome(err);
      expect(outcome.type).toBe('TERMINAL');
      expect(outcome.isRetryable).toBe(false);
      expect(outcome.canSplitRetry).toBe(false);
    });
  });

  describe('Domain validation errors', () => {
    it('classifies UNTRANSLATED_CHINESE_LEFTOVER as RETRYABLE split candidate', () => {
      const err = new Error('Tỷ lệ chữ Hán còn sót quá cao: UNTRANSLATED_CHINESE_LEFTOVER');
      const outcome = classifyTranslationOutcome(err);
      expect(outcome.type).toBe('RETRYABLE');
      expect(outcome.canSplitRetry).toBe(true);
      expect(outcome.isContentBlocked).toBe(false);
    });

    it('classifies POLISH_TRUNCATION_DETECTED as RETRYABLE split candidate', () => {
      const err = new Error('Phát hiện bản chuốt bị cắt cụt: POLISH_TRUNCATION_DETECTED');
      const outcome = classifyTranslationOutcome(err);
      expect(outcome.type).toBe('RETRYABLE');
      expect(outcome.canSplitRetry).toBe(true);
    });

    it('classifies safety string message fallback as CONTENT_BLOCKED', () => {
      const err = new Error('Nội dung bị chặn bởi bộ lọc an toàn Google Gemini');
      const outcome = classifyTranslationOutcome(err);
      expect(outcome.type).toBe('TERMINAL');
      expect(outcome.isContentBlocked).toBe(true);
      expect(outcome.canSplitRetry).toBe(true);
      expect(outcome.isRetryable).toBe(false);
    });
  });

  describe('isAdaptiveSplitRetryableError backward compatibility', () => {
    it('returns true for CONTENT_BLOCKED and domain errors', () => {
      expect(isAdaptiveSplitRetryableError(new Error('UNTRANSLATED_CHINESE_LEFTOVER'))).toBe(true);
      expect(isAdaptiveSplitRetryableError(new Error('bộ lọc an toàn'))).toBe(true);
    });

    it('returns false for AbortError and AUTH_FAILURE', () => {
      const abortErr = new Error('aborted');
      abortErr.name = 'AbortError';
      expect(isAdaptiveSplitRetryableError(abortErr)).toBe(false);

      const authErr = new GeminiRequestError('Auth error', {
        code: 'AUTH_FAILURE',
        category: 'AUTH_FAILURE',
        isRetryable: false,
      });
      expect(isAdaptiveSplitRetryableError(authErr)).toBe(false);
    });
  });

  describe('checkGlossaryCompliance longest-match span masking (Feature 169)', () => {
    const mk = (id: string, chinese: string, vietnamese: string): GlossaryItem => ({
      id,
      chinese,
      pinyin: vietnamese,
      vietnamese,
      type: 'character',
      note: '',
    });

    it('produces zero false-positive terminology errors when shorter term is strictly inside matched longer term', () => {
      const glossary = [
        mk('g_long', '张三丰', 'Trương Tam Phong'),
        mk('g_short', '三丰', 'Tam Phong'),
        mk('g_single', '张', 'Trương'),
      ];

      // Note: "Trương Tam Phong" contains "Tam Phong" or suppose distinct Vietnamese like "Thần Kiếm Môn" vs "Kiếm"
      const distinctViGlossary = [
        mk('g_long', '天煞宗', 'Ám Ảnh Môn'),
        mk('g_short', '煞宗', 'Sát Tông'),
      ];

      const issues = checkGlossaryCompliance({
        sourceText: '天煞宗来了。',
        translatedText: 'Ám Ảnh Môn đã tới.',
        glossary: distinctViGlossary,
      });
      expect(issues).toEqual([]);
      expect(
        checkGlossaryCompliance({
          sourceText: '张三丰来了。',
          translatedText: 'Trương Tam Phong đã tới.',
          glossary,
        })
      ).toEqual([]);
    });

    it('still flags shorter term when it appears independently outside the longer term in same paragraph', () => {
      const glossary = [
        mk('g_long', '天煞宗', 'Ám Ảnh Môn'),
        mk('g_short', '煞宗', 'Sát Tông'),
      ];

      const issues = checkGlossaryCompliance({
        sourceText: '天煞宗围攻煞宗。',
        translatedText: 'Ám Ảnh Môn bao vây đối phương.',
        glossary,
      });

      expect(issues).toHaveLength(1);
      expect(issues[0].type).toBe('terminology');
      expect(issues[0].expectedTerm?.chinese).toBe('煞宗');
    });

    it('does not let an incomplete long term with empty vietnamese shadow a valid shorter term inside it', () => {
      const glossary = [
        mk('g_empty', '天煞宗', ''),
        mk('g_valid', '煞宗', 'Sát Tông'),
      ];

      const issues = checkGlossaryCompliance({
        sourceText: '天煞宗来了。',
        translatedText: 'Bọn họ đã tới.',
        glossary,
      });

      expect(issues).toHaveLength(1);
      expect(issues[0].expectedTerm?.chinese).toBe('煞宗');
    });
  });

  describe('hasHanLeakInParagraph (Feature 178)', () => {
    it('detects both single leftover Han character and multi-character Han runs consistently', async () => {
      const { hasHanLeakInParagraph } = await import('../translationValidation');
      expect(hasHanLeakInParagraph('Đoạn văn sạch hoàn toàn.')).toBe(false);
      expect(hasHanLeakInParagraph('Đoạn văn còn sót 1 chữ 剑 ở giữa.')).toBe(true);
      expect(hasHanLeakInParagraph('Đoạn văn còn sót cụm 汉字 ở giữa.')).toBe(true);

      const singleLeakIssues = checkGlossaryCompliance({
        sourceText: '一把剑。',
        translatedText: 'Một thanh 剑.',
        glossary: [],
      });
      expect(singleLeakIssues.some((i) => i.type === 'raw_leak' && i.severity === 'critical')).toBe(true);
    });
  });

  describe('checkChapterTitleIntegrity & deduplication (Feature 179 US3)', () => {
    it('flags missing Vietnamese title and Han-leaking title with [Tiêu đề chương] while deduplicating paragraph-0 raw_leak', async () => {
      const { checkChapterTitleIntegrity, runDeterministicTranslationChecks, TITLE_DEFECT_PREFIX } =
        await import('../translationValidation');

      const missingIssues = checkChapterTitleIntegrity({
        sourceText: 'Đoạn thân 1.',
        translatedText: 'Đoạn thân một.',
        chapterTitle: '第二章 罪与罚',
      });
      expect(missingIssues).toHaveLength(1);
      expect(missingIssues[0].type).toBe('omission');
      expect(missingIssues[0].paragraphIndex).toBe(0);
      expect(missingIssues[0].description.startsWith(TITLE_DEFECT_PREFIX)).toBe(true);

      // Placeholder metadata never falsely flags missing title
      const placeholderClean = checkChapterTitleIntegrity({
        sourceText: 'Đoạn thân 1.',
        translatedText: 'Đoạn thân một.',
        chapterTitle: 'Khởi đầu / Phần mở đầu',
      });
      expect(placeholderClean).toHaveLength(0);

      // Han leak in title produces ONLY ONE raw_leak issue at paragraphIndex 0 inside runDeterministicTranslationChecks
      const detHanTitle = runDeterministicTranslationChecks({
        sourceText: '第二章 罪与罚\n\n他开门。',
        translatedText: 'Chương 2: 罪与罚\n\nHắn mở cửa.',
        glossary: [],
        includeStructureParity: true,
        chapterTitle: 'Chương 2',
      });
      const para0RawLeaks = detHanTitle.filter((i) => i.type === 'raw_leak' && i.paragraphIndex === 0);
      expect(para0RawLeaks).toHaveLength(1);
      expect(para0RawLeaks[0].description.startsWith(TITLE_DEFECT_PREFIX)).toBe(true);
    });

    it('Feature 182: emits zero false terminology violations on chapter numbers / larger numerals and detects chapter number mismatch', () => {
      const glossary = [
        {
          id: 'g_17',
          chinese: '十七',
          pinyin: 'Mười bảy',
          vietnamese: 'Mười bảy',
          type: 'character' as const,
          note: '',
        },
      ];

      const cleanCheck = runDeterministicTranslationChecks({
        sourceText: '第二十七章 暗夜\n\n他今年二十七岁。',
        translatedText: 'Chương 27: Đêm tối\n\nHắn năm nay 27 tuổi.',
        glossary,
        includeStructureParity: true,
        chapterTitle: '第二十七章 暗夜',
      });
      expect(cleanCheck.filter((i) => i.type === 'terminology')).toHaveLength(0);
      expect(cleanCheck.filter((i) => i.type === 'mistranslation')).toHaveLength(0);

      const mismatchIssues = checkChapterTitleIntegrity({
        sourceText: '第二十七章 暗夜\n\n夜风吹过。',
        translatedText: 'Chương mười bảy: Đêm tối\n\nGió đêm thổi qua.',
        chapterTitle: '第二十七章 暗夜',
      });
      expect(mismatchIssues).toHaveLength(1);
      expect(mismatchIssues[0].type).toBe('mistranslation');
      expect(mismatchIssues[0].paragraphIndex).toBe(0);
      expect(mismatchIssues[0].description.startsWith(TITLE_DEFECT_PREFIX)).toBe(true);

      const matching17 = checkChapterTitleIntegrity({
        sourceText: '第十七章 约定\n\n夜风吹过。',
        translatedText: 'Chương mười bảy: Ước hẹn\n\nGió đêm thổi qua.',
        chapterTitle: '第十七章 约定',
      });
      expect(matching17).toHaveLength(0);
    });
  });
});
