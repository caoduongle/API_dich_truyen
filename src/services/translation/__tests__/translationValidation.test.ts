import { describe, it, expect } from 'vitest';
import {
  checkChapterTitleIntegrity,
  checkGlossaryCompliance,
  classifyTranslationOutcome,
  isAdaptiveSplitRetryableError,
  isNonSplittableInfrastructureError,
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

    it('Feature 184: classifies CHUNK_OVERWRITE_DETECTED as split-retryable and emits deterministic repetition issue for C, B, C', () => {
      const outcome = classifyTranslationOutcome(
        new Error('CHUNK_OVERWRITE_DETECTED: Phát hiện lặp nguyên khối.')
      );
      expect(outcome.type).toBe('RETRYABLE');
      expect(outcome.isRetryable).toBe(true);
      expect(outcome.canSplitRetry).toBe(true);
      expect(outcome.isContentBlocked).toBe(false);

      const srcA = '第一段描写北风呼啸着穿过古老的石桥，林渊握紧长剑站在桥头沉思良久，远方传来战鼓声。';
      const srcB = '第二段讲述城门缓缓开启，无数银甲守卫列队走出，广场上的人们屏住呼吸静静注视着这一切。';
      const srcC = '第三段刻画夜幕降临后的幽暗密林，篝火微弱跳动，苏璃低声提醒众人小心潜伏的妖兽。';
      const outB = 'Đoạn thứ hai kể về cánh cổng thành mở rộng, vô số thị vệ giáp bạc xếp hàng bước ra khiến đám đông nín thở.';
      const outC = 'Đoạn thứ ba khắc họa khu rừng rậm u ám khi màn đêm buông xuống, lửa trại leo lét và Tô Ly nhắc mọi người đề phòng yêu thú.';

      const glossary = [
        { id: 'g1', chinese: '林渊', pinyin: 'Lâm Uyên', vietnamese: 'Lâm Uyên', type: 'character' as const, note: '' },
        { id: 'g2', chinese: '苏璃', pinyin: 'Tô Ly', vietnamese: 'Tô Ly', type: 'character' as const, note: '' },
      ];

      const issues = runDeterministicTranslationChecks({
        sourceText: [srcA, srcB, srcC].join('\n\n'),
        translatedText: [outC, outB, outC].join('\n\n'),
        glossary,
        includeStructureParity: true,
      });

      const repIssues = issues.filter((i) => i.type === 'repetition');
      expect(repIssues).toHaveLength(1);
      expect(repIssues[0].severity).toBe('critical');
      expect(repIssues[0].source).toBe('deterministic');
      expect(repIssues[0].paragraphIndex).toBe(0);

      // Must STILL emit repetition critical issue even when isPartialFallback: true with includeStructureParity: true
      const partialParityIssues = runDeterministicTranslationChecks({
        sourceText: [srcA, srcB, srcC].join('\n\n'),
        translatedText: [outC, outB, outC].join('\n\n'),
        glossary,
        includeStructureParity: true,
        isPartialFallback: true,
      });
      const partialRepIssues = partialParityIssues.filter((i) => i.type === 'repetition');
      expect(partialRepIssues).toHaveLength(1);
      expect(partialRepIssues[0].severity).toBe('critical');
      expect(partialRepIssues[0].paragraphIndex).toBe(0);

      // Without includeStructureParity, isPartialFallback: true keeps returning empty
      const partialNoParity = runDeterministicTranslationChecks({
        sourceText: [srcA, srcB, srcC].join('\n\n'),
        translatedText: [outC, outB, outC].join('\n\n'),
        glossary,
        includeStructureParity: false,
        isPartialFallback: true,
      });
      expect(partialNoParity).toEqual([]);

      // No false positive on natural short dialogue repetition
      const shortClean = runDeterministicTranslationChecks({
        sourceText: '“走吧。”\n\n他停下。\n\n“我们走吧。”',
        translatedText: '"Đi thôi."\n\nHắn dừng lại.\n\n"Đi thôi."',
        glossary: [],
        includeStructureParity: true,
      });
      expect(shortClean.filter((i) => i.type === 'repetition')).toHaveLength(0);
    });

    it('Feature 185: routes RECITATION_BLOCKED, OUTPUT_TRUNCATED, EMPTY_RESPONSE, and CHAPTER_BUDGET_EXHAUSTED with failureCause', () => {
      const recitationErr = new GeminiRequestError('Recitation', {
        code: 'RECITATION_BLOCKED',
        category: 'CONTENT_BLOCKED',
        isRetryable: false,
      });
      const recOut = classifyTranslationOutcome(recitationErr);
      expect(recOut.canSplitRetry).toBe(false);
      expect(recOut.isContentBlocked).toBe(true);
      expect(recOut.failureCause).toBe('content_blocked');

      const truncErr = new GeminiRequestError('Truncated', {
        code: 'OUTPUT_TRUNCATED',
        category: 'OUTPUT_TRUNCATED',
        isRetryable: false,
      });
      const truncOut = classifyTranslationOutcome(truncErr);
      expect(truncOut.type).toBe('RETRYABLE');
      expect(truncOut.canSplitRetry).toBe(true);
      expect(truncOut.failureCause).toBe('output_truncated');

      const emptyErr = new GeminiRequestError('AI trả về phản hồi rỗng.', {
        code: 'EMPTY_RESPONSE',
        category: 'EMPTY_RESPONSE',
        isRetryable: true,
      });
      const emptyOut = classifyTranslationOutcome(emptyErr);
      expect(emptyOut.canSplitRetry).toBe(true);
      expect(emptyOut.failureCause).toBe('empty_unknown');

      const budgetErr = new GeminiRequestError('Budget exhausted', {
        code: 'CHAPTER_BUDGET_EXHAUSTED',
        category: 'BUDGET_EXHAUSTED',
        isRetryable: false,
      });
      const budgetOut = classifyTranslationOutcome(budgetErr);
      expect(budgetOut.type).toBe('TERMINAL');
      expect(budgetOut.canSplitRetry).toBe(false);
      expect(isNonSplittableInfrastructureError(budgetErr)).toBe(false);
    });

    it('Feature 187: classifies JSON parse failure as split-retryable while keeping SCHEMA_INVALID terminal', () => {
      const parseErr = new Error(
        'Không thể phân tích dữ liệu JSON trả về từ AI trong ngữ cảnh [rawTranslation].'
      );
      const parseOut = classifyTranslationOutcome(parseErr);
      expect(parseOut.type).toBe('RETRYABLE');
      expect(parseOut.isRetryable).toBe(true);
      expect(parseOut.canSplitRetry).toBe(true);
      expect(parseOut.failureCause).toBe('malformed_format');

      const schemaErr = new Error(
        'Dữ liệu JSON từ AI trong ngữ cảnh [rawTranslation] không thỏa mãn cấu trúc yêu cầu.'
      );
      const schemaOut = classifyTranslationOutcome(schemaErr);
      expect(schemaOut.type).toBe('TERMINAL');
      expect(schemaOut.canSplitRetry).toBe(false);
      expect(schemaOut.failureCause).toBe('malformed_format');
    });

    it('Feature 187: skips false missing-title error on clean unnumbered author notes while still catching raw Han or empty output', () => {
      // Clean Vietnamese translation of 求打赏！ -> 0 issues
      expect(
        checkChapterTitleIntegrity({
          sourceText: '求打赏！\n\n谢谢大家支持。',
          translatedText: 'Cầu ủng hộ!\n\nCảm ơn mọi người đã ủng hộ.',
          chapterTitle: '求打赏！',
        })
      ).toHaveLength(0);

      // Untranslated Han first line on unnumbered author note -> raw_leak
      const leakIssues = checkChapterTitleIntegrity({
        sourceText: '求打赏！\n\n谢谢大家支持。',
        translatedText: '求打赏！\n\nCảm ơn mọi người đã ủng hộ.',
        chapterTitle: '求打赏！',
      });
      expect(leakIssues).toHaveLength(1);
      expect(leakIssues[0].type).toBe('raw_leak');
      expect(leakIssues[0].paragraphIndex).toBe(0);
      expect(leakIssues[0].description.startsWith(TITLE_DEFECT_PREFIX)).toBe(true);

      // Numbered chapter missing Vietnamese title -> still flagged as omission
      const missingNumbered = checkChapterTitleIntegrity({
        sourceText: '第二十七章 暗夜\n\n夜风吹过。',
        translatedText: 'Gió đêm thổi qua.',
        chapterTitle: '第二十七章 暗夜',
      });
      expect(missingNumbered).toHaveLength(1);
      expect(missingNumbered[0].type).toBe('omission');
      expect(missingNumbered[0].paragraphIndex).toBe(0);
    });
  });
});
