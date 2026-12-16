# Phase 0 Research: Đảm bảo tiêu đề chương tiếng Việt khi dịch và xuất TXT

**Feature**: `179-chapter-title-preservation-export`
**Spec**: [spec.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/179-chapter-title-preservation-export/spec.md)
**Date**: 2026-12-16

---

## R1 — Hợp nhất logic tiêu đề về một nguồn chân lý duy nhất (`src/lib/chapterTitle.ts`)

### Decision
Tạo một **module lá (leaf module)** thuần, zero-dependency duy nhất tại `src/lib/chapterTitle.ts` (tự khai báo regex/bộ đếm ký tự Hán nội bộ, **tuyệt đối không import** từ `src/lib/text.ts` để tránh circular dependency) để hợp nhất toàn bộ xử lý tiêu đề chương:
- Chuyển đổi chữ số Hán phức tạp sang số Ả Rập (`parseChineseNumeral`), hỗ trợ NFKC toàn giác (`第１２章`), biến thể phồn thể (`兩`, `萬`), ghép vị trí từng chữ số (`二零二五` -> `2025`, `一零五` -> `105`), và chặn tràn số `1 <= n <= 999_999`.
- Gỡ bỏ ký tự trang trí/định dạng bọc ngoài tiêu đề như `***`, `###`, `**...**`, gạch ngang (`stripTitleDecorators`).
- Nhận diện tiêu đề chương đánh số và tiêu đề đặc biệt (`Lời mở đầu`, `Mở đầu`, `Ngoại truyện`, `Vĩ thanh`, `Chương cuối`, `Hậu ký`, `Quyển`, `Tập`, `Hồi`, `楔子`, `序章`, `序幕`, `引子`, `番外`, `尾声`, `终章`, `后记`) kèm bảo vệ chống nhận nhầm hội thoại/câu dài (`<= 160` ký tự, tiêu đề đặc biệt chỉ khớp khi kết thúc dòng hoặc theo sau bởi số/dấu phân cách `:`, `.`, `-`, `—`, `(`, không khớp câu văn xuôi thường) (`isChapterTitleLine`, `isCleanVietnameseChapterTitle`).
- Tách tiêu đề dính câu mở đầu (`separateChapterTitleAndBody`), trích xuất tiêu đề (`extractChapterTitle`), bảo toàn tiêu đề giữa các vòng dịch/chuốt (`ensureChapterTitlePreserved`).
- Bổ sung tiêu đề nguồn vào đầu ngữ cảnh dịch (`ensureSourceTextIncludesChapterTitle`) và sinh tiêu đề dự phòng 0% chữ Hán (`buildFallbackVietnameseTitle`).

Giữ nguyên 100% tương thích import hiện có bằng cách re-export `isChapterTitleLine`, `extractChapterTitle`, `separateChapterTitleAndBody`, `ensureChapterTitlePreserved` từ `src/lib/text.ts` và `separateChapterTitleAndBody` từ `src/utils/textCleaner.ts`, xóa bỏ các bản cài đặt trùng lặp. Trong `src/services/translation/structureParity.ts`, kiểm tra thêm `srcSplit.hasTitle !== tgtSplit.hasTitle` trước nhánh ngắn mạch bằng số đoạn ở `alignBodyParagraphs` để tránh che mất lỗi thiếu đoạn thân.

### Rationale
Hiện tại logic nhận diện và tách tiêu đề bị phân tán ở 4 nơi (`src/lib/text.ts`, `src/utils/textCleaner.ts`, `src/utils/exportFormatter.ts`, `src/services/translation/structureParity.ts`) với các regex khác nhau. Điều này khiến:
- Tiêu đề có Markdown (`**Chương 1: ...**`, `# Chương 1: ...`) bị sót ở bước tách hoặc xuất TXT.
- Tiêu đề đặc biệt như `Lời mở đầu`, `Ngoại truyện`, `Vĩ thanh`, `Chương cuối`, `Hậu ký` không khớp `CHAPTER_TITLE_REGEX` ở `src/lib/text.ts` nên bị rớt ở `ensureChapterTitlePreserved` hoặc bị gắn nhầm thành `Chương 1: Lời mở đầu` ở `normalizeChapterTitle`.

### Alternatives Considered
- **Chỉnh sửa rời rạc regex ở cả 4 file**: Bị loại vì chắc chắn tiếp tục trôi lệch khi mở rộng hoặc sửa lỗi về sau, vi phạm nguyên tắc không lặp logic.

---

## R2 — Bảo đảm dịch tiêu đề ngay cả khi `sourceText` bị tách bỏ dòng tiêu đề (`FR-001`, `FR-002`)

### Decision
Không làm biến đổi dữ liệu `chapter.sourceText` đang lưu trong IndexedDB và không thay đổi schema/hành vi lưu trữ của `parseTxtContent`. Thay vào đó, tại điểm đầu vào dịch chương (`src/services/chapterTranslationService.ts` và luồng dịch/chuốt tay 1 chương trong `src/hooks/useWorkspaceState.ts`), đồng bộ cả văn bản gốc và văn bản tiền xử lý qua `ensureSourceTextIncludesChapterTitle(..., chapter.title)` (chạy `sanitizePromptInput` và giới hạn an toàn độ dài tiêu đề `<= 200` ký tự trước khi ghép vào prompt):
1. Nếu dòng đầu của `sourceText` đã là một dòng tiêu đề chương hợp lệ -> giữ nguyên (không nhân đôi tiêu đề).
2. Nếu `sourceText` không có dòng tiêu đề ở đầu và `chapter.title` có chứa ký tự chữ Hán -> tính đồng thời `effectiveRawSourceText = ensureSourceTextIncludesChapterTitle(chapter.sourceText, chapter.title).effectiveSourceText` và `effectivePhase1Input = hasProcessedText ? ensureSourceTextIncludesChapterTitle(chapter.processedSourceText, chapter.title).effectiveSourceText : effectiveRawSourceText`, đồng thời chạy `filterGlossaryForChapter(effectiveRawSourceText, ...)` để không mất thuật ngữ nằm trong tiêu đề; truyền `effectiveRawSourceText` cho GĐ2, GĐ3 và `evaluateAndMergePolishRound` (cả ở auto lẫn `useWorkspaceState.ts`) để tránh lệch `sliceRawSourceChunks` và tránh lệch số đoạn `1/5`.
3. Nếu `sourceText` không có dòng tiêu đề và `chapter.title` đã là tiếng Việt sạch (0 chữ Hán, không phải nhãn giữ chỗ chung chung) -> giữ lại tự động ở dòng đầu bản dịch khi Phase 1 không sinh tiêu đề riêng (tốn 0 token AI và tôn trọng tên chương người dùng đã sửa theo `FR-008`).

### Rationale
`parseTxtContent` trong `src/utils/fileParser.ts` tách dòng tiêu đề ra lưu vào `chapter.title` và cắt khỏi `chapter.sourceText`. Xử lý tại ranh giới chuẩn bị ngữ cảnh dịch giúp giải quyết triệt để cho cả truyện nhập mới lẫn hàng trăm chương cũ đã nằm sẵn trong IndexedDB mà không cần migration hay sửa schema.

### Alternatives Considered
- **Sửa `parseTxtContent` để giữ nguyên dòng tiêu đề trong `sourceText`**: Bị loại vì không khắc phục được các dự án đã nhập vào IndexedDB trước đó, cũng như các chương từ EPUB hoặc tạo tay chỉ có tiêu đề trong `chapter.title`.

---

## R3 — Phân giải tiêu đề xuất TXT sạch 0% chữ Hán & chuyển đổi số Hán (`FR-004`–`FR-008`, `FR-011`, `FR-012`)

### Decision
Nâng cấp `src/utils/exportFormatter.ts` (`normalizeChapterTitle`, `formatChapterForWeb`, `formatChapterForAudio`) và bổ sung hàm cộng thêm `buildExportFileContentWithReport`:
- Trong `formatChapterForWeb`: chỉ kiểm tra các dòng đầu trước khi chấp nhận dòng thân đầu tiên (`cleanLines.length === 0`) thay vì cứng `i < 3` theo chỉ số thô để không bỏ sót tiêu đề nằm sau nhiều dòng trống/dấu `***`; tách tiêu đề bị dính câu mở đầu trước; gỡ ký tự trang trí (`**`, `#`, `*`, `—`) trước khi kiểm tra mẫu tiêu đề; loại bỏ mọi dòng tiêu đề trích xuất được (kể cả tiêu đề tiếng Việt hoặc dòng tiêu đề chữ Hán sót) khỏi `cleanBody` để không lặp tiêu đề hoặc lọt dòng chữ Hán ở thân bài.
- Thứ tự ưu tiên chọn tiêu đề (`resolveExportChapterTitle`, làm rõ cho `FR-008`):
  1. Tiêu đề tiếng Việt sạch (0 chữ Hán) trích xuất từ đầu `translatedText` (`titleSource: 'translated_body'`) — tôn trọng tiêu đề đã được người dùng chỉnh trong trình biên tập.
  2. `input.chapterTitle` đã là tiếng Việt sạch (0 chữ Hán, có thể đã được người dùng chỉnh tay ở siêu dữ liệu chương) (`titleSource: 'chapter_metadata'`), không bao giờ ghi đè ngược bằng tên tiếng Trung gốc.
  3. Tiêu đề dự phòng tất định 0 chữ Hán (`titleSource: 'fallback_numbered'`, `usedFallbackTitle: true`) qua `buildFallbackVietnameseTitle` (quy đổi cả số toàn giác NFKC, phồn thể `兩`/`萬`, số ghép vị trí và nhãn đặc biệt).
- `src/hooks/useExportFiles.ts` chuyển sang gọi `buildExportFileContentWithReport`, gom `fallbackChapters` qua các chunk, làm phẳng xuống dòng & cắt gọn `originalTitle` (`<= 60` ký tự) khi ghi log cảnh báo (`addLog(..., 'warn')`) và hiển thị thông báo (`showToast(..., 'warning')`); đồng thời nâng cấp `src/hooks/__tests__/useExportFiles.test.ts` từ stub thành test hành vi thực tế.
- `src/services/zuminovelPublishService.ts` truyền thêm `sourceText: chapter.sourceText` khi gọi `formatChapterForWeb`, tự động kế thừa cùng quy tắc chặn chữ Hán ở tiêu đề. Xuất EPUB (`src/hooks/useEpubExport.ts`) nằm ngoài phạm vi Feature 179.
- Điều chỉnh 2 assertion cũ trong `src/utils/__tests__/exportFormatter.test.ts` vốn từng khẳng định hành vi lỗi (`normalizeChapterTitle('第1章 穿越异界', 1) === 'Chương 1: 穿越异界'` nay thành `'Chương 1'`, và `'Lời mở đầu'` nay được nhận diện là tiêu đề đặc biệt `'Lời mở đầu'` thay vì bị ép thành `'Chương 1: Lời mở đầu'`; đồng thời giữ test riêng cho tiêu đề thường `'Khởi đầu mới'` -> `'Chương 1: Khởi đầu mới'`).

### Rationale
Bảo đảm bất biến tuyệt đối `countChineseCharacters(formattedTitle) === 0` mà xuất `.txt` vẫn chạy tức thì, ngoại tuyến tại máy khách và giữ nguyên định dạng cho các chương đã sạch tiêu đề.

### Alternatives Considered
- **Gọi Gemini API dịch lại tiêu đề ngay trong lúc bấm xuất TXT**: Bị loại vì làm thao tác xuất `.txt` phụ thuộc mạng/API key, gây chậm hoặc lỗi đột ngột khi ngoại tuyến, trái với mục Assumptions trong `spec.md`.

---

## R4 — Phát hiện lỗi tiêu đề tất định & Sửa riêng tiêu đề không đụng phần thân (`FR-009`, `FR-010`)

### Decision
- Giữ nguyên 100% `src/types.ts` và schema IndexedDB trong `src/services/db.ts` (tuân thủ Constitution Principle IV).
- Thêm tham số tùy chọn `chapterTitle?: string` vào `runDeterministicTranslationChecks`, `classifyChapterDefect`, `repairChapterCriticalIssuesDirect` và `runAutoReviewAndRepairChapter`.
- Bổ sung hàm `checkChapterTitleIntegrity({ sourceText, translatedText, chapterTitle })` trong `src/services/translation/translationValidation.ts` (được gọi trong `runDeterministicTranslationChecks` khi bật `includeStructureParity` hoặc khi có `chapterTitle`):
  - Chương đã dịch nhưng thiếu tiêu đề tiếng Việt ở dòng đầu (khi `sourceText` có tiêu đề hoặc `chapterTitle` hợp lệ, loại trừ nhãn giữ chỗ kỹ thuật `Khởi đầu / Phần mở đầu` và `Phần \d+`) -> phát issue `DirectQaCritiqueIssue` (`type: 'omission'`, `severity: 'critical'`, `paragraphIndex: 0`, `source: 'deterministic'`, `description` mang tiền tố `[Tiêu đề chương] Thiếu tiêu đề chương tiếng Việt...`).
  - Dòng tiêu đề đầu tiên còn chứa chữ Hán -> phát issue `DirectQaCritiqueIssue` (`type: 'raw_leak'`, `severity: 'critical'`, `paragraphIndex: 0`, `source: 'deterministic'`, `description` mang tiền tố `[Tiêu đề chương] Tiêu đề chương còn sót ký tự chữ Hán...`); trong `runDeterministicTranslationChecks`, loại bỏ `raw_leak` đoạn 0 trùng lặp từ `checkGlossaryCompliance` để tránh đánh 2 issue cho cùng dòng tiêu đề.
- Cập nhật `src/services/translation/defectClassifier.ts`: nhận diện lỗi thiếu/sót Hán ở tiêu đề là lỗi cục bộ (`'local'`), không thổi phồng một chương có phần thân sạch lên `'severe'`, và khi chạy độc lập với `qaIssues: []` vẫn đẩy đầy đủ vào `countMap`/`indexSet.add(0)` để `defectSummary` hiển thị rõ nguyên nhân thay vì rơi về `'lỗi kiểm duyệt'`.
- Cập nhật `src/services/translation/targetedRepair.ts`:
  - Loại bỏ issue `[Tiêu đề chương]` khỏi `issuesByParagraph` sửa đoạn văn tại chỗ và khỏi vòng lặp thiếu/thừa đoạn thân; mở rộng điều kiện early-return cho `hasRepairableTitleIssue` (kể cả khi `!hasAiCreds` nếu tiêu đề nguồn đã là tiếng Việt sạch).
  - Bổ sung **Pha sửa riêng tiêu đề (Title-Only Repair Phase)** chạy **SAU** toàn bộ các pha sửa/thêm/gộp đoạn thân để không làm dịch `+1` chỉ số `paragraphIndex` trên `spans`:
    - Lấy tiêu đề nguồn từ dòng đầu `sourceText` (nếu là tiêu đề) hoặc từ `chapterTitle` (bọc `sanitizePromptInput`, giới hạn `<= 200` ký tự, kèm `ANTI_INJECTION_DEFENSE_DIRECTIVE`).
    - Nếu tiêu đề nguồn đã là tiếng Việt sạch -> chèn hoặc thay thế tất định tại dòng 0 với 0 lượt gọi AI.
    - Nếu tiêu đề nguồn chứa chữ Hán và có credential AI -> gọi đúng 1 lượt `callGeminiDirect` để dịch duy nhất tiêu đề; kiểm định đầu ra bằng `isCleanVietnameseChapterTitle` và 0 ký tự chữ Hán; sau đó chèn lên đầu (nếu thiếu tiêu đề) hoặc thay duy nhất span dòng 0 trên `scanParagraphSpans(repairedTranslatedText)` mới nhất, giữ nguyên 100% từng byte của các đoạn thân bài.
    - Track riêng `repairedTitleIssueIndices`, bảo vệ `[Tiêu đề chương]` khỏi nhánh `parityRestoredByOmissionRecovery`, trả về `repairedTitleCount` để `autoReviewRepair.ts` cộng vào `repairedThisRound`, và chạy `ensureChapterTitlePreserved` trước khi trả kết quả.
- Truyền `chapter.title` từ `src/services/chapterTranslationService.ts`, `src/services/translation/autoReviewRepair.ts`, `src/hooks/useChapterReviewQueue.ts` và `src/hooks/useWorkspaceState.ts`.

### Rationale
Tái sử dụng trọn vẹn hạ tầng kiểm duyệt, hàng chờ rà soát và tự động sửa cục bộ của Feature 178 mà không cần thêm trường DB hay UI modal mới.

### Alternatives Considered
- **Thêm `QaIssueType` `'missing_title'` và field mới `Chapter.translatedTitle` trong `src/types.ts` / IndexedDB**: Bị loại vì chạm vào Core Schema / IndexedDB trái Constitution Principle IV và tạo thêm độ phức tạp đồng bộ dữ liệu cũ.
