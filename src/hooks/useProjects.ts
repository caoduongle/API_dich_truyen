import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { StoryProject, GlossaryItem, PendingGlossaryItem, Chapter, ChapterReviewEntry } from '../types';
import {
    getProjectsFromDB,
    saveProjectToDB,
    deleteProjectFromDB,
    saveChapterToDB,
    deleteChapterFromDB,
    getChapterFromDB,
    getChaptersByProjectFromDB,
    saveChaptersToDB,
    getCrdtStatesByProject,
    saveCrdtStates,
    getCrdtState,
    saveCrdtState,
    isProjectInExclusiveSection,
} from '../services/db';
import {
    enqueueProjectSave,
    waitForQueueIdle,
    runInProjectExclusiveSection,
} from '../services/projectStorageQueue';
import { useNotifications } from '../context/NotificationContext';
import { isHanEquivalent } from '../lib/sinoNormalize';
import { toCanonicalChineseKey } from '../services/glossaryIO';
import {
    hydrateLegacyReviewQueueFromChaptersAsync,
    needsChapterLoadForReviewHydration,
    removeReviewEntries,
    sanitizeReviewQueue,
} from '../services/translation/defectClassifier';

export const LEGACY_REVIEW_HYDRATION_DELAY_MS = 200;

const DEFAULT_PROJECTS: any[] = [
    {
        id: 'proj_dau_pha',
        title: 'Đấu Phá Thương Khung (Đại Lục Đấu Khí)',
        author: 'Thiên Tàm Thổ Đậu',
        genre: 'Tiên Hiệp',
        tone: 'Trang nghiêm cổ phong',
        description: 'Bộ tiểu thuyết huyền huyễn huyền thoại. Tập trung miêu tả thế giới đấu khí, dị hỏa hùng vĩ, cuộc hành trình quật khởi đầy chông gai của thiếu niên bị phế bỏ.',
        glossary: [
            { id: 'glo_1', chinese: '萧炎', pinyin: 'Tiêu Viêm', vietnamese: 'Tiêu Viêm', type: 'character', note: 'Nhân vật nam chính bướng bỉnh chí khí, sở hữu dị hỏa dung hợp huyền công', createdAt: new Date().toISOString() },
            { id: 'glo_2', chinese: '药老', pinyin: 'Dược Lão', vietnamese: 'Dược Lão', type: 'character', note: 'Sư phụ linh hồn vĩ đại của Tiêu Viêm ẩn dật trong giới chỉ', createdAt: new Date().toISOString() },
            { id: 'glo_3', chinese: '熏儿', pinyin: 'Huân Nhi', vietnamese: 'Huân Nhi', type: 'character', note: 'Nhân vật nữ chính xinh đẹp, cao quý, xuất thân gia tộc thượng cổ', createdAt: new Date().toISOString() },
            { id: 'glo_4', chinese: '青莲地心火', pinyin: 'Thanh Liên Địa Tâm Hỏa', vietnamese: 'Thanh Liên Địa Tâm Hỏa', type: 'term', note: 'Dị hỏa xếp hạng thứ 19, kết tinh ở địa tâm dung nham', createdAt: new Date().toISOString() },
            { id: 'glo_5', chinese: '乌坦城', pinyin: 'Ô Thản Thành', vietnamese: 'thành Ô Thản', type: 'location', note: 'Một ngôi thành nhỏ biên thùy nơi Tiêu Viêm sinh ra và bị ghẻ lạnh lúc đầu', createdAt: new Date().toISOString() },
            { id: 'glo_6', chinese: '斗之气', pinyin: 'Đấu Chi Khí', vietnamese: 'Đấu Chi Khí', type: 'term', note: 'Giai đoạn tu luyện đấu khí căn bản sơ khai', createdAt: new Date().toISOString() }
        ],
        chapters: [
            {
                id: 'chap_sample_1',
                title: 'Chương tóm lược mẫu: Hành Trình Bắt Đầu',
                sourceText: '在斗气大陆，弱者无容身之地。萧炎望着双手，内心燃起熊熊烈火：“药老，我定要成为强者！”',
                rawTranslation: 'Tại đấu khí đại lục, kẻ yếu không có chỗ dung thân. Tiêu Viêm nhìn lấy hai tay, nội tâm dấy lên hùng hùng liệt hỏa: "Dược Lão, ta nhất định phải trở thành cường giả!"',
                polishedTranslation: 'Trên Đại Lục Đấu Khí, kẻ yếu hèn không bao giờ có chỗ dung thân. Tiêu Viêm nhìn chăm chăm vào đôi bàn tay gầy gò của mình, ngọn lửa của ý chí bùng cháy dữ dội trong thâm tâm: "Dược Lão, ta thề nhất định phải tự mình rèn luyện thành cường giả tối cao!"',
                paragraphs: ['在斗气大陆，弱者无容身之地。', '萧炎望着双手，内心燃起熊熊烈火："药老，我定要成为强者！"'],
                translatedLines: ['Trên Đại Lục Đấu Khí, kẻ yếu hèn không bao giờ có chỗ dung thân.', '"Dược Lão, ta thề nhất định phải trở thành cường giả!"'],
                status: 'completed',
                createdAt: new Date(Date.now() - 3600000 * 24).toISOString(),
                updatedAt: new Date(Date.now() - 3600000 * 24).toISOString()
            }
        ],
        pendingGlossary: [],
        createdAt: new Date().toISOString()
    }
];

function normalizeProject(project: any): StoryProject {
    const normalizedChapters = (project.chapters || []).map((c: any) => {
        if ('sourceText' in c) {
            return {
                id: c.id,
                title: c.title,
                status: c.status || 'not_started',
                createdAt: c.createdAt,
                updatedAt: c.updatedAt
            };
        }
        return c;
    });
    const validChapterIds = new Set<string>(normalizedChapters.map((c: any) => c.id));

    return {
        ...project,
        pendingGlossary: project.pendingGlossary || [],
        ignoredDuplicatePairs: project.ignoredDuplicatePairs || [],
        chapters: normalizedChapters,
        ...(project.reviewQueue !== undefined
            ? { reviewQueue: sanitizeReviewQueue(project.reviewQueue, validChapterIds) }
            : {}),
    };
}

export function useProjects(options?: { legacyHydrationDelayMs?: number }) {
    const legacyHydrationDelayMs = options?.legacyHydrationDelayMs ?? LEGACY_REVIEW_HYDRATION_DELAY_MS;
    const [projects, setProjectsState] = useState<StoryProject[]>([]);
    const [activeProjectId, setActiveProjectId] = useState<string>('');
    const [isLoading, setIsLoading] = useState<boolean>(true);
    const { showToast } = useNotifications();

    const projectsRef = useRef<StoryProject[]>([]);
    useEffect(() => {
        projectsRef.current = projects;
    }, [projects]);

    const setProjects = useCallback((updater: StoryProject[] | ((prev: StoryProject[]) => StoryProject[])) => {
        setProjectsState(prev => {
            const next = typeof updater === 'function' ? updater(prev) : updater;
            projectsRef.current = next;
            return next;
        });
    }, []);

    const reloadProjects = useCallback(async () => {
        setIsLoading(true);
        const stored = await getProjectsFromDB();
        if (stored.length > 0) {
            const normalized = stored.map(normalizeProject);
            setProjects(normalized);
            if (!activeProjectId || !normalized.some(p => p.id === activeProjectId)) {
                setActiveProjectId(normalized[0].id);
            }
        }
        setIsLoading(false);
    }, [activeProjectId, setProjects]);

    useEffect(() => {
        async function loadData() {
            const stored = await getProjectsFromDB();
            if (stored.length > 0) {
                const normalized = stored.map(normalizeProject);
                setProjects(normalized);
                setActiveProjectId(normalized[0].id);
            } else {
                for (const p of DEFAULT_PROJECTS) {
                    await saveProjectToDB(p);
                }
                const normalized = DEFAULT_PROJECTS.map(normalizeProject);
                setProjects(normalized);
                setActiveProjectId(normalized[0].id);
            }
            setIsLoading(false);
        }
        loadData();
    }, [setProjects]);

    const activeProject = useMemo(() => {
        return projects.find(p => p.id === activeProjectId);
    }, [projects, activeProjectId]);

    const activeProjectNeedsReviewHydration = Boolean(
        activeProject && activeProject.reviewQueue === undefined
    );

    useEffect(() => {
        if (!activeProjectId || !activeProjectNeedsReviewHydration) return;

        const controller = new AbortController();
        const targetId = activeProjectId;

        const runHydration = async () => {
            try {
                if (controller.signal.aborted) return;
                const initialProj = projectsRef.current.find(p => p.id === targetId);
                if (!initialProj || initialProj.reviewQueue !== undefined) return;

                const needsLoad = needsChapterLoadForReviewHydration(
                    initialProj.chapters,
                    initialProj.translationQueueState?.failedIds
                );

                let reviewQueue: ChapterReviewEntry[] = [];
                let severeFailedIds: string[] = initialProj.translationQueueState?.failedIds || [];

                if (needsLoad) {
                    const fullChapters = await getChaptersByProjectFromDB(targetId);
                    if (controller.signal.aborted) return;

                    const latestBeforeHydrate = projectsRef.current.find(p => p.id === targetId);
                    if (!latestBeforeHydrate || latestBeforeHydrate.reviewQueue !== undefined) return;

                    const result = await hydrateLegacyReviewQueueFromChaptersAsync({
                        chapters: fullChapters,
                        existingFailedIds: latestBeforeHydrate.translationQueueState?.failedIds,
                        signal: controller.signal,
                    });
                    if (controller.signal.aborted || !result.completed) return;

                    reviewQueue = result.reviewQueue;
                    severeFailedIds = result.severeFailedIds;
                }

                if (controller.signal.aborted) return;
                await waitForQueueIdle(targetId);
                await Promise.resolve();

                if (controller.signal.aborted) return;
                if (typeof isProjectInExclusiveSection === 'function' && isProjectInExclusiveSection(targetId)) {
                    return;
                }

                const latestProj = projectsRef.current.find(p => p.id === targetId);
                if (!latestProj || latestProj.reviewQueue !== undefined) return;

                const nextQueueState = latestProj.translationQueueState
                    ? {
                        ...latestProj.translationQueueState,
                        failedIds: severeFailedIds,
                    }
                    : undefined;

                const updatedProj: StoryProject = {
                    ...latestProj,
                    reviewQueue,
                    ...(nextQueueState ? { translationQueueState: nextQueueState } : {}),
                };

                await enqueueProjectSave(updatedProj);

                // Merge functional chỉ reviewQueue & failedIds để giữ nguyên mọi chỉnh sửa đồng thời
                setProjects(prev => prev.map(p => {
                    if (p.id !== targetId || p.reviewQueue !== undefined) return p;
                    const mergedQueueState = p.translationQueueState
                        ? {
                            ...p.translationQueueState,
                            failedIds: severeFailedIds,
                        }
                        : undefined;
                    return normalizeProject({
                        ...p,
                        reviewQueue,
                        ...(mergedQueueState ? { translationQueueState: mergedQueueState } : {}),
                    });
                }));
            } catch (err) {
                if (!controller.signal.aborted) {
                    console.warn('[useProjects] Async reviewQueue hydration failed:', err);
                }
            }
        };

        const timerId = setTimeout(() => {
            void runHydration();
        }, Math.max(0, legacyHydrationDelayMs));

        return () => {
            clearTimeout(timerId);
            controller.abort();
        };
    }, [activeProjectId, activeProjectNeedsReviewHydration, legacyHydrationDelayMs, setProjects]);

    const handleUpdateProject = useCallback(async (updatedProj: StoryProject) => {
        await enqueueProjectSave(updatedProj);
        const normalizedProj = normalizeProject(updatedProj);
        setProjects(prev => prev.map(p => p.id === normalizedProj.id ? normalizedProj : p));
    }, [setProjects]);

    const handleSelectProject = useCallback((id: string) => {
        setActiveProjectId(id);
    }, []);

    const handleDeleteProject = useCallback(async (id: string) => {
        const currentProjects = projectsRef.current;
        const project = currentProjects.find(p => p.id === id);
        if (!project) return;

        // 0. Await in-flight project writes to settle before capturing backup snapshot
        await waitForQueueIdle(id);

        let backedUpChapters: Chapter[] = [];
        let backedUpCrdtStates: any[] = [];

        await runInProjectExclusiveSection(id, async () => {
            // 1. Load full chapter bodies and CRDT states for backup before deleting
            const [chapters, crdtStates] = await Promise.all([
                getChaptersByProjectFromDB(id),
                getCrdtStatesByProject(id),
            ]);
            backedUpChapters = chapters;
            backedUpCrdtStates = crdtStates;

            // 2. Perform DB deletion atomically (deletes project and its chapters)
            await deleteProjectFromDB(id);
        });

        const oldProjects = [...currentProjects];

        setProjects(prev => {
            const remaining = prev.filter(p => p.id !== id);
            if (remaining.length > 0) {
                setActiveProjectId(remaining[0].id);
                return remaining;
            }
            return remaining;
        });

        // 3. Show undoable toast
        showToast({
            message: `Đã xóa dự án "${project.title}" vĩnh viễn khỏi bộ nhớ.`,
            type: 'info',
            onUndo: async () => {
                // Restore in IndexedDB
                await saveProjectToDB(project);
                await saveChaptersToDB(backedUpChapters);
                if (backedUpCrdtStates && backedUpCrdtStates.length > 0) {
                    await saveCrdtStates(backedUpCrdtStates);
                }
                // Restore in React state
                setProjects(oldProjects);
                setActiveProjectId(project.id);
                showToast({
                    message: `Đã khôi phục thành công dự án "${project.title}".`,
                    type: 'success'
                });
            }
        });
    }, [setProjects, showToast]);

    const handleCreateProject = useCallback(async (newProjData: Omit<StoryProject, 'id' | 'createdAt'>) => {
        const id = 'proj_' + Date.now();
        const newProj: StoryProject = {
            ...newProjData,
            id,
            glossary: newProjData.glossary || [],
            chapters: newProjData.chapters || [],
            pendingGlossary: newProjData.pendingGlossary || [],
            ignoredDuplicatePairs: newProjData.ignoredDuplicatePairs || [],
            createdAt: new Date().toISOString()
        };
        await saveProjectToDB(newProj);
        const normalizedProj = normalizeProject(newProj);

        setProjects(prev => [normalizedProj, ...prev]);
        setActiveProjectId(id);
    }, [setProjects]);

    const handleAddGlossaryItem = useCallback((newItem: Omit<GlossaryItem, 'id'>, force = false) => {
        const now = Date.now();
        const itemId = 'glo_' + now + '_' + Math.random().toString(36).substring(2, 6);
        const createdAt = newItem.createdAt || new Date().toISOString();
        const applyAdd = (activeProj: StoryProject): StoryProject | null => {
            const newKey = toCanonicalChineseKey(newItem.chinese);
            if (!force && !newKey) return null;
            const alreadyExists = activeProj.glossary.some(
                (g) => {
                    if (force) {
                        return g.chinese.trim() === newItem.chinese.trim();
                    }
                    return toCanonicalChineseKey(g.chinese) === newKey;
                }
            );
            if (alreadyExists) return null;

            const completeItem: GlossaryItem = {
                ...newItem,
                id: itemId,
                createdAt
            };
            return { ...activeProj, glossary: [completeItem, ...activeProj.glossary] };
        };

        let updatedToSave: StoryProject | null = null;
        setProjects(prev => {
            const idx = prev.findIndex(p => p.id === activeProjectId);
            if (idx === -1) return prev;
            const updated = applyAdd(prev[idx]);
            if (!updated) return prev;
            updatedToSave = updated;

            const next = [...prev];
            next[idx] = updated;
            projectsRef.current = next;
            return next;
        });
        if (!updatedToSave) {
            // React 19 defers functional state updaters; mirror existing fallback pattern (see handleConfirmPending)
            // so IndexedDB persistence always fires on real React roots.
            const refProj = projectsRef.current.find(p => p.id === activeProjectId);
            if (refProj) {
                const fallbackUpdated = applyAdd(refProj);
                if (fallbackUpdated) {
                    updatedToSave = fallbackUpdated;
                    projectsRef.current = projectsRef.current.map(p => p.id === activeProjectId ? fallbackUpdated : p);
                }
            }
        }
        if (updatedToSave) {
            enqueueProjectSave(updatedToSave);
        }
    }, [activeProjectId, setProjects]);

    const handleAddGlossaryItems = useCallback((newItems: Omit<GlossaryItem, 'id'>[]) => {
        const now = Date.now();
        const batchSuffix = Math.random().toString(36).substring(2, 6);
        const nowIso = new Date().toISOString();
        const applyAddBatch = (activeProj: StoryProject): StoryProject | null => {
            const existingChKeys = new Set<string>();
            activeProj.glossary.forEach((g) => {
                const key = toCanonicalChineseKey(g.chinese);
                if (key) existingChKeys.add(key);
            });

            const completeItems: GlossaryItem[] = [];
            newItems.forEach((item, idx2) => {
                const chKey = toCanonicalChineseKey(item.chinese);
                if (!chKey || existingChKeys.has(chKey)) return;
                existingChKeys.add(chKey);

                completeItems.push({
                    ...item,
                    id: `glo_md_${now}_${idx2}_${batchSuffix}`,
                    createdAt: item.createdAt || nowIso
                });
            });
            if (completeItems.length === 0) return null;
            return { ...activeProj, glossary: [...completeItems, ...activeProj.glossary] };
        };

        let updatedToSave: StoryProject | null = null;
        setProjects(prev => {
            const idx = prev.findIndex(p => p.id === activeProjectId);
            if (idx === -1) return prev;
            const updated = applyAddBatch(prev[idx]);
            if (!updated) return prev;
            updatedToSave = updated;

            const next = [...prev];
            next[idx] = updated;
            projectsRef.current = next;
            return next;
        });
        if (!updatedToSave) {
            // React 19 defers functional state updaters; mirror existing fallback pattern so IndexedDB save runs.
            const refProj = projectsRef.current.find(p => p.id === activeProjectId);
            if (refProj) {
                const fallbackUpdated = applyAddBatch(refProj);
                if (fallbackUpdated) {
                    updatedToSave = fallbackUpdated;
                    projectsRef.current = projectsRef.current.map(p => p.id === activeProjectId ? fallbackUpdated : p);
                }
            }
        }
        if (updatedToSave) {
            enqueueProjectSave(updatedToSave);
        }
    }, [activeProjectId, setProjects]);

    const handleUpdateGlossaryItem = useCallback((id: string, updatedItem: GlossaryItem) => {
        let updatedToSave: StoryProject | null = null;
        setProjects(prev => {
            const idx = prev.findIndex(p => p.id === activeProjectId);
            if (idx === -1) return prev;
            const activeProj = prev[idx];

            const updatedGlossary = activeProj.glossary.map(item => item.id === id ? updatedItem : item);
            const updated: StoryProject = { ...activeProj, glossary: updatedGlossary };
            updatedToSave = updated;

            const next = [...prev];
            next[idx] = updated;
            projectsRef.current = next;
            return next;
        });
        if (updatedToSave) {
            enqueueProjectSave(updatedToSave);
        }
    }, [activeProjectId, setProjects]);

    const handleDeleteGlossaryItem = useCallback((id: string) => {
        let updatedToSave: StoryProject | null = null;
        setProjects(prev => {
            const idx = prev.findIndex(p => p.id === activeProjectId);
            if (idx === -1) return prev;
            const activeProj = prev[idx];

            const updatedGlossary = activeProj.glossary.filter(item => item.id !== id);
            const updated: StoryProject = { ...activeProj, glossary: updatedGlossary };
            updatedToSave = updated;

            const next = [...prev];
            next[idx] = updated;
            projectsRef.current = next;
            return next;
        });
        if (updatedToSave) {
            enqueueProjectSave(updatedToSave);
        }
    }, [activeProjectId, setProjects]);

    const handleMergeGlossaryItems = useCallback((
        primaryId: string,
        mergedPayload: Partial<GlossaryItem>,
        idsToDelete: string[]
    ) => {
        let updatedToSave: StoryProject | null = null;
        setProjects(prev => {
            const idx = prev.findIndex(p => p.id === activeProjectId);
            if (idx === -1) return prev;
            const activeProj = prev[idx];

            const updatedGlossary = activeProj.glossary.map(item => {
                if (item.id === primaryId) {
                    return {
                        ...item,
                        ...mergedPayload
                    } as GlossaryItem;
                }
                return item;
            }).filter(item => !idsToDelete.includes(item.id));

            const updated: StoryProject = { ...activeProj, glossary: updatedGlossary };
            updatedToSave = updated;

            const next = [...prev];
            next[idx] = updated;
            projectsRef.current = next;
            return next;
        });
        if (updatedToSave) {
            enqueueProjectSave(updatedToSave);
        }
    }, [activeProjectId, setProjects]);

    const handleDeleteChapterHistory = useCallback(async (chapId: string) => {
        const currentProjects = projectsRef.current;
        const activeProj = currentProjects.find(p => p.id === activeProjectId);
        if (!activeProj) return;

        const chapterMeta = activeProj.chapters.find(c => c.id === chapId);
        if (!chapterMeta) return;

        // 0. Await in-flight project writes to settle before capturing backup snapshot
        if (activeProjectId) {
            await waitForQueueIdle(activeProjectId);
        }

        let fullChapter: Chapter | null = null;
        let backedUpCrdt: any = null;

        const effectiveProjectId = activeProjectId || undefined;
        await runInProjectExclusiveSection(effectiveProjectId || '', async () => {
            // 1. Back up full chapter data and CRDT state
            const [chapterRes, crdtRes] = await Promise.all([
                getChapterFromDB(chapId),
                getCrdtState(chapId, activeProjectId),
            ]);
            fullChapter = chapterRes;
            backedUpCrdt = crdtRes;
            if (!fullChapter) return;

            // 2. Perform deletion
            await deleteChapterFromDB(chapId, effectiveProjectId);
        });

        if (!fullChapter) return;
        const chapterToRestore = fullChapter;

        const oldProjects = [...currentProjects];

        let updatedToSave: StoryProject | null = null;
        setProjects(prev => {
            const idx = prev.findIndex(p => p.id === activeProjectId);
            if (idx === -1) return prev;
            const targetProj = prev[idx];

            const updatedChapters = targetProj.chapters.filter(c => c.id !== chapId);
            const updatedReviewQueue = targetProj.reviewQueue !== undefined
                ? removeReviewEntries(targetProj.reviewQueue, [chapId])
                : undefined;
            const updatedQueueState = targetProj.translationQueueState
                ? {
                    ...targetProj.translationQueueState,
                    queueIds: (targetProj.translationQueueState.queueIds || []).filter(id => id !== chapId),
                    failedIds: (targetProj.translationQueueState.failedIds || []).filter(id => id !== chapId),
                }
                : undefined;
            const updated: StoryProject = {
                ...targetProj,
                chapters: updatedChapters,
                ...(updatedReviewQueue !== undefined ? { reviewQueue: updatedReviewQueue } : {}),
                ...(updatedQueueState ? { translationQueueState: updatedQueueState } : {}),
            };
            updatedToSave = updated;

            const next = [...prev];
            next[idx] = updated;
            projectsRef.current = next;
            return next;
        });
        if (updatedToSave) {
            await enqueueProjectSave(updatedToSave);
        }

        // 3. Show undoable toast
        showToast({
            message: `Đã xóa chương "${chapterMeta.title}" khỏi lịch sử dịch.`,
            type: 'info',
            onUndo: async () => {
                // Restore in IndexedDB
                await saveChapterToDB(chapterToRestore);
                if (backedUpCrdt) {
                    await saveCrdtState(backedUpCrdt);
                }
                await enqueueProjectSave(activeProj);
                // Restore in React state
                setProjects(oldProjects);
                showToast({
                    message: `Đã khôi phục chương "${chapterMeta.title}" thành công.`,
                    type: 'success'
                });
            }
        });
    }, [activeProjectId, setProjects, showToast]);

    const handleAddToPendingGlossary = useCallback((item: PendingGlossaryItem) => {
        let updatedToSave: StoryProject | null = null;
        setProjects(prev => {
            const idx = prev.findIndex(p => p.id === activeProjectId);
            if (idx === -1) return prev;
            const activeProj = prev[idx];

            const updated: StoryProject = { ...activeProj, pendingGlossary: [...(activeProj.pendingGlossary || []), item] };
            updatedToSave = updated;

            const next = [...prev];
            next[idx] = updated;
            projectsRef.current = next;
            return next;
        });
        if (updatedToSave) {
            enqueueProjectSave(updatedToSave);
        }
    }, [activeProjectId, setProjects]);

    const handleConfirmPendingItem = useCallback((pendingId: string, override?: Partial<GlossaryItem>) => {
        if (!activeProjectId) return;
        const currentProj = projectsRef.current.find(p => p.id === activeProjectId);
        const pendingFromRef = currentProj
            ? (currentProj.pendingGlossary || []).find(p => p.id === pendingId)
            : undefined;
        if (!currentProj || !pendingFromRef) return;

        const candidateChineseFromRef = (override?.chinese ?? pendingFromRef.chinese ?? '').trim();
        if (!candidateChineseFromRef || currentProj.glossary.some(g => isHanEquivalent(g.chinese, candidateChineseFromRef))) {
            return;
        }

        const confirmedId = 'glo_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
        const createdAt = new Date().toISOString();
        const buildConfirmed = (pendingItem: PendingGlossaryItem): GlossaryItem => {
            const candidateChinese = (override?.chinese ?? pendingItem.chinese ?? '').trim();
            const isPinned = override?.isPinned ?? pendingItem.isPinned;
            const characterProfile = override?.characterProfile ?? pendingItem.characterProfile;
            const sourceChapterId = override?.sourceChapterId ?? pendingItem.sourceChapterId;
            return {
                id: confirmedId,
                chinese: candidateChinese,
                pinyin: override?.pinyin ?? pendingItem.pinyin ?? '',
                vietnamese: override?.vietnamese ?? pendingItem.vietnamese ?? '',
                type: override?.type ?? pendingItem.type ?? 'other',
                note: override?.note ?? pendingItem.note ?? '',
                ...(isPinned !== undefined ? { isPinned } : {}),
                ...(characterProfile !== undefined ? { characterProfile } : {}),
                ...(sourceChapterId !== undefined ? { sourceChapterId } : {}),
                createdAt
            };
        };

        const fallbackUpdated: StoryProject = {
            ...currentProj,
            glossary: [buildConfirmed(pendingFromRef), ...currentProj.glossary],
            pendingGlossary: (currentProj.pendingGlossary || []).filter(p => p.id !== pendingId)
        };

        let updatedToSave: StoryProject | null = null;
        setProjects(prev => {
            const idx = prev.findIndex(p => p.id === activeProjectId);
            if (idx === -1) return prev;
            const activeProj = prev[idx];

            const pendingItem = (activeProj.pendingGlossary || []).find(p => p.id === pendingId);
            if (!pendingItem) return prev;

            const candidateChinese = (override?.chinese ?? pendingItem.chinese ?? '').trim();
            if (!candidateChinese || activeProj.glossary.some(g => isHanEquivalent(g.chinese, candidateChinese))) {
                return prev;
            }

            const updated: StoryProject = {
                ...activeProj,
                glossary: [buildConfirmed(pendingItem), ...activeProj.glossary],
                pendingGlossary: (activeProj.pendingGlossary || []).filter(p => p.id !== pendingId)
            };
            updatedToSave = updated;

            const next = [...prev];
            next[idx] = updated;
            projectsRef.current = next;
            return next;
        });
        if (!updatedToSave) {
            projectsRef.current = projectsRef.current.map(p => p.id === activeProjectId ? fallbackUpdated : p);
        }
        enqueueProjectSave(updatedToSave ?? fallbackUpdated);
    }, [activeProjectId, setProjects]);

    const handleDiscardPendingItem = useCallback((pendingId: string) => {
        let updatedToSave: StoryProject | null = null;
        setProjects(prev => {
            const idx = prev.findIndex(p => p.id === activeProjectId);
            if (idx === -1) return prev;
            const activeProj = prev[idx];

            const updated: StoryProject = {
                ...activeProj,
                pendingGlossary: (activeProj.pendingGlossary || []).filter(p => p.id !== pendingId)
            };
            updatedToSave = updated;

            const next = [...prev];
            next[idx] = updated;
            projectsRef.current = next;
            return next;
        });
        if (updatedToSave) {
            enqueueProjectSave(updatedToSave);
        }
    }, [activeProjectId, setProjects]);

    const handleDiscardPendingItems = useCallback((pendingIds: string[]) => {
        if (!pendingIds || pendingIds.length === 0 || !activeProjectId) return;
        const idSet = new Set(pendingIds);
        const currentProj = projectsRef.current.find(p => p.id === activeProjectId);
        const currentPendingFromRef = currentProj?.pendingGlossary || [];
        const nextPendingFromRef = currentPendingFromRef.filter(p => !idSet.has(p.id));
        if (!currentProj || nextPendingFromRef.length === currentPendingFromRef.length) {
            return;
        }
        const fallbackUpdated: StoryProject = {
            ...currentProj,
            pendingGlossary: nextPendingFromRef
        };
        let updatedToSave: StoryProject | null = null;
        setProjects(prev => {
            const idx = prev.findIndex(p => p.id === activeProjectId);
            if (idx === -1) return prev;
            const activeProj = prev[idx];
            const currentPending = activeProj.pendingGlossary || [];
            const nextPending = currentPending.filter(p => !idSet.has(p.id));
            if (nextPending.length === currentPending.length) return prev;

            const updated: StoryProject = {
                ...activeProj,
                pendingGlossary: nextPending
            };
            updatedToSave = updated;

            const next = [...prev];
            next[idx] = updated;
            projectsRef.current = next;
            return next;
        });
        if (!updatedToSave) {
            projectsRef.current = projectsRef.current.map(p => p.id === activeProjectId ? fallbackUpdated : p);
        }
        enqueueProjectSave(updatedToSave ?? fallbackUpdated);
    }, [activeProjectId, setProjects]);

    const handleResetChapters = useCallback(async (projectId: string, chapIds: string[]) => {
        const backedUpChapters: Chapter[] = [];
        for (const chapId of chapIds) {
            const chap = await getChapterFromDB(chapId);
            if (chap) {
                backedUpChapters.push(chap);
            }
        }

        if (backedUpChapters.length === 0) return;

        // 1. Perform reset on IndexedDB chapters
        const resetChaptersList = backedUpChapters.map(chap => ({
            ...chap,
            rawTranslation: '',
            polishedTranslation: '',
            translatedLines: [],
            status: 'not_started' as const,
            updatedAt: new Date().toISOString()
        }));
        await saveChaptersToDB(resetChaptersList);

        const currentProjects = projectsRef.current;
        const oldProjects = [...currentProjects];

        // 2. Perform reset on React state
        let updatedToSave: StoryProject | null = null;
        setProjects(prev => {
            const idx = prev.findIndex(p => p.id === projectId);
            if (idx === -1) return prev;
            const targetProj = prev[idx];

            const updatedChapters = targetProj.chapters.map(c => {
                if (chapIds.includes(c.id)) {
                    return {
                        ...c,
                        status: 'not_started' as const,
                        updatedAt: new Date().toISOString()
                    };
                }
                return c;
            });
            const resetSet = new Set(chapIds);
            const updatedReviewQueue = targetProj.reviewQueue !== undefined
                ? removeReviewEntries(targetProj.reviewQueue, resetSet)
                : undefined;
            const updatedQueueState = targetProj.translationQueueState
                ? {
                    ...targetProj.translationQueueState,
                    failedIds: (targetProj.translationQueueState.failedIds || []).filter(id => !resetSet.has(id)),
                }
                : undefined;
            const updatedProj: StoryProject = {
                ...targetProj,
                chapters: updatedChapters,
                ...(updatedReviewQueue !== undefined ? { reviewQueue: updatedReviewQueue } : {}),
                ...(updatedQueueState ? { translationQueueState: updatedQueueState } : {}),
            };
            updatedToSave = updatedProj;

            const next = [...prev];
            next[idx] = updatedProj;
            projectsRef.current = next;
            return next;
        });

        if (updatedToSave) {
            await enqueueProjectSave(updatedToSave);
        }

        // 3. Show undoable toast
        const count = chapIds.length;
        showToast({
            message: `Đã reset ${count} chương về trạng thái bản gốc tiếng Trung.`,
            type: 'info',
            onUndo: async () => {
                // Restore all chapters in IndexedDB
                await saveChaptersToDB(backedUpChapters);
                // Restore in React state
                setProjects(oldProjects);
                const oldProj = oldProjects.find(p => p.id === projectId);
                if (oldProj) {
                    await enqueueProjectSave(oldProj);
                }
                showToast({
                    message: `Đã khôi phục hoàn chỉnh bản dịch cho ${count} chương.`,
                    type: 'success'
                });
            }
        });
    }, [setProjects, showToast]);

    return {
        projects,
        activeProjectId,
        activeProject,
        isLoading,
        handleUpdateProject,
        handleSelectProject,
        handleDeleteProject,
        handleCreateProject,
        handleAddGlossaryItem,
        handleAddGlossaryItems,
        handleUpdateGlossaryItem,
        handleDeleteGlossaryItem,
        handleMergeGlossaryItems,
        handleDeleteChapterHistory,
        handleAddToPendingGlossary,
        handleConfirmPendingItem,
        handleDiscardPendingItem,
        handleDiscardPendingItems,
        handleResetChapters,
        reloadProjects
    };
}
