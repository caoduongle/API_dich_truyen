# Feature Specification: Giảm lãng phí request và nâng chất lượng dịch khi gặp phản hồi rỗng, sót chữ Hán

**Feature Branch**: `185-request-efficient-recovery`

**Created**: 2027-01-02

**Status**: Draft

**Input**: User description: "có cách nào tăng chất lượng dịch truyện không; tôi dịch truyện bằng API gemini 3.5 flash lite; tôi có 8 API; hạn mức mỗi API là 500 request 1 ngày; nhưng mỗi ngày tôi cũng chỉ dịch được tối đa 100-200 chương do lúc dịch cứ trả rỗng; lỗi sót chữ hán; lỗi v.v dẫn đến đệ quy; mà đệ quy chia để dịch thì lại rỗng tiếp; vòng lặp đến nỗi phải kích hoạt cứu nguy mà vẫn tốn request; có cách nào cải thiện tình trạng này không"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Nhận diện đúng nguyên nhân phản hồi rỗng và chọn cách phục hồi phù hợp thay vì luôn chia nhỏ (Priority: P1)

Khi dịch một chương mà dịch vụ AI trả về kết quả trống, hệ thống phải phân biệt được lý do thực sự (bị cắt ngang vì quá dài, bị từ chối do nội dung/trích dẫn, lỗi tạm thời của dịch vụ, phản hồi có nội dung nhưng bị đọc sót, hay thực sự trống) và chỉ áp dụng cách phục hồi có khả năng thành công cho đúng lý do đó. Việc chia nhỏ văn bản chỉ được dùng khi nguyên nhân thực sự liên quan đến độ dài hoặc nội dung cục bộ; các trường hợp chia nhỏ không giúp được thì không được chia.

**Why this priority**: Đây là nguồn lãng phí lớn nhất: một lỗi rỗng bị xử lý sai cách sẽ nhân đôi số request ở mỗi tầng chia (1 → 2 → 4 → 8) mà vẫn rỗng, cuối cùng rơi về cứu nguy, khiến người dùng chỉ dịch được 100–200 chương/ngày dù có đủ hạn mức cho nhiều hơn.

**Independent Test**: Giả lập lần lượt từng loại phản hồi trống (bị cắt vì quá dài, bị từ chối nội dung, lỗi tạm thời, nội dung nằm rải rác nhiều phần, trống thật) cho cùng một chương và đếm số request đã dùng; xác nhận mỗi loại đi đúng nhánh phục hồi và không loại nào kích hoạt chia đệ quy vô ích.

**Acceptance Scenarios**:

1. **Given** dịch vụ AI trả phản hồi có nội dung nhưng nội dung bị tách thành nhiều phần, **When** hệ thống đọc kết quả, **Then** hệ thống ghép đủ các phần thành bản dịch hợp lệ và không coi đó là phản hồi rỗng.
2. **Given** phản hồi trống do bị cắt ngang vì độ dài đầu ra, **When** hệ thống phục hồi, **Then** hệ thống chia văn bản thành các phần nhỏ hơn (chia nhỏ là cách phù hợp) và không thử lại nguyên khối như cũ.
3. **Given** phản hồi trống do bị từ chối vì nội dung hoặc trích dẫn, **When** lượt thử lại đầu tiên với cùng nội dung vẫn bị từ chối, **Then** hệ thống không tiếp tục chia đệ quy nhiều tầng mà chuyển ngay sang phương án cục bộ ít tốn request nhất cho riêng phần bị từ chối và đánh dấu chương cần rà soát.
4. **Given** phản hồi trống do lỗi tạm thời của dịch vụ, **When** hệ thống phục hồi, **Then** hệ thống thử lại đúng phân đoạn đó (có thể bằng khóa khác) sau khoảng chờ hợp lý, không chia nhỏ văn bản.

---

### User Story 2 - Ngân sách request cho mỗi chương, chặn vòng lặp đệ quy đốt hạn mức (Priority: P1)

Mỗi chương có một ngân sách request tối đa cho toàn bộ quá trình dịch thô, biên tập và phục hồi. Khi gần chạm ngân sách, hệ thống ngừng mở thêm nhánh chia mới, hoàn tất các phần còn lại bằng phương án cục bộ không tốn request (hoặc tốn ít nhất), lưu kết quả tốt nhất hiện có và đưa chương vào danh sách cần rà soát kèm lý do cụ thể, để hạn mức còn lại được dùng cho các chương khác.

**Why this priority**: Kể cả khi nhận diện lỗi đúng, vẫn có chương "khó" liên tục thất bại; nếu không có trần chặn, một chương có thể ngốn hàng chục request. Trần ngân sách bảo đảm thông lượng hằng ngày dự đoán được.

**Independent Test**: Cho một chương luôn thất bại ở mọi phân đoạn; xác nhận tổng số request dùng cho chương đó không vượt ngân sách, chương vẫn được lưu với nội dung tốt nhất có thể và xuất hiện trong danh sách cần rà soát; các chương sau vẫn dịch bình thường.

**Acceptance Scenarios**:

1. **Given** một chương liên tục thất bại ở mọi phân đoạn, **When** số request đã dùng cho chương đạt ngân sách, **Then** hệ thống dừng gọi thêm, hoàn thiện các phần còn thiếu bằng phương án cục bộ, lưu chương và ghi lý do vào danh sách cần rà soát.
2. **Given** một chương bình thường không gặp lỗi, **When** dịch xong, **Then** số request dùng không vượt mức tiêu chuẩn của luồng bình thường và không bị ảnh hưởng bởi ngân sách.
3. **Given** người dùng đang dịch hàng loạt, **When** một chương bị dừng do chạm ngân sách, **Then** hàng đợi tự động chuyển sang chương kế tiếp mà không cần thao tác thủ công.

---

### User Story 3 - Sửa cục bộ đúng đoạn sót chữ Hán hoặc thiếu đoạn thay vì dịch lại cả khối (Priority: P2)

Khi bản dịch chỉ sót chữ Hán hoặc thiếu ở một vài đoạn, hệ thống phải giữ nguyên các đoạn đã dịch tốt và chỉ dịch lại riêng các đoạn lỗi (gộp nhiều đoạn lỗi vào cùng một lượt khi có thể), ở mọi tầng xử lý — không chỉ ở lượt đầu tiên. Chữ Hán còn sót là tên riêng/thuật ngữ đã có trong từ điển thì phải được thay trực tiếp bằng bản dịch trong từ điển mà không tốn request.

**Why this priority**: Sót chữ Hán là nguyên nhân thứ hai kích hoạt chia đệ quy; sửa đúng chỗ giúp tiết kiệm request và tránh làm hỏng các đoạn đã tốt.

**Independent Test**: Cho một chương có 2 đoạn sót chữ Hán trong số 20 đoạn (một đoạn sót tên riêng có trong từ điển, một đoạn sót câu thường); xác nhận đoạn sót tên riêng được sửa không tốn request, đoạn còn lại được sửa bằng tối đa 1 request, 18 đoạn kia giữ nguyên.

**Acceptance Scenarios**:

1. **Given** bản dịch có ít đoạn sót chữ Hán so với tổng số đoạn, **When** hệ thống phục hồi ở bất kỳ tầng nào, **Then** chỉ các đoạn lỗi được dịch lại, gộp trong một lượt, các đoạn tốt giữ nguyên.
2. **Given** chữ Hán còn sót trùng với mục đã có trong từ điển truyện, **When** hệ thống hậu kiểm, **Then** chữ Hán đó được thay trực tiếp bằng bản dịch trong từ điển mà không gửi request mới.
3. **Given** số đoạn lỗi chiếm đa số chương, **When** hệ thống phục hồi, **Then** hệ thống mới xét đến việc dịch lại cả phân đoạn.

---

### User Story 4 - Theo dõi hiệu quả sử dụng hạn mức để người dùng biết request đang bị tiêu vào đâu (Priority: P3)

Người dùng xem được thống kê theo ngày: số chương đã dịch, số request đã dùng, số request trung bình mỗi chương, số request tiêu vào phục hồi lỗi chia theo loại nguyên nhân (rỗng do cắt ngang, bị từ chối, lỗi tạm thời, sót chữ Hán, thiếu đoạn), và danh sách các chương tốn nhiều request nhất.

**Why this priority**: Giúp người dùng xác minh cải thiện thực tế và phát hiện truyện/chương gây lãng phí, nhưng không trực tiếp giảm request nên xếp sau.

**Independent Test**: Sau khi dịch một nhóm chương có lẫn lỗi giả lập, mở phần thống kê và đối chiếu số liệu với số request thực tế đã ghi nhận.

**Acceptance Scenarios**:

1. **Given** người dùng đã dịch nhiều chương trong ngày, **When** mở phần thống kê, **Then** thấy tổng request, số chương, request trung bình/chương và phân loại request phục hồi theo nguyên nhân.
2. **Given** chưa dịch chương nào trong ngày, **When** mở phần thống kê, **Then** thấy trạng thái trống với hướng dẫn rõ ràng.

---

### Edge Cases

- **Tất cả khóa cùng hết hạn mức giữa chừng**: Dừng hàng đợi an toàn, không rơi vào cứu nguy hàng loạt, giữ nguyên tiến độ để tiếp tục ngày sau.
- **Phân đoạn không thể chia nhỏ thêm (chỉ 1 câu/1 đoạn)**: Không thử chia tiếp; thử lại tối đa một lần rồi dùng phương án cục bộ.
- **Cùng một nội dung bị từ chối lặp lại**: Nhận biết lặp lại và không gửi lại nội dung y hệt quá một lần.
- **Phản hồi có nội dung nhưng sai định dạng yêu cầu**: Cứu lấy phần văn bản dùng được nếu hợp lệ trước khi coi là thất bại.
- **Chương có tiêu đề và đoạn thoại ngắn lặp lại**: Các cơ chế phục hồi không được làm mất tiêu đề hay gộp/xóa đoạn thoại hợp lệ.
- **Người dùng hủy hoặc đổi chương giữa lúc phục hồi**: Dừng mọi request còn lại của chương đó ngay, không tính thêm request.
- **Ngân sách chạm đúng lúc đang chờ hồi phục giới hạn tốc độ**: Thời gian chờ không bị tính là request; chỉ request thực sự gửi đi mới bị trừ ngân sách.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Hệ thống PHẢI phân loại mỗi phản hồi không dùng được thành một trong các nhóm nguyên nhân: bị cắt ngang do độ dài, bị từ chối do nội dung/trích dẫn, lỗi tạm thời của dịch vụ, sai định dạng, sót chữ Hán, thiếu/thừa đoạn, hoặc trống không rõ lý do.
- **FR-002**: Hệ thống PHẢI đọc và ghép đầy đủ mọi phần nội dung văn bản trong một phản hồi trước khi kết luận phản hồi là rỗng.
- **FR-003**: Hệ thống PHẢI chỉ áp dụng chia nhỏ văn bản cho các nhóm nguyên nhân mà chia nhỏ có khả năng khắc phục (bị cắt do độ dài, lỗi cục bộ ở một phần nội dung); các nhóm khác PHẢI dùng cách phục hồi riêng (thử lại cùng phân đoạn, đổi khóa, phương án cục bộ).
- **FR-004**: Hệ thống KHÔNG ĐƯỢC gửi lại nội dung y hệt đã bị từ chối vì nội dung quá một lần trong cùng một lượt dịch chương.
- **FR-005**: Hệ thống PHẢI áp dụng một ngân sách request tối đa cho mỗi chương (bao gồm dịch thô, biên tập và mọi lượt phục hồi); giá trị mặc định hợp lý và người dùng có thể điều chỉnh.
- **FR-006**: Khi một chương chạm ngân sách, hệ thống PHẢI ngừng gửi request mới cho chương đó, hoàn thiện phần còn thiếu bằng phương án cục bộ, lưu kết quả tốt nhất và đưa chương vào danh sách cần rà soát kèm lý do.
- **FR-007**: Hệ thống PHẢI sửa riêng các đoạn sót chữ Hán hoặc thiếu đoạn (gộp nhiều đoạn lỗi vào cùng một lượt khi có thể) ở mọi tầng phục hồi, giữ nguyên các đoạn đã đạt.
- **FR-008**: Hệ thống PHẢI thay trực tiếp chữ Hán còn sót trùng với mục trong từ điển truyện bằng bản dịch tương ứng mà không gửi request mới.
- **FR-009**: Hệ thống PHẢI giảm kích thước phân đoạn chủ động cho các chương dài ngay từ lượt đầu khi kích thước vượt ngưỡng an toàn, để giảm khả năng bị cắt ngang, thay vì chờ thất bại mới chia.
- **FR-010**: Hệ thống PHẢI ghi nhận số request thực sự đã gửi theo chương, theo ngày và theo nhóm nguyên nhân phục hồi, và hiển thị thống kê này cho người dùng với đủ trạng thái đang tải, trống và lỗi.
- **FR-011**: Các cải tiến PHẢI giữ nguyên các bảo đảm hiện có về tiêu đề chương, thứ tự/toàn vẹn phân đoạn, từ điển và cấu trúc đoạn 1-1.
- **FR-012**: Thời gian chờ hồi phục giới hạn tốc độ KHÔNG ĐƯỢC tính vào ngân sách request; chỉ request thực sự gửi đi mới bị trừ.

### Key Entities *(include if feature involves data)*

- **Nguyên nhân thất bại (Failure Cause)**: Nhóm lý do của một phản hồi không dùng được, quyết định cách phục hồi được phép áp dụng.
- **Ngân sách request chương (Chapter Request Budget)**: Số request tối đa cho một chương, số đã dùng và trạng thái đã chạm trần hay chưa.
- **Bản ghi sử dụng request (Request Usage Record)**: Số request đã gửi gắn với chương, ngày, giai đoạn (dịch thô/biên tập/phục hồi) và nguyên nhân phục hồi.
- **Mục cần rà soát (Review Entry)**: Chương được lưu với kết quả tốt nhất nhưng còn lỗi, kèm lý do (ví dụ chạm ngân sách, bị từ chối nội dung).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Với cùng hạn mức hằng ngày, số chương dịch hoàn tất mỗi ngày tăng ít nhất gấp đôi so với mức hiện tại (từ 100–200 lên tối thiểu 300 chương/ngày với bộ truyện tương đương).
- **SC-002**: Chương không gặp lỗi dùng không quá mức request của luồng bình thường (tối đa 4 request cho dịch thô và biên tập).
- **SC-003**: Không chương nào vượt ngân sách request đã đặt; mặc định không quá 12 request/chương kể cả khi mọi lượt đều thất bại.
- **SC-004**: 0% trường hợp phản hồi bị từ chối do nội dung hoặc có nội dung nhưng bị đọc sót dẫn đến chia đệ quy nhiều tầng.
- **SC-005**: Ít nhất 90% chương chỉ sót chữ Hán hoặc thiếu đoạn ở dưới 20% số đoạn được sửa xong bằng tối đa 1 request phục hồi, giữ nguyên 100% các đoạn tốt.
- **SC-006**: Tỷ lệ chương phải dùng phương án cứu nguy cuối cùng giảm ít nhất 50% so với hiện tại.
- **SC-007**: Người dùng xem được tổng request, request trung bình/chương và phân loại request phục hồi theo nguyên nhân của ngày hiện tại trong vòng 2 thao tác.
- **SC-008**: 100% bộ kiểm thử và kiểm định chất lượng hiện có tiếp tục đạt sau thay đổi, không hồi quy về tiêu đề, thứ tự phân đoạn và từ điển.

## Assumptions

- Người dùng dùng một mô hình dịch nhanh, chi phí thấp với nhiều khóa, mỗi khóa có hạn mức request cố định theo ngày; hạn mức được đo bằng số request gửi đi, không phụ thuộc độ dài.
- Mức "hiện tại" để so sánh là 100–200 chương/ngày do người dùng báo cáo; đo lại trên cùng bộ truyện khi nghiệm thu.
- Ngân sách mặc định 12 request/chương là điểm khởi đầu hợp lý và người dùng có thể thay đổi; chương chạm ngân sách được lưu kèm đánh dấu cần rà soát thay vì bị bỏ trống.
- Phương án cục bộ không tốn request (thay theo từ điển, phiên âm Hán-Việt) được chấp nhận làm kết quả tạm cho phần bị từ chối, đi kèm đánh dấu cần rà soát.
- Không thay đổi cấu trúc lưu trữ chương hiện có ngoài việc bổ sung thông tin thống kê sử dụng; không đổi nhà cung cấp mô hình.
- Nâng chất lượng trong phạm vi này đến từ việc giảm cắt ngang, giảm sót chữ Hán và giữ nguyên đoạn tốt; không bao gồm thay đổi văn phong hay bổ sung mô hình khác.
