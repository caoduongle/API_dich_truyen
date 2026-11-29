# Quickstart & Validation Guide: Feature 175 Continuous RPM Recovery & Split Pacing

**Feature**: `175-continuous-rpm-recovery-split-pacing`  
**Artifacts**: [spec.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/175-continuous-rpm-recovery-split-pacing/spec.md) | [data-model.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/175-continuous-rpm-recovery-split-pacing/data-model.md) | [rpm-recovery-and-split-pacing-contracts.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/175-continuous-rpm-recovery-split-pacing/contracts/rpm-recovery-and-split-pacing-contracts.md)

---

## 1. Prerequisites

- Baseline validation commands:
  - Typecheck: `npm run lint` (`tsc --noEmit`)
  - Test suite: `npm test` (`vitest run`)
  - Production build: `npm run build` (`tsc && vite build`)

---

## 2. End-to-End Validation Scenarios

### Scenario 1 — Continuous Recovery Across Multiple Transient RPM Pauses (`US1`, `FR-001`, `FR-002`, `SC-001`)
1. Mock `429 RATE_LIMIT_RPM` with short `retryDelay` (e.g., `2s`–`5s`) occurring **4 consecutive times** inside a single complex chapter translation.
2. Execute `callGemini` / `executeSingleChapterTranslation` without forcing an artificially low `maxCooldownWaits`.
3. Verify the system automatically waits and recovers cleanly across all 4 pauses without throwing `ALL_KEYS_EXHAUSTED`, without stopping the translation queue, and without triggering `.json` backup.

### Scenario 2 — True Daily Quota Exhaustion Still Halts & Exports Backup (`US1`, `FR-003`, `SC-004`)
1. Mock `429 QUOTA_EXHAUSTED_RPD` (e.g. daily free-tier quota exceeded with `12h` retry delay) on all keys.
2. Confirm `callGemini` fails fast with `category: 'QUOTA_EXHAUSTED_RPD'` (0 multi-hour sleeps) and `useTranslationProcess` stops immediately, logs the quota exhausted banner, and calls `triggerExportDownload()`.

### Scenario 3 — Serialization & Staggered Wakeup Under Multi-Level Rescue Splits (`US2`, `FR-004`, `FR-005`, `SC-002`)
1. Trigger a depth-3 adaptive split in `translateRawDirect` and `polishTranslationDirect` using mocked timers / deferred responses.
2. Verify peak concurrent in-flight AI calls inside the chapter rescue flow stays bounded (`<= 1` sequential rescue call by default, never expanding to `4–8` simultaneous calls) and concurrent `acquireRpmWakeupSlot` callers wake up staggered by at least `WAKEUP_STAGGER_MS`.

### Scenario 4 — Sibling Branch Cancellation & Coalesced Wait Logs (`US3`, `US4`, `FR-006`–`FR-009`, `SC-003`, `SC-004`)
1. Run a multi-branch chapter flow and trigger either `AbortController.abort()` or a non-splittable `ALL_KEYS_EXHAUSTED` / `QUOTA_EXHAUSTED_RPD` error in branch 1.
2. Confirm sibling branches cancel within `< 1s`, zero orphaned `fallbackSinoVietnameseLine` / wait logs appear after cancellation, and repeated wait statuses within 3s collapse cleanly.
3. Confirm when a chapter hits `maxTotalRpmWaitMs` (`RATE_LIMIT_RPM`), the queue stop message accurately attributes it to prolonged RPM throttling rather than daily quota exhaustion.

---

## 3. Quality Gate Execution

```bash
npm run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm test; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build
```
