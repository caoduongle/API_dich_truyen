# Interface Contracts: Feature 182 — Bảo vệ số thứ tự tiêu đề chương

**Date**: 2026-12-26 | **Feature**: `specs/182-protect-chapter-title-numbers`

## 1. `src/lib/chapterTitle.ts`

### `isChineseNumeralChar(ch: string): boolean`
- Trả về `true` khi `ch` thuộc `CHINESE_DIGIT_VALUES` hoặc `CHINESE_UNIT_VALUES` (bao gồm giản thể, phồn thể, chữ số hoa tài chính sau `normalize('NFKC')`).

### `isPureChineseNumeral(text: string): boolean`
- Cắt khoảng trắng hai đầu, chuẩn hóa `NFKC`; trả về `true` khi chuỗi không rỗng và **mọi** code point đều thỏa `isChineseNumeralChar`.
- Ví dụ: `'十七'` → `true`, `'二十七'` → `true`, `'十三'` → `true`, `'十七岁'` → `false`, `'林七'` → `false`, `''` → `false`.

### `findChapterNumberPrefixSpan(line: string): ChapterNumberPrefixSpan | null`
- Nhận một dòng văn bản (chưa hoặc đã bọc decorator Markdown), bỏ qua lời thoại mở ngoặc.
- Trả về `{ start, end }` UTF-16 trỏ chính xác tới phần chỉ số chương trên `line`:
  - `'第二十七章 十七的秘密'` → `line.slice(start, end) === '第二十七章'`
  - `'第貳拾柒章 暗夜'` → `line.slice(start, end) === '第貳拾柒章'`
  - `'第27章: Tiêu đề'` → `line.slice(start, end) === '第27章'`
  - `'Chương 27: Đêm tối'` → `line.slice(start, end) === 'Chương 27'`
  - `'Chương mười bảy: Sương mù'` → `line.slice(start, end) === 'Chương mười bảy'`
  - `'Chương hai mươi bảy (Thượng)'` → `line.slice(start, end) === 'Chương hai mươi bảy'`
  - `'Lời mở đầu'` → `null`
  - `'Đoạn văn nói về Chương 12 trong câu.'` → `null` (chỉ nhận dòng tiêu đề hợp lệ).

### `parseVietnameseNumeral(raw: string): number | null`
- Phân tích chữ số tiếng Việt & Hán-Việt phổ thông không phân biệt hoa/thường:
  - Hỗ trợ đơn vị `trăm`/`bách`, `ngàn`/`nghìn`/`thiên`, `vạn`, `mươi`/`mười`/`thập`, `linh`/`lẻ`, và chữ số `không`/`một`/`mốt`/`hai`/`ba`/`bốn`/`tư`/`năm`/`lăm`/`sáu`/`bảy`/`tám`/`chín`, `nhất`/`nhị`/`tam`/`tứ`/`ngũ`/`lục`/`thất`/`bát`/`cửu`.
  - Trả về số nguyên trong `[1, 999_999]`, hoặc `null` nếu có từ không hợp lệ hoặc cấu trúc sai.
  - Phải khớp chính xác các ca: `'bảy' -> 7`, `'mười bảy' -> 17`, `'hai mươi bảy' -> 27`, `'ba mươi bảy' -> 37`, `'một trăm linh bảy' -> 107`, `'một trăm mười bảy' -> 117`, `'một trăm hai mươi bảy' -> 127`, `'thập thất' -> 17`, `'nhị thập thất' -> 27`.

### `parseRomanNumeral(raw: string): number | null`
- Phân tích số La Mã hợp lệ dạng chuẩn (`VII -> 7`, `XVII -> 17`, `XXVII -> 27`, `XXXVII -> 37`), kiểm tra chặt thứ tự trừ hợp lệ; trả về `null` nếu không hợp lệ hoặc ngoài `[1, 999_999]`.

### `parseChapterNumberFromTitle(title: string): number | null`
- Dùng `findChapterNumberPrefixSpan` lấy đúng phần tiền tố số chương, trích phần token số bên trong và thử theo thứ tự: số Ả Rập → `parseChineseNumeral` → `parseRomanNumeral` → `parseVietnameseNumeral`.
- Trả về `null` cho tiêu đề đặc biệt (`Lời mở đầu`, `Ngoại truyện`, `Vĩ thanh`, `Chương cuối`, `Hậu ký`) hoặc tiêu đề không có số.

### `reconcileTranslatedChapterTitleNumber(translatedTitle: string, sourceTitle: string): string`
- Tính `sourceNum = parseChapterNumberFromTitle(sourceTitle)` và `transNum = parseChapterNumberFromTitle(translatedTitle)`.
- Nếu `sourceNum === null || transNum === null || sourceNum === transNum` → trả nguyên `translatedTitle`.
- Ngược lại, dùng `findChapterNumberPrefixSpan(translatedTitle)` thay đúng phần span tiền tố số chương bằng nhãn giữ đúng loại (`Chương ${sourceNum}`, `Chapter ${sourceNum}`, `Hồi ${sourceNum}`, `Quyển ${sourceNum}`, `Tập ${sourceNum}`, `Thứ ${sourceNum} chương`), bảo toàn nguyên vẹn dấu câu phân cách, `(Thượng)`/`(Trung)`/`(Hạ)` và phần phụ đề tiếng Việt.

### `ensureChapterNumberMatchesSource(sourceText: string, translatedText: string, chapterTitle?: string): string`
- Tìm tiêu đề nguồn có số chương hợp lệ theo thứ tự: `extractChapterTitle(sourceText)` → nếu không có số, thử `chapterTitle` (nếu không phải placeholder).
- Tìm tiêu đề dòng đầu trong `translatedText` (`separateChapterTitleAndBody` → dòng nội dung đầu tiên).
- Nếu cả hai đều có số và khác nhau → thay duy nhất phần dòng tiêu đề đó bằng kết quả `reconcileTranslatedChapterTitleNumber`, giữ nguyên 100% phần thân và dấu xuống dòng.

### `resolveExportChapterTitle(input)` (cập nhật)
- Sau khi chọn được tiêu đề tiếng Việt sạch theo thứ tự ưu tiên cũ (`translated_body` → `chapter_metadata` → `fallback_numbered`), đối chiếu số chương của `formattedTitle` với `sourceSeed = extractChapterTitle(input.sourceText || '') || (!isPlaceholderChapterTitle(input.chapterTitle) ? input.chapterTitle : '')`.
- Nếu lệch số → cập nhật `formattedTitle = reconcileTranslatedChapterTitleNumber(formattedTitle, sourceSeed)`.

## 2. `src/lib/glossaryMatch.ts`

- **`substituteGlossaryTermsSafely(sourceText, glossary, options)`**:
  - Hỗ trợ `annotationStyle?: 'bracket-only' | 'inline-pair' | 'plain'` (mặc định giữ nguyên `'bracket-only'`).
  - Tính `protectedRanges = computeProtectedHeaderRanges(sourceText)` trên toàn chuỗi `sourceText` trước khi duyệt từng phân đoạn.
  - Theo dõi `segOffset` (offset UTF-16 toàn cục trong `sourceText`) khi duyệt qua từng phân đoạn ngoài `[...]`.
  - Bỏ qua mọi ứng viên giao cắt `protectedRanges` hoặc thỏa `isBlockedByNumeralBoundary(sourceText, globalStart, globalEnd, matchedForm)`.
- **`findNonOverlappingParagraphTerms(sourceParagraph, candidateItems)`**:
  - Tính `protectedRanges = computeProtectedHeaderRanges(sourceParagraph)`.
  - Bỏ qua mọi hit giao cắt `protectedRanges` hoặc thỏa `isBlockedByNumeralBoundary(sourceParagraph, startIndex, endIndex, candidateSlice)`.
- **`selectRelevantGlossary(sourceText, glossary, options)`** / **`filterGlossaryForChapter`**:
  - Kiểm tra mọi surface form có ít nhất 1 lần xuất hiện nằm ngoài `protectedRanges` và không bị chặn bởi `isBlockedByNumeralBoundary` trước khi đánh dấu `isMatched = true`.

## 3. `src/hooks/useGlossaryApply.ts`

- Thay toàn bộ bước ghép regex thay thế thủ công bằng:
  ```ts
  const { substitutedText, substitutedTerms } = substituteGlossaryTermsSafely(
    fullChap.sourceText,
    glossary,
    { minHanLength: 2, annotationStyle: 'plain' }
  );
  ```
- Giữ nguyên cấu trúc trả về hook, `processedSourceText`, `saveChaptersToDB`, và định dạng log.

## 4. `src/services/translation/*` & `src/hooks/useWorkspaceState.ts`

- **`translationValidation.ts` (`checkChapterTitleIntegrity`)**:
  - Sau khi kiểm tra `raw_leak` và thiếu tiêu đề, kiểm tra nếu `sourceTitle` (hoặc `cleanMeta` hợp lệ) có `sourceNum !== null` và `transTitle` có `transNum !== null && transNum !== sourceNum`, phát sinh lỗi tất định `type: 'mistranslation'`, `severity: 'critical'`, `paragraphIndex: 0`, `source: 'deterministic'`, tiền tố `[Tiêu đề chương]`.
- **`targetedRepair.ts` (`repairTargetedChapterDefects`)**:
  - Nhận diện thêm lỗi `[Tiêu đề chương]` có `type === 'mistranslation'`; khi `liveTitleDefects` chứa lỗi lệch số và `reconcileTranslatedChapterTitleNumber` cho kết quả khác dòng đầu hiện tại (`0` chữ Hán), thay thẳng dòng đầu bằng tiêu đề đã sửa số (`0` API call) và đánh dấu `repaired: true`.
- **`rawTranslation.ts`**, **`polishTranslation.ts`**, **`chapterTranslationService.ts`**, **`useWorkspaceState.ts`**:
  - Gọi `ensureChapterNumberMatchesSource` sau khi tách/bảo toàn tiêu đề ở cả Phase 1 và Phase 2 (kể cả luồng dịch thủ công).
