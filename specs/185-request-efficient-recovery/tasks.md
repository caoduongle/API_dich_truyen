---

description: "Task list for Feature 185 - Giảm lãng phí request và nâng chất lượng dịch khi gặp phản hồi rỗng, sót chữ Hán"
---

# Tasks: Giảm lãng phí request và nâng chất lượng dịch khi gặp phản hồi rỗng, sót chữ Hán

**Input**: Design documents from `/specs/185-request-efficient-recovery/`

**Prerequisites**: `plan.md` (required), `spec.md` (required), `research.md`, `data-model.md`, `contracts/request-efficient-recovery.md`, `quickstart.md`

**Tests**: Included per repository quality gates and Feature 185 quickstart verification scenarios (covering multi-part/`thought: true` extraction, `finishReason` key-rotation caps, per-chapter request budget ceiling, `reviewQueue` guarantee, zero-request glossary Han patching, multi-depth batched surgical repair, and `RequestEfficiencyCard` UI states).

**Organization**: Tasks are grouped by User Story in priority order (`US1` P1 🎯 MVP → `US2` P1 → `US3` P2 → `US4` P3), embedding all 8 pre-implementation `/repo-engineering-review` refinements directly into the relevant tasks.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (`[US1]`, `[US2]`, `[US3]`, `[US4]`)
- Every task includes exact repository-relative file paths

## Path Conventions

- Pure Client-Side SPA at repository root: `src/config/`, `src/lib/`, `src/utils/`, `src/types/`, `src/services/`, `src/hooks/`, `src/components/`, and colocated `__tests__/` directories.

---

## Phase 1: Setup (Baseline Verification)

**Purpose**: Confirm clean baseline before modifying Gemini client, request budget wiring, surgical recovery, and QuotaPanel analytics.

- [X] T001 Verify baseline typecheck and existing translation/quota test suites via `npm run lint` and `npx vitest run src/services/gemini/__tests__/geminiRequestBuilder.test.ts src/services/__tests__/directGeminiClient.test.ts src/services/__tests__/directTranslationEngine.test.ts src/services/__tests__/rpmProactiveGateAndRecovery.test.ts src/services/translation/__tests__/splitPacingAndCancellation.test.ts src/services/translation/__tests__/translationValidation.test.ts src/components/__tests__/QuotaPanelMetrics.test.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared constants, additive types, per-chapter budget module, and `localStorage` config helper consumed across all 4 user stories.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T002 Add shared Feature 185 constants (`EMPTY_RESPONSE_MAX_KEY_RETRIES = 1`, `DEFAULT_CHAPTER_REQUEST_BUDGET = 12`, `MIN_CHAPTER_REQUEST_BUDGET = 4`, `MAX_CHAPTER_REQUEST_BUDGET = 40`, and Flash Lite pre-split thresholds `1350` raw / `1200` CN & `1500` VI polish) in `src/config/constants.ts`
- [X] T003 [P] Extend additive types (`OUTPUT_TRUNCATED`, `EMPTY_RESPONSE`, `RECITATION_BLOCKED`, `CHAPTER_BUDGET_EXHAUSTED`, `BUDGET_EXHAUSTED`, `TranslationFailureCause`, `maxOutputTokens`, `canAttemptProviderCall`, `onProviderAttempt` with `internalRetryCause?: 'transient_service' | 'empty_unknown'`, `requestBudget`, `budgetExhausted`, `ChapterRequestUsageRecord`, `DailyRequestEfficiencySnapshot`) across `src/services/gemini/types.ts`, `src/services/translation/types.ts`, and `src/types/quota.ts`
- [X] T004 [P] Create `src/services/translation/requestBudget.ts` implementing `ChapterRequestBudget`, `createChapterRequestBudget`, `isChapterBudgetExhaustedError`, per-stage & `recoveryByCause` accounting, and normalized content-rejection hash deduplication (`hasRejectedContent`, `markContentRejected`), and re-export it from `src/services/translation/index.ts`
- [X] T005 [P] Create `src/utils/requestBudgetStorage.ts` implementing `getStoredChapterRequestBudget` and `saveStoredChapterRequestBudget` (`localStorage` key `chapter_request_budget_v1`, integer clamped to `[4, 40]`, default `12`, guarded with `try/catch`)

**Checkpoint**: Foundation ready — shared constants, additive types, `ChapterRequestBudget`, and storage helper are available with zero changes to `src/types.ts` or IndexedDB.

---

## Phase 3: User Story 1 - Nhận diện đúng nguyên nhân phản hồi rỗng và chọn cách phục hồi phù hợp thay vì luôn chia nhỏ (Priority: P1) 🎯 MVP

**Goal**: Eliminate false empty-response cascades from multi-part/`thought: true` responses, set model-aware `maxOutputTokens`, classify `finishReason`/`blockReason` accurately across both Gemini and OpenAI-compatible clients, and eliminate the 8× key-rotation multiplier per failure node.

**Independent Test**: Run `geminiEmptyResponseRouting.test.ts`, `geminiRequestBuilder.test.ts`, and `translationValidation.test.ts` confirming: multi-part/`thought: true` response succeeds in 1 attempt, `SAFETY`/`PROHIBITED_CONTENT`/`RECITATION`/`MAX_TOKENS` perform 0 key rotations, empty `STOP` performs at most 2 HTTP attempts across 8 keys, and `gemma-4-31b-it` / thinking models receive appropriate `maxOutputTokens`.

### Implementation for User Story 1

- [X] T006 [P] [US1] Update `buildPayload()` in `src/services/gemini/geminiRequestBuilder.ts` to set model-aware `generationConfig.maxOutputTokens` (`options.maxOutputTokens > 0` override; else `modelDef.outputTokenLimit` if `< 8192` e.g. Gemma `4096`; else `16384` if `modelDef.capabilities.thinking === true`; else `8192`)
- [X] T007 [US1] Update `src/services/gemini/geminiClient.ts` with `extractCandidateText(candidate)` (concatenating all non-thought text `parts` and stripping `<think>` via `stripModelThinkingBlocks`), `classifyEmptyCandidate(candidate, promptFeedback)` (`SAFETY`/`PROHIBITED_CONTENT`/`BLOCKLIST`/`SPII`/`IMAGE_SAFETY` → `CONTENT_BLOCKED`, `RECITATION` → `RECITATION_BLOCKED`, `MAX_TOKENS` → `OUTPUT_TRUNCATED`, empty `STOP`/`OTHER` → `EMPTY_RESPONSE`), enforce `0` key rotations for `CONTENT_BLOCKED`/`RECITATION_BLOCKED`/`OUTPUT_TRUNCATED` and max `EMPTY_RESPONSE_MAX_KEY_RETRIES = 1` (`<= 2` attempts) for `EMPTY_RESPONSE`, and invoke `canAttemptProviderCall` (throwing `CHAPTER_BUDGET_EXHAUSTED` before HTTP fetch) and `onProviderAttempt` with `internalRetryCause`
- [X] T008 [P] [US1] Update `src/services/openai/openaiClient.ts` to classify `finish_reason === 'length'` → `OUTPUT_TRUNCATED`, `finish_reason === 'content_filter'` → `CONTENT_BLOCKED`, cap empty-response key rotation at `1` (`<= 2` attempts), and invoke `canAttemptProviderCall` / `onProviderAttempt` with `internalRetryCause`
- [X] T009 [US1] Update `classifyTranslationOutcome` in `src/services/translation/translationValidation.ts` to attach `failureCause: TranslationFailureCause`, classify `RECITATION_BLOCKED` (`canSplitRetry: false`, `isContentBlocked: true`), `OUTPUT_TRUNCATED` (`RETRYABLE`, `canSplitRetry: true`), and `CHAPTER_BUDGET_EXHAUSTED` (`TERMINAL`, `canSplitRetry: false`, explicitly excluded from `isNonSplittableInfrastructureError`), while keeping `CONTENT_BLOCKED` backward compatible (`TERMINAL`, `isRetryable: false`, `canSplitRetry: true`, `isContentBlocked: true`)

### Tests for User Story 1

- [X] T010 [P] [US1] Create `src/services/gemini/__tests__/geminiEmptyResponseRouting.test.ts` and expand `src/services/gemini/__tests__/geminiRequestBuilder.test.ts` and `src/services/translation/__tests__/translationValidation.test.ts` verifying multi-part/`thought: true` extraction, thinking-model (`16384`) & Gemma (`4096`) `maxOutputTokens`, 0 key rotations for `SAFETY`/`PROHIBITED_CONTENT`/`RECITATION`/`MAX_TOKENS`, `<= 2` HTTP attempts for empty `STOP` on 8 keys, and `failureCause` routing

**Checkpoint**: User Story 1 (MVP) accurately classifies empty responses, sets safe `maxOutputTokens`, and stops the 8× key-rotation burn.

---

## Phase 4: User Story 2 - Ngân sách request cho mỗi chương, chặn vòng lặp đệ quy đốt hạn mức (Priority: P1)

**Goal**: Enforce a hard per-chapter request budget (default `12`, configurable `4..40`) across batch and manual workspace flows so no chapter can loop indefinitely, RPM cooldown waits never consume budget, rejected content is never re-sent identically, and budget-capped chapters save best-effort results and always enter `reviewQueue`.

**Independent Test**: Run `requestBudget.test.ts` and `splitPacingAndCancellation.test.ts` confirming: failing chapter stops at `<= 12` HTTP requests without throwing away clean sibling chunks, budget exhaustion right before Phase 2 still queues a `reviewEntry` with explicit budget reason, RPM cooldown waits consume 0 budget, blocked content is sent at most once, `CONTENT_BLOCKED` split depth caps at `1`, and `RECITATION_BLOCKED` never splits.

### Implementation for User Story 2

- [X] T011 [US2] Wire `ChapterRequestBudget`, `getSafePreSplitTokenThreshold` (`flash-lite`: `1350` raw, `1200`/`1500` polish), `CONTENT_BLOCKED` max split depth `1`, `budget.hasRejectedContent(text)` deduplication (FR-004), graceful branch-level fallback on `CHAPTER_BUDGET_EXHAUSTED` / `!budget.canSpend(1)` (returning `{ isPartial: true, budgetExhausted: true }` without aborting clean siblings), and wrapped `onProviderAttempt` (`info.internalRetryCause ?? callerRecoveryCause`) across `src/services/translation/rawTranslation.ts`, `src/services/translation/polishTranslation.ts`, `src/services/translation/qaCritique.ts`, and `src/services/translation/targetedRepair.ts`
- [X] T012 [US2] Wire per-chapter `ChapterRequestBudget` into `src/services/chapterTranslationService.ts` (checking `budget.isExhausted()` before each Phase 2 polish cycle, Phase 3 QA critique, and targeted repair; setting `budgetSkippedStage` / `hasPartialFallback = true` and passing optional `extraReasons?: string[]` with `"Đạt trần ngân sách request (X/X)"` into `classifyChapterDefect` / `buildChapterReviewEntry` in `src/services/translation/defectClassifier.ts` whenever any stage is truncated or skipped by budget) and wire per-run budget into manual single-chapter flows in `src/hooks/useWorkspaceState.ts` (`handleTranslateRaw`, `handlePolishTranslation`)

### Tests for User Story 2

- [X] T013 [P] [US2] Create `src/services/translation/__tests__/requestBudget.test.ts` and expand `src/services/translation/__tests__/splitPacingAndCancellation.test.ts` verifying hard budget cap (`<= 12`), clean sibling preservation on exhaustion, `reviewQueue` entry when budget hits right before Phase 2, RPM wait not decrementing budget (FR-012), duplicate blocked content sent at most once (FR-004), `CONTENT_BLOCKED` split depth cap `1`, and `RECITATION_BLOCKED` not splitting

**Checkpoint**: User Stories 1 and 2 together guarantee bounded request cost per chapter and eliminate runaway recursive cascades.

---

## Phase 5: User Story 3 - Sửa cục bộ đúng đoạn sót chữ Hán hoặc thiếu đoạn thay vì dịch lại cả khối (Priority: P2)

**Goal**: Patch glossary-known leftover Han terms deterministically with 0 API calls (without partial hybrid Han-Vietnamese corruption) and batch 1..4 defective paragraphs into a single anchored surgical recovery call at any recursion depth while preserving 100% of clean paragraphs.

**Independent Test**: Run `leftoverHanSurgicalRecovery.test.ts` confirming: glossary-only leftover Han is patched at 0 requests while multi-char untranslated clauses stay intact for AI repair; 2–4 leftover Han paragraphs at `retryDepth === 0` and `retryDepth > 0` are repaired in 1 batched anchored call with clean paragraphs byte-identical and Feature 184 duplicate check executed after stitching.

### Implementation for User Story 3

- [X] T014 [P] [US3] Implement pure deterministic `patchLeftoverGlossaryTerms(text, glossary)` in `src/lib/glossaryMatch.ts` enforcing whole-span contiguous Han run replacement (longest-first, `minHanLength >= 2` or exact 1-char full-run match, skipping `[...]` brackets and Feature 182 chapter-number spans, never producing partial hybrid Han-Vietnamese text)
- [X] T015 [US3] Integrate `patchLeftoverGlossaryTerms` before `validateTranslationOutput` in `src/services/translation/rawTranslation.ts`, enable `SurgicalRawRecoveryError` at any `retryDepth` guarded by `surgicalAttempted` (for `1..4` defective paragraphs `<= 40%`), batch `repairIndices.length >= 2` into ONE single anchored `callRawDirectCore` call (`useParagraphAnchors: true`, sliced `matchingRawParas`, `surgicalAttempted: true`) while keeping `repairIndices.length === 1` un-anchored (`useParagraphAnchors: false`), preserve 100% of clean paragraphs, and re-run `detectCrossBlockDuplicationInMergedText` after stitching

### Tests for User Story 3

- [X] T016 [P] [US3] Create `src/services/translation/__tests__/leftoverHanSurgicalRecovery.test.ts` verifying 0-request glossary Han patching (and non-corruption on multi-char untranslated clauses), 1-request batched anchored repair for 2–4 defective paragraphs at `retryDepth === 0` and `retryDepth > 0` with 100% clean paragraph preservation, single-paragraph un-anchored repair, and Feature 184 duplicate-block verification on stitched output

**Checkpoint**: User Stories 1, 2, and 3 minimize both empty-response and leftover-Han recovery cost while preserving clean paragraphs and Feature 184 invariants.

---

## Phase 6: User Story 4 - Theo dõi hiệu quả sử dụng hạn mức để người dùng biết request đang bị tiêu vào đâu (Priority: P3)

**Goal**: Persist PST-day request efficiency records (chapters completed, total requests, average/chapter, recovery breakdown by `TranslationFailureCause`, top-10 chapters) and expose them plus the editable per-chapter request budget inside `QuotaPanel` (reachable in 2 clicks) with complete Loading, Empty, and Error states.

**Independent Test**: Run `requestEfficiencyTracker.test.ts` and `RequestEfficiencyCard.test.tsx` verifying PST day auto-reset, top-10 sorting, corrupted `localStorage` error surfacing, budget clamp `[4, 40]`, and Loading / Empty / Populated / Error UI rendering.

### Implementation for User Story 4

- [X] T017 [P] [US4] Create `src/services/requestEfficiencyTracker.ts` persisting PST-day (`getDayInLosAngeles()`) `DailyRequestEfficiencySnapshot` in `localStorage` (`gemini_daily_request_efficiency_v1`) with `try/catch` error surfacing, PST day auto-reset, sanitized `chapterTitle` (max 120 chars, zero secrets/raw text), `topChapters` capped at 10 sorted descending by `requestsUsed`, and `subscribe()`; invoke `requestEfficiencyTracker.recordChapterUsage(...)` at the end of `executeSingleChapterTranslation` in `src/services/chapterTranslationService.ts`
- [X] T018 [US4] Create controller hook `src/hooks/useRequestEfficiency.ts` exposing `{ snapshot, loading, error, budgetLimit, setBudgetLimit, refresh, resetToday }`, subscribed to `requestEfficiencyTracker` and `window` `'storage'` events (with cleanup on unmount; no component imports)
- [X] T019 [US4] Create `src/components/quota-panel/RequestEfficiencyCard.tsx` strictly adhering to `.agents/rules/design-system.md` ("Mực & Chu Sa": `bg-ink`, `bg-parchment-2`, `text-polish`, `rounded-[2px]`, `font-mono`, `Seal`, `Badge`, `Button`, `EmptyState`, `Skeleton`, `cn()`, no emojis/red-rose) with all 3 mandatory states (Loading, Empty with action, Error with specific message + retry), editable `Ngân sách tối đa / chương` (`4..40`), daily summary metrics, recovery-by-cause breakdown, and top-10 chapters list; mount in `src/components/QuotaPanel.tsx`

### Tests for User Story 4

- [X] T020 [P] [US4] Create `src/services/__tests__/requestEfficiencyTracker.test.ts` and `src/components/quota-panel/__tests__/RequestEfficiencyCard.test.tsx` verifying PST day reset, top-10 sorting, corrupted `localStorage` error handling, budget clamp `[4, 40]`, live listener updates, and Loading / Empty / Populated / Error UI rendering

**Checkpoint**: All four user stories (`US1`–`US4`) are independently functional and verified.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Full repository quality gates, regression check, and strict scope audit against `quickstart.md`.

- [X] T021 Run full repository quality gates (`npm run lint`, `npm test`, `npm run build`) verifying 100% pass across all existing 144 test files and all new Feature 185 tests with 0 weakened assertions
- [X] T022 Review final `git diff --stat` and `git diff` confirming strict Feature 185 scope, MVC boundaries, zero changes to `src/types.ts` / `src/services/db.ts` / `package.json` / `package-lock.json`, and reconcile verified results against `specs/185-request-efficient-recovery/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: `T001` — starts immediately.
- **Phase 2 (Foundational)**: `T002`–`T005` — depend on `T001`; BLOCK all user stories.
- **Phase 3 (US1 - P1 🎯 MVP)**: `T006`–`T010` — depend on Phase 2.
- **Phase 4 (US2 - P1)**: `T011`–`T013` — depend on Phase 2 and US1 (`T007`, `T009` for typed errors and callbacks).
- **Phase 5 (US3 - P2)**: `T014`–`T016` — `T014` depends only on Phase 2 (can start in parallel with US1/US2); `T015` modifies `src/services/translation/rawTranslation.ts` so runs after `T011`.
- **Phase 6 (US4 - P3)**: `T017`–`T020` — `T017` tracker creation can start after Phase 2 (`chapterTranslationService.ts` call site wires after `T012`); `T018` depends on `T017`; `T019` depends on `T018`; `T020` runs after `T017`–`T019`.
- **Phase 7 (Polish)**: `T021` → `T022` after all desired stories complete.

### Parallel Opportunities

- **Batch 1 (after `T001`)**: `T002`, `T003`, `T004`, `T005` touch distinct files (run in parallel).
- **Batch 2 (US1)**: `T006`, `T008`, `T014` (US3 helper) touch distinct files from `T007` and `T009`.
- **Batch 3 (tests + UI prep)**: `T010`, `T013` (after `T011`/`T012`), `T016` (after `T015`), `T020` (after `T019`) can run independently.

---

## Parallel Example: Foundational Batch

```text
# After T001 completes, run all 4 foundational tasks in parallel:
T002 [Foundational] src/config/constants.ts
T003 [P]            src/services/gemini/types.ts, src/services/translation/types.ts, src/types/quota.ts
T004 [P]            src/services/translation/requestBudget.ts + index.ts
T005 [P]            src/utils/requestBudgetStorage.ts
```

---

## Implementation Strategy

### MVP First (User Stories 1 + 2)

1. `T001`–`T005`: Baseline + constants + additive types + `ChapterRequestBudget` + storage helper.
2. `T006`–`T010`: Multi-part/`thought: true` extraction, `maxOutputTokens`, typed `finishReason` routing, 0–1 key-rotation caps.
3. `T011`–`T013`: Per-chapter budget ceiling, blocked-content deduplication, graceful fallback + guaranteed `reviewQueue` entry.
4. **STOP and VALIDATE**: Confirm request burn drops drastically and no chapter can exceed `12` requests.

### Incremental Quality & Observability (User Stories 3 + 4)

5. `T014`–`T016`: Zero-request glossary Han patch + multi-depth batched surgical repair.
6. `T017`–`T020`: Daily request efficiency tracker + `RequestEfficiencyCard` in `QuotaPanel`.
7. `T021`–`T022`: Full `lint`/`test`/`build` verification and strict diff audit.

---

## Notes

- All 8 pre-implementation `/repo-engineering-review` refinements are embedded directly in `T003`, `T006`, `T007`, `T008`, `T009`, `T011`, `T012`, `T014`, `T015`, `T017`, `T018`, and `T019`:
  1. `CHAPTER_BUDGET_EXHAUSTED` excluded from `isNonSplittableInfrastructureError` and handled gracefully at branch/stage level (never discards clean siblings or crashes before save).
  2. `budgetSkippedStage` forces `hasPartialFallback = true` + explicit review reason when budget hits right before Phase 2/3.
  3. `onProviderAttempt` enriched with `internalRetryCause?: 'transient_service' | 'empty_unknown'` for exact `recoveryByCause` attribution.
  4. Model-aware `maxOutputTokens` (`16384` for thinking models, `4096` for Gemma, `8192` default, caller override respected).
  5. Whole-span contiguous Han run matching in `patchLeftoverGlossaryTerms` (prevents hybrid Han-Vietnamese corruption).
  6. `repairIndices.length === 1` un-anchored, `>= 2` batched anchored with sliced `matchingRawParas`, `surgicalAttempted: true`, and post-stitch `detectCrossBlockDuplicationInMergedText`.
  7. `try/catch` + live `window` `'storage'` listener + sanitized `chapterTitle` (no secrets/raw text) in `requestEfficiencyTracker.ts` & `useRequestEfficiency.ts`.
  8. Manual workspace flow (`useWorkspaceState.ts`) and OpenAI-compatible parity (`openaiClient.ts`) covered.
- Do NOT modify `src/types.ts`, `src/services/db.ts`, `package.json`, or `package-lock.json`; do NOT weaken or skip any existing tests.
