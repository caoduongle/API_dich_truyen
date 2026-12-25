import { describe, it, expect, vi } from 'vitest';
import {
  buildChapterReviewEntry,
  classifyChapterDefect,
  computeChapterContentFingerprint,
  hydrateLegacyReviewQueueFromChapters,
  hydrateLegacyReviewQueueFromChaptersAsync,
  needsChapterLoadForReviewHydration,
  sanitizeReviewQueue,
} from '../defectClassifier';
import { Chapter, ChapterMetadata, GlossaryItem } from '../../../types';

describe('defectClassifier (Feature 178)', () => {
  it('classifies empty, <10% translated, >=50% Han-leak, and >=50% missing paragraphs as severe', () => {
    const source20 = Array.from({ length: 20 }, (_, i) => `第${i + 1}段内容在这里。`).join('\n\n');

    // Empty output -> severe
    const emptyRes = classifyChapterDefect({
      sourceText: source20,
      translatedText: '   ',
    });
    expect(emptyRes.severity).toBe('severe');

    // < 10% translated (1/20 = 5%) -> severe
    const nearEmptyRes = classifyChapterDefect({
      sourceText: source20,
      translatedText: 'Đoạn 1 đã dịch.',
    });
    expect(nearEmptyRes.severity).toBe('severe');

    // >= 50% Han leak (10/20 = 50%) -> severe
    const halfHan = Array.from({ length: 20 }, (_, i) =>
      i < 10 ? `Đoạn ${i + 1} còn chữ 汉字.` : `Đoạn ${i + 1} sạch sẽ.`
    ).join('\n\n');
    const hanSevere = classifyChapterDefect({
      sourceText: source20,
      translatedText: halfHan,
    });
    expect(hanSevere.severity).toBe('severe');

    // >= 50% missing paragraphs (10/20 translated, 10 missing) -> severe
    const halfMissing = Array.from({ length: 10 }, (_, i) => `Đoạn ${i + 1} sạch sẽ.`).join('\n\n');
    const missingSevere = classifyChapterDefect({
      sourceText: source20,
      translatedText: halfMissing,
    });
    expect(missingSevere.severity).toBe('severe');
  });

  it('classifies <50% local defects (1 missing, few Han leaks, critical QA issues, local fallback) as local', () => {
    const source10 = Array.from({ length: 10 }, (_, i) => `第${i + 1}段。`).join('\n\n');
    const translated9 = Array.from({ length: 9 }, (_, i) => `Đoạn ${i + 1} đã dịch.`).join('\n\n');

    const localRes = classifyChapterDefect({
      sourceText: source10,
      translatedText: translated9,
      qaIssues: [
        {
          type: 'omission',
          severity: 'critical',
          targetText: '',
          description: 'Thiếu 1 đoạn so với bản gốc',
        },
        {
          type: 'raw_leak',
          severity: 'critical',
          targetText: 'Đoạn 2 còn 剑.',
          description: 'Đoạn 2 còn sót 1 chữ Hán',
          paragraphIndex: 1,
        },
      ],
    });

    expect(localRes.severity).toBe('local');
    expect(localRes.defectSummary).toContain('1 thiếu đoạn');
    expect(localRes.defectSummary).toContain('1 sót chữ Hán');
    expect(localRes.affectedParagraphIndices).toEqual([1]);

    // Local partial fallback (<50%)
    const localFallback = classifyChapterDefect({
      sourceText: source10,
      translatedText: Array.from({ length: 10 }, (_, i) =>
        i === 0 ? 'Đoạn 1 còn 字.' : `Đoạn ${i + 1} đã dịch.`
      ).join('\n\n'),
      isPartialFallback: true,
    });
    expect(localFallback.severity).toBe('local');
  });

  it('prioritizes severe over local when both conditions are present and skips not_started chapters', () => {
    const source10 = Array.from({ length: 10 }, (_, i) => `第${i + 1}段。`).join('\n\n');
    const translated10With6Han = Array.from({ length: 10 }, (_, i) =>
      i < 6 ? `Đoạn ${i + 1} còn 字.` : `Đoạn ${i + 1} sạch.`
    ).join('\n\n');

    const bothRes = classifyChapterDefect({
      sourceText: source10,
      translatedText: translated10With6Han,
      qaIssues: [
        {
          type: 'addition',
          severity: 'critical',
          targetText: 'Đoạn thừa',
          description: 'Thừa 1 đoạn',
          paragraphIndex: 9,
        },
      ],
    });
    expect(bothRes.severity).toBe('severe');

    const notStartedRes = classifyChapterDefect({
      sourceText: source10,
      translatedText: '',
      chapterStatus: 'not_started',
    });
    expect(notStartedRes.severity).toBe('clean');
  });

  it('computes deterministic fingerprint, sanitizes untrusted reviewQueue, and hydrates legacy chapters', () => {
    const fp1 = computeChapterContentFingerprint('原文1', 'Bản dịch 1');
    const fp2 = computeChapterContentFingerprint('原文1', 'Bản dịch 1 (sửa)');
    expect(fp1).not.toBe(fp2);
    expect(computeChapterContentFingerprint('  原文1 ', 'Bản dịch 1  ')).toBe(fp1);

    const sanitized = sanitizeReviewQueue(
      [
        {
          chapterId: 'chap-1',
          chapterTitle: 'Chương 1',
          severity: 'local',
          status: 'severe_retranslate', // invalid combination for local -> normalized
          defectSummary: '1 thiếu đoạn',
          defectCounts: [{ type: 'omission', count: 1, label: 'thiếu đoạn' }],
          affectedParagraphIndices: [4, -1, 2, 2, 'bad'],
          unresolvedCriticalCount: 1,
          autoRepairAttempts: 1,
        },
        {
          chapterId: 'orphan-chap',
          severity: 'severe',
        },
        null,
      ],
      new Set(['chap-1'])
    );
    expect(sanitized).toHaveLength(1);
    expect(sanitized[0].status).toBe('pending_auto_repair');
    expect(sanitized[0].affectedParagraphIndices).toEqual([2, 4]);

    const legacyChapters: Chapter[] = [
      {
        id: 'chap-local',
        title: 'Chương Local',
        sourceText: 'A\n\nB\n\nC\n\nD',
        rawTranslation: '1\n\n2\n\n3',
        polishedTranslation: '1\n\n2\n\n3',
        paragraphs: ['A', 'B', 'C', 'D'],
        translatedLines: ['1', '2', '3'],
        status: 'completed',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        qaIssues: [
          {
            type: 'omission',
            severity: 'critical',
            targetText: '',
            description: 'Thiếu 1 đoạn',
          },
        ],
      },
      {
        id: 'chap-severe',
        title: 'Chương Severe',
        sourceText: 'A\n\nB\n\nC\n\nD',
        rawTranslation: '',
        polishedTranslation: '',
        paragraphs: ['A', 'B', 'C', 'D'],
        translatedLines: [],
        status: 'completed',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    const hydrated = hydrateLegacyReviewQueueFromChapters({
      chapters: legacyChapters,
      existingFailedIds: ['chap-local', 'chap-severe'],
    });
    expect(hydrated.severeFailedIds).toEqual(['chap-severe']);
    expect(hydrated.reviewQueue).toHaveLength(2);
    expect(hydrated.reviewQueue.find((e) => e.chapterId === 'chap-local')?.severity).toBe('local');
    expect(hydrated.reviewQueue.find((e) => e.chapterId === 'chap-severe')?.severity).toBe('severe');

    const built = buildChapterReviewEntry({
      chapterId: 'chap-local',
      chapterTitle: 'Chương Local',
      sourceText: 'A',
      translatedText: '1',
      classification: classifyChapterDefect({
        sourceText: 'A',
        translatedText: '1',
      }),
    });
    expect(built).toBeNull();
  });

  it('classifies standalone Han leak or paragraph count mismatch as local even when qaIssues is empty', () => {
    const source5 = Array.from({ length: 5 }, (_, i) => `第${i + 1}段。`).join('\n\n');
    const translatedWithHan = [
      'Đoạn 1 sạch.',
      'Đoạn 2 sót 剑.',
      'Đoạn 3 sạch.',
      'Đoạn 4 sạch.',
      'Đoạn 5 sạch.',
    ].join('\n\n');

    const hanOnly = classifyChapterDefect({
      sourceText: source5,
      translatedText: translatedWithHan,
      qaIssues: [],
    });
    expect(hanOnly.severity).toBe('local');
    expect(hanOnly.defectSummary).toContain('sót chữ Hán');
    expect(hanOnly.affectedParagraphIndices).toEqual([1]);

    const missingOnly = classifyChapterDefect({
      sourceText: source5,
      translatedText: ['Đoạn 1.', 'Đoạn 2.', 'Đoạn 3.', 'Đoạn 4.'].join('\n\n'),
      qaIssues: [],
    });
    expect(missingOnly.severity).toBe('local');
    expect(missingOnly.defectSummary).toContain('1 thiếu đoạn');

    const extraOnly = classifyChapterDefect({
      sourceText: source5,
      translatedText: Array.from({ length: 6 }, (_, i) => `Đoạn ${i + 1}.`).join('\n\n'),
      qaIssues: [],
    });
    expect(extraOnly.severity).toBe('local');
    expect(extraOnly.defectSummary).toContain('1 thừa đoạn');
  });

  it('Feature 179 (US3): classifies missing or Han-leaking chapter titles as local even with empty qaIssues', () => {
    const source5WithBodyOnly = Array.from({ length: 5 }, (_, i) => `第${i + 1}段内容。`).join('\n\n');
    const cleanBody5 = Array.from({ length: 5 }, (_, i) => `Đoạn thân ${i + 1} sạch sẽ.`).join('\n\n');

    const missingTitle = classifyChapterDefect({
      sourceText: source5WithBodyOnly,
      translatedText: cleanBody5,
      qaIssues: [],
      chapterTitle: '第二章 罪与罚',
    });
    expect(missingTitle.severity).toBe('local');
    expect(missingTitle.defectSummary).toContain('thiếu đoạn');
    expect(missingTitle.affectedParagraphIndices).toEqual([0]);

    const hanInTitle = classifyChapterDefect({
      sourceText: `第二章 罪与罚\n\n${source5WithBodyOnly}`,
      translatedText: `Chương 2: 罪与罚\n\n${cleanBody5}`,
      qaIssues: [],
      chapterTitle: 'Chương 2',
    });
    expect(hanInTitle.severity).toBe('local');
    expect(hanInTitle.defectSummary).toContain('sót chữ Hán');
    expect(hanInTitle.affectedParagraphIndices).toEqual([0]);
  });

  it('Feature 180: evaluates needsChapterLoadForReviewHydration fast-path and excludes glossary/OpenCC rescan on switch hydration', () => {
    const notStarted674: ChapterMetadata[] = Array.from({ length: 674 }, (_, i) => ({
      id: `ns_${i}`,
      title: `Chưa dịch ${i + 1}`,
      status: 'not_started',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }));

    expect(needsChapterLoadForReviewHydration(notStarted674, [])).toBe(false);
    expect(needsChapterLoadForReviewHydration([], ['legacy_fail'])).toBe(true);
    expect(
      needsChapterLoadForReviewHydration(
        [...notStarted674, { ...notStarted674[0], id: 'done_1', status: 'completed' }],
        []
      )
    ).toBe(true);

    // Chapter clean structurally but with an unapplied glossary term should NOT trigger OpenCC/glossary check during hydration,
    // while stored qaIssues + Han leaks + missing paragraphs + title defects are still preserved.
    const largeGlossary: GlossaryItem[] = [
      { id: 'g1', chinese: '萧炎', pinyin: 'Tiêu Viêm', vietnamese: 'Tiêu Viêm', type: 'character', note: '' },
    ];
    const chapters: Chapter[] = [
      {
        id: 'chap-clean-struct',
        title: 'Chương 1',
        sourceText: '萧炎点头。\n\n他转身离开。',
        rawTranslation: 'Tiêu Nham gật đầu.\n\nHắn xoay người rời đi.',
        polishedTranslation: 'Tiêu Nham gật đầu.\n\nHắn xoay người rời đi.',
        paragraphs: [],
        translatedLines: [],
        status: 'completed',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'chap-stored-qa',
        title: 'Chương 2',
        sourceText: '第二章 入城\n\n原文一段。',
        rawTranslation: 'Chương 2: Vào thành\n\nMột đoạn sạch.',
        polishedTranslation: 'Chương 2: Vào thành\n\nMột đoạn sạch.',
        paragraphs: [],
        translatedLines: [],
        status: 'completed',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        qaIssues: [
          {
            type: 'terminology',
            severity: 'critical',
            targetText: 'Một đoạn sạch.',
            description: 'Stored terminology issue',
            paragraphIndex: 1,
          },
        ],
      },
      {
        id: 'chap-han-leak',
        title: 'Chương 3',
        sourceText: '第一段。\n\n第二段。\n\n第三段。\n\n第四段。',
        rawTranslation: 'Đoạn 1.\n\nĐoạn 2 còn 字.\n\nĐoạn 3.\n\nĐoạn 4.',
        polishedTranslation: 'Đoạn 1.\n\nĐoạn 2 còn 字.\n\nĐoạn 3.\n\nĐoạn 4.',
        paragraphs: [],
        translatedLines: [],
        status: 'completed',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    const hydrated = hydrateLegacyReviewQueueFromChapters({
      chapters,
      glossary: largeGlossary,
    });
    expect(hydrated.reviewQueue.map((e) => e.chapterId)).toEqual(['chap-stored-qa', 'chap-han-leak']);
    expect(hydrated.severeFailedIds).toEqual([]);
  });

  it('Feature 180: supports chunked async hydration and aborts cleanly mid-flight', async () => {
    const chapters: Chapter[] = Array.from({ length: 5 }, (_, i) => ({
      id: `chap_${i}`,
      title: `Chương ${i + 1}`,
      sourceText: `第${i + 1}段。`,
      rawTranslation: i % 2 === 0 ? '' : `Đoạn ${i + 1} sạch.`,
      polishedTranslation: i % 2 === 0 ? '' : `Đoạn ${i + 1} sạch.`,
      paragraphs: [],
      translatedLines: [],
      status: 'completed',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }));

    const yieldSpy = vi.fn().mockResolvedValue(undefined);
    const fullResult = await hydrateLegacyReviewQueueFromChaptersAsync({
      chapters,
      chunkSize: 2,
      yieldToMain: yieldSpy,
      nowIso: '2026-12-16T00:00:00.000Z',
    });
    expect(fullResult.completed).toBe(true);
    expect(yieldSpy).toHaveBeenCalledTimes(2); // chunks: [0..1], [2..3], [4] -> 2 yields
    expect(fullResult.reviewQueue.map((e) => e.chapterId)).toEqual(['chap_0', 'chap_2', 'chap_4']);
    expect(fullResult.severeFailedIds).toEqual(['chap_0', 'chap_2', 'chap_4']);

    const controller = new AbortController();
    const abortYield = vi.fn(async () => {
      controller.abort();
    });
    const abortedResult = await hydrateLegacyReviewQueueFromChaptersAsync({
      chapters,
      chunkSize: 2,
      signal: controller.signal,
      yieldToMain: abortYield,
    });
    expect(abortedResult.completed).toBe(false);
    expect(abortedResult.reviewQueue).toEqual([]);
    expect(abortedResult.severeFailedIds).toEqual([]);
  });

  it('Feature 182: classifies chapter-number mismatch title defect as local mistranslation at paragraph 0', () => {
    const mismatch = classifyChapterDefect({
      sourceText: '第二十七章 暗夜\n\n夜风吹过。',
      translatedText: 'Chương mười bảy: Đêm tối\n\nGió đêm thổi qua.',
      qaIssues: [],
      chapterTitle: '第二十七章 暗夜',
    });
    expect(mismatch.severity).toBe('local');
    expect(mismatch.affectedParagraphIndices).toEqual([0]);
    expect(mismatch.defectCounts.some((d) => d.type === 'mistranslation' && d.count === 1)).toBe(true);
    expect(mismatch.defectSummary).not.toBe('lỗi kiểm duyệt');
  });
});
