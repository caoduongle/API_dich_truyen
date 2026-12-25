# Quickstart Validation Guide: Feature 181

**Date**: 2026-12-22 | **Feature**: `specs/181-glossary-import-preserve-synonyms`

Tham chiếu mô hình dữ liệu tại [data-model.md](./data-model.md) và hợp đồng hành vi tại [contracts/glossary-import-contract.md](./contracts/glossary-import-contract.md).

## Prerequisites

- Repository đã cài dependencies (`node_modules` khớp `package-lock.json`).
- Tệp dữ liệu kiểm thử thủ công: `tu-dien-dai-phat-thanh-kinh-di-da-sua.json` (400 mục khác chữ Hán gốc, gồm 4 cặp dùng chung nghĩa tiếng Việt: `地狱火霰弹枪`/`地狱火散弹枪`, `陈怡欣`/`陈欣怡`, `猫脸老太太`/`猫脸老太`, `燕回鸿`/`烟灰后果`).

## 1. Automated Verification Commands

Chạy bộ test mục tiêu của feature:

```powershell
npx vitest run src/services/__tests__/glossaryIO.test.ts src/hooks/__tests__/useGlossaryIO.test.ts src/components/__tests__/GlossaryManagerUI.test.tsx src/hooks/__tests__/useProjectsGlossary.test.ts
```

Chạy đầy đủ quality gates theo Constitution:

```powershell
npm run lint
npm test
npm run build
```

**Expected outcomes**:
- Toàn bộ unit/hook/UI tests mới và hiện có đều PASS (0 failed, 0 skipped).
- `tsc --noEmit` và `tsc && vite build` kết thúc với exit code `0`.

## 2. Manual Browser Validation Scenarios

1. **Khởi chạy ứng dụng**: `npm run dev` và mở dự án `Đài Phát Thanh Kinh Dị` → tab **Từ Điển** → **Nhập từ điển**.
2. **Kiểm tra chế độ "Thay toàn bộ thuật ngữ" (Light, Dark, Sepia)**:
   - Tải tệp `tu-dien-dai-phat-thanh-kinh-di-da-sua.json`.
   - Chọn **Thay toàn bộ thuật ngữ**.
   - Xác nhận 3 thẻ thống kê hiển thị: `Tổng đọc được: 400`, `Hợp lệ sẽ thay thế: 400`, `Trùng nội bộ tệp: 0`.
   - Xác nhận thẻ mô tả chế độ và hộp cảnh báo đều ghi đúng `400` thuật ngữ (không còn `396` hay `0 từ mới hợp lệ / 400 trùng lặp`).
   - Xác nhận nút **Thay toàn bộ thuật ngữ** nổi bật rõ ràng (khác hẳn nút **Hủy** và trạng thái vô hiệu hóa), nội dung cảnh báo và số liệu dễ đọc trên cả 3 theme **Sáng**, **Tối**, **Sepia**.
   - Bấm xác nhận → kiểm tra tổng số thuật ngữ chính đạt đúng `400` (tìm thấy đủ cả 4 cặp chữ Hán khác nhau) và hàng chờ kiểm duyệt được giữ nguyên.
3. **Kiểm tra nhập lại cùng tệp ở chế độ "Chỉ thêm thuật ngữ"**:
   - **Bỏ qua từ trùng**: hiển thị `Tổng đọc được: 400`, `Từ mới hợp lệ: 0`, `Trùng chữ Hán: 400`; nút **Xác nhận nhập từ điển** bị vô hiệu hóa rõ rệt kèm lý do.
   - **Ghi đè từ trùng**: nút xác nhận khả dụng và cập nhật đầy đủ các mục trùng chữ Hán gốc; nếu có thêm 1 cụm chữ Hán mới dùng chung nghĩa Việt với mục cũ thì sau khi xác nhận vẫn bảo toàn cả mục được cập nhật lẫn mục mới.
4. **Kiểm tra tệp có dòng trùng chữ Hán nội bộ / dòng lỗi**:
   - Tải tệp chứa 1 dòng lặp lại `萧炎`/`蕭炎` và 1 dòng thiếu nghĩa Việt → xác nhận thẻ `Trùng nội bộ tệp` và thông báo ghi chú giải thích đúng số lượng bị gộp/loại và khớp giữa vùng thống kê, thẻ chế độ và hộp cảnh báo.
5. **Kiểm tra tệp 0 mục hợp lệ**:
   - Ở chế độ **Thay toàn bộ thuật ngữ**, nút xác nhận bị vô hiệu hóa và từ điển chính hiện tại không bị xóa.
