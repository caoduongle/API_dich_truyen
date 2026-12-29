# Quickstart & Validation Guide: Khắc phục ghi đè phân đoạn khi chia đệ quy

**Feature**: `184-fix-recursive-split-overwrite` | **Date**: 2026-12-29

## 1. Prerequisites

- Không cần thêm biến môi trường hay gói NPM mới.
- Tham chiếu hợp đồng chi tiết tại [chunk-merge-integrity.md](./contracts/chunk-merge-integrity.md) và cấu trúc dữ liệu tại [data-model.md](./data-model.md).

## 2. Targeted Verification Suites

Chạy các bộ test mục tiêu cho toàn bộ đường chia-ghép đệ quy:

```bash
npx vitest run \
  src/lib/__tests__/monotonicSplit.test.ts \
  src/services/translation/__tests__/chunkMergeIntegrity.test.ts \
  src/services/translation/__tests__/bilingualSplit.test.ts \
  src/services/translation/__tests__/splitPacingAndCancellation.test.ts \
  src/services/translation/__tests__/translationValidation.test.ts \
  src/hooks/__tests__/useWorkspaceStaleGuard.test.ts
```

## 3. Full Quality Gates

```bash
npm run lint
npm test
npm run build
```

## 4. End-to-End Scenarios Verified

1. **Hoàn thành đảo thứ tự (`C` → `B` → `A`) & cây đệ quy lệch tầng**: Chia chương thành `A`, `B`, `C` (và tách sâu `A` thành `A1`, `A2` hoàn thành cuối cùng) → kết quả ghép luôn đúng `A1 → A2 → B → C`, 0 lần thành `C → B → C`.
2. **Phát hiện & phục hồi cục bộ `C, B, C` (GĐ1 & GĐ2)**: Mô phỏng AI trả nhầm nội dung `C` cho vị trí `A` trong cả chia 3 phần `[A, B, C]` lẫn cây nhị phân `[[A, B], C]` → hệ thống phát hiện đúng vị trí `A` bị ghi đè, chỉ dịch/chuốt lại riêng nhánh `A` (hoặc hoàn tác cục bộ nhánh `A` ở GĐ2) và trả về đúng `A → B → C`.
3. **Không báo lỗi giả với lời thoại ngắn lặp tự nhiên**: Chương có các câu ngắn lặp lại hợp lệ ở cả đoạn `A` và `C` → không kích hoạt báo lỗi hay retry thừa.
4. **Hủy / chuyển chương trên bàn dịch (`useWorkspaceState`)**: Bắt đầu dịch/chuốt chương 1 đang chia đệ quy rồi chuyển sang chương 2 → yêu cầu chương 1 bị abort và kết quả trễ tuyệt đối không ghi đè dữ liệu chương 2.
5. **Toàn bộ quality gates**: `npm run lint`, `npm test`, `npm run build` đều exit code `0`, không chạm `src/types.ts` hay `src/services/db.ts`.
