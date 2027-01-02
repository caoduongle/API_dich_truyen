# Quickstart & Validation Guide: Ổn định cấu trúc đoạn cho chương mật độ đoạn cao (`187-stabilize-paragraph-structure-recovery`)

**Feature**: `187-stabilize-paragraph-structure-recovery` | **Date**: 2027-01-02

## 1. Prerequisites

- Node.js 24, `node_modules` đã đồng bộ.
- Tham chiếu quyết định kỹ thuật tại [research.md](./research.md) và hợp đồng module tại [contracts/paragraph-structure-recovery.md](./contracts/paragraph-structure-recovery.md).

## 2. Targeted Verification Scenarios

Chạy các bộ kiểm thử mục tiêu sau khi hoàn tất cài đặt:

```bash
# US1: Thẻ neo bọc Markdown / nội dòng đơn điệu & sạch 100% <<Pk>>
npx vitest run src/services/translation/__tests__/paragraphAnchor.test.ts

# US1 & US2: Tiền phân đoạn mật độ đoạn/đa phần, ngân sách & dừng sớm GĐ2
npx vitest run src/services/translation/__tests__/requestBudget.test.ts

# US2 & US4: Phân loại JSON parse lỗi có thể cứu nguy, giữ nguyên SCHEMA_INVALID & tiêu đề ngoại lệ
npx vitest run src/services/translation/__tests__/translationValidation.test.ts
npx vitest run src/services/translation/__tests__/structuredFallback.test.ts

# US2: resolveMaxOutputTokens cho model Gemini 2.5+/3.x+ chưa đăng ký
npx vitest run src/services/gemini/__tests__/geminiRequestBuilder.test.ts
```

## 3. Full Quality Gates (Run Sequentially on Windows)

```bash
npm run lint
npm test
npm run build
git status --short; git diff --stat
```

## 4. Expected Outcomes (Mapped to Spec Success Criteria)

- **SC-001**: Chương 139–246 đoạn được `computePreSplitPartCount` tách trước thành 3–4 phần (`<= 65` đoạn/phần cho `flash-lite`), không kích hoạt chia cứu nguy đệ quy sâu không cần thiết.
- **SC-002**: `*<<P89>>`, `**<<P90>>**`, `- <<P91>>` và thẻ nội dòng tăng dần được giải mã & làm sạch 100%; `0` rò rỉ trong bản dịch đã lưu/xuất.
- **SC-003**: Lỗi `"Không thể phân tích dữ liệu JSON trả về từ AI"` kích hoạt `canSplitRetry: true` (`failureCause: 'malformed_format'`), trong khi `SCHEMA_INVALID` vẫn giữ `TERMINAL` (`structuredFallback.test.ts` pass). Model `gemini-3.5-flash-lite` nhận `16384` output token.
- **SC-004**: Lượt GĐ2 thứ 2+ dừng sớm an toàn khi `remainingRequests < estimatedParts + 1`, bảo toàn ngân sách cho GĐ3 QA và giữ nguyên bản sạch lượt 1.
- **SC-005**: `求打赏！` đã dịch sạch tiếng Việt không còn lỗi giả `"Thiếu tiêu đề chương tiếng Việt ở đầu bản dịch"`, trong khi chương đánh số (`第二十七章`) vẫn bắt đủ lỗi thiếu tiêu đề, sót chữ Hán và lệch số chương.
- **SC-006**: `npm run lint`, `npm test`, và `npm run build` đều exit code `0`, `0` test bị xóa/bỏ qua, và không thay đổi `src/types.ts`, `src/services/db.ts`, `package.json`, hay `package-lock.json`.
