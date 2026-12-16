# Module & Interface Contracts: Project Switch & Background Review Hydration

**Feature**: `180-fast-nonblocking-project-switch`  
**Date**: 2026-12-16  
**Architecture Layers**: Model/Service (`src/services/translation/`) → Controller (`src/hooks/`) → View (`src/components/`)

## 1. Service Contract — `src/services/translation/defectClassifier.ts`

### 1.1 `needsChapterLoadForReviewHydration`
```ts
export function needsChapterLoadForReviewHydration(
  chapters: ChapterMetadata[] | undefined,
  existingFailedIds?: string[]
): boolean
```
- **Contract**: Trả về `true` **chỉ khi** tồn tại ít nhất một phần tử trong `existingFailedIds` HOẶC có ít nhất một `ChapterMetadata` có `status !== 'not_started'`. Nếu toàn bộ chương đều `not_started` và `existingFailedIds` rỗng (ví dụ truyện 0/674 chương đã dịch), trả về `false`.

### 1.2 `evaluateLegacyChapterForReview` (Lightweight Per-Chapter Evaluator)
```ts
export function evaluateLegacyChapterForReview(params: {
  chapter: Chapter;
  failedSet: Set<string>;
  nowIso: string;
}): { entry: ChapterReviewEntry | null; isSevere: boolean }
```
- **Contract**:
  - Bỏ qua chương `status === 'not_started'`, không nằm trong `failedSet`, và chưa có bản dịch (`!effectiveTranslated`).
  - Với chương cần kiểm tra: hợp nhất `chap.qaIssues` lưu sẵn (nếu có) với kết quả kiểm tra nhẹ `checkChapterTitleIntegrity` + `checkStructureParityIssues` (KHÔNG gọi `checkGlossaryCompliance` hoặc `checkCharacterPronounConsistency` / OpenCC trên bảng từ điển).
  - Gọi `classifyChapterDefect` và `buildChapterReviewEntry` theo đúng quy tắc phân tách `severe` vs `local` hiện có.

### 1.3 `hydrateLegacyReviewQueueFromChapters` (Preserved Sync API — Lightweight)
```ts
export function hydrateLegacyReviewQueueFromChapters(params: {
  chapters: Chapter[];
  glossary?: GlossaryItem[]; // giữ tương thích chữ ký cũ, không chạy OpenCC quét toàn bộ từ điển lúc hydrate
  existingFailedIds?: string[];
  nowIso?: string;
}): {
  reviewQueue: ChapterReviewEntry[];
  severeFailedIds: string[];
}
```
- **Contract**: Giữ nguyên signature để mọi caller/test cũ tương thích 100%, nhưng bên trong ủy quyền `evaluateLegacyChapterForReview` để không gọi OpenCC / đối chiếu từ điển toàn cục.

### 1.4 `hydrateLegacyReviewQueueFromChaptersAsync` (Chunked Cooperative Async API)
```ts
export interface AsyncLegacyHydrationOptions {
  chapters: Chapter[];
  existingFailedIds?: string[];
  nowIso?: string;
  chunkSize?: number; // default: 25
  signal?: AbortSignal;
  yieldToMain?: () => Promise<void>; // default: macrotask setTimeout(..., 0)
}

export interface AsyncLegacyHydrationResult {
  reviewQueue: ChapterReviewEntry[];
  severeFailedIds: string[];
  completed: boolean;
}

export async function hydrateLegacyReviewQueueFromChaptersAsync(
  params: AsyncLegacyHydrationOptions
): Promise<AsyncLegacyHydrationResult>
```
- **Contract**:
  - Xử lý tuần tự từng lô tối đa `chunkSize` (mặc định 25) chương, nhường event loop qua `yieldToMain()` giữa các lô.
  - Nếu `signal?.aborted === true` trước khi bắt đầu hoặc giữa chừng: dừng ngay và trả về `{ reviewQueue: [], severeFailedIds: [], completed: false }`.
  - Khi duyệt xong toàn bộ chương mà chưa bị abort: trả về `{ reviewQueue, severeFailedIds, completed: true }`.

---

## 2. Controller Contract — `src/hooks/useProjects.ts`

### 2.1 Non-Blocking & Cancellation-Safe Review Hydration Effect
- **Dependencies**: Chỉ phụ thuộc vào giá trị nguyên thủy `activeProjectId = activeProject?.id`, `activeProjectNeedsReviewHydration = Boolean(activeProject && activeProject.reviewQueue === undefined)`, `legacyHydrationDelayMs`, và `setProjects`.
- **Lifecycle Guarantees**:
  1. **Settled Deferred Start**: Trì hoãn tối thiểu `200ms` (`LEGACY_REVIEW_HYDRATION_DELAY_MS = 200`, có thể cấu hình trong test) trước khi bắt đầu I/O hoặc hydrate để hủy gọn ngay trong bộ đếm thời gian nếu người dùng chuyển nhanh qua nhiều bộ truyện liên tiếp (`SC-003`).
  2. **Abort Propagation**: Mỗi lần effect chạy tạo một `AbortController`; cleanup dọn timer và hủy controller ngay lập tức khi `activeProjectId` đổi hoặc component unmount.
  3. **0-Translated Fast Path**: Kiểm tra `needsChapterLoadForReviewHydration(latestProj.chapters, latestProj.translationQueueState?.failedIds)`:
     - Nếu `false`: không gọi `getChaptersByProjectFromDB`; chuẩn bị ngay `{ reviewQueue: [] }` (giữ nguyên `translationQueueState` nếu có).
     - Nếu `true`: gọi `getChaptersByProjectFromDB(targetId)` → kiểm tra `controller.signal.aborted` → gọi `hydrateLegacyReviewQueueFromChaptersAsync({ chapters: fullChapters, existingFailedIds, signal: controller.signal })`.
  4. **Safe Commit & Functional Merge**:
     - Kiểm tra `!controller.signal.aborted`, `!isProjectInExclusiveSection(targetId)` (chống đua với `handleDeleteProject` làm hồi sinh dự án vừa xóa), và `latestProj.reviewQueue === undefined` **trước** khi gọi `enqueueProjectSave(updatedProj)`.
     - Sau khi `enqueueProjectSave` hoàn tất thành công, **luôn** cập nhật đồng bộ state RAM cho `targetId` bằng cách **merge chức năng chỉ trường `reviewQueue` (và `translationQueueState.failedIds` nếu đang có)** vào object `p` mới nhất trong `prev` (khi `p.reviewQueue === undefined`), tuyệt đối không ghi đè chỉnh sửa từ điển/metadata đồng thời của người dùng bằng snapshot cũ và giữ nguyên `activeProjectId` hiện hành.
  5. **No Premature Completion Flag**: KHÔNG đánh dấu hoàn tất trong bất kỳ ref bộ nhớ nào trước khi `enqueueProjectSave` thành công; chỉ sử dụng `updatedProj.reviewQueue !== undefined` làm dấu hiệu hoàn tất để truyện bị hủy giữa chừng vẫn hydrate được khi quay lại, còn truyện đã hydrate xong (kể cả `reviewQueue: []`) không bao giờ chạy lại (`FR-006`, `FR-007`, `FR-008`, `SC-004`).
  6. **React Mock Test Compatibility**: Không import `startTransition` và không đọc ref mới ngoài `useEffect` trong `useProjects.ts` để giữ nguyên 100% tương thích với mock `'react'` trong `src/hooks/__tests__/useProjects.test.ts`.

---

## 3. Controller & View Contracts — Hidden Tab Activity & Transition Scheduling

### 3.1 `src/components/layout/TabContent.tsx` & `src/components/GlossaryManager.tsx`
- `GlossaryManagerProps` nhận thêm prop tùy chọn `isActive?: boolean` (mặc định `true`).
- `TabContent` truyền `isActive={activeTab === 'glossary'}` xuống `MemoGlossaryManager` và truyền xuống `useGlossaryState`.
- `TabContent.handleSelectProjectAndSwitch(id: string)` và `handleCreateProjectAndSwitch` được bọc `React.useCallback` (bảo toàn `React.memo` của `MemoProjectList`), dọn ngay `loadedChapter` + `pendingHighlightIntent` cũ trước khi chuyển truyện, và bọc `handleSelectProject(id)` bên trong `React.startTransition` (`FR-001`, `FR-008`, `FR-009`, `SC-001`).

### 3.2 `src/hooks/useGlossaryState.ts` & `src/hooks/useGlossaryContextSearch.ts`
- `UseGlossaryStateProps` thêm `isActive?: boolean` (mặc định `true`).
  - Khi `isActive === false`: `healthReport` trả về hằng số `EMPTY_HEALTH_REPORT` và `filteredGlossary` trả về hằng số `EMPTY_GLOSSARY` thay vì duyệt toàn bộ bảng từ điển (`FR-009`); hiệu ứng dọn `selectedIds` thoát sớm khi mảng đang rỗng.
  - Khi `projectId` thay đổi: đặt lại toàn bộ state cục bộ gồm `selectedItem = null`, `editingId = null`, `selectedIds = []`, `healthFilter = 'all'`, `showDuplicatePanel = false`, `showMergeHanPanel = false` để không kế thừa trạng thái từ truyện cũ sang truyện mới.
- `useGlossaryContextSearch(projectId, chapters, glossary, enabled = true)`:
  - Tham số thứ 4 `enabled?: boolean` mặc định `true` (từ `useGlossaryState`: `isActive && (Boolean(selectedItem) || showDuplicatePanel)`).
  - Dùng `loadedKeyRef` theo phiên `(projectId, chapters)` để không đọc lặp lại toàn bộ chương khi người dùng mở/đóng sidebar nhiều lần trên cùng một bộ truyện.
  - Khi `projectId` đổi: lập tức reset `loadedKeyRef.current = null`, `fullChapters = []` và `searchContextMatches = []`.
  - Khi `!enabled`: không gọi `getChaptersByProjectFromDB(projectId)`.
  - Mọi lệnh gọi bất đồng bộ `getChaptersByProjectFromDB(projectId)` đều gắn biến cục bộ `let cancelled = false` (dọn trong cleanup) để kết quả từ `projectId` cũ không bao giờ ghi đè `fullChapters` của `projectId` mới (`FR-008`).

### 3.3 `src/hooks/useTranslationProcess.ts`
- Khi khôi phục `translationQueueState`, chuyển `queueIds.includes(c.id)` thành `const queueIdSet = new Set(queueIds); ... queueIdSet.has(c.id)` để tránh O(N²) trên các bộ truyện hàng nghìn chương.

---

## 4. Invariants Check
- Zero changes to `src/types.ts` or IndexedDB schema (`src/services/db.ts`).
- Zero changes to `runDeterministicTranslationChecks`, `checkGlossaryCompliance`, or `checkCharacterPronounConsistency`.
- Zero changes to Vietnamese UI labels/messages (`Constitution Principle IV`).
