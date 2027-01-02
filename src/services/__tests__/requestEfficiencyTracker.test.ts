// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  DAILY_REQUEST_EFFICIENCY_STORAGE_KEY,
  RequestEfficiencyTracker,
} from '../requestEfficiencyTracker';

describe('Feature 185 (US4): RequestEfficiencyTracker', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('aggregates daily records, keeps top 10 sorted descending, and sanitizes long titles', () => {
    const tracker = new RequestEfficiencyTracker();
    const now = Date.UTC(2027, 0, 2, 18, 0, 0);

    for (let i = 1; i <= 12; i++) {
      tracker.recordChapterUsage(
        {
          chapterId: `chap_${i}`,
          chapterTitle: `Chương ${i}: ${'Rất dài '.repeat(30)}`,
          timestamp: now + i,
          requestsUsed: i,
          recoveryRequests: i > 4 ? 1 : 0,
          recoveryByCause: i > 4 ? { leftover_han: 1 } : {},
          budgetExhausted: i === 12,
          usedSinoFallback: i === 11,
        },
        now
      );
    }

    const snap = tracker.getDailySnapshot(now);
    expect(snap.chaptersCompleted).toBe(12);
    expect(snap.totalRequests).toBe(78);
    expect(snap.avgRequestsPerChapter).toBe(6.5);
    expect(snap.recoveryByCause.leftover_han).toBe(8);
    expect(snap.budgetExhaustedChapters).toBe(1);
    expect(snap.sinoFallbackChapters).toBe(1);
    expect(snap.topChapters).toHaveLength(10);
    expect(snap.topChapters[0].chapterId).toBe('chap_12');
    expect(snap.topChapters[0].chapterTitle.length).toBeLessThanOrEqual(120);
    expect(tracker.getLastError()).toBeNull();
  });

  it('auto-resets snapshot on next PST day', () => {
    const tracker = new RequestEfficiencyTracker();
    const day1 = Date.UTC(2027, 0, 2, 18, 0, 0);
    const day2 = Date.UTC(2027, 0, 4, 18, 0, 0);

    tracker.recordChapterUsage(
      {
        chapterId: 'c1',
        chapterTitle: 'Chương 1',
        timestamp: day1,
        requestsUsed: 5,
        recoveryRequests: 1,
        recoveryByCause: { output_truncated: 1 },
        budgetExhausted: false,
        usedSinoFallback: false,
      },
      day1
    );

    expect(tracker.getDailySnapshot(day1).chaptersCompleted).toBe(1);
    const day2Snap = tracker.getDailySnapshot(day2);
    expect(day2Snap.chaptersCompleted).toBe(0);
    expect(day2Snap.totalRequests).toBe(0);
    expect(day2Snap.topChapters).toEqual([]);
  });

  it('surfaces real error message when localStorage contains corrupted JSON', () => {
    localStorage.setItem(DAILY_REQUEST_EFFICIENCY_STORAGE_KEY, '{invalid-json');
    const tracker = new RequestEfficiencyTracker();
    const snap = tracker.getDailySnapshot();
    expect(snap.chaptersCompleted).toBe(0);
    expect(tracker.getLastError()).toContain('Không thể đọc thống kê hiệu quả request');
  });
});
