# Implementation Plan: Đảm bảo tiêu đề chương tiếng Việt khi dịch và xuất TXT

**Branch**: `179-chapter-title-preservation-export` | **Date**: 2026-12-16 | **Spec**: [spec.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/179-chapter-title-preservation-export/spec.md)

**Input**: Feature specification from `/specs/179-chapter-title-preservation-export/spec.md`

## Summary

Giải quyết triệt để hai vấn đề thực tế ở luồng dịch và xuất truyện: (1) tiêu đề chương bị thiếu sau khi dịch/chuốt văn do quá trình tách file `.txt` lưu tiêu đề vào siêu dữ liệu riêng khỏi `sourceText` hoặc do nhận diện tiêu đề chưa phủ hết các dạng Markdown/nhãn đặc biệt, và (2) khi xuất tệp `.txt` (hoặc đăng qua bộ định dạng Web dùng chung) cho chương thiếu tiêu đề tiếng Việt, bộ chuẩn hóa tiêu đề làm lọt nguyên phụ đề chữ Hán từ `chapter.title` ra tệp thành phẩm.

Hướng tiếp cận kỹ thuật:
- Hợp nhất toàn bộ logic tiêu đề về một **module lá (leaf module)** thuần duy nhất (`src/lib/chapterTitle.ts`, tuyệt đối không import ngược từ `src/lib/text.ts` để tránh vòng phụ thuộc tròn) gồm tách/nhận diện tiêu đề (kể cả bọc Markdown, nhãn đặc biệt có guard chống nhận nhầm văn xuôi), chuyển đổi chữ số Hán phức tạp (toàn giác NFKC, phồn thể, ghép vị trí, chặn tràn), chuẩn bị đầu vào dịch luôn mang tiêu đề nguồn (`ensureSourceTextIncludesChapterTitle` với làm sạch prompt), và phân giải tiêu đề xuất bản 0% chữ Hán (`resolveExportChapterTitle` + `buildFallbackVietnameseTitle`).
- Đồng bộ `chapter.sourceText`, `processedSourceText` và bộ lọc từ điển khi dịch tự động lẫn dịch/chuốt thủ công (`chapterTranslationService.ts`, `useWorkspaceState.ts`), đồng thời xác định rõ xuất EPUB nằm ngoài phạm vi Feature 179.
- Bổ sung kiểm tra tính toàn vẹn tiêu đề tất định (`checkChapterTitleIntegrity`, khử trùng lặp `raw_leak` đoạn 0) và **Pha sửa riêng tiêu đề** chạy sau các pha sửa thân bài trong `targetedRepair.ts` để tự động bổ sung/dịch lại duy nhất dòng tiêu đề mà giữ nguyên 100% nội dung thân chương.
- Cập nhật `exportFormatter.ts`, `useExportFiles.ts` (kèm test hành vi đầy đủ) và `zuminovelPublishService.ts` để chặn tuyệt đối chữ Hán ở tiêu đề xuất bản và cảnh báo rõ cho người dùng mỗi khi phát sinh tiêu đề dự phòng.

## Technical Context

**Language/Version**: TypeScript ~5.8, React 19, ECMAScript modules
**Primary Dependencies**: Vite 6.4, Tailwind CSS v4, JSZip, `@google/genai`, Lucide icons (0 thư viện npm mới)
**Storage**: IndexedDB phía client qua `src/services/db.ts` (không thay đổi schema hay cấu trúc `src/types.ts`)
**Testing**: Vitest v4 (`vitest run`), TypeScript compiler check (`tsc --noEmit`), production bundle check (`tsc && vite build`)
**Target Platform**: Trình duyệt web hiện đại (Pure Client-Side SPA, hoạt động ngoại tuyến với IndexedDB và xuất `.txt` tại client)
**Project Type**: Pure Client-Side Single-Page Application (MVC tách lớp rõ: View / Controller Hooks / Model Services & Lib)
**Performance Goals**: Chuẩn hóa/phân giải tiêu đề khi xuất `.txt` thuần đồng bộ (< 1ms/chương), không chặn UI hay gọi mạng khi xuất tệp; sửa lỗi tiêu đề riêng biệt giảm >= 90% token so với dịch lại cả chương
**Constraints**: Không thêm dependency mới; không thay đổi `src/types.ts` hoặc IndexedDB schema; đảm bảo 0% chữ Hán trong dòng tiêu đề tệp `.txt` xuất bản; không ghi đè đoạn thân bài khi thiếu tiêu đề
**Scale/Scope**: Hỗ trợ dự án hàng trăm đến hàng nghìn chương; phạm vi gói gọn trong tầng xử lý tiêu đề, dịch thuật, rà soát/sửa cục bộ, xuất `.txt` (Web/Audio) và luồng đăng truyện dùng chung định dạng Web (xuất EPUB nằm ngoài phạm vi Feature 179)

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Pre-Design | Post-Design | Notes |
|---|---|---|---|
| **I. Strict Quality Gates & Verification** | PASS | PASS | Bắt buộc chạy tuần tự `npm run lint`, `npm test`, `npm run build` và bổ sung test hồi quy đầy đủ cho mọi module sửa đổi; có kế hoạch xử lý minh bạch 2 assertion cũ trong `exportFormatter.test.ts` vốn đang kiểm tra hành vi lọt Hán/ép nhãn lỗi cũ. |
| **II. Dependency Minimization & Existing Library Reuse** | PASS | PASS | Không thêm bất kỳ dependency nào; tái sử dụng `src/services/translation/`, `src/utils/exportFormatter.ts`, `src/lib/text.ts`, JSZip và hàng chờ rà soát của Feature 178. |
| **III. Strict Concern Separation & MVC Domain Boundary Preservation** | PASS | PASS | Logic tiêu đề & xuất bản nằm hoàn toàn trong `src/lib/`, `src/utils/` và `src/services/`; `src/hooks/` (`useExportFiles`, `useWorkspaceState`, `useChapterReviewQueue`) chỉ điều phối state & thông báo; service không import hook hay component. |
| **IV. Immutable Core Schemas & Storage Stability** | PASS | PASS | Giữ nguyên 100% `src/types.ts` và schema IndexedDB trong `src/services/db.ts`. Chỉ mở rộng tham số tùy chọn và report phụ trợ ở tầng service/formatter mà không sửa dữ liệu lưu trữ. |
| **V. Atomic Commits & Documentation Synchronization** | PASS | PASS | Tạo đủ `research.md`, `data-model.md`, `contracts/chapter-title-contracts.md`, `quickstart.md` trước khi triển khai; phạm vi code chỉ chạm đúng các file liên quan tiêu đề, dịch, sửa cục bộ và xuất TXT. |

## Project Structure

### Documentation (this feature)

```text
specs/179-chapter-title-preservation-export/
├── spec.md                                 # Feature specification (/speckit-specify output)
├── checklists/
│   └── requirements.md                     # Spec quality checklist (16/16 passed)
├── plan.md                                 # This file (/speckit-plan output)
├── research.md                             # Phase 0 decisions & root-cause verification
├── data-model.md                           # Phase 1 domain DTOs, states & invariants
├── quickstart.md                           # Phase 1 test & verification scenarios
└── contracts/
    └── chapter-title-contracts.md          # Phase 1 function/module contracts
```

### Source Code (repository root)

```text
src/
├── lib/
│   ├── chapterTitle.ts                     # [NEW] Single Source of Truth xử lý tiêu đề chương & số Hán
│   ├── text.ts                             # [MODIFY] Re-export logic tiêu đề từ chapterTitle.ts, xóa trùng lặp
│   └── __tests__/
│       └── chapterTitle.test.ts            # [NEW] Unit tests parse số Hán, tách, bảo toàn & dự phòng 0-Hán
├── utils/
│   ├── textCleaner.ts                      # [MODIFY] Re-export separateChapterTitleAndBody từ chapterTitle.ts
│   ├── exportFormatter.ts                  # [MODIFY] Áp dụng resolveExportChapterTitle, thêm buildExportFileContentWithReport
│   └── __tests__/
│       └── exportFormatter.test.ts         # [MODIFY] Bổ sung test 0-Hán, tiêu đề bọc Markdown, nhãn đặc biệt, dòng thường
├── services/
│   ├── chapterTranslationService.ts        # [MODIFY] Truyền effectiveSourceText có tiêu đề & truyền chapter.title vào QA/classifier
│   ├── zuminovelPublishService.ts          # [MODIFY] Truyền sourceText vào formatChapterForWeb để kế thừa chống lọt Hán
│   ├── __tests__/
│   │   └── zuminovelPublishService.test.ts # [MODIFY/ADD] Xác nhận title xuất bản không bao giờ sót Hán
│   └── translation/
│       ├── structureParity.ts              # [MODIFY] Đồng bộ EXTENDED_TITLE_LINE_RE với chapterTitle.ts
│       ├── translationValidation.ts        # [MODIFY] Thêm checkChapterTitleIntegrity & chapterTitle? param
│       ├── defectClassifier.ts             # [MODIFY] Phân loại thiếu/sót Hán ở tiêu đề vào lỗi cục bộ 'local'
│       ├── targetedRepair.ts               # [MODIFY] Bảo vệ không đè thân bài + Pha sửa riêng tiêu đề
│       ├── autoReviewRepair.ts             # [MODIFY] Truyền chapter.title xuyên suốt các vòng rà soát
│       └── __tests__/
│           ├── translationValidation.test.ts # [MODIFY] Test phát hiện thiếu tiêu đề / tiêu đề sót Hán
│           ├── defectClassifier.test.ts      # [MODIFY] Test phân loại lỗi tiêu đề là 'local'
│           ├── targetedRepair.test.ts        # [MODIFY] Test sửa riêng tiêu đề giữ nguyên 100% thân
│           └── autoReviewRepair.test.ts      # [MODIFY] Test tự động rà soát bổ sung tiêu đề thiếu
└── hooks/
    ├── useExportFiles.ts                   # [MODIFY] Dùng buildExportFileContentWithReport & cảnh báo log/toast khi fallback
    ├── useWorkspaceState.ts                # [MODIFY] Chuẩn hóa nguồn dịch tay có tiêu đề + truyền chapter.title khi sửa/lưu
    ├── useChapterReviewQueue.ts            # [MODIFY] Truyền chapter.title vào classifyChapterDefect
    └── __tests__/
        └── useExportFiles.test.ts          # [MODIFY] Test cảnh báo khi xuất TXT dùng tiêu đề dự phòng
```

**Structure Decision**: Giữ nguyên kiến trúc Single-project Pure Client-Side SPA hiện hành theo đúng ranh giới MVC trong Constitution. Module `src/lib/chapterTitle.ts` đóng vai trò thư viện thuần dùng chung cho cả tầng dịch thuật (`src/services/translation/`), tầng định dạng xuất bản (`src/utils/exportFormatter.ts`), và tầng điều phối (`src/hooks/`). Không sửa UI modal hay thêm trường DB mới.

## Architecture & Key Data Flows

Chi tiết đầy đủ về kiểu dữ liệu và hợp đồng hàm được ghi tại [data-model.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/179-chapter-title-preservation-export/data-model.md) và [contracts/chapter-title-contracts.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/179-chapter-title-preservation-export/contracts/chapter-title-contracts.md).

1. **Luồng chuẩn bị & bảo toàn tiêu đề khi dịch (`US1`)**:
   - Đầu vào dịch (`executeSingleChapterTranslation` và dịch tay trong `useWorkspaceState`) gọi `ensureSourceTextIncludesChapterTitle(sourceText, chapter.title)` để đảm bảo dòng tiêu đề tiếng Trung được dịch cùng ngữ cảnh chương mà không sửa dữ liệu `chapter.sourceText` lưu trong IndexedDB.
   - Qua GĐ1 -> GĐ2 -> sửa cục bộ, `separateChapterTitleAndBody` và `ensureChapterTitlePreserved` (dùng chung từ `src/lib/chapterTitle.ts`) bảo đảm tiêu đề (kể cả tiêu đề bọc Markdown hoặc tiêu đề đặc biệt) luôn đứng riêng ở dòng đầu và không bị lặp hoặc dính câu.
2. **Luồng xuất TXT & Đăng truyện dùng chung (`US2`)**:
   - `formatChapterForWeb` gọi `resolveExportChapterTitle` theo ưu tiên: tiêu đề tiếng Việt sạch ở đầu bản dịch -> tiêu đề tiếng Việt sạch ở `chapter.title` -> `buildFallbackVietnameseTitle` (quy đổi chữ số Hán phức tạp và nhãn đặc biệt, bảo đảm 0% chữ Hán).
   - `buildExportFileContentWithReport` trả cả chuỗi `.txt` và danh sách `fallbackChapters` để `useExportFiles` phát cảnh báo log + toast rõ ràng.
3. **Luồng phát hiện & sửa riêng tiêu đề (`US3`)**:
   - `checkChapterTitleIntegrity` phát hiện `missing_title` / `han_in_title` mang tiền tố `[Tiêu đề chương]`.
   - `defectClassifier` xếp chúng vào nhóm `local`; `targetedRepair` chặn không đưa `missing_title` vào sửa đoạn văn tại chỗ và chạy **Pha sửa riêng tiêu đề** (tất định 0 token nếu đã có tiêu đề Việt sạch, hoặc gọi AI dịch duy nhất dòng tiêu đề nếu chỉ có nguồn Hán) trước khi trả bản dịch giữ nguyên 100% các đoạn thân.

## Complexity Tracking

Không có vi phạm Constitution nào cần ngoại lệ.
