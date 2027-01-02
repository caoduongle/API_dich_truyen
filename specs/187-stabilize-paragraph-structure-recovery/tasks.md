---

description: "Task list for 187-stabilize-paragraph-structure-recovery implementation"
---

# Tasks: Ổn định cấu trúc đoạn cho chương mật độ đoạn cao, phục hồi lỗi định dạng đầu ra, tối ưu phân bổ lượt chuốt văn và chuẩn hóa kiểm tra tiêu đề ngoại lệ

**Input**: Design documents from `/specs/187-stabilize-paragraph-structure-recovery/`

**Prerequisites**: `plan.md` (required), `spec.md` (required), `research.md`, `data-model.md`, `contracts/paragraph-structure-recovery.md`, `quickstart.md`

**Tests**: Có bao gồm các task kiểm thử đơn vị/hồi quy cho cả 4 User Story để xác minh mọi trường hợp biên và bảo toàn tương thích ngược (`paragraphAnchor.test.ts`, `structuredFallback.test.ts`, `geminiRequestBuilder.test.ts`, `requestBudget.test.ts`, `translationValidation.test.ts`).

**Organization**: Các task được nhóm theo User Story đúng thứ tự ưu tiên (`US1` P1 → `US2` P1 → `US3` P2 → `US4` P2) và tích hợp đầy đủ 6 điểm sửa/ràng buộc từ bước rà soát trước triển khai:
1. Tách tiền phân đoạn GĐ1 cân bằng theo số đoạn (`splitTextByParagraphBalance`) thay vì chỉ chia theo trọng số token (`splitTextAdaptively`).
2. Làm sạch thẻ neo `stripParagraphAnchors` cả ở `targetedRepair.ts` và tầng chốt trước khi lưu trong `chapterTranslationService.ts`.
3. Kiểm tra đủ 3 nhánh cho tiêu đề lời tác giả không đánh số (`求打赏！` sạch tiếng Việt / còn chữ Hán / mất dòng đầu).
4. Giới hạn chặt ngân sách khi gặp lỗi `PARSE_FAILED` JSON dai dẳng trong khi giữ `SCHEMA_INVALID` là `TERMINAL`.
5. Trả `1` khi `maxBudgetAllowed < 2` trong `computePreSplitPartCount` và không đánh dấu `lastPolishIsPartial`/`budgetSkippedStage` khi dừng sớm lượt GĐ2 `j >= 2` để chừa ngân sách GĐ3 QA.
6. Chỉ áp quy tắc `16384` token trong `resolveMaxOutputTokens` khi `modelDef === undefined` (không đè giới hạn model đã đăng ký như `gemini-3.1-flash-lite` `8192` hay `gemma-4-31b-it` `4096`).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Có thể chạy song song (khác file, không phụ thuộc task chưa hoàn tất)
- **[Story]**: Nhãn User Story tương ứng (`[US1]`, `[US2]`, `[US3]`, `[US4]`)
- Mọi task đều ghi rõ đường dẫn file cụ thể

## Path Conventions

- Configuration: `src/config/constants.ts`
- Shared libs: `src/lib/text.ts`
- Services: `src/services/chapterTranslationService.ts`, `src/services/gemini/`, `src/services/translation/`
- Tests: `src/services/**/__tests__/*.test.ts`

---

## Phase 1: Setup (Shared Configuration)

**Purpose**: Bổ sung các hằng số cấu hình dùng chung cho toàn bộ Feature 187.

- [X] T001 Thêm `FLASH_LITE_RAW_PRESPLIT_PARAGRAPHS` (`65`), `DEFAULT_RAW_PRESPLIT_PARAGRAPHS` (`100`), `FLASH_LITE_POLISH_PRESPLIT_PARAGRAPHS` (`65`), `DEFAULT_POLISH_PRESPLIT_PARAGRAPHS` (`100`), `MAX_PRESPLIT_PARTS` (`6`), và `QA_BUDGET_RESERVE_BEFORE_SECONDARY_POLISH` (`1`) vào `REQUEST_EFFICIENCY_CONFIG` trong `src/config/constants.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Các hàm thuần nền tảng dùng chung cho GĐ1, GĐ2 và guard ngân sách.

**⚠️ CRITICAL**: Phải hoàn tất trước khi triển khai các User Story.

- [X] T002 Mở rộng `getSafePreSplitTokenThreshold` trả thêm `maxParagraphs` và export hàm thuần `computePreSplitPartCount` (trả `1` khi `maxBudgetAllowed < 2`, chặn trong `[1, MAX_PRESPLIT_PARTS]` và theo `maxBudgetAllowed`) trong `src/services/translation/requestBudget.ts`
- [X] T003 [P] Export hàm thuần `splitTextByParagraphBalance` trong `src/lib/text.ts` để chia đều theo số lượng đoạn không rỗng (tránh lệch 25/110 đoạn do `splitTextAdaptively` chỉ chia theo trọng số token)

**Checkpoint**: Cấu hình và các hàm tính/chia phân đoạn nền tảng đã sẵn sàng.

---

## Phase 3: User Story 1 - Dịch ổn định chương mật độ đoạn ngắn dày đặc (100–250+ đoạn) không vỡ cấu trúc 1-1 hay rò rỉ ký hiệu nội bộ (Priority: P1) 🎯 MVP

**Goal**: Ngăn chặn chuỗi chia đệ quy cấp `1→2→3` trên chương mật độ đoạn ngắn dày đặc và bảo đảm **0** ký hiệu `<<Pk>>` / `*<<Pk>>` rò rỉ vào bản dịch đã lưu hoặc xuất.

**Independent Test**: `paragraphAnchor.test.ts` và `requestBudget.test.ts` vượt qua với kiểm chứng thẻ bọc Markdown (`*<<P89>>`), nội dòng đơn điệu tăng dần, bảo toàn token game `<<P2>>` giữa câu, tiền phân đoạn đa phần cân bằng theo đoạn và co giãn surgical/minor-variance.

### Implementation & Tests for User Story 1

- [X] T004 [US1] Nâng cấp `parseAnchoredParagraphs` (nhận thẻ đầu dòng bọc Markdown `*<<P89>>`, `**<<P89>>**`, `- <<P89>>`, `• <<P89>>` và thẻ nội dòng sau dấu kết câu `[.!?;:…"”'»」』)]` chỉ khi `parsedNum > lastMatchedOneBasedIndex && parsedNum <= expectedCount` để bảo toàn test token game giữa câu) và nâng cấp `stripParagraphAnchors` gỡ cả ký tự Markdown dính sát (`*`/`**`/`_`) trong `src/services/translation/paragraphAnchor.ts`
- [X] T005 [US1] Cập nhật `rawWithContentSplitDirect` trong `src/services/translation/rawTranslation.ts` để tiền phân đoạn bằng `computePreSplitPartCount` (dùng `splitTextByParagraphBalance` khi mật độ đoạn dẫn dắt việc tách), co giãn `missing_anchor` surgical cap (`Math.min(8, Math.max(3, Math.floor(expectedCount * 0.08)))`), `leftover_han` surgical cap (`Math.min(8, Math.max(4, Math.floor(expectedCount * 0.12)))`), `canTolerateMinorVariance` (`Math.min(8, Math.floor(srcCount * 0.08))` khi đủ `hasTitlePreserved`, `minHealthyLength`, `countChineseCharacters === 0`), và gọi chốt `stripParagraphAnchors` trên mọi kết quả trả về
- [X] T006 [P] [US1] Áp dụng làm sạch `stripParagraphAnchors` lên các đoạn đã sửa trong `src/services/translation/targetedRepair.ts` và như chốt an toàn cuối trước khi lưu `firstDraft`/bản chuốt cuối trong `src/services/chapterTranslationService.ts`
- [X] T007 [P] [US1] Bổ sung kiểm thử hồi quy cho `*<<P89>>`, `**<<P90>>**`, thẻ nội dòng đơn điệu tăng dần, bảo toàn token game `<<P2>>` giữa câu, tiền phân đoạn đa phần cân bằng theo đoạn ở GĐ1 và sửa phẫu thuật/dung sai co giãn trong `src/services/translation/__tests__/paragraphAnchor.test.ts` và `src/services/translation/__tests__/requestBudget.test.ts`

**Checkpoint**: User Story 1 hoàn tất — chương mật độ đoạn cao ổn định và sạch 100% thẻ neo nội bộ.

---

## Phase 4: User Story 2 - Phục hồi an toàn phản hồi cắt ngang/sai định dạng cấu trúc & chương ngoại cỡ (Priority: P1)

**Goal**: Không để chương mục lục ngoại cỡ hoặc phản hồi JSON bị cắt ngang làm sập chương ngay lần gọi đầu, đồng thời cấp `maxOutputTokens` phù hợp cho model Gemini `2.5+`/`3.x+` chưa đăng ký.

**Independent Test**: `translationValidation.test.ts`, `structuredFallback.test.ts`, `requestBudget.test.ts`, và `geminiRequestBuilder.test.ts` vượt qua (chứng minh `PARSE_FAILED` kích hoạt `canSplitRetry: true` và bị chặn gọn bởi `requestBudget`, `SCHEMA_INVALID` vẫn `TERMINAL`, và `gemini-3.5-flash-lite` nhận `16384`).

### Implementation & Tests for User Story 2

- [X] T008 [US2] Cập nhật `classifyTranslationOutcome` trong `src/services/translation/translationValidation.ts` để phân loại `'Không thể phân tích dữ liệu JSON trả về từ AI'` / `'JSON_PARSE_FAILED'` là `RETRYABLE`, `canSplitRetry: true`, `failureCause: 'malformed_format'` trong khi giữ nguyên `'không thỏa mãn cấu trúc yêu cầu'` / `'SCHEMA_INVALID'` là `TERMINAL`, `canSplitRetry: false`
- [X] T009 [P] [US2] Cập nhật `resolveMaxOutputTokens` trong `src/services/gemini/geminiRequestBuilder.ts` để chỉ khi `modelDef === undefined` và tên model sau `normalizeModelName` khớp `/^gemini-(?:2\.5|[3-9](?:\.\d+)?)-/i` thì trả về `REQUEST_EFFICIENCY_CONFIG.THINKING_MODEL_MAX_OUTPUT_TOKENS` (`16384`), giữ nguyên giới hạn của mọi model đã đăng ký trong `AVAILABLE_MODELS`
- [X] T010 [P] [US2] Bổ sung kiểm thử hồi quy cho `PARSE_FAILED` có thể chia cứu nguy, suy giảm an toàn trong trần `requestBudget` khi gặp JSON lỗi dai dẳng (giữ `SCHEMA_INVALID` ném lỗi ngay), và `gemini-3.5-flash-lite` nhận `16384` output token (trong khi `gemini-3.1-flash-lite` giữ `8192` và `gemma-4-31b-it` giữ `4096`) trong `src/services/translation/__tests__/translationValidation.test.ts`, `src/services/translation/__tests__/requestBudget.test.ts`, và `src/services/gemini/__tests__/geminiRequestBuilder.test.ts`

**Checkpoint**: User Stories 1 và 2 (MVP) hoàn tất — xử lý ổn định cả chương mật độ cao lẫn JSON cắt ngang/chương ngoại cỡ.

---

## Phase 5: User Story 3 - Giảm cắt cụt GĐ2 & phân bổ ngân sách hợp lý giữa các lượt chuốt văn với GĐ3 QA (Priority: P2)

**Goal**: Hạn chế cắt cụt GĐ2 trên chương mật độ đoạn cao và bảo lưu ngân sách cho GĐ3 QA trước khi khởi chạy lượt chuốt văn thứ 2 trở đi.

**Independent Test**: `requestBudget.test.ts` và `paragraphAnchor.test.ts` xác nhận GĐ2 chia đa phần theo mật độ đoạn, hoàn tác tất định `0` API call tới `Math.min(12, Math.max(3, Math.floor(expectedCount * 0.12)))`, và dừng sớm an toàn trước lượt GĐ2 `j >= 2` không đánh dấu `lastPolishIsPartial`/`budgetSkippedStage`.

### Implementation & Tests for User Story 3

- [X] T011 [US3] Cập nhật `polishWithContentSplitDirect` trong `src/services/translation/polishTranslation.ts` để tiền phân đoạn đa phần bằng `computePreSplitPartCount` (`stage: 'polish'`) qua `splitBilingualAdaptively`, mở rộng ngưỡng hoàn tác tất định thiếu neo (`0` API call) lên `Math.min(12, Math.max(3, Math.floor(expectedCount * 0.12)))` (kèm guard `<= 0.25`), và gọi chốt `stripParagraphAnchors` trên `polishedTranslation`
- [X] T012 [US3] Thêm guard dừng sớm bảo lưu ngân sách GĐ3 QA trước lượt chuốt bổ sung (`j >= 2 && !lastPolishIsPartial`) trong `src/services/chapterTranslationService.ts`: ước tính `estimatedParts` bằng `computePreSplitPartCount`; nếu `remainingRequests < estimatedParts + REQUEST_EFFICIENCY_CONFIG.QA_BUDGET_RESERVE_BEFORE_SECONDARY_POLISH` thì ghi log rõ lý do, giữ nguyên bản sạch lượt `j - 1` (KHÔNG bật `lastPolishIsPartial` hay `budgetSkippedStage`), và chuyển thẳng sang GĐ3 QA
- [X] T013 [P] [US3] Bổ sung kiểm thử hồi quy cho tiền phân đoạn đa phần GĐ2 theo mật độ đoạn, snap-back tất định mở rộng (`0` API call), và guard dừng sớm lượt 2 bảo lưu ngân sách GĐ3 QA trong `src/services/translation/__tests__/requestBudget.test.ts` và `src/services/translation/__tests__/paragraphAnchor.test.ts`

**Checkpoint**: User Story 3 hoàn tất — GĐ2 ổn định hơn và không làm đói GĐ3 QA.

---

## Phase 6: User Story 4 - Loại bỏ báo lỗi giả "thiếu tiêu đề chương" đối với chương ngoại lệ/lời tác giả không đánh số (Priority: P2)

**Goal**: Không còn báo lỗi giả thiếu tiền tố `"Chương <số>"` trên chương lời tác giả không đánh số (`求打赏！`, `请假`, ...) trong khi vẫn bắt đủ lỗi thiếu tiêu đề, sót chữ Hán hoặc lệch số chương.

**Independent Test**: `translationValidation.test.ts` xác nhận `求打赏！` đã dịch sạch tiếng Việt trả `0` lỗi, `求打赏！` còn chữ Hán trả `raw_leak` (`paragraphIndex: 0`), mất dòng đầu trả `omission`, và chương đánh số `第二十七章` giữ nguyên 100% kiểm tra.

### Implementation & Tests for User Story 4

- [X] T014 [US4] Cập nhật `checkChapterTitleIntegrity` trong `src/services/translation/translationValidation.ts` để tách `expectsFormalTitle = Boolean(sourceTitle) || (Boolean(cleanMeta) && !isPlaceholderChapterTitle(cleanMeta) && isChapterTitleLine(cleanMeta))` khỏi chương lời tác giả không đánh số (kiểm tra dòng mở đầu `firstTransPara` không rỗng → nếu rỗng báo `omission`, nếu còn chữ Hán báo `raw_leak` tại `paragraphIndex: 0` với `TITLE_DEFECT_PREFIX`, nếu tiếng Việt sạch trả `[]`) mà không làm yếu kiểm tra chương chính thức/đánh số
- [X] T015 [P] [US4] Bổ sung kiểm thử đơn vị cho chương lời tác giả không đánh số (`求打赏！` sạch tiếng Việt → `0` lỗi, còn chữ Hán → `raw_leak`, rỗng → `omission`) và xác nhận giữ nguyên kiểm tra chương đánh số (`第二十七章`) trong `src/services/translation/__tests__/translationValidation.test.ts`

**Checkpoint**: Toàn bộ 4 User Stories đều hoàn tất và đạt kiểm thử độc lập.

---

## Phase 7: Polish & Cross-Cutting Verification

**Purpose**: Chạy đầy đủ quality gates theo thứ tự tuần tự, rà soát phạm vi diff và hoàn tất checklist tác vụ.

- [X] T016 Chạy tuần tự `npm run lint`, `npm test`, và `npm run build` (theo `specs/187-stabilize-paragraph-structure-recovery/quickstart.md`), rà soát `git status --short; git diff --stat` xác nhận `0` thay đổi trên `src/types.ts`, `src/services/db.ts`, `package.json`, và `package-lock.json`, và đánh dấu hoàn thành `[X]` toàn bộ task trong `specs/187-stabilize-paragraph-structure-recovery/tasks.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: Bắt đầu ngay (`T001`).
- **Phase 2 (Foundational)**: Phụ thuộc `T001` (`T002`, `T003` [P]).
- **Phase 3 (US1 - P1 🎯 MVP)**: Phụ thuộc Phase 2 (`T004` → `T005`, song song `T006` [P] & `T007` [P] sau `T004`/`T005` trên các file độc lập).
- **Phase 4 (US2 - P1)**: Phụ thuộc Phase 2 (`T008`, `T009` [P] → `T010`).
- **Phase 5 (US3 - P2)**: Phụ thuộc Phase 2 & `T004` (`T011`, `T012` → `T013`).
- **Phase 6 (US4 - P2)**: Độc lập sau Phase 2 (`T014` → `T015`); lưu ý chạy `T014` nối tiếp `T008` vì cùng sửa `src/services/translation/translationValidation.ts`.
- **Phase 7 (Polish)**: Phụ thuộc Phase 3–6 (`T016`).

### Parallel Opportunities

- Phase 2: `T002` (`requestBudget.ts`) và `T003` (`src/lib/text.ts`) chạy song song.
- Sau `T004`: `T006` (`targetedRepair.ts`, `chapterTranslationService.ts`) độc lập với `T005` (`rawTranslation.ts`).
- Phase 4: `T008` (`translationValidation.ts`) và `T009` (`geminiRequestBuilder.ts`) chạy song song.
- Các bài test `T007`, `T010`, `T013`, `T015` chỉnh các nhóm test riêng (chú ý nối tiếp nếu cùng chạm 1 file như `requestBudget.test.ts` hoặc `translationValidation.test.ts`).

---

## Parallel Example: Foundational & US2

```text
# Phase 2 song song:
T002 [Foundational] src/services/translation/requestBudget.ts
T003 [P] [Foundational] src/lib/text.ts

# Phase 4 song song:
T008 [US2] src/services/translation/translationValidation.ts
T009 [P] [US2] src/services/gemini/geminiRequestBuilder.ts
```

---

## Implementation Strategy

### MVP First (Phase 1 + Phase 2 + Phase 3 [US1] + Phase 4 [US2])

1. Hoàn tất `T001`–`T003`: Hằng số mật độ đoạn, `computePreSplitPartCount`, và `splitTextByParagraphBalance`.
2. Hoàn tất `T004`–`T007` (US1): Thẻ neo bọc Markdown/nội dòng đơn điệu, tiền phân đoạn GĐ1 cân bằng theo đoạn, làm sạch `<<Pk>>` cả ở `targetedRepair.ts` và chốt cuối.
3. Hoàn tất `T008`–`T010` (US2): Phục hồi `PARSE_FAILED` JSON có chặn ngân sách và cấp `16384` token cho model Gemini `2.5+`/`3.x+` chưa đăng ký.

### Incremental Delivery

4. Hoàn tất `T011`–`T013` (US3): Tiền phân đoạn GĐ2 đa phần, snap-back mở rộng và guard dừng sớm lượt 2 bảo lưu GĐ3 QA.
5. Hoàn tất `T014`–`T015` (US4): Loại bỏ báo lỗi giả thiếu tiêu đề trên lời tác giả không đánh số.
6. Hoàn tất `T016`: Chạy tuần tự `npm run lint`, `npm test`, `npm run build` và soát diff cuối cùng.

---

## Notes

- KHÔNG chỉnh sửa `src/types.ts`, `src/services/db.ts`, `package.json`, `package-lock.json`, hay UI copy.
- Bảo toàn 100% kiểm thử hiện có — đặc biệt test token game giữa câu (`paragraphAnchor.test.ts`) và `SCHEMA_INVALID` (`structuredFallback.test.ts`) và giới hạn model đã đăng ký (`geminiRequestBuilder.test.ts`).
- Trên Windows chạy `npm test` và `npm run build` **tuần tự** (không chạy song song) để tránh xung đột tài nguyên Vitest/Vite.
