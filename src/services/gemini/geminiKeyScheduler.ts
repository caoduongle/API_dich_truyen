/**
 * Gemini API Key Scheduler
 * Điều phối, kiểm tra trạng thái sức khỏe và xoay vòng danh sách API keys
 */

import { localQuotaTracker, hashApiKey, type PoolCooldownAnalysis, type KeyHealthOptions } from '../localQuotaTracker';
import { getStoredCustomLimits } from '../../utils/customLimitsStorage';
import { CustomLimit } from '../../types/quota';
import { RATE_LIMIT_RECOVERY_CONFIG } from '../../config/constants';
import { GeminiRequestError } from './types';

function createAbortError(message = 'Quá trình đã bị hủy bởi người dùng.'): Error {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

let wakeupGateTail: Promise<void> = Promise.resolve();
let lastWakeupSlotAt = 0;

/**
 * Đặt lại hàng đợi đánh thức RPM về trạng thái sạch cho unit test.
 */
export function resetRpmWakeupGateForTests(): void {
  wakeupGateTail = Promise.resolve();
  lastWakeupSlotAt = 0;
}

/**
 * Hàng đợi giãn nhịp FIFO ngăn nhiều yêu cầu cùng thức dậy tại 1 mili-giây sau cooldown RPM ("thundering herd").
 * Trả về số mili-giây thực tế đã chờ thêm do lệch nhịp.
 */
export async function acquireRpmWakeupSlot(
  signal?: AbortSignal,
  staggerMs: number = RATE_LIMIT_RECOVERY_CONFIG.WAKEUP_STAGGER_MS
): Promise<number> {
  if (signal?.aborted) {
    throw createAbortError();
  }

  const prevTicket = wakeupGateTail;
  let releaseGate!: () => void;
  wakeupGateTail = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });

  try {
    if (signal) {
      await new Promise<void>((resolve, reject) => {
        if (signal.aborted) {
          reject(createAbortError());
          return;
        }
        const onAbort = () => reject(createAbortError());
        signal.addEventListener('abort', onAbort, { once: true });
        prevTicket
          .catch(() => {})
          .finally(() => {
            signal.removeEventListener('abort', onAbort);
            resolve();
          });
      });
    } else {
      await prevTicket.catch(() => {});
    }
    if (signal?.aborted) {
      throw createAbortError();
    }

    const now = Date.now();
    const safeStagger = Number.isFinite(staggerMs) && staggerMs > 0 ? staggerMs : 0;
    const maxStaggerLookahead = safeStagger > 0 ? safeStagger * 20 : 0;
    // Bảo vệ khi đồng hồ hệ thống lùi lại (NTP / sleep / đổi fake timers giữa các bài test)
    const effectivePrevSlot =
      lastWakeupSlotAt > now + maxStaggerLookahead ? 0 : lastWakeupSlotAt;
    const scheduledAt =
      effectivePrevSlot > 0 ? Math.max(now, effectivePrevSlot + safeStagger) : now;
    const delayMs = Math.max(0, scheduledAt - now);
    lastWakeupSlotAt = scheduledAt;

    if (delayMs > 0) {
      await waitWithAbort(delayMs, signal);
    }
    return delayMs;
  } finally {
    releaseGate();
  }
}

/**
 * Chờ tạm nghỉ có hỗ trợ hủy tức thì (< 1s) thông qua AbortSignal.
 */
export function waitWithAbort(
  waitMs: number,
  signal?: AbortSignal,
  abortMessage: string = 'Quá trình đã bị hủy bởi người dùng.'
): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError(abortMessage));
  }
  if (!Number.isFinite(waitMs) || waitMs <= 0) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError(abortMessage));
    };

    const timer = setTimeout(() => {
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
      resolve();
    }, waitMs);

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

export function createServiceOverloadError(
  detailMessage?: string,
  retryAfterMs?: number
): GeminiRequestError {
  return new GeminiRequestError(
    detailMessage || 'Máy chủ Gemini đang quá tải nhu cầu tạm thời (503 SERVICE_OVERLOAD).',
    {
      code: 'UNRECOGNIZED',
      category: 'SERVICE_OVERLOAD',
      status: 503,
      isRetryable: true,
      ...(typeof retryAfterMs === 'number' && retryAfterMs > 0 ? { retryAfterMs } : {}),
    }
  );
}

export interface KeyScheduleState {
  rawKeys: string[];
  customLimits: Record<string, CustomLimit>;
  currentKeyIdx: number;
  attemptsCount: number;
}

export function inspectKeyPoolCooldown(
  apiKeys: string[],
  customLimits?: Record<string, CustomLimit>,
  now: number = Date.now(),
  options?: KeyHealthOptions
): PoolCooldownAnalysis {
  return localQuotaTracker.getPoolCooldownAnalysis(apiKeys, customLimits, now, options);
}

export function buildAllKeysUnavailableError(
  rawKeys: string[],
  customLimits: Record<string, CustomLimit>,
  detailMessage?: string,
  options?: KeyHealthOptions
): GeminiRequestError {
  const pool = localQuotaTracker.getPoolCooldownAnalysis(rawKeys, customLimits, Date.now(), options);
  if (pool.hasRecoverableCooldown && pool.minCooldownRemainingMs > 0) {
    const waitSec = Math.ceil(pool.minCooldownRemainingMs / 1000);
    return new GeminiRequestError(
      pool.isProactivePacingOnly
        ? `Toàn bộ API Key đang giãn cách chủ động theo ngưỡng RPM/TPM (mở lại sau ~${waitSec}s).${detailMessage ? ` Chi tiết: ${detailMessage}` : ''}`
        : `Toàn bộ API Key đang tạm nghỉ do chạm hạn mức 429 RPM (chờ hồi phục sau ~${waitSec}s).${detailMessage ? ` Chi tiết: ${detailMessage}` : ''}`,
      {
        code: 'ALL_KEYS_EXHAUSTED',
        category: 'RATE_LIMIT_RPM',
        status: 429,
        isRetryable: true,
        retryAfterMs: pool.minCooldownRemainingMs,
      }
    );
  }

  return new GeminiRequestError(
    detailMessage
      ? `Toàn bộ API Key đã hết hạn mức${options?.model ? ` trên mô hình '${options.model}'` : ''} (429 RESOURCE_EXHAUSTED). Chi tiết: ${detailMessage}`
      : `Toàn bộ API Key đã hết hạn mức${options?.model ? ` trên mô hình '${options.model}'` : ''} (429 RESOURCE_EXHAUSTED hoặc đã chạm ngưỡng cá nhân). Vui lòng kiểm tra Bảng điều khiển Quota.`,
    {
      code: 'ALL_KEYS_EXHAUSTED',
      category: 'QUOTA_EXHAUSTED_RPD',
      status: 429,
      isRetryable: false,
    }
  );
}

export function initKeySchedule(
  apiKeys: string[],
  startKeyIndex?: number,
  options?: KeyHealthOptions
): KeyScheduleState {
  const rawKeys = Array.isArray(apiKeys)
    ? apiKeys.map((k) => (typeof k === 'string' ? k.trim() : '')).filter(Boolean)
    : [];

  if (rawKeys.length === 0) {
    throw new Error('Không tìm thấy API Key nào. Vui lòng cấu hình API Key cá nhân trong phần Cấu hình AI.');
  }

  // Tự động kích hoạt di trú cấu hình hạn mức từ mã băm cũ sang SHA-256 mới
  const customLimits = getStoredCustomLimits(rawKeys);
  const startIdx = startKeyIndex && startKeyIndex >= 0 ? startKeyIndex % rawKeys.length : 0;
  const initialAvailableIdx = localQuotaTracker.findNextAvailableKeyIndex(
    rawKeys,
    startIdx,
    customLimits,
    Date.now(),
    options
  );

  if (initialAvailableIdx === -1) {
    throw buildAllKeysUnavailableError(rawKeys, customLimits, undefined, options);
  }

  return {
    rawKeys,
    customLimits,
    currentKeyIdx: initialAvailableIdx,
    attemptsCount: 0,
  };
}

export function isKeyAvailable(
  key: string,
  customLimits: Record<string, CustomLimit>,
  options?: KeyHealthOptions
): boolean {
  const keyHash = hashApiKey(key);
  const keyLimit = customLimits[keyHash];
  const health = localQuotaTracker.getKeyHealth(key, Date.now(), keyLimit, options);
  return health.isAvailable;
}

export function findNextKey(
  rawKeys: string[],
  currentKeyIdx: number,
  customLimits: Record<string, CustomLimit>,
  options?: KeyHealthOptions
): number {
  return localQuotaTracker.findNextAvailableKeyIndex(
    rawKeys,
    (currentKeyIdx + 1) % rawKeys.length,
    customLimits,
    Date.now(),
    options
  );
}
