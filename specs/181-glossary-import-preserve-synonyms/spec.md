# Feature Specification: Khắc phục nhập từ điển làm mất thuật ngữ đồng nghĩa, thống kê gây hiểu lầm và hiển thị nút xác nhận

**Feature Branch**: `181-glossary-import-preserve-synonyms`

**Created**: 2026-12-22

**Status**: Draft

**Input**: User description: "gặp lỗi khi nhập tệp từ điển tu-dien-dai-phat-thanh-kinh-di-da-sua.json (400 mục chỉ còn 396, thống kê báo 0 từ mới hợp lệ / 400 trùng lặp, cảnh báo khó đọc ở chế độ sáng và nút xác nhận Thay toàn bộ thuật ngữ mờ như bị vô hiệu hóa)"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Bảo toàn đầy đủ thuật ngữ khác chữ Hán dù chung nghĩa tiếng Việt khi nhập từ điển (Priority: P1)

Người dịch duy trì một tệp từ điển có cấu trúc gồm nhiều mục chữ Hán gốc khác nhau, trong đó có các biến thể lỗi gõ nguyên tác, dạng viết tắt hoặc dị thể chính tả được chủ động bổ sung để ánh xạ về cùng một bản dịch tiếng Việt thống nhất (ví dụ: `地狱火霰弹枪` và `地狱火散弹枪` cùng dịch là "Súng shotgun Địa Ngục Hỏa"; `陈怡欣` và `陈欣怡` cùng dịch là "Trần Di Hân"; `猫脸老太太` và `猫脸老太` cùng dịch là "Bà lão mặt mèo"; `燕回鸿` và `烟灰后果` cùng dịch là "Yến Hồi Hồng"). Khi người dịch nhập tệp 400 mục này vào truyện, hệ thống phải giữ lại toàn bộ 400 mục chữ Hán gốc khác nhau thay vì âm thầm loại bỏ 4 mục xuống còn 396 chỉ vì chúng dùng chung nghĩa tiếng Việt.

**Why this priority**: Đây là lỗi mất dữ liệu trực tiếp làm sai lệch kết quả dịch thuật đối với các biến thể chữ Hán hoặc lỗi gõ nguyên tác mà người dịch đã mất công tổng hợp thủ công.

**Independent Test**: Nhập tệp từ điển gồm các mục có chữ Hán gốc khác nhau nhưng dùng chung nghĩa tiếng Việt ở cả chế độ "Thay toàn bộ thuật ngữ" và "Chỉ thêm thuật ngữ", sau đó kiểm tra số lượng và nội dung thực tế trong từ điển chính của truyện đều giữ nguyên đủ mọi cụm chữ Hán khác nhau.

**Acceptance Scenarios**:

1. **Given** người dịch mở hộp thoại nhập từ điển với tệp chứa 400 cụm chữ Hán gốc khác nhau (trong đó có 4 cặp khác chữ Hán nhưng trùng nghĩa tiếng Việt) và đang có sẵn một số mục trong hàng chờ kiểm duyệt, **When** người dịch chọn "Thay toàn bộ thuật ngữ" và xác nhận, **Then** từ điển chính được thay thế bằng đầy đủ 400 mục hợp lệ (không bị mất 4 mục dùng chung nghĩa tiếng Việt) và hàng chờ kiểm duyệt vẫn được giữ nguyên vẹn.
2. **Given** từ điển chính hiện có chứa một mục ánh xạ tới một nghĩa tiếng Việt nhất định, **When** người dịch chọn "Chỉ thêm thuật ngữ" và nhập tệp có một cụm chữ Hán gốc mới khác biệt nhưng cũng ánh xạ tới cùng nghĩa tiếng Việt đó, **Then** hệ thống phân loại mục này là từ mới hợp lệ và cho phép thêm bình thường vào từ điển chính thay vì đánh dấu là trùng lặp.
3. **Given** người dịch chọn "Chỉ thêm thuật ngữ" với quy tắc ghi đè khi gặp mục trùng, **When** tệp nhập chứa cả cụm chữ Hán đã tồn tại lẫn cụm chữ Hán mới dùng chung nghĩa tiếng Việt với mục đã có, **Then** hệ thống cập nhật mục trùng cụm chữ Hán gốc đồng thời thêm đầy đủ các cụm chữ Hán mới mà không bỏ sót mục nào.

---

### User Story 2 - Thống kê xem trước và thông báo minh bạch theo đúng chế độ nhập (Priority: P1)

Khi người dịch tải tệp từ điển lên và chuyển đổi giữa hai chế độ "Chỉ thêm thuật ngữ" và "Thay toàn bộ thuật ngữ", các con số xem trước phải phản ánh đúng kết quả của chế độ đang chọn. Người dịch không được nhìn thấy thông báo gây hoang mang như "Tổng đọc được: 400 / Từ mới hợp lệ: 0 / Trùng lặp: 400" khi đang chọn thay thế toàn bộ từ điển cũ bằng tệp mới, và nếu có bất kỳ mục nào thực sự bị gộp hoặc loại bỏ thì phải biết rõ số lượng và lý do.

**Why this priority**: Số liệu xem trước sai ngữ cảnh khiến người dịch tưởng tệp bị lỗi hoặc sợ bị xóa sạch từ điển hiện tại mà không dám bấm xác nhận.

**Independent Test**: Tải tệp có 400 mục khác chữ Hán vào một truyện đã có sẵn dữ liệu tương tự, chuyển qua lại giữa "Thay toàn bộ thuật ngữ" và "Chỉ thêm thuật ngữ", đối chiếu số liệu ở vùng thống kê trên cùng, thẻ mô tả chế độ và hộp cảnh báo đều nhất quán và đúng nghĩa.

**Acceptance Scenarios**:

1. **Given** người dịch đã tải tệp gồm 400 cụm chữ Hán gốc khác nhau và chọn "Thay toàn bộ thuật ngữ", **When** hộp thoại xem trước hiển thị, **Then** vùng thống kê trên cùng phản ánh đúng kết quả thay thế (400 tổng đọc được, 400 mục hợp lệ sẽ nạp thay thế, 0 mục trùng nội bộ tệp hoặc bị loại), không so sánh nhầm với từ điển cũ sắp bị xóa.
2. **Given** tệp tải lên có chứa dòng trùng chính cụm chữ Hán gốc ngay trong tệp hoặc dòng thiếu cụm chữ Hán / nghĩa tiếng Việt, **When** xem trước kết quả nhập, **Then** hệ thống nêu rõ số mục bị gộp hoặc bị loại kèm lý do cụ thể, và số mục áp dụng hiển thị đồng nhất giữa vùng thống kê trên cùng, thẻ mô tả chế độ và hộp cảnh báo.
3. **Given** người dịch chuyển sang chế độ "Chỉ thêm thuật ngữ", **When** hộp thoại xem trước cập nhật, **Then** số liệu phản ánh chính xác phép đối chiếu với từ điển chính hiện tại dựa trên cụm chữ Hán gốc sau chuẩn hóa (số mục chữ Hán mới thực sự và số mục đã trùng chữ Hán gốc).

---

### User Story 3 - Nút xác nhận nổi bật và độ tương phản dễ đọc trên cả giao diện Sáng và Tối (Priority: P2)

Trong hộp thoại nhập từ điển ở giao diện Sáng, nút xác nhận chính "Thay toàn bộ thuật ngữ" hiện trông phẳng, không viền, màu xám nhạt như bị vô hiệu hóa hoặc lẫn vào nút "Hủy", đồng thời con số cảnh báo trùng lặp và hộp cảnh báo thay thế toàn bộ có màu chữ/nền thiếu tương phản gây khó đọc. Người dịch cần nhìn rõ ngay hành động nào có thể bấm, hành động nào bị vô hiệu hóa, và đọc thoải mái mọi con số lẫn cảnh báo trên cả hai giao diện Sáng và Tối.

**Why this priority**: Lỗi trình bày khiến người dịch lầm tưởng chức năng bị khóa hoặc không thể xác nhận, đồng thời cản trở việc đọc cảnh báo quan trọng trước một thao tác có tính thay thế toàn bộ dữ liệu.

**Independent Test**: Mở hộp thoại nhập từ điển ở cả chế độ Sáng và chế độ Tối, lần lượt tải tệp hợp lệ (nút khả dụng) và tệp rỗng / không còn mục áp dụng (nút vô hiệu hóa), kiểm tra độ rõ ràng của nút xác nhận, nút "Hủy", vùng thống kê và hộp cảnh báo.

**Acceptance Scenarios**:

1. **Given** người dịch chọn "Thay toàn bộ thuật ngữ" với tệp có ít nhất 1 mục hợp lệ, **When** quan sát chân hộp thoại ở chế độ Sáng hoặc Tối, **Then** nút xác nhận "Thay toàn bộ thuật ngữ" hiển thị nổi bật với kiểu nhấn mạnh cho hành động thay thế quan trọng, phân biệt rõ ràng với nút "Hủy" và khác hẳn trạng thái bị vô hiệu hóa.
2. **Given** tệp tải lên có 0 mục hợp lệ trong chế độ "Thay toàn bộ thuật ngữ" hoặc 0 mục có thể áp dụng trong chế độ "Chỉ thêm thuật ngữ" (khi chọn bỏ qua mục trùng), **When** quan sát chân hộp thoại, **Then** nút xác nhận ở trạng thái vô hiệu hóa rõ rệt kèm lý do giải thích dễ hiểu.
3. **Given** hộp thoại nhập từ điển hiển thị đầy đủ các số liệu thống kê, nhãn trạng thái, thẻ chọn chế độ và hộp cảnh báo thay thế toàn bộ, **When** chuyển đổi giữa giao diện Sáng và Tối, **Then** toàn bộ chữ và số liệu đều có độ tương phản rõ ràng, dễ đọc mà không bị chói hoặc chìm vào nền.

---

### Edge Cases

- Tệp từ điển chứa nhiều cụm chữ Hán khác nhau (lỗi gõ nguyên tác, dạng viết tắt/đầy đủ, dị thể ký tự) nhưng cùng ánh xạ về một nghĩa tiếng Việt duy nhất: tất cả phải được bảo toàn nếu cụm chữ Hán gốc sau chuẩn hóa là khác nhau.
- Tệp từ điển chứa hai dòng trùng hệt cụm chữ Hán gốc hoặc là dạng Phồn thể / Giản thể tương đương của cùng một cụm chữ Hán: hệ thống khử trùng có tính xác định (dựa trên cụm chữ Hán gốc sau chuẩn hóa) và báo đúng số lượng mục trùng nội bộ tệp kèm lý do.
- Tệp từ điển chứa mục thiếu thông tin bắt buộc (rỗng cụm chữ Hán hoặc rỗng nghĩa tiếng Việt): loại bỏ an toàn, báo rõ số mục bị loại vì không hợp lệ và không làm hỏng dữ liệu từ điển hiện tại.
- Nhập lại đúng tệp 400 mục vào dự án đã có sẵn 400 mục đó:
  - Chế độ "Chỉ thêm thuật ngữ" + Bỏ qua: hiển thị 0 mục mới hợp lệ và 400 mục trùng chữ Hán gốc, vô hiệu hóa nút xác nhận kèm lý do rõ ràng.
  - Chế độ "Chỉ thêm thuật ngữ" + Ghi đè: hiển thị đúng 400 mục sẽ cập nhật theo nội dung/ghi chú mới từ tệp.
  - Chế độ "Thay toàn bộ thuật ngữ": hiển thị 400 tổng đọc được, 400 mục hợp lệ sẽ thay thế 400 mục hiện có, 0 mục trùng nội bộ tệp, và nút xác nhận rõ ràng ở trạng thái khả dụng.
- Tệp rỗng hoặc toàn bộ dòng đều không hợp lệ khi chọn "Thay toàn bộ thuật ngữ": chặn thao tác thay thế để ngăn người dịch vô tình xóa sạch từ điển chính hiện có.
- Quan sát hộp thoại nhập trên cả giao diện Sáng, giao diện Tối, màn hình máy tính rộng và màn hình hẹp hơn: các vùng thống kê, cảnh báo và nhóm nút thao tác đều hiển thị đầy đủ, không che khuất hoặc khó phân biệt.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Hệ thống PHẢI xác định tính trùng lặp hoặc xung đột của các mục từ điển duy nhất dựa trên cụm chữ Hán gốc sau chuẩn hóa (loại bỏ khoảng trắng thừa đầu/cuối và quy chiếu tương đương Phồn thể/Giản thể), và KHÔNG ĐƯỢC xem hai cụm chữ Hán gốc khác nhau là trùng lặp chỉ vì chúng có cùng nghĩa tiếng Việt.
- **FR-002**: Hệ thống PHẢI bảo toàn đầy đủ mọi mục hợp lệ có cụm chữ Hán gốc sau chuẩn hóa khác nhau khi nhập từ điển — áp dụng cho cả chế độ "Thay toàn bộ thuật ngữ" lẫn "Chỉ thêm thuật ngữ" — bao gồm biến thể lỗi gõ nguyên tác, dạng viết tắt/đầy đủ và dị thể dùng chung nghĩa tiếng Việt.
- **FR-003**: Hệ thống PHẢI chỉ gộp hoặc xử lý trùng lặp đối với các mục thực sự trùng cụm chữ Hán gốc sau chuẩn hóa trong nội bộ tệp (hoặc trùng với mục đang có trong từ điển chính khi ở chế độ "Chỉ thêm thuật ngữ"), tuân theo quy tắc xử lý xung đột mà người dịch chọn (bỏ qua hoặc ghi đè).
- **FR-004**: Hệ thống PHẢI tính toán và hiển thị các chỉ số xem trước đúng theo ngữ cảnh chế độ nhập đang chọn:
  - Ở chế độ "Thay toàn bộ thuật ngữ": hiển thị tổng số mục đọc được từ tệp, số mục hợp lệ sẽ nạp thay thế từ điển chính, và số mục trùng nội bộ tệp / không hợp lệ (không tính trùng với từ điển cũ sắp bị xóa).
  - Ở chế độ "Chỉ thêm thuật ngữ": hiển thị tổng số mục đọc được từ tệp, số mục chữ Hán mới hợp lệ sẽ thêm, và số mục trùng lặp / xung đột dựa trên cụm chữ Hán gốc.
- **FR-005**: Hệ thống PHẢI giữ mọi con số thống kê nhất quán tuyệt đối giữa vùng tóm tắt trên cùng, nội dung mô tả trên thẻ chọn chế độ và hộp cảnh báo thay thế toàn bộ, đồng thời giải thích rõ lý do bất cứ khi nào số mục thực tế áp dụng nhỏ hơn tổng số mục đọc được từ tệp.
- **FR-006**: Hệ thống PHẢI giữ nguyên toàn bộ các mục trong hàng chờ kiểm duyệt khi thực hiện "Thay toàn bộ thuật ngữ", và PHẢI chặn thao tác thay thế nếu tệp nhập tạo ra 0 mục hợp lệ.
- **FR-007**: Hệ thống PHẢI hiển thị nút xác nhận chính "Thay toàn bộ thuật ngữ" theo kiểu nhấn mạnh dành cho hành động thay thế quan trọng khi có thể thực hiện, phân biệt rạch ròi với nút phụ "Hủy" và khác biệt rõ ràng với trạng thái vô hiệu hóa.
- **FR-008**: Hệ thống PHẢI bảo đảm độ tương phản dễ đọc cho toàn bộ thành phần trong hộp thoại nhập từ điển — bao gồm số liệu thống kê, nhãn trạng thái, hộp cảnh báo và các nút hành động — trên cả hai giao diện Sáng và Tối.
- **FR-009**: Hệ thống PHẢI áp dụng nhất quán nguyên tắc khử trùng theo cụm chữ Hán gốc ở bước lưu và gộp dữ liệu vào từ điển chính của truyện sau khi người dịch xác nhận, bảo đảm không có mục khác chữ Hán nào bị âm thầm loại bỏ sau khi đã xem trước hợp lệ.

### Key Entities *(include if feature involves data)*

- **Thuật ngữ từ điển (Glossary Entry)**: Đơn vị ánh xạ một cụm chữ Hán gốc sang nghĩa tiếng Việt kèm thông tin phân loại, ghi chú và ngày thêm; danh tính duy nhất được xác định bởi cụm chữ Hán gốc sau chuẩn hóa.
- **Bản tóm tắt xem trước nhập tệp (Import Preview Summary)**: Bộ số liệu động phản ánh kết quả dự kiến của chế độ nhập đang chọn, gồm tổng số mục đọc được, số mục hợp lệ sẽ áp dụng, và số mục trùng lặp hoặc bị loại kèm lý do.
- **Chế độ áp dụng khi nhập (Import Mode)**: Hai lựa chọn xử lý khi nhập tệp gồm "Chỉ thêm thuật ngữ" (giữ từ điển chính hiện có và áp dụng quy tắc Bỏ qua hoặc Ghi đè cho mục trùng) và "Thay toàn bộ thuật ngữ" (thay thế toàn bộ từ điển chính nhưng giữ nguyên hàng chờ kiểm duyệt).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% các mục có cụm chữ Hán gốc khác nhau trong tệp từ điển hợp lệ (bao gồm trường hợp tệp 400 mục có 4 cặp khác chữ Hán nhưng chung nghĩa tiếng Việt) được bảo toàn đầy đủ sau khi nhập ở cả hai chế độ mà không bị rơi mất mục nào ngoài ý muốn.
- **SC-002**: 100% các con số hiển thị tại vùng thống kê trên cùng, thẻ mô tả chế độ nhập và hộp cảnh báo khớp hoàn toàn với nhau và khớp chính xác với số lượng mục thực tế được lưu vào từ điển chính sau khi xác nhận.
- **SC-003**: Khi người dịch chọn "Thay toàn bộ thuật ngữ" với tệp gồm 400 cụm chữ Hán gốc khác nhau, bản xem trước hiển thị ngay 400 mục hợp lệ sẽ thay thế và 0 mục trùng nội bộ tệp, loại bỏ hoàn toàn hiện tượng hiển thị gây hiểu lầm "0 từ mới hợp lệ / 400 trùng lặp".
- **SC-004**: Trên cả giao diện Sáng và Tối, người dịch nhận diện ngay nút xác nhận "Thay toàn bộ thuật ngữ" là nút hành động khả dụng (tách biệt rõ với nút "Hủy" và trạng thái vô hiệu hóa) và đọc rõ 100% nội dung số liệu cùng hộp cảnh báo mà không bị mờ hoặc chìm vào nền.
- **SC-005**: 0 trường hợp vô tình xóa trắng từ điển chính khi tệp không có mục hợp lệ nào, và 100% các mục trong hàng chờ kiểm duyệt được giữ nguyên sau thao tác thay thế toàn bộ từ điển chính.

## Assumptions

- Định dạng tệp nhập/xuất hiện hành (tệp có cấu trúc và tệp cẩm nang văn xuôi) được giữ nguyên, không thay đổi cấu trúc dữ liệu lưu trữ lâu dài của từ điển.
- Chuẩn hóa cụm chữ Hán gốc vẫn tiếp tục loại bỏ khoảng trắng thừa hai đầu và xem các biến thể Phồn thể / Giản thể tương đương là cùng một cụm chữ Hán gốc.
- Phạm vi đặc tả này không bao gồm việc chỉnh sửa hoặc chuyển đổi nội dung trường phiên âm (pinyin) có sẵn trong các tệp từ điển cũ.
- Khi nhập gặp hai dòng trùng hệt cụm chữ Hán gốc trong cùng một tệp, hệ thống giữ quy tắc gộp nhất quán và thông báo rõ số lượng đã gộp cho người dịch.
- Không cần bổ sung câu hỏi làm rõ vì cả ba vấn đề và hành vi mong đợi đều đã xác định rõ ràng từ tệp mẫu và ảnh chụp màn hình do người dùng cung cấp.
