# Nghiệm thu bản web Curnul

## Biên bản chạy cục bộ ngày 24/12/2026

Lúc 02:17 trên Windows, Node 24.22.3, bản làm việc chưa commit, gói Vite `index-DrZ5do0p.js`. Lệnh `npm run check` đạt 19/19 ca Vitest, TypeScript và bản dựng. Vite cảnh báo về chỉ thị `use client` trong lucide-react. Lệnh `npm run e2e -- --timeout 10000` đạt 9/9 ca Chromium trong 12,5 giây. Kết quả này chỉ áp dụng cho bản dựng nêu trên.

| Phạm vi đã chạy | Quan sát |
| --- | --- |
| Tổng quan và lưu cục bộ | Bàn phím chọn ngày 24/12 và mở 6 bản ghi. Thêm đóng góp, chọn Duy duyệt cho Bình rồi tải lại vẫn thấy xác nhận. Đặt lại khôi phục 895 đóng góp, 892 đã xác minh, 3 chờ duyệt và 5 thành viên. Dòng lưu bị hỏng không làm trang trắng. |
| Quyền riêng tư mô phỏng | Tiêu đề có email và yêu cầu sửa có chuỗi số bị chặn. Chưa chọn người duyệt thì nút xác minh của Bình bị khóa. Tệp tải về có OUT-01 và không chứa chuỗi mồi trong tiêu đề. Không quan sát thấy yêu cầu HTTP ra ngoài trong các ca đã chạy. |
| Thay đổi và ghi công | Chỉ đúng 50 triệu đổi quyết định. Bản mờ và ngoại lệ thiếu căn cứ chuyển người kiểm tra. Phiếu v2 trễ và quyền cũ không đóng duyệt §4 của v3. Sau phát lại có 16 lượt nhận, 8 sự kiện gốc, 1 kết quả. Sửa vai trò tại OUT-02 giữ nguyên tổng hai kết quả. |
| Nhân sự và điểm nghẽn | Thêm Hà giải quyết thiếu người ở ngưỡng 50 triệu. Tại 49.999.999 đồng, thiếu một người khi hai bước cùng giờ. Số phiếu bị chặn lần lượt là 6, 4, 3 và 2 trên 7 sau duyệt v3, hoàn tất OPS-42 và giao OPS-44 cho Hà. Tăng thêm một đồng trên ngưỡng thì hết người đủ quyền. Vòng phụ thuộc vẫn bị chặn. |
| Bố cục | Trang tiếng Việt ban đầu chừa lề trái 208 px ở màn hình 375 px. Sau sửa, năm màn hình đã thử vừa khung 375 × 667 và 768 × 1024. Các ca tiếng Anh dùng 1440 × 900. |

Để chạy lại sau khi cài gói và Chromium, dùng `npm run check` rồi `npm run e2e`. [Playwright](../playwright.config.ts) tự mở bản dựng ở cổng 43173, cần để cổng này trống. [Kịch bản](../e2e/smoke.spec.ts) lưu ảnh và trace khi lỗi trong `test-results/`. Kết quả chạy cục bộ chưa xác nhận CI, thiết bị thật, phân quyền máy chủ, liên kết sau khi nghỉ việc hoặc toàn bộ tiêu chí bên dưới. Bộ lọc theo mẫu có thể bỏ sót dữ liệu nhạy cảm.

## Kế hoạch kiểm tra đầy đủ

Chỉ dùng dữ liệu giả lập. Các kết quả dưới đây là **đáp án mong đợi**. Mỗi lần kiểm thử, ghi mã bản dựng, ngày, trình duyệt, kích thước màn hình, vai trò và trạng thái ban đầu. Khôi phục dữ liệu mẫu trước mỗi bài độc lập.

## 1. Kiểm tra logic độc lập

| Ca | Cách thử | Kết quả cần đối chiếu |
| --- | --- | --- |
| T4.1 | Chỉ nạp hai bản SOP. So §4 v1 “từ 50 triệu đồng trở lên” với v2 “trên 50 triệu đồng”. | Dẫn đúng hai đoạn và phiên bản. Chỉ giao dịch ở hàng giữa bảng dưới đổi quyết định. |
| T4.2 | Chỉ sửa chính tả §5. Thử riêng bản quét mờ mất dấu bằng và trích dẫn sai. | §5 không gây cảnh báo nghiệp vụ. Hai ca thiếu căn cứ phải chuyển người kiểm tra. |
| T5.1 | Không dùng SOP. Nạp 5 lần sửa và 3 ticket cho OUT-01, phát lại cả 8 theo thứ tự đảo ngược. | Vẫn 8 sự kiện gốc, 1 kết quả trong tháng. An phát hiện, Bình viết, Chi kiểm thử, Duy duyệt. Đối chiếu từng ngày trên lịch với ngày nguồn. |
| T5.2 · J03 | Thêm OUT-02 cùng tên ở đơn vị khác. Sửa vai trò gán nhầm cho Chi. Thử thêm một sự kiện thiếu mã chung. | Hai kết quả riêng, sửa vai trò không đổi tổng. Sự kiện thiếu mã chờ chủ việc xác nhận liên kết có nguồn và lý do. |
| T6.1 · J04 | Nhập trực tiếp thay đổi §4 và quan hệ phụ thuộc. Khôi phục v1 thành v3 rồi mới trả phiếu v2. Thử lại khi quyền duyệt đã đổi. | Chỉ mở lại duyệt áp dụng §4. Kiểm cả phiên bản nguồn và quyền. Phản hồi muộn chỉ vào lịch sử v2. Giữ §5, ghi công Bình viết v2 và trạng thái chưa xác minh của KPI giảm lỗi 20%. |
| J01 | Mô phỏng ba bước kiểm soát. An tạo giao dịch, Bình nghỉ, Chi hết ủy quyền, Duy chỉ đủ hạn mức thấp. Sau đó thêm người độc lập, đúng kỹ năng, đủ quyền và rảnh. | Nêu bước duyệt ngưỡng cao bị chặn và lý do loại từng người. Khi thêm người, chỉ bước đó hết chặn. Quản lý quyết định giao việc. |

| Số tiền (đồng) | Cần người thứ hai theo v1 | Theo v2 | Theo v3 |
| ---: | --- | --- | --- |
| 49.999.999 | Không | Không | Không |
| 50.000.000 | Có | Không | Có |
| 50.000.001 | Có | Có | Có |

## 2. Kiểm tra quyền và dữ liệu (T6.2 · J05)

1. Gắn chuỗi giả `QA-PRIVATE-04` vào phần nguồn nội bộ của bộ mẫu cục bộ. Mở Network trước khi tải trang. Thử mọi luồng demo, kể cả lỗi và đặt lại. Kiểm tra yêu cầu gửi ra ngoài, URL, nhật ký và bản xuất. Dừng nếu có nội dung nội bộ gửi ra dịch vụ ngoài. Không nhập dữ liệu thật để thử.
2. Thử người viết tự duyệt. Phiếu phải chuyển người độc lập. Thử từ chối gắn tên và yêu cầu sửa riêng một vai trò. Nhật ký nghiệp vụ còn nguyên. Không tự bật quyền xuất, công khai hoặc xác minh KPI.
3. Cho Bình nghỉ việc. Thử mở lại tài liệu gốc và liên kết đã cấp trong phiên mới. Kiểm tra cả tổng, ngày, URL, nội dung trả về và chuỗi mồi. Bình chỉ giữ thông tin tối thiểu được cấp. Lần lượt thử hết hạn lưu nguồn, thu hồi quyền xem, tranh chấp và bác xác nhận. Bốn trạng thái phải phân biệt được.
4. Nếu trình duyệt tải toàn bộ dữ liệu mẫu rồi ẩn bớt theo vai trò, ghi rõ **mô phỏng giao diện**. Chưa thể kết luận máy chủ thực thi phân quyền. Nếu chưa có liên kết hoặc bản xuất, ghi rõ phần chưa thử.

## 3. Chạy trên trình duyệt và ra quyết định

- Chạy bộ kiểm thử của dự án rồi lặp lại các thao tác có trên web ở 1440 × 900, 768 × 1024 và 375 × 667. Dùng Tab, Enter và phím cách. Kiểm tra tiêu điểm, nhãn trạng thái, số tiền, trích dẫn, nút thao tác, lỗi console và khả năng đọc khi màn hình hẹp.
- Đối chiếu số liệu giữa các màn hình sau từng thay đổi. Bấm lại thao tác, đổi màn hình rồi quay về, tải lại và đặt lại mẫu. Ghi rõ trạng thái nào được giữ. Chụp trước và sau thao tác quan trọng, che dữ liệu ngoài phạm vi.
- Ghi riêng kết quả kiểm thử logic và giao diện theo mẫu bên dưới. Chỉ ghi **Đạt** khi có bằng chứng cho cả ca đúng và ca phản chứng. Chức năng chưa có hoặc thiếu bằng chứng ghi **Chưa kiểm chứng**. Nếu sai quyết định, cộng trùng, lộ dữ liệu, duyệt sai quyền hoặc mất lịch sử, dừng trình diễn luồng đó, sửa và chạy lại cả ca liên quan.

| Mã ca | Lớp kiểm thử | Bước tái hiện | Quan sát thực tế | Kết luận | Đường dẫn bằng chứng |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

## 4. Đánh giá sau demo

- **J02** — So văn bản, luật, AI và AI kết hợp luật trên cùng bộ ca diễn đạt lại, phủ định kép, ngoại lệ liên trang và sửa hình thức. Tách ca chuyển người khỏi số ca tự phát hiện.
- **J06–J07** — So chi phí cấu hình, sửa sai và bảo trì trong 90 ngày ở cùng sản lượng. Đảo thứ tự thử giữa các nhóm. Đo từ tiếp nhận đến duyệt xong, kể cả chờ và xử lý thủ công. Báo trung vị, phân vị 90 và lỗi nghiêm trọng.
- **J08** — Theo dõi tỷ lệ tự nguyện nhận chứng nhận, khiếu nại và thời gian sửa theo vai trò. Số lượt xác nhận riêng lẻ chưa cho biết mức hài lòng.

Kết quả demo nội bộ chưa chứng minh mức khác biệt 30% hay mức giảm thời gian 25%. Muốn đối chứng, khóa trước nhiệm vụ, dữ liệu, quyền, phiên bản và đáp án. Lưu bằng chứng từ cả hai bên. Thiếu quyền thử đối thủ thì ghi `UNKNOWN`.

## Kiểm tra bổ sung sau bản e30e94d

Trên Vercel, lần đăng xuất trước đây gặp 409. Bản e30e94d dùng ETag từ metadata Blob. Đã thử thành công đăng ký, đăng xuất, đăng nhập, mời, tham gia, gửi phiếu, duyệt, đọc lại và thu hồi phiên với dữ liệu giả.

Vòng K tiếp theo chạy cục bộ đạt 60/60 Vitest và 14/14 Playwright. Đã đối chiếu bộ xếp lịch với liệt kê toàn bộ trên 1.536 trường hợp nhỏ. Kiểm tra HTTP gồm cách ly nhóm, phiên cũ, lưu lại vai trò cũ, thu hồi người duyệt và hai lần đặt cùng phiếu khác giờ. Chưa kiểm thử tải đồng thời nhiều vùng hay gọi VNPT thật.

## Thử nhập mẫu

Kiểm tra lô bị ngắt giữa chừng, mở lại SQLite, gửi đảo thứ tự, phát lại cùng cặp, xung đột giữa các cặp và quyền đọc chéo nhóm. Sau khi nhập cả hai nguồn và ghép T-01 với SOP-01, phải còn sáu bản ghi chờ và đúng một cặp kể cả khi nhập lại. Thử hủy rồi đặt lại lịch y hệt và hủy từ tab cũ. Máy chủ phải từ chối mã lịch cũ.

## Sửa cặp, ghi đồng thời và phục hồi

- Gỡ đúng cặp, kiểm tra hai bản ghi quay lại hàng chờ và lý do lưu trong lịch sử. Ghép lại cùng hai mã, thử lệnh gỡ từ tab cũ. Phải từ chối do mã liên kết và phiên bản cũ.
- Mô phỏng hai lần ghi Blob cạnh tranh. Trường hợp thứ nhất cần giữ được lô SOP đã ghi và phiếu mới. Trường hợp thứ hai chủ nhóm đã đăng xuất giữa hai lần thử. Bản ghi muộn phải bị từ chối.
- Thử nghiệm trực tiếp trên e90b581 với bốn yêu cầu tạo phiếu giả đồng thời cho một nhóm cho kết quả một lần thành công và ba phản hồi 409. Gửi lại tuần tự lưu đủ bốn. Phép thử nhỏ này chưa đánh giá năng lực tải doanh nghiệp.
- Thử khôi phục sau khi thu hồi quyền và xóa thành viên. Kiểm tra mã nhóm nguồn, đích, tệp hỏng, chống ghi đè, số hàng, quyền chia sẻ, phiên cũ và tính toàn vẹn SQLite. So sánh nội dung tệp đang hoạt động trước và sau diễn tập.

## Đổi phiên bản nguồn

Dùng hai tệp tải từ tab Nhập dữ liệu mẫu. Xác nhận từng tệp, ghép cặp và giữ một tab cũ. Tăng phiên bản phiếu, nhập lại và kiểm tra cặp mất hiệu lực, hai mã quay lại hàng chờ, lý do gỡ và tiêu đề trước/sau được ghi. Thử gửi xác nhận từ tab cũ và nhập lại phiên bản cũ. Cả hai đều không được khôi phục cặp cũ. Tạo lô có dòng đầu hợp lệ và dòng sau trùng phiên bản nhưng khác tiêu đề, kiểm tra toàn lô bị hủy. Thử tài khoản thành viên và đối chiếu hàng chờ giữa hai nhóm.

## Từ đề cử đến thu hồi chứng nhận

Bài HTTP kiểm tra quyền theo nhóm, ẩn nguồn trước khi nhận, từ chối sửa nội dung đã gắn với cặp nguồn, yêu cầu đề cử mới sau khi người duyệt yêu cầu sửa, xét duyệt và xuất. Sau khi người xem thấy một chứng nhận, đổi phiên bản ticket. Người xem phải thấy danh sách rỗng khi đọc lại và yêu cầu xuất phát lại phải thất bại. Playwright dùng chủ nhóm và thành viên ở hai ngữ cảnh trình duyệt để kiểm tra việc nhận đề cử. Kiểm thử SQLite bao gồm từ chối sau khi hỏi lại, hủy cặp đã công bố và hoàn tác giao dịch.

## Lịch và bản sao cá nhân

Kiểm tra chuyển năm ở 17 giờ UTC, nhiều vai trò cùng nguồn, hành động của người duyệt sau khi bị hạ quyền và bộ lọc sau khi thu hồi. Thử xuất trùng mã, xuất thay người khác, lô có một mã cũ và lô trước khi chia sẻ. Khi thất bại, lịch sử xuất của tất cả phiếu phải giữ nguyên. Trên Chromium, tải tệp từ hồ sơ ở 375 px, đăng xuất, mở trang đọc rồi ngắt mạng. Chọn bản sao thật của bài thử, xác nhận đúng tên, không có nguồn và không có yêu cầu mạng. Sau đó chọn tệp sai để kiểm tra xóa nội dung cũ.

## Kiểm tra chữ ký

Trên Vercel production, dùng tài khoản giả có quyền xuất, tải tệp đơn và tệp gộp. Mở trang đọc trước khi ngắt mạng. Mỗi tệp phải hiện xác nhận chữ ký Curnul. Thay phiên bản trong bản sao thử nghiệm, chọn lại và kiểm tra thông báo lỗi cùng việc xóa kết quả trước. Tệp cũ chỉ hiện nhãn chưa ký. Lặp lại kiểm tra khi thay khóa hoặc đổi định dạng. Không đưa tệp tải, khóa, cookie hoặc thông tin phiên vào Git.

## Diễn tập đánh giá SOP

Chạy `npx vitest run tests/assessment.test.ts tests/scoring.test.ts` và `npm run e2e`. Thử quyền người xem, thành viên, cách ly nhóm, phiếu trùng, đồng thuận ẩn, bất đồng, người phân xử độc lập, mất quyền trước và sau khi khóa. Kiểm tra 59/60 phiếu phải từ chối khóa, đủ nhãn mới cho phép chủ nhóm khóa. Kết quả lưu nguyên sau khi đọc lại. Nhãn trong kiểm thử tự động là dữ liệu tạo để thử chức năng, không dùng để báo cáo chất lượng.

## Phạm vi duyệt từng phiếu

Tạo hai người duyệt A, B và một phiếu của chủ nhóm. Kiểm tra chưa ai thấy phiếu qua state, profile và assessment. Giao A rồi xác minh bằng A. Chuyển sang B. A mất lịch sử, không được gửi lại yêu cầu cũ hoặc cấp quyền. Chuyển lại A, kiểm tra thao tác từ phiên bản lịch sử cũ bị từ chối. Gỡ, giao lại rồi hạ và khôi phục vai trò A. Phiên cũ bị thu hồi, đăng nhập lại không khôi phục phân công. Thử riêng trên hai ngữ cảnh Chromium ở 375 px với nút xác minh từ tab chưa cập nhật sau khi gỡ.

## Diễn tập bản sao nhóm

Kiểm thử CLI bằng tiến trình Node riêng với SQLite do dịch vụ tạo. Thử sai khóa, sai nhóm, đổi byte, cắt tệp, sai lược đồ, quá dung lượng, dùng lại mật khẩu và tệp đích đã có. Đăng nhập nhóm phục hồi ở thư mục ban đầu và thư mục mới. Kiểm tra nguồn, phiếu đã chia sẻ, lịch sử, phiên cũ, tài khoản cũ, lịch duyệt, đề cử, nhãn đang thu thập và kết quả đã khóa. Chạy lại với 50 tài khoản, xác nhận mời mới thành công. Kiểm thử Blob dùng SDK giả lập. Chưa đo thời gian khôi phục sau sự cố hạ tầng.

## Tải SQLite cục bộ · 24/12/2026

Chạy `npm run load:local` độc lập bằng Node 24.22.3 trên Windows. Trong mỗi nhóm có một chủ nhóm và 19 thành viên. Mỗi chu kỳ gồm năm đợt đồng bộ, mỗi phiên gửi một yêu cầu mỗi đợt. Lần lượt tạo phiếu, phát lại cùng mã, đọc hồ sơ, đọc trạng thái, rồi chủ nhóm đồng bộ nguồn mẫu trong khi các thành viên đọc trạng thái. Mỗi đợt chờ cả nhóm thử hoàn tất. Mười chu kỳ cho mỗi quy mô. Không tính thời gian tạo tài khoản. Đo từ lúc gọi hàm dịch vụ đến khi có kết quả, không qua mạng. So sánh p90 giữa các cột theo từng phân phối riêng.

| Nhóm × phiên | Yêu cầu | Tổng giây | p50 ms | p90 ms | p90 chờ ms | p90 tạo ms | p90 đồng bộ ms | Lỗi |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 × 20 | 1.000 | 2,120 | 20,15 | 43,16 | 40,14 | 71,57 | 4,88 | 0 |
| 10 × 20 | 10.000 | 18,853 | 166,02 | 399,33 | 370,93 | 637,57 | 55,56 | 0 |

Lần chạy xác nhận có tối đa 19 yêu cầu phía trước trong mỗi nhóm, không có lần thử lại ở tầng lưu trữ. Mỗi nhóm có 200 phiếu, đúng 20 tác giả và một sự kiện tạo trên mỗi phiếu. Tệp lớn nhất 405.504 byte. Một lần chạy trước của kịch bản 10 nhóm cho p90 395,57 ms. Các lần phát lại là yêu cầu chủ động, không tính vào số lần thử lại do xung đột.

Phản chứng trên bản 4568e82 với ba lần đăng nhập và 17 lượt đọc đồng thời vào một nhóm cho 1 thành công và 19 CONFLICT. Bản có hàng đợi đạt 20 thành công. Kiểm thử riêng với hai kết nối SQLite giữ khóa rồi nhả, xác nhận hàm nghiệp vụ chỉ chạy một lần. Kiểm thử bằng kho giả thay phiên bản hoặc thu hồi phiên trước khi trả kết quả đọc. Kiểm thử nhà cung cấp giả hoàn tất sau khi đăng xuất phải không trả dữ liệu nhóm.

Các phép đo chỉ phản ánh tải ngắn trong một tiến trình. Chưa tính HTTP, đường truyền, chi phí lưu trữ, nhiều vùng, lỗi mạng kéo dài hay lưu lượng thật. Chưa có bằng chứng về số người đồng thời trên Vercel. Đo riêng chi phí đọc lại toàn bộ tệp và số xung đột khi có nhiều tiến trình trước khi chuyển sang pilot.

## Phân quyền theo dự án

Tạo hai dự án và một phiếu toàn không gian cho cùng tác giả, nguồn và vai trò. Người xem chỉ thuộc A, người duyệt chỉ thuộc B. Kiểm tra danh sách, hoạt động, quyền duyệt và chứng nhận được chia sẻ theo từng người. Gỡ tác giả khỏi A khi có đề cử, gửi lại yêu cầu tạo và thử tải cùng lúc A với B. Không được xuất một phần hoặc ghi lịch sử xuất cho B khi lô thất bại. Chỉ B và toàn không gian còn hiện với tác giả. Thêm tác giả lại không khôi phục chia sẻ hoặc làm hợp lệ yêu cầu cũ. Đổi vai trò ở cấp nhóm phải thu hồi phiên và tư cách thành viên ở mọi dự án.

Kiểm tra nâng cấp lược đồ cũ có phiếu, lịch sử, yêu cầu phát lại và lịch đã đặt. Thử phục hồi toàn nhóm có dự án cùng đề cử liên kết, xác nhận chỉ còn chủ nhóm, không có thành viên dự án. Trên hai trình duyệt độc lập ở 375 px, thử tạo, thêm, gửi phiếu, gỡ người và tải lại. Chủ nhóm thấy lịch sử nhưng không được phân công hoặc xác minh phiếu của người đã rời dự án.

## Một tài khoản có ba vai trò dự án

Đặt một thành viên toàn nhóm làm người duyệt A, thành viên B và người xem C. Kiểm tra cùng phản hồi chứa phiếu được giao ở A, phiếu tự viết ở B và ba trường chứng nhận ở C. Không trả bằng chứng C, danh sách vai trò của người khác hoặc quyền đánh giá SOP. Thử đặt lịch, xác minh và đọc hoạt động ở A. Hạ xuống thành viên, kiểm tra lịch cùng phân công mất hiệu lực và quyền tác giả giữ nguyên. Hạ tiếp xuống chỉ xem, kiểm tra đề cử, xuất lẻ phát lại và xuất lô. Tăng quyền lại không được tự phục hồi quyền đã thu hồi.

Trên hai phiên Chromium ở 375 px, thử đặt vai trò ngay lúc thêm lại tác giả cũ với quyền chỉ xem. Lần đọc đầu tiên không được trả phiếu cũ. Thử cấp quyền duyệt, giao phiếu, xác minh, hạ quyền và kiểm tra lịch sử quyết định vẫn còn. Nhật ký SQLite ghi vai trò tại dự án cho cả phiếu nhận qua đề cử lẫn quyết định duyệt. Thử hạ quyền khi tác giả đã chọn tệp trong ví. Bấm tải phải nhận 409, không tải tệp và xóa nội dung không còn quyền xem.

## Phân công một lô phiếu duyệt

Đối chiếu đủ 512 ma trận ba người và ba phiếu với liệt kê toàn bộ cách ghép. Kiểm tra ưu tiên phủ đủ trước kinh nghiệm, người trùng, người bận, tự duyệt và giới hạn mỗi lô. Thử 12 phiếu cùng ca, sai phiên bản ở giữa lô, đổi quyền theo dự án, ca khác nhau và va chạm lịch. Không được lưu một phần lô lỗi.

Ở 375 px, chọn hai phiếu với một người rảnh. Không hiện nút xác nhận khi còn thiếu. Bớt phiếu, xem trước rồi dùng phiên chủ nhóm đặt ca đó cho phiếu khác. Xác nhận bản cũ phải trả 409, xóa lựa chọn và hiển thị người đã bận khi chọn lại giờ. Đặt ca kế tiếp và kiểm tra giờ trên tài khoản người nhận.

## Phiên đăng nhập và lời mời

Dùng hai trình duyệt và một tab cùng hồ sơ. Hủy hộp thoại thu hồi rồi kiểm tra phiên vẫn còn. Thu hồi từng phiên, thu hồi tất cả phiên khác và đổi mật khẩu. Kiểm tra phiên bị hủy không đọc lại được dữ liệu, phản hồi state không ghi cookie, tab cùng hồ sơ thoát và mật khẩu cũ bị từ chối. Hủy lời mời trước khi tham gia, thử dùng lại và kiểm tra tài khoản đang hoạt động. Tắt trace, ảnh và video cho ca đăng nhập.

Playwright dùng bảy tiến trình preview trên 127.0.0.1. Hồ sơ 3D dùng riêng cổng 43174 và duyệt mở khóa dùng 43175 để không làm hết lượt đăng ký của ca thử lời mời. Bộ kiểm thử phiên chạy ở cổng 4174, khôi phục ở 4175 và TOTP ở 4176 để không dùng chung bộ đếm với các kịch bản ở 43173 và 43180. Giữ cấu hình giới hạn yêu cầu như bản triển khai.

## Mã khôi phục tài khoản

Ở 375 px, thử tạo mã, ẩn mã và tạo lại. Kiểm tra lần đọc sau không trả mã rõ, mã cũ bị từ chối, mã mới sử dụng đúng một lần. Kiểm tra trình duyệt khôi phục chưa đăng nhập, phiên cũ hết hiệu lực, mật khẩu cũ không dùng được và mật khẩu mới đăng nhập được. Dùng mã giả trong bộ nhớ, tắt ảnh, trace và video. Thử hai lần sử dụng đồng thời, lỗi ghi, hết hạn, đổi vai trò và khôi phục sang nhóm mới. Không đưa mã vào nhật ký kiểm thử.

## Xác thực hai bước bằng ứng dụng

Chạy hai trình duyệt tách biệt. Tạo mã dự phòng và đăng ký TOTP trên tài khoản giả. Sau khi xác nhận, phiên khác phải mất quyền. Từ chối đăng nhập thiếu mã và mã vừa sử dụng. Thử đăng nhập bằng mã ở bước thời gian kế tiếp, sau đó dùng mật khẩu cùng mã dự phòng ở trình duyệt đầu. Kiểm tra phiên thứ hai mất hiệu lực, mã dự phòng không thể dùng lại và xác thực hai bước đã tắt. Dùng OTPAuth mô phỏng ứng dụng, không ghi khóa hoặc mã vào ảnh, trace và log. Cần thử thêm với ứng dụng xác thực độc lập trên thiết bị thật.

## Hạn mức duyệt theo dự án

Kiểm tra chưa đặt số tiền, thiếu quyền, sai vai trò, vượt đúng 1 VND, bằng ngưỡng, quyền hết hạn trước khi ca kết thúc và đúng lúc ca kết thúc. Thử thu hồi ở tab khác trong lúc đang xem phiếu. Không để quyết định cũ được ghi sau thu hồi. Xem lại lịch sử và lịch duyệt. Thử cả đặt lịch theo lô. Khôi phục sang nhóm mới phải giữ cờ kiểm soát, bỏ hạn mức và phân công, đồng thời không đổi dữ liệu nhóm nguồn.

## Đồng bộ hai nguồn mẫu qua GitHub

Bộ E2E trên cổng 4176 dùng tệp mẫu cục bộ để mô phỏng lần đầu SOP trả 503. Kiểm tra không có hàng chờ mới hoặc dấu thành công. Thử lại, ghép cặp, tải bản tiếp theo, phát lại và tải bản cũ. Ghi riêng kết quả trên Vercel dùng GitHub thật. Kiểm tra thêm trường hợp nội dung khác cùng phiên bản ở nguồn thứ hai, đăng xuất hoặc thêm bản ghi trong lúc đang chờ mạng. Không ghi một phần. Không tự thử lại khi chưa xác nhận kết quả ghi.

## Cảnh báo nội dung nhạy cảm

Bộ kiểm thử công khai tests/privacy.test.ts gồm 37 ví dụ cần cảnh báo và 13 ví dụ đối chứng do nhóm tự soạn. Kiểm tra thêm dạng Unicode phân rã và ký tự ẩn. Đây là ca hồi quy, không dùng để công bố độ chính xác. Thử trường bằng chứng trên 375 px, kiểm tra không gửi POST khi bị cảnh báo. Gửi trực tiếp mẫu qua API và kiểm tra mã 422 cùng trạng thái không đổi. Thay tệp đã xác nhận bằng tệp có dòng thứ hai chứa mã OTP giả, kiểm tra xóa xác nhận và không lặp lại nội dung trong cảnh báo. Nút từ chối cũng phải chặn ghi chú bị gắn cờ.

## Đăng nhập qua tổ chức thử nghiệm

Sau khi build, chạy `npx playwright test organization`. Trình duyệt dùng ứng dụng trên 127.0.0.1 và nhà cung cấp giả lập trên 127.0.0.2. Kiểm tra không có cookie ứng dụng ở máy chủ cấp danh tính, từ chối sai state trước khi đổi mã, kiểm tra PKCE, nonce, aud, chữ ký và sub. Luồng hợp lệ chỉ tạo tài khoản thành viên được phép. Mở tab thứ hai phải giữ nguyên bản nháp. Xóa tài khoản chặn cả phiên hiện tại và lần đăng nhập tiếp theo.

Chạy `npx vitest run tests/federation.test.ts tests/dr.test.ts` để kiểm tra cấu hình, phân quyền, đăng xuất khi cấu hình bị gỡ và loại liên kết khỏi bản sao lưu. Khi chưa có cấu hình thật, kiểm tra `GET /api/organization/status` trả `available: false`, yêu cầu bắt đầu trả 404 và trang đăng nhập ẩn tùy chọn tổ chức. Đây chỉ là kiểm tra trạng thái tắt trên Vercel.

## Khóa chia sẻ và tải chứng nhận

Chạy `npx vitest run tests/pilot.test.ts tests/pilotCapacity.test.ts tests/dr.test.ts` và sau build chạy `npx playwright test workspace.spec.ts`. Kiểm tra từ chối sai vai trò, khác phiên bản, phát lại, quyền ở nhiều dự án, khôi phục và giao dịch thất bại. Kiểm tra riêng ở 3840 KiB và 4096 KiB với dữ liệu đệm SQLite. Kịch bản trình duyệt dùng tab cũ, thử hủy xác nhận, khóa, tải bị từ chối, mở lại, cấp mới và chia sẻ lại. Tệp đã tải trước đó vẫn đọc được ngoại tuyến.

## Trực quan hóa và thời gian xử lý

Kiểm tra tổng theo vai trò, nghiệp vụ và tháng khớp 895 bản ghi demo đang hoạt động. Kiểm tra chuyển 2D/3D ở 320, 375, 768, 1024 và 1440 px, phím mũi tên, Enter và lọc ngày. Đọc bảng gần đây bằng tiêu đề cột. Không dùng số demo để suy ra năng suất.

Chạy `npx vitest run tests/trials.test.ts tests/trialMetrics.test.ts tests/dr.test.ts` và sau khi build chạy `npx playwright test trials.spec.ts smoke.spec.ts`. Kịch bản thử 90 quyết định dùng nhãn hằng để kiểm tra luồng, không đo chất lượng. Kiểm tra gửi trùng, mất quyền, đổi người, không đếm chuyển ca hai lần, từ chối lệnh nhận cũ và không hiện điểm từng phần. Môi trường thử dùng cổng loopback 43180 cho ca này.

## Mốc mở hàng đợi

Kiểm tra quyền mở lô, hủy xác nhận, mở lặp, lệnh nhận thiếu mốc mở, đồng hồ lùi, lô cũ và bản khôi phục. Kịch bản trình duyệt phải thấy 90 chờ nhận sau khi mở, 89 khi nhận ca đầu, 90 khi chuyển lại và trong đó một lượt chờ bàn giao. Khi đủ quyết định, đối chiếu trung bình toàn chu kỳ với tổng hai trung bình theo từng nhóm. Với phân vị, tính trực tiếp trên thời lượng từng lượt. Ca kiểm thử đặt thời gian chờ 100 giây cho lượt có thời gian xử lý ngắn nhất, để phát hiện phép cộng sai trung vị.

### Dừng lô

Kiểm tra dừng thủ công, quyền chủ nhóm, xác nhận và hủy, gửi lại, bắt lỗi tự động, bảo vệ điểm và nhãn, từ chối nhiệm vụ cũ. Chạy tests/dr.test.ts với bản đã có chốt và bản cũ chứa quyết định trước khi áp dụng quy tắc. Kiểm tra cả khi vượt ngưỡng ghi thường. Trong e2e/trials.spec.ts, sau 90 lượt, dừng và tải lại từ phiên người duyệt để kiểm tra kết quả biến mất.

### Biểu đồ phiếu

Đối chiếu số phiếu theo lần cập nhật cuối với bảng, gồm ngày sát nửa đêm ở Việt Nam, ngày nhuận và thời điểm tương lai. Chạy workspace.spec.ts ở 375 px với ba khoảng thời gian, lọc trạng thái và chuyển tiêu điểm đến phiếu. Kiểm tra cập nhật ở tab thứ hai khi tạo phiếu, phân công người duyệt và dừng lô SOP.

### Rút nguồn

Từ bản 2 ghép DEMO-T-801 và DEMO-S-802, đề cử, nhận, duyệt, cấp quyền, xác nhận rồi chia sẻ. Nhập bản 3 và thử lại bản 2. Phải còn sáu bản ghi chờ, hai mã đã rút, không có liên kết và chứng nhận không còn hiển thị với người xem. Thử nhập tệp có lệnh rút sau khi tab khác tạo cặp, kỳ vọng STALE_VERSION. Thử xung đột ở nguồn thứ hai và kiểm tra chứng nhận vẫn chia sẻ khi lô bị hủy.

### Kháng nghị

Chạy e2e/appeals.spec.ts với tác giả trên màn hình 375 px, chủ nhóm từ chối và người duyệt thứ hai. Kiểm tra phiên bản không đổi, lịch sử đủ năm bước và chưa tự cấp quyền xuất. tests/feedSync.test.ts kiểm tra lệnh cũ, nguồn bị rút, ghép lại, đề cử thay thế và quyền riêng tư. tests/work.test.ts kiểm tra lần thứ hai, sửa đổi phiên bản, quyền duyệt và hạn mức. tests/suggestReviews.test.ts kiểm tra lọc người ra quyết định ban đầu.

### J08 · Hàng đợi và thời gian

Chạy tests/reviewReport.test.ts, tests/appealCoverage.test.ts, tests/feedSync.test.ts và e2e/appeals.spec.ts. Kiểm tra đổi vai trò sau khi sửa, quyết định kháng nghị mở lượt sửa, nguồn bị rút, giờ thiếu, giới hạn hết hạn đúng thời điểm, tác giả rời nhóm và trạng thái không có người thay. Tài khoản thành viên và người duyệt nhận 403 khi yêu cầu báo cáo.

### J06 · Chi phí

Với 18 triệu đồng phí tăng thêm trong kỳ và 150.000 đồng mỗi giờ, cần tiết kiệm 120 giờ để hòa vốn khi chi phí khác bằng nhau. Thử thêm cam kết sau kỳ và xác minh tổng trong kỳ không đổi. Xóa phí API để kiểm tra tổng chưa xác định, nhập 0 để xác nhận miễn phí. tests/costMath.test.ts, tests/costs.test.ts, tests/dr.test.ts và e2e/costs.spec.ts kiểm tra cách tính, quyền, giữ 12 phiên bản, khôi phục nhóm, xung đột hai tab, phản hồi 409 và mất phản hồi sau khi máy chủ đã lưu.

### J08 · Lựa chọn ghi công theo vai trò

Chạy tests/recognition.test.ts và e2e/recognition.spec.ts. Kiểm tra vai trò không có mẫu, quyết định sau lần xác minh gần nhất, thay đổi quyền dự án và liên kết OIDC. Thử chủ nhóm và người duyệt thao tác thay tác giả, kiểm tra 403. Khi khóa pilot, tác giả có thể nhận, rút rồi nhận lại mà không xuất chứng nhận. Đối chiếu bộ đếm trên API với bảng ở 375 px và kiểm tra chuyển ngôn ngữ.

### Mốc 3 · Đồng bộ bốn trang

Chạy tests/feeds.test.ts và tests/feedSync.test.ts. Kiểm tra thứ tự ngược, thiếu trang, trang tráo, trùng mã, hết hạn, đổi phiên và xung đột dòng cuối. Nạp trước 153 mã để dòng thứ 48 vượt ngưỡng 200. Không có dòng nào của lô mới được lưu. e2e/feeds.spec.ts dùng cổng 4176 để thử lỗi 503 một lần ở SOP trang 2. Từ bản 3 sang 4, mỗi nguồn có 20 mới và 4 giữ nguyên. Nhập lại có 24 giữ nguyên mỗi nguồn, hai mã đã rút vẫn không thể ghép.

### K03 · Phiên bản danh sách ứng viên

Chọn Hai phiên bản danh sách trong bài thử sức chứa. Trang 1 có 100 người, trang 2 có người duy nhất đủ quyền từ bản cũ. Dù nhận đủ 101 mã, hệ thống phải dừng trước khi tìm phương án. Kiểm tra cả khi đảo thứ tự, khi hai trang cùng cũ và khi trang đầu thiếu một người nhưng trang sau thừa một người. Chọn Hai bước nối tiếp trên một phiên bản hợp lệ để kiểm tra phục hồi. Đây là mô phỏng riêng, chưa nhận lịch thật từ nhà cung cấp.

### Mốc 6 · Ghi đồng thời và dự phòng dung lượng

Chạy tests/replicas.test.ts cho tám tình huống có rào đồng bộ trước ghi. Hai máy chủ mô phỏng phải cùng gửi một ETag, chỉ một lần ghi được chấp nhận trên phiên bản đó. Kiểm tra không nhân đôi khi phát lại, không tự duyệt lại quyết định cũ, không ghi sau khi mất quyền, không rút theo lịch sử cũ và không bật khóa theo phiên bản cũ. tests/transport.test.ts và e2e/workspace.spec.ts kiểm tra tín hiệu 409, hạn thử lại và giữ mã yêu cầu. tests/federation.test.ts cùng tests/pilotCapacity.test.ts kiểm tra hạn mức theo tài khoản và bảo vệ thao tác khẩn cấp.

Chạy riêng bằng PowerShell trên Node 24, không đặt khóa thật. Mỗi nhóm có một chủ nhóm kiểm kê và 19 thành viên ghi. Năm vòng, mỗi vòng có ba đợt tạo, gửi lại cùng mã ở bản dịch vụ kia và đọc. Kết thúc phải có đúng một phiếu theo từng cặp tác giả và vòng. Kiểm tra cả người xem, lịch sử một sự kiện và phạm vi dữ liệu. Đo từ lời gọi dịch vụ, loại trừ tạo tài khoản và kiểm kê cuối. Bài thử chỉ mô phỏng gửi lại sau từ chối ghi, không chạy qua HTTP.

```powershell
$env:CURNUL_BENCH_REPLICAS='1'
$env:CURNUL_BENCH_GROUPS='10'
$env:CURNUL_BENCH_WRITERS='19'
$env:CURNUL_BENCH_ROUNDS='5'
npm run load:replicas
```

[Hai lượt đo cục bộ ngày 24/12/2026](../bench/replicas-results.json) dùng Node 24.22.3 trên Windows. Mỗi lượt có 2.850 thao tác, đúng 95 phiếu mỗi nhóm sau 5 vòng và không có lỗi cuối. Lượt đầu trình đo thử lại khi gặp CONFLICT chung. Lượt sau chỉ thử lại khi kho từ chối ghi có điều kiện. Các tiến trình khác và mức tranh chấp không được cố định. Không dùng chênh lệch thời gian để kết luận cơ chế mới nhanh hơn.

| Lượt | Ghi bị từ chối | Thử lại trong dịch vụ | Thử lại ở trình đo | p50 tổng (ms) | p90 tổng (ms) | p90 chờ (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Ban đầu | 267 | 258 | 9 | 1148,09 | 3337,36 | 2907,24 |
| Chỉ khi kho từ chối | 175 | 175 | 0 | 410,48 | 1219,96 | 1097,34 |

Hàng đợi là điểm cần đo thêm. Các phân vị thuộc các phân phối riêng. Ở lượt sau, máy chủ giải quyết hết xung đột nên đường gửi lại trên trình duyệt được kiểm thử riêng bằng phản hồi 409 mô phỏng. Chưa thử kéo dài hoặc đo dịch vụ Blob thật.

### J05 · Thẻ tra cứu chia sẻ

Chạy tests/receipt.test.ts, tests/statusPass.test.ts, tests/statusService.test.ts và tests/dr.test.ts. Kiểm tra thay đổi chữ ký, mã, hạn, phiên bản, thay thẻ, cấp thất bại, quyền theo dự án, mất nguồn, khóa pilot, thời điểm vừa hết hạn, nâng cấp nhóm cũ và phục hồi. Thử hai nhóm có người xem khác nhau. Tệp thông thường vẫn mở ngoại tuyến. Chọn thẻ sai không được gửi yêu cầu tra cứu.

Trên bản có khóa ký, dùng tài khoản giả lập. Kiểm tra không gửi mã đến khi bấm tra cứu, chỉ gửi mã cùng thông tin phiên, tải lại giữ tệp cùng phạm vi và xóa kết quả trước. Ngừng chia sẻ rồi chia sẻ lại phải khiến thẻ cũ không xác nhận được. Gỡ tác giả phải dừng tra cứu. Khi phiên người xem bị hủy, lần tra cứu kế tiếp phải xóa màn hình nhóm cũ.

### K07 và K05 · Xếp lịch duyệt

Kiểm tra 729 ma trận nhỏ bằng cách liệt kê độc lập. Trên Chromium 375 px, dựng phản hồi giả với 10 phiếu và 10 người. Lượt nhanh chưa kết luận. Lượt đầy đủ phải ghép đủ 10. Với 8 phiếu và 12 người, lượt nhanh có thể xác nhận khi đã ghép đủ và phải nêu rõ chưa chứng minh tối ưu. Chặn tải worker để kiểm tra lỗi, đổi ca để loại kết quả cũ. Không gửi lệnh ghi trong ca này. Ca scope dùng máy chủ cục bộ để xác nhận xung đột đặt lịch và thử lại. Đối chiếu tài khoản OIDC giả bị tạm dừng giữa lúc xem và ghi, bao gồm quyền hủy lịch.

### K01 · Độ mới của hạn mức duyệt

Kiểm tra K01 trong authority, authorityFreshness, appealCoverage và ca trình duyệt authority. Thử thời điểm thiếu, tương lai, đúng mốc, hết hạn đối chiếu trước hạn quyền, ca dài hơn hạn đúng 1 ms, đồng bộ lại cùng giá trị và chuyển bảng cũ. Đối chiếu việc chặn phiếu, hoạt động và quyết định, giữ nguyên lịch khác vai trò. Trên tab mở lâu thử hai mốc liên tiếp. Kiểm tra người duyệt mất mạng không còn thấy phiếu khi đến hạn. Dữ liệu, tài khoản và mức tiền đều giả lập.

### K01, K05 và K06 · Giờ rảnh do nhân viên chọn

Trong availability.test.ts thử sửa lịch hộ, nhập lý do, vượt số ca, mốc 24 giờ, chặn sau khi rút ca, phát lại lịch cũ và hoàn tác cả lô. Trong scope.spec.ts người duyệt chọn hai ca, chủ nhóm chỉ có thể đặt ca phù hợp, xác nhận lịch rồi người duyệt dừng nhận lịch mới. Trong reviewSearch.spec.ts kiểm tra khi ca đã chọn bị rút, biểu mẫu đặt riêng phải yêu cầu chọn lại. Thử sao lưu và khôi phục bằng dr.test.ts.

### K06 · Quay lại xác nhận thủ công

Thử chuyển từ đang chia sẻ và từ tạm dừng. Kiểm tra đóng hộp thoại không ghi dữ liệu, xóa các ca cũ khi đồng ý, giữ lịch đã đặt và có thể đăng lại ca rảnh. Thử một phiếu và cả lô với phiên bản cũ, đổi chế độ sau khi xem trước, thử hủy và phát lại đúng lịch. Tệp kiểm thử gồm tests/availability.test.ts và e2e/scope.spec.ts.

### K05 và K06 · Người duyệt trả lời lịch hẹn

Thử trong slotReplies.test.ts, dr.test.ts và scope.spec.ts. Phân biệt người giao, người nhận, tác giả và tài khoản khác. Thử trả lời từ tab cũ sau khi nhận ca, hủy rồi đặt lại cùng giờ, hết quyền, sát giờ bắt đầu, kho vượt hạn mức ghi thông thường. Sau khi từ chối A, đặt rồi hủy hoặc từ chối B và gửi lại A. Không được tạo lại A trong lượt phân công đó. Kiểm tra không còn phản hồi hoạt động sau phục hồi.

### Mốc 4 · Đối chiếu theo từng hồ sơ

Chạy `npx vitest run tests/pairedTrial.test.ts tests/trialMetrics.test.ts tests/trials.test.ts` và `npm run e2e -- e2e/trials.spec.ts`. Kiểm tra đủ 90 quyết định trước khi thấy số liệu. Đổi giữa 20 ca đánh giá và 10 ca phát triển. Với từng phương pháp hỗ trợ, tổng số ca nhanh hơn, bằng nhau và chậm hơn phải bằng cỡ tập đang xem. Kiểm tra ca đảo thứ tự, sai điều khoản, hai cách lấy trung vị, mẫu số bằng 0 và lô cũ thiếu mốc mở hàng đợi. Dừng lô phải ẩn báo cáo.

### Mốc 4 · Đánh giá VNPT bằng phản hồi mô phỏng

Chạy `npx vitest run tests/vnpt.test.ts tests/vnptCase.test.ts tests/vnptTrial.test.ts tests/evaluationScores.test.ts`. Kiểm tra 89 và 90 quyết định, chủ nhóm và người duyệt, sai cấu hình, đổi phiên bản bot, hai lần gửi cùng chỉ số, chờ 60 giây, lỗi nhà cung cấp, đăng xuất và dừng trong lúc chờ. Ca nguy hiểm phải dừng lô. Chạy bản dựng mới trước `npm run e2e -- e2e/trials.spec.ts`. Trình duyệt mô phỏng hộp thoại gửi riêng, sau đó làm mất phản hồi của một lệnh dừng đã ghi và kiểm tra tab còn lại ẩn điểm.

### Mốc 4 · Độ trễ và bảng kê VNPT

Chạy `npx vitest run tests/vnptTrial.test.ts tests/dr.test.ts` rồi thử trình duyệt trên bản dựng mới. Kiểm tra số đo bằng 0, lỗi có thời gian, lượt thiếu số đo, trung vị và P90. Thử quyền người duyệt, sửa trên tab cũ, gửi lại cùng dữ liệu, dừng lô và phục hồi sang nhóm khác. Trên màn hình 375 px, thử bảng kê giả 12.000 đồng cho 24 lượt trong 30 hồ sơ. Kỳ vọng 400 đồng mỗi hồ sơ và 500 đồng mỗi lượt tính phí.

### Mốc 6 · Mất toàn bộ kho nguồn

Chạy `npx vitest run tests/sourceLoss.test.ts --reporter=verbose` trên Node 24. Ca kiểm thử tạo kho tạm, bật khóa pilot, tạo ba phiếu và hai bản sao ở hai thời điểm. Thử ngưỡng quá hạn bằng đồng hồ tiến một giờ. Chép bản cũ sang tên mới để xác minh không thể dùng tên làm căn cứ về độ mới. Sau đó xóa kho tạm nguồn, làm hỏng thế hệ mới, kiểm tra cảnh báo và dùng thế hệ trước để phục hồi riêng. Kiểm tra lại khóa pilot, từ chối phiên cũ, đối chiếu mã phiếu và tạo một phiếu mới. Lần cuối làm hỏng cả hai bản để bảo đảm không báo đạt.

Lần chạy đơn lẻ ngày 24/12/2026 trên Windows ghi nhận 3.187 ms từ trước khi mô phỏng mất kho đến khi có thể ghi phiếu mới, gồm thời gian kiểm tra bản sao và đối chiếu. Bản dùng được bắt đầu chụp 9.537 ms trước sự cố. Khôi phục đúng 1 phiếu và nhận diện 2 phiếu thiếu so với danh mục đã biết. Các phiếu thiếu chưa được tái tạo. Không suy ra RTO hoặc RPO cam kết cho Vercel. Chưa đo thời gian con người phát hiện sự cố, cấp quyền và đối chiếu dữ liệu bên ngoài.

Máy chủ Playwright dùng cổng loopback 43173, 43174, 43175, 4174, 4175, 4176 và 43180. Nếu cổng đang bận, không dùng lại máy chủ của ứng dụng khác.

### Mốc 6 · Đối chiếu hai đích khi mất nguồn

Bài thử hiện tại mở rộng ca một đích ở trên. Chạy `npx vitest run tests/sourceLoss.test.ts --reporter=verbose`. Một tiến trình riêng theo dõi SQLite trong ba lượt. Nó chụp khi có hai phiếu, phát hiện phiếu thứ ba và tạo thêm một thế hệ. Chờ xác minh hoàn tất trước khi xóa nguồn và làm hỏng bản mới nhất của đích chính. Phục hồi hai bản vào hai nhóm riêng. So từng mã, nội dung, vai trò và lịch sử, kiểm tra khóa chia sẻ, từ chối phiên cũ, rồi ghi một phiếu mới.

Lần chạy đơn lẻ trên Windows ngày 24/12/2026 mất 6.465 ms cho cả hai lượt phục hồi và lần ghi mới. Bản chính còn dùng được bắt đầu chụp 19.165 ms trước sự cố và chỉ có 1/3 phiếu. Bản theo dõi bắt đầu chụp 3.289 ms trước sự cố, có 3/3 phiếu với mã duy nhất và mất 0 phiếu. Cả hai đích là thư mục tạm trên cùng máy. Đây là kết quả có điều kiện, chưa thử mất ổ đĩa, mất nguồn trước khi sao lưu xong hoặc Blob thật.

Chạy `npx vitest run tests/watchLoop.test.ts tests/watchSource.test.ts tests/drBlob.test.ts` để kiểm tra giao dịch SQLite, tệp liên kết, khóa ghi ngắn và dài, lỗi nhà cung cấp giả lập, đổi phiên bản trong lần chụp, bản quá hạn và thay đổi đúng lượt cuối. Trên Windows không tạo được liên kết tượng trưng cho tệp thì dùng junction để thử từ chối đường dẫn.

## J05 · Chứng nhận sau khi rời nhóm

Chạy tests/portableReceipt.test.ts, e2e/workspace.spec.ts và e2e/savedProfile.spec.ts. Với nhóm giả lập, cấp quyền hai vai trò, xuất lô ký riêng, xóa thành viên rồi kiểm tra tệp khi ngắt mạng. Mở lại một mục vừa tách, kiểm tra chữ ký và bảo đảm không còn vai trò kia. Sửa phiên bản phải xóa hồ sơ và báo lỗi. Không cho tách tệp ký chung hay chưa ký.

## C01–C02 · Lịch cá nhân 2D và 3D

Chạy tests/activitySummary.test.ts với ngày nhuận, cùng kết quả qua hai tháng, dữ liệu khác năm và thay đổi phạm vi. Chạy e2e/profileTerrain.spec.ts trên nhóm cục bộ. Kiểm tra chọn ngày từ lưới phẳng khi đang ở 3D, đổi tháng, phím mũi tên, Home, End, bộ lọc, đổi năm và quay lại. Thử cả 320 px với nhãn tháng 10–12. Một kết quả lặp qua hai tháng được tính một lần trong từng tháng và một lần trong cả năm.

## Mốc 5 · Duyệt mở lại chia sẻ

Chạy tests/pilotDecision.test.ts, tests/statusPass.test.ts, tests/dr.test.ts và e2e/pilotDecision.spec.ts. Kiểm tra danh sách khi khóa, hết hạn đúng 24 giờ, tab cũ, hủy, từ chối, phê duyệt, mất quyền, thay người, phục hồi và quyền đã thu hồi. Dùng hai phiên tách biệt với đồng hồ người duyệt lệch hai ngày. Kiểm tra nhật ký hiển thị quyết định và phiên bản. Thử cả nhóm không có người duyệt.

## Mốc 5 · Phê duyệt qua tổ chức

npm run check giới hạn ba tiến trình Vitest để tránh tranh chấp CPU và tệp SQLite khi chạy đồng thời. Giữ nguyên thời hạn từng ca. Kiểm tra tests/federation.test.ts với người duyệt cục bộ, người được chỉ định muộn, cấu hình sai, mã nhóm thiếu hoặc xung đột. tests/dr.test.ts kiểm tra bản phục hồi khi mất cấu hình và thiết lập lại nhóm đích. e2e/organization.spec.ts thử nâng cấp khóa cũ, chuyển vai trò, đăng nhập lại qua nhà cung cấp giả, duyệt trên di động và tra nhật ký OIDC.

## K04 · Điều kiện xác minh trên máy chủ

Chạy tests/dependencies.test.ts, tests/dr.test.ts và e2e/dependencies.spec.ts. Kiểm tra A chờ B và B chờ A, tài khoản chỉ xem A, điều kiện được mở lại trước thao tác xác minh, sửa từ tab cũ và giữ lịch lại cùng khung giờ. Kiểm tra không lộ mã hoặc tên B, không tăng hoạt động, gỡ liên kết hỏng không xóa cạnh đúng, bản sao có đích bị mất bị từ chối. Kịch bản trình duyệt chạy trên 43174.

Kiểm tra chuỗi hình thoi, hoàn tác khi ghi thất bại, bằng chứng nguồn hết hiệu lực và quyền chia sẻ sau lần duyệt mới trong tests/dependencies.test.ts, tests/feedSync.test.ts và e2e/dependencies.spec.ts.

## K04–K05 · Điều kiện đặt ca

Chạy tests/slotReplies.test.ts và e2e/dependencies.spec.ts. Kiểm tra chặn cả lượt có một phiếu thiếu điều kiện, giải phóng sức chứa khi điều kiện mất hiệu lực, không phục hồi ca đã trả, giữ giờ đã từ chối trên cùng phân công và ẩn chi tiết lịch khỏi tác giả.

## K05 · Thông báo hủy ca riêng tư

Chạy tests/slotReplies.test.ts, tests/dr.test.ts và e2e/scope.spec.ts. Kiểm tra ca bị hủy, đổi người, đặt lại cùng giờ, đọc thông báo từ tài khoản khác, khôi phục, hết giờ và trường hợp người duyệt tự từ chối.

## J05 · Thu hồi quyền khi rời nhóm

Chạy tests/offboarding.test.ts, tests/availability.test.ts và e2e/offboarding.spec.ts. Kiểm tra phiếu đã chia sẻ, chỉ cấp quyền xuất, chỉ xác nhận, tệp đã tải và lịch rảnh. Thử hạ quyền, vào lại và đổi vai trò hai lần từ tab khác trước khi xóa. Kiểm tra người xem không còn thấy chứng nhận sau khi tác giả mất quyền.

## Mốc 2 · Kiểm tra trước khi đổi quyền hoặc xóa thành viên

Kiểm tra e2e/api.spec.ts với cả sáu tổ hợp thiếu dữ liệu đối chiếu khi xóa và đổi vai trò. Trong e2e/offboarding.spec.ts, cắt phản hồi sau khi máy chủ ghi thành công, kiểm tra danh sách tải lại và đếm đúng một lệnh ghi. Trong tests/replicas.test.ts, thử thêm phiếu đồng thời với thay đổi thành viên. Kiểm tra xung đột lưu trữ và từ chối lệnh cũ khi gửi lại.

## Đối chiếu kết quả theo hồ sơ

Bài smoke kiểm tra tổng luồng, từng ô hàng đầu, lọc thành viên và màn hình 320 px. Bài trials so khớp ma trận bất đối xứng với kết quả từng ca giả lập, kiểm tra mẫu số 0 hiển thị dấu gạch ngang và giữ nguyên mốc so sánh khi thêm bot. Bài dr kiểm tra khôi phục lịch sử có câu trả lời thiếu an toàn.

## Mốc 3 · Đối chiếu từng mã nguồn

Chạy tests/feedSync.test.ts và e2e/feeds.spec.ts. So sánh từng mã trước và sau phát lại với tổng bốn nhóm. Kiểm tra lọc rỗng, bỏ lọc, tải lại, bản 4 đủ 48 mã, lỗi trang cuối giữ nguyên lần lấy trước và nhập JSON sau đó không sửa kết quả cũ. Kiểm tra quyền khi đổi vai trò, khôi phục và bản dữ liệu cũ chưa có chi tiết.

## Mốc 4 · Độ nhạy của kết quả duyệt có hỗ trợ

Chạy tests/pairedTrial.test.ts, tests/trials.test.ts và e2e/trials.spec.ts. Kiểm tra mẫu đảo thứ tự, đúng sát ngưỡng, chênh nửa mili giây, thiếu hàng đợi, trung vị thủ công bằng 0 và trường hợp chỉ có một ca thay đổi. Đổi vai trò, bộ dữ liệu và dừng lô để kiểm tra bảng chỉ hiện cho chủ nhóm ở bộ đánh giá khi đủ điều kiện.

## Mốc 2 · Gỡ quyền người duyệt

Dùng tests/offboarding.test.ts, tests/pilotDecision.test.ts, tests/federation.test.ts và e2e/offboarding.spec.ts, e2e/pilotDecision.spec.ts, e2e/trials.spec.ts. Để tab Thành viên mở trong lúc người duyệt gửi phiếu kín hoặc nhận ca. Thử lệnh cũ cho cả người đó và người khác. Kiểm tra lỗi 409, không mất phiên hay phiếu. Đổi người duyệt của tổ chức, giữ nguyên tổng số người đủ quyền. Kiểm tra yêu cầu mở khóa hết hạn, nhãn đã khóa và ca đã dừng.

## Mốc 2 · Khôi phục trên nhiều thiết bị

Chạy tests/accountRecovery.test.ts, tests/mfa.test.ts, tests/federation.test.ts và e2e/recovery.spec.ts, e2e/mfa.spec.ts. Thử xoay hai mã cùng hạn, thu hồi từ màn hình cũ, thay mã trong lúc thiết bị khác bắt đầu thiết lập xác thực hai bước và trường hợp mã hết hạn. Kiểm tra lệnh cũ không ghi nhật ký thành công hoặc tiêu thụ OTP hợp lệ. Mô phỏng đồng hồ trình duyệt chạy trước 35 ngày. Tắt ảnh, video và trace trong các bài thử này.

## T4 · Mô phỏng ngưỡng duyệt SOP

Chạy tests/authority.test.ts và e2e/authority.spec.ts. Kiểm tra quyền xem, phạm vi dự án, tác giả, tranh chấp, hạn quyền, đếm một lần, số tiền thiếu, ngưỡng 0 và hai phép so sánh tại biên. Thử lọc ở 320, 375 và 1220 px. Kiểm tra thao tác mô phỏng không đổi người nhận phiếu và quy tắc thu hồi vẫn chặn quyết định.

## T4 · Ca duyệt theo từng phương án SOP

Kiểm tra authority.test.ts, scheduleSlot.test.ts và authority.spec.ts. Thử quyền hết đúng cuối ca và sớm hơn 1 ms, hai lịch không giao nhau, người chính tạm dừng, người bổ sung chưa khai báo, lịch bị chiếm ở dự án khác, giờ từ chối, ca đang diễn ra và điều kiện chặn. Đối chiếu mỗi thanh với tổng phiếu, lọc theo kết quả sau và kiểm tra không phát sinh lịch mới.

## T4 · Lịch toàn nhóm

Chạy planSop.test.ts, simulateSop.test.ts và authority.spec.ts. So 80 bộ nhỏ với thuật toán vét cạn, đảo thứ tự đầu vào, kiểm tra giới hạn tìm kiếm và lưu ứng viên, lịch ghim, không xếp trùng, quyền chủ nhóm, dữ liệu cũ, nội dung tệp SQLite trước và sau yêu cầu. Trên giao diện thử thay đổi ngưỡng, chuyển bộ lọc, kiểm tra phiếu thiếu số tiền và hai dự án dùng chung một cặp người.

## T4 · Giữ lịch nhóm và duyệt hai người

Chạy tests/simulateSop.test.ts, tests/dr.test.ts và e2e/teamSop.spec.ts trên cổng 43176. Thử đổi lịch sau mô phỏng, gửi lại, lỗi giữa lượt, thu hồi vai trò, thay hạn mức, đặt chỗ trùng người thứ hai, hủy sau xác nhận, hết ca, đặt lại và khôi phục bản sao. Quan sát nút xác minh chính trước và sau lượt xác nhận thứ hai. Kiểm tra lịch độc lập vẫn nguyên sau khi hoàn thành ca đôi.

## T4 · Đổi ca khi người thứ hai từ chối

Trong simulateSop.test.ts kiểm tra sai người, sai mã, ca đã bắt đầu, phiếu đã xác nhận, thay vai trò, người thay thế và thông báo hủy. Trong dr.test.ts kiểm tra xóa dữ liệu loại trừ. Trong e2e/teamSop.spec.ts thử hủy hộp xác nhận, từ chối thật, đặt lại sau 30 phút, kiểm tra cả hai lần hết hạn khi mất mạng, rồi duyệt với lịch mới.

## Biểu đồ tháng và thời gian xử lý

Kiểm tra tổng 60 cột trong Team bằng 892 bản ghi demo đã duyệt. Kiểm tra thời gian phản hồi theo vai trò. Các kiểm thử snapshotCache dùng Blob mô phỏng để đếm GET, kiểm tra đổi phiên bản, thu hồi phiên, hết hạn, xung đột ghi và phục hồi độc lập.

## Đối soát trên hai tiến trình Node

Chạy `npm run load:processes` trên Node 24.22.3. CI chạy bản nhỏ với một nhóm, bốn người ghi, hai vòng và một chủ nhóm. Chạy bản 200 phiên trong PowerShell riêng bằng các lệnh sau.

```powershell
$env:CURNUL_GROUPS='10'
$env:CURNUL_WRITERS='19'
$env:CURNUL_ROUNDS='3'
$env:CURNUL_BLOB_DELAY_MS='2'
npm run load:processes
```

Mỗi cấu hình dùng một cặp tiến trình mới, mỗi tiến trình có hàng đợi, SQLite tạm và bộ nhớ đệm riêng. Tiến trình cha giữ kho mô phỏng trong RAM. Mỗi yêu cầu kho chờ theo hẹn giờ 2 ms trước xử lý. Độ trễ thực tế còn phụ thuộc hệ điều hành. Dịch vụ thật xử lý yêu cầu qua IPC, không qua HTTP. Bài đo chạy tắt rồi bật bộ nhớ đệm, không cố định lịch CPU hay khoảng chờ ngẫu nhiên khi xung đột.

Trước khi bấm giờ, đọc trạng thái ngay sau khi đăng ký nhóm đầu tiên trên cả hai tiến trình. Mỗi bên phải kiểm tra HEAD hai lần. Chỉ tiến trình vừa ghi ở chế độ bật mới được bỏ qua GET. Lần ghi đầu của mỗi nhóm trong phép đo phải chờ tiến trình kia đến cùng phiên bản, tối đa 5 giây. Thời gian này tính vào phép đo. Mỗi vòng tạo phiếu đồng thời, phát lại cùng mã trên tiến trình còn lại rồi đọc trạng thái. Chỉ thử lại ở trình đo khi máy chủ báo ghi có điều kiện đã bị từ chối, tối đa ba lần.

Thời gian tính từ lúc giao yêu cầu cho tiến trình đến khi kiểm tra kết quả, gồm thử lại, loại trừ tạo tài khoản và kiểm kê cuối. Sau đo, chủ nhóm lấy cả hai bản để đối chiếu mã thành viên, vai trò, mã phiếu gốc, tác giả, nguồn và lịch sử chỉ có một sự kiện tạo. Dừng nếu số lần ghi thành công khác số phiếu dự kiến. Giá trị uploadBytes tính cả lần ghi bị từ chối, downloadBytes chỉ tính dữ liệu GET. Không dùng các số này làm hóa đơn hay cam kết thời gian phản hồi.

[Kết quả ngày 24/12/2026](../bench/process-results.json) trên Windows. Mỗi cấu hình có 1.710 thao tác, gồm 570 lần tạo, 570 lần phát lại và 570 lần đọc. Cả hai trả đúng 570 phiếu, không có lỗi cuối. Có tác vụ kiểm thử khác trên cùng máy trong thời gian chạy.

| Bộ đệm | GET | Byte tải về | Ghi bị từ chối | Thử lại máy chủ | Thử lại phía gọi | p50 (ms) | p90 (ms) | p90 hàng đợi (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Tắt | 1802 | 218845184 | 87 | 92 | 0 | 285,64 | 947,88 | 866,12 |
| Bật | 673 | 83390464 | 66 | 66 | 0 | 207,45 | 660,34 | 595,52 |

Lượng tải xuống giảm 61,90% trong cặp đo này. Số lượt thử lại bao gồm cả những lần phát hiện bản thay đổi khi đọc. Tranh chấp và tải nền khác nhau, nên không thể quy toàn bộ biến động p90 cho bộ đệm.

## Khi gỡ thành viên

Chạy `npx vitest run tests/retirement.test.ts tests/federation.test.ts tests/dr.test.ts`. So sánh tệp SQLite hiện tại trước và sau, kiểm tra cả hai phiên, đăng nhập lại, giữ tác giả, giữ tên, quét dữ liệu cũ, hạn mức 50 và phục hồi qua công cụ dòng lệnh. Thử gỡ định danh liên kết khi vượt ngưỡng ghi thông thường. Kiểm tra cùng định danh không được tự tạo lại khi tên ở nhà cung cấp đổi.

## Đối chiếu hộp thư sau khi nhập

Chạy `npx vitest run tests/feeds.test.ts tests/feedSync.test.ts` và `npx playwright test e2e/feeds.spec.ts` sau khi dựng web. Máy chủ xem thử trả 503 hai lần cho SOP bản 1 và trang cuối bản 4, một lần cho ticket bản 2. Kiểm tra trường hợp hết hạn khi đợi thử lại, phản hồi có Retry-After, trang thay đổi byte và mã không có bản hiện tại. Kiểm tra hai tab, bộ lọc và độ rộng 320, 375, 1220 px.

## Đối chiếu hai bản sao

Chạy `npx vitest run tests/archiveComparison.test.ts tests/dr.test.ts tests/sourceLoss.test.ts`. Dùng hai tệp đã mã hóa, thử đảo thứ tự, nhầm môi trường, cắt ngắn một trong hai bản và kiểm tra không có mã tài khoản, tên hoặc nội dung phiếu ở đầu ra. Trong diễn tập mất nguồn, bản dự phòng cũ thiếu hai trong ba phiếu. So với bản theo dõi sau cùng, kỳ vọng một phiếu trùng và hai phiếu có thêm. Đảm bảo không tạo lại thư mục nguồn.

## Bảng hoạt động và đối chiếu lịch sử

Chạy tests/witness.test.ts và tests/witnessDr.test.ts với dữ liệu giả. Sau khi mất nguồn, so bản sao một phiếu với sổ ba phiếu và một lời mời bổ sung. Kỳ vọng thiếu hai sự kiện công việc và một sự kiện truy cập. Kiểm tra sai khóa, bắt kịp và sổ bị cắt rỗng. Trong e2e/smoke.spec.ts, kiểm tra lọc theo nghiệp vụ, kết quả rỗng, tổng trước và sau lọc, đặt lại và chiều rộng 320 px.

## K06 · Rà phiếu đang hiển thị

Chạy tests/privacy.test.ts, tests/privacyInventory.test.ts và e2e/privacy.spec.ts. Trình duyệt nhận phiếu mô phỏng có địa chỉ email trong bằng chứng và khóa mẫu trong lịch sử. Kiểm tra kết quả 1/1, hai nhãn cảnh báo, không lặp nội dung trong báo cáo, không gửi yêu cầu khi mở, chuyển tiêu điểm chính xác ở 320 px. Sau khi tải lại dữ liệu sạch chỉ còn một báo cáo với kết quả 0/1. Kiểm thử riêng xác nhận máy chủ từ chối ba mẫu mới với HTTP 422. Đây là ca hồi quy công khai, chưa phải phép đo độ chính xác độc lập.

## K06 · Đo báo nhầm và bỏ sót

Ba tác nhân cùng loại mô hình tạo ba bộ riêng bằng dữ liệu giả, không đọc mã nhận diện. Nhãn do mô hình đặt, chưa có chuyên gia độc lập thẩm định. Đơn vị đo là câu. Một câu có thể có nhiều nhãn. Đúng toàn bộ yêu cầu tập nhãn trùng khớp. Một cảnh báo sai loại trên câu nhạy cảm vẫn được tính phát hiện trong cột nhị phân. Tỷ lệ không có mẫu số được ghi null.

| Bộ và thời điểm | Phát hiện | Bỏ sót | Báo nhầm trên câu sạch | Đúng toàn bộ |
| --- | ---: | ---: | ---: | ---: |
| 86 câu ở 90bd426 | 48/56 | 8 | 5/30 | 69/86 |
| 60 câu ở 90bd426 | 36/42 | 6 | 1/18 | 52/60 |
| 60 câu sau điều chỉnh trên 86 câu | 37/42 | 5 | 1/18 | 54/60 |
| 72 câu ở 90bd426 | 44/48 | 4 | 0/24 | 65/72 |
| 72 câu khi chưa xem đáp án | 46/48 | 2 | 1/24 | 68/72 |
| 86 câu sau sửa | 56/56 | 0 | 5/30 | 81/86 |
| 60 câu sau sửa | 42/42 | 0 | 1/18 | 59/60 |
| 72 câu sau sửa | 48/48 | 0 | 0/24 | 72/72 |

Bản thử đầu trên 72 câu bỏ sót nhãn hạn chế phân phối, cách viết tắt số hộ chiếu và một nhãn cấm phổ biến trong câu đã nhận ra email. Một câu hướng dẫn phân loại bị chặn nhầm. Đã sửa sau khi xem kết quả. Các số cuối chỉ chứng minh hồi quy trên mẫu công khai. Vẫn có sáu cảnh báo nhầm trên 72 câu sạch gộp từ ba bộ, gồm mã công việc, số tiền, mã lô và ví dụ đuôi email.

Chạy `npm run evaluate:privacy` để đo bản hiện hành. Tái hiện lần đo 72 câu đầu trên Node 24 tại thư mục gốc bằng lệnh sau.

```sh
node --input-type=module -e "import {privacyFindings} from './bench/privacy-first-validation.ts'; import {scorePrivacy} from './bench/privacyScore.ts'; import {readFileSync} from 'node:fs'; console.log(scorePrivacy(JSON.parse(readFileSync('bench/privacy-validation.json','utf8')),privacyFindings))"
```

Bản thử lưu theo SHA-256 của UTF-8 xuống dòng LF là `6ab956a4a9291e207308f1f2e29ccbd74c6b17819519f5c134dc768031a3a78a`. Kiểm thử tests/privacyBenchmark.test.ts chặn tăng số bỏ sót, tăng báo nhầm hoặc giảm số câu đúng toàn bộ trên từng bộ. Các ngưỡng này là mốc hồi quy, chưa phải tiêu chuẩn phát hành.

## K06 · Rà phiên bản lưu trên máy chủ

Chạy tests/revisionPrivacy.test.ts, tests/simulateSop.test.ts và e2e/privacy.spec.ts. Kiểm tra quyền ba vai trò ngoài chủ nhóm, đăng xuất, sai ràng buộc phiên, đầu vào thừa, nội dung cũ bị thay thế, trùng phiên bản, bản thiếu và bản hỏng. Ba phiếu có năm bản hợp lệ cho kết quả hai phiếu và ba bản có cảnh báo. Kiểm tra byte SQLite trước và sau khi rà, kể cả lịch cũ cần sửa. Trình duyệt thử lệnh thật trên một phiếu sạch và mô phỏng phản hồi thiếu dữ liệu cùng lỗi máy chủ, kiểm tra xóa báo cáo cũ và chiều rộng 320 px.

## K06 · Theo dõi cảnh báo từng phiên bản

tests/privacyCases.test.ts kiểm tra quyền, đầu vào, cảnh báo trùng loại, ràng buộc phiên, thay nội dung cùng số phiên bản, phát lại quyết định và thay đổi đồng thời. tests/dr.test.ts kiểm tra bản phục hồi giữ nội dung cũ và không mang theo quyết định của chủ trước. e2e/privacyCases.spec.ts nối trình duyệt với dịch vụ execute qua CSDL giả tạm thời. Kiểm tra phiên bản đầu có email, phiên bản sau sạch, thay đổi trạng thái qua tải lại, giữ số cảnh báo khi đánh dấu nhầm, mở đúng phiếu ở 320 px và mất phản hồi 503 sau khi ghi. Không đưa dữ liệu lịch sử vào ảnh hoặc nhật ký.

## Tổng quan nhóm · Luồng và bảng hoạt động

Dùng dữ liệu demo mặc định. Chuyển từ Tuần sang Luồng. Hai phía phải cùng có 895 đóng góp. Chọn Đối soát, cộng số liệu theo vai trò phải được 230. Chọn Duyệt, tổng phía nghiệp vụ phải là 1. Escape bỏ chọn. Dùng Tab, Enter và Space để thao tác. Kiểm tra cả hai ngôn ngữ ở 320 và 1280 px. Đổi thứ tự cột Đóng góp hai lần, giữ nguyên năm bản ghi và thử mở chi tiết sau khi sắp xếp.

## K06 · Giao tác giả kiểm tra cảnh báo

tests/privacyHandoff.test.ts kiểm tra vai trò, phiên khác, sửa phiếu, thay nội dung cùng số phiên bản, rút yêu cầu, gỡ rồi thêm lại thành viên dự án và CSDL trước thời có cột project_scope. e2e/privacyCases.spec.ts dùng hai phiên giả trên cùng kho tạm. Kiểm tra tác giả mở phiếu, xác nhận một lần, nhận lỗi 503 sau khi máy chủ đã ghi và thấy trạng thái chờ duyệt sau khi tải lại tự động. Chủ nhóm đóng, số cảnh báo giữ nguyên và yêu cầu biến mất khi tác giả tải lại. Không chèn nội dung nhạy cảm giả vào môi trường thật.

Chạy `npx vitest run bench/privacyTasks.test.ts --reporter=verbose` trên Node 24.22.3, Windows, SQLite trong bộ nhớ. Bỏ một lần làm nóng rồi lấy 20 mẫu cho mỗi tình huống. Với 384 phiếu và 3.072 phiên bản giả lập, dung lượng sau giao là 3.727.360 byte. Trung vị và P90 lần lượt là 0,20 và 0,25 ms khi chưa giao, 106,90 và 120,50 ms khi mỗi phiếu có một yêu cầu cho cùng tác giả, 82,39 và 87,70 ms khi chủ nhóm rà toàn bộ. Thời gian chỉ tính bước dựng danh sách sau khi có tập phiếu. Chưa tính xác thực, I/O mạng, Blob, tải đồng thời hoặc toàn bộ API. Đo lại trên hạ tầng đích trước khi đặt ngưỡng.

## K06 · Hạn kiểm tra cảnh báo

tests/privacyHandoff.test.ts kiểm tra ba mốc, không đặt hạn, dữ liệu sai kiểu, ngày tự đặt, giới hạn số nguyên SQLite, ràng buộc phiên, xác nhận muộn, thu hồi quyền và chuyển cấu trúc cũ. tests/dr.test.ts khôi phục cả hai biến thể của bảng. e2e/privacyCases.spec.ts dùng hai cảnh báo trên ba phiên bản, đặt 48 giờ và 24 giờ theo thứ tự ngược với hạn. Giả lập đồng hồ thiết bị nhanh hai giờ, xác minh lọc đúng một yêu cầu sau khi qua hạn, mất phản hồi khi xác nhận và mở lại yêu cầu còn lại.

## Một tài khoản demo, nhiều không gian

tests/demoSpaces.test.ts và e2e/demoAccount.spec.ts kiểm tra lịch cá nhân, thành viên, dữ liệu giả, thêm và đặt lại theo không gian, lọc ngày, phân công và thu hồi, hai thẻ cùng mở, cùng với điều hướng tiếng Việt ở 320 px. e2e/smoke.spec.ts tiếp tục chạy toàn bộ nghiệp vụ cũ ở #demo/company. Kiểm tra khác biệt giữa lịch của Gia Bình với tổng cả nhóm trước khi trình diễn.

## Đăng nhập một tài khoản vào nhiều nhóm

tests/orgScopes.test.ts kiểm tra giới hạn cấu hình, vai trò, phiên, người duyệt, thay thế người trùng tên và thu hồi riêng từng nhóm. e2e/organization.spec.ts dùng nhà cung cấp giả lập, đổi giữa hai nhóm, kiểm tra mã lạ, gỡ nhóm trong lúc chuyển hướng, từ chối yêu cầu mang phiên cũ và kiểm tra lại vai trò khi quay về.

## Chuyển nhóm trong phiên OIDC

tests/orgScopes.test.ts kiểm tra thời hạn, cạnh tranh khi dùng cùng một phiên, tài khoản bị gỡ và quyền mới khi quay lại. e2e/organization.spec.ts mở hai thẻ, hủy rồi xác nhận chuyển nhóm, kiểm tra bản nháp, thử mã chưa cấp và làm hỏng nội dung phản hồi sau khi nhận cookie. Kiểm tra chỉ gửi một lần, không gọi lại nhà cung cấp và cả hai thẻ đọc đúng nhóm. Giữ lại phản hồi thành công cho đến khi thẻ thứ hai dùng phiên đã thu hồi. Khi trả cookie, cả hai thẻ phải thấy nhóm đích. Khi mất cả cookie, cả hai thẻ phải về đăng nhập. tests/transport.test.ts kiểm tra máy chủ giữ lại dữ liệu và cookie khi thời hạn còn dưới một giây.

Chạy `npx vitest run tests/switchStorage.test.ts tests/queue.test.ts`. Blob giả lập từ chối ghi theo ETag, đổi quyền, gỡ tài khoản hoặc thu hồi phiên giữa hai lần đọc. Kiểm tra đúng một lần ra và vào khi thành công, phiên khác nguyên vẹn nếu quyền không đổi, không trả thông tin nguồn trong kết quả đích. Mỗi kho thử tối đa bốn lần. Mất phản hồi trước hoặc sau ghi không được tự gửi lại. Sau khi chờ 10 giây và xử lý nguồn 13 giây, kho đích chỉ còn một giây. Kiểm tra cả thời hạn khi đang xếp hàng và khi hàng trống.

Trên d41c85a, cùng hai tệp kiểm thử cho 7 ca lỗi và 13 ca đạt. Bài thử tải riêng trên d41c85a dùng CURNUL_GROUPS=10, CURNUL_WRITERS=6, CURNUL_ROUNDS=3 với npm run load:processes. Mỗi chế độ cache giữ đủ 180 bản ghi sau 540 yêu cầu. P90 tắt/bật là 391,31/489,90 ms. Chromium chạy organization.spec.ts 10 lần liên tiếp với một worker và không retry, cả 10 đạt. Các số này chỉ áp dụng cho môi trường giả lập.

Chạy thêm `npx vitest run tests/blobTransport.test.ts` với SDK đã khóa trong package-lock và fetch giả. Trên bản cũ, mất phản hồi sau ghi dẫn tới ba PUT theo các ETag v1, v1, v2. Yêu cầu mới là một PUT, một lần tăng và báo lỗi chưa xác định kết quả. Khi kho thực sự từ chối lượt đầu bằng HTTP 412, cần hai PUT dùng v1 rồi v2 và chỉ tăng một lần.

Lần hồi quy đầu báo CONFLICT khi dựng lịch sử đánh giá để thử khôi phục (tests/dr.test.ts). Máy chủ phát hiện thời điểm gửi sớm hơn mốc đã lưu. Ca dựng lịch sử dùng đồng hồ tăng dần riêng, khôi phục sau kiểm thử. Giữ hai ca từ chối đồng hồ chạy lùi trong tests/trials.test.ts.

Bản sửa ngày 24/12 đạt 778 kiểm thử, build, 50 ca Chromium và load:processes mặc định ở hai chế độ cache. Kiểm toán độc lập chạy lại 97 ca trong 9 tệp, build, một ca OIDC Chromium và mô phỏng mất phản hồi qua SDK. Chưa chạy trên kho Blob thật.

## Buộc thành viên đăng xuất

tests/memberSessions.test.ts kiểm tra hai phiên cùng người, một phiên khác thay thế khi số lượng giữ nguyên, sai vai trò, phiên chủ nhóm khác, thu hồi trong một nhóm OIDC, giữ lịch duyệt, giữ TOTP đã bật và mã khôi phục, hủy thiết lập dở dang. e2e/memberSessions.spec.ts kiểm tra dùng Enter rồi hủy, xung đột 409, xác nhận lại, đăng nhập lại và mất phản hồi sau khi máy chủ đã ghi. Đếm cả yêu cầu và sự kiện để phát hiện gửi trùng.

Kiểm tra thẻ thành viên trên Chromium với vi-VN và en-US ở 320, 375, 768, 1024 và 1440 px. Không tràn ngang, không ghi nhận lỗi console. Chưa kiểm tra thiết bị thật hoặc trình đọc màn hình.

Kiểm toán phát hiện phiên đã hết hạn vẫn có thể tạo sự kiện đăng xuất. Bản sửa kiểm tra cùng mốc thời gian khi xác nhận và xóa. Thử đúng thời điểm hết hạn, lùi đồng hồ sau khi dọn phiên và khôi phục danh sách OIDC sau tạm dừng. Cả 784 kiểm thử, build, 51 ca Chromium và bài tải đa tiến trình mặc định đạt cục bộ. Kiểm toán viên kiểm tra lại 6 ca dịch vụ và 2 ca Chromium riêng.

### Tải tổng hợp ngày 24/12/2026

Trên 6c0465d, load:local đo P90 130,03 ms với một nhóm và 1.048,57 ms với mười nhóm, không lỗi. Trên bản thử thu hồi phiên trước khi sửa nhật ký hết hạn, load:replicas chạy hai bản sao dùng Blob giả lập, 10 nhóm × 19 người ghi × 5 vòng. Đủ 950 phiếu sau 2.850 thao tác, 290 lần ghi bị từ chối có điều kiện, 280 lần thử lại nội bộ và 10 lần từ máy khách, không lỗi cuối. P90 toàn bộ 2.893,01 ms, riêng tạo phiếu 5.639,16 ms. Các công việc khác cùng chạy trên máy, không dùng các số này làm cam kết độ trễ hoặc so trực tiếp hai kiến trúc.

## Thời gian chờ của adapter VNPT

Chạy `npx vitest run tests/vnptDeadline.test.ts tests/vnpt.test.ts tests/vnptCase.test.ts`. Dùng đồng hồ giả và chặn fetch toàn cục. Kiểm tra cả mẫu cố định và hồ sơ SOP khi bộ gửi bỏ qua tín hiệu hủy, nhận phản hồi muộn, đang đọc thì luồng ngừng, quá kích thước, sai kiểu nội dung hoặc thao tác hủy không kết thúc. Kiểm tra ở 7.999 ms và 8.000 ms. Không trả nội dung thô hoặc tự gọi lần hai. Trước sửa 14/16 ca mới lỗi, sau sửa cả ba tệp đạt 27/27. Đây là kiểm tra hành vi của Curnul.

Bản tích hợp ngày 24/12 đạt 800 kiểm thử, build, 51 ca Chromium và load:processes mặc định với cache bật và tắt. Kiểm toán adapter độc lập trên nền 6c0465d đã chạy 41 ca liên quan, kiểm tra biên 64 KiB và ba tình huống treo bằng đồng hồ thật với bộ gửi giả. Ghi nhận 8.003–8.007 ms, mỗi tình huống đúng một lần gửi. Đã chạy thử kịch bản trong HANDOFF bằng hai tài khoản giả độc lập, từ mô phỏng 224/895 đến hồ sơ có một phiếu đã xác nhận và thu hồi phiên.

## Phục hồi sau khi thu hồi quyền

Chạy `npx vitest run tests/witness.test.ts tests/witnessDr.test.ts tests/dr.test.ts` bằng Node 24. Chụp bản sao trước và sau khi gỡ người duyệt, rồi mô phỏng mất kho nguồn. Bản trước phải trả mã 2 vì thiếu một sự kiện truy cập, dù lịch sử công việc vẫn khớp. Bản sau phải tạo nhóm mới với một chủ nhóm hoạt động, không có phiên hoặc lời mời cũ, giữ cả sự kiện gỡ người và phục hồi.

Thử sổ chậm, cùng số sự kiện nhưng nội dung khác, thiếu sổ, sai khóa, sổ rỗng, mật khẩu trùng khóa và thư mục chồng lấn. Kiểm tra cả mã thoát và tệp được tạo. Thử riêng tình huống buộc đăng xuất nhưng giữ vai trò. Bản trước khi đăng xuất cũng phải bị chặn.

Ngày 24/12, chạy riêng năm ca mới trên 0278ceb cho bốn lỗi. Ca từ chối đầu vào đã trả đúng mã vì CLI cũ chưa nhận diện lệnh. Bản mới đạt 9/9 ca witnessDr, toàn bộ 805 kiểm thử, build, 51 ca Chromium và load:processes mặc định ở cả hai chế độ cache. Kiểm toán độc lập chạy 77 ca liên quan và hai bài riêng. Thay tệp ngay sau lần đọc đầu vẫn phục hồi đúng nội dung đã đối chiếu. Đường dẫn qua liên kết thư mục Windows vào khu vực lưu sổ bị từ chối. Chưa diễn tập với dữ liệu doanh nghiệp hoặc kho từ xa.

## K06 · Thay đổi riêng trong nhóm nhỏ

`tests/projectPrivacy.test.ts` cố định thời gian, dùng sáu tài khoản giả và giữ nguyên phân công. Khi chủ nhóm đổi hạn mức một người duyệt từ 300 lên 400, bản b65a4fe để lộ phiên bản từ 7 lên 8 trong sáu phản hồi. So sánh toàn bộ phản hồi trạng thái, hồ sơ và yêu cầu xuất phát lại trước và sau khi đổi hạn mức, rồi đổi lịch riêng. Giữ cả thông báo hủy lịch trong dữ liệu so sánh. Chủ nhóm và người được chỉnh phải thấy thay đổi, lệnh cũ của chủ nhóm phải bị từ chối.

`e2e/projects.spec.ts` kiểm tra phản hồi HTTP khi đổi vai trò. Người xem, thành viên và người duyệt không nhận phiên bản quản trị hoặc danh sách thành viên dự án. Chỉ dùng phiên bản của chủ nhóm khi hạ quyền.

## T10 và T11 · Đối chứng có và không có phiếu

- `tests/dependencyPath.test.ts` kiểm tra thứ tự, nhánh bằng nhau, dữ liệu thiếu, vòng và chuỗi 12.000 phiếu. Đây là thử thuật toán, chưa đo tốc độ dựng 12.000 thẻ trên trình duyệt.
- `e2e/dependencies.spec.ts` tạo A cần B và C, B cần D. Xác minh C và sửa E ngoài chuỗi. Tác giả A không nhận mã hay tên B và D. Chủ nhóm dùng Enter đến D, xác minh D chỉ mở B, xác minh B mới mở A. Kiểm tra thêm thu gọn và mở rộng năm phiếu.
- `tests/competitionMatrix.test.ts` đảo thứ tự các phiếu ở bài E và chạy bài F với danh sách phiếu trống. Thử khôi phục bước duyệt bằng người dự phòng, rồi đảo thứ tự hai bước đồng thời và kiểm tra số suất thiếu bằng 0, 1 và 2.

## Phục hồi · Kiểm tra trước khi đóng gói và khi kết thúc theo dõi

- `tests/dr.test.ts` tạo một lịch đang giữ, một thông báo hủy và một hạn mức. Đọc bản SQLite trong bản sao giả lập bằng khóa của ca thử, trước khi gọi phục hồi. Bản 0de0829 còn một dòng ở mỗi bảng. Yêu cầu cả ba bảng rỗng, toàn bộ lịch sử phiếu và nhật ký khớp, tệp nguồn không đổi. Thử phục hồi cả định dạng cũ có đủ ba loại dữ liệu.
- `tests/watchLoop.test.ts` thay tệp hoặc làm tệp biến mất trong lần đọc cuối, làm chậm bước đọc nguồn và kiểm tra tệp, thử đồng hồ lùi và đúng ngưỡng tuổi. Bảo đảm không chụp thêm để che lỗi, đóng nguồn đúng một lần. `tests/sourceLoss.test.ts` chạy tiến trình theo dõi thật với SQLite giả lập.

## Nghỉ việc · Một định danh trong 10 nhóm

`tests/organizationExit.test.ts` tạo mười kho SQLite, mỗi kho có chủ nhóm cục bộ, một người sắp rời nhóm với hai phiên và một người đối chứng. Dùng cùng định danh OIDC ở cả mười nơi, tên và quyền theo từng nhóm. Tạm dừng rồi khôi phục cấu hình để so sánh phiên đã bị buộc đăng xuất và phiên còn hiệu lực. Từ chối yêu cầu dùng dấu xác nhận cũ hoặc lấy từ nhóm khác.

Sau khi xóa tài khoản ở nhóm đầu, kiểm tra cả chín nhóm kia. Thử chuyển từ một phiên còn hiệu lực vào nhóm đã xóa. Lần chuyển bị từ chối, phiên nguồn dùng cho thao tác đó kết thúc và phiên khác không bị đổi. Từng chủ nhóm còn lại xóa đúng tài khoản trong thời gian tạm dừng. Sau khi cấp lại cấu hình, kiểm tra từng kho không có phiên của người bị xóa, liên kết đã nghỉ vẫn được ghi nhận, có đúng một sự kiện xóa, người đối chứng và chủ nhóm vẫn truy cập được.

Đây là phép thử dịch vụ dùng danh tính giả đã qua bước xác nhận. Phần chuyển hướng và xác nhận của nhà cung cấp được thử riêng trong `e2e/organization.spec.ts` với nhà cung cấp cục bộ.

Ngày 24/12/2026, ca Chromium này đạt 10/10 lượt liên tiếp với `--workers=1 --retries=0`. Khi tạm dừng đăng nhập, dùng bàn phím mở và hủy ba hộp thoại đổi vai trò, buộc đăng xuất và xóa ở 375, 768 và 1280 px trong hai ngôn ngữ. Khi cấu hình hoạt động trở lại, cảnh báo tạm dừng biến mất. Cả hai trạng thái đều nêu điều kiện đăng nhập lại vì cấu hình có thể thay đổi sau lần tải trang. Máy chủ giả lập chỉ lắng nghe trên máy thử.

## Bộ đọc phản hồi và phiên bản chấm VNPT

Chạy `npx vitest run tests/vnptJson.test.ts tests/vnptTrial.test.ts` với hàm gửi giả. Trên 6a35ae0, 28 trong 36 ca kiểm tra JSON mới không đạt. Tám ca đối chứng hợp lệ vẫn được nhận. Kiểm tra khóa trùng trong cấu hình, phần bao, thông tin phụ và câu trả lời trực tiếp hoặc dưới dạng chuỗi, kể cả tên khóa viết bằng mã Unicode. Thử số lẻ rất gần số nguyên ở dạng thập phân và số mũ.

Ca chấm điểm tạo một phản hồi có hai quyết định. Máy chủ phải giữ đúng một lượt lỗi, không lưu lời nhắn của nhà cung cấp và từ chối phát lại. Thêm 29 bản ghi giả trực tiếp vào SQLite để kiểm tra công thức. Trong 10 ca phát triển có nhãn thay đổi, kết quả phải là 9 phát hiện đúng và 1 ca chuyển người, vẫn tính ca này vào mẫu số. Không dùng các số này làm chất lượng VNPT. Thử riêng lịch sử v1 với cùng bot, hợp đồng và phiên bản mô hình để xác nhận v2 không ghép kết quả.
