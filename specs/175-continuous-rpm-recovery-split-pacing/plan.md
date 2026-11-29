# Implementation Plan: Tự động Chờ Hồi phục RPM Liên tục & Điều tiết Phân đoạn Cứu nguy

**Branch**: `175-continuous-rpm-recovery-split-pacing` | **Date**: 2026-11-29 | **Spec**: [spec.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/175-continuous-rpm-recovery-split-pacing/spec.md)  
**Input**: Feature specification from `/specs/175-continuous-rpm-recovery-split-pacing/spec.md`

## Summary

Feature `175-continuous-rpm-recovery-split-pacing` khắc phục triệt để tình trạng tiến trình dịch tự động bị cắt ngang liên tục mỗi khi chạm giới hạn tốc độ theo phút (`429 RPM` còn vài giây chờ hồi phục) hoặc khi chia nhỏ phân đoạn cứu nguy gây bão yêu cầu đồng thời:
1. **Chờ hồi phục RPM liên tục theo ngân sách thời gian an toàn**: Nâng ngưỡng `MAX_COOLDOWN_WAITS_PER_CHAPTER` mặc định từ `2` lên `12` kèm trần tổng thời gian chờ RPM `MAX_TOTAL_RPM_WAIT_MS_PER_CALL = 300_000` (vẫn bảo toàn `options.maxCooldownWaits` nếu caller truyền tường minh), phân tách rành mạch `RATE_LIMIT_RPM` với `QUOTA_EXHAUSTED_RPD` ở cả `geminiClient.ts` và `openaiClient.ts`.
2. **Tuần tự hóa phân đoạn cứu nguy & giãn nhịp đánh thức (`thundering herd`)**: Chuyển mặc định `concurrencyLimit` khi chia nhỏ ở `rawTranslation.ts` / `polishTranslation.ts` về tuần tự (`1`), khóa tuần tự các tầng đệ quy con để không bung `2 -> 4 -> 8`, đồng thời thêm bộ cấp lượt đánh thức lệch nhịp `acquireRpmWakeupSlot` (`250ms`) trong `geminiKeyScheduler.ts`.
3. **Hủy sạch toàn bộ nhánh anh em & gộp log chờ gọn gàng**: Tạo phạm vi `AbortController` dùng chung cấp chương ở `rawTranslation.ts` / `polishTranslation.ts` và hủy toàn bộ `batchControllers` ngay khi dừng tại `useTranslationProcess.ts`; bảo toàn `error.category`, thêm bộ gộp log chờ `3s` trong `chapterTranslationService.ts`, và phân biệt rõ thông điệp nghẽn RPM kéo dài với cạn hạn mức ngày.

## Technical Context

**Language/Version**: TypeScript ~5.8.2 (`strict` mode) + React 19.0.1 + Vite 6.4.6  
**Primary Dependencies**: `@google/genai`, native Browser `fetch`, Vitest helpers (zero new npm dependencies)  
**Storage**: Pure in-memory runtime scheduling & abort signals; `src/types.ts` và IndexedDB (`src/services/db.ts`, `DB_VERSION = 5`) không thay đổi  
**Testing**: Vitest 4.1.12 (`vitest run`) với fake timers / mocked fetch & `AbortController`  
**Target Platform**: Pure Client-Side Web SPA  
**Project Type**: Pure Client-Side Web Application (React + TypeScript SPA)  
**Performance Goals**: `< 1s` abort latency khi hủy giữa cooldown RPM; `0` đợt thundering herd 4–8 luồng cứu nguy cùng tỉnh dậy; giảm `>= 75%` dòng log chờ RPM trùng lặp trong cửa sổ 3 giây  
**Constraints**: Bảo toàn 100% cơ chế dừng + `.json` backup khi hết RPD thực thụ (`QUOTA_EXHAUSTED_RPD`), tương thích ngược với caller truyền tường minh `maxCooldownWaits`, tuân thủ chặt ranh giới MVC (`Services/Config -> Hooks`)  
**Scale/Scope**: Hàng đợi dịch tự động 70+ chương, chia đoạn cứu nguy tối đa 3–4 tầng, cả pipeline Gemini mặc định lẫn OpenAI-compatible

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Pre-Design | Post-Design | Verification Notes |
|-----------|------------|-------------|-------------------|
| **I. Strict Quality Gates & Verification** | PASS | PASS | Chạy đủ `npm run lint`, `npm test`, `npm run build` sạch lỗi; giữ nguyên toàn bộ assertions ở test Feature 172 & Feature 173. |
| **II. Dependency Minimization & Existing Library Reuse** | PASS | PASS | Không thêm thư viện ngoài; tái sử dụng `waitWithAbort`, `localQuotaTracker`, `AbortController`, `isNonSplittableInfrastructureError`. |
| **III. Strict Concern Separation & MVC** | PASS | PASS | Hằng số ở `src/config/constants.ts`; scheduler/client/translation rescue/log coalescing ở `src/services/`; batch abort & log phân loại ở `src/hooks/useTranslationProcess.ts`; không import ngược UI. |
| **IV. Immutable Core Schemas & Storage Stability** | PASS | PASS | `src/types.ts` và `src/services/db.ts` không thay đổi. |
| **V. Atomic Commits & Documentation Synchronization** | PASS | PASS | Đặc tả & thiết kế đồng bộ 1:1 trong `specs/175-continuous-rpm-recovery-split-pacing/`, phạm vi bó gọn đúng RPM recovery & rescue split pacing. |

## Project Structure

### Documentation (this feature)

```text
specs/175-continuous-rpm-recovery-split-pacing/
├── spec.md                                              # Feature specification
├── checklists/
│   └── requirements.md                                  # Spec quality checklist (16/16 pass)
├── plan.md                                              # This implementation plan
├── research.md                                          # Phase 0 design decisions (D1–D5)
├── data-model.md                                        # Phase 1 entities & state transitions
├── quickstart.md                                        # Phase 1 end-to-end validation guide
└── contracts/
    └── rpm-recovery-and-split-pacing-contracts.md       # Interface & invariant contracts
```

### Source Code (repository root)

```text
src/
├── config/
│   └── constants.ts                                     # Nâng MAX_COOLDOWN_WAITS_PER_CHAPTER = 12, thêm MAX_TOTAL_RPM_WAIT_MS_PER_CALL, WAKEUP_STAGGER_MS, DEFAULT_RESCUE_SPLIT_CONCURRENCY
├── services/
│   ├── gemini/
│   │   ├── types.ts                                     # Thêm maxTotalRpmWaitMs?: number trên DirectGeminiRequestOptions
│   │   ├── geminiKeyScheduler.ts                        # Thêm acquireRpmWakeupSlot(signal?, staggerMs?) + resetRpmWakeupGateForTests()
│   │   └── geminiClient.ts                              # Vòng chờ RPM liên tục theo ngân sách thời gian + staggered wakeup
│   ├── openai/
│   │   └── openaiClient.ts                              # Áp dụng chung maxTotalRpmWaitMs + acquireRpmWakeupSlot cho key pool từ xa
│   ├── translation/
│   │   ├── rawTranslation.ts                            # Linked chapterAbortController hủy nhánh anh em + tuần tự hóa mặc định (1) qua các tầng chia
│   │   └── polishTranslation.ts                         # Linked chapterAbortController hủy nhánh anh em + tuần tự hóa mặc định (1) qua các tầng chia
│   └── chapterTranslationService.ts                     # Wait-log coalescer 3s + bảo toàn error.category khi rethrow lỗi GĐ1/GĐ2
└── hooks/
    └── useTranslationProcess.ts                         # Abort ngay batchControllers khi dừng lô + phân biệt log nghẽn RPM kéo dài vs cạn RPD thật
```

**Structure Decision**: Bám sát kiến trúc Client-Side SPA hiện hữu (`src/config/` -> `src/services/` -> `src/hooks/`), không đụng tới UI components hay schema IndexedDB.

## Complexity Tracking

> No Constitution violations; no complexity exceptions required.
