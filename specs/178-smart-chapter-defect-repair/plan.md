# Implementation Plan: Phân loại Lỗi Chương Thông minh, Sửa Cục bộ Theo Đoạn & Danh sách Cần Rà Soát Bền vững

**Branch**: `178-smart-chapter-defect-repair` | **Date**: 2026-12-16 | **Spec**: [spec.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/178-smart-chapter-defect-repair/spec.md)

**Input**: Feature specification from `/specs/178-smart-chapter-defect-repair/spec.md`

## Summary

Giải quyết triệt để tình trạng mọi chương còn tồn đọng QA (ví dụ `1 thiếu đoạn`, `2 sót chữ Hán`) bị gộp chung vào hộp `"PHÁT HIỆN N CHƯƠNG LỖI"` và bị ép dịch lại toàn chương, cũng như việc thiếu danh sách theo dõi bền vững và thiếu tự động hóa rà soát nhiều lượt:
1. **Phân loại 2 mức (`defectClassifier.ts`)**: Tách rạch ròi **Lỗi nghiêm trọng (`severe`)** (rỗng, `< 10%` đoạn, lỗi thực thi, hoặc `>= 50%` đoạn lỗi/phiên âm dự phòng) với **Lỗi cục bộ (`local`)** (thiếu đoạn, thừa đoạn, sót chữ Hán `< 50%`, lỗi QA đoạn). Chỉ `severe` mới vào `translationQueueState.failedIds` để dịch lại toàn chương.
2. **Sửa cục bộ chuẩn xác (`targetedRepair.ts`)**: Bổ sung khôi phục `omission` dựa trên căn gióng cấu trúc đoạn (hoạt động cả khi không có trích đoạn từ AI QA hoặc khi tắt AI QA), loại bỏ `addition` an toàn, bảo toàn từng ký tự các đoạn sạch theo char offset và rollback riêng từng đoạn nếu kiểm tra an toàn thất bại.
3. **Danh sách "Cần rà soát" bền vững (`StoryProject.reviewQueue?`)**: Lưu trữ bổ sung (additive, không đổi `DB_VERSION`) danh sách chương cần rà soát kèm loại lỗi, vị trí đoạn, `contentFingerprint` bảo vệ sửa tay và tái tạo tự động cho dự án cũ (`hydrateLegacyReviewQueue`).
4. **Tự động rà soát & sửa giới hạn vòng (`autoReviewRepair.ts`, `useChapterReviewQueue.ts`)**: Chạy tối đa 2 vòng/chương (dừng sớm khi sạch hoặc không tiến triển → gắn nhãn `cần người xem`), mặc định tự chạy cuối lô (`enable_auto_review_after_batch = true`), tuân thủ xoay vòng key/cooldown/hủy và đồng bộ UI 2 nhóm + nhảy tới đúng đoạn lỗi trong `BilingualEditor`.

## Technical Context

**Language/Version**: TypeScript `~5.8.2`, React `19.0.1`  
**Primary Dependencies**: Vite `6.4.6`, Tailwind CSS `4.1.14`, `@google/genai ^2.4.0`, `lucide-react ^0.546.0`, `clsx ^2.1.1`, `tailwind-merge ^3.6.0`, `motion ^12.23.24` (không thêm dependency mới)  
**Storage**: IndexedDB phía client (`src/services/db.ts`, giữ nguyên `DB_VERSION`), `localStorage` cho tùy chọn người dùng (`useAIConfig.ts`), đồng bộ tùy chọn qua Google Drive Bundle (`driveBundleSync.ts`)  
**Testing**: Vitest `4.1.12` + `jsdom 29.1.1` (`npm test` → `vitest run`, `npm run lint` → `tsc --noEmit`, `npm run build` → `tsc && vite build`)  
**Target Platform**: Trình duyệt web hiện đại (Desktop & Mobile responsive)  
**Project Type**: Pure Client-Side Single Page Application (SPA) theo kiến trúc MVC  
**Performance Goals**: Giảm `>= 90%` số lượt gọi API cho các chương lỗi cục bộ so với dịch lại toàn chương; phân loại & kiểm tra `contentFingerprint` đồng bộ `< 5ms`/chương; bảo toàn 100% các đoạn không lỗi  
**Constraints**: Không thay đổi `DB_VERSION` hay xóa dữ liệu IndexedDB hiện hữu; tuân thủ xoay vòng khóa API, điều tiết RPM/cooldown và hỗ trợ `AbortSignal`; tuân thủ tuyệt đối Design System "Mực & Chu Sa" (`bg-ink`, `bg-parchment`, `bg-polish`, `amber-*`, không emoji nền tảng)  
**Scale/Scope**: Hỗ trợ dự án hàng trăm chương (`100+` chương), hàng đợi nhiều vòng giới hạn tối đa `2` vòng/chương, hoạt động đồng bộ cả khi AI QA bật hoặc tắt

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Nguyên tắc | Đánh giá Pre-Design | Đánh giá Post-Design (Phase 1) | Trạng thái |
|---|---|---|---|
| **I. Strict Quality Gates & Verification** | Giữ nguyên toàn bộ `npm run lint`, `npm test`, `npm run build` và CI parity; nhận diện trước test `Feature 171 (US5)` cần cập nhật theo hành vi mới chứ không skip/mute. | Đã quy định rõ bộ test đơn vị/tích hợp trong `quickstart.md` và cập nhật đúng assertion cho phân tách `severe` vs `local`. | **PASS** |
| **II. Dependency Minimization & Existing Library Reuse** | Tái sử dụng `targetedRepair`, `structureParity`, `translationValidation`, `localQuotaTracker`, `Modal`, `Button`, `Badge`, `EmptyState`, `Skeleton`, `cn()`. | Không thêm bất kỳ gói NPM nào mới. | **PASS** |
| **III. Strict Concern Separation & MVC Domain Boundary** | Tách rõ Model (`src/services/translation/`), Controller (`src/hooks/`), View (`src/components/`). Service không import hook/component; hook không import component. | Hợp đồng trong `contracts/chapter-defect-repair-contracts.md` khóa chặt hướng phụ thuộc 1 chiều giữa 3 tầng. | **PASS** |
| **IV. Immutable Core Schemas & Storage Stability** | Yêu cầu mở rộng lưu danh sách rà soát bền vững qua các phiên; giữ nguyên `DB_VERSION` và `db.ts` store schema, chỉ thêm trường optional tương thích ngược. | Thiết kế `StoryProject.reviewQueue?: ChapterReviewEntry[]` hoàn toàn additive kèm `hydrateLegacyReviewQueue` cho dữ liệu cũ; ghi nhận ở mục Complexity Tracking. | **PASS (Justified)** |
| **V. Atomic Commits & Documentation Synchronization** | Thực hiện thay đổi tập trung theo từng lớp tính năng 178, không sửa ngoài phạm vi. | Cấu trúc file thay đổi và tài liệu thiết kế đồng bộ 1:1 trong `specs/178-smart-chapter-defect-repair/`. | **PASS** |

## Project Structure

### Documentation (this feature)

```text
specs/178-smart-chapter-defect-repair/
├── plan.md                                          # Tài liệu kế hoạch kỹ thuật (/speckit-plan)
├── research.md                                      # Kết quả nghiên cứu & quyết định kiến trúc (Phase 0)
├── data-model.md                                    # Mô hình dữ liệu & sơ đồ trạng thái (Phase 1)
├── quickstart.md                                    # Hướng dẫn xác minh & kịch bản E2E (Phase 1)
├── checklists/
│   └── requirements.md                              # Checklist thẩm định đặc tả
└── contracts/
    └── chapter-defect-repair-contracts.md           # Hợp đồng giao tiếp Model-Controller-View (Phase 1)
```

### Source Code (repository root)

```text
src/
├── App.tsx                                          # [Sửa] Tạo HighlightIntent theo snippet/paragraphIndex & truyền config autoReview
├── types.ts                                         # [Sửa] Thêm ChapterReviewEntry, DefectTypeCount, StoryProject.reviewQueue?
├── types/
│   ├── audit.ts                                     # [Sửa] Cho phép HighlightIntent.snippet? & thêm paragraphIndex?
│   └── googleDriveSync.ts                           # [Sửa] Thêm reviewQueue? vào BundleProjectData
├── context/
│   └── AIConfigContext.tsx                          # [Sửa] Truyền autoReviewAfterBatch & autoReviewMaxRounds xuống UI/TabContent
├── services/
│   ├── directTranslationEngine.ts                   # [Sửa] Đảm bảo re-export qua translation/index.ts
│   ├── chapterTranslationService.ts                 # [Sửa] Fallback deterministic QA khi tắt AI QA + gắn defectSeverity & reviewEntry
│   ├── google-drive/
│   │   └── driveBundleSync.ts                       # [Sửa] Đóng gói & hợp nhất an toàn reviewQueue trong Bundle
│   └── translation/
│       ├── index.ts                                 # [Sửa] Export defectClassifier, paragraphAlignment & autoReviewRepair
│       ├── types.ts                                 # [Sửa] Export các interface kết quả phân loại & tự động rà soát
│       ├── translationValidation.ts                 # [Sửa] Thống nhất predicate hasHanLeakInParagraph
│       ├── defectClassifier.ts                      # [Mới] Phân loại severe/local/clean, fingerprint, sanitize & hydrate legacy
│       ├── paragraphAlignment.ts                    # [Mới] Căn gióng đoạn thuần túy định vị omission, merge tách đôi & addition an toàn
│       ├── targetedRepair.ts                        # [Sửa] Khôi phục omission theo căn gióng, merge/xóa addition an toàn, char offset
│       ├── autoReviewRepair.ts                      # [Mới] Vòng lặp tự động rà soát & sửa giới hạn (maxRounds=2, dừng sớm)
│       └── __tests__/
│           ├── defectClassifier.test.ts             # [Mới] Unit test ngưỡng <10% / >=50%, sanitize & hydrate legacy
│           ├── paragraphAlignment.test.ts           # [Mới] Unit test căn gióng, phân biệt tách đôi vs đoạn thừa thật
│           ├── targetedRepair.test.ts               # [Mới/Cập nhật] Test omission căn gióng, addition, byte-for-byte & rollback
│           └── autoReviewRepair.test.ts             # [Mới] Test vòng giới hạn, dừng sớm, no-progress, fingerprint guard
├── hooks/
│   ├── useAIConfig.ts                               # [Sửa] Thêm autoReviewAfterBatch (mặc định true) & autoReviewMaxRounds (2)
│   ├── useChapterReviewQueue.ts                     # [Mới] Quản lý reviewQueue, auto-review tuần tự, shared activeQueuePhaseRef
│   ├── useTranslationProcess.ts                     # [Sửa] Định tuyến severe -> failedIds, local -> reviewQueue, auto-trigger cuối lô
│   ├── useAutoTranslationQueue.ts                   # [Sửa] Dùng chung activeQueuePhaseRef & nối useChapterReviewQueue
│   ├── useWorkspaceState.ts                         # [Sửa] Đồng bộ lại reviewQueue khi lưu/sửa tay ở Bàn Dịch
│   ├── useProjects.ts                               # [Sửa] Async hydrate 1 lần, sanitize & dọn reviewQueue khi xóa/reset chương
│   └── __tests__/
│       ├── useChapterReviewQueue.test.ts            # [Mới] Test hook rà soát, abort, quota exhaustion, chống chạy chồng chéo
│       └── useTranslationProcess.test.ts            # [Sửa] Cập nhật Feature 171 (US5) + test phân tách severe vs local
└── components/
    ├── ApiSettings.tsx                              # [Sửa] Truyền props cấu hình autoReview xuống TranslationQualitySection
    ├── AutoTranslator.tsx                           # [Sửa] Thay hộp lỗi cũ bằng ChapterDefectSummaryPanel + ReviewQueueModal
    ├── ProjectList.tsx                              # [Sửa] Bảo toàn & sanitize reviewQueue khi import JSON backup
    ├── api-settings/
    │   └── TranslationQualitySection.tsx            # [Sửa] Thêm toggle tự động rà soát & sửa cuối lô dịch
    ├── auto-translator/
    │   ├── ChapterDefectSummaryPanel.tsx            # [Mới] Hộp tổng kết lỗi tách 2 nhóm hành động rõ ràng
    │   └── ReviewQueueModal.tsx                     # [Mới] Modal danh sách "Cần rà soát" bền vững (Loading/Empty/Error)
    ├── layout/
    │   ├── ApiSettingsModal.tsx                     # [Sửa] Truyền props autoReview vào ApiSettings
    │   └── TabContent.tsx                           # [Sửa] Truyền onOpenInTranslator & config autoReview vào AutoTranslator
    ├── translator-workspace/
    │   └── BilingualEditor.tsx                      # [Sửa] Hỗ trợ nhảy tới đoạn theo paragraphIndex fallback (kể cả không có snippet)
    └── __tests__/
        └── ChapterDefectSummaryPanel.test.tsx       # [Mới] Component test 2 nhóm hành động, empty/error states & jump-to-issue
```

**Structure Decision**: Giữ nguyên cấu trúc 3 tầng MVC hiện hành (`src/services/` → `src/hooks/` → `src/components/`), mở rộng trực tiếp vào các module `translation/`, `auto-translator/`, và `hooks/` hiện có thay vì tạo sub-package hay kiến trúc song song.

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

| Violation | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Bổ sung trường optional `reviewQueue?: ChapterReviewEntry[]` vào `StoryProject` (`src/types.ts`) và `BundleProjectData` (`src/types/googleDriveSync.ts`) (liên quan Principle IV) | Yêu cầu bắt buộc lưu danh sách "Cần rà soát" bền vững theo từng dự án qua reload/phiên làm việc (`FR-008`) kèm vị trí đoạn lỗi, tóm tắt lỗi, dấu vân tay nội dung và tương thích ngược (`FR-015`). Trường mang tính bổ sung hoàn toàn (additive), giữ nguyên `DB_VERSION` và toàn bộ dữ liệu hiện hữu trong IndexedDB. | Lưu ở state React tạm thời hoặc `localStorage` làm mất dữ liệu theo dự án khi reload/đổi thiết bị hoặc vượt giới hạn; tạo object store mới buộc nâng `DB_VERSION` và tăng rủi ro xung đột phiên bản IndexedDB. |
