# Research & Architecture Decisions: Chuyển đổi bộ truyện mượt mà, không đơ giao diện

**Feature**: `180-fast-nonblocking-project-switch`  
**Date**: 2026-12-16  
**Spec**: [spec.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/180-fast-nonblocking-project-switch/spec.md)

## Verified Root-Cause Findings in Repository

1. **Synchronous OpenCC + Full-Glossary Rescan on Project Switch** (`src/hooks/useProjects.ts` L149–195, `src/services/translation/defectClassifier.ts` L544–652):
   - Khi chuyển sang bộ truyện cũ có `reviewQueue === undefined`, `useProjects` gọi `getChaptersByProjectFromDB(targetId)` rồi chạy đồng bộ `hydrateLegacyReviewQueueFromChapters`.
   - Bên trong `hydrateLegacyReviewQueueFromChapters`, mỗi chương đã dịch gọi `runDeterministicTranslationChecks({ ..., glossary, includeStructureParity: true })`, kích hoạt cả `checkGlossaryCompliance` lẫn `checkCharacterPronounConsistency`. Cả hai đều gọi `selectRelevantGlossary` → `resolveGlossaryConflicts(glossary)` → `canonicalizeHan` (`opencc-js`) trên toàn bộ bảng từ điển (`2.535`–`4.186` mục) cho từng chương trong 1 tick JS duy nhất (~1,65 triệu lần gọi OpenCC với bộ truyện 325 chương đã dịch và 2.535 từ điển).
   - Với truyện chưa dịch (`0/674` chương, `4.186` từ điển), `useProjects` vẫn đọc toàn bộ 674 bản ghi `Chapter` từ IndexedDB dù `ChapterMetadata` đã cho biết 0 chương dịch và `failedIds` rỗng.
   - `hydratedReviewProjectIdsRef.current.add(activeProject.id)` được ghi trước khi hydrate xong, khiến việc rời truyện giữa chừng làm truyện đó không bao giờ được hydrate hoàn tất khi quay lại. Effect đồng thời phụ thuộc vào object `activeProject` thay vì các giá trị nguyên thủy (`activeProjectId`, `activeProjectNeedsReviewHydration`).

2. **Hidden Visited Tab Work & Uncancelled Race Condition** (`src/components/layout/TabContent.tsx`, `src/hooks/useGlossaryState.ts`, `src/hooks/useGlossaryContextSearch.ts`):
   - Khi người dùng đã từng mở tab Từ điển (`visitedTabs.has('glossary')`), `MemoGlossaryManager` tiếp tục được mount ở trạng thái ẩn (`className="hidden"`).
   - Mỗi lần đổi truyện, `useGlossaryState` ẩn vẫn chạy đồng bộ `useMemo(() => computeGlossaryHealth(glossary), [glossary])` → `resolveGlossaryConflicts` → OpenCC `canonicalizeHan` trên 4.186 mục từ điển.
   - `useGlossaryContextSearch` luôn gọi `getChaptersByProjectFromDB(projectId)` mỗi khi `projectId` hoặc `chapters` thay đổi dù tab đang ẩn và người dùng không mở mục chi tiết hay `DuplicatePanel`, đồng thời thiếu guard hủy khi `projectId` thay đổi nên kết quả truyện cũ có thể ghi đè `fullChapters` của truyện mới.
   - `handleSelectProjectAndSwitch` trong `TabContent.tsx` gọi `handleSelectProject(id)` đồng bộ trong khi `onSwitchTab('translate')` dùng `startTransition`.

3. **Minor O(N²) Lookup & React Unit-Test Constraint** (`src/hooks/useTranslationProcess.ts`, `src/hooks/__tests__/useProjects.test.ts`):
   - `useTranslationProcess.ts` (L126) dùng `queueIds.includes(c.id)` khi dựng `reconstructedQueue`, dễ chuyển thành `new Set(queueIds)` O(N).
   - `src/hooks/__tests__/useProjects.test.ts` mock `'react'` chỉ với `useState`, `useEffect`, `useCallback`, `useMemo`, `useRef` (không có `startTransition`, và `useRef` dùng chung 1 biến `refCurrent`). Vì vậy `useProjects.ts` không được import `startTransition` trực tiếp hoặc thêm `useRef` đọc ngoài `useEffect`.

---

## Decisions

### R1 — Lightweight Switch Hydration (Exclude Glossary/OpenCC Rescan During Switch)

- **Decision**: Thay `runDeterministicTranslationChecks` bên trong `hydrateLegacyReviewQueueFromChapters` (và phiên bản async) bằng đánh giá nhẹ theo từng chương gồm: giữ nguyên `chap.qaIssues` đã lưu + `checkChapterTitleIntegrity` + `checkStructureParityIssues` + `classifyChapterDefect`. Toàn bộ bước kiểm tra từ điển và xưng hô chuyên sâu (`checkGlossaryCompliance`, `checkCharacterPronounConsistency`, `runDeterministicTranslationChecks`) chỉ chạy trong các luồng dịch thuật và rà soát/kiểm định chủ động (`FR-003`, `FR-004`).
- **Rationale**: Loại bỏ hàng triệu lời gọi OpenCC đồng bộ khi chuyển truyện cũ mà vẫn bảo toàn 100% vấn đề QA đã lưu (`qaIssues`), bản dịch rỗng, sót chữ Hán, thiếu/thừa đoạn và lỗi tiêu đề chương (theo đúng `defectClassifier.test.ts` hiện có và `FR-010`).
- **Alternatives considered**:
  - Cache OpenCC theo từng mục từ điển trong RAM: vẫn O(số chương × số đoạn × số mục từ điển) khi chuyển truyện và trái với `FR-003`/`FR-004`.
  - Đẩy quét từ điển sang Web Worker khi đổi truyện: tăng độ phức tạp đóng gói/truyền dữ liệu nhưng vẫn chạy quét từ điển toàn cục không cần thiết lúc vừa chọn truyện.

### R2 — Chunked Cooperative Async Hydration + 0-Translated Fast Path

- **Decision**: Bổ sung helper `needsChapterLoadForReviewHydration(chaptersMeta, existingFailedIds)` để bỏ qua hoàn toàn `getChaptersByProjectFromDB` khi mọi chương đều ở trạng thái `not_started` và `existingFailedIds` rỗng (lưu thẳng `reviewQueue: []`). Với các truyện thực sự có chương đã dịch hoặc `failedIds` cũ, bổ sung `hydrateLegacyReviewQueueFromChaptersAsync` xử lý từng lô `25` chương và nhường vòng lặp sự kiện (`setTimeout(..., 0)`) giữa các lô với hỗ trợ `AbortSignal`, đồng thời trì hoãn khởi chạy qua một tick sau khi chuyển truyện để ưu tiên render/paint giao diện mới (`FR-001`, `FR-002`, `FR-005`).
- **Rationale**: Bảo đảm thời gian phản hồi giao diện sau khi chọn truyện mới `< 300ms` (`SC-001`) và không đóng băng trình duyệt (`SC-002`) ngay cả với truyện 500–1.000 chương và 4.000+ từ điển, không cần thêm package ngoài (`Constitution Principle II`).
- **Alternatives considered**:
  - Chỉ dùng `requestIdleCallback`: không đồng nhất trên mọi trình duyệt/Safari/jsdom và có thể bị trì hoãn vô hạn nếu người dùng thao tác liên tục; yield macrotask `setTimeout(..., 0)` theo lô nhỏ 25 chương hoạt động ổn định trên cả browser và Vitest.

### R3 — Cancellation-Safe Retryable Completion Semantics Without Schema Changes

- **Decision**: Sử dụng chính `StoryProject.reviewQueue !== undefined` làm dấu hiệu bền vững duy nhất phân biệt "chưa khởi tạo" (`undefined`) với "đã khởi tạo xong" (`ChapterReviewEntry[]`, kể cả mảng rỗng `[]`). Gỡ bỏ việc đánh dấu `hydratedReviewProjectIdsRef.current.add(id)` trước khi hoàn tất; dùng `AbortController` cho mỗi lượt `useEffect` với dependency nguyên thủy `[activeProjectId, activeProjectNeedsReviewHydration, setProjects]` và kiểm tra `signal.aborted` trước/sau `getChaptersByProjectFromDB`, giữa từng chunk, trước `enqueueProjectSave` và trước `setProjects` (`FR-006`, `FR-007`, `FR-008`).
- **Rationale**: Tuân thủ tuyệt đối `Constitution Principle IV` (không sửa `src/types.ts` và schema IndexedDB). Nếu người dùng rời truyện A khi đang hydrate dở, `reviewQueue` vẫn là `undefined` nên khi quay lại truyện A ở lần sau hệ thống sẽ tiếp tục hoàn tất sạch sẽ; một khi đã lưu `reviewQueue` (kể cả `[]`), các lần quay lại sau không bao giờ quét lại (`SC-004`).
- **Alternatives considered**:
  - Thêm cờ mới `reviewQueueHydrated?: boolean` vào `StoryProject` và IndexedDB: không cần thiết vì `reviewQueue === undefined` vs `Array.isArray(reviewQueue)` đã biểu diễn đầy đủ 2 trạng thái mà không phá vỡ `src/types.ts`.

### R4 — Active-Gated Hidden Tabs & Lazy Glossary Context Loading

- **Decision**: Truyền prop tùy chọn `isActive = true` từ `TabContent.tsx` (`isActive={activeTab === 'glossary'}`) xuống `MemoGlossaryManager` → `useGlossaryState`. Khi `!isActive`: (1) `useGlossaryState` trả về hằng số `EMPTY_HEALTH_REPORT` thay vì chạy `computeGlossaryHealth(glossary)` trên hàng nghìn mục từ điển; (2) `useGlossaryContextSearch` nhận `enabled = isActive && (Boolean(selectedItem) || showDuplicatePanel)` để chỉ nạp `getChaptersByProjectFromDB` khi tab Từ điển thực sự hiển thị và người dùng cần ngữ cảnh tìm kiếm; (3) `useGlossaryContextSearch` reset `fullChapters` / `searchContextMatches` ngay khi `projectId` đổi và dùng cờ `cancelled` cho tác vụ async; (4) `useGlossaryState` xóa `selectedItem`, `showDuplicatePanel`, `showMergeHanPanel` khi `projectId` đổi (`FR-008`, `FR-009`).
- **Rationale**: Triệt tiêu hoàn toàn hiện tượng chạy lại OpenCC health check cho 4.186 từ điển và tải lại 674 chương từ IndexedDB ở tab Từ điển đang ẩn mỗi lần đổi truyện, đồng thời bịt lỗ hổng race condition ghi đè `fullChapters` từ truyện cũ sang truyện mới. Giá trị mặc định `isActive = true` giúp toàn bộ unit test hiện có của `useGlossaryState` giữ nguyên hành vi mà không cần sửa test cũ.
- **Alternatives considered**:
  - Unmount toàn bộ các tab không hoạt động khi chuyển tab: sẽ làm mất trạng thái tiến trình UI đang theo dõi trong `AutoTranslator` hoặc bộ lọc/cuộn đang làm việc; giữ mount nhưng chặn tính toán nặng khi ẩn an toàn và mượt mà hơn.

### R5 — Interruptible Project Switching & Existing Test Harness Compatibility

- **Decision**: Bao bọc `handleSelectProject(id)` bên trong `React.startTransition` trong `handleSelectProjectAndSwitch` tại `src/components/layout/TabContent.tsx` (đồng bộ với `startTransition(() => setActiveTab(...))` hiện có ở `App.tsx`), giữ `useProjects.ts` không import `startTransition` và không đọc ref mới ngoài `useEffect` để tương thích 100% với mock `'react'` tùy biến trong `src/hooks/__tests__/useProjects.test.ts`. Ngoài ra tối ưu `queueIds.includes(c.id)` thành `new Set(queueIds)` trong `src/hooks/useTranslationProcess.ts`.
- **Rationale**: Cho phép React 19 ngắt các render nặng ở nền khi người dùng bấm đổi liên tiếp 3–4 bộ truyện trong vài giây mà không làm gãy bất kỳ test hiện hữu nào; bổ sung test tích hợp với React thật trong file mới `src/hooks/__tests__/useProjectsSwitch.test.ts`.
- **Alternatives considered**:
  - Sửa lại mock `'react'` trong `useProjects.test.ts`: nằm ngoài phạm vi sửa lỗi hiệu năng chuyển truyện và có thể làm xáo trộn bộ test regression hiện hữu.
