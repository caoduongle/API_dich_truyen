---

description: "Danh sách tác vụ triển khai tính năng Phân loại Lỗi Chương Thông minh, Sửa Cục bộ Theo Đoạn & Danh sách Cần Rà Soát Bền vững"
---

# Tasks: Phân loại Lỗi Chương Thông minh, Sửa Cục bộ Theo Đoạn & Danh sách Cần Rà Soát Bền vững

**Input**: Design documents from `/specs/178-smart-chapter-defect-repair/`  
**Prerequisites**: [plan.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/178-smart-chapter-defect-repair/plan.md) (required), [spec.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/178-smart-chapter-defect-repair/spec.md) (required), [research.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/178-smart-chapter-defect-repair/research.md), [data-model.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/178-smart-chapter-defect-repair/data-model.md), [contracts/chapter-defect-repair-contracts.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/178-smart-chapter-defect-repair/contracts/chapter-defect-repair-contracts.md), [quickstart.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/178-smart-chapter-defect-repair/quickstart.md)

**Tests**: Đã bao gồm các task unit test, hook test và component test theo `plan.md` và `quickstart.md` để bảo đảm chất lượng qua Vitest (`npm test`).

**Organization**: Các tác vụ được tổ chức theo từng User Story (`US1`–`US4`) để có thể triển khai, kiểm thử độc lập và bàn giao tăng dần theo mức độ ưu tiên.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Có thể chạy song song (khác file, không phụ thuộc task chưa hoàn thành)
- **[Story]**: Nhãn User Story tương ứng (`[US1]`, `[US2]`, `[US3]`, `[US4]`) — chỉ gắn trong các pha User Story
- Mọi task đều chỉ rõ đường dẫn file cụ thể trong repository

## Path Conventions

- Single project (Pure Client-Side SPA): `src/` và unit/integration tests đặt cạnh module trong `src/**/__tests__/`

---

## Phase 1: Setup & Type Contracts

**Purpose**: Khởi tạo các mở rộng kiểu dữ liệu additive (không thay đổi `DB_VERSION`) làm nền tảng hợp đồng cho cả 3 tầng MVC.

- [X] T001 Mở rộng additive các kiểu `ChapterDefectSeverity`, `ChapterReviewStatus`, `DefectTypeCount`, `ChapterReviewEntry` và trường `StoryProject.reviewQueue?: ChapterReviewEntry[]` trong `src/types.ts`
- [X] T002 [P] Mở rộng `OpenInTranslatorOptions` và `HighlightIntent` (`snippet?: string`, `paragraphIndex?: number`) trong `src/types/audit.ts`
- [X] T003 [P] Bổ sung `reviewQueue?: ChapterReviewEntry[]` vào `BundleProjectData` trong `src/types/googleDriveSync.ts`
- [X] T004 [P] Định nghĩa các interface `ChapterDefectClassification`, `AutoReviewRoundResult`, `ChapterAutoReviewOutcome` trong `src/services/translation/types.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Hạ tầng lõi dùng chung về kiểm tra Hán tự nhất quán, phân loại lỗi, làm sạch dữ liệu không tin cậy, hydrate dữ liệu cũ và đồng bộ vòng đời `reviewQueue`.

**⚠️ CRITICAL**: Toàn bộ User Story Phases (Phase 3–6) chỉ bắt đầu sau khi hoàn tất Phase 2.

- [X] T005 Thống nhất predicate `hasHanLeakInParagraph` (bắt cả ký tự Hán đơn lẻ nhất quán giữa `checkGlossaryCompliance` và `evaluateFinalPartialFallback`) trong `src/services/translation/translationValidation.ts`
- [X] T006 Tạo `src/services/translation/defectClassifier.ts` cài đặt `computeChapterContentFingerprint` (FNV-1a), `classifyChapterDefect` (ngưỡng `< 10%` và `>= 50%`, ưu tiên `severe`, bỏ qua `not_started`), `buildChapterReviewEntry`, `upsertReviewEntry`, `removeReviewEntries`, `sanitizeReviewQueue` và `hydrateLegacyReviewQueueFromChapters` (kèm sync fallback từ `failedIds`)
- [X] T007 Re-export `defectClassifier` (và chuẩn bị export `paragraphAlignment`, `autoReviewRepair`) trong `src/services/translation/index.ts` và xác minh chuỗi export qua `src/services/directTranslationEngine.ts`
- [X] T008 [P] Cập nhật `src/hooks/useProjects.ts` để chuẩn hóa & sanitize `reviewQueue`, thực hiện one-time async hydration từ `getChaptersByProjectFromDB(projectId)` khi `project.reviewQueue === undefined`, và lọc bỏ `chapId` khỏi `reviewQueue` + `translationQueueState.failedIds` trong `handleDeleteChapterHistory` và `handleResetChapters`
- [X] T009 [P] Cập nhật `src/services/google-drive/driveBundleSync.ts` để đóng gói `reviewQueue` trong `buildProjectBundle` và hợp nhất an toàn theo `chapterId` (kèm `sanitizeReviewQueue`, bảo toàn mục local-only) trong `pullBundle`
- [X] T010 [P] Cập nhật `src/components/ProjectList.tsx` (`handleImportProjectJson`) để bảo toàn và làm sạch `reviewQueue` qua `sanitizeReviewQueue` khi nạp file sao lưu JSON

**Checkpoint**: Nền tảng kiểu dữ liệu, bộ phân loại, làm sạch đầu vào và đồng bộ dữ liệu cũ/Drive/xóa/reset đã sẵn sàng.

---

## Phase 3: User Story 1 - Phân loại Mức độ Lỗi Chương (`severe` vs `local`) (Priority: P1) 🎯 MVP

**Goal**: Tách rạch ròi lỗi nghiêm trọng ở cấp chương (chỉ đưa vào nhóm dịch lại toàn chương) với lỗi cục bộ ở cấp đoạn (giữ nguyên các đoạn đã dịch tốt, kể cả khi tắt kiểm duyệt AI).

**Independent Test**: Chạy mô phỏng lô dịch gồm chương rỗng/`< 10%` đoạn, chương `>= 50%` lỗi và chương `1 thiếu đoạn` / `2 sót chữ Hán` (cả khi bật và tắt AI QA); xác minh chỉ chương `severe` vào `translationQueueState.failedIds`, còn chương `local` vào `reviewQueue` và không bị dịch lại toàn chương.

### Implementation & Tests for User Story 1

- [X] T011 [US1] Cập nhật `src/services/chapterTranslationService.ts` tính `effectiveQaIssues` fallback sang `postPolishDeterministicIssues` khi tắt AI QA hoặc GĐ3 lỗi, lưu vào `updatedFullChapter.qaIssues`, gọi `classifyChapterDefect` + `buildChapterReviewEntry` và gắn `defectSeverity`/`reviewEntry` vào `SingleChapterResult`
- [X] T012 [US1] Cập nhật `src/hooks/useTranslationProcess.ts` định tuyến chương `severe` (hoặc lỗi thực thi) vào `translationQueueState.failedIds` và `reviewQueue`, chương `local` chỉ vào `reviewQueue` (không vào `failedIds`), chương `clean` gỡ khỏi cả hai; bảo đảm `handleRetryFailedChapters` chỉ chạy lại nhóm `severe`
- [X] T013 [P] [US1] Viết unit test trong `src/services/translation/__tests__/defectClassifier.test.ts` kiểm tra toàn bộ ngưỡng `< 10%`, `>= 50%`, ưu tiên `severe` > `local`, `partialFallback` cục bộ vs toàn chương, bỏ qua `not_started`, `sanitizeReviewQueue` và `hydrateLegacyReviewQueueFromChapters`
- [X] T014 [P] [US1] Viết unit test trong `src/services/translation/__tests__/chapterTranslationDefectFallback.test.ts` kiểm chứng khi tắt AI QA (`enableAiQaCritique: false`) lỗi tất định vẫn được lưu vào `qaIssues` và phân loại đúng mức độ
- [X] T015 [US1] Cập nhật `src/hooks/__tests__/useTranslationProcess.test.ts` (cập nhật case `Feature 171 (US5)` theo hành vi tách `local` → `reviewQueue` không nằm trong `failedIds`, đồng thời thêm test riêng chứng minh chương `severe` nằm trong `failedIds` và `handleRetryFailedChapters` chỉ dịch lại nhóm `severe`)

**Checkpoint**: User Story 1 (MVP) hoạt động độc lập và kiểm thử đầy đủ — không còn tình trạng chương lỗi cục bộ bị đẩy vào danh sách dịch lại cả chương.

---

## Phase 4: User Story 2 - Sửa Cục bộ Đúng Đoạn Lỗi & Bảo toàn 100% Đoạn Sạch (Priority: P1)

**Goal**: Chỉ dịch bù/chèn đúng đoạn thiếu, gộp đoạn bị tách đôi hoặc gỡ đoạn thừa có bằng chứng an toàn cứng, dịch lại đúng đoạn sót chữ Hán, giữ nguyên từng ký tự mọi đoạn sạch và rollback riêng từng đoạn khi kiểm tra an toàn thất bại.

**Independent Test**: Trên chương mẫu 20 đoạn (1 thiếu đoạn, 1 thừa lặp, 1 sót chữ Hán, 17 đoạn sạch), chạy sửa cục bộ và xác nhận 17 đoạn sạch giữ nguyên từng ký tự, tổng số đoạn khớp bản gốc, đoạn hỏng kiểm tra an toàn bị rollback, và `callGeminiDirect` gọi `<= 2` lần (`SC-002`).

### Implementation & Tests for User Story 2

- [X] T016 [US2] Tạo mô-đun thuần túy `src/services/translation/paragraphAlignment.ts` cài đặt `locateMissingSourceParagraphs`, `detectSplitParagraphPairs` và `detectSafeAdditionsToRemove` (chỉ cho phép xóa khi `similarity >= 0.85`, mẫu meta-commentary hoặc AI-flagged `addition` không mất nội dung gốc; tách đôi phải gộp chứ không xóa) và export qua `src/services/translation/index.ts`
- [X] T017 [US2] Nâng cấp `src/services/translation/targetedRepair.ts` bổ sung khôi phục `omission` theo `paragraphAlignment.ts` (hoạt động cả khi không có trích đoạn Hán từ AI QA), gộp đoạn tách đôi hoặc xóa `addition` an toàn (trả `removedAdditionCount`), giữ `sanitizePromptInput` cho mọi đầu vào prompt, ghép theo char offset bảo toàn 100% đoạn sạch và rollback từng đoạn không đạt kiểm tra an toàn
- [X] T018 [P] [US2] Viết unit test thuần túy trong `src/services/translation/__tests__/paragraphAlignment.test.ts` kiểm tra định vị đoạn thiếu, phân biệt tách đoạn đôi (merge, không xóa) với đoạn lặp/nhiễu (được phép xóa), và trường hợp mơ hồ (từ chối sửa tự động)
- [X] T019 [US2] Mở rộng `src/services/translation/__tests__/targetedRepair.test.ts` kiểm tra chương 20 đoạn (1 thiếu, 1 thừa lặp, 1 sót chữ Hán, 17 đoạn sạch giữ nguyên từng ký tự), rollback đoạn sửa hỏng, bảo toàn 100% đoạn sạch (`SC-005`) và giới hạn lượt gọi `callGeminiDirect` `<= 2` (`SC-002`)
- [X] T020 [P] [US2] Bổ sung test trong `src/services/translation/__tests__/translationValidation.test.ts` xác minh `hasHanLeakInParagraph` bắt nhất quán cả ký tự Hán đơn lẻ lẫn cụm `>= 2` chữ Hán

**Checkpoint**: User Story 2 hoạt động độc lập — sửa cục bộ xử lý triệt để thiếu đoạn, thừa đoạn và sót chữ Hán mà không chạm tới đoạn sạch.

---

## Phase 5: User Story 3 - Danh sách "Cần Rà Soát" Bền vững, UI 2 Nhóm & Nhảy Tới Đoạn Lỗi (Priority: P1)

**Goal**: Lưu trữ danh sách "Cần rà soát" bền vững qua nhiều phiên, tách UI hộp chương lỗi thành 2 nhóm hành động rõ ràng, cho phép mở thẳng Bàn Dịch tới đúng đoạn lỗi (kể cả khi thiếu `snippet`) và tự động gỡ khi chương sạch lỗi.

**Independent Test**: Nạp dự án có 1 chương `severe` và 2 chương `local`, kiểm tra UI tách 2 nhóm, mở modal danh sách sau reload, bấm "Mở tại đoạn lỗi" cho chương thiếu đoạn không có `snippet` và xác minh Bàn Dịch cuộn tới đúng vị trí; sửa sạch thủ công và xác minh mục tự biến mất khỏi danh sách.

### Implementation & Tests for User Story 3

- [X] T021 [P] [US3] Cập nhật `src/App.tsx` (`handleOpenChapterFromHakoChecker`) tạo `HighlightIntent` khi có `snippet` hoặc `typeof paragraphIndex === 'number'`, và truyền `onOpenInTranslator={onOpenChapterFromHakoChecker}` vào `AutoTranslator` trong `src/components/layout/TabContent.tsx`
- [X] T022 [P] [US3] Cập nhật `src/components/translator-workspace/BilingualEditor.tsx` điều chỉnh guard đầu `useEffect` và `intentKey` hỗ trợ `paragraphIndex`, bổ sung fallback tính char offset theo `splitNonEmptyParagraphs` trên `polishedTranslation`/`rawTranslation` khi `snippet` vắng mặt hoặc không khớp
- [X] T023 [P] [US3] Cập nhật `src/hooks/useWorkspaceState.ts` đồng bộ đánh giá lại chương bằng `runDeterministicTranslationChecks` + `classifyChapterDefect` và cập nhật/gỡ mục tương ứng trong `activeProject.reviewQueue` (và `failedIds` khi sạch) trong `handleSaveChapter`, `handleRepairCriticalQaIssues` và `handleApplyAuditFix`
- [X] T024 [P] [US3] Tạo `src/components/auto-translator/ChapterDefectSummaryPanel.tsx` theo Design System "Mực & Chu Sa" (`bg-ink`, `bg-parchment`, `bg-polish`, `amber-*`, dùng `Button`, `Badge`, `EmptyState`, `Skeleton`, `cn()`, không dùng emoji nền tảng), tách rõ 2 nhóm `"Lỗi nghiêm trọng – cần dịch lại"` và `"Cần rà soát / sửa đoạn"` kèm nút mở tại đoạn lỗi và trạng thái Loading/Empty/Error
- [X] T025 [P] [US3] Tạo `src/components/auto-translator/ReviewQueueModal.tsx` dựa trên `src/components/ui/Modal.tsx`, hiển thị đầy đủ danh sách bền vững, bộ lọc (`Tất cả`, `Cần sửa đoạn`, `Cần người xem`, `Lỗi nghiêm trọng`), vị trí đoạn, lý do tồn đọng, nút mở tại đoạn lỗi, nút sửa từng chương/hàng loạt và đầy đủ trạng thái Loading/Empty/Error
- [X] T026 [US3] Tích hợp `ChapterDefectSummaryPanel`, `ReviewQueueModal` và `onOpenInTranslator` vào `src/components/AutoTranslator.tsx` (thay thế hộp `"Phát hiện N chương lỗi"` cũ và giữ lối vào mở danh sách ngay cả khi không có hàng đợi đang chạy)
- [X] T027 [P] [US3] Viết component test trong `src/components/__tests__/ChapterDefectSummaryPanel.test.tsx` xác nhận tách đúng 2 nhóm hành động, gọi `onOpenInTranslator` với `paragraphIndex`, và hiển thị đúng Loading/Empty/Error states
- [X] T028 [P] [US3] Viết unit test trong `src/components/__tests__/BilingualEditorHighlightFallback.test.tsx` xác nhận định vị đoạn theo `paragraphIndex` khi `snippet` không tồn tại

**Checkpoint**: User Story 3 hoạt động độc lập — người dùng luôn nhìn thấy danh sách chương cần rà soát bền vững và nhảy thẳng tới đoạn lỗi trong 1 thao tác.

---

## Phase 6: User Story 4 - Tự động Hóa Rà Soát & Sửa Theo Vòng Giới hạn (Priority: P2)

**Goal**: Cung cấp hành động "Tự động rà soát & sửa" (và tùy chọn mặc định `BẬT` tự chạy ở cuối lô dịch) chạy tối đa 2 vòng/chương, dừng sớm khi sạch hoặc không tiến triển (`cần người xem`), bảo vệ sửa tay qua `contentFingerprint`, tôn trọng xoay vòng key/RPM/hủy/quota và không xung đột với lô dịch chính.

**Independent Test**: Chạy tự động rà soát & sửa trên 4 chương (sạch ở vòng 1, sạch ở vòng 2, không tiến triển chuyển `cần người xem`, và chương đã sửa tay đổi fingerprint); xác minh số vòng, dừng sớm, bảo vệ sửa tay, hủy giữa chừng và tự kích hoạt cuối lô dịch khi `autoReviewAfterBatch = true`.

### Implementation & Tests for User Story 4

- [X] T029 [US4] Tạo `src/services/translation/autoReviewRepair.ts` cài đặt `runAutoReviewAndRepairChapter` (kiểm tra `contentFingerprint` để re-check khi có sửa tay/sửa gốc, chạy tối đa `maxRounds = 2`, dừng sớm khi sạch hoặc không tiến triển → `needs_human_review`, hỗ trợ tắt AI QA, `AbortSignal`, `ALL_KEYS_EXHAUSTED`, lưu IndexedDB sau mỗi vòng) và export qua `src/services/translation/index.ts`
- [X] T030 [P] [US4] Mở rộng `src/hooks/useAIConfig.ts` (`autoReviewAfterBatch` lưu `enable_auto_review_after_batch` mặc định `true`, `autoReviewMaxRounds` mặc định `2` clamp `1..3`) và nối xuyên suốt qua `src/context/AIConfigContext.tsx`, `src/App.tsx`, `src/components/layout/ApiSettingsModal.tsx`, `src/components/ApiSettings.tsx`, `src/components/api-settings/TranslationQualitySection.tsx`, `src/components/layout/TabContent.tsx`
- [X] T031 [US4] Tạo `src/hooks/useChapterReviewQueue.ts` quản lý `reviewEntries`/`severeEntries`/`localEntries`, `isAutoReviewing`, `reviewProgress`, `autoReviewError`, `handleAutoReviewAndRepair(targetChapterIds?)`, `handleStopAutoReview`, `handleRevalidateEntry`, `handleDismissCleanEntries`, sử dụng `activeQueuePhaseRef` dùng chung và xoay vòng key qua `localQuotaTracker.findNextAvailableKeyIndex`
- [X] T032 [US4] Cập nhật `src/hooks/useAutoTranslationQueue.ts` khởi tạo `activeQueuePhaseRef` dùng chung giữa `useTranslationProcess` và `useChapterReviewQueue`, nối callback kích hoạt pha rà soát cuối lô khi `autoReviewAfterBatch === true`
- [X] T033 [US4] Cập nhật `src/hooks/useTranslationProcess.ts` sử dụng `activeQueuePhaseRef`, chuyển trực tiếp mảng `newlyFlaggedLocalIds` sang pha auto-review cuối lô khi lô dịch kết thúc trọn vẹn (không pause/abort/exhausted) và chỉ gọi `triggerExportDownload()` 1 lần sau khi cả lô dịch lẫn pha auto-review hoàn tất
- [X] T034 [US4] Nối các trạng thái và handler của `useChapterReviewQueue` (`isAutoReviewing`, `reviewProgress`, `autoReviewError`, `handleAutoReviewAndRepair`, `handleStopAutoReview`, `handleRevalidateEntry`) vào `ChapterDefectSummaryPanel` và `ReviewQueueModal` trong `src/components/AutoTranslator.tsx`
- [X] T035 [P] [US4] Viết unit test trong `src/services/translation/__tests__/autoReviewRepair.test.ts` kiểm tra: sạch ở vòng 1 (dừng sớm), sạch ở vòng 2, không tiến triển (dừng sớm → `needs_human_review`), phát hiện sửa tay qua `contentFingerprint`, tắt AI QA, `AbortError` và `ALL_KEYS_EXHAUSTED`
- [X] T036 [P] [US4] Viết hook test trong `src/hooks/__tests__/useChapterReviewQueue.test.ts` kiểm tra chặn chạy chồng chéo với dịch chính (`activeQueuePhaseRef`), xoay vòng key, hủy giữa chừng giữ nguyên `reviewQueue`, dừng sạch khi hết quota và tự chạy cuối lô khi `autoReviewAfterBatch = true`

**Checkpoint**: User Story 4 hoàn tất — toàn bộ quy trình rà soát & sửa tự động chạy khép kín, an toàn và có kiểm soát chi phí API.

---

## Phase 7: Polish & Cross-Cutting Verification

**Purpose**: Kiểm tra bảo mật, tương thích tổng thể, chạy đầy đủ các Quality Gate bắt buộc của dự án và xác minh E2E theo `quickstart.md`.

- [X] T037 Kiểm tra an toàn bảo mật & tương thích trên các file thay đổi: xác minh `sanitizePromptInput` được gọi ở mọi nhánh prompt mới trong `src/services/translation/targetedRepair.ts`, `sanitizeReviewQueue` chặn payload JSON/Drive độc hại trong `src/components/ProjectList.tsx` và `src/services/google-drive/driveBundleSync.ts`, và không ghi log raw API key
- [X] T038 Chạy toàn bộ Quality Gate bắt buộc (`npm run lint`, `npm test`, `npm run build`) tại thư mục gốc repository và xác nhận 0 lỗi TypeScript/build, toàn bộ test suite đạt mà không xóa hay làm yếu assertion
- [ ] T039 Xác minh đầu-cuối theo 5 kịch bản trong `specs/178-smart-chapter-defect-repair/quickstart.md` (đã xác minh qua Vitest + jsdom; chưa mở trình duyệt chạy trực tiếp Vite dev server)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: Không phụ thuộc — có thể bắt đầu ngay.
- **Foundational (Phase 2)**: Phụ thuộc Phase 1 (`T001`–`T004`) — **CHẶN** toàn bộ User Story Phases (Phase 3–6).
- **User Story 1 (Phase 3 — P1)**: Phụ thuộc Phase 2 (`T005`–`T010`).
- **User Story 2 (Phase 4 — P1)**: Phụ thuộc Phase 2 (`T005`–`T007`); độc lập với US1 (chạy song song được với US1 hoặc ngay sau US1).
- **User Story 3 (Phase 5 — P1)**: Phụ thuộc Phase 2 (`T001`–`T002`, `T006`, `T008`); không phụ thuộc code US2 để hiển thị danh sách và nhảy tới đoạn lỗi.
- **User Story 4 (Phase 6 — P2)**: Phụ thuộc kết quả lõi của US1 (`T011`–`T012`), US2 (`T017`) và hook/UI nền của US3 (`T026`).
- **Polish (Phase 7)**: Phụ thuộc toàn bộ các pha User Story đã hoàn tất.

### Within Each User Story

- Service thuần túy / helper căn gióng trước khi nối vào orchestrator (`chapterTranslationService.ts`, `autoReviewRepair.ts`).
- Service trước hook (`useTranslationProcess.ts`, `useChapterReviewQueue.ts`), hook trước UI component (`AutoTranslator.tsx`).
- Cập nhật/bổ sung test ngay trong từng pha để xác nhận độc lập trước khi sang pha kế tiếp.

### Parallel Opportunities

- **Phase 1**: `T002`, `T003`, `T004` chạy song song sau hoặc cùng lúc với `T001`.
- **Phase 2**: `T008`, `T009`, `T010` chạy song song ngay sau khi `T006` hoàn tất.
- **Phase 3 (`US1`)**: `T013`, `T014` viết song song với `T012` sau khi có `T011`.
- **Phase 4 (`US2`)**: `T018`, `T020` chạy song song với `T017` sau khi hoàn thành `T016`.
- **Phase 5 (`US3`)**: `T021`, `T022`, `T023`, `T024`, `T025` toàn bộ chạy song song trước khi tích hợp ở `T026`; `T027`, `T028` chạy song song.
- **Phase 6 (`US4`)**: `T030` chạy song song với `T029`; `T035`, `T036` chạy song song sau phần implementation.

---

## Parallel Example: User Story 3

```bash
# Chạy song song các nhánh độc lập ở View & Workspace sync của US3:
Task: "Cập nhật src/App.tsx và src/components/layout/TabContent.tsx cho HighlightIntent với paragraphIndex (T021)"
Task: "Cập nhật fallback paragraphIndex trong src/components/translator-workspace/BilingualEditor.tsx (T022)"
Task: "Đồng bộ reviewQueue khi lưu/sửa tay trong src/hooks/useWorkspaceState.ts (T023)"
Task: "Tạo src/components/auto-translator/ChapterDefectSummaryPanel.tsx (T024)"
Task: "Tạo src/components/auto-translator/ReviewQueueModal.tsx (T025)"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Hoàn tất **Phase 1: Setup** (`T001`–`T004`).
2. Hoàn tất **Phase 2: Foundational** (`T005`–`T010`).
3. Hoàn tất **Phase 3: User Story 1** (`T011`–`T015`).
4. **STOP & VALIDATE**: Chạy `defectClassifier.test.ts`, `chapterTranslationDefectFallback.test.ts` và `useTranslationProcess.test.ts` — xác nhận chương lỗi cục bộ không còn bị dịch lại toàn chương.

### Incremental Delivery

1. **Setup + Foundational** → Nền tảng dữ liệu, phân loại và tương thích ngược hoàn chỉnh.
2. **+ US1 (MVP)** → Phân loại chuẩn `severe` vs `local`, bảo vệ hàng đợi dịch lại.
3. **+ US2** → Sửa cục bộ thiếu đoạn/thừa đoạn/sót chữ Hán giữ nguyên 100% đoạn sạch.
4. **+ US3** → Danh sách "Cần rà soát" bền vững, UI 2 nhóm và nhảy thẳng tới đoạn lỗi.
5. **+ US4** → Tự động hóa rà soát & sửa tối đa 2 vòng, tự chạy cuối lô mặc định BẬT.
6. **+ Polish (Phase 7)** → Kiểm tra an toàn, chạy full Quality Gate (`lint`, `test`, `build`) và xác minh 5 kịch bản E2E.

---

## Notes

- Mọi task có nhãn `[P]` đều thao tác trên các file khác nhau và không phụ thuộc task đang dở trong cùng pha.
- Tuân thủ ranh giới MVC từ `AGENTS.md`: Service không import hook/component; Hook không import component.
- Không sửa `DB_VERSION` trong `src/services/db.ts` và không dùng emoji nền tảng trong UI mới.
