import { describe, it, expect, vi, beforeEach } from 'vitest';
import { executeSingleChapterTranslation } from '../../chapterTranslationService';
import * as db from '../../db';
import * as directEngine from '../../directTranslationEngine';
import * as aiProviderStorage from '../../../utils/aiProviderStorage';
import { Chapter } from '../../../types';

describe('chapterTranslationService deterministic QA fallback (Feature 178 / US1)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(aiProviderStorage, 'hasActiveAICredentials').mockReturnValue(true);
    vi.spyOn(aiProviderStorage, 'getStoredAIProviderConfig').mockReturnValue({
      providerMode: 'gemini',
      presetId: 'custom',
      baseUrl: '',
      model: 'gemini-2.5-flash',
      apiKey: '',
    } as any);
  });

  it('persists deterministic defects and classifies chapter as local when enableAiQaCritique is false', async () => {
    const chapter: Chapter = {
      id: 'chap-det-1',
      title: 'Chương 6',
      sourceText: [
        '第六章 入城',
        '萧炎走进城门。',
        '守卫拦住了他。',
        '他出示了令牌。',
        '守卫立刻放行。',
      ].join('\n\n'),
      rawTranslation: '',
      polishedTranslation: '',
      paragraphs: [],
      translatedLines: [],
      status: 'not_started',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    vi.spyOn(db, 'getChapterFromDB').mockResolvedValue(chapter);
    const saveSpy = vi.spyOn(db, 'saveChapterToDB').mockResolvedValue(undefined);

    vi.spyOn(directEngine, 'translateRawDirect').mockResolvedValue({
      rawTranslation: [
        'Chương 6: Nhập thành',
        'Tiêu Viêm bước vào cổng thành.',
        'Hắn xuất trình lệnh bài.',
        'Lính gác lập tức cho qua.',
      ].join('\n\n'),
      discoveredEntities: [],
      successKeyIndex: 0,
    });

    vi.spyOn(directEngine, 'polishTranslationDirect').mockResolvedValue({
      polishedTranslation: [
        'Chương 6: Nhập thành',
        'Tiêu Viêm bước vào cổng thành.',
        'Hắn xuất trình lệnh bài.',
        'Lính gác lập tức cho qua.',
      ].join('\n\n'),
      discoveredEntities: [],
      successKeyIndex: 0,
    });

    const qaSpy = vi.spyOn(directEngine, 'qaCritiqueDirect');

    const result = await executeSingleChapterTranslation({
      chapterMeta: {
        id: chapter.id,
        title: chapter.title,
        status: 'not_started',
        createdAt: chapter.createdAt,
        updatedAt: chapter.updatedAt,
      },
      glossarySnapshot: [],
      signal: new AbortController().signal,
      logPrefix: '[Chương 6]',
      startKeyIndex: 0,
      projState: { genre: 'Tiên Hiệp', tone: 'Trang nghiêm cổ phong', description: '' },
      apiKeys: ['key-1'],
      selectedModel: 'gemini-2.5-flash',
      polishCycles: 1,
      autoTranslateMode: 'from_scratch',
      additionalInstructions: '',
      isExtractionDuringTranslationEnabled: false,
      enableAiQaCritique: false,
      enableSegmentTranslation: false,
      enableAutoTargetedRepair: false,
      addLog: vi.fn(),
    });

    expect(qaSpy).not.toHaveBeenCalled();
    expect(result.success).toBe(true);
    expect(result.defectSeverity).toBe('local');
    expect(result.unresolvedCriticalCount).toBeGreaterThan(0);
    expect(result.reviewEntry?.severity).toBe('local');
    expect(result.reviewEntry?.defectSummary).toContain('thiếu đoạn');

    const savedChapter = saveSpy.mock.calls.at(-1)?.[0] as Chapter;
    expect(savedChapter.qaIssues?.some((i) => i.type === 'omission' && i.severity === 'critical')).toBe(true);
  });

  it('Feature 187: stops secondary polish early to reserve QA budget without marking partial, and strips leaked anchors before saving', async () => {
    const chapter: Chapter = {
      id: 'chap-187-reserve',
      title: '第一章 不要烧我！',
      sourceText: [
        '第一章 不要烧我！',
        '第一段内容。',
        '第二段内容。',
      ].join('\n\n'),
      rawTranslation: '',
      polishedTranslation: '',
      paragraphs: [],
      translatedLines: [],
      status: 'not_started',
      createdAt: '2027-01-02T00:00:00.000Z',
      updatedAt: '2027-01-02T00:00:00.000Z',
    };

    vi.spyOn(db, 'getChapterFromDB').mockResolvedValue(chapter);
    const saveSpy = vi.spyOn(db, 'saveChapterToDB').mockResolvedValue(undefined);

    vi.spyOn(directEngine, 'translateRawDirect').mockImplementation(async (args) => {
      for (let i = 0; i < 6; i++) {
        args.requestBudget?.recordProviderAttempt('raw');
      }
      return {
        rawTranslation: [
          'Chương 1: Đừng thiêu tôi!',
          'Nội dung đoạn một.',
          'Nội dung đoạn hai.',
        ].join('\n\n'),
        discoveredEntities: [],
        successKeyIndex: 0,
        isPartial: false,
      };
    });

    const polishSpy = vi
      .spyOn(directEngine, 'polishTranslationDirect')
      .mockImplementation(async (args) => {
        for (let i = 0; i < 5; i++) {
          args.requestBudget?.recordProviderAttempt('polish');
        }
        return {
          polishedTranslation: [
            'Chương 1: Đừng thiêu tôi!',
            'Nội dung đoạn một! *<<P2>>',
            'Nội dung đoạn hai.',
          ].join('\n\n'),
          discoveredEntities: [],
          successKeyIndex: 0,
          isPartial: false,
        };
      });

    const qaSpy = vi.spyOn(directEngine, 'qaCritiqueDirect').mockImplementation(async (args) => {
      args.requestBudget?.recordProviderAttempt('qa');
      return {
        isValid: true,
        issues: [],
        successKeyIndex: 0,
      };
    });

    const logs: string[] = [];
    const result = await executeSingleChapterTranslation({
      chapterMeta: {
        id: chapter.id,
        title: chapter.title,
        status: 'not_started',
        createdAt: chapter.createdAt,
        updatedAt: chapter.updatedAt,
      },
      glossarySnapshot: [],
      signal: new AbortController().signal,
      logPrefix: '[Chương 1]',
      startKeyIndex: 0,
      projState: { genre: 'Linh Dị', tone: 'Kịch tính', description: '' },
      apiKeys: ['key-1'],
      selectedModel: 'gemini-3.5-flash-lite',
      polishCycles: 2,
      autoTranslateMode: 'from_scratch',
      additionalInstructions: '',
      isExtractionDuringTranslationEnabled: false,
      enableAiQaCritique: true,
      enableSegmentTranslation: false,
      enableAutoTargetedRepair: false,
      addLog: (msg) => logs.push(msg),
    });

    expect(polishSpy).toHaveBeenCalledTimes(1);
    expect(qaSpy).toHaveBeenCalledTimes(1);
    expect(logs.some((l) => l.includes('dừng chuốt sớm'))).toBe(true);
    expect(Boolean(result.hasPartialFallback)).toBe(false);

    const savedChapter = saveSpy.mock.calls.at(-1)?.[0] as Chapter;
    expect(savedChapter.polishedTranslation).not.toContain('<<P');
    expect(savedChapter.polishedTranslation).not.toContain('*');
  });
});
