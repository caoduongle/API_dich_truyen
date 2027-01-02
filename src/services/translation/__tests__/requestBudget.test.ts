// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as directGeminiClient from '../../directGeminiClient';
import { GeminiRequestError } from '../../gemini/types';
import { createChapterRequestBudget } from '../requestBudget';
import { translateRawDirect } from '../rawTranslation';
import { polishTranslationDirect } from '../polishTranslation';
import { classifyChapterDefect, buildChapterReviewEntry } from '../defectClassifier';
import { getStoredChapterRequestBudget, saveStoredChapterRequestBudget } from '../../../utils/requestBudgetStorage';

describe('Feature 185 (US2): per-chapter request budget, deduplication & safe degradation', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('clamps stored chapter request budget to [4, 40] with default 12', () => {
    expect(getStoredChapterRequestBudget()).toBe(12);
    expect(saveStoredChapterRequestBudget(2)).toBe(4);
    expect(getStoredChapterRequestBudget()).toBe(4);
    expect(saveStoredChapterRequestBudget(120)).toBe(40);
    expect(getStoredChapterRequestBudget()).toBe(40);
  });

  it('enforces hard budget cap (<= 12), preserves clean sibling chunks, and never throws out of translateRawDirect', async () => {
    const budget = createChapterRequestBudget(3);
    let httpCalls = 0;

    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockImplementation(async (opts) => {
      if (opts.canAttemptProviderCall && !opts.canAttemptProviderCall()) {
        throw new GeminiRequestError('CHAPTER_BUDGET_EXHAUSTED', {
          code: 'CHAPTER_BUDGET_EXHAUSTED',
          category: 'BUDGET_EXHAUSTED',
          isRetryable: false,
        });
      }
      httpCalls++;
      opts.onProviderAttempt?.({ keyIndex: 0, model: 'gemini-3.1-flash-lite', attemptNumber: 1 });

      // Call 1: force split
      if (httpCalls === 1) {
        throw new GeminiRequestError('MAX_TOKENS', {
          code: 'OUTPUT_TRUNCATED',
          category: 'OUTPUT_TRUNCATED',
          isRetryable: false,
        });
      }
      // Call 2 (left branch): succeeds cleanly
      if (httpCalls === 2) {
        return {
          text: JSON.stringify({
            rawTranslation: '<<P1>> Đoạn một sạch đẹp.',
            discoveredEntities: [],
          }),
          successKeyIndex: 0,
        };
      }
      // Call 3 (right branch): fails with empty response; budget is now 3/3 so NO further HTTP calls allowed!
      throw new GeminiRequestError('AI trả về phản hồi rỗng.', {
        code: 'EMPTY_RESPONSE',
        category: 'EMPTY_RESPONSE',
        isRetryable: true,
      });
    });

    const res = await translateRawDirect({
      text: '第一段干净内容。\n\n第二段总是失败的内容。',
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      glossary: [],
      apiKeys: ['k1', 'k2'],
      model: 'gemini-3.1-flash-lite',
      requestBudget: budget,
    });

    expect(httpCalls).toBe(3);
    expect(budget.getSnapshot().usedRequests).toBe(3);
    expect(budget.getSnapshot().isExhausted).toBe(true);
    expect(res.isPartial).toBe(true);
    expect(res.budgetExhausted).toBe(true);
    expect(res.rawTranslation).toContain('Đoạn một sạch đẹp.');
  });

  it('caps CONTENT_BLOCKED split depth at 1 and skips re-sending identical rejected content (FR-004)', async () => {
    const budget = createChapterRequestBudget(12);
    const seenPrompts: string[] = [];

    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockImplementation(async (opts) => {
      if (opts.canAttemptProviderCall && !opts.canAttemptProviderCall()) {
        throw new GeminiRequestError('CHAPTER_BUDGET_EXHAUSTED', {
          code: 'CHAPTER_BUDGET_EXHAUSTED',
          category: 'BUDGET_EXHAUSTED',
          isRetryable: false,
        });
      }
      opts.onProviderAttempt?.({ keyIndex: 0, model: 'gemini-3.1-flash-lite', attemptNumber: 1 });
      seenPrompts.push(opts.prompt);
      throw new GeminiRequestError('Nội dung bị bộ lọc an toàn từ chối.', {
        code: 'CONTENT_BLOCKED',
        category: 'CONTENT_BLOCKED',
        isRetryable: false,
      });
    });

    const res = await translateRawDirect({
      text: '第一段敏感内容触发安全过滤。\n\n第二段敏感内容触发安全过滤。\n\n第三段敏感内容触发安全过滤。\n\n第四段敏感内容触发安全过滤。',
      genre: 'Huyền Huyễn',
      tone: 'Kịch tính',
      glossary: [],
      apiKeys: ['k1'],
      requestBudget: budget,
      maxDepth: 3,
    });

    // Depth 0 (1 call) -> Depth 1 (2 calls) -> STOPPED at CONTENT_BLOCKED_MAX_SPLIT_DEPTH = 1 (never 7 or 15 calls!)
    expect(seenPrompts.length).toBeLessThanOrEqual(3);
    expect(res.isPartial).toBe(true);

    // Calling again with identical text on same budget MUST make 0 extra HTTP calls (FR-004)
    const callsBefore = seenPrompts.length;
    await translateRawDirect({
      text: '第一段敏感内容触发安全过滤。\n\n第二段敏感内容触发安全过滤。\n\n第三段敏感内容触发安全过滤。\n\n第四段敏感内容触发安全过滤。',
      genre: 'Huyền Huyễn',
      tone: 'Kịch tính',
      glossary: [],
      apiKeys: ['k1'],
      requestBudget: budget,
    });
    expect(seenPrompts.length).toBe(callsBefore);
  });

  it('does NOT split on RECITATION_BLOCKED (1 call only, straight to local fallback)', async () => {
    const budget = createChapterRequestBudget(12);
    let calls = 0;

    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockImplementation(async (opts) => {
      calls++;
      opts.onProviderAttempt?.({ keyIndex: 0, model: 'gemini-3.1-flash-lite', attemptNumber: 1 });
      throw new GeminiRequestError('RECITATION', {
        code: 'RECITATION_BLOCKED',
        category: 'CONTENT_BLOCKED',
        isRetryable: false,
      });
    });

    const res = await translateRawDirect({
      text: '第一段重复引用原文。\n\n第二段重复引用原文。',
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      glossary: [],
      apiKeys: ['k1', 'k2', 'k3'],
      requestBudget: budget,
    });

    expect(calls).toBe(1);
    expect(res.isPartial).toBe(true);
  });

  it('forces a reviewQueue entry when extraReasons reports budget cap even if Phase 1 output looks clean', () => {
    const classification = classifyChapterDefect({
      sourceText: '第一段原文。',
      translatedText: 'Đoạn dịch sạch sẽ.',
      isPartialFallback: true,
      extraReasons: ['Đạt trần ngân sách request (12/12)'],
    });
    expect(classification.severity).toBe('local');
    expect(classification.defectSummary).toContain('Đạt trần ngân sách request (12/12)');

    const entry = buildChapterReviewEntry({
      chapterId: 'chap_budget',
      chapterTitle: 'Chương 1',
      sourceText: '第一段原文。',
      translatedText: 'Đoạn dịch sạch sẽ.',
      classification,
    });
    expect(entry).not.toBeNull();
    expect(entry?.defectSummary).toContain('Đạt trần ngân sách request (12/12)');
  });

  it('does NOT count RPM/overload cooldown waits against request budget (FR-012)', async () => {
    const budget = createChapterRequestBudget(12);
    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockImplementation(async (opts) => {
      opts.onWaitStatus?.({
        kind: 'rate_limit_cooldown',
        waitMs: 5000,
        attempt: 1,
        maxAttempts: 12,
        reason: '429 RPM',
      });
      opts.onWaitStatus?.({
        kind: 'service_overload',
        waitMs: 3000,
        attempt: 1,
        maxAttempts: 2,
        reason: '503',
      });
      opts.onProviderAttempt?.({ keyIndex: 0, model: 'gemini-3.1-flash-lite', attemptNumber: 1 });
      return {
        text: JSON.stringify({
          rawTranslation: '<<P1>> Đoạn dịch thành công sau khi chờ cooldown.',
          discoveredEntities: [],
        }),
        successKeyIndex: 0,
      };
    });

    await translateRawDirect({
      text: '第一段原文等待冷却后成功翻译。',
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      glossary: [],
      apiKeys: ['k1'],
      requestBudget: budget,
    });

    expect(budget.getSnapshot().usedRequests).toBe(1);
    expect(budget.getSnapshot().remainingRequests).toBe(11);
  });

  it('attributes Phase 1 rescue-split requests to output_truncated instead of empty_unknown', async () => {
    const budget = createChapterRequestBudget(12);
    let calls = 0;

    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockImplementation(async (opts) => {
      calls++;
      opts.onProviderAttempt?.({ keyIndex: 0, model: 'gemini-3.1-flash-lite', attemptNumber: 1 });
      if (calls === 1) {
        throw new GeminiRequestError('MAX_TOKENS', {
          code: 'OUTPUT_TRUNCATED',
          category: 'OUTPUT_TRUNCATED',
          isRetryable: false,
        });
      }
      return {
        text: JSON.stringify({
          rawTranslation: calls === 2 ? 'Đoạn một đã dịch sạch.' : 'Đoạn hai đã dịch sạch.',
          discoveredEntities: [],
        }),
        successKeyIndex: 0,
      };
    });

    const res = await translateRawDirect({
      text: '第一段干净内容。\n\n第二段干净内容。',
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      glossary: [],
      apiKeys: ['k1', 'k2'],
      model: 'gemini-3.1-flash-lite',
      requestBudget: budget,
    });

    expect(res.isPartial).toBe(false);
    const snap = budget.getSnapshot();
    expect(snap.recoveryByCause.output_truncated).toBeGreaterThanOrEqual(2);
    expect(snap.recoveryByCause.empty_unknown ?? 0).toBe(0);
  });

  it('attributes Phase 2 polish rescue-split requests to output_truncated', async () => {
    const budget = createChapterRequestBudget(12);
    let calls = 0;

    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockImplementation(async (opts) => {
      calls++;
      opts.onProviderAttempt?.({ keyIndex: 0, model: 'gemini-3.1-flash-lite', attemptNumber: 1 });
      if (calls === 1) {
        throw new GeminiRequestError('MAX_TOKENS', {
          code: 'OUTPUT_TRUNCATED',
          category: 'OUTPUT_TRUNCATED',
          isRetryable: false,
        });
      }
      return {
        text: JSON.stringify({
          polishedTranslation: calls === 2 ? 'Đoạn một đã chuốt mượt.' : 'Đoạn hai đã chuốt mượt.',
          discoveredEntities: [],
        }),
        successKeyIndex: 0,
      };
    });

    const res = await polishTranslationDirect({
      sourceText: '第一段干净内容。\n\n第二段干净内容。',
      rawTranslation: 'Đoạn một thô.\n\nĐoạn hai thô.',
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      glossary: [],
      apiKeys: ['k1', 'k2'],
      model: 'gemini-3.1-flash-lite',
      requestBudget: budget,
    });

    expect(res.isPartial).toBe(false);
    const snap = budget.getSnapshot();
    expect(snap.recoveryByCause.output_truncated).toBeGreaterThanOrEqual(2);
    expect(snap.recoveryByCause.empty_unknown ?? 0).toBe(0);
  });
});
