# Hướng dẫn Xác minh Nhanh (Quickstart Validation): Tính năng 178

**Feature**: `178-smart-chapter-defect-repair` | **Plan**: [plan.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/178-smart-chapter-defect-repair/plan.md)

Tài liệu này mô tả các bước xác minh tự động và kịch bản kiểm thử đầu-cuối (E2E) cần chạy sau khi hoàn tất triển khai để chứng minh tính năng đáp ứng đúng `spec.md` (`US1`–`US4`, `SC-001`–`SC-006`).

---

## 1. Điều kiện tiên quyết & Kiểm tra nền tảng

1. Đồng bộ dependency theo lockfile (nếu cần):
   ```bash
   npm ci
   ```
2. Chạy đầy đủ bộ Quality Gate bắt buộc theo `AGENTS.md`:
   ```bash
   npm run lint
   npm test
   npm run build
   ```
   Tất cả 3 lệnh trên phải thoát với mã `0` (`tsc --noEmit`, `vitest run`, `tsc && vite build`).

---

## 2. Bộ kiểm thử đơn vị & tích hợp mục tiêu (Targeted Vitest Suite)

Sau khi triển khai các mô-đun theo `plan.md`, chạy riêng bộ test của tính năng 178 trước khi chạy toàn bộ suite:

```bash
npx vitest run src/services/translation/__tests__/defectClassifier.test.ts src/services/translation/__tests__/paragraphAlignment.test.ts src/services/translation/__tests__/targetedRepair.test.ts src/services/translation/__tests__/autoReviewRepair.test.ts src/hooks/__tests__/useChapterReviewQueue.test.ts src/hooks/__tests__/useTranslationProcess.test.ts src/components/__tests__/ChapterDefectSummaryPanel.test.tsx
```

---

## 3. Kịch bản Xác minh Đầu-Cuối (E2E Validation Scenarios)

### Kịch bản 1 — Phân loại `severe` vs `local` (`US1`, `SC-001`)
- **Thiết lập**: Chuẩn bị 1 lô dịch gồm:
  - Chương A: trả về bản dịch trống hoặc `< 10%` số đoạn so với bản gốc;
  - Chương B: 20 đoạn, dịch đủ 19 đoạn nhưng thiếu 1 đoạn (`1 thiếu đoạn`);
  - Chương C: 20 đoạn, có 2 đoạn sót chữ Hán (`< 50%`);
  - Chương D: 10 đoạn, có 6 đoạn sót chữ Hán (`>= 50%`).
- **Kết quả kỳ vọng**:
  - Chương A và Chương D vào nhóm **"Lỗi nghiêm trọng – cần dịch lại"** và nằm trong `translationQueueState.failedIds`.
  - Chương B và Chương C vào nhóm **"Cần rà soát / sửa đoạn"** trong `reviewQueue` (`severity: 'local'`), KHÔNG nằm trong `failedIds` và KHÔNG bị dịch lại toàn chương.

### Kịch bản 2 — Sửa cục bộ bảo toàn 100% đoạn sạch & Rollback an toàn (`US2`, `SC-002`, `SC-005`)
- **Thiết lập**: Chương mẫu gồm 20 đoạn: 1 đoạn thiếu ở giữa, 1 đoạn thừa lặp, 1 đoạn sót chữ Hán, 17 đoạn còn lại đã chuốt chuẩn. Mô phỏng thêm 1 trường hợp AI trả về đoạn sửa bị rỗng hoặc còn sót chữ Hán.
- **Kết quả kỳ vọng**:
  - Chỉ đoạn thiếu được dịch bù và chèn đúng vị trí; đoạn thừa lặp bị gỡ bỏ (nhưng nếu 1 đoạn gốc bị tách đôi thì gộp lại an toàn thay vì xóa); đoạn sót chữ Hán được dịch lại sạch; tổng số đoạn sau sửa khớp bản gốc.
  - 17 đoạn sạch trước đó giữ nguyên nội dung từng ký tự (`SC-005`).
  - Xác nhận định lượng tiết kiệm lượt gọi (`SC-002`): trên chương 20 đoạn chỉ mắc 1 lỗi cục bộ, spy `callGeminiDirect` có số lần gọi `<= 2` (so với dịch lại toàn chương).
  - Khi AI trả kết quả sửa không đạt kiểm tra an toàn, riêng đoạn đó được hoàn tác về nguyên bản trước sửa.
  - Xác nhận thêm trường hợp tắt kiểm duyệt AI (`enableAiQaCritique = false`): lỗi tất định (thiếu đoạn, thừa đoạn, sót chữ Hán kể cả 1 chữ Hán lẻ) vẫn được lưu, phân loại và sửa cục bộ bình thường.

### Kịch bản 3 — Danh sách "Cần rà soát" bền vững & Nhảy tới đúng đoạn lỗi (`US3`, `SC-003`, `SC-006`)
- **Thiết lập**: Hoàn tất lô dịch tạo ra ít nhất 1 chương `severe` và 2 chương `local`, sau đó reload lại trang trình duyệt (`F5`).
- **Kết quả kỳ vọng**:
  - Sau reload, hộp lỗi vẫn hiển thị tách biệt 2 nhóm, danh sách chi tiết vẫn đủ tên chương, loại lỗi kèm số lượng, vị trí đoạn lỗi, mức độ và thời điểm phát hiện.
  - Bấm **"Mở tại đoạn lỗi"** trên 1 mục → chuyển sang tab Bàn Dịch, mở đúng chương và cuộn/bôi chọn tới đúng đoạn lỗi tương ứng.
  - Khi sửa xong sạch lỗi (thủ công hoặc tự động), mục đó tự động biến mất khỏi danh sách.

### Kịch bản 4 — Tự động rà soát & sửa giới hạn 2 vòng + Bảo vệ sửa tay (`US4`, `SC-004`)
- **Thiết lập**:
  - Có 3 chương trong danh sách sửa đoạn: Chương 1 sạch sau vòng 1, Chương 2 sạch sau vòng 2, Chương 3 cố tình không giảm lỗi ở vòng 1.
  - Thử chỉnh sửa tay Chương 4 trước khi bấm **"Tự động rà soát & sửa"**.
- **Kết quả kỳ vọng**:
  - Chương 1 dừng sớm ngay sau vòng 1 và được gỡ khỏi danh sách.
  - Chương 2 hoàn tất ở vòng 2 và được gỡ khỏi danh sách.
  - Chương 3 dừng sớm vì không tiến triển và chuyển sang nhãn **"Cần người xem"** kèm lý do tồn đọng.
  - Chương 4 được kiểm tra lại theo nội dung mới (phát hiện thay đổi qua `contentFingerprint`), không bị ghi đè bản sửa tay bằng lỗi cũ.
  - Bấm dừng giữa chừng hoặc gặp `ALL_KEYS_EXHAUSTED` → dừng sạch sẽ, giữ nguyên phần danh sách chưa xử lý.

### Kịch bản 5 — Tương thích ngược dự án cũ (`FR-015`, `SC-006`)
- **Thiết lập**: Nạp dữ liệu dự án cũ từ trước bản nâng cấp (không có trường `reviewQueue`, chỉ có `translationQueueState.failedIds` và `qaIssues` trên chương).
- **Kết quả kỳ vọng**:
  - Hệ thống tự động tái tạo danh sách `reviewQueue` từ dữ liệu sẵn có, phân tách đúng chương `severe` vs `local`, không làm mất bất kỳ chương hay bản dịch nào.
