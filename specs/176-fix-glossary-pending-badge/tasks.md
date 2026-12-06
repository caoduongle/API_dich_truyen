---

description: "Task list for 176-fix-glossary-pending-badge implementation"
---

# Tasks: Sửa huy hiệu "chờ" của Từ điển hiển thị số mục chờ duyệt không thấy được

**Input**: Design documents from `/specs/176-fix-glossary-pending-badge/`

**Prerequisites**: `plan.md` (required), `spec.md` (required), `research.md`, `data-model.md`, `contracts/ui-contract.md`, `quickstart.md`

**Tests**: Bao gồm các task unit test, hook test và component test được xác định trong `plan.md` và `quickstart.md`.

**Organization**: Các task được nhóm theo User Story để có thể triển khai và kiểm thử độc lập từng phần.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Có thể chạy song song (khác file, không phụ thuộc task chưa hoàn thành)
- **[Story]**: Gắn nhãn User Story tương ứng (`[US1]`, `[US2]`, `[US3]`) cho các phase User Story
- Mọi task đều ghi rõ đường dẫn file cụ thể trong `src/` hoặc lệnh kiểm chứng

## Path Conventions

- **Single project (Pure Client-Side SPA)**: `src/lib/`, `src/hooks/`, `src/components/` tại gốc repository

---

## Phase 1: Setup (Kiểm tra baseline)

**Purpose**: Xác nhận trạng thái các test liên quan trước khi chỉnh sửa mã nguồn

- [X] T001 Kiểm tra baseline hiện tại của các test liên quan bằng lệnh `npx vitest run src/hooks/__tests__/useGlossaryState.test.ts src/hooks/__tests__/useProjects.test.ts src/components/__tests__/GlossaryManagerUI.test.tsx` trước khi chỉnh sửa mã nguồn

---

## Phase 2: Foundational (Hạ tầng dùng chung — chặn toàn bộ User Stories)

**Purpose**: Tạo helper chuẩn hóa nhãn lý do tiếng Việt và bộ unit test nền tảng

**⚠️ CRITICAL**: Không bắt đầu triển khai các User Story cho đến khi Phase 2 hoàn tất

- [X] T002 Tạo helper thuần `formatPendingReason(item: Pick<PendingGlossaryItem, 'reason' | 'originalValue'>): string` ánh xạ 4 lý do chuẩn sang nhãn tiếng Việt, fallback `'Cần rà soát thủ công'`, và nối hậu tố `(đang có: «...»)` khi `originalValue?.trim()` khác rỗng trong `src/lib/pendingGlossaryReason.ts`
- [X] T003 Tạo unit test cho `formatPendingReason` kiểm chứng cả 4 lý do chuẩn, lý do lạ/rỗng, `originalValue` có nội dung và rỗng/khoảng trắng trong `src/lib/__tests__/pendingGlossaryReason.test.ts`

**Checkpoint**: Helper `formatPendingReason` sẵn sàng và test nền tảng đã đạt — có thể triển khai các User Story.

---

## Phase 3: User Story 1 - Hiển thị đầy đủ mọi mục chờ duyệt khớp với số đếm trên huy hiệu (Priority: P1) 🎯 MVP

**Goal**: Bảo đảm mọi mục chờ đã lưu trong `pendingGlossary` (bao gồm mục trùng lặp `needsReview: false`, dữ liệu cũ thiếu `needsReview`, và mục nghi AI nhận diện sai) đều hiển thị trong khu vực rà soát với nhãn tiếng Việt rõ ràng, khử trùng theo `id`, tự cập nhật khi dữ liệu nguồn thay đổi, giữ chỉnh sửa tạm cho mục đang sửa, reset khi đổi dự án, và khớp tuyệt đối với số đếm trên huy hiệu tab Từ điển.

**Independent Test**: Mở một dự án có cả mục nghi AI nhận diện sai và mục trùng lặp trong hàng chờ, xác nhận số trên huy hiệu bằng đúng tổng số mục chờ đã lưu hiển thị trong khu vực rà soát; đổi dự án không làm rò state rà soát; khi hàng chờ rỗng thì cả huy hiệu lẫn khu vực rà soát đều ẩn.

### Implementation & Tests for User Story 1

- [X] T004 [US1] Cập nhật logic đồng bộ `reviewQueue` trong `src/hooks/useGlossaryState.ts`: bỏ lọc `needsReview === true`, khử trùng `pendingGlossary` theo `id`, theo dõi `syncedPendingIdsRef` và `dirtyIdsRef` (đánh dấu trong `handleUpdateReviewItem`, làm mới mục chưa dirty khi nguồn thay đổi và giữ bản sửa cục bộ cho mục dirty), ánh xạ `reason` qua `formatPendingReason(item)` cùng `needsReview`/`sourceChapterId`/`createdAt`/`isPinned`/`characterProfile`, và thêm `useEffect` theo `[projectId]` (bỏ qua lần mount đầu) để reset `reviewQueue`, `syncedPendingIdsRef`, `dirtyIdsRef` khi đổi dự án
- [X] T005 [P] [US1] Cập nhật huy hiệu chờ trong `src/components/layout/AppTabBar.tsx` để đếm số `id` duy nhất trong `activeProject.pendingGlossary`, ẩn badge khi bằng 0 và hiển thị `t('glossary.pendingCount', { count })` khi > 0
- [X] T006 [P] [US1] Bổ sung test trong `src/hooks/__tests__/useGlossaryState.test.ts` cho đồng bộ `needsReview: false`/`undefined`/`true` kèm nhãn tiếng Việt, khử trùng `id`, gỡ mục bị xóa bên ngoài, làm mới mục non-dirty vs giữ nguyên mục dirty, và reset state khi đổi `projectId`
- [X] T007 [P] [US1] Tạo test trong `src/components/layout/__tests__/AppTabBar.test.tsx` kiểm chứng đếm số `id` duy nhất trong `pendingGlossary` (trùng `id` không tăng số đếm) và ẩn huy hiệu khi bằng 0

**Checkpoint**: User Story 1 (MVP) hoạt động và kiểm thử độc lập — huy hiệu luôn phản ánh chính xác số mục chờ hiển thị.

---

## Phase 4: User Story 2 - Xử lý từng mục hoặc bỏ qua tất cả được lưu bền vững, chặn trùng Hán tự và giữ metadata (Priority: P1)

**Goal**: Khi xác nhận/loại bỏ từng mục hoặc bấm "Bỏ qua tất cả" (sau xác nhận), thay đổi được lưu bền vững vào `pendingGlossary` (xóa hàng loạt chỉ 1 lần lưu); chặn xác nhận nếu chữ Trung tương đương Hán tự với mục đã có trong từ điển chính; bảo toàn metadata (`isPinned`, `characterProfile`, `sourceChapterId`) khi xác nhận thành công.

**Independent Test**: Thực hiện xác nhận một mục trùng Hán tự (bị chặn + hiện thông báo), sửa chữ Trung rồi xác nhận thành công (giữ metadata), loại bỏ một mục, rồi bấm "Bỏ qua tất cả" (test cả "Hủy" và "Đồng ý bỏ qua"); kiểm tra state lưu 1 lần và tải lại trang không xuất hiện lại mục đã xử lý.

### Implementation & Tests for User Story 2

- [X] T008 [US2] Bổ sung `handleDiscardPendingItems(pendingIds: string[])` (no-op khi rỗng, không có `activeProjectId` hoặc không có mục khớp; ngược lại lọc 1 lần và gọi `setProjects` + `enqueueProjectSave` đúng 1 lần), cập nhật `handleConfirmPendingItem` (kiểm tra phòng thủ trùng Hán tự bằng `isHanEquivalent` từ `src/lib/sinoNormalize.ts` trả về `prev` nếu trùng; khi hợp lệ bảo toàn `isPinned`, `characterProfile`, `sourceChapterId` và không tự gán `origin`), và export `handleDiscardPendingItems` trong `src/hooks/useProjects.ts`
- [X] T009 [US2] Cập nhật `src/hooks/useGlossaryState.ts`: thêm prop `onDiscardPendingItems?: (pendingIds: string[]) => void`; trong `handleAcceptReviewItem` kiểm tra `glossary.some(g => isHanEquivalent(g.chinese, item.chinese.trim()))` cho cả mục chờ đã lưu lẫn mục nhập tệp (nếu trùng gọi `showToast` loại `'warning'` nêu rõ từ bị trùng và return sớm không gỡ khỏi queue; nếu hợp lệ xóa `reviewId` khỏi `dirtyIdsRef`); trong `handleDiscardReviewItem` xóa `reviewId` khỏi `dirtyIdsRef`; thêm và export `handleDiscardAllReviewItems()` thu thập giao `reviewQueue ∩ pendingGlossary`, gọi `onDiscardPendingItems(pendingIds)` (hoặc fallback gọi `onDiscardPending` từng `id`), xóa sạch `dirtyIdsRef` và gọi `setReviewQueue([])`
- [X] T010 [US2] Cập nhật `src/components/glossary-manager/ReviewQueuePanel.tsx`: bỏ hẳn prop `setReviewQueue`, thay bằng prop bắt buộc `handleDiscardAllReviewItems: () => void` và gọi sau khi hộp thoại `showConfirm` xác nhận đồng ý (giữ nguyên thông điệp tiếng Việt)
- [X] T011 [US2] Cập nhật `src/components/GlossaryManager.tsx`: nhận `onDiscardPendingItems` trong `GlossaryManagerProps`, truyền xuống `useGlossaryState`, và truyền `handleDiscardAllReviewItems` thay cho `setReviewQueue` xuống `ReviewQueuePanel`
- [X] T012 [US2] Cập nhật `src/components/layout/TabContent.tsx`: lấy `handleDiscardPendingItems` từ `useProjectContext()` và truyền `onDiscardPendingItems={handleDiscardPendingItems}` xuống `MemoGlossaryManager`
- [X] T013 [P] [US2] Bổ sung test trong `src/hooks/__tests__/useProjects.test.ts` (mock `src/services/projectStorageQueue` để đếm `enqueueProjectSave` cùng `mockSetProjectsState`): kiểm chứng `handleDiscardPendingItems` xóa hàng loạt đúng 1 lần lưu, no-op khi `ids` rỗng/không khớp; kiểm chứng `handleConfirmPendingItem` no-op khi trùng Hán tự và bảo toàn `isPinned`, `characterProfile`, `sourceChapterId` khi xác nhận hợp lệ
- [X] T014 [P] [US2] Bổ sung test trong `src/hooks/__tests__/useGlossaryState.test.ts`: chặn xác nhận khi trùng Hán tự (cả mục pending lẫn mục nhập tệp, hiện toast warning và giữ mục trong queue), xác nhận thành công sau khi sửa chữ Trung, `handleDiscardAllReviewItems` xóa giao `reviewQueue ∩ pendingGlossary` qua `onDiscardPendingItems` và kiểm chứng nhánh fallback `onDiscardPending`
- [X] T015 [P] [US2] Bổ sung test cho `ReviewQueuePanel` trong `src/components/__tests__/GlossaryManagerUI.test.tsx`: bấm "Bỏ qua tất cả" chọn "Hủy" không gọi `handleDiscardAllReviewItems`, chọn "Đồng ý bỏ qua" gọi đúng 1 lần

**Checkpoint**: Cả User Story 1 và User Story 2 hoạt động đầy đủ và kiểm thử độc lập.

---

## Phase 5: User Story 3 - Đi thẳng tới khu vực rà soát từ huy hiệu (Priority: P2)

**Goal**: Khi người dùng chuyển từ tab khác sang tab Từ điển lúc có mục chờ, khung nhìn tự động cuộn mượt tới `#review-queue-section` (hỗ trợ cả trường hợp lazy-mount lần đầu); không cuộn ngoài ý muốn khi người dùng bấm lại tab Từ điển đang mở.

**Independent Test**: Bấm nút `#tab-glossary` khi đang ở tab khác và `pendingCount > 0`, xác nhận gọi `onSwitchTab('glossary')` và cuộn tới `#review-queue-section`; bấm lại khi đang ở tab Từ điển hoặc khi `pendingCount === 0` thì không cuộn.

### Implementation & Tests for User Story 3

- [X] T016 [US3] Cập nhật `onClick` của nút `#tab-glossary` trong `src/components/layout/AppTabBar.tsx`: luôn gọi `onSwitchTab('glossary')`; chỉ khi `activeTab !== 'glossary'` và `pendingCount > 0`, thử tìm `#review-queue-section` qua `requestAnimationFrame` (tối đa ~10 frame) rồi gọi `scrollIntoView?.({ behavior: 'smooth', block: 'start' })`
- [X] T017 [P] [US3] Bổ sung test điều hướng cuộn trong `src/components/layout/__tests__/AppTabBar.test.tsx`: kiểm chứng cuộn khi chuyển từ tab khác sang tab Từ điển lúc `pendingCount > 0` (gồm trường hợp phần tử xuất hiện sau vài frame `requestAnimationFrame`), và không cuộn khi đang ở sẵn tab Từ điển hoặc khi `pendingCount === 0`

**Checkpoint**: Toàn bộ User Story 1, 2 và 3 đã hoàn thiện và có test tự động bao phủ.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Kiểm chứng quality gates, rà soát diff và xác nhận đồng bộ tài liệu

- [X] T018 Chạy bộ test trọng tâm bằng lệnh `npx vitest run src/lib/__tests__/pendingGlossaryReason.test.ts src/hooks/__tests__/useGlossaryState.test.ts src/hooks/__tests__/useProjects.test.ts src/components/__tests__/GlossaryManagerUI.test.tsx src/components/layout/__tests__/AppTabBar.test.tsx` và xác nhận 100% PASS
- [X] T019 Chạy đầy đủ quality gates bắt buộc (`npm run lint`, `npm test`, `npm run build`) và rà soát `git diff` bảo đảm không sửa `src/types.ts`, `src/services/db.ts`, không có thay đổi ngoài phạm vi và không thêm dependency mới
- [ ] T020 Kiểm chứng thủ công Scenario A–E theo `specs/176-fix-glossary-pending-badge/quickstart.md` (nếu có trình duyệt) và xác nhận tài liệu trong `specs/176-fix-glossary-pending-badge/` đồng bộ với mã nguồn

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: Bắt đầu ngay — chạy baseline test.
- **Phase 2 (Foundational)**: Phụ thuộc Phase 1 — **CHẶN** toàn bộ User Stories cho tới khi `formatPendingReason` hoàn tất và pass test.
- **Phase 3 (US1 - P1)**: Phụ thuộc Phase 2 (`T002`, `T003`).
- **Phase 4 (US2 - P1)**: Phụ thuộc Phase 2 và kết quả `useGlossaryState.ts` ở `T004` (`T009` sửa tiếp `src/hooks/useGlossaryState.ts`); `T008` (`useProjects.ts`) có thể làm song song với Phase 3.
- **Phase 5 (US3 - P2)**: Phụ thuộc `T005` (`src/components/layout/AppTabBar.tsx`) và `T007` (cùng file test `AppTabBar.test.tsx`).
- **Phase 6 (Polish)**: Phụ thuộc tất cả User Stories đã chọn hoàn tất.

### User Story Dependencies

- **US1 (P1)**: Độc lập sau Phase 2.
- **US2 (P1)**: `T008` độc lập sau Phase 2; `T009` kế tiếp `T004` trên cùng file `useGlossaryState.ts`; `T010` → `T011` → `T012` nối prop theo chuỗi Component.
- **US3 (P2)**: Kế tiếp `T005` trên cùng file `AppTabBar.tsx`.

### Parallel Opportunities

- Trong Phase 3 (US1): sau khi `T004` hoàn tất, `T005`, `T006`, `T007` có thể chạy song song vì khác file (hoặc `T005` chạy song song ngay với `T004`).
- Trong Phase 4 (US2): `T008` (`useProjects.ts`) chạy song song với `T004`–`T007`; `T010` (`ReviewQueuePanel.tsx`) chạy song song với `T009` (`useGlossaryState.ts`); các test `T013`, `T014`, `T015` chạy song song sau khi code nguồn tương ứng xong (`T014` phụ thuộc `T006` cùng file `useGlossaryState.test.ts`).

---

## Parallel Example: User Story 1 & User Story 2

```text
# Song song trong Phase 3 (US1):
- T004: Cập nhật đồng bộ reviewQueue trong src/hooks/useGlossaryState.ts
- T005: Cập nhật đếm id duy nhất trên badge trong src/components/layout/AppTabBar.tsx

# Song song test sau T004 & T005:
- T006: Bổ sung test sync/dirty/projectId trong src/hooks/__tests__/useGlossaryState.test.ts
- T007: Tạo test đếm badge trong src/components/layout/__tests__/AppTabBar.test.tsx

# Song song test sau khi xong code Phase 4 (US2):
- T013: Test useProjects bulk discard & confirm pending trong src/hooks/__tests__/useProjects.test.ts
- T014: Test chặn trùng & discard-all trong src/hooks/__tests__/useGlossaryState.test.ts
- T015: Test nút Bỏ qua tất cả trong src/components/__tests__/GlossaryManagerUI.test.tsx
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Hoàn thành Phase 1 (Baseline) + Phase 2 (`T002`–`T003`).
2. Hoàn thành Phase 3 (`T004`–`T007`) — giải quyết ngay triệu chứng cốt lõi "thấy 29 chờ nhưng không thấy mục nào".
3. **STOP & VALIDATE**: Chạy test của US1 (`T003`, `T006`, `T007`).

### Incremental Delivery (Khuyến nghị hoàn tất cả P1 trước khi phát hành)

1. US1 (P1) → hiển thị đầy đủ và khớp số đếm.
2. US2 (P1) → lưu bền vững "Bỏ qua tất cả", chặn xác nhận trùng Hán tự, bảo toàn metadata (nên ghép cùng US1 trước khi phát hành để tránh bấm "Bỏ qua tất cả" không lưu và tránh bấm xác nhận mục trùng gây lặp từ điển).
3. US3 (P2) → cuộn tới khu rà soát khi chuyển tab.
4. Phase 6 → chạy `npm run lint`, `npm test`, `npm run build` và kiểm chứng thủ công.

---

## Notes

- `[P]` = khác file, không xung đột với task đang chạy đồng thời.
- `[US1]` / `[US2]` / `[US3]` ánh xạ trực tiếp tới User Story 1–3 trong `specs/176-fix-glossary-pending-badge/spec.md`.
- Không sửa `src/types.ts` hoặc `src/services/db.ts`.
- Giữ nguyên toàn bộ văn bản tiếng Việt hiện có của hộp thoại xác nhận và nhãn giao diện.
