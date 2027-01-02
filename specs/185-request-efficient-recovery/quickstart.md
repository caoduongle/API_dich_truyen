# Quickstart Validation Guide: Feature 185 (Request-Efficient Recovery)

**Feature**: `185-request-efficient-recovery` | **Plan**: [plan.md](./plan.md) | **Contracts**: [request-efficient-recovery.md](./contracts/request-efficient-recovery.md)

Hướng dẫn kiểm chứng sau khi hoàn tất triển khai (`/speckit-implement`).

---

## 1. Prerequisites

- Đang ở nhánh/workspace sạch sau `e6622a7` (Feature 184).
- Các dependency đã cài đầy đủ (`node_modules` khớp `package-lock.json`, không thêm package mới).

## 2. Automated Quality Gates

```powershell
# TypeScript typecheck
npm run lint

# Toàn bộ unit & integration tests
npm test

# Production build
npm run build
```

**Kỳ vọng**: Cả 3 lệnh thoát với mã `0`, toàn bộ test cũ (144 file trở lên) và test mới của Feature 185 đều PASS.

## 3. Validation Scenarios

### Scenario 1 (US1) — Multi-Part Extraction & Typed `finishReason` Routing
- Chạy test của `geminiClient` và `translationValidation`:
  1. Mock phản hồi `{ parts: [{ thought: true, text: 'thinking' }, { text: '{"rawTranslation":"..."}' }] }` với 8 keys → xác nhận parse thành công trong **1 HTTP attempt**.
  2. Mock `finishReason: 'MAX_TOKENS'` với 8 keys → xác nhận **0 lượt xoay khóa**, ném `OUTPUT_TRUNCATED`, tầng dịch chia đôi ngay.
  3. Mock `finishReason: 'RECITATION'` với 8 keys → xác nhận **0 lượt xoay khóa**, `canSplitRetry: false`, không chia đệ quy.
  4. Mock `finishReason: 'SAFETY'` với 8 keys → xác nhận **0 lượt xoay khóa**, tối đa chia độ sâu `1` để cô lập đoạn nhạy cảm, không nổ cây nhiều tầng.
  5. Mock `finishReason: 'STOP'` kèm `parts: []` với 8 keys → xác nhận thử lại tối đa **2 HTTP attempts** (không xoay đủ 8 khóa).

### Scenario 2 (US2) — Per-Chapter Request Budget Ceiling
- Chạy test của `requestBudget` và `chapterTranslationService`:
  1. Đặt `maxRequests = 12` cho một chương luôn trả lỗi ở mọi nhánh → tổng HTTP request gửi đi `<= 12`.
  2. Xác nhận chương vẫn lưu kết quả tốt nhất cục bộ (`isPartial: true`), xuất hiện trong `reviewQueue` kèm lý do chạm ngân sách, và hàng đợi tự động sang chương kế tiếp.
  3. Mô phỏng chờ cooldown RPM/503 → xác nhận `usedRequests` **không tăng** khi chưa gửi HTTP request.

### Scenario 3 (US3) — Zero-Request Glossary Han Patch & Multi-Depth Batched Surgical Repair
- Chạy test của `rawTranslation`:
  1. Chương 20 đoạn có 1 đoạn sót tên riêng có trong từ điển → vá trực tiếp bằng **0 request bổ sung**.
  2. Chương 20 đoạn có 2 đoạn sót chữ Hán thường (kể cả ở chunk đã chia `retryDepth > 0`) → sửa xong cả 2 đoạn bằng **1 request theo lô** có thẻ neo `<<Pk>>`, 18 đoạn sạch giữ nguyên từng ký tự.

### Scenario 4 (US4) — Daily Request Efficiency UI in `QuotaPanel`
- Chạy test của `requestEfficiencyTracker` và `RequestEfficiencyCard`:
  1. Khi `chaptersCompleted === 0`: hiển thị `EmptyState` rõ ràng.
  2. Khi có dữ liệu: hiển thị đúng số chương, tổng request, trung bình/chương, phân loại phục hồi theo nguyên nhân, và top chương tốn nhiều request nhất.
  3. Đổi `Ngân sách request tối đa / chương` ngoài khoảng (`2` → `4`, `100` → `40`) → xác nhận clamp đúng và lưu vào `localStorage`.
  4. Kiểm tra reset tự động khi sang ngày PST mới.

## 4. Regression Focus

Đặc biệt xác nhận các bộ test hiện có không hồi quy:
- `src/services/__tests__/directTranslationEngine.test.ts` (nhất là case `CONTENT_BLOCKED` không xoay key)
- `src/services/__tests__/rpmProactiveGateAndRecovery.test.ts`
- `src/services/translation/__tests__/splitPacingAndCancellation.test.ts`
- `src/services/translation/__tests__/translationValidation.test.ts`
- `src/services/translation/__tests__/chunkMergeIntegrity.test.ts`
- `src/components/__tests__/QuotaPanelMetrics.test.ts`
