# Feature Specification: Đảm bảo tiêu đề chương tiếng Việt khi dịch và xuất TXT

**Feature Branch**: `179-chapter-title-preservation-export`
**Created**: 2026-12-16
**Status**: Draft
**Input**: User description: "kiểm tra lại phần đảm bảo tiêu đề; nhiều khi tiêu đề chương bị thiếu hoặc khi xuất file txt để đăng truyện thì tiêu đề bị chuyển sang tiếng trung"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Bảo đảm dịch và giữ nguyên tiêu đề tiếng Việt xuyên suốt quá trình dịch (Priority: P1)

Người dùng nhập truyện tiếng Trung (từ tệp văn bản, tệp sách điện tử hoặc nhập tay) và thực hiện dịch tự động hoặc dịch từng chương. Dù tên chương gốc được tách riêng thành siêu dữ liệu của chương hay nằm trực tiếp ở dòng đầu tiên của nội dung nguồn, hệ thống phải bảo đảm tiêu đề chương được dịch sang tiếng Việt ngay khi dịch và luôn được giữ nguyên ở dòng đầu tiên xuyên suốt các vòng dịch thô, chuốt văn phong và sửa lỗi từng đoạn.

**Why this priority**: Nếu tiêu đề bị bỏ sót ngay từ khâu dịch hoặc bị rơi mất khi chuốt văn, người dùng phải dò lại toàn bộ hàng trăm chương để tự dịch và điền tay từng tiêu đề trước khi đăng truyện.

**Independent Test**: Có thể kiểm thử độc lập bằng cách dịch một chương có tiêu đề tiếng Trung được lưu ở siêu dữ liệu riêng (không nằm trong phần thân văn bản nguồn), một chương có tiêu đề nằm sẵn ở dòng đầu của văn bản nguồn, và một chương mang nhãn đặc biệt (như Lời mở đầu, Ngoại truyện, Vĩ thanh), rồi cho chạy qua các bước dịch thô, chuốt văn phong nhiều vòng và sửa lỗi cục bộ để xác minh mỗi chương đều có đúng một dòng tiêu đề tiếng Việt sạch tách biệt ở đầu bản dịch.

**Acceptance Scenarios**:

1. **Given** một chương nguồn có tiêu đề tiếng Trung lưu riêng ở thông tin chương và phần thân văn bản nguồn không lặp lại dòng tiêu đề đó, **When** người dùng dịch chương, **Then** bản dịch hoàn chỉnh phải có đầy đủ tiêu đề tiếng Việt tương ứng nằm tách biệt ở đầu chương (cách đoạn mở đầu bởi một dòng trống), không bị bỏ thiếu chỉ còn nội dung thân.
2. **Given** một chương đã có tiêu đề tiếng Việt ở đầu bản dịch thô, **When** hệ thống thực hiện chuốt văn phong nhiều vòng hoặc sửa lỗi từng đoạn ở phần thân hoặc tiêu đề, **Then** tiêu đề tiếng Việt vẫn được giữ nguyên vẹn ở dòng đầu, không bị xóa mất, không bị ghép dính vào câu văn mở đầu và không bị nhân đôi thành hai dòng tiêu đề.
3. **Given** một chương mang tiêu đề đặc biệt không theo mẫu `Chương <số>` (ví dụ: Mở đầu, Lời mở đầu, Ngoại truyện, Vĩ thanh, Chương cuối, Hậu ký, Quyển, Tập, Hồi hoặc các từ tương ứng tiếng Trung), **When** hệ thống dịch và chuẩn hóa kết quả, **Then** tiêu đề đặc biệt sau khi dịch được nhận diện hợp lệ và bảo toàn nguyên vẹn ở đầu chương.
4. **Given** một chương nguồn đã chứa sẵn dòng tiêu đề tiếng Trung ở dòng đầu tiên trùng khớp với tên chương ở siêu dữ liệu, **When** hệ thống dịch chương, **Then** bản dịch cuối cùng chỉ xuất hiện duy nhất một dòng tiêu đề tiếng Việt sạch ở đầu chương, không bị lặp lại hai lần.

---

### User Story 2 - Xuất tệp TXT đăng truyện luôn dùng tiêu đề tiếng Việt sạch, không bao giờ lọt tiếng Trung (Priority: P1)

Người dùng mở chức năng xuất tệp `.txt` (chế độ Web Truyện hoặc Làm Audio) hoặc đăng chương qua luồng xuất bản dùng chung định dạng Web để chuẩn bị đăng tải cho độc giả Việt Nam. Mọi tiêu đề chương xuất ra trong tệp `.txt` đều phải là tiếng Việt sạch sẽ, đúng số thứ tự/ý nghĩa, không bao giờ chuyển thành chữ Hán ngay cả với các chương cũ từng bị thiếu tiêu đề trong phần thân bản dịch.

**Why this priority**: Xuất tệp `.txt` là bước ra thành phẩm để đăng lên nền tảng đọc truyện; việc lọt tiêu đề chữ Hán làm hỏng trải nghiệm độc giả, làm rối mục lục trang đăng truyện và buộc người dùng phải mở từng file `.txt` kiểm tra sửa thủ công.

**Independent Test**: Có thể kiểm thử độc lập bằng cách chuẩn bị các chương mẫu gồm: (a) chương có tiêu đề tiếng Việt chuẩn, (b) chương có tiêu đề bọc ký tự trang trí/định dạng hoặc tiêu đề đặc biệt, (c) chương cũ bị thiếu tiêu đề trong bản dịch nhưng siêu dữ liệu còn tên tiếng Trung (như chữ số Hán hoặc tên chương Hán), và (d) chương đã được người dùng tự sửa tiêu đề tiếng Việt. Thực hiện xuất `.txt` cho cả hai chế độ Web và Audio để kiểm tra không có ký tự chữ Hán nào lọt vào dòng tiêu đề xuất ra.

**Acceptance Scenarios**:

1. **Given** một chương đã dịch có dòng tiêu đề tiếng Việt chuẩn ở đầu bản dịch, **When** người dùng xuất tệp `.txt` ở chế độ Web Truyện hoặc Làm Audio, **Then** tệp xuất ra sử dụng chính xác tiêu đề tiếng Việt đó ở phần đầu chương và loại bỏ dòng tiêu đề khỏi phần thân để không bị lặp lại hai lần.
2. **Given** một chương có tiêu đề tiếng Việt ở đầu bản dịch nhưng kèm ký tự trang trí/định dạng (như dấu sao, dấu thăng hoặc dấu gạch ngang) hoặc là tiêu đề đặc biệt (như Lời mở đầu, Ngoại truyện, Chương cuối), **When** người dùng xuất tệp `.txt`, **Then** hệ thống vẫn nhận diện đúng tiêu đề tiếng Việt đó, làm sạch ký tự trang trí thừa và tuyệt đối không thay thế bằng tên chương tiếng Trung gốc ở siêu dữ liệu.
3. **Given** một chương cũ đã dịch bị thiếu tiêu đề tiếng Việt trong bản dịch (và tên chương trong siêu dữ liệu vẫn là tiếng Trung), **When** người dùng xuất tệp `.txt`, **Then** hệ thống tuyệt đối không giữ nguyên phần chữ Hán vào tiêu đề xuất bản; thay vào đó hệ thống chuyển số chương (kể cả số chữ Hán sang chữ số Ả Rập hoặc dùng thứ tự chương trong truyện) thành tiêu đề tiếng Việt sạch dạng `Chương <số>` và hiển thị thông báo rõ ràng số lượng/danh sách các chương đã phải dùng tiêu đề dự phòng để người dùng biết.
4. **Given** người dùng đã chỉnh sửa hoặc đặt lại tên chương bằng tiếng Việt trên thông tin chương hoặc trực tiếp ở dòng đầu bản dịch, **When** người dùng xuất tệp `.txt`, **Then** tiêu đề tiếng Việt do người dùng chỉnh sửa được giữ nguyên khi xuất bản, không bị ghi đè lại bằng tiêu đề tiếng Trung gốc.
5. **Given** các luồng xuất `.txt` (chế độ Web, chế độ Audio) và các luồng đăng truyện dùng chung bộ định dạng chương Web, **When** tạo nội dung chương đầu ra, **Then** tất cả đều áp dụng nhất quán cùng một quy tắc chọn tiêu đề tiếng Việt sạch và chặn tuyệt đối chữ Hán ở tiêu đề.

---

### User Story 3 - Phát hiện và tự động bổ sung/sửa riêng tiêu đề bị thiếu hoặc sót chữ Hán (Priority: P2)

Khi người dùng có các chương đã dịch trước đó bị thiếu tiêu đề tiếng Việt hoặc tiêu đề vẫn còn sót chữ Hán, hệ thống tự động nhận diện chúng là lỗi cục bộ về tiêu đề trong kiểm định chất lượng và hàng chờ rà soát, đồng thời cho phép tự động dịch bổ sung hoặc sửa riêng phần tiêu đề mà không phải dịch lại toàn bộ thân chương.

**Why this priority**: Giúp người dùng xử lý dứt điểm kho chương cũ bị mất hoặc sai tiêu đề với chi phí thời gian và hạn mức AI tối thiểu thay vì phải mở từng chương sửa tay hoặc dịch lại cả chương dài.

**Independent Test**: Có thể kiểm thử độc lập bằng cách đưa vào hệ thống một chương đã dịch đầy đủ phần thân tiếng Việt nhưng thiếu dòng tiêu đề ở đầu (hoặc dòng tiêu đề còn chứa chữ Hán), chạy kiểm định chất lượng và chạy rà soát/sửa cục bộ, rồi xác minh chỉ tiêu đề chương được bổ sung/dịch lại sang tiếng Việt sạch trong khi toàn bộ đoạn thân đã dịch vẫn giữ nguyên 100%.

**Acceptance Scenarios**:

1. **Given** một chương đã hoàn tất dịch phần thân nhưng bị thiếu tiêu đề tiếng Việt hợp lệ hoặc tiêu đề chứa chữ Hán, **When** hệ thống kiểm định chất lượng hoặc phân loại vào hàng chờ rà soát, **Then** chương này được đánh dấu là lỗi cục bộ ở tiêu đề với mô tả rõ nguyên nhân (thiếu tiêu đề hoặc tiêu đề còn chữ Hán), tách biệt với lỗi toàn chương.
2. **Given** một chương đang bị gắn lỗi tiêu đề (thiếu tiêu đề hoặc tiêu đề sót chữ Hán) và có tên chương nguồn hoặc ngữ cảnh đầu chương, **When** người dùng kích hoạt tự động rà soát hoặc sửa lỗi cục bộ cho chương đó, **Then** hệ thống chỉ dịch/khôi phục riêng tiêu đề sang tiếng Việt và giữ nguyên toàn bộ các đoạn nội dung thân đã dịch trước đó.
3. **Given** tiêu đề tiếng Việt vừa được tự động bổ sung hoặc sửa thành công, **When** hoàn tất lưu kết quả, **Then** lỗi tiêu đề trên chương đó tự động được xóa khỏi danh sách cần rà soát và lần xuất tệp `.txt` tiếp theo xuất ra đầy đủ tiêu đề tiếng Việt (gồm cả phần phụ đề đã dịch nếu có).

---

### Edge Cases

- **Chuyển đổi chữ số Hán phức tạp khi tạo tiêu đề dự phòng**: Tên chương gốc chứa các số ghép tiếng Trung như hàng chục, hàng trăm hoặc có `零`/`〇` (ví dụ `第十二章`, `第一百零五章`, `第二百三十章`); việc quy đổi sang số Ả Rập để tạo tiêu đề `Chương <số>` phải chính xác, không được ghép từng chữ số rời hoặc làm rơi chữ Hán sót lại.
- **Tiêu đề đặc biệt không có số chương**: Các chương có nhãn như phần mở đầu, ngoại truyện, vĩ thanh, chương kết hoặc hậu ký không có số thứ tự; khi quy đổi hoặc giữ định dạng tiêu đề phải nhận diện đúng nhãn tiếng Việt tương ứng thay vì ép sai thành `Chương 1: <tiếng Trung>`.
- **Tiêu đề bị bọc định dạng hoặc dính liền vào đoạn mở đầu**: Bản dịch trả về tiêu đề nằm trong dấu nhấn mạnh, tiêu đề gạch đầu dòng, phân cách trang trí hoặc viết nối cùng một dòng với câu mở đầu câu chuyện; hệ thống phải tách sạch tiêu đề ra dòng riêng mà không làm mất câu văn đầu tiên của truyện.
- **Tiêu đề xuất hiện trùng ở cả tên chương và dòng đầu văn bản nguồn**: Chương vừa mang tên chương ở siêu dữ liệu vừa có dòng đầu nội dung trùng nội dung đó; khi dịch và khi xuất không được sinh ra hai dòng tiêu đề lặp nhau.
- **Xuất `.txt` cho chương cũ khi không có kết nối mạng hoặc chưa cấu hình khóa AI**: Người dùng vẫn phải xuất được tệp `.txt` ngay lập tức ở phía máy khách với tiêu đề tiếng Việt sạch (dùng tiêu đề tiếng Việt hiện có hoặc tiêu đề dự phòng theo số chương), không bị chặn chờ gọi dịch AI và có cảnh báo rõ nếu chương nào dùng tiêu đề dự phòng.
- **Giữ nhãn nhiều phần hợp lệ và dọn nhãn chia kỹ thuật thừa**: Tiêu đề chứa thông tin phân phần nội dung hợp lệ của truyện (như `(Thượng)`, `(Trung)`, `(Hạ)`) cần được giữ nguyên ý nghĩa, trong khi nhãn chia gói kỹ thuật thừa (như `(1/2)`, `[Phần 1]`) được làm sạch gọn gàng khi chuẩn hóa tiêu đề xuất bản.
- **Xuất phạm vi "Toàn bộ dự án" khi vẫn còn chương chưa dịch**: Với chương chưa có nội dung dịch tiếng Việt được bao gồm trong tệp xuất, dòng tiêu đề xuất bản vẫn không được phép đổ thẳng chữ Hán thô của tên chương gốc ra tệp `.txt`.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Hệ thống PHẢI bảo đảm tiêu đề chương luôn được đưa vào quá trình dịch và tạo ra tiêu đề tiếng Việt ở đầu bản dịch, ngay cả khi văn bản thân chương đầu vào ban đầu không chứa dòng tiêu đề.
- **FR-002**: Hệ thống PHẢI giữ nguyên đúng một dòng tiêu đề tiếng Việt tách biệt ở đầu chương (cách phần thân bởi dòng trống) xuyên suốt các bước dịch thô, chuốt văn phong nhiều vòng và sửa lỗi từng đoạn; không được làm mất tiêu đề, ghép dính vào câu mở đầu hay nhân đôi tiêu đề.
- **FR-003**: Hệ thống PHẢI nhận diện chính xác cả tiêu đề đánh số (số Ả Rập, số La Mã, số chữ tiếng Việt, số tiếng Trung quy đổi) lẫn các tiêu đề chương đặc biệt (Lời mở đầu, Mở đầu, Ngoại truyện, Vĩ thanh, Chương cuối, Hậu ký, Quyển, Tập, Hồi) kể cả khi có ký tự trang trí/định dạng đi kèm.
- **FR-004**: Khi chuẩn bị nội dung xuất tệp `.txt` (cho cả chế độ Web Truyện và Làm Audio), hệ thống PHẢI ưu tiên lấy tiêu đề tiếng Việt hợp lệ từ đầu bản dịch (sau khi làm sạch ký tự trang trí thừa) hoặc từ tên chương tiếng Việt đã được lưu của chương.
- **FR-005**: Hệ thống TUYỆT ĐỐI KHÔNG được xuất nguyên văn ký tự chữ Hán từ tên chương gốc vào dòng tiêu đề trong tệp `.txt` xuất bản.
- **FR-006**: Khi chương được xuất `.txt` không có tiêu đề tiếng Việt hợp lệ nào (thiếu tiêu đề trong bản dịch và tên chương gốc vẫn còn chữ Hán), hệ thống PHẢI tạo tiêu đề tiếng Việt dự phòng sạch không chứa chữ Hán theo mẫu chuẩn `Chương <số>` (ưu tiên quy đổi số chương từ tên gốc nếu nhận diện được, ngược lại dùng số thứ tự chương trong dự án), đồng thời thông báo rõ cho người dùng số lượng và nhận diện các chương đã phải dùng tiêu đề dự phòng.
- **FR-007**: Khi trích xuất tiêu đề từ phần đầu bản dịch để đưa lên dòng tiêu đề xuất bản, hệ thống PHẢI loại bỏ dòng tiêu đề gốc đó khỏi phần thân nội dung để tránh lặp tiêu đề, đồng thời bảo đảm không bao giờ xóa nhầm một câu văn mở đầu thật sự của truyện.
- **FR-008**: Hệ thống PHẢI tôn trọng tiêu đề tiếng Việt đã được người dùng chỉnh sửa hoặc lưu trên thông tin chương khi xuất tệp `.txt`, không tự ý ghi đè bằng tên chương tiếng Trung ban đầu (nếu dòng đầu bản dịch đã có tiêu đề tiếng Việt sạch do người dùng chỉnh sửa trực tiếp thì giữ dòng đầu bản dịch; nếu bản dịch thiếu tiêu đề hoặc còn tiêu đề lỗi/tiếng Trung thì ưu tiên tiêu đề tiếng Việt sạch trên thông tin chương).
- **FR-009**: Hệ thống kiểm định chất lượng và hàng chờ rà soát PHẢI phát hiện và phân loại các chương đã dịch bị thiếu tiêu đề tiếng Việt hoặc tiêu đề còn sót chữ Hán là lỗi cục bộ về tiêu đề.
- **FR-010**: Hệ thống PHẢI hỗ trợ tự động dịch hoặc khôi phục riêng tiêu đề chương sang tiếng Việt sạch cho các chương mắc lỗi tiêu đề mà không phải dịch lại phần thân nội dung đã dịch của chương đó.
- **FR-011**: Mọi tính năng xuất bản hoặc đăng truyện dùng chung bộ chuẩn hóa chương Web PHẢI kế thừa cùng một quy tắc phân giải tiêu đề tiếng Việt sạch và chống lọt chữ Hán ở tiêu đề.
- **FR-012**: Hệ thống PHẢI giữ nguyên quy ước định dạng đầu ra của chế độ Web Truyện, chế độ Làm Audio và quy ước đặt tên tệp `.txt` hiện có đối với các chương đã có tiêu đề tiếng Việt hợp lệ.

### Key Entities

- **Tiêu đề chương nguồn**: Tên chương nguyên bản thu được khi nhập truyện hoặc trích từ dòng đầu của văn bản nguồn; có thể mang số chương tiếng Trung, tiêu đề phụ tiếng Trung hoặc nhãn đặc biệt.
- **Tiêu đề chương tiếng Việt**: Tiêu đề đầu ra sau dịch và chuẩn hóa (gồm số/nhãn chương và phần tên phụ tiếng Việt sạch chữ Hán), dùng để hiển thị trong bản dịch, danh sách chương và dòng đầu của tệp xuất `.txt`.
- **Bản ghi lỗi tiêu đề**: Thông tin ghi nhận chương đã dịch đang bị thiếu tiêu đề tiếng Việt hoặc tiêu đề còn sót chữ Hán, thuộc nhóm lỗi cục bộ để rà soát và sửa riêng phần tiêu đề.
- **Tệp văn bản xuất bản (.TXT)**: Tệp thành phẩm gộp một hoặc nhiều chương theo chế độ Web Truyện hoặc Làm Audio, trong đó mỗi chương bắt buộc có dòng tiêu đề tiếng Việt sạch không chứa chữ Hán.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% chương mới được dịch từ đầu hoặc khôi phục qua quy trình chuẩn đều có đúng một dòng tiêu đề tiếng Việt sạch tách biệt ở đầu bản dịch (không bị mất tiêu đề khi chuốt văn hay nhân đôi tiêu đề).
- **SC-002**: 0% dòng tiêu đề trong tệp `.txt` xuất bản (cả chế độ Web Truyện và Làm Audio) còn chứa ký tự chữ Hán, kể cả trên các dự án cũ từng bị thiếu tiêu đề trong bản dịch.
- **SC-003**: 100% các biến thể tiêu đề tiếng Việt phổ biến (tiêu đề chuẩn, tiêu đề bọc ký tự định dạng/trang trí, và tiêu đề đặc biệt như Mở đầu/Ngoại truyện/Vĩ thanh) được nhận diện và giữ nguyên chính xác khi xuất `.txt`.
- **SC-004**: Với chương đã dịch bị thiếu hoặc sót chữ Hán ở riêng tiêu đề, người dùng có thể sửa xong tiêu đề bằng thao tác rà soát/sửa cục bộ chỉ tác động lên phần tiêu đề trong khi giữ nguyên 100% nội dung thân chương đã dịch, giảm ít nhất 90% thời gian và tài nguyên so với dịch lại cả chương.
- **SC-005**: 100% các lần xuất `.txt` có phát sinh tiêu đề dự phòng dạng `Chương <số>` do chương cũ thiếu phụ đề tiếng Việt đều hiển thị thông báo rõ ràng giúp người dùng nhận biết ngay các chương cần bổ sung hoặc rà soát.

## Assumptions

- Dữ liệu truyện đầu vào chủ yếu là tiểu thuyết tiếng Trung (hoặc song ngữ/tiếng Việt đã nhập sẵn) nơi tên chương gốc có thể lưu riêng khỏi phần thân hoặc đi kèm ở dòng đầu.
- Thao tác xuất tệp `.txt` luôn thực thi tức thì tại máy người dùng nên không phụ thuộc kết nối AI thời gian thực; việc dịch lại phần tên phụ bị thiếu do dữ liệu cũ thiếu tiêu đề được thực hiện qua luồng dịch/tự động rà soát trước khi xuất.
- Khi cần sinh tiêu đề dự phòng cho chương cũ chưa có tiêu đề tiếng Việt, ưu tiên quy đổi số chương từ tên gốc (ví dụ chuyển số chữ Hán sang chữ số Ả Rập) trước khi rơi về vị trí thứ tự chương trong danh sách dự án.
- Khi người dùng chọn phạm vi xuất "Toàn bộ dự án" bao gồm cả chương chưa từng được dịch, hệ thống vẫn áp dụng quy tắc không để lọt chữ Hán vào dòng tiêu đề xuất bản.
- Phạm vi của tính năng này tập trung vào quy trình dịch/rá soát và xuất tệp `.txt` (cùng các luồng đăng truyện dùng chung định dạng Web); định dạng xuất sách EPUB nằm ngoài phạm vi của tính năng này.
