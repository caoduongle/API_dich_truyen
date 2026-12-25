# Data Model: Feature 181 — Nhập từ điển bảo toàn thuật ngữ đồng nghĩa

**Date**: 2026-12-22 | **Feature**: `specs/181-glossary-import-preserve-synonyms`

Feature này **không thay đổi** schema lưu trữ IndexedDB hay định nghĩa `GlossaryItem` trong `src/types.ts` (tuân thủ Constitution Nguyên tắc IV). Mọi thay đổi dữ liệu chỉ nằm ở logic phân loại nhập liệu phía bộ nhớ và view model hiển thị xem trước.

## Entities & Types

### 1. `GlossaryItem` (không đổi schema)

- **Location**: `src/types/glossary.ts` (re-export từ `src/types.ts`)
- **Identity Key (cho khử trùng & phát hiện xung đột nhập liệu)**:
  - `toCanonicalChineseKey(chinese) = canonicalizeHan(chinese.trim()).replace(/\s+/g, '')`
  - Hai mục được xem là trùng lặp **chỉ khi** có cùng `toCanonicalChineseKey(chinese)`.
  - Trường `vietnamese` **không** tham gia vào định danh trùng lặp (cho phép nhiều chữ Hán gốc khác nhau ánh xạ về cùng một nghĩa tiếng Việt).
- **Required fields khi nhập**:
  - `chinese` (sau `trim()` khác rỗng)
  - `vietnamese` (sau `trim()` khác rỗng)
- **Unchanged metadata**: `pinyin`, `type`, `note`, `variants`, `createdAt`, `origin`, `isPinned`, `characterProfile`.

### 2. `ImportConflictItem` (tương thích ngược union type)

- **Location**: `src/services/glossaryIO.ts`
- **Fields**:
  - `item`: `GlossaryItem & { reason: string }`
  - `conflictKind`: `'system_chinese' | 'system_vietnamese' | 'file_duplicate'` (giữ nguyên union để không phá vỡ consumer/type cũ; từ Feature 181, `analyzeGlossaryImportConflicts` chỉ phát sinh `'system_chinese'` và `'file_duplicate'`)
  - `existingId?: string` (chỉ có khi `conflictKind === 'system_chinese'`)
  - `existingItem?: GlossaryItem` (chỉ có khi `conflictKind === 'system_chinese'`)

### 3. `GlossaryImportPreview` (bổ sung 1 trường tùy chọn tương thích ngược)

- **Location**: `src/services/glossaryIO.ts`
- **Fields**:
  - `fileName: string`
  - `mode: 'direct' | 'ai'`
  - `sourceFormat: 'md' | 'csv' | 'json' | 'txt'`
  - `cleanItems: Omit<GlossaryItem, 'id'>[]` — các mục hợp lệ có khóa chữ Hán chuẩn hóa **chưa từng xuất hiện** trong từ điển chính hiện tại và là lần xuất hiện đầu tiên trong tệp.
  - `conflicts: ImportConflictItem[]` — hợp gồm mục trùng chữ Hán với từ điển chính (`system_chinese`) và mục lặp lại chữ Hán ngay trong nội bộ tệp (`file_duplicate`).
  - `allValidItems?: Omit<GlossaryItem, 'id'>[]` — toàn bộ mục hợp lệ đã khử trùng **nội bộ tệp** theo khóa chữ Hán chuẩn hóa (dùng cho `replace_all`).
  - `fileDuplicateCount?: number` *(mới, tùy chọn)* — số mục bị gộp/đánh dấu lặp nội bộ tệp theo khóa chữ Hán chuẩn hóa.
  - `skippedRows: number` — số dòng không hợp lệ từ bước parse (thiếu chữ Hán hoặc thiếu nghĩa Việt).
  - `warnings: string[]`
  - `rawTextForAiFallback?: string`

### 4. `ImportModeViewMetrics` (derived view model nội bộ tại `ImportGuidelinesModal.tsx`)

Không lưu xuống storage, tính toán tức thời từ `importPreview`, `importMode`, và `strategy`:

- `totalParsed`: `cleanItems.length + conflicts.length`
- `fileDuplicateCount`: `importPreview.fileDuplicateCount ?? conflicts.filter(c => c.conflictKind === 'file_duplicate').length`
- `systemChineseCount`: `conflicts.filter(c => c.conflictKind === 'system_chinese').length`
- `allValidCount`: `importPreview.allValidItems?.length ?? (cleanItems.length + systemChineseCount)`
- `appendActionableCount`:
  - `strategy === 'skip'` → `cleanItems.length`
  - `strategy === 'overwrite'` → `cleanItems.length + systemChineseCount`
  - `strategy === 'review'` → `cleanItems.length + conflicts.length`

## Validation Rules & Mathematical Invariants

1. **FR-001 / FR-002 (Khóa chữ Hán duy nhất)**:
   - Không có mục nào có `toCanonicalChineseKey(a.chinese) !== toCanonicalChineseKey(b.chinese)` được xem là trùng lặp, dù `a.vietnamese === b.vietnamese`.
2. **FR-003 (Phân hoạch không chồng lấn & bảo toàn số lượng)**:
   - Mỗi dòng hợp lệ sau bước parse thuộc đúng **một** trong 3 tập: `cleanItems`, `system_chinese`, hoặc `file_duplicate`.
   - `totalParsed === cleanItems.length + systemChineseCount + fileDuplicateCount`
   - `allValidCount === cleanItems.length + systemChineseCount === totalParsed - fileDuplicateCount`
   - Ví dụ tệp `tu-dien-dai-phat-thanh-kinh-di-da-sua.json` (400 chữ Hán khác nhau, trùng 400 với từ điển cũ):
     - `totalParsed = 400`, `fileDuplicateCount = 0`, `allValidCount = 400`.
     - Chế độ `replace_all`: `Tổng đọc được: 400`, `Hợp lệ sẽ thay thế: 400`, `Trùng nội bộ tệp: 0`.
     - Chế độ `append`: `Tổng đọc được: 400`, `Từ mới hợp lệ: 0`, `Trùng chữ Hán: 400`.
3. **FR-006 (An toàn khi thay thế toàn bộ)**:
   - `replace_all` bị chặn khi `allValidCount === 0`.
   - `pendingGlossary` và `reviewQueue` luôn được giữ nguyên 100%.
4. **FR-009 (Bảo toàn khi lưu nguyên tử)**:
   - `append` + `overwrite` (khi có `overwrittenCount > 0` và `activeProject && onUpdateProject`): lưu trong 1 lần gọi `onUpdateProject` gồm cả mục được ghi đè lẫn mục mới `cleanItems`.
   - `handleAddGlossaryItems` và `handleAddGlossaryItem` chỉ bỏ qua khi trùng khóa chữ Hán chuẩn hóa (`canonicalizeHan`).

## State Transitions (Import Modal)

```text
idle (chưa chọn tệp)
  │  chọn / kéo-thả tệp
  ▼
analyzing (isAnalyzingMd = true)
  ├─ lỗi đọc / 0 dòng hợp lệ ──► error (hiển thị hộp cảnh báo token semantic)
  └─ có dữ liệu hợp lệ ──► preview (mặc định importMode = 'append', strategy = 'review')
                              │
                              ├─ chuyển tab importMode = 'replace_all'
                              │    └─ 3 thẻ thống kê đổi ngữ cảnh: Tổng đọc được / Hợp lệ sẽ thay thế / Trùng nội bộ tệp
                              │    └─ allValidCount === 0 → nút xác nhận disabled + cảnh báo chặn thay thế
                              │    └─ allValidCount > 0 → nút xác nhận danger nổi bật → showConfirm → confirmImport('overwrite', 'replace_all')
                              │
                              └─ giữ importMode = 'append'
                                   └─ 3 thẻ thống kê: Tổng đọc được / Từ mới hợp lệ / Trùng chữ Hán
                                   └─ appendActionableCount === 0 → nút xác nhận disabled + lý do
                                   └─ appendActionableCount > 0 → nút xác nhận primary → confirmImport(strategy, 'append')
```
