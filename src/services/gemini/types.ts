/**
 * Shared Type Definitions for Gemini Service Modularization
 */

export type ClassifiedErrorCategory =
  | 'RATE_LIMIT_RPM'       // Giới hạn tần suất 15 RPM
  | 'QUOTA_EXHAUSTED_RPD'  // Hết hạn mức 1,500 RPD trong ngày
  | 'AUTH_FAILURE'         // Khóa không hợp lệ, 401/403
  | 'RESOURCE_NOT_FOUND'   // Mô hình hoặc tài nguyên không tồn tại, 404 (non-retryable)
  | 'SERVICE_OVERLOAD'     // 503 / 500 Gemini backend quá tải
  | 'CONTENT_BLOCKED'      // Bộ lọc an toàn / RECITATION
  | 'OUTPUT_TRUNCATED'     // Chạm giới hạn MAX_TOKENS đầu ra
  | 'EMPTY_RESPONSE'       // Phản hồi trống không rõ nguyên nhân
  | 'BUDGET_EXHAUSTED'     // Chạm trần ngân sách request của chương
  | 'NETWORK_FAILURE'      // Mất mạng, timeout, CORS/CSP
  | 'UNRECOGNIZED';

export interface ClassifiedGeminiError {
  category: ClassifiedErrorCategory;
  httpStatus: number;
  rpcStatus?: string;
  reason?: string;
  details?: unknown[];
  recommendedCooldownMs: number;
  isRetryable: boolean;
  message: string;
}

export enum HarmCategory {
  HARM_CATEGORY_HARASSMENT = 'HARM_CATEGORY_HARASSMENT',
  HARM_CATEGORY_HATE_SPEECH = 'HARM_CATEGORY_HATE_SPEECH',
  HARM_CATEGORY_SEXUALLY_EXPLICIT = 'HARM_CATEGORY_SEXUALLY_EXPLICIT',
  HARM_CATEGORY_DANGEROUS_CONTENT = 'HARM_CATEGORY_DANGEROUS_CONTENT',
}

export enum HarmBlockThreshold {
  BLOCK_NONE = 'BLOCK_NONE',
  BLOCK_LOW_AND_ABOVE = 'BLOCK_LOW_AND_ABOVE',
  BLOCK_MEDIUM_AND_ABOVE = 'BLOCK_MEDIUM_AND_ABOVE',
  BLOCK_ONLY_HIGH = 'BLOCK_ONLY_HIGH',
}

export interface GeminiSafetySetting {
  category: HarmCategory | string;
  threshold: HarmBlockThreshold | string;
}

export interface GeminiWaitStatusInfo {
  kind: 'proactive_pacing' | 'rate_limit_cooldown' | 'service_overload';
  waitMs: number;
  attempt: number;
  maxAttempts?: number;
  reason: string;
  nextKeyIndex?: number;
  silent?: boolean;
}

export interface ProviderAttemptInfo {
  keyIndex: number;
  model: string;
  attemptNumber: number;
  internalRetryCause?: 'transient_service' | 'empty_unknown' | 'malformed_format';
}

export interface DirectGeminiRequestOptions {
  prompt: string;
  systemInstruction?: string;
  schema?: Record<string, any>;
  model?: string;
  temperature?: number;
  topP?: number;
  maxOutputTokens?: number;
  apiKeys?: string[];
  startKeyIndex?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  safetySettings?: GeminiSafetySetting[];
  enableProactivePacing?: boolean;
  autoWaitForCooldown?: boolean;
  maxCooldownWaits?: number;
  maxTotalRpmWaitMs?: number;
  maxOverloadRetries?: number;
  onWaitStatus?: (info: GeminiWaitStatusInfo) => void;
  canAttemptProviderCall?: () => boolean;
  onProviderAttempt?: (info: ProviderAttemptInfo) => void;
}

export interface DirectGeminiResponse {
  text: string;
  successKeyIndex: number;
}

export type GeminiErrorCode =
  | 'CONTENT_BLOCKED'
  | 'RECITATION_BLOCKED'
  | 'OUTPUT_TRUNCATED'
  | 'EMPTY_RESPONSE'
  | 'CHAPTER_BUDGET_EXHAUSTED'
  | 'ALL_KEYS_EXHAUSTED'
  | 'RESOURCE_NOT_FOUND'
  | 'BAD_REQUEST'
  | 'ETIMEDOUT'
  | 'AUTH_FAILURE'
  | 'UNRECOGNIZED';

export class GeminiRequestError extends Error {
  public readonly code: GeminiErrorCode;
  public readonly category: ClassifiedErrorCategory;
  public readonly status?: number;
  public readonly isRetryable: boolean;
  public readonly retryAfterMs?: number;

  constructor(
    message: string,
    options: {
      code: GeminiErrorCode;
      category: ClassifiedErrorCategory;
      status?: number;
      isRetryable: boolean;
      retryAfterMs?: number;
      cause?: unknown;
    }
  ) {
    super(message);
    this.name = 'GeminiRequestError';
    this.code = options.code;
    this.category = options.category;
    this.status = options.status;
    this.isRetryable = options.isRetryable;
    if (typeof options.retryAfterMs === 'number' && options.retryAfterMs > 0) {
      this.retryAfterMs = options.retryAfterMs;
    }
    if (options.cause) {
      this.cause = options.cause;
    }
    Object.setPrototypeOf(this, GeminiRequestError.prototype);
  }
}
