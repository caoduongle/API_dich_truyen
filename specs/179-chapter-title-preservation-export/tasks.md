---

description: "Actionable, dependency-ordered task list for Feature 179 (Vietnamese chapter title preservation & 0-Han TXT export)"
---

# Tasks: Đảm bảo tiêu đề chương tiếng Việt khi dịch và xuất TXT

**Input**: Design documents from `/specs/179-chapter-title-preservation-export/`

**Prerequisites**: [plan.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/179-chapter-title-preservation-export/plan.md), [spec.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/179-chapter-title-preservation-export/spec.md), [research.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/179-chapter-title-preservation-export/research.md), [data-model.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/179-chapter-title-preservation-export/data-model.md), [chapter-title-contracts.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/179-chapter-title-preservation-export/contracts/chapter-title-contracts.md)

**Tests**: Included across foundational, per-story regression, and final verification steps to satisfy Constitution Quality Gates and review findings.

**Organization**: Tasks are grouped by phase and user story (`US1`, `US2`, `US3`) to enable independent implementation and verification.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story mapping (`[US1]`, `[US2]`, `[US3]`) — ONLY in User Story phases
- Every task includes exact file path(s)

---

## Phase 1: Setup (Design Alignment & Baseline Verification)

**Purpose**: Lock in pre-implementation engineering review findings in design docs and verify baseline test health before source changes.

- [X] T001 Update design docs (`specs/179-chapter-title-preservation-export/spec.md`, `specs/179-chapter-title-preservation-export/plan.md`, `specs/179-chapter-title-preservation-export/research.md`, `specs/179-chapter-title-preservation-export/contracts/chapter-title-contracts.md`) to lock in the 8 pre-implementation review findings: H1 `processedSourceText`/`rawSourceText` & glossary sync, H2 `targetedRepair` early-return/`repairedTitleCount`/`parityRestoredByOmissionRecovery` guard, H3 Title-Only Repair execution order after body spans, H4 paragraph-0 `raw_leak` deduplication + placeholder round-trip invariant + `defectClassifier` standalone summary, M1 leaf-module anti-circular rule, M2 `useWorkspaceState` polish/save wiring + EPUB out-of-scope note + `FR-008` precedence, M3 prompt sanitization/length bounds + `useExportFiles` behavioral tests, Edge Cases full-width/traditional/positional numerals + leading-divider counter + special-title prose guard + `alignBodyParagraphs` title asymmetry check
- [X] T002 Verify baseline Vitest suites pass on existing title/export/repair tests in `src/utils/__tests__/exportFormatter.test.ts`, `src/services/translation/__tests__/translationValidation.test.ts`, and `src/services/translation/__tests__/targetedRepair.test.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Establish `src/lib/chapterTitle.ts` as the zero-circular Single Source of Truth for title detection, splitting, numeral parsing, source-title injection, and 0-Han fallback, and unify existing duplicate callers.

**⚠️ CRITICAL**: No user story phase (`US1`, `US2`, `US3`) can begin until Phase 2 is complete.

- [X] T003 Create leaf module `src/lib/chapterTitle.ts` (zero imports from `src/lib/text.ts` per M1) implementing `countHanCharacters`, `parseChineseNumeral` (Arabic, NFKC full-width digits, Simplified/Traditional `两/兩`/`万/萬`/`零/〇`, multiplicative & positional digit sequences, bounded `1 <= n <= 999_999`), `stripTitleDecorators` (strip leading/trailing `*#\-—_=:` & Markdown wrappers and technical split markers `(1/2)`/`[Phần 1]` while preserving `(Thượng)/(Trung)/(Hạ)`), and `isPlaceholderChapterTitle`
- [X] T004 Implement `isChapterTitleLine` (numbered + special headings `Lời mở đầu`, `Mở đầu`, `Phần mở đầu`, `Ngoại truyện`, `Phiên ngoại`, `Vĩ thanh`, `Chương cuối`, `Hậu ký`, `楔子`, `序章`, `序幕`, `引子`, `番外`, `尾声`, `终章`, `后记` with strict EOL/delimiter/number guard against prose sentences & dialogue plus max-length `<= 160` guard), `isCleanVietnameseChapterTitle`, `extractChapterTitle`, `separateChapterTitleAndBody`, and `ensureChapterTitlePreserved` in `src/lib/chapterTitle.ts`
- [X] T005 Implement `ensureSourceTextIncludesChapterTitle` (with prompt-safe trim & `<= 200` char bound, zero duplication when line 0 already has title), `buildFallbackVietnameseTitle` (0-Han guaranteed), and `resolveExportChapterTitle` (priority: clean Vietnamese `translated_body` -> clean Vietnamese `chapter_metadata` -> `fallback_numbered`) in `src/lib/chapterTitle.ts`
- [X] T006 [P] Re-export `isChapterTitleLine`, `extractChapterTitle`, `separateChapterTitleAndBody`, and `ensureChapterTitlePreserved` from `src/lib/chapterTitle.ts` in `src/lib/text.ts` and remove duplicate local implementations
- [X] T007 [P] Re-export `separateChapterTitleAndBody` from `src/lib/chapterTitle.ts` in `src/utils/textCleaner.ts` and remove duplicate regex implementation
- [X] T008 [P] Update `src/services/translation/structureParity.ts` to use unified `isChapterTitleLine` from `src/lib/chapterTitle.ts` and check `srcSplit.hasTitle !== tgtSplit.hasTitle` before the equal-length shortcut in `alignBodyParagraphs`
- [X] T009 Create comprehensive unit test suite in `src/lib/__tests__/chapterTitle.test.ts` covering numeral parsing (complex/positional/full-width/overflow bounds), decorator stripping, title detection & prose/dialogue false-positive guards, glued title splitting, title preservation, source-title injection, 0-Han fallback, and export title resolution

**Checkpoint**: Foundational title module, unified callers, and unit tests ready — US1, US2, and US3 can now proceed.

---

## Phase 3: User Story 1 - Bảo đảm dịch và giữ nguyên tiêu đề tiếng Việt xuyên suốt quá trình dịch (Priority: P1) 🎯 MVP

**Goal**: Đảm bảo tiêu đề chương luôn đi vào mạch dịch (kể cả khi thân `sourceText` bị tách bỏ dòng tiêu đề lúc nhập truyện) và luôn giữ nguyên 1 dòng tiêu đề tiếng Việt sạch tách biệt qua dịch thô, chuốt văn nhiều vòng và hậu kiểm hợp nhất đoạn.

**Independent Test**: Dịch một chương có tiêu đề tiếng Trung lưu riêng ở `chapter.title` (không có trong `sourceText`), một chương đã có sẵn tiêu đề ở dòng đầu `sourceText`, và một chương mang nhãn đặc biệt qua GĐ1 -> GĐ2 -> hậu kiểm; xác minh kết quả có đúng 1 dòng tiêu đề tiếng Việt sạch tách biệt, không thiếu và không nhân đôi.

- [X] T010 [US1] Update `src/services/chapterTranslationService.ts` to build synchronized `effectiveRawSourceText` and `effectivePhase1Input` (for `processedSourceText` parity per H1) using `ensureSourceTextIncludesChapterTitle` with `sanitizePromptInput`, filter chapter glossary on `effectiveRawSourceText`, pass `effectiveRawSourceText` to Phase 2 polish & Phase 3 QA without mutating `chapter.sourceText` in IndexedDB, and deterministically prepend clean Vietnamese `chapter.title` when Phase 1 omits a title line
- [X] T011 [US1] Update `src/hooks/useWorkspaceState.ts` (`handleTranslateRaw` and `handlePolishTranslation` per M2) to apply `ensureSourceTextIncludesChapterTitle` consistently for single-chapter manual translation, polishing, and `evaluateAndMergePolishRound`
- [X] T012 [US1] Update `evaluateAndMergePolishRound` in `src/services/translation/translationValidation.ts` so a polish round that drops a valid Vietnamese title or introduces Han characters in paragraph 0 reverts paragraph 0 to the clean title from the previous round
- [X] T013 [P] [US1] Create regression test suite in `src/services/translation/__tests__/chapterTranslationTitlePreservation.test.ts` covering title injection when `sourceText` omits heading (including `processedSourceText` + glossary terms appearing only in `chapter.title`), zero duplication when heading already exists in `sourceText`, and preservation across multi-round polish

**Checkpoint**: User Story 1 (MVP) is complete and independently verifiable.

---

## Phase 4: User Story 2 - Xuất tệp TXT đăng truyện luôn dùng tiêu đề tiếng Việt sạch, không bao giờ lọt tiếng Trung (Priority: P1)

**Goal**: Bảo đảm mọi luồng xuất tệp `.txt` (Web Truyện và Làm Audio) và đăng truyện dùng chung bộ định dạng Web luôn tạo tiêu đề tiếng Việt 0% chữ Hán, tôn trọng tiêu đề Việt người dùng chỉnh sửa, và thông báo rõ khi chương cũ phải dùng tiêu đề dự phòng.

**Independent Test**: Xuất `.txt` (Web và Audio) cho tập chương gồm tiêu đề Việt chuẩn, tiêu đề bọc Markdown, tiêu đề đặc biệt, chương người dùng tự sửa tiêu đề, và chương cũ thiếu tiêu đề có `chapter.title` tiếng Trung; xác minh 0 chữ Hán trong dòng tiêu đề xuất ra, không lặp tiêu đề trong thân và có log/toast cảnh báo cho chương dùng tiêu đề dự phòng.

- [X] T014 [US2] Upgrade `src/utils/exportFormatter.ts`: update `normalizeChapterTitle`, `formatChapterForWeb` (additive `titleSource?`, `usedFallbackTitle?`; scan leading non-empty non-divider lines while `cleanLines.length === 0` instead of raw `i < 3`; split glued opening line; strip detected Vietnamese or broken Chinese title lines from `cleanBody`; enforce 0-Han via `resolveExportChapterTitle`), `formatChapterForAudio`, and add `buildExportFileContentWithReport`
- [X] T015 [P] [US2] Update `src/services/zuminovelPublishService.ts` to pass `sourceText: chapter.sourceText` into `formatChapterForWeb` so web publishing inherits 100% of the 0-Han title resolution and body de-duplication rules
- [X] T016 [US2] Update `src/hooks/useExportFiles.ts` to call `buildExportFileContentWithReport`, aggregate `fallbackChapters` across exported chunks, sanitize/clamp `originalTitle` (`<= 60` chars, single-line per M3), and emit clear `addLog(..., 'warn')` + `showToast(..., 'warning')` notifications whenever any chapter uses fallback numbering
- [X] T017 [P] [US2] Update `src/utils/__tests__/exportFormatter.test.ts` (reconciling legacy assertions per R3: `'第1章 穿越异界'` -> `'Chương 1'`, `'Lời mở đầu'` -> `'Lời mở đầu'` plus bare subtitle `'Khởi đầu mới'` -> `'Chương 1: Khởi đầu mới'`) and add tests for Markdown-wrapped titles, leading blank/divider lines, Chinese numeral conversion, user-edited Vietnamese metadata titles, broken Chinese line-0 removal from `cleanBody`, Audio mode, and `buildExportFileContentWithReport`
- [X] T018 [P] [US2] Upgrade `src/hooks/__tests__/useExportFiles.test.ts` from stub to behavioral tests (mocking `getChaptersByProjectFromDB`, `JSZip`, `useNotifications`, `triggerDownload`) verifying 0-Han exported `.txt` output, warning log + toast emitted on fallback chapters, and no warning emitted on clean chapters
- [X] T019 [P] [US2] Add or update tests in `src/services/__tests__/zuminovelPublishService.test.ts` verifying `buildChapterHtmlContent` never leaks Han characters in `title` and never duplicates the title in HTML body

**Checkpoint**: User Stories 1 and 2 are both independently functional and verified.

---

## Phase 5: User Story 3 - Phát hiện và tự động bổ sung/sửa riêng tiêu đề bị thiếu hoặc sót chữ Hán (Priority: P2)

**Goal**: Tự động phát hiện thiếu tiêu đề hoặc tiêu đề còn chữ Hán như lỗi cục bộ `[Tiêu đề chương]` trong kiểm định chất lượng và hàng chờ rà soát, cho phép bổ sung/dịch lại duy nhất dòng tiêu đề mà giữ nguyên 100% nội dung thân chương.

**Independent Test**: Đưa chương có thân bài đã dịch sạch nhưng thiếu dòng tiêu đề (hoặc dòng tiêu đề còn chữ Hán) vào `classifyChapterDefect`, `targetedRepair` và `runAutoReviewAndRepairChapter`; xác minh lỗi được gắn nhãn cục bộ, sửa riêng dòng 0 giữ nguyên 100% đoạn thân (hoạt động cả ngoại tuyến nếu nguồn đã là tiếng Việt), và xóa sạch khỏi hàng chờ rà soát sau khi sửa.

- [X] T020 [US3] Implement `checkChapterTitleIntegrity` and optional `chapterTitle?: string` in `runDeterministicTranslationChecks` inside `src/services/translation/translationValidation.ts`: detect `missing_title` (`[Tiêu đề chương]`, `type: 'omission'`) and `han_in_title` (`[Tiêu đề chương]`, `type: 'raw_leak'`), suppress duplicate `Đoạn 1` `raw_leak` from `checkGlossaryCompliance` when line 0 is a Han-leaking title (per H4), and enforce placeholder exclusion / round-trip clean-title invariant
- [X] T021 [US3] Update `src/services/translation/defectClassifier.ts` to accept `chapterTitle?: string` in `ClassifyChapterDefectParams`, classify missing/Han-leaking chapter titles as `'local'` (never `'severe'` when body is healthy), and populate count + `indexSet.add(0)` when invoked standalone with `qaIssues: []` (per H4)
- [X] T022 [US3] Update `src/services/translation/targetedRepair.ts` to accept `chapterTitle?: string` and implement the **Title-Only Repair Phase** per H2 & H3: exclude `[Tiêu đề chương]` issues from `issuesByParagraph` and body omission/addition loops; extend early-return guard for `hasRepairableTitleIssue` / deterministic offline repair; execute Title-Only Repair AFTER body phases on fresh `scanParagraphSpans`; support 0-AI deterministic repair for clean Vietnamese source titles and 1-call sanitized AI title translation (`sanitizePromptInput`, `<= 200` chars, `ANTI_INJECTION_DEFENSE_DIRECTIVE`, title-matched glossary, 0-Han validation, `isQuotaExhaustedError` & `AbortError` propagation) for Han source titles; track `repairedTitleIssueIndices`, protect `[Tiêu đề chương]` from `parityRestoredByOmissionRecovery`, return `repairedTitleCount`, and run `ensureChapterTitlePreserved` before return
- [X] T023 [US3] Update `src/services/translation/autoReviewRepair.ts` to pass `chapterTitle: chapter.title` into `runDeterministicTranslationChecks`, `classifyChapterDefect`, and `repairChapterCriticalIssuesDirect`, and include `repairRes.repairedTitleCount ?? 0` in `repairedThisRound` (per H2)
- [X] T024 [P] [US3] Wire `chapter.title` into `runDeterministicTranslationChecks` and `classifyChapterDefect` in `src/services/chapterTranslationService.ts`, `src/hooks/useChapterReviewQueue.ts`, and `src/hooks/useWorkspaceState.ts` (`handleSaveChapter`, `handleApplyAuditFix`, single-chapter audit/repair)
- [X] T025 [P] [US3] Add regression tests in `src/services/translation/__tests__/translationValidation.test.ts` and `src/services/translation/__tests__/defectClassifier.test.ts` verifying missing-title & Han-in-title detection, single-issue deduplication on paragraph 0, placeholder exclusion, and `'local'` classification when `qaIssues: []`
- [X] T026 [P] [US3] Add regression tests in `src/services/translation/__tests__/targetedRepair.test.ts` and `src/services/translation/__tests__/autoReviewRepair.test.ts` verifying title-only repair leaves 100% of body paragraphs untouched (never overwrites paragraph 0 body), deterministic offline repair works without AI credentials, combined body + title repair has no span shift, `ALL_KEYS_EXHAUSTED` propagates, and auto-review resolves title defects cleanly in 1 round

**Checkpoint**: All 3 user stories are complete and independently verified.

---

## Phase 6: Polish & Cross-Cutting Verification

**Purpose**: Confirm Constitution compliance, zero schema drift, and full sequential build/lint/test verification across the entire workspace.

- [X] T027 Audit `src/types.ts` and `src/services/db.ts` via `git diff` to confirm zero schema or core interface mutations (Constitution Principle IV) and confirm `src/lib/chapterTitle.ts` has zero imports from `src/lib/text.ts`
- [X] T028 Run targeted Vitest suites from `specs/179-chapter-title-preservation-export/quickstart.md` and verify zero failures
- [X] T029 Run full sequential quality gates (`npm run build`, then `npm run lint`, then `npm test`) and verify all 3 exit with code 0 and zero regressions
- [X] T030 Review final `git diff` / `git status` to ensure strict Feature 179 scope and update completion checkboxes in `specs/179-chapter-title-preservation-export/tasks.md`

---

## Dependencies & Execution Order

### Phase Dependencies
- **Setup (Phase 1)**: No dependencies — update design docs (`T001`) and check baseline (`T002`) first.
- **Foundational (Phase 2)**: Depends on Phase 1 (`T001`–`T002`) — **BLOCKS** `US1`, `US2`, and `US3`.
- **User Story 1 (Phase 3)**: Depends on Phase 2 completion (`T003`–`T009`).
- **User Story 2 (Phase 4)**: Depends on Phase 2 completion (`T003`–`T009`); independent of `US1` and `US3`.
- **User Story 3 (Phase 5)**: Depends on Phase 2 completion (`T003`–`T009`); inside `US3`, `T020` -> `T021` -> `T022` -> `T023` run sequentially before `T024`–`T026` tests/wiring.
- **Polish (Phase 6)**: Depends on completion of Phases 3, 4, and 5.

### Parallel Opportunities

#### Foundational Phase (after `T005`)
```text
T006 [P] src/lib/text.ts
T007 [P] src/utils/textCleaner.ts
T008 [P] src/services/translation/structureParity.ts
```

#### Across User Stories (after Phase 2 Checkpoint)
```text
Stream A: US1 (T010 -> T011 -> T012 -> T013)
Stream B: US2 (T014 -> T015 [P] + T016 -> T017 [P] + T018 [P] + T019 [P])
Stream C: US3 (T020 -> T021 -> T022 -> T023 -> T024 [P] + T025 [P] + T026 [P])
```

#### Parallel Example: User Story 2
```bash
# After T014 (exportFormatter.ts) completes:
Task: "T015 [P] [US2] Update src/services/zuminovelPublishService.ts"
Task: "T016 [US2] Update src/hooks/useExportFiles.ts"
Task: "T017 [P] [US2] Update src/utils/__tests__/exportFormatter.test.ts"
Task: "T018 [P] [US2] Upgrade src/hooks/__tests__/useExportFiles.test.ts"
Task: "T019 [P] [US2] Add/update src/services/__tests__/zuminovelPublishService.test.ts"
```

---

## Implementation Strategy

### MVP First (Phase 1 + Phase 2 + User Story 1)
1. Complete `T001`–`T002` (lock review fixes into design docs & baseline check).
2. Complete `T003`–`T009` (`src/lib/chapterTitle.ts` SSOT + re-exports + unit tests).
3. Complete `T010`–`T013` (source-title injection & polish preservation across translation entrypoints).
4. **Validate MVP**: Run `chapterTitle.test.ts` and `chapterTranslationTitlePreservation.test.ts`.

### Incremental Delivery
1. Add **User Story 2** (`T014`–`T019`) -> guarantees 0% Han characters in `.txt` export and Web publishing with clear fallback notices.
2. Add **User Story 3** (`T020`–`T026`) -> detects missing/Han titles locally and repairs ONLY the title line while preserving 100% body content.
3. Run **Phase 6** (`T027`–`T030`) -> audit immutable schemas + full sequential `npm run build`, `npm run lint`, and `npm test`.
