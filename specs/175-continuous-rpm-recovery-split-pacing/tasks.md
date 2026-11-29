---

description: "Task list for Tự động Chờ Hồi phục RPM Liên tục & Điều tiết Phân đoạn Cứu nguy"
---

# Tasks: Tự động Chờ Hồi phục RPM Liên tục & Điều tiết Phân đoạn Cứu nguy

**Input**: Design documents from `/specs/175-continuous-rpm-recovery-split-pacing/`  
**Prerequisites**: [plan.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/175-continuous-rpm-recovery-split-pacing/plan.md), [spec.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/175-continuous-rpm-recovery-split-pacing/spec.md), [research.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/175-continuous-rpm-recovery-split-pacing/research.md), [data-model.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/175-continuous-rpm-recovery-split-pacing/data-model.md), [rpm-recovery-and-split-pacing-contracts.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/175-continuous-rpm-recovery-split-pacing/contracts/rpm-recovery-and-split-pacing-contracts.md)

**Tests**: Unit and integration tests are included per user story so every recovery budget, concurrency bound, cancellation path, and log-coalescing invariant is independently verified without regressing Feature 172/173 guarantees.

**Organization**: Tasks are grouped by user story (`US1`–`US4`) and embed all 5 pre-implementation engineering safeguards (pre-split + rescue-split parity, inline `.catch` abort in `Promise.allSettled`, backup/message gating on `RATE_LIMIT_RPM` vs `QUOTA_EXHAUSTED_RPD`, `acquireRpmWakeupSlot` duration accounting in `accumulatedWaitMs`, and `useGlossaryScan` regression checks).

## Format: `[ID] [P?] [Story?] Description with file path`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (`US1`, `US2`, `US3`, `US4`) — omitted in Setup, Foundational, and Polish phases

---

## Phase 1: Setup (Constants & Shared Request Options)

**Purpose**: Define runtime budgets and option extensions without changing `src/types.ts` or IndexedDB (`src/services/db.ts`).

- [X] T001 [P] Update `RATE_LIMIT_RECOVERY_CONFIG` in `src/config/constants.ts` (`MAX_COOLDOWN_WAITS_PER_CHAPTER = 12`, `MAX_TOTAL_RPM_WAIT_MS_PER_CALL = 300_000`, `WAKEUP_STAGGER_MS = 250`, `DEFAULT_RESCUE_SPLIT_CONCURRENCY = 1`, keeping `MAX_AUTO_WAIT_COOLDOWN_MS = 120_000`)
- [X] T002 [P] Add optional `maxTotalRpmWaitMs?: number` to `DirectGeminiRequestOptions` in `src/services/gemini/types.ts`

---

## Phase 2: Foundational (Staggered Wakeup Gate)

**Purpose**: Shared wakeup serialization primitive preventing thundering-herd collisions after RPM cooldown recovery.

**⚠️ CRITICAL**: Complete Phase 1 and Phase 2 before implementing user story integrations.

- [X] T003 Implement `acquireRpmWakeupSlot(signal?, staggerMs?)` (FIFO staggered wakeup queue honoring `AbortSignal` in `< 1s` and returning actual stagger wait ms) and `resetRpmWakeupGateForTests()` in `src/services/gemini/geminiKeyScheduler.ts`

**Checkpoint**: Runtime budgets and staggered wakeup gate are ready for both Gemini and OpenAI clients.

---

## Phase 3: User Story 1 - Tự động chờ hồi phục giới hạn tốc độ theo phút (RPM) mà không cắt ngang tiến trình dịch hàng loạt (Priority: P1) 🎯 MVP

**Goal**: Keep batch translation moving smoothly across repeated short-term `429 RPM` pauses up to safe per-call budgets (`12` waits / `300s`) while still failing fast on true daily exhaustion (`QUOTA_EXHAUSTED_RPD`) or permanent key errors.

**Independent Test**: Simulate 4 consecutive transient `429 RATE_LIMIT_RPM` errors (`2s–5s` recovery) inside a single translation call and verify continuous auto-recovery without stopping, while `QUOTA_EXHAUSTED_RPD` (`12h`) stops immediately without waiting.

### Implementation & Verification for User Story 1

- [X] T004 [US1] Update `executeLogicalGeminiCallWithRecovery` in `src/services/gemini/geminiClient.ts` to support continuous transient `RATE_LIMIT_RPM` recovery up to `maxCooldownWaits` (default `12`, preserving explicit `options.maxCooldownWaits`) and cumulative `maxTotalRpmWaitMs` (default `300_000`), awaiting `waitWithAbort` + `acquireRpmWakeupSlot` and reporting total wait duration (including wakeup stagger) via `onWaitStatus` while failing fast on `QUOTA_EXHAUSTED_RPD` / `AUTH_FAILURE`
- [X] T005 [P] [US1] Mirror cumulative `maxTotalRpmWaitMs` and `acquireRpmWakeupSlot` pacing in `callOpenAICompatible` in `src/services/openai/openaiClient.ts`
- [X] T006 [P] [US1] Add unit tests covering 4+ consecutive transient RPM recoveries without abort, `maxTotalRpmWaitMs` ceiling enforcement, explicit `maxCooldownWaits` backward compatibility, and immediate fail-fast on `QUOTA_EXHAUSTED_RPD` in `src/services/gemini/__tests__/rpmContinuousRecovery.test.ts`

**Checkpoint**: User Story 1 delivers continuous transient RPM recovery independently as the MVP.

---

## Phase 4: User Story 2 - Ngăn bão yêu cầu (Thundering Herd) khi chia nhỏ chương cứu nguy đa cấp (Priority: P1)

**Goal**: Prevent `2 -> 4 -> 8` request explosion during pre-splits and multi-level adaptive rescue splits so recovering API keys are consumed sequentially and calmly.

**Independent Test**: Trigger depth-1 through depth-3 adaptive splits in raw translation and polish under simulated contention, confirming default concurrency stays bounded (`<= 1` active rescue call across deeper splits) while top-level explicit `concurrencyLimit: 2` tests continue passing.

### Implementation & Verification for User Story 2

- [X] T007 [US2] Update both pre-split and recursive rescue-split `mapWithConcurrencyLimit` calls in `src/services/translation/rawTranslation.ts` to default `concurrencyLimit` to `RATE_LIMIT_RECOVERY_CONFIG.DEFAULT_RESCUE_SPLIT_CONCURRENCY` (`1`) and force `concurrencyLimit: 1` inside deeper recursive calls (`retryDepth >= 1` and pre-split children) so rescue splits never fan out `2 -> 4 -> 8`, while preserving explicit top-level `params.concurrencyLimit`
- [X] T008 [P] [US2] Update recursive rescue-split `mapWithConcurrencyLimit` calls in `src/services/translation/polishTranslation.ts` to default `concurrencyLimit` to `RATE_LIMIT_RECOVERY_CONFIG.DEFAULT_RESCUE_SPLIT_CONCURRENCY` (`1`) and force `concurrencyLimit: 1` for deeper recursive calls (`depth >= 1`)

**Checkpoint**: User Story 2 eliminates intra-chapter thundering herds across all raw and polish split depths.

---

## Phase 5: User Story 3 - Dừng sạch toàn bộ nhánh phân đoạn con khi chương thất bại hoặc người dùng bấm dừng (Priority: P1)

**Goal**: Cancel all sibling chunk retries, waits, and Sino-Vietnamese fallbacks immediately (`< 1s`) whenever a chapter encounters a fatal quota/auth error or the user stops/pauses translation.

**Independent Test**: Run multi-chunk translation (or parallel chapter batch) and abort via branch fatal error or user `AbortController.abort()`; confirm sibling branches halt in `< 1s` and zero post-stop fallback/wait logs emit.

### Implementation & Verification for User Story 3

- [X] T009 [US3] Wire a linked child `AbortController` (`chapterAbortController`) with proper `finally` listener cleanup across both pre-split and rescue-split branches in `src/services/translation/rawTranslation.ts` and `src/services/translation/polishTranslation.ts`, immediately aborting all sibling chunks when any branch throws a non-splittable fatal error (`ALL_KEYS_EXHAUSTED`, `QUOTA_EXHAUSTED_RPD`, `AUTH_FAILURE`, `AbortError`) and blocking orphaned `fallbackSinoVietnameseLine` / terminal fallbacks once aborted
- [X] T010 [US3] Update parallel batch execution (`Promise.allSettled` in `src/hooks/useTranslationProcess.ts`) to attach an inline `.catch` per chapter promise that immediately aborts all sibling `batchControllers` the moment any chapter throws `ALL_KEYS_EXHAUSTED` or a non-skip fatal error
- [X] T011 [P] [US3] Add unit/integration tests verifying staggered `acquireRpmWakeupSlot` wakeup, bounded rescue split concurrency (`<= 1` across depth 1–3), `< 1s` sibling cancellation on `AbortSignal` / `ALL_KEYS_EXHAUSTED`, and zero orphaned fallback logs in `src/services/translation/__tests__/splitPacingAndCancellation.test.ts`

**Checkpoint**: User Story 3 guarantees zero orphaned background calls or post-backup log pollution.

---

## Phase 6: User Story 4 - Nhật ký trạng thái chờ gọn gàng & phân biệt rõ tạm nghỉ RPM với cạn hạn mức ngày (Priority: P2)

**Goal**: Deduplicate noisy identical wait logs within a 3-second window and ensure prolonged RPM throttling stops clearly without falsely claiming daily quota exhaustion or triggering redundant `.json` backups.

**Independent Test**: Emit duplicate wait statuses within 3s and simulate both prolonged `RATE_LIMIT_RPM` budget exhaustion and true `QUOTA_EXHAUSTED_RPD`; confirm wait logs coalesce cleanly and only `QUOTA_EXHAUSTED_RPD` / legacy uncategorized stops trigger the daily quota banner + `.json` backup.

### Implementation & Verification for User Story 4

- [X] T012 [US4] Preserve `category: err?.category` on rethrown GĐ1/GĐ2 errors and add a 3-second per-chapter wait-log coalescer in `createWaitLogger` in `src/services/chapterTranslationService.ts`; update `src/hooks/useTranslationProcess.ts` so prolonged transient `RATE_LIMIT_RPM` halts emit a clear RPM pause message without false `"CẠN KIỆT HẠN MỨC QUOTA"` or redundant `.json` backup triggers, while preserving `"CẠN KIỆT HẠN MỨC QUOTA"` + `triggerExportDownload()` for `QUOTA_EXHAUSTED_RPD` and legacy errors lacking `category`
- [X] T013 [P] [US4] Add tests for 3s wait-log coalescing and `RATE_LIMIT_RPM` vs `QUOTA_EXHAUSTED_RPD` halt/backup differentiation in `src/hooks/__tests__/useTranslationProcess.test.ts` and verify `src/hooks/__tests__/useGlossaryScan.test.ts` regression safety

**Checkpoint**: User Story 4 ensures clean, accurate diagnostics aligned with the root quota category.

---

## Phase 7: Polish & Cross-Cutting Verification

**Purpose**: End-to-end validation across typecheck, full Vitest suite, production Vite build, and schema immutability.

- [X] T014 Run `npm run lint`, `npm test`, and `npm run build`; verify `src/types.ts` and `src/services/db.ts` remain untouched; validate all scenarios against `specs/175-continuous-rpm-recovery-split-pacing/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: `T001` (`src/config/constants.ts`) || `T002` (`src/services/gemini/types.ts`) can run in parallel.
- **Foundational (Phase 2)**: `T003` (`src/services/gemini/geminiKeyScheduler.ts`) depends on `T001`.
- **User Story 1 (Phase 3 — P1 MVP)**: Depends on `T001`–`T003` (`T004`, `T005`, `T006` touch separate files and can run in parallel).
- **User Story 2 (Phase 4 — P1)**: Depends on `T001` (`T007` and `T008` run in parallel).
- **User Story 3 (Phase 5 — P1)**: `T009` builds on `rawTranslation.ts` (`T007`) and `polishTranslation.ts` (`T008`); `T010` updates `useTranslationProcess.ts`; `T011` verifies `rawTranslation`/`polishTranslation`/`geminiKeyScheduler`.
- **User Story 4 (Phase 6 — P2)**: `T012` updates `chapterTranslationService.ts` and `useTranslationProcess.ts` (after `T010`); `T013` adds hook & scan regression checks.
- **Polish (Phase 7)**: Depends on `T001`–`T013` completion (`T014`).

### Parallel Opportunities

- **Phase 1**: `T001` || `T002`.
- **Phase 3**: `T004` (`geminiClient.ts`) || `T005` (`openaiClient.ts`) || `T006` (`rpmContinuousRecovery.test.ts`).
- **Phase 4**: `T007` (`rawTranslation.ts`) || `T008` (`polishTranslation.ts`).

---

## Parallel Example: User Story 1 & User Story 2

```bash
# Parallel Phase 3 (US1) after T003 completes:
Task T004: "Continuous RPM recovery in src/services/gemini/geminiClient.ts"
Task T005: "Cumulative maxTotalRpmWaitMs + wakeup gate in src/services/openai/openaiClient.ts"
Task T006: "Unit tests in src/services/gemini/__tests__/rpmContinuousRecovery.test.ts"

# Parallel Phase 4 (US2):
Task T007: "Pre-split & rescue-split serialization in src/services/translation/rawTranslation.ts"
Task T008: "Rescue-split serialization in src/services/translation/polishTranslation.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete **Phase 1: Setup** (`T001`–`T002`).
2. Complete **Phase 2: Foundational** (`T003`).
3. Complete **Phase 3: User Story 1** (`T004`–`T006`).
4. **STOP and VALIDATE**: Confirm repeated short `429 RPM` pauses recover continuously without aborting while `QUOTA_EXHAUSTED_RPD` fails fast.

### Incremental Delivery

1. Deliver **Phase 1 + Phase 2 + US1 (`T001`–`T006`)** → Continuous RPM recovery MVP.
2. Add **US2 (`T007`–`T008`)** → Pre-split & rescue-split serialization preventing thundering herds.
3. Add **US3 (`T009`–`T011`)** → Linked sibling cancellation across chapters & split trees.
4. Add **US4 (`T012`–`T013`)** → Wait-log coalescing & accurate RPM vs RPD halt/backup separation.
5. Complete **Phase 7 (`T014`)** → Full `npm run lint`, `npm test`, `npm run build`, schema diff, and quickstart validation.
