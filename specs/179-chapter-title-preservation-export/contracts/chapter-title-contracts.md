# Phase 1 Contracts: Đảm bảo tiêu đề chương tiếng Việt khi dịch và xuất TXT

**Feature**: `179-chapter-title-preservation-export`
**Spec**: [spec.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/179-chapter-title-preservation-export/spec.md)
**Data Model**: [data-model.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/179-chapter-title-preservation-export/data-model.md)

---

## 1. Contract: `src/lib/chapterTitle.ts` (Single Source of Truth)

Module thuần TypeScript (leaf module), tự khai báo hằng/bộ đếm Hán nội bộ, tuyệt đối **không** import từ `src/lib/text.ts`, không phụ thuộc UI, hook, IndexedDB hay network.

### `parseChineseNumeral(raw: string): number | null`
- Chuẩn hóa NFKC (xử lý số toàn giác như `１２`) và chuyển chữ số kết hợp Ả Rập hoặc chữ số Hán (cả giản/phồn thể `零〇一二三四五六七八九十百千万兩萬`) sang số nguyên dương.
- Hỗ trợ cả dạng nhân hệ số (`十二 -> 12`, `一百零五 -> 105`, `二百三十 -> 230`, `两千零五 -> 2005`) lẫn dạng ghép vị trí (`二零二五 -> 2025`, `一零五 -> 105`), giới hạn an toàn `1 <= n <= 999_999`.
- Trả về `null` nếu không hợp lệ, ngoài biên hoặc `<= 0`.

### `stripTitleDecorators(title: string): string`
- Gỡ bỏ tiền tố/hậu tố định dạng thừa quanh tiêu đề như khoảng trắng, dấu `*`, `#`, `-`, `—`, `_`, `=`, `:` ở đầu hoặc cặp bọc Markdown `**...**`, `__...__`, `# ...`.
- Gỡ bỏ chỉ dấu chia kỹ thuật `(1/2)`, `[Phần 1]` ở cuối, **giữ nguyên** chỉ dấu phần truyện hợp lệ như `(Thượng)`, `(Trung)`, `(Hạ)` và phụ đề thực tế.

### `isChapterTitleLine(line: string): boolean`
- Trả về `true` nếu `line` (sau `stripTitleDecorators`) khớp:
  - Tiêu đề đánh số tiếng Việt / Anh / Trung (`Chương ...`, `Chapter ...`, `Hồi ...`, `Quyển ...`, `Tập ...`, `Thứ X chương`, `第...章/节/回/卷`).
  - Hoặc tiêu đề đặc biệt đã định nghĩa (`Lời mở đầu`, `Mở đầu`, `Phần mở đầu`, `Ngoại truyện`, `Phiên ngoại`, `Vĩ thanh`, `Chương cuối`, `Hậu ký`, `楔子`, `序章`, `序幕`, `引子`, `番外`, `尾声`, `终章`, `后记`) chỉ khi kết thúc dòng hoặc theo sau ngay bởi số thứ tự hay dấu phân cách (`:`, `.`, `-`, `—`, `–`, `(`), không khớp câu văn xuôi thường.
- **Guard chống false positive**: trả về `false` nếu dòng rỗng, quá dài (`> 160` ký tự), hoặc bắt đầu bằng dấu ngoặc thoại trực tiếp (`"`, `“`, `«`, `「`).

### `isCleanVietnameseChapterTitle(line: string): boolean`
- Trả về `true` khi và chỉ khi `isChapterTitleLine(line)` đúng **và** `countChineseCharacters(stripTitleDecorators(line)) === 0`.

### `extractChapterTitle(text: string): string | null`
- Xét dòng không rỗng đầu tiên của `text`; nếu `isChapterTitleLine` đúng thì trả về chuỗi dòng đã trích gọn (không giữ định dạng bọc Markdown thô thừa gây hỏng nhận diện ở các bước sau), ngược lại `null`.

### `separateChapterTitleAndBody(text: string): string`
- Tách tiêu đề chương bị dính liền cùng dòng với câu mở đầu thành `[tiêu đề]\n\n[câu mở đầu]`, hỗ trợ cả trường hợp tiêu đề có bọc Markdown/ký tự trang trí và tiêu đề đặc biệt.

### `ensureChapterTitlePreserved(rawText: string, polishedText: string): string`
- Nếu `polishedText` bị rớt mất tiêu đề trong khi `rawText` có tiêu đề hợp lệ -> chèn lại `[tiêu đề từ rawText]\n\n[nội dung polishedText]`.
- Nếu `rawText` có tiêu đề tiếng Việt sạch mà `polishedText` có tiêu đề bị sót chữ Hán -> ưu tiên bảo toàn tiêu đề tiếng Việt sạch từ `rawText`.

### `buildFallbackVietnameseTitle(rawTitle: string, defaultIndex: number): string`
- Luôn trả về chuỗi tiếng Việt sạch thỏa mãn `countChineseCharacters(output) === 0`:
  - Tiêu đề đặc biệt Hán (`楔子`/`序章`/`序幕`/`引子` -> `Lời mở đầu`, `番外` -> `Ngoại truyện`, `尾声` -> `Vĩ thanh`, `终章` -> `Chương cuối`, `后记` -> `Hậu ký`) — giữ thêm số nếu có (vd: `番外 2` -> `Ngoại truyện 2`) hoặc phụ đề không chứa Hán.
  - Tiêu đề đánh số `第<num>[章节回卷] <sub?>`: quy đổi `<num>` qua `parseChineseNumeral`; nếu `<sub?>` không chứa chữ Hán thì giữ phụ đề (`Chương ${num}: ${sub}`), nếu `<sub?>` chứa chữ Hán thì loại bỏ hoàn toàn phần Hán -> `Chương ${num}`.
  - Tiêu đề thường đã có phụ đề tiếng Việt sạch (0 Hán) -> giữ định dạng `Chương ${defaultIndex}: ${clean}`.
  - Bất kỳ fallback còn chữ Hán nào -> loại bỏ chữ Hán và quy về `Chương ${Math.max(1, defaultIndex)}`.

### `ensureSourceTextIncludesChapterTitle(sourceText: string, chapterTitle?: string): SourceTitleInjectionResult`
- Nếu `sourceText` đã có dòng tiêu đề ở đầu -> trả về `{ effectiveSourceText: sourceText, injectedTitle: false, sourceTitle: extractChapterTitle(sourceText) }`.
- Nếu `sourceText` chưa có dòng tiêu đề ở đầu và `chapterTitle` hợp lệ (không rỗng, không phải nhãn giữ chỗ `Khởi đầu / Phần mở đầu` hay `Phần \d+`) -> chuẩn hóa/làm sạch dấu vô hình và giới hạn tối đa `<= 200` ký tự trước khi ghép `${cleanTitle}\n\n${sourceText.trim()}` để truyền vào ngữ cảnh dịch.

### `resolveExportChapterTitle(input: { index: number; chapterTitle: string; translatedText: string }): ResolvedExportTitle`
- Xét tối đa các dòng đầu tiên trước đoạn thân thực sự trong `translatedText` (dừng ngay khi gặp dòng thân không phải tiêu đề và không phải phân cách).
- Nếu trích được tiêu đề tiếng Việt sạch từ `translatedText` -> trả `{ formattedTitle, titleSource: 'translated_body', usedFallbackTitle: false, extractedLineIndex }`.
- Nếu không, kiểm tra `input.chapterTitle`:
  - Nếu `input.chapterTitle` sạch 0 chữ Hán (sau `stripTitleDecorators`) -> chuẩn hóa thành tiêu đề tiếng Việt chuẩn mà không ghi đè thành tiếng Trung (`titleSource: 'chapter_metadata'`, `usedFallbackTitle: false`).
  - Nếu `input.chapterTitle` rỗng hoặc chứa chữ Hán -> gọi `buildFallbackVietnameseTitle` (`titleSource: 'fallback_numbered'`, `usedFallbackTitle: true`).

---

## 2. Contract: `src/utils/exportFormatter.ts`

- `normalizeChapterTitle(title: string, defaultIndex: number): string`
  - Ủy quyền qua chuẩn hóa 0-Hán của `chapterTitle.ts`; bất biến `countChineseCharacters(output) === 0`.
- `formatChapterForWeb(input: FormattedChapterInput): WebExportResult`
  - Tách tiêu đề dính câu ở dòng đầu bản dịch trước khi quét.
  - Chỉ nhận diện tiêu đề ở vùng đầu trước dòng thân đầu tiên (`cleanLines.length === 0`); không bao giờ cắt nhầm một câu văn thông thường ở dòng 2–3 sau câu mở đầu.
  - Nếu dòng đầu bản dịch là tiêu đề tiếng Trung thô bị sót từ nguồn, vẫn loại dòng đó khỏi `cleanBody` và xuất `formattedTitle` qua `resolveExportChapterTitle` để không lặp hay lọt chữ Hán.
  - Trả về `formattedTitle`, `cleanBody`, `fullOutput` (`*** ${formattedTitle}\n${cleanBody}`), cùng trường mở rộng `titleSource`, `usedFallbackTitle`.
- `formatChapterForAudio(input: FormattedChapterInput): string`
  - Tiếp tục tái sử dụng `formatChapterForWeb` (`${webResult.formattedTitle}\n\n${webResult.cleanBody}`.trim()).
- `buildExportFileContent(chapters: FormattedChapterInput[], mode: ExportMode): string`
  - Giữ nguyên chữ ký và hành vi ghép nối hiện có (`\n\n`).
- `buildExportFileContentWithReport(chapters: FormattedChapterInput[], mode: ExportMode): ExportFileBuildReport`
  - Tạo cùng `content` như `buildExportFileContent`, đồng thời thu thập `fallbackChapters: FallbackChapterNotice[]` cho mọi chương có `usedFallbackTitle === true`.

---

## 3. Contract: Translation Pipeline Entrypoints & Quality Checks

### `src/services/chapterTranslationService.ts` & `src/hooks/useWorkspaceState.ts`
- Trước khi gọi GĐ1 (`translateRawDirect`), GĐ2 (`polishTranslationDirect`), GĐ3 (`qaCritiqueDirect`) và kiểm tra tất định (tại cả auto batch và dịch/chuốt tay trong `useWorkspaceState.ts`):
  - Tính đồng bộ `effectiveRawSourceText` (từ `chapter.sourceText`) và `effectivePhase1Input` (từ `processedSourceText` nếu có, giữ parity 1-1 với `effectiveRawSourceText`), lọc từ điển trên `effectiveRawSourceText` và áp dụng `sanitizePromptInput`.
  - Nếu `chapter.title` là tiêu đề tiếng Việt do người dùng đặt sẵn (0 chữ Hán) và bản dịch thô không có tiêu đề ở dòng đầu -> tự động gắn `chapter.title` sạch lên đầu trước khi lưu/chuốt tiếp.
  - Không ghi đè ngược vào `chapter.sourceText` trong IndexedDB.

### `src/services/translation/structureParity.ts` & `translationValidation.ts`
- `alignBodyParagraphs`: sử dụng `isChapterTitleLine` từ `chapterTitle.ts` và kiểm tra `srcSplit.hasTitle !== tgtSplit.hasTitle` trước nhánh ngắn mạch `sourceParas.length === targetParas.length`.
- `checkChapterTitleIntegrity(params: { sourceText: string; translatedText: string; chapterTitle?: string }): DirectQaCritiqueIssue[]`
  - Chương có `translatedText` không rỗng nhưng thiếu tiêu đề tiếng Việt ở dòng đầu (khi `sourceText` có tiêu đề hoặc `chapterTitle` hợp lệ, loại trừ nhãn giữ chỗ kỹ thuật `Khởi đầu / Phần mở đầu`, `Phần \d+`) -> trả issue `type: 'omission'`, `severity: 'critical'`, `paragraphIndex: 0`, `source: 'deterministic'`, `description` bắt đầu bằng `[Tiêu đề chương]`.
  - Dòng đầu là tiêu đề nhưng còn chữ Hán -> trả issue `type: 'raw_leak'`, `severity: 'critical'`, `paragraphIndex: 0`, `source: 'deterministic'`, `description` bắt đầu bằng `[Tiêu đề chương]`.
- `runDeterministicTranslationChecks(params)`
  - Chấp nhận `chapterTitle?: string` và chạy `checkChapterTitleIntegrity` khi `includeStructureParity` bật hoặc khi truyền `chapterTitle`, đồng thời loại bỏ `raw_leak` đoạn 0 trùng lặp từ `checkGlossaryCompliance` khi dòng 0 đã được gắn `[Tiêu đề chương]` `raw_leak`.
- `evaluateAndMergePolishRound`: nếu vòng chuốt làm rơi tiêu đề tiếng Việt hợp lệ hoặc làm sót chữ Hán ở đoạn 0 thì hoàn tác đoạn 0 về tiêu đề sạch của lượt trước.

### `src/services/translation/defectClassifier.ts`
- `ClassifyChapterDefectParams`: bổ sung `chapterTitle?: string`.
- Khi tiêu đề bị thiếu hoặc chứa chữ Hán trên một chương có thân bài bình thường -> phân loại là `'local'` (kể cả khi `qaIssues: []`, vẫn đẩy đủ vào `countMap` và `indexSet.add(0)` để tạo `defectSummary` rõ ràng), **không** đánh lỗi nặng `'severe'`.

### `src/services/translation/targetedRepair.ts`
- `RepairChapterCriticalIssuesParams`: bổ sung `chapterTitle?: string` và trả thêm `repairedTitleCount?: number`.
- **An toàn đoạn văn & Điều kiện thoát sớm**: Mọi issue có tiền tố `[Tiêu đề chương]` KHÔNG được đưa vào `issuesByParagraph` sửa đổi đoạn văn thân tại chỗ và không tham gia nhánh thiếu/thừa đoạn thân; mở rộng điều kiện thoát sớm khi có `hasRepairableTitleIssue` (cho phép sửa tất định ngoại tuyến khi `!hasAiCreds` nếu `chapterTitle`/`sourceTitle` đã là tiếng Việt sạch).
- **Thứ tự thực thi bắt buộc**: Pha sửa riêng tiêu đề **CHỈ chạy SAU** toàn bộ các pha sửa/thêm/gộp đoạn thân để không làm dịch chỉ số span thân bài, thao tác trực tiếp trên `scanParagraphSpans(repairedTranslatedText)` mới nhất:
  - Lấy tiêu đề nguồn (làm sạch qua `sanitizePromptInput`, giới hạn `<= 200` ký tự); nếu đã là tiếng Việt sạch -> chèn/thay thế tất định với 0 lượt gọi AI; nếu còn chữ Hán và có credential AI -> gọi AI dịch duy nhất chuỗi tiêu đề (`ANTI_INJECTION_DEFENSE_DIRECTIVE`, schema `{ repairedTitle: string }`, glossary khớp tiêu đề, `temperature: 0.2`, lan truyền `AbortError`/`ALL_KEYS_EXHAUSTED`), kiểm định 0 chữ Hán + `isChapterTitleLine`.
  - Chèn tiêu đề vào đầu (khi thiếu tiêu đề) hoặc thay thế duy nhất đoạn 0 (khi sót chữ Hán tại tiêu đề), giữ nguyên 100% nội dung thân chương còn lại. Track `repairedTitleIssueIndices` riêng và bảo vệ issue `[Tiêu đề chương]` không bị `parityRestoredByOmissionRecovery` đánh nhầm.

### `src/services/translation/autoReviewRepair.ts` & `src/hooks/useChapterReviewQueue.ts`
- Truyền `chapterTitle: chapter.title` vào mọi bước `classifyChapterDefect`, `runDeterministicTranslationChecks` và `repairChapterCriticalIssuesDirect`, và cộng `repairRes.repairedTitleCount ?? 0` vào `repairedThisRound`.

---

## 4. Contract: `src/hooks/useExportFiles.ts` & `src/services/zuminovelPublishService.ts`

- **`useExportFiles.ts`**:
  - Dùng `buildExportFileContentWithReport(formattedInputs, exportMode)` thay cho `buildExportFileContent` đơn thuần.
  - Tổng hợp `allFallbackNotices` across toàn bộ tệp `.txt` trong file `.zip`.
  - Nếu `allFallbackNotices.length > 0`, ghi log `warn` tóm tắt danh sách chương dùng tiêu đề dự phòng (`Chương X`, tối đa ví dụ đầu + tổng số) và gọi `showToast({ ..., type: 'warning' })` để người dùng dễ nhận biết và rà soát bổ sung phụ đề nếu cần.
- **`zuminovelPublishService.ts`**:
  - Truyền `sourceText: chapter.sourceText` khi gọi `formatChapterForWeb`, kế thừa 100% logic chọn tiêu đề sạch và không bao giờ đẩy tiêu đề chữ Hán lên API xuất bản.
