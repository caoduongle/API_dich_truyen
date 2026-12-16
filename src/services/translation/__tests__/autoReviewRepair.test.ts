import { describe, it, expect, vi, beforeEach } from 'vitest';
import { runAutoReviewAndRepairChapter } from '../autoReviewRepair';
import { computeChapterContentFingerprint } from '../defectClassifier';
import * as targetedRepair from '../targetedRepair';
import * as qaCritique from '../qaCritique';
import * as db from '../../db';
import { Chapter, ChapterReviewEntry } from '../../../types';

function makeChapter(overrides: Partial<Chapter> = {}): Chapter {
  const sourceText = [
    '第一章 试炼',
    '萧炎站在城门前。',
    '他拿出了玄重尺。',
    '众人纷纷退避。',
  ].join('\n\n');
  const polishedTranslation = [
    'Chương 1: Thí Luyện',
    'Tiêu Viêm đứng trước cổng thành 汉字.',
    'Hắn lấy ra Huyền Trọng Xích.',
    'Mọi người đồng loạt lùi lại.',
  ].join('\n\n');
  return {
    id: 'chap-1',
    title: 'Chương 1',
    sourceText,
    rawTranslation: polishedTranslation,
    polishedTranslation,
    paragraphs: sourceText.split('\n\n'),
    translatedLines: polishedTranslation.split('\n\n'),
    status: 'completed',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    qaIssues: [],
    ...overrides,
  };
}

describe('autoReviewRepair (Feature 178 / US4)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(db, 'saveChapterToDB').mockResolvedValue(undefined);
  });

  it('stops early after round 1 when chapter becomes clean', async () => {
    const chap = makeChapter();
    const cleanText = chap.polishedTranslation.replace(' 汉字', '');
    const repairSpy = vi
      .spyOn(targetedRepair, 'repairChapterCriticalIssuesDirect')
      .mockResolvedValue({
        repairedTranslatedText: cleanText,
        updatedIssues: [],
        repairedParagraphIndices: [1],
        rejectedParagraphIndices: [],
        successKeyIndex: 1,
      });

    const outcome = await runAutoReviewAndRepairChapter({
      chapter: chap,
      glossary: [],
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      apiKeys: ['key-1', 'key-2'],
      model: 'gemini-2.5-flash',
      maxRounds: 2,
      enableAiQaCritique: false,
    });

    expect(outcome.finalStatus).toBe('resolved');
    expect(outcome.roundsExecuted).toBe(1);
    expect(outcome.totalRepairedSegments).toBe(1);
    expect(outcome.updatedReviewEntry).toBeNull();
    expect(repairSpy).toHaveBeenCalledTimes(1);
  });

  it('resolves across 2 bounded rounds when round 1 fixes 1 defect and round 2 fixes the remaining defect', async () => {
    const source6 = [
      '第一章 试炼',
      '萧炎站在城门前。',
      '他拿出了玄重尺。',
      '众人纷纷退避。',
      '场中气氛凝重。',
      '大长老缓缓点头。',
    ].join('\n\n');
    const chap = makeChapter({
      sourceText: source6,
      paragraphs: source6.split('\n\n'),
      polishedTranslation: [
        'Chương 1: Thí Luyện',
        'Tiêu Viêm đứng trước cổng thành 汉字.',
        'Hắn lấy ra cây thước nặng 剑.',
        'Mọi người đồng loạt lùi lại.',
        'Bầu không khí trong sân trở nên ngưng trọng.',
        'Đại trưởng lão chậm rãi gật đầu.',
      ].join('\n\n'),
    });

    const afterRound1 = [
      'Chương 1: Thí Luyện',
      'Tiêu Viêm đứng trước cổng thành.',
      'Hắn lấy ra cây thước nặng 剑.',
      'Mọi người đồng loạt lùi lại.',
      'Bầu không khí trong sân trở nên ngưng trọng.',
      'Đại trưởng lão chậm rãi gật đầu.',
    ].join('\n\n');

    const afterRound2 = [
      'Chương 1: Thí Luyện',
      'Tiêu Viêm đứng trước cổng thành.',
      'Hắn lấy ra Huyền Trọng Xích.',
      'Mọi người đồng loạt lùi lại.',
      'Bầu không khí trong sân trở nên ngưng trọng.',
      'Đại trưởng lão chậm rãi gật đầu.',
    ].join('\n\n');

    const repairSpy = vi
      .spyOn(targetedRepair, 'repairChapterCriticalIssuesDirect')
      .mockResolvedValueOnce({
        repairedTranslatedText: afterRound1,
        updatedIssues: [],
        repairedParagraphIndices: [1],
        rejectedParagraphIndices: [],
        successKeyIndex: 0,
      })
      .mockResolvedValueOnce({
        repairedTranslatedText: afterRound2,
        updatedIssues: [],
        repairedParagraphIndices: [2],
        rejectedParagraphIndices: [],
        successKeyIndex: 1,
      });

    const outcome = await runAutoReviewAndRepairChapter({
      chapter: chap,
      glossary: [],
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      apiKeys: ['key-1', 'key-2'],
      model: 'gemini-2.5-flash',
      maxRounds: 2,
      enableAiQaCritique: false,
    });

    expect(outcome.finalStatus).toBe('resolved');
    expect(outcome.roundsExecuted).toBe(2);
    expect(outcome.totalRepairedSegments).toBe(2);
    expect(repairSpy).toHaveBeenCalledTimes(2);
  });

  it('stops early on no-progress and marks needs_human_review with reason', async () => {
    const chap = makeChapter();
    const repairSpy = vi
      .spyOn(targetedRepair, 'repairChapterCriticalIssuesDirect')
      .mockResolvedValue({
        repairedTranslatedText: chap.polishedTranslation,
        updatedIssues: [],
        repairedParagraphIndices: [],
        rejectedParagraphIndices: [1],
        rejectionReasons: { 1: 'Bản sửa vẫn sót chữ Hán.' },
        successKeyIndex: 0,
      });

    const outcome = await runAutoReviewAndRepairChapter({
      chapter: chap,
      glossary: [],
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      apiKeys: ['key-1'],
      model: 'gemini-2.5-flash',
      maxRounds: 2,
      enableAiQaCritique: false,
    });

    expect(outcome.finalStatus).toBe('needs_human_review');
    expect(outcome.roundsExecuted).toBe(1);
    expect(repairSpy).toHaveBeenCalledTimes(1);
    expect(outcome.updatedReviewEntry?.status).toBe('needs_human_review');
    expect(outcome.updatedReviewEntry?.lastFailureReason).toContain('sót chữ Hán');
  });

  it('detects manual edits via contentFingerprint and resolves without calling repair AI when clean', async () => {
    const cleanChap = makeChapter({
      polishedTranslation: [
        'Chương 1: Thí Luyện',
        'Tiêu Viêm đứng trước cổng thành.',
        'Hắn lấy ra Huyền Trọng Xích.',
        'Mọi người đồng loạt lùi lại.',
      ].join('\n\n'),
    });

    const staleEntry: ChapterReviewEntry = {
      chapterId: 'chap-1',
      chapterTitle: 'Chương 1',
      severity: 'local',
      status: 'pending_auto_repair',
      defectSummary: '1 sót chữ Hán',
      defectCounts: [{ type: 'raw_leak', count: 1, label: 'sót chữ Hán' }],
      affectedParagraphIndices: [1],
      unresolvedCriticalCount: 1,
      detectedAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      contentFingerprint: computeChapterContentFingerprint(cleanChap.sourceText, 'old-broken-text'),
      autoRepairAttempts: 0,
    };

    const repairSpy = vi.spyOn(targetedRepair, 'repairChapterCriticalIssuesDirect');
    const qaSpy = vi.spyOn(qaCritique, 'qaCritiqueDirect').mockResolvedValue({
      isValid: true,
      issues: [],
      successKeyIndex: 0,
    });

    const outcome = await runAutoReviewAndRepairChapter({
      chapter: cleanChap,
      reviewEntry: staleEntry,
      glossary: [],
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      apiKeys: ['key-1'],
      model: 'gemini-2.5-flash',
      enableAiQaCritique: true,
    });

    expect(qaSpy).toHaveBeenCalledTimes(1);
    expect(repairSpy).not.toHaveBeenCalled();
    expect(outcome.finalStatus).toBe('resolved');
  });

  it('returns aborted and quota_exhausted cleanly without losing state', async () => {
    const chap = makeChapter();
    const controller = new AbortController();
    controller.abort();

    const abortedOutcome = await runAutoReviewAndRepairChapter({
      chapter: chap,
      glossary: [],
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      apiKeys: ['key-1'],
      model: 'gemini-2.5-flash',
      enableAiQaCritique: false,
      signal: controller.signal,
    });
    expect(abortedOutcome.finalStatus).toBe('aborted');

    vi.spyOn(targetedRepair, 'repairChapterCriticalIssuesDirect').mockRejectedValue(
      Object.assign(new Error('Toàn bộ API Key đã hết hạn mức'), { code: 'ALL_KEYS_EXHAUSTED' })
    );
    const quotaOutcome = await runAutoReviewAndRepairChapter({
      chapter: chap,
      glossary: [],
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      apiKeys: ['key-1'],
      model: 'gemini-2.5-flash',
      enableAiQaCritique: false,
    });
    expect(quotaOutcome.finalStatus).toBe('quota_exhausted');
  });

  it('Feature 179 (US3): resolves missing chapter title in 1 auto-review round without altering translated body', async () => {
    const chap = makeChapter({
      title: '第二章 罪与罚',
      sourceText: ['夜色降临。', '他推开木门。', '众人大惊。'].join('\n\n'),
      polishedTranslation: [
        'Màn đêm buông xuống.',
        'Hắn đẩy cánh cửa gỗ.',
        'Mọi người kinh hãi.',
      ].join('\n\n'),
      qaIssues: [],
    });

    const repairSpy = vi
      .spyOn(targetedRepair, 'repairChapterCriticalIssuesDirect')
      .mockResolvedValue({
        repairedTranslatedText: [
          'Chương 2: Tội và Phạt',
          'Màn đêm buông xuống.',
          'Hắn đẩy cánh cửa gỗ.',
          'Mọi người kinh hãi.',
        ].join('\n\n'),
        updatedIssues: [],
        repairedParagraphIndices: [],
        rejectedParagraphIndices: [],
        repairedTitleCount: 1,
        successKeyIndex: 0,
      });

    const outcome = await runAutoReviewAndRepairChapter({
      chapter: chap,
      glossary: [],
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      apiKeys: ['key-1'],
      model: 'gemini-2.5-flash',
      enableAiQaCritique: false,
    });

    expect(repairSpy).toHaveBeenCalledTimes(1);
    expect(repairSpy.mock.calls[0][0].chapterTitle).toBe('第二章 罪与罚');
    expect(outcome.finalStatus).toBe('resolved');
    expect(outcome.roundsExecuted).toBe(1);
    expect(outcome.totalRepairedSegments).toBe(1);
    expect(outcome.updatedReviewEntry).toBeNull();
  });
});
