# Implementation Plan: Sửa huy hiệu "chờ" của Từ điển hiển thị số mục chờ duyệt không thấy được

**Branch**: `176-fix-glossary-pending-badge` | **Date**: 2026-12-06 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/176-fix-glossary-pending-badge/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

Huy hiệu `N chờ` trên tab Từ điển (`src/components/layout/AppTabBar.tsx`) hiện đếm toàn bộ `activeProject.pendingGlossary`, nhưng `useGlossaryState` (`src/hooks/useGlossaryState.ts`) chỉ nạp vào `reviewQueue` các mục có `needsReview === true` (nghi AI nhận diện sai), khiến toàn bộ mục trùng lặp (`needsReview: false`) bị ẩn hoàn toàn dù huy hiệu vẫn báo số lượng. Đồng thời, nút "Bỏ qua tất cả" trong `ReviewQueuePanel` (`src/components/glossary-manager/ReviewQueuePanel.tsx`) hiện chỉ xóa state cục bộ `setReviewQueue([])` mà không xóa `pendingGlossary` đã lưu.

Hướng giải quyết:
1. Đồng bộ hai chiều có kiểm soát giữa `reviewQueue` và **toàn bộ** `pendingGlossary` (cả thêm mới lẫn tự gỡ khi bị xóa bên ngoài, khử trùng theo `id`, theo dõi `dirtyIdsRef` để làm mới mục chưa sửa và giữ nguyên mục người dùng đang sửa, đồng thời reset state rà soát khi đổi `projectId`).
2. Chuẩn hóa nhãn lý do tiếng Việt (kèm `originalValue` nếu có) thông qua helper thuần `formatPendingReason(item: Pick<PendingGlossaryItem, 'reason' | 'originalValue'>): string` trong `src/lib/pendingGlossaryReason.ts`.
3. Chặn xác nhận khi chữ Trung tương đương Hán tự (`isHanEquivalent` từ `src/lib/sinoNormalize.ts`) với mục đã có trong `glossary` (hiển thị toast cảnh báo và giữ mục trong hàng chờ ở `useGlossaryState`, kèm kiểm tra phòng thủ trong `useProjects.handleConfirmPendingItem`), đồng thời bảo toàn metadata (`isPinned`, `characterProfile`, `sourceChapterId`) khi xác nhận thành công.
4. Bổ sung thao tác xóa hàng loạt bền vững (`handleDiscardPendingItems`) trong `useProjects` (chỉ 1 lần `setProjects` và 1 lần `enqueueProjectSave`, no-op khi không có mục nào bị xóa), nối qua `TabContent` → `GlossaryManager` → `useGlossaryState` → `ReviewQueuePanel` (bỏ prop `setReviewQueue`).
5. Cập nhật `AppTabBar` đếm số `id` duy nhất trong `pendingGlossary` và chỉ khi chuyển từ tab khác sang tab Từ điển lúc có mục chờ thì tự động cuộn tới `#review-queue-section`.

## Technical Context

**Language/Version**: TypeScript ~5.8, React 19  
**Primary Dependencies**: Vite, Tailwind CSS v4, `lucide-react`, `clsx` / `tailwind-merge` (không thêm dependency mới)  
**Storage**: IndexedDB phía client qua `enqueueProjectSave` trong `src/hooks/useProjects.ts` (không thay đổi schema trong `src/types.ts` hoặc `src/services/db.ts`)  
**Testing**: Vitest + jsdom (`createRoot` + `act` harness theo mẫu `src/hooks/__tests__/useGlossaryState.test.ts` và `src/hooks/__tests__/useProjects.test.ts`)  
**Target Platform**: Trình duyệt web hiện đại (Pure Client-Side SPA)  
**Project Type**: Web application (SPA frontend)  
**Performance Goals**: Thao tác "Bỏ qua tất cả" với hàng trăm mục chỉ kích hoạt đúng 1 lần cập nhật state và 1 lần ghi IndexedDB; hiển thị và đồng bộ hàng chờ tức thì (< 50ms)  
**Constraints**: Không thay đổi schema `PendingGlossaryItem` / `StoryProject` trong `src/types.ts` và `src/services/db.ts`; giữ nguyên văn bản tiếng Việt hiện có ngoài phần nhãn lý do bổ sung; không thêm dependency mới  
**Scale/Scope**: Hàng trăm mục chờ trong một dự án (ví dụ 29–500 mục); chạm 7 file nguồn hiện có/mới và 5 file test (`pendingGlossaryReason.test.ts`, `useProjects.test.ts`, `useGlossaryState.test.ts`, `GlossaryManagerUI.test.tsx`, `AppTabBar.test.tsx`)  

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Kiểm tra theo `.specify/memory/constitution.md` (v2.0.0):

- **I. Strict Quality Gates & Verification (NON-NEGOTIABLE)**: PASS (theo kế hoạch) — `npm run lint` (`tsc --noEmit`), `npm test` (`vitest run`), `npm run build` (`tsc && vite build`) sẽ được chạy đầy đủ sau bước triển khai; không xóa, skip hay làm yếu assertion nào.
- **II. Dependency Minimization & Existing Library Reuse**: PASS — Không thêm NPM package mới; tái sử dụng `isHanEquivalent` từ `src/lib/sinoNormalize.ts`, `useProjects`, `useGlossaryState`, `ReviewQueuePanel`, `AppTabBar`, và các primitive UI sẵn có.
- **III. Strict Concern Separation & MVC Domain Boundary Preservation**: PASS — Logic ánh xạ lý do thuần nằm ở Model/Lib (`src/lib/pendingGlossaryReason.ts`), logic đồng bộ và điều phối nằm ở Controller/Hooks (`src/hooks/useGlossaryState.ts`, `src/hooks/useProjects.ts`), View (`src/components/`) chỉ render và gọi callback; service/lib không import component hay hook. Không chạm pipeline dịch trong `src/services/`.
- **IV. Immutable Core Schemas & Storage Stability**: PASS — Không thay đổi `src/types.ts` hay `src/services/db.ts`. Chỉ bổ sung handler thao tác xóa hàng loạt trên `pendingGlossary` hiện hữu và giữ nguyên tương thích với dữ liệu cũ thiếu `needsReview`.
- **V. Atomic Commits & Documentation Synchronization**: PASS — Thay đổi khu trú đúng các module liên quan tới hàng chờ từ điển và huy hiệu đếm; tài liệu đặc tả/thiết kế được đồng bộ trong `specs/176-fix-glossary-pending-badge/`.

**Re-check sau Phase 1 design**: PASS — `data-model.md`, `contracts/ui-contract.md`, và `quickstart.md` đều giữ nguyên core schema, bảo toàn ranh giới MVC, và không phát sinh vi phạm nào.

## Project Structure

### Documentation (this feature)

```text
specs/176-fix-glossary-pending-badge/
├── plan.md                      # Tài liệu kế hoạch triển khai (/speckit-plan)
├── research.md                  # Kết quả khảo sát & quyết định thiết kế (Phase 0)
├── data-model.md                # Mô hình dữ liệu & bất biến trạng thái (Phase 1)
├── quickstart.md                # Kịch bản kiểm chứng thủ công & tự động (Phase 1)
├── contracts/
│   └── ui-contract.md           # Contract hook, props & helper nội bộ (Phase 1)
└── tasks.md                     # Danh sách tác vụ triển khai (/speckit-tasks - chưa tạo ở bước này)
```

### Source Code (repository root)

```text
src/
├── lib/
│   ├── pendingGlossaryReason.ts                 # (Mới) formatPendingReason(item: Pick<PendingGlossaryItem, 'reason' | 'originalValue'>): string
│   └── __tests__/
│       └── pendingGlossaryReason.test.ts        # (Mới) Unit test cho formatPendingReason
├── hooks/
│   ├── useProjects.ts                           # Thêm handleDiscardPendingItems(ids); cập nhật handleConfirmPendingItem (chặn trùng Hán tự + giữ metadata)
│   ├── useGlossaryState.ts                      # Đồng bộ pendingGlossary + dirtyIdsRef + reset theo projectId + chặn trùng Hán tự khi xác nhận + handleDiscardAllReviewItems
│   └── __tests__/
│       ├── useProjects.test.ts                  # Test bulk discard (1 lần lưu, no-op) & confirm pending (chặn trùng, giữ metadata)
│       └── useGlossaryState.test.ts             # Test sync needsReview:false, dedupe, dirty/non-dirty, đổi projectId, chặn trùng, fallback & discard-all
└── components/
    ├── GlossaryManager.tsx                      # Nhận & truyền onDiscardPendingItems, handleDiscardAllReviewItems
    ├── glossary-manager/
    │   └── ReviewQueuePanel.tsx                 # Bỏ setReviewQueue, dùng handleDiscardAllReviewItems cho nút "Bỏ qua tất cả"
    ├── __tests__/
    │   └── GlossaryManagerUI.test.tsx           # Bổ sung test ReviewQueuePanel nút "Bỏ qua tất cả" (Hủy vs Đồng ý)
    └── layout/
        ├── TabContent.tsx                       # Nối handleDiscardPendingItems từ useProjectContext
        ├── AppTabBar.tsx                        # Đếm id duy nhất trên badge & cuộn tới #review-queue-section khi chuyển tab
        └── __tests__/
            └── AppTabBar.test.tsx               # (Mới) Test đếm id duy nhất, ẩn badge khi 0, cuộn khi chuyển tab
```

**Structure Decision**: Sử dụng cấu trúc Single Project SPA hiện có dưới `src/`, đặt pure helper vào `src/lib/` (tầng Model/Utility), state orchestration vào `src/hooks/` (tầng Controller), và presentation/wiring vào `src/components/` (tầng View). `ProjectContextType` trong `src/context/ProjectContext.tsx` dùng `ReturnType<typeof useProjects>` nên tự động cập nhật khi `useProjects` export thêm `handleDiscardPendingItems`.

## Complexity Tracking

Không có vi phạm Constitution nào cần giải trình.
