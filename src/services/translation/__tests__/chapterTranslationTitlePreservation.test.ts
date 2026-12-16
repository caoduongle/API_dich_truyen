import { describe, it, expect, vi, beforeEach } from 'vitest';
import { executeSingleChapterTranslation } from '../../chapterTranslationService';
import { evaluateAndMergePolishRound } from '../translationValidation';
import * as db from '../../db';
import * as directEngine from '../../directTranslationEngine';
import * as aiProviderStorage from '../../../utils/aiProviderStorage';
import { Chapter, GlossaryItem } from '../../../types';

describe('Feature 179 US1: Chapter title preservation during translation & multi-round polish', () => {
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

  it('injects separate metadata chapterTitle into synced Phase 1 raw/processed inputs without mutating stored DB sourceText', async () => {
    const chapter: Chapter = {
      id: 'chap-title-inj-1',
      title: '第二章 罪与罚（萧炎篇）',
      sourceText: '夜色降临。\n\n他推开木门走了进去。',
      processedSourceText: '夜色降临。\n\n[Tiêu Viêm]推开木门走了进去。',
      rawTranslation: '',
      polishedTranslation: '',
      paragraphs: [],
      translatedLines: [],
      status: 'not_started',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const glossary: GlossaryItem[] = [
      {
        id: 'g-1',
        chinese: '萧炎',
        pinyin: 'xiao yan',
        vietnamese: 'Tiêu Viêm',
        type: 'character',
        note: '',
      },
    ];

    vi.spyOn(db, 'getChapterFromDB').mockResolvedValue(chapter);
    const saveSpy = vi.spyOn(db, 'saveChapterToDB').mockResolvedValue(undefined);

    const rawSpy = vi.spyOn(directEngine, 'translateRawDirect').mockResolvedValue({
      rawTranslation: 'Chương 2: Tội và Phạt (Thiên Tiêu Viêm)\n\nMàn đêm buông xuống.\n\nHắn đẩy cửa gỗ bước vào.',
      discoveredEntities: [],
      successKeyIndex: 0,
    });
    const polishSpy = vi.spyOn(directEngine, 'polishTranslationDirect').mockResolvedValue({
      polishedTranslation: 'Chương 2: Tội và Phạt (Thiên Tiêu Viêm)\n\nĐêm tối buông xuống.\n\nHắn đẩy cánh cửa gỗ bước vào trong.',
      discoveredEntities: [],
      successKeyIndex: 0,
    });

    const addLog = vi.fn();
    const res = await executeSingleChapterTranslation({
      chapterMeta: {
        id: chapter.id,
        title: chapter.title,
        status: chapter.status,
        createdAt: chapter.createdAt,
        updatedAt: chapter.updatedAt,
      },
      glossarySnapshot: glossary,
      signal: new AbortController().signal,
      logPrefix: '[1/1]',
      startKeyIndex: 0,
      projState: { genre: 'Tiên Hiệp', tone: 'Trầm', description: '' },
      apiKeys: ['key-1'],
      selectedModel: 'gemini-2.5-flash',
      polishCycles: 1,
      autoTranslateMode: 'from_scratch',
      additionalInstructions: '',
      isExtractionDuringTranslationEnabled: false,
      enableAiQaCritique: false,
      enableSegmentTranslation: false,
      addLog,
    });

    expect(res.success).toBe(true);
    expect(rawSpy).toHaveBeenCalledTimes(1);
    const rawCall = rawSpy.mock.calls[0][0];
    expect(rawCall.text.startsWith('第二章 罪与罚（萧炎篇）\n\n')).toBe(true);
    expect(rawCall.rawSourceText?.startsWith('第二章 罪与罚（萧炎篇）\n\n')).toBe(true);
    // Glossary term appearing in chapter.title triggers matching log (>= 1/1)
    expect(addLog).toHaveBeenCalledWith(expect.stringContaining('Khớp 1/1 mục'), 'info');
    expect(polishSpy.mock.calls[0][0].sourceText.startsWith('第二章 罪与罚（萧炎篇）\n\n')).toBe(true);
    expect(saveSpy).toHaveBeenCalledTimes(1);
    const saved = saveSpy.mock.calls[0][0];
    expect(saved.sourceText).toBe(chapter.sourceText);
    expect(saved.polishedTranslation.startsWith('Chương 2: Tội và Phạt (Thiên Tiêu Viêm)')).toBe(true);
  });

  it('does not duplicate heading when sourceText already starts with the chapter title', async () => {
    const chapter: Chapter = {
      id: 'chap-title-dup-1',
      title: '第二章 入城',
      sourceText: '第二章 入城\n\n城门缓缓打开。\n\n众人步入其中。',
      rawTranslation: '',
      polishedTranslation: '',
      paragraphs: [],
      translatedLines: [],
      status: 'not_started',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    vi.spyOn(db, 'getChapterFromDB').mockResolvedValue(chapter);
    vi.spyOn(db, 'saveChapterToDB').mockResolvedValue(undefined);
    const rawSpy = vi.spyOn(directEngine, 'translateRawDirect').mockResolvedValue({
      rawTranslation: 'Chương 2: Nhập thành\n\nCổng thành chậm rãi mở ra.\n\nMọi người bước vào trong.',
      discoveredEntities: [],
      successKeyIndex: 0,
    });
    vi.spyOn(directEngine, 'polishTranslationDirect').mockResolvedValue({
      polishedTranslation: 'Chương 2: Nhập thành\n\nCổng thành chầm chậm mở rộng.\n\nĐoàn người nối đuôi nhau tiến vào.',
      discoveredEntities: [],
      successKeyIndex: 0,
    });

    await executeSingleChapterTranslation({
      chapterMeta: {
        id: chapter.id,
        title: chapter.title,
        status: chapter.status,
        createdAt: chapter.createdAt,
        updatedAt: chapter.updatedAt,
      },
      glossarySnapshot: [],
      signal: new AbortController().signal,
      logPrefix: '[1/1]',
      startKeyIndex: 0,
      projState: { genre: 'Huyền Huyễn', tone: 'Chuẩn', description: '' },
      apiKeys: ['key-1'],
      selectedModel: 'gemini-2.5-flash',
      polishCycles: 1,
      autoTranslateMode: 'from_scratch',
      additionalInstructions: '',
      isExtractionDuringTranslationEnabled: false,
      enableAiQaCritique: false,
      enableSegmentTranslation: false,
      addLog: vi.fn(),
    });

    expect(rawSpy.mock.calls[0][0].rawSourceText).toBe(chapter.sourceText);
    expect((rawSpy.mock.calls[0][0].rawSourceText || '').match(/第二章 入城/g)?.length).toBe(1);
  });

  it('reverts paragraph 0 in evaluateAndMergePolishRound when polish corrupts a clean Vietnamese title with Han chars or drops it', () => {
    const sourceText = '第二章 罪与罚\n\n夜色降临。\n\n他静静等待。';
    const previousDraft = 'Chương 2: Tội và Phạt\n\nMàn đêm buông xuống.\n\nHắn lặng lẽ chờ đợi.';
    const corruptedCandidate = '第二章 罪与罚\n\nĐêm tối giáng xuống.\n\nHắn âm thầm chờ thời.';

    const merged = evaluateAndMergePolishRound({
      sourceText,
      previousDraft,
      candidatePolished: corruptedCandidate,
      glossary: [],
      roundIndex: 1,
    });

    expect(merged.isAcceptable).toBe(true);
    expect(merged.revertedParagraphs.some((r) => r.paragraphIndex === 0)).toBe(true);
    expect(merged.mergedPolishedText?.startsWith('Chương 2: Tội và Phạt')).toBe(true);
    expect(merged.mergedPolishedText).toContain('Đêm tối giáng xuống.');
  });
});
