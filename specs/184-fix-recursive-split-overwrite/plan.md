# Implementation Plan: Khắc phục lỗi ghi đè và lặp phân đoạn khi chia nhỏ đệ quy

**Branch**: `184-fix-recursive-split-overwrite` | **Date**: 2026-12-29 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/184-fix-recursive-split-overwrite/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

Khi chương truyện dài hoặc chương gặp sự cố phải chia nhỏ đệ quy nhiều tầng (ví dụ chia thành `A`, `B`, `C`, hoặc tách đệ quy `[[A, B], C]` / `[A, [B, C]]`) trong Giai đoạn 1 (`rawTranslation.ts`) hoặc Giai đoạn 2 (`polishTranslation.ts`), kết quả ghép cuối cùng có thể bị ghi đè/lặp nguyên khối (ví dụ `A, B, C` biến thành `C, B, C` làm mất toàn bộ phần `A`).

Khảo sát toàn bộ đường đi chia-ghép đệ quy (`src/lib/concurrency.ts`, `src/lib/text.ts`, `src/services/translation/bilingualSplit.ts`, `src/services/translation/paragraphAnchor.ts`, `src/services/translation/rawTranslation.ts`, `src/services/translation/polishTranslation.ts`, `src/services/translation/translationValidation.ts`, `src/hooks/useWorkspaceState.ts`) xác định 6 điểm hở kỹ thuật thực tế:
1. **Không có chốt kiểm tra trùng lặp/ghi đè chéo phân đoạn khi hợp nhất đệ quy** (ở cả mức toàn phân đoạn lẫn mức khối đoạn văn xuyên nhánh con như `[[C, B], C]`), khiến mọi trường hợp AI lặp lại khối khác hoặc ghi sai neo đoạn đều bị ghép thẳng thành `C, B, C`.
2. **Bỏ qua kết quả `verifySourceCoverage` & lỗi chia biên trong `splitLongParagraph`, `sliceRawSourceChunks` và `splitBilingualAdaptively`**: cả 3 lời gọi `verifySourceCoverage` đều bỏ quên giá trị trả về; `sliceRawSourceChunks` truyền nhầm toàn bộ đoạn gốc chưa tách cho nhánh 0 khi `splitLongParagraph` chia 1 đoạn đơn; `SurgicalRawRecoveryError` làm rò `params.rawSourceText` toàn chương khi `matchingRawPara` là `undefined`; `splitBilingualAdaptively` có thể sinh chunk rỗng khi `rawParas.length < sourceParas.length`.
3. **Thiếu cắt trùng lặp ngữ cảnh nối tiếp sau hợp nhất song song ở GĐ1**: nhánh pre-split truyền `previousSourceTail` cho chunk `i > 0` mà không có `previousTranslationTail`, nên `stripDuplicatedContinuityOverlap` trong `callRawDirectCore` thành no-op và không cắt được đoạn bị dịch lặp từ cuối chunk `i - 1`.
4. **Không kiểm tra `duplicateIndices` và lặp nội dung giữa các neo `<<Pk>>`** trong `parseAnchoredParagraphs` → `callRawDirectCore` / `callPolishDirectCore`, đồng thời `polishTranslation.ts` bỏ qua `validateStrictStructureParity` trên các nhánh đệ quy (`isRetry: true`).
5. **`mapWithConcurrencyLimit` chưa snapshot mảng đầu vào & chưa xác thực đầy đủ slot hoàn thành** (dễ bị ảnh hưởng nếu mảng bị đột biến ngoài).
6. **Thiếu chốt hủy & chống ghi đè kết quả trễ khi đổi chương trên bàn dịch đơn chương (`useWorkspaceState.ts`)**: `handleTranslateRaw` và `handlePolishTranslation` không có `AbortController` / request sequence guard nên nhánh đệ quy kết thúc trễ của chương cũ có thể ghi đè lên chương mới mở.

Hướng thiết kế:
- Tạo module thuần TypeScript [chunkMergeIntegrity.ts](../../src/services/translation/chunkMergeIntegrity.ts) (0 API call, 0 side-effect) cung cấp: `assertSourceSplitCoverage`, `detectCrossChunkOverwrite`, `detectCrossBlockDuplicationInMergedText` (dùng CJK character-bigram similarity cho nguyên tác Trung và word-bigram similarity cho bản dịch Việt, tránh báo lỗi giả với lời thoại ngắn tự nhiên).
- Vá dứt điểm các lỗi chia/ánh xạ trong `src/lib/concurrency.ts`, `src/lib/text.ts`, `src/services/translation/bilingualSplit.ts`, `src/services/translation/rawTranslation.ts`, `src/services/translation/polishTranslation.ts`.
- Tích hợp chốt kiểm tra & tự phục hồi cục bộ tại mọi điểm hợp nhất đệ quy của GĐ1 và GĐ2, bổ sung lỗi `CHUNK_OVERWRITE_DETECTED` vào `classifyTranslationOutcome` và kiểm tra tất định vào `runDeterministicTranslationChecks` (`translationValidation.ts`).
- Bổ sung `AbortController` + monotonic sequence guard cho `handleTranslateRaw` và `handlePolishTranslation` trong `src/hooks/useWorkspaceState.ts`.

## Technical Context

**Language/Version**: TypeScript `~5.8.2`, React 19, Vite 6.4.6  
**Primary Dependencies**: Không thêm dependency mới (chỉ tái sử dụng `calculateTextSimilarity`, `verifySourceCoverage`, `splitParagraphsPreservingOrder`, `createLinkedAbortScope`, `mapWithConcurrencyLimit`)  
**Storage**: IndexedDB phía client (không thay đổi schema hay bản ghi lưu trữ)  
**Testing**: Vitest `^4.1.12` + jsdom `29.1.1` (`npm test` → `vitest run`)  
**Target Platform**: Pure Client-Side SPA (trình duyệt web)  
**Project Type**: Web application (SPA frontend)  
**Performance Goals**: Chi phí kiểm tra toàn vẹn hợp nhất là $O(P^2)$ trên số đoạn một chương (thường 20–120 đoạn → < 2ms, không đáng kể so với gọi mạng AI), chỉ chạy khi chia tách/hợp nhất hoặc hậu kiểm  
**Constraints**: Không sửa `src/types.ts`, `src/services/db.ts`, không sửa `src/components/`, không thay đổi nhãn UI tiếng Việt, giữ nguyên tương thích ngược toàn bộ public signatures của `translateRawDirect`, `polishTranslationDirect`, `splitBilingualAdaptively`, `mapWithConcurrencyLimit`  
**Scale/Scope**: 1 module helper mới (`src/services/translation/chunkMergeIntegrity.ts`), 7 module sửa trong `src/lib/`, `src/services/translation/`, `src/hooks/`, cùng bộ unit/integration tests tương ứng  

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Kiểm tra theo `.specify/memory/constitution.md` (v2.0.0):

- **I. Strict Quality Gates & Verification (NON-NEGOTIABLE)**: PASS — Mọi thay đổi đều đi kèm unit/integration test cho `A B C` hoàn thành ngược thứ tự, cây đệ quy lệch tầng, `C B C` overwrite detection & recovery, false-positive guard, và stale-chapter cancellation; chạy đầy đủ `npm run lint`, `npm test`, `npm run build`.
- **II. Dependency Minimization & Existing Library Reuse**: PASS — `0` gói NPM mới; tái sử dụng `calculateTextSimilarity`, `verifySourceCoverage`, `splitParagraphsPreservingOrder` và `createLinkedAbortScope`.
- **III. Strict Concern Separation & MVC Domain Boundary Preservation**: PASS — Logic chia-ghép & kiểm tra toàn vẹn nằm hoàn toàn ở Model/Service/Lib (`src/lib/`, `src/services/translation/`); Controller (`src/hooks/useWorkspaceState.ts`) chỉ giữ điều phối vòng đời `AbortController`/sequence guard; View (`src/components/`) không chạm tới.
- **IV. Immutable Core Schemas & Storage Stability**: PASS — Không chỉnh sửa `src/types.ts`, `src/services/db.ts` hay IndexedDB schema; không thay đổi text tiếng Việt trên giao diện.
- **V. Atomic Commits & Documentation Synchronization**: PASS — Thay đổi khu trú trong đúng luồng chia đệ quy/hợp nhất và đi kèm tài liệu đồng bộ trong `specs/184-fix-recursive-split-overwrite/`.

**Re-check sau Phase 1 design**: PASS — Không có vi phạm Constitution hay vòng phụ thuộc tròn nào.

## Project Structure

### Documentation (this feature)

```text
specs/184-fix-recursive-split-overwrite/
├── plan.md                              # Kế hoạch triển khai (/speckit-plan)
├── research.md                          # Khảo sát root cause & quyết định thiết kế (Phase 0)
├── data-model.md                        # Thực thể & bất biến chia-ghép đệ quy (Phase 1)
├── contracts/
│   └── chunk-merge-integrity.md         # Hợp đồng kiểm tra toàn vẹn & phục hồi hợp nhất (Phase 1)
├── quickstart.md                        # Kịch bản kiểm chứng end-to-end & chất lượng (Phase 1)
└── tasks.md                             # Danh sách tác vụ triển khai (/speckit-tasks - chưa tạo ở bước này)
```

### Source Code (repository root)

```text
src/
├── lib/
│   ├── concurrency.ts                   # Snapshot đầu vào & kiểm chứng đủ slot ghi 1-1
│   ├── text.ts                          # Cứng hóa splitLongParagraph (N phần, bảo vệ [...])
│   └── __tests__/
│       └── monotonicSplit.test.ts       # Mở rộng test chia 3+ phần, đảo ngược thứ tự & coverage
├── services/
│   └── translation/
│       ├── chunkMergeIntegrity.ts       # [NEW] Kiểm tra coverage, overwrite chéo & lặp khối xuyên nhánh
│       ├── bilingualSplit.ts            # Cố định cận đơn điệu không sinh chunk rỗng
│       ├── rawTranslation.ts            # Sửa sliceRawSourceChunks/surgical leak + merge integrity & recovery
│       ├── polishTranslation.ts         # Enforce coverage + merge integrity & slot-level recovery/fallback
│       ├── translationValidation.ts     # Hỗ trợ CHUNK_OVERWRITE_DETECTED & deterministic overwrite check
│       └── __tests__/
│           ├── chunkMergeIntegrity.test.ts          # [NEW] Unit tests phát hiện C-B-C, xuyên nhánh, 0 false-positive
│           ├── bilingualSplit.test.ts               # Mở rộng test cân bằng không chunk rỗng khi lệch số đoạn
│           ├── splitPacingAndCancellation.test.ts   # Mở rộng test A-B-C đảo thứ tự, đệ quy lệch tầng, phục hồi C-B-C
│           └── translationValidation.test.ts        # Mở rộng test classify CHUNK_OVERWRITE_DETECTED & deterministic check
└── hooks/
    ├── useWorkspaceState.ts             # AbortController + request sequence guard chống ghi đè trễ khi đổi chương
    └── __tests__/
        └── useWorkspaceStaleGuard.test.ts           # [NEW] Test hủy/đổi chương không bị nhánh trễ ghi đè
```

**Structure Decision**: Bám sát kiến trúc MVC client-side hiện có. Tất cả thuật toán kiểm tra trùng lặp/ghi đè phân đoạn thuần túy được tập trung vào một module dùng chung duy nhất (`src/services/translation/chunkMergeIntegrity.ts`) để GĐ1 (`rawTranslation.ts`), GĐ2 (`polishTranslation.ts`) và tầng kiểm duyệt (`translationValidation.ts`) chia sẻ cùng một nguồn sự thật.

## Complexity Tracking

Không có vi phạm Constitution nào cần giải trình.
