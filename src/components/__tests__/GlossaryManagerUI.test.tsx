// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GlossaryHealthBar } from '../glossary-manager/GlossaryHealthBar';
import { GlossaryBulkActionBar } from '../glossary-manager/GlossaryBulkActionBar';
import { ImportGuidelinesModal } from '../glossary-manager/ImportGuidelinesModal';
import { GlossaryTable } from '../glossary-manager/GlossaryTable';
import { ReviewQueuePanel } from '../glossary-manager/ReviewQueuePanel';
import { GlossaryItem } from '../../types';

const mockShowConfirm = vi.fn();
const mockShowToast = vi.fn();

vi.mock('../NotificationSystem', () => ({
  useNotifications: () => ({
    showConfirm: mockShowConfirm,
    showToast: mockShowToast,
  }),
}));

describe('GlossaryManager UI components (Feature 169)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    mockShowConfirm.mockResolvedValue(true);
  });

  function mount(node: React.ReactElement) {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(node);
    });
    return {
      container,
      rerender: (next: React.ReactElement) => {
        act(() => {
          root.render(next);
        });
      },
      unmount: () => {
        act(() => {
          root.unmount();
        });
        container.remove();
      },
    };
  }

  it('renders GlossaryHealthBar diagnostic pills and toggles filter on click', () => {
    const onSelectFilter = vi.fn();
    const view = mount(
      <GlossaryHealthBar
        healthReport={{
          conflictGroupCount: 2,
          conflictItemIds: ['a', 'b'],
          missingProfileCharIds: ['c'],
          incompleteViIds: ['d'],
          formatIssueIds: ['e', 'f'],
          totalIssueItems: 6,
        }}
        healthFilter="all"
        onSelectFilter={onSelectFilter}
        totalGlossaryCount={10}
      />
    );

    const conflictBtn = view.container.querySelector('#btn-health-filter-conflicts') as HTMLButtonElement;
    const missingBtn = view.container.querySelector('#btn-health-filter-missing-profile') as HTMLButtonElement;
    const incompleteBtn = view.container.querySelector('#btn-health-filter-incomplete') as HTMLButtonElement;
    const formatBtn = view.container.querySelector('#btn-health-filter-format-issues') as HTMLButtonElement;

    expect(conflictBtn.textContent).toContain('(2 nhóm)');
    expect(missingBtn.textContent).toContain('(1)');
    expect(incompleteBtn.textContent).toContain('(1)');
    expect(formatBtn.textContent).toContain('(2)');

    act(() => {
      conflictBtn.click();
      formatBtn.click();
    });
    expect(onSelectFilter).toHaveBeenCalledWith('conflicts');
    expect(onSelectFilter).toHaveBeenCalledWith('format_issues');

    view.unmount();
  });

  it('renders GlossaryBulkActionBar and triggers pin, type, gender, and confirmed delete callbacks', async () => {
    const onBulkPin = vi.fn();
    const onBulkUnpin = vi.fn();
    const onBulkChangeType = vi.fn();
    const onBulkChangeGender = vi.fn();
    const onBulkDelete = vi.fn();

    const view = mount(
      <GlossaryBulkActionBar
        selectedCount={3}
        totalFilteredCount={10}
        selectedCharacterCount={2}
        onSelectAllFiltered={vi.fn()}
        onClearSelection={vi.fn()}
        onBulkPin={onBulkPin}
        onBulkUnpin={onBulkUnpin}
        onBulkChangeType={onBulkChangeType}
        onBulkChangeGender={onBulkChangeGender}
        onBulkDelete={onBulkDelete}
      />
    );

    act(() => {
      (view.container.querySelector('#btn-bulk-pin') as HTMLButtonElement).click();
      (view.container.querySelector('#btn-bulk-apply-type') as HTMLButtonElement).click();
      (view.container.querySelector('#btn-bulk-apply-gender') as HTMLButtonElement).click();
    });

    expect(onBulkPin).toHaveBeenCalledTimes(1);
    expect(onBulkChangeType).toHaveBeenCalledWith('character');
    expect(onBulkChangeGender).toHaveBeenCalledWith('male');

    await act(async () => {
      (view.container.querySelector('#btn-bulk-delete') as HTMLButtonElement).click();
      await Promise.resolve();
    });
    expect(mockShowConfirm).toHaveBeenCalledTimes(1);
    expect(onBulkDelete).toHaveBeenCalledTimes(1);

    view.unmount();
  });

  it('supports row selection checkbox without opening sidebar and renders clear-filters action on empty filtered table', () => {
    const sample: GlossaryItem[] = [
      { id: '1', chinese: '林风', pinyin: 'Lâm Phong', vietnamese: 'Lâm Phong', type: 'character', note: '' },
    ];
    const handleSelectItem = vi.fn();
    const onToggleSelectItem = vi.fn();
    const onClearFilters = vi.fn();

    const view = mount(
      <GlossaryTable
        filteredGlossary={sample}
        selectedItem={null}
        handleSelectItem={handleSelectItem}
        editingId={null}
        startEdit={vi.fn()}
        cancelEdit={vi.fn()}
        saveEdit={vi.fn()}
        onDeleteGlossaryItem={vi.fn()}
        getOriginBadge={() => null}
        getBadgeColor={() => ''}
        getTypeName={() => 'Nhân vật'}
        pageSize={20}
        currentPage={1}
        setCurrentPage={vi.fn()}
        selectedIdSet={new Set()}
        onToggleSelectItem={onToggleSelectItem}
        onToggleSelectPage={vi.fn()}
      />
    );

    const rowCheckbox = view.container.querySelector('input[aria-label="Chọn thuật ngữ 林风"]') as HTMLInputElement;
    act(() => {
      rowCheckbox.click();
    });
    expect(onToggleSelectItem).toHaveBeenCalledWith('1');
    expect(handleSelectItem).not.toHaveBeenCalled();

    view.rerender(
      <GlossaryTable
        filteredGlossary={[]}
        selectedItem={null}
        handleSelectItem={handleSelectItem}
        editingId={null}
        startEdit={vi.fn()}
        cancelEdit={vi.fn()}
        saveEdit={vi.fn()}
        onDeleteGlossaryItem={vi.fn()}
        getOriginBadge={() => null}
        getBadgeColor={() => ''}
        getTypeName={() => 'Nhân vật'}
        pageSize={20}
        currentPage={1}
        setCurrentPage={vi.fn()}
        hasActiveFilter={true}
        onClearFilters={onClearFilters}
      />
    );

    const clearBtn = Array.from(view.container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Xóa bộ lọc')
    ) as HTMLButtonElement;
    expect(clearBtn).toBeDefined();
    act(() => {
      clearBtn.click();
    });
    expect(onClearFilters).toHaveBeenCalledTimes(1);

    view.unmount();
  });

  it('switches between append and replace_all in ImportGuidelinesModal with confirmation and empty-file block', async () => {
    const confirmImport = vi.fn();
    const view = mount(
      <ImportGuidelinesModal
        isImporting={true}
        setIsImporting={vi.fn()}
        mdFileName="dict.md"
        isAnalyzingMd={false}
        mdInputRef={{ current: null }}
        handleMdImportFileChange={vi.fn()}
        handleImportFile={vi.fn()}
        importPreview={{
          fileName: 'dict.md',
          mode: 'direct',
          sourceFormat: 'md',
          cleanItems: [{ chinese: '新词', pinyin: 'Tân Từ', vietnamese: 'Tân Từ', type: 'term', note: '' }],
          conflicts: [],
          allValidItems: [{ chinese: '新词', pinyin: 'Tân Từ', vietnamese: 'Tân Từ', type: 'term', note: '' }],
          skippedRows: 0,
          warnings: [],
        }}
        importError={null}
        confirmImport={confirmImport}
        retryImportWithAi={vi.fn()}
        resetImportPreview={vi.fn()}
        existingGlossaryCount={25}
      />
    );

    act(() => {
      (document.querySelector('#btn-import-mode-replace_all') as HTMLButtonElement).click();
    });

    const warning = document.querySelector('#import-replace-all-warning');
    expect(warning?.textContent).toContain('25');
    expect(warning?.textContent).toContain('1');

    await act(async () => {
      (document.querySelector('#btn-confirm-import-glossary') as HTMLButtonElement).click();
      await Promise.resolve();
    });

    expect(mockShowConfirm).toHaveBeenCalledTimes(1);
    expect(confirmImport).toHaveBeenCalledWith('overwrite', 'replace_all');

    // Verify zero valid items disables confirmation
    view.rerender(
      <ImportGuidelinesModal
        isImporting={true}
        setIsImporting={vi.fn()}
        mdFileName="empty.md"
        isAnalyzingMd={false}
        mdInputRef={{ current: null }}
        handleMdImportFileChange={vi.fn()}
        handleImportFile={vi.fn()}
        importPreview={{
          fileName: 'empty.md',
          mode: 'direct',
          sourceFormat: 'md',
          cleanItems: [],
          conflicts: [],
          allValidItems: [],
          skippedRows: 2,
          warnings: [],
        }}
        importError={null}
        confirmImport={confirmImport}
        retryImportWithAi={vi.fn()}
        resetImportPreview={vi.fn()}
        existingGlossaryCount={25}
      />
    );

    act(() => {
      (document.querySelector('#btn-import-mode-replace_all') as HTMLButtonElement).click();
    });
    expect(document.querySelector('#import-replace-all-warning')?.textContent).toContain(
      'Hệ thống chặn thay thế để bảo vệ từ điển hiện tại.'
    );
    const confirmBtn = document.querySelector('#btn-confirm-import-glossary') as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);

    view.unmount();
  });

  it('switches contextual summary metrics between replace_all (400/400/0) and append, explains discrepancies, guards 0 actionable, and resets state', () => {
    const conflicts400 = Array.from({ length: 400 }, (_, idx) => ({
      conflictKind: 'system_chinese' as const,
      existingId: `old_${idx}`,
      item: {
        id: `c_${idx}`,
        chinese: `词${idx}`,
        pinyin: `tu ${idx}`,
        vietnamese: `Nghĩa ${idx}`,
        type: 'term' as const,
        note: '',
        reason: 'Trùng từ điển',
      },
    }));

    const view = mount(
      <ImportGuidelinesModal
        isImporting={true}
        setIsImporting={vi.fn()}
        mdFileName="tu-dien.json"
        isAnalyzingMd={false}
        mdInputRef={{ current: null }}
        handleMdImportFileChange={vi.fn()}
        handleImportFile={vi.fn()}
        importPreview={{
          fileName: 'tu-dien.json',
          mode: 'direct',
          sourceFormat: 'json',
          cleanItems: [],
          conflicts: conflicts400,
          allValidItems: conflicts400.map((c) => c.item),
          fileDuplicateCount: 0,
          skippedRows: 0,
          warnings: [],
        }}
        importError={null}
        confirmImport={vi.fn()}
        retryImportWithAi={vi.fn()}
        resetImportPreview={vi.fn()}
        existingGlossaryCount={400}
      />
    );

    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Từ mới hợp lệ');
    expect(dialog.textContent).toContain('Trùng chữ Hán');
    expect(dialog.textContent).toContain('Xử lý 400 mục trùng chữ Hán');

    // Switch to 'skip' strategy -> 0 actionable items must disable confirm button with clear notice
    const skipBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Bỏ qua từ trùng')
    ) as HTMLButtonElement;
    act(() => {
      skipBtn.click();
    });
    expect((document.querySelector('#btn-confirm-import-glossary') as HTMLButtonElement).disabled).toBe(true);
    expect(document.querySelector('#import-append-empty-notice')).not.toBeNull();

    // Switch to replace_all -> contextual stats must show 400 / 400 / 0 and high-emphasis danger button
    act(() => {
      (document.querySelector('#btn-import-mode-replace_all') as HTMLButtonElement).click();
    });
    expect(dialog.textContent).toContain('Hợp lệ sẽ thay thế');
    expect(dialog.textContent).toContain('Trùng nội bộ tệp');
    expect(dialog.textContent).not.toContain('Từ mới hợp lệ');
    const confirmReplaceBtn = document.querySelector('#btn-confirm-import-glossary') as HTMLButtonElement;
    expect(confirmReplaceBtn.disabled).toBe(false);
    expect(confirmReplaceBtn.className).toContain('bg-danger');
    expect(confirmReplaceBtn.className).toContain('text-white');
    expect(dialog.innerHTML).not.toContain('bg-amber-950');
    expect(dialog.innerHTML).not.toContain('text-amber-300');

    // Verify fallback calculation when allValidItems and fileDuplicateCount are omitted + discrepancy text
    view.rerender(
      <ImportGuidelinesModal
        isImporting={true}
        setIsImporting={vi.fn()}
        mdFileName="dup.json"
        isAnalyzingMd={false}
        mdInputRef={{ current: null }}
        handleMdImportFileChange={vi.fn()}
        handleImportFile={vi.fn()}
        importPreview={{
          fileName: 'dup.json',
          mode: 'direct',
          sourceFormat: 'json',
          cleanItems: [{ chinese: '新词', pinyin: 'Tân', vietnamese: 'Mới', type: 'term', note: '' }],
          conflicts: [
            {
              conflictKind: 'system_chinese',
              existingId: 'old_1',
              item: { id: 'c1', chinese: '旧词', pinyin: 'Cũ', vietnamese: 'Cũ', type: 'term', note: '', reason: '' },
            },
            {
              conflictKind: 'file_duplicate',
              item: { id: 'c2', chinese: '旧词', pinyin: 'Cũ', vietnamese: 'Cũ', type: 'term', note: '', reason: '' },
            },
          ],
          skippedRows: 2,
          warnings: [],
        }}
        importError={null}
        confirmImport={vi.fn()}
        retryImportWithAi={vi.fn()}
        resetImportPreview={vi.fn()}
        existingGlossaryCount={10}
      />
    );

    // After switching fileName, importMode must reset back to 'append' and strategy to 'review'
    expect(dialog.textContent).toContain('Từ mới hợp lệ');
    expect(dialog.textContent).toContain('Đã bỏ qua 2 dòng thiếu Tiếng Trung hoặc Tiếng Việt.');
    expect(dialog.textContent).toContain('Trong đó có 1 dòng trùng cụm chữ Hán ngay trong tệp nhập.');

    act(() => {
      (document.querySelector('#btn-import-mode-replace_all') as HTMLButtonElement).click();
    });
    expect(dialog.textContent).toContain('Đã tự động gộp 1 dòng trùng cụm chữ Hán ngay trong tệp nhập (giữ lại 2 thuật ngữ duy nhất).');

    // Close and reopen -> must reset back to append mode
    view.rerender(
      <ImportGuidelinesModal
        isImporting={false}
        setIsImporting={vi.fn()}
        mdFileName="dup.json"
        isAnalyzingMd={false}
        mdInputRef={{ current: null }}
        handleMdImportFileChange={vi.fn()}
        handleImportFile={vi.fn()}
        importPreview={null}
        importError={null}
        confirmImport={vi.fn()}
        retryImportWithAi={vi.fn()}
        resetImportPreview={vi.fn()}
        existingGlossaryCount={10}
      />
    );
    view.rerender(
      <ImportGuidelinesModal
        isImporting={true}
        setIsImporting={vi.fn()}
        mdFileName="dup.json"
        isAnalyzingMd={false}
        mdInputRef={{ current: null }}
        handleMdImportFileChange={vi.fn()}
        handleImportFile={vi.fn()}
        importPreview={{
          fileName: 'dup.json',
          mode: 'direct',
          sourceFormat: 'json',
          cleanItems: [{ chinese: '新词', pinyin: 'Tân', vietnamese: 'Mới', type: 'term', note: '' }],
          conflicts: [],
          skippedRows: 0,
          warnings: [],
        }}
        importError={null}
        confirmImport={vi.fn()}
        retryImportWithAi={vi.fn()}
        resetImportPreview={vi.fn()}
        existingGlossaryCount={10}
      />
    );
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Từ mới hợp lệ');
    expect(document.querySelector('#import-replace-all-warning')).toBeNull();

    view.unmount();
  });

  it('renders GlossaryBulkActionBar danger delete button with high-emphasis styling', () => {
    const view = mount(
      <GlossaryBulkActionBar
        selectedCount={1}
        totalFilteredCount={5}
        selectedCharacterCount={0}
        onSelectAllFiltered={vi.fn()}
        onClearSelection={vi.fn()}
        onBulkPin={vi.fn()}
        onBulkUnpin={vi.fn()}
        onBulkChangeType={vi.fn()}
        onBulkChangeGender={vi.fn()}
        onBulkDelete={vi.fn()}
      />
    );
    const bulkDeleteBtn = view.container.querySelector('#btn-bulk-delete') as HTMLButtonElement;
    expect(bulkDeleteBtn.className).toContain('bg-danger');
    expect(bulkDeleteBtn.className).toContain('text-white');
    view.unmount();
  });

  it('ReviewQueuePanel calls handleDiscardAllReviewItems only when discard-all confirmation is accepted', async () => {
    const handleDiscardAllReviewItems = vi.fn();
    const reviewQueue: Array<GlossaryItem & { reason: string }> = [
      {
        id: 'r1',
        chinese: '萧炎',
        pinyin: 'Tiêu Viêm',
        vietnamese: 'Tiêu Viêm',
        type: 'character',
        note: '',
        reason: 'Trùng chữ Trung với từ đã có',
        needsReview: false,
      },
    ];

    const view = mount(
      <ReviewQueuePanel
        reviewQueue={reviewQueue}
        handleAcceptReviewItem={vi.fn()}
        handleDiscardReviewItem={vi.fn()}
        handleDiscardAllReviewItems={handleDiscardAllReviewItems}
        handleUpdateReviewItem={vi.fn()}
      />
    );

    const discardAllBtn = Array.from(view.container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Bỏ qua tất cả')
    ) as HTMLButtonElement;
    expect(discardAllBtn).toBeDefined();

    // Cancel confirmation -> must NOT call handleDiscardAllReviewItems
    mockShowConfirm.mockResolvedValueOnce(false);
    await act(async () => {
      discardAllBtn.click();
      await Promise.resolve();
    });
    expect(mockShowConfirm).toHaveBeenCalledTimes(1);
    expect(handleDiscardAllReviewItems).not.toHaveBeenCalled();

    // Accept confirmation -> calls handleDiscardAllReviewItems once
    mockShowConfirm.mockResolvedValueOnce(true);
    await act(async () => {
      discardAllBtn.click();
      await Promise.resolve();
    });
    expect(mockShowConfirm).toHaveBeenCalledTimes(2);
    expect(handleDiscardAllReviewItems).toHaveBeenCalledTimes(1);

    view.unmount();
  });
});
