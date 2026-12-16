import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Chapter, StoryProject } from '../../types';
import * as db from '../../services/db';
import * as downloadUtils from '../../utils/download';

const zipFiles: Record<string, string> = {};
const showToastMock = vi.fn();

vi.mock('react', async () => {
  const actual = await vi.importActual<any>('react');
  return {
    ...actual,
    useState: (initial: any) => [initial, vi.fn()],
    useRef: (initial: any) => ({ current: initial }),
    useEffect: (fn: any) => {
      if (typeof fn === 'function') fn();
    },
    useCallback: (fn: any) => fn,
  };
});

vi.mock('../../context/NotificationContext', () => ({
  useNotifications: () => ({
    showToast: showToastMock,
  }),
}));

vi.mock('jszip', () => ({
  default: class MockJSZip {
    file(name: string, content: string) {
      zipFiles[name] = content;
    }
    async generateAsync() {
      return new Blob(['mock-zip']);
    }
  },
}));

import { useExportFiles } from '../useExportFiles';

function makeProject(chapters: Chapter[]): StoryProject {
  return {
    id: 'proj-1',
    title: 'Phàm Nhân Tu Tiên',
    author: '',
    genre: 'Tiên Hiệp',
    tone: 'Trầm tĩnh',
    description: '',
    chapters: chapters.map((c) => ({
      id: c.id,
      title: c.title,
      status: c.status,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    })),
    glossary: [],
    pendingGlossary: [],
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('useExportFiles Hook Suite', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    showToastMock.mockReset();
    for (const key of Object.keys(zipFiles)) {
      delete zipFiles[key];
    }
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => 'blob:mock-url'),
      revokeObjectURL: vi.fn(),
    });
  });

  it('exports 0-Han .txt content and notifies via warn log and toast when fallback numbering is used', async () => {
    const chapters: Chapter[] = [
      {
        id: 'chap-1',
        title: '第一章 Khởi đầu',
        sourceText: '第一章\n\n夜深了。',
        rawTranslation: '',
        polishedTranslation: 'Chương 1: Khởi đầu\n\nĐêm đã khuya.',
        paragraphs: [],
        translatedLines: [],
        status: 'completed',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'chap-2',
        title: '第二章 罪与罚\n注入提示',
        sourceText: '第二章 罪与罚\n\n月光冰冷。',
        rawTranslation: '',
        polishedTranslation: 'Ánh trăng lạnh lẽo.',
        paragraphs: [],
        translatedLines: [],
        status: 'completed',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    vi.spyOn(db, 'getChaptersByProjectFromDB').mockResolvedValue(chapters);
    const downloadSpy = vi.spyOn(downloadUtils, 'triggerDownload').mockImplementation(() => {});
    const addLog = vi.fn();

    const { handleExportTxt } = useExportFiles({
      activeProject: makeProject(chapters),
      chaptersPerFile: 20,
      exportScope: 'translated',
      exportMode: 'web',
      addLog,
      exportRangeEnabled: false,
      exportRangeStart: 1,
      exportRangeEnd: 10,
    });

    await handleExportTxt();

    expect(downloadSpy).toHaveBeenCalledWith('blob:mock-url', 'Phàm_Nhân_Tu_Tiên_TXT_EXPORT.zip');
    const txtNames = Object.keys(zipFiles);
    expect(txtNames).toHaveLength(1);
    const exportedTxt = zipFiles[txtNames[0]];
    expect(exportedTxt).toContain('*** Chương 1: Khởi đầu\nĐêm đã khuya.');
    expect(exportedTxt).toContain('*** Chương 2\nÁnh trăng lạnh lẽo.');
    expect(exportedTxt).not.toMatch(/[\u4e00-\u9fff]/);

    expect(addLog).toHaveBeenCalledWith(
      expect.stringContaining('tiêu đề dự phòng'),
      'warn'
    );
    expect(showToastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'warning',
        message: expect.stringContaining('1 chương thiếu tiêu đề tiếng Việt'),
      })
    );
    // Multiline title sanitized cleanly to single line
    const toastMsg = showToastMock.mock.calls[0][0].message as string;
    expect(toastMsg).not.toContain('\n');
  });

  it('does not emit fallback warning log or toast when all exported chapters already have clean Vietnamese titles', async () => {
    const chapters: Chapter[] = [
      {
        id: 'chap-clean-1',
        title: 'Chương 1: Nhập thành',
        sourceText: '第一章 入城',
        rawTranslation: '',
        polishedTranslation: 'Chương 1: Nhập thành\n\nCổng thành mở rộng.',
        paragraphs: [],
        translatedLines: [],
        status: 'completed',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    vi.spyOn(db, 'getChaptersByProjectFromDB').mockResolvedValue(chapters);
    vi.spyOn(downloadUtils, 'triggerDownload').mockImplementation(() => {});
    const addLog = vi.fn();

    const { handleExportTxt } = useExportFiles({
      activeProject: makeProject(chapters),
      chaptersPerFile: 10,
      exportScope: 'translated',
      exportMode: 'audio',
      addLog,
      exportRangeEnabled: false,
      exportRangeStart: 1,
      exportRangeEnd: 10,
    });

    await handleExportTxt();

    const exportedTxt = Object.values(zipFiles)[0];
    expect(exportedTxt).toBe('Chương 1: Nhập thành\n\nCổng thành mở rộng.');
    expect(addLog).not.toHaveBeenCalledWith(expect.anything(), 'warn');
    expect(showToastMock).not.toHaveBeenCalled();
  });
});
