# Bàn giao Curnul trên máy mới

**Bản web demo 24/12/2026** · [GitHub main](https://github.com/dakiemdarktharr/Curnul_NoSleepClub) · [CI](https://github.com/dakiemdarktharr/Curnul_NoSleepClub/actions) · [Web](https://curnul.vercel.app)

## Khởi động một phiên Codex

1. Clone theo [README](../README.md). Kiểm tra nhánh và SHA, chạy npm ci, kiểm thử trước khi chỉnh sửa. Không dùng khóa hoặc đường dẫn tuyệt đối từ máy của thành viên khác. Repo có đủ nguồn cho bản demo.
2. Đọc [quyết định](DECISIONS.md), [kiến trúc](ARCHITECTURE.md), [QA](QA.md), [lộ trình](ROADMAP.md) và [workflow](AGENT_WORKFLOW.md). Cấu hình trong .codex áp dụng cho dự án tin cậy nếu phiên bản Codex hỗ trợ. Vai trò curnul_builder, curnul_monitor và curnul_auditor cùng dùng gpt-6.3-astra mức medium. Không yêu cầu phiên nền để chạy web.
3. Lệnh giao việc mẫu cho Codex — “Đọc AGENTS.md và docs/HANDOFF.md. Đóng vai orchestrator, lấy mốc đầu chưa đạt trong ROADMAP. Chia build, giám sát và audit độc lập. Chỉ dùng dữ liệu giả, sửa lỗi đến khi đạt kiểm tra. Báo SHA và giới hạn. Không xuất bản nếu chưa được giao quyền.”
4. Khi phiên kết thúc ghi mã gốc, mục tiêu, file, cách tái hiện, kiểm thử đã chạy, phần còn thiếu và lệnh tiếp theo trong PR. Tránh ghi dữ liệu cá nhân, token và chi tiết tài khoản. Các bản proposal và nghiên cứu trong docs là bản dùng chung.

## Trạng thái và ưu tiên

- Hai chế độ độc lập. Đọc [hướng dẫn máy chủ](BACKEND.md) và [VNPT](VNPT.md). Chạy Node 24, npm ci và npm run dev. Vào /#workspace để thử phiên máy chủ và vai trò. Vite ở địa chỉ gốc mở demo cục bộ. Dữ liệu tổng quan là mẫu cố định năm 2026. Những thao tác được lưu trong trình duyệt và các kịch bản lab độc lập không tạo hồ sơ thật. Không dùng để đánh giá nhân viên.
- Đường kiểm thử ngắn: chuyển ngôn ngữ → thêm đóng góp giả → chọn người duyệt mô phỏng → xác nhận → tải lại → kiểm tra lịch. Chạy các bài A–F theo [ma trận](COMPETITION.md) và ghi riêng kết quả thiếu bằng chứng.
- Bước kế tiếp là khóa bộ ca ẩn với hai kiểm soát viên, xác nhận API VNPT khả dụng, thử phân tích điều khoản có trích dẫn so với luật, kiểm toán quyền máy chủ và khả năng khôi phục trước pilot. K01–08 đã duyệt. Chưa cấp phép dữ liệu thật. Chưa được dùng bất kỳ đo lường giả lập nào làm kết quả đối chứng.
- Bản production Vercel là nơi phát hành bản trình diễn. Build bằng npm run build, đầu ra dist. Không nhúng bí mật vào biến môi trường VITE_. Xác minh SHA deployment, URL công khai, trang tải đủ và hành vi chính bằng phiên trình duyệt mới. Nếu bản lỗi, dừng phát hành tiếp, phục hồi bản ổn định đã xác minh theo quyền của chủ dự án rồi sửa bằng commit mới.

## Phân công và giới hạn

Orchestrator nhận yêu cầu, định nghĩa tiêu chí, mở tối đa ba luồng độc lập, tổng hợp và chịu trách nhiệm cho bản phát hành. Monitor đối chiếu đường dẫn, hợp đồng dữ liệu, trạng thái kiểm thử và cảnh báo khi lệch. Auditor kiểm lại trên bản mã cuối, không tự chứng nhận phần mình đã viết. Những việc cần quyền bên ngoài, chi phí hoặc dữ liệu thật luôn được ghi rõ. Không suy ra quyền sản xuất từ việc repo public.

## Phân công duyệt

Xem [phạm vi](BACKEND.md). Các phiếu cũ mặc định chưa giao. Chủ nhóm cần chọn người trước khi đặt lịch. Giữ đồng bộ điều kiện đọc và ghi trong server/work.ts, server/scope.ts, server/activity.ts và server/reservations.ts. Chạy cả e2e/scope.spec.ts và e2e/api.spec.ts. Bộ đánh giá SOP công khai vẫn tách riêng khỏi phiếu nội bộ.

## Phục hồi sau sự cố

Đọc [quy trình vận hành](BACKEND.md#phục-hồi-nhóm-từ-bản-sao-mã-hóa). Chạy `npx vitest run tests/dr.test.ts tests/drBlob.test.ts` trên Node 24. Nếu thêm bảng, cột hoặc quyền, cập nhật danh sách lược đồ và quy tắc vô hiệu hóa trong server/restore.ts. Chưa chạy phục hồi trên kho Blob thật.

## Kiểm thử tải trước khi tăng số nhóm

Chạy `npm run load:local` riêng sau các kiểm thử chức năng trên Node 24. Tiến trình tạo và dọn thư mục SQLite tạm, không cần khóa và không gửi dữ liệu đến Vercel. Đọc phạm vi trong [QA](QA.md). Không suy ra số người dùng triển khai từ tốc độ cục bộ. Khi sửa lớp lưu trữ, kiểm tra lại cả bản sao phục hồi và các yêu cầu bị thu hồi quyền giữa chừng.

## Khi nâng cấp nhóm có dữ liệu cũ

Đọc [phân quyền dự án](BACKEND.md#dự-án-riêng-trong-một-nhóm). Kiểm tra bản sao trước khi đổi lược đồ. Khi tạo dự án đầu tiên, server/projectPolicy.ts đổi khóa duy nhất để cùng tác giả dùng một mã nguồn và vai trò ở các dự án khác nhau. Phải giữ khóa ngoại, lịch sử, mã yêu cầu và lịch đã đặt trong giao dịch. Nếu thêm bảng trỏ đến work_items, cập nhật bước chuyển đổi cùng server/restore.ts. Chạy tests/projectFlow.test.ts, tests/projects.test.ts, tests/dr.test.ts và e2e/projects.spec.ts trước khi bàn giao.

## Vai trò toàn nhóm và dự án

Đọc [quy tắc chuyển vai trò](BACKEND.md#vai-trò-riêng-cho-từng-dự-án). Giữ vai trò tài khoản khi xác thực phiên. Dùng server/projectPolicy.ts và server/projects.ts để kiểm tra riêng quyền tác giả, quyền duyệt và quyền xem chứng nhận. Không sử dụng vai trò dự án để mở quản trị nhóm hay SOP. Tệp nhóm cũ có thể chưa có cột role trong project_members. Kiểm thử cả lược đồ cũ và mới, bao gồm bộ chọn bản xuất và lịch duyệt.

## Phân công một lô phiếu duyệt

Chủ nhóm mở mục Lên lịch duyệt, chọn một ca 30 phút, các phiếu đang chờ chưa có người duyệt và những người xác nhận rảnh. Chọn Xem trước phân công. Nếu thiếu người, thêm người hoặc bớt phiếu. Chỉ sau khi xác nhận, người được giao mới thấy nội dung và giờ hẹn. Khi đổi ca sau khi lưu, gỡ lịch và quyền cũ ở từng phiếu theo nhu cầu. Thử bằng hai phiên riêng với dữ liệu giả.

## Phiên đăng nhập và lời mời

Đăng nhập bằng tên giả, lưu mã nhóm rồi mở Tài khoản. Mở thêm cửa sổ riêng tư và đăng nhập lại. Quay về phiên đầu, tải lại và thu hồi phiên thứ hai. Khi trở lại cửa sổ riêng tư, kiểm tra trạng thái đăng xuất. Đổi mật khẩu yêu cầu đăng nhập lại trên mọi thiết bị. Nếu có lời mời không còn kiểm soát, chủ nhóm có thể hủy toàn bộ lời mời chưa dùng. Rà riêng danh sách thành viên đã tham gia. Tài khoản cục bộ có thể bật TOTP. Chưa hỗ trợ khôi phục qua email hoặc xác minh nhân viên.

## Đăng nhập tổ chức cho nhóm thử

- Mặc định dùng đăng nhập cục bộ. Chạy `npx vitest run tests/federation.test.ts` để kiểm tra ánh xạ và thu hồi bằng dữ liệu giả. Để thử luồng trình duyệt, chạy `npm run build` rồi `npx playwright test e2e/organization.spec.ts`. Bài thử dựng nhà cung cấp giả trên máy. Chưa nghiệm thu với nhà cung cấp thật.
- Khi có môi trường thử riêng, làm theo [cấu hình OIDC](BACKEND.md#đăng-nhập-tổ-chức-bằng-oidc). Giữ `CURNUL_OIDC_CONFIG` ngoài repo. Mở `/#workspace`, chọn **Đăng nhập qua tổ chức** và kiểm tra đúng nhóm, vai trò, phiên. Thử lại với tài khoản ngoài danh sách. Tránh lưu URL callback, cookie hoặc token trong báo cáo lỗi.
- Giữ một phiên chủ nhóm cục bộ để kiểm tra **Thành viên**. Đổi vai trò phải kết thúc phiên cũ. Chỉ thử **Xóa** với tài khoản dùng một lần vì liên kết bị khóa vĩnh viễn. Tạm bỏ người dùng khỏi cấu hình rồi thêm lại có thể khiến phiên chưa hết hạn tiếp tục dùng được.

## Mã khôi phục tài khoản

Trong Tài khoản, nhập mật khẩu hiện tại để tạo mã trước khi mất quyền truy cập. Cất mã ở nơi riêng, tách khỏi mật khẩu và mã nhóm. Curnul chỉ hiển thị mã một lần. Lưu riêng tên hiển thị và mã nhóm. Khi cần, mở Khôi phục tài khoản, nhập ba thông tin này và đặt mật khẩu mới. Đăng nhập lại, tạo mã dự phòng mới và kiểm tra danh sách phiên. Chủ nhóm cần rà thêm lời mời chưa dùng và danh sách người tham gia nếu nghi tài khoản bị người khác sử dụng.

Mã hết hạn sau 30 ngày. Mã cũ mất hiệu lực khi tạo mã khác, chủ động thu hồi, đổi hoặc đặt lại mật khẩu, thay đổi vai trò toàn nhóm hoặc bị gỡ khỏi nhóm. Nếu mất cả mật khẩu và mã, bản thử chưa có kênh xác minh khác. Không gửi mã cho người hỗ trợ.

## Xác thực hai bước bằng ứng dụng

Trong Tài khoản, tạo mã dự phòng trước. Nhập mật khẩu để lấy khóa thiết lập và nhập thủ công vào ứng dụng xác thực bằng chế độ TOTP, SHA-1, 6 chữ số, 30 giây. Dùng mã từ ứng dụng để xác nhận trong 10 phút trên cùng phiên. Chờ mã kế tiếp nếu mã vừa dùng. Bật hoặc tắt xác thực hai bước sẽ kết thúc các phiên khác.

- Mất ứng dụng nhưng còn mật khẩu và mã dự phòng còn hạn, chọn dùng mã khôi phục khi đăng nhập. Cách này tiêu thụ mã, tắt xác thực hai bước và hủy các phiên khác. Sau đó tạo mã dự phòng mới và thiết lập lại ứng dụng.
- Quên mật khẩu nhưng còn ứng dụng và mã dự phòng, chọn khôi phục tài khoản rồi đăng nhập bằng mật khẩu mới và mã từ ứng dụng. Đổi mật khẩu hoặc thay đổi vai trò toàn nhóm cũng làm mất hiệu lực mã dự phòng. Hãy tạo lại khi đăng nhập.
- Mất cả hai yếu tố hoặc mất ứng dụng khi mã dự phòng đã hết hạn có thể khiến tài khoản không truy cập được. Chưa hỗ trợ xác minh thủ công. Chỉ dùng tài khoản giả. Không chia sẻ khóa thiết lập, mã dự phòng hoặc mã xác thực trong chat, tài liệu hay kho mã.

## Hạn mức duyệt theo dự án

Dùng hai phiên độc lập. Chủ nhóm tạo dự án, chọn bắt buộc hạn mức trước khi lưu, thêm người duyệt và cấp hạn mức 500.000 VND cho vai trò kiểm thử đến ngày mai. Tạo một phiếu kiểm thử trong dự án. Chủ nhóm đặt 500.001 VND và kiểm tra chưa thể giao. Đổi còn 500.000 VND, giao phiếu rồi mở ở phiên người duyệt. Thu hồi hạn mức trước khi người duyệt gửi quyết định. Máy chủ phải giữ phiếu ở trạng thái chờ và gỡ phân công.

Chỉ nhập số tiền giả. Việc duyệt xác nhận phần đóng góp trong bản thử. Không dùng Curnul làm nguồn thẩm quyền hoặc phê duyệt giao dịch ngân hàng.

## Đồng bộ hai nguồn mẫu qua GitHub

Đăng nhập chủ nhóm, mở mục nhập mẫu và chọn Mẫu từ GitHub. Lấy bản 1, đối chiếu sáu bản ghi rồi xác nhận ghép DEMO-T-801 với DEMO-S-801. Lấy bản 2 và kiểm tra liên kết vừa tạo đã được gỡ vì phiếu đổi nội dung. Lấy lại bản 2 không tạo thêm kết quả. Lấy bản 1 lần nữa không hạ phiên bản mới hơn.

Để phát hành bộ mẫu khác, rà dữ liệu giả trước, ghim commit riêng trong server/feeds.ts và cập nhật giá trị SHA-256 theo đúng byte từ Git. Cập nhật bài kiểm thử, mô phỏng ở scripts/preview.mjs và mô tả trên giao diện cùng lúc. Không thêm địa chỉ hệ thống thật vào luồng demo.

## Cảnh báo nội dung nhạy cảm

Tạo phiếu bằng dữ liệu giả. Thử nhập demo@example.invalid vào bằng chứng. Trình duyệt báo loại dữ liệu cần bỏ và giữ bản nháp cho người viết tự sửa. Với tệp mẫu, cảnh báo nêu số dòng cần kiểm tra. Sau khi đổi tệp, phải xác nhận lại. Nếu tên trên chứng nhận cũ bị chặn, vẫn có thể ngừng chia sẻ hoặc rút quyền. Chưa có quy trình sửa tên đã được xác minh. Không sử dụng dữ liệu thật để thử bộ lọc.

## Trước khi mời người thử

Bật khóa trong Thành viên, kiểm tra lại trạng thái bằng phiên khác và giữ một bản ghi kiểm tra. Xem [hợp đồng API và giới hạn](BACKEND.md#khóa-chia-sẻ-khi-chạy-thử). Khi cấp quyền hoặc tải tệp phải gửi phiên bản chính sách từ phản hồi đang hiển thị. Nếu phiên bản cũ, đọc lại và yêu cầu quyết định mới. Không tự gửi lại với phiên bản mới. Chạy kiểm thử pilot, phục hồi và kịch bản workspace trước khi phát hành.

## Kiểm tra giao diện và thử tính giờ

Trang gốc dùng lịch 3D, nút 2D và phím mũi tên cho các ngày bị che. Đổi nhóm trên biểu đồ tròn, đổi tuần và tháng ở biểu đồ cột. Các số trong demo đến từ dữ liệu trình duyệt. Vào `/#workspace` để kiểm tra dữ liệu theo quyền máy chủ. Xem [quy trình tính giờ](BACKEND.md#diễn-tập-so-sánh-sop) và [QA](QA.md) trước khi sửa phương pháp, gợi ý, cách tính thời gian hoặc cơ chế chuyển ca.

Khi tập duyệt, chủ nhóm chỉ mở lô sau khi những người thử đã sẵn sàng. Hành động mở là một lần duy nhất. Không chạy song song phiên bản cũ chưa kiểm tra mốc mở trên cùng nhóm. Nếu thiết bị còn bản cũ, tải lại trang trước khi nhận ca. Sau phục hồi, chỉ mở lô mới nếu lô nguồn chưa bị dừng. Đối chiếu sổ sự cố ngoài hệ thống trước khi mở vì bản sao không ghi nhận sự cố xảy ra sau lúc sao lưu. Lô cũ đang chạy giữ thời gian từ lúc nhận và để trống phần chưa đo.

### Xem thống kê từ máy chủ

Đăng nhập, tạo phiếu mẫu và chọn Đóng góp. Chọn một trạng thái, chọn ngày hoặc khoảng ngày và mở phiếu từ bảng. Người xem chứng nhận không có bảng này. Tab cùng phiên trên trình duyệt hỗ trợ BroadcastChannel tự tải lại sau khi nhận tín hiệu thay đổi. Thiết bị khác cần tải lại. Tổng quan ở trang gốc vẫn là demo cục bộ.

### Phát hành nguồn mẫu

Ba bản nguồn đầu được ghim tại [103facf](https://github.com/dakiemdarktharr/Curnul_NoSleepClub/tree/103facfd9d15bd5fe41933e16f166a7f8274790a/samples/feeds). Khi thêm bản mới, commit dữ liệu giả trước, đối chiếu từng tệp và cập nhật mã băm, danh sách phiên bản, giao diện và kiểm thử. Không trỏ tới nhánh thay đổi. Khi phục hồi phải đối chiếu các nguồn đã rút sau lúc sao lưu trước khi cấp lại quyền.

### Diễn tập kháng nghị

Tạo phiếu, dùng tài khoản khác từ chối. Tác giả mở Đóng góp, chọn lý do rồi đề nghị xem lại độc lập. Chủ nhóm phân công người duyệt khác. Kiểm tra bản xác minh mới chưa được cấp quyền xuất. Với nguồn liên kết, thử rút nguồn sau khi kháng nghị. Phiếu phải hết hiệu lực. Không hạ phiên bản máy chủ về bản chưa kiểm tra kháng nghị khi còn yêu cầu mở.

### Xem phiếu cần người thay thế

Dùng tài khoản chủ nhóm mở Kết quả xét duyệt. Mở một phiếu từ hàng đợi để kiểm tra quyền, sau đó đối chiếu lịch và phân công. Nếu chủ nhóm là người đã bác, phải tìm người khác đủ quyền. Tải lại để nhận trạng thái từ thiết bị khác. Chọn lượt sửa phiếu để xem phân bố thời gian từ yêu cầu sửa đến phiên bản kế tiếp.

### Chi phí 90 ngày

Chủ nhóm mở Chi phí 90 ngày, chọn Nạp ví dụ giả lập rồi kiểm tra hai chênh lệch. Dấu dương nghĩa là phương án ghép có chi phí cao hơn Curnul trong giả định đang xem. Đổi chi phí cam kết để thử đảo chiều kết luận. Lưu trước khi rời mục. Khi tab khác thay đổi dữ liệu, đối chiếu từng dòng khác biệt. Nạp bản cũ tạo bản nháp. Chỉ lưu mới ghi phiên bản tiếp theo.

### J08 · Lựa chọn ghi công theo vai trò

Mở Kết quả xét duyệt → Lựa chọn ghi công bằng tài khoản chủ nhóm. Bật khóa pilot, xác nhận rồi rút trên tài khoản tác giả và tải lại báo cáo. Kiểm tra bộ đếm theo vai trò. Người chưa chọn có thể bỏ qua. Lịch sử phiếu có thể nhận diện cá nhân, kể cả khi bảng tổng hợp không chứa tên. Không dùng để xếp hạng, suy ra từ chối hay kết luận về mức tự nguyện.

### Mốc 3 · Đồng bộ bốn trang

Bản 4 dùng [bốn trang JSON](https://github.com/dakiemdarktharr/Curnul_NoSleepClub/tree/26b0f1086378f1c178368a7a20a77842ae2e2ed3/samples/feeds/v4) với mã 801–824 cho mỗi nguồn. Kiểm tra byte LF từ commit, kể cả khi máy Windows tự đổi CRLF. Mở Nhập dữ liệu mẫu → Mẫu từ GitHub → Bản 4. Đối chiếu thời gian nhập thành công và các số theo nguồn sau khi mất phản hồi. Số 46 đang dùng và 2 đã rút mô tả tệp mẫu, trạng thái nhóm có thể khác nếu đã có phiên bản mới hơn.

### Mốc 6 · Ghi đồng thời và dự phòng dung lượng

Mở Thành viên để xem dung lượng. Từ 3 MiB, tạm dừng tăng tải, giữ phiên chủ nhóm và thử sao lưu rồi khôi phục vào nhóm cách ly theo quy trình DR. Công cụ yêu cầu còn ít nhất 576 KiB trống sau phục hồi thử. Kích thước phục hồi thay đổi theo lịch sử. Nếu thất bại, dừng nhận thêm dữ liệu và chuyển người vận hành. Không tự xóa nhật ký hay thay ngưỡng. Khi bật khóa hoặc thu hồi thất bại, kiểm tra lại quyền thực tế trước khi tuyên bố đã chặn.

Để đo xung đột, xem hướng dẫn trong QA. Bài tải mô phỏng không cần thông tin xác thực. Không dùng phép đo này làm SLA.

### J05 · Thẻ tra cứu chia sẻ

Tác giả chọn Tải thẻ 7 ngày sau khi chia sẻ. Cấp thẻ khác sẽ thay thẻ cũ của cùng phiếu. Người có vai trò xem mở Đóng góp trong nhóm gốc rồi chọn tệp. Sau khi xác minh chữ ký tại thiết bị, bấm Tra cứu ngay để gửi mã cùng phiên. Không gửi tệp hoặc mã qua chat, báo lỗi hay nhật ký. Để dừng tra cứu, ngừng chia sẻ. Tác giả nghỉ việc giữ được bản đã tải. Bản cũ không chứng minh còn làm việc hoặc còn chia sẻ. Nếu máy chủ không trả lời, không kết luận chứng nhận bị bác bỏ.

### K07 và K05 · Xếp lịch duyệt

Chạy bộ kiểm thử reviewSearch, suspendedReviewer, planReviews và hai ca Playwright reviewSearch, scope. Giữ worker cùng nguồn khi đổi cấu hình build. Khi kết quả chưa đầy đủ, xem trạng thái tìm kiếm trước khi kết luận. Phải đối chiếu quyền trên máy chủ ngay cả khi trình duyệt đã ghép đủ.

### K01 · Độ mới của hạn mức duyệt

Chủ nhóm vào Dự án, chọn người và vai trò, kiểm tra chu kỳ đối chiếu trước khi lưu. Sau nâng cấp, hạn mức cũ thiếu mốc kiểm tra bị chặn. Chỉ bấm Đối chiếu lại sau khi xác nhận trực tiếp với nguồn có thẩm quyền. Thao tác gỡ phân công và lịch bị ảnh hưởng, cần phân công lại. Mục xếp lịch ghi giờ chủ nhóm đánh dấu người rảnh trên thiết bị. Mốc này không cập nhật quyền.

### K01, K05 và K06 · Giờ rảnh do nhân viên chọn

Dùng hai phiên độc lập. Thành viên mở Giờ rảnh, chọn ngày và ca, rồi xác nhận. Chủ nhóm tải lại Lên lịch duyệt để thấy ba ca gần nhất có người mở. Khi chọn phiếu, chỉ tính người đủ quyền cho ít nhất một phiếu trong số đó. Vẫn phải xem trước phương án. Chưa khai báo thì hỏi trực tiếp. Sau lần lưu đầu không tự quay lại chế độ thủ công. Bỏ chọn tất cả rồi bấm Chặn lịch mới để tạm dừng. Có thể xác nhận lại giờ rảnh hoặc chuyển sang thủ công.

### K06 · Quay lại xác nhận thủ công

Để ngừng chia sẻ giờ và cho phép đặt sau khi trao đổi, vào Giờ rảnh rồi chọn Chuyển sang xác nhận thủ công. Muốn từ chối mọi lịch mới thì chọn Chặn lịch mới. Cả hai đều giữ lịch đã đặt. Nếu nhân viên đổi chế độ sau khi chủ nhóm xem trước, tải lại và kiểm tra lựa chọn với người duyệt trước khi đặt.

### K05 và K06 · Người duyệt trả lời lịch hẹn

Mở Đóng góp rồi mở Phản hồi lịch duyệt. Chọn một dòng để đi tới phiếu. Chỉ người nhận được trả lời cho chính mình. Nếu từ chối hoặc rút xác nhận, chủ nhóm tải lại rồi chọn giờ khác. Phiếu vẫn được giao cho người đó. Khi thay người cần dùng chức năng đổi phân công. Ca cũ thiếu mã riêng không có nút phản hồi, chủ nhóm có thể hủy và đặt lại.

### Báo cáo so sánh SOP theo hồ sơ

Trong Đánh giá SOP, mở so sánh có tính giờ. Sau khi hoàn tất cả ba lượt trên 30 hồ sơ, xem hai thẻ so với thủ công. Chọn riêng bộ đánh giá hoặc phát triển. Xem [quy ước đo](VNPT.md) trước khi đọc mức giảm. Không suy ra hiệu quả VNPT từ số đo của luật và so văn bản.

### Kiểm tra trước khi cấp kết nối VNPT

Đọc [VNPT](VNPT.md). Hai cờ đều tắt mặc định. Không đặt khóa trên máy khách. Khi chưa có tài liệu và hạn mức đã duyệt, chạy bộ kiểm thử mô phỏng trong [QA](QA.md). Việc nhận gợi ý từ bot tách khỏi ba lượt duyệt tính giờ.

### Đối soát chi phí VNPT

Sau khi đủ 30 lượt, chủ nhóm có thể nhập một bảng kê tổng cho cả lô. [Hướng dẫn](VNPT.md) quy định mẫu số và xử lý dữ liệu thiếu. Chưa có hóa đơn hoặc số đo thật. Đừng lấy thời gian của phản hồi mô phỏng để ước lượng hiệu năng dịch vụ.

### Khi mất kho nguồn

Xem [kiểm tra ngoại tuyến](BACKEND.md) và [diễn tập mất nguồn](QA.md). Lưu biên bản capture ngoài thư mục sao lưu. Đối chiếu kết quả inspect trước khi chọn bản và dùng verify cho từng tệp riêng. Nếu có cảnh báo, xác định thay đổi bị thiếu trước khi chuyển nhóm. Chưa cài lịch sao lưu hoặc truy cập Blob thật.

### Theo dõi một đích sao lưu khác

Xem [lệnh watch](BACKEND.md) và [ca mất nguồn hai đích](QA.md). Chạy bằng tiến trình vận hành được cấp quyền. Không có dịch vụ tự chạy trên máy hay Vercel. Chỉ chọn bản đã xác minh, đối chiếu trước khi chuyển nhóm. Không tự động ghép hai tập phiếu.

## J05 · Chứng nhận sau khi rời nhóm

Khi còn quyền, chọn ký từng mục trong Hồ sơ và lưu tệp. Sau khi rời nhóm, mở /#wallet trước khi ngắt mạng, chọn tệp, lọc theo vai trò và tải riêng một mục. Người nhận kiểm tra cùng trang. Tệp cũ ký chung không hỗ trợ tách. Số liệu đếm dòng trong tệp. Các mục giống nhau không chứng minh nhiều kết quả độc lập. Chữ ký không xác nhận danh tính, quan hệ lao động hay quyền hiện tại.

## C01–C02 · Lịch cá nhân 2D và 3D

Đăng nhập nhóm giả lập, mở Hồ sơ của tôi. Mặc định 2D hiển thị mọi hoạt động trong phạm vi được phép. Chế độ 3D giữ lưới ngày bên dưới để chọn cả những ô bị cột khác che. Chọn một tháng để tới ngày hoạt động cuối tháng đó, hoặc ngày đầu tháng nếu trống. Bộ lọc đã xác minh áp dụng đồng thời cho ba chỉ số, biểu đồ, lịch và chi tiết.

## Mốc 5 · Duyệt mở lại chia sẻ

Trong Thành viên, kiểm tra có người duyệt cấp nhóm hoặc chọn bắt buộc duyệt trước khi khóa. Kiểm tra bằng tài khoản người xem. Chủ nhóm gửi yêu cầu mở lại. Người duyệt tải lại trang, kiểm tra đúng nhóm và hạn UTC+7 rồi chọn Giữ khóa hoặc Duyệt mở khóa. Nếu chủ nhóm hủy, thay người hoặc hết hạn, cần yêu cầu mới. Sau khôi phục, mời người duyệt mới, tải lại, chỉ định và yêu cầu lại. Kiểm tra Nhật ký và cấp lại quyền xuất theo từng phiếu.

## Mốc 5 · Phê duyệt qua tổ chức

Dùng nhóm giả và nhà cung cấp giả lập để thử. Xem cấu hình trong BACKEND.md. Chủ nhóm kiểm tra mục Thành viên, chọn Áp dụng chính sách tổ chức nếu khóa cũ, rồi kiểm tra số người sẵn sàng. Người được chỉ định phải đăng nhập qua tổ chức, được cấp vai trò duyệt cấp nhóm rồi đăng nhập lại. Nếu danh sách đang trống, chỉ định lại và gửi yêu cầu mới. Khi khôi phục, cấu hình lại mã nhóm đích và bí danh mới vì tên tài khoản cũ đã được giữ chỗ. Không đổi sang người duyệt cục bộ. Nếu đổi quản trị viên hay danh tính bên ngoài, hủy yêu cầu trước khi đổi cấu hình.

## K04 · Điều kiện xác minh trên máy chủ

Trong Đóng góp, chủ nhóm chọn Điều kiện duyệt của A, thêm B. Thêm A vào điều kiện của B. Mở Xem vòng phụ thuộc và chọn tên phiếu để chuyển đến nơi cần sửa. Gỡ điều kiện sai trên B, xác minh B rồi xác minh A bằng tài khoản đủ quyền. Việc thay điều kiện làm hủy lịch cũ nên cần xếp lại. Nếu phát hiện mất phiếu đích, đối chiếu kho nguồn trước khi chọn Gỡ liên kết hỏng. Kiểm tra nhật ký và tạo lại bản sao.

Thử yêu cầu sửa B sau khi A và B đã được xác minh. Chọn Cần duyệt lại để đến A. Sau khi tác giả sửa và người duyệt xác minh B, A vẫn cần quyết định mới. Muốn chia sẻ A, cần cấp lại quyền và lấy xác nhận mới.

## K04–K05 · Điều kiện đặt ca

Trong Lên lịch duyệt, mở Kiểm tra điều kiện và chọn phiếu để xem nguyên nhân. Danh sách chọn loại các phiếu đang chờ điều kiện. Nếu một ca tự trả, xem người đã phân công ở mục Đóng góp và đặt ca mới sau khi đủ điều kiện. Xác nhận lại với người duyệt khi họ chưa chia sẻ giờ rảnh.

## K05 · Thông báo hủy ca riêng tư

Thử bằng hai phiên độc lập. Chủ nhóm đặt và hủy ca. Người duyệt tải lại mục Đóng góp hoặc Giờ rảnh. Kiểm tra giờ trong Ca đã hủy, đặt lại cùng giờ rồi mở ca mới từ thông báo. Đánh dấu đã đọc và tải lại. Thông báo cũ phải biến mất và lịch mới vẫn còn.

## J05 · Thu hồi quyền khi rời nhóm

Trước khi thu hồi quyền, nếu chính sách cho phép, nhân viên có thể tải chứng nhận đã cấp từ Hồ sơ của tôi. Trong Thành viên, kiểm tra đúng tài khoản và phạm vi ảnh hưởng, sau đó chọn Người xem hoặc Xóa. Phiếu đã xác minh vẫn có lịch sử. Bản tải xuống từ trước không thể thu hồi từ thiết bị. Sau khi cấp lại quyền, cần xác nhận mới của tác giả và cấp quyền xuất mới. Kiểm tra lại lịch và quyền dự án.

## Mốc 2 · Kiểm tra trước khi đổi quyền hoặc xóa thành viên

Trước khi triển khai, cập nhật các ứng dụng gọi setRole và remove theo [hợp đồng API](BACKEND.md). Bản cũ không gửi đủ expectedRole và expectedAccess sẽ nhận HTTP 409. Khi hai tab quản trị thay đổi cùng thành viên, kiểm tra lại trạng thái thực tế trước khi xác nhận. Không dùng thao tác tải lại để tự động phát lại yêu cầu.

## Đối chiếu kết quả theo hồ sơ

Mở Thành viên trong demo để chọn nghiệp vụ, vai trò hoặc lọc một người. Bảng dùng cùng dữ liệu đã xác minh với biểu đồ. Trong Đánh giá SOP, chủ tổ chức mở phần so sánh có tính giờ sau 90 quyết định để xem ma trận tự động. Hàng là luật, cột là phương pháp đã chọn. Hai tập phát triển và đánh giá hiển thị riêng.

## Mốc 3 · Đối chiếu từng mã nguồn

Trong Nhập dữ liệu mẫu, lấy bản 3 rồi bản 2. Mở Phiên bản lúc nhập, chọn Đã rút khi lưu. DEMO-T-801 và DEMO-S-802 nhận v2 nhưng giữ v3 đã rút. Tìm theo một phần mã hoặc lọc riêng SOP. Kết quả phản ánh lúc lấy mẫu. Những lần nhập tệp sau đó có thể làm trạng thái hiện tại thay đổi.

## Mốc 4 · Độ nhạy của kết quả duyệt có hỗ trợ

Đánh giá SOP → So sánh có tính giờ → Bộ đánh giá. Sau khi hoàn tất, chủ nhóm chọn Văn bản hoặc Luật rồi mở Thử bỏ từng hồ sơ. Ví dụ giả định, 19/20 trích dẫn đúng vừa đủ 95%. Bỏ một ca đúng thì còn 18/19, dưới ngưỡng. Vì vậy 19 trong 20 lượt đổi trạng thái. Cột thiếu dữ liệu có thể trùng với cột đổi trạng thái. Không cộng hai cột.

## Mốc 2 · Gỡ quyền người duyệt

Mở Thành viên bằng tài khoản chủ nhóm. Khi có việc đang xử lý, xem tổng của toàn nhóm. Nếu hệ thống báo tình trạng đã đổi, đọc lại số liệu rồi xác nhận lại đúng người. Gỡ người trong danh sách mở khóa sẽ hủy yêu cầu đang chờ. Khi hết người đủ quyền, chỉ định người thay thế rồi gửi yêu cầu mới. Thăng lại người đã bị loại không khôi phục quyền mở khóa trong cùng đợt.

## Mốc 2 · Khôi phục trên nhiều thiết bị

Khi thấy cảnh báo cài đặt khôi phục thay đổi, kiểm tra trạng thái mới trong Tài khoản. Nếu chính bạn vừa bắt đầu thiết lập xác thực hai bước ở thiết bị khác, hoàn tất trước khi thay mã. Nếu không nhận ra thay đổi, kiểm tra và đăng xuất các phiên lạ. Không ghi mã khôi phục, mã xác thực hoặc khóa thiết lập vào nhật ký.

## T4 · Mô phỏng ngưỡng duyệt SOP

Đăng nhập chủ nhóm, tạo dự án có hạn mức và phiếu giả lập trong dự án. Lưu số tiền 50 triệu VND ở Đóng góp. Mở Dự án → Mô phỏng SOP. Đổi ≥ thành > tại cùng ngưỡng để thấy 2 → 1. Bấm thẻ để lọc, bấm lại để xem tất cả. Thẻ thiếu người theo ngưỡng sau có thể trùng với các nhóm khác. Làm mới trước khi đối chiếu quyền.

## T4 · Ca duyệt theo từng phương án SOP

Chọn Lịch duyệt trong Mô phỏng SOP. Cho hai người đủ hạn mức khai báo hai ca khác nhau và một ca chung. Phiếu đúng 50 triệu có thể bắt đầu sớm hơn khi đổi từ ≥ sang >. Bấm chú giải để lọc theo phương án sau. Khi số liệu hết hiệu lực, chọn Tải lại.

## T4 · Lịch toàn nhóm

Chọn Dự án → Lịch toàn nhóm → Mô phỏng lịch nhóm. Tạo hai dự án có hạn mức dùng chung hai người duyệt với lịch rảnh lệch nhau. Thử phiếu 50 triệu và 65 triệu ở hai dự án. So sánh ≥ và > tại 50 triệu. Bấm Thay đổi để lọc phiếu đổi người, giờ hoặc khả năng xếp. Tải lại lịch sau khi có thay đổi ở thiết bị khác. Phần Mô phỏng SOP trong từng dự án vẫn hữu ích để xem ca sớm nhất nếu chỉ xét một phiếu.

## T4 · Giữ lịch nhóm và duyệt hai người

Trong Dự án → Lịch toàn nhóm, mô phỏng rồi chọn Giữ lịch ở phương án muốn áp dụng. Tắt lọc Thay đổi để xem đầy đủ trước khi xác nhận. Chỉ các phiếu xếp được mới nhận lịch. Đăng nhập tài khoản thứ hai trong cửa sổ riêng, mở bằng chứng trong Đóng góp và xác nhận. Người duyệt chính tải lại rồi xác nhận vai trò. Có thể duyệt trước giờ hẹn. Sau khi hủy ca, dùng Lịch toàn nhóm để đặt lại cho phiếu bắt buộc hai người.

## T4 · Đổi ca khi người thứ hai từ chối

Dùng tài khoản người duyệt thứ hai mở Đóng góp và chọn Từ chối giờ hẹn. Chủ nhóm tải lại, xem thẻ Cần xếp lại rồi chọn Mở lịch toàn nhóm. Kiểm tra phiếu và giờ đã từ chối, mô phỏng lại và xác nhận phương án mới. Không cần sửa bằng chứng. Nếu không còn ca phù hợp, kiểm tra lịch khai báo và hạn mức của người thay thế.

## Biểu đồ tháng và thời gian xử lý

Trong bản demo, mở Team để xem 12 cột của từng thành viên trên cùng thang đo. Cam đánh dấu tháng có nhiều đóng góp đã duyệt nhất của người đó. Dữ liệu này tách khỏi tổ chức đăng nhập. Khi điều tra độ trễ, dùng Server-Timing của chủ nhóm theo [hướng dẫn](BACKEND.md).

## Đối soát trên hai tiến trình Node

Dùng Node 24.22.3 và chạy `npm run load:processes` sau khi sửa cơ chế đọc, ghi, bộ nhớ đệm hoặc thử lại. Không cần tài khoản nhà cung cấp. Xem [cấu hình 200 phiên và cách đọc kết quả](QA.md#đối-soát-trên-hai-tiến-trình-node). CI chạy trường hợp nhỏ. Lưu kết quả đầy đủ cho cả hai cấu hình, giữ cả số lượt ghi bị từ chối.

## Khi gỡ thành viên

Đối chiếu [các ca thu hồi](../tests/retirement.test.ts) khi sửa phiên, phân quyền, hạn mức hoặc phục hồi. Giữ tên và mã tác giả, cấm đăng ký lại tên cũ, không tái gán liên kết OIDC. Dữ liệu đăng nhập cũ được dọn khi chủ nhóm mời, đổi vai trò hoặc gỡ người thành công. Bản sao lưu đã xuất trước thay đổi cần quản lý riêng.

## Đối chiếu hộp thư sau khi nhập

Trong Nhập dữ liệu mẫu, lấy bản 4 và mở Phiên bản lúc nhập. Chọn So với hộp thư để kiểm tra 48 mã. Rút DEMO-T-803 ở v4 bằng JSON mẫu. Hộp thư phải hiện đúng một mã mới rút. Biên nhận vẫn giữ v1. Tab thứ hai cùng phiên nhận tín hiệu để tải lại. Không có đồng bộ thời gian thực giữa các máy.

## Đối chiếu hai bản sao

Trước khi dùng lại một bản dự phòng, xem [cách so sánh](BACKEND.md#đối-chiếu-hai-bản-sao). Đối chiếu nội dung và nhật ký gỡ quyền kể cả khi tổng số tài khoản và phiếu bằng nhau. Khi chỉ còn một tệp, verify chỉ kiểm tra khả năng phục hồi. Vẫn cần sổ nguồn hoặc bằng chứng độc lập để biết giao dịch bị thiếu.

## Bảng hoạt động và đối chiếu lịch sử

Bảng Hoạt động và Duyệt dùng ActivityPulse. Thẻ nghiệp vụ tổng hợp theo 12 tháng trên cùng thang đo trước khi lọc nghiệp vụ, sau khi lọc thành viên, ngày, trạng thái và từ khóa. Bấm lại để bỏ chọn. Lịch đếm nguồn duy nhất mỗi ngày. Không dùng số ngày này để xếp hạng nhân viên. Xem BACKEND cho lệnh witness chỉ dùng cục bộ.

## K06 · Rà phiếu đang hiển thị

Mở danh sách phiếu trong Workspace, chọn “Rà dữ liệu nhạy cảm trên phiếu hiển thị”. Mỗi phiếu được đếm một lần dù nhiều trường khớp. Chọn số thứ tự để đặt tiêu điểm vào phiếu tương ứng. Tải lại sau khi nội dung hay quyền thay đổi. Số thứ tự thay đổi theo danh sách. Khi bảo trì, giữ khóa React của báo cáo khác khóa của RecordInsights để tránh giữ kết quả cũ khi tải lại.

## K06 · Đo báo nhầm và bỏ sót

Chạy `npm run evaluate:privacy` trên Node 24. Lệnh chỉ đọc ba bộ giả đã khóa, kiểm tra SHA-256 sau chuẩn hóa xuống dòng, từ chối câu trùng và chỉ in số liệu tổng hợp. Xem [phép đo](QA.md#k06--đo-báo-nhầm-và-bỏ-sót). Giữ nguyên bộ cũ và bản lưu bench/privacy-first-validation.ts khi nâng cấp. Bản lưu chỉ dùng tái hiện lần đo đầu tiên, ứng dụng dùng shared/privacy.ts.

## K06 · Rà phiên bản lưu trên máy chủ

Trong Workspace có phiếu, mở “Rà dữ liệu nhạy cảm trên phiếu hiển thị”. Chủ nhóm chọn “Rà phiên bản lưu trên máy chủ”. Nếu có cảnh báo thiếu bản, không diễn giải số 0 là đã rà đủ. Báo cáo là ảnh chụp tại lần yêu cầu. Sau khi tải lại, bấm rà lại khi cần. Kết quả mặc định gộp theo nhóm. Mở danh sách riêng để theo dõi từng phiên bản. Không thêm văn bản phiên bản cũ vào phản hồi.

## K06 · Theo dõi cảnh báo từng phiên bản

Sau khi rà trên máy chủ, chọn “Xử lý phiên bản có cảnh báo”. Số bên cạnh “Phiếu” là vị trí hiện tại, v là phiên bản lưu. Nút này mở phiếu hiện hành. Chọn trạng thái rồi lưu. “Cần chuyển xử lý” chỉ đánh dấu công việc. “Báo nhầm” không bỏ chặn. Khi hiển thị thiếu bản, hãy đối chiếu kho. Nếu nội dung hoặc nhóm cảnh báo đã thay đổi so với quyết định đã lưu, trạng thái cũ không được áp dụng. Chủ nhóm cần kiểm tra nguyên nhân trước khi xử lý tiếp.

## Tổng quan nhóm · Đọc số liệu

Trong bản demo, mở Số đóng góp → Luồng. Mỗi đóng góp được tính một lần theo cặp nghiệp vụ và vai trò. Chọn một đầu để xem phân bổ ở đầu kia. Các biểu đồ tổng hợp loại trừ phiếu đã từ chối. Bộ lọc thành viên trong lịch chỉ áp dụng cho lịch. Bảng gần đây lấy năm hoạt động mới nhất trước khi sắp xếp. Trong Workspace, tỷ lệ xác minh chỉ tính trên các phiếu người dùng có quyền xem. Khi chưa có phiếu, vòng xác minh hiển thị dấu gạch ngang.

## K06 · Giao tác giả kiểm tra cảnh báo

Chủ nhóm chọn “Giao tác giả” rồi lưu. Lựa chọn này chỉ hiện nếu tác giả gốc còn quyền đóng góp, khác chủ nhóm và bản lưu hợp lệ. “Cần chuyển xử lý” chỉ đánh dấu. Tác giả tải lại mục Đóng góp, mở phiếu hiện tại, kiểm tra loại cảnh báo rồi đánh dấu xác nhận. Chủ nhóm rà danh sách lần nữa để đóng hoặc mở lại yêu cầu. Khi mất kết nối, kiểm tra trạng thái trước khi thử lại.

Xác nhận chỉ cho biết tác giả đã kiểm tra cảnh báo. Không dùng làm bằng chứng dữ liệu cũ đã bị xóa hoặc phiếu được phép chia sẻ. Không gửi email.

## K06 · Hạn kiểm tra cảnh báo

Mở danh sách phiên bản bị cảnh báo, chọn “Giao tác giả” rồi chọn không đặt hạn hoặc 24, 48, 72 giờ. Hạn tính theo giờ liên tục, kể cả cuối tuần. Cả hai bên thấy giờ Việt Nam (UTC+7). Phiên bản có hạn sớm nhất đứng đầu. Chọn “Quá hạn” để lọc, “Tất cả” để quay lại. Hết hạn vẫn kiểm tra được. Để đổi hạn, chủ nhóm mở lại rồi giao lần nữa.

## Một tài khoản demo, nhiều không gian

Trang chủ và #demo mở hồ sơ Gia Bình. Lịch mặc định gộp đóng góp của Bình từ năm không gian, loại phiếu bị từ chối. Tên, chức vụ và thành viên đều là dữ liệu mẫu. Chọn ngày hoặc lọc theo không gian để xem từng hoạt động. Nhấn thẻ để vào Folio, Atlas, Pixel Studio, NoSleep Club hoặc Northstar Bank. Ở công ty, mở Hàng đợi duyệt, chọn phiếu của Minh An, giao Lan Chi rồi tải lại để kiểm tra. Muốn tự duyệt phiếu của An, thu hồi phân công trước. Với phiếu của chính Bình, chỉ thử được quyết định của một người khác qua mô phỏng. Mở #workspace để thử phân quyền máy chủ bằng các tài khoản riêng.

## Đăng nhập một tài khoản vào nhiều nhóm

Mở #workspace và chọn đăng nhập tổ chức. Nếu có nhiều nhóm, nhập mã do người vận hành cung cấp. Nếu cùng danh tính OIDC được cấp quyền ở nhiều nhóm, có thể chuyển nhóm ngay trong phiên. Mỗi nhóm quản lý vai trò, phiên và quyền mở khóa riêng. Muốn chấm dứt toàn bộ quyền của một người, cần xóa tài khoản trong từng nhóm liên quan. Chủ nhóm vẫn dùng tài khoản cục bộ.

## Chuyển nhóm trong phiên OIDC

Trong #workspace chọn Chuyển nhóm cạnh mã không gian. Lưu các thay đổi ở mọi thẻ trước khi xác nhận. Dùng mã nhóm đích đã được cấp. Nếu hủy, bản nháp vẫn còn. Nếu xác nhận, kiểm tra tên nhóm và vai trò ở đầu trang trước khi tiếp tục. Khi gặp lỗi, kiểm tra lại nhóm hiện tại và đăng nhập lại nếu cần.

Nếu người dùng bị đăng xuất trong lúc chuyển nhóm, hãy kiểm tra trạng thái hiện tại trước khi thao tác tiếp. Máy chủ đã xử lý xung đột phiên bản ở từng kho. Không tự động gửi lại lệnh khi mất phản hồi. Xem tests/switchStorage.test.ts để tái hiện lỗi trước và sau khi ghi bằng Blob giả lập.

## Khi thành viên mất thiết bị

Vào **Thành viên**, tìm đúng tên và chọn **Buộc đăng xuất**. Kiểm tra tên trước khi xác nhận. Nếu có phiên mới trong lúc chờ, ứng dụng yêu cầu xem lại danh sách. Nếu mất phản hồi, kiểm tra **Nhật ký** trước khi quyết định thao tác tiếp. Người này vẫn có thể đăng nhập lại. Khi nhân viên nghỉ việc, cần gỡ quyền trong từng nhóm liên quan và phối hợp với quản trị viên định danh của tổ chức.

## Kịch bản trình diễn ba phút · Dreamer 01 BFSI

Chạy bản đã kiểm thử trên Node 24. Dùng cửa sổ sạch với giao diện English để khớp tên nút bên dưới. Chuẩn bị hai hồ sơ trình duyệt riêng cho #workspace. Một chủ nhóm và một thành viên dùng tên giả, mật khẩu dùng một lần. Thành viên mở Add contribution, tự viết một phiếu về việc kiểm tra ngưỡng đối soát, điền nguồn và bằng chứng rồi chọn Submit for review. Chỉ để một phiếu đang chờ. Giấu mật khẩu, mã mời và mã khôi phục khi chuyển màn hình.

| Thời gian | Thao tác | Lời dẫn |
| --- | --- | --- |
| 0:00–0:20 | Mở trang chủ rồi chọn thẻ quản lý Northstar Bank. | “Gia Bình có 224 đóng góp trong hồ sơ mẫu. Khi Bình quản lý Northstar Bank, 895 là số của cả nhóm. Lịch hoạt động giúp tìm việc để xem lại. Muốn biết ai xác nhận, phải mở bằng chứng.” |
| 0:20–0:55 | Mở Change analysis. Chỉ vào hàng 50.000.000 rồi chọn Scenario → Unclear scan. | “Khi quy trình đổi từ ‘từ 50 triệu’ sang ‘trên 50 triệu’, chỉ giao dịch đúng ngưỡng đổi yêu cầu duyệt. Nếu không đọc rõ nguồn, hệ thống phải dừng để người phụ trách kiểm tra.” |
| 0:55–1:20 | Mở Contribution map → Replay events. | “Hai hệ thống gửi lại cùng một lô. Mười sáu lượt nhận chỉ chứa tám sự kiện riêng, thuộc một kết quả. Bốn vai trò vẫn được ghi nhận.” |
| 1:20–1:50 | Mở Coverage simulator. Bật Add Hà as backup rồi tắt. Nhập 49999999 và chọn Check and approve at the same time. | “Hà có thể thay người duyệt. Nhưng nếu hai bước cùng giờ chỉ có một người đủ điều kiện thì vẫn thiếu một suất. Trưởng ca quyết định đổi lịch hay bổ sung người.” |
| 1:50–2:35 | Chuyển sang #workspace. Chủ nhóm chọn Contributions → Refresh → Verify role → Allow export. Thành viên tải lại, chọn Confirm credit, mở My profile và bật Verified only. | “Ba màn vừa rồi là mô phỏng cục bộ. Phiếu này do thành viên nhập riêng và máy chủ lưu lại. Xác minh vai trò, cho phép mang bằng chứng đi và đồng ý nhận ghi công là ba quyết định riêng.” |
| 2:35–3:00 | Chủ nhóm chọn Members → Force sign-out và xác nhận đúng tên. Tải lại cửa sổ thành viên. | “Khi mất thiết bị, có thể đóng các phiên trong nhóm mà vẫn giữ quyền làm việc. Nếu nhân viên nghỉ việc, tổ chức cần gỡ quyền từng nhóm. Đội chưa thử với ngân hàng hoặc gọi VNPT thật.” |

Nếu máy chủ không phản hồi, dừng thao tác ghi, kiểm tra nhật ký và chuyển sang trình bày giới hạn. Không diễn giải bản quét mô phỏng là OCR thật. Khi giám khảo hỏi về khác biệt, mở [ma trận](COMPETITION.md) và nêu rõ chưa có đối chứng trực tiếp với VERYFY.

## Khi chỉ còn bản sao và sổ đối chiếu

Dừng ghi và dùng [quy trình phục hồi có đối chiếu](BACKEND.md#phục-hồi-có-đối-chiếu-sổ). Chỉ mở nhóm đích khi `restore-checked local` trả mã 0, `relation: match` và mã nhóm mới. Nếu nhận mã 2, kiểm tra cả lịch sử truy cập. Số phiếu vẫn có thể khớp dù bản sao thiếu lần gỡ nhân viên. Không dùng lệnh này với Vercel.

## T10 · Từ phiếu đang chờ đến phiếu cần xem

Trong **Đóng góp**, chủ nhóm tìm mục **Chuỗi điều kiện đang chờ** ở phiếu phụ thuộc nhiều bước. Chọn **Xem phiếu cần duyệt** để chuyển đến phiếu cuối. Với chuỗi dài, mở **Điều kiện duyệt** để xem đủ các bước. Sau khi xử lý một phiếu, quay lại kiểm tra các điều kiện còn lại. Nếu thấy vòng phụ thuộc, kiểm tra lại liên kết với người phụ trách trước khi gỡ.

## Khi tác vụ theo dõi kết thúc lỗi dù đã in kết quả thành công

Mỗi dòng `verified: true` ghi nhận một lần chụp đã qua kiểm tra tại thời điểm công bố. Chờ mã thoát của cả tác vụ. Nếu mã khác 0, giữ lại các thế hệ, kiểm tra đường dẫn, đồng hồ, dung lượng và chạy `inspect`. Đối chiếu nguồn và sổ trước khi chọn bản phục hồi. Khi chủ động ngắt theo dõi, kiểm tra riêng giao dịch cuối vì có thể còn thay đổi chưa sao lưu.

## Nghỉ việc khi một danh tính có mặt ở nhiều nhóm

1. Quản trị viên định danh xác định phạm vi theo nhà cung cấp, ứng dụng và mã định danh đã cấp. Đối chiếu danh sách nhóm trước khi thay đổi cấu hình. Tên hiển thị có thể khác nhau giữa các nhóm. Không gửi mã định danh hay cookie vào nhật ký bàn giao chung.
2. Ngừng cấp phiên ở nhà cung cấp theo quy trình của đơn vị. Phiên đã cấp trong Curnul có thời hạn riêng. Nếu chỉ tạm dừng đăng nhập, chủ nhóm chọn **Buộc đăng xuất** để đóng các phiên cũ trước khi cho phép đăng nhập trở lại.
3. Với người đã nghỉ việc, từng chủ nhóm mở **Thành viên**, kiểm tra đúng tài khoản, dự án, ca duyệt và quyền chia sẻ. Chuyển giao trách nhiệm cần thiết rồi chọn **Xóa**. Thao tác này có hiệu lực vĩnh viễn cho liên kết hiện tại trong nhóm. Kiểm tra danh sách và sự kiện xóa trong **Nhật ký** ngay sau đó. Nếu danh sách thay đổi hoặc mất phản hồi, đọc lại trạng thái trước khi quyết định bước tiếp theo.
4. Gỡ quyền trong cấu hình kể cả ở nhóm người đó chưa đăng nhập lần nào. Không để danh sách nhân viên rỗng trong cấu hình một nhóm. Nếu vừa gỡ người cuối cùng, quản trị viên cần điều chỉnh cấu hình nhóm và rà chính sách duyệt mở khóa trước khi áp dụng. Một cấu hình sai có thể dừng đăng nhập ở cả các nhóm khác.
5. Đối chiếu từng nhóm với danh sách ban đầu. Ghi xác nhận của chủ nhóm, thời gian, kết quả kiểm tra và các ca còn chờ người tiếp nhận. Nhóm chưa xác nhận vẫn là việc còn mở. Kiểm tra riêng việc xử lý bản đã tải và hệ thống ngoài Curnul.

## Khi lô VNPT báo không khớp

Kiểm tra phiên bản triển khai, hợp đồng và mã bot theo [hướng dẫn kiểm tra JSON](VNPT.md#kiểm-tra-json-trước-khi-chấm). Ghi nhận số lượt đã giữ trước khi thay đổi. Nếu lô có kết quả từ bộ đọc v1, không gửi lại hoặc đổi dấu cấu hình trong cơ sở dữ liệu. Giữ bản ghi để đối chiếu và chờ phê duyệt lô riêng. Không có yêu cầu bật kết nối thật khi diễn tập cục bộ.
