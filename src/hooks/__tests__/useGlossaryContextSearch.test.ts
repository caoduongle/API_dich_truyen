// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useGlossaryContextSearch } from '../useGlossaryContextSearch';
import { Chapter, ChapterMetadata } from '../../types';

const mockGetChaptersByProjectFromDB = vi.fn();

vi.mock('../../services/db', () => ({
  getChaptersByProjectFromDB: (...args: any[]) => mockGetChaptersByProjectFromDB(...args),
}));

function makeMeta(id: string): ChapterMetadata {
  return {
    id,
    title: `Chương ${id}`,
    status: 'completed',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeFullChapter(projectId: string, id: string, sourceText: string): Chapter {
  return {
    id,
    projectId,
    title: `Chương ${id}`,
    sourceText,
    rawTranslation: '',
    polishedTranslation: '',
    paragraphs: [],
    translatedLines: [],
    status: 'completed',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('useGlossaryContextSearch lazy loading & cross-project isolation (Feature 180)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  });

  function mountHook(initial: { projectId: string; chapters: ChapterMetadata[]; enabled: boolean }) {
    let latest!: ReturnType<typeof useGlossaryContextSearch>;

    function Harness({ projectId, chapters, enabled }: { projectId: string; chapters: ChapterMetadata[]; enabled: boolean }) {
      latest = useGlossaryContextSearch(projectId, chapters, [], enabled);
      return null;
    }

    const container = document.createElement('div');
    const root = createRoot(container);
    act(() => {
      root.render(React.createElement(Harness, initial));
    });

    return {
      get current() {
        return latest;
      },
      rerender: (next: { projectId: string; chapters: ChapterMetadata[]; enabled: boolean }) => {
        act(() => {
          root.render(React.createElement(Harness, next));
        });
      },
      unmount: () => {
        act(() => {
          root.unmount();
        });
      },
    };
  }

  it('does not query IndexedDB when enabled=false and deduplicates repeated toggles via loadedKeyRef', async () => {
    const chaps = [makeMeta('c1'), makeMeta('c2')];
    mockGetChaptersByProjectFromDB.mockResolvedValue([
      makeFullChapter('proj_1', 'c1', '萧炎出场。'),
    ]);

    const harness = mountHook({ projectId: 'proj_1', chapters: chaps, enabled: false });
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockGetChaptersByProjectFromDB).not.toHaveBeenCalled();

    // Enable -> loads once
    await act(async () => {
      harness.rerender({ projectId: 'proj_1', chapters: chaps, enabled: true });
      await Promise.resolve();
    });
    expect(mockGetChaptersByProjectFromDB).toHaveBeenCalledTimes(1);
    expect(harness.current.fullChapters).toHaveLength(1);

    // Disable then re-enable on same project/chapters -> does NOT reload DB
    await act(async () => {
      harness.rerender({ projectId: 'proj_1', chapters: chaps, enabled: false });
      harness.rerender({ projectId: 'proj_1', chapters: chaps, enabled: true });
      await Promise.resolve();
    });
    expect(mockGetChaptersByProjectFromDB).toHaveBeenCalledTimes(1);

    harness.unmount();
  });

  it('immediately resets state on projectId change and ignores out-of-order delayed responses', async () => {
    let resolveProjA!: (chapters: Chapter[]) => void;
    let resolveProjB!: (chapters: Chapter[]) => void;
    const promiseA = new Promise<Chapter[]>((res) => {
      resolveProjA = res;
    });
    const promiseB = new Promise<Chapter[]>((res) => {
      resolveProjB = res;
    });

    mockGetChaptersByProjectFromDB.mockImplementation((pid: string) => {
      return pid === 'proj_a' ? promiseA : promiseB;
    });

    const harness = mountHook({ projectId: 'proj_a', chapters: [makeMeta('a1')], enabled: true });

    // Switch immediately to proj_b while proj_a DB read is still pending
    harness.rerender({ projectId: 'proj_b', chapters: [makeMeta('b1')], enabled: true });
    expect(harness.current.fullChapters).toEqual([]);

    // Resolve proj_b first
    await act(async () => {
      resolveProjB([makeFullChapter('proj_b', 'b1', 'Truyện B')]);
      await Promise.resolve();
    });
    expect(harness.current.fullChapters.map((c) => c.projectId)).toEqual(['proj_b']);

    // Delayed proj_a resolves later -> MUST NOT overwrite proj_b
    await act(async () => {
      resolveProjA([makeFullChapter('proj_a', 'a1', 'Truyện A')]);
      await Promise.resolve();
    });
    expect(harness.current.fullChapters.map((c) => c.projectId)).toEqual(['proj_b']);

    harness.unmount();
  });
});
