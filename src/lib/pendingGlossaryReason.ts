import { PendingGlossaryItem } from '../types';

const PENDING_REASON_LABELS: Record<string, string> = {
  'Duplicate Chinese': 'Trùng chữ Trung với từ đã có',
  'Duplicate Vietnamese': 'Trùng nghĩa Việt với từ đã có',
  'Duplicate Both': 'Trùng cả chữ Trung và nghĩa Việt',
  'AI trích xuất nghi ngờ hallucinate': 'AI trích xuất nghi ngờ nhận diện sai',
};

/**
 * Chuẩn hóa nhãn lý do chờ duyệt sang tiếng Việt dễ hiểu, kèm giá trị đối chiếu (nếu có).
 */
export function formatPendingReason(
  item: Pick<PendingGlossaryItem, 'reason' | 'originalValue'>
): string {
  const baseLabel = PENDING_REASON_LABELS[item.reason] || 'Cần rà soát thủ công';
  const original = item.originalValue?.trim();
  return original ? `${baseLabel} (đang có: «${original}»)` : baseLabel;
}
