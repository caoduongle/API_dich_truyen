---

description: "Task list for Feature 182 - Bảo vệ số thứ tự tiêu đề chương khỏi bị biến đổi sai thành số khác"
---

# Tasks: Bảo vệ số thứ tự tiêu đề chương khỏi bị biến đổi sai thành số khác

**Input**: Design documents from `/specs/182-protect-chapter-title-numbers/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/chapter-title-number-protection.md, quickstart.md

**Tests**: Included per repository quality gates and feature testability plan (all automated tests use self-contained inline fixtures).

**Organization**: Tasks are grouped by user story in priority order (`US1` → `US2` → `US3`), incorporating all 6 refinements from the engineering review.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (`US1`, `US2`, `US3`)
- Every task includes exact repository-relative file paths

## Path Conventions

- Pure Client-Side SPA at repository root: `src/lib/`, `src/hooks/`, `src/services/`, `src/utils/`, and colocated `__tests__/` directories.

---

## Phase 1: Setup (Baseline Verification)

**Purpose**: Confirm clean baseline before modifying title parsing, glossary matching, and translation repair pipelines.

- [X] T001 Verify baseline typecheck and existing chapter title/glossary test suites via `npm run lint` and `npx vitest run src/lib/__tests__/chapterTitle.test.ts src/lib/__tests__/glossaryMatch.test.ts src/hooks/__tests__/useGlossaryApply.test.ts src/services/translation/__tests__/translationValidation.test.ts src/services/translation/__tests__/targetedRepair.test.ts src/services/translation/__tests__/chapterTranslationTitlePreservation.test.ts src/utils/__tests__/exportFormatter.test.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Pure leaf-module numeral parsing and chapter-number prefix span helpers shared across all user stories (no circular imports).

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T002 Export `isChineseNumeralChar`, `isPureChineseNumeral`, `ChapterNumberPrefixSpan`, grammar-aware `findChapterNumberPrefixSpan` (stopping cleanly before unpunctuated subtitle words like `"Chương mười bảy không ngủ"` / `"Chương bảy năm sau"` and requiring uppercase `[IVXLCDM]+` for Roman numerals), `parseVietnameseNumeral`, `parseRomanNumeral`, and `parseChapterNumberFromTitle` in `src/lib/chapterTitle.ts`

**Checkpoint**: Foundation ready — shared leaf helpers can be consumed cleanly by `glossaryMatch.ts`, `useGlossaryApply.ts`, translation services, and export logic.

---

## Phase 3: User Story 1 - Ngăn từ điển khớp và thay thế nhầm vào phần số thứ tự chương và bên trong cụm chữ số lớn hơn (Priority: P1) 🎯 MVP

**Goal**: Prevent pure-numeral dictionary entries (e.g., `十七 → Mười bảy`, `十三 → Mười ba`, `二十 → Hai mươi`) from ever matching, annotating, replacing, or flagging chapter-number prefixes or substrings inside larger contiguous Chinese numerals, while preserving standalone matches in subtitles and story body.

**Independent Test**: Run `glossaryMatch.test.ts` and `useGlossaryApply.test.ts` with `十七 → Mười bảy` against `第七章`, `第十七章`, `第二十七章`, `第三十七章`, `第一百二十七章`, `第二十七章 十七的秘密`, and body `"他今年二十七岁，认识十七。"`, confirming chapter prefixes and larger numbers remain untouched while standalone `十七` still applies.

### Implementation for User Story 1

- [X] T003 [US1] Add shared `computeProtectedHeaderRanges` and `isBlockedByNumeralBoundary` guards in `src/lib/glossaryMatch.ts` and apply them uniformly across `substituteGlossaryTermsSafely` (adding `annotationStyle?: 'bracket-only' | 'inline-pair' | 'plain'` with exact global UTF-16 `startOffset` tracking across `splitOutsideBrackets`), `findNonOverlappingParagraphTerms`, and `selectRelevantGlossary` / `filterGlossaryForChapter` (scanning all occurrences of each surface/canonical form so a blocked header match never hides a valid subtitle/body match)
- [X] T004 [P] [US1] Refactor `handleApplyGlossaryToAllChapters` in `src/hooks/useGlossaryApply.ts` to delegate substitution to `substituteGlossaryTermsSafely(fullChap.sourceText, glossary, { minHanLength: 2, annotationStyle: 'plain' })` while preserving `chapReplaced = substitutedTerms.length`, `processedSourceText`, and batch `saveChaptersToDB` behavior

### Tests for User Story 1

- [X] T005 [P] [US1] Expand unit tests in `src/lib/__tests__/glossaryMatch.test.ts` verifying chapter-number prefix exclusion and Chinese numeral boundary protection for `十七 -> Mười bảy` (`第七章`, `第十七章`, `第二十七章`, `第三十七章`, `第一百二十七章`, `第二十七章 十七的秘密`, body `"他今年二十七岁，认识十七。"`) and generalized numeral terms (`十三`, `二十`, `一百`) across `substituteGlossaryTermsSafely` (`inline-pair`, `bracket-only`, `plain`), `findNonOverlappingParagraphTerms`, and `selectRelevantGlossary` / `filterGlossaryForChapter`
- [X] T006 [P] [US1] Expand unit tests in `src/hooks/__tests__/useGlossaryApply.test.ts` verifying batch glossary application with `十七 -> Mười bảy` keeps `第二十七章`, `第三十七章`, `第一百二十七章`, and `二十七岁` intact while replacing standalone `十七` in subtitles and body text

**Checkpoint**: User Story 1 (MVP) is independently functional and prevents glossary-driven corruption of chapter numbers.

---

## Phase 4: User Story 2 - Đối chiếu và bảo toàn chính xác số chương giữa nguyên tác và bản dịch trong quá trình dịch, chuốt và tự sửa (Priority: P1)

**Goal**: Detect and deterministically restore any chapter-number mismatch between source and translated/polished/repaired titles (covering Arabic, Chinese, Vietnamese, Sino-Vietnamese, and Roman numerals) with 0 API calls while keeping subtitles, `(Thượng)`/`(Trung)`/`(Hạ)`, and unnumbered special titles intact.

**Independent Test**: Pass mismatched pairs (`第二十七章 暗夜` + `"Chương mười bảy: Đêm tối"` / `"Chương 17"` / `"Chương thập thất"` / `"Chương XVII"`, `第七章 熟人` + `"Chương mười bảy: Người quen"`, `第十七章 约定` + `"Chương mười bảy: Ước hẹn"`) through `chapterTitle`, `translationValidation`, `defectClassifier`, `targetedRepair`, and `chapterTranslationService` tests.

### Implementation for User Story 2

- [X] T007 [US2] Implement `reconcileTranslatedChapterTitleNumber` (preserving leading label `Chương`/`Chapter`/`Hồi`/`Quyển`/`Tập`, normalizing mismatched numbers to Arabic digits while keeping separators, `(Thượng)`/`(Trung)`/`(Hạ)`, and subtitles intact, and leaving matching numbers and special unnumbered titles untouched) and `ensureChapterNumberMatchesSource` in `src/lib/chapterTitle.ts`
- [X] T008 [US2] Extend `checkChapterTitleIntegrity` in `src/services/translation/translationValidation.ts` to emit a deterministic `[Tiêu đề chương]` `mistranslation` defect on source/translated chapter number mismatch, and update `src/services/translation/defectClassifier.ts` (`classifyChapterDefect` and review entry assembly) to count `mistranslation` from `titleIntegrityIssues` and include `paragraphIndex: 0`
- [X] T009 [US2] Update `repairTargetedChapterDefects` in `src/services/translation/targetedRepair.ts` to compute `deterministicNumberReconciledTitle` via `reconcileTranslatedChapterTitleNumber`, include it in `canRepairTitleDeterministically` and `hasRepairableTitleIssue` (supporting 0-API-call repair without API keys), and replace `latestSpans[0]` in-place (never prepending a duplicate heading) when `liveTitleDefects[0]?.type === 'mistranslation'`
- [X] T010 [P] [US2] Integrate `ensureChapterNumberMatchesSource` in `src/services/translation/rawTranslation.ts` and `src/services/translation/polishTranslation.ts` right after title separation/preservation
- [X] T011 [P] [US2] Integrate `ensureChapterNumberMatchesSource` in `src/services/chapterTranslationService.ts` (after Phase 1, after `evaluateAndMergePolishRound` in Phase 2, and after targeted repair) and in `src/hooks/useWorkspaceState.ts` (manual raw translate and after `evaluateAndMergePolishRound` in manual polish)

### Tests for User Story 2

- [X] T012 [P] [US2] Expand unit tests in `src/lib/__tests__/chapterTitle.test.ts` covering `isChineseNumeralChar`, `isPureChineseNumeral`, `findChapterNumberPrefixSpan` (including unpunctuated subtitles `"Chương mười bảy không ngủ"`, `"Chương bảy năm sau"`, lowercase non-Roman words), `parseVietnameseNumeral`, `parseRomanNumeral`, `parseChapterNumberFromTitle`, `reconcileTranslatedChapterTitleNumber`, and `ensureChapterNumberMatchesSource` across digits 7/17/27/37/77/97/107/117/127 and special unnumbered titles
- [X] T013 [P] [US2] Expand tests in `src/services/translation/__tests__/translationValidation.test.ts`, `src/services/translation/__tests__/defectClassifier.test.ts`, and `src/services/translation/__tests__/targetedRepair.test.ts` verifying 0 false terminology violations on `第二十七章`/`二十七岁`, deterministic detection and classification of `"Chương mười bảy"` on `第二十七章`, and 0-API-call in-place title number repair without duplicate headings
- [X] T014 [P] [US2] Expand pipeline tests in `src/services/translation/__tests__/chapterTranslationTitlePreservation.test.ts` verifying end-to-end preservation of `Chương 27` / `Chương 37` / `Chương 127` with glossary `十七 -> Mười bảy`, including recovery from stale corrupted `processedSourceText` (`第二Mười bảy章`)

**Checkpoint**: User Stories 1 and 2 work together across preprocessing, translation, polish rollback, validation, classification, and targeted repair.

---

## Phase 5: User Story 3 - Khắc phục và chuẩn hóa đúng số chương khi xuất bản tệp văn bản (Priority: P2)

**Goal**: Automatically fix already-saved chapters with wrong numbers (e.g., `"Chương mười bảy: Sương mù"` for `第三十七章 迷雾`) during Web/Audio/TXT export without requiring re-translation.

**Independent Test**: Export a chapter whose source is `第三十七章 迷雾` and saved translation begins with `"Chương mười bảy: Sương mù"` in both Web and Audio modes, verifying output title `"Chương 37: Sương mù"` (`0` Han chars) while matching `第十七章` and special unnumbered titles remain untouched.

### Implementation for User Story 3

- [X] T015 [US3] Update `resolveExportChapterTitle` in `src/lib/chapterTitle.ts` to reconcile resolved Vietnamese titles (`translated_body` and `chapter_metadata`) against the explicit source chapter number from `sourceText` / `chapterTitle` via `reconcileTranslatedChapterTitleNumber` while preserving clean Vietnamese subtitles, `(Thượng)`/`(Hạ)`, and unnumbered special titles

### Tests for User Story 3

- [X] T016 [P] [US3] Expand export tests in `src/utils/__tests__/exportFormatter.test.ts` verifying Web and Audio TXT export corrects already-saved mismatched titles (`第三十七章 迷雾` with `"Chương mười bảy: Sương mù"` → `"Chương 37: Sương mù"`, `0` Han chars) while leaving matching `第十七章` + `"Chương mười bảy: Ước hẹn"` and unnumbered special titles (`Lời mở đầu`, `Ngoại truyện`, `Vĩ thanh`) unchanged

**Checkpoint**: All three user stories (US1, US2, US3) are independently complete and verified.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Full repository quality gates and scope/diff audit.

- [X] T017 Run full repository quality gates (`npm run lint`, `npm test`, `npm run build`) and verify zero regressions across all suites
- [X] T018 Review final `git diff --stat` and `git diff` for Feature 182 files to confirm strict scope discipline, zero circular imports around `src/lib/chapterTitle.ts`, and zero mutations to `src/types.ts` or IndexedDB schema

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: `T001` — starts immediately.
- **Foundational (Phase 2)**: `T002` — depends on `T001`; BLOCKS all user stories.
- **User Story 1 (Phase 3 - P1 🎯 MVP)**: `T003`–`T006` — depend on `T002`.
  - `T003` (`glossaryMatch.ts`) must complete before `T004` (`useGlossaryApply.ts` consumes `annotationStyle: 'plain'`).
  - `T005` and `T006` run in parallel after `T003` / `T004`.
- **User Story 2 (Phase 4 - P1)**: `T007`–`T014` — `T007` depends on `T002` (can run in parallel with `T003`!).
  - `T008`, `T009`, `T010`, `T011` depend on `T007` and can run in parallel across distinct files.
  - `T012`, `T013`, `T014` run in parallel once their targets are updated.
- **User Story 3 (Phase 5 - P2)**: `T015`–`T016` — `T015` depends on `T007` (same file `chapterTitle.ts`, run sequentially after `T007`), then `T016`.
- **Polish (Phase 6)**: `T017`–`T018` — depend on completion of Phases 3–5.

### Parallel Opportunities

- After `T002`: run `T003` (`glossaryMatch.ts`) and `T007` (`chapterTitle.ts`) in parallel.
- After `T007`: run `T008` (`translationValidation.ts` + `defectClassifier.ts`), `T009` (`targetedRepair.ts`), `T010` (`rawTranslation.ts` + `polishTranslation.ts`), and `T011` (`chapterTranslationService.ts` + `useWorkspaceState.ts`) in parallel.
- Test tasks `T005`, `T006`, `T012`, `T013`, `T014`, `T016` all touch separate test files and can run in parallel.

---

## Parallel Example: After Foundational `T002`

```text
# Batch 1:
T003 [US1] src/lib/glossaryMatch.ts
T007 [US2] src/lib/chapterTitle.ts

# Batch 2 (after T003 & T007):
T004 [US1] src/hooks/useGlossaryApply.ts
T008 [US2] src/services/translation/translationValidation.ts + defectClassifier.ts
T009 [US2] src/services/translation/targetedRepair.ts
T010 [US2] src/services/translation/rawTranslation.ts + polishTranslation.ts
T011 [US2] src/services/chapterTranslationService.ts + src/hooks/useWorkspaceState.ts
T015 [US3] src/lib/chapterTitle.ts

# Batch 3 (parallel tests):
T005 [US1] src/lib/__tests__/glossaryMatch.test.ts
T006 [US1] src/hooks/__tests__/useGlossaryApply.test.ts
T012 [US2] src/lib/__tests__/chapterTitle.test.ts
T013 [US2] translationValidation.test.ts + defectClassifier.test.ts + targetedRepair.test.ts
T014 [US2] chapterTranslationTitlePreservation.test.ts
T016 [US3] src/utils/__tests__/exportFormatter.test.ts
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1 (`T001`) + Phase 2 (`T002`).
2. Complete Phase 3 (`T003`–`T006`).
3. **STOP and VALIDATE**: Confirm `十七 → Mười bảy` no longer corrupts `第二十七章`, `第三十七章`, `第一百二十七章`, or `二十七岁` while preserving standalone occurrences.

### Incremental Delivery

1. `T001`–`T002` → Foundation ready.
2. `T003`–`T006` → US1 complete (glossary prefix/numeral protection — MVP).
3. `T007`–`T014` → US2 complete (multi-system number parsing, pipeline guard, deterministic defect & 0-API-call repair).
4. `T015`–`T016` → US3 complete (auto-fix existing wrong titles on TXT/Web/Audio export).
5. `T017`–`T018` → Full quality gates and diff audit.

---

## Notes

- All 6 engineering review findings are embedded directly in `T002`, `T003`, `T004`, `T007`, `T008`, `T009`, `T011`, and `T014` without expanding feature scope.
- Do not modify `src/types.ts` or IndexedDB schema; do not add any npm dependencies; do not revert Feature 181 edits in the working tree.
- Keep `src/lib/chapterTitle.ts` strictly a leaf module (zero imports from `text.ts` or `glossaryMatch.ts`).
