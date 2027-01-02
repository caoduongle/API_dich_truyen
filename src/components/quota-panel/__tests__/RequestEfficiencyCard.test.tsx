// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RequestEfficiencyCard } from '../RequestEfficiencyCard';
import { createEmptyDailyEfficiencySnapshot } from '../../../services/requestEfficiencyTracker';

describe('Feature 185 (US4): RequestEfficiencyCard UI states', () => {
  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
  });

  function renderCard(props: React.ComponentProps<typeof RequestEfficiencyCard>) {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(React.createElement(RequestEfficiencyCard, props));
    });
    return {
      container,
      unmount: () => {
        act(() => root.unmount());
        container.remove();
      },
    };
  }

  it('renders Loading skeleton state', () => {
    const view = renderCard({ loadingOverride: true });
    expect(view.container.querySelector('[data-testid="efficiency-loading"]')).not.toBeNull();
    view.unmount();
  });

  it('renders Empty state with action button when 0 chapters completed today', () => {
    const view = renderCard({ snapshotOverride: createEmptyDailyEfficiencySnapshot('2027-01-02') });
    expect(view.container.textContent).toContain('Chưa có dữ liệu dịch hôm nay');
    expect(view.container.textContent).toContain('Kiểm tra lại');
    view.unmount();
  });

  it('renders Error state with retry action', () => {
    const onRetry = vi.fn();
    const view = renderCard({
      errorOverride: 'Không thể đọc thống kê hiệu quả request: lỗi JSON',
      onRetryOverride: onRetry,
    });
    expect(view.container.textContent).toContain('Không thể đọc thống kê hiệu quả request');
    const retryBtn = Array.from(view.container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Thử lại')
    );
    expect(retryBtn).toBeDefined();
    act(() => {
      retryBtn?.click();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it('renders populated daily stats, recovery cause badges, and top chapters', () => {
    const view = renderCard({
      snapshotOverride: {
        day: '2027-01-02',
        chaptersCompleted: 5,
        totalRequests: 18,
        avgRequestsPerChapter: 3.6,
        totalRecoveryRequests: 4,
        recoveryByCause: {
          output_truncated: 2,
          content_blocked: 0,
          transient_service: 0,
          malformed_format: 0,
          leftover_han: 2,
          paragraph_mismatch: 0,
          chunk_overwrite: 0,
          empty_unknown: 0,
        },
        budgetExhaustedChapters: 1,
        sinoFallbackChapters: 1,
        topChapters: [
          {
            chapterId: 'c5',
            chapterTitle: 'Chương 5: Huyết Chiến',
            timestamp: Date.now(),
            requestsUsed: 12,
            recoveryRequests: 4,
            recoveryByCause: { output_truncated: 2, leftover_han: 2 },
            budgetExhausted: true,
            usedSinoFallback: true,
            dominantCause: 'output_truncated',
          },
        ],
        updatedAt: Date.now(),
      },
    });
    expect(view.container.textContent).toContain('3.60');
    expect(view.container.textContent).toContain('Cắt ngang (quá dài)');
    expect(view.container.textContent).toContain('Sót chữ Hán');
    expect(view.container.textContent).toContain('Chương 5: Huyết Chiến');
    expect(view.container.textContent).toContain('Chạm trần');
    view.unmount();
  });

  it('allows typing multi-digit budget values without clamping mid-keystroke and clamps on blur', () => {
    const onBudgetChange = vi.fn();
    const view = renderCard({
      snapshotOverride: createEmptyDailyEfficiencySnapshot('2027-01-02'),
      budgetLimitOverride: 12,
      onBudgetChangeOverride: onBudgetChange,
    });

    const input = view.container.querySelector('input[type="number"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.value).toBe('12');

    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    const setVal = (val: string) => {
      act(() => {
        nativeSetter?.call(input, val);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };

    // Partial out-of-range digit "1" stays editable instead of jumping to "4"
    setVal('1');
    expect(input.value).toBe('1');
    expect(onBudgetChange).not.toHaveBeenCalled();

    // Valid in-range value "20" commits immediately
    setVal('20');
    expect(input.value).toBe('20');
    expect(onBudgetChange).toHaveBeenLastCalledWith(20);

    // Out-of-range "2" clamps to MIN (4) on blur
    setVal('2');
    expect(input.value).toBe('2');
    act(() => {
      input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(input.value).toBe('4');
    expect(onBudgetChange).toHaveBeenLastCalledWith(4);

    // Empty input on blur restores prior valid budget without invoking change
    const callsBeforeEmpty = onBudgetChange.mock.calls.length;
    setVal('');
    expect(input.value).toBe('');
    act(() => {
      input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(input.value).toBe('12');
    expect(onBudgetChange).toHaveBeenCalledTimes(callsBeforeEmpty);

    view.unmount();
  });
});
