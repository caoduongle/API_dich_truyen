// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useWorkspaceState } from '../useWorkspaceState';
import { Chapter, StoryProject } from '../../types';
import * as directEngine from '../../services/directTranslationEngine';

const mockShowToast = vi.fn();
const mockShowConfirm = vi.fn();

vi.mock('../../context/NotificationContext', () => ({
  useNotifications: () => ({
    showToast: mockShowToast,
    showConfirm: mockShowConfirm,
  }),
}));

vi.mock('../../utils/aiProviderStorage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/aiProviderStorage')>();
  return {
    ...actual,
    hasActiveAICredentials: () => true,
  };
});

vi.mock('../../services/db', () => ({
  getChapterFromDB: vi.fn().mockResolvedValue(null),
  saveChapterToDB: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../services/googleAuthService', () => ({
  googleAuthService: {
    getUser: () => null,
  },
}));

const mockCrdt = {
  updateRawTranslation: vi.fn(),
  updatePolishedTranslation: vi.fn(),
  updateMetadata: vi.fn(),
  status: 'offline' as const,
  collaborators: [],
};

vi.mock('../useChapterCRDT', () => ({
  useChapterCRDT: () => mockCrdt,
}));

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('Feature 184: useWorkspaceState stale request cancellation guard', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
  });

  const makeChapter = (id: string, title: string, sourceText: string, rawTranslation = ''): Chapter => ({
    id,
    title,
    sourceText,
    rawTranslation,
    polishedTranslation: '',
    paragraphs: [sourceText],
    translatedLines: rawTranslation ? [rawTranslation] : [],
    status: rawTranslation ? 'in_progress' : 'not_started',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  });

  async function mountWorkspace(initialChapter: Chapter) {
    const project: StoryProject = {
      id: 'proj_stale_guard',
      title: 'Test Stale Guard',
      author: 'Tester',
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      description: '',
      glossary: [],
      pendingGlossary: [],
      chapters: [
        {
          id: 'chap_1',
          title: 'Chương 1',
          status: 'not_started',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'chap_2',
          title: 'Chương 2',
          status: 'not_started',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    let latest!: ReturnType<typeof useWorkspaceState>;
    const onUpdateProject = vi.fn();
    const onClearLoadedChapter = vi.fn();
    const apiKeys = ['key-1'];
    const container = document.createElement('div');
    const root = createRoot(container);

    function Harness({ loadedChapter }: { loadedChapter: Chapter | null }) {
      latest = useWorkspaceState({
        activeProject: project,
        onUpdateProject,
        apiKeys,
        selectedModel: 'gemini-2.5-flash',
        loadedChapter,
        onClearLoadedChapter,
        warningParagraphMismatch: false,
        enableAiQaCritique: false,
        enableSegmentTranslation: false,
      });
      return null;
    }

    await act(async () => {
      root.render(React.createElement(Harness, { loadedChapter: initialChapter }));
      await Promise.resolve();
    });

    return {
      get current() {
        return latest;
      },
      switchChapter: async (nextChapter: Chapter) => {
        await act(async () => {
          root.render(React.createElement(Harness, { loadedChapter: nextChapter }));
          await Promise.resolve();
        });
      },
      unmount: () => {
        act(() => {
          root.unmount();
        });
      },
    };
  }

  it('aborts chapter 1 raw translation on chapter switch and ignores late-resolving result', async () => {
    const chap1 = makeChapter('chap_1', 'Chương 1', '第一章 风起云涌，少年站在山巅。');
    const chap2 = makeChapter('chap_2', 'Chương 2', '第二章 夜幕降临，众人走入古城。', 'Bản dịch sạch của chương 2.');

    const d1 = createDeferred<any>();
    let observedSignal: AbortSignal | undefined;
    vi.spyOn(directEngine, 'translateRawDirect').mockImplementation(async (opts) => {
      observedSignal = opts.signal;
      return d1.promise;
    });

    const hook = await mountWorkspace(chap1);

    await act(async () => {
      void hook.current.handleTranslateRaw();
      await Promise.resolve();
    });
    expect(observedSignal?.aborted).toBe(false);
    expect(hook.current.isTranslating).toBe(true);

    // Switch to chapter 2 while chapter 1 is still in-flight
    await hook.switchChapter(chap2);
    expect(observedSignal?.aborted).toBe(true);
    expect(hook.current.isTranslating).toBe(false);
    expect(hook.current.rawTranslation).toBe('Bản dịch sạch của chương 2.');

    // Late resolution from chapter 1 MUST NOT overwrite chapter 2
    await act(async () => {
      d1.resolve({
        rawTranslation: 'NỘI DUNG TRỄ CỦA CHƯƠNG 1 GHI ĐÈ!',
        discoveredEntities: [],
        successKeyIndex: 0,
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(hook.current.rawTranslation).toBe('Bản dịch sạch của chương 2.');
    expect(hook.current.errorMessage).toBeNull();
    hook.unmount();
  });

  it('does not let stale request finally/catch clear loading state of a newer raw translation request', async () => {
    const chap1 = makeChapter('chap_1', 'Chương 1', '第一章 风起云涌，少年站在山巅。');
    const d1 = createDeferred<any>();
    const d2 = createDeferred<any>();
    const signals: Array<AbortSignal | undefined> = [];

    vi.spyOn(directEngine, 'translateRawDirect')
      .mockImplementationOnce(async (opts) => {
        signals.push(opts.signal);
        return d1.promise;
      })
      .mockImplementationOnce(async (opts) => {
        signals.push(opts.signal);
        return d2.promise;
      });

    const hook = await mountWorkspace(chap1);

    await act(async () => {
      void hook.current.handleTranslateRaw();
      await Promise.resolve();
    });
    expect(hook.current.isTranslating).toBe(true);

    await act(async () => {
      void hook.current.handleTranslateRaw();
      await Promise.resolve();
    });
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);
    expect(hook.current.isTranslating).toBe(true);

    // Request #1 rejects with AbortError — MUST NOT turn off isTranslating or set errorMessage
    await act(async () => {
      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      d1.reject(abortErr);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(hook.current.isTranslating).toBe(true);
    expect(hook.current.errorMessage).toBeNull();

    // Request #2 resolves cleanly and clears loading
    await act(async () => {
      d2.resolve({
        rawTranslation: 'Kết quả mới nhất của yêu cầu 2.',
        discoveredEntities: [],
        successKeyIndex: 0,
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(hook.current.isTranslating).toBe(false);
    expect(hook.current.rawTranslation).toBe('Chương 1\n\nKết quả mới nhất của yêu cầu 2.');
    hook.unmount();
  });

  it('aborts in-flight raw translation when loading an example while currentChapterId is null', async () => {
    const d1 = createDeferred<any>();
    let observedSignal: AbortSignal | undefined;
    vi.spyOn(directEngine, 'translateRawDirect').mockImplementation(async (opts) => {
      observedSignal = opts.signal;
      return d1.promise;
    });

    const project: StoryProject = {
      id: 'proj_example_abort',
      title: 'Test Example Abort',
      author: 'Tester',
      genre: 'Tiên Hiệp',
      tone: 'Trang nghiêm',
      description: '',
      glossary: [],
      pendingGlossary: [],
      chapters: [],
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    let latest!: ReturnType<typeof useWorkspaceState>;
    const onUpdateProject = vi.fn();
    const apiKeys = ['key-1'];
    const container = document.createElement('div');
    const root = createRoot(container);

    function Harness() {
      latest = useWorkspaceState({
        activeProject: project,
        onUpdateProject,
        apiKeys,
        selectedModel: 'gemini-2.5-flash',
        loadedChapter: null,
        warningParagraphMismatch: false,
        enableAiQaCritique: false,
        enableSegmentTranslation: false,
      });
      return null;
    }

    await act(async () => {
      root.render(React.createElement(Harness));
      await Promise.resolve();
    });

    await act(async () => {
      latest.setSourceText('第一章 初始原文内容。');
      await Promise.resolve();
    });

    await act(async () => {
      void latest.handleTranslateRaw();
      await Promise.resolve();
    });
    expect(latest.isTranslating).toBe(true);
    expect(observedSignal?.aborted).toBe(false);

    await act(async () => {
      latest.handleLoadExample(0);
      await Promise.resolve();
    });
    expect(observedSignal?.aborted).toBe(true);
    expect(latest.isTranslating).toBe(false);

    await act(async () => {
      d1.resolve({
        rawTranslation: 'KẾT QUẢ TRỄ GHI ĐÈ VÍ DỤ!',
        discoveredEntities: [],
        successKeyIndex: 0,
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(latest.rawTranslation).toBe('');
    expect(latest.errorMessage).toBeNull();
    act(() => {
      root.unmount();
    });
  });
});
