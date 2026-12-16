// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { ChapterDefectSummaryPanel } from '../auto-translator/ChapterDefectSummaryPanel';
import { ChapterReviewEntry } from '../../types';

const severeEntry: ChapterReviewEntry = {
  chapterId: 'chap-severe',
  chapterTitle: 'Chương 2: Tội Dữ Phạt',
  severity: 'severe',
  status: 'severe_retranslate',
  defectSummary: 'Bản dịch trống hoàn toàn',
  defectCounts: [{ type: 'empty_output', count: 1, label: 'bản dịch rỗng' }],
  affectedParagraphIndices: [],
  unresolvedCriticalCount: 1,
  detectedAt: '2026-12-16T10:00:00.000Z',
  updatedAt: '2026-12-16T10:00:00.000Z',
  contentFingerprint: 'aaaa1111',
  autoRepairAttempts: 0,
};

const localEntry: ChapterReviewEntry = {
  chapterId: 'chap-local',
  chapterTitle: 'Chương 6: Nhập Thành (Hạ)',
  severity: 'local',
  status: 'pending_auto_repair',
  defectSummary: '1 thiếu đoạn, 1 sót chữ Hán',
  defectCounts: [
    { type: 'omission', count: 1, label: 'thiếu đoạn' },
    { type: 'raw_leak', count: 1, label: 'sót chữ Hán' },
  ],
  affectedParagraphIndices: [2, 5],
  firstTargetSnippet: 'Tiêu Viêm bước vào.',
  unresolvedCriticalCount: 2,
  detectedAt: '2026-12-16T10:00:00.000Z',
  updatedAt: '2026-12-16T10:00:00.000Z',
  contentFingerprint: 'bbbb2222',
  autoRepairAttempts: 1,
};

describe('ChapterDefectSummaryPanel (Feature 178 / US3)', () => {
  it('renders two clearly separated action groups for severe vs local defects', () => {
    const html = renderToString(
      <ChapterDefectSummaryPanel
        severeEntries={[severeEntry]}
        localEntries={[localEntry]}
        isProcessing={false}
        onRetrySevere={vi.fn()}
        onAutoReviewAndRepair={vi.fn()}
        onOpenReviewModal={vi.fn()}
        onOpenInTranslator={vi.fn()}
      />
    ).replace(/<!-- -->/g, '');

    expect(html).toContain('Lỗi nghiêm trọng – cần dịch lại (1)');
    expect(html).toContain('Dịch lại các chương nghiêm trọng');
    expect(html).toContain('Cần rà soát / sửa đoạn (1)');
    expect(html).toContain('Tự động rà soát &amp; sửa');
    expect(html).toContain('Đoạn 3, 6');
  });

  it('renders Loading, Empty, and Error states properly', () => {
    const loadingHtml = renderToString(
      <ChapterDefectSummaryPanel
        severeEntries={[]}
        localEntries={[]}
        isLoading={true}
        isProcessing={false}
        onRetrySevere={vi.fn()}
        onOpenReviewModal={vi.fn()}
      />
    );
    expect(loadingHtml).toContain('animate-pulse');

    const emptyHtml = renderToString(
      <ChapterDefectSummaryPanel
        severeEntries={[]}
        localEntries={[]}
        isProcessing={false}
        onRetrySevere={vi.fn()}
        onOpenReviewModal={vi.fn()}
      />
    );
    expect(emptyHtml).toContain('Không có chương nào cần rà soát');

    const errorHtml = renderToString(
      <ChapterDefectSummaryPanel
        severeEntries={[]}
        localEntries={[]}
        error="Không thể đọc dữ liệu chương"
        isProcessing={false}
        onRetrySevere={vi.fn()}
        onRetryLoad={vi.fn()}
        onOpenReviewModal={vi.fn()}
      />
    );
    expect(errorHtml).toContain('Không thể đọc dữ liệu chương');
    expect(errorHtml).toContain('Thử lại');
  });

  it('invokes onOpenInTranslator with paragraphIndex when clicking jump-to-issue button', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const openSpy = vi.fn();

    act(() => {
      createRoot(container).render(
        <ChapterDefectSummaryPanel
          severeEntries={[]}
          localEntries={[localEntry]}
          isProcessing={false}
          onRetrySevere={vi.fn()}
          onAutoReviewAndRepair={vi.fn()}
          onOpenReviewModal={vi.fn()}
          onOpenInTranslator={openSpy}
        />
      );
    });

    const jumpBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Mở tại đoạn lỗi')
    );
    expect(jumpBtn).toBeDefined();

    act(() => {
      jumpBtn?.click();
    });

    expect(openSpy).toHaveBeenCalledWith('chap-local', {
      snippet: 'Tiêu Viêm bước vào.',
      paragraphIndex: 2,
    });

    container.remove();
  });
});
