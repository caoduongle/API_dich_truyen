import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  callGemini,
  extractCandidateText,
  classifyEmptyCandidate,
} from '../geminiClient';
import { callOpenAICompatible } from '../../openai/openaiClient';
import { localQuotaTracker } from '../../localQuotaTracker';
import { clearStoredCustomLimits } from '../../../utils/customLimitsStorage';

const EIGHT_KEYS = [
  'KEY_1',
  'KEY_2',
  'KEY_3',
  'KEY_4',
  'KEY_5',
  'KEY_6',
  'KEY_7',
  'KEY_8',
];

describe('Feature 185 (US1): multi-part extraction & empty-response key-rotation routing', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
    localQuotaTracker.resetMetrics();
    clearStoredCustomLimits();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('extractCandidateText skips thought parts and concatenates all non-thought text parts', () => {
    const candidate = {
      content: {
        parts: [
          { thought: true, text: 'Internal reasoning about Chinese idioms...' },
          { text: '{"rawTranslation": "Bản dịch ' },
          { thought: true, text: 'Double check glossary' },
          { text: 'hoàn chỉnh."}' },
        ],
      },
      finishReason: 'STOP',
    };
    expect(extractCandidateText(candidate)).toBe('{"rawTranslation": "Bản dịch hoàn chỉnh."}');
  });

  it('succeeds in 1 HTTP attempt on multi-part thinking response across 8 keys', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                { thought: true, text: 'Thinking...' },
                { text: '{"rawTranslation":"Xin chào thế giới"}' },
              ],
            },
            finishReason: 'STOP',
          },
        ],
      }),
    } as any);

    const res = await callGemini({
      apiKeys: EIGHT_KEYS,
      model: 'gemini-3.1-flash-lite',
      prompt: '你好世界',
    });

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(res.text).toBe('{"rawTranslation":"Xin chào thế giới"}');
  });

  it('classifyEmptyCandidate maps SAFETY, PROHIBITED_CONTENT, RECITATION, MAX_TOKENS, and STOP accurately', () => {
    expect(classifyEmptyCandidate({ finishReason: 'SAFETY' }, null).code).toBe('CONTENT_BLOCKED');
    expect(classifyEmptyCandidate({ finishReason: 'PROHIBITED_CONTENT' }, null).code).toBe('CONTENT_BLOCKED');
    expect(classifyEmptyCandidate({ finishReason: 'RECITATION' }, null).code).toBe('RECITATION_BLOCKED');
    expect(classifyEmptyCandidate({ finishReason: 'MAX_TOKENS' }, null).code).toBe('OUTPUT_TRUNCATED');
    expect(classifyEmptyCandidate({ finishReason: 'STOP' }, null).code).toBe('EMPTY_RESPONSE');
  });

  it('performs 0 key rotations for MAX_TOKENS, SAFETY, PROHIBITED_CONTENT, and RECITATION across 8 keys', async () => {
    for (const [reason, expectedCode] of [
      ['MAX_TOKENS', 'OUTPUT_TRUNCATED'],
      ['SAFETY', 'CONTENT_BLOCKED'],
      ['PROHIBITED_CONTENT', 'CONTENT_BLOCKED'],
      ['RECITATION', 'RECITATION_BLOCKED'],
    ] as const) {
      localQuotaTracker.resetMetrics();
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [] }, finishReason: reason }],
        }),
      } as any);

      await expect(
        callGemini({
          apiKeys: EIGHT_KEYS,
          model: 'gemini-3.1-flash-lite',
          prompt: 'Test prompt',
        })
      ).rejects.toMatchObject({ code: expectedCode });

      expect(global.fetch).toHaveBeenCalledTimes(1);
    }
  });

  it('caps empty STOP key-rotation retries at 1 (max 2 HTTP attempts instead of 8)', async () => {
    const attempts: Array<{ attemptNumber: number; internalRetryCause?: string }> = [];
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [] }, finishReason: 'STOP' }],
      }),
    } as any);

    await expect(
      callGemini({
        apiKeys: EIGHT_KEYS,
        model: 'gemini-3.1-flash-lite',
        prompt: 'Empty STOP test',
        onProviderAttempt: (info) => {
          attempts.push({
            attemptNumber: info.attemptNumber,
            internalRetryCause: info.internalRetryCause,
          });
        },
      })
    ).rejects.toMatchObject({ code: 'EMPTY_RESPONSE' });

    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(attempts).toEqual([
      { attemptNumber: 1, internalRetryCause: undefined },
      { attemptNumber: 2, internalRetryCause: 'empty_unknown' },
    ]);
  });

  it('stops before HTTP fetch when canAttemptProviderCall returns false (0 calls) and does not pollute logical quota metrics', async () => {
    global.fetch = vi.fn();
    const before = localQuotaTracker.getQuotaStatus(EIGHT_KEYS).summary;

    await expect(
      callGemini({
        apiKeys: EIGHT_KEYS,
        model: 'gemini-3.1-flash-lite',
        prompt: 'Blocked by budget',
        canAttemptProviderCall: () => false,
      })
    ).rejects.toMatchObject({
      code: 'CHAPTER_BUDGET_EXHAUSTED',
      category: 'BUDGET_EXHAUSTED',
    });

    const after = localQuotaTracker.getQuotaStatus(EIGHT_KEYS).summary;
    expect(before).toBeDefined();
    expect(after).toBeDefined();
    expect(global.fetch).not.toHaveBeenCalled();
    expect(after?.logicalRequestsToday).toBe(before?.logicalRequestsToday);
    expect(after?.logicalRequestsTotal).toBe(before?.logicalRequestsTotal);
    expect(after?.failedRequestsToday).toBe(before?.failedRequestsToday);
    expect(after?.failedRequestsTotal).toBe(before?.failedRequestsTotal);
  });

  it('guards OpenAI format-downgrade retries with canAttemptProviderCall and reports malformed_format', async () => {
    const attempts: Array<{ attemptNumber: number; internalRetryCause?: string }> = [];
    let fetchCount = 0;

    global.fetch = vi.fn().mockImplementation(async () => {
      fetchCount++;
      if (fetchCount === 1) {
        return {
          ok: false,
          status: 400,
          statusText: 'Bad Request',
          headers: new Headers(),
          json: async () => ({ error: { message: 'Unsupported response_format: json_schema' } }),
        } as any;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { content: '{"rawTranslation":"Xin chào"}' }, finish_reason: 'stop' }],
        }),
      } as any;
    });

    // When budget allows both initial call and downgraded retry
    let remaining = 2;
    const res = await callOpenAICompatible(
      {
        prompt: '你好',
        schema: {
          type: 'OBJECT',
          properties: { rawTranslation: { type: 'STRING' } },
          required: ['rawTranslation'],
        },
        canAttemptProviderCall: () => remaining > 0,
        onProviderAttempt: (info) => {
          remaining--;
          attempts.push({
            attemptNumber: info.attemptNumber,
            internalRetryCause: info.internalRetryCause,
          });
        },
      },
      {
        baseUrl: 'https://api.downgrade-budget-test-1.example/v1',
        model: 'test-downgrade-model-1',
        apiKeys: ['OPENAI_KEY_1'],
      }
    );

    expect(res.text).toBe('{"rawTranslation":"Xin chào"}');
    expect(fetchCount).toBe(2);
    expect(attempts).toEqual([
      { attemptNumber: 1, internalRetryCause: undefined },
      { attemptNumber: 2, internalRetryCause: 'malformed_format' },
    ]);

    // When budget allows only 1 call, downgrade retry MUST be blocked with CHAPTER_BUDGET_EXHAUSTED
    fetchCount = 0;
    let remainingTight = 1;
    await expect(
      callOpenAICompatible(
        {
          prompt: '你好',
          schema: {
            type: 'OBJECT',
            properties: { rawTranslation: { type: 'STRING' } },
            required: ['rawTranslation'],
          },
          canAttemptProviderCall: () => remainingTight > 0,
          onProviderAttempt: () => {
            remainingTight--;
          },
        },
        {
          baseUrl: 'https://api.downgrade-budget-test-2.example/v1',
          model: 'test-downgrade-model-2',
          apiKeys: ['OPENAI_KEY_1'],
        }
      )
    ).rejects.toMatchObject({
      code: 'CHAPTER_BUDGET_EXHAUSTED',
      category: 'BUDGET_EXHAUSTED',
    });
    expect(fetchCount).toBe(1);
  });
});
