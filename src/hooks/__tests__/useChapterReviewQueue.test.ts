import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ActiveQueuePhase, useChapterReviewQueue } from '../useChapterReviewQueue';
import { Chapter, StoryProject } from '../../types';
import * as db from '../../services/db';
import * as autoReviewRepair from '../../services/translation/autoReviewRepair';
import * as aiProviderStorage from '../../utils/aiProviderStorage';

let stateSlots: any[] = [];
let stateIndex = 0;
let refSlots: any[] = [];
let refIndex = 0;

vi.mock('react', async () => {
  const actual = await vi.importActual<any>('react');
  return {
    ...actual,
    useState: (initial: any) => {
      const idx = stateIndex++;
      if (stateSlots.length <= idx) stateSlots[idx] = initial;
      const setState = (val: any) => {
        stateSlots[idx] = typeof val === 'function' ? val(stateSlots[idx]) : val;
      };
      return [stateSlots[idx], setState];
    },
    useRef: (initial: any) => {
      const idx = refIndex++;
      if (refSlots.length <= idx) refSlots[idx] = { current: initial };
      return refSlots[idx];
    },
    useCallback: (fn: any) => fn,
    useEffect: (fn: any) => {
      if (typeof fn === 'function') fn();
    },
    useMemo: (fn: any) => fn(),
  };
});

function makeProject(): StoryProject {
  return {
    id: 'proj-1',
    title: 'Test Story',
    author: 'Tester',
    genre: 'Tiên Hiệp',
    tone: 'Trang nghiêm',
    description: '',
    glossary: [],
    pendingGlossary: [],
    chapters: [
      {
        id: 'chap-1',
        title: 'Chương 1',
        status: 'completed',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'chap-2',
        title: 'Chương 2',
        status: 'completed',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    reviewQueue: [
      {
        chapterId: 'chap-1',
        chapterTitle: 'Chương 1',
        severity: 'local',
        status: 'pending_auto_repair',
        defectSummary: '1 thiếu đoạn',
        defectCounts: [{ type: 'omission', count: 1, label: 'thiếu đoạn' }],
        affectedParagraphIndices: [1],
        unresolvedCriticalCount: 1,
        detectedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        contentFingerprint: '1111aaaa',
        autoRepairAttempts: 0,
      },
      {
        chapterId: 'chap-2',
        chapterTitle: 'Chương 2',
        severity: 'local',
        status: 'pending_auto_repair',
        defectSummary: '1 sót chữ Hán',
        defectCounts: [{ type: 'raw_leak', count: 1, label: 'sót chữ Hán' }],
        affectedParagraphIndices: [2],
        unresolvedCriticalCount: 1,
        detectedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        contentFingerprint: '2222bbbb',
        autoRepairAttempts: 0,
      },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('useChapterReviewQueue (Feature 178 / US4)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    stateSlots = [];
    stateIndex = 0;
    refSlots = [];
    refIndex = 0;
    vi.spyOn(aiProviderStorage, 'hasActiveAICredentials').mockReturnValue(true);
    vi.spyOn(aiProviderStorage, 'getStoredAIProviderConfig').mockReturnValue({
      providerMode: 'gemini',
      presetId: 'custom',
      baseUrl: '',
      model: 'gemini-2.5-flash',
      apiKey: '',
    } as any);
  });

  it('refuses to start when main batch translation phase is active', async () => {
    const phaseRef: { current: ActiveQueuePhase } = { current: 'translating' };
    const logs: string[] = [];
    const autoSpy = vi.spyOn(autoReviewRepair, 'runAutoReviewAndRepairChapter');

    const hook = useChapterReviewQueue({
      activeProject: makeProject(),
      onUpdateProject: vi.fn(),
      apiKeys: ['key-1'],
      selectedModel: 'gemini-2.5-flash',
      enableAiQaCritique: false,
      activeQueuePhaseRef: phaseRef,
      currentApiKeyIndexRef: { current: 0 },
      addLog: (msg) => logs.push(msg),
    });

    await hook.handleAutoReviewAndRepair();

    expect(autoSpy).not.toHaveBeenCalled();
    expect(logs.some((l) => l.includes('không thể chạy rà soát song song'))).toBe(true);
  });

  it('rotates keys, removes resolved chapters, and preserves remaining queue on quota exhaustion', async () => {
    const phaseRef: { current: ActiveQueuePhase } = { current: 'idle' };
    const keyRef = { current: 0 };
    const updates: StoryProject[] = [];
    const logs: string[] = [];

    const makeChap = (id: string): Chapter => ({
      id,
      title: id,
      sourceText: 'A',
      rawTranslation: '1',
      polishedTranslation: '1',
      paragraphs: ['A'],
      translatedLines: ['1'],
      status: 'completed',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

    vi.spyOn(db, 'getChapterFromDB').mockImplementation(async (id) => makeChap(id));
    const autoSpy = vi
      .spyOn(autoReviewRepair, 'runAutoReviewAndRepairChapter')
      .mockResolvedValueOnce({
        chapterId: 'chap-1',
        finalStatus: 'resolved',
        roundsExecuted: 1,
        totalRepairedSegments: 1,
        remainingCriticalCount: 0,
        updatedReviewEntry: null,
        lastKeyIndex: 0,
      })
      .mockResolvedValueOnce({
        chapterId: 'chap-2',
        finalStatus: 'quota_exhausted',
        roundsExecuted: 0,
        totalRepairedSegments: 0,
        remainingCriticalCount: 1,
        reason: 'Toàn bộ API Key đã hết hạn mức',
        updatedReviewEntry: makeProject().reviewQueue![1],
        lastKeyIndex: 1,
      });

    const hook = useChapterReviewQueue({
      activeProject: makeProject(),
      onUpdateProject: (proj) => updates.push(proj),
      apiKeys: ['key-1', 'key-2'],
      selectedModel: 'gemini-2.5-flash',
      enableAiQaCritique: false,
      activeQueuePhaseRef: phaseRef,
      currentApiKeyIndexRef: keyRef,
      addLog: (msg) => logs.push(msg),
    });

    await hook.handleAutoReviewAndRepair();

    expect(phaseRef.current).toBe('idle');
    expect(autoSpy.mock.calls[0][0].startKeyIndex).toBe(0);
    expect(autoSpy.mock.calls[1][0].startKeyIndex).toBe(1);
    const finalSaved = updates.at(-1);
    expect(finalSaved?.reviewQueue?.map((e) => e.chapterId)).toEqual(['chap-2']);
    expect(logs.some((l) => l.includes('Dừng rà soát'))).toBe(true);
  });
});
