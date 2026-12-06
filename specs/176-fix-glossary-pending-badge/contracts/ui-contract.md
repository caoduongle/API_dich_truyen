# Internal UI & Hook Contracts: Glossary Pending Queue

**Feature**: `176-fix-glossary-pending-badge` | **Date**: 2026-12-06

Dự án là Pure Client-Side SPA, không có API mạng công cộng mới. Tài liệu này mô tả contract nội bộ giữa tầng Model/Lib, Controller/Hooks và View/Components.

## 1. Helper Contract (`src/lib/pendingGlossaryReason.ts`)

```ts
export function formatPendingReason(item: Pick<PendingGlossaryItem, 'reason' | 'originalValue'>): string
```

- **Input**: Đối tượng có `reason` và tùy chọn `originalValue`.
- **Behavior**:
  - Ánh xạ nhãn tiếng Việt:
    - `'Duplicate Chinese'` → `'Trùng chữ Trung với từ đã có'`
    - `'Duplicate Vietnamese'` → `'Trùng nghĩa Việt với từ đã có'`
    - `'Duplicate Both'` → `'Trùng cả chữ Trung và nghĩa Việt'`
    - `'AI trích xuất nghi ngờ hallucinate'` → `'AI trích xuất nghi ngờ nhận diện sai'`
    - Bất kỳ giá trị khác / rỗng → `'Cần rà soát thủ công'`
  - Nếu `originalValue?.trim()` khác rỗng, trả về `` `${baseLabel} (đang có: «${originalValue.trim()}»)` ``.
  - Hàm thuần, không side effect, không import component hay hook.

## 2. Project Storage Hook Contract (`src/hooks/useProjects.ts`)

### `handleDiscardPendingItems` (mới)

```ts
handleDiscardPendingItems: (pendingIds: string[]) => void
```

- **Preconditions**: Nhận mảng `pendingIds: string[]`.
- **Postconditions**:
  - Là **no-op** (không gọi `setProjects`, không gọi `enqueueProjectSave`) khi `pendingIds.length === 0`, không tìm thấy `activeProjectId`, hoặc không có mục nào trong `activeProj.pendingGlossary` khớp với `pendingIds`.
  - Khi có ít nhất 1 mục bị xóa: lọc bỏ mọi mục có `id ∈ new Set(pendingIds)`, cập nhật `setProjects` + `projectsRef.current` đúng **1 lần**, và gọi `enqueueProjectSave(updated)` đúng **1 lần**.

### `handleConfirmPendingItem` (cập nhật)

```ts
handleConfirmPendingItem: (pendingId: string, override?: Partial<GlossaryItem>) => void
```

- **Postconditions**:
  - Kiểm tra tương đương Hán tự (`isHanEquivalent` từ `src/lib/sinoNormalize.ts`) giữa `override?.chinese ?? pendingItem.chinese` (sau `.trim()`) và toàn bộ `activeProj.glossary`. Nếu trùng với một mục đã có trong `glossary`, hàm là **no-op** (`return prev` — không thêm vào `glossary`, không xóa khỏi `pendingGlossary`, không gọi `enqueueProjectSave`).
  - Khi không trùng: tạo `GlossaryItem` mới bảo toàn `isPinned`, `characterProfile`, và `sourceChapterId` từ `pendingItem` (ưu tiên giá trị trong `override` nếu được truyền vào; không tự gán `origin`), chèn vào `glossary`, xóa `pendingId` khỏi `pendingGlossary`, và lưu dự án.

## 3. Glossary State Hook Contract (`src/hooks/useGlossaryState.ts`)

### Props bổ sung trên `UseGlossaryStateProps`

```ts
onDiscardPendingItems?: (pendingIds: string[]) => void;
```

### Return value bổ sung từ `useGlossaryState`

```ts
handleDiscardAllReviewItems: () => void;
```

- **Reset theo `projectId` (`useEffect` theo `[projectId]`)**:
  - Bỏ qua lần mount đầu tiên bằng ref lưu `prevProjectId`; khi `projectId` đổi sang dự án khác, reset `reviewQueue` về `[]`, xóa sạch `syncedPendingIdsRef.current` và `dirtyIdsRef.current` trước khi đồng bộ dữ liệu của dự án mới.
- **Sync behavior (`useEffect` theo `[pendingGlossary]`)**:
  - Khử trùng `pendingGlossary` theo `id` (giữ mục đầu tiên gặp phải).
  - Bổ sung mọi mục trong `pendingGlossary` chưa có trong `reviewQueue`, không lọc bỏ `needsReview !== true`.
  - Gỡ khỏi `reviewQueue` các mục có `id` đã từng được đồng bộ từ `pendingGlossary` (`syncedPendingIdsRef`) nhưng không còn nằm trong `pendingGlossary` hiện tại.
  - Với các mục còn tồn tại trong `pendingGlossary`: nếu `id` không nằm trong `dirtyIdsRef` (chưa được sửa cục bộ qua `handleUpdateReviewItem`), làm mới nội dung theo `pendingGlossary` mới nhất; nếu `id` nằm trong `dirtyIdsRef`, giữ nguyên bản chỉnh sửa cục bộ.
- **`handleUpdateReviewItem(reviewId, updatedFields)`**:
  - Đánh dấu `dirtyIdsRef.current.add(reviewId)` cùng lúc cập nhật phần tử trong `reviewQueue`.
- **`handleAcceptReviewItem(reviewId)`**:
  - Sau kiểm tra rỗng `chinese`/`vietnamese`, kiểm tra `glossary.some(g => isHanEquivalent(g.chinese, item.chinese.trim()))` cho cả mục chờ đã lưu lẫn mục xung đột nhập tệp.
  - Nếu trùng: hiển thị `showToast({ type: 'warning', message: ... })` nêu rõ từ đã tồn tại trong từ điển chính, gợi ý sửa chữ Trung hoặc bấm Loại bỏ, và `return` sớm (không gọi `onConfirmPending`/`onAddGlossaryItem`, không gỡ khỏi `reviewQueue`).
  - Nếu hợp lệ: gọi `onConfirmPending` (nếu thuộc `pendingGlossary`) hoặc `onAddGlossaryItem` (nếu là mục nhập tệp), xóa `reviewId` khỏi `dirtyIdsRef.current` và gỡ khỏi `reviewQueue`.
- **`handleDiscardReviewItem(reviewId)`**:
  - Gọi `onDiscardPending` nếu thuộc `pendingGlossary`, xóa `reviewId` khỏi `dirtyIdsRef.current`, và gỡ khỏi `reviewQueue`.
- **`handleDiscardAllReviewItems()`**:
  - Thu thập đúng danh sách `id` thuộc giao `reviewQueue ∩ pendingGlossary` (các mục chờ đã lưu đang hiển thị).
  - Nếu `pendingIds.length > 0`: gọi `onDiscardPendingItems(pendingIds)` 1 lần nếu có prop này; ngược lại fallback gọi `onDiscardPending(id)` cho từng `id`.
  - Xóa sạch `dirtyIdsRef.current` và gọi `setReviewQueue([])` để dọn cả các mục tạm từ phiên nhập tệp (nếu có).

## 4. Component Wiring & View Contracts

- **`src/components/layout/TabContent.tsx`**: Lấy `handleDiscardPendingItems` từ `useProjectContext()` và truyền `onDiscardPendingItems={handleDiscardPendingItems}` xuống `MemoGlossaryManager`.
- **`src/components/GlossaryManager.tsx`**: Nhận `onDiscardPendingItems?: (pendingIds: string[]) => void` trong `GlossaryManagerProps`, truyền xuống `useGlossaryState`, và truyền `handleDiscardAllReviewItems` xuống `ReviewQueuePanel`.
- **`src/components/glossary-manager/ReviewQueuePanel.tsx`**:
  - Bỏ hẳn prop `setReviewQueue`; thay bằng prop bắt buộc `handleDiscardAllReviewItems: () => void` cho nút "Bỏ qua tất cả".
  - Giữ nguyên hộp thoại `showConfirm` hiện tại với thông điệp tiếng Việt không đổi; chỉ gọi `handleDiscardAllReviewItems()` khi `confirmed === true`.
- **`src/components/layout/AppTabBar.tsx`**:
  - Tính số mục chờ bằng số `id` duy nhất trong `activeProject.pendingGlossary`.
  - Ẩn badge khi `count === 0`; hiển thị `t('glossary.pendingCount', { count })` khi `count > 0`.
  - Khi người dùng bấm nút `#tab-glossary`: gọi `onSwitchTab('glossary')`; **chỉ** khi chuyển từ tab khác sang (`activeTab !== 'glossary'`) và `count > 0`, thử tìm `#review-queue-section` qua `requestAnimationFrame` (tối đa ~10 frame) rồi gọi `scrollIntoView?.({ behavior: 'smooth', block: 'start' })`.
