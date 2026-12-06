# Quickstart & Validation Guide: Sửa huy hiệu "chờ" của Từ điển

**Feature**: `176-fix-glossary-pending-badge` | **Date**: 2026-12-06

## 1. Prerequisites & Automated Quality Gates

Đảm bảo dependencies đã cài đặt (`npm ci` nếu `node_modules` chưa đồng bộ).

Sau khi triển khai mã nguồn, chạy bộ kiểm tra trọng tâm và toàn bộ quality gates bắt buộc:

```bash
# Test unit/hook/UI trọng tâm cho tính năng này
npx vitest run src/lib/__tests__/pendingGlossaryReason.test.ts src/hooks/__tests__/useGlossaryState.test.ts src/hooks/__tests__/useProjects.test.ts src/components/__tests__/GlossaryManagerUI.test.tsx src/components/layout/__tests__/AppTabBar.test.tsx

# Quality gates bắt buộc của dự án
npm run lint
npm test
npm run build
```

**Expected outcomes**:
- Toàn bộ test mới và test hồi quy hiện có đều PASS (0 failed, 0 skipped assertions).
- `npm run lint` (`tsc --noEmit`), `npm test` (`vitest run`), và `npm run build` (`tsc && vite build`) thoát với mã `0`.

## 2. Expected Automated Test Cases

Các kịch bản test cần có trong giai đoạn triển khai:

1. `src/lib/__tests__/pendingGlossaryReason.test.ts`:
   - Ánh xạ đúng cả 4 giá trị `reason` chuẩn sang nhãn tiếng Việt.
   - Trả về nhãn fallback `'Cần rà soát thủ công'` khi `reason` lạ hoặc rỗng.
   - Nối đúng hậu tố `(đang có: «...»)` khi `originalValue` có giá trị, và không nối khi `originalValue` rỗng/chỉ có khoảng trắng.
2. `src/hooks/__tests__/useGlossaryState.test.ts`:
   - Nạp cả mục có `needsReview: false`, `needsReview: undefined`, và `needsReview: true` vào `reviewQueue` với nhãn `reason` tiếng Việt tương ứng.
   - Khử trùng khi `pendingGlossary` chứa mục trùng `id`.
   - Tự động gỡ mục khỏi `reviewQueue` khi `pendingGlossary` cập nhật bên ngoài và xóa mục đó.
   - Cập nhật nội dung theo `pendingGlossary` mới cho mục chưa chỉnh sửa (non-dirty), và giữ nguyên bản chỉnh sửa cục bộ cho mục đã sửa qua `handleUpdateReviewItem` (dirty).
   - Reset `reviewQueue`, `syncedPendingIdsRef`, `dirtyIdsRef` khi `projectId` đổi sang dự án khác (kể cả khi đang có mục nhập tệp tạm hoặc chỉnh sửa dở).
   - Chặn xác nhận khi trùng Hán tự (tương đương giản/phồn thể với mục đã có trong `glossary`), áp dụng cho cả mục chờ đã lưu và mục nhập tệp: không gọi `onConfirmPending` / `onAddGlossaryItem`, gọi `showToast` loại `'warning'`, và giữ nguyên mục trong `reviewQueue`.
   - Cho phép xác nhận thành công sau khi sửa chữ Trung sang từ chưa có trong `glossary`.
   - `handleDiscardAllReviewItems` thu thập giao `reviewQueue ∩ pendingGlossary`, gọi `onDiscardPendingItems` đúng 1 lần và làm rỗng `reviewQueue`; kiểm tra nhánh fallback gọi `onDiscardPending` từng `id` khi không truyền `onDiscardPendingItems`.
3. `src/hooks/__tests__/useProjects.test.ts`:
   - *Lưu ý harness*: file test này đang mock `react` (`useState` trả state cố định, `useCallback` trả nguyên hàm). Để kiểm chứng "lưu đúng 1 lần", cần đếm số lần gọi `mockSetProjectsState` và mock module `src/services/projectStorageQueue` (nơi export `enqueueProjectSave` được import tại `src/hooks/useProjects.ts:18`) để assert số lần gọi `enqueueProjectSave`.
   - `handleDiscardPendingItems(ids)` xóa toàn bộ `pendingGlossary` khớp `ids`, cập nhật state và gọi `enqueueProjectSave` đúng 1 lần.
   - `handleDiscardPendingItems` là no-op (không gọi `setProjects` và không gọi `enqueueProjectSave`) khi `ids` rỗng hoặc không có `id` nào khớp.
   - `handleConfirmPendingItem` là no-op (không thêm vào `glossary`, không xóa `pendingGlossary`, không lưu) khi chữ Trung tương đương Hán tự với mục đã có trong `glossary`; khi hợp lệ thì bảo toàn `isPinned`, `characterProfile`, `sourceChapterId`.
4. `src/components/__tests__/GlossaryManagerUI.test.tsx`:
   - Test `ReviewQueuePanel`: khi bấm "Bỏ qua tất cả" và chọn "Hủy" trên hộp thoại xác nhận thì không gọi `handleDiscardAllReviewItems`; khi chọn "Đồng ý bỏ qua" thì gọi `handleDiscardAllReviewItems` đúng 1 lần.
5. `src/components/layout/__tests__/AppTabBar.test.tsx`:
   - Đếm số `id` duy nhất trong `pendingGlossary` (mục trùng `id` không làm tăng số huy hiệu) và ẩn huy hiệu khi bằng 0.
   - Chỉ kích hoạt cuộn tới `#review-queue-section` khi chuyển từ một tab khác sang tab Từ điển (`activeTab !== 'glossary'`) và `pendingCount > 0`; không cuộn khi bấm lại tab Từ điển đang mở.

## 3. Manual End-to-End Validation Scenarios

### Scenario A — Huy hiệu khớp số lượng hiển thị (US1 / SC-001)
1. Mở một dự án có mục chờ trong `pendingGlossary` chỉ gồm các mục trùng lặp (`needsReview: false`, ví dụ 29 mục).
2. Quan sát tab **Từ Điển**: thấy huy hiệu `29 chờ`.
3. Chuyển sang tab **Từ Điển**: khu vực **Mục Rà Soát Từ Trùng Lặp / Lặp Nghĩa (29 từ cần xử lý)** hiển thị ở đầu trang với đủ 29 thẻ mục, mỗi thẻ hiển thị nhãn lý do tiếng Việt và giá trị đang có trong từ điển (nếu có).

### Scenario B — Xác nhận / Loại bỏ từng mục (US2 / SC-004)
1. Trong khu vực rà soát đang có `N` mục, bấm **Xác nhận từ** trên 1 mục hợp lệ.
2. Quan sát huy hiệu giảm ngay xuống `N - 1`, mục xuất hiện trong từ điển chính và biến mất khỏi khu vực rà soát.
3. Bấm **Loại bỏ** trên 1 mục khác → huy hiệu giảm xuống `N - 2`.
4. Tải lại trang (`F5`): huy hiệu vẫn là `N - 2` và đúng `N - 2` mục còn lại hiển thị.

### Scenario C — Bỏ qua tất cả bền vững (US2 / SC-002)
1. Khi còn mục chờ, bấm **Bỏ qua tất cả**.
2. Ở hộp thoại xác nhận, thử bấm **Hủy** → toàn bộ mục và huy hiệu `N chờ` vẫn giữ nguyên.
3. Bấm **Bỏ qua tất cả** lần nữa và chọn **Đồng ý bỏ qua** → khu vực rà soát và huy hiệu biến mất ngay lập tức.
4. Chuyển sang tab khác rồi tải lại trang (`F5`) → huy hiệu chờ không còn xuất hiện.

### Scenario D — Cập nhật nền & Điều hướng từ huy hiệu (US3 / FR-006 / SC-003)
1. Đang ở tab **Dịch Thuật**, khi tab Từ điển có huy hiệu `N chờ`, bấm vào tab **Từ Điển** → ứng dụng chuyển sang tab Từ điển và cuộn khung nhìn tới khu vực rà soát `#review-queue-section`. Khi đang ở sẵn tab Từ điển và cuộn xuống giữa bảng từ điển, bấm lại tab Từ điển không tự kéo trang lên.
2. Khi một tiến trình quét hoặc dịch nền đẩy thêm mục mới vào `pendingGlossary`, số trên huy hiệu và số mục trong khu vực rà soát tăng đồng bộ mà không cần tải lại trang.

### Scenario E — Chặn xác nhận trùng Hán tự & bảo toàn metadata (FR-010 / FR-011)
1. Chọn một mục chờ có lý do trùng chữ Trung (hoặc có chữ Trung tương đương giản/phồn thể với một từ đã có trong từ điển chính) và bấm **Xác nhận từ** khi chưa sửa → hệ thống hiển thị thông báo cảnh báo từ đã tồn tại, mục vẫn giữ nguyên trong khu vực rà soát và số trên huy hiệu không đổi.
2. Sửa chữ Trung của mục đó sang một từ chưa tồn tại trong từ điển chính rồi bấm **Xác nhận từ** → mục được thêm vào từ điển chính (giữ nguyên cờ ghim, hồ sơ nhân vật, chương nguồn nếu có), rời khỏi khu vực rà soát và số trên huy hiệu giảm đi 1.

Tham khảo chi tiết tại [data-model.md](./data-model.md) và [contracts/ui-contract.md](./contracts/ui-contract.md).
