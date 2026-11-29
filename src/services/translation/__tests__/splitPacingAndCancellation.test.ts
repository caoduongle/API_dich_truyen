import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as directGeminiClient from '../../directGeminiClient';
import { translateRawDirect } from '../rawTranslation';
import { polishTranslationDirect } from '../polishTranslation';
import {
  acquireRpmWakeupSlot,
  resetRpmWakeupGateForTests,
} from '../../gemini/geminiKeyScheduler';
import { GeminiRequestError } from '../../gemini/types';

describe('Feature 175: Split Concurrency Serialization, Staggered Wakeup & Sibling Cancellation', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    resetRpmWakeupGateForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetRpmWakeupGateForTests();
  });

  it('staggers simultaneous acquireRpmWakeupSlot callers instead of waking all at t=0 (thundering herd)', async () => {
    vi.useFakeTimers();
    const completionTimes: number[] = [];

    const p1 = acquireRpmWakeupSlot(undefined, 250).then(() => completionTimes.push(Date.now()));
    const p2 = acquireRpmWakeupSlot(undefined, 250).then(() => completionTimes.push(Date.now()));
    const p3 = acquireRpmWakeupSlot(undefined, 250).then(() => completionTimes.push(Date.now()));

    await vi.runAllTimersAsync();
    await Promise.all([p1, p2, p3]);

    expect(completionTimes).toHaveLength(3);
    expect(completionTimes[1] - completionTimes[0]).toBeGreaterThanOrEqual(250);
    expect(completionTimes[2] - completionTimes[1]).toBeGreaterThanOrEqual(250);
  });

  it('aborts queued acquireRpmWakeupSlot callers immediately when AbortSignal fires', async () => {
    vi.useFakeTimers();
    const c1 = new AbortController();
    const c2 = new AbortController();

    const p1 = acquireRpmWakeupSlot(c1.signal, 500);
    const p2 = acquireRpmWakeupSlot(c2.signal, 500);
    const p2Reject = expect(p2).rejects.toThrow();

    c2.abort();
    await p2Reject;

    await vi.runAllTimersAsync();
    await expect(p1).resolves.toBe(0);
  });

  it('bounds multi-level rescue split concurrency to 1 sequentially across depth 1-3', async () => {
    let inFlight = 0;
    let peakInFlight = 0;
    let calls = 0;

    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockImplementation(async (opts) => {
      inFlight++;
      peakInFlight = Math.max(peakInFlight, inFlight);
      calls++;
      await new Promise((r) => setTimeout(r, 15));
      inFlight--;

      // Depth 0 fails with untranslated Chinese so rescue split triggers
      if (calls === 1) {
        return {
          text: JSON.stringify({
            rawTranslation: '这段完全没有翻译的内容，里面全是汉字并且很长很长。'.repeat(4),
            discoveredEntities: [],
          }),
          successKeyIndex: 0,
        };
      }

      // Deeper chunks succeed 1-to-1
      const lines = opts.prompt.match(/<<P\d+>>/g) || ['p'];
      const translated = lines.map((_, i) => `Đoạn dịch sạch ${calls}-${i + 1}.`).join('\n\n');
      return {
        text: JSON.stringify({
          rawTranslation: translated,
          discoveredEntities: [],
        }),
        successKeyIndex: 0,
      };
    });

    const source = [
      '第一段很长的测试内容，用来触发自适应分段。',
      '第二段很长的测试内容，用来验证串行节流。',
      '第三段很长的测试内容，避免并发风暴。',
      '第四段很长的测试内容，确保结构一比一。',
    ].join('\n\n');

    const res = await translateRawDirect({
      text: source,
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      glossary: [],
      apiKeys: ['key-1'],
      model: 'gemini-3.5-flash-lite',
    });

    expect(peakInFlight).toBe(1);
    expect(calls).toBeGreaterThanOrEqual(3);
    expect(res.rawTranslation).toContain('Đoạn dịch sạch');
  });

  it('immediately aborts sibling split branches in <1s when any branch hits ALL_KEYS_EXHAUSTED (no orphaned sino-fallback)', async () => {
    const abortObservedInSibling = { aborted: false };
    const splitEvents: string[] = [];

    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockImplementation(async (opts) => {
      if (opts.prompt.includes('ĐOẠN MỘT') && opts.prompt.includes('ĐOẠN HAI')) {
        // Trigger depth 0 split
        return {
          text: JSON.stringify({
            rawTranslation: 'ĐOẠN MỘT 未翻译的汉字段落内容足够长用来触发拆分。\n\nĐOẠN HAI 未翻译的汉字段落内容足够长用来触发拆分。',
            discoveredEntities: [],
          }),
          successKeyIndex: 0,
        };
      }
      if (opts.prompt.includes('ĐOẠN MỘT')) {
        throw new GeminiRequestError('Toàn bộ API Key đã hết hạn mức (429 RESOURCE_EXHAUSTED).', {
          code: 'ALL_KEYS_EXHAUSTED',
          category: 'QUOTA_EXHAUSTED_RPD',
          status: 429,
          isRetryable: false,
        });
      }

      // Sibling branch waits on signal
      await new Promise((_, reject) => {
        if (opts.signal?.aborted) {
          abortObservedInSibling.aborted = true;
          const e = new Error('Aborted');
          e.name = 'AbortError';
          reject(e);
          return;
        }
        opts.signal?.addEventListener('abort', () => {
          abortObservedInSibling.aborted = true;
          const e = new Error('Aborted');
          e.name = 'AbortError';
          reject(e);
        });
      });
      return { text: '{}', successKeyIndex: 0 };
    });

    const source = [
      'ĐOẠN MỘT 未翻译的汉字段落内容足够长用来触发拆分。',
      'ĐOẠN HAI 未翻译的汉字段落内容足够长用来触发拆分。',
    ].join('\n\n');

    await expect(
      translateRawDirect({
        text: source,
        genre: 'Tiên Hiệp',
        tone: 'Trang nghiêm',
        glossary: [],
        apiKeys: ['key-1'],
        model: 'gemini-3.5-flash-lite',
        concurrencyLimit: 2,
        onSplitRetry: (info) => splitEvents.push(info.tier || 'split'),
      })
    ).rejects.toMatchObject({
      code: 'ALL_KEYS_EXHAUSTED',
      category: 'QUOTA_EXHAUSTED_RPD',
    });

    expect(abortObservedInSibling.aborted).toBe(true);
    expect(splitEvents).not.toContain('sino-fallback');
  });

  it('propagates fatal ALL_KEYS_EXHAUSTED out of polishTranslationDirect without swallowing as partial fallback', async () => {
    let callIdx = 0;
    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockImplementation(async () => {
      callIdx++;
      if (callIdx === 1) {
        // Trigger polish rescue split via empty response error (like geminiClient on empty output)
        throw new Error('AI trả về phản hồi rỗng.');
      }
      throw new GeminiRequestError('Daily quota exhausted', {
        code: 'ALL_KEYS_EXHAUSTED',
        category: 'QUOTA_EXHAUSTED_RPD',
        status: 429,
        isRetryable: false,
      });
    });

    await expect(
      polishTranslationDirect({
        sourceText: '第一段原文很长。\n\n第二段原文很长。',
        rawTranslation: 'Đoạn một bản thô khá dài để chia nhỏ.\n\nĐoạn hai bản thô khá dài để chia nhỏ.',
        genre: 'Tiên Hiệp',
        tone: 'Trang nghiêm',
        glossary: [],
        apiKeys: ['key-1'],
        model: 'gemini-3.5-flash-lite',
      })
    ).rejects.toMatchObject({
      code: 'ALL_KEYS_EXHAUSTED',
      category: 'QUOTA_EXHAUSTED_RPD',
    });
  });
});
