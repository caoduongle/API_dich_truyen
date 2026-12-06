import { describe, it, expect } from 'vitest';
import { formatPendingReason } from '../pendingGlossaryReason';
import { PendingGlossaryItem } from '../../types';

describe('formatPendingReason', () => {
  it('maps all 4 standard reasons to Vietnamese labels', () => {
    expect(formatPendingReason({ reason: 'Duplicate Chinese' })).toBe(
      'Trùng chữ Trung với từ đã có'
    );
    expect(formatPendingReason({ reason: 'Duplicate Vietnamese' })).toBe(
      'Trùng nghĩa Việt với từ đã có'
    );
    expect(formatPendingReason({ reason: 'Duplicate Both' })).toBe(
      'Trùng cả chữ Trung và nghĩa Việt'
    );
    expect(formatPendingReason({ reason: 'AI trích xuất nghi ngờ hallucinate' })).toBe(
      'AI trích xuất nghi ngờ nhận diện sai'
    );
  });

  it('falls back to manual review label when reason is unknown or empty', () => {
    expect(
      formatPendingReason({ reason: '' as PendingGlossaryItem['reason'] })
    ).toBe('Cần rà soát thủ công');
    expect(
      formatPendingReason({ reason: 'Some legacy reason' as PendingGlossaryItem['reason'] })
    ).toBe('Cần rà soát thủ công');
  });

  it('appends trimmed originalValue suffix when non-empty and omits when empty or whitespace', () => {
    expect(
      formatPendingReason({
        reason: 'Duplicate Chinese',
        originalValue: '  Tiêu Viêm  ',
      })
    ).toBe('Trùng chữ Trung với từ đã có (đang có: «Tiêu Viêm»)');

    expect(
      formatPendingReason({
        reason: 'Duplicate Vietnamese',
        originalValue: '',
      })
    ).toBe('Trùng nghĩa Việt với từ đã có');

    expect(
      formatPendingReason({
        reason: 'Duplicate Both',
        originalValue: '   \t\n  ',
      })
    ).toBe('Trùng cả chữ Trung và nghĩa Việt');

    expect(
      formatPendingReason({
        reason: 'Duplicate Chinese',
        originalValue: undefined,
      })
    ).toBe('Trùng chữ Trung với từ đã có');
  });
});
