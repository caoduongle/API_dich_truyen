# Feature Specification: Bảo vệ số thứ tự tiêu đề chương khỏi bị biến đổi sai thành số khác (ví dụ hàng đơn vị 7 thành Chương mười bảy)

**Feature Branch**: `182-protect-chapter-title-numbers`

**Created**: 2026-12-26

**Status**: Draft

**Input**: User description: "hiện tại gặp lỗi; các chương có tiêu đề phần số ở hàng đơn vị có số 7 đều bị thành chương mười bảy"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Ngăn từ điển khớp và thay thế nhầm vào phần số thứ tự chương và bên trong cụm chữ số lớn hơn (Priority: P1)

Khi từ điển của một bộ truyện có chứa thuật ngữ dạng thuần chữ số Hán (chẳng hạn tên nhân vật hoặc mật danh `十七` dịch là "Mười bảy", hoặc các tên dạng số khác như `十三`, `二十`), các chương có tiêu đề đánh số chứa chuỗi ký tự đó — đặc biệt là các chương có hàng đơn vị là 7 như `第二十七章` (27), `第三十七章` (37), `第四十七章` (47), ..., `第九十七章` (97), `第一百一十七章` (117), `第一百二十七章` (127) — tuyệt đối không được bị khớp nhầm, chú thích nhầm, thay thế nhầm hoặc báo lỗi thiếu thuật ngữ ngay trên phần số thứ tự chương. Ngược lại, nếu thuật ngữ đó xuất hiện độc lập ở phần tên phụ đề sau số chương (ví dụ `第二十七章 十七的秘密` → "Chương 27: Bí mật của Mười bảy") hoặc đứng độc lập trong nội dung thân truyện (ví dụ câu có cả số tuổi 27 lẫn nhân vật tên Mười bảy) thì vẫn phải được nhận diện và áp dụng đúng theo từ điển.

**Why this priority**: Đây là nguyên nhân gốc gây sai số chương hàng loạt trong quá trình chuẩn bị văn bản dịch, áp dụng từ điển hàng loạt và kiểm tra chất lượng thuật ngữ.

**Independent Test**: Chuẩn bị từ điển chứa `十七` → "Mười bảy" cùng một loạt chương mẫu (`第七章`, `第十七章`, `第二十七章`, `第三十七章`, `第一百二十七章`, `第二十七章 十七的秘密`), chạy luồng tiền xử lý từ điển, áp dụng từ điển hàng loạt và kiểm tra tuân thủ thuật ngữ; xác nhận phần số chương và các số lớn hơn hoàn toàn không bị chạm tới trong khi tên riêng `十七` đứng độc lập vẫn được áp dụng chính xác.

**Acceptance Scenarios**:

1. **Given** từ điển dự án có mục `十七` → "Mười bảy", **When** hệ thống tiền xử lý văn bản đầu vào hoặc áp dụng từ điển hàng loạt cho các chương `第二十七章`, `第三十七章`, `第一百二十七章`, **Then** phần số thứ tự chương giữ nguyên không bị chèn hay thay thế bởi "Mười bảy", còn từ `十七` đứng độc lập ở phụ đề hoặc thân truyện vẫn được áp dụng đúng.
2. **Given** chương có tiêu đề gốc `第二十七章 暗夜` và bản dịch là `Chương 27: Đêm tối` trong khi từ điển có mục `十七` → "Mười bảy", **When** hệ thống kiểm tra tuân thủ từ điển và tự rà soát/sửa, **Then** không phát sinh cảnh báo vi phạm thuật ngữ giả trên số chương và tuyệt đối không đổi `Chương 27` thành `Chương mười bảy`.
3. **Given** thân truyện có một cụm số lớn chứa chuỗi con trùng từ điển (như `二十七` = 27, `三十七` = 37) nằm cùng đoạn với một lần xuất hiện độc lập (`十七`), **When** đối chiếu và áp dụng từ điển, **Then** cụm số 27 và 37 được giữ nguyên là con số gốc, chỉ riêng lần xuất hiện độc lập `十七` được đối chiếu theo từ điển.

---

### User Story 2 - Đối chiếu và bảo toàn chính xác số chương giữa nguyên tác và bản dịch trong quá trình dịch, chuốt và tự sửa (Priority: P1)

Bất cứ khi nào tiêu đề nguyên tác mang một số chương rõ ràng (bằng chữ số Ả Rập hoặc chữ số Hán, bao gồm các chương 7, 17, 27, 37, ..., 107, 117, 127), nếu kết quả dịch thô, chuốt văn hoặc tự sửa vô tình làm lệch số chương (chẳng hạn biến `第二十七章` = 27 hoặc `第七章` = 7 thành "Chương mười bảy" hay "Chương 17"), hệ thống phải tự động phát hiện sự sai lệch số và khôi phục lại đúng số chương của nguyên tác trong khi giữ nguyên phần tên phụ đề tiếng Việt.

**Why this priority**: Ngay cả khi lỗi phát sinh từ bước sinh bản dịch của AI hoặc dữ liệu trước đó, chốt chặn đối chiếu số chương đảm bảo không một chương nào bị xuất ra sai số thứ tự.

**Independent Test**: Đưa vào các cặp tiêu đề nguyên tác và bản dịch bị lệch số (dạng chữ tiếng Việt "Chương mười bảy", Hán-Việt "Chương thập thất", số Ả Rập "Chương 17", chữ số La Mã "Chương XVII") qua bước bảo toàn tiêu đề và xác nhận số chương luôn được khôi phục đúng theo nguyên tác mà không mất tên phụ đề tiếng Việt.

**Acceptance Scenarios**:

1. **Given** nguyên tác là `第二十七章 暗夜` (chương 27), **When** bản dịch thô, bản chuốt hoặc bản sửa trả về `Chương mười bảy: Đêm tối` hoặc `Chương 17: Đêm tối`, **Then** hệ thống tự động khôi phục số chương thành `Chương 27: Đêm tối` và giữ nguyên phụ đề tiếng Việt.
2. **Given** nguyên tác là `第七章 熟人` (chương 7) hoặc `第一百零七章 迷局` (chương 107), **When** bản dịch trả về `Chương mười bảy: Người quen` hoặc `Chương mười bảy: Mê cục`, **Then** hệ thống khôi phục tương ứng thành `Chương 7: Người quen` và `Chương 107: Mê cục`.
3. **Given** nguyên tác là `第十七章 约定` (chương 17), **When** bản dịch trả về `Chương 17: Ước hẹn` hoặc `Chương mười bảy: Ước hẹn`, **Then** hệ thống nhận diện cả hai đều khớp đúng giá trị số 17 và không báo lỗi sai lệch.

---

### User Story 3 - Khắc phục và chuẩn hóa đúng số chương khi xuất bản tệp văn bản (Priority: P2)

Đối với những chương đã được dịch và lưu từ trước khi sửa lỗi nên đang mang tiêu đề sai kiểu "Chương mười bảy: ..." dù nguyên tác là `第二十七章 ...` hoặc `第三十七章 ...`, khi người dùng xuất tệp văn bản để đăng truyện (chế độ đọc web hoặc audio), hệ thống phải tự động chỉnh lại đúng số chương theo nguyên tác (`Chương 27: ...`, `Chương 37: ...`) mà vẫn giữ tên phụ đề tiếng Việt sạch và không sót chữ Hán.

**Why this priority**: Giúp người dùng sửa ngay toàn bộ các chương cũ đã lưu sai khi xuất tệp mà không bắt buộc phải dịch lại từng chương.

**Independent Test**: Xuất một chương có tiêu đề gốc `第三十七章 迷雾` và nội dung dịch đang lưu tiêu đề `Chương mười bảy: Sương mù`; xác nhận tiêu đề xuất ra là `Chương 37: Sương mù` với 0 ký tự chữ Hán, đồng thời kiểm tra các chương đặc biệt không đánh số giữ nguyên không bị ảnh hưởng.

**Acceptance Scenarios**:

1. **Given** một chương có nguyên tác bắt đầu bằng `第三十七章 迷雾` nhưng bản dịch đã lưu đang ghi `Chương mười bảy: Sương mù`, **When** người dùng xuất tệp văn bản (chế độ Web hoặc Audio), **Then** tiêu đề xuất ra tự động được chỉnh thành `Chương 37: Sương mù` (0 ký tự chữ Hán, giữ nguyên phụ đề).
2. **Given** một chương có tiêu đề đặc biệt không đánh số (`Lời mở đầu`, `Ngoại truyện`, `Vĩ thanh`) hoặc nguyên tác không chứa tiêu đề đánh số rõ ràng, **When** người dùng xuất tệp văn bản, **Then** hành vi xuất tiêu đề được giữ nguyên như hiện hành, không tự ý gắn thêm hoặc đổi số.

---

### Edge Cases

- Toàn bộ dải chương có hàng đơn vị là 7 qua nhiều bậc số: `第七章` (7), `第十七章` (17), `第二十七章` (27), `第三十七章` (37), `第七十七章` (77), `第九十七章` (97), `第一百零七章` (107), `第一百一十七章` (117), `第一百二十七章` (127), `第27章` (số Ả Rập).
- Các mục từ điển dạng thuần chữ số khác ngoài `十七`: ví dụ `十三` ("Mười ba"/"Thập Tam") so với `第二十三章`/`第三十三章`, `二十` ("Hai mươi") so với `第二十一章`..`第二十九章`, `一百` so với `第一百零一章`.
- Tiêu đề vừa có số chương chứa chuỗi con vừa có tên riêng ở phụ đề: ví dụ `第二十七章 十七的秘密` (chương 27, nhân vật tên Mười bảy) phải cho ra `Chương 27: Bí mật của Mười bảy`.
- Tiêu đề đã dịch viết số chương sai dưới nhiều dạng: chữ tiếng Việt ("Chương mười bảy", "Chương hai mươi bảy", "Chương bảy"), Hán-Việt ("Chương thập thất"), số Ả Rập ("Chương 17"), số La Mã ("Chương XVII").
- Chữ số Hán giản thể, phồn thể, dạng chữ số tài chính (`第二十七章`, `第貳拾柒章`, `第27章`) và các đơn vị chương khác nhau (`章`, `节`, `回`, `卷`).
- Chương đặc biệt không đánh số (`Lời mở đầu`, `Ngoại truyện`, `Vĩ thanh`, `Chương cuối`, `Hậu ký`) hoặc chương thiếu tiêu đề đánh số ở nguyên tác: không được sửa đổi hay ép gán số.
- Chương chia phần như `第二十七章 (上)` / `Chương 27 (Thượng)`: phải giữ nguyên chỉ dấu `(Thượng)` / `(Trung)` / `(Hạ)` đi kèm số chương đã khôi phục.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Hệ thống PHẢI loại trừ phần chỉ số thứ tự chương ở đầu dòng tiêu đề (ví dụ `第...章/节/回/卷` hoặc `Chương ...`) khỏi mọi thao tác khớp từ điển, chú thích/thay thế từ điển, áp dụng từ điển hàng loạt và kiểm tra tuân thủ từ điển, trong khi vẫn cho phép khớp từ điển bình thường trên phần tên phụ đề đứng sau số chương.
- **FR-002**: Hệ thống PHẢI áp dụng kiểm tra ranh giới số đối với các mục từ điển chỉ gồm các ký tự chữ số Hán để chúng KHÔNG BAO GIỜ khớp như một chuỗi con nằm bên trong cụm chữ số Hán liền kề lớn hơn (như `十七` nằm trong `二十七`, `三十七`, `一百二十七`), ở cả tiêu đề chương lẫn nội dung thân truyện, nhưng vẫn khớp bình thường khi đứng độc lập.
- **FR-003**: Hệ thống KHÔNG ĐƯỢC phát sinh cảnh báo vi phạm từ điển hoặc kích hoạt tự sửa trên phần số thứ tự chương hay trên cụm chữ số Hán lớn hơn chỉ vì bên trong chứa ký tự trùng với một mục từ điển dạng thuần chữ số.
- **FR-004**: Hệ thống PHẢI nhận diện và phân tích được giá trị số chương qua các dạng số Ả Rập, chữ số Hán (giản thể, phồn thể, dạng chữ số hoa/tài chính), chữ số tiếng Việt (như "bảy", "mười bảy", "hai mươi bảy"), chữ số Hán-Việt (như "thất", "thập thất") và số La Mã khi đối chiếu tiêu đề nguyên tác với tiêu đề bản dịch.
- **FR-005**: Khi tiêu đề nguyên tác có số chương rõ ràng và tiêu đề bản dịch thô, bản chuốt hoặc bản tự sửa mang một số chương khác biệt (ví dụ "Chương mười bảy" hoặc "Chương 17" cho nguyên tác chương 27), hệ thống PHẢI tự động khôi phục đúng số chương của nguyên tác đồng thời giữ nguyên phần phụ đề tiếng Việt và các chỉ dấu nội dung hợp lệ như `(Thượng)` / `(Trung)` / `(Hạ)`.
- **FR-006**: Khi xuất bản chương truyện sang tệp văn bản (chế độ Web hoặc Audio), nếu tiêu đề bản dịch đã lưu có số chương mâu thuẫn với số chương rõ ràng của nguyên tác, hệ thống PHẢI tự động chỉnh số chương trong tiêu đề xuất ra theo đúng nguyên tác mà vẫn giữ tên phụ đề tiếng Việt sạch (0 ký tự chữ Hán).
- **FR-007**: Hệ thống PHẢI bảo toàn nguyên vẹn các tiêu đề chương đặc biệt không đánh số (`Lời mở đầu`, `Ngoại truyện`, `Vĩ thanh`, `Chương cuối`, `Hậu ký`) và các chương mà nguyên tác không có tiêu đề đánh số rõ ràng, không tự ý thêm hoặc đổi số.
- **FR-008**: Cơ chế bảo vệ và kiểm tra nhất quán số chương PHẢI áp dụng tổng quát cho mọi số chương và mọi mục từ điển dạng thuần chữ số Hán (không viết cứng riêng cho chữ số 7 hay số 17).

### Key Entities *(include if feature involves data)*

- **Phần chỉ số thứ tự chương (Chapter Number Prefix)**: Phân đoạn đầu mang số thứ tự của dòng tiêu đề chương (ví dụ `第二十七章`, `第27章`, `Chương 27`), được tách biệt rạch ròi với phần tên phụ đề phía sau.
- **Thuật ngữ dạng thuần chữ số Hán (Pure-Numeral Glossary Entry)**: Mục từ điển có chuỗi chữ Hán gốc chỉ bao gồm ký tự chữ số Hán (ví dụ `十七`, `十三`, `二十`), thường đại diện cho tên nhân vật, mật danh hoặc danh hiệu trong truyện.
- **Số chương chuẩn hóa (Canonical Chapter Number)**: Giá trị số nguyên dương trích xuất từ tiêu đề nguyên tác hoặc bản dịch (hỗ trợ nhiều hệ biểu diễn số) để kiểm tra sự khớp nhau và khôi phục chính xác khi xảy ra sai lệch.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% các chương đánh số có chữ số hàng đơn vị là 7 (7, 17, 27, 37, 47, 57, 67, 77, 87, 97, 107, 117, 127...) giữ nguyên đúng số chương tương ứng xuyên suốt chu trình tiền xử lý, áp dụng từ điển hàng loạt, dịch, chuốt văn, rà soát/tự sửa và xuất tệp ngay cả khi từ điển dự án có mục `十七` ("Mười bảy").
- **SC-002**: 0 cảnh báo sai về vi phạm từ điển phát sinh trên phần số thứ tự chương hoặc bên trong các cụm chữ số Hán lớn hơn (`二十七`, `三十七`, `一百二十七`).
- **SC-003**: 100% trường hợp tên riêng dạng thuần chữ số đứng độc lập ở phần phụ đề sau số chương (như `第二十七章 十七的秘密`) hoặc trong thân truyện vẫn được đối chiếu và áp dụng đúng theo từ điển.
- **SC-004**: 100% tiêu đề chương đã dịch bị lệch số so với số chương nguyên tác (kể cả viết bằng chữ tiếng Việt như "Chương mười bảy" hay chữ số Ả Rập như "Chương 17") được tự động khôi phục đúng số chương nguyên tác trong khi giữ nguyên phần phụ đề tiếng Việt sạch (0 ký tự chữ Hán).
- **SC-005**: 100% tiêu đề chương đặc biệt không đánh số (`Lời mở đầu`, `Ngoại truyện`, `Vĩ thanh`, `Chương cuối`, `Hậu ký`) không bị thay đổi ngoài ý muốn.

## Assumptions

- Khi tự động khôi phục số chương bị lệch trên tiêu đề tiếng Việt, hệ thống chuẩn hóa phần số chương sang dạng chữ số Ả Rập rõ ràng (`Chương <số>`, ví dụ `Chương 27: ...`) để tránh nhập nhằng giữa cách đọc chữ và chữ số.
- Nếu tiêu đề tiếng Việt đã khớp đúng số chương của nguyên tác (ví dụ nguyên tác `第十七章` và bản dịch `Chương 17: ...` hoặc `Chương mười bảy: ...`), hệ thống coi là hợp lệ và không ép đổi cách diễn đạt trừ khi xảy ra lệch số.
- Không thay đổi cấu trúc lưu trữ chương hay định dạng tệp từ điển hiện hành; mọi biện pháp bảo vệ nằm ở tầng đối chiếu từ điển, bảo toàn/chuẩn hóa tiêu đề và xuất bản.
- Không cần câu hỏi làm rõ bổ sung vì hành vi lỗi và tiêu chí mong muốn đã rõ ràng từ mô tả của người dùng.
