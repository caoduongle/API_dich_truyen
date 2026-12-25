# Research: Feature 182 — Bảo vệ số thứ tự tiêu đề chương khỏi bị biến đổi sai thành số khác

**Date**: 2026-12-26 | **Feature**: `specs/182-protect-chapter-title-numbers`

Tài liệu này chốt 5 quyết định kiến trúc sau khi rà soát toàn bộ đường dẫn xử lý tiêu đề chương và khớp từ điển trong repository. Không còn mục `[NEEDS CLARIFICATION]`.

## Decision 1: Đặt toàn bộ phân tích tiền tố số chương & đa hệ chữ số tại `src/lib/chapterTitle.ts`

- **Decision**: Mở rộng module lá thuần TypeScript `src/lib/chapterTitle.ts` (không import `src/lib/text.ts` hay `src/lib/glossaryMatch.ts`) với các helper thuần:
  - `isChineseNumeralChar(ch: string): boolean`
  - `isPureChineseNumeral(text: string): boolean`
  - `findChapterNumberPrefixSpan(line: string): { start: number; end: number } | null`
  - `parseVietnameseNumeral(raw: string): number | null`
  - `parseRomanNumeral(raw: string): number | null`
  - `parseChapterNumberFromTitle(title: string): number | null`
  - `reconcileTranslatedChapterTitleNumber(translatedTitle: string, sourceTitle: string): string`
  - `ensureChapterNumberMatchesSource(sourceText: string, translatedText: string, chapterTitle?: string): string`
- **Rationale**:
  - `src/lib/chapterTitle.ts` đã là Single Source of Truth (Feature 179) chứa sẵn `CHINESE_DIGIT_VALUES`, `CHINESE_UNIT_VALUES`, `parseChineseNumeral`, `NUMBERED_TITLE_RE`, `SPECIAL_VN_TITLE_RE`, `SPECIAL_ZH_TITLE_RE` và `resolveExportChapterTitle`.
  - Việc đặt logic mới ngay trong module lá này tránh vòng phụ thuộc tròn (circular dependency) khi `glossaryMatch.ts`, `useGlossaryApply.ts`, `translation/*`, `chapterTranslationService.ts`, `useWorkspaceState.ts` và `exportFormatter.ts` cùng tái sử dụng.
- **Alternatives considered**:
  - Đặt bộ phân tích số Hán trong `src/lib/glossaryMatch.ts`: bị loại vì trùng lặp bảng giá trị chữ số Hán và tách đôi quyền sở hữu tiêu đề chương.

## Decision 2: Bảo vệ kép tại `src/lib/glossaryMatch.ts` — Loại trừ tiền tố số chương + Ranh giới cụm số Hán

- **Decision**: Bổ sung 2 guard nội bộ dùng chung trong `src/lib/glossaryMatch.ts`:
  - `computeProtectedHeaderRanges(text: string)`: gọi `findChapterNumberPrefixSpan` trên từng dòng để thu thập dải UTF-16 cần khóa (chỉ gồm phần chỉ số chương như `第二十七章`, `第27章`, `Chương 27`; phần phụ đề phía sau vẫn được khớp bình thường).
  - `isBlockedByNumeralBoundary(text: string, startIndex: number, endIndex: number, surfaceForm: string): boolean`: khi `isPureChineseNumeral(surfaceForm)` là `true`, chặn khớp nếu ký tự liền trước hoặc liền sau là ký tự chữ số Hán (`isChineseNumeralChar`) hoặc nếu cụm nằm trong khuôn mẫu `第<num>[章节回卷]` (`prev === '第' && /[章节回卷]/.test(next)`).
  Áp dụng nhất quán cả 2 guard tại:
  1. `substituteGlossaryTermsSafely` (mở rộng `annotationStyle?: 'bracket-only' | 'inline-pair' | 'plain'`, tính chính xác offset UTF-16 trên văn bản gốc kể cả khi có `[...]` trước đó).
  2. `findNonOverlappingParagraphTerms` (loại bỏ cảnh báo giả `terminology` trong `checkGlossaryCompliance`).
  3. `selectRelevantGlossary` / `filterGlossaryForChapter` (chỉ đưa thuật ngữ vào `matchedInSource` nếu có ít nhất 1 vị trí khớp hợp lệ không bị chặn bởi 2 guard trên).
- **Rationale**:
  - Xử lý tận gốc mọi vị trí khiến một mục từ điển dạng thuần chữ số như `十七 → Mười bảy` phá hỏng `第二十七章`, `第三十七章`, ..., `第一百二十七章`, hoặc `二十七岁`, đồng thời vẫn giữ nguyên hành vi đúng cho `第二十七章 十七的秘密` và `认识十七`.
  - Tổng quát hóa cho mọi mục từ điển thuần chữ số (`十三`, `二十`, `一百`...) và mọi số chương, không hardcode riêng cho số 7 hay 17.
- **Alternatives considered**:
  - Danh sách đen riêng cho `十七`: bị loại vì không xử lý được `十三`, `二十`, `一百`...
  - Bỏ qua khớp từ điển cho toàn bộ dòng tiêu đề đầu tiên: bị loại vì làm mất tên nhân vật/địa danh hợp lệ trong phụ đề (như `第二十七章 十七的秘密`).

## Decision 3: Hợp nhất áp dụng từ điển hàng loạt (`src/hooks/useGlossaryApply.ts`) vào `substituteGlossaryTermsSafely`

- **Decision**: Thay thế vòng lặp ghép regex `new RegExp(escapedTerms.join('|'), 'g')` trong `src/hooks/useGlossaryApply.ts` bằng `substituteGlossaryTermsSafely(fullChap.sourceText, glossary, { minHanLength: 2, annotationStyle: 'plain' })`.
- **Rationale**:
  - Xóa bỏ logic thay thế trùng lặp ở tầng hook (Constitution Nguyên tắc II & III).
  - Giữ nguyên đầu ra plain text tương thích 100% với `useGlossaryApply.test.ts`, đồng thời tự động kế thừa bảo vệ tiền tố số chương, ranh giới số Hán, ưu tiên cụm dài nhất và tương đương Phồn/Giản thể.
- **Alternatives considered**:
  - Nhân bản logic bảo vệ tiền tố và ranh giới số Hán vào regex của `useGlossaryApply.ts`: bị loại vì dễ lệch hành vi với bước tiền xử lý khi dịch thật.

## Decision 4: Chốt chặn đối chiếu số chương tất định xuyên suốt Dịch, Chuốt, Tự sửa và Xuất bản

- **Decision**:
  - Gọi `ensureChapterNumberMatchesSource` sau khi xử lý tiêu đề trong: `src/services/translation/rawTranslation.ts`, `src/services/translation/polishTranslation.ts`, `src/services/chapterTranslationService.ts`, và `src/hooks/useWorkspaceState.ts` (luồng dịch thô và chuốt văn thủ công).
  - Mở rộng `checkChapterTitleIntegrity` (`src/services/translation/translationValidation.ts`) để phát sinh cảnh báo tất định `type: 'mistranslation'`, `source: 'deterministic'`, `paragraphIndex: 0`, tiền tố `[Tiêu đề chương]` khi cả tiêu đề nguồn lẫn tiêu đề dịch đều có số chương rõ ràng nhưng khác nhau.
  - Cập nhật `repairTargetedChapterDefects` (`src/services/translation/targetedRepair.ts`) sửa tất định lỗi lệch số tiêu đề bằng `reconcileTranslatedChapterTitleNumber` (0 API call).
  - Đối chiếu lại số chương ngay trong `resolveExportChapterTitle` (`src/lib/chapterTitle.ts`) dựa trên `sourceText` / `chapterTitle`, để các chương cũ đã lưu sai kiểu `"Chương mười bảy: Sương mù"` (nguyên tác `第三十七章 迷雾`) tự động xuất ra `"Chương 37: Sương mù"`.
- **Rationale**: Bảo vệ nhiều lớp (defense-in-depth): kể cả khi AI sinh nhầm số chương hoặc dữ liệu cũ đã lưu sai trước khi vá lỗi, số chương vẫn luôn được khôi phục chính xác với 0 API call bổ sung và không làm rơi phụ đề tiếng Việt.
- **Alternatives considered**:
  - Chỉ chỉnh prompt AI: bị loại vì không bảo đảm tuyệt đối 100% và không khắc phục được các chương cũ đã dịch khi xuất TXT.

## Decision 5: Bảo toàn nguyên trạng tiêu đề hợp lệ và chương đặc biệt không đánh số

- **Decision**: Chỉ ghi đè tiền tố số chương khi **cả hai** tiêu đề (nguyên tác và bản dịch) đều parse được số nguyên dương hợp lệ **và** `translatedNum !== sourceNum`. Giữ nguyên:
  - Các tiêu đề đặc biệt không đánh số (`Lời mở đầu`, `Ngoại truyện`, `Vĩ thanh`, `Chương cuối`, `Hậu ký`) vì `parseChapterNumberFromTitle` trả về `null`.
  - Các tiêu đề đã khớp giá trị số (ví dụ `第十七章` + `"Chương mười bảy: Ước hẹn"` đều là `17`).
  - Toàn bộ phần đứng sau tiền tố số chương (`:`, `-`, `(Thượng)`/`(Trung)`/`(Hạ)`, tên phụ đề).
- **Rationale**: Không gây biến đổi ngoài ý muốn cho tiêu đề đúng hoặc tiêu đề không đánh số (`FR-007`).
- **Alternatives considered**:
  - Ép đổi mọi số chương viết bằng chữ sang số Ả Rập kể cả khi đã khớp đúng: bị loại vì gây thay đổi không cần thiết cho bản dịch hợp lệ.
