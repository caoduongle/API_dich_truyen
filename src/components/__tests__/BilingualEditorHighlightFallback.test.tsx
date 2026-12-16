// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import {
  findParagraphLocationInText,
  scrollAndSelectParagraphInTextarea,
} from '../../utils/textareaHighlight';

describe('Paragraph Index Highlight Fallback (Feature 178 / US3)', () => {
  it('finds exact char range for 0-based non-empty paragraph index and clamps to last paragraph when missing at tail', () => {
    const text = [
      'Chương 6: Nhập Thành',
      '',
      'Đoạn một trong chương.',
      'Đoạn hai trong chương.',
      'Đoạn ba trong chương.',
    ].join('\n');

    const loc1 = findParagraphLocationInText(text, 2);
    expect(loc1).not.toBeNull();
    expect(text.slice(loc1!.start, loc1!.end)).toBe('Đoạn hai trong chương.');

    // Out-of-bounds omission at the end falls back cleanly to the last available paragraph
    const locTail = findParagraphLocationInText(text, 10);
    expect(locTail).not.toBeNull();
    expect(text.slice(locTail!.start, locTail!.end)).toBe('Đoạn ba trong chương.');
  });

  it('focuses and selects the target paragraph inside HTMLTextAreaElement when snippet is absent', () => {
    const textarea = document.createElement('textarea');
    textarea.value = [
      'Chương 6: Nhập Thành',
      'Tiêu Viêm bước vào cổng thành.',
      'Lính gác đưa tay ngăn lại.',
    ].join('\n\n');
    document.body.appendChild(textarea);

    const selectSpy = vi.spyOn(textarea, 'setSelectionRange');
    const ok = scrollAndSelectParagraphInTextarea(textarea, 1);

    expect(ok).toBe(true);
    expect(selectSpy).toHaveBeenCalledTimes(1);
    const [start, end] = selectSpy.mock.calls[0] as [number, number];
    expect(textarea.value.slice(start, end)).toBe('Tiêu Viêm bước vào cổng thành.');

    textarea.remove();
  });
});
