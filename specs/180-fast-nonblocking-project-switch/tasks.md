# Tasks: Chuyển đổi bộ truyện mượt mà, không đơ giao diện

**Input**: Design documents from `/specs/180-fast-nonblocking-project-switch/`

**Prerequisites**: [plan.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/180-fast-nonblocking-project-switch/plan.md) (required), [spec.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/180-fast-nonblocking-project-switch/spec.md) (required), [research.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/180-fast-nonblocking-project-switch/research.md), [data-model.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/180-fast-nonblocking-project-switch/data-model.md), [contracts/project-switch-hydration.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/180-fast-nonblocking-project-switch/contracts/project-switch-hydration.md), [quickstart.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/180-fast-nonblocking-project-switch/quickstart.md)

**Tests**: Bổ sung unit tests và integration tests tương ứng theo [quickstart.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/180-fast-nonblocking-project-switch/quickstart.md) và baseline quality gates bắt buộc trong `AGENTS.md`.

**Organization**: Các tác vụ được tổ chức theo từng User Story (`US1`, `US2`, `US3`) để có thể triển khai và kiểm chứng độc lập, lồng ghép sẵn 6 khuyến nghị kỹ thuật từ phiên rà soát plan trước khi sửa mã nguồn.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Có thể thực hiện song song (khác tệp, không phụ thuộc tác vụ chưa xong)
- **[Story]**: Nhãn User Story tương ứng (`US1`, `US2`, `US3`) — chỉ dùng ở các pha User Story
- Mọi tác vụ đều ghi rõ đường dẫn tệp chính xác

## Path Conventions

- **Pure Client-Side SPA (Single Project)**: `src/` (services, hooks, components) và `specs/180-fast-nonblocking-project-switch/` ở thư mục gốc repository

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Đồng bộ các bổ sung kỹ thuật từ phiên rà soát vào tài liệu thiết kế và xác nhận baseline test trước khi chỉnh sửa `src/`

- [X] T001 Synchronize the 6 pre-implementation engineering review safeguards (functional merge commit, 200ms settle delay, exclusive-section delete guard, `loadedKeyRef` deduplication, hidden-tab `filteredGlossary`/reset gating, and `MemoProjectList` `useCallback` + `loadedChapter` clearing) into `specs/180-fast-nonblocking-project-switch/contracts/project-switch-hydration.md` and `specs/180-fast-nonblocking-project-switch/plan.md`
- [X] T002 Run baseline regression tests on affected modules (`npx vitest run src/services/translation/__tests__/defectClassifier.test.ts src/hooks/__tests__/useProjects.test.ts src/hooks/__tests__/useGlossaryState.test.ts`) before editing `src/`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Tầng xử lý đánh giá & khởi tạo danh sách rà soát nhẹ, chia lô bất đồng bộ (không quét OpenCC/toàn từ điển) làm nền cho các câu chuyện người dùng

**⚠️ CRITICAL**: Phải hoàn tất pha này trước khi triển khai các User Story sử dụng đường đi khởi tạo mới

- [X] T003 Implement `needsChapterLoadForReviewHydration` and extract lightweight `evaluateLegacyChapterForReview` (stored `qaIssues` + `checkChapterTitleIntegrity` + `checkStructureParityIssues` + `classifyChapterDefect`, zero glossary/OpenCC checks) in `src/services/translation/defectClassifier.ts`
- [X] T004 Update synchronous `hydrateLegacyReviewQueueFromChapters` to delegate to `evaluateLegacyChapterForReview` (preserving existing signature) and add chunked async `hydrateLegacyReviewQueueFromChaptersAsync` (`chunkSize = 25`, `AbortSignal`, injectable `yieldToMain`, returning `{ reviewQueue, severeFailedIds, completed }`) in `src/services/translation/defectClassifier.ts`
- [X] T005 [P] Add unit tests for `needsChapterLoadForReviewHydration`, lightweight hydration preserving severe/local/title/Han/parity defects without glossary/OpenCC rescanning, and `hydrateLegacyReviewQueueFromChaptersAsync` multi-chunk completion and mid-flight `AbortSignal` cancellation in `src/services/translation/__tests__/defectClassifier.test.ts`

**Checkpoint**: Nền tảng đánh giá/khởi tạo nhẹ và chia lô bất đồng bộ đã sẵn sàng; các User Story có thể triển khai tiếp theo

---

## Phase 3: User Story 1 - Chuyển đổi bộ truyện tức thì và không đơ giao diện (Priority: P1) 🎯 MVP

**Goal**: Khi người dùng chọn chuyển sang bộ truyện khác (kể cả truyện 500–700 chương và 4.000+ mục từ điển), giao diện bộ truyện mới phản hồi tức thì (`< 300ms`), không bị treo do tab Từ điển ẩn chạy lại lọc/kiểm tra sức khỏe từ điển hoặc do cập nhật trạng thái đồng bộ cản trở frame tương tác.

**Independent Test**: Chuẩn bị thư viện gồm nhiều bộ truyện cỡ lớn (cả đã dịch và chưa dịch với 4.000+ từ điển), mở qua tab Từ điển rồi đổi truyện và kiểm chứng chuyển đổi `< 300ms`, không gọi lại `computeGlossaryHealth` / `filteredGlossary` khi tab đang ẩn, và `loadedChapter`/`pendingHighlightIntent` cũ được dọn sạch.

### Implementation & Tests for User Story 1

- [X] T006 [US1] Wrap `handleSelectProjectAndSwitch` and `handleCreateProjectAndSwitch` in `useCallback`, wrap `handleSelectProject` inside `React.startTransition`, clear stale `loadedChapter` and `pendingHighlightIntent` on project switch, and pass `isActive={activeTab === 'glossary'}` to `MemoGlossaryManager` in `src/components/layout/TabContent.tsx`
- [X] T007 [P] [US1] Accept optional `isActive?: boolean` prop (default `true`) in `GlossaryManager` and forward it to `useGlossaryState` in `src/components/GlossaryManager.tsx`
- [X] T008 [US1] Gate `computeGlossaryHealth` (return stable `EMPTY_HEALTH_REPORT`) and `filteredGlossary` (return stable `EMPTY_GLOSSARY`) when `isActive` is `false`, short-circuit `selectedIds` pruning when empty, reset `selectedItem`/`editingId`/`selectedIds`/`healthFilter`/`showDuplicatePanel`/`showMergeHanPanel` on `projectId` change, and pass `enabled = isActive && (Boolean(selectedItem) || showDuplicatePanel)` to `useGlossaryContextSearch` in `src/hooks/useGlossaryState.ts`
- [X] T009 [P] [US1] Add unit tests verifying `isActive = false` skips `computeGlossaryHealth` and heavy filtering and `projectId` changes reset transient glossary UI state while preserving existing default tests in `src/hooks/__tests__/useGlossaryState.test.ts`

**Checkpoint**: At this point, User Story 1 should be fully functional and testable independently

---

## Phase 4: User Story 2 - Khởi tạo danh sách rà soát cho truyện cũ nhẹ nhàng ở nền, không lặp lại (Priority: P1)

**Goal**: Khởi tạo `reviewQueue` cho bộ truyện cũ nhẹ nhàng ở nền sau settle delay `200ms` (bỏ qua đọc chương nếu tiến độ dịch `0%` và không có `failedIds`), hủy sạch khi chuyển đi giữa chừng để quay lại vẫn hoàn tất được, bảo vệ ghi đồng thời & xóa dự án, và ghi nhớ hoàn tất (kể cả `reviewQueue: []`) để không quét lại từ lần mở thứ hai trở đi.

**Independent Test**: Kiểm chứng bằng integration test React thật trên jsdom với các kịch bản: truyện 0% dịch hoàn tất `reviewQueue: []` không đọc DB, truyện đang hydrate bị hủy giữa chừng và quay lại hoàn tất, truy cập lại truyện đã hydrate (`reviewQueue: []` hoặc có mục) không đọc lại DB, chỉnh sửa song song không bị mất và bỏ qua lưu nếu đang trong exclusive delete section.

### Implementation & Tests for User Story 2

- [X] T010 [US2] Refactor the legacy `reviewQueue` hydration effect in `src/hooks/useProjects.ts` to depend only on primitive `activeProjectId` and `activeProjectNeedsReviewHydration`, defer start by a 200ms settle timer, cancel via `AbortController`, short-circuit 0-translated projects via `needsChapterLoadForReviewHydration` without calling `getChaptersByProjectFromDB`, run `hydrateLegacyReviewQueueFromChaptersAsync`, guard `enqueueProjectSave` with `!controller.signal.aborted` and `!isProjectInExclusiveSection(targetId)`, functionally merge only `reviewQueue` (and `translationQueueState.failedIds`) into latest state after successful save without overwriting concurrent user edits, remove premature `hydratedReviewProjectIdsRef` lock-out, and stay compatible with the custom React mock in `src/hooks/__tests__/useProjects.test.ts`
- [X] T011 [P] [US2] Create real-React jsdom integration tests covering 0-translated fast path, chunked hydration with zero revisit rescanning, abort-and-retry on mid-hydration switch, concurrent user edit preservation during `enqueueProjectSave`, and skipping save when `isProjectInExclusiveSection` is active in `src/hooks/__tests__/useProjectsSwitch.test.ts`

**Checkpoint**: At this point, User Stories 1 AND 2 should both work independently

---

## Phase 5: User Story 3 - Chuyển nhanh liên tiếp giữa nhiều truyện và nhiều phân vùng làm việc vẫn mượt mà (Priority: P2)

**Goal**: Khi chuyển nhanh liên tiếp qua 3–4 bộ truyện sau khi đã mở qua Từ điển / Lịch sử / Dịch tự động, không có request DB dư thừa hay kết quả trễ nào ghi đè chéo bộ truyện, không đọc lặp khi bật/tắt sidebar trên cùng truyện, và khôi phục queue O(N).

**Independent Test**: Kiểm chứng `useGlossaryContextSearch` không gọi `getChaptersByProjectFromDB` khi `enabled = false`, không đọc lại DB khi mở lại sidebar trên cùng phiên `(projectId, chapters)` nhờ `loadedKeyRef`, reset ngay khi `projectId` đổi và loại bỏ kết quả trễ từ truyện cũ; `useTranslationProcess` dùng `Set` cho `queueIds`.

### Implementation & Tests for User Story 3

- [X] T012 [P] [US3] Add optional `enabled = true` parameter, `loadedKeyRef` deduplication per `(projectId, chapters)` version, immediate `fullChapters`/`searchContextMatches` reset on `projectId` change, and async cancellation guard against stale cross-project overwrites in `src/hooks/useGlossaryContextSearch.ts`
- [X] T013 [P] [US3] Replace O(N²) `queueIds.includes(c.id)` lookup with a `Set` during `translationQueueState` reconstruction on project switch in `src/hooks/useTranslationProcess.ts`
- [X] T014 [P] [US3] Create unit tests verifying lazy loading when `enabled = false`, single DB read across sidebar toggles via `loadedKeyRef`, immediate reset on `projectId` change, and out-of-order async DB responses never overwriting the active project in `src/hooks/__tests__/useGlossaryContextSearch.test.ts`

**Checkpoint**: All user stories should now be independently functional

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Xác nhận toàn bộ quality gates bắt buộc (`lint`, `test`, `build`), kiểm tra giới hạn schema/UI copy và chạy kịch bản thực tế theo `quickstart.md`

- [X] T015 Run mandatory quality gates (`npm run lint`, `npm test`, `npm run build`) and verify via `git diff --stat` that `src/types.ts`, `src/services/db.ts`, and Vietnamese UI copy remain untouched across repository root
- [ ] T016 Execute runtime/browser validation scenarios from `specs/180-fast-nonblocking-project-switch/quickstart.md` (large translated & untranslated novel switches, 4 rapid switches in `< 3s` across opened tabs, revisit non-rescan verification) *(automated Vitest/jsdom equivalents verified; live browser DevTools verification on real IndexedDB dataset pending user runtime check)*

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: Không phụ thuộc — bắt đầu ngay (`T001` đồng bộ 6 điểm rà soát vào `plan.md` & `contracts/`, `T002` chạy test baseline).
- **Foundational (Phase 2)**: Phụ thuộc hoàn tất Phase 1 (`T003` → `T004`, và `T005 [P]`). Chặn hoàn toàn **US2**, nhưng **US1** (`T006`, `T007`) chỉ sửa UI/gating nên vẫn song song được sau Phase 1 nếu muốn.
- **User Story 1 (Phase 3 - P1 🎯 MVP)**: Có thể chạy sau Phase 1 (`T007` song song với `T006`/`T008`; `T008` nhận `isActive` và gọi `useGlossaryContextSearch`; `T009 [P]` kiểm thử `useGlossaryState`).
- **User Story 2 (Phase 4 - P1)**: Phụ thuộc Phase 2 (`T003`, `T004`). `T010` tích hợp vào `useProjects.ts`; `T011 [P]` viết integration tests trong `useProjectsSwitch.test.ts`.
- **User Story 3 (Phase 5 - P2)**: Có thể chạy ngay sau Phase 1 (khác tệp hoàn toàn: `useGlossaryContextSearch.ts`, `useTranslationProcess.ts`, `useGlossaryContextSearch.test.ts`), lưu ý giữ tương thích signature tham số thứ 4 `enabled = true` với `T008`.
- **Polish (Phase 6)**: Phụ thuộc toàn bộ `T001`–`T014` hoàn tất (`T015` chạy gates trước, `T016` xác minh trình duyệt theo `quickstart.md`).

### User Story Dependencies

- **User Story 1 (P1)**: Độc lập hoàn toàn với US2 và US3 (không phụ thuộc thay đổi `defectClassifier.ts` hay `useProjects.ts`).
- **User Story 2 (P1)**: Phụ thuộc Phase 2 (`defectClassifier.ts`), độc lập với US1 và US3.
- **User Story 3 (P2)**: Độc lập với US1/US2; phối hợp qua tham số tùy chọn `enabled = true` với `useGlossaryState.ts` (`T008`).

### Parallel Opportunities

- Sau khi `T001`–`T002` xong: `T003` (Foundational), `T007` (`GlossaryManager.tsx`), `T012` (`useGlossaryContextSearch.ts`), và `T013` (`useTranslationProcess.ts`) ở các tệp hoàn toàn tách biệt nên chạy song song được.
- Nhóm test mới/bổ sung (`T005`, `T009`, `T011`, `T014`) nằm ở các file test riêng biệt nên có thể viết song song theo từng pha tương ứng.

---

## Parallel Example: Foundational & Cross-Story Independent Files

```bash
# Sau khi hoàn tất T001-T002, có thể chạy song song trên các tệp độc lập:
Task: "T003 Implement needsChapterLoadForReviewHydration and evaluateLegacyChapterForReview in src/services/translation/defectClassifier.ts"
Task: "T007 Accept optional isActive?: boolean prop in src/components/GlossaryManager.tsx"
Task: "T012 Add enabled/loadedKeyRef/cancellation guard in src/hooks/useGlossaryContextSearch.ts"
Task: "T013 Replace O(N²) queueIds.includes(c.id) with Set in src/hooks/useTranslationProcess.ts"
```

---

## Implementation Strategy

### MVP First (Phase 1 → Phase 3: User Story 1, hoặc gộp với Phase 2+4 cho trọn bộ P1)

1. Hoàn tất Phase 1 (`T001`–`T002`): đồng bộ 6 điểm rà soát và giữ baseline xanh.
2. Hoàn tất Phase 3 (`T006`–`T009`): triệt tiêu giật/đơ do `TabContent` + tab `Từ Điển` ẩn và thêm `startTransition` khi chuyển truyện (MVP UI responsiveness).
3. Hoàn tất Phase 2 + Phase 4 (`T003`–`T005`, `T010`–`T011`): triệt tiêu nguyên nhân chính gây treo máy trên `useProjects` + `defectClassifier` cho cả truyện 0% dịch lẫn truyện cũ hàng trăm chương.

### Incremental Delivery

1. Setup + Foundational (`T001`–`T005`) → Nền tảng hydration nhẹ, chunked và có `AbortSignal` sẵn sàng.
2. User Story 1 (`T006`–`T009`) → Giao diện chuyển truyện mượt, tab ẩn không chạy nặng.
3. User Story 2 (`T010`–`T011`) → Hydration nền không lặp lại, an toàn hủy/xóa/sửa đồng thời.
4. User Story 3 (`T012`–`T014`) → Hết race condition & đọc lặp ở `useGlossaryContextSearch`, khôi phục queue O(N).
5. Polish (`T015`–`T016`) → `npm run lint`, `npm test`, `npm run build` xanh toàn bộ và kiểm chứng trình duyệt.

---

## Notes

- `[P]` = khác tệp, không phụ thuộc tác vụ đang dang dở.
- Giữ nguyên chữ ký cũ của `hydrateLegacyReviewQueueFromChapters`, `useGlossaryState` (`isActive = true`), `useGlossaryContextSearch` (`enabled = true`), và `GlossaryManager` (`isActive = true`) để tương thích 100% với các caller/test hiện hữu.
- Khi triển khai `T010` trong `src/hooks/useProjects.ts`, tuyệt đối không import `startTransition` và không đọc `useRef` mới ngoài `useEffect` để giữ nguyên 100% tương thích với mock `'react'` trong `src/hooks/__tests__/useProjects.test.ts`.
