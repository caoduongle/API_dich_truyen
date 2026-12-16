# Nghiên cứu Kiến trúc & Quyết định Thiết kế: Phân loại Lỗi Chương Thông minh, Sửa Cục bộ Theo Đoạn & Danh sách Cần Rà Soát Bền vững

**Branch**: `178-smart-chapter-defect-repair` | **Date**: 2026-12-16 | **Spec**: [spec.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/178-smart-chapter-defect-repair/spec.md)

## R1 — Phân loại lỗi nghiêm trọng (`severe`) vs lỗi cục bộ (`local`)

- **Decision**: Tạo mô-đun thuần túy `src/services/translation/defectClassifier.ts` (re-export qua `src/services/translation/index.ts` và `src/services/directTranslationEngine.ts`) thực hiện phân loại mỗi chương sau khi dịch và kiểm duyệt thành một trong ba mức `ChapterDefectSeverity` (`'severe' | 'local' | 'clean'`).
  - Quy tắc **`severe`** (ưu tiên cao hơn `local`):
    1. Quá trình dịch ném lỗi, trả về `success === false`, hoặc không tạo được bản dịch khả dụng;
    2. Bản dịch cuối rỗng hoàn toàn hoặc tỷ lệ đoạn dịch quá thấp (`sourceParas.length > 0 && translatedParas.length / sourceParas.length < 0.1`);
    3. Tỷ lệ đoạn bị ảnh hưởng bởi sót chữ Hán, thiếu dịch (`Math.max(0, sourceBody - targetBody) / sourceBody`), hoặc phiên âm dự phòng (`partialFallback`) đạt `>= 50%` tổng số đoạn gốc.
  - Quy tắc **`local`**:
    - Bản dịch đạt ngưỡng khả dụng (`>= 10%` số đoạn gốc và không thỏa điều kiện `severe`), nhưng vẫn còn ít nhất 1 lỗi `critical` chưa sửa (`omission`, `addition`, `raw_leak`, `terminology`, `pronoun`, `mistranslation`, `other`) hoặc dùng phiên âm dự phòng cục bộ ở `< 50%` số đoạn.
  - **Nhất quán kiểm tra Hán tự & nhánh tắt AI QA**: Thống nhất predicate `hasHanLeakInParagraph` trong `src/services/translation/translationValidation.ts` để bắt cả ký tự Hán đơn lẻ nhất quán với `evaluateFinalPartialFallback`. Tại `src/services/chapterTranslationService.ts`, khi `enableAiQaCritique === false` hoặc GĐ3 AI QA thất bại, `effectiveQaIssues` fallback sang `postPolishDeterministicIssues` (`includeStructureParity: true`) và được lưu xuống `updatedFullChapter.qaIssues` làm đầu vào cho `classifyChapterDefect`. Chương chưa dịch (`status === 'not_started'`) bị bỏ qua khi phân loại lỗi.
- **Rationale**: Tách rạch ròi lỗi hỏng toàn chương khỏi lỗi cục bộ (đáp ứng `FR-001`–`FR-004`). Các chương `local` được bảo toàn 100% đoạn đã dịch tốt và chỉ đưa vào quy trình sửa cục bộ theo đoạn, không bị đẩy vào hàng đợi dịch lại toàn chương.
- **Alternatives considered**:
  - Giữ nguyên `translationQueueState.failedIds` gộp chung và chỉ thêm cờ hiển thị UI: bị loại vì không tách được hành vi nút "Dịch lại các chương lỗi này", không lưu được lý do/vị trí đoạn lỗi và vẫn dịch lại toàn chương cho lỗi cục bộ.

## R2 — Khôi phục đoạn thiếu (`omission`) & loại bỏ đoạn thừa (`addition`) tất định + ngữ cảnh

- **Decision**: Tách logic căn gióng đoạn thuần túy sang `src/services/translation/paragraphAlignment.ts` và nâng cấp `src/services/translation/targetedRepair.ts`:
  - **Hiện trạng & nguyên nhân gốc**: `repairChapterCriticalIssuesDirect` hiện chỉ khôi phục `omission` khi AI QA trả về `description` có chứa trích đoạn chữ Hán trong dấu nháy đơn `'...'`, nên khi `checkStructureParityIssues` báo lệch số đoạn (`paragraph_count_mismatch`) hoặc khi người dùng tắt AI QA, tồn đọng như `1 thiếu đoạn` bị bỏ qua và không có cơ chế gỡ `addition`.
  - **Khôi phục đoạn thiếu (`targetBody.length < sourceBody.length`)**: Khi thiếu đoạn chưa có trích đoạn đích danh, `paragraphAlignment.ts` dùng thuật toán căn gióng đoạn dựa trên chữ ký cấu trúc (`extractParagraphSignature`: độ dài tương đối, lời thoại trực tiếp `"..."`, dấu kết câu, từ điển khớp trong đoạn, độ tương đồng chuỗi) để định vị chính xác chỉ số đoạn gốc bị thiếu; `targetedRepair.ts` dịch riêng từng đoạn thiếu qua `callGeminiDirect` (giữ nguyên `sanitizePromptInput` cho mọi đầu vào prompt) kèm ngữ cảnh chỉ-đọc (1 đoạn trước + 1 đoạn sau), kiểm tra an toàn (không rỗng, không sót chữ Hán/dấu CJK theo `hasHanLeakInParagraph`, khớp ngoặc thoại, giảm chặt `paragraphCountDelta`) rồi chèn vào đúng vị trí bằng char offset.
  - **Xử lý đoạn thừa (`targetBody.length > sourceBody.length`) với bất biến an toàn cứng**: Tuyệt đối KHÔNG xóa đoạn chỉ vì không khớp căn gióng (vì AI thường tách 1 đoạn gốc thành 2 đoạn ngắn). Nếu 2 đoạn đích liền kề thực chất là 1 đoạn gốc bị tách đôi → thực hiện **gộp đoạn an toàn** (mở rộng cơ chế `realignParagraphStructure`) thay vì xóa. **Chỉ được xóa** khi đoạn thừa thỏa bằng chứng chặt chẽ: (a) trùng lặp nội dung cao với đoạn kề (`similarity >= 0.85`), (b) câu nhiễu/meta-commentary của AI, hoặc (c) được AI QA chỉ đích danh `type: 'addition'` kèm `paragraphIndex` và không chứa nội dung gốc chưa có ở đoạn kề; đồng thời phải làm giảm chặt `paragraphCountDelta` và không làm mất thuật ngữ hay thoại bắt buộc. Trường hợp mơ hồ → giữ nguyên và chuyển `'needs_human_review'`.
  - **Bảo toàn tuyệt đối đoạn sạch & rollback**: Ghép thay thế thông qua `scanParagraphSpans` + char offset từ cuối lên đầu để mọi đoạn không lỗi giữ nguyên từng ký tự; nếu đoạn sửa/chèn/xóa thất bại kiểm tra an toàn, tự động hoàn tác riêng đoạn đó và ghi nhận lý do từ chối.
- **Rationale**: Giải quyết triệt để nguyên nhân sinh ra `[Cần rà soát lại] ... (1 thiếu đoạn)` và hoạt động tin cậy cả khi tắt kiểm duyệt AI (`FR-005`, `FR-006`, `FR-007`).
- **Alternatives considered**:
  - Dịch lại toàn bộ chương mỗi khi lệch số đoạn: bị loại vì tốn gấp nhiều lần lượt gọi API (vi phạm `SC-001` và `SC-002`) và phá hỏng các đoạn văn đã chuốt đạt chuẩn.

## R3 — Lưu trữ bền vững danh sách "Cần rà soát" không phá vỡ IndexedDB schema

- **Decision**: Mở rộng có tính bổ sung (optional, additive) trường `reviewQueue?: ChapterReviewEntry[]` trên `StoryProject` (`src/types.ts`) và `BundleProjectData` (`src/types/googleDriveSync.ts`, đồng bộ trong `src/services/google-drive/driveBundleSync.ts`). Giữ nguyên `DB_VERSION` và cấu trúc object store trong `src/services/db.ts` (vì `saveProjectToDB` lưu nguyên object `StoryProject`).
  - Giữ `translationQueueState.failedIds` chỉ chứa các ID chương `severe` để duy trì tương thích ngược tuyệt đối với luồng "Dịch lại các chương lỗi nghiêm trọng".
  - **Tương thích ngược (`FR-015`)**: Do `db.ts` (`executeSaveProjectToDB`) và `useProjects.ts` (`normalizeProject`) lược bỏ `qaIssues` khỏi `ChapterMetadata`, nên `hydrateLegacyReviewQueue` hoạt động theo cơ chế **2 bước**: (1) khởi tạo nhanh đồng bộ từ `translationQueueState.failedIds` (nếu có), và (2) khi `project.reviewQueue === undefined`, thực hiện **hydrate bất đồng bộ 1 lần** bằng `getChaptersByProjectFromDB(projectId)` để đọc `qaIssues` trên từng `Chapter` đầy đủ trong `CHAPTERS_STORE`, sau đó lưu `reviewQueue` (kể cả `[]`) xuống dự án để không phải quét lại.
  - **An toàn đầu vào & đồng bộ vòng đời**: Bổ sung hàm thuần túy `sanitizeReviewQueue` để kiểm định kiểu, enum và lọc bỏ `chapterId` mồ côi khi nạp JSON backup (`src/components/ProjectList.tsx`) hoặc chuẩn hóa dự án; hợp nhất `reviewQueue` an toàn theo `chapterId` trong `src/services/google-drive/driveBundleSync.ts:pullBundle` (giữ mục của chương local-only, không spread ghi đè mù); và tự động lọc bỏ `chapId` khỏi `reviewQueue` + `failedIds` khi xóa hoặc reset chương trong `src/hooks/useProjects.ts`.
- **Rationale**: Tuân thủ nghiêm Principle IV của Constitution (không thay đổi schema phá vỡ IndexedDB, không tăng `DB_VERSION` không cần thiết), bảo toàn xuyên suốt reload/phiên làm việc (`FR-008`, `SC-006`) và đồng bộ tự nhiên qua Google Drive Bundle.
- **Alternatives considered**:
  - Tạo object store IndexedDB mới: đòi hỏi nâng `DB_VERSION`, tăng rủi ro `VersionError` khi mở nhiều tab và làm phức tạp hóa luồng sync Drive.
  - Lưu ở `localStorage`: dễ lệch trạng thái theo dự án, không theo dự án khi xuất/đồng bộ và bị giới hạn dung lượng.

## R4 — Dấu vân tay nội dung (`contentFingerprint`) bảo vệ sửa tay & đồng bộ chỉnh sửa

- **Decision**: Mỗi `ChapterReviewEntry` lưu `contentFingerprint` tính bằng hàm hash đồng bộ nhẹ FNV-1a trên chuỗi `sourceText + '\0' + effectiveTranslation` (với `effectiveTranslation = polishedTranslation || rawTranslation || ''`).
  - Trước khi tự động sửa một chương trong `reviewQueue`, so sánh fingerprint hiện tại của chương trong IndexedDB với `entry.contentFingerprint`. Nếu khác (người dùng đã sửa tay bản dịch hoặc sửa văn bản gốc), bắt buộc kiểm tra lại từ đầu trên bản hiện tại: nếu đã sạch lỗi thì gỡ khỏi `reviewQueue` mà không gọi AI sửa; nếu vẫn còn lỗi thì cập nhật danh sách lỗi mới rồi mới sửa trên bản hiện tại.
  - Trong `src/hooks/useWorkspaceState.ts`, khi người dùng lưu thủ công hoặc sửa lỗi trực tiếp tại Bàn Dịch (`handleSaveChapter`, `handleRepairCriticalQaIssues`, `handleApplyAuditFix`), tự động đánh giá lại tất định và cập nhật/gỡ mục tương ứng trong `activeProject.reviewQueue`.
- **Rationale**: Bảo vệ 100% công sức chỉnh sửa thủ công của người dùng, tránh áp vị trí đoạn lỗi cũ lên văn bản đã sửa (`FR-009`, Edge Case sửa tay / sửa bản gốc).
- **Alternatives considered**:
  - Chỉ dựa vào `chapter.updatedAt`: không phân biệt được thay đổi nội dung văn bản với thay đổi metadata như trạng thái đồng bộ.

## R5 — Quy trình Tự động Rà soát & Sửa đa vòng có giới hạn & chống xử lý trùng lặp

- **Decision**: Tạo service thuần túy `src/services/translation/autoReviewRepair.ts` (re-export qua `src/services/translation/index.ts` và `src/services/directTranslationEngine.ts`) kết hợp controller hook `src/hooks/useChapterReviewQueue.ts` (tích hợp trong `src/hooks/useAutoTranslationQueue.ts`).
  - Giới hạn mặc định `maxRounds = 2` vòng mỗi chương; tùy chọn cấu hình `autoReviewAfterBatch` lưu ở `localStorage` (`enable_auto_review_after_batch`, mặc định `true`, quản lý trong `src/hooks/useAIConfig.ts`).
  - **Điều kiện dừng sớm trên từng chương**:
    1. `unresolvedCriticalCount === 0` → `resolved` (gỡ khỏi `reviewQueue`);
    2. Sau vòng `r`, số lỗi `critical` không giảm và không có đoạn nào được sửa/khôi phục/gỡ thêm → dừng sớm, chuyển `status: 'needs_human_review'` kèm `lastFailureReason`;
    3. Hết `maxRounds` mà vẫn còn tồn đọng → chuyển `status: 'needs_human_review'`.
  - **Điều phối & chống trùng lặp (tránh stale closure)**: Tái sử dụng toàn bộ cơ chế xoay vòng khóa (`localQuotaTracker.findNextAvailableKeyIndex`), `autoWaitForCooldown: true`, `enableProactivePacing: true`, `AbortSignal`, và dừng sạch khi `ALL_KEYS_EXHAUSTED` (giữ nguyên các mục chưa xử lý trong `reviewQueue`). Dùng chung một `activeQueuePhaseRef` (`'idle' | 'translating' | 'reviewing'`) giữa `useTranslationProcess` và `useChapterReviewQueue` trong `src/hooks/useAutoTranslationQueue.ts` để chặn chạy chồng chéo và tránh race condition từ state closure khi kết thúc lô dịch; truyền trực tiếp danh sách `targetChapterIds` vừa phát sinh cho pha auto-review cuối lô, và chỉ gọi `triggerExportDownload()` 1 lần sau khi cả lô dịch lẫn pha auto-review hoàn tất.
- **Rationale**: Đáp ứng đầy đủ `FR-012`, `FR-013`, `FR-014` và `SC-004` mà không nhân đôi hạ tầng gọi Gemini hay kiểm soát quota.
- **Alternatives considered**:
  - Cho phép chạy song song độc lập với hàng đợi dịch chính: dễ gây race condition ghi đè dữ liệu chương trong IndexedDB và xung đột lịch điều phối RPM.

## R6 — Điều hướng nhảy thẳng tới đoạn lỗi & Thiết kế UI theo Design System "Mực & Chu Sa"

- **Decision**:
  - Mở rộng `OpenInTranslatorOptions` và `HighlightIntent` (`snippet?: string`, `paragraphIndex?: number`) trong `src/types/audit.ts`.
  - Cập nhật `src/App.tsx` (`handleOpenChapterFromHakoChecker`) để tạo `HighlightIntent` hợp lệ khi có `snippet` **hoặc** `typeof options?.paragraphIndex === 'number'`, truyền `onOpenInTranslator={onOpenChapterFromHakoChecker}` từ `src/components/layout/TabContent.tsx` vào `src/components/AutoTranslator.tsx`, và nối đầy đủ cấu hình `autoReviewAfterBatch`/`autoReviewMaxRounds` qua `src/context/AIConfigContext.tsx` → `src/components/layout/ApiSettingsModal.tsx` → `src/components/ApiSettings.tsx` → `src/components/api-settings/TranslationQualitySection.tsx`.
  - Trong `src/components/translator-workspace/BilingualEditor.tsx`, cập nhật guard đầu `useEffect` và `intentKey` để tiếp nhận `paragraphIndex` kể cả khi không có `snippet`; dùng `highlightIntent.paragraphIndex` tính char offset đoạn tương ứng trong `polishedTranslation` (hoặc `rawTranslation`) rồi focus, select và cuộn tới đúng đoạn đó.
  - Tách UI hộp chương lỗi thành `src/components/auto-translator/ChapterDefectSummaryPanel.tsx` (2 nhóm tách biệt: `"Lỗi nghiêm trọng – cần dịch lại"` và `"Cần rà soát / sửa đoạn"`) và `src/components/auto-translator/ReviewQueueModal.tsx` tái sử dụng `src/components/ui/Modal.tsx`, `Button`, `Badge`, `EmptyState`, `Skeleton`, `cn()`, bảng màu `bg-ink` / `bg-parchment` / `bg-polish` / `amber-*`, không sử dụng emoji nền tảng.
- **Rationale**: Tái sử dụng tối đa primitive UI sẵn có, bảo toàn đường dẫn điều hướng thống nhất của ứng dụng và tuân thủ nghiêm `.agents/rules/design-system.md` cùng `AGENTS.md` §10–§11 (`FR-010`, `FR-011`).
- **Alternatives considered**:
  - Tạo cơ chế điều hướng/tab riêng cho Review Queue ngoài `AutoTranslator` & `TranslatorWorkspace`: làm tăng số màn hình dư thừa và nhân đôi logic nạp chương.

## R7 — Tác động đến bộ test hiện có (Lưu ý trước khi triển khai)

- **Decision**: Ghi nhận trước tác động tại `src/hooks/__tests__/useTranslationProcess.test.ts` (test case `Feature 171 (US5)` đang assert chương `chap-2` có `unresolvedCriticalCount: 2` với lý do `'2 thuật ngữ'` phải nằm trong `translationQueueState.failedIds`).
  - Khi triển khai tách nhóm `severe` (`failedIds`) và `local` (`reviewQueue`), test case đó sẽ được cập nhật để xác nhận đúng hành vi mới: chương lỗi cục bộ (`2 thuật ngữ`) đi vào `activeProject.reviewQueue` chứ không nằm trong `translationQueueState.failedIds`, đồng thời bổ sung test case riêng cho chương `severe` nằm trong `translationQueueState.failedIds`. Không xóa, skip hay làm yếu assertion.
- **Rationale**: Minh bạch phạm vi regression từ pha thiết kế, tránh hiểu nhầm lỗi logic khi chạy `npm test`.
- **Alternatives considered**: Không có — việc giữ lỗi cục bộ trong `failedIds` mâu thuẫn trực tiếp với `FR-004`.
