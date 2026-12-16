// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useGlossaryState } from '../useGlossaryState';
import { GlossaryItem, PendingGlossaryItem, StoryProject } from '../../types';

const mockShowToast = vi.fn();

vi.mock('../../context/NotificationContext', () => ({
  useNotifications: () => ({ showToast: mockShowToast }),
}));

vi.mock('../../utils/download', () => ({
  triggerDownload: vi.fn(),
}));

vi.mock('../../services/directGlossaryEngine', () => ({
  analyzeGuidelinesDirect: vi.fn(),
}));

const mockScanOccurrences = vi.fn();

vi.mock('../useGlossaryContextSearch', () => ({
  useGlossaryContextSearch: () => ({
    fullChapters: [],
    searchContextMatches: [],
    setSearchContextMatches: vi.fn(),
    contextFilterType: 'all',
    setContextFilterType: vi.fn(),
    findLiveContext: vi.fn(),
    scanOccurrences: mockScanOccurrences,
  }),
}));

describe('useGlossaryState Health Filter, Bulk Actions & Metadata Preservation (Feature 169)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  });

  function mountState(initialGlossary: GlossaryItem[]) {
    let latest!: ReturnType<typeof useGlossaryState>;
    const currentProject: StoryProject = {
      id: 'proj_state_test',
      title: 'Test',
      author: 'Author',
      description: '',
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      glossary: initialGlossary,
      pendingGlossary: [],
      chapters: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      ignoredDuplicatePairs: [],
    };
    const onUpdateProject = vi.fn((updated: StoryProject) => {
      currentProject.glossary = updated.glossary;
    });
    const onUpdateGlossaryItem = vi.fn();
    const onDeleteGlossaryItem = vi.fn();

    function Harness({ items }: { items: GlossaryItem[] }) {
      latest = useGlossaryState({
        projectId: 'proj_state_test',
        glossary: items,
        activeProject: currentProject,
        onAddGlossaryItem: vi.fn(),
        onUpdateGlossaryItem,
        onDeleteGlossaryItem,
        onUpdateProject,
      });
      return null;
    }

    const container = document.createElement('div');
    const root = createRoot(container);
    act(() => {
      root.render(React.createElement(Harness, { items: initialGlossary }));
    });

    return {
      get current() {
        return latest;
      },
      rerender: (items: GlossaryItem[]) => {
        act(() => {
          root.render(React.createElement(Harness, { items }));
        });
      },
      onUpdateProject,
      onUpdateGlossaryItem,
      onDeleteGlossaryItem,
      unmount: () => {
        act(() => {
          root.unmount();
        });
      },
    };
  }

  it('filters glossary cleanly by healthFilter and clears filters with clearAllFilters', () => {
    const items: GlossaryItem[] = [
      { id: 'c1', chinese: '林风', pinyin: 'Lâm Phong', vietnamese: 'Lâm Phong', type: 'character', note: '' },
      {
        id: 'c2',
        chinese: '苏雪',
        pinyin: 'Tô Tuyết',
        vietnamese: 'Tô Tuyết',
        type: 'character',
        note: '',
        characterProfile: { gender: 'female' },
      },
      { id: 'inc', chinese: '缺词', pinyin: '', vietnamese: '', type: 'other', note: '' },
    ];

    const harness = mountState(items);
    expect(harness.current.healthReport.missingProfileCharIds).toEqual(['c1']);
    expect(harness.current.healthReport.incompleteViIds).toEqual(['inc']);

    act(() => {
      harness.current.setHealthFilter('missing_profile');
    });
    expect(harness.current.filteredGlossary.map((g) => g.id)).toEqual(['c1']);

    act(() => {
      harness.current.clearAllFilters();
    });
    expect(harness.current.healthFilter).toBe('all');
    expect(harness.current.filteredGlossary).toHaveLength(3);

    harness.unmount();
  });

  it('preserves isPinned, variants, and characterProfile when saving inline edit', () => {
    const item: GlossaryItem = {
      id: 'g_meta',
      chinese: '萧炎',
      pinyin: 'Tiêu Viêm',
      vietnamese: 'Tiêu Viêm',
      type: 'character',
      note: 'Ghi chú cũ',
      isPinned: true,
      variants: ['蕭炎'],
      characterProfile: { gender: 'male', defaultSelfPronoun: 'ta' },
      sourceChapterId: 'chap_1',
      origin: 'manual',
    };

    const harness = mountState([item]);

    act(() => {
      harness.current.saveEdit('g_meta', '萧炎', 'Tiêu Viêm', 'Tiêu Viêm Mới', 'character', 'Ghi chú cũ');
    });

    expect(harness.onUpdateGlossaryItem).toHaveBeenCalledTimes(1);
    const saved = harness.onUpdateGlossaryItem.mock.calls[0][1] as GlossaryItem;
    expect(saved.vietnamese).toBe('Tiêu Viêm Mới');
    expect(saved.isPinned).toBe(true);
    expect(saved.variants).toEqual(['蕭炎']);
    expect(saved.characterProfile).toEqual({ gender: 'male', defaultSelfPronoun: 'ta' });
    expect(saved.sourceChapterId).toBe('chap_1');

    harness.unmount();
  });

  it('supports multi-select, auto-prune, and all 4 bulk actions while preserving existing pronouns/relations', () => {
    const items: GlossaryItem[] = [
      {
        id: 'char_1',
        chinese: '林风',
        pinyin: 'Lâm Phong',
        vietnamese: 'Lâm Phong',
        type: 'character',
        note: '',
        characterProfile: {
          gender: 'unknown',
          defaultSelfPronoun: 'tại hạ',
          relations: [{ targetName: 'Sư phụ', selfPronoun: 'đệ tử', targetPronoun: 'sư tôn' }],
        },
      },
      { id: 'loc_1', chinese: '青城', pinyin: 'Thanh Thành', vietnamese: 'Thanh Thành', type: 'location', note: '' },
      { id: 'term_1', chinese: '灵剑', pinyin: 'Linh Kiếm', vietnamese: 'Linh Kiếm', type: 'term', note: '' },
    ];

    const harness = mountState(items);

    act(() => {
      harness.current.toggleSelectPage([items[0], items[1]]);
    });
    expect(harness.current.selectedIds).toEqual(['char_1', 'loc_1']);

    // Bulk pin
    act(() => {
      harness.current.bulkSetPinnedSelected(true);
    });
    let latestGlossary = harness.onUpdateProject.mock.calls.at(-1)?.[0].glossary as GlossaryItem[];
    expect(latestGlossary.find((i) => i.id === 'char_1')?.isPinned).toBe(true);
    expect(latestGlossary.find((i) => i.id === 'loc_1')?.isPinned).toBe(true);
    expect(latestGlossary.find((i) => i.id === 'term_1')?.isPinned).toBeUndefined();

    // Rerender with updated glossary and test mixed-selection bulk gender assignment
    harness.rerender(latestGlossary);
    act(() => {
      harness.current.bulkSetGenderSelected('male');
    });
    latestGlossary = harness.onUpdateProject.mock.calls.at(-1)?.[0].glossary as GlossaryItem[];
    const updatedChar = latestGlossary.find((i) => i.id === 'char_1');
    expect(updatedChar?.characterProfile?.gender).toBe('male');
    expect(updatedChar?.characterProfile?.defaultSelfPronoun).toBe('tại hạ');
    expect(updatedChar?.characterProfile?.relations).toHaveLength(1);
    // Location entry must NOT receive characterProfile
    expect(latestGlossary.find((i) => i.id === 'loc_1')?.characterProfile).toBeUndefined();

    // Bulk type change
    harness.rerender(latestGlossary);
    act(() => {
      harness.current.bulkSetTypeSelected('term');
    });
    latestGlossary = harness.onUpdateProject.mock.calls.at(-1)?.[0].glossary as GlossaryItem[];
    expect(latestGlossary.find((i) => i.id === 'loc_1')?.type).toBe('term');

    // Select all filtered and bulk delete
    harness.rerender(latestGlossary);
    act(() => {
      harness.current.selectAllFiltered();
    });
    expect(harness.current.selectedIds).toHaveLength(3);

    act(() => {
      harness.current.bulkDeleteSelected();
    });
    latestGlossary = harness.onUpdateProject.mock.calls.at(-1)?.[0].glossary as GlossaryItem[];
    expect(latestGlossary).toEqual([]);
    expect(harness.current.selectedIds).toEqual([]);

    harness.unmount();
  });

  it('auto-prunes selectedIds when an external glossary update removes a selected item', () => {
    const items: GlossaryItem[] = [
      { id: 'a', chinese: '甲', pinyin: 'Giáp', vietnamese: 'Giáp', type: 'other', note: '' },
      { id: 'b', chinese: '乙', pinyin: 'Ất', vietnamese: 'Ất', type: 'other', note: '' },
    ];
    const harness = mountState(items);

    act(() => {
      harness.current.selectAllFiltered();
    });
    expect(harness.current.selectedIds).toEqual(['a', 'b']);

    harness.rerender([items[1]]);
    expect(harness.current.selectedIds).toEqual(['b']);

    harness.unmount();
  });
});

describe('useGlossaryState Pending Review Queue (Feature 176)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  });

  function mountPendingState(opts?: {
    projectId?: string;
    glossary?: GlossaryItem[];
    pendingGlossary?: PendingGlossaryItem[];
    onConfirmPending?: (id: string, override?: Partial<GlossaryItem>) => void;
    onDiscardPending?: (id: string) => void;
    onDiscardPendingItems?: (ids: string[]) => void;
    onAddGlossaryItem?: (item: Omit<GlossaryItem, 'id'>, force?: boolean) => void;
  }) {
    let latest!: ReturnType<typeof useGlossaryState>;
    const initialProps = {
      projectId: opts?.projectId ?? 'proj_a',
      glossary: opts?.glossary ?? [],
      pendingGlossary: opts?.pendingGlossary ?? [],
      onConfirmPending: opts?.onConfirmPending ?? vi.fn(),
      onDiscardPending: opts?.onDiscardPending ?? vi.fn(),
      onDiscardPendingItems: opts?.onDiscardPendingItems,
      onAddGlossaryItem: opts?.onAddGlossaryItem ?? vi.fn(),
    };

    function Harness(props: typeof initialProps) {
      latest = useGlossaryState({
        projectId: props.projectId,
        glossary: props.glossary,
        pendingGlossary: props.pendingGlossary,
        onAddGlossaryItem: props.onAddGlossaryItem,
        onUpdateGlossaryItem: vi.fn(),
        onDeleteGlossaryItem: vi.fn(),
        onConfirmPending: props.onConfirmPending,
        onDiscardPending: props.onDiscardPending,
        onDiscardPendingItems: props.onDiscardPendingItems,
      });
      return null;
    }

    const container = document.createElement('div');
    const root = createRoot(container);
    act(() => {
      root.render(React.createElement(Harness, initialProps));
    });

    return {
      get current() {
        return latest;
      },
      rerender: (next: Partial<typeof initialProps>) => {
        act(() => {
          root.render(React.createElement(Harness, { ...initialProps, ...next }));
        });
      },
      unmount: () => {
        act(() => {
          root.unmount();
        });
      },
    };
  }

  it('loads needsReview false, undefined, and true items, dedupes by id, and formats Vietnamese reasons', () => {
    const pending: PendingGlossaryItem[] = [
      {
        id: 'p1',
        chinese: '萧炎',
        pinyin: 'Tiêu Viêm',
        vietnamese: 'Tiêu Viêm',
        type: 'character',
        note: '',
        reason: 'Duplicate Chinese',
        originalValue: 'Tiêu Viêm (cũ)',
        importedAt: '2026-12-01T00:00:00.000Z',
        needsReview: false,
      },
      {
        id: 'p2',
        chinese: '药老',
        pinyin: 'Dược Lão',
        vietnamese: 'Dược Lão',
        type: 'character',
        note: '',
        reason: 'Duplicate Vietnamese',
        importedAt: '2026-12-01T00:00:00.000Z',
        // needsReview omitted (legacy item)
      },
      {
        id: 'p3',
        chinese: '云岚宗',
        pinyin: 'Vân Lam Tông',
        vietnamese: 'Vân Lam Tông',
        type: 'location',
        note: '',
        reason: 'AI trích xuất nghi ngờ hallucinate',
        importedAt: '2026-12-01T00:00:00.000Z',
        needsReview: true,
        sourceChapterId: 'chap_5',
      },
      // Duplicate id of p1 should be deduped
      {
        id: 'p1',
        chinese: '萧炎-dup',
        pinyin: 'dup',
        vietnamese: 'dup',
        type: 'character',
        note: '',
        reason: 'Duplicate Both',
        importedAt: '2026-12-01T00:00:00.000Z',
        needsReview: false,
      },
    ];

    const harness = mountPendingState({ pendingGlossary: pending });

    expect(harness.current.reviewQueue).toHaveLength(3);
    expect(harness.current.reviewQueue.map((i) => i.id)).toEqual(['p1', 'p2', 'p3']);
    expect(harness.current.reviewQueue[0].needsReview).toBe(false);
    expect(harness.current.reviewQueue[0].reason).toBe('Trùng chữ Trung với từ đã có (đang có: «Tiêu Viêm (cũ)»)');
    expect(harness.current.reviewQueue[1].needsReview).toBe(false);
    expect(harness.current.reviewQueue[1].reason).toBe('Trùng nghĩa Việt với từ đã có');
    expect(harness.current.reviewQueue[2].needsReview).toBe(true);
    expect(harness.current.reviewQueue[2].sourceChapterId).toBe('chap_5');
    expect(harness.current.reviewQueue[2].reason).toBe('AI trích xuất nghi ngờ nhận diện sai');

    harness.unmount();
  });

  it('prunes externally removed pending items, refreshes non-dirty items, and preserves dirty edits', () => {
    const p1: PendingGlossaryItem = {
      id: 'p1',
      chinese: '甲',
      pinyin: 'Giáp',
      vietnamese: 'Giáp',
      type: 'term',
      note: 'gốc 1',
      reason: 'Duplicate Chinese',
      importedAt: '2026-12-01T00:00:00.000Z',
      needsReview: false,
    };
    const p2: PendingGlossaryItem = {
      id: 'p2',
      chinese: '乙',
      pinyin: 'Ất',
      vietnamese: 'Ất',
      type: 'term',
      note: 'gốc 2',
      reason: 'Duplicate Vietnamese',
      importedAt: '2026-12-01T00:00:00.000Z',
      needsReview: false,
    };
    const p3: PendingGlossaryItem = {
      id: 'p3',
      chinese: '丙',
      pinyin: 'Bính',
      vietnamese: 'Bính',
      type: 'term',
      note: 'gốc 3',
      reason: 'Duplicate Both',
      importedAt: '2026-12-01T00:00:00.000Z',
      needsReview: false,
    };

    const harness = mountPendingState({ pendingGlossary: [p1, p2, p3] });
    expect(harness.current.reviewQueue).toHaveLength(3);

    // Edit p1 locally (marks p1 dirty), leave p2 non-dirty
    act(() => {
      harness.current.handleUpdateReviewItem('p1', { vietnamese: 'Giáp Đã Sửa' });
    });

    // External update: p1 & p2 updated in source, p3 removed, p4 added
    const p1Updated = { ...p1, vietnamese: 'Giáp Nguồn Mới' };
    const p2Updated = { ...p2, vietnamese: 'Ất Nguồn Mới' };
    const p4: PendingGlossaryItem = {
      id: 'p4',
      chinese: '丁',
      pinyin: 'Đinh',
      vietnamese: 'Đinh',
      type: 'term',
      note: '',
      reason: 'Duplicate Chinese',
      importedAt: '2026-12-02T00:00:00.000Z',
      needsReview: false,
    };

    harness.rerender({ pendingGlossary: [p1Updated, p2Updated, p4] });

    expect(harness.current.reviewQueue.map((i) => i.id)).toEqual(['p1', 'p2', 'p4']);
    expect(harness.current.reviewQueue.find((i) => i.id === 'p1')?.vietnamese).toBe('Giáp Đã Sửa');
    expect(harness.current.reviewQueue.find((i) => i.id === 'p2')?.vietnamese).toBe('Ất Nguồn Mới');

    harness.unmount();
  });

  it('resets reviewQueue and dirty state when switching projectId', () => {
    const pA: PendingGlossaryItem = {
      id: 'p_same',
      chinese: '甲',
      pinyin: 'Giáp',
      vietnamese: 'Giáp A',
      type: 'term',
      note: '',
      reason: 'Duplicate Chinese',
      importedAt: '2026-12-01T00:00:00.000Z',
      needsReview: false,
    };
    const pB: PendingGlossaryItem = {
      id: 'p_b',
      chinese: '乙',
      pinyin: 'Ất',
      vietnamese: 'Ất B',
      type: 'term',
      note: '',
      reason: 'Duplicate Vietnamese',
      importedAt: '2026-12-01T00:00:00.000Z',
      needsReview: false,
    };

    const harness = mountPendingState({ projectId: 'proj_a', pendingGlossary: [pA] });
    act(() => {
      harness.current.handleUpdateReviewItem('p_same', { vietnamese: 'Giáp Sửa Dở' });
      // Also push a session-only import item into reviewQueue
      harness.current.setReviewQueue((prev) => [
        ...prev,
        { id: 'import_tmp', chinese: '丙', pinyin: 'Bính', vietnamese: 'Bính', type: 'term', note: '', reason: 'Trùng từ' },
      ]);
    });
    expect(harness.current.reviewQueue).toHaveLength(2);

    // Switch to proj_b
    harness.rerender({ projectId: 'proj_b', pendingGlossary: [pB] });
    expect(harness.current.reviewQueue.map((i) => i.id)).toEqual(['p_b']);
    expect(harness.current.reviewQueue[0].vietnamese).toBe('Ất B');

    // Switch back to proj_a: previous dirty edit must be cleared
    harness.rerender({ projectId: 'proj_a', pendingGlossary: [pA] });
    expect(harness.current.reviewQueue).toHaveLength(1);
    expect(harness.current.reviewQueue[0].vietnamese).toBe('Giáp A');

    harness.unmount();
  });

  it('blocks confirming Han-equivalent duplicates (pending and import) until edited to a unique term', () => {
    const onConfirmPending = vi.fn();
    const onAddGlossaryItem = vi.fn();
    const pending: PendingGlossaryItem[] = [
      {
        id: 'p_dup',
        chinese: '蕭炎', // Traditional variant of 萧炎
        pinyin: 'Tiêu Viêm',
        vietnamese: 'Tiêu Viêm',
        type: 'character',
        note: '',
        reason: 'Duplicate Chinese',
        importedAt: '2026-12-01T00:00:00.000Z',
        needsReview: false,
      },
    ];

    const harness = mountPendingState({
      glossary: [
        { id: 'g1', chinese: '萧炎', pinyin: 'Tiêu Viêm', vietnamese: 'Tiêu Viêm', type: 'character', note: '' },
      ],
      pendingGlossary: pending,
      onConfirmPending,
      onAddGlossaryItem,
    });

    // Push a session-only import conflict item that duplicates 萧炎
    act(() => {
      harness.current.setReviewQueue((prev) => [
        ...prev,
        { id: 'imp_dup', chinese: '萧炎', pinyin: 'Tiêu Viêm', vietnamese: 'Tiêu Viêm', type: 'character', note: '', reason: 'Trùng từ' },
      ]);
    });

    // Attempt to accept pending duplicate -> blocked
    act(() => {
      harness.current.handleAcceptReviewItem('p_dup');
    });
    expect(onConfirmPending).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'warning' }));
    expect(harness.current.reviewQueue.map((i) => i.id)).toEqual(['p_dup', 'imp_dup']);

    // Attempt to accept import duplicate -> blocked
    act(() => {
      harness.current.handleAcceptReviewItem('imp_dup');
    });
    expect(onAddGlossaryItem).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledTimes(2);
    expect(harness.current.reviewQueue.map((i) => i.id)).toEqual(['p_dup', 'imp_dup']);

    // Edit Chinese to a non-duplicate term and accept -> succeeds
    act(() => {
      harness.current.handleUpdateReviewItem('p_dup', { chinese: '萧战', vietnamese: 'Tiêu Chiến' });
    });
    act(() => {
      harness.current.handleAcceptReviewItem('p_dup');
    });
    expect(onConfirmPending).toHaveBeenCalledWith(
      'p_dup',
      expect.objectContaining({ chinese: '萧战', vietnamese: 'Tiêu Chiến' })
    );
    expect(harness.current.reviewQueue.map((i) => i.id)).toEqual(['imp_dup']);

    harness.unmount();
  });

  it('handleDiscardAllReviewItems discards intersection of reviewQueue and pendingGlossary via bulk handler and supports fallback', () => {
    const onDiscardPendingItems = vi.fn();
    const pending: PendingGlossaryItem[] = [
      {
        id: 'p1',
        chinese: '甲',
        pinyin: 'Giáp',
        vietnamese: 'Giáp',
        type: 'term',
        note: '',
        reason: 'Duplicate Chinese',
        importedAt: '2026-12-01T00:00:00.000Z',
        needsReview: false,
      },
      {
        id: 'p2',
        chinese: '乙',
        pinyin: 'Ất',
        vietnamese: 'Ất',
        type: 'term',
        note: '',
        reason: 'Duplicate Vietnamese',
        importedAt: '2026-12-01T00:00:00.000Z',
        needsReview: false,
      },
    ];

    const harness = mountPendingState({
      pendingGlossary: pending,
      onDiscardPendingItems,
    });

    // Add an import-only item that should NOT be passed to onDiscardPendingItems
    act(() => {
      harness.current.setReviewQueue((prev) => [
        ...prev,
        { id: 'import_only', chinese: '丙', pinyin: 'Bính', vietnamese: 'Bính', type: 'term', note: '', reason: 'Trùng' },
      ]);
    });

    act(() => {
      harness.current.handleDiscardAllReviewItems();
    });

    expect(onDiscardPendingItems).toHaveBeenCalledTimes(1);
    expect(onDiscardPendingItems).toHaveBeenCalledWith(['p1', 'p2']);
    expect(harness.current.reviewQueue).toEqual([]);
    harness.unmount();

    // Fallback when onDiscardPendingItems is omitted
    const onDiscardPending = vi.fn();
    const fallbackHarness = mountPendingState({
      pendingGlossary: pending,
      onDiscardPending,
    });
    act(() => {
      fallbackHarness.current.handleDiscardAllReviewItems();
    });
    expect(onDiscardPending).toHaveBeenCalledTimes(2);
    expect(onDiscardPending).toHaveBeenNthCalledWith(1, 'p1');
    expect(onDiscardPending).toHaveBeenNthCalledWith(2, 'p2');
    expect(fallbackHarness.current.reviewQueue).toEqual([]);
    fallbackHarness.unmount();
  });

  it('under React.StrictMode prunes externally removed pending items and clears stale dirty flag when id reappears', () => {
    let latest!: ReturnType<typeof useGlossaryState>;
    const p1: PendingGlossaryItem = {
      id: 'p_strict',
      chinese: '甲',
      pinyin: 'Giáp',
      vietnamese: 'Giáp Gốc',
      type: 'term',
      note: '',
      reason: 'Duplicate Chinese',
      importedAt: '2026-12-01T00:00:00.000Z',
      needsReview: false,
    };

    function StrictHarness({ pending }: { pending: PendingGlossaryItem[] }) {
      latest = useGlossaryState({
        projectId: 'proj_strict',
        glossary: [],
        pendingGlossary: pending,
        onAddGlossaryItem: vi.fn(),
        onUpdateGlossaryItem: vi.fn(),
        onDeleteGlossaryItem: vi.fn(),
      });
      return null;
    }

    const container = document.createElement('div');
    const root = createRoot(container);
    act(() => {
      root.render(
        React.createElement(
          React.StrictMode,
          null,
          React.createElement(StrictHarness, { pending: [p1] })
        )
      );
    });
    expect(latest.reviewQueue.map((i) => i.id)).toEqual(['p_strict']);

    // Mark dirty locally
    act(() => {
      latest.handleUpdateReviewItem('p_strict', { vietnamese: 'Giáp Sửa Tạm' });
    });
    expect(latest.reviewQueue[0].vietnamese).toBe('Giáp Sửa Tạm');

    // External removal under StrictMode must remove p_strict cleanly
    act(() => {
      root.render(
        React.createElement(
          React.StrictMode,
          null,
          React.createElement(StrictHarness, { pending: [] })
        )
      );
    });
    expect(latest.reviewQueue).toEqual([]);

    // Re-adding same id later must show fresh value, not stale dirty edit
    act(() => {
      root.render(
        React.createElement(
          React.StrictMode,
          null,
          React.createElement(StrictHarness, { pending: [{ ...p1, vietnamese: 'Giáp Mới' }] })
        )
      );
    });
    expect(latest.reviewQueue).toHaveLength(1);
    expect(latest.reviewQueue[0].vietnamese).toBe('Giáp Mới');

    act(() => {
      root.unmount();
    });
  });

  it('handles legacy pending items with missing pinyin/note or empty chinese without crashing on accept', () => {
    const onConfirmPending = vi.fn();
    const legacyItem = {
      id: 'p_legacy',
      chinese: '',
      pinyin: undefined as unknown as string,
      vietnamese: 'Nghĩa cũ',
      type: 'term' as const,
      note: undefined as unknown as string,
      reason: 'Duplicate Chinese' as const,
      importedAt: '2026-12-01T00:00:00.000Z',
    };

    const harness = mountPendingState({
      pendingGlossary: [legacyItem],
      onConfirmPending,
    });

    expect(harness.current.reviewQueue).toHaveLength(1);
    expect(harness.current.reviewQueue[0].pinyin).toBe('');
    expect(harness.current.reviewQueue[0].note).toBe('');

    // Empty chinese -> blocked gracefully with warning toast
    act(() => {
      harness.current.handleAcceptReviewItem('p_legacy');
    });
    expect(onConfirmPending).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'warning' }));

    // Edit chinese to valid term -> confirms without throwing on undefined pinyin/note
    act(() => {
      harness.current.handleUpdateReviewItem('p_legacy', { chinese: '新词' });
    });
    act(() => {
      harness.current.handleAcceptReviewItem('p_legacy');
    });
    expect(onConfirmPending).toHaveBeenCalledWith(
      'p_legacy',
      expect.objectContaining({
        chinese: '新词',
        pinyin: 'Nghĩa cũ',
        vietnamese: 'Nghĩa cũ',
        note: '',
      })
    );

    harness.unmount();
  });

  it('Feature 180: skips computeGlossaryHealth/filteredGlossary when isActive=false and resets transient UI state on projectId change', () => {
    let latest!: ReturnType<typeof useGlossaryState>;
    const items: GlossaryItem[] = [
      { id: 'c1', chinese: '林风', pinyin: 'Lâm Phong', vietnamese: 'Lâm Phong', type: 'character', note: '' },
      { id: 'inc', chinese: '缺词', pinyin: '', vietnamese: '', type: 'other', note: '' },
    ];

    function Harness({ projectId, isActive, glossary }: { projectId: string; isActive: boolean; glossary: GlossaryItem[] }) {
      latest = useGlossaryState({
        projectId,
        isActive,
        glossary,
        onAddGlossaryItem: vi.fn(),
        onUpdateGlossaryItem: vi.fn(),
        onDeleteGlossaryItem: vi.fn(),
        activeProject: {
          id: projectId,
          title: projectId,
          author: 'Author',
          description: '',
          genre: 'Tiên Hiệp',
          tone: 'Trang nghiêm',
          glossary,
          pendingGlossary: [],
          chapters: [],
          createdAt: '2026-01-01T00:00:00.000Z',
          ignoredDuplicatePairs: [],
        },
        onUpdateProject: vi.fn(),
      });
      return null;
    }

    const container = document.createElement('div');
    const root = createRoot(container);

    // Mounted with isActive = false: returns empty healthReport & filteredGlossary
    act(() => {
      root.render(React.createElement(Harness, { projectId: 'proj_a', isActive: false, glossary: items }));
    });
    expect(latest.healthReport.totalIssueItems).toBe(0);
    expect(latest.filteredGlossary).toEqual([]);

    // Activate tab -> full healthReport & filteredGlossary computed
    act(() => {
      root.render(React.createElement(Harness, { projectId: 'proj_a', isActive: true, glossary: items }));
    });
    expect(latest.healthReport.totalIssueItems).toBe(2);
    expect(latest.filteredGlossary).toHaveLength(2);

    // Mutate transient UI state + duplicate groups, verify hidden tab does NOT run scanOccurrences
    act(() => {
      latest.handleSelectItem(items[0]);
      latest.toggleSelectItem('c1');
      latest.setHealthFilter('incomplete');
      latest.startEdit(items[0]);
      latest.setDuplicateGroups([
        { groupId: 'dup_1', reason: 'Trùng', items: [items[0], items[1]] },
      ]);
      latest.setMergeHanGroups([
        { groupId: 'merge_1', canonical: '林风', items: [items[0], items[1]] },
      ]);
    });
    expect(latest.selectedItem?.id).toBe('c1');
    expect(latest.selectedIds).toEqual(['c1']);
    expect(latest.healthFilter).toBe('incomplete');
    expect(latest.editingId).toBe('c1');
    expect(latest.duplicateGroups).toHaveLength(1);
    expect(latest.mergeHanGroups).toHaveLength(1);

    mockScanOccurrences.mockClear();
    const updatedItems: GlossaryItem[] = [{ ...items[0], vietnamese: 'Lâm Phong Mới' }, items[1]];
    act(() => {
      root.render(React.createElement(Harness, { projectId: 'proj_a', isActive: false, glossary: updatedItems }));
    });
    expect(mockScanOccurrences).not.toHaveBeenCalled();

    // Switching projectId clears all transient & panel group state
    act(() => {
      root.render(React.createElement(Harness, { projectId: 'proj_b', isActive: true, glossary: [items[0]] }));
    });
    expect(latest.selectedItem).toBeNull();
    expect(latest.editingId).toBeNull();
    expect(latest.selectedIds).toEqual([]);
    expect(latest.healthFilter).toBe('all');
    expect(latest.duplicateGroups).toEqual([]);
    expect(latest.mergeHanGroups).toEqual([]);

    act(() => {
      root.unmount();
    });
  });
});
