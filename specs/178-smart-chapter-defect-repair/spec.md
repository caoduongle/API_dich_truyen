# Feature Specification: Phân loại Lỗi Chương Thông minh, Sửa Cục bộ Theo Đoạn & Danh sách Cần Rà Soát Bền vững

**Feature Branch**: `178-smart-chapter-defect-repair`  
**Created**: 2026-12-16  
**Status**: Draft  
**Input**: User description: "Khi chạy dịch hàng loạt, hộp thông báo 'PHÁT HIỆN 4 CHƯƠNG LỖI' liệt kê các chương như 第二章 罪与罚, 第五章 入城（上）, 第六章 入城（下）, 第八章 众星云集 và chỉ có duy nhất một nút 'Dịch lại các chương lỗi này', buộc phải dịch lại toàn bộ chương dù nguyên nhân chỉ là lỗi cục bộ. Trong khi đó nhật ký tiến trình hiển thị '[Cần rà soát lại] Chương "第六章 入城（下）" vẫn còn tồn đọng (1 thiếu đoạn)' ngay sau bước '[Sửa đoạn QA] Đã sửa an toàn 8 đoạn'. Người dùng muốn: (1) chỉ khi có lỗi nghiêm trọng ở cấp toàn chương (như bản dịch trống trơn) mới dịch lại cả chương; (2) khi gặp thiếu đoạn, thừa đoạn hoặc sót chữ Hán thì chỉ dịch/sửa đúng đoạn bị lỗi thay vì dịch lại toàn chương; (3) lưu danh sách chương cần rà soát để không bị quên; và (4) tự động hóa quá trình rà soát và sửa thay vì phải tự sửa thủ công."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Phân loại Mức độ Lỗi Chương để Tránh Dịch Lại Cả Chương Oan Uổng (Priority: P1)

Là một biên dịch viên chạy dịch hàng loạt nhiều chương, tôi muốn hệ thống phân biệt rạch ròi giữa **lỗi nghiêm trọng ở cấp chương** (bản dịch trống trơn, lỗi mất kết quả, hoặc gần như toàn bộ chương chưa được dịch) với **lỗi cục bộ ở cấp đoạn** (chỉ thiếu một vài đoạn, thừa đoạn, sót chữ Hán ở một số ít đoạn, hoặc sai lệch cục bộ sau kiểm duyệt), để chỉ những chương thực sự hỏng nặng mới bị đưa vào hàng đợi dịch lại toàn chương, còn các chương đã dịch phần lớn đạt yêu cầu thì được giữ nguyên bản dịch tốt và chuyển sang sửa đúng phần lỗi.

**Why this priority**: Hiện tại mọi chương còn bất kỳ tồn đọng nghiêm trọng nào sau kiểm duyệt đều bị gom chung vào danh sách chương lỗi và chỉ có lựa chọn "Dịch lại các chương lỗi này", gây lãng phí lớn lượt gọi dịch, thời gian chờ và làm mất công sức tinh chỉnh các đoạn đã dịch hay.

**Independent Test**: Có thể kiểm thử độc lập bằng cách đưa vào hàng đợi kết quả gồm 1 chương có bản dịch trống hoàn toàn và 1 chương đã dịch đầy đủ nhưng còn 1 đoạn thiếu hoặc 2 đoạn sót chữ Hán; xác minh chương trống được xếp vào nhóm lỗi nghiêm trọng cần dịch lại cả chương, còn chương còn lại được xếp vào nhóm lỗi cục bộ cần sửa đoạn và không bị đưa vào danh sách dịch lại toàn chương.

**Acceptance Scenarios**:

1. **Given** một chương sau khi xử lý cho ra bản dịch trống, gần như trống (dưới 10% số đoạn của bản gốc được dịch), bị gián đoạn không có đầu ra dùng được, hoặc có từ 50% số đoạn trở lên bị sót chữ Hán/thiếu dịch/hỏng cấu trúc, **When** hệ thống đánh giá kết quả chương, **Then** chương đó được phân loại là **lỗi nghiêm trọng** và đưa vào nhóm cần dịch lại toàn chương.
2. **Given** một chương đã dịch xong phần lớn nội dung nhưng còn tồn đọng thiếu đoạn, thừa đoạn, sót chữ Hán ở một vài đoạn (dưới 50% số đoạn bị ảnh hưởng) hoặc lỗi thuật ngữ/xưng hô/dịch nghĩa cục bộ sau kiểm duyệt, **When** hệ thống đánh giá kết quả chương, **Then** chương đó được phân loại là **lỗi cục bộ**, không bị đưa vào nhóm dịch lại toàn chương và được giữ lại toàn bộ các đoạn đã dịch đạt chuẩn.
3. **Given** một chương vừa có lỗi cục bộ vừa thỏa mãn tiêu chí lỗi nghiêm trọng (ví dụ vừa sót chữ Hán ở hơn một nửa số đoạn vừa có đoạn thừa), **When** hệ thống tổng hợp phân loại, **Then** mức **lỗi nghiêm trọng** luôn được ưu tiên áp dụng để tránh sửa vá trên một nền bản dịch không dùng được.

---

### User Story 2 - Sửa Cục bộ Đúng Đoạn Bị Lỗi và Bảo Toàn Nguyên Vẹn Các Đoạn Đạt Chuẩn (Priority: P1)

Là một người dùng muốn tiết kiệm thời gian và giữ ổn định văn phong, tôi muốn khi chương chỉ mắc lỗi thiếu đoạn, thừa đoạn, sót chữ Hán hoặc lỗi kiểm duyệt cục bộ, hệ thống chỉ dịch lại, chèn bổ sung hoặc loại bỏ đúng các đoạn bị lỗi, giữ nguyên từng ký tự của mọi đoạn không lỗi và kiểm tra an toàn trước khi chấp nhận bản sửa.

**Why this priority**: Sửa đúng vị trí lỗi là lõi nghiệp vụ giải quyết trực tiếp nỗi đau tốn chi phí và thời gian khi phải dịch lại cả chương dài chỉ vì 1 đoạn thiếu hoặc vài chữ Hán sót.

**Independent Test**: Có thể kiểm thử độc lập trên một chương mẫu gồm 20 đoạn với 1 đoạn bị thiếu ở giữa, 1 đoạn thừa và 1 đoạn còn sót chữ Hán; chạy cơ chế sửa cục bộ và xác minh 17 đoạn đạt chuẩn trước đó giữ nguyên nội dung giống hệt từng ký tự, đoạn thiếu được chèn đúng vị trí tương ứng với bản gốc, đoạn thừa bị gỡ bỏ, đoạn sót chữ Hán được dịch lại sạch sẽ và tổng số đoạn khớp lại với bản gốc.

**Acceptance Scenarios**:

1. **Given** một chương có lỗi **thiếu đoạn** ở vị trí xác định so với bản gốc, **When** hệ thống thực hiện sửa cục bộ, **Then** chỉ các đoạn bị thiếu được dịch từ văn bản gốc tương ứng và chèn vào đúng thứ tự đoạn trong bản dịch, đồng thời không chạm vào các đoạn liền kề đã đạt chuẩn.
2. **Given** một chương có lỗi **thừa đoạn** (đoạn lặp hoặc đoạn chèn dư không tương ứng bản gốc), **When** hệ thống thực hiện sửa cục bộ, **Then** đoạn thừa được xác định và loại bỏ để đưa cấu trúc đoạn về khớp với bản gốc mà không làm xáo trộn các đoạn hợp lệ khác.
3. **Given** một chương có một số đoạn **sót chữ Hán** hoặc lỗi kiểm duyệt cục bộ tại vị trí cụ thể, **When** hệ thống sửa cục bộ, **Then** chỉ các đoạn tại các vị trí đó được dịch lại hoặc tinh chỉnh lại với ngữ cảnh lân cận và từ điển thuật ngữ hiện hành.
4. **Given** kết quả sửa của một đoạn không vượt qua kiểm tra an toàn và toàn vẹn (ví dụ: làm rỗng đoạn, vẫn sót chữ Hán nghiêm trọng, sai lệch thuật ngữ hoặc làm hỏng cấu trúc đoạn), **When** hệ thống thẩm định đoạn vừa sửa, **Then** đoạn đó bị từ chối và hệ thống tự động hoàn tác về phiên bản trước khi sửa của đúng đoạn đó.

---

### User Story 3 - Danh sách "Cần Rà Soát" Bền vững & Phân Tách Hai Nhóm Hành động Rõ Ràng (Priority: P1)

Là một biên dịch viên quản lý bộ truyện hàng chục đến hàng trăm chương, tôi muốn hệ thống lưu lại danh sách các chương cần rà soát kèm lý do chi tiết và vị trí đoạn lỗi qua nhiều phiên làm việc, tách rõ nhóm chương lỗi nghiêm trọng cần dịch lại với nhóm chương cần rà soát/sửa đoạn, và cho phép mở thẳng đến đúng đoạn lỗi để kiểm tra khi cần.

**Why this priority**: Hiện nay cảnh báo `[Cần rà soát lại]` chỉ trôi qua trong nhật ký tạm thời, khiến người dùng không nhớ nổi chương nào còn lỗi sau khi đóng phiên làm việc hoặc xóa log.

**Independent Test**: Có thể kiểm thử độc lập bằng cách tạo ra 1 chương lỗi nghiêm trọng và 2 chương lỗi cục bộ, tải lại ứng dụng; xác minh danh sách "Cần rà soát" vẫn hiển thị đủ thông tin (tên chương, loại lỗi kèm số lượng, vị trí đoạn, mức độ, thời điểm phát hiện), hộp lỗi phân tách rõ 2 nhóm hành động, bấm vào 1 mục có thể mở đúng chương và nhảy tới đoạn lỗi, và khi sửa xong sạch lỗi thì mục đó tự biến mất khỏi danh sách.

**Acceptance Scenarios**:

1. **Given** một dự án có các chương phát hiện lỗi sau khi dịch hoặc kiểm duyệt, **When** người dùng tải lại trang hoặc đóng rồi mở lại ứng dụng ở phiên làm việc sau, **Then** danh sách "Cần rà soát" của dự án vẫn được bảo toàn đầy đủ gồm: tên chương, phân loại mức độ (nghiêm trọng hay cục bộ), danh sách loại lỗi kèm số lượng, vị trí các đoạn bị ảnh hưởng và thời điểm phát hiện.
2. **Given** khu vực tổng kết lỗi trong giao diện dịch tự động, **When** tồn tại đồng thời chương lỗi nghiêm trọng và chương lỗi cục bộ, **Then** giao diện tách thành hai nhóm riêng biệt: **"Lỗi nghiêm trọng – cần dịch lại"** (với hành động dịch lại toàn chương cho nhóm này) và **"Cần rà soát/sửa đoạn"** (với hành động tự động rà soát & sửa cục bộ hoặc xem danh sách chi tiết).
3. **Given** người dùng đang xem một mục trong danh sách "Cần rà soát", **When** người dùng chọn mở chương đó để biên tập, **Then** trình biên tập mở đúng chương tương ứng và tự động định vị/cuộn tới vị trí đoạn lỗi đầu tiên cần chú ý.
4. **Given** một chương nằm trong danh sách "Cần rà soát" vừa được sửa thành công (tự động hoặc thủ công) và kết quả kiểm tra lại xác nhận không còn lỗi nghiêm trọng hay tồn đọng, **When** hệ thống cập nhật trạng thái chương, **Then** chương đó tự động được gỡ khỏi danh sách "Cần rà soát" mà không cần người dùng xóa tay.

---

### User Story 4 - Tự động Hóa Rà Soát & Sửa Theo Vòng Giới hạn (Priority: P2)

Là một người dùng muốn quy trình dịch rảnh tay tối đa, tôi muốn có một lệnh chạy tự động rà soát và sửa cho toàn bộ danh sách "Cần rà soát" (cũng như tùy chọn tự chạy ngay sau khi hoàn tất lô dịch), thực hiện tối đa số vòng sửa giới hạn cho mỗi chương, tự dừng khi đã sạch lỗi hoặc không còn tiến triển, và chỉ giữ lại các trường hợp thực sự bế tắc kèm nhãn rõ ràng để người dùng xem xét.

**Why this priority**: Sau khi đã phân loại đúng và sửa được theo đoạn, tự động hóa vòng rà soát giúp giải quyết nốt các tồn đọng như `"1 thiếu đoạn"` còn sót lại sau lượt sửa đầu mà không bắt người dùng bấm tay từng chương.

**Independent Test**: Có thể kiểm thử độc lập bằng cách chạy lệnh "Tự động rà soát & sửa" trên một danh sách gồm 3 chương: 1 chương sạch lỗi ở vòng 1, 1 chương sạch lỗi ở vòng 2, và 1 chương cố tình không cải thiện sau vòng 1; xác minh chương thứ nhất dừng ngay sau vòng 1, chương thứ hai hoàn tất sau vòng 2 và biến mất khỏi danh sách, chương thứ ba dừng sớm khi không tiến triển và được gắn nhãn "cần người xem" kèm lý do cụ thể.

**Acceptance Scenarios**:

1. **Given** người dùng kích hoạt lệnh "Tự động rà soát & sửa" (hoặc cài đặt tự chạy ở cuối lô dịch đang bật và lô dịch vừa kết thúc còn chương trong nhóm cần sửa đoạn), **When** tiến trình rà soát tự động chạy, **Then** hệ thống lần lượt kiểm tra lại từng chương trong nhóm lỗi cục bộ và thực hiện sửa đúng các đoạn đang bị gắn cờ.
2. **Given** một chương đang được tự động sửa, **When** chương đạt trạng thái sạch lỗi ngay sau vòng đầu tiên hoặc số lỗi giảm xuống bằng không, **Then** hệ thống dừng sớm cho chương đó, gỡ khỏi danh sách "Cần rà soát" và chuyển sang chương tiếp theo mà không chạy thừa vòng thứ hai.
3. **Given** một chương đã chạy qua 1 vòng sửa nhưng số lượng và vị trí lỗi không hề giảm (không có tiến triển) hoặc đã chạm ngưỡng tối đa (mặc định 2 vòng mỗi chương) mà vẫn còn tồn đọng, **When** vòng sửa kết thúc, **Then** hệ thống dừng xử lý tự động cho chương đó, giữ chương lại trong danh sách "Cần rà soát" với trạng thái **"cần người xem"** và ghi rõ lý do tồn đọng.
4. **Given** tiến trình tự động rà soát & sửa đang chạy qua nhiều chương, **When** người dùng bấm hủy, hoặc gặp giới hạn tốc độ tạm thời theo phút, hoặc cạn hoàn toàn hạn mức khóa dịch, **Then** hệ thống tôn trọng cơ chế xoay vòng khóa, chờ hồi phục theo nhịp độ hiện có, dừng an toàn khi hết hạn mức hoặc khi bị hủy, đồng thời bảo toàn nguyên trạng danh sách "Cần rà soát" cho các chương chưa xử lý.

---

### Edge Cases

- **Người dùng tự sửa tay trước khi chạy sửa tự động**: Nếu người dùng đã chỉnh sửa thủ công bản dịch của một chương sau thời điểm chương bị gắn cờ, hệ thống bắt buộc kiểm tra lại chương trước khi sửa tự động; nếu đã sạch lỗi thì gỡ khỏi danh sách, nếu vẫn còn lỗi thì chỉ sửa trên bản hiện tại theo danh sách lỗi mới phát hiện, tuyệt đối không ghi đè bản sửa tay dựa trên dữ liệu lỗi cũ.
- **Sửa đoạn làm chất lượng tệ hơn hoặc hỏng cấu trúc**: Mọi thay đổi ở cấp đoạn phải qua kiểm tra an toàn trước khi lưu; nếu phát hiện đoạn sửa bị trống, sót chữ Hán mới, sai lệch nghiêm trọng độ dài hoặc làm lệch số đoạn theo hướng xấu đi, hệ thống hoàn tác về bản trước sửa của đoạn đó và đánh dấu lượt sửa không tạo tiến triển.
- **Cạn hạn mức giữa chừng khi đang tự động rà soát**: Tiến trình dừng sạch sẽ, ghi nhật ký rõ số chương đã sửa xong và số chương còn lại, giữ nguyên phần còn lại trong danh sách "Cần rà soát" để chạy tiếp ở lần sau.
- **Chương vừa có lỗi nghiêm trọng vừa có lỗi cục bộ**: Quy tắc ưu tiên lỗi nghiêm trọng luôn thắng; chương nằm ở nhóm "Lỗi nghiêm trọng – cần dịch lại" và không chạy sửa vá từng đoạn vô ích.
- **Văn bản gốc của chương bị người dùng chỉnh sửa sau khi gắn cờ**: Hệ thống phát hiện bản gốc đã thay đổi so với lần kiểm tra trước, tự động đánh giá lại độ khớp và danh sách lỗi từ đầu thay vì áp vị trí đoạn lỗi cũ lên văn bản gốc mới.
- **Người dùng tắt kiểm duyệt AI**: Hệ thống vẫn vận hành phân loại mức độ, sửa cục bộ và tự động rà soát dựa trên các kiểm tra xác định (thiếu đoạn, thừa đoạn, sót chữ Hán, sai lệch thuật ngữ từ điển, lỗi cấu trúc) mà không bị vô hiệu hóa hoàn toàn.
- **Bản dịch dùng phương án phiên âm dự phòng ở một phần chương**: Nếu tỷ lệ đoạn phải dùng phiên âm dự phòng chỉ nằm rải rác ở một vài đoạn (dưới 50% số đoạn), xếp vào lỗi cục bộ để dịch lại đúng các đoạn đó; nếu chiếm từ 50% số đoạn trở lên, xếp vào lỗi nghiêm trọng để dịch lại toàn chương.
- **Đang chạy dịch hàng loạt song song**: Một chương không được phép bị xử lý đồng thời bởi cả hàng đợi dịch chính và tác vụ tự động rà soát & sửa; hệ thống chặn trùng lặp hoặc tuần tự hóa rõ ràng.
- **Dự án cũ chưa có danh sách "Cần rà soát" lưu sẵn**: Khi mở dự án đã tạo từ trước khi có tính năng này, hệ thống tự động khôi phục danh sách "Cần rà soát" từ dữ liệu lỗi kiểm duyệt và trạng thái bản dịch đang lưu của từng chương mà không làm mất dữ liệu hiện có.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Hệ thống PHẢI phân loại mọi chương phát sinh lỗi hoặc tồn đọng sau dịch/kiểm duyệt thành hai mức độ tách biệt: **Lỗi nghiêm trọng** (cấp chương) và **Lỗi cục bộ** (cấp đoạn).
- **FR-002**: Một chương PHẢI bị xếp vào **Lỗi nghiêm trọng** nếu thỏa mãn bất kỳ điều kiện nào sau đây: bản dịch trống hoàn toàn; tỷ lệ đoạn đã dịch dưới **10%** số đoạn của bản gốc; quá trình dịch thất bại hoặc bị gián đoạn không tạo ra bản dịch dùng được; hoặc từ **50%** số đoạn trở lên bị ảnh hưởng bởi sót chữ Hán, thiếu dịch hoặc phải dùng phiên âm dự phòng. Trường hợp vừa có lỗi nghiêm trọng vừa có lỗi cục bộ thì phân loại **Lỗi nghiêm trọng** được ưu tiên.
- **FR-003**: Một chương đã có bản dịch hợp lệ cho phần lớn nội dung nhưng còn tồn đọng thiếu đoạn, thừa đoạn, sót chữ Hán ở dưới **50%** số đoạn, phiên âm dự phòng cục bộ dưới **50%** số đoạn, hoặc các lỗi kiểm duyệt ở cấp đoạn (thuật ngữ, xưng hô, dịch nghĩa, cấu trúc) PHẢI được xếp vào **Lỗi cục bộ**.
- **FR-004**: Chức năng "Dịch lại toàn chương" trong hộp tổng kết lỗi CHỈ được áp dụng mặc định cho nhóm chương **Lỗi nghiêm trọng**; các chương **Lỗi cục bộ** KHÔNG được tự động đẩy vào luồng dịch lại cả chương.
- **FR-005**: Đối với chương **Lỗi cục bộ**, cơ chế sửa cục bộ PHẢI chỉ tác động lên các vị trí đoạn bị lỗi: dịch và chèn bổ sung đoạn thiếu vào đúng vị trí tương ứng với bản gốc, loại bỏ đoạn thừa, và dịch lại các đoạn sót chữ Hán hoặc lỗi kiểm duyệt nghiêm trọng.
- **FR-006**: Khi thực hiện sửa cục bộ, mọi đoạn không nằm trong danh sách bị lỗi PHẢI được bảo toàn nguyên vẹn từng ký tự so với bản dịch trước khi sửa.
- **FR-007**: Mỗi đoạn sau khi sửa cục bộ PHẢI trải qua kiểm tra an toàn và toàn vẹn (không rỗng, không làm phát sinh sót chữ Hán mới, khớp cấu trúc đoạn mục tiêu); nếu không đạt, hệ thống PHẢI tự động hoàn tác riêng đoạn đó về phiên bản trước khi sửa.
- **FR-008**: Hệ thống PHẢI duy trì một **Danh sách "Cần rà soát"** bền vững gắn theo từng dự án, tồn tại xuyên suốt qua các lần tải lại trang và các phiên làm việc. Mỗi mục trong danh sách PHẢI lưu tối thiểu: định danh và tên chương, phân loại mức độ (nghiêm trọng / cục bộ), thống kê loại lỗi kèm số lượng, danh sách vị trí đoạn bị ảnh hưởng, trạng thái xử lý (ví dụ: chờ sửa tự động / cần người xem) và thời điểm phát hiện.
- **FR-009**: Khi một chương được sửa thành công (tự động hoặc thủ công) và vượt qua kiểm tra lại không còn lỗi nghiêm trọng hay tồn đọng cục bộ, hệ thống PHẢI tự động gỡ chương đó khỏi danh sách "Cần rà soát"; khi người dùng chỉnh sửa thủ công văn bản gốc hoặc bản dịch, hệ thống PHẢI kiểm tra lại trước khi thực hiện bất kỳ thao tác sửa tự động nào.
- **FR-010**: Từ mỗi mục trong danh sách "Cần rà soát", người dùng PHẢI có thể mở thẳng chương đó trong trình biên tập và tự động định vị/nhảy tới đoạn lỗi đầu tiên cần xử lý.
- **FR-011**: Khu vực hiển thị chương lỗi sau tiến trình dịch tự động PHẢI tách thành hai nhóm hành động rõ ràng: nhóm **"Lỗi nghiêm trọng – cần dịch lại"** (với nút dịch lại toàn chương cho nhóm này) và nhóm **"Cần rà soát/sửa đoạn"** (với nút tự động rà soát & sửa đoạn cho nhóm này cùng lối vào xem danh sách chi tiết).
- **FR-012**: Hệ thống PHẢI cung cấp hành động **"Tự động rà soát & sửa"** để xử lý hàng loạt tất cả chương thuộc nhóm lỗi cục bộ trong danh sách "Cần rà soát", đồng thời cung cấp một tùy chọn cấu hình (mặc định **BẬT**) để tự động kích hoạt quy trình rà soát & sửa này ngay sau khi kết thúc một lô dịch có phát sinh chương lỗi cục bộ.
- **FR-013**: Quy trình tự động rà soát & sửa cho mỗi chương PHẢI chạy theo số vòng giới hạn (mặc định tối đa **2 vòng** mỗi chương), tự động dừng sớm ngay khi chương sạch lỗi hoặc khi một vòng sửa không làm giảm số lượng lỗi (không có tiến triển), và gắn nhãn **"cần người xem"** kèm lý do tồn đọng rõ ràng nếu kết thúc giới hạn vòng mà vẫn chưa sạch lỗi.
- **FR-014**: Quy trình tự động rà soát & sửa PHẢI tuân thủ toàn bộ cơ chế xoay vòng khóa, điều tiết giới hạn tốc độ theo phút, kiểm tra hạn mức ngày, cho phép người dùng hủy giữa chừng an toàn, không xử lý trùng lặp chương đang chạy ở tiến trình khác, và ghi nhận nhật ký tiến trình tiếng Việt rõ ràng (đã sửa bao nhiêu chương/đoạn, còn lại bao nhiêu chương cần người xem).
- **FR-015**: Với các dự án đã tồn tại từ trước khi có tính năng này (chưa có danh sách "Cần rà soát" riêng), hệ thống PHẢI tự động tái tạo danh sách từ các lỗi kiểm duyệt và bản dịch hiện lưu của dự án để đảm bảo tương thích ngược hoàn toàn mà không làm mất dữ liệu.

### Key Entities *(include if feature involves data)*

- **Chương cần rà soát**: Đại diện cho một chương trong dự án đang có vấn đề chưa giải quyết; gồm thông tin chương, phân loại mức độ (nghiêm trọng hoặc cục bộ), tóm tắt loại lỗi và số lượng, danh sách vị trí đoạn lỗi, trạng thái xử lý (chờ sửa tự động / cần người xem), dấu thời gian phát hiện và dấu nhận biết phiên bản nội dung tại thời điểm phát hiện.
- **Lỗi đoạn**: Mô tả một vấn đề cụ thể tại phạm vi đoạn văn; gồm loại lỗi (thiếu đoạn, thừa đoạn, sót chữ Hán, thuật ngữ, xưng hô, dịch nghĩa, cấu trúc), chỉ số vị trí đoạn tương ứng, mức độ nghiêm trọng và trạng thái đã sửa hay chưa.
- **Phân loại mức độ chương**: Kết quả đánh giá ở cấp chương (`nghiêm trọng` cần dịch lại toàn chương hoặc `cục bộ` chỉ cần sửa theo đoạn) dựa trên tỷ lệ đoạn hỏng và tính khả dụng của bản dịch hiện có.
- **Kết quả lượt sửa tự động**: Bản ghi kết quả của một vòng rà soát & sửa trên một chương; gồm số đoạn đã sửa thành công, số đoạn bị hoàn tác do không đạt kiểm tra an toàn, số lỗi còn lại sau vòng sửa và kết luận tiếp tục vòng kế tiếp, đã sạch lỗi hay dừng với nhãn "cần người xem".

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: **100%** các chương chỉ mắc lỗi cục bộ (thiếu đoạn, thừa đoạn, sót chữ Hán hoặc lỗi kiểm duyệt ở dưới 50% số đoạn) được xử lý sửa đúng đoạn lỗi mà không bị kích hoạt dịch lại toàn bộ chương.
- **SC-002**: Đối với các chương lỗi cục bộ, số lượt gọi dịch tiêu tốn cho việc khắc phục giảm ít nhất **90%** so với việc dịch lại toàn bộ chương từ đầu.
- **SC-003**: Sau khi tải lại trang hoặc mở lại ở phiên làm việc mới, người dùng xem được toàn bộ danh sách các chương cần rà soát kèm loại lỗi và vị trí đoạn chỉ trong **1 thao tác** mà không phải tìm lại trong nhật ký.
- **SC-004**: Ít nhất **80%** số chương mắc lỗi cục bộ thông thường (thiếu đoạn đơn lẻ, sót chữ Hán cục bộ, lỗi kiểm duyệt đoạn) được tự động giải quyết sạch lỗi trong tối đa **2 vòng** rà soát & sửa mà không cần can thiệp thủ công.
- **SC-005**: **0** đoạn văn đã dịch đạt chuẩn trước đó bị sửa sai lệch hoặc thay đổi nội dung ngoài ý muốn trong quá trình sửa cục bộ (tỷ lệ bảo toàn đoạn sạch đạt 100%).
- **SC-006**: **0** dự án bị mất danh sách chương cần rà soát qua các lần tải lại hoặc khi mở lại dữ liệu dự án cũ từ trước khi nâng cấp.

## Assumptions

- Hạ tầng phát hiện lỗi kiểm duyệt, cơ chế sửa đích danh từng đoạn, kiểm tra an toàn theo đoạn và điều phối xoay vòng khóa/hạn mức hiện có của hệ thống được tái sử dụng làm nền tảng thay vì xây mới cơ chế kiểm tra hoàn toàn khác biệt.
- Mọi mở rộng dữ liệu phục vụ lưu trữ danh sách "Cần rà soát" đều mang tính bổ sung và tương thích ngược với dữ liệu dự án đã lưu của người dùng.
- Phạm vi áp dụng cho quy trình dịch tiểu thuyết Trung → Việt hiện tại trong ứng dụng.
- Giao diện biên tập chương thủ công giữ nguyên trải nghiệm cốt lõi hiện hành, chỉ bổ sung phân tách hai nhóm hành động trong hộp chương lỗi, danh sách "Cần rà soát" bền vững kèm nút nhảy tới đoạn lỗi và nút tự động rà soát & sửa.
