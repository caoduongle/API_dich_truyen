# Đặc tả Giao diện & Hợp đồng Nội bộ (Contracts): Tính năng 178

**Feature**: `178-smart-chapter-defect-repair` | **Date**: 2026-12-16 | **Data Model**: [data-model.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/178-smart-chapter-defect-repair/data-model.md)

Ứng dụng tuân thủ kiến trúc Pure Client-Side SPA theo ranh giới MVC (`Services/Model` → `Hooks/Controller` → `Components/View`). Tài liệu này quy định các hợp đồng giao tiếp giữa ba tầng.

---

## 1. Tầng Service / Model (`src/services/`)

> Ràng buộc MVC: Tuyệt đối không import từ `src/hooks/` hoặc `src/components/`.

### 1.1 `src/services/translation/defectClassifier.ts`

```ts
export function computeChapterContentFingerprint(
  sourceText: string,
  translatedText: string
): string;

export interface ClassifyChapterDefectParams {
  sourceText: string;
  translatedText: string;
  qaIssues?: DirectQaCritiqueIssue[];
  isPartialFallback?: boolean;
  executionError?: string;
  executionSucceeded?: boolean;
}

export function classifyChapterDefect(
  params: ClassifyChapterDefectParams
): ChapterDefectClassification;

export function buildChapterReviewEntry(params: {
  chapterId: string;
  chapterTitle: string;
  sourceText: string;
  translatedText: string;
  classification: ChapterDefectClassification;
  previousEntry?: ChapterReviewEntry;
  nowIso?: string;
}): ChapterReviewEntry | null;

export function sanitizeReviewQueue(
  raw: unknown,
  validChapterIds: Set<string>
): ChapterReviewEntry[];

export function hydrateLegacyReviewQueueFromChapters(params: {
  chapters: Chapter[];
  existingFailedIds?: string[];
  nowIso?: string;
}): {
  reviewQueue: ChapterReviewEntry[];
  severeFailedIds: string[];
};
```

Ngoài ra, tại `src/services/translation/translationValidation.ts`:
```ts
export function hasHanLeakInParagraph(paragraph: string): boolean;
```

**Đảm bảo hành vi**:
- `hasHanLeakInParagraph`: Bắt cả ký tự Hán đơn lẻ lẫn cụm chữ Hán trong văn bản dịch tiếng Việt, dùng thống nhất ở `checkGlossaryCompliance`, `evaluateFinalPartialFallback`, `defectClassifier` và `targetedRepair`.
- `classifyChapterDefect`: Hàm thuần túy, xác định đồng bộ (`deterministic`), trả về `severity: 'severe'` trước nếu thỏa điều kiện `FR-002` (`empty`, `< 10%` đoạn, lỗi thực thi, hoặc `>= 50%` đoạn lỗi/phiên âm dự phòng), ngược lại trả về `'local'` nếu còn `localIssues.length > 0` hoặc `isPartialFallback === true`, và `'clean'` khi không còn tồn đọng. Bỏ qua chương `not_started`.
- `buildChapterReviewEntry`: Trả về `null` nếu `classification.severity === 'clean'`; nếu cập nhật từ `previousEntry`, bảo toàn `detectedAt` ban đầu và giữ `autoRepairAttempts` hiện có.
- `sanitizeReviewQueue`: Kiểm định schema/enum cho dữ liệu từ file JSON import hoặc Drive bundle không tin cậy, lọc bỏ mục có `chapterId` không thuộc `validChapterIds`.
- `hydrateLegacyReviewQueueFromChapters`: Tái tạo từ bản ghi `Chapter` đầy đủ đọc từ `CHAPTERS_STORE` (`getChaptersByProjectFromDB`) + `existingFailedIds` (vì `ChapterMetadata` không giữ `qaIssues`), tách sẵn `severeFailedIds` để không làm lẫn chương lỗi cục bộ vào hàng đợi dịch lại toàn chương.

Tại `src/services/chapterTranslationService.ts`:
- Khi `enableAiQaCritique === false` hoặc GĐ3 AI QA thất bại, `effectiveQaIssues` fallback sang `postPolishDeterministicIssues` (`includeStructureParity: true`), được lưu vào `updatedFullChapter.qaIssues` và dùng làm đầu vào cho `classifyChapterDefect`.

### 1.2 `src/services/translation/paragraphAlignment.ts` & `targetedRepair.ts`

Tại `src/services/translation/paragraphAlignment.ts` (mô-đun thuần túy):
```ts
export function locateMissingSourceParagraphs(
  sourceBody: string[],
  targetBody: string[]
): MissingParagraphLocation[];

export function detectSplitParagraphPairs(
  sourceBody: string[],
  targetBody: string[]
): SplitParagraphMergeCandidate[];

export function detectSafeAdditionsToRemove(params: {
  sourceBody: string[];
  targetBody: string[];
  aiAdditionIndices?: number[];
}): SafeAdditionRemovalCandidate[];
```

Mở rộng hành vi của `repairChapterCriticalIssuesDirect(params: TargetedParagraphRepairParams): Promise<TargetedParagraphRepairResult>` trong `src/services/translation/targetedRepair.ts`:
1. **Giữ nguyên 100% các đoạn sạch**: Chỉ thay thế/chèn/gỡ theo đúng `char offset` từ `scanParagraphSpans`; đoạn không thuộc danh sách sửa giữ nguyên từng ký tự (`FR-006`).
2. **Khôi phục `omission` không cần phụ thuộc trích đoạn từ AI QA**:
   - Ngoài trường hợp AI QA trả về trích đoạn Hán trong `description`, khi `sourceBody.length > targetBody.length`, sử dụng `locateMissingSourceParagraphs` để tìm chính xác các chỉ số đoạn gốc bị bỏ sót, dịch từng đoạn thiếu qua `callGeminiDirect` (bắt buộc qua `sanitizePromptInput`, kèm ngữ cảnh 1 đoạn trước + 1 đoạn sau) và chèn vào đúng vị trí nếu làm giảm chặt `paragraphCountDelta` và đạt kiểm tra an toàn.
3. **Xử lý `addition` an toàn (chống xóa nhầm nội dung thật)**:
   - Khi `targetBody.length > sourceBody.length`, ưu tiên kiểm tra `detectSplitParagraphPairs` để **gộp** các cặp đoạn do AI tự tách đôi từ 1 đoạn gốc (không xóa).
   - **Chỉ được xóa** đoạn thừa từ `detectSafeAdditionsToRemove` khi có bằng chứng rõ ràng: trùng lặp cao với đoạn kề (`similarity >= 0.85`), mẫu nhiễu/meta-commentary của AI, hoặc AI QA gắn `type: 'addition'` kèm `paragraphIndex` và không chứa nội dung gốc chưa có ở đoạn kề; đồng thời phải giảm chặt `paragraphCountDelta` và không làm mất thuật ngữ/lời thoại bắt buộc. Trả thêm `removedAdditionCount?: number` trong `TargetedParagraphRepairResult`.
4. **Rollback theo đoạn (`FR-007`)**:
   - Đoạn nào không đạt kiểm tra an toàn sau tối đa 2 lần thử trong lượt (rỗng, sót chữ Hán theo `hasHanLeakInParagraph`/dấu CJK, mất ngoặc thoại, lệch thuật ngữ bắt buộc) sẽ bị từ chối và giữ nguyên nguyên trạng bản trước sửa.

### 1.3 `src/services/translation/autoReviewRepair.ts`

```ts
export interface RunAutoReviewChapterParams {
  chapter: Chapter;
  reviewEntry?: ChapterReviewEntry;
  glossary: GlossaryItem[];
  genre: string;
  tone: string;
  description?: string;
  apiKeys: string[];
  model: string;
  startKeyIndex?: number;
  maxRounds?: number; // mặc định 2
  enableAiQaCritique: boolean;
  signal?: AbortSignal;
  onWaitStatus?: (info: GeminiWaitStatusInfo) => void;
  onLog?: (message: string, type?: 'info' | 'gemini' | 'success' | 'warn' | 'error') => void;
}

export function runAutoReviewAndRepairChapter(
  params: RunAutoReviewChapterParams
): Promise<ChapterAutoReviewOutcome>;
```

**Đảm bảo hành vi**:
- Luôn kiểm tra `computeChapterContentFingerprint(chapter.sourceText, effectiveTranslation)` so với `reviewEntry?.contentFingerprint`. Nếu có khác biệt (người dùng đã sửa tay bản dịch hoặc sửa bản gốc), chạy đánh giá lại từ đầu trên bản hiện tại; nếu đã sạch → trả về `finalStatus: 'resolved'` ngay mà không gọi sửa AI.
- Phân loại lại trước khi sửa: nếu là `'severe'` → trả về `finalStatus: 'severe_retranslate'` để không sửa vá vô ích.
- Vòng lặp tối đa `maxRounds` (mặc định `2`):
  - Nếu `enableAiQaCritique` bật và chưa có `qaIssues` mới nhất (hoặc sau lượt sửa cần xác minh lại), thực hiện kiểm duyệt & sửa đoạn qua `repairChapterCriticalIssuesDirect` + `runDeterministicTranslationChecks`.
  - Nếu `enableAiQaCritique` tắt, chỉ dùng `runDeterministicTranslationChecks` (`includeStructureParity: true`) và `repairChapterCriticalIssuesDirect`.
  - Lưu chương xuống IndexedDB ngay khi kết thúc mỗi vòng có thay đổi hợp lệ.
  - Dừng sớm nếu `remainingCriticalCount === 0` (`'resolved'`) hoặc vòng sửa không giảm số lỗi và không sửa/khôi phục/gỡ được đoạn nào (`'needs_human_review'`).
  - Xử lý `AbortError` → `'aborted'`; `ALL_KEYS_EXHAUSTED` → `'quota_exhausted'`.

---

## 2. Tầng Controller / Hook (`src/hooks/`)

> Ràng buộc MVC: Tuyệt đối không import từ `src/components/`.

### 2.1 `src/hooks/useAIConfig.ts` & Wiring (`AIConfigContext`, `ApiSettingsModal`, `ApiSettings`)

```ts
autoReviewAfterBatch: boolean;       // localStorage 'enable_auto_review_after_batch', mặc định true
setAutoReviewAfterBatch: (b: boolean) => void;
autoReviewMaxRounds: number;         // mặc định 2 (clamp 1..3)
setAutoReviewMaxRounds: (n: number) => void;
```

Nối xuyên suốt qua `src/context/AIConfigContext.tsx` → `src/App.tsx` → `src/components/layout/ApiSettingsModal.tsx` → `src/components/ApiSettings.tsx` → `src/components/api-settings/TranslationQualitySection.tsx` và `src/components/layout/TabContent.tsx`.

### 2.2 `src/hooks/useChapterReviewQueue.ts` (Hook mới)

```ts
export type ActiveQueuePhase = 'idle' | 'translating' | 'reviewing';

export interface UseChapterReviewQueueProps {
  activeProject: StoryProject;
  onUpdateProject: (updated: StoryProject) => void;
  apiKeys: string[];
  selectedModel: string;
  enableAiQaCritique: boolean;
  autoReviewMaxRounds?: number;
  activeQueuePhaseRef: React.MutableRefObject<ActiveQueuePhase>;
  currentApiKeyIndexRef: React.MutableRefObject<number>;
  addLog: (message: string, type?: LogEntry['type']) => void;
}

export interface UseChapterReviewQueueResult {
  reviewEntries: ChapterReviewEntry[];
  severeEntries: ChapterReviewEntry[];
  localEntries: ChapterReviewEntry[];
  isAutoReviewing: boolean;
  reviewProgress: { current: number; total: number; currentChapterTitle: string } | null;
  autoReviewError: string | null;
  handleAutoReviewAndRepair: (targetChapterIds?: string[]) => Promise<void>;
  handleStopAutoReview: () => void;
  handleRevalidateEntry: (chapterId: string) => Promise<void>;
  handleDismissCleanEntries: () => Promise<void>;
}
```

**Đảm bảo hành vi**:
- Từ chối khởi chạy `handleAutoReviewAndRepair` kèm log cảnh báo rõ ràng nếu `activeQueuePhaseRef.current === 'translating'` hoặc không có thông tin xác thực AI hợp lệ (`hasActiveAICredentials`).
- Chạy tuần tự qua từng chương mục tiêu, hỗ trợ hủy qua `AbortController`, tôn trọng xoay vòng key qua `localQuotaTracker.findNextAvailableKeyIndex`, lưu `activeProject.reviewQueue` sau từng chương hoàn tất để chống mất tiến độ nếu người dùng dừng hoặc hết quota giữa chừng.
- Nếu dự án mở lên có `activeProject.reviewQueue === undefined`, kích hoạt one-time async hydration qua `getChaptersByProjectFromDB(projectId)` trong `useProjects.ts` và hiển thị ngay sync fallback từ `failedIds` trong lúc đợi.

### 2.3 `src/hooks/useTranslationProcess.ts` & `src/hooks/useAutoTranslationQueue.ts` (Cập nhật)

- Dùng chung `activeQueuePhaseRef` từ `useAutoTranslationQueue.ts` để chặn dịch chính khi đang rà soát và loại bỏ stale closure khi chuyển pha cuối lô.
- Khi kết thúc mỗi chương trong lô dịch:
  - Phân loại kết quả (`defectSeverity` / `reviewEntry`):
    - `'severe'` hoặc lỗi thực thi → đẩy vào `failedIds` VÀ cập nhật `reviewQueue` với `severity: 'severe'`.
    - `'local'` → **KHÔNG** đẩy vào `failedIds`; cập nhật vào `reviewQueue` với `severity: 'local'`, `status: 'pending_auto_repair'`.
    - `'clean'` → gỡ khỏi cả `failedIds` và `reviewQueue`.
- Khi kết thúc lô dịch tự động (không phải do pause/abort/allKeysExhausted), nếu `autoReviewAfterBatch === true` và có ít nhất 1 mục `local` mới phát sinh (truyền trực tiếp mảng `newlyFlaggedLocalIds` sang `handleAutoReviewAndRepair`), chạy pha rà soát & sửa ngay rồi mới gọi `triggerExportDownload()` 1 lần sau cùng.

### 2.4 `src/hooks/useWorkspaceState.ts` (Đồng bộ Bàn Dịch)

- Khi người dùng lưu chương thủ công (`handleSaveChapter`) hoặc sửa lỗi trên Bàn Dịch (`handleRepairCriticalQaIssues`, `handleApplyAuditFix`), đánh giá lại chương bằng `runDeterministicTranslationChecks` + `classifyChapterDefect` và cập nhật/gỡ mục tương ứng trong `activeProject.reviewQueue` (và `translationQueueState.failedIds` nếu cần).

---

## 3. Tầng View / Component (`src/components/`)

> Ràng buộc MVC & Design System: Tái sử dụng `Modal`, `Button`, `Badge`, `EmptyState`, `Skeleton`, `cn()`, bảng màu `bg-ink` / `bg-parchment` / `bg-polish` / `amber-*`, không dùng emoji nền tảng.

### 3.1 `src/components/auto-translator/ChapterDefectSummaryPanel.tsx`

- Hiển thị thay cho hộp `"Phát hiện N chương lỗi"` hiện tại trong `AutoTranslator.tsx` khi có `severeEntries.length > 0 || localEntries.length > 0`.
- Chia tối đa **2 nhóm tách biệt**:
  1. **Nhóm `"Lỗi nghiêm trọng – cần dịch lại"`**:
     - Hiển thị danh sách chương kèm tóm tắt lỗi (`defectSummary`).
     - Nút hành động chính: `"Dịch lại các chương nghiêm trọng"` (gọi `handleRetryFailedChapters`, khóa khi `isProcessing || isAutoReviewing`).
  2. **Nhóm `"Cần rà soát / sửa đoạn"`**:
     - Hiển thị tóm tắt số lượng chương chờ sửa tự động vs cần người xem, kèm badge loại lỗi.
     - Nút `"Tự động rà soát & sửa"` (khi đang chạy chuyển thành trạng thái đang xử lý + nút `"Dừng rà soát"`), và nút `"Xem danh sách chi tiết"` mở `ReviewQueueModal`.
     - Mỗi dòng chương có nút mở nhanh vào Bàn Dịch (`onOpenInTranslator(entry.chapterId, { snippet: entry.firstTargetSnippet, paragraphIndex: entry.affectedParagraphIndices[0] })`).

### 3.2 `src/components/auto-translator/ReviewQueueModal.tsx`

- Dựng trên `src/components/ui/Modal.tsx` (`open`, `onClose`, `title="Danh sách chương cần rà soát"`).
- **Trạng thái bắt buộc (`AGENTS.md` §11)**:
  - **Loading**: Sử dụng `Skeleton` khi đang kiểm tra lại danh sách chương.
  - **Empty**: Sử dụng `EmptyState` với thông điệp rõ ràng và nút đóng / quay lại dịch tự động.
  - **Error**: Hiển thị thông báo lỗi cụ thể (`autoReviewError`) cùng nút `"Thử lại"`.
- Bộ lọc nhanh: `Tất cả`, `Cần sửa đoạn`, `Cần người xem`, `Lỗi nghiêm trọng`.
- Mỗi dòng hiển thị: tên chương, `Badge` mức độ/trạng thái (`Chờ sửa đoạn` / `Cần người xem` / `Nghiêm trọng`), `defectSummary`, vị trí đoạn (`Đoạn 3, 7`), `autoRepairAttempts`, `lastFailureReason` (nếu có), thời gian phát hiện, nút `"Mở tại đoạn lỗi"` và nút `"Sửa chương này"`.

### 3.3 `src/App.tsx`, `src/components/layout/TabContent.tsx` & `src/components/translator-workspace/BilingualEditor.tsx`

- `src/App.tsx` (`handleOpenChapterFromHakoChecker`) tạo `HighlightIntent` hợp lệ khi có `options?.snippet` **hoặc** `typeof options?.paragraphIndex === 'number'` (trường hợp thiếu đoạn không có `snippet`).
- `TabContent.tsx` truyền `onOpenInTranslator={onOpenChapterFromHakoChecker}` vào `AutoTranslator`.
- `BilingualEditor.tsx` cập nhật guard đầu `useEffect` và `intentKey` để tiếp nhận `paragraphIndex` khi không có `snippet`; khi `snippet` vắng mặt hoặc không khớp chuỗi trực tiếp trong textarea, tách đoạn theo `splitNonEmptyParagraphs`, tính `startOffset`/`endOffset` của đoạn thứ `paragraphIndex` trong `polishedTranslation` (ưu tiên nếu có nội dung) hoặc `rawTranslation`, focus textarea, set selection range và cuộn tới vị trí đoạn lỗi.
