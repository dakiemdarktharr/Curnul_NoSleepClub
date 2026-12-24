# Từ bản web Curnul đến vận hành

**Điểm xuất phát.** Đã có demo song ngữ và [workspace có máy chủ](BACKEND.md) dùng dữ liệu giả lập. Mốc 2 đã có phiên, vai trò, tách SQLite và nhật ký phiên bản. Còn thiếu nghiệm thu độc lập, khôi phục và thu hồi theo chính sách của đơn vị. Mốc 4 có adapter mẫu, đang chờ hợp đồng API và thông tin xác thực VNPT. Chưa có khách hàng triển khai, kết quả pilot, tích hợp AI hay kiểm chứng độc lập về khác biệt. Xem [kiến trúc và giới hạn](ARCHITECTURE.md), [đề xuất](PROPOSAL.md) và [phép thử đối chứng](COMPETITION.md).

## Kế hoạch nguồn lực

Dự trù 20–26 tuần từ lúc chốt phạm vi đến lần mở có giới hạn đầu tiên. Đây là ước tính cho một phòng đối soát, một hệ thống phiếu, một kho SOP và một cơ chế đăng nhập doanh nghiệp. Thời gian chờ hợp đồng, phê duyệt dữ liệu, môi trường riêng và danh mục API chưa tính vào lịch. Đánh giá lại sau mỗi mốc. Nếu không có quyền truy cập, tiếp tục trên dữ liệu giả và giữ nguyên trạng thái chưa nghiệm thu phần tích hợp.

Đội dự kiến có một trưởng kỹ thuật kiêm lập trình máy chủ, một kỹ sư tích hợp, một kỹ sư giao diện và một kỹ sư kiểm thử. Bố trí thêm nửa thời gian cho phụ trách sản phẩm, nửa thời gian cho vận hành và an toàn thông tin. Cần hai kiểm soát viên độc lập gán nhãn, một chủ dữ liệu có quyền quyết định và một người kiểm toán độc lập trước phát hành. Khi thử AI, bổ sung kỹ sư đánh giá mô hình trong 3–4 tuần.

| Mốc và thời lượng | Bàn giao | Ai quyết định đi tiếp và điều kiện |
|---|---|---|
| 0 · 1 tuần | Chốt dữ liệu giả, luồng demo, ca đối chứng, khối lượng và thời gian xử lý hiện tại. | Sản phẩm và nghiệp vụ ký đáp án trước khi thử. Ghi phiên bản, quyền và tiêu chí dừng. |
| 1 · 2–3 tuần | Hoàn thiện luồng web, ngôn ngữ, bàn phím, trạng thái lỗi và bộ hồi quy theo [QA](QA.md). | QA chạy lại trên ba kích thước màn hình, kiểm tra phát lại, số liệu theo ngày, phiếu muộn, ca sát ngưỡng và xung đột lịch. Giữ bằng chứng trên cùng bản mã. |
| 2 · 4–5 tuần | API, đăng nhập, tách đơn vị, nhật ký, kho nguồn và sổ phiên bản. Chuyển dữ liệu mẫu sang môi trường thử riêng. | Chủ dữ liệu kiểm tra truy cập trực tiếp, chéo đơn vị, nghỉ việc, thu hồi và quyền xuất. Dừng nếu lộ dữ liệu mồi hoặc tự duyệt được. |
| 3 · 3–4 tuần | Đồng bộ chỉ đọc từ hai nguồn, hàng chờ xử lý, gộp có xác nhận và khôi phục khi mất kết nối. | Vận hành đối chiếu từng mã, thử gửi trùng, đảo thứ tự và mô phỏng gián đoạn. Không mất sự kiện, không tăng số kết quả khi phát lại. |
| 4 · 3–4 tuần | Thử luật và VNPT AI trong môi trường được duyệt. Ghi nhận chất lượng, thời gian và chi phí từng phương án. | Nghiệp vụ chọn từng bước có ích. Giữ xử lý thủ công nếu chưa có API hoặc chưa đạt. Không tự công bố kết quả. |
| 5 · 4–5 tuần | Chạy song song quy trình hiện tại tại một phòng. Tắt chia sẻ công khai và mọi thao tác ghi vào hệ thống giao dịch. | Trưởng phòng kiểm tra thời gian ròng, sai sót nghiêm trọng, chi phí, khiếu nại và mức tự nguyện. Người tham gia có thể từ chối ghi công. |
| 6 · 3–4 tuần | Kiểm tra tải, khôi phục, phân quyền, trực sự cố, tài liệu hỗ trợ và mở dần từng nhóm. | Kiểm toán độc lập, chủ hệ thống và chủ dữ liệu cùng xem bằng chứng. Phải có người trực, bản khôi phục đã thử và cách quay về quy trình cũ. |

## Thí nghiệm VNPT AI

1. Xác minh danh mục API được phép với ban tổ chức, vùng xử lý, điều khoản lưu dữ liệu, hạn mức và chi phí. Chỉ dùng OCR VNPT cho bản quét được phép. Thử SmartBot VNPT trên trích đoạn đã lọc. Chưa chốt nhà cung cấp hay cấp ngân sách qua tài liệu này.
2. Hai kiểm soát viên gán nhãn độc lập 30 cặp tài liệu giả. Xử lý bất đồng trước khi chạy. Tách theo họ tài liệu thành 10 cặp phát triển và 20 cặp đánh giá kín. Không dùng lại ca trình diễn để tính kết quả đánh giá.
3. So sánh văn bản thuần, luật, AI và AI kết hợp luật trên cùng dữ liệu. Thử phủ định, đổi cách diễn đạt, ngoại lệ liên trang, OCR mờ, sửa chính tả và ngưỡng bằng nhau. Đảo thứ tự giữa nhóm. Đo từ lúc tiếp nhận đến lúc hoàn tất, gồm cả thời gian chờ và chuyển người.
4. Báo số phát hiện đúng trên tổng thay đổi quan trọng, số trích dẫn đúng trên tổng trích dẫn, số lần bỏ sót, thời gian trung vị, phân vị 90 và chi phí mỗi hồ sơ. Báo riêng ca chuyển người. Khi mẫu số bằng 0, ghi chưa đủ dữ liệu.
5. Mục tiêu pilot là phát hiện ít nhất 90% thay đổi quan trọng, trích dẫn đúng ít nhất 95% và giảm ít nhất 25% thời gian trung vị so với quy trình cũ. Không chấp nhận lộ dữ liệu mồi hoặc đếm trùng. Khi có sai quyết định nghiêm trọng, dừng luồng, phân tích nguyên nhân rồi thử lại trên ca độc lập. Mẫu nhỏ chỉ hỗ trợ quyết định thử tiếp.

## Miễn phí, chi phí và mở rộng

- **Cá nhân và nhóm cơ bản.** Đề xuất miễn phí cho nhập tay, lịch, ghi nhận vai trò và duyệt cơ bản. Đặt hạn mức theo dung lượng và số lượt xử lý sau khi đo chi phí thực. Khi hết hạn mức AI, giữ luồng thủ công. Duy trì cùng tiêu chuẩn phân quyền ở mọi gói.
- **Tổ chức.** Thử thu phí cho đồng bộ lớn, tích hợp riêng và AI nâng cao. Mức giả định 6 triệu đồng/tháng tương đương 40 giờ công ở giá 150.000 đồng/giờ trước chi phí triển khai. Tính cả thời gian sửa sai, cấu hình, bảo trì và chi phí hạ tầng trong 90 ngày. Đối chiếu với phương án ghép công cụ. Kỳ theo dõi 90 ngày có thể kéo dài sau mốc mở giới hạn.
- **Tăng tải.** Kịch bản 5 đơn vị × 2 nhóm × 20 người là 200 người tiềm năng. Chạy thử với tải quan sát của một nhóm, sau đó tăng đến tải của 10 nhóm đồng thời. Theo dõi phân vị 90, hàng chờ, số lần thử lại, độ trễ đồng bộ và chi phí từng đơn vị. Chốt giới hạn với đội vận hành trước khi tăng tải. Khi vượt giới hạn, dừng mở thêm nhóm và xử lý điểm nghẽn đã đo.

## Phiếu quyết định phát hành

Ghi ngày, bản mã, người chịu trách nhiệm, điều kiện thử, kết quả thực tế, bằng chứng, lỗi tồn đọng và quyết định mở hoặc hoãn. Tách rõ kết quả kiểm tra cục bộ, CI và đối chứng thị trường. Mục tiêu 5/11 nhiệm vụ khác biệt vẫn cần xác minh riêng. Không dùng số kiểm thử tự động để thay cho kết quả thị trường.

## Tiến độ K và mốc 3

Chủ nhóm có thể nhập hai nguồn JSON giả lập theo phiên bản, xem kết quả phát lại, ghép và gỡ liên kết. Khi nguồn đổi phiên bản, cặp đã ghép phải được xác nhận lại. Đã nối cặp nguồn với đề cử, quyền hỏi lại, chấp nhận hoặc từ chối và quy trình xác minh. Cần kết nối nguồn ngoài được cấp phép, đối chiếu nội dung tài liệu, kiểm chứng phạm vi người duyệt và xác minh hiệu lực chứng nhận khi rời nhóm. Hiện đã có lịch cá nhân, xuất theo lô và kiểm tra chữ ký tệp do bản demo cấp ngay trên thiết bị.

Có tám tình huống điều phối trong trình duyệt, gồm cả K03 với hai phiên bản danh sách ứng viên. Workspace giữ lịch duyệt trên máy chủ. Đã thử phục hồi phiếu vào kho cách ly. Cần đo tải kéo dài khi nhiều máy ghi, phục hồi toàn hệ thống sau sự cố, kết nối hai nguồn bên ngoài và đo đối chứng trước khi mở rộng. K08 vẫn cần người đánh giá độc lập.

## Mốc 4 · Diễn tập đánh giá

[Quy trình gán nhãn](VNPT.md) đã hỗ trợ so văn bản và luật trên 30 cặp giả lập công khai, kiểm soát vai trò, giải quyết bất đồng và khóa điểm. Chưa có hai kiểm soát viên nghiệp vụ độc lập, bộ đánh giá kín, kết quả mô hình VNPT, chi phí hoặc thời gian xử lý toàn quy trình. Các điều kiện nghiệm thu mốc 4 vẫn giữ nguyên.

## Mốc 2 · Quyền từng phiếu

Máy chủ giới hạn người duyệt theo từng phiếu được giao và kiểm tra lại lịch, lịch sử, quyền ghi cùng hoạt động cá nhân. Chủ nhóm còn quyền đọc toàn nhóm. Đã tách quyền theo dự án cho phiếu, đề cử, hoạt động và chứng nhận. Kho nguồn do chủ nhóm quản lý chung. Có thể chỉ định vai trò riêng trong từng dự án. Đã thử hạn mức theo vai trò trên dữ liệu giả. Đã có luồng OIDC cho danh sách tài khoản thử. Chưa nghiệm thu với nhà cung cấp thật hay kiểm toán độc lập tại đơn vị.

## Mốc 2 và 6 · Khôi phục nhóm

Đã diễn tập sao lưu mã hóa và khôi phục sang nhóm mới cục bộ. Giữ dữ liệu và lịch sử, yêu cầu xác lập lại quyền. Cần xác nhận trên kho riêng được cấp phép, đặt lịch sao lưu, thử mất hẳn kho nguồn, đo thời gian ngừng và lượng dữ liệu có thể mất, diễn tập chuyển nhóm và thu hồi quyền tại nguồn.

## Mốc 6 · Tranh chấp và tải

Đã chạy kịch bản cục bộ một nhóm rồi mười nhóm đồng thời, mỗi nhóm 20 phiên giả lập. Hàng đợi giảm xung đột khi nhiều phiên dùng chung một tiến trình. Cần đo các tiến trình độc lập cùng ghi một nhóm, độ trễ của kho từ xa, thời gian chờ kéo dài và chi phí đọc ghi trên tải thực tế được cấp phép. Chưa dùng kết quả SQLite cục bộ làm căn cứ mở rộng pilot.

## Phân công một lô phiếu duyệt

Đã ghép phiếu theo quyền và kinh nghiệm có bằng chứng, kiểm tra trùng ca nội bộ và lưu nguyên lô sau xác nhận. Chủ nhóm khai báo người rảnh cho một ca. K05 còn cần đối chiếu lịch ngoài, độ mới dữ liệu, kỹ năng và hạn mức được đơn vị công nhận. Chưa nghiệm thu phân công chuỗi nghiệp vụ nhiều bước trên dữ liệu thật.

## Phiên đăng nhập và lời mời

Người dùng có thể xem và thu hồi phiên của mình. Tài khoản cục bộ có thể đổi mật khẩu. Chủ nhóm có thể hủy lời mời chưa dùng. Để qua mốc 2 cần kiểm tra với nhà cung cấp danh tính của đơn vị, quy trình thu hồi nhân sự, xử lý mất quyền truy cập và diễn tập độc lập.

### Điều kiện nghiệm thu OIDC

Bản thử [OIDC](BACKEND.md#đăng-nhập-tổ-chức-bằng-oidc) giới hạn 10 nhóm và một nhà cung cấp. Trước khi qua mốc 2, thử với môi trường riêng của đơn vị, kiểm tra chính sách MFA, thay khóa và thu hồi khi nhân sự nghỉ việc. Dừng nếu phiên cũ dùng lại được sau khi đã chấm dứt quyền. Tạm loại tên khỏi danh sách cho phép chưa đủ để kết thúc phiên.

## Mã khôi phục tài khoản

Giai đoạn 2 đã có mã dự phòng do người dùng tạo trước khi mất mật khẩu. Chưa có bằng chứng xác minh lại danh tính khi mất cả hai, cảnh báo ngoài phiên hoặc đánh giá quy trình khôi phục của tổ chức. Cần thử cùng cơ chế xác thực nhiều yếu tố trước khi mở cho nhân viên thật.

## Xác thực hai bước bằng ứng dụng

Đã có TOTP tự nguyện cho tài khoản giả và đường dự phòng có mật khẩu. Cần thử bằng ứng dụng độc lập trên thiết bị thật, diễn tập xử lý mất yếu tố và thay khóa, xác minh nhà cung cấp danh tính doanh nghiệp và chính sách bắt buộc theo vai trò trước khi triển khai tại đơn vị.

## Hạn mức duyệt theo dự án

K05 đã có kiểm tra hạn mức từng phiếu giả lập trong dự án bật kiểm soát. Để nghiệm thu với đơn vị, phải đối chiếu số tiền và hiệu lực với hai nguồn độc lập, xử lý dữ liệu cũ, thử ca đổi quyền khi đang thao tác, và kiểm tra quy tắc cộng dồn nếu có. Chưa xác minh thẩm quyền ngoài Curnul.

## Đồng bộ hai nguồn mẫu qua GitHub

Mốc 3 đã có hai nguồn mẫu HTTP cố định. Người dùng chủ động chọn bản phát hành, có thể thử lại sau lỗi. Chưa có kết nối với hệ thống phiếu và kho SOP của doanh nghiệp. Đã có rút bản ghi theo phiên bản cho hai nguồn mẫu, giữ lịch sử và ngăn liên kết lại khi phát lại bản cũ. Cần kiểm tra quyền dịch vụ, phân trang, quy trình xóa theo chính sách, lịch đồng bộ, độ mới và đối chiếu danh mục từ hai hệ thống độc lập trước khi nghiệm thu.

## Cảnh báo nội dung nhạy cảm

K06 đã có kiểm tra quy tắc trước khi gửi và khi máy chủ ghi, cùng kiểm tra tên trên đường chia sẻ và xuất chứng nhận. Chưa có bộ kín do người khác gắn nhãn, đánh giá tên riêng theo ngữ cảnh, đối chiếu độ đầy đủ với nguồn độc lập hoặc thử AI trên nguồn được cấp phép. Cần đo cả báo nhầm lẫn bỏ sót trước khi nghiệm thu.

## Mốc 5 · Điều kiện trước khi chạy song song

Đã có khóa chia sẻ và tải chứng nhận theo nhóm. Chủ nhóm phải bật trước khi bắt đầu và kiểm tra bằng tài khoản người xem. Bản demo mặc định mở, chỉ cho phép dữ liệu giả lập. Đã có quy trình duyệt mở khóa bằng hai tài khoản. Cần đơn vị thí điểm, xác nhận danh tính và thẩm quyền độc lập, đối chứng thủ công và kết quả đo độc lập trước khi nghiệm thu mốc này.

## Mốc 4 · Diễn tập ba phương pháp

Đã có 30 ca công khai × 3 phương pháp gồm thủ công, gợi ý so văn bản và gợi ý theo luật. Tách 10 ca phát triển với 20 ca đánh giá. Nhãn được khóa trước khi chạy. Mỗi phương pháp cần người chưa ghi nhãn hoặc nhận cùng ca. Các tài khoản vẫn có thể đọc trước nội dung công khai, nên không suy ra hiệu quả triển khai hoặc mức tiết kiệm. Đã ghi thời điểm mở hàng đợi chung cho lô mới và thời điểm nhận từng ca. Thứ tự nhận và số người sẵn sàng ảnh hưởng đến thời gian toàn chu kỳ. Còn thiếu bộ kín độc lập, đơn giá thực, môi trường VNPT được cấp phép và kết quả có AI.

### Điều kiện dừng diễn tập

Đã có chốt dừng theo bộ ca. Quy ước nội bộ ban đầu coi hai tình huống là nghiêm trọng khi chốt câu trả lời. Người duyệt kết luận không đổi dù nhãn chuẩn có thay đổi, hoặc kết luận có hay không thay đổi khi nhãn chuẩn chưa đủ căn cứ. Chuyển ca không kích hoạt chốt. Chủ nhóm vẫn phải theo dõi các sự cố khác. Cần đơn vị nghiệp vụ xác nhận tiêu chí, điều tra nguyên nhân và chuẩn bị bộ ca độc lập trước lần đo tiếp theo.

### Mốc 1 · Biểu đồ của nhóm đã đăng nhập

Trong mục Đóng góp, xem các phiếu theo lần cập nhật cuối và trạng thái hiện tại trong 7, 30 hoặc 90 ngày. Có thể đi từ một cột đến từng phiếu. Đây là ảnh chụp trạng thái tại thời điểm tải. Không dùng biểu đồ để kết luận về năng suất của từng người.

### J05 và J08 · Xem lại quyết định

Đã phân biệt yêu cầu xem lại quyết định với rút nguồn và dừng chia sẻ. Quy ước thử nghiệm giới hạn một lần cho mỗi phiên bản bị từ chối hoặc yêu cầu sửa. Cần xác nhận chính sách chuyển cấp, thời hạn giải quyết, xử lý khi không có người đủ quyền và đo thời gian theo vai trò trong thử nghiệm độc lập. Tài khoản khác nhau chưa chứng minh hai người độc lập.

### J08 · Số liệu theo vai trò

Chủ nhóm đã xem được hàng đợi kháng nghị, khả năng phân công theo quyền và thời gian kháng nghị hoặc sửa phiếu thủ công theo vai trò của phiên bản gốc. Chưa có khảo sát tự nguyện, đối chứng độc lập hay số liệu thật. Không suy ra sự tự nguyện từ việc nhân viên nhận đề cử.

### J06 · Chi phí trong kỳ và nghĩa vụ sau kỳ

Đã có bảng tính cho hai phương án cùng khối lượng và 90 ngày. Cần chốt cấu hình có đầu ra tương đương, gói và điều khoản thực, nhật ký giờ làm, số lần sửa, phí API và chi phí vận hành. Kiểm tra riêng sai sót và điều kiện dừng trước khi dùng số liệu để quyết định. Kịch bản giả lập không chứng minh lợi thế chi phí.

### J08 · Lựa chọn ghi công theo vai trò

Mốc 5 đã có thống kê nhận ghi công theo phiếu trong Kết quả xét duyệt. Chưa có bằng chứng về mức tự nguyện. Trước pilot thật, cần người độc lập hỏi riêng liệu người tham gia có thể bỏ qua hoặc rút mà không bị bất lợi. Cho phép bỏ qua câu hỏi. Không thu tên, mã phiếu hoặc liên kết câu trả lời vào hồ sơ. Chốt cách bảo vệ nhóm ít người trước khi chia sẻ kết quả. Nếu có dấu hiệu ép buộc, dừng sử dụng chỉ số và chuyển cho người phụ trách độc lập.

### Mốc 3 · Đồng bộ bốn trang

Mốc 3 đã có bài thử độc lập cho lỗi ở trang cuối của hai nguồn mẫu đọc từ GitHub. Giữ đủ các lệnh rút khi nhập thẳng bản 4. Để nghiệm thu nguồn thực, cần hợp đồng về con trỏ phân trang, thời hạn hiệu lực ảnh chụp, quyền đọc, xử lý thay đổi giữa các trang và đối chiếu mã với bên cấp nguồn. Chưa kết nối hệ thống doanh nghiệp.

### Mốc 6 · Đối chiếu ghi đồng thời

Hai lượt đo cục bộ với 10 nhóm, mỗi nhóm 20 phiên, 5 vòng đã đối chiếu đủ 950 phiếu mỗi lượt. Xem [phương pháp và số liệu](QA.md). Chủ nhóm có cảnh báo dung lượng từ 3 MiB. Chưa có bằng chứng về độ trễ hoặc tải kéo dài trên nhiều máy thật. Phải đo lại trên môi trường được cấp phép, kiểm tra ảnh hưởng đến đăng nhập, thu hồi quyền và khả năng phục hồi trước khi mở thêm nhóm.

### J05 · Thẻ tra cứu chia sẻ

Đã có thẻ tùy chọn để người xem được cấp quyền tra cứu trạng thái chia sẻ. Khi tác giả rời nhóm, hệ thống ngừng xác nhận trực tuyến và bản đã tải vẫn đọc ngoại tuyến. Cần chủ dữ liệu xác nhận chính sách thời hạn, đối tượng được tra cứu, quy trình khiếu nại và quy tắc giữ lịch sử trước khi áp dụng với người thật. Chưa xác thực quan hệ lao động hoặc mở cổng tra cứu công khai.

### K07 và K05 · Xếp lịch duyệt

K07 đã phân biệt tìm kiếm bị gián đoạn, phương án khả thi chưa chứng minh tối ưu và kết quả đã kiểm tra hết. Phạm vi chỉ gồm tối đa 12 phiếu trong một ca với người đã chọn. K05 kiểm tra thêm quyền đăng nhập liên kết khi giao và giữ lịch. Chưa đọc lịch doanh nghiệp, chưa xác nhận dữ liệu ủy quyền còn mới từ hệ thống ngoài.

### K01 · Độ mới của hạn mức duyệt

K01 đã áp dụng cho hạn mức do chủ nhóm đối chiếu thủ công. Khi xem trước lịch có mốc đánh dấu rảnh riêng và mốc đối chiếu hạn mức. Không có đồng bộ lịch hay sổ ủy quyền doanh nghiệp. Trước thử nghiệm bên ngoài cần chủ dữ liệu quy định chu kỳ, cách xử lý mất kết nối và kiểm chứng khả năng đồng bộ riêng từng nguồn.

### K01, K05 và K06 · Giờ rảnh do nhân viên chọn

Đã có lịch do nhân viên chủ động chia sẻ với chủ nhóm. Thử nghiệm với ca 30 phút, tối đa 48 ca trong 14 ngày và yêu cầu xác nhận trong 24 giờ trước khi đặt mới. Đây là thông số thử nghiệm. Chưa đồng bộ lịch doanh nghiệp. Cần xác nhận chu kỳ, cơ chế rút khỏi chế độ tự khai báo, lưu dữ liệu và xử lý thay đổi khi đã nhận lịch với người tham gia thí điểm.

### K06 · Quay lại xác nhận thủ công

Đã cho phép quay lại đặt thủ công sau khi ngừng chia sẻ ca. Cần thử với người dùng để kiểm tra họ phân biệt được tạm dừng với xác nhận thủ công và có thể từ chối lịch mà không chịu áp lực. Hộp thoại của chủ nhóm không thay thế việc lấy ý kiến của nhân viên.

### K05 và K06 · Người duyệt trả lời lịch hẹn

Đã có phản hồi trong ứng dụng cho ca có mã riêng. Phân công và giữ chỗ xảy ra ngay khi chủ nhóm đặt. Đang chờ trả lời không có nghĩa là đồng ý. Chưa có thông báo đẩy, quy tắc tự giải phóng ca không phản hồi hay xác minh danh tính thật. Cần kiểm nghiệm khả năng từ chối tự nguyện và cách xử lý khi chưa có phản hồi trong thí điểm.

### Bằng chứng diễn tập mốc 4

[So sánh trên cùng hồ sơ](VNPT.md) đã hỗ trợ ba phương pháp thủ công, so văn bản và luật. Phân tích riêng tốc độ và hai chiều thay đổi độ đúng trên từng tập. Đã thử hai nhánh VNPT và VNPT kết hợp luật bằng phản hồi mô phỏng sau 90 quyết định. Đã có đồng hồ đo thời gian gọi và bảng kê do chủ nhóm nhập. Còn thiếu kết nối thật, OCR, số đo và phí thực tế từ VNPT, bộ kín độc lập và kết quả do nghiệp vụ xác nhận.

### Mốc 6 · Kiểm tra bản sao sau sự cố

Đã có lệnh tạo thế hệ và kiểm tra ngoại tuyến cho bộ lập lịch. [Diễn tập mất kho](QA.md) khôi phục một phiếu cục bộ, phát hiện đúng hai phiếu thiếu và chặn phiên cũ. Vẫn cần lịch được phê duyệt, kho sao lưu độc lập, cảnh báo vận hành, kiểm tra mất dữ liệu từ xa và diễn tập tái lập các thay đổi sau bản sao trước khi chuyển người dùng.

### Mốc 6 · Bản sao theo thay đổi

Đã thử đối chiếu hai thư mục cục bộ. Bản theo dõi đã chụp xong phiếu cuối trước khi mất nguồn và phục hồi 3/3 phiếu, giữ nguyên lịch sử và đóng quyền cũ. Bản chính cũ vẫn thiếu hai phiếu. Chưa có dịch vụ theo dõi thường trực, kho vật lý độc lập, đối chiếu giao dịch phát sinh sau lần chụp cuối hay diễn tập Blob thật.

## J05 · Chứng nhận sau khi rời nhóm

J05 đã có tùy chọn ký từng mục trước khi nghỉ việc. Sau khi rời nhóm, nhân viên có thể lọc và tải riêng tại thiết bị. Chưa chứng minh danh tính, nơi làm việc hay trạng thái hiện tại. Cần thử mức độ hữu ích của ba trường công khai với người tuyển dụng trước khi mở rộng phạm vi dữ liệu.

## C01–C02 · Lịch cá nhân 2D và 3D

Đã đưa lịch 3D vào hồ sơ có đăng nhập. Người dùng chọn ngày từ cả lưới 2D và biểu đồ 3D. Thống kê theo tháng dùng cùng quyền và bộ lọc với chi tiết. Còn cần kiểm tra với người dùng thử về cách hiểu kết quả lặp giữa các tháng. Số ngày và tháng có hoạt động không đánh giá năng suất.

## Mốc 5 · Duyệt mở lại chia sẻ

Đã triển khai duyệt mở lại trong 24 giờ và thay người khi không còn ai đủ quyền. Khóa có điều kiện vẫn giữ sau khôi phục. Chưa xác minh người điều khiển hai tài khoản là hai người khác nhau. Kiểm tra quy trình cấp và thay tài khoản bằng danh tính tổ chức trước pilot. Khóa demo một tài khoản không đủ cho mốc này.

## Mốc 5 · Phê duyệt qua tổ chức

Đã có lựa chọn chỉ cho tài khoản do tổ chức chỉ định duyệt mở khóa. Đã thử với danh tính và nhà cung cấp mô phỏng. Còn cần đơn vị xác nhận danh tính thực, tách quyền quản trị cấu hình khỏi chủ nhóm, quy trình thu hồi, xử lý thay người và kiểm tra lịch sử quyết định trước khi nhận dữ liệu thực.

## K04 · Điều kiện xác minh trên máy chủ

Máy chủ hỗ trợ khai báo điều kiện xác minh, chỉ ra vòng và kiểm tra lại khi duyệt. Chưa tự suy ra quan hệ từ quy trình ngoài hoặc xếp lại lịch sau khi sửa. Trong bản mô phỏng, khi một điều kiện mất xác minh, các phiếu đã duyệt phụ thuộc trực tiếp hoặc gián tiếp đều phải duyệt lại. Cần kiểm soát viên xác nhận chính sách này trước khi thí điểm thực tế.

## K04–K05 · Điều kiện đặt ca

Đã kết nối điều kiện duyệt với đặt ca đơn, đặt theo lượt và phản hồi. Thử nghiệm giả lập giải phóng ca khi điều kiện mất hiệu lực, giữ phân công và yêu cầu đặt lại thủ công. Cần xác nhận với đơn vị cách thông báo khi trả ca, nhất là ca đã bắt đầu.

## K05 · Thông báo hủy ca riêng tư

Người duyệt có thể xem thông báo hủy trong ứng dụng sau khi tải lại dữ liệu. Bản thử giữ tối đa 48 thông báo cho mỗi tài khoản tới cuối ca. Cần đo thời gian từ khi hủy đến khi người duyệt biết tin, nhất là với ca đã bắt đầu, trước khi chốt kênh báo và thời hạn lưu.

## J05 · Thu hồi quyền khi rời nhóm

Đã thử thu hồi quyền trên phiếu ngoài dự án, kể cả khi chuyển người xem về vai trò ban đầu. Còn cần kiểm chứng quy trình nghỉ việc của đơn vị, vòng đời tài khoản tổ chức và cách trợ giúp nhân viên chưa kịp tải chứng nhận trước khi quyền bị thu hồi.

## Mốc 2 · Kiểm tra trước khi đổi quyền hoặc xóa thành viên

Đã bắt buộc đối chiếu trạng thái thành viên cho cả giao diện và API. Thử mất phản hồi trên trình duyệt và xung đột hai bản máy chủ với kho mô phỏng. Còn cần đối chiếu ứng dụng tích hợp của đơn vị trước khi dùng quy trình này với nhân sự thật.

## Đối chiếu kết quả theo hồ sơ

Đã có biểu đồ luồng và bảng đối chiếu nghiệp vụ × vai trò ở trang Thành viên của demo. Mốc 4 đã có phép so sánh theo từng ca giả lập. Còn thiếu kết quả thử nghiệm người thật và tích hợp VNPT được xác nhận.

## Mốc 3 · Đối chiếu từng mã nguồn

Mốc 3 có thể đối chiếu từng mã của hai nguồn mẫu sau lần lấy thành công gần nhất. Thử rút nguồn rồi phát lại bản cũ và ngắt ở trang cuối. Vẫn cần đơn vị xác nhận số liệu với hai hệ thống thử riêng, quy trình khôi phục và người chịu trách nhiệm khi có sai lệch.

## Mốc 4 · Độ nhạy của kết quả duyệt có hỗ trợ

Sau 90 quyết định, chủ nhóm xem riêng 20 ca đánh giá. Hai phương pháp hỗ trợ người duyệt được đối chiếu với ba ngưỡng ở trên. Mỗi lượt bỏ một hồ sơ ở cả ba phương pháp và tính lại. Nếu kết luận thay đổi, cần xem mức phụ thuộc vào mẫu trước khi thử thêm. Còn phải kiểm chứng riêng việc giữ kín dữ liệu, chống ghi trùng và xử lý sự cố. Chưa có kết quả pilot thực địa.

## Mốc 2 · Gỡ quyền người duyệt

Trước khi gỡ quyền duyệt, kiểm tra cả tác động tới phiếu SOP chưa khóa, ca tính giờ và quyền mở khóa chia sẻ. Kiểm thử mô phỏng bao gồm đổi người do tổ chức chỉ định dù số lượng không đổi. Cần chạy lại với cấu hình của đơn vị trong môi trường nghiệm thu.

## Mốc 2 · Khôi phục trên nhiều thiết bị

Đã thử thay và thu hồi mã khôi phục trên hai phiên cục bộ, kể cả đồng hồ trình duyệt lệch 35 ngày. Tiếp tục nghiệm thu với chính sách định danh, thời hạn phiên và quy trình hỗ trợ của đơn vị.

## T4 · Mô phỏng ngưỡng duyệt SOP

T4 đã có mô phỏng hai ngưỡng VND trên phiếu giả lập đang chờ. Cần đối chiếu kết quả với người vận hành độc lập trước khi đánh giá giá trị thực tế. Chưa đo tỷ lệ khác biệt với đối thủ.

## T4 · Ca duyệt theo từng phương án SOP

Đã mô phỏng giờ sớm nhất cho một hoặc hai người theo từng phiếu, có tính lịch và điều kiện chặn. Xem mô phỏng liên dự án bên dưới để đánh giá nhiều phiếu cùng lúc.

## T4 · Lịch toàn nhóm

Đã có mô phỏng lịch chung liên dự án. Bước nghiệm thu tiếp theo cần so với lịch do điều phối viên lập, đo phiếu xếp được và độ trễ trên cùng tập ca. Đặt chỗ cần xác nhận riêng sau mô phỏng. Chưa kết luận mức tiết kiệm thời gian thực tế.

## T4 · Giữ lịch nhóm và duyệt hai người

Đã nối lịch nhóm với thao tác đặt ca và hai lượt duyệt trên dữ liệu giả lập. Phạm vi là những phiếu có lịch đã áp dụng, chưa phải chính sách bắt buộc cho mọi phiếu của tổ chức. Cần đối chiếu thời điểm xác nhận với yêu cầu của doanh nghiệp. Chưa có pilot thực địa.

## T4 · Đổi ca khi người thứ hai từ chối

Đã thử từ chối trước giờ, xếp lại và hoàn tất duyệt đôi với các tài khoản giả lập. Cần đo tỷ lệ phiếu phải đặt lại, thời gian tìm người thay và ảnh hưởng của việc chưa trả lời trong pilot có giám sát. Chưa có số liệu từ doanh nghiệp.

## Biểu đồ tháng và thời gian xử lý

Đã thêm biểu đồ tháng cho từng dòng trong Team demo và phép đo thời gian máy chủ theo bước. Tiếp theo cần đo tải đa tiến trình có đối chứng trước khi tăng giới hạn nhóm. Giữ mức 50 tài khoản và 4 MiB.

## 200 phiên trên hai tiến trình

Đã [kiểm kê 570 phiếu](QA.md#đối-soát-trên-hai-tiến-trình-node) sau ba vòng tạo, phát lại và đọc ở mỗi chế độ bộ đệm. Kho mô phỏng trong RAM. Chưa đo lưu lượng HTTP, độ trễ liên vùng, chi phí lưu trữ hoặc phân vị trên Vercel. Giữ nguyên hạn mức thử nghiệm.

## Khi gỡ thành viên

Mốc 2 đã có kiểm thử thu hồi phiên, xóa dữ liệu kiểm tra mật khẩu khi gỡ nhân viên, đối chiếu hạn mức sau phục hồi và chặn đăng nhập lại bằng định danh OIDC mô phỏng. Chủ dữ liệu vẫn cần nghiệm thu chính sách lưu lịch sử, bản sao lưu cũ và thời hạn xóa.

## Đối chiếu hộp thư sau khi nhập

Mốc 3 đã có đối chiếu phiên bản hộp thư hiện tại với 48 dòng trên biên nhận và thử lại từng trang gặp lỗi HTTP tạm thời. Chỉ có hai nguồn GitHub giả lập cố định. Để nghiệm thu doanh nghiệp còn cần kiểm tra con trỏ phân trang, quyền truy cập và tính nhất quán khi nguồn thật thay đổi trong thời gian đọc.

## Đối chiếu hai bản sao

Đã so sánh ngoại tuyến hai thế hệ sao lưu sau khi mất hoàn toàn kho mẫu. Bản theo dõi có thêm hai phiếu và giữ nguyên một phiếu so với bản dự phòng cũ. Công cụ cũng đếm lượt gỡ người trong phần nhật ký khác nhau. Vẫn còn khoảng trống nếu giao dịch chưa vào bất kỳ bản sao nào. Cần nhật ký độc lập và diễn tập với đơn vị vận hành trước khi xác nhận mục tiêu phục hồi.

## Bảng hoạt động và đối chiếu lịch sử

Đã thêm lọc theo nghiệp vụ, bảng thích ứng màn hình và thống kê lịch theo thành viên. Thử nghiệm phát hiện khoảng trống lịch sử bằng sổ cục bộ. Còn cần mốc đối chiếu độc lập ngoài máy, kiểm thử khôi phục Blob có cấp quyền và xác minh hợp đồng VNPT AI.

## K06 · Rà phiếu đang hiển thị

Người dùng đã có thể rà phiếu được phép xem ngay trên trình duyệt và mở từng phiếu có cảnh báo. Báo cáo dùng quy tắc cục bộ. Chủ nhóm có thể yêu cầu máy chủ rà các bản nội dung đã lưu. Còn cần đánh giá báo nhầm và bỏ sót trên bộ kín, kiểm thử AI được cấp quyền.

## K06 · Đo báo nhầm và bỏ sót

Ba bộ 86, 60 và 72 câu giả lập đã công khai để kiểm thử hồi quy. Lần đầu đo trên bộ 72 câu, bản thử phát hiện 46/48 câu nhạy cảm và báo nhầm 1/24 câu sạch. Kết quả sau sửa không được dùng làm bằng chứng độc lập. Còn cần người độc lập gắn nhãn bộ mới, thống nhất cách xử lý dữ liệu mơ hồ và đo chi phí báo nhầm trước khi thử với đơn vị.

## K06 · Rà phiên bản lưu trên máy chủ

Đã bổ sung báo cáo phiên bản lưu cho chủ nhóm. Kiểm tra trên SQLite giả lập có nội dung đã bị thay thế, bản khôi phục, khoảng trống và sự kiện bất thường. Đã thêm trạng thái theo dõi từng phát hiện cho chủ nhóm. Còn cần bộ nhãn độc lập và đo độ trễ khi gần giới hạn dung lượng. Chưa cho phép dùng dữ liệu doanh nghiệp.

## K06 · Theo dõi cảnh báo từng phiên bản

Chủ nhóm đã có thể theo dõi phiên bản cần điều tra, cần chuyển xử lý hoặc nghi báo nhầm và mở lại quyết định. Đánh dấu cần chuyển xử lý không tự giao việc hay xóa nội dung cũ.

## K06 · Giao tác giả kiểm tra cảnh báo

Đã có bàn giao trong ứng dụng cho tác giả gốc, xác nhận kiểm tra và bước chủ nhóm đóng yêu cầu. Còn cần quy định người thay thế khi tác giả nghỉ việc, cách xác minh khắc phục và duyệt độc lập. Đã đo bước dựng danh sách trên SQLite trong bộ nhớ. Xem QA. Bộ nhãn độc lập và đánh giá với đơn vị vẫn còn thiếu.

## K06 · Hạn kiểm tra cảnh báo

Đã có hạn tùy chọn theo giờ liên tục và bộ lọc quá hạn cho chủ nhóm cùng tác giả. Các mốc 24, 48, 72 giờ là lựa chọn thử nghiệm. Trước khi thử với đơn vị cần thống nhất giờ làm việc, người thay thế, cách xác minh khắc phục và người duyệt độc lập. Cần đo tải toàn tuyến với kho từ xa và nhiều phiên đồng thời.

## Một tài khoản demo, nhiều không gian

Bản demo cục bộ đã có hai dự án cá nhân, hai nhóm riêng và một nhóm công ty có vai trò quản lý. Cần kiểm chứng mô hình một người tham gia nhiều tổ chức bằng danh tính thật trên môi trường tách biệt trước khi dùng ngoài demo. Không được dùng tên trùng để ghép tài khoản giữa các nhóm.

## Đăng nhập một tài khoản vào nhiều nhóm

Đã kiểm thử một danh tính ở hai nhóm trên máy chủ cục bộ với nhà cung cấp giả lập. Trước khi dùng ngoài thử nghiệm, cần kiểm chứng nhà cung cấp của đơn vị, thu hồi quyền trên mọi nhóm và quy trình đổi nhóm trong nhiều thẻ. Chưa xác minh danh tính lao động hay kết nối nhiều nhà cung cấp.

## Chuyển nhóm trong phiên OIDC

Đã thử chuyển giữa hai nhóm cùng nhà cung cấp bằng dữ liệu giả lập trên Chromium. Cần thử trên kho riêng với chính sách của đơn vị, nhất là tình huống thu hồi khi nhân viên nghỉ việc và lỗi giữa hai lần ghi. Việc thu hồi một phiên không tự gỡ quyền ở các nhóm khác.

Đã có ca cục bộ cho xung đột phiên bản và mất phản hồi ở từng bước chuyển nhóm. Mốc 2 còn cần thử trên hạ tầng được cấp, đối chiếu phiên khi đích đã ghi nhưng cookie thất lạc và kiểm chứng quy trình nghỉ việc ở mọi nhóm. Mốc 6 cần đo lại độ trễ và chi phí trên kho đích. Bài tải 10 nhóm dùng Blob giả lập chỉ kiểm tra tính toàn vẹn trong kịch bản đã chạy.

## Thu hồi phiên và nghỉ việc

Chủ nhóm có thể kết thúc các phiên hiện có của một người mà vẫn giữ phân công và quyền đăng nhập. Còn cần kiểm chứng với tổ chức cách ngừng cấp phiên mới ở nhà cung cấp, đối chiếu đủ các nhóm khi nghỉ việc, kiểm tra thời điểm thiết bị ngoại tuyến nhận biết thay đổi và chính sách xử lý dữ liệu đã tải. Không dùng thao tác đăng xuất đơn lẻ để xác nhận hoàn tất nghỉ việc.

## Mốc 6 · Kiểm tra trước khi phục hồi

Đã bổ sung `restore-checked local` để ngăn tạo nhóm từ bản sao có lịch sử khác sổ. Cần diễn tập với người vận hành độc lập, bản sao lưu sổ ngoài máy và điểm đối chiếu từ nguồn nghiệp vụ. Ghi giờ giao dịch cuối được xác nhận, giờ bản sao gần nhất, giờ bắt đầu sự cố và giờ cấp lại quyền an toàn. Chưa có cam kết mức mất dữ liệu hoặc thời gian khôi phục trên hạ tầng doanh nghiệp.

## Mốc 2 · Diễn tập nghỉ việc trên 10 nhóm

Đã kiểm tra dịch vụ trên mười kho SQLite giả lập, gồm trường hợp khôi phục cấu hình trước khi hết hạn phiên. Việc gỡ một người vẫn cần chủ nhóm xác nhận riêng ở từng nơi. Không có danh sách nhóm toàn tổ chức dành cho một chủ nhóm. Trước pilot, cần quản trị viên định danh đối chiếu danh sách cấp quyền với nhóm thực tế, gồm người chưa từng đăng nhập, kiểm tra thời gian áp dụng cấu hình và xác nhận ngừng cấp phiên tại nhà cung cấp.
