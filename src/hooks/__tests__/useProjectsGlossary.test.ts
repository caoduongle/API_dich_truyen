// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useProjects } from '../useProjects';
import { StoryProject } from '../../types';

const mockShowToast = vi.fn();
const mockGetProjectsFromDB = vi.fn();
const mockEnqueueProjectSave = vi.fn();

vi.mock('../../services/db', () => ({
  getProjectsFromDB: (...args: any[]) => mockGetProjectsFromDB(...args),
  saveProjectToDB: vi.fn().mockResolvedValue(undefined),
  deleteProjectFromDB: vi.fn().mockResolvedValue(undefined),
  saveChapterToDB: vi.fn().mockResolvedValue(undefined),
  deleteChapterFromDB: vi.fn().mockResolvedValue(undefined),
  getChapterFromDB: vi.fn().mockResolvedValue(null),
  getChaptersByProjectFromDB: vi.fn().mockResolvedValue([]),
  saveChaptersToDB: vi.fn().mockResolvedValue(undefined),
  getCrdtStatesByProject: vi.fn().mockResolvedValue([]),
  saveCrdtStates: vi.fn().mockResolvedValue(undefined),
  getCrdtState: vi.fn().mockResolvedValue(null),
  saveCrdtState: vi.fn().mockResolvedValue(undefined),
  isProjectInExclusiveSection: () => false,
}));

vi.mock('../../services/projectStorageQueue', () => ({
  enqueueProjectSave: (...args: any[]) => mockEnqueueProjectSave(...args),
  waitForQueueIdle: vi.fn().mockResolvedValue(undefined),
  runInProjectExclusiveSection: vi.fn((_id: string, fn: () => any) => fn()),
}));

vi.mock('../../context/NotificationContext', () => ({
  useNotifications: () => ({ showToast: mockShowToast }),
}));

describe('useProjects glossary deduplication (canonical Chinese only)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
  });

  async function mountProjectsHook(initialProject: StoryProject) {
    mockGetProjectsFromDB.mockResolvedValue([initialProject]);
    let latest!: ReturnType<typeof useProjects>;

    function Harness() {
      latest = useProjects();
      return null;
    }

    const container = document.createElement('div');
    const root = createRoot(container);
    await act(async () => {
      root.render(React.createElement(Harness));
      await Promise.resolve();
      await Promise.resolve();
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

  it('preserves distinct Chinese terms sharing Vietnamese meaning in handleAddGlossaryItems and deduplicates canonical Han / whitespace variants', async () => {
    const proj: StoryProject = {
      id: 'proj_syn_batch',
      title: 'Đài Phát Thanh',
      author: 'Tester',
      genre: 'Linh Dị',
      tone: 'U ám',
      description: '',
      glossary: [
        { id: 'g1', chinese: '陈怡欣', pinyin: 'Trần Di Hân', vietnamese: 'Trần Di Hân', type: 'character', note: '' },
      ],
      pendingGlossary: [],
      chapters: [],
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const hook = await mountProjectsHook(proj);

    act(() => {
      hook.current.handleAddGlossaryItems([
        { chinese: '陈欣怡', pinyin: 'Trần Di Hân', vietnamese: 'Trần Di Hân', type: 'character', note: 'RAW typo' },
        { chinese: '陈 怡欣', pinyin: 'Trần Di Hân', vietnamese: 'Trần Di Hân', type: 'character', note: 'Whitespace dup' },
        { chinese: '地狱火霰弹枪', pinyin: 'Địa Ngục Hỏa', vietnamese: 'Súng shotgun Địa Ngục Hỏa', type: 'term', note: '' },
        { chinese: '地狱火散弹枪', pinyin: 'Địa Ngục Hỏa', vietnamese: 'Súng shotgun Địa Ngục Hỏa', type: 'term', note: '' },
        { chinese: '猫脸老太太', pinyin: 'Bà lão mặt mèo', vietnamese: 'Bà lão mặt mèo', type: 'character', note: '' },
        { chinese: '猫脸老太', pinyin: 'Bà lão mặt mèo', vietnamese: 'Bà lão mặt mèo', type: 'character', note: '' },
        { chinese: '燕回鸿', pinyin: 'Yến Hồi Hồng', vietnamese: 'Yến Hồi Hồng', type: 'character', note: '' },
        { chinese: '烟灰后果', pinyin: 'Yến Hồi Hồng', vietnamese: 'Yến Hồi Hồng', type: 'character', note: '' },
        { chinese: '燕回鴻', pinyin: 'Yến Hồi Hồng', vietnamese: 'Yến Hồi Hồng', type: 'character', note: 'Traditional dup' },
      ]);
    });

    const chineseList = hook.current.activeProject?.glossary.map((g) => g.chinese) ?? [];
    expect(chineseList).toHaveLength(8);
    expect(chineseList).toContain('陈欣怡');
    expect(chineseList).toContain('地狱火霰弹枪');
    expect(chineseList).toContain('地狱火散弹枪');
    expect(chineseList).toContain('猫脸老太太');
    expect(chineseList).toContain('猫脸老太');
    expect(chineseList).toContain('燕回鸿');
    expect(chineseList).toContain('烟灰后果');
    expect(chineseList).not.toContain('陈 怡欣');
    expect(chineseList).not.toContain('燕回鴻');
    expect(mockEnqueueProjectSave).toHaveBeenCalledTimes(1);

    hook.unmount();
  });

  it('allows distinct Chinese with same Vietnamese in handleAddGlossaryItem(force=false) and preserves force=true exact check', async () => {
    const proj: StoryProject = {
      id: 'proj_syn_single',
      title: 'Test Single',
      author: 'Tester',
      genre: 'Linh Dị',
      tone: 'U ám',
      description: '',
      glossary: [
        { id: 'g1', chinese: '猫脸老太太', pinyin: 'Bà lão mặt mèo', vietnamese: 'Bà lão mặt mèo', type: 'character', note: '' },
      ],
      pendingGlossary: [],
      chapters: [],
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const hook = await mountProjectsHook(proj);

    // Distinct Chinese, identical Vietnamese -> MUST be added
    act(() => {
      hook.current.handleAddGlossaryItem({
        chinese: '猫脸老太',
        pinyin: 'Bà lão mặt mèo',
        vietnamese: 'Bà lão mặt mèo',
        type: 'character',
        note: 'Rút gọn',
      });
    });
    expect(hook.current.activeProject?.glossary).toHaveLength(2);

    // Internal whitespace duplicate with force=false -> MUST be rejected
    act(() => {
      hook.current.handleAddGlossaryItem({
        chinese: '猫脸 老太太',
        pinyin: 'Bà lão mặt mèo',
        vietnamese: 'Bà lão mặt mèo',
        type: 'character',
        note: 'Space dup',
      });
    });
    expect(hook.current.activeProject?.glossary).toHaveLength(2);

    // Exact mismatch with force=true -> MUST be allowed
    act(() => {
      hook.current.handleAddGlossaryItem(
        {
          chinese: '貓臉老太太',
          pinyin: 'Bà lão mặt mèo',
          vietnamese: 'Bà lão mặt mèo',
          type: 'character',
          note: 'Forced variant',
        },
        true
      );
    });
    expect(hook.current.activeProject?.glossary).toHaveLength(3);

    hook.unmount();
  });
});
