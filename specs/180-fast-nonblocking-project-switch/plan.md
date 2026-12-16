# Implementation Plan: Chuyển đổi bộ truyện mượt mà, không đơ giao diện

**Branch**: `180-fast-nonblocking-project-switch` | **Date**: 2026-12-16 | **Spec**: [spec.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/180-fast-nonblocking-project-switch/spec.md)

**Input**: Feature specification from `/specs/180-fast-nonblocking-project-switch/spec.md`

## Summary

Khắc phục triệt để tình trạng đơ giao diện và tải chậm khi chuyển đổi giữa các bộ truyện quy mô lớn bằng cách:
1. Gỡ bỏ bước quét đối chiếu toàn bộ bảng từ điển / OpenCC đồng bộ trên từng chương khi khởi tạo nền `reviewQueue` cho bộ truyện cũ tại `src/services/translation/defectClassifier.ts` (giữ nguyên cảnh báo `qaIssues` sẵn có + kiểm tra nhẹ chữ Hán, cân bằng đoạn và tiêu đề chương), đồng thời thêm đường đi nhanh bỏ qua nạp chương cho truyện chưa dịch (`0%`) và phiên bản bất đồng bộ chia lô (`chunkSize = 25`) có hỗ trợ `AbortSignal` và nhường vòng lặp sự kiện.
2. Cấu trúc lại `useEffect` khởi tạo `reviewQueue` trong `src/hooks/useProjects.ts` theo vòng đời trì hoãn sau render đầu tiên, hủy tức thì qua `AbortController`, chỉ đánh dấu hoàn tất sau khi lưu thành công (không ghi sớm vào ref trước khi xong), và chống ghi đè trễ giữa các lượt chuyển nhanh.
3. Chặn tính toán nặng trên tab `Từ Điển` đang ẩn (`isActive` gate cho `computeGlossaryHealth` và lazy loading có hủy tác vụ cũ trong `useGlossaryContextSearch`), kết hợp `React.startTransition` khi chuyển truyện ở `TabContent.tsx` và tra cứu `Set` O(N) trong `useTranslationProcess.ts`.

## Technical Context

**Language/Version**: TypeScript ~5.8.2 (`strict` mode) + React 19.0.1  
**Primary Dependencies**: `react`, `react-dom`, `opencc-js` 1.3.1, `yjs` 13.6.32, `y-indexeddb` 9.0.12, `lucide-react`, `motion`, `clsx`, `tailwind-merge` (không thêm dependency mới)  
**Storage**: IndexedDB phía client (`src/services/db.ts` + `src/services/projectStorageQueue.ts`), giữ nguyên schema và `src/types.ts`  
**Testing**: Vitest 4.1.12 (`vitest run`) + `jsdom` 29.1.1  
**Target Platform**: Pure Client-Side SPA chạy trên trình duyệt web hiện đại (desktop & mobile)  
**Project Type**: Client-side web application (React + Vite 6.4.6 + Tailwind CSS 4.1.14)  
**Performance Goals**: Thời gian chuyển bộ truyện và nhận tương tác giao diện `< 300ms`; 0 lần đơ trình duyệt trên các bộ truyện 100–700+ chương và 300–4.500+ mục từ điển  
**Constraints**: Không thay đổi `src/types.ts`, schema IndexedDB, ngữ nghĩa phát hiện lỗi của luồng dịch/QA chính hay nội dung nhãn tiếng Việt; giữ tương thích 100% với mock React tùy biến trong `src/hooks/__tests__/useProjects.test.ts`  
**Scale/Scope**: Hỗ trợ thư viện nhiều bộ truyện lưu cục bộ, mỗi bộ lên tới ~1.000 chương và ~5.000 mục từ điển; tác động tối đa 8 tệp nguồn trong `src/`

## Constitution Check

*GATE: Đã kiểm tra trước Phase 0 và xác nhận lại sau Phase 1 design — tất cả đều ĐẠT.*

| Principle | Gate Check | Post-Design Status |
|---|---|---|
| **I. Strict Quality Gates & Verification** | Kế hoạch yêu cầu chạy đủ `npm run lint`, `npm test`, `npm run build` và không xóa/tắt assertion nào | **PASS** |
| **II. Dependency Minimization & Existing Library Reuse** | Tái sử dụng `React.startTransition`, `AbortController`, `setTimeout`, và helper cấu trúc/tiêu đề sẵn có; 0 dependency mới | **PASS** |
| **III. Strict Concern Separation & MVC Boundaries** | Model/Service (`defectClassifier.ts`) không import hook/component; Controller (`useProjects.ts`, `useGlossaryState.ts`, `useGlossaryContextSearch.ts`, `useTranslationProcess.ts`) không import component; View (`TabContent.tsx`, `GlossaryManager.tsx`) chỉ điều phối hiển thị | **PASS** |
| **IV. Immutable Core Schemas & Storage Stability** | Không chỉnh sửa `src/types.ts` hoặc `src/services/db.ts`; tái dùng `StoryProject.reviewQueue?: ChapterReviewEntry[]` để phân biệt chưa khởi tạo (`undefined`) vs đã hoàn tất (`ChapterReviewEntry[]`); giữ nguyên toàn bộ nhãn UI tiếng Việt | **PASS** |
| **V. Atomic Commits & Documentation Synchronization** | Thay đổi tập trung đúng 1 nguyên nhân gốc trên các tầng liên quan; đặc tả và thiết kế đồng bộ tại `specs/180-fast-nonblocking-project-switch/` | **PASS** |

## Project Structure

### Documentation (this feature)

```text
specs/180-fast-nonblocking-project-switch/
├── spec.md                                 # Đặc tả tính năng đã duyệt (16/16 checklist)
├── plan.md                                 # Tệp kế hoạch này (/speckit-plan)
├── research.md                             # Phase 0: phân tích nguyên nhân gốc & 5 quyết định kỹ thuật
├── data-model.md                           # Phase 1: mô hình trạng thái chuyển truyện & khởi tạo nền
├── quickstart.md                           # Phase 1: hướng dẫn kiểm thử tự động & xác minh trên trình duyệt
├── contracts/
│   └── project-switch-hydration.md         # Phase 1: hợp đồng API giữa Service, Hooks và View
└── checklists/
    └── requirements.md                     # Checklist chất lượng đặc tả (16/16 đạt)
```

### Source Code (repository root — affected paths)

```text
src/
├── services/
│   └── translation/
│       ├── defectClassifier.ts             # Tách logic nhẹ hydrate legacy + async chunked + fast-path helper
│       └── __tests__/
│           └── defectClassifier.test.ts    # Bổ sung test hydrate nhẹ & hủy giữa chừng Async
├── hooks/
│   ├── useProjects.ts                      # Hydration trì hoãn, hủy qua AbortController, fast-path 0% dịch
│   ├── useGlossaryState.ts                 # Cổng isActive (mặc định true) cho healthReport & reset state khi đổi truyện
│   ├── useGlossaryContextSearch.ts         # Tải lười theo enabled + reset/cancel chống ghi đè chéo truyện
│   ├── useTranslationProcess.ts            # Tối ưu queueIds.includes -> Set O(N) khi khôi phục queue
│   └── __tests__/
│       ├── useProjectsSwitch.test.ts       # Test tích hợp chuyển truyện/hủy/không quét lặp lại (React thật jsdom)
│       ├── useGlossaryState.test.ts        # Test cổng isActive = false bỏ qua computeGlossaryHealth
│       └── useGlossaryContextSearch.test.ts # Test tải lười & chống race condition giữa các truyện
└── components/
    ├── GlossaryManager.tsx                 # Truyền tiếp prop tùy chọn isActive?: boolean
    └── layout/
        └── TabContent.tsx                  # Truyền isActive={activeTab === 'glossary'} + startTransition khi chọn truyện
```

**Structure Decision**: Giữ nguyên kiến trúc Pure Client-Side SPA phân tầng MVC hiện hành (`services/` → `hooks/` → `components/`). Không tạo service hay store mới, không chạm tới `src/types.ts` và `src/services/db.ts`.

## Implementation Architecture & Constraints

Chi tiết hợp đồng từng module được ghi tại [contracts/project-switch-hydration.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/180-fast-nonblocking-project-switch/contracts/project-switch-hydration.md), quyết định thiết kế tại [research.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/180-fast-nonblocking-project-switch/research.md), và vòng đời trạng thái tại [data-model.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/180-fast-nonblocking-project-switch/data-model.md).

### Thứ tự triển khai khuyến nghị
1. **Service layer (`src/services/translation/defectClassifier.ts`)**:
   - Tách `evaluateLegacyChapterForReview` (không chạy `checkGlossaryCompliance` hay `checkCharacterPronounConsistency`).
   - Thêm `needsChapterLoadForReviewHydration` và `hydrateLegacyReviewQueueFromChaptersAsync` (`chunkSize = 25`, `AbortSignal`, `yieldToMain`).
   - Giữ `hydrateLegacyReviewQueueFromChapters` dùng chung `evaluateLegacyChapterForReview`.
2. **Controller layer (`src/hooks/useProjects.ts`)**:
   - Đổi dependency effect hydrate sang `[activeProjectId, activeProjectNeedsReviewHydration, legacyHydrationDelayMs, setProjects]`.
   - Áp dụng settle delay `200ms` (`LEGACY_REVIEW_HYDRATION_DELAY_MS`), bỏ qua đọc DB khi `!needsChapterLoadForReviewHydration`, dùng `AbortController` + kiểm tra `signal.aborted` và `!isProjectInExclusiveSection(targetId)` trước khi gọi `enqueueProjectSave`, và sau khi lưu thành công luôn merge chức năng chỉ `reviewQueue` (+ `translationQueueState.failedIds`) vào bản ghi mới nhất trong `prev` để tránh lost-update khi người dùng sửa đồng thời.
   - **Lưu ý kiểm thử quan trọng**: `src/hooks/__tests__/useProjects.test.ts` mock `'react'` chỉ gồm `useState`, `useEffect`, `useCallback`, `useMemo`, `useRef` (không có `startTransition`, và mọi `useRef` dùng chung 1 biến `refCurrent`). Vì vậy tuyệt đối không import `startTransition` vào `useProjects.ts` và không đọc thêm ref mới ngoài `useEffect`; đặt toàn bộ test hành vi chuyển truyện/hydration với React thật vào `src/hooks/__tests__/useProjectsSwitch.test.ts`.
3. **Hidden tab optimization & UI transition (`src/hooks/useGlossaryContextSearch.ts`, `src/hooks/useGlossaryState.ts`, `src/components/GlossaryManager.tsx`, `src/components/layout/TabContent.tsx`, `src/hooks/useTranslationProcess.ts`)**:
   - Thêm cổng `isActive` (`healthReport` + `filteredGlossary` trả rỗng ổn định khi ẩn; thoát sớm `selectedIds` prune khi rỗng) / `enabled` (`loadedKeyRef` chống đọc lặp + hủy & reset `fullChapters` khi đổi `projectId`), đồng thời reset đầy đủ `selectedItem`, `editingId`, `selectedIds`, `healthFilter`, `showDuplicatePanel`, `showMergeHanPanel`.
   - Bọc `handleSelectProjectAndSwitch` và `handleCreateProjectAndSwitch` bằng `React.useCallback` trong `TabContent.tsx`, dọn `loadedChapter` + `pendingHighlightIntent` cũ, và bọc `handleSelectProject(id)` bằng `React.startTransition`.
   - Thay `queueIds.includes(c.id)` bằng `Set` trong `useTranslationProcess.ts`.
4. **Tests & Verification**:
   - Bổ sung/cập nhật test theo [quickstart.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/180-fast-nonblocking-project-switch/quickstart.md) và chạy `npm run lint`, `npm test`, `npm run build`.

## Complexity Tracking

Không có vi phạm Constitution nào cần ngoại lệ (`0 violations`).
