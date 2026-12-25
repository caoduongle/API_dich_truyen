# Quickstart Validation Guide: Feature 182

**Date**: 2026-12-26 | **Feature**: `specs/182-protect-chapter-title-numbers`

Tham chiếu mô hình tại [data-model.md](./data-model.md) và hợp đồng hàm tại [contracts/chapter-title-number-protection.md](./contracts/chapter-title-number-protection.md).

## 1. Automated Verification Commands

Chạy bộ test mục tiêu (dùng fixture inline tự chứa):

```powershell
npx vitest run src/lib/__tests__/chapterTitle.test.ts src/lib/__tests__/glossaryMatch.test.ts src/hooks/__tests__/useGlossaryApply.test.ts src/services/translation/__tests__/translationValidation.test.ts src/services/translation/__tests__/targetedRepair.test.ts src/services/translation/__tests__/chapterTranslationTitlePreservation.test.ts src/utils/__tests__/exportFormatter.test.ts
```

Chạy đầy đủ quality gates theo Constitution:

```powershell
npm run lint
npm test
npm run build
```

**Expected outcomes**:
- Toàn bộ tests mới và hiện có đều PASS (0 failed, 0 skipped).
- `tsc --noEmit` và `tsc && vite build` kết thúc với exit code `0`.

## 2. Key Test Scenarios Covered

1. **Từ điển có mục thuần chữ số `十七 → Mười bảy`**:
   - Tiền xử lý (`inline-pair`, `bracket-only`, `plain`), `useGlossaryApply` và `filterGlossaryForChapter` không chạm vào phần số chương của `第七章`, `第十七章`, `第二十七章`, `第三十七章`, `第九十七章`, `第一百零七章`, `第一百一十七章`, `第一百二十七章`, `第貳拾柒章`, `第27章`.
   - `第二十七章 十七的秘密` vẫn chú thích/thay `十七` ở phần phụ đề mà giữ nguyên `第二十七章`.
   - Thân truyện `"他今年二十七岁，认识十七。"` giữ nguyên `二十七` và chỉ áp dụng từ điển cho `十七` đứng độc lập.
   - `checkGlossaryCompliance` không báo lỗi giả `terminology` trên `第二十七章` hay `二十七岁`.
2. **Bảo toàn & tự sửa số chương bị lệch**:
   - Nguyên tác `第二十七章 暗夜` + bản dịch `"Chương mười bảy: Đêm tối"` / `"Chương 17: Đêm tối"` / `"Chương thập thất: Đêm tối"` / `"Chương XVII: Đêm tối"` → khôi phục `"Chương 27: Đêm tối"`.
   - Nguyên tác `第七章 熟人` + `"Chương mười bảy: Người quen"` → `"Chương 7: Người quen"`.
   - Nguyên tác `第十七章 约定` + `"Chương mười bảy: Ước hẹn"` → khớp đúng `17`, không báo lỗi.
   - `targetedRepair` sửa lỗi lệch số bằng 0 API call.
3. **Xuất tệp TXT/Web/Audio cho chương cũ đã lưu sai**:
   - Nguyên tác `第三十七章 迷雾` + bản dịch lưu `"Chương mười bảy: Sương mù"` → xuất ra `"Chương 37: Sương mù"` (0 chữ Hán).
   - Tiêu đề đặc biệt (`Lời mở đầu`, `Ngoại truyện`, `Vĩ thanh`) không bị biến đổi.
4. **Hàng đơn vị khác ngoài số 7**:
   - Từ điển `十三 → Mười ba` không phá `第二十三章` / `第三十三章`; từ điển `二十 → Hai mươi` không phá `第二十一章`.

## 3. Manual Verification (Optional)

1. Mở bộ truyện có mục từ điển `十七 → Mười bảy` và các chương `7, 17, 27, 37, 107, 127`.
2. Chạy áp dụng từ điển hàng loạt → xác nhận không chương nào bị đổi tiêu đề thành `Chương mười bảy`.
3. Xuất TXT (Web / Audio) cho các chương từng lưu tiêu đề `"Chương mười bảy: ..."` → xác nhận tiêu đề xuất ra đã hiển thị đúng `"Chương 27: ..."`, `"Chương 37: ..."`, `"Chương 127: ..."`.
