# Research: Feature 181 — Khắc phục nhập từ điển làm mất thuật ngữ đồng nghĩa, thống kê gây hiểu lầm và hiển thị nút xác nhận

**Date**: 2026-12-22 | **Feature**: `specs/181-glossary-import-preserve-synonyms`

Tài liệu này chốt các quyết định kỹ thuật từ việc khảo sát thực tế repository trước khi lập thiết kế chi tiết. Không có điểm `[NEEDS CLARIFICATION]` nào còn tồn đọng.

## Decision 1: Định danh trùng lặp duy nhất theo cụm chữ Hán chuẩn hóa

- **Decision**: Xác định trùng lặp / xung đột từ điển duy nhất bằng khóa chữ Hán chuẩn hóa:
  ```ts
  toCanonicalChineseKey(text) = canonicalizeHan(text.trim()).replace(/\s+/g, '')
  ```
  Loại bỏ hoàn toàn kiểm tra trùng nghĩa tiếng Việt (`systemViMap`, `fileVi`) trong `analyzeGlossaryImportConflicts` (`src/services/glossaryIO.ts`) và kiểm tra `vietnameseExists` / so khớp tiếng Việt trong `handleAddGlossaryItems` & `handleAddGlossaryItem` (`src/hooks/useProjects.ts`). Giữ nguyên kiểu union `ImportConflictItem['conflictKind'] = 'system_chinese' | 'system_vietnamese' | 'file_duplicate'` để tương thích ngược kiểu dữ liệu.
- **Rationale**:
  - Trong dịch tiểu thuyết Trung → Việt, nhiều cụm chữ Hán khác nhau thường chủ động ánh xạ về cùng một nghĩa tiếng Việt (lỗi gõ nguyên tác RAW, dạng rút gọn, dị thể chính tả). Trong tệp thực tế `tu-dien-dai-phat-thanh-kinh-di-da-sua.json` (`400` cụm chữ Hán khác nhau), có đúng 4 cặp như vậy bị âm thầm loại bỏ (`400 → 396`):
    1. `地狱火霰弹枪` & `地狱火散弹枪` → `"Súng shotgun Địa Ngục Hỏa"`
    2. `陈怡欣` & `陈欣怡` → `"Trần Di Hân"`
    3. `猫脸老太太` & `猫脸老太` → `"Bà lão mặt mèo"`
    4. `燕回鸿` & `烟灰后果` → `"Yến Hồi Hồng"`
  - Đồng thời nâng cấp `handleAddGlossaryItems` trong `src/hooks/useProjects.ts` từ quét tuyến tính lặp lồng $O(N^2)$ sang tra cứu `Set<string>` theo khóa chữ Hán chuẩn hóa $O(N + M)$, giúp xử lý nhanh và nhất quán với `glossaryIO.ts`.
  - Tái sử dụng trực tiếp `canonicalizeHan` đã có tại `src/lib/sinoNormalize.ts` (không tạo thêm helper trùng lặp hay thêm dependency mới).
- **Alternatives considered**:
  - Giữ `system_vietnamese` dưới dạng cảnh báo không chặn: bị loại vì vẫn làm sai lệch con số `Từ mới hợp lệ` ở chế độ `append`, vẫn đẩy các thuật ngữ hợp lệ vào hàng chờ rà soát thủ công, và mâu thuẫn với `FR-001` / `FR-002`.
  - Chỉ sửa `prepareFileDeduplicatedItems` cho `replace_all` mà giữ nguyên `analyzeGlossaryImportConflicts`: bị loại vì `append` và `mergeImportedGlossaryForProject` vẫn sẽ làm rơi 4 mục hợp lệ.

## Decision 2: Phân hoạch xung đột chính xác và bất biến bảo toàn số lượng

- **Decision**: Trong `analyzeGlossaryImportConflicts`, luôn theo dõi `seenFileCh` cho mọi dòng hợp lệ trong tệp nhập (bất kể dòng đó có khớp `systemCnMap` hay không):
  - Lần xuất hiện đầu tiên của một khóa chữ Hán chuẩn hóa trong tệp:
    - Nếu đã tồn tại trong `existingGlossary` → phân loại `system_chinese` (kèm `existingId`, `existingItem`).
    - Nếu chưa tồn tại → đưa vào `cleanItems`.
  - Mọi lần xuất hiện tiếp theo của cùng khóa chữ Hán chuẩn hóa đó ngay trong tệp → luôn phân loại `file_duplicate`.
  Bổ sung trường tùy chọn `fileDuplicateCount?: number` vào `GlossaryImportPreview` (`src/services/glossaryIO.ts`) để tầng UI và hook không phải suy đoán hay lặp lại việc lọc `conflicts`.
- **Rationale**: Bảo đảm bất biến số học tuyệt đối ở mọi chế độ nhập:
  - `totalParsed = cleanItems.length + conflicts.length`
  - `conflicts.length = systemChineseCount + fileDuplicateCount`
  - `allValidItems.length = cleanItems.length + systemChineseCount = totalParsed - fileDuplicateCount`
  Loại bỏ hoàn toàn trường hợp một tệp có 2 dòng cùng trùng với 1 mục trong hệ thống làm sai lệch số lượng `system_chinese` và khiến `allValidItems.length` lệch với thống kê hiển thị.
- **Alternatives considered**:
  - Đếm mọi dòng lặp khớp `existingGlossary` là `system_chinese`: bị loại vì làm phồng số lượng cập nhật ghi đè và phá vỡ bất biến bảo toàn `allValidItems.length === totalParsed - fileDuplicateCount`.
  - Để UI tự đếm lại bằng `canonicalizeHan`: bị loại vì vi phạm ranh giới MVC (logic nghiệp vụ phải nằm ở service).

## Decision 3: Lưu nguyên tử (atomic) cho chế độ `append` + `overwrite`

- **Decision**: Trong `confirmImport` (`src/hooks/useGlossaryState.ts`), khi `importMode === 'append'`, `strategy === 'overwrite'`, `activeProject && onUpdateProject` tồn tại và `overwrittenCount > 0`, xây dựng `nextGlossary` trong một lần gọi `onUpdateProject` duy nhất bao gồm đồng thời:
  - các mục hiện có đã được cập nhật từ `updatesById`, và
  - các mục mới từ `cleanItems` (không trùng khóa chữ Hán chuẩn hóa với mục đã có).
  Thay cho mẫu cũ gọi liên tiếp `onAddGlossaryItems(cleanItems)` rồi gọi `onUpdateProject({ ...activeProject, glossary: activeProject.glossary.map(...) })`.
- **Rationale**: Kiểm tra mã nguồn tại `src/hooks/useProjects.ts:253-257` và `src/hooks/useGlossaryState.ts:523-564` cho thấy `onUpdateProject` ghi đè state bằng mảng `activeProject.glossary` cũ chụp từ closure, khiến các mục `cleanItems` vừa gọi `onAddGlossaryItems` bị mất khi có ít nhất 1 mục ghi đè. Hợp nhất nguyên tử giải quyết tận gốc lỗi mất dữ liệu này và bảo đảm Kịch bản chấp nhận #3 của US1.
- **Alternatives considered**:
  - Giữ hai lệnh gọi tách rời và chờ `await`: bị loại vì `onUpdateProject` vẫn đọc snapshot `activeProject.glossary` từ closure cũ chứ không đọc state mới nhất sau `onAddGlossaryItems`.

## Decision 4: Thống kê xem trước theo ngữ cảnh chế độ nhập & chặn nút xác nhận khi 0 mục áp dụng

- **Decision**: Trong `ImportGuidelinesModal.tsx`, chuyển đổi động nội dung 3 thẻ thống kê trên cùng theo `importMode`:
  - **`replace_all`**: `Tổng đọc được` (`totalParsed`), `Hợp lệ sẽ thay thế` (`allValidCount`), `Trùng nội bộ tệp` (`fileDuplicateCount`). Khi `fileDuplicateCount > 0` hoặc `skippedRows > 0`, hiển thị ghi chú giải thích rõ lý do chênh lệch giữa tổng đọc được và số mục sẽ thay thế.
  - **`append`**: `Tổng đọc được` (`totalParsed`), `Từ mới hợp lệ` (`cleanItems.length`), `Trùng chữ Hán` (`conflicts.length`). Khi `fileDuplicateCount > 0`, hiển thị ghi chú nhỏ làm rõ bao nhiêu mục là lặp nội bộ tệp so với trùng từ điển hiện có.
  Đồng thời tính `appendActionableCount` theo chiến lược `strategy`:
  - `skip`: `cleanItems.length`
  - `overwrite`: `cleanItems.length + systemChineseCount`
  - `review`: `cleanItems.length + conflicts.length`
  Vô hiệu hóa nút xác nhận `#btn-confirm-import-glossary` khi `allValidCount === 0` (chế độ `replace_all`) hoặc `appendActionableCount === 0` (chế độ `append`), kèm thông báo giải thích ngắn gọn lý do.
- **Rationale**: Loại bỏ trực tiếp thông báo gây hiểu lầm `0 từ mới hợp lệ / 400 trùng lặp` khi người dùng chọn `Thay toàn bộ thuật ngữ`, đồng thời đáp ứng đầy đủ `FR-004`, `FR-005`, `FR-006` và US3 Acceptance Scenario 2.
- **Alternatives considered**:
  - Hiển thị đồng thời 6 ô thống kê cho cả 2 chế độ: bị loại vì rối mắt và làm loãng thông tin chính theo chế độ đang chọn.

## Decision 5: Nút xác nhận `danger` nổi bật & token ngữ nghĩa đa giao diện (Dark / Light / Sepia)

- **Decision**:
  - Cập nhật variant `danger` trong `src/components/ui/Button.tsx` từ `'bg-transparent text-text-muted font-medium hover:bg-polish/15 hover:text-polish'` sang `'bg-danger text-white font-bold hover:bg-danger-darker active:bg-danger-darkest shadow-xs'`.
  - Cập nhật tone `warning` trong `src/components/ui/Badge.tsx` từ `'bg-amber-950/40 text-amber-300 border-amber-800/50'` sang `'bg-warning/15 text-warning border-warning/40'`.
  - Thay toàn bộ các lớp màu tối cứng `amber-950/*`, `amber-800/*`, `text-amber-300`, `text-amber-200*` trong `src/components/glossary-manager/ImportGuidelinesModal.tsx` bằng hệ token ngữ nghĩa sẵn có trong `src/index.css`: `bg-warning/10`, `border-warning/35`, `text-warning`, `bg-danger/10`, `border-danger/35`, `text-danger`, `text-text-main`, `text-text-muted`.
- **Rationale**:
  - `src/index.css` đã định nghĩa sẵn bảng token ngữ nghĩa riêng cho cả 3 giao diện:
    - `dark`: `--color-warning-default: #D4973B`, `--color-danger-default: #B8402C` trên nền `#1F1914`
    - `light`: `--color-warning-default: #9C5B09`, `--color-danger-default: #B8402C` trên nền `#F7F2E9` / `#FFFFFF`
    - `sepia`: `--color-warning-default: #8C5106`, `--color-danger-default: #B8402C` trên nền `#F4ECD8` / `#EBE0C9`
  - Không cần thêm biến CSS hay package mới (tuân thủ Constitution Nguyên tắc II và `.agents/rules/design-system.md`).
  - Kiểm tra toàn repository thấy có đúng 4 nơi gọi `Button variant="danger"`: `ImportGuidelinesModal.tsx:346` (`Thay toàn bộ thuật ngữ`), `GlossaryBulkActionBar.tsx:167` (`Xóa hàng loạt`), `ChapterDefectSummaryPanel.tsx:229` (`Dừng rà soát`), và `ReviewQueueModal.tsx:73` (`Dừng rà soát`). Cả 4 đều là nút hành động phá hủy/dừng khẩn cấp nên việc nâng `danger` thành nút nhấn mạnh là sửa đúng gốc rễ và đồng bộ toàn hệ thống.
- **Alternatives considered**:
  - Ghi đè style trực tiếp bằng `className` riêng trong `ImportGuidelinesModal.tsx`: bị loại vì để lại primitive `Button variant="danger"` lỗi, khó bảo trì và đi ngược nguyên tắc thiết kế dùng chung.
