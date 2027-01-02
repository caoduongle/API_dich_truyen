import type { ModelDefinition } from '../config/models';

export type KeyHealthState =
  | 'Healthy'
  | 'Degraded'
  | 'RateLimited'
  | 'QuotaExhausted'
  | 'AuthFailed'
  | 'Cooldown'
  | 'Disabled';

export interface CustomLimit {
  maxRpm: number;
  maxRpd: number;
  maxTpm: number;
}

export const DEFAULT_CUSTOM_LIMIT: CustomLimit = {
  maxRpm: 15,
  maxRpd: 1500,
  maxTpm: 1000000,
};

export interface KeyRuntimeStatus {
  isBlacklisted: boolean;
  blacklistRemainingMs: number;
  isRateLimited: boolean;
  nextAllowedRemainingMs: number;
  healthState?: KeyHealthState;
  transitionReason?: string;
  isCustomLimitReached?: boolean;
  isProactivePacing?: boolean;
  isLowUsageDailyExhaustion?: boolean;
}

export interface UnlockKeyResult {
  unlocked: boolean;
  blockedByCustomLimit?: boolean;
  remainingCustomCooldownReason?: string;
}

export interface ModelUsageStats {
  requestsTotal: number;
  requestsToday: number;
  requestsThisMinute: number;
  errorsTotal: number;
  errorsToday?: number;
  tokensTotal?: number;
  tokensToday?: number;
  tokensThisMinute?: number;
  healthState?: KeyHealthState;
  circuitBreakerState?: string;
  cooldownRemainingMs?: number;
  transitionReason?: string;
  isLowUsageDailyExhaustion?: boolean;
}

export interface LogicalSummaryStats {
  logicalRequestsTotal: number;
  logicalRequestsToday: number;
  successfulRequestsTotal: number;
  successfulRequestsToday: number;
  failedRequestsTotal: number;
  failedRequestsToday: number;
  retriesTotal: number;
  retriesToday: number;
  providerAttemptsTotal: number;
  providerAttemptsToday: number;
  successfulAttemptsTotal: number;
  successfulAttemptsToday: number;
  failedAttemptsTotal: number;
  failedAttemptsToday: number;
  lastResetDay: string;
}

export interface IQuotaLifecycleTracker {
  recordLogicalRequest(now?: number): void;
  recordLogicalFailure(now?: number): void;
  recordProviderAttempt(key: string, model: string, now?: number): void;
  recordSuccess(
    key: string,
    model: string,
    usage: { promptTokens: number; outputTokens: number; totalTokens: number },
    latencyMs: number,
    now?: number
  ): void;
  recordFailure(
    key: string,
    model: string,
    error: {
      status?: number;
      message?: string;
      details?: unknown[];
      rawResponse?: any;
      isRateLimit?: boolean;
      isAuthError?: boolean;
      isOverload?: boolean;
    },
    now?: number
  ): void;
  recordRetry(key?: string, now?: number): void;
}

export interface QuotaGroupDisplayItem {
  id: string;
  projectId?: string;
  name?: string;
  healthState: string;
  configuredLimits: {
    configuredRpm?: number;
    configuredTpm?: number;
    configuredRpd?: number;
  };
  providerQuota?: {
    rpm?: number;
    tpm?: number;
    rpd?: number;
    verifiedAt?: number | string;
    source?: 'provider';
  } | null;
  observedUsage: {
    requestsTotal: number;
    requestsToday: number;
    requestsThisMinute: number;
    tokensTotal: number;
    tokensToday: number;
    tokensThisMinute: number;
    errorsTotal: number;
    errorsToday: number;
    lastRequestTimestamp?: number;
  };
  schedulingHint: {
    effectiveIntervalMs: number;
    safetyFloorMs: number;
    isCustom: boolean;
    estimatedThroughputRpm: number;
    source: 'provider' | 'configured' | 'model-fallback' | 'safe-default';
    pacingIntervalMs?: number;
  };
  cooldownRemainingMs: number;
  keys: KeyQuotaFullSnapshot[];
}

export interface KeyQuotaFullSnapshot {
  index?: number;
  keyHash: string;
  maskedKey: string;
  providerAttemptsTotal?: number;
  providerAttemptsToday?: number;
  providerAttemptsThisMinute?: number;
  requestsTotal: number;
  requestsToday: number;
  requestsThisMinute: number;
  errorsTotal: number;
  tokensTotal?: number;
  tokensToday?: number;
  tokensThisMinute?: number;
  byModel: Record<string, ModelUsageStats>;
  runtime: KeyRuntimeStatus;
  healthState?: string;
  transitionReason?: string;
  isCustomLimitReached?: boolean;
  circuitBreakerState?: string;
  cooldownRemainingMs?: number;
  lastRequestTimestamp?: number;
}

export interface QuotaStatusResponse {
  timestamp: string;
  timezone: string;
  currentDayPST: string;
  summary?: LogicalSummaryStats;
  groups?: QuotaGroupDisplayItem[];
  keys: KeyQuotaFullSnapshot[];
}

export interface ModelInfoItem {
  name: string;
  displayName: string;
  description?: string;
  supportedGenerationMethods?: string[];
  inputTokenLimit?: number;
  outputTokenLimit?: number;
}

export interface ModelsForKeyResponse {
  keyHash: string;
  maskedKey: string;
  cached: boolean;
  models: ModelInfoItem[];
}

export interface VerifyModelResponse {
  success: boolean;
  verified: boolean;
  model?: ModelDefinition;
  error?: string;
  errorCode?: string;
  checkedAt: string;
}

/**
 * Nhóm nguyên nhân phục hồi request (Feature 185) — đồng bộ với TranslationFailureCause
 * Khai báo cục bộ trong types/quota.ts để giữ phụ thuộc một chiều, không tạo circular import.
 */
export type RecoveryFailureCause =
  | 'output_truncated'
  | 'content_blocked'
  | 'transient_service'
  | 'malformed_format'
  | 'leftover_han'
  | 'paragraph_mismatch'
  | 'chunk_overwrite'
  | 'empty_unknown';

export interface ChapterRequestUsageRecord {
  chapterId: string;
  chapterTitle: string;
  timestamp: number;
  requestsUsed: number;
  recoveryRequests: number;
  recoveryByCause: Partial<Record<RecoveryFailureCause, number>>;
  budgetExhausted: boolean;
  usedSinoFallback: boolean;
  dominantCause?: RecoveryFailureCause;
}

export interface DailyRequestEfficiencySnapshot {
  day: string;
  chaptersCompleted: number;
  totalRequests: number;
  avgRequestsPerChapter: number;
  totalRecoveryRequests: number;
  recoveryByCause: Record<RecoveryFailureCause, number>;
  budgetExhaustedChapters: number;
  sinoFallbackChapters: number;
  topChapters: ChapterRequestUsageRecord[];
  updatedAt: number;
}
