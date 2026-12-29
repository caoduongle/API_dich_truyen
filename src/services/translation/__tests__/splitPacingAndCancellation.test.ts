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

  it('Feature 184: preserves A1 -> A2 -> B -> C order across asymmetric recursion and reverse completion times', async () => {
    const srcA1 = '第一小段描写北风呼啸着穿过古老石桥，林渊握剑沉思良久。';
    const srcA2 = '第二小段叙述石桥下的流水奔腾不息，倒映着残阳余晖光景。';
    const srcB = '第三小段讲述城门缓缓开启，银甲守卫整齐列队步出宽广场。';
    const srcC = '第四小段刻画夜幕下的幽暗密林，篝火微弱地映照众人脸庞。';

    const viA1 = 'Phần A1: Gió bắc gào thét qua cầu đá cổ kính, Lâm Uyên cầm kiếm trầm ngâm.';
    const viA2 = 'Phần A2: Dòng nước dưới chân cầu cuộn chảy không ngừng, phản chiếu ráng chiều.';
    const viB = 'Phần B: Cổng thành chậm rãi mở rộng, thị vệ giáp bạc chỉnh tề bước ra quảng trường.';
    const viC = 'Phần C: Rừng rậm u ám dưới màn đêm, đống lửa trại leo lét soi sáng gương mặt mọi người.';

    const fullSource = [srcA1, srcA2, srcB, srcC].join('\n\n');
    let leftAttempt = 0;

    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockImplementation(async (opts) => {
      const p = opts.prompt;
      const hasA1 = p.includes(srcA1);
      const hasA2 = p.includes(srcA2);
      const hasB = p.includes(srcB);
      const hasC = p.includes(srcC);

      // Depth 0: fail with Chinese leftover to trigger rescue split into [A1+A2] and [B+C]
      if (hasA1 && hasA2 && hasB && hasC) {
        return {
          text: JSON.stringify({
            rawTranslation: '这段未翻译的汉字段落用于触发初次自适应拆分。'.repeat(4),
            discoveredEntities: [],
          }),
          successKeyIndex: 0,
        };
      }
      // Left branch [A1+A2]: first fail with leftover Chinese to force deeper asymmetric recursion
      if (hasA1 && hasA2 && !hasB && !hasC) {
        leftAttempt++;
        if (leftAttempt === 1) {
          return {
            text: JSON.stringify({
              rawTranslation: '左分支再次未翻译内容用于触发二层递归拆分。'.repeat(3),
              discoveredEntities: [],
            }),
            successKeyIndex: 0,
          };
        }
        throw new Error(`Unexpected repeat call for [A1+A2]: attempt ${leftAttempt}`);
      }
      if (hasB && hasC && !hasA1 && !hasA2) {
        await new Promise((r) => setTimeout(r, 5));
        return {
          text: JSON.stringify({ rawTranslation: `<<P1>> ${viB}\n\n<<P2>> ${viC}`, discoveredEntities: [] }),
          successKeyIndex: 0,
        };
      }
      if (hasA1 && !hasA2 && !hasB && !hasC) {
        await new Promise((r) => setTimeout(r, 25));
        return { text: JSON.stringify({ rawTranslation: viA1, discoveredEntities: [] }), successKeyIndex: 0 };
      }
      if (hasA2 && !hasA1 && !hasB && !hasC) {
        await new Promise((r) => setTimeout(r, 15));
        return { text: JSON.stringify({ rawTranslation: viA2, discoveredEntities: [] }), successKeyIndex: 0 };
      }
      throw new Error(`Unexpected prompt branch in test: ${p.slice(0, 120)}`);
    });

    const res = await translateRawDirect({
      text: fullSource,
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      glossary: [],
      apiKeys: ['key-1'],
      concurrencyLimit: 2,
    });

    expect(res.rawTranslation).toBe([viA1, viA2, viB, viC].join('\n\n'));
  });

  it('Feature 184: detects C, B, C overwrite in Phase 1 merge and re-translates ONLY corrupted slot 0', async () => {
    const srcA = '第一段描写北风呼啸着穿过古老的石桥，林渊握紧长剑站在桥头沉思良久，远方传来战鼓声。';
    const srcB = '第二段讲述城门缓缓开启，无数银甲守卫列队走出，广场上的人们屏住呼吸静静注视着这一切。';
    const srcC = '第三段刻画夜幕降临后的幽暗密林，篝火微弱跳动，苏璃低声提醒众人小心潜伏的妖兽。';

    const viA = 'Đoạn thứ nhất miêu tả gió bắc gào thét qua cầu đá cổ kính, Lâm Uyên siết chặt trường kiếm đứng trầm ngâm nơi đầu cầu.';
    const viB = 'Đoạn thứ hai kể về cánh cổng thành mở rộng, vô số thị vệ giáp bạc xếp hàng bước ra khiến đám đông nín thở.';
    const viC = 'Đoạn thứ ba khắc họa khu rừng rậm u ám khi màn đêm buông xuống, lửa trại leo lét và Tô Ly nhắc mọi người đề phòng yêu thú.';

    const glossary = [
      { id: 'g1', chinese: '林渊', pinyin: 'Lâm Uyên', vietnamese: 'Lâm Uyên', type: 'character' as const, note: '' },
      { id: 'g2', chinese: '苏璃', pinyin: 'Tô Ly', vietnamese: 'Tô Ly', type: 'character' as const, note: '' },
    ];

    let leftCalls = 0;
    let rightCalls = 0;
    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockImplementation(async (opts) => {
      const p = opts.prompt;
      const hasA = p.includes('第一段描写北风呼啸');
      const hasB = p.includes('第二段讲述城门缓缓开启');
      const hasC = p.includes('第三段刻画夜幕降临后');

      if (hasA && hasC) {
        return {
          text: JSON.stringify({
            rawTranslation: '这段完全没有翻译的内容用来触发拆分测试。'.repeat(4),
            discoveredEntities: [],
          }),
          successKeyIndex: 0,
        };
      }
      if (hasA && hasB && !hasC) {
        leftCalls++;
        if (leftCalls === 1) {
          // Simulate C, B overwrite on left subtree [[C, B], C]
          return {
            text: JSON.stringify({
              rawTranslation: `<<P1>> ${viC}\n\n<<P2>> ${viB}`,
              discoveredEntities: [],
            }),
            successKeyIndex: 0,
          };
        }
        return {
          text: JSON.stringify({
            rawTranslation: `<<P1>> ${viA}\n\n<<P2>> ${viB}`,
            discoveredEntities: [],
          }),
          successKeyIndex: 0,
        };
      }
      if (hasC && !hasA && !hasB) {
        rightCalls++;
        return { text: JSON.stringify({ rawTranslation: viC, discoveredEntities: [] }), successKeyIndex: 0 };
      }
      throw new Error(`Unexpected prompt branch in overwrite test: ${p.slice(0, 120)}`);
    });

    const res = await translateRawDirect({
      text: [srcA, srcB, srcC].join('\n\n'),
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      glossary,
      apiKeys: ['key-1'],
    });

    expect(leftCalls).toBe(2);
    expect(rightCalls).toBe(1);
    expect(res.rawTranslation).toBe([viA, viB, viC].join('\n\n'));
  });

  it('Feature 184: falls back ONLY the corrupted polish slot to rawText while keeping clean sibling chunks', async () => {
    const srcA = '第一段描写北风呼啸着穿过古老的石桥，林渊握紧长剑站在桥头沉思良久，远方传来战鼓声。';
    const srcB = '第二段讲述城门缓缓开启，无数银甲守卫列队走出，广场上的人们屏住呼吸静静注视着这一切。';
    const srcC = '第三段刻画夜幕降临后的幽暗密林，篝火微弱跳动，苏璃低声提醒众人小心潜伏的妖兽。';

    const rawA = 'Đoạn thứ nhất gió bắc thổi qua cầu đá cổ, Lâm Uyên cầm kiếm trầm ngâm hồi lâu nghe tiếng trống trận.';
    const rawB = 'Đoạn thứ hai cổng thành mở rộng, thị vệ giáp bạc xếp hàng bước ra khiến mọi người nín thở.';
    const rawC = 'Đoạn thứ ba rừng rậm u ám khi màn đêm xuống, lửa trại chập chờn và Tô Ly nhắc đề phòng yêu thú.';
    const polishedC = 'Đoạn thứ ba khu rừng thẳm chìm trong màn đêm lạnh lẽo, ánh lửa trại bập bùng còn Tô Ly khe khẽ căn dặn mọi người cảnh giác yêu thú.';

    const glossary = [
      { id: 'g1', chinese: '林渊', pinyin: 'Lâm Uyên', vietnamese: 'Lâm Uyên', type: 'character' as const, note: '' },
      { id: 'g2', chinese: '苏璃', pinyin: 'Tô Ly', vietnamese: 'Tô Ly', type: 'character' as const, note: '' },
    ];

    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockImplementation(async (opts) => {
      const p = opts.prompt;
      if (p.includes(srcA) && p.includes(srcC)) {
        throw new Error('AI trả về phản hồi rỗng.');
      }
      if (p.includes(srcA) && p.includes(srcB)) {
        // Persistently return polishedC in slot 0 so polish falls back ONLY left chunk to rawA+rawB
        return {
          text: JSON.stringify({
            polishedTranslation: `<<P1>> ${polishedC}\n\n<<P2>> ${rawB}`,
          }),
          successKeyIndex: 0,
        };
      }
      return {
        text: JSON.stringify({ polishedTranslation: polishedC }),
        successKeyIndex: 0,
      };
    });

    const res = await polishTranslationDirect({
      sourceText: [srcA, srcB, srcC].join('\n\n'),
      rawTranslation: [rawA, rawB, rawC].join('\n\n'),
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      glossary,
      apiKeys: ['key-1'],
    });

    expect(res.isPartial).toBe(true);
    expect(res.polishedTranslation).toContain(rawA);
    expect(res.polishedTranslation).toContain(polishedC);
  });

  it('Feature 184: splits ONLY corrupted slot 0 deeper when direct slot retry persists C, B, C overwrite', async () => {
    const srcA = '第一段描写北风呼啸着穿过古老的石桥，林渊握紧长剑站在桥头沉思良久，远方传来战鼓声。';
    const srcB = '第二段讲述城门缓缓开启，无数银甲守卫列队走出，广场上的人们屏住呼吸静静注视着这一切。';
    const srcC = '第三段刻画夜幕降临后的幽暗密林，篝火微弱跳动，苏璃低声提醒众人小心潜伏的妖兽。';

    const viA = 'Đoạn thứ nhất miêu tả gió bắc gào thét qua cầu đá cổ kính, Lâm Uyên siết chặt trường kiếm đứng trầm ngâm nơi đầu cầu.';
    const viB = 'Đoạn thứ hai kể về cánh cổng thành mở rộng, vô số thị vệ giáp bạc xếp hàng bước ra khiến đám đông nín thở.';
    const viC = 'Đoạn thứ ba khắc họa khu rừng rậm u ám khi màn đêm buông xuống, lửa trại leo lét và Tô Ly nhắc mọi người đề phòng yêu thú.';

    const glossary = [
      { id: 'g1', chinese: '林渊', pinyin: 'Lâm Uyên', vietnamese: 'Lâm Uyên', type: 'character' as const, note: '' },
      { id: 'g2', chinese: '苏璃', pinyin: 'Tô Ly', vietnamese: 'Tô Ly', type: 'character' as const, note: '' },
    ];

    let combinedLeftCalls = 0;
    let rightCalls = 0;
    let splitACalls = 0;
    let splitBCalls = 0;

    vi.spyOn(directGeminiClient, 'callGeminiDirect').mockImplementation(async (opts) => {
      const p = opts.prompt;
      const hasA = p.includes('第一段描写北风呼啸');
      const hasB = p.includes('第二段讲述城门缓缓开启');
      const hasC = p.includes('第三段刻画夜幕降临后');

      if (hasA && hasC) {
        return {
          text: JSON.stringify({
            rawTranslation: '这段完全没有翻译的内容用来触发拆分测试。'.repeat(4),
            discoveredEntities: [],
          }),
          successKeyIndex: 0,
        };
      }
      if (hasA && hasB && !hasC) {
        combinedLeftCalls++;
        // Persistently return C, B on both initial left call and direct retry so deeper split MUST fire
        return {
          text: JSON.stringify({
            rawTranslation: `<<P1>> ${viC}\n\n<<P2>> ${viB}`,
            discoveredEntities: [],
          }),
          successKeyIndex: 0,
        };
      }
      if (hasA && !hasB && !hasC) {
        splitACalls++;
        return { text: JSON.stringify({ rawTranslation: viA, discoveredEntities: [] }), successKeyIndex: 0 };
      }
      if (hasB && !hasA && !hasC) {
        splitBCalls++;
        return { text: JSON.stringify({ rawTranslation: viB, discoveredEntities: [] }), successKeyIndex: 0 };
      }
      if (hasC && !hasA && !hasB) {
        rightCalls++;
        return { text: JSON.stringify({ rawTranslation: viC, discoveredEntities: [] }), successKeyIndex: 0 };
      }
      throw new Error(`Unexpected prompt branch in deeper-slot test: ${p.slice(0, 120)}`);
    });

    const res = await translateRawDirect({
      text: [srcA, srcB, srcC].join('\n\n'),
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      glossary,
      apiKeys: ['key-1'],
    });

    expect(combinedLeftCalls).toBe(2);
    // Right slot is also checked once as the 2nd suspect candidate (max 2 direct retries) before deeper split of primarySuspectIndex 0
    expect(rightCalls).toBe(2);
    expect(splitACalls).toBe(1);
    expect(splitBCalls).toBe(1);
    expect(res.isPartial).toBe(false);
    expect(res.rawTranslation).toBe([viA, viB, viC].join('\n\n'));
  });
});
