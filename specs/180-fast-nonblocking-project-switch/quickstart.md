# Quickstart Validation Guide: Chuyển đổi bộ truyện mượt mà, không đơ giao diện

**Feature**: `180-fast-nonblocking-project-switch`  
**Spec**: [spec.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/180-fast-nonblocking-project-switch/spec.md)  
**Contracts**: [project-switch-hydration.md](file:///e:/tailieuhoctap/laptrinhnangcao/th/merged/specs/180-fast-nonblocking-project-switch/contracts/project-switch-hydration.md)

## 1. Prerequisites
- Cài đặt dependencies đúng lockfile nếu chưa sẵn sàng: `npm ci`
- Baseline repository sạch trước khi kiểm chứng; không sửa `src/types.ts` hay schema IndexedDB.

## 2. Automated Verification Commands
Sau khi cài đặt đầy đủ theo `plan.md`, chạy lần lượt toàn bộ quality gates bắt buộc:

```bash
npm run lint
npm test
npm run build
```

## 3. Targeted Test Scenarios (Phải có sau Implementation)

1. **Lightweight & Chunked Hydration (`src/services/translation/__tests__/defectClassifier.test.ts`)**:
   - Truyện 0 chương đã dịch + `failedIds` rỗng: `needsChapterLoadForReviewHydration` trả `false`.
   - Truyện cũ đã dịch có `qaIssues` sẵn, sót chữ Hán, thiếu/thừa đoạn hoặc lỗi tiêu đề chương: `hydrateLegacyReviewQueueFromChapters` và `hydrateLegacyReviewQueueFromChaptersAsync` giữ nguyên đủ 100% mục rà soát `severe`/`local`, đồng thời **không** gọi `checkGlossaryCompliance` hay `checkCharacterPronounConsistency`.
   - Khi truyền `AbortSignal` và hủy giữa lúc xử lý nhiều lô chương (`chunkSize = 2` hoặc `25`), `hydrateLegacyReviewQueueFromChaptersAsync` dừng ngay và trả về `completed: false`.

2. **Project Switch & Non-Repeating Hydration (`src/hooks/__tests__/useProjectsSwitch.test.ts`)**:
   - Đổi sang truyện cũ chưa có `reviewQueue` nhưng 0 chương đã dịch → hoàn tất `reviewQueue: []` mà không gọi `getChaptersByProjectFromDB`.
   - Đổi từ Truyện A (đang hydrate dở) sang Truyện B trong khi `getChaptersByProjectFromDB` hoặc chunk hydration chưa xong → Truyện A không ghi đè state hay lưu `enqueueProjectSave` sau khi bị abort; quay lại Truyện A sau đó vẫn hydrate hoàn tất một lần duy nhất.
   - Truyện đã có `reviewQueue` (kể cả `[]`) → chuyển đi rồi quay lại lần sau hoàn toàn không gọi lại `getChaptersByProjectFromDB`.

3. **Hidden Glossary Tab Gating & Race Safety (`src/hooks/__tests__/useGlossaryContextSearch.test.ts`, `src/hooks/__tests__/useGlossaryState.test.ts`)**:
   - Khi `isActive = false` (tab Từ điển đang ẩn sau khi đã từng mở): đổi sang bộ truyện 4.000+ từ điển không gọi `computeGlossaryHealth` và không gọi `getChaptersByProjectFromDB`.
   - Khi `enabled = true` và đổi `projectId` liên tiếp khi Truyện 1 trả DB chậm hơn Truyện 2: kết quả trễ của Truyện 1 bị bỏ qua, `fullChapters` giữ nguyên dữ liệu Truyện 2.

## 4. End-to-End Browser Verification Checklist (Dev Server)

Chạy `npm run dev` và kiểm chứng với thư viện nhiều bộ truyện (mẫu tương tự 4 bộ: 122 chương / 1.302 từ, 139 chương / 386 từ, 494 chương / 2.535 từ, 674 chương / 4.186 từ):

- [ ] **SC-001 / SC-002 (Instant Switch)**: Mở các tab `Từ Điển`, `Lịch Sử`, `Dịch Tự Động`, `Truyện`. Bấm đổi giữa truyện `0/674 (4.186 từ)` và `325/494 (2.535 từ)`: chuyển sang màn hình làm việc `< 300ms`, cuộn/bấm tab/gõ ngay không khựng.
- [ ] **SC-003 (Rapid Multi-Switch Isolation)**: Bấm đổi liên tiếp 4 bộ truyện khác nhau trong `< 3 giây`: bộ cuối cùng hiển thị đúng tiêu đề, số chương, từ điển và danh sách rà soát của riêng nó, không bị dữ liệu truyện trước ghi đè nhầm.
- [ ] **SC-004 (One-Time Hydration)**: Truyện cũ sau khi mở lần đầu và hoàn tất nền (hoặc truyện 0% dịch) không chạy lại đọc toàn bộ chương ở lần chuyển quay lại thứ 2 trở đi.
- [ ] **SC-005 (Data Preservation)**: Mở `Dịch Tự Động` của bộ truyện đã có lỗi tồn đọng kiểm tra danh sách rà soát vẫn hiển thị đầy đủ các chương lỗi cũ.
