import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { callGemini } from '../geminiClient';
import { resetRpmWakeupGateForTests } from '../geminiKeyScheduler';
import { localQuotaTracker } from '../../localQuotaTracker';
import { RATE_LIMIT_RECOVERY_CONFIG } from '../../../config/constants';

describe('Feature 175: Continuous Transient RPM Recovery', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.useFakeTimers();
    localQuotaTracker.resetMetrics();
    resetRpmWakeupGateForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('recovers automatically across 4+ consecutive short 429 RPM waits without throwing ALL_KEYS_EXHAUSTED', async () => {
    let callCount = 0;
    globalThis.fetch = vi.fn().mockImplementation(async () => {
      callCount++;
      if (callCount <= 4) {
        return new Response(
          JSON.stringify({
            error: {
              message: 'Rate limit per minute exceeded. Please retry in 1s.',
            },
          }),
          { status: 429, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '{"rawTranslation":"Thành công sau 4 lần chờ RPM"}' }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const waitEvents: Array<{ kind: string; attempt: number; maxAttempts?: number }> = [];
    const promise = callGemini({
      apiKeys: ['key-single-test'],
      model: 'gemini-3.5-flash-lite',
      prompt: 'Dịch đoạn này',
      autoWaitForCooldown: true,
      onWaitStatus: (info) => {
        waitEvents.push({ kind: info.kind, attempt: info.attempt, maxAttempts: info.maxAttempts });
      },
    });

    await vi.runAllTimersAsync();
    const res = await promise;

    expect(res.text).toContain('Thành công sau 4 lần chờ RPM');
    expect(callCount).toBe(5);
    expect(waitEvents).toHaveLength(4);
    expect(waitEvents.every((e) => e.kind === 'rate_limit_cooldown')).toBe(true);
    expect(waitEvents[3].maxAttempts).toBe(RATE_LIMIT_RECOVERY_CONFIG.MAX_COOLDOWN_WAITS_PER_CHAPTER);
  });

  it('stops safely once cumulative maxTotalRpmWaitMs budget is exceeded while preserving explicit maxCooldownWaits', async () => {
    globalThis.fetch = vi.fn().mockImplementation(async () => {
      return new Response(
        JSON.stringify({
          error: {
            message: 'Rate limit per minute exceeded. Please retry in 2s.',
          },
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    // 1. Cumulative wait ceiling (4000ms allows only 1 ~3.5s wait cleanly, blocks 2nd)
    const promiseBudget = callGemini({
      apiKeys: ['key-budget-test'],
      model: 'gemini-3.5-flash-lite',
      prompt: 'Dịch',
      autoWaitForCooldown: true,
      maxTotalRpmWaitMs: 4_000,
    });
    const budgetAssertion = expect(promiseBudget).rejects.toMatchObject({
      code: 'ALL_KEYS_EXHAUSTED',
      category: 'RATE_LIMIT_RPM',
    });
    await vi.runAllTimersAsync();
    await budgetAssertion;

    // 2. Explicit maxCooldownWaits = 0 still fast-fails without waiting
    localQuotaTracker.resetMetrics();
    resetRpmWakeupGateForTests();
    await expect(
      callGemini({
        apiKeys: ['key-explicit-zero'],
        model: 'gemini-3.5-flash-lite',
        prompt: 'Dịch',
        autoWaitForCooldown: true,
        maxCooldownWaits: 0,
      })
    ).rejects.toMatchObject({
      code: 'ALL_KEYS_EXHAUSTED',
      category: 'RATE_LIMIT_RPM',
    });
  });

  it('fails fast with QUOTA_EXHAUSTED_RPD and 0 waits when provider reports daily limit exceeded', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            status: 'RESOURCE_EXHAUSTED',
            message:
              'Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 500, description: Generate content requests per day limit exceeded on Free Tier. Please retry in 12h5m53s.',
          },
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      )
    ) as typeof fetch;

    const waitEvents: unknown[] = [];
    await expect(
      callGemini({
        apiKeys: ['key-daily-exhausted'],
        model: 'gemini-3.5-flash-lite',
        prompt: 'Dịch',
        autoWaitForCooldown: true,
        onWaitStatus: (info) => waitEvents.push(info),
      })
    ).rejects.toMatchObject({
      code: 'ALL_KEYS_EXHAUSTED',
      category: 'QUOTA_EXHAUSTED_RPD',
    });

    expect(waitEvents).toHaveLength(0);
  });
});
