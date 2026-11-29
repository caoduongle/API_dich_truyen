# Feature Specification: Tự động Chờ Hồi phục RPM Liên tục & Điều tiết Phân đoạn Cứu nguy

**Feature Branch**: `175-continuous-rpm-recovery-split-pacing`  
**Created**: 2026-11-29  
**Status**: Draft  
**Input**: User description: Nhật ký dịch tự động liên tục gặp giới hạn tốc độ theo phút (`429 RPM`) dù thời gian chờ hồi phục chỉ còn `1s–2s` hoặc vài chục giây, khiến tiến trình bị dừng giữa chừng (như ở chương 5, chương 7, chương 10, chương 12, chương 15), tự xuất sao lưu và buộc người dùng phải bấm Tiếp tục liên tục; đồng thời khi chia nhỏ phân đoạn nhiều cấp (`cấp 1 -> 2 -> 3`) các nhánh con thức dậy đồng loạt gây bão yêu cầu trùng lặp và vẫn tiếp tục ghi log/chạy nền sau khi hệ thống đã báo dừng.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Tự động chờ hồi phục giới hạn tốc độ theo phút (RPM) mà không cắt ngang tiến trình dịch hàng loạt (Priority: P1)

Là một người dùng chạy tiến trình dịch tự động dài hơi (ví dụ hàng đợi 70 chương), tôi muốn hệ thống phân biệt dứt khoát giữa việc **tạm chạm ngưỡng tốc độ theo phút** (có thể hồi phục chỉ sau vài giây đến vài chục giây) với việc **cạn kiệt hoàn toàn hạn mức ngày**, để khi mới chỉ chạm giới hạn tốc độ tạm thời, hệ thống kiên nhẫn tự động chờ đến khi khóa API hồi phục và chạy tiếp liền mạch mà không dừng tiến trình hay ép tôi phải bấm Tiếp tục liên tục.

**Why this priority**: Trong thực tế vận hành hàng đợi nhiều chương (đặc biệt khi một số chương cần chia đoạn cứu nguy), các khóa API miễn phí rất dễ chạm ngưỡng số yêu cầu mỗi phút chỉ trong vài chục giây rồi tự mở lại ngay sau 1–45 giây. Việc ngắt toàn bộ tiến trình chỉ sau 2 lần chờ ngắn khiến người dùng không thể chạy tự động rảnh tay.

**Independent Test**: Có thể kiểm thử độc lập bằng cách mô phỏng tình huống toàn bộ nhóm khóa tạm nghỉ theo phút (ví dụ 3 lần liên tiếp trong cùng một chương với thời gian mở lại 2s–20s mỗi lần), xác minh chương vẫn tự chờ hồi phục và hoàn tất trọn vẹn mà không kích hoạt dừng hàng đợi hay xuất file sao lưu.

**Acceptance Scenarios**:

1. **Given** tiến trình dịch tự động đang chạy và nhóm khóa API chạm ngưỡng tốc độ tạm thời theo phút (`429 RPM`) với thời gian hồi phục ước tính trong khung chờ an toàn (ví dụ `1s`–`120s`), **When** một chương phức tạp phải chờ hồi phục nhiều lần vượt quá 2 lượt ngắn trong cùng chương, **Then** hệ thống tiếp tục tự động chờ hồi phục tuần tự cho đến khi hoàn thành chương thay vì ngắt tiến trình khi khóa sắp mở lại.
2. **Given** một chương đang chờ hồi phục tạm thời theo phút, **When** khóa API vẫn còn hạn mức ngày nhưng cần nhiều lượt chờ ngắn liên tiếp do chia nhỏ văn bản, **Then** hàng đợi không dừng sớm và không buộc người dùng phải bấm Tiếp tục thủ công.
3. **Given** toàn bộ nhóm khóa thực sự chạm hạn mức theo ngày (thời gian hồi phục tính bằng nhiều giờ), bị thu hồi quyền truy cập vĩnh viễn, hoặc thời gian chờ một lần vượt ngưỡng an toàn tối đa, **When** không còn khóa khả dụng nào có thể phục hồi ngắn hạn, **Then** hệ thống dừng tiến trình ngay lập tức, thông báo rõ lý do cạn hạn mức thực sự và xuất file sao lưu `.json` an toàn như hiện có.

---

### User Story 2 - Ngăn bão yêu cầu (Thundering Herd) khi chia nhỏ chương cứu nguy đa cấp (Priority: P1)

Là một biên dịch viên xử lý các chương khó cần kích hoạt cơ chế chia đoạn thích ứng nhiều cấp (`cấp 1 -> cấp 2 -> cấp 3`), tôi muốn các phân đoạn con của cùng một chương được điều phối nhịp độ tập trung và tuần tự hóa khi vào vùng giới hạn tốc độ, thay vì bung song song theo cấp số nhân (`2 -> 4 -> 8` luồng đồng thời) rồi thức dậy cùng một tích tắc lao vào duy nhất một khóa vừa mở lại.

**Why this priority**: Khi một chương chia 2 rồi tiếp tục chia 2 ở tầng sâu hơn mà mỗi tầng lại chạy song song 2 nhánh, tổng số yêu cầu đồng thời tăng vọt lên 4–8 luồng chỉ cho một chương. Khi gặp 429 RPM, cả 4–8 nhánh cùng ngủ rồi cùng tỉnh dậy vào cùng 1 giây, lập tức đánh sập ngay khóa vừa mở khóa và tạo ra vòng lặp kẹt RPM dây chuyền.

**Independent Test**: Có thể kiểm thử độc lập trên một chương dài buộc phải chia đoạn cứu nguy cấp 2 và cấp 3 dưới mô phỏng giới hạn tốc độ chặt: xác minh tại mọi thời điểm số yêu cầu cứu nguy đồng thời trong cùng chương được giới hạn chặt chẽ và thời điểm đánh thức sau cooldown được xếp hàng lệch nhịp thay vì bắn đồng loạt.

**Acceptance Scenarios**:

1. **Given** một chương bước vào cơ chế chia đoạn thích ứng nhiều cấp ở GĐ1 hoặc GĐ2, **When** thực hiện các phân đoạn con ở tầng chia sâu, **Then** tổng ngân sách song song cho việc cứu nguy trong cùng một chương được giữ ở mức tối thiểu an toàn (tuần tự hoặc giới hạn chặt ở cấp chương, không nhân đôi theo từng tầng đệ quy).
2. **Given** nhiều phân đoạn hoặc tác vụ đang chờ hồi phục RPM trên cùng nhóm khóa, **When** thời gian chờ kết thúc và một khóa vừa mở lại, **Then** chỉ một yêu cầu tiếp theo được cấp quyền sử dụng khóa đó tại thời điểm mở lại, các yêu cầu còn lại tự giãn nhịp sang lượt kế tiếp để không tạo đột biến tải trùng lặp.

---

### User Story 3 - Dừng sạch toàn bộ nhánh phân đoạn con khi chương thất bại hoặc người dùng bấm dừng (Priority: P1)

Khi tiến trình dịch gặp lỗi nghiêm trọng buộc phải dừng (hết hạn mức toàn cục hoặc người dùng bấm Dừng/Tạm dừng), toàn bộ các nhánh phân đoạn con đang chờ hoặc đang chạy ngầm của chương đó phải bị hủy tức thì, đảm bảo không có nhánh "mồ côi" nào tiếp tục gửi yêu cầu mới, kích hoạt phiên âm dự phòng hay in thêm nhật ký rác sau khi tiến trình đã thông báo dừng và xuất sao lưu.

**Why this priority**: Nhật ký thực tế cho thấy ngay cả sau khi hệ thống đã thông báo dừng tiến trình và tải xuống file `.json` backup, các nhánh phân đoạn con chạy song song của chương đó vẫn tiếp tục bật chờ RPM, chia cấp 3 và chạy phiên âm dự phòng gây nhiễu dữ liệu và lãng phí tài nguyên.

**Independent Test**: Có thể kiểm thử bằng cách cho một chương chia thành nhiều phân đoạn con, kích hoạt dừng khẩn cấp ở một nhánh (hết quota không thể phục hồi hoặc người dùng bấm hủy), và xác minh 0 nhánh anh em còn lại tiếp tục gọi AI hoặc ghi thêm log sau thời điểm tín hiệu hủy được phát.

**Acceptance Scenarios**:

1. **Given** một chương đang chạy đồng thời nhiều phân đoạn con ở chế độ cứu nguy, **When** một nhánh gặp lỗi dừng toàn cục hoặc tín hiệu dừng/tạm dừng từ người dùng được kích hoạt, **Then** toàn bộ các nhánh con cùng chương nhận tín hiệu hủy ngay lập tức và dừng mọi lượt thử lại hay bước dự phòng đang xếp hàng.
2. **Given** hệ thống đã phát thông báo dừng tiến trình và xuất file sao lưu `.json`, **When** tiến trình chính kết thúc, **Then** không còn bất kỳ thông báo chờ RPM, chia đoạn thích ứng hay phiên âm dự phòng nào xuất hiện phía sau thời điểm dừng đó.

---

### User Story 4 - Nhật ký trạng thái chờ gọn gàng & phân biệt rõ tạm nghỉ RPM với cạn hạn mức ngày (Priority: P2)

Khi hệ thống phải tạm chờ để hồi phục giới hạn tốc độ theo phút, nhật ký hiển thị cho người dùng cần ngắn gọn, không lặp lại 4–6 dòng thông báo giống hệt nhau trong cùng một giây, và tuyệt đối không gắn nhầm nhãn cảnh báo "TẤT CẢ API KEY ĐÃ CẠN KIỆT HẠN MỨC QUOTA" nếu sự cố thực chất chỉ là tạm nghỉ vài giây theo phút.

**Why this priority**: Nhật ký sạch và chính xác giúp người dùng hiểu đúng trạng thái thật của hệ thống (đang tự động chờ mở lại sau X giây hay thực sự đã hết hạn mức ngày) thay vì hoang mang trước hàng loạt dòng log trùng lặp và nhãn báo động sai mức độ.

**Independent Test**: Mô phỏng nhiều nhánh con cùng gặp tạm nghỉ 429 RPM trong cùng một cửa sổ thời gian và một ca cạn hạn mức ngày thực thụ; xác minh nhật ký chỉ hiển thị thông điệp hợp nhất gọn gàng cho trạng thái chờ tạm thời và chỉ hiển thị thông điệp cạn quota ngày kèm sao lưu khi thực sự không thể phục hồi.

**Acceptance Scenarios**:

1. **Given** nhiều phân đoạn cùng gặp tạm nghỉ 429 RPM với thời điểm hồi phục giống nhau trong vòng vài giây, **When** trạng thái chờ được ghi vào nhật ký tiến trình, **Then** hệ thống gộp/giảm trùng thông báo để chỉ hiển thị một thông điệp đại diện rõ ràng thay vì in liên tiếp nhiều dòng giống hệt nhau.
2. **Given** lý do dừng là vượt trần thời gian chờ tổng hợp hoặc lỗi không phải cạn quota ngày, **When** tiến trình báo cáo lý do cho người dùng, **Then** thông điệp mô tả chính xác trạng thái tạm nghẽn tốc độ hoặc vượt thời gian chờ an toàn thay vì kết luận sai rằng mọi khóa đã cạn kiệt hạn mức ngày.

---

### Edge Cases

- **Người dùng chỉ cấu hình 1 khóa API duy nhất hoặc nhiều khóa dùng chung dự án**: Khi tất cả khóa cùng chạm ngưỡng RPM một lúc (kể cả ngưỡng 15 RPM của gói miễn phí), cơ chế tự chờ hồi phục phải giãn đều qua ranh giới cửa sổ phút tiếp theo mà vẫn tiến triển từng bước ổn định, không rơi vào vòng lặp vô hạn nếu khóa thực sự bị hỏng hoặc hết hạn mức ngày.
- **Người dùng bấm Dừng hoặc Tạm dừng ngay khi hệ thống đang đếm ngược chờ hồi phục RPM**: Lệnh hủy phải cắt ngang bộ đếm thời gian chờ trong dưới 1 giây, dọn sạch mọi nhánh con và lưu tiến độ an toàn mà không bị treo chờ hết thời gian đếm ngược.
- **Chương đồng thời vừa cạn hạn mức ngày (lỗi 429 báo giới hạn ngày / retry nhiều giờ) vừa có phân đoạn đang chờ RPM**: Nhánh gặp cạn hạn mức ngày thực thụ phải ngắt ngay chuỗi tự chờ, hủy toàn bộ nhánh anh em còn lại, dừng hàng đợi và xuất file `.json` sao lưu kịp thời.
- **Chương có lỗi dịch (nhiều chữ Hán / lệch cấu trúc) kết hợp lỗi quá tải tạm thời (`503`) hoặc nghẽn tốc độ (`429 RPM`)**: Trạng thái tạm nghỉ mạng/tốc độ của tầng kết nối phải được hồi phục sạch ở tầng điều phối yêu cầu trước khi kết luận phân đoạn thất bại, tránh đẩy oan sang chia nhỏ cấp 2–3 hoặc phiên âm dự phòng chỉ vì nghẽn tốc độ nhất thời.
- **Giới hạn thời gian chờ tối đa an toàn**: Khi tổng thời gian chờ tạm nghỉ liên tiếp cho một lượt xử lý kéo dài bất thường (ví dụ vượt trần tổng thời gian chờ an toàn cho một chương do máy chủ từ chối kéo dài), hệ thống phải có điểm dừng an toàn kèm thông báo nguyên nhân rõ ràng thay vì treo vĩnh viễn.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Hệ thống PHẢI phân tách rõ hai loại giới hạn ở tầng điều phối yêu cầu: **tạm nghỉ tốc độ ngắn hạn (`RATE_LIMIT_RPM`)** (thời gian hồi phục trong ngưỡng chờ an toàn theo phút) và **cạn kiệt hạn mức ngày / không thể phục hồi (`QUOTA_EXHAUSTED_RPD` / `AUTH_FAILURE`)**; tuyệt đối không đánh đồng tạm nghỉ `1s–120s` thành hết sạch hạn mức quota toàn cục khi chưa vượt quá giới hạn bảo vệ hợp lý.
- **FR-002**: Đối với lỗi tạm nghỉ tốc độ ngắn hạn (`RATE_LIMIT_RPM`), cơ chế tự động chờ hồi phục trên một chương PHẢI hỗ trợ đủ số lượt chờ hồi phục cần thiết theo tổng ngân sách thời gian an toàn của chương (thay vì dừng cứng ngay sau 2 lần chờ ngắn như `1s–7s`) để tiến trình dịch hàng loạt chạy xuyên suốt qua nhiều đợt nghẽn RPM tạm thời mà không buộc người dùng bấm Tiếp tục liên tục.
- **FR-003**: Đối với lỗi cạn kiệt hạn mức ngày thực sự (`QUOTA_EXHAUSTED_RPD`) hoặc thời gian hồi phục một lần vượt ngưỡng chờ an toàn tối đa (ví dụ > 120 giây cho một lần nghỉ) hoặc toàn bộ khóa lỗi xác thực, hệ thống PHẢI từ chối chờ tự động, dừng tiến trình ngay và kích hoạt xuất sao lưu dự án `.json` an toàn.
- **FR-004**: Khi một chương kích hoạt chia đoạn thích ứng nhiều cấp (`cấp 1 -> cấp 2 -> cấp 3`) ở GĐ1 dịch thô hoặc GĐ2 chuốt văn, hệ thống PHẢI áp dụng giới hạn điều phối tập trung ở cấp chương (tuần tự hóa hoặc giới hạn tối đa ngân sách song song qua mọi tầng đệ quy), ngăn không cho số yêu cầu đồng thời tăng theo cấp số nhân `2 -> 4 -> 8`.
- **FR-005**: Hệ thống PHẢI ngăn hiện tượng đánh thức đồng loạt ("thundering herd") khi khóa API vừa hết thời gian tạm nghỉ: các yêu cầu đang chờ hồi phục phải được cấp lượt giãn cách có thứ tự theo nhịp an toàn tối thiểu giữa các lượt gọi thay vì phóng đi đồng thời tại cùng một mili-giây.
- **FR-006**: Mọi cây phân đoạn con phát sinh từ chia đoạn thích ứng hoặc rà soát chất lượng trong cùng một chương PHẢI dùng chung phạm vi tín hiệu hủy liên kết với tín hiệu hủy của tiến trình cha; khi có lệnh dừng từ người dùng hoặc một nhánh phát sinh lỗi dừng toàn cục không thể phục hồi, toàn bộ nhánh anh em PHẢI dừng tức thì.
- **FR-007**: Sau khi tiến trình dịch hàng loạt phát thông báo dừng an toàn và xuất file sao lưu `.json`, hệ thống PHẢI bảo đảm không còn tác vụ con hay nhánh cứu nguy nào của lô hiện tại tiếp tục ghi log hoặc gửi yêu cầu API chạy trễ phía sau.
- **FR-008**: Hệ thống PHẢI giảm trùng lặp (deduplicate / coalesce) thông báo chờ hồi phục trong nhật ký tiến trình khi nhiều thao tác cùng chờ một sự kiện hồi phục RPM tương tự trong một khoảng thời gian ngắn.
- **FR-009**: Khi dừng tiến trình vì chạm trần ngân sách chờ tốc độ tổng hợp hoặc quá tải kéo dài (trong khi khóa vẫn chưa báo cạn hạn mức ngày), thông báo dừng và tóm tắt lỗi PHẢI phản ánh đúng tình trạng tạm nghẽn tốc độ / quá tải kéo dài thay vì gắn sai nhãn khẳng định mọi API Key đã cạn hạn mức ngày.
- **FR-010**: Toàn bộ cơ chế tự chờ hồi phục và điều tiết mới PHẢI hỗ trợ hủy tức thì theo tín hiệu dừng của người dùng (< 1 giây), không làm thay đổi cấu trúc dữ liệu truyện/chương trong cơ sở dữ liệu trình duyệt và bảo toàn 100% tính toàn vẹn cấu trúc 1-1 cũng như chất lượng kiểm tra độ phủ nguồn khi chia đoạn.

### Key Entities

- **Chính sách chờ hồi phục tốc độ ngắn hạn (Transient Rate-Limit Recovery Policy)**: Quy tắc phân biệt nghẽn tốc độ theo phút với cạn hạn mức ngày, bao gồm trần thời gian chờ mỗi lần, tổng ngân sách thời gian chờ trên mỗi chương và điều kiện dừng an toàn.
- **Ngân sách điều tiết phân đoạn cấp chương (Chapter Rescue Pacing Budget)**: Giới hạn số luồng thực thi cứu nguy đồng thời và nhịp giãn cách cấp quyền khi chia nhỏ văn bản qua nhiều tầng thích ứng trong một chương.
- **Phạm vi hủy nhánh đồng cấp (Chapter Sibling Cancellation Scope)**: Cơ chế liên kết tín hiệu hủy thống nhất cho mọi phân đoạn con và vòng thử lại thuộc cùng một chương để triệt tiêu nhánh chạy mồ côi.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Trong kịch bản mô phỏng hàng đợi nhiều chương liên tiếp (bao gồm các chương phải chia đoạn cứu nguy cấp 1–3) gặp chuỗi giới hạn tốc độ theo phút lặp lại (`429 RPM` với thời gian hồi phục `1s–45s` mỗi lượt), **0 lần** tiến trình bị ngắt ngang giữa chừng hay xuất file backup nhầm, cho phép hoàn tất hàng đợi tự động mà người dùng không phải bấm Tiếp tục.
- **SC-002**: Khi chia đoạn cứu nguy nhiều cấp (`cấp 1 -> cấp 2 -> cấp 3`) trên một chương phức tạp, số yêu cầu cứu nguy đồng thời kích hoạt trong cùng một chương được giữ **tối đa theo ngân sách cố định (`<= 1` luồng song song ở vùng cứu nguy hoặc tuần tự hóa khi vào vùng RPM chặt)** và **0 đợt bùng phát đồng loạt 4–8 yêu cầu cùng tỉnh dậy một lúc** sau cooldown.
- **SC-003**: Khi người dùng bấm Dừng/Tạm dừng trong lúc chờ hồi phục RPM hoặc khi một nhánh con gặp lỗi cạn hạn mức ngày thực thụ, **100% các nhánh anh em và tác vụ nền của chương bị dừng sạch trong dưới `1 giây`**, với **0 dòng nhật ký cứu nguy hoặc phiên âm dự phòng phát sinh sau thời điểm thông báo dừng**.
- **SC-004**: Với một chương chia nhiều nhánh gặp trạng thái tạm nghỉ RPM, số lượng thông báo chờ trùng lặp trong cùng một cửa sổ 3 giây giảm **>= 75%** so với trước đó, và **0%** thông báo tạm nghỉ RPM ngắn hạn bị gán nhầm thông điệp "CẠN KIỆT HẠN MỨC QUOTA" (trong khi 100% trường hợp hết hạn mức ngày thực sự vẫn dừng an toàn và xuất `.json` backup như hiện hành).
- **SC-005**: Tất cả chương hoàn thành qua cơ chế điều tiết và chia đoạn mới duy trì **100% độ phủ văn bản nguồn** và **không làm giảm tỷ lệ vượt qua kiểm tra chất lượng cấu trúc 1-1**.

## Assumptions

- Ứng dụng vẫn vận hành hoàn toàn ở phía trình duyệt người dùng (Pure Client-Side SPA) với khóa API cá nhân do người dùng cung cấp (chính hoặc xoay vòng nhiều khóa, đồng thời lưu ý nhiều khóa cùng Google Cloud Project có thể chia sẻ chung RPM/RPD).
- Không thay đổi cấu trúc lưu trữ truyện, chương hoặc từ điển trong cơ sở dữ liệu cục bộ; toàn bộ cải tiến tập trung vào tầng điều phối yêu cầu AI, bộ chia đoạn thích ứng, bộ lập lịch chờ hồi phục và quản lý hàng đợi.
- Các quy tắc lọc từ điển theo chương và chuyển mạch nhà cung cấp vừa hoàn thiện ở các tính năng trước vẫn được giữ nguyên hành vi và tương thích đầy đủ.
