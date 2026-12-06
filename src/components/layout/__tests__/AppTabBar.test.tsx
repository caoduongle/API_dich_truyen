// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AppTabBar, AppTabBarProps } from '../AppTabBar';
import { I18nProvider } from '../../../i18n/I18nContext';
import { PendingGlossaryItem, StoryProject } from '../../../types';

vi.mock('../../../hooks/useScrollOverflow', () => ({
  useScrollOverflow: () => ({
    containerRef: { current: null },
    canScrollLeft: false,
    canScrollRight: false,
    checkOverflow: vi.fn(),
    scrollToElement: vi.fn(),
    scrollByOffset: vi.fn(),
    scrollLeftAction: vi.fn(),
    scrollRightAction: vi.fn(),
  }),
}));

function makePending(id: string, chinese = '萧炎'): PendingGlossaryItem {
  return {
    id,
    chinese,
    pinyin: 'Tiêu Viêm',
    vietnamese: 'Tiêu Viêm',
    type: 'character',
    note: '',
    reason: 'Duplicate Chinese',
    importedAt: '2026-12-01T00:00:00.000Z',
    needsReview: false,
  };
}

function makeProject(pendingGlossary: PendingGlossaryItem[]): StoryProject {
  return {
    id: 'proj_tab_test',
    title: 'Test Story',
    author: 'Author',
    description: '',
    genre: 'Tiên Hiệp',
    tone: 'Trang nghiêm',
    glossary: [],
    pendingGlossary,
    chapters: [],
    createdAt: '2026-12-01T00:00:00.000Z',
  };
}

function mountTabBar(props: Partial<AppTabBarProps> & { activeProject: StoryProject | null }) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  const fullProps: AppTabBarProps = {
    activeTab: props.activeTab ?? 'translate',
    onSwitchTab: props.onSwitchTab ?? vi.fn(),
    activeProject: props.activeProject,
    projectsCount: props.projectsCount ?? 1,
    isAutoTranslating: props.isAutoTranslating ?? false,
  };

  act(() => {
    root.render(
      <I18nProvider>
        <AppTabBar {...fullProps} />
      </I18nProvider>
    );
  });

  return {
    container,
    rerender: (next: Partial<AppTabBarProps>) => {
      act(() => {
        root.render(
          <I18nProvider>
            <AppTabBar {...fullProps} {...next} />
          </I18nProvider>
        );
      });
    },
    unmount: () => {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

describe('AppTabBar pending glossary badge (Feature 176)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem('ai_translator_i18n_lang', 'vi');
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  });

  it('counts unique pendingGlossary ids on the glossary tab badge and hides badge when count is 0', () => {
    const view = mountTabBar({
      activeProject: makeProject([
        makePending('p1', '甲'),
        makePending('p2', '乙'),
        makePending('p1', '甲-dup'),
      ]),
    });

    const glossaryTab = view.container.querySelector('#tab-glossary') as HTMLButtonElement;
    expect(glossaryTab.textContent).toContain('2 chờ');
    expect(glossaryTab.textContent).not.toContain('3 chờ');

    view.rerender({ activeProject: makeProject([]) });
    expect(glossaryTab.textContent).not.toContain('chờ');

    view.unmount();
  });

  it('scrolls to #review-queue-section only when switching from another tab with pendingCount > 0 (supporting rAF lazy mount)', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    const onSwitchTab = vi.fn();
    const view = mountTabBar({
      activeTab: 'translate',
      onSwitchTab,
      activeProject: makeProject([makePending('p1', '甲')]),
    });

    const glossaryTab = view.container.querySelector('#tab-glossary') as HTMLButtonElement;
    act(() => {
      glossaryTab.click();
    });
    expect(onSwitchTab).toHaveBeenCalledWith('glossary');
    expect(rafCallbacks.length).toBeGreaterThan(0);

    // Frame 1: #review-queue-section does not exist yet -> schedules next frame
    act(() => {
      const cb = rafCallbacks.shift()!;
      cb(16);
    });
    expect(rafCallbacks.length).toBe(1);

    // Mount #review-queue-section before frame 2
    const section = document.createElement('div');
    section.id = 'review-queue-section';
    const scrollIntoViewMock = vi.fn();
    section.scrollIntoView = scrollIntoViewMock;
    document.body.appendChild(section);

    act(() => {
      const cb = rafCallbacks.shift()!;
      cb(32);
    });
    expect(scrollIntoViewMock).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });

    // Clicking again while already on glossary tab must NOT scroll
    scrollIntoViewMock.mockClear();
    view.rerender({ activeTab: 'glossary' });
    act(() => {
      glossaryTab.click();
    });
    expect(rafCallbacks).toHaveLength(0);
    expect(scrollIntoViewMock).not.toHaveBeenCalled();

    // Switching from another tab when pendingCount === 0 must NOT scroll
    view.rerender({ activeTab: 'translate', activeProject: makeProject([]) });
    act(() => {
      glossaryTab.click();
    });
    expect(rafCallbacks).toHaveLength(0);
    expect(scrollIntoViewMock).not.toHaveBeenCalled();

    section.remove();
    rafSpy.mockRestore();
    cancelSpy.mockRestore();
    view.unmount();
  });

  it('shows pending badge in More menu and scrolls to #review-queue-section when selecting glossary from More menu', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    const onSwitchTab = vi.fn();
    const view = mountTabBar({
      activeTab: 'translate',
      onSwitchTab,
      activeProject: makeProject([makePending('p1', '甲'), makePending('p2', '乙')]),
    });

    const moreBtn = view.container.querySelector('#nav-more-menu-btn') as HTMLButtonElement;
    act(() => {
      moreBtn.click();
    });

    const menuItems = Array.from(view.container.querySelectorAll('[role="menuitem"]')) as HTMLButtonElement[];
    const glossaryMenuItem = menuItems.find((item) => item.textContent?.includes('2 chờ'));
    expect(glossaryMenuItem).toBeDefined();

    const section = document.createElement('div');
    section.id = 'review-queue-section';
    const scrollIntoViewMock = vi.fn();
    section.scrollIntoView = scrollIntoViewMock;
    document.body.appendChild(section);

    act(() => {
      glossaryMenuItem!.click();
    });
    expect(onSwitchTab).toHaveBeenCalledWith('glossary');
    expect(rafCallbacks.length).toBeGreaterThan(0);

    act(() => {
      const cb = rafCallbacks.shift()!;
      cb(16);
    });
    expect(scrollIntoViewMock).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });

    section.remove();
    rafSpy.mockRestore();
    cancelSpy.mockRestore();
    view.unmount();
  });
});
