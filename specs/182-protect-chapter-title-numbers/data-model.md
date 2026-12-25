# Data Model: Feature 182 — Bảo vệ số thứ tự tiêu đề chương

**Date**: 2026-12-26 | **Feature**: `specs/182-protect-chapter-title-numbers`

Feature này **không thay đổi** bất kỳ schema lưu trữ nào trong `src/types.ts` hoặc IndexedDB (tuân thủ Constitution Nguyên tắc IV). Mọi kiểu dữ liệu đều là cấu trúc thuần in-memory phục vụ phân tích tiêu đề và bảo vệ khớp từ điển.

## In-Memory Structures

### 1. `ChapterNumberPrefixSpan`
- **Location**: `src/lib/chapterTitle.ts`
- **Shape**:
  ```ts
  export interface ChapterNumberPrefixSpan {
    start: number; // UTF-16 start offset trên dòng (thường sau các ký tự trang trí đầu dòng nếu có)
    end: number;   // UTF-16 end offset ngay sau phần chỉ số chương (chưa gồm dấu ':' / '-' / phụ đề)
  }
  ```
- **Example**:
  - `"第二十七章 十七的秘密"` → span bao trọn `"第二十七章"`, phần `" 十七的秘密"` nằm ngoài span nên vẫn khớp từ điển bình thường.
  - `"### **Chương mười bảy: Người quen**"` → span bao trọn `"Chương mười bảy"`, phần `": Người quen**"` nằm ngoài span.
  - `"Lời mở đầu: Khởi nguyên"` → `null` (không có số chương).

### 2. `ProtectedTextRange` (nội bộ `src/lib/glossaryMatch.ts`)
- **Shape**: `{ start: number; end: number }` (tọa độ UTF-16 tính trên toàn chuỗi văn bản nhiều dòng).
- **Derivation**: Tính từ `findChapterNumberPrefixSpan` trên từng dòng của `sourceText`, cộng dồn offset đầu dòng.

### 3. `SafeSubstitutionOptions` (mở rộng tương thích ngược)
- **Location**: `src/lib/glossaryMatch.ts`
- **Change**: Bổ sung giá trị `'plain'` vào union `annotationStyle`:
  ```ts
  options?: { minHanLength?: number; annotationStyle?: 'bracket-only' | 'inline-pair' | 'plain' }
  ```
  - `'bracket-only'` *(mặc định cũ)*: `[Tên_Việt]`
  - `'inline-pair'`: `Chữ_Hán[Tên_Việt]`
  - `'plain'` *(mới cho `useGlossaryApply`)*: `Tên_Việt`

### 4. `ParsedChapterTitleNumber` (kết quả nội bộ / public number helper)
- **Supported representations** trong `parseChapterNumberFromTitle(title)`:
  - Số Ả Rập: `Chương 27`, `第27章`, `Chapter 27`
  - Chữ số Hán giản thể, phồn thể, dạng tài chính, toàn giác NFKC: `第二十七章`, `第貳拾柒章`, `第２７章`, `第一百零七章`, `第一百一十七章`, `第一百二十七章`
  - Chữ số tiếng Việt: `Chương bảy`, `Chương mười bảy`, `Chương hai mươi bảy`, `Chương một trăm linh bảy`, `Chương một trăm lẻ bảy`, `Chương một trăm hai mươi bảy` (hỗ trợ `mốt`, `tư`, `lăm`, `lẻ`, `linh`)
  - Chữ số Hán-Việt: `Chương thất`, `Chương thập thất`, `Chương nhị thập thất`, `Chương tam thập thất`, `Chương bách thất`
  - Chữ số La Mã: `Chương VII`, `Chương XVII`, `Chương XXVII`
- **Range**: Số nguyên dương `1 <= n <= 999_999`; trả về `null` cho tiêu đề đặc biệt không đánh số (`Lời mở đầu`, `Ngoại truyện`, `Vĩ thanh`, `Chương cuối`, `Hậu ký`) hoặc chuỗi không phải tiêu đề đánh số.

### 5. Title Mismatch Defect (`DirectQaCritiqueIssue` hiện có)
- **Location**: `src/services/translation/translationValidation.ts`
- **Emitted shape** khi `sourceNum !== null && transNum !== null && sourceNum !== transNum`:
  - `type: 'mistranslation'`
  - `severity: 'critical'`
  - `targetText: transTitle`
  - `description: '[Tiêu đề chương] Số chương trong bản dịch (${transNum}) không khớp nguyên tác (${sourceNum}).'`
  - `paragraphIndex: 0`
  - `source: 'deterministic'`

## Validation Rules & Invariants

1. **FR-001**: Không có bất kỳ vị trí khớp từ điển nào được giao cắt (`startIndex < range.end && endIndex > range.start`) với `ProtectedTextRange` (tiền tố số chương).
2. **FR-002 / FR-003**: Với mọi mục có `isPureChineseNumeral(surfaceForm) === true`, vị trí khớp `[startIndex, endIndex)` bị từ chối nếu:
   - ký tự ngay trước hoặc ngay sau là chữ số Hán (`isChineseNumeralChar`), hoặc
   - `prevChar === '第'` và `nextChar` thuộc `[章节回卷]`.
3. **FR-004 / FR-005 / FR-007**: `reconcileTranslatedChapterTitleNumber(translatedTitle, sourceTitle)` chỉ thay thế phần span số chương khi `sourceNum !== null && transNum !== null && sourceNum !== transNum`, thay bằng `Chương ${sourceNum}` (giữ nguyên tiền tố/hậu tố nếu là `Chapter`/`Hồi`/`Quyển`/`Tập`/`Thứ ... chương`, hoặc mặc định chuẩn hóa `Chương ${sourceNum}` cho tiếng Việt).
4. **FR-006**: `resolveExportChapterTitle` luôn kiểm chứng số chương của `formattedTitle` đối chiếu với `sourceText` (ưu tiên `extractChapterTitle(sourceText)`) và fallback sang `chapterTitle` (nếu có số chương hợp lệ và không phải placeholder).

## Pipeline Flow

```text
sourceText + chapterTitle
  ├─► filterGlossaryForChapter / selectRelevantGlossary
  │     (bỏ qua tiền tố số chương & ranh giới cụm số Hán)
  ├─► substituteGlossaryTermsSafely (plain / bracket-only / inline-pair)
  │     (bỏ qua tiền tố số chương & ranh giới cụm số Hán)
  ├─► Phase 1 rawTranslation ──► ensureChapterNumberMatchesSource
  ├─► Phase 2 polishTranslation ──► ensureChapterNumberMatchesSource
  ├─► QA checkChapterTitleIntegrity ──► phát hiện lệch số (mistranslation, deterministic)
  ├─► targetedRepair ──► sửa tất định 0 API call via reconcileTranslatedChapterTitleNumber
  └─► resolveExportChapterTitle ──► sửa số chương cho cả dữ liệu cũ khi xuất Web/Audio/TXT
```
