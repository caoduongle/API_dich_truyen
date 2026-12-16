// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useProjects } from '../useProjects';
import { Chapter, GlossaryItem, StoryProject } from '../../types';

const mockShowToast = vi.fn();
const mockGetProjectsFromDB = vi.fn();
const mockGetChaptersByProjectFromDB = vi.fn();
const mockIsProjectInExclusiveSection = vi.fn((_projectId?: string) => false);
const mockEnqueueProjectSave = vi.fn();
const mockWaitForQueueIdle = vi.fn().mockResolvedValue(undefined);

vi.mock('../../services/db', () => ({
  getProjectsFromDB: (...args: any[]) => mockGetProjectsFromDB(...args),
  saveProjectToDB: vi.fn().mockResolvedValue(undefined),
  deleteProjectFromDB: vi.fn().mockResolvedValue(undefined),
  saveChapterToDB: vi.fn().mockResolvedValue(undefined),
  deleteChapterFromDB: vi.fn().mockResolvedValue(undefined),
  getChapterFromDB: vi.fn().mockResolvedValue(null),
  getChaptersByProjectFromDB: (...args: any[]) => mockGetChaptersByProjectFromDB(...args),
  saveChaptersToDB: vi.fn().mockResolvedValue(undefined),
  getCrdtStatesByProject: vi.fn().mockResolvedValue([]),
  saveCrdtStates: vi.fn().mockResolvedValue(undefined),
  getCrdtState: vi.fn().mockResolvedValue(null),
  saveCrdtState: vi.fn().mockResolvedValue(undefined),
  isProjectInExclusiveSection: (projectId: string) => mockIsProjectInExclusiveSection(projectId),
}));

vi.mock('../../services/projectStorageQueue', () => ({
  enqueueProjectSave: (...args: any[]) => mockEnqueueProjectSave(...args),
  waitForQueueIdle: (projectId?: string) => mockWaitForQueueIdle(projectId),
  runInProjectExclusiveSection: vi.fn((_id: string, fn: () => any) => fn()),
}));

vi.mock('../../context/NotificationContext', () => ({
  useNotifications: () => ({ showToast: mockShowToast }),
}));

function makeProject(params: {
  id: string;
  chapterCount: number;
  translatedCount: number;
  glossaryCount?: number;
  reviewQueue?: StoryProject['reviewQueue'];
  failedIds?: string[];
}): StoryProject {
  const {
    id,
    chapterCount,
    translatedCount,
    glossaryCount = 10,
    reviewQueue,
    failedIds = [],
  } = params;

  const chapters = Array.from({ length: chapterCount }, (_, i) => ({
    id: `${id}_chap_${i}`,
    title: `Chương ${i + 1}`,
    status: (i < translatedCount ? 'completed' : 'not_started') as 'completed' | 'not_started',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }));

  const glossary: GlossaryItem[] = Array.from({ length: glossaryCount }, (_, i) => ({
    id: `${id}_g_${i}`,
    chinese: `词${i}`,
    pinyin: `từ ${i}`,
    vietnamese: `Nghĩa ${i}`,
    type: 'term',
    note: '',
  }));

  return {
    id,
    title: `Truyện ${id}`,
    author: 'Tác giả',
    genre: 'Tiên Hiệp',
    tone: 'Trang nghiêm',
    description: '',
    glossary,
    pendingGlossary: [],
    chapters,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...(reviewQueue !== undefined ? { reviewQueue } : {}),
    ...(failedIds.length > 0
      ? {
          translationQueueState: {
            queueIds: chapters.map((c) => c.id),
            currentIndex: translatedCount,
            mode: 'resume',
            failedIds,
          },
        }
      : {}),
  };
}

async function flushTimers(ms = 30) {
  await act(async () => {
    await new Promise((res) => setTimeout(res, ms));
  });
}

describe('useProjects switch & background review hydration (Feature 180)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    mockIsProjectInExclusiveSection.mockReturnValue(false);
    mockEnqueueProjectSave.mockResolvedValue(undefined);
    mockGetChaptersByProjectFromDB.mockResolvedValue([]);
  });

  function mountHook(initialProjects: StoryProject[], delayMs = 20) {
    let latest!: ReturnType<typeof useProjects>;
    mockGetProjectsFromDB.mockResolvedValue(initialProjects);

    function Harness() {
      latest = useProjects({ legacyHydrationDelayMs: delayMs });
      return null;
    }

    const container = document.createElement('div');
    const root = createRoot(container);
    act(() => {
      root.render(React.createElement(Harness));
    });

    return {
      get current() {
        return latest;
      },
      unmount: () => {
        act(() => {
          root.unmount();
        });
      },
    };
  }

  it('fast-paths 0%-translated large projects (674 chapters, 4186 glossary) without DB chapter reads and never rescans on revisit', async () => {
    const pSmall = makeProject({ id: 'p_init', chapterCount: 5, translatedCount: 5, reviewQueue: [] });
    const pZero674 = makeProject({ id: 'p_674', chapterCount: 674, translatedCount: 0, glossaryCount: 4186 });

    const harness = mountHook([pSmall, pZero674], 15);
    await flushTimers(30);

    expect(harness.current.isLoading).toBe(false);
    expect(harness.current.activeProjectId).toBe('p_init');
    expect(mockGetChaptersByProjectFromDB).not.toHaveBeenCalled();

    const startMs = performance.now();
    act(() => {
      harness.current.handleSelectProject('p_674');
    });
    const switchSyncMs = performance.now() - startMs;
    expect(switchSyncMs).toBeLessThan(100);
    expect(harness.current.activeProjectId).toBe('p_674');

    await flushTimers(50);

    expect(mockGetChaptersByProjectFromDB).not.toHaveBeenCalled();
    expect(mockEnqueueProjectSave).toHaveBeenCalledTimes(1);
    expect(harness.current.activeProject?.reviewQueue).toEqual([]);

    // Revisit p_init and then back to p_674 -> 0 further saves/reads
    mockEnqueueProjectSave.mockClear();
    act(() => {
      harness.current.handleSelectProject('p_init');
    });
    await flushTimers(40);
    act(() => {
      harness.current.handleSelectProject('p_674');
    });
    await flushTimers(40);

    expect(mockGetChaptersByProjectFromDB).not.toHaveBeenCalled();
    expect(mockEnqueueProjectSave).not.toHaveBeenCalled();

    harness.unmount();
  });

  it('hydrates legacy translated projects asynchronously, preserves severe/local classification, and skips revisit rescan', async () => {
    const pDone = makeProject({ id: 'p_done', chapterCount: 2, translatedCount: 2, reviewQueue: [] });
    const pLegacy = makeProject({
      id: 'p_legacy',
      chapterCount: 3,
      translatedCount: 3,
      glossaryCount: 500,
      failedIds: ['p_legacy_chap_0', 'p_legacy_chap_1'],
    });

    const fullChapters: Chapter[] = [
      {
        id: 'p_legacy_chap_0',
        projectId: 'p_legacy',
        title: 'Chương 1',
        sourceText: '第一段。\n\n第二段。\n\n第三段。\n\n第四段。',
        rawTranslation: 'Đoạn 1.\n\nĐoạn 2 còn 字.\n\nĐoạn 3.\n\nĐoạn 4.',
        polishedTranslation: 'Đoạn 1.\n\nĐoạn 2 còn 字.\n\nĐoạn 3.\n\nĐoạn 4.',
        paragraphs: [],
        translatedLines: [],
        status: 'completed',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'p_legacy_chap_1',
        projectId: 'p_legacy',
        title: 'Chương 2',
        sourceText: '第一段。\n\n第二段。',
        rawTranslation: '',
        polishedTranslation: '',
        paragraphs: [],
        translatedLines: [],
        status: 'completed',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'p_legacy_chap_2',
        projectId: 'p_legacy',
        title: 'Chương 3',
        sourceText: '原文一段。',
        rawTranslation: 'Bản dịch sạch.',
        polishedTranslation: 'Bản dịch sạch.',
        paragraphs: [],
        translatedLines: [],
        status: 'completed',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    mockGetChaptersByProjectFromDB.mockResolvedValue(fullChapters);

    const harness = mountHook([pDone, pLegacy], 15);
    await flushTimers(30);

    act(() => {
      harness.current.handleSelectProject('p_legacy');
    });
    await flushTimers(60);

    expect(mockGetChaptersByProjectFromDB).toHaveBeenCalledTimes(1);
    expect(mockEnqueueProjectSave).toHaveBeenCalledTimes(1);
    expect(harness.current.activeProject?.reviewQueue).toHaveLength(2);
    expect(harness.current.activeProject?.reviewQueue?.find((e) => e.chapterId === 'p_legacy_chap_0')?.severity).toBe('local');
    expect(harness.current.activeProject?.reviewQueue?.find((e) => e.chapterId === 'p_legacy_chap_1')?.severity).toBe('severe');
    expect(harness.current.activeProject?.translationQueueState?.failedIds).toEqual(['p_legacy_chap_1']);

    // Revisit should not scan again
    act(() => {
      harness.current.handleSelectProject('p_done');
    });
    await flushTimers(30);
    act(() => {
      harness.current.handleSelectProject('p_legacy');
    });
    await flushTimers(40);
    expect(mockGetChaptersByProjectFromDB).toHaveBeenCalledTimes(1);

    harness.unmount();
  });

  it('cancels intermediate rapid switches and completes aborted project hydration when revisited', async () => {
    let resolveA!: (chapters: Chapter[]) => void;
    const promiseA = new Promise<Chapter[]>((res) => {
      resolveA = res;
    });

    const p0 = makeProject({ id: 'p0', chapterCount: 1, translatedCount: 1, reviewQueue: [] });
    const pA = makeProject({ id: 'pA', chapterCount: 2, translatedCount: 2 });
    const pB = makeProject({ id: 'pB', chapterCount: 2, translatedCount: 2 });
    const pC = makeProject({ id: 'pC', chapterCount: 2, translatedCount: 0 });
    const pD = makeProject({ id: 'pD', chapterCount: 2, translatedCount: 0 });

    let aCalls = 0;
    mockGetChaptersByProjectFromDB.mockImplementation((pid: string) => {
      if (pid === 'pA') {
        aCalls++;
        if (aCalls === 1) return promiseA;
        return Promise.resolve([
          {
            id: 'pA_chap_0',
            projectId: 'pA',
            title: 'Ch 1',
            sourceText: '原文',
            rawTranslation: '',
            polishedTranslation: '',
            paragraphs: [],
            translatedLines: [],
            status: 'completed',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ]);
      }
      return Promise.resolve([]);
    });

    // Use 40ms delay so rapid switches inside settle window abort B & C before DB access
    const harness = mountHook([p0, pA, pB, pC, pD], 40);
    await flushTimers(20);

    // Switch to pA and wait long enough for pA's in-flight DB fetch to start
    act(() => {
      harness.current.handleSelectProject('pA');
    });
    await flushTimers(55);
    expect(aCalls).toBe(1);

    // Rapidly switch B -> C -> D within settle window
    act(() => {
      harness.current.handleSelectProject('pB');
      harness.current.handleSelectProject('pC');
      harness.current.handleSelectProject('pD');
    });

    // Resolve delayed pA response while user is now on pD
    resolveA([
      {
        id: 'pA_chap_0',
        projectId: 'pA',
        title: 'Ch 1',
        sourceText: '原文',
        rawTranslation: '',
        polishedTranslation: '',
        paragraphs: [],
        translatedLines: [],
        status: 'completed',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    await flushTimers(70);

    // Only pD saved; aborted pA/pB/pC did not overwrite or persist stale hydration
    expect(harness.current.activeProjectId).toBe('pD');
    expect(mockEnqueueProjectSave.mock.calls.map((c) => c[0].id)).toEqual(['pD']);
    expect(harness.current.projects.find((p) => p.id === 'pA')?.reviewQueue).toBeUndefined();

    // Revisiting pA completes pA's hydration cleanly
    act(() => {
      harness.current.handleSelectProject('pA');
    });
    await flushTimers(70);
    expect(aCalls).toBe(2);
    expect(harness.current.projects.find((p) => p.id === 'pA')?.reviewQueue).toHaveLength(1);

    harness.unmount();
  });

  it('preserves concurrent glossary edits during enqueueProjectSave and skips save during exclusive delete', async () => {
    let resolveSave!: () => void;
    mockEnqueueProjectSave.mockImplementationOnce(
      () =>
        new Promise<void>((res) => {
          resolveSave = res;
        })
    );

    const p0 = makeProject({ id: 'p0', chapterCount: 1, translatedCount: 1, reviewQueue: [] });
    const pEdit = makeProject({ id: 'pEdit', chapterCount: 1, translatedCount: 0, glossaryCount: 1 });
    const pDel = makeProject({ id: 'pDel', chapterCount: 1, translatedCount: 0 });

    const harness = mountHook([p0, pEdit, pDel], 10);
    await flushTimers(25);

    act(() => {
      harness.current.handleSelectProject('pEdit');
    });
    await flushTimers(25);
    expect(mockEnqueueProjectSave).toHaveBeenCalledTimes(1);

    // Concurrent edit to glossary while hydration save is in-flight
    act(() => {
      harness.current.handleAddGlossaryItem({
        chinese: '新词',
        pinyin: 'tân từ',
        vietnamese: 'Tân Từ',
        type: 'term',
        note: '',
      });
    });

    await act(async () => {
      resolveSave();
      await Promise.resolve();
    });

    const editedProj = harness.current.projects.find((p) => p.id === 'pEdit');
    expect(editedProj?.reviewQueue).toEqual([]);
    expect(editedProj?.glossary.some((g) => g.chinese === '新词')).toBe(true);

    mockEnqueueProjectSave.mockClear();
    mockWaitForQueueIdle.mockClear();
    mockWaitForQueueIdle.mockResolvedValue(undefined);
    mockIsProjectInExclusiveSection.mockImplementation((id?: string) => id === 'pDel');
    act(() => {
      harness.current.handleSelectProject('pDel');
    });
    await flushTimers(35);
    expect(mockEnqueueProjectSave).not.toHaveBeenCalled();

    // In-flight write settles via waitForQueueIdle before hydration reads latestProj -> preserves edit in DB save too
    const pQueue = makeProject({ id: 'pQueue', chapterCount: 1, translatedCount: 0, glossaryCount: 1 });
    harness.unmount();
    const qHarness = mountHook([p0, pQueue], 10);
    await flushTimers(25);
    mockEnqueueProjectSave.mockClear();
    mockWaitForQueueIdle.mockClear();

    let resolveQueueIdle!: () => void;
    mockWaitForQueueIdle.mockImplementationOnce(
      () =>
        new Promise<void>((res) => {
          resolveQueueIdle = res;
        })
    );

    act(() => {
      qHarness.current.handleSelectProject('pQueue');
    });
    // Advance past 10ms settle timer so hydration reaches await waitForQueueIdle('pQueue')
    await flushTimers(25);
    expect(mockWaitForQueueIdle).toHaveBeenCalledWith('pQueue');
    expect(mockEnqueueProjectSave).not.toHaveBeenCalled();

    // Commit user glossary edit in its own act() while waitForQueueIdle is pending
    act(() => {
      qHarness.current.handleAddGlossaryItem({
        chinese: '先写',
        pinyin: 'tiên tả',
        vietnamese: 'Tiên Tả',
        type: 'term',
        note: '',
      });
    });

    await act(async () => {
      resolveQueueIdle();
      await Promise.resolve();
    });
    await flushTimers(15);

    const savedQueueProj = mockEnqueueProjectSave.mock.calls.find((c) => c[0].id === 'pQueue')?.[0];
    expect(savedQueueProj?.glossary.some((g: GlossaryItem) => g.chinese === '先写')).toBe(true);

    qHarness.unmount();
  });
});
