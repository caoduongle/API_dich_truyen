/**
 * Per-Chapter Request Budget Storage (localStorage)
 * Lưu trữ ngưỡng ngân sách request tối đa cho mỗi chương (4..40, mặc định 12).
 */

import { REQUEST_EFFICIENCY_CONFIG } from '../config/constants';

export const CHAPTER_REQUEST_BUDGET_STORAGE_KEY = 'chapter_request_budget_v1';

export function clampChapterRequestBudget(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) {
    return REQUEST_EFFICIENCY_CONFIG.DEFAULT_CHAPTER_REQUEST_BUDGET;
  }
  const rounded = Math.floor(num);
  return Math.min(
    REQUEST_EFFICIENCY_CONFIG.MAX_CHAPTER_REQUEST_BUDGET,
    Math.max(REQUEST_EFFICIENCY_CONFIG.MIN_CHAPTER_REQUEST_BUDGET, rounded)
  );
}

export function getStoredChapterRequestBudget(): number {
  if (typeof localStorage === 'undefined') {
    return REQUEST_EFFICIENCY_CONFIG.DEFAULT_CHAPTER_REQUEST_BUDGET;
  }
  try {
    const raw = localStorage.getItem(CHAPTER_REQUEST_BUDGET_STORAGE_KEY);
    if (!raw) {
      return REQUEST_EFFICIENCY_CONFIG.DEFAULT_CHAPTER_REQUEST_BUDGET;
    }
    const parsed = JSON.parse(raw);
    const candidate =
      typeof parsed === 'number'
        ? parsed
        : parsed && typeof parsed === 'object'
        ? (parsed as { maxRequestsPerChapter?: unknown }).maxRequestsPerChapter
        : undefined;
    return clampChapterRequestBudget(candidate);
  } catch {
    return REQUEST_EFFICIENCY_CONFIG.DEFAULT_CHAPTER_REQUEST_BUDGET;
  }
}

export function saveStoredChapterRequestBudget(value: number): number {
  const clamped = clampChapterRequestBudget(value);
  if (typeof localStorage === 'undefined') {
    return clamped;
  }
  try {
    localStorage.setItem(
      CHAPTER_REQUEST_BUDGET_STORAGE_KEY,
      JSON.stringify({ maxRequestsPerChapter: clamped })
    );
  } catch {
    // Bỏ qua lỗi ghi storage trong chế độ riêng tư/hết dung lượng
  }
  return clamped;
}
