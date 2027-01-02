/**
 * Controller Hook: useRequestEfficiency (Feature 185 US4)
 * Quản lý trạng thái thống kê hiệu quả request theo ngày PST và ngân sách request tối đa mỗi chương.
 */

import { useState, useEffect, useCallback } from 'react';
import type { DailyRequestEfficiencySnapshot } from '../types/quota';
import {
  DAILY_REQUEST_EFFICIENCY_STORAGE_KEY,
  requestEfficiencyTracker,
} from '../services/requestEfficiencyTracker';
import {
  CHAPTER_REQUEST_BUDGET_STORAGE_KEY,
  getStoredChapterRequestBudget,
  saveStoredChapterRequestBudget,
} from '../utils/requestBudgetStorage';

export interface UseRequestEfficiencyResult {
  snapshot: DailyRequestEfficiencySnapshot;
  loading: boolean;
  error: string | null;
  budgetLimit: number;
  setBudgetLimit: (value: number) => void;
  refresh: () => void;
  resetToday: () => void;
}

export function useRequestEfficiency(): UseRequestEfficiencyResult {
  const [snapshot, setSnapshot] = useState<DailyRequestEfficiencySnapshot>(() =>
    requestEfficiencyTracker.getDailySnapshot()
  );
  const [error, setError] = useState<string | null>(() => requestEfficiencyTracker.getLastError());
  const [loading, setLoading] = useState<boolean>(false);
  const [budgetLimit, setBudgetLimitState] = useState<number>(() =>
    getStoredChapterRequestBudget()
  );

  const syncFromStorage = useCallback(() => {
    const nextSnap = requestEfficiencyTracker.getDailySnapshot();
    setSnapshot(nextSnap);
    setError(requestEfficiencyTracker.getLastError());
    setBudgetLimitState(getStoredChapterRequestBudget());
  }, []);

  useEffect(() => {
    const unsubscribe = requestEfficiencyTracker.subscribe(syncFromStorage);
    const handleStorage = (event: StorageEvent) => {
      if (
        !event.key ||
        event.key === DAILY_REQUEST_EFFICIENCY_STORAGE_KEY ||
        event.key === CHAPTER_REQUEST_BUDGET_STORAGE_KEY
      ) {
        syncFromStorage();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', handleStorage);
    }
    return () => {
      unsubscribe();
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', handleStorage);
      }
    };
  }, [syncFromStorage]);

  const setBudgetLimit = useCallback((value: number) => {
    const saved = saveStoredChapterRequestBudget(value);
    setBudgetLimitState(saved);
  }, []);

  const refresh = useCallback(() => {
    setLoading(true);
    try {
      syncFromStorage();
    } finally {
      setLoading(false);
    }
  }, [syncFromStorage]);

  const resetToday = useCallback(() => {
    const nextSnap = requestEfficiencyTracker.resetToday();
    setSnapshot(nextSnap);
    setError(requestEfficiencyTracker.getLastError());
  }, []);

  return {
    snapshot,
    loading,
    error,
    budgetLimit,
    setBudgetLimit,
    refresh,
    resetToday,
  };
}
