# Research: Sửa huy hiệu "chờ" của Từ điển hiển thị số mục chờ duyệt không thấy được

**Feature**: `176-fix-glossary-pending-badge` | **Date**: 2026-12-06

## 1. Nguồn sự thật cho số đếm trên huy hiệu

- **Decision**: Lấy `activeProject.pendingGlossary` đã lưu làm nguồn sự thật duy nhất cho số đếm trên huy hiệu `N chờ`, và buộc `reviewQueue` trong `useGlossaryState` phản chiếu đầy đủ toàn bộ `pendingGlossary`.
- **Rationale**: Toàn bộ luồng quét từ điển (`useGlossaryScan`), dịch tự động (`useTranslationProcess`), khớp thuật ngữ (`glossaryMatch`) và đồng bộ dữ liệu (`driveBundleSync`) đều ghi cả mục nghi ngờ AI nhận diện sai lẫn mục trùng lặp vào `activeProject.pendingGlossary`. Nếu huy hiệu đếm đúng số mục `id` duy nhất trong `pendingGlossary` và giao diện rà soát hiển thị đầy đủ các mục đó, người dùng sẽ luôn thấy đúng số lượng mà huy hiệu báo và có thể xử lý dứt điểm về 0.
- **Alternatives considered**:
  - *Chỉ đếm các mục `needsReview === true` trên huy hiệu*: Bị loại vì làm các mục trùng lặp (`needsReview: false`) trong `pendingGlossary` bị ẩn vĩnh viễn, không bao giờ được người dùng rà soát hoặc xóa khỏi bộ nhớ.

## 2. Cơ chế đồng bộ hai chiều có kiểm soát cho `reviewQueue`

- **Decision**: Thay thế `useEffect` lọc `.filter(item => item.needsReview === true)` trong `src/hooks/useGlossaryState.ts` bằng cơ chế đồng bộ theo `[pendingGlossary]` sử dụng `syncedPendingIdsRef` (`useRef<Set<string>>` theo dõi tập `id` từng được nạp từ `pendingGlossary`) và `dirtyIdsRef` (`useRef<Set<string>>` đánh dấu các `id` người dùng đã sửa trong `handleUpdateReviewItem`, xóa `id` tương ứng khi accept / discard / discard-all / đổi dự án):
  1. **Khử trùng theo `id`**: Khi đọc `pendingGlossary`, chỉ giữ bản ghi đầu tiên cho mỗi `id` duy nhất.
  2. **Thêm mục mới**: Mọi mục trong `pendingGlossary` (bất kể `needsReview` là `true`, `false` hay `undefined`) có `id` chưa nằm trong `reviewQueue` sẽ được nạp vào `reviewQueue` với:
     - `needsReview: item.needsReview === true`
     - `reason: formatPendingReason(item)`
     - `sourceChapterId: item.sourceChapterId`
     - `createdAt: item.importedAt`
     - `isPinned: item.isPinned`
     - `characterProfile: item.characterProfile`
  3. **Gỡ mục đã bị xóa bên ngoài**: Mọi phần tử trong `reviewQueue` có `id` thuộc tập `syncedPendingIdsRef.current` (từng được nạp từ `pendingGlossary`) nhưng không còn xuất hiện trong `pendingGlossary` hiện tại sẽ bị gỡ khỏi `reviewQueue`.
  4. **Làm mới có điều kiện khi cùng `id` cập nhật từ bên ngoài**: Các phần tử vẫn còn trong `pendingGlossary`:
     - Nếu `id` **không** nằm trong `dirtyIdsRef.current` → làm mới nội dung theo `pendingGlossary` mới nhất (gồm `chinese`, `pinyin`, `vietnamese`, `type`, `note`, `needsReview`, `reason: formatPendingReason(item)`, `sourceChapterId`, `createdAt`, `isPinned`, `characterProfile`).
     - Nếu `id` **nằm trong** `dirtyIdsRef.current` → giữ nguyên các trường người dùng đang sửa dở trong ô nhập (`chinese`, `pinyin`, `vietnamese`, `type`, `note`) ở `reviewQueue`.
- **Rationale**: Giải quyết đồng thời ba lỗi: (1) hiện mục trùng lặp `needsReview: false`, (2) phản ánh cập nhật nền từ quét/dịch hoặc xóa từ nguồn khác mà không cần remount, (3) không làm mất nội dung người dùng đang gõ dở trên một thẻ mục khi một mục mới được thêm nền vào `pendingGlossary`.
- **Alternatives considered**:
  - *Derive thuần bằng `useMemo` từ `pendingGlossary`*: Bị loại vì mất khả năng giữ state chỉnh sửa tạm thời trên input (`handleUpdateReviewItem`) hoặc buộc phải gọi `onUpdateProject` / ghi IndexedDB mỗi lần người dùng gõ một ký tự.
  - *Ghi IndexedDB ngay trong `onChange` mỗi phím*: Bị loại vì gây ghi storage liên tục không cần thiết và làm nặng luồng đồng bộ dự án.

## 3. Mục xung đột khi nhập tệp (Import conflict `strategy === 'review'`)

- **Decision**: Giữ nguyên hành vi hiện có đối với các mục xung đột phát sinh từ hộp thoại nhập cẩm nang khi chọn chiến lược rà soát (`strategy === 'review'`): chúng vẫn tồn tại trong `reviewQueue` của phiên làm việc hiện tại và không tự động ghi vào `pendingGlossary`. Huy hiệu trên tab Từ điển chỉ đếm số `id` duy nhất của `pendingGlossary` đã lưu.
- **Rationale**: Tránh thay đổi phạm vi chức năng nhập tệp và không làm phình dữ liệu lưu trữ ngoài yêu cầu. Các mục nhập tệp này vẫn hiển thị bình thường trong `ReviewQueuePanel`, nhưng không làm sai lệch huy hiệu khi chuyển tab/tải lại trang.
- **Limitation / Assumption**: Trong phiên đang mở tab Từ điển, nếu người dùng vừa nhập tệp chọn rà soát xung đột vừa có mục trong `pendingGlossary`, `ReviewQueuePanel` có thể hiển thị `pendingGlossary.length + importReviewCount` mục, trong khi huy hiệu đếm `pendingGlossary.length`. Khi người dùng bấm "Xác nhận từ", "Loại bỏ", hoặc "Bỏ qua tất cả", cả hai nguồn đều được dọn sạch khỏi màn hình (và các mục thuộc `pendingGlossary` được xóa khỏi dữ liệu lưu).
- **Alternatives considered**:
  - *Đẩy cả xung đột nhập tệp vào `pendingGlossary`*: Bị loại vì vượt ngoài phạm vi sửa lỗi huy hiệu và có thể thay đổi kỳ vọng hiện tại của luồng nhập cẩm nang (`useGlossaryIO.test.ts`).

## 4. Chuẩn hóa nhãn lý do tiếng Việt

- **Decision**: Tạo helper thuần `formatPendingReason(item: Pick<PendingGlossaryItem, 'reason' | 'originalValue'>): string` trong `src/lib/pendingGlossaryReason.ts`:
  - `'Duplicate Chinese'` → `'Trùng chữ Trung với từ đã có'`
  - `'Duplicate Vietnamese'` → `'Trùng nghĩa Việt với từ đã có'`
  - `'Duplicate Both'` → `'Trùng cả chữ Trung và nghĩa Việt'`
  - `'AI trích xuất nghi ngờ hallucinate'` → `'AI trích xuất nghi ngờ nhận diện sai'`
  - Giá trị khác hoặc thiếu → `'Cần rà soát thủ công'`
  - Nếu `item.originalValue` có nội dung (sau `.trim()` không rỗng) → nối thêm `` ` (đang có: «${item.originalValue.trim()}»)` ``.
  - Với dữ liệu cũ thiếu `needsReview`, `item.needsReview === true` đánh giá thành `false`, nên giao diện `ReviewQueuePanel` hiển thị dưới khối "Lọc trùng" cùng nhãn tiếng Việt dễ hiểu thay vì khối cảnh báo AI hallucinate.
- **Rationale**: Tách logic format khỏi hook và UI để dễ unit test, tái sử dụng, và tránh hiển thị chuỗi tiếng Anh thô (`Duplicate Chinese`) cho người dùng cuối.
- **Alternatives considered**:
  - *Inline `switch` ngay trong `useGlossaryState.ts` hoặc `ReviewQueuePanel.tsx`*: Bị loại vì trộn logic trình bày chuỗi vào hook/component và khó kiểm thử độc lập các biến thể đầu vào.

## 5. Xóa hàng loạt bền vững khi bấm "Bỏ qua tất cả"

- **Decision**: Bổ sung `handleDiscardPendingItems(ids: string[])` trong `src/hooks/useProjects.ts` thực hiện lọc một lần `(activeProj.pendingGlossary || []).filter(p => !idSet.has(p.id))`. Phương thức này là **no-op** (không gọi `setProjects`, không gọi `enqueueProjectSave`) khi `ids` rỗng, không tìm thấy `activeProjectId`, hoặc không có mục nào trong `pendingGlossary` khớp `ids`; khi có ít nhất 1 mục bị xóa, cập nhật `projects` + `projectsRef.current` đúng 1 lần và gọi `enqueueProjectSave(updated)` đúng 1 lần. Truyền xuống qua `TabContent` → `GlossaryManager` → `useGlossaryState` (prop `onDiscardPendingItems`). Trong `useGlossaryState`, expose `handleDiscardAllReviewItems`: thu thập đúng tập `id` nằm trong giao `reviewQueue ∩ pendingGlossary` (đúng những mục chờ đã lưu mà người dùng đang thấy trên màn hình), gọi `onDiscardPendingItems(pendingIds)` nếu có (fallback gọi `onDiscardPending` từng `id` nếu prop bulk chưa truyền), đồng thời xóa sạch `dirtyIdsRef` và gọi `setReviewQueue([])`. `ReviewQueuePanel` gọi `handleDiscardAllReviewItems()` sau khi người dùng xác nhận hộp thoại cảnh báo.
- **Rationale**: Đáp ứng mục tiêu hiệu năng khi có hàng trăm mục chờ (1 lần cập nhật state + 1 lần ghi IndexedDB), đảm bảo sau khi xác nhận "Bỏ qua tất cả" và tải lại trang thì huy hiệu biến mất hoàn toàn (`SC-002`).
- **Alternatives considered**:
  - *Lặp `onDiscardPending(id)` trong vòng `for`*: Bị loại vì gọi `setProjects` và `enqueueProjectSave` N lần liên tiếp khi có hàng trăm mục.

## 6. Điều hướng thẳng tới khu vực rà soát từ huy hiệu (US3 / P2)

- **Decision**: Trong `src/components/layout/AppTabBar.tsx`:
  - Tính `pendingCount` bằng số `id` duy nhất trong `activeProject.pendingGlossary`.
  - Trong `onClick` của nút `#tab-glossary`: gọi `onSwitchTab('glossary')`; **chỉ** khi người dùng chuyển từ một tab khác sang tab Từ điển (`activeTab !== 'glossary'`) và `pendingCount > 0`, thử tìm phần tử `#review-queue-section` qua `requestAnimationFrame` tối đa ~10 frame cho tới khi phần tử xuất hiện trong DOM rồi gọi `scrollIntoView?.({ behavior: 'smooth', block: 'start' })`.
- **Rationale**: Chỉ cuộn khi chuyển tab giúp tránh kéo người dùng đang đọc hoặc chỉnh sửa ở giữa bảng từ điển khi bấm lại nút tab hiện tại. Retry ngắn bằng `requestAnimationFrame` khắc phục việc `#review-queue-section` chưa mount kịp ngay ở tick đầu tiên khi panel Từ điển mới lazy-mount qua `visitedTabs`, bởi `scrollY` là dùng chung cho toàn document nên nếu không cuộn thì khu vực rà soát vẫn có thể nằm ngoài khung nhìn.
- **Alternatives considered**:
  - *Thêm `pendingScrollTarget` vào `App` / `TabContent` / `GlossaryManager`*: Bị loại vì tăng độ phức tạp truyền prop qua nhiều tầng không cần thiết cho P2.
  - *Dùng `setTimeout(..., 0)` hoặc cuộn cả khi đang ở tab Từ điển*: Bị loại vì dễ hụt ở lần lazy-mount đầu tiên và gây giật khung nhìn nếu bấm lại tab đang mở.

## 7. Chặn xác nhận khi trùng Hán tự

- **Decision**:
  1. Trong `useGlossaryState.handleAcceptReviewItem`: trước khi gọi `onConfirmPending` hoặc `onAddGlossaryItem`, kiểm tra `glossary.some(g => isHanEquivalent(g.chinese, item.chinese.trim()))` (tái dùng `isHanEquivalent` được export tại `src/lib/sinoNormalize.ts`). Nếu trùng → gọi `showToast({ type: 'warning', message: \`Từ «\${item.chinese.trim()}» đã có trong từ điển chính. Hãy sửa chữ Trung hoặc bấm Loại bỏ.\` })` và `return` sớm (giữ mục trong `reviewQueue`, không xóa khỏi `pendingGlossary`).
  2. Phòng thủ bổ sung ở `useProjects.handleConfirmPendingItem`: kiểm tra tương đương Hán tự trên `activeProj.glossary` trước khi chèn; nếu trùng thì `return prev` (không xóa khỏi `pendingGlossary`, không gọi `enqueueProjectSave`).
- **Rationale**: Khi các mục `Duplicate Chinese/Vietnamese/Both` được hiển thị ra màn hình, nếu không chặn ở bước xác nhận thì `handleConfirmPendingItem` hiện tại sẽ chèn thẳng bản trùng Hán tự vào `glossary`, còn nhánh `onAddGlossaryItem` (mục xung đột nhập tệp) lại bỏ qua im lặng trong khi `handleAcceptReviewItem` vẫn xóa mục khỏi `reviewQueue` gây mất mục. Chặn khi trùng Hán tự và thông báo rõ ràng giúp bảo toàn chất lượng từ điển và ngăn mất mục.
- **Alternatives considered**:
  - *Ghi đè mục đã có trong từ điển chính khi xác nhận*: Người dùng đã từ chối vì thay đổi hành vi ngoài ý muốn và dễ làm mất dữ liệu từ điển chính.
  - *Chặn cả trùng nghĩa tiếng Việt*: Bị loại vì quá chặt (nhiều từ/cụm tiếng Trung khác nhau có thể dịch cùng nghĩa tiếng Việt).

## 8. Bảo toàn metadata khi xác nhận mục chờ

- **Decision**: Trong `useProjects.handleConfirmPendingItem`, khi tạo `GlossaryItem` mới từ `pendingItem`, sao chép thêm `isPinned`, `characterProfile`, và `sourceChapterId` từ `pendingItem` (ưu tiên giá trị trong `override` nếu được truyền); không tự gán `origin`.
- **Rationale**: Tránh làm mất trạng thái ghim, hồ sơ nhân vật và tham chiếu chương nguồn vốn đã được gán trên `PendingGlossaryItem` khi người dùng xác nhận đưa vào từ điển chính.
- **Alternatives considered**:
  - *Chỉ sao chép 5 trường cơ bản như hiện tại*: Bị loại vì làm rụng metadata khi người dùng duyệt từ hàng chờ.

## 9. Reset state rà soát khi đổi dự án (`projectId`)

- **Decision**: Thêm `useEffect` theo `[projectId]` trong `useGlossaryState` (bỏ qua lần mount đầu bằng ref lưu `prevProjectId`) để reset `reviewQueue` về `[]`, xóa sạch `syncedPendingIdsRef.current` và `dirtyIdsRef.current` trước khi đồng bộ lại từ `pendingGlossary` của dự án mới.
- **Rationale**: `MemoGlossaryManager` trong `src/components/layout/TabContent.tsx` không gắn `key` theo `projectId`, nên khi chuyển dự án thì `useGlossaryState` vẫn giữ nguyên state `reviewQueue`, chỉnh sửa dở và mục xung đột nhập tệp tạm của dự án cũ — có thể làm rò rỉ hiển thị hoặc ghi nhầm dữ liệu giữa hai dự án.
- **Alternatives considered**:
  - *Gắn `key={activeProject.id}` lên `MemoGlossaryManager`*: Bị loại vì làm remount toàn bộ cây component và mất cả trạng thái bộ lọc/UI khác ngoài phạm vi cần thiết.

## 10. Rủi ro hiện hữu ngoài phạm vi feature 176

- **Ghi đè từ snapshot cũ / mutate trực tiếp ref trong tiến trình nền**:
  - `src/hooks/useWorkspaceState.ts` (các dòng 639, 711, 820) ghép `pendingGlossary` dựa trên `activeProject` trong closure.
  - `src/hooks/useGlossaryScan.ts` (dòng 366) gán trực tiếp lên `projectRef.current.pendingGlossary`.
  - Nếu người dùng bấm "Loại bỏ" hoặc "Bỏ qua tất cả" đúng lúc một tiến trình quét hoặc dịch nền đang chạy và ghi đè bằng snapshot cũ, các mục đã loại bỏ có thể xuất hiện lại. Vấn đề concurrency này nằm ngoài phạm vi feature 176 và nên tách thành một feature riêng nếu cần khắc phục triệt để.
- **Trùng nội dung khác `id`**: Các mục chờ tạo ra từ nhiều lần quét có cùng chữ Trung nhưng khác `id` vẫn được giữ và đếm thành nhiều mục riêng; không gộp tự động trong feature 176.
