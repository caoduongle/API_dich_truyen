# Data Model: Chuyển đổi bộ truyện mượt mà, không đơ giao diện

**Feature**: `180-fast-nonblocking-project-switch`  
**Date**: 2026-12-16  
**Constraint**: Bảo toàn 100% cấu trúc `src/types.ts` và schema IndexedDB hiện hành (`Constitution Principle IV`). Không thêm trường bắt buộc hay thay đổi version IndexedDB.

## Entities & State Representation

### 1. Bộ truyện (`StoryProject`) — Existing Schema Unchanged
- `id: string` — Định danh duy nhất của bộ truyện.
- `chapters: ChapterMetadata[]` — Danh sách siêu dữ liệu chương nhẹ (`id`, `title`, `status`, `qaIssues?`), dùng để nhận diện nhanh tiến độ dịch mà không cần đọc toàn bộ nội dung chương từ IndexedDB.
- `glossary: GlossaryItem[]` — Bảng từ điển thuật ngữ của bộ truyện (có thể lên tới 4.000–5.000 mục).
- `translationQueueState?: { queueIds: string[]; currentIndex: number; mode: string; skipFailedChapters?: boolean; failedIds?: string[] }` — Lưu `failedIds` cũ dùng cho khởi tạo tương thích ngược.
- `reviewQueue?: ChapterReviewEntry[]` — Đóng vai trò **kép**:
  - `undefined`: Bộ truyện cũ chưa từng hoàn tất bước khởi tạo danh sách rà soát nền.
  - `ChapterReviewEntry[]` (bao gồm mảng rỗng `[]`): Bộ truyện **đã hoàn tất** khởi tạo danh sách rà soát; các lần mở lại tiếp theo không quét khởi tạo lại nữa (`FR-006`, `SC-004`).

### 2. Trạng thái khởi tạo rà soát nền (Derived Lifecycle State)
Trạng thái runtime gắn theo từng lượt kích hoạt `activeProjectId` trong `useProjects`:

| State | Điều kiện dữ liệu | Hành vi hệ thống |
|---|---|---|
| `uninitialized` | `activeProject.reviewQueue === undefined` | Cần chạy khởi tạo nền khi bộ truyện được chọn. |
| `fast_path_empty` | `reviewQueue === undefined` và `needsChapterLoadForReviewHydration(chapters, failedIds) === false` (0 chương đã dịch/lỗi) | Bỏ qua bước đọc toàn bộ chương từ IndexedDB; gán thẳng `reviewQueue = []` sau khi nhường lượt render đầu tiên (`FR-005`). |
| `hydrating_chunked` | `reviewQueue === undefined` và có chương cần kiểm tra; `AbortController.signal.aborted === false` | Đọc `Chapter` một lần cho `targetId`, xử lý theo từng lô `25` chương có nhường event loop (`yieldToMain`) ở mức nhẹ (`FR-002`, `FR-003`). |
| `aborted` | Người dùng chuyển sang truyện khác hoặc unmount trước khi commit (`signal.aborted === true`) | Dừng ngay lập tức; không ghi `enqueueProjectSave` và không cập nhật `reviewQueue` cho `targetId` (vẫn giữ `undefined` để lần sau quay lại hoàn tất) (`FR-007`, `FR-008`). |
| `initialized` | `Array.isArray(activeProject.reviewQueue)` | Hoàn tất bền vững; các lần chuyển truyện tiếp theo bỏ qua khởi tạo (`FR-006`, `SC-004`). |

```mermaid
stateDiagram-v2
    [*] --> uninitialized: "reviewQueue === undefined"
    [*] --> initialized: "Array.isArray(reviewQueue)"
    uninitialized --> fast_path_empty: "0 translated chapters & no failedIds"
    uninitialized --> hydrating_chunked: "Has translated chapters or failedIds"
    fast_path_empty --> aborted: "User switches project before commit"
    hydrating_chunked --> aborted: "User switches project mid-hydration"
    aborted --> uninitialized: "Return to project later"
    fast_path_empty --> initialized: "Commit reviewQueue: []"
    hydrating_chunked --> initialized: "Commit hydrated reviewQueue"
```

### 3. Mục cần rà soát (`ChapterReviewEntry`) — Preserved Contract
- Tạo ra từ `evaluateLegacyChapterForReview` bên trong `hydrateLegacyReviewQueueFromChapters` / `hydrateLegacyReviewQueueFromChaptersAsync`:
  - Bảo toàn các cảnh báo `chap.qaIssues` sẵn có từ các phiên dịch/QA trước.
  - Chạy kiểm tra cấu trúc và chữ Hán nhẹ (`checkChapterTitleIntegrity`, `checkStructureParityIssues`, `classifyChapterDefect`) trên chương đã dịch hoặc chương nằm trong `existingFailedIds`.
  - Tuyệt đối không chạy `checkGlossaryCompliance` hay `checkCharacterPronounConsistency` trong bước khởi tạo chuyển truyện (`FR-003`, `FR-004`).

### 4. Phiên chuyển đổi bộ truyện & Trạng thái hoạt động của phân vùng ẩn
- **Project Switch Transition**: `handleSelectProject(id)` tại `TabContent` được bọc trong `React.startTransition` để trình duyệt giữ phản hồi tương tác `< 300ms` ngay cả khi các tab đang hiển thị chuẩn bị render dữ liệu truyện mới.
- **Tab Activity Gate (`isActive: boolean`)**:
  - `GlossaryManager` / `useGlossaryState` nhận `isActive = activeTab === 'glossary'`.
  - Khi `isActive === false`: bỏ qua `computeGlossaryHealth` (trả `EMPTY_HEALTH_REPORT`) và không gọi `getChaptersByProjectFromDB` trong `useGlossaryContextSearch`.
  - Khi `projectId` thay đổi: `useGlossaryState` đặt lại `selectedItem = null`, đóng `showDuplicatePanel` và `showMergeHanPanel`; `useGlossaryContextSearch` hủy request DB cũ và xóa `fullChapters` / `searchContextMatches` của truyện cũ (`FR-008`, `FR-009`).

## Validation & Invariants

1. **Non-Overwriting Isolation**: Không tác vụ nền nào của `projectA` được phép gọi `enqueueProjectSave` hoặc `setProjects` sau khi `AbortController` của `projectA` đã bị hủy.
2. **Data Integrity**: Không xóa hoặc làm rơi mất các chương `severe` / `local` đã có sẵn trong `chap.qaIssues`, `translationQueueState.failedIds` hoặc lỗi thiếu/thừa đoạn, sót chữ Hán, tiêu đề chương trên truyện cũ (`FR-010`, `SC-005`).
3. **Zero Repeated Scans**: Sau khi `reviewQueue` đã được gán và lưu cho một `projectId`, `useProjects` không khởi chạy lại `getChaptersByProjectFromDB` hay `hydrateLegacyReviewQueueFromChaptersAsync` cho `projectId` đó khi chuyển đi rồi quay lại (`SC-004`).
