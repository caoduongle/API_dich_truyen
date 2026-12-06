# Data Model: Sửa huy hiệu "chờ" của Từ điển hiển thị số mục chờ duyệt không thấy được

**Feature**: `176-fix-glossary-pending-badge` | **Date**: 2026-12-06

## 1. Existing Persistent Entities (Không thay đổi schema)

### `PendingGlossaryItem` (`src/types.ts`)

Đại diện cho một thuật ngữ đang nằm trong hàng chờ duyệt của dự án (`StoryProject.pendingGlossary`).

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | Định danh duy nhất của mục chờ |
| `chinese` | `string` | Yes | Từ/cụm chữ Trung gốc |
| `pinyin` | `string` | Yes | Phiên âm Hán-Việt |
| `vietnamese` | `string` | Yes | Nghĩa tiếng Việt đề xuất |
| `type` | `GlossaryType` | Yes | Phân loại (`character`, `location`, `term`, `phrase`, `other`) |
| `note` | `string` | Yes | Ghi chú ngữ cảnh / vai trò |
| `reason` | `'Duplicate Chinese' \| 'Duplicate Vietnamese' \| 'Duplicate Both' \| 'AI trích xuất nghi ngờ hallucinate'` | Yes | Nguyên nhân bị chặn vào hàng chờ |
| `originalValue` | `string` | No | Giá trị đã tồn tại trong từ điển chính dùng để đối chiếu |
| `importedAt` | `string` | Yes | Thời điểm (ISO string) mục được đưa vào hàng chờ |
| `needsReview` | `boolean` | No | `true` nếu cần kiểm tra tay vị trí trong chương gốc; dữ liệu cũ có thể thiếu (coi như `false`) |
| `sourceChapterId` | `string` | No | ID chương nguồn phục vụ tìm ngữ cảnh/gợi ý cụm từ |
| `isPinned` | `boolean` | No | Cờ ghim thuật ngữ |
| `characterProfile` | `CharacterProfile` | No | Hồ sơ nhân vật (nếu `type === 'character'`) |

### `GlossaryItem` (`src/types.ts`)

Thực thể từ điển chính của dự án (`StoryProject.glossary`). Không thay đổi trường hay cấu trúc lưu trữ.

## 2. View-Model State

### `ReviewQueueEntry` (`GlossaryItem & { reason: string }`)

Phần tử hiển thị trong `reviewQueue` của `useGlossaryState` và `ReviewQueuePanel`:

- **Nguồn `pending` (bền vững)**: Nạp từ `activeProject.pendingGlossary`. Trường `reason` được tạo qua `formatPendingReason(item)`, trường `needsReview` chuẩn hóa thành `item.needsReview === true`, và `id` được ghi nhận trong `syncedPendingIdsRef` để phân biệt với mục tạm thời.
- **Nguồn `import` (tạm theo phiên)**: Phát sinh khi người dùng nhập cẩm nang với chiến lược `review`. Không nằm trong `pendingGlossary`, chỉ tồn tại trong `reviewQueue` phiên hiện tại.
- **Theo dõi chỉnh sửa cục bộ (`dirtyIdsRef`) & vòng đời theo dự án**: `dirtyIdsRef` lưu tập `id` đã bị người dùng sửa trong `handleUpdateReviewItem` (xóa khỏi tập khi xác nhận, loại bỏ, bỏ qua tất cả, hoặc đổi dự án). Mục còn tồn tại trong `pendingGlossary` nhưng chưa nằm trong `dirtyIdsRef` sẽ được đồng bộ làm mới khi dữ liệu nguồn thay đổi; mục đã nằm trong `dirtyIdsRef` giữ nguyên bản đang chỉnh sửa. Khi `projectId` thay đổi, `reviewQueue`, `syncedPendingIdsRef`, và `dirtyIdsRef` đều được reset sạch trước khi nạp dữ liệu dự án mới.

## 3. Invariants & Validation Rules

1. **Badge count invariant (mục chờ đã lưu)**:
   `badgeCount = countUniqueIds(activeProject.pendingGlossary || [])`.
   Khi `badgeCount === 0`, huy hiệu trên tab Từ điển không hiển thị.
2. **Completeness invariant (mục chờ đã lưu)**:
   Sau mỗi chu kỳ đồng bộ của `useGlossaryState`, với mọi `p ∈ pendingGlossary`, luôn tồn tại đúng 1 phần tử `r ∈ reviewQueue` có `r.id === p.id`. (Các mục nhập tệp tạm trong phiên có thể xuất hiện thêm trong `reviewQueue` nhưng không tính vào huy hiệu).
3. **Conservation invariant (SC-004)**:
   Với tập mục chờ ban đầu `P₀` (không có thêm mục nền mới):
   `|confirmed| + |discarded| + |remaining| === |P₀|`.
4. **Backward compatibility**:
   Mục chờ thiếu `needsReview` hoặc thiếu `originalValue` hoặc có `reason` không thuộc 4 giá trị chuẩn vẫn hiển thị hợp lệ với `needsReview: false` và nhãn fallback `'Cần rà soát thủ công'`.
5. **No Han-equivalent duplicate on confirm**:
   Không có hai mục từ điển chính tương đương Hán tự (theo `isHanEquivalent`) được tạo thêm thông qua luồng xác nhận từ hàng chờ.

## 4. State Transitions

```text
[PendingGlossaryItem in StoryProject.pendingGlossary]
   │
   ├──(Người dùng bấm "Xác nhận từ" khi chữ Trung tương đương Hán tự với mục đã có trong glossary)
   │     └──► Chặn thao tác + hiển thị thông báo cảnh báo
   │          + Giữ nguyên mục trong StoryProject.pendingGlossary và reviewQueue
   │
   ├──(Người dùng bấm "Xác nhận từ" với chinese & vietnamese hợp lệ và không trùng Hán tự)
   │     └──► Thêm GlossaryItem (kèm isPinned, characterProfile, sourceChapterId nếu có) vào StoryProject.glossary
   │          + Xóa id khỏi StoryProject.pendingGlossary
   │          + Gỡ khỏi reviewQueue và dirtyIdsRef
   │
   ├──(Người dùng bấm "Loại bỏ")
   │     └──► Xóa id khỏi StoryProject.pendingGlossary
   │          + Gỡ khỏi reviewQueue và dirtyIdsRef
   │
   └──(Người dùng bấm "Bỏ qua tất cả" → Đồng ý xác nhận)
         └──► Xóa toàn bộ các id thuộc (reviewQueue ∩ pendingGlossary) khỏi StoryProject.pendingGlossary (1 lần lưu)
              + Làm trống reviewQueue và dirtyIdsRef
```

## 5. Migration & Rollback Impact

- **Migration**: Không yêu cầu migration IndexedDB hoặc dữ liệu dự án; dữ liệu hiện có đọc trực tiếp.
- **Rollback**: Revert thay đổi mã nguồn ở hook/lib/component; không ảnh hưởng tới dữ liệu đã lưu trong IndexedDB hay Google Drive bundle.
