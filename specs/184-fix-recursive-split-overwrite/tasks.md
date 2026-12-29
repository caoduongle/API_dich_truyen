---

description: "Task list for Feature 184 - Khắc phục lỗi ghi đè và lặp phân đoạn khi chia nhỏ đệ quy"
---

# Tasks: Khắc phục lỗi ghi đè và lặp phân đoạn khi chia nhỏ đệ quy

**Input**: Design documents from `/specs/184-fix-recursive-split-overwrite/`

**Prerequisites**: `plan.md` (required), `spec.md` (required), `research.md`, `data-model.md`, `contracts/chunk-merge-integrity.md`, `quickstart.md`

**Tests**: Included per repository quality gates and feature verification plan (self-contained inline fixtures covering reverse-order completion, asymmetric recursion, `C, B, C` overwrite detection/recovery, false-positive guards, and stale workspace cancellation).

**Organization**: Tasks are grouped by User Story in priority order (`US1` P1 🎯 MVP → `US2` P1 → `US3` P2), incorporating all 6 pre-implementation engineering review refinements directly into the relevant tasks.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (`[US1]`, `[US2]`, `[US3]`)
- Every task specifies exact repository-relative file paths

## Path Conventions

- Pure Client-Side SPA at repository root: `src/lib/`, `src/services/translation/`, `src/hooks/`, and colocated `__tests__/` directories.

---

## Phase 1: Setup (Baseline Verification)

**Purpose**: Confirm clean baseline before modifying concurrency, text splitters, translation merge paths, and workspace request lifecycle.

- [X] T001 Verify baseline typecheck and existing recursive-split test suites via `npm run lint` and `npx vitest run src/lib/__tests__/monotonicSplit.test.ts src/services/translation/__tests__/bilingualSplit.test.ts src/services/translation/__tests__/splitPacingAndCancellation.test.ts src/services/__tests__/directTranslationEngine.test.ts src/services/translation/__tests__/translationValidation.test.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared pure deterministic merge-integrity module consumed across Phase 1 (`rawTranslation.ts`), Phase 2 (`polishTranslation.ts`), and deterministic validation (`translationValidation.ts`).

**⚠️ CRITICAL**: No User Story 2/3 integration work can begin until this module is complete.

- [X] T002 Create pure deterministic helper `src/services/translation/chunkMergeIntegrity.ts` exporting `assertSourceSplitCoverage`, `calculateChineseBigramSimilarity`, `detectCrossChunkOverwrite` (checking both whole-chunk and cross-subtree paragraph-block duplicates with `outputSimilarity >= 0.85` and `sourceSimilarity < 0.55`, minimum block guard `>= 40` normalized chars & `>= 8` words, and reusing `scoreParagraphAlignment` + optional `glossary` to rank `primarySuspectIndex` and `suspectIndices` for tie-breaking), and `detectCrossBlockDuplicationInMergedText`

**Checkpoint**: Foundation ready — pure merge-integrity contracts are available with 0 API calls and 0 circular imports.

---

## Phase 3: User Story 1 - Bảo toàn đúng nội dung và đúng thứ tự từng phân đoạn khi chia nhỏ và ghép lại (Priority: P1) 🎯 MVP

**Goal**: Guarantee 100% deterministic source coverage, non-empty monotonic splits, and strict index-preserving assembly (`A → B → C`) across any completion order and recursion depth.

**Independent Test**: Run `monotonicSplit.test.ts` and `bilingualSplit.test.ts` verifying 3+ part splits, reverse completion order (`C → B → A`), protected `[...]` tokens, and unbalanced paragraph counts (`rawParas.length < sourceParas.length`) with 0 empty chunks and 100% coverage.

### Implementation for User Story 1

- [X] T003 [P] [US1] Harden `mapWithConcurrencyLimit` in `src/lib/concurrency.ts` to snapshot `items` before running, preserve exact `results[currentIndex] = res` index mapping regardless of completion order, and assert every slot `0..snapshot.length-1` was populated cleanly before returning
- [X] T004 [P] [US1] Harden `splitLongParagraph` in `src/lib/text.ts` to support arbitrary `targetParts >= 2`, compute strictly increasing cut points adjusted via `adjustSplitPointOutsideProtected`, and guarantee 100% character coverage with zero empty parts
- [X] T005 [P] [US1] Fix `splitBilingualAdaptively` in `src/services/translation/bilingualSplit.ts` to clamp fixed-parts upper bounds (`srcEnd <= sourceParas.length - (parts - 1 - i)`, `rawEnd <= rawParas.length - (parts - 1 - i)`) and prevent empty `rawText` chunks in greedy `maxTokensPerChunk` mode when `rawParas.length < sourceParas.length` (keeping exact cut boundaries for `rawParas.length === sourceParas.length` so `T016` remains unchanged)

### Tests for User Story 1

- [X] T006 [P] [US1] Expand unit tests in `src/lib/__tests__/monotonicSplit.test.ts` and `src/services/translation/__tests__/bilingualSplit.test.ts` verifying 3+ part long-paragraph splitting with `[...]` protection, reverse completion order (`D → C → B → A`) and external input mutation immunity in `mapWithConcurrencyLimit`, and non-empty monotonic bilingual chunks when `rawParas.length < sourceParas.length`

**Checkpoint**: User Story 1 (MVP) is independently functional and enforces strict monotonic partitioning and index-preserving concurrency.

---

## Phase 4: User Story 2 - Cô lập tuyệt đối ngữ cảnh và kết quả giữa các nhánh chia khi thử lại, cứu nguy hoặc hủy giữa chừng (Priority: P1)

**Goal**: Eliminate cross-branch input/context leakage during recursive splits, surgical recovery, and workspace chapter switches so slow/retried/aborted branches can never overwrite sibling chunks or another chapter.

**Independent Test**: Run `useWorkspaceStaleGuard.test.ts` and split branch isolation tests confirming clean `rawSourceText` scoping, `assertSourceSplitCoverage` enforcement, and stale workspace request cancellation without turning off active loading indicators.

### Implementation for User Story 2

- [X] T007 [US2] Fix branch isolation and source-slicing leaks in `src/services/translation/rawTranslation.ts`: return `chunks.map(() => undefined)` from `sliceRawSourceChunks` when `chunks.length > processedParas.length` (1-paragraph split case), explicitly set `rawSourceText: matchingRawPara` in `SurgicalRawRecoveryError` recovery (preventing whole-chapter `rawSourceText` leakage), enforce `assertSourceSplitCoverage(text, chunks, 'raw')` at both pre-split and rescue-split sites, and pass isolated per-branch params objects
- [X] T008 [P] [US2] Enforce `assertSourceSplitCoverage` for both `sourceText` and `rawTranslation` chunks at pre-split and rescue-split sites in `src/services/translation/polishTranslation.ts` and isolate per-branch params objects with explicit `continuity: undefined` on rescue-split branches
- [X] T009 [P] [US2] Add separate `rawRequestSeqRef`/`polishRequestSeqRef` and `AbortController` refs in `src/hooks/useWorkspaceState.ts` (`handleTranslateRaw`, `handlePolishTranslation`, and `useEffect` cleanup on `currentChapterId` / `activeProject.id` change or unmount) so stale recursive results are ignored and stale `catch`/`finally` blocks never clear a newer active request's loading or error state

### Tests for User Story 2

- [X] T010 [P] [US2] Create `src/hooks/__tests__/useWorkspaceStaleGuard.test.ts` verifying that switching chapters or re-triggering raw/polish translation aborts the previous in-flight request, discards late-resolving results, suppresses `AbortError` toasts/errors, and preserves the loading flag of a newer concurrent request

**Checkpoint**: User Stories 1 and 2 isolate every recursive branch and workspace translation lifecycle against stale overwrites.

---

## Phase 5: User Story 3 - Phát hiện và ngăn chặn ghép nhầm hoặc lặp khối phân đoạn bất thường trước khi chấp nhận kết quả (Priority: P2)

**Goal**: Detect and locally recover any cross-chunk or cross-paragraph block overwrite (`A, B, C → C, B, C`, including asymmetric binary trees `[[C, B], C]`) in both Phase 1 and Phase 2 without harming clean siblings or false-flagging natural short dialogue repetitions.

**Independent Test**: Run `chunkMergeIntegrity.test.ts`, `splitPacingAndCancellation.test.ts`, and `translationValidation.test.ts` verifying `C, B, C` detection & targeted single-slot recovery (including tie-breaking when `A` and `C` have equal length/paragraph count), zero false positives on natural short dialogue/identical source refrains, and deterministic `repetition` QA defect emission.

### Implementation for User Story 3

- [X] T011 [US3] Update `src/services/translation/translationValidation.ts` to classify `CHUNK_OVERWRITE_DETECTED` in `classifyTranslationOutcome` (`type: 'RETRYABLE'`, `isRetryable: true`, `canSplitRetry: true`, `isContentBlocked: false`) and integrate deterministic `checkDuplicateBlockOverwriteIssues` (emitting `type: 'repetition'`, `severity: 'critical'`, `source: 'deterministic'` with `paragraphIndex`) into `runDeterministicTranslationChecks` when `includeStructureParity` is true and `!isPartialFallback`
- [X] T012 [US3] Integrate overwrite detection & localized recovery into `src/services/translation/rawTranslation.ts`: (a) check `anchorParsed.duplicateIndices` and `detectCrossBlockDuplicationInMergedText` in `callRawDirectCore` (triggering `SurgicalRawRecoveryError` at depth 0 for `1..4` corrupted paragraphs or throwing `CHUNK_OVERWRITE_DETECTED`); (b) at pre-split and rescue-split merge sites, run `detectCrossChunkOverwrite` FIRST (passing `glossary`), re-translate ONLY suspect slot(s) in isolation (expanding to the second slot of an ambiguous pair if still duplicated, max 2 calls, with 1-level deeper split fallback on ONLY the corrupted slot instead of failing clean siblings to `sino-fallback`), and only THEN strip pre-split boundary overlap via `stripDuplicatedContinuityOverlap` when `countParagraphs(translatedChunks[i]) > countParagraphs(chunks[i])`
- [X] T013 [P] [US3] Integrate overwrite detection & localized recovery into `src/services/translation/polishTranslation.ts`: (a) check `parsedPolishAnchor.duplicateIndices` and `detectCrossBlockDuplicationInMergedText` in `callPolishDirectCore` even when `isRetry: true` (snapping back ONLY the corrupted paragraph slot to `rawAnchorEncoding.sourceParagraphs[idx]` when paragraph counts match and the raw slot is distinct, else throwing `CHUNK_OVERWRITE_DETECTED`); (b) at pre-split and rescue-split merge sites, run `detectCrossChunkOverwrite` (passing `glossary`), re-polish suspect slot(s) once in isolation (`continuity: undefined`), and if still duplicated fall back ONLY the corrupted slot to `chunks[k].rawText` (`isPartial: true`) while preserving all clean sibling chunks

### Tests for User Story 3

- [X] T014 [P] [US3] Create `src/services/translation/__tests__/chunkMergeIntegrity.test.ts` and expand `src/services/translation/__tests__/splitPacingAndCancellation.test.ts` and `src/services/translation/__tests__/translationValidation.test.ts` verifying: `A, B, C` reverse-order completion & asymmetric multi-level recursion (`A -> A1/A2`, `B`, `C`), `C, B, C` detection & targeted recovery in both Phase 1 and Phase 2 (whole-chunk & cross-subtree `[[C, B], C]`), tie-breaking via `scoreParagraphAlignment` when `A` and `C` share identical length/paragraph count, 0 false positives on short repeated dialogue or repeated Chinese source lines, and deterministic `repetition` defect emission in `runDeterministicTranslationChecks`

**Checkpoint**: All three user stories (`US1`, `US2`, `US3`) are independently functional and verified.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Full repository quality gates, compatibility check against existing split tests, and strict diff audit.

- [X] T015 Run full repository quality gates (`npm run lint`, `npm test`, `npm run build`) confirming 100% pass with zero regressions across `directTranslationEngine.test.ts` and all existing suites
- [X] T016 Review final `git diff --stat` and `git diff` confirming strict Feature 184 scope, MVC boundaries, zero changes to `src/types.ts` / `src/services/db.ts` / `src/components/`, and reconcile verified outcomes against `specs/184-fix-recursive-split-overwrite/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: `T001` — starts immediately.
- **Phase 2 (Foundational)**: `T002` — depends on `T001`; BLOCKS `T007`, `T008`, `T011`, `T012`, `T013`, `T014`.
- **Phase 3 (US1 - P1 🎯 MVP)**: `T003`, `T004`, `T005` can run in parallel immediately after `T001` (independent files), followed by `T006`.
- **Phase 4 (US2 - P1)**: `T007` and `T008` depend on `T002` (for `assertSourceSplitCoverage`); `T009` is independent and runs in parallel with `T007`/`T008`, followed by `T010`.
- **Phase 5 (US3 - P2)**: `T011` depends on `T002`; `T012` depends on `T007` + `T011` (same file `rawTranslation.ts`); `T013` depends on `T008` + `T011` (same file `polishTranslation.ts`, parallel with `T012`); `T014` runs after `T011`–`T013`.
- **Phase 6 (Polish)**: `T015` → `T016` after all previous phases complete.

### Parallel Opportunities

- Batch 1 (after `T001`): `T002`, `T003`, `T004`, `T005`, `T009` all touch distinct files and can run in parallel.
- Batch 2 (after Batch 1): `T006`, `T007`, `T008`, `T010`, `T011` can run in parallel across distinct files.
- Batch 3 (after Batch 2): `T012` (`rawTranslation.ts`) and `T013` (`polishTranslation.ts`) run in parallel.
- Batch 4: `T014` (tests) → `T015` (full lint/test/build) → `T016` (diff audit).

---

## Parallel Example: After Setup `T001`

```text
# Batch 1 (5 independent files):
T002 [Foundational] src/services/translation/chunkMergeIntegrity.ts
T003 [P] [US1]      src/lib/concurrency.ts
T004 [P] [US1]      src/lib/text.ts
T005 [P] [US1]      src/services/translation/bilingualSplit.ts
T009 [P] [US2]      src/hooks/useWorkspaceState.ts
```

---

## Implementation Strategy

### MVP First (User Stories 1 + 2)

1. `T001`–`T006`: Baseline + deterministic pure integrity module + hardened splitters & index-preserving concurrency.
2. `T007`–`T010`: Complete branch isolation, coverage enforcement, and stale workspace request cancellation.
3. **STOP and VALIDATE**: Confirm `A, B, C` never reorders or leaks across concurrent branches or chapter switches.

### Full Defense-in-Depth (User Story 3)

4. `T011`–`T014`: Cross-chunk & cross-subtree (`[[C, B], C]`) overwrite detection, localized slot recovery/fallback, and deterministic QA integration.
5. `T015`–`T016`: Full repository `lint`, `test`, `build`, and final diff audit.

---

## Notes

- All 6 engineering review findings (sibling-safe merge recovery vs single-call `CHUNK_OVERWRITE_DETECTED`, `scoreParagraphAlignment` tie-breaking + dual-slot fallback, `detectCrossChunkOverwrite` before pre-split boundary overlap stripping, guarded `callPolishDirectCore` snap-back & race-free `useWorkspaceState` `finally` blocks, existing mock test compatibility, and zero-change reuse of `defectClassifier.ts`/`targetedRepair.ts` `repetition` flow) are embedded directly into `T002`, `T005`, `T009`, `T011`, `T012`, `T013`, and `T015`.
- Do NOT modify `src/types.ts`, `src/services/db.ts`, or `src/components/`; do NOT add any npm dependencies.
