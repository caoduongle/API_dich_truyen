# Implementation Plan: Giảm lãng phí request và nâng chất lượng dịch khi gặp phản hồi rỗng, sót chữ Hán

**Branch**: `185-request-efficient-recovery` | **Date**: 2027-01-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from [specs/185-request-efficient-recovery/spec.md](./spec.md)

## Summary

Giải quyết triệt để tình trạng chỉ dịch được 100–200 chương/ngày trên 8 khóa × 500 RPD do chuỗi **phản hồi rỗng / sót chữ Hán → xoay 8 khóa → chia đệ quy nhiều tầng → cứu nguy**. Thiết kế gồm 5 lớp khép kín, không thêm dependency và không đổi schema IndexedDB:

1. **Đọc phản hồi đa phần & phân loại đúng `finishReason` / `blockReason`** (`geminiClient.ts`): ghép mọi phần text không phải `thought`; tách `SAFETY`/`PROHIBITED_CONTENT`/`RECITATION`/`MAX_TOKENS`/`EMPTY_RESPONSE`; cắt hệ số nhân xoay 8 khóa (0 lượt xoay cho block/truncation, tối đa 1 lượt xoay cho empty `STOP`).
2. **Ngăn cắt cụt chủ động từ lượt đầu** (`geminiRequestBuilder.ts`, `rawTranslation.ts`, `polishTranslation.ts`): đặt tường minh `generationConfig.maxOutputTokens` và hạ ngưỡng tiền phân đoạn cho các model `flash-lite`.
3. **Ngân sách request theo chương & chặn gửi lặp nội dung bị chặn** (`requestBudget.ts`, `requestBudgetStorage.ts`, `chapterTranslationService.ts`): trần mặc định `12` request/chương (chỉnh được `4..40`), chỉ trừ khi thực sự gửi HTTP (thời gian chờ RPM không trừ), chặn `CONTENT_BLOCKED` split sâu quá tầng 1 và dừng `RECITATION_BLOCKED` ngay.
4. **Vá từ điển 0 request & sửa phẫu thuật theo lô ở mọi độ sâu** (`glossaryMatch.ts`, `rawTranslation.ts`): tự thay chữ Hán trùng từ điển trước khi kiểm định; gộp 1..4 đoạn lỗi vào đúng 1 request neo `<<Pk>>` ngay cả khi `retryDepth > 0`.
5. **Thống kê hiệu quả request theo ngày trong `QuotaPanel`** (`requestEfficiencyTracker.ts`, `useRequestEfficiency.ts`, `RequestEfficiencyCard.tsx`): theo dõi số chương, tổng request, trung bình/chương, phân loại request phục hồi theo nguyên nhân và top 10 chương tốn request nhất, truy cập trong 2 thao tác.

Chi tiết nghiên cứu, mô hình dữ liệu và hợp đồng module xem tại: [research.md](./research.md), [data-model.md](./data-model.md), [contracts/request-efficient-recovery.md](./contracts/request-efficient-recovery.md), [quickstart.md](./quickstart.md).

## Technical Context

**Language/Version**: TypeScript 5.8, React 19 (Pure Client-Side SPA)

**Primary Dependencies**: Vite 6, Tailwind CSS v4, `lucide-react`, `motion`, `clsx`, `tailwind-merge` (0 dependency mới)

**Storage**: IndexedDB (giữ nguyên schema) + `localStorage` cho cấu hình ngân sách (`chapter_request_budget_v1`) và thống kê theo ngày PST (`gemini_daily_request_efficiency_v1`)

**Testing**: Vitest 4 (`vitest run`), TypeScript (`tsc --noEmit`), Vite production build (`tsc && vite build`)

**Target Platform**: Trình duyệt web (SPA chạy hoàn toàn phía client)

**Project Type**: Single web SPA repository

**Performance Goals**: Tăng thông lượng thực tế trên hạn mức 8 × 500 RPD từ 100–200 lên ≥ 300 chương/ngày; chương bình thường ≤ 4 request; không chương nào vượt trần ngân sách mặc định 12 request

**Constraints**: Không sửa `src/types.ts` và schema IndexedDB; không làm yếu test cũ; tuân thủ ranh giới MVC và design system "Mực & Chu Sa"; thời gian chờ RPM/503 không được trừ ngân sách

**Scale/Scope**: ~8 file sản xuất hiện có chỉnh sửa nhỏ/tập trung, 5 module mới gọn nhẹ, và bộ test đơn vị/tích hợp tương ứng

## Constitution Check

*GATE: Evaluated both Pre-Research and Post-Design.*

| Principle | Pre-Research | Post-Design | Notes |
| --- | --- | --- | --- |
| I. Strict Quality Gates (`lint`, `test`, `build`) | PASS | PASS | Kịch bản kiểm chứng đầy đủ trong [quickstart.md](./quickstart.md); không skip/mute test cũ |
| II. Dependency Minimization & Reuse | PASS | PASS | 0 npm package mới; tái dùng `stripModelThinkingBlocks`, `getDayInLosAngeles`, `parseAnchoredParagraphs`, `Seal`/`Badge`/`Button`/`EmptyState`/`Skeleton` |
| III. MVC Domain Boundary Preservation | PASS | PASS | Logic nằm ở `src/services/` & `src/lib/`; hook mỏng `src/hooks/useRequestEfficiency.ts`; view ở `src/components/quota-panel/RequestEfficiencyCard.tsx` |
| IV. Immutable Core Schemas & Storage Stability | PASS | PASS | Không sửa `src/types.ts` hay IndexedDB; lưu config & stats ở `localStorage` |
| V. Atomic Commits & Doc Synchronization | PASS | PASS | Phạm vi khép kín trong Feature 185; giữ nguyên nhãn tiếng Việt hiện có trừ phần bổ sung mới |

## Project Structure

### Documentation (this feature)

```text
specs/185-request-efficient-recovery/
├── spec.md                                 # Feature specification (16/16 checklist PASS)
├── checklists/
│   └── requirements.md                     # Read-only specification checklist
├── plan.md                                 # This file (/speckit-plan output)
├── research.md                             # Phase 0 verified root causes & decisions
├── data-model.md                           # Phase 1 entities & state transitions
├── quickstart.md                           # Phase 1 runnable validation guide
└── contracts/
    └── request-efficient-recovery.md       # Phase 1 module & UI contracts
```

### Source Code (repository root)

```text
src/
├── config/
│   └── constants.ts                        # [MODIFY] Hằng số ngưỡng Flash Lite, retry empty, budget defaults
├── lib/
│   └── glossaryMatch.ts                    # [MODIFY] Thêm patchLeftoverGlossaryTerms (0 request)
├── utils/
│   └── requestBudgetStorage.ts             # [NEW] Đọc/ghi maxRequestsPerChapter (4..40) ở localStorage
├── types/
│   └── quota.ts                            # [MODIFY] Kiểu additive cho DailyRequestEfficiencySnapshot
├── services/
│   ├── gemini/
│   │   ├── types.ts                        # [MODIFY] Additive codes/categories & budget callbacks
│   │   ├── geminiRequestBuilder.ts         # [MODIFY] Thiết lập maxOutputTokens tường minh
│   │   └── geminiClient.ts                 # [MODIFY] extractCandidateText, classifyEmptyCandidate, giới hạn xoay khóa, check budget
│   ├── openai/
│   │   └── openaiClient.ts                 # [MODIFY] Hook tương tự canAttemptProviderCall / onProviderAttempt
│   ├── requestEfficiencyTracker.ts         # [NEW] Ghi nhận & lưu thống kê hiệu quả theo ngày PST
│   ├── chapterTranslationService.ts        # [MODIFY] Tạo ChapterRequestBudget, ghi nhận usage, xử lý reviewEntry khi chạm trần
│   └── translation/
│       ├── types.ts                        # [MODIFY] Optional budget & budgetExhausted fields
│       ├── requestBudget.ts                # [NEW] ChapterRequestBudget + content-rejection hash deduplication
│       ├── translationValidation.ts        # [MODIFY] Thêm failureCause vào ClassifiedTranslationOutcome
│       ├── rawTranslation.ts               # [MODIFY] Pre-split Flash Lite, glossary patch, batched multi-depth surgical recovery, content-block cap = 1
│       └── polishTranslation.ts            # [MODIFY] Pre-split Flash Lite, budget guard, content-block cap = 1
├── hooks/
│   └── useRequestEfficiency.ts             # [NEW] Controller hook đọc/reset stats & cập nhật ngân sách
└── components/
    ├── QuotaPanel.tsx                      # [MODIFY] Mount RequestEfficiencyCard
    └── quota-panel/
        └── RequestEfficiencyCard.tsx       # [NEW] Thẻ thống kê hiệu quả & chỉnh ngân sách (Loading/Empty/Error)
```

**Structure Decision**: Bám sát kiến trúc SPA client-side hiện tại (View → Hook → Service/Lib), mở rộng trực tiếp các tầng `gemini/`, `translation/`, `quota-panel/` mà không tạo tầng kiến trúc song song.

## Complexity Tracking

Không có vi phạm Constitution nào cần ngoại lệ.
