/**
 * Per-Chapter Request Budget & Safe Pre-Split Thresholds (Feature 185)
 * Giới hạn cứng số HTTP request thực sự gửi đi cho mỗi chương và chặn gửi lặp nội dung bị từ chối.
 * Thời gian chờ RPM/503 tuyệt đối không bị trừ ngân sách.
 */

import { REQUEST_EFFICIENCY_CONFIG } from '../../config/constants';
import { countParagraphs, estimateTokenCount } from '../../lib/text';
import { GeminiRequestError, type ProviderAttemptInfo } from '../gemini/types';
import type {
  ChapterBudgetStage,
  ChapterRequestBudgetSnapshot,
  IChapterRequestBudget,
  TranslationFailureCause,
} from './types';

export function createEmptyRecoveryCauseMap(): Record<TranslationFailureCause, number> {
  return {
    output_truncated: 0,
    content_blocked: 0,
    transient_service: 0,
    malformed_format: 0,
    leftover_han: 0,
    paragraph_mismatch: 0,
    chunk_overwrite: 0,
    empty_unknown: 0,
  };
}

/**
 * Băm nhẹ nội dung đã chuẩn hóa (FNV-1a 32-bit, không dependency) để khử trùng lặp đoạn bị từ chối.
 */
export function normalizeContentHash(text: string): string {
  const normalized = (text || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${normalized.length}:${(hash >>> 0).toString(16)}`;
}

export function createChapterBudgetExhaustedError(
  maxRequests: number,
  usedRequests: number
): GeminiRequestError {
  return new GeminiRequestError(
    `CHAPTER_BUDGET_EXHAUSTED: Đạt trần ngân sách request của chương (${usedRequests}/${maxRequests}).`,
    {
      code: 'CHAPTER_BUDGET_EXHAUSTED',
      category: 'BUDGET_EXHAUSTED',
      isRetryable: false,
    }
  );
}

export function isChapterBudgetExhaustedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const errObj = err as { code?: string; category?: string; message?: string };
  return (
    errObj.code === 'CHAPTER_BUDGET_EXHAUSTED' ||
    errObj.category === 'BUDGET_EXHAUSTED' ||
    (typeof errObj.message === 'string' && errObj.message.includes('CHAPTER_BUDGET_EXHAUSTED'))
  );
}

export interface PreSplitThresholdResult {
  source: number;
  raw?: number;
  maxParagraphs: number;
}

export interface PreSplitPartCountInput {
  sourceText: string;
  rawText?: string;
  model?: string;
  stage: 'raw' | 'polish';
  maxBudgetAllowed?: number;
}

export function getSafePreSplitTokenThreshold(
  model: string | undefined,
  stage: 'raw' | 'polish'
): PreSplitThresholdResult {
  const isFlashLite = typeof model === 'string' && model.toLowerCase().includes('flash-lite');
  if (stage === 'raw') {
    return {
      source: isFlashLite
        ? REQUEST_EFFICIENCY_CONFIG.FLASH_LITE_RAW_PRESPLIT_TOKENS
        : REQUEST_EFFICIENCY_CONFIG.DEFAULT_RAW_PRESPLIT_TOKENS,
      maxParagraphs: isFlashLite
        ? REQUEST_EFFICIENCY_CONFIG.FLASH_LITE_RAW_PRESPLIT_PARAGRAPHS
        : REQUEST_EFFICIENCY_CONFIG.DEFAULT_RAW_PRESPLIT_PARAGRAPHS,
    };
  }
  return {
    source: isFlashLite
      ? REQUEST_EFFICIENCY_CONFIG.FLASH_LITE_POLISH_SOURCE_PRESPLIT_TOKENS
      : REQUEST_EFFICIENCY_CONFIG.DEFAULT_POLISH_SOURCE_PRESPLIT_TOKENS,
    raw: isFlashLite
      ? REQUEST_EFFICIENCY_CONFIG.FLASH_LITE_POLISH_RAW_PRESPLIT_TOKENS
      : REQUEST_EFFICIENCY_CONFIG.DEFAULT_POLISH_RAW_PRESPLIT_TOKENS,
    maxParagraphs: isFlashLite
      ? REQUEST_EFFICIENCY_CONFIG.FLASH_LITE_POLISH_PRESPLIT_PARAGRAPHS
      : REQUEST_EFFICIENCY_CONFIG.DEFAULT_POLISH_PRESPLIT_PARAGRAPHS,
  };
}

/**
 * Tính số phân đoạn tiền chia tối ưu theo cả mật độ số đoạn lẫn độ dài token,
 * giữ chặt trong [1, MAX_PRESPLIT_PARTS] và không vượt ngân sách còn lại.
 */
export function computePreSplitPartCount(
  input: PreSplitPartCountInput
): { parts: number; drivenByParagraphs: boolean } {
  const { sourceText, rawText, model, stage, maxBudgetAllowed } = input;
  const thresholds = getSafePreSplitTokenThreshold(model, stage);

  const estSrc = estimateTokenCount(sourceText || '');
  const sourceTokenParts = estSrc > thresholds.source ? Math.ceil(estSrc / thresholds.source) : 1;
  const rawTokenParts =
    stage === 'polish' && rawText && thresholds.raw && estimateTokenCount(rawText) > thresholds.raw
      ? Math.ceil(estimateTokenCount(rawText) / thresholds.raw)
      : 1;
  const tokenParts = Math.max(sourceTokenParts, rawTokenParts);

  const paraCount =
    stage === 'polish' && rawText
      ? Math.max(countParagraphs(sourceText || ''), countParagraphs(rawText))
      : countParagraphs(sourceText || '');
  const paraParts =
    paraCount > thresholds.maxParagraphs ? Math.ceil(paraCount / thresholds.maxParagraphs) : 1;

  const desired = Math.max(1, tokenParts, paraParts);
  if (desired <= 1) {
    return { parts: 1, drivenByParagraphs: false };
  }
  if (typeof maxBudgetAllowed === 'number' && maxBudgetAllowed < 2) {
    return { parts: 1, drivenByParagraphs: false };
  }

  const cap =
    typeof maxBudgetAllowed === 'number'
      ? Math.min(REQUEST_EFFICIENCY_CONFIG.MAX_PRESPLIT_PARTS, Math.floor(maxBudgetAllowed))
      : REQUEST_EFFICIENCY_CONFIG.MAX_PRESPLIT_PARTS;
  // Khi tách theo token trên văn bản nhiều đoạn (>= 2 đoạn), không xé giữa đoạn ngay ở bước tiền phân đoạn.
  const safeCap = paraCount >= 2 ? Math.min(cap, paraCount) : cap;
  const parts = Math.max(1, Math.min(desired, safeCap));
  return { parts, drivenByParagraphs: paraParts > tokenParts };
}

export class ChapterRequestBudget implements IChapterRequestBudget {
  public readonly maxRequests: number;
  private usedRequests = 0;
  private exhaustedReason?: string;
  private readonly recoveryByCause: Record<TranslationFailureCause, number> =
    createEmptyRecoveryCauseMap();
  private readonly stageBreakdown: Record<ChapterBudgetStage, number> = {
    raw: 0,
    polish: 0,
    qa: 0,
    repair: 0,
  };
  private readonly rejectedContentHashes = new Set<string>();

  constructor(maxRequests: number = REQUEST_EFFICIENCY_CONFIG.DEFAULT_CHAPTER_REQUEST_BUDGET) {
    const safeMax = Number.isFinite(maxRequests)
      ? Math.max(1, Math.floor(maxRequests))
      : REQUEST_EFFICIENCY_CONFIG.DEFAULT_CHAPTER_REQUEST_BUDGET;
    this.maxRequests = safeMax;
  }

  public canSpend(count: number = 1): boolean {
    const needed = Math.max(1, Math.floor(count));
    return this.usedRequests + needed <= this.maxRequests;
  }

  public isExhausted(): boolean {
    return this.usedRequests >= this.maxRequests;
  }

  public recordProviderAttempt(
    stage: ChapterBudgetStage,
    recoveryCause?: TranslationFailureCause
  ): void {
    this.usedRequests++;
    this.stageBreakdown[stage] = (this.stageBreakdown[stage] || 0) + 1;
    if (recoveryCause) {
      this.recoveryByCause[recoveryCause] = (this.recoveryByCause[recoveryCause] || 0) + 1;
    }
    if (this.usedRequests >= this.maxRequests && !this.exhaustedReason) {
      this.exhaustedReason = `Đạt trần ngân sách request (${this.usedRequests}/${this.maxRequests})`;
    }
  }

  public hasRejectedContent(text: string): boolean {
    if (!text || !text.trim()) return false;
    return this.rejectedContentHashes.has(normalizeContentHash(text));
  }

  public markContentRejected(text: string): void {
    if (!text || !text.trim()) return;
    this.rejectedContentHashes.add(normalizeContentHash(text));
  }

  public getSnapshot(): ChapterRequestBudgetSnapshot {
    const remainingRequests = Math.max(0, this.maxRequests - this.usedRequests);
    return {
      maxRequests: this.maxRequests,
      usedRequests: this.usedRequests,
      remainingRequests,
      isExhausted: this.usedRequests >= this.maxRequests,
      ...(this.exhaustedReason ? { exhaustedReason: this.exhaustedReason } : {}),
      recoveryByCause: { ...this.recoveryByCause },
      rejectedContentCount: this.rejectedContentHashes.size,
      stageBreakdown: { ...this.stageBreakdown },
    };
  }

  public buildProviderHooks(
    stage: ChapterBudgetStage,
    callerRecoveryCause?: TranslationFailureCause
  ) {
    return {
      canAttemptProviderCall: () => this.canSpend(1),
      onProviderAttempt: (info: ProviderAttemptInfo) => {
        const cause = info.internalRetryCause ?? callerRecoveryCause;
        this.recordProviderAttempt(stage, cause);
      },
    };
  }
}

export function createChapterRequestBudget(
  maxRequests: number = REQUEST_EFFICIENCY_CONFIG.DEFAULT_CHAPTER_REQUEST_BUDGET
): ChapterRequestBudget {
  return new ChapterRequestBudget(maxRequests);
}
