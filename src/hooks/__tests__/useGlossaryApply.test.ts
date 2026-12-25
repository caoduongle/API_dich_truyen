import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useGlossaryApply } from '../useGlossaryApply';
import { StoryProject, GlossaryItem } from '../../types';

// Mock dependencies
vi.mock('../../services/db', () => ({
  getChaptersByProjectFromDB: vi.fn(),
  saveChapterToDB: vi.fn(),
  saveChaptersToDB: vi.fn(),
}));

vi.mock('../../context/NotificationContext', () => ({
  useNotifications: () => ({
    showToast: vi.fn(),
  }),
}));

let mockState = {
  isApplyingGlossary: false,
  applyGlossaryResult: null as any,
};

const mockSetIsApplying = vi.fn((val) => {
  mockState.isApplyingGlossary = typeof val === 'function' ? val(mockState.isApplyingGlossary) : val;
});

const mockSetApplyGlossaryResult = vi.fn((val) => {
  mockState.applyGlossaryResult = typeof val === 'function' ? val(mockState.applyGlossaryResult) : val;
});

let refCurrent: any = null;

vi.mock('react', () => {
  return {
    useState: (initial: any) => {
      if (typeof initial === 'boolean') {
        return [mockState.isApplyingGlossary, mockSetIsApplying];
      } else {
        return [mockState.applyGlossaryResult, mockSetApplyGlossaryResult];
      }
    },
    useEffect: (fn: any) => fn(),
    useCallback: (fn: any) => fn,
    useRef: (initial: any) => {
      if (refCurrent === null) {
        refCurrent = initial;
      }
      return {
        get current() {
          return refCurrent;
        },
        set current(val) {
          refCurrent = val;
        }
      };
    },
    startTransition: (fn: any) => fn(),
  };
});

describe('useGlossaryApply - Glossary application hook', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        refCurrent = null;
        mockState.isApplyingGlossary = false;
        mockState.applyGlossaryResult = null;
    });

    it('should replace both primary Chinese and its variants in the source text', async () => {
        const glossary: GlossaryItem[] = [
            {
                id: 'glo_1',
                chinese: '万剑归宗',
                pinyin: '',
                variants: ['萬劍歸宗'],
                vietnamese: 'Vạn Kiếm Quy Tông',
                type: 'term',
                note: '',
            }
        ];

        const activeProject: StoryProject = {
            id: 'proj_1',
            title: 'Test Proj',
            author: '',
            genre: '',
            tone: '',
            description: '',
            glossary,
            pendingGlossary: [],
            chapters: [
                {
                    id: 'chap_1',
                    title: 'Chương 1',
                    status: 'not_started',
                    createdAt: '',
                    updatedAt: '',
                }
            ],
            createdAt: '',
        };

        refCurrent = activeProject;

        const dbChapters = [
            {
                id: 'chap_1',
                title: 'Chương 1',
                sourceText: 'Câu 1: 万剑归宗! Câu 2: 萬劍歸宗!',
                rawTranslation: '',
                polishedTranslation: '',
                paragraphs: [],
                translatedLines: [],
                status: 'not_started' as const,
                createdAt: '',
                updatedAt: '',
            }
        ];

        const getChaptersMock = vi.mocked(await import('../../services/db')).getChaptersByProjectFromDB;
        getChaptersMock.mockResolvedValue(dbChapters);

        const saveChaptersMock = vi.mocked(await import('../../services/db')).saveChaptersToDB;
        saveChaptersMock.mockResolvedValue(undefined as any);

        const onUpdateProject = vi.fn();
        const addLog = vi.fn();

        const hook = useGlossaryApply({
            activeProject,
            onUpdateProject,
            applyGlossaryRangeEnabled: false,
            applyGlossaryRangeStart: 1,
            applyGlossaryRangeEnd: 1,
            addLog,
        });

        await hook.handleApplyGlossaryToAllChapters();

        // Verify that saveChaptersToDB was called with the updated sourceText in batch
        expect(saveChaptersMock).toHaveBeenCalled();
        const updatedChapters = saveChaptersMock.mock.calls[0][0];
        expect(updatedChapters[0].processedSourceText).toBe('Câu 1: Vạn Kiếm Quy Tông! Câu 2: Vạn Kiếm Quy Tông!');
        
        // Verify that onUpdateProject was called
        expect(onUpdateProject).toHaveBeenCalled();
    });

    it('should prioritize longer forms (variants) over shorter forms to prevent partial replacement', async () => {
        const glossary: GlossaryItem[] = [
            {
                id: 'glo_1',
                chinese: '剑',
                pinyin: '',
                variants: ['劍'],
                vietnamese: 'Kiếm',
                type: 'term',
                note: '',
            },
            {
                id: 'glo_2',
                chinese: '万剑归宗',
                pinyin: '',
                variants: ['萬劍歸宗'],
                vietnamese: 'Vạn Kiếm Quy Tông',
                type: 'term',
                note: '',
            }
        ];

        const activeProject: StoryProject = {
            id: 'proj_1',
            title: 'Test Proj',
            author: '',
            genre: '',
            tone: '',
            description: '',
            glossary,
            pendingGlossary: [],
            chapters: [
                {
                    id: 'chap_1',
                    title: 'Chương 1',
                    status: 'not_started',
                    createdAt: '',
                    updatedAt: '',
                }
            ],
            createdAt: '',
        };

        refCurrent = activeProject;

        const dbChapters = [
            {
                id: 'chap_1',
                title: 'Chương 1',
                sourceText: 'Ta dùng 萬劍歸宗!',
                rawTranslation: '',
                polishedTranslation: '',
                paragraphs: [],
                translatedLines: [],
                status: 'not_started' as const,
                createdAt: '',
                updatedAt: '',
            }
        ];

        const getChaptersMock = vi.mocked(await import('../../services/db')).getChaptersByProjectFromDB;
        getChaptersMock.mockResolvedValue(dbChapters);

        const saveChaptersMock = vi.mocked(await import('../../services/db')).saveChaptersToDB;
        saveChaptersMock.mockResolvedValue(undefined as any);

        const onUpdateProject = vi.fn();
        const addLog = vi.fn();

        const hook = useGlossaryApply({
            activeProject,
            onUpdateProject,
            applyGlossaryRangeEnabled: false,
            applyGlossaryRangeStart: 1,
            applyGlossaryRangeEnd: 1,
            addLog,
        });

        await hook.handleApplyGlossaryToAllChapters();

        expect(saveChaptersMock).toHaveBeenCalled();
        const updatedChapters = saveChaptersMock.mock.calls[0][0];
        expect(updatedChapters[0].processedSourceText).toBe('Ta dùng Vạn Kiếm Quy Tông!');
    });

    it('protects chapter-number prefixes and larger Chinese numerals when glossary contains pure-numeral term 十七', async () => {
        const glossary: GlossaryItem[] = [
            {
                id: 'glo_17',
                chinese: '十七',
                pinyin: 'Mười bảy',
                vietnamese: 'Mười bảy',
                type: 'character',
                note: 'Tên nhân vật',
            }
        ];

        const activeProject: StoryProject = {
            id: 'proj_17',
            title: 'Test 17',
            author: '',
            genre: '',
            tone: '',
            description: '',
            glossary,
            pendingGlossary: [],
            chapters: [
                { id: 'chap_27', title: '第二十七章 十七的秘密', status: 'not_started', createdAt: '', updatedAt: '' },
                { id: 'chap_37', title: '第三十七章 迷雾', status: 'not_started', createdAt: '', updatedAt: '' },
                { id: 'chap_127', title: '第一百二十七章', status: 'not_started', createdAt: '', updatedAt: '' },
            ],
            createdAt: '',
        };

        refCurrent = activeProject;

        const dbChapters = [
            {
                id: 'chap_27',
                title: '第二十七章 十七的秘密',
                sourceText: '第二十七章 十七的秘密\n\n他今年二十七岁，认识十七。',
                rawTranslation: '',
                polishedTranslation: '',
                paragraphs: [],
                translatedLines: [],
                status: 'not_started' as const,
                createdAt: '',
                updatedAt: '',
            },
            {
                id: 'chap_37',
                title: '第三十七章 迷雾',
                sourceText: '第三十七章 迷雾\n\n三十七名守卫站在门口。',
                rawTranslation: '',
                polishedTranslation: '',
                paragraphs: [],
                translatedLines: [],
                status: 'not_started' as const,
                createdAt: '',
                updatedAt: '',
            },
            {
                id: 'chap_127',
                title: '第一百二十七章',
                sourceText: '第一百二十七章\n\n他今年一百二十七岁。',
                rawTranslation: '',
                polishedTranslation: '',
                paragraphs: [],
                translatedLines: [],
                status: 'not_started' as const,
                createdAt: '',
                updatedAt: '',
            },
        ];

        const getChaptersMock = vi.mocked(await import('../../services/db')).getChaptersByProjectFromDB;
        getChaptersMock.mockResolvedValue(dbChapters);
        const saveChaptersMock = vi.mocked(await import('../../services/db')).saveChaptersToDB;
        saveChaptersMock.mockResolvedValue(undefined as any);

        const hook = useGlossaryApply({
            activeProject,
            onUpdateProject: vi.fn(),
            applyGlossaryRangeEnabled: false,
            applyGlossaryRangeStart: 1,
            applyGlossaryRangeEnd: 3,
            addLog: vi.fn(),
        });

        await hook.handleApplyGlossaryToAllChapters();

        // Only chap_27 has standalone 十七 (in subtitle and body); chap_37 and chap_127 must NOT be touched!
        expect(saveChaptersMock).toHaveBeenCalledTimes(1);
        const saved = saveChaptersMock.mock.calls[0][0];
        expect(saved).toHaveLength(1);
        expect(saved[0].id).toBe('chap_27');
        expect(saved[0].processedSourceText).toBe('第二十七章 Mười bảy的秘密\n\n他今年二十七岁，认识Mười bảy。');
    });

    it('clears stale pre-182 corrupted processedSourceText when re-applying glossary produces 0 valid replacements', async () => {
        const glossary: GlossaryItem[] = [
            {
                id: 'glo_17',
                chinese: '十七',
                pinyin: 'Mười bảy',
                vietnamese: 'Mười bảy',
                type: 'character',
                note: 'Tên nhân vật',
            }
        ];

        const activeProject: StoryProject = {
            id: 'proj_17_stale',
            title: 'Test 17 Stale',
            author: '',
            genre: '',
            tone: '',
            description: '',
            glossary,
            pendingGlossary: [],
            chapters: [
                { id: 'chap_27_stale', title: '第二十七章 暗夜', status: 'not_started', createdAt: '', updatedAt: '' },
            ],
            createdAt: '',
        };

        refCurrent = activeProject;

        const dbChapters = [
            {
                id: 'chap_27_stale',
                title: '第二十七章 暗夜',
                sourceText: '第二十七章 暗夜\n\n他今年二十七岁。',
                processedSourceText: '第二Mười bảy章 暗夜\n\n他今年二Mười bảy岁。',
                rawTranslation: '',
                polishedTranslation: '',
                paragraphs: [],
                translatedLines: [],
                status: 'not_started' as const,
                createdAt: '',
                updatedAt: '',
            },
        ];

        const getChaptersMock = vi.mocked(await import('../../services/db')).getChaptersByProjectFromDB;
        getChaptersMock.mockResolvedValue(dbChapters);
        const saveChaptersMock = vi.mocked(await import('../../services/db')).saveChaptersToDB;
        saveChaptersMock.mockResolvedValue(undefined as any);

        const hook = useGlossaryApply({
            activeProject,
            onUpdateProject: vi.fn(),
            applyGlossaryRangeEnabled: false,
            applyGlossaryRangeStart: 1,
            applyGlossaryRangeEnd: 1,
            addLog: vi.fn(),
        });

        await hook.handleApplyGlossaryToAllChapters();

        expect(saveChaptersMock).toHaveBeenCalledTimes(1);
        const saved = saveChaptersMock.mock.calls[0][0];
        expect(saved).toHaveLength(1);
        expect(saved[0].id).toBe('chap_27_stale');
        expect(saved[0].processedSourceText).toBeUndefined();
    });
});
