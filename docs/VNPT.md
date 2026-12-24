# Kết nối VNPT cho bài thử quy trình đối soát

**Mặc định tắt.** Máy chủ đã có mã gửi yêu cầu HTTPS cho một bài thử cố định và từng cặp SOP công khai. Đã thử với phản hồi giả lập. Chưa xác nhận được địa chỉ SmartBot, cách xác thực hay cấu trúc phản hồi do ban tổ chức cấp. Chưa gọi VNPT, chưa đo độ chính xác và chưa tích hợp OCR. Không dùng kết quả mẫu để tuyên bố đạt tiêu chí tích hợp AI.

## Nguồn kiểm tra ngày 24/12/2026

- Mục 4 và 5 trong danh mục tài nguyên trên [trang cuộc thi VNPT AI](https://vnptai.io/sovereign-intelligence-now) liệt kê API hội thoại, hỏi đáp dựa trên tài liệu của SmartBot và OCR của SmartReader. Danh mục công khai không đính kèm hợp đồng API hoặc SDK cho hai mục này. [Cổng thí sinh](https://hackathon.vnptai.io/) yêu cầu đăng nhập.
- [Thông số SmartBot](https://vnptai.io/smartbot/vi/engine-specs) nêu khả năng tích hợp API và tạo văn bản theo định dạng. [Trang GenAI](https://vnptai.io/genai/landing.html) giới thiệu quản lý khóa theo workspace. Hai trang chưa đủ căn cứ để chọn đường dẫn Chat Completions, mã mô hình hay quy ước header.
- [SmartReader](https://vnptai.io/smartreader/vi) có chức năng đọc tài liệu. [Hướng dẫn tích hợp](https://console-smartreader.vnpt.vn/docs) chuyển tới đăng nhập khi tra cứu. Đội chưa dùng tài khoản hoặc gửi tệp.

## Điều kiện vận hành

Chỉ cấu hình sau khi người quản trị đối chiếu tài liệu dành cho đội thi với mã [vnpt.ts](../server/vnpt.ts), kiểm tra quyền gọi, hạn mức và chi phí. Nếu chưa khớp, giữ kết nối tắt. Tất cả biến dưới đây chỉ dành cho môi trường máy chủ. Không đặt trong biến `VITE_*`, mã giao diện, nhật ký hay kho Git.

| Biến | Vai trò |
| --- | --- |
| `VNPT_ENABLED` | Chỉ chuỗi `true` mới cho phép gọi. Bỏ biến để tắt. |
| `VNPT_WORKSPACE_CODE` | Mã của đúng một không gian Curnul được phép dùng. [service.ts](../server/service.ts) kiểm tra phiên và quyền chủ sở hữu trước khi gọi, giới hạn một lần thử mỗi 60 giây trong không gian này. |
| `VNPT_SMARTBOT_CONTRACT` | Cấu hình JSON do quản trị viên lập theo tài liệu được cấp. Không nhận cấu hình từ người dùng cuối. |
| `VNPT_ACCESS_TOKEN` | Bí mật bắt buộc để thay vào header đã khai báo. |
| `VNPT_TOKEN_ID`, `VNPT_TOKEN_KEY`, `VNPT_BOT_ID` | Chỉ cần khi mẫu cấu hình tham chiếu từng biến tương ứng. |

### Cấu trúc cấu hình của Curnul

Đây là quy ước nội bộ. Các tên biến, giới hạn và mẫu thử trong repo chưa được VNPT xác nhận là giao thức của hãng.

1. `url` là địa chỉ POST cố định. Mã hiện chỉ cho phép HTTPS trên `api.idg.vnpt.vn` với đường dẫn gồm chữ, số, gạch nối, gạch dưới và dấu phân cách thư mục. Đây là giới hạn triển khai, chưa xác nhận SmartBot dùng máy chủ này. Không gắn bí mật trong URL. Không tự thử đường dẫn khác. Nếu tài liệu cấp cho đội chỉ máy chủ khác, cần rà soát và sửa danh sách cho phép cùng bài kiểm thử trước khi bật.
2. `headers` ánh xạ tên header được phép sang một biến như `{{ACCESS_TOKEN}}` hoặc `Bearer {{ACCESS_TOKEN}}`. Các biến còn lại có dạng `{{TOKEN_ID}}`, `{{TOKEN_KEY}}`, `{{BOT_ID}}`. Chọn đúng quy ước theo tài liệu. Máy chủ tự đặt kiểu nội dung và kiểu phản hồi JSON.
3. `body` là đối tượng JSON chỉ chứa cấu hình cố định của bot và đúng một giá trị `{{PROMPT}}` để máy chủ thay bằng câu hỏi mẫu. Có thể dùng `{{BOT_ID}}` nếu được yêu cầu. Không đặt khóa, tài liệu hoặc dữ liệu khách hàng vào đây.
4. `path` là mảng chuỗi chỉ từng khóa đến câu trả lời trong JSON. Chỉ số mảng cũng viết dưới dạng chuỗi. Bộ đọc chỉ chấp nhận đối tượng JSON hoặc chuỗi JSON đúng định dạng của bài thử. Chưa hỗ trợ luồng sự kiện hay tệp nhị phân.

## Kết quả và cách kiểm tra

Chủ sở hữu yêu cầu thao tác `analyze`. Máy chủ tự dựng hai câu giả lập của §4 cùng ba số tiền lân cận 50 triệu đồng. Không dùng tên người, mã không gian, ticket hay văn bản do người dùng nhập. Mỗi lần gửi một yêu cầu, giới hạn 8 giây, không theo chuyển hướng và không tự thử lại. Phản hồi tối đa 64 KiB.

Đáp án kỳ vọng là `{"amount":50000000,"v1":true,"v2":false,"clause":4}`. Chỉ khi đủ và đúng cả bốn trường, Curnul mới trả thông báo chuẩn hóa. Dấu ✓ cho biết cần người thứ hai duyệt, ✗ cho biết không cần. Điều này chỉ kiểm tra một ca có đáp án biết trước. Không có thao tác phê duyệt tự động. Nếu dịch vụ trả lời khác, cấu hình thiếu hoặc kết nối lỗi, ứng dụng không dùng đáp án giả thay cho dịch vụ.

Chạy `npx vitest run tests/vnpt.test.ts` để kiểm tra bằng hàm gửi giả. Đường dẫn và cấu trúc trong [tệp kiểm thử](../tests/vnpt.test.ts) là ví dụ hư cấu, không dùng để cấu hình triển khai. Sau khi có tài liệu và quyền thử thực tế, cần xác minh riêng phản hồi từ dịch vụ, ghi ngày, phiên bản, độ trễ và chi phí. Không lưu bí mật hoặc nội dung thô trong biên bản.

## Diễn tập so sánh khi chưa có quyền gọi VNPT

Mở [workspace](https://curnul.vercel.app/#workspace) và chọn **Đánh giá SOP**. Đây là bài tập độc lập với nút thử VNPT. Máy chủ dùng 15 họ tình huống, mỗi họ có hai cặp tài liệu giả lập. Mười cặp thuộc phần phát triển, hai mươi cặp còn lại thuộc phần đánh giá. Mã tạo dữ liệu công khai. Không dùng kết quả này để tuyên bố đạt ngưỡng pilot, có kết quả AI hay đã đánh giá trên bộ kín.

1. Chủ nhóm mời người duyệt. Trên từng cặp, hai tài khoản có quyền duyệt đánh giá độc lập xem số tiền đã cho có thay đổi yêu cầu người duyệt thứ hai hay không. Chọn điều khoản cả khi chưa rõ. Chủ nhóm cũng có thể gán nhãn. Không xác minh hai tài khoản thuộc hai cá nhân khác nhau.
2. Mỗi người chỉ đọc được nhãn của mình. Khi chưa đủ 60 phiếu ban đầu, máy chủ ẩn trạng thái đồng thuận và chưa cho xử lý bất đồng. Khi đủ, nếu hai nhãn khác nhau ở quyết định hoặc điều khoản, tài khoản thứ ba chốt mà không thấy câu trả lời trước. Các cặp có thể do những nhóm người khác nhau xử lý.
3. Nếu người duyệt bị xóa hoặc đổi vai trò trước khi khóa, hệ thống lưu riêng phiếu của họ và các lần phân xử phụ thuộc, mở lại các ca liên quan. Tải lại các tab trước khi tiếp tục. Sau khi khóa, bộ quyết định được giữ nguyên dù người duyệt rời nhóm.
4. Khi đủ 30 kết luận, chủ nhóm xác nhận khóa một lần cho phiên bản này. Máy chủ lưu bộ tình huống, nhãn và điểm trong cùng giao dịch. Không có thao tác mở khóa trên giao diện. Khi thay tiêu chí, tăng phiên bản trong `server/cases.ts`. Không sửa kết quả cũ.
5. So văn bản đánh dấu dòng đầu tiên thay đổi. Bộ luật chỉ đọc một số mẫu câu tiếng Việt về ngưỡng và ngoại lệ. Gặp ký tự mờ hoặc trang bị thiếu sẽ chuyển người xét. Đây là mô phỏng lỗi đầu vào, chưa xử lý ảnh hay tệp ngân hàng.

Báo riêng từng phần. Mẫu số phát hiện là mọi trường hợp tham chiếu đổi quyết định, kể cả khi máy chuyển người xét. Báo động sai là ca tham chiếu giữ nguyên nhưng máy báo đổi. Ca chưa đủ căn cứ có cột riêng cho kết luận dứt khoát. Độ đúng trích dẫn là số mã điều khoản khớp chia cho số dự đoán có trích dẫn, chưa đánh giá chất lượng diễn giải. Mẫu số bằng không hiển thị gạch ngang. Thời gian chỉ tính hàm dự đoán trong một lần chạy, không đo mạng, chi phí, thời gian chờ hay năng suất con người. Hai nhánh bot và bot kết hợp luật được diễn tập riêng bằng phản hồi mô phỏng.

## So sánh có tính giờ trên cùng hồ sơ

Phần này đo lượt xử lý của người tham gia, tách riêng phép đo hàm dự đoán ở trên. Máy chủ ghép ba lượt của cùng mã hồ sơ sau khi đủ 90 quyết định. Kết quả mỗi phương pháp có hỗ trợ được so với lượt thủ công trên cùng bộ. Đúng nghĩa là khớp cả quyết định và điều khoản đã khóa. Đếm riêng hai chiều đổi đúng sai. Kết quả chỉ có số tổng hợp.

- Tổng thời gian gồm chờ từ lúc mở lô đến lần nhận đầu và thời gian từ đó đến khi chốt. Mỗi hồ sơ góp một lần vào nhóm nhanh hơn, bằng nhau hoặc chậm hơn.
- Mức giảm dùng cho mục tiêu 25% là 1 trừ tỷ số giữa trung vị tổng thời gian có hỗ trợ và trung vị thủ công. Mẫu số bằng 0 thì không tính.
- Thời gian tiết kiệm mỗi cặp lấy trung vị của các hiệu số thủ công trừ có hỗ trợ. Hai chỉ số có thể trái dấu. Không thay thế chỉ số này cho mục tiêu 25%.
- Lô cũ thiếu mốc mở chỉ so độ đúng ở thẻ ghép cặp. Thứ tự nhận, nhân lực và thời gian chờ ảnh hưởng tới phép đo. Đây là diễn tập trên dữ liệu công khai, chưa đủ bằng chứng kết luận tác động của AI.

## Đánh giá bot sau 90 quyết định

Chỉ bật khi đội đã xác minh tài liệu, được phép gửi đúng bộ giả lập và có hạn mức cho tối đa 30 lần gọi riêng. Ngoài cấu hình mẫu, cần đặt `VNPT_EVALUATION_ENABLED=true` trên máy chủ. Nên đặt `VNPT_EVALUATION_VERSION` theo phiên bản bot và cấu hình mô hình đã duyệt. Đây là biến nội bộ. Đổi biến này, mẫu hợp đồng hoặc mã bot trong lúc chạy sẽ khóa phần đánh giá cho đến khi khôi phục cấu hình. Không phát hiện được thay đổi ngầm phía nhà cung cấp.

- Mở Đánh giá SOP → So sánh có tính giờ sau khi đủ 90 quyết định. Chỉ chủ nhóm trong đúng workspace được cấu hình mới thấy nút gửi. Xác nhận từng lần. Dùng chung giới hạn một lượt mỗi 60 giây với câu hỏi mẫu. Không có gửi nền hoặc tự thử lại.
- Máy chủ chọn theo thứ tự cố định từ 30 cặp công khai, gửi hai phiên bản và số tiền với hướng dẫn. Không nhận câu hỏi tùy ý, mã ca, nhãn, kết quả hoặc địa chỉ từ trình duyệt. Phản hồi ở đường dẫn cấu hình phải là đối tượng gồm đúng decision (changed, same, uncertain) và clause (1, 2, 3), hoặc chuỗi JSON tương ứng. Đó là định dạng Curnul yêu cầu qua lời nhắc, chưa được hãng xác nhận.
- Ghi giữ lượt trước khi gọi. Lỗi, phản hồi sai định dạng và lượt mất kết quả sau 60 giây đều tính là chuyển người xét. Tải lại để đối chiếu khi mất mạng. Một lượt đã giữ có thể chưa đến nhà cung cấp. Số lượt không dùng để lập hóa đơn.
- Khi đủ 30 lượt đã kết thúc, xem riêng 10 ca phát triển và 20 ca đánh giá. Nhánh VNPT dùng câu trả lời dứt khoát. Nhánh kết hợp chỉ dùng khi luật cũng khớp cả quyết định và điều khoản. Hai nhánh dùng chung một phản hồi. Bất định hoặc bất đồng chuyển người xét. Ca chuyển vẫn tính trong mẫu số phát hiện nếu đáp án là thay đổi. Chỉ dự đoán dứt khoát có mẫu số trích dẫn.
- Nếu bot bỏ qua thay đổi bằng kết luận giữ nguyên, hoặc kết luận dứt khoát trên nhãn bất định, dừng toàn lô và ẩn điểm. Không dùng luồng này để tự động duyệt phiếu. Khi cần dừng thủ công, dùng nút dừng lô và tắt cờ triển khai. Yêu cầu đã gửi có thể vẫn tới nhà cung cấp.
- Đã thử với fetch giả lập. Chưa đo thời gian thực, chi phí, độ đúng của VNPT, tác động đến con người hay OCR.

## Độ trễ và bảng kê

Chỉ chủ nhóm xem số đo và nhập tổng phí khi đủ 30 lượt đã kết thúc trong cùng cấu hình. Khi lô dừng, điểm và bảng kê bị ẩn. Phần này chưa có dữ liệu từ nhà cung cấp.

- Máy chủ đo từ khi gọi adapter đến khi adapter trả về, gồm gửi yêu cầu và kiểm tra phản hồi. Đơn vị là mili giây, làm tròn từng lượt. Thời gian chờ 60 giây giữa các lượt và thời gian ghi SQLite nằm ngoài khoảng đo này. Giữ riêng số liệu của 10 ca phát triển và 20 ca đánh giá.
- Tính trung vị và P90 theo thứ hạng làm tròn lên trên các lượt có số đo, bao gồm lỗi đã ghi nhận. Lượt mất kết quả trước khi ghi và dữ liệu cũ thiếu thời gian được đếm riêng. Không có số đo thì hiện gạch ngang.
- Đối chiếu hóa đơn cho đúng lô, loại trừ câu hỏi mẫu, thuế hoặc dịch vụ khác nếu không thuộc lô. Chỉ nhập số lượt tính phí và tổng số đồng. Nếu hợp đồng tính theo token hoặc gộp nhiều dịch vụ mà không thể tách riêng số lượt và tổng tiền, để trạng thái chưa đối soát. Không tải tệp hóa đơn lên.
- Cả hai nhánh dùng lại cùng phản hồi. Chi phí mỗi hồ sơ bằng tổng phí chia 30. Chi phí mỗi lượt tính phí dùng mẫu số chủ nhóm khai báo, nếu bằng 0 thì để trống. Đổi bộ đánh giá không đổi tổng phí. Đây là dữ liệu do chủ nhóm nhập, chưa đối chiếu tự động với nhà cung cấp.

## Đối chiếu kết quả theo hồ sơ

Bảng đối chiếu dùng chung 30 hồ sơ giả lập đã khóa nhãn. So văn bản và luật chạy độc lập. Chỉ thêm VNPT và phương án đồng thuận với luật khi hoàn tất cả lô với cấu hình khớp. Mô phỏng kiểm tra cách tính. Chưa có hợp đồng API của đội hay kết quả đo chất lượng dịch vụ thật.

## Mốc 4 · Độ nhạy của kết quả duyệt có hỗ trợ

Ngưỡng 90%, 95% và 25% trong bảng duyệt có hỗ trợ áp dụng cho quyết định cuối của con người dùng so văn bản hoặc luật. Kết quả tự động có bảng riêng. Không quy thời gian người duyệt cho bot. Thử bỏ từng ca chỉ cho thấy mức phụ thuộc vào mẫu hiện tại, không ước lượng độ tin cậy trên dữ liệu mới.

## Giới hạn chờ cho cả phản hồi

Hai đường thử dùng chung ngân sách 8 giây cho một yêu cầu, kể cả chờ phản hồi, đọc luồng và hủy nội dung không hợp lệ. Khi quá hạn, adapter trả `unavailable`, yêu cầu hủy và bỏ kết quả muộn. Máy chủ kiểm tra thời gian đã trôi qua trước khi nhận kết quả, kể cả khi vòng lặp sự kiện xử lý bộ hẹn giờ muộn. Luồng bị treo không được cấp thêm 8 giây sau khi nhận phần đầu.

Việc dừng chờ tại Curnul không xác nhận nhà cung cấp đã ngừng xử lý hoặc miễn tính phí. Không tự gửi lại POST khi chưa rõ kết quả. Để người phụ trách tiếp tục kiểm tra thủ công. Giữ trạng thái thiếu kết quả trong báo cáo. Chưa có căn cứ để tự đặt quy tắc thử lại của VNPT.

## Kiểm tra JSON trước khi chấm

Các quy tắc dưới đây do Curnul đặt cho bộ thử. Chưa có hợp đồng API dành cho đội thi.

- Nếu một đối tượng trong cấu hình có hai khóa cùng tên sau khi giải mã, máy chủ từ chối cấu hình trước khi gửi. Hai đối tượng khác nhau có thể dùng cùng tên trường.
- Nếu phản hồi có khóa trùng, bỏ kết quả. Kiểm tra toàn bộ JSON và kiểm tra thêm câu trả lời nếu nằm trong một chuỗi JSON. Ví dụ, hai trường `decision` trái nhau không thể tạo ra một kết luận hợp lệ bằng cách lấy trường cuối.
- Đối chiếu số gốc của `amount` và `clause` tại vị trí câu trả lời trước khi chấp nhận giá trị nguyên. `4`, `4.0` và `4e0` có cùng giá trị. `50000000.000000001` không đáp ứng yêu cầu đúng 50 triệu đồng. Các số thập phân ở phần thông tin phụ không bị ràng buộc này.
- Phản hồi không hợp lệ sau khi đã giữ lượt được tính một lần thất bại và chuyển người kiểm tra. Không chấm theo trường cuối, lưu nội dung thô hay gửi lại ca đó.

Phiên bản kiểm tra nội bộ là `sop-evaluation-v2`. Khi đã có lượt theo quy tắc v1, máy chủ giữ bản ghi cũ và chặn đánh giá tiếp trong cùng lô. Khi bật chức năng đánh giá, chủ nhóm thấy cảnh báo cấu hình không khớp và không thấy điểm nhà cung cấp hay bảng kê của lô này. Khôi phục cấu hình bot không giải quyết được khác biệt phiên bản bộ đọc. Không hạ phiên bản để tiếp tục. Giữ nguyên bằng chứng và lập lô riêng sau khi được phê duyệt.
