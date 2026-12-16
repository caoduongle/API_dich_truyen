# Phase 1 Quickstart & Validation Guide: Đảm bảo tiêu đề chương tiếng Việt khi dịch và xuất TXT

**Feature**: `179-chapter-title-preservation-export`
**Plan**: [plan.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/179-chapter-title-preservation-export/plan.md)
**Data Model**: [data-model.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/179-chapter-title-preservation-export/data-model.md)
**Contracts**: [chapter-title-contracts.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/179-chapter-title-preservation-export/contracts/chapter-title-contracts.md)

---

## Prerequisites

- Workspace dependencies installed (`node_modules` sẵn sàng với React 19, Vite 6, Vitest 4).
- Không cần biến đổi schema IndexedDB hay thêm package npm mới.

## Baseline Quality Commands (Bắt buộc chạy tuần tự)

Lưu ý trên Windows: không chạy `npm run lint` đồng thời với `npm run build` vì `tsc --noEmit` đọc `dist/` trong khi `vite build` làm mới thư mục này.

```bash
npm run lint
npm test
npm run build
```

## Targeted Automated Test Suites

Sau khi triển khai, các bộ test mục tiêu sau xác nhận toàn bộ hành vi theo [contracts/chapter-title-contracts.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/179-chapter-title-preservation-export/contracts/chapter-title-contracts.md):

```bash
npx vitest run \
  src/lib/__tests__/chapterTitle.test.ts \
  src/utils/__tests__/exportFormatter.test.ts \
  src/hooks/__tests__/useExportFiles.test.ts \
  src/services/translation/__tests__/translationValidation.test.ts \
  src/services/translation/__tests__/defectClassifier.test.ts \
  src/services/translation/__tests__/targetedRepair.test.ts \
  src/services/translation/__tests__/autoReviewRepair.test.ts \
  src/services/__tests__/zuminovelPublishService.test.ts
```

## End-to-End Validation Scenarios

### 1. Chương tách tiêu đề khi nhập TXT (`US1` / `SC-001`)
1. Tạo/nhập chương từ tệp `.txt` có dòng tiêu đề tiếng Trung (ví dụ `第二章 罪与罚`) tách vào `chapter.title`, phần `sourceText` chỉ chứa đoạn thân.
2. Chạy dịch chương (tự động hoặc thủ công).
3. **Kỳ vọng**: Đầu vào dịch tự động nhận dòng tiêu đề `第二章 罪与罚` qua ngữ cảnh dịch; bản dịch thô, bản chuốt nhiều vòng và kết quả lưu cuối cùng luôn có đúng 1 dòng tiêu đề tiếng Việt sạch tách biệt ở dòng đầu (không thiếu, không lặp, không dính vào câu văn mở đầu).

### 2. Tiêu đề trang trí & tiêu đề đặc biệt (`US1` / `US2` / `SC-003`)
1. Chuẩn bị các chương có dòng đầu bản dịch dạng `**Chương 3: Biến cố**`, `# Chương 4: Nhập thành`, `Lời mở đầu`, `Ngoại truyện 1: Hậu kỳ`, `Vĩ thanh`.
2. Kiểm tra qua nhận diện tiêu đề và xuất `.txt` (cả Web Truyện và Làm Audio).
3. **Kỳ vọng**: Hệ thống nhận diện đúng tiêu đề tiếng Việt, dọn ký tự trang trí thừa (`**`, `#`), giữ nguyên nhãn tiếng Việt chuẩn mà không thay thế bằng `chapter.title` tiếng Trung.

### 3. Xuất TXT cho chương cũ thiếu tiêu đề — Chặn tuyệt đối chữ Hán (`US2` / `SC-002` / `SC-005`)
1. Chuẩn bị chương cũ có `polishedTranslation` chỉ gồm các đoạn thân tiếng Việt (thiếu dòng tiêu đề) và `chapter.title` là `第一百零五章 暗夜潜行` hoặc `楔子`.
2. Xuất tệp `.txt` ở chế độ Web Truyện và Làm Audio (kể cả khi không cấu hình API Key / ngoại tuyến).
3. **Kỳ vọng**:
   - Đầu ra `.txt` chứa `*** Chương 105` / `*** Lời mở đầu` (hoặc không có `***` ở chế độ Audio), **0 ký tự chữ Hán** trong dòng tiêu đề.
   - Nhật ký tiến trình và toast hiển thị rõ số lượng/nhận diện chương đã dùng tiêu đề dự phòng.

### 4. Người dùng tự sửa tiêu đề tiếng Việt (`US2` / `FR-008`)
1. Chỉnh tay tên chương `chapter.title = "Chương 8: Chúng tinh vân tập"` trong khi phần thân chưa có tiêu đề hoặc tiêu đề bản dịch thiếu.
2. Thực hiện xuất `.txt`.
3. **Kỳ vọng**: Tệp `.txt` xuất đúng `*** Chương 8: Chúng tinh vân tập`, không tự sinh dự phòng số trơn và không ghi đè tiếng Trung gốc.

### 5. Phát hiện lỗi tiêu đề & Tự động sửa riêng tiêu đề (`US3` / `SC-004`)
1. Đưa chương đã dịch thân bài sạch (10 đoạn) nhưng thiếu dòng tiêu đề (hoặc dòng tiêu đề còn sót Hán) vào kiểm định chất lượng / hàng chờ rà soát.
2. Kích hoạt rà soát/sửa cục bộ cho chương đó.
3. **Kỳ vọng**:
   - Chương được phân loại là lỗi cục bộ (`local`) với thông báo `[Tiêu đề chương]`.
   - Sau 1 lượt sửa riêng tiêu đề, dòng đầu được bổ sung/sửa thành tiêu đề tiếng Việt sạch; toàn bộ 10 đoạn thân giữ nguyên 100% nguyên văn; lỗi tự động biến mất khỏi danh sách cần rà soát và lần xuất `.txt` kế tiếp có đầy đủ phụ đề tiếng Việt.
