/**
 * Daily Request Efficiency Tracker (localStorage, PST Day Reset) (Feature 185 US4)
 * Ghi nhận số chương hoàn tất, tổng request, request phục hồi theo nguyên nhân và top 10 chương tốn nhiều nhất.
 * Bảo mật: Không lưu API key, prompt hay nội dung truyện; chỉ lưu metadata đã làm sạch.
 */

import type {
  ChapterRequestUsageRecord,
  DailyRequestEfficiencySnapshot,
  RecoveryFailureCause,
} from '../types/quota';
import { getDayInLosAngeles } from './localQuotaTracker';

export const DAILY_REQUEST_EFFICIENCY_STORAGE_KEY = 'gemini_daily_request_efficiency_v1';
const MAX_TOP_CHAPTERS = 10;
const MAX_CHAPTER_TITLE_LENGTH = 120;

const VALID_CAUSES: RecoveryFailureCause[] = [
  'output_truncated',
  'content_blocked',
  'transient_service',
  'malformed_format',
  'leftover_han',
  'paragraph_mismatch',
  'chunk_overwrite',
  'empty_unknown',
];

function createEmptyRecoveryMap(): Record<RecoveryFailureCause, number> {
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

export function createEmptyDailyEfficiencySnapshot(
  day: string = getDayInLosAngeles(),
  now: number = Date.now()
): DailyRequestEfficiencySnapshot {
  return {
    day,
    chaptersCompleted: 0,
    totalRequests: 0,
    avgRequestsPerChapter: 0,
    totalRecoveryRequests: 0,
    recoveryByCause: createEmptyRecoveryMap(),
    budgetExhaustedChapters: 0,
    sinoFallbackChapters: 0,
    topChapters: [],
    updatedAt: now,
  };
}

function toSafeNonNegInt(val: unknown): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

function sanitizeRecord(raw: ChapterRequestUsageRecord): ChapterRequestUsageRecord {
  const cleanTitle = String(raw.chapterTitle || raw.chapterId || 'Chương chưa rõ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_CHAPTER_TITLE_LENGTH);
  const recoveryByCause: Partial<Record<RecoveryFailureCause, number>> = {};
  let computedRecovery = 0;
  let dominantCause: RecoveryFailureCause | undefined;
  let dominantCount = 0;

  if (raw.recoveryByCause && typeof raw.recoveryByCause === 'object') {
    for (const cause of VALID_CAUSES) {
      const cnt = toSafeNonNegInt(raw.recoveryByCause[cause]);
      if (cnt > 0) {
        recoveryByCause[cause] = cnt;
        computedRecovery += cnt;
        if (cnt > dominantCount) {
          dominantCount = cnt;
          dominantCause = cause;
        }
      }
    }
  }

  return {
    chapterId: String(raw.chapterId || 'unknown').slice(0, 120),
    chapterTitle: cleanTitle,
    timestamp: toSafeNonNegInt(raw.timestamp) || Date.now(),
    requestsUsed: toSafeNonNegInt(raw.requestsUsed),
    recoveryRequests: Math.max(toSafeNonNegInt(raw.recoveryRequests), computedRecovery),
    recoveryByCause,
    budgetExhausted: Boolean(raw.budgetExhausted),
    usedSinoFallback: Boolean(raw.usedSinoFallback),
    ...(raw.dominantCause && VALID_CAUSES.includes(raw.dominantCause)
      ? { dominantCause: raw.dominantCause }
      : dominantCause
      ? { dominantCause }
      : {}),
  };
}

function sanitizeSnapshot(raw: unknown, currentDay: string, now: number): DailyRequestEfficiencySnapshot {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Dữ liệu thống kê hiệu quả request bị hỏng hoặc sai định dạng.');
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.day !== 'string' || obj.day !== currentDay) {
    return createEmptyDailyEfficiencySnapshot(currentDay, now);
  }
  const recoveryByCause = createEmptyRecoveryMap();
  if (obj.recoveryByCause && typeof obj.recoveryByCause === 'object') {
    const srcMap = obj.recoveryByCause as Record<string, unknown>;
    for (const cause of VALID_CAUSES) {
      recoveryByCause[cause] = toSafeNonNegInt(srcMap[cause]);
    }
  }
  const chaptersCompleted = toSafeNonNegInt(obj.chaptersCompleted);
  const totalRequests = toSafeNonNegInt(obj.totalRequests);
  const topChapters = Array.isArray(obj.topChapters)
    ? obj.topChapters
        .filter((item): item is ChapterRequestUsageRecord => Boolean(item && typeof item === 'object'))
        .map(sanitizeRecord)
        .sort((a, b) => b.requestsUsed - a.requestsUsed || b.timestamp - a.timestamp)
        .slice(0, MAX_TOP_CHAPTERS)
    : [];

  return {
    day: currentDay,
    chaptersCompleted,
    totalRequests,
    avgRequestsPerChapter:
      chaptersCompleted > 0 ? Math.round((totalRequests / chaptersCompleted) * 100) / 100 : 0,
    totalRecoveryRequests: toSafeNonNegInt(obj.totalRecoveryRequests),
    recoveryByCause,
    budgetExhaustedChapters: toSafeNonNegInt(obj.budgetExhaustedChapters),
    sinoFallbackChapters: toSafeNonNegInt(obj.sinoFallbackChapters),
    topChapters,
    updatedAt: toSafeNonNegInt(obj.updatedAt) || now,
  };
}

export class RequestEfficiencyTracker {
  private listeners = new Set<() => void>();
  private lastError: string | null = null;

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // Bỏ qua lỗi listener đơn lẻ
      }
    }
  }

  public getLastError(): string | null {
    return this.lastError;
  }

  public getDailySnapshot(now: number = Date.now()): DailyRequestEfficiencySnapshot {
    const currentDay = getDayInLosAngeles(now);
    if (typeof localStorage === 'undefined') {
      this.lastError = null;
      return createEmptyDailyEfficiencySnapshot(currentDay, now);
    }
    try {
      const rawStr = localStorage.getItem(DAILY_REQUEST_EFFICIENCY_STORAGE_KEY);
      if (!rawStr) {
        this.lastError = null;
        return createEmptyDailyEfficiencySnapshot(currentDay, now);
      }
      const parsed = JSON.parse(rawStr);
      const snapshot = sanitizeSnapshot(parsed, currentDay, now);
      this.lastError = null;
      return snapshot;
    } catch (err) {
      this.lastError =
        err instanceof Error
          ? `Không thể đọc thống kê hiệu quả request: ${err.message}`
          : 'Không thể đọc thống kê hiệu quả request từ bộ nhớ trình duyệt.';
      return createEmptyDailyEfficiencySnapshot(currentDay, now);
    }
  }

  private persistSnapshot(snapshot: DailyRequestEfficiencySnapshot): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(DAILY_REQUEST_EFFICIENCY_STORAGE_KEY, JSON.stringify(snapshot));
      this.lastError = null;
    } catch (err) {
      this.lastError =
        err instanceof Error
          ? `Không thể lưu thống kê hiệu quả request: ${err.message}`
          : 'Không thể lưu thống kê hiệu quả request vào bộ nhớ trình duyệt.';
    }
  }

  public recordChapterUsage(
    record: ChapterRequestUsageRecord,
    now: number = Date.now()
  ): DailyRequestEfficiencySnapshot {
    const currentDay = getDayInLosAngeles(now);
    const prev = this.getDailySnapshot(now);
    const base = prev.day === currentDay ? prev : createEmptyDailyEfficiencySnapshot(currentDay, now);
    const cleanRecord = sanitizeRecord({ ...record, timestamp: record.timestamp || now });

    const nextRecoveryMap = { ...base.recoveryByCause };
    for (const cause of VALID_CAUSES) {
      const add = cleanRecord.recoveryByCause[cause] || 0;
      if (add > 0) {
        nextRecoveryMap[cause] = (nextRecoveryMap[cause] || 0) + add;
      }
    }

    const chaptersCompleted = base.chaptersCompleted + 1;
    const totalRequests = base.totalRequests + cleanRecord.requestsUsed;
    const totalRecoveryRequests = base.totalRecoveryRequests + cleanRecord.recoveryRequests;
    const nextTopChapters = [
      cleanRecord,
      ...base.topChapters.filter((item) => item.chapterId !== cleanRecord.chapterId),
    ]
      .sort((a, b) => b.requestsUsed - a.requestsUsed || b.timestamp - a.timestamp)
      .slice(0, MAX_TOP_CHAPTERS);

    const next: DailyRequestEfficiencySnapshot = {
      day: currentDay,
      chaptersCompleted,
      totalRequests,
      avgRequestsPerChapter:
        chaptersCompleted > 0 ? Math.round((totalRequests / chaptersCompleted) * 100) / 100 : 0,
      totalRecoveryRequests,
      recoveryByCause: nextRecoveryMap,
      budgetExhaustedChapters:
        base.budgetExhaustedChapters + (cleanRecord.budgetExhausted ? 1 : 0),
      sinoFallbackChapters:
        base.sinoFallbackChapters + (cleanRecord.usedSinoFallback ? 1 : 0),
      topChapters: nextTopChapters,
      updatedAt: now,
    };

    this.persistSnapshot(next);
    this.emit();
    return next;
  }

  public resetToday(now: number = Date.now()): DailyRequestEfficiencySnapshot {
    const fresh = createEmptyDailyEfficiencySnapshot(getDayInLosAngeles(now), now);
    this.persistSnapshot(fresh);
    this.emit();
    return fresh;
  }
}

export const requestEfficiencyTracker = new RequestEfficiencyTracker();
