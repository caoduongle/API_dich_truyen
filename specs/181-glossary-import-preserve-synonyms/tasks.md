---

description: "Task list for Feature 181 - Khắc phục nhập từ điển làm mất thuật ngữ đồng nghĩa, thống kê gây hiểu lầm và hiển thị nút xác nhận"
---

# Tasks: Khắc phục nhập từ điển làm mất thuật ngữ đồng nghĩa, thống kê gây hiểu lầm và hiển thị nút xác nhận

**Input**: Design documents from `/specs/181-glossary-import-preserve-synonyms/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/glossary-import-contract.md, quickstart.md

**Tests**: Included per repository quality gates and feature testability plan (all automated tests MUST use self-contained inline fixtures, never external `d:\...` paths).

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story, incorporating all 6 refinements from the engineering review.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (`US1`, `US2`, `US3`)
- Every task includes exact repository-relative file paths

## Path Conventions

- Pure Client-Side SPA at repository root: `src/services/`, `src/hooks/`, `src/components/`, and colocated `__tests__/` directories.

---

## Phase 1: Setup (Baseline Verification)

**Purpose**: Establish green/known baseline before modifying glossary import logic and UI primitives.

- [X] T001 Verify baseline typecheck and existing glossary test suites via `npm run lint` and `npx vitest run src/services/__tests__/glossaryIO.test.ts src/hooks/__tests__/useGlossaryIO.test.ts src/components/__tests__/GlossaryManagerUI.test.tsx`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared canonical Chinese identity and safe sanitization helpers required across service, hooks, and tests.

**⚠️ CRITICAL**: No user story implementation can begin until this phase is complete.

- [X] T002 Export unified `toCanonicalChineseKey` and `sanitizeImportedGlossaryItems` helpers and add optional `fileDuplicateCount?: number` to `GlossaryImportPreview` in `src/services/glossaryIO.ts` (reusing `canonicalizeHan` from `src/lib/sinoNormalize.ts` and `buildSafeImportedItem` inside `src/services/glossaryIO.ts`; also unify whitespace stripping consistently across callers)

**Checkpoint**: Foundation ready — shared key normalization, sanitization parity, and backward-compatible preview metadata are available.

---

## Phase 3: User Story 1 - Bảo toàn đầy đủ thuật ngữ khác chữ Hán dù chung nghĩa tiếng Việt (Priority: P1) 🎯 MVP

**Goal**: Preserve 100% of distinct canonical Chinese glossary entries even when they share the same Vietnamese translation, partition `system_chinese` vs `file_duplicate` accurately, sanitize AI-extracted entries consistently, and persist `append` + `overwrite` atomically.

**Independent Test**: Import an inline fixture containing distinct Chinese pairs sharing Vietnamese translations (`地狱火霰弹枪`/`地狱火散弹枪`, `陈怡欣`/`陈欣怡`, `猫脸老太太`/`猫脸老太`, `燕回鸿`/`烟灰后果`), plus an existing-Chinese duplicate and an in-file duplicate, across `replace_all`, `append` + `skip`, and `append` + `overwrite`, confirming zero dropped distinct-Chinese entries and untouched `pendingGlossary`.

### Implementation for User Story 1

- [X] T003 [US1] Refactor `analyzeGlossaryImportConflicts` in `src/services/glossaryIO.ts` to deduplicate exclusively by `toCanonicalChineseKey` (removing `systemViMap` and `fileVi`), track `seenFileCh` across all valid rows so in-file repeats always classify as `file_duplicate`, and ensure `prepareFileDeduplicatedItems` and `mergeImportedGlossaryForProject` reuse the sanitized Chinese-only logic to preserve distinct Chinese terms sharing Vietnamese translations
- [X] T004 [P] [US1] Update `handleAddGlossaryItems` (using an $O(N)$ `Set<string>` of `toCanonicalChineseKey` from `src/services/glossaryIO.ts`) and `handleAddGlossaryItem` (`force === false` checking `toCanonicalChineseKey` instead of Vietnamese equality; preserving `force === true` exact check) in `src/hooks/useProjects.ts`
- [X] T005 [US1] Update `handleImportFile`, `retryImportWithAi`, and `confirmImport` in `src/hooks/useGlossaryState.ts` to sanitize AI-extracted items via `sanitizeImportedGlossaryItems` before conflict analysis, populate `fileDuplicateCount` on `GlossaryImportPreview`, perform a single atomic `onUpdateProject` merge for `append` + `overwrite` (updating existing entries including `isPinned` when provided AND appending deduplicated `cleanItems` together so newly added entries are never overwritten), and preserve `pendingGlossary` untouched on `replace_all`

### Tests for User Story 1

- [X] T006 [P] [US1] Update and expand unit tests in `src/services/__tests__/glossaryIO.test.ts` with self-contained inline fixtures covering the 4 distinct-Chinese same-Vietnamese pairs (`地狱火霰弹枪`/`地狱火散弹枪`, `陈怡欣`/`陈欣怡`, `猫脸老太太`/`猫脸老太`, `燕回鸿`/`烟灰后果`), exact `system_chinese` vs `file_duplicate` partitioning (including repeated in-file rows matching existing entries and internal whitespace variants), and `prepareFileDeduplicatedItems` / `mergeImportedGlossaryForProject` preservation
- [X] T007 [P] [US1] Update and expand hook tests in `src/hooks/__tests__/useGlossaryIO.test.ts` verifying atomic `append` + `overwrite` persistence (single `onUpdateProject` payload containing both updated existing entries including `isPinned` AND newly added distinct-Chinese entries sharing Vietnamese translation), `replace_all` preserving all 4 pairs and `pendingGlossary`, AI-extracted item sanitization parity, and accurate `fileDuplicateCount`
- [X] T008 [P] [US1] Create focused unit tests in `src/hooks/__tests__/useProjectsGlossary.test.ts` verifying `handleAddGlossaryItems` and `handleAddGlossaryItem` (`force=false` and `force=true`) preserve distinct Chinese terms with identical Vietnamese translations while deduplicating canonical Han and internal-whitespace equivalents

**Checkpoint**: User Story 1 (MVP) is independently functional and verified via service and hook unit tests.

---

## Phase 4: User Story 2 - Thống kê xem trước và thông báo minh bạch theo đúng chế độ nhập (Priority: P1)

**Goal**: Make import preview statistics, mode cards, and warning notices contextually accurate and 100% consistent across `replace_all` and `append`, explain any excluded/merged rows, disable confirm cleanly when 0 entries are actionable, and reset modal mode/strategy state whenever closed or reopened with a new preview.

**Independent Test**: Render `ImportGuidelinesModal` with mock previews representing 400 distinct Chinese entries (400 matching existing dictionary), internal duplicate + skipped rows, and 0 actionable entries; switch between `replace_all` and `append`, assert exact card labels/counts/explanations, disabled states, and clean state resets.

### Implementation for User Story 2

- [X] T009 [US2] Update `ImportGuidelinesModal` in `src/components/glossary-manager/ImportGuidelinesModal.tsx` to switch the 3 top summary cards dynamically by `importMode` (`replace_all`: `Tổng đọc được` / `Hợp lệ sẽ thay thế` / `Trùng nội bộ tệp`; `append`: `Tổng đọc được` / `Từ mới hợp lệ` / `Trùng chữ Hán`), apply fallback formulas (`fileDuplicateCount`, `allValidCount = allValidItems?.length ?? (cleanItems.length + systemChineseCount)`), explain clearly whenever `fileDuplicateCount > 0` or `skippedRows > 0` (including conflict heading wording `Xử lý {conflicts.length} mục trùng chữ Hán` and merge note for `overwrite`), compute `appendActionableCount` to disable `#btn-confirm-import-glossary` with a clear reason when 0 items are actionable, and reset `importMode` to `'append'` and `strategy` to `'review'` via `useEffect` whenever `!isImporting` or `importPreview` becomes `null` / changes file

### Tests for User Story 2

- [X] T010 [P] [US2] Expand UI tests in `src/components/__tests__/GlossaryManagerUI.test.tsx` verifying contextual metric switching between `replace_all` (`400 / 400 / 0`) and `append`, count parity across top summary cards / mode card / warning banner, `fileDuplicateCount` and `skippedRows` explanations, fallback calculation when `allValidItems` or `fileDuplicateCount` is omitted, disabled `#btn-confirm-import-glossary` with explanation on 0 actionable `append` + `skip` items, and `importMode`/`strategy` reset when closing or changing preview

**Checkpoint**: User Stories 1 and 2 work together cleanly with accurate, transparent counts and safe modal state resets.

---

## Phase 5: User Story 3 - Nút xác nhận nổi bật và độ tương phản dễ đọc trên cả giao diện Sáng và Tối (Priority: P2)

**Goal**: Make the `replace_all` primary confirm CTA unmistakably actionable and visually distinct from `Hủy` and disabled states, and ensure readable multi-theme contrast across `dark`, `light`, and `sepia` themes using existing design tokens.

**Independent Test**: Render `ImportGuidelinesModal` and verify `#btn-confirm-import-glossary` uses `bg-danger text-white font-bold` when enabled in `replace_all` mode, confirm zero hardcoded dark-only `amber-950`/`amber-800`/`text-amber-300`/`text-amber-200` classes remain in `ImportGuidelinesModal.tsx`, and confirm `Button` and `Badge` primitives use semantic CSS tokens across themes.

### Implementation for User Story 3

- [X] T011 [P] [US3] Update `VARIANT_STYLES.danger` to high-emphasis `'bg-danger text-white font-bold hover:bg-danger-darker active:bg-danger-darkest shadow-xs'` in `src/components/ui/Button.tsx`
- [X] T012 [P] [US3] Update `TONE_STYLES.warning` to theme-aware `'bg-warning/15 text-warning border-warning/40'` in `src/components/ui/Badge.tsx`
- [X] T013 [US3] Replace all hardcoded dark-only `amber-950/*`, `amber-800/*`, `text-amber-300`, and `text-amber-200*` classes in `src/components/glossary-manager/ImportGuidelinesModal.tsx` with semantic theme tokens from `src/index.css` (`bg-warning/10`, `border-warning/35`, `text-warning`, `bg-danger/10`, `border-danger/35`, `text-danger`, `text-text-main`, `text-text-muted`) and style the third metric card value as `text-warning` when `> 0` and `text-text-muted` when `=== 0`

### Tests for User Story 3

- [X] T014 [P] [US3] Expand UI tests in `src/components/__tests__/GlossaryManagerUI.test.tsx` verifying high-emphasis `bg-danger` and `text-white` classes on `#btn-confirm-import-glossary` in `replace_all` mode, absence of hardcoded dark-only amber classes in `ImportGuidelinesModal`, and regression assertion for `GlossaryBulkActionBar` danger button rendering

**Checkpoint**: All three user stories (US1, US2, US3) are independently complete with cohesive "Mực & Chu Sa" multi-theme styling.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Full repository quality gates, cross-component regression checks, and end-to-end verification.

- [X] T015 Run full quality gates (`npm run lint`, `npm test`, `npm run build`) and verify cross-component regressions for shared `Button variant="danger"` and `Badge tone="warning"` consumers (`src/components/glossary-manager/GlossaryBulkActionBar.tsx`, `src/components/auto-translator/ReviewQueueModal.tsx`, `src/components/auto-translator/ChapterDefectSummaryPanel.tsx`, `src/components/quota-panel/GroupQuotaCard.tsx`, `src/components/api-settings/KeyListSection.tsx`)
- [ ] T016 Validate end-to-end flows in Light, Dark, and Sepia themes per `specs/181-glossary-import-preserve-synonyms/quickstart.md` (confirming `400 / 400 / 0`, button visibility, contrast, pending queue preservation, and re-import edge cases) and review final `git diff`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: `T001` — starts immediately.
- **Foundational (Phase 2)**: `T002` — depends on `T001`; BLOCKS all user stories.
- **User Story 1 (Phase 3 - P1 🎯 MVP)**: `T003`–`T008` — depend on `T002`.
  - `T003` (`glossaryIO.ts`) and `T004` (`useProjects.ts`) can run in parallel after `T002`.
  - `T005` (`useGlossaryState.ts`) depends on `T003`.
  - `T006`, `T007`, `T008` (test files) can run in parallel once their respective production edits are in place (or written first in TDD order).
- **User Story 2 (Phase 4 - P1)**: `T009`–`T010` — depend on `T002` (integrates seamlessly with `fileDuplicateCount` from `T005`, with safe fallback when omitted).
- **User Story 3 (Phase 5 - P2)**: `T011`–`T014` — `T011` and `T012` have zero dependencies and can run in parallel with Phase 3/4; `T013` edits `ImportGuidelinesModal.tsx` so execute after `T009` to avoid same-file merge conflicts.
- **Polish (Phase 6)**: `T015`–`T016` — depend on completion of Phases 3–5.

### Parallel Opportunities

- After `T002`: run `T003` (`glossaryIO.ts`), `T004` (`useProjects.ts`), `T011` (`Button.tsx`), and `T012` (`Badge.tsx`) in parallel (all touch distinct files).
- For US1 verification: run `T006`, `T007`, and `T008` in parallel (3 separate test files).
- Keep `T009` and `T013` sequential because both edit `src/components/glossary-manager/ImportGuidelinesModal.tsx`; keep `T010` and `T014` sequential or combined cleanly because both edit `src/components/__tests__/GlossaryManagerUI.test.tsx`.

---

## Parallel Example: After Foundational `T002`

```text
# Batch 1 (distinct production files):
T003 [US1] src/services/glossaryIO.ts
T004 [US1] src/hooks/useProjects.ts
T011 [US3] src/components/ui/Button.tsx
T012 [US3] src/components/ui/Badge.tsx

# Batch 2 (distinct files, after T003):
T005 [US1] src/hooks/useGlossaryState.ts
T009 [US2] src/components/glossary-manager/ImportGuidelinesModal.tsx

# Batch 3 (tests + US3 modal styling):
T006 [US1] src/services/__tests__/glossaryIO.test.ts
T007 [US1] src/hooks/__tests__/useGlossaryIO.test.ts
T008 [US1] src/hooks/__tests__/useProjectsGlossary.test.ts
T013 [US3] src/components/glossary-manager/ImportGuidelinesModal.tsx

# Batch 4 (UI tests):
T010 [US2] & T014 [US3] src/components/__tests__/GlossaryManagerUI.test.tsx
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1 (`T001`) + Phase 2 (`T002`).
2. Complete Phase 3 (`T003`–`T008`).
3. **STOP and VALIDATE**: Confirm all 400 distinct Chinese entries (including the 4 same-Vietnamese pairs) survive `replace_all`, `append`, and atomic `append` + `overwrite` with zero silent drops.

### Incremental Delivery

1. `T001`–`T002` → Foundation ready.
2. `T003`–`T008` → US1 complete (data integrity fixed — MVP).
3. `T009`–`T010` → US2 complete (contextual stats, clear explanations, disabled guard, state reset).
4. `T011`–`T014` → US3 complete (high-emphasis `danger` button, multi-theme contrast).
5. `T015`–`T016` → Full quality gates, cross-component regression checks, browser theme validation, and diff review.

---

## Notes

- All 6 engineering review findings are embedded directly into `T002`, `T004`, `T005`, `T006`, `T007`, `T008`, `T009`, `T010`, and `T015` without expanding scope.
- Do not modify `src/types.ts` or IndexedDB schema; do not add any npm dependencies.
- All automated test fixtures must remain self-contained inline inside test files (no external filesystem paths).
- Check `git diff` after implementation to ensure zero unrelated modifications.
