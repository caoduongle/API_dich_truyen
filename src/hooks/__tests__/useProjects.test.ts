import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useProjects } from '../useProjects';
import { GlossaryItem } from '../../types';

import * as db from '../../services/db';

const mockShowToast = vi.fn();

// Mock dependencies
vi.mock('../../services/db', () => ({
    getProjectsFromDB: vi.fn(),
    saveProjectToDB: vi.fn(),
    deleteProjectFromDB: vi.fn(),
    saveChapterToDB: vi.fn(),
    deleteChapterFromDB: vi.fn(),
    getChapterFromDB: vi.fn(),
    getChaptersByProjectFromDB: vi.fn(),
    deleteChaptersByProjectFromDB: vi.fn(),
    saveChaptersToDB: vi.fn(),
    getCrdtStatesByProject: vi.fn(),
    saveCrdtStates: vi.fn(),
    getCrdtState: vi.fn(),
    saveCrdtState: vi.fn(),
    waitForProjectWrites: vi.fn().mockResolvedValue(undefined),
    runInProjectExclusiveSection: vi.fn((_id: string, fn: () => any) => fn()),
    isProjectInExclusiveSection: vi.fn(() => false),
}));
import * as projectStorageQueue from '../../services/projectStorageQueue';

vi.mock('../../context/NotificationContext', () => ({
    useNotifications: () => ({
        showToast: mockShowToast,
    }),
}));

vi.mock('../../lib/sinoNormalize', () => ({
    isHanEquivalent: (a: string, b: string) => a === b,
}));

let mockState = {
    projects: [] as any[],
    activeProjectId: '',
    isLoading: true,
};

let refCurrent: any[] = [];

const mockSetProjectsState = vi.fn((updater) => {
    if (typeof updater === 'function') {
        mockState.projects = updater(mockState.projects);
    } else {
        mockState.projects = updater;
    }
    refCurrent = mockState.projects;
});

const mockSetActiveProjectId = vi.fn((val) => {
    mockState.activeProjectId = val;
});

const mockSetIsLoading = vi.fn((val) => {
    mockState.isLoading = val;
});

vi.mock('react', () => {
    return {
        useState: (initial: any) => {
            if (Array.isArray(initial)) {
                return [mockState.projects, mockSetProjectsState];
            } else if (typeof initial === 'string') {
                return [mockState.activeProjectId, mockSetActiveProjectId];
            } else {
                return [mockState.isLoading, mockSetIsLoading];
            }
        },
        useEffect: vi.fn(),
        useCallback: (fn: any) => fn,
        useMemo: (fn: any) => fn(),
        useRef: (_initial: any) => {
            return {
                get current() {
                    return refCurrent;
                },
                set current(val) {
                    refCurrent = val;
                }
            };
        },
    };
});

describe('useProjects - State management hook', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockState.projects = [
            {
                id: 'proj_1',
                title: 'Test Project',
                glossary: [
                    { id: 'glo_1', chinese: '测试1', pinyin: 'test1', vietnamese: 'test1', type: 'term', note: '' },
                    { id: 'glo_2', chinese: '测试2', pinyin: 'test2', vietnamese: 'test2', type: 'term', note: '' },
                ],
                chapters: [],
                pendingGlossary: [],
                createdAt: new Date().toISOString(),
            }
        ];
        mockState.activeProjectId = 'proj_1';
        mockState.isLoading = false;
        refCurrent = mockState.projects;
    });

    it('should correctly update multiple glossary items synchronously in the same tick', async () => {
        const hook = useProjects();

        const updatedItem1: GlossaryItem = { id: 'glo_1', chinese: '测试1', pinyin: 'test1', vietnamese: 'updated_test1', type: 'term', note: 'new note 1' };
        const updatedItem2: GlossaryItem = { id: 'glo_2', chinese: '测试2', pinyin: 'test2', vietnamese: 'updated_test2', type: 'term', note: 'new note 2' };

        // Call updates synchronously back-to-back
        hook.handleUpdateGlossaryItem('glo_1', updatedItem1);
        hook.handleUpdateGlossaryItem('glo_2', updatedItem2);

        // Check the final state
        const activeProj = mockState.projects.find(p => p.id === 'proj_1');
        expect(activeProj).toBeDefined();
        
        const item1 = activeProj.glossary.find((g: any) => g.id === 'glo_1');
        const item2 = activeProj.glossary.find((g: any) => g.id === 'glo_2');

        expect(item1.vietnamese).toBe('updated_test1');
        expect(item2.vietnamese).toBe('updated_test2');
        expect(item1.note).toBe('new note 1');
        expect(item2.note).toBe('new note 2');
    });

    it('restores project, chapters, and CRDT states upon project delete undo (US7)', async () => {
        const dummyProject = { id: 'proj_del', title: 'Delete Test', chapters: [], glossary: [] };
        const dummyChapters = [{ id: 'c1', projectId: 'proj_del', title: 'C1' }];
        const dummyCrdtStates = [{ chapterId: 'c1', projectId: 'proj_del', state: new Uint8Array([1]) }];

        mockState.projects = [dummyProject];
        refCurrent = mockState.projects;

        vi.mocked(db.getChaptersByProjectFromDB).mockResolvedValue(dummyChapters as any);
        vi.mocked(db.getCrdtStatesByProject).mockResolvedValue(dummyCrdtStates as any);

        const hook = useProjects();
        await hook.handleDeleteProject('proj_del');

        expect(mockShowToast).toHaveBeenCalled();
        const toastCall = mockShowToast.mock.calls[0][0];
        expect(toastCall.onUndo).toBeDefined();

        // Trigger undo callback
        await toastCall.onUndo();

        expect(db.saveProjectToDB).toHaveBeenCalledWith(dummyProject);
        expect(db.saveChaptersToDB).toHaveBeenCalledWith(dummyChapters);
        expect(db.saveCrdtStates).toHaveBeenCalledWith(dummyCrdtStates);
    });

    it('restores chapter and CRDT state upon single chapter delete undo (US7)', async () => {
        const dummyProject = {
            id: 'proj_1',
            title: 'Test',
            chapters: [{ id: 'chap_1', title: 'Chapter 1' }],
            glossary: [],
        };
        const dummyChapter = { id: 'chap_1', projectId: 'proj_1', title: 'Chapter 1' };
        const dummyCrdt = { chapterId: 'chap_1', projectId: 'proj_1', state: new Uint8Array([2]) };

        mockState.projects = [dummyProject];
        mockState.activeProjectId = 'proj_1';
        refCurrent = mockState.projects;

        vi.mocked(db.getChapterFromDB).mockResolvedValue(dummyChapter as any);
        vi.mocked(db.getCrdtState).mockResolvedValue(dummyCrdt as any);

        const hook = useProjects();
        await hook.handleDeleteChapterHistory('chap_1');

        expect(db.deleteChapterFromDB).toHaveBeenCalledWith('chap_1', 'proj_1');
        expect(mockShowToast).toHaveBeenCalled();
        const toastCall = mockShowToast.mock.calls[0][0];
        expect(toastCall.onUndo).toBeDefined();

        // Trigger undo callback
        await toastCall.onUndo();

        expect(db.saveChapterToDB).toHaveBeenCalledWith(dummyChapter);
        expect(db.saveCrdtState).toHaveBeenCalledWith(dummyCrdt);
    });

    it('awaits waitForQueueIdle before taking undo backup snapshots (US3)', async () => {
        const dummyProject = { id: 'proj_snap', title: 'Snapshot Test', chapters: [], glossary: [] };
        mockState.projects = [dummyProject];
        refCurrent = mockState.projects;

        const callOrder: string[] = [];
        vi.spyOn(projectStorageQueue, 'waitForQueueIdle').mockImplementation(async () => {
            callOrder.push('waitForQueueIdle');
        });
        vi.mocked(db.getChaptersByProjectFromDB).mockImplementation(async () => {
            callOrder.push('getChaptersByProjectFromDB');
            return [];
        });
        vi.mocked(db.getCrdtStatesByProject).mockImplementation(async () => {
            callOrder.push('getCrdtStatesByProject');
            return [];
        });

        const hook = useProjects();
        await hook.handleDeleteProject('proj_snap');

        expect(callOrder[0]).toBe('waitForQueueIdle');
        expect(callOrder.slice(1)).toContain('getChaptersByProjectFromDB');
        expect(callOrder.slice(1)).toContain('getCrdtStatesByProject');
    });

    it('executes snapshot capture and deletion inside runInProjectExclusiveSection for handleDeleteProject (T016)', async () => {
        const dummyProject = { id: 'proj_exclusive_1', title: 'Exclusive Project', chapters: [], glossary: [] };
        mockState.projects = [dummyProject];
        refCurrent = mockState.projects;

        const events: string[] = [];
        vi.spyOn(projectStorageQueue, 'runInProjectExclusiveSection').mockImplementation(async (projectId, action) => {
            events.push(`enter_exclusive:${projectId}`);
            const res = await action();
            events.push(`exit_exclusive:${projectId}`);
            return res;
        });

        vi.mocked(db.getChaptersByProjectFromDB).mockImplementation(async () => {
            events.push('snapshot_chapters');
            return [];
        });
        vi.mocked(db.getCrdtStatesByProject).mockImplementation(async () => {
            events.push('snapshot_crdt');
            return [];
        });
        vi.mocked(db.deleteProjectFromDB).mockImplementation(async () => {
            events.push('execute_delete_project');
        });

        const hook = useProjects();
        await hook.handleDeleteProject('proj_exclusive_1');

        expect(events).toEqual([
            'enter_exclusive:proj_exclusive_1',
            'snapshot_chapters',
            'snapshot_crdt',
            'execute_delete_project',
            'exit_exclusive:proj_exclusive_1',
        ]);
    });

    it('executes snapshot capture and deletion inside runInProjectExclusiveSection for handleDeleteChapterHistory (T016)', async () => {
        const dummyProject = {
            id: 'proj_exclusive_chap',
            title: 'Chap Exclusive',
            chapters: [{ id: 'chap_ex_1', title: 'Chapter Ex 1' }],
            glossary: [],
        };
        mockState.projects = [dummyProject];
        mockState.activeProjectId = 'proj_exclusive_chap';
        refCurrent = mockState.projects;

        const events: string[] = [];
        vi.spyOn(projectStorageQueue, 'runInProjectExclusiveSection').mockImplementation(async (projectId, action) => {
            events.push(`enter_exclusive:${projectId}`);
            const res = await action();
            events.push(`exit_exclusive:${projectId}`);
            return res;
        });

        vi.mocked(db.getChapterFromDB).mockImplementation(async () => {
            events.push('snapshot_chapter');
            return { id: 'chap_ex_1', projectId: 'proj_exclusive_chap', title: 'Chapter Ex 1' } as any;
        });
        vi.mocked(db.getCrdtState).mockImplementation(async () => {
            events.push('snapshot_crdt_state');
            return null;
        });
        vi.mocked(db.deleteChapterFromDB).mockImplementation(async () => {
            events.push('execute_delete_chapter');
        });

        const hook = useProjects();
        await hook.handleDeleteChapterHistory('chap_ex_1');

        expect(events).toEqual([
            'enter_exclusive:proj_exclusive_chap',
            'snapshot_chapter',
            'snapshot_crdt_state',
            'execute_delete_chapter',
            'exit_exclusive:proj_exclusive_chap',
        ]);
    });

    it('handleDiscardPendingItems removes matching pending items with a single state update and single enqueueProjectSave (Feature 176)', () => {
        const pending = [
            { id: 'p1', chinese: '甲', pinyin: 'Giáp', vietnamese: 'Giáp', type: 'term', note: '', reason: 'Duplicate Chinese', importedAt: '2026-12-01T00:00:00.000Z', needsReview: false },
            { id: 'p2', chinese: '乙', pinyin: 'Ất', vietnamese: 'Ất', type: 'term', note: '', reason: 'Duplicate Vietnamese', importedAt: '2026-12-01T00:00:00.000Z', needsReview: false },
            { id: 'p3', chinese: '丙', pinyin: 'Bính', vietnamese: 'Bính', type: 'term', note: '', reason: 'Duplicate Both', importedAt: '2026-12-01T00:00:00.000Z', needsReview: false },
        ];
        mockState.projects = [
            { id: 'proj_1', title: 'Test', glossary: [], chapters: [], pendingGlossary: pending, createdAt: '2026-12-01T00:00:00.000Z' },
        ];
        refCurrent = mockState.projects;

        const saveSpy = vi.spyOn(projectStorageQueue, 'enqueueProjectSave').mockResolvedValue(undefined as any);
        const hook = useProjects();

        hook.handleDiscardPendingItems(['p1', 'p3']);

        expect(mockSetProjectsState).toHaveBeenCalledTimes(1);
        expect(saveSpy).toHaveBeenCalledTimes(1);
        expect(mockState.projects[0].pendingGlossary.map((p: any) => p.id)).toEqual(['p2']);

        saveSpy.mockRestore();
    });

    it('handleDiscardPendingItems is a no-op when ids array is empty or no ids match (Feature 176)', () => {
        const pending = [
            { id: 'p1', chinese: '甲', pinyin: 'Giáp', vietnamese: 'Giáp', type: 'term', note: '', reason: 'Duplicate Chinese', importedAt: '2026-12-01T00:00:00.000Z', needsReview: false },
        ];
        mockState.projects = [
            { id: 'proj_1', title: 'Test', glossary: [], chapters: [], pendingGlossary: pending, createdAt: '2026-12-01T00:00:00.000Z' },
        ];
        refCurrent = mockState.projects;

        const saveSpy = vi.spyOn(projectStorageQueue, 'enqueueProjectSave').mockResolvedValue(undefined as any);
        const hook = useProjects();

        hook.handleDiscardPendingItems([]);
        hook.handleDiscardPendingItems(['non_existent_id']);

        expect(mockSetProjectsState).not.toHaveBeenCalled();
        expect(saveSpy).not.toHaveBeenCalled();
        expect(mockState.projects[0].pendingGlossary).toHaveLength(1);

        saveSpy.mockRestore();
    });

    it('handleConfirmPendingItem blocks Han-equivalent duplicate and preserves metadata on valid confirm (Feature 176)', () => {
        const profile = { gender: 'male' as const, defaultSelfPronoun: 'tại hạ', relations: [] };
        mockState.projects = [
            {
                id: 'proj_1',
                title: 'Test',
                glossary: [
                    { id: 'glo_existing', chinese: '测试1', pinyin: 'test1', vietnamese: 'test1', type: 'term', note: '' },
                ],
                chapters: [],
                pendingGlossary: [
                    {
                        id: 'p_dup',
                        chinese: '测试1',
                        pinyin: 'test1',
                        vietnamese: 'nghĩa khác',
                        type: 'term',
                        note: '',
                        reason: 'Duplicate Chinese',
                        importedAt: '2026-12-01T00:00:00.000Z',
                        needsReview: false,
                    },
                    {
                        id: 'p_ok',
                        chinese: '林风',
                        pinyin: 'Lâm Phong',
                        vietnamese: 'Lâm Phong',
                        type: 'character',
                        note: 'nhân vật chính',
                        reason: 'AI trích xuất nghi ngờ hallucinate',
                        importedAt: '2026-12-01T00:00:00.000Z',
                        needsReview: true,
                        isPinned: true,
                        characterProfile: profile,
                        sourceChapterId: 'chap_9',
                    },
                ],
                createdAt: '2026-12-01T00:00:00.000Z',
            },
        ];
        refCurrent = mockState.projects;

        const saveSpy = vi.spyOn(projectStorageQueue, 'enqueueProjectSave').mockResolvedValue(undefined as any);
        const hook = useProjects();

        // Duplicate confirm -> no-op
        hook.handleConfirmPendingItem('p_dup');
        expect(saveSpy).not.toHaveBeenCalled();
        expect(mockState.projects[0].glossary).toHaveLength(1);
        expect(mockState.projects[0].pendingGlossary).toHaveLength(2);

        // Valid confirm -> preserves isPinned, characterProfile, sourceChapterId and does not assign origin
        hook.handleConfirmPendingItem('p_ok');
        expect(saveSpy).toHaveBeenCalledTimes(1);
        expect(mockState.projects[0].glossary).toHaveLength(2);
        const confirmed = mockState.projects[0].glossary[0];
        expect(confirmed.chinese).toBe('林风');
        expect(confirmed.isPinned).toBe(true);
        expect(confirmed.characterProfile).toEqual(profile);
        expect(confirmed.sourceChapterId).toBe('chap_9');
        expect(confirmed.origin).toBeUndefined();
        expect(mockState.projects[0].pendingGlossary.map((p: any) => p.id)).toEqual(['p_dup']);

        saveSpy.mockRestore();
    });

    it('still invokes enqueueProjectSave and updates projectsRef when setProjects updater is deferred (React 19 batching)', () => {
        mockState.projects = [
            {
                id: 'proj_1',
                title: 'Test',
                glossary: [],
                chapters: [],
                pendingGlossary: [
                    { id: 'p1', chinese: '甲', pinyin: 'Giáp', vietnamese: 'Giáp', type: 'term', note: '', reason: 'Duplicate Chinese', importedAt: '2026-12-01T00:00:00.000Z', needsReview: false },
                    { id: 'p2', chinese: '乙', pinyin: 'Ất', vietnamese: 'Ất', type: 'term', note: '', reason: 'Duplicate Vietnamese', importedAt: '2026-12-01T00:00:00.000Z', needsReview: false },
                ],
                createdAt: '2026-12-01T00:00:00.000Z',
            },
        ];
        refCurrent = mockState.projects;

        const saveSpy = vi.spyOn(projectStorageQueue, 'enqueueProjectSave').mockResolvedValue(undefined as any);
        const hook = useProjects();

        // Simulate React 19 deferring the functional updater during handleConfirmPendingItem
        mockSetProjectsState.mockImplementationOnce(() => {});
        hook.handleConfirmPendingItem('p1');
        expect(saveSpy).toHaveBeenCalledTimes(1);
        expect(saveSpy.mock.calls[0][0].glossary.map((g: any) => g.chinese)).toEqual(['甲']);
        expect(saveSpy.mock.calls[0][0].pendingGlossary.map((p: any) => p.id)).toEqual(['p2']);
        expect(refCurrent[0].pendingGlossary.map((p: any) => p.id)).toEqual(['p2']);

        // Simulate React 19 deferring the functional updater during handleDiscardPendingItems
        mockSetProjectsState.mockImplementationOnce(() => {});
        hook.handleDiscardPendingItems(['p2']);
        expect(saveSpy).toHaveBeenCalledTimes(2);
        expect(saveSpy.mock.calls[1][0].pendingGlossary).toEqual([]);
        expect(refCurrent[0].pendingGlossary).toEqual([]);

        saveSpy.mockRestore();
    });
});
