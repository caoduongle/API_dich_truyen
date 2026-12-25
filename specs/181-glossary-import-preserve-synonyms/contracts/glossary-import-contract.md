# Interface Contracts: Feature 181 — Glossary Import, Deduplication & Modal UI

**Date**: 2026-12-22 | **Feature**: `specs/181-glossary-import-preserve-synonyms`

## 1. Service Contract — `src/services/glossaryIO.ts`

### `toCanonicalChineseKey(text: string): string`
- Chuẩn hóa khóa định danh chữ Hán: `canonicalizeHan(text.trim()).replace(/\s+/g, '')`.
- Chỉ dùng để so sánh/khử trùng; tuyệt đối không ghi đè trường `chinese` hiển thị hoặc lưu trữ.

### `analyzeGlossaryImportConflicts(parsedItems, existingGlossary)`
- **Input**:
  - `parsedItems: Omit<GlossaryItem, 'id'>[]`
  - `existingGlossary: GlossaryItem[]`
- **Output**:
  - `{ cleanItems: Omit<GlossaryItem, 'id'>[]; conflicts: ImportConflictItem[] }`
- **Contract**:
  - Bỏ qua các mục có `chinese.trim()` rỗng hoặc `vietnamese.trim()` rỗng.
  - Chỉ xây dựng `systemCnMap` từ `existingGlossary` theo `toCanonicalChineseKey` (bỏ `systemViMap` và `fileVi`).
  - Duy trì `seenFileCh: Set<string>` cho **mọi** dòng hợp lệ đã duyệt qua (kể cả dòng khớp `systemCnMap`):
    - Nếu `seenFileCh.has(cleanChKey)` → thêm vào `conflicts` với `conflictKind: 'file_duplicate'`.
    - Ngược lại, đánh dấu `seenFileCh.add(cleanChKey)`:
      - Nếu `systemCnMap.has(cleanChKey)` → thêm vào `conflicts` với `conflictKind: 'system_chinese'`, `existingId`, `existingItem`.
      - Ngược lại → thêm vào `cleanItems`.
  - Hai mục có `toCanonicalChineseKey` khác nhau **luôn** được giữ riêng biệt dù cùng `vietnamese`.

### `prepareFileDeduplicatedItems(parsedItems)`
- **Contract**:
  - Giữ nguyên bước sanitize qua `buildSafeImportedItem` (chống prototype pollution, chuẩn hóa `characterProfile`).
  - Gọi `analyzeGlossaryImportConflicts(safeItems, []).cleanItems` để khử trùng duy nhất theo `toCanonicalChineseKey`.
  - Với 400 mục khác chữ Hán (kể cả 4 cặp trùng nghĩa Việt), kết quả trả về có đúng `400` phần tử.

### `mergeImportedGlossaryForProject(existingGlossary, incomingItems, mode)`
- **Contract**:
  - `mode === 'replace'`: gọi `analyzeGlossaryImportConflicts(incomingItems, [])` → bảo toàn mọi chữ Hán khác nhau trong `incomingItems`.
  - `mode === 'merge'`: gọi `analyzeGlossaryImportConflicts(incomingItems, existingGlossary)` → giữ nguyên mục đã có trong `existingGlossary` và thêm mọi mục có khóa chữ Hán mới (kể cả khi trùng nghĩa Việt với mục cũ).

## 2. Hook Contracts

### `src/hooks/useGlossaryState.ts`
- **`handleImportFile` & `retryImportWithAi`**:
  - Sau khi gọi `analyzeGlossaryImportConflicts(..., glossary)`, tính `fileDuplicateCount = conflicts.filter((c) => c.conflictKind === 'file_duplicate').length` và gắn vào `GlossaryImportPreview.fileDuplicateCount`.
  - Gắn `allValidItems = prepareFileDeduplicatedItems(...)`.
- **`confirmImport(strategy, importMode)`**:
  - `importMode === 'replace_all'`:
    - Sử dụng `allValidItems` (fallback `prepareFileDeduplicatedItems([...cleanItems, ...conflicts.map(c => c.item)])`).
    - Nếu rỗng → giữ nguyên từ điển hiện tại và toast cảnh báo.
    - Nếu có dữ liệu → thay thế duy nhất `glossary`, giữ nguyên `pendingGlossary` và `reviewQueue`.
  - `importMode === 'append'`:
    - Khi `strategy === 'overwrite'` và `activeProject && onUpdateProject` và `overwrittenCount > 0`: thực hiện **1 lần gọi `onUpdateProject` nguyên tử** kết hợp cả cập nhật `updatesById` lẫn thêm mới các mục từ `cleanItems` (không để `onUpdateProject` ghi đè mất `cleanItems`).
    - Khi `strategy === 'overwrite'` và không có `activeProject`/`onUpdateProject` (hoặc `overwrittenCount === 0`): gọi nhánh cập nhật/thêm mới phù hợp mà không bỏ sót mục mới.
    - Khi `strategy === 'review'` hoặc `strategy === 'skip'`: giữ nguyên hành vi hàng chờ / bỏ qua mục trùng chữ Hán.

### `src/hooks/useProjects.ts`
- **`handleAddGlossaryItems(newItems)`**:
  - Dùng `Set<string>` chứa khóa `toCanonicalChineseKey` (hoặc `canonicalizeHan(text.trim()).replace(/\s+/g, '')`) từ `activeProj.glossary` và các mục đã thêm trong cùng batch.
  - Chỉ bỏ qua mục khi trùng khóa chữ Hán chuẩn hóa; **không** loại bỏ chỉ vì trùng nghĩa tiếng Việt.
- **`handleAddGlossaryItem(newItem, force?)`**:
  - Khi `force === false`: chỉ kiểm tra `isHanEquivalent(g.chinese, newItem.chinese)` (bỏ điều kiện `g.vietnamese.trim().toLowerCase() === cleanVietnamese`).
  - Khi `force === true`: giữ nguyên hành vi hiện tại (`g.chinese.trim() === newItem.chinese.trim()`).

## 3. UI Component Contracts

### `src/components/glossary-manager/ImportGuidelinesModal.tsx`
- **`ImportGuidelinesModalProps`**: không đổi chữ ký props (tương thích ngược 100%).
- **Bảng ánh xạ 3 thẻ thống kê theo `importMode`**:

| Chế độ (`importMode`) | Thẻ 1 | Thẻ 2 | Thẻ 3 |
|---|---|---|---|
| `replace_all` | `Tổng đọc được` (`totalParsed`) | `Hợp lệ sẽ thay thế` (`allValidCount`) | `Trùng nội bộ tệp` (`fileDuplicateCount`) |
| `append` | `Tổng đọc được` (`totalParsed`) | `Từ mới hợp lệ` (`cleanItems.length`) | `Trùng chữ Hán` (`conflicts.length`) |

- **Ghi chú minh bạch khi chênh lệch số lượng**:
  - Nếu `skippedRows > 0`: hiển thị rõ số dòng bỏ qua do thiếu Tiếng Trung hoặc Tiếng Việt.
  - Nếu `fileDuplicateCount > 0`: hiển thị rõ số mục trùng chữ Hán ngay trong nội bộ tệp sẽ được gộp (giữ lần xuất hiện đầu tiên).
- **Bảng trạng thái nút xác nhận `#btn-confirm-import-glossary`**:

| Chế độ | Điều kiện `strategy` | `disabled` | `variant` | Nhãn |
|---|---|---|---|---|
| `replace_all` | bất kỳ | `allValidCount === 0` | `danger` | `Thay toàn bộ thuật ngữ` |
| `append` | `skip` | `cleanItems.length === 0` | `primary` | `Xác nhận nhập từ điển` |
| `append` | `overwrite` | `cleanItems.length + systemChineseCount === 0` | `primary` | `Xác nhận nhập từ điển` |
| `append` | `review` | `cleanItems.length + conflicts.length === 0` | `primary` | `Xác nhận nhập từ điển` |

- Khi `importMode === 'append'` và `appendActionableCount === 0`, hiển thị ghi chú giải thích ngắn gọn (ví dụ: không có thuật ngữ chữ Hán mới nào để thêm ở chế độ Bỏ qua).

### `src/components/ui/Button.tsx`
- `VARIANT_STYLES.danger`: `'bg-danger text-white font-bold hover:bg-danger-darker active:bg-danger-darkest shadow-xs'`
- Giữ nguyên `disabled:opacity-50 disabled:cursor-not-allowed` để trạng thái khả dụng và vô hiệu hóa tách biệt rõ ràng.

### `src/components/ui/Badge.tsx`
- `TONE_STYLES.warning`: `'bg-warning/15 text-warning border-warning/40'`

### Semantic Token Mapping trong `ImportGuidelinesModal.tsx`
- Hộp lỗi / cảnh báo thay thế toàn bộ / ghi chú dòng bị loại hoặc trùng lặp:
  - Thay `bg-amber-950/40`, `bg-amber-950/30`, `border-amber-800/50`, `border-amber-800/40`, `text-amber-300`, `text-amber-200`, `text-amber-200/90`
  - Bằng `bg-warning/10`, `border-warning/35`, `text-warning` (tiêu đề/số nhấn), `text-text-main` (nội dung diễn giải) — riêng hộp lỗi đọc tệp dùng `bg-danger/10`, `border-danger/35`, `text-danger`, `text-text-main`.
- Con số thẻ 3 (`Trùng nội bộ tệp` / `Trùng chữ Hán`):
  - Khi giá trị `> 0`: `text-warning`.
  - Khi giá trị `=== 0`: `text-text-muted`.
