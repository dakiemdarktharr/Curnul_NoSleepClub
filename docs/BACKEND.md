# Workspace có máy chủ · Curnul v5

Mở [không gian nhóm](https://curnul.vercel.app/#workspace) hoặc chạy Node 24, npm ci, npm run dev và mở /#workspace. Môi trường thử chỉ dùng tên giả, dữ liệu giả và mật khẩu mới dành riêng cho thử nghiệm. Không dùng hồ sơ nhân sự thật. Không nhập số tài khoản, tài liệu mật hoặc mã truy cập vào trường bằng chứng.

## Hai chế độ

Dashboard ở / dùng dữ liệu mẫu trong trình duyệt. Những vai trò giả lập ở đó không cấp quyền máy chủ. /#workspace gửi JSON POST cùng origin tới /api/workspace và chỉ dùng chủ thể trong phiên máy chủ. Dữ liệu không đồng bộ giữa hai chế độ. Tài khoản là tên thử trong một nhóm, chưa xác minh danh tính thật. Không có khôi phục mật khẩu qua email. Với tài khoản cục bộ, lưu mã nhóm, tên và mật khẩu ở nơi riêng.

## Thử nghiệm độc lập

1. Tạo nhóm, lưu mã nhóm. Vào Thành viên, chọn vai trò và tạo một mã mời sử dụng một lần trong 24 giờ. Trao mã qua kênh riêng được phép. Người nhận mở cửa sổ riêng tư ở /#workspace, chọn tham gia và đặt mật khẩu mới.
2. Thành viên gửi một bằng chứng giả. Chủ nhóm làm mới, kiểm tra lịch sử và gửi yêu cầu sửa. Thành viên gửi phiên bản khác. Thử xác nhận phiên bản cũ và kiểm tra trạng thái được từ chối.
3. Chủ nhóm hoặc người duyệt độc lập xác minh, cho phép xuất. Tác giả xác nhận và có thể tải JSON riêng. Chỉ khi chủ động chia sẻ, người xem trong nhóm mới thấy tên tác giả, mã vai trò và số phiên bản. Tệp tải từ Vercel production có chữ ký của Curnul cho dữ liệu giả lập. Không cấp URL công khai. Đóng quyền không thu hồi tệp đã tải.
4. Đổi quyền thành viên, mở tab cũ và thử thao tác sau đổi quyền. Kiểm tra phiên bị thu hồi. Khi xóa quyền truy cập hoặc chuyển thành người xem, máy chủ ngừng chia sẻ đóng góp của người đó trong giao dịch, giữ lịch sử. Trước khi mất quyền, nhân viên có thể tải các chứng nhận đã cấp trong mục Hồ sơ của tôi.

| Vai trò | Phạm vi |
|---|---|
| Owner | Quản lý mã mời và thành viên, xem 40 sự kiện quản trị gần nhất, thử VNPT khi đủ cấu hình. Không thể tự duyệt hoặc thêm owner thứ hai. |
| Reviewer | Xem phiếu của mình và phiếu đích danh được giao. Chỉ xác minh, cấp hoặc rút quyền xuất trên phiếu được giao của người khác. |
| Member | Tạo, xem, sửa, xác nhận và chia sẻ hồ sơ của mình theo điều kiện. |
| Viewer | Chỉ đọc trường chứng nhận đã được phép chia sẻ. Không đọc lịch sử nghiệp vụ, nguồn hoặc danh sách thành viên. |

## Luồng kỹ thuật

- [HTTP](../api/workspace.ts) chặn sai phương thức, loại nội dung và Origin. Cookie phiên 12 giờ, HttpOnly, SameSite Strict. HTTPS dùng tiền tố __Host- và Secure. Local HTTP dùng cookie riêng. [OWASP về phiên](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
- [Service](../server/service.ts) dùng scrypt Node với salt riêng, N=131072, r=8, p=1. Phiên và mã mời chỉ lưu dạng băm. Máy chủ lấy vai trò mới mỗi lần, xóa phiên khi đổi quyền. Mỗi thao tác cần khớp người và dấu phiên, quyết định trên hồ sơ cần đúng phiên bản và độ dài lịch sử. [Khuyến nghị scrypt](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
- [Work](../server/work.ts) lưu phiên bản, sự kiện và mã chống gửi trùng. Mỗi người có một bản ghi trên cùng nguồn và vai trò. Yêu cầu mới cùng mã nhưng đổi nội dung bị từ chối. Xem [kiểu dữ liệu](../shared/work.ts) và [kiểm thử](../tests/work.test.ts).
- [Lưu trữ](../server/storage.ts) dùng SQLite riêng cho từng mã không gian. Local ở thư mục .curnul-local dưới home, ngoài repo. Vercel dùng kho Blob private đã nối dự án, BLOB_READ_WRITE_TOKEN do Vercel cấp. Tách tiền tố prod và dev. Mỗi lần mở tệp đã có đều kiểm tra HEAD ở kho gốc, tải với useCache=false nếu thiếu bản khớp, giao dịch tệp tạm, đóng SQLite trước khi ghi snapshot có ifMatch. Ghi xung đột trả CONFLICT. Không dùng dữ liệu tạm làm nguồn bền vững. [Blob riêng tư](https://vercel.com/docs/vercel-blob/private-storage) và [ghi có điều kiện](https://vercel.com/docs/vercel-blob/using-blob-sdk).
- [VNPT](VNPT.md) giới hạn một không gian được chỉ định. Nhật ký analyze là lượt thử, không chứng minh dịch vụ đã trả lời. Không gửi payload do người dùng cung cấp.

## Giới hạn và điều kiện nâng cấp

Mức tối đa 50 tài khoản kể cả đã khóa, trừ danh tính lịch sử đã xóa thông tin đăng nhập khi phục hồi, 4 MiB mỗi tệp gồm 512 KiB dự phòng cho thao tác quản trị, thu hồi và phiên. Dự phòng vẫn có thể hết. Xử lý cả tệp và ghi khi thay đổi, chưa phù hợp hệ thống đồng thời lớn. Giới hạn burst theo tiến trình, khóa tài khoản tạm 5 phút sau 5 lần nhập sai, chưa có rate limit phân tán. [Hạn mức Hobby](https://vercel.com/docs/vercel-blob/usage-and-pricing) có thể khiến kho tạm ngừng. Không coi ETag là cơ chế sao lưu. Đã có TOTP tùy chọn cho tài khoản cục bộ và OIDC cho tối đa 10 nhóm thử dùng chung nhà cung cấp. Chưa có phục hồi tự động, chính sách MFA bắt buộc, kiểm toán bất biến, phân quyền theo từng phòng hoặc xóa dữ liệu theo kỳ lưu.

Trước pilot cần diễn tập khôi phục, xác nhận thời hạn lưu và quy trình đóng workspace, thử đồng thời, tách tài nguyên production khỏi preview, rà soát chi phí và chuyển sang cơ sở dữ liệu giao dịch quản lý nếu tải vượt giới hạn. K01–K08 đã duyệt hướng. Workspace bảo vệ dữ liệu đóng góp. Mô phỏng phân ca chưa đặt chỗ trong lịch doanh nghiệp.

## Lịch duyệt nội bộ

Chủ nhóm chọn **Chỉ định người duyệt** rồi **Lưu phân công**. Mỗi phiếu có tối đa một người duyệt được giao, ngoài chủ nhóm. Người này đọc được bằng chứng hiện tại và lịch sử sự kiện, gồm ghi chú trước đó. Quyền vẫn còn sau quyết định để xử lý cấp hoặc rút quyền xuất. Gỡ phân công không tự hủy quyết định hay quyền xuất đã cấp. Muốn dừng chia sẻ, hãy rút quyền xuất riêng.

Lệnh `assignReviewer` nhận `id`, `version`, `revision` và `reviewer` (ID tài khoản hoặc chuỗi rỗng để gỡ). Việc thay đổi phân công tạo sự kiện lịch sử, vô hiệu hóa lịch đã đặt và loại hoạt động liên quan khỏi hồ sơ người duyệt cũ. Phiếu sửa nội dung, nguồn hết hiệu lực hoặc người duyệt mất vai trò đều mất phân công. Dữ liệu đã tải trên máy không thể bị thu hồi từ xa. Máy chủ áp dụng quyền mới từ yêu cầu tiếp theo. Với phiếu cũ, cần giao lại và đặt lịch mới. Không suy ra quyền từ lịch cũ.

Chỉ chủ nhóm xem, đặt và hủy lịch cho người đã được giao. Gửi `reserve` hoặc `release` với `id`, `reviewer`, `start` (mili giây UTC chia hết cho 1.800.000), `version` và `revision` (độ dài lịch sử). Chọn khung 30 phút trong 14 ngày tới. Mỗi phiếu chờ có tối đa một lịch, mỗi người duyệt nhận tối đa một phiếu cùng giờ. Đặt lại y hệt trước giờ bắt đầu giữ nguyên lịch. Cùng giao dịch, máy chủ kiểm tra lại vai trò, tác giả, phiên bản, lịch sử và chỗ trống. Khi gặp 409 hãy tải lại trước khi chọn lịch khác.

Thay đổi vai trò, rút quyền hoặc thay đổi lịch sử phiếu làm mất hiệu lực giữ chỗ. Nhật ký của chủ nhóm lưu mã lý do từ chối nghiệp vụ sau kiểm tra quyền. Lỗi ghi Blob xảy ra ngoài giao dịch nên không thể ghi vào cùng bản chụp. Lịch chỉ để điều phối nội bộ, không cấp quyền duyệt, không gửi thông báo hay đồng bộ lịch ngoài.

## Nhập và đối chiếu hai nguồn mẫu

Trong tab Nhập dữ liệu mẫu, chủ nhóm gửi `sync` với `source` là `ticket` hoặc `sop`. Có thể thử `reverse: true` để đổi thứ tự nhận. Hai bộ mẫu có sẵn gồm ba phiếu và năm quy trình. Đánh dấu Dùng mẫu cập nhật để thử phiên bản 2 của bản ghi đầu mỗi nguồn. Khi một lô bị gián đoạn, gửi lại cả lô. SQLite loại bản trùng theo nguồn và mã. Mỗi lần gửi thành công có nhật ký riêng.

Chọn hai bản ghi, kiểm tra và xác nhận trước khi gửi `link` với hai mã `ticket` và `sop`. Cùng một cặp chỉ được tính một lần. Cặp xung đột trả 409. Chỉ chủ nhóm xem hàng chờ và các cặp đã xác nhận. Khi ghép nhầm, chọn Gỡ liên kết, chọn lý do và xác nhận. Hai bản ghi trở về hàng chờ. Lịch sử giữ thời điểm, cặp cũ và lý do. Máy chủ kiểm tra mã liên kết riêng và phiên bản hàng chờ để chặn yêu cầu cũ. Cả `link` và `unlink` cần gửi `revision` hiện hành của inbox. Khi gỡ, gửi thêm `linkId` và `reason` thuộc một trong ba giá trị `wrong_pair`, `duplicate`, `other`. Chưa kết nối hệ thống nghiệp vụ của doanh nghiệp. Ghép cặp cho phép đề cử. Việc này chưa cấp quyền hay công bố chứng nhận.

Khi hủy lịch duyệt, gửi thêm trường `booking` lấy từ lịch hiện tại. Nếu người khác đã hủy và đặt lại lịch, mã cũ không thể xóa lịch mới.

## Nhập tệp có phiên bản

Chủ nhóm có thể tải hai tệp JSON mẫu trong tab Nhập dữ liệu mẫu, xem trước và xác nhận trước khi gửi. Mỗi tệp UTF-8 tối đa 12 KiB, 1–20 dòng, mỗi mã chỉ xuất hiện một lần. Chỉ dùng dữ liệu giả. Kiểm tra định dạng không thể bảo đảm nội dung an toàn. Không ghi dữ liệu vào hệ thống nguồn. API nhận `action` là `import`, kèm phiên và trường `batch` chứa đối tượng sau.

```json
{"source":"ticket","rows":[{"id":"DEMO-T-001","title":"Demo Đối soát","version":1}]}
```

Dùng `sop` và `DEMO-S-001` cho quy trình. Mã kết thúc bằng ba chữ số, tiêu đề bắt đầu bằng `Demo ` và tối đa 100 ký tự, phiên bản nguyên 1–9999. Giới hạn 200 mã nhập thêm cho cả nhóm, độc lập với tám mã mẫu tích hợp. Máy chủ chỉ chấp nhận trường đã khai báo.

| Trường hợp | Kết quả |
|---|---|
| Mã mới | Thêm vào hàng chờ |
| Cùng phiên bản và tiêu đề | Giữ nguyên |
| Phiên bản cũ | Bỏ qua và báo số bản cũ |
| Cùng phiên bản nhưng khác tiêu đề | Từ chối toàn bộ lô, kể cả thay đổi trước dòng lỗi |
| Phiên bản cao hơn | Lưu thay đổi và hủy liên kết cũ nếu có. Cần xác nhận lại ngay cả khi tiêu đề giữ nguyên |

Chủ nhóm xem tối đa 100 thay đổi gần nhất và 100 lần gỡ gần nhất. Các dòng trước vẫn ở SQLite và chiếm dung lượng. Hiện nguồn chỉ có mã, tiêu đề và phiên bản. Chưa so sánh nội dung tệp SOP gốc. Thao tác ở đây chưa thay đổi các phiếu đóng góp được tạo thủ công.

## Đề cử và xác nhận vai trò

1. Chủ nhóm chọn một cặp nguồn đã xác nhận trong mục Đóng góp, chọn thành viên hoặc người duyệt, chọn vai trò và viết tóm tắt giả lập tối đa 100 ký tự. Máy chủ chặn một số mã, địa chỉ và tiêu đề trùng nguồn. Chủ nhóm phải tự kiểm tra vì bộ lọc không thể phát hiện mọi thông tin nhạy cảm.
2. Chỉ chủ nhóm và người được đề cử thấy đề nghị. Người nhận có thể hỏi lại về vai trò, phạm vi hoặc vấn đề khác. Khi có câu hỏi, chủ nhóm hủy và gửi đề nghị đã sửa. Nếu nhân viên từ chối, hệ thống chặn đề cử lại cùng vai trò cho người đó trên cùng hai mã nguồn, kể cả sau khi ghép lại.
3. Đồng ý chỉ tạo phiếu chờ duyệt. Người có quyền xét duyệt thấy tóm tắt và vai trò. Hệ thống không đưa cặp mã gốc vào phiếu. Chủ nhóm hoặc người duyệt khác tác giả có thể xác minh. Người đề cử có thể đồng thời là người duyệt nếu không phải tác giả. Bản thử chưa có chính sách bắt buộc người duyệt thứ ba. Khi yêu cầu sửa hoặc bác bỏ, phiếu đóng và chủ nhóm cần gửi đề cử mới để người nhận quyết định lại.
4. Sau xác minh, người đóng góp chủ động nhận ghi công và chọn chia sẻ sau khi có quyền xuất. Vai trò đóng góp không thay đổi quyền tài khoản. Người xem chỉ nhận tên, vai trò và phiên bản.
5. Khi hủy cặp hoặc một nguồn tăng phiên bản, máy chủ đóng đề nghị liên quan và vô hiệu hóa phiếu đã nhận trong cùng giao dịch. Phiếu giữ lịch sử và mất quyền xuất, xác nhận, chia sẻ. Trình duyệt khác thấy thay đổi khi làm mới. Tệp đã tải không thể bị thu hồi. Tạo lại cặp không khôi phục sự đồng ý cũ.

API dùng `nominate` với `uid`, `linkId`, `role`, `title`. Gửi mã đề cử `id` khi gọi `acceptNomination`, `declineNomination`, `cancelNomination` hoặc `inquireNomination`. Khi hỏi lại, thêm `reason` là `role`, `scope` hoặc `other`. Đây là lựa chọn chủ đề, chưa có hội thoại trực tiếp.

## Tranh chấp ghi và khôi phục

Nếu Vercel Blob từ chối ghi có điều kiện, máy chủ có thể thử lại tối đa ba lần đối với tạo phiếu có mã yêu cầu, sync, import, saveCosts, stopTrials, submitTrial, đăng xuất, bật khóa pilot, rút ghi công, ngừng chia sẻ và thu hồi quyền xuất. Mỗi lần đều tải lại bản chụp và kiểm tra lại quyền. Máy chủ dừng lên lịch thử tiếp nếu phát hiện xung đột sau 21 giây kể từ lúc vào hàng đợi. Mỗi lượt truy cập kho có ngân sách 24 giây gồm cả thời gian chờ. Lệnh vẫn có thể trả 409. Khi đó tải lại và đối chiếu trước khi gửi lại. Lỗi mạng không rõ kết quả ghi không được thử lại tự động ở tầng lưu trữ.

Chạy `npx vitest run tests/service.test.ts` để diễn tập ngoại tuyến bằng dữ liệu giả. Hàm `archive` chỉ nhận tệp mới có mã nhóm khớp trong bảng meta. Nhóm cũ vẫn đăng nhập được, chưa hỗ trợ lưu trữ ngoại tuyến nếu thiếu mã. Kiểm tra tổng kiểm giúp phát hiện hư hỏng ngẫu nhiên, không chứng thực nguồn. Chỉ dùng tệp nội bộ đáng tin trong thư mục riêng.

Hàm `recover` tạo một tệp SQLite cách ly mới trên hệ thống hỗ trợ liên kết cứng. Chỉ phục hồi nội dung phiếu hiện tại và mã tác giả. Mọi phiếu chờ xét lại. Không mang theo quyền công bố, tài khoản, phiên, lời mời hay khóa. Không gắn tệp này vào ứng dụng. Công cụ vận hành bên dưới giữ cả lịch sử. Chưa có sao lưu định kỳ hoặc chuyển đổi dự phòng tự động trên Vercel.

## Hồ sơ cá nhân và bản sao sau khi rời nhóm

Trong workspace, chọn **Hồ sơ của tôi**. Lệnh `profile` dựa trên phiên hiện hành. Chủ nhóm, người duyệt và thành viên chỉ có lịch của chính họ. Người xem không có quyền đọc lịch. Lịch bao gồm các sự kiện trên phiếu của mình và thao tác duyệt của mình trên phiếu còn quyền xem. Xuất tệp và quản trị tài khoản không tạo điểm sáng. Tiêu đề và vai trò hiển thị theo bản ghi hiện tại. Màu theo số kết quả khác nhau, không phải thang điểm năng suất.

Ngày tính theo Asia/Ho_Chi_Minh. Một kết quả được tính một lần mỗi ngày và một lần trong tổng năm. Nhóm theo cặp mã ticket–SOP với đề cử và theo trường nguồn với phiếu thủ công. Nếu hai công việc độc lập dùng cùng mã nguồn thủ công, lịch có thể gộp nhầm. Bộ lọc đã xác minh chỉ giữ sự kiện thuộc phiên bản của tác giả hiện đã được duyệt, nhận ghi công và cho phép xuất. Thu hồi quyền làm thay đổi bộ lọc sau khi tải lại.

Chọn tối đa 50 phiếu đủ quyền và xem trước. Thao tác `wallet` kiểm tra lại từng mã, tác giả, phiên bản và độ dài lịch sử trong cùng giao dịch. Một mục hết quyền hoặc đã thay đổi sẽ hủy cả lô. Không cần công bố cho người xem. Ngoài định dạng và thông tin chữ ký, mỗi mục chỉ có tên, vai trò, phiên bản. Hai mục trông giống nhau có thể thuộc hai phiếu khác nhau. Tệp không mang ngày, đơn vị, mã nguồn, nội dung hay phiên đăng nhập.

[Đọc bản sao](https://curnul.vercel.app/#wallet) hỗ trợ tệp đơn và tệp gộp UTF-8 tối đa 64 KiB. Cần tải trang trước, sau đó có thể ngắt mạng và chọn tệp. Trình đọc không tải tệp lên, không lưu vào bộ nhớ trình duyệt lâu dài và không yêu cầu đăng nhập. Chỉ dùng dữ liệu giả. Tệp cũ chưa ký sẽ có cảnh báo. Chữ ký của Curnul không chứng minh danh tính hay quyền hiện tại. Mất quyền trước khi tải thì không thể tải qua phiên cũ.

## Chữ ký cho dữ liệu giả lập

Theo mặc định trên Vercel production, cả `export` và `wallet` trả tệp trong trường `wallet` theo định dạng `curnul-receipt-v1`. Tệp gồm `format`, `keyId`, danh sách `credentials` và `signature`. Từng mục được cấp sau khi kiểm tra quyền xuất. Chữ ký Ed25519 bao phủ định dạng, mã khóa và nội dung từng mục theo thứ tự. Thay khoảng trắng trình bày JSON không làm thay đổi nội dung được ký. Tệp vẫn là văn bản đọc được. Chỉ chuyển tệp cho người bạn muốn chia sẻ.

Trình đọc tại [#wallet](https://curnul.vercel.app/#wallet) dùng khóa công khai trong [danh sách tin cậy](../shared/receiptKeys.ts). Không nhận khóa từ tệp. Nếu tệp bị sửa, mã khóa không khớp hoặc trình duyệt không hỗ trợ xác minh, trình đọc không hiện chứng nhận đã xác minh. Tệp cũ và tệp xuất trong môi trường phát triển, preview chỉ có thể hiện trạng thái chưa ký. Bất kỳ ai cũng có thể tạo workspace giả lập. Chữ ký xác nhận dữ liệu do bản demo ký, không chứng thực doanh nghiệp, nhân viên, sự thật của tuyên bố hay hiệu lực hiện tại. Không có xác nhận của VNPT.

### Vận hành khóa

- Biến nhạy cảm `CURNUL_RECEIPT_V1_PKCS8` chỉ đặt trong môi trường production, chứa PKCS#8 DER dạng base64. Không đặt tiền tố VITE, không sao chép vào kho mã, log hoặc CI. Vercel phải cung cấp `VERCEL_ENV=production`. Máy chủ đối chiếu khóa công khai tương ứng với mã đang dùng. Nếu biến thiếu hoặc không khớp, xuất tệp sẽ báo UNAVAILABLE và giao dịch bị hủy.
- Khi đổi khóa, chuẩn bị cặp mới trong môi trường quản trị tin cậy, thêm mã khóa công khai mới và giữ mã cũ trong danh sách nếu vẫn tin cậy. Dùng biến nhạy cảm phiên bản mới, đổi cấu hình máy chủ cùng mã khóa và kiểm tra bản triển khai trước khi chuyển lưu lượng. Nếu nghi lộ khóa, ngừng cấp, bỏ mã bị ảnh hưởng khỏi trình đọc và thông báo người đã nhận. Trình đọc ngoại tuyến cũ cần được tải lại để nhận thay đổi. Không có kiểm tra thu hồi trực tuyến.
- Kiểm tra bằng `npx vitest run tests/receipt.test.ts tests/issuance.test.ts`. Khóa kiểm thử sinh trong bộ nhớ. Tham khảo [Node.js Crypto](https://nodejs.org/docs/latest-v24.x/api/crypto.html), [Web Crypto verify](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/verify) và [biến nhạy cảm Vercel](https://vercel.com/docs/environment-variables/sensitive-environment-variables).

## Phục hồi nhóm từ bản sao mã hóa

Nếu có sổ theo dõi tại máy, xem [phục hồi có đối chiếu sổ](#phục-hồi-có-đối-chiếu-sổ) trước khi chọn lệnh.

Dành cho người vận hành có quyền quản lý kho dữ liệu giả lập. Chỉ dùng tệp do chính đơn vị tạo và kiểm soát. Không nhận tệp người dùng gửi lên. Chạy Node 24 sau npm ci từ gốc repo. Chọn thư mục riêng ngoài repo, có quyền truy cập hạn chế, hỗ trợ liên kết cứng. Máy chạy cần giữ an toàn cả thư mục tạm nơi SQLite tồn tại dưới dạng rõ trong lúc thao tác. Kiểm tra và dọn đúng thư mục tạm của phiên nếu máy bị ngắt đột ngột.

1. Ghi riêng mã nhóm nguồn, môi trường, thời điểm, phiên bản mã và tên chủ nhóm. Cấp biến môi trường CURNUL_BACKUP_PASSPHRASE ngẫu nhiên, dài 24–256 ký tự từ kho bí mật. Giữ khóa tách khỏi tệp sao lưu. Không đưa khóa vào dòng lệnh, chat hay Git. CURNUL_DR_DIR trỏ đến thư mục dữ liệu khi dùng local, mặc định là .curnul-local trong thư mục người dùng.
2. Chạy hai lệnh dưới đây ở hai thời điểm riêng. Thay SOURCE bằng mã nhóm 20 ký tự hex thường và PATH bằng đường dẫn tuyệt đối riêng. Không ghi đè tệp có sẵn. Đối với restore, cấp thêm CURNUL_NEW_OWNER_PASSWORD mới dài 12–128 ký tự, khác mật khẩu gốc và khóa sao lưu. Công cụ tạo mã nhóm đích ngẫu nhiên và in số lượng phiếu, sự kiện và tài khoản. Xóa biến bí mật sau phiên.

```sh
node scripts/workspace-dr.mjs backup local SOURCE PATH.curnul-backup
node scripts/workspace-dr.mjs restore local SOURCE PATH.curnul-backup
```

3. Với Vercel, thay local bằng dev hoặc prod ở cả hai lệnh. Cấp BLOB_READ_WRITE_TOKEN đúng kho riêng và CURNUL_DR_TARGET trùng môi trường từ phiên vận hành được ủy quyền. Không chạy với dữ liệu thật. Kiểm tra mã ứng viên nếu ghi lỗi hoặc không nhận được xác nhận. Đối chiếu trực tiếp với kho trước khi quyết định tiếp, vì khóa đích có thể đã được tạo. Không tự ghi đè hoặc xóa. Tải xuống kiểm tra ETag trước và sau, tải lên chỉ tạo khóa mới rồi đọc lại so từng byte. Đường này mới thử bằng mô phỏng.
4. Đăng nhập nhóm mới bằng tên chủ nhóm cũ và mật khẩu mới. So phiếu, nguồn, lịch sử, kết quả SOP đã khóa. Kiểm tra không có người khác đang hoạt động, lịch đặt, lời mời, công bố hoặc phiên cũ. Mời lại với tên mới vì danh tính cũ được giữ để đối chiếu. Tạo phiếu với tham chiếu nguồn mới khi cần xét lại. Khởi động lại việc gán nhãn chưa khóa. Đối chiếu thay đổi phát sinh sau thời điểm sao lưu trước khi cho phép chuyển nhóm. Nếu có sai khác, giữ nhóm mới cách ly. Bản gốc và tệp đã ký vẫn tồn tại độc lập. Chưa có cơ chế chuyển tuyến hoặc đóng nhóm cũ tự động.

Bản sao dùng scrypt và AES-256-GCM, gắn với mã nhóm và môi trường. Có dữ liệu nghiệp vụ, nhật ký và thông tin kiểm tra mật khẩu cũ của chủ nhóm. Phiên, mã mời, thông tin đăng nhập người khác và yêu cầu phát lại được loại trước khi mã hóa. Mỗi lần sao lưu chạy thử khôi phục trên tệp tạm, kiểm tra lược đồ, tính toàn vẹn và chừa 576 KiB trong mức 4 MiB. CAPACITY nghĩa là cần giải quyết dung lượng trước khi công nhận có bản sao dùng được. INVALID_ARCHIVE có thể do sai khóa, sai mã, sai môi trường, tệp hỏng hoặc phiên bản lược đồ chưa hỗ trợ. Không sửa bản gốc. Khi đổi lược đồ, cập nhật server/restore.ts và kiểm tra tương thích trước khi triển khai.

## Truy cập đồng thời và kiểm tra lại quyền

Mỗi tiến trình duy trì hàng đợi theo nơi lưu và mã nhóm. Mỗi nhóm xử lý lần lượt tối đa một thao tác đang chạy. Tối đa 12 nhóm cùng chạy, 32 yêu cầu mỗi nhóm và 256 yêu cầu toàn tiến trình, kể cả đang chạy. Quá giới hạn hoặc chờ đủ 12 giây sẽ trả CONFLICT và bỏ yêu cầu chưa chạy. Đây là thông số thực thi ban đầu, chưa phải cam kết dịch vụ.

Các tiến trình khác nhau không dùng chung hàng đợi. Với SQLite cục bộ, nếu tệp bận thì chờ ngắn trước khi bắt đầu giao dịch. Với Blob, máy chủ tải theo luồng có giới hạn, ghi có điều kiện theo ETag ban đầu. Trước khi trả kết quả chỉ đọc, máy chủ kiểm tra lại ETag ở kho gốc. Nếu phiên bản thay đổi, bỏ kết quả và mở lại phiên bản mới, tối đa ba lần thử lại. Không tự phát lại lệnh ghi khi không biết kho đã nhận lệnh hay chưa.

Thử VNPT chạy ngoài giao dịch. Khi có phản hồi thành công, máy chủ đọc lại phiên và dữ liệu hiện hành trước khi trả kết quả. Trình duyệt dành tối đa 60 giây cho thao tác này. Chưa kiểm chứng độ trễ dịch vụ VNPT. Mọi thay đổi sau lần kiểm tra cuối vẫn cần thiết bị tải lại.

Kênh nội bộ `curnul.storage` của Node diagnostics_channel chỉ phát số yêu cầu phía trước, thời gian chờ khi được nhận và số thứ tự lần thử lại. Không gắn mã nhóm, mã phiếu hay dữ liệu đăng nhập vào phép đo.

## Dự án riêng trong một nhóm

Chủ nhóm mở **Dự án**, tạo dự án bằng tên giả và chọn người được tham gia. Tên từ 1 đến 80 ký tự, không trùng tên phạm vi toàn không gian. Chủ nhóm chọn vai trò trước khi thêm người. Mặc định là vai trò toàn nhóm. Sau khi thêm, có thể đổi riêng từng dự án. Chủ nhóm luôn có quyền xem mọi dự án và là người duy nhất xem được danh sách thành viên. Kho nhập ticket và SOP do chủ nhóm dùng chung cho các dự án. Không có URL công khai.

| Thao tác | Quyền và hành vi |
|---|---|
| Tạo đóng góp hoặc đề cử | Khi có dự án khả dụng, phải chọn rõ dự án hoặc toàn không gian. Không chuyển phiếu sang phạm vi khác bằng cách sửa nội dung. Phiếu cũ vẫn thuộc toàn không gian. |
| Đề cử | Người nhận phải có vai trò thành viên hoặc người duyệt trong dự án. Khi nhận, phiếu kế thừa dự án từ đề cử. Việc từ chối cho cùng người, vai trò và cặp nguồn vẫn được tôn trọng trên toàn nhóm. |
| Xem và duyệt | Thành viên đọc phiếu của mình, người duyệt đọc thêm phiếu được giao trong dự án. Chủ nhóm giữ quyền kiểm tra. Không tự duyệt. |
| Chia sẻ và xuất | Người có vai trò xem chỉ thấy tên, vai trò và phiên bản được chia sẻ trong phạm vi của họ. Tệp tải về không ghi tên hay mã dự án. Tệp đã tải không thể thu hồi từ xa. |
| Gỡ thành viên | Hủy đề cử đang chờ và phân công liên quan trong dự án đó. Thu hồi xác nhận, quyền xuất và chia sẻ trên phiếu của người rời dự án. Người đó không còn thấy phiếu, lịch hay lịch sử liên quan ở lần đọc tiếp theo. Thêm lại dưới vai trò thành viên hoặc người duyệt cho phép đọc lại lịch sử của mình nhưng không cấp lại quyền xuất, xác nhận hay công bố. Thêm lại với quyền chỉ xem không mở lịch sử. Các dự án khác giữ nguyên. |
| Đổi vai trò toàn nhóm | Gỡ khỏi mọi dự án, thu hồi phiên. Phải mời vào lại từng dự án. |
| Phục hồi | Giữ định nghĩa dự án, xóa danh sách thành viên và tăng phiên bản. Công cụ sao lưu nhóm có mã hóa hỗ trợ lược đồ mới. Công cụ cách ly phiếu cũ từ chối tệp có phiếu riêng để tránh trộn dữ liệu. |

Lệnh `createProject` nhận `name`. Lệnh `setProjectMember` nhận `projectId`, `uid`, `revision`, `enabled` kiểu boolean và `role` tùy chọn khi thêm. Lệnh `setProjectRole` nhận `projectId`, `uid`, `revision` và `role`. Phiên bản cũ trả STALE_VERSION. Lệnh `create` và `nominate` nhận `projectId` hoặc chuỗi rỗng cho toàn không gian. API cũ bỏ qua trường này chỉ còn dùng được khi tài khoản không có dự án khả dụng. Không tự gán lại phạm vi dựa vào tên dự án. Lịch sử, hoạt động, lựa chọn xuất và yêu cầu phát lại đều kiểm tra phạm vi trên máy chủ.

## Vai trò riêng cho từng dự án

Trong **Dự án**, chọn vai trò ngay trước khi thêm một người hoặc chọn **Lưu vai trò** để cập nhật. Chỉ chủ nhóm thay đổi được quyền. Thành viên hoặc người duyệt toàn nhóm có thể nhận bất kỳ vai trò nào trong ba vai trò bên dưới. Người chỉ xem ở cấp nhóm luôn chỉ xem. Quyền quản trị và đánh giá SOP vẫn theo vai trò toàn nhóm.

| Vai trò dự án | Phạm vi | Hệ quả khi chuyển vai trò |
|---|---|---|
| Thành viên (member) | Xem và quản lý đóng góp của mình, trả lời đề cử | Khi hạ từ người duyệt, bỏ phân công và lịch duyệt của người đó trong dự án. Giữ quyền tác giả đã cấp. |
| Người duyệt (reviewer) | Như thành viên, thêm quyền duyệt phiếu được giao của người khác | Phải được giao từng phiếu. Không tự nhận lại lịch hay phân công đã hủy. |
| Người xem (viewer) | Chỉ xem tên, vai trò đóng góp và phiên bản chứng nhận được chia sẻ | Ẩn bằng chứng và hoạt động, hủy đề cử đang chờ, xóa phân công liên quan, thu hồi xác nhận, quyền xuất và chia sẻ của tác giả ở dự án này. |

Khi đổi vai trò dự án, phiên đăng nhập giữ nguyên. Máy chủ xét quyền mới trong lần yêu cầu tiếp theo. Nội dung đã tải có thể còn trên thiết bị cho đến khi làm mới. Lệnh xuất bị từ chối do lựa chọn cũ sẽ tải lại phạm vi hiện hành. Nhóm cũ dùng vai trò toàn nhóm cho tới khi có vai trò dự án cụ thể. Cột mới được thêm trong giao dịch quản trị dự án. Bản khôi phục xóa các thành viên dự án cùng quyền riêng.

## Phân công một lô phiếu duyệt

Chỉ chủ nhóm gọi `planReviews` với `entries` gồm 1–12 đối tượng `{id, reviewer, start, version, revision}`. Cả lô dùng cùng mốc UTC tính bằng mili giây, tròn nửa giờ trong 14 ngày tới. Một người chỉ nhận một phiếu trong ca. Giới hạn 12 áp dụng cho mỗi lô. Các lô khác có thể dùng cùng giờ với người khác.

Trong giao dịch SQLite, kiểm tra lại từng phiếu chưa giao và đang chờ, quyền hiện tại, tác giả, phiên bản và số sự kiện. Giao quyền xem trước khi giữ lịch ở số sự kiện mới. Nếu bất kỳ mục nào lỗi, hoàn tác toàn bộ lô. Xung đột có thể để lại nhật ký từ chối. Tải lại trạng thái khi kết quả không chắc chắn trước khi thử lại. `slots` đầy đủ chỉ dành cho chủ nhóm. Người duyệt nhận `assignedSlots` gồm mã phiếu và giờ bắt đầu cho lịch còn hiệu lực của mình.

## Phiên đăng nhập và lời mời

Phản hồi workspace trả `sessions` của chính người đang đăng nhập. Mỗi hàng gồm mã quản lý riêng, cờ phiên hiện tại và thời hạn tính bằng mili giây Unix. Mã quản lý không dùng để xác thực. Không lưu IP hay nhận diện thiết bị cho danh sách này. Tất cả thao tác dưới đây yêu cầu cookie, actorId và sessionTag tương ứng.

- `revokeSession` nhận id của một phiên khác còn hạn. `revokeOthers` giữ phiên đang dùng và xóa mọi phiên khác của cùng tài khoản.
- `changePassword` yêu cầu currentPassword và newPassword khác nhau, dài ít nhất 12 ký tự sau khi bỏ khoảng trắng hai đầu và tối đa 128 ký tự gốc. Kiểm tra mật khẩu hiện tại trước khi thay thông tin đăng nhập. Năm lần sai liên tiếp khi đăng nhập hoặc đổi mật khẩu sẽ chặn kiểm tra mật khẩu trong năm phút. Thành công sẽ hủy cả phiên hiện tại. Chỉ đăng nhập lại sau khi lưu mã nhóm.
- Chỉ chủ nhóm nhận activeInviteCount và gọi được `revokeInvites`. Thao tác này hủy toàn bộ lời mời chưa dùng của nhóm. Đổi mật khẩu không tự hủy lời mời. Các tài khoản đã tham gia vẫn cần được rà riêng.

Máy chủ từ chối phiên đã thu hồi ở lần yêu cầu kế tiếp. Tab đã mở có thể giữ dữ liệu từng tải tới khi kiểm tra lại. Không có cơ chế xóa bản sao trên thiết bị từ xa. Phản hồi state không đặt cookie để tránh xóa phiên đăng nhập mới từ tab khác. Đối chiếu [hướng dẫn xác thực OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) và [quản lý phiên OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

## Đăng nhập tổ chức bằng OIDC

Tùy chọn cho tối đa 10 nhóm có sẵn và một nhà cung cấp thử nghiệm. Chưa kết nối nhà cung cấp thật hay xác minh nhân viên. Chủ nhóm giữ tài khoản cục bộ. Khi cấu hình thiếu, sai hoặc khác origin, nút đăng nhập tổ chức ẩn.

1. Đăng ký ứng dụng web với URL trả về chính xác `<appOrigin>/api/organization/callback`, luồng Authorization Code, PKCE S256, scope `openid`, `client_secret_basic` và ID token ký RS256. Curnul yêu cầu `aud` là chuỗi bằng `clientId`.
2. Đặt **`CURNUL_OIDC_CONFIG`** trong kho bí mật của môi trường máy chủ, dưới dạng một đối tượng JSON tối đa 16.384 ký tự. Không đưa vào repo, biến `VITE_`, chat hay nhật ký. Xem [bộ kiểm tra cấu hình](../server/organization.ts).
3. Khởi động lại máy chủ hoặc triển khai lại. Kiểm tra `GET /api/organization/status` tại đúng origin. `available: true` chỉ xác nhận cấu hình hợp lệ. Thử đăng nhập bằng tài khoản giả trước khi đánh giá kết nối.

| Trường JSON | Giá trị cần chuẩn bị |
|---|---|
| `workspace`, `appOrigin` | Mã nhóm 20 ký tự hex thường khớp `meta.workspace_code`. Origin ứng dụng gồm giao thức, máy chủ và cổng nếu cần, không có dấu `/` cuối. |
| `issuer`, `authorize`, `token`, `jwks` | URL cố định, không có thông tin đăng nhập, query hoặc fragment. Ba endpoint cùng origin với issuer. Ứng dụng và issuer dùng HTTPS với hai tên máy chủ khác nhau. Khi chạy thử HTTP ngoài Vercel, dùng `127.0.0.1` cho ứng dụng và `127.0.0.2` cho issuer. |
| `clientId`, `clientSecret`, `flowKey` | Mã ứng dụng và bí mật do nhà cung cấp cấp. Bí mật dài 16–1.024 ký tự ASCII in được, không có khoảng trắng. Dùng khóa riêng cho luồng đăng nhập, sinh ngẫu nhiên 32 byte và mã hóa thành 64 ký tự hex thường. |
| `staff` | Mảng 1–49 mục gồm `sub` duy nhất do issuer cấp, `name` giả duy nhất dài 2–50 ký tự và `role` ban đầu là `member` hoặc `viewer`. Tên trùng tài khoản sẵn có bị từ chối. Áp dụng giới hạn chung 50 tài khoản. |
| `pilotReview` | Tùy chọn theo từng nhóm. Giá trị `"organization"` yêu cầu người duyệt mở khóa thuộc tổ chức cho đúng nhóm cấu hình. |
| `staff[].pilotApprover` | Cờ boolean. Chỉ đặt true cho người được tổ chức chỉ định, có role ban đầu member. Còn cần quyền reviewer cấp nhóm. |

Lần đăng nhập đầu tạo tài khoản riêng. Thay tên hay vai trò trong cấu hình không cập nhật tài khoản đã tạo. Chủ nhóm đổi quyền tại **Thành viên**. Tài khoản OIDC chỉ quản lý phiên trong Curnul. Mật khẩu, TOTP và mã khôi phục cục bộ không áp dụng. Đăng xuất Curnul vẫn có thể để phiên tại nhà cung cấp hoạt động.

**Thu hồi quyền.** Bỏ `sub` khỏi `staff` chặn yêu cầu tiếp theo khi cấu hình mới có hiệu lực. Nếu thêm lại trước khi phiên hết hạn và phiên chưa bị thu hồi, cookie cũ có thể dùng lại. Để chấm dứt truy cập, chủ nhóm chọn **Xóa** trong **Thành viên** rồi loại mục tương ứng khỏi cấu hình. Xóa là vĩnh viễn với liên kết đó trong nhóm. Curnul chưa tự nhận sự kiện nghỉ việc từ nhà cung cấp.

## Mã khôi phục tài khoản

Tài khoản cục bộ ở mọi vai trò có thể gọi `issueRecovery` kèm currentPassword. Kiểm tra phiên và mật khẩu hiện tại, dùng chung bộ đếm sai với đăng nhập. Tạo 32 byte ngẫu nhiên và trả recoveryCode đúng một lần. Bảng account_recovery được tạo khi cần, chỉ lưu mã tài khoản, giá trị băm có tiền tố riêng và thời hạn. Khi còn mã hợp lệ, chỉ tài khoản cục bộ đang đăng nhập nhận recoveryExpires và recoveryRevision. Khi gọi `issueRecovery` để thay mã hoặc `revokeRecovery` để thu hồi, gửi giá trị recoveryRevision vừa đọc trong trường expectedRecovery. Bỏ trường này nếu không có mã còn hạn. Máy chủ trả 409 STALE_VERSION nếu trạng thái đã đổi hoặc thiếu phiên bản khi đang có mã. Giá trị sai định dạng bị từ chối. Không gửi lại tự động. Thu hồi riêng bị chặn khi xác thực hai bước đang bật.

`recover` nhận code của nhóm, name, recoveryCode và newPassword. Kiểm tra tài khoản đang hoạt động và mã còn hạn. Tiêu thụ mã, cập nhật mật khẩu, đặt lại bộ đếm sai và xóa phiên trong một giao dịch. Không tự đăng nhập, không thay cookie của trình duyệt. Khi lỗi ghi, không tự gửi lại yêu cầu. Mã sai, hết hạn, đã dùng hoặc không có tài khoản đều trả INVALID_RECOVERY. Giới hạn yêu cầu tại API tính theo tiến trình, chưa có bộ đếm phân tán. Bản sao lưu mới loại dữ liệu mã trước khi đóng gói. Khôi phục sang nhóm mới cũng xóa bảng mã về rỗng.

Tham chiếu [NIST SP 800-63B, mục 4.2.1.1](https://pages.nist.gov/800-63-4/sp800-63b.html) và [OWASP Forgot Password](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html). Thời hạn 30 ngày là lựa chọn thử nghiệm của Curnul. Chưa có kênh báo ngoài phiên, cấp lại tự động sau khi sử dụng hoặc xác minh danh tính ở đơn vị. Chưa đánh giá tuân thủ tiêu chuẩn.

## Xác thực hai bước bằng ứng dụng

Môi trường cần biến bí mật CURNUL_TOTP_V1_KEY gồm 32 byte ngẫu nhiên mã hóa thành 64 ký tự hex thường. Dùng khóa riêng cho từng môi trường và giữ cố định giữa các lần triển khai. Không thay hoặc xóa khóa khi còn tài khoản đang dùng nếu chưa có quy trình di chuyển. Không có khóa thì không thể thiết lập, đồng thời tài khoản đã bật sẽ không thể đăng nhập kể cả bằng mã dự phòng. Máy mới có thể thử qua Playwright trên cổng 4176 với khóa tạm. Không đưa biến này vào VITE hoặc tệp được theo dõi.

`beginTotp` yêu cầu phiên, mật khẩu và mã dự phòng đang còn hạn trong tài khoản. Khóa tạo ngẫu nhiên chỉ trả một lần, máy chủ lưu bản mã AES-256-GCM ràng buộc nhóm và tài khoản. `confirmTotp` nhận otp trong cùng phiên thiết lập, hạn 10 phút. `login` dùng mật khẩu và otp khi đã bật. Xác minh bằng [OTPAuth](https://github.com/hectorm/otpauth), cho lệch một bước thời gian và chỉ nhận bước mới hơn lần đã dùng. Cập nhật bước trong cùng giao dịch SQLite. `disableTotp` yêu cầu mật khẩu và mã hiện tại. Thay đổi mật khẩu hoặc tạo lại mã dự phòng cũng yêu cầu mã xác thực khi đã bật.

Đặt lại mật khẩu không tắt xác thực hai bước. Đăng nhập bằng mật khẩu cùng mã dự phòng là thao tác riêng, dùng hết mã và tắt yếu tố đã mất. Cả bật và tắt đều thu hồi phiên khác. Bản sao lưu loại bỏ dữ liệu TOTP. Chủ nhóm phải đăng ký lại sau khi khôi phục sang nhóm mới. Đối chiếu [RFC 6238 mục 5.2](https://datatracker.ietf.org/doc/html/rfc6238#section-5.2) và [OWASP MFA](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html). Chưa có quản lý khóa tập trung, diễn tập thay khóa hoặc kênh thông báo ngoài phiên.

## Hạn mức duyệt theo dự án

Cờ controlled của createProject chỉ đặt lúc tạo. Dự án cũ và phiếu ngoài dự án giữ quy tắc cũ. Trong dự án có kiểm soát, chủ nhóm cấp hạn mức cho từng người duyệt theo vai trò đóng góp detect, write, test hoặc approve. Mỗi hạn mức áp dụng cho từng phiếu, không cộng dồn theo ngày.

- `setAuthority` cần projectId, revision của dự án, uid, role, limit và expires. Số tiền là số nguyên VND dương biểu diễn chính xác trong JavaScript. Thời hạn tính bằng mili giây Unix, tối đa 365 ngày tới. Gửi limit và expires bằng 0 để thu hồi. Chủ nhóm xem toàn bộ hạn mức trong dự án. Người khác chỉ nhận hạn mức của mình.
- `setAmount` cần id, version, revision theo độ dài lịch sử phiếu và amount. Chỉ chủ nhóm đặt số tiền khi phiếu đang chờ và chưa giao. Sửa nội dung phải xác định lại số tiền. Giá trị gửi theo thao tác tạo phiếu không cấp quyền.
- Kiểm tra người nhận, vai trò, số tiền và hiệu lực khi giao, đặt lịch và quyết định. Thời hạn phải bao phủ cả ca 30 phút, có thể trùng chính xác giờ kết thúc. Người duyệt không thể tự duyệt. Chủ nhóm không được dùng quyền quản trị để duyệt thay. Thay đổi hạn mức gỡ phân công và lịch liên quan, giữ lịch sử quyết định đã ghi. Không tự cấp lại khi gia hạn.
- Khôi phục sang nhóm mới giữ yêu cầu kiểm soát và xóa toàn bộ hạn mức trước khi xóa thành viên dự án. Không tự cấp quyền từ lịch sử.

## Đồng bộ hai nguồn mẫu qua GitHub

Chỉ chủ nhóm gọi `pullFeeds` với release bằng 1, 2, 3 hoặc 4, revision của inbox và rowCount bằng số bản ghi chờ cộng số mã đã rút cộng hai lần số cặp. Kèm actorId và sessionTag. Không nhận URL, khóa hoặc nội dung từ người gọi. Trước khi tải, máy chủ kiểm tra phiên, vai trò và hàng chờ. Sau khi tải, kiểm tra lại trong giao dịch ghi. Thêm bản ghi mới làm đổi số lượng kể cả khi revision chưa đổi. Cập nhật nội dung và thay đổi liên kết làm đổi revision.

Với bản 1–3, hai yêu cầu GET song song đọc tệp công khai trong [bộ mẫu cố định](https://github.com/dakiemdarktharr/Curnul_NoSleepClub/tree/103facfd9d15bd5fe41933e16f166a7f8274790a/samples/feeds). Không chuyển tiếp cookie hoặc dữ liệu nhóm. Từ chối chuyển hướng, tệp quá 12.288 byte, sai nội dung đã duyệt hoặc sai cấu trúc. Cả hai nguồn dùng chung thời gian chờ 7 giây. FEED_UNAVAILABLE nghĩa là chưa chuyển dữ liệu sang bước ghi. Nếu không xác định được kết quả ghi, tải lại trạng thái và kiểm tra trước khi thử lại.

Mỗi lần thành công ghi một sự kiện kiểm toán và thống kê thêm, sửa, trùng, cũ theo nguồn. feedSync dành riêng cho chủ nhóm, ghi lần lấy gần nhất, không đại diện cho phiên bản của mọi bản ghi. Bản cũ bị bỏ qua, bản trùng giữ nguyên, cùng phiên bản khác nội dung hủy cả lô. Không suy ra xóa bản ghi từ việc vắng mặt trong một tệp. Xác nhận liên kết vẫn do người dùng thực hiện.

## Cảnh báo nội dung nhạy cảm

Trình duyệt và máy chủ dùng shared/privacy.ts. Sáu nhóm quy tắc gồm email, số điện thoại Việt Nam, định danh, thông tin xác thực, một số liên kết riêng và nhãn bảo mật. Kiểm tra tên mới khi tạo tài khoản hoặc tham gia nhóm, tên tổ chức và dự án, nội dung đóng góp và sửa đổi, lý do yêu cầu sửa hoặc từ chối, tóm tắt đề cử và tiêu đề từ tệp mẫu. Trường đăng nhập và mật khẩu được xử lý riêng. Máy chủ giữ kiểm tra cấu trúc trước, nên dữ liệu sai định dạng có thể trả INVALID_INPUT. Nội dung đúng cấu trúc bị chặn trả SENSITIVE_CONTENT với HTTP 422. Không trả đoạn văn khớp quy tắc.

Tên tác giả trong chứng nhận được kiểm tra khi chia sẻ, xuất lẻ, xuất lô, phát lại yêu cầu và đọc danh sách chứng nhận đã chia sẻ. Quyền thu hồi vẫn hoạt động. Không tự sửa bản ghi cũ hoặc tệp đã tải. Không gửi bản nháp cho dịch vụ AI. Chuỗi số dài có thể bị báo nhầm, kể cả mã SOP hoặc số tiền gõ vào văn bản. Trường số tiền chuyên biệt dùng kiểm tra số nguyên riêng. Quy tắc có thể bỏ sót tên người, biệt danh dự án hoặc nội dung mật phụ thuộc ngữ cảnh.

## Khóa chia sẻ khi chạy thử

Chủ nhóm mở **Thành viên → Khóa chia sẻ và tải xuống** và xác nhận. Áp dụng cho tất cả dự án của nhóm, bao gồm dự án riêng. Trạng thái ban đầu mở để giữ luồng demo. Trước khi mời người tham gia thử, bật khóa và tải lại bằng một tài khoản người xem để kiểm tra. Khi khóa, người dùng vẫn được làm việc, duyệt, xác nhận ghi công và xem lịch sử riêng. Chỉ số có điều kiện cấp quyền xuất có thể giảm dù phần việc vẫn được duyệt.

- Mỗi phản hồi workspace có `pilot: { locked, revision }`. Chỉ chủ nhóm có thể gọi `setPilot` với `locked`, `revision` vừa đọc, `actorId` và `sessionTag`. Cùng trạng thái và đúng phiên bản không tạo sự kiện. Phiên bản cũ bị từ chối.
- Khóa thu hồi mọi quyền xuất và chia sẻ, giữ xác nhận và phiên bản nội dung. Nhật ký ghi thao tác và số phiếu bị ảnh hưởng. Yêu cầu `grant`, `share`, `export`, `wallet` trả 403 PILOT_LOCKED khi khóa. Sau lần đổi chính sách đầu tiên, bốn thao tác này phải kèm `pilotRevision` hiện hành. Khi mở lại, người duyệt cấp quyền mới rồi tác giả tự quyết định có chia sẻ lại hay không.
- Bật khóa được dùng dung lượng dự phòng. Mở khóa phải còn dung lượng thông thường, nên có thể bị từ chối sau khi khóa thành công nếu tệp đã vượt 3584 KiB. Nếu nhận CAPACITY, kiểm tra trạng thái từ máy chủ. Khi không ghi được giao dịch, quyền cũ có thể vẫn còn. Dừng thử nghiệm và xử lý dung lượng. Bản sao lưu có khóa giữ khóa sau khi khôi phục sang nhóm mới. Việc khôi phục vẫn vô hiệu hóa xác nhận và quyền cũ theo chính sách phục hồi.
- Không thể thu hồi bản sao đã nhận hoặc xóa từ xa dữ liệu đã hiện trên thiết bị. Không dùng khóa như cơ chế chặn ảnh chụp màn hình. Quyền mở khóa của chủ nhóm cần được quản lý theo quy trình của đơn vị.

## Diễn tập so sánh SOP

Chủ nhóm hoặc người duyệt vào **Đánh giá SOP → So sánh có tính giờ** sau khi khóa nhãn. Luồng đơn giản cần hai người gán nhãn trùng khớp và ba người khác thực hiện. Nếu hai nhãn bất đồng cần người phân xử và nếu chuyển ca cần thêm người đủ điều kiện. Người đã ghi nhãn hoặc nhận cùng ca không được đo lại ca đó, kể cả khi mất rồi được cấp quyền lại.

- Gọi `trialState` để xem. Chủ nhóm chọn **Mở hàng đợi 90 lượt duyệt** khi người duyệt đã sẵn sàng. `releaseTrials` nhận `trialRevision`, ghi mốc thời gian máy chủ chung và một sự kiện quản trị. Gửi lại giữ nguyên mốc đầu. `startTrial` nhận ca, `takeTrial` nhận ca được chuyển. Cả hai cần `trialRevision`, `releasedAt` và `sequence` từ phản hồi gần nhất của chính người dùng. Chỉ có một ca hoạt động cho mỗi tài khoản. Mở lại không đặt lại giờ.
- `submitTrial` nhận phiên bản, token, quyết định và điều 1–3. Người đầu có thể chọn `defer:true` thay quyết định. Người nhận phải kết luận, kể cả chọn chưa đủ cơ sở. Gửi lại cùng kết quả không tạo bản ghi thứ hai. Xung đột cần đọc lại trạng thái.
- Sau 24 giờ từ khi nhận hoặc khi mất quyền duyệt, người khác đủ điều kiện có thể nhận lại. Lượt được thay giữ giờ bắt đầu gốc. Token cũ bị từ chối sau khi chuyển người. Số ca chuyển chỉ đếm chuyển chủ động.
- Trung vị lấy trung bình hai giá trị giữa khi số mẫu chẵn. P90 lấy hạng làm tròn lên. Tổng thời gian của mỗi lượt bằng thời điểm quyết định trừ lúc mở lô. Thời gian chờ ban đầu kết thúc khi người đầu tiên nhận ca. Thời gian sau nhận gồm thời gian rời trang và chờ chuyển người. Tính phân vị trên từng tổng, tuyệt đối không cộng hai trung vị. Chi phí quy đổi mỗi ca dùng tổng thời gian trung bình nhân đơn giá giả định tại trình duyệt. Không dùng số này để tính tiền lương, chi phí API hay xếp hạng cá nhân.

Lô cũ đã có lượt nhận nhưng thiếu mốc mở được tiếp tục theo hợp đồng cũ. Không điền mốc hồi tố. Thời gian chờ ban đầu, tổng thời gian và chi phí quy đổi của lô cũ đều chưa biết. Lô chưa nhận ca nào cần chủ nhóm mở trước khi chạy.

`pending` đếm lượt đang xử lý. Khi hàng đợi đã mở, số chờ nhận bằng tổng trừ số đã hoàn tất và đang xử lý. Trong đó `waiting` chỉ đếm lượt đang chờ người nhận bàn giao. Độ trễ bàn giao tính từ lúc chuyển chủ động đến lần tiếp nhận đầu tiên. Mỗi lượt có ít nhất một người bị thay được đếm một lần trong nhóm giao lại, kể cả khi cũng từng được chuyển chủ động.

### Xử lý sự cố diễn tập

Chủ nhóm chọn Stop reason rồi Stop comparison, xác nhận sự cố nghiệp vụ, quyền riêng tư hoặc tính trùng. Có thể dừng cả sau lượt thứ 90. Khi máy chủ tự dừng, kiểm tra nhật ký stopTrials. Ghi nhận nguyên nhân và biện pháp khắc phục trong sổ sự cố hạn chế truy cập. Không điền dữ liệu cá nhân vào nhật ký. Yêu cầu các phiên khác tải lại và ngừng dùng kết quả cũ. Dừng lô không thu hồi bản tải xuống và không khóa chia sẻ toàn nhóm. Nếu cần, bật khóa pilot riêng. Kiểm tra sổ sự cố khi khôi phục bản lưu trước thời điểm dừng. Cách ly nhóm phục hồi nếu thiếu chốt. Không tái sử dụng bộ ca đã dừng. Chỉ chạy lại sau khi điều tra, sửa và có bộ ca độc lập.

### Độ mới của biểu đồ

Mỗi phản hồi workspace có tiêu đề HTTP X-Curnul-Snapshot-At. Mốc này chỉ dùng cho hiển thị thời gian. Mọi thao tác vẫn kiểm tra quyền và phiên bản trên máy chủ. Tín hiệu records và trial-stop giữa các tab không mang dữ liệu phiếu, danh tính hoặc lý do dừng. Không có đồng bộ đẩy giữa các thiết bị. Khi nghi ngờ sai lệch hoặc chưa nhận cập nhật, tải lại trước khi đối chiếu.

### Rút bản ghi nguồn

Bản 3 giữ nguyên bản 2 ngoại trừ việc rút DEMO-T-801 và DEMO-S-802 ở phiên bản 3. Tệp JSON mẫu có thể chứa dòng `{"id":"DEMO-T-801","version":3,"withdrawn":true}` trong rows của nguồn ticket. Không thêm title. Khi có dòng rút, yêu cầu import phải kèm revision và rowCount ngoài batch theo cùng quy ước với pullFeeds. Kiểm tra lại khi danh sách đổi. Chủ nhóm phải xem trước rồi xác nhận.

Khi giao dịch thành công, bản ghi rút không còn để ghép, liên kết cũ hết hiệu lực, đề cử liên quan hết hạn, chia sẻ và quyền xuất bị thu hồi. Bản tải trước đó vẫn tồn tại. Khi CAPACITY hoặc không xác định được kết quả, kiểm tra danh sách trên máy chủ. Nếu cần, khóa chia sẻ và gỡ cặp thủ công bằng dung lượng dự phòng. Việc gỡ thủ công không tự ghi nhận phiên bản rút. Sau khi giải quyết dung lượng, nhập lại và xác minh. Không triển khai máy chủ đời cũ đọc tiêu đề trống như bản ghi có thể ghép.

### Xem lại quyết định

Tác giả gửi `appeal` kèm id, version, revision, mã reason và requestId riêng để thử lại. Chọn role, evidence hoặc procedure. Chỉ nhận một lần với cùng phiên bản khi trạng thái là declined hoặc changes. Lịch sử cũ và nội dung được giữ nguyên. Phiếu chuyển về pending, xóa phân công, đóng quyền chia sẻ, xác nhận và xuất. Cấm thay đổi số tiền trong lúc chờ xem lại. Sửa phiếu thủ công sẽ mở phiên bản khác và kết thúc yêu cầu đang chờ.

Phiếu liên kết cần đề cử gốc đã đóng do quyết định, cặp gốc còn hiệu lực và chưa có đề cử thay thế cùng cặp, người và vai trò. APPEAL_SOURCE trả 409 khi không đáp ứng. Chỉ yêu cầu đề cử mới sau khi đối chiếu nguồn. Khi có tranh chấp mà thiếu người duyệt khác đủ thẩm quyền, giữ phiếu chờ và mời người đủ quyền. Không cấp thêm quyền chỉ để vượt qua bước kiểm tra.

### Báo cáo xét duyệt

Chỉ chủ nhóm được gọi `reviewReport` với mã tác nhân và phiên hợp lệ. Phản hồi thông thường không chứa báo cáo. Hàng chờ gồm mã phiếu đang kháng nghị và giờ bắt đầu nếu biết. Giao diện đối chiếu với danh sách nhóm, quyền dự án và hạn mức tại thời điểm tải. Phân biệt thiếu quyền của tác giả, thiếu người duyệt, chỉ chủ nhóm có thể duyệt, có người để phân công và đã phân công. Cần kiểm tra lịch riêng trước khi đặt ca. Khi tác giả bị gỡ hoặc hạ xuống người xem, gỡ phân công trên phiếu của họ kể cả ngoài dự án. Hệ thống vẫn cho chủ nhóm thu hồi quyền xuất đã cấp.

### So sánh chi phí 90 ngày

Chỉ chủ nhóm được gọi costs và saveCosts. Cả hai yêu cầu actorId và sessionTag khớp với phiên. Phản hồi thường không có costHistory. Lệnh lưu nhận revision hiện tại, bắt đầu từ 0, và scenario theo shared/costScenario.ts. Số hồ sơ từ 1 đến 10 triệu. Đơn giá VND mỗi giờ từ 1 đến 10 triệu hoặc null. Mỗi phương án có đủ tám trường, ít nhất một giá trị đã biết. Giờ thực làm tối đa một triệu mỗi loại, tiền tối đa một nghìn tỷ đồng mỗi khoản. Dùng số nguyên không âm, null cho khoản chưa biết. Từ chối khóa thừa và dữ liệu tự do.

Cơ sở dữ liệu giữ 12 phiên bản gần nhất. Nhật ký lưu mã phiên bản, không ghi các khoản tiền. Khi gặp xung đột, đọc lại trước khi quyết định giữ bản nháp hoặc nạp phiên bản khác. Không tự động gửi lại khi mất phản hồi. Bản nháp chưa lưu mất khi rời mục hoặc tải lại trang. Dữ liệu giả đã lưu nằm trong bản sao lưu và được giữ khi khôi phục sang nhóm thay thế.

### J08 · Lựa chọn ghi công theo vai trò

Chỉ chủ nhóm gọi reviewReport nhận recognition theo bốn vai trò. Mỗi dòng gồm role, eligible, confirmed, withdrawn và undecided. Tổng ba nhóm lựa chọn bằng eligible. state không trả bảng này. Máy chủ đọc dữ liệu hiện hành trong cùng giao dịch, không lưu bản sao hay nhận bộ lọc theo tên. Quyền xem lịch sử phiếu vẫn giữ nguyên. Chủ nhóm và người duyệt có quyền xem phiếu có thể biết lựa chọn cá nhân.

### Mốc 3 · Đồng bộ bốn trang

Bản 4 tải song song hai trang ticket và hai trang SOP trong cùng hạn 7 giây. Mỗi trang có 12 dòng. Kiểm tra độ dài byte và SHA-256 đã ghim cho từng đường dẫn, đúng nguồn và mã duy nhất trong mỗi nguồn. Mỗi trang vẫn qua bộ kiểm tra tệp nhập tay. Lỗi mạng hoặc sai trang trả FEED_UNAVAILABLE. Xung đột cùng phiên bản hoặc vượt 200 mã nhập ngoài mẫu tích hợp sẽ hủy toàn bộ giao dịch. Lần thử lại tải đủ bốn trang. Không lưu trang tạm, không tự tiếp tục từ điểm ngắt.

### Mốc 6 · Ghi đồng thời và dự phòng dung lượng

Chủ nhóm nhận storage trong workspace gồm bytes (số trang SQLite nhân kích thước trang), ordinaryLimit, sessionLimit và limit theo byte. Giao diện Thành viên cảnh báo từ 3 MiB. Dung lượng đã cấp phát có thể chứa trang dùng lại. Không suy ra số phiếu còn có thể tạo hoặc khả năng khôi phục từ số byte.

Ghi thường, nâng quyền và cấp tài khoản mới dùng tối đa 3.584 KiB. Phiên đăng nhập thành công của tài khoản sẵn có, kể cả qua OIDC, được phép đến 3.840 KiB. Trên ngưỡng này, đăng nhập mới có thể thất bại. Phần cuối đến 4.096 KiB dành cho các thao tác bảo vệ, gồm ghi nhận đăng nhập sai, hạ quyền, thu hồi, đăng xuất và khóa pilot. Tại ngưỡng ghi thường, thu hồi hàng loạt không có phiên khác hoặc lời mời còn hiệu lực không tạo thêm nhật ký rỗng. Hết chỗ vẫn có thể khiến thu hồi thất bại. Đọc lại trạng thái trước khi xác nhận.

API chỉ trả X-Curnul-Write với giá trị rejected cho yêu cầu create có requestId khi kho từ chối ghi có điều kiện sau các lần thử nội bộ. Trình duyệt chỉ thử lại nếu nhận đúng dấu này cùng HTTP 409, còn cùng phiên và cùng màn hình. Tối đa ba lần trong hạn 30 giây tính từ lần đầu, giữ nguyên thân yêu cầu. Không tự thử lại khi thiếu phản hồi, gặp lỗi nghiệp vụ, 5xx hoặc yêu cầu duyệt.

### J05 · Thẻ tra cứu chia sẻ

Chỉ máy chủ production có khóa ký đã ghim mới cấp thẻ. Tác giả gọi issueStatus với id, version, revision và pilotRevision bên cạnh actorId, sessionTag. Phiếu phải được duyệt, xác nhận, cấp quyền xuất, đang chia sẻ và qua kiểm tra tên. Máy chủ tạo mã ngẫu nhiên 32 byte, ghi sự kiện export và ký tệp curnul-status-v1 có đúng một chứng nhận, mã ngẫu nhiên, hạn 7 ngày, mã khóa và chữ ký. Khi ký thất bại, giao dịch bị hủy. Cấp lại thay mã cũ. Không tự thử cấp lại khi mất phản hồi.

checkStatus dùng cùng POST và phiên đăng nhập, chỉ nhận thêm token. Máy chủ kiểm tra quyền xem tại phạm vi của phiếu, tài khoản tác giả, hạn, khóa pilot và sự kiện gần nhất ngoài export. Trả workspace null cùng statusCheck chứa tên, vai trò, phiên bản trong credential, expires và checkedAt khi đủ điều kiện. Các trường hợp không xác nhận được đều trả statusCheck null, không tiết lộ lý do hoặc mã nội bộ. Phiên không hợp lệ nhận 401. Không đưa token vào URL, nhật ký hoặc nội dung trao đổi giữa các tab.

### K07 và K05 · Xếp lịch duyệt

Chủ nhóm nhận danh sách ID tài khoản liên kết đang bật nhưng không còn được phép đăng nhập theo cấu hình hiện hành. Người dùng khác không nhận danh sách. Kiểm tra lại khi giao phiếu và giữ lịch, kể cả trong lô. Tạm dừng đăng nhập không tự hủy lịch hay gỡ phân công cũ. Chủ nhóm có thể hủy lịch, thay hoặc gỡ người duyệt. Nếu cấp lại đăng nhập, phân công còn giữ có thể hoạt động trở lại. Khi nghỉ việc, dùng quy trình gỡ tài khoản.

### K01 · Độ mới của hạn mức duyệt

Lệnh setAuthority nhận maxAgeHours nguyên từ 1 đến 8760. Tạo mới mặc định 720 giờ, chỉnh sửa bỏ trống trường này giữ nguyên chu kỳ cũ. Đây là cấu hình thử nghiệm. Máy chủ tự ghi checkedAt, bỏ qua thời điểm do máy khách cung cấp. Với điều khoản giữ nguyên, gửi recheck bằng true sau khi chủ nhóm thực sự đối chiếu. Việc đối chiếu lại, sửa hay thu hồi sẽ gỡ phân công và lịch của đúng người, dự án và vai trò liên quan. Phải chọn lại người trước khi tiếp tục. Không tự gia hạn ngày hết hiệu lực. Bản sao lưu chấp nhận lược đồ cũ hoặc đủ cả hai cột checked_at và max_age_hours. Khôi phục vẫn xóa quyền.

### K01, K05 và K06 · Giờ rảnh do nhân viên chọn

setAvailability chỉ cho tài khoản member hoặc reviewer tự thay toàn bộ lựa chọn. Gửi revision bằng 0 lần đầu, sau đó dùng phiên bản hiện hành. starts gồm tối đa 48 số nguyên mili giây UTC khác nhau, chia hết cho 1.800.000, trong 14 ngày tới. Từ chối trường lạ, bao gồm tên người và lý do nghỉ. Danh sách đã khai báo vẫn bắt buộc khi hết hạn. Chỉ chủ nhóm thấy các ca tương lai còn mới của tài khoản đang hoạt động. Người khai báo có thể chọn lại những ca tương lai trong bản cũ. Nhật ký ghi phiên bản và chế độ, không ghi danh sách giờ. Xóa các hàng khi sao lưu và khôi phục. Việc lọc dữ liệu trả về không xóa hàng đã lưu trong cơ sở dữ liệu đang chạy.

### K06 · Quay lại xác nhận thủ công

Sau khi đã khai báo, chính người dùng gửi setAvailability với revision hiện hành và manual bằng true, không kèm starts. Để chia sẻ lại, gửi revision mới và starts, bỏ manual. Khi người dùng đã chủ động chuyển sang thủ công, lệnh reserve và từng phần tử của planReviews phải có manualRevision khớp bản hiện tại. Nếu đang chia sẻ, đang tạm dừng hoặc chưa từng khai báo, không gửi trường này. Sai phiên bản khi đặt làm hủy cả lô. Hộp thoại yêu cầu chủ nhóm xác nhận đã hỏi trực tiếp. Máy chủ kiểm tra phiên bản, không có bằng chứng độc lập về cuộc trao đổi.

### K05 và K06 · Người duyệt trả lời lịch hẹn

replySlot nhận id, booking, expected và response cùng phiên đã xác thực. Chỉ người được giao còn quyền mới được phản hồi trước giờ bắt đầu. Từ pending có thể chuyển sang accepted hoặc declined. Từ accepted chỉ được chuyển sang declined. Mã ca cũ và trạng thái cũ không thay đổi được lịch mới. Không nhận lý do hay nhận xét. Trả slotReplies cho chủ nhóm và người được giao trong phạm vi quyền xem. Chủ nhóm nhận thêm declinedSlots để loại giờ đã bị từ chối. Từ chối được dùng phần dung lượng dự phòng như thao tác hủy lịch, đồng ý dùng ngân sách ghi thông thường.

### Đánh giá VNPT có giới hạn

Xem [quy trình vận hành](VNPT.md). `evaluateCase` chỉ nhận ràng buộc phiên, trialRevision và expected là số lượt đã giữ. Hai giao dịch tách bởi lần gọi bên ngoài. Kiểm tra lại phiên, chủ nhóm, cấu hình và trạng thái lô trước khi ghi nhãn. Bảng vnpt_evaluation chỉ lưu phiên bản, mã ca, thời điểm, trạng thái hoặc quyết định, điều khoản và dấu nhận diện cấu hình. Khi phục hồi sang nhóm mới, xóa các lượt cùng bộ bấm giờ và giữ cờ dừng. Nhóm mới phải có phê duyệt và hạn mức riêng.

### Độ trễ và đối soát VNPT

Máy chủ ghi vnpt_timing cùng giao dịch chốt phản hồi. `saveEvaluationInvoice` chỉ nhận thông tin phiên, trialRevision, revision, billed và totalVnd. Số lượt từ 0 đến 30, tổng phí là số nguyên từ 0 đến 10¹² VND. Lượt bằng 0 yêu cầu tổng phí 0. Khởi đầu revision bằng 0, cập nhật phải khớp bản hiện tại. Gửi lại bản vừa lưu cùng dữ liệu không ghi trùng. Mỗi lô giữ tối đa 12 phiên bản trong vnpt_invoices. Nhật ký ghi số phiên bản. Khi phục hồi sang nhóm khác, xóa cả hai bảng dữ liệu cùng các lượt đánh giá.

## Kiểm tra ngoại tuyến và sao lưu định kỳ

Node 24 chạy mỗi lệnh một lần. Dùng cùng điều kiện bảo quản khóa và mã nguồn như phần phục hồi ở trên. Dùng dữ liệu giả, thư mục riêng ngoài kho mã và ngoài thư mục SQLite nguồn, tốt nhất trên ổ độc lập. Đường dẫn ARCHIVE_DIR phải tuyệt đối và đã tồn tại, cho phép tạo liên kết cứng. Không dùng đường dẫn do người dùng cuối cung cấp.

```sh
node scripts/checkpoints.mjs capture local SOURCE ARCHIVE_DIR
node scripts/checkpoints.mjs inspect local SOURCE ARCHIVE_DIR
node scripts/workspace-dr.mjs verify local SOURCE PATH.curnul-backup
```

- Gắn lệnh capture vào lịch của đơn vị sau khi được cấp quyền. Không để cùng nhóm chạy chồng lịch. Lệnh tạo bản sao mã hóa mới, thử phục hồi ngoại tuyến rồi công bố tên mới trong thư mục. Dấu thời gian bắt đầu và mã ngẫu nhiên nằm trong bản sao đã mã hóa. Không ghi đè hoặc xóa các bản cũ. Theo dõi dung lượng và áp dụng chính sách lưu riêng. Công cụ không cài lịch trên máy.
- Chạy inspect độc lập với capture. Đặt CURNUL_DR_MAX_AGE_MINUTES bằng ngưỡng nguyên dương do vận hành chọn, tối đa 7 chữ số. Nếu bỏ biến này, overdue là null và chưa kết luận về độ mới. ageMs tính từ đầu lúc chụp theo đồng hồ máy, không cho biết chính xác thời điểm giao dịch cuối. Lệnh thử lần lượt tối đa 8 thế hệ mới nhất cùng mã và môi trường, dừng ở bản đầu tiên hợp lệ. Chỉ các thế hệ do capture tạo mới tham gia danh sách. Đối chiếu tên và thời gian với biên bản lưu ở nơi độc lập để phát hiện tệp bị xóa hoàn toàn.
- Đọc cả mã thoát lẫn JSON. Với inspect, 0 là bản mới nhất đã kiểm tra đạt và không vượt ngưỡng đã đặt, 2 là phải đối chiếu vì có bản bị bỏ qua hoặc quá hạn, 1 là lỗi hoặc chưa tìm được bản dùng được. skipped đếm số bản đã bỏ qua trong lần dò. Không tự động chuyển hệ thống sang bản cũ. Số sự kiện khi kiểm tra gồm các sự kiện phát sinh lúc phục hồi.
- verify kiểm tra một tệp riêng, kể cả định dạng cũ. Bắt buộc đúng môi trường, mã nhóm và CURNUL_BACKUP_PASSPHRASE. Tạo mật khẩu dùng một lần trong bộ nhớ và thử phục hồi ở kho tạm. Không cần CURNUL_NEW_OWNER_PASSWORD hay quyền Blob. verify và inspect không công bố nhóm hoặc đọc kho nguồn. Cờ verified chỉ xác nhận khả năng phục hồi tạm. Cần kiểm tra quyền và đối chiếu nội dung trước khi vận hành.
- Với kho dev hoặc prod, capture cần quyền đọc, chọn đúng CURNUL_DR_TARGET và biến Blob như hướng dẫn trên. Chưa thử lịch thật hay kho từ xa. Dùng tài khoản vận hành hạn chế quyền, bảo vệ thư mục tạm và kiểm tra thư mục curnul-checkpoint-, curnul-dr- hoặc .pending- còn sót nếu máy hoặc tiến trình cha dừng đột ngột. Chỉ dọn sau khi xác minh không còn lệnh đang chạy.

## Theo dõi thay đổi và tạo bản sao thứ hai

Lệnh sau chạy ở tiền cảnh. Dùng cùng điều kiện về Node, quyền thư mục, mật khẩu và mã nhóm như capture. MIRROR_DIR phải là thư mục tuyệt đối đã tạo riêng bên ngoài repo và thư mục dữ liệu. Dùng đích khác với lịch sao lưu chính, ưu tiên ổ hoặc máy độc lập. Không dùng cùng thư mục cho nhiều tiến trình. Không đặt bí mật trong tham số.

```sh
node scripts/checkpoints.mjs watch local SOURCE MIRROR_DIR 60
node scripts/checkpoints.mjs inspect local SOURCE MIRROR_DIR
```

- Lệnh đầu chụp ngay, sau mỗi lượt đợi 60 giây rồi kiểm tra tiếp. Thay 60 bằng số nguyên 1–86400 giây, có thể thêm số lượt kiểm tra hữu hạn ngay sau đó. Khoảng đợi không bao gồm thời gian chụp và kiểm tra bản sao. Khi đặt CURNUL_DR_MAX_AGE_MINUTES, chọn khoảng đợi nhỏ hơn nửa ngưỡng tuổi. Công cụ chủ động chụp lại sau nửa ngưỡng ngay cả khi nguồn yên. Nếu bỏ biến này, chỉ chụp khi khởi động, dữ liệu đổi hoặc bản mới nhất bị mất hay thay đổi siêu dữ liệu.
- Với SQLite, theo dõi phiên bản dữ liệu trên cùng kết nối chỉ đọc, gồm giao dịch đã commit trong WAL. Dừng khi tệp nguồn bị thay thế hoặc không thể truy cập. Với dev và prod cần quyền được cấp, đúng CURNUL_DR_TARGET và khóa Blob. Mỗi lượt kiểm tra có thể tốn phí truy vấn và khi thay đổi sẽ tải ảnh chụp đầy đủ. Chưa chạy với Blob thật.
- Mỗi lần chụp tạo một tệp mã hóa hoàn chỉnh. Mã lượt nguồn chỉ dùng trong tiến trình. Thay đổi trong khi chụp có thể dẫn tới một lần chụp tiếp theo. Kết thúc hữu hạn kiểm tra lại nguồn, nếu còn thay đổi chưa ghi nhận thì thoát lỗi. Nhấn Ctrl+C để yêu cầu dừng, sau đó kiểm tra bằng inspect. Dừng tiến trình không bảo đảm đã chụp giao dịch cuối.
- Theo dõi mã thoát và lịch sử bên ngoài. Nếu lỗi đọc, ghi, quá hạn lúc hoàn tất hoặc đường dẫn thay đổi bất thường, điều tra và kiểm tra từng đích trước khi khởi chạy lại. Không xem thiếu dòng log là dấu hiệu thành công. Chạy inspect độc lập, đặt cảnh báo nếu không có bản còn hạn. Bảo quản các thế hệ theo chính sách riêng, công cụ không xóa bản cũ hay cài dịch vụ hệ thống.
- Khi phục hồi, đối chiếu các kho ở chế độ ngoại tuyến, chọn bản đã kiểm tra và đối chiếu mã phiếu cùng lịch sử trước khi cấp quyền. Không gộp hai bản SQLite bằng cách nối phiếu. Các lần ghi sau bản sao gần nhất vẫn có thể mất.

## J05 · Chứng nhận sau khi rời nhóm

Khi tác giả chọn ký từng mục, wallet nhận portable=true. Máy chủ áp dụng cùng kiểm tra cho toàn bộ lựa chọn, ký từng mục dưới dạng curnul-receipt-v1 rồi ký cả danh sách kèm các chữ ký trong curnul-portable-v1. Thiếu khóa sẽ dừng xuất theo chế độ này. Trình đọc kiểm tra cả hai cấp trước khi cho tải riêng tên, vai trò và phiên bản. Tệp cũ và tệp chưa ký giữ nguyên khả năng đọc.

## Mốc 5 · Duyệt mở lại chia sẻ

Khi setPilot khóa, máy chủ chốt danh sách reviewer đang bật của nhóm. Nếu chưa có người duyệt, chủ nhóm có thể đặt requireReview=true để bắt buộc duyệt. Khi có người duyệt, máy chủ tự bật chính sách này. Khóa cũ và khóa demo không có người duyệt lúc khóa, không bật tùy chọn, vẫn cho phép chủ nhóm tự mở. Gọi khóa lặp lại không đổi chính sách.

pilotDecision nhận actorId, sessionTag, revision mới nhất và decision. Chủ nhóm gửi request hoặc cancel. Người duyệt đủ quyền chọn approve để mở khóa ngay hoặc decline để giữ khóa. Sau 24 giờ kể từ lúc máy chủ nhận yêu cầu, khóa vẫn giữ nguyên và cần gửi lại. Mỗi thay đổi tăng phiên bản và ghi nhật ký. Hủy và từ chối có thể dùng dung lượng dự phòng. Phê duyệt cần dung lượng thường. Chỉ chủ nhóm và người duyệt đủ điều kiện nhận pilotReview gồm eligible và pendingUntil theo mili giây hoặc null.

Khi gỡ hoặc hạ vai trò người duyệt trong danh sách, máy chủ hủy yêu cầu đang chờ. Cấp lại vai trò không phục hồi quyền duyệt của đợt này. Chỉ khi không còn ai đủ quyền, chủ nhóm dùng replace để chốt lại người duyệt đang hoạt động chưa bị loại rồi gửi yêu cầu mới. Nếu hết chỗ thêm người mới và không thể cấp quyền cho thành viên đủ điều kiện, giữ khóa và chuyển vận hành xử lý.

## Mốc 5 · Phê duyệt qua tổ chức

Với chính sách tổ chức, chỉ tài khoản đăng nhập qua OIDC có liên kết đúng issuer, client và subject, đang được chỉ định và đang có vai trò reviewer cấp nhóm mới đủ điều kiện. Thư mời cục bộ, tên giống nhau và quyền duyệt riêng dự án không thay thế được các điều kiện trên. Máy chủ tính lại quyền ở mỗi quyết định. Chủ nhóm thấy pilotOrganization và số pilotCandidates, không nhận subject hay khóa của nhà cung cấp.

Khi bật chính sách trên khóa cũ, máy chủ chặn mở trực tiếp và chặn quyết định cũ. Chủ nhóm bấm Áp dụng chính sách tổ chức để ghi điều kiện vào cơ sở dữ liệu, tăng phiên bản và xóa yêu cầu đang chờ. Hoàn tất bước này trước khi sao lưu. Máy chủ có thể bổ sung mã nhóm từ phiên đã xác thực khi chỉ có một dòng meta thiếu cột workspace_code và chưa có liên kết tổ chức. Nếu mã xung đột, không ghi đè và không cho bất kỳ ai duyệt qua liên kết đó.

Khi mất cấu hình, khóa đã ghi điều kiện tổ chức vẫn giữ nguyên. Nếu cấu hình không thể đọc hoặc không nhận diện được nhóm trước lần ghi đầu tiên, không thể dựa vào biến môi trường để bảo đảm nhóm đã được bảo vệ. Xác nhận nhãn phê duyệt tổ chức và trạng thái khóa thực tế trước khi bắt đầu. Nếu phải đổi cấu hình, hủy yêu cầu đang chờ trước. Khôi phục cấu hình giống hệt trong thời hạn có thể làm người cũ đủ quyền trở lại.

## K04 · Điều kiện xác minh trên máy chủ

Chủ nhóm dùng setDependency với id, version, revision của phiếu đang chờ, requires là mã phiếu cần xác minh trước và enabled để thêm hoặc gỡ. Chỉ trong cùng nhóm. Nếu đã giữ lịch, gửi đúng mã booking sau khi chủ nhóm đồng ý hủy lịch. Thiếu mã hoặc dùng mã cũ khi đã có lịch mới bị từ chối. Tối đa 12 điều kiện trực tiếp mỗi phiếu. Không thêm chính mình, liên kết trùng hoặc phiếu hết hiệu lực. Gỡ liên kết hỏng bằng requires=null, enabled=false chỉ xóa cạnh không còn phiếu đích.

Máy chủ kiểm tra lại điều kiện ngay trong giao dịch verify. Từng phiếu điều kiện trực tiếp phải đang ở trạng thái verified. Phiếu đích thiếu hoặc chưa xác minh trả HTTP 409 DEPENDENCY_BLOCKED. Nếu từng sửa điều kiện, thao tác xác minh phải gửi revision hiện hành kể cả sau khi gỡ hết. Lệnh yêu cầu sửa và từ chối vẫn hoạt động. Liên kết đi theo mã phiếu qua các phiên bản. Khi phiếu điều kiện đã xác minh bị yêu cầu sửa, được tác giả sửa hoặc mất bằng chứng nguồn, các phiếu phụ thuộc đã xác minh trở về pending. Mỗi phiếu tăng một phiên bản, giữ bằng chứng, xóa quyền chia sẻ, xác nhận và trạng thái công khai. Duyệt lại theo thứ tự từ điều kiện tới phiếu phụ thuộc. Bản tải xuống trước đây vẫn nằm ở người nhận.

## K04–K05 · Điều kiện đặt ca

Phiếu thiếu điều kiện xác minh không thể giữ ca, kể cả khi đặt nhiều phiếu trong cùng lượt. Nếu bất kỳ phiếu nào bị chặn, cả lượt bị hủy. Máy chủ trả DEPENDENCY_BLOCKED cho yêu cầu hợp lệ bị chặn. Khi điều kiện mất hiệu lực, ca đang giữ được giải phóng và phân công vẫn còn. Không tự đặt lại sau khi đủ điều kiện. Giờ đã từ chối vẫn được tôn trọng khi chỉnh điều kiện trên cùng phân công.

## K05 · Thông báo hủy ca riêng tư

Khi một lượt giữ chỗ bị hủy trước lúc kết thúc, slotNotices trả tối đa 48 thông báo mới nhất cho từng tài khoản, gồm id ngẫu nhiên và start. Không kèm tên, mã phiếu, lý do hoặc mã đặt ca. Đánh dấu đã đọc bằng dismissSlotNotice với id và thông tin phiên. Gửi lại cùng yêu cầu không làm mất thông báo mới. Thông báo tự ẩn khi hết giờ, các dòng cũ được dọn khi ghi thông báo tiếp theo.

## J05 · Thu hồi quyền khi rời nhóm

Thành viên hiển thị số dự án, phiếu đã được cấp quyền xuất, phiếu đang chia sẻ và ca đang giữ theo dữ liệu chủ nhóm vừa tải. Khi chuyển sang người xem hoặc xóa tài khoản, máy chủ kết thúc phiên, gỡ quyền dự án, xóa quyền xuất và xác nhận trên cả phiếu chưa công khai. Trạng thái xác minh và lịch sử vẫn còn. Cấp lại vai trò không khôi phục quyền cũ. Người từng khai báo lịch cần mở lại giờ rảnh hoặc chọn xác nhận thủ công. Tài khoản chưa khai báo vẫn dùng quy trình thủ công mặc định.

## Mốc 2 · Kiểm tra trước khi đổi quyền hoặc xóa thành viên

Đây là thay đổi bắt buộc với ứng dụng gọi trực tiếp API. Sau khi tải state bằng phiên chủ nhóm, tìm thành viên trong members. Khi chủ nhóm xác nhận, gửi cùng actorId và sessionTag của phiên đang mở.

| Trường | Giá trị |
|---|---|
| action | setRole hoặc remove |
| id | Mã của thành viên đã chọn |
| expectedRole | Vai trò trước thay đổi từ members |
| expectedAccess | Giá trị memberAccess[id] từ cùng lần tải |
| role | Vai trò mới, chỉ gửi với setRole |

Khi chủ nhóm thao tác trên thành viên hợp lệ, thiếu một hoặc cả hai trường đối chiếu hoặc dùng dữ liệu cũ trả HTTP 409 STALE_VERSION. Sai kiểu hoặc sai định dạng mã trả HTTP 400 INVALID_INPUT. Phiên và quyền chủ nhóm vẫn được kiểm tra riêng. Nếu mất phản hồi, tải lại state, kiểm tra kết quả rồi yêu cầu chủ nhóm quyết định lại nếu cần. Không tự thay mã rồi gửi lại lệnh cũ.

## Đối chiếu kết quả theo hồ sơ

Máy chủ chỉ trả tổng hợp automation cho chủ tổ chức khi hoàn thành đủ 90 quyết định hợp lệ và thử nghiệm chưa dừng. Không trả kết quả bot khi cấu hình thay đổi hoặc chưa chốt lô. Khi khôi phục, lịch sử bot thiếu an toàn chặn công bố điểm của lô.

## Mốc 3 · Đối chiếu từng mã nguồn

Chỉ chủ nhóm nhận feedSync.rows cho lần pullFeeds thành công gần nhất. Mỗi dòng có source, id, version, withdrawn, outcome, storedVersion và storedWithdrawn. Hai trường cuối phản ánh thời điểm nhập. Khi nhận bản cũ, trạng thái rút ở nguồn có thể khác bản lưu. Không cộng số đã rút như kết quả thứ năm vì đây là thuộc tính của phiên bản. Nếu chi tiết thiếu hoặc sai, không suy ra từng dòng từ bảng tổng.

## Mốc 4 · Độ nhạy của kết quả duyệt có hỗ trợ

trial.targets chỉ trả tổng hợp cho chủ nhóm sau đủ 90 quyết định hợp lệ, không trả khi đã dừng. Mỗi phương pháp hỗ trợ có detection, citation và time. Trường met nhận true, false hoặc null khi thiếu dữ liệu. changedOnOmission đếm số lượt đổi trạng thái, kể cả chuyển sang hoặc từ null. unknownOnOmission đếm mọi lượt cho kết quả null. Không trả mã hồ sơ hoặc nhãn gốc.

## Mốc 2 · Gỡ quyền người duyệt

Khi còn việc đang xử lý, chỉ chủ nhóm nhận reviewImpact với tổng unlockedVotes và activeClaims. Số phiếu chưa khóa gồm cả phiếu phân xử. Ca đã dừng và ca của bộ cũ không hiện ở đây. Việc gỡ hoặc đổi vai trò người duyệt cần xác nhận lại nếu trạng thái duyệt đã thay đổi. Máy chủ trả 409 STALE_VERSION trước khi ghi. Mọi người duyệt dùng chung dữ liệu đối chiếu SOP, nên hoạt động của một người có thể làm chủ nhóm phải xác nhận lại lệnh dành cho người khác.

## T4 · Mô phỏng ngưỡng duyệt SOP

Máy chủ chỉ trả projects[].sopQueue cho chủ nhóm trong dự án có hạn mức. Mỗi phiếu đang chờ có mã, số tiền VND giả lập và số người đủ quyền riêng biệt. Thiếu số tiền hợp lệ thì hai giá trị cuối là null. Khi tác giả mất quyền đóng góp, số người đủ quyền duyệt phiếu là 0. Không trả thêm tên hay lịch.

## T4 · Ca duyệt theo từng phương án SOP

Với số tiền hợp lệ, schedule trả single và pair là giờ bắt đầu sớm nhất theo mili giây UTC cho một người và hai người khác nhau cùng ca. Giá trị null cần đọc cùng số người đủ quyền, trạng thái chặn, số lịch chưa rõ và tình trạng người đã phân công. Lịch thủ công, cũ hoặc thiếu chưa xác nhận ai rảnh. Danh sách rỗng còn mới là tạm dừng. Giữ chỗ hiện có cố định người và giờ, kể cả khi không còn lịch khai báo khớp. sopRefreshAt chặn hiển thị khi dữ liệu đến hạn. Không ghi lịch hoặc gửi thông báo.

## T4 · Lịch toàn nhóm

simulateSop chỉ dành cho phiên chủ nhóm. Gửi before và after gồm op là ≥ hoặc > và value là số nguyên dương VND nằm trong miền an toàn. Máy chủ tự lấy tất cả phiếu đang chờ ở dự án có hạn mức. Không nhận danh sách ứng viên từ trình duyệt. workspace.sopPlan trả hai phương án, quy tắc đã kiểm tra và cờ complete riêng. Phiếu thiếu số tiền không vào mẫu số. Không ghi quyết định hoặc giữ chỗ. Nếu cần sửa trạng thái phụ thuộc cũ, yêu cầu tải lại. Kết quả hết hiệu lực theo mốc cập nhật sớm nhất của các dự án tham gia.

## T4 · Giữ lịch nhóm và duyệt hai người

Chỉ phiên chủ nhóm nhận sopPlan.preview từ simulateSop. Gọi applySop với cùng before, after, preview và scenario bằng before hoặc after. Máy chủ từ chối danh sách người hoặc giờ do trình duyệt tự thêm. Nếu mất phản hồi, đọc state trước khi thử lại. Sau khi đặt, slots có thể kèm secondary. Người thứ hai đọc cosignTasks theo quyền hiện tại, gửi cosign với id, booking. Người chính gửi verify kèm booking và phiên bản lịch sử. Không dùng xác nhận này để chứng minh chữ ký số. Các trường hợp chặn được kiểm thử trong tests/simulateSop.test.ts.

## T4 · Đổi ca khi người thứ hai từ chối

declinePair nhận id và booking cùng thông tin phiên. Chỉ người thứ hai của ca đang hiệu lực được thao tác khi chưa xác nhận và trước giờ bắt đầu. Máy chủ kiểm tra lại vai trò, hạn mức, phiên bản và điều kiện phụ thuộc. Lệnh không nhận lý do tự do. Chỉ chủ nhóm nhận pairDeclines gồm mã phiếu và mốc giờ tương lai của phiên bản đang chờ. Danh sách người từ chối dùng riêng để xếp lịch trên máy chủ. Hành động làm mất hiệu lực các phương án đã xem trước.

## Biểu đồ tháng và thời gian xử lý

Sau PUT thành công có đường dẫn và ETag khớp yêu cầu, tiến trình có thể giữ bản chụp được mã hóa AES-256-GCM tối đa 15 giây. Giới hạn 128 mục, 4 MiB mỗi tệp, 8 MiB tổng dữ liệu mã hóa. Khóa ở cùng tiến trình, không bảo vệ khi máy chủ bị chiếm quyền. Đặt `CURNUL_SNAPSHOT_CACHE=off` để tắt. Các bản tải về từ GET không được đưa vào bộ nhớ đệm.

Chỉ phản hồi thành công có workspace của chủ nhóm mới kèm Server-Timing, đơn vị mili giây. wait là chờ hàng đợi, read gồm HEAD và tải nếu cần, process là hàm nghiệp vụ, put là ghi tệp, verify là kiểm tra sau đọc. Các lần thử được cộng theo bước. total tính từ lúc vào execute, gồm cả chi phí mở và đóng tệp. Không suy ra số lần trúng bộ nhớ đệm từ thời gian.

## Vùng thực thi API

Kho Blob của bản demo nằm ở sin1. [Cấu hình dự án](../vercel.json) đặt các hàm cùng vùng với kho, thay cho mặc định iad1 đã quan sát qua yêu cầu trạng thái. Cấu hình chỉ tác động tới nơi chạy hàm, không di chuyển dữ liệu. Với môi trường khác, đối chiếu vùng lưu trữ, quyền xử lý và yêu cầu của chủ dữ liệu trước khi chọn vùng. Xem [hướng dẫn Vercel](https://vercel.com/docs/functions/configuring-functions/region). Khi kiểm tra sau triển khai, phân biệt điểm vào mạng và vùng thực thi hàm. So sánh Server-Timing trên dữ liệu giả, tách lần khởi động đầu.

## Khi gỡ thành viên

Khi chủ nhóm gỡ thành viên, máy chủ khóa tài khoản, hủy các phiên và xóa salt, mã băm mật khẩu, bộ đếm lỗi cùng thời hạn khóa trong giao dịch thu hồi. Dữ liệu TOTP và mã khôi phục cũng bị thu hồi. SQLite bật secure_delete. Tên đã chuẩn hóa, mã tác giả, lịch sử và liên kết định danh đã khóa được giữ để tránh tái cấp nhầm. Việc này không thay đổi tài khoản ở nhà cung cấp OIDC.

Bảng retired_accounts chỉ lưu mã tài khoản để giữ hạn mức 50. Sau phục hồi sang nhóm mới, các danh tính lịch sử không chiếm chỗ, tên cũ vẫn được giữ. Với nhóm cũ, lần mời, đổi vai trò hoặc gỡ người thành công kế tiếp sẽ dọn dữ liệu kiểm tra mật khẩu còn lại của các tài khoản đã khóa do bị gỡ. Đọc trạng thái không tự chạy bước dọn. Tệp trước thay đổi và các bản sao lưu cũ cần quy trình lưu giữ riêng. Việc kiểm tra tệp hiện hành không chứng minh dữ liệu đã biến mất khỏi mọi bản sao.

## Đối chiếu hộp thư sau khi nhập

Chỉ chủ nhóm nhận `feedComparison` khi chi tiết của lần lấy thành công gần nhất còn hợp lệ. Mỗi mã trong biên nhận có một cặp version và withdrawn từ hộp thư tại thời điểm trả lời. Tra theo nguồn và mã, kể cả bản đã ghép. Giá trị null nếu thiếu mã, phiên bản sai hoặc thấp hơn, hoặc trạng thái rút khác ở cùng phiên bản. Khi truy vấn không thực hiện được, bỏ phần so sánh. Không gửi tiêu đề qua trường này. Không thay đổi biên nhận khi nhập tay.

Với HTTP 502, 503 hoặc 504 không chuyển hướng và không có Retry-After, máy chủ chỉ gọi lại trang GET bị lỗi một lần sau khoảng 150–250 ms. Dùng chung hạn 7 giây cho toàn bộ các trang và lần thử lại. Không tự thử lại với phản hồi giới hạn tốc độ, lỗi xác thực nội dung, lỗi mạng không rõ hoặc dữ liệu không hợp lệ. Mỗi lần lấy vẫn cần kiểm tra phiên và quyền lần nữa trước khi ghi cả lô.

## Đối chiếu hai bản sao

Trước khi chuyển sang nhóm phục hồi, đối chiếu hai tệp trên máy vận hành. Dùng cùng mã nhóm, môi trường và CURNUL_BACKUP_PASSPHRASE đã dùng khi tạo cả hai tệp. Giữ bí mật ngoài dòng lệnh và Git. Đặt bản cần kiểm tra trước, bản tham chiếu sau.

```sh
node scripts/workspace-dr.mjs compare local SOURCE FIRST.curnul-backup SECOND.curnul-backup
```

Thay local bằng dev hoặc prod cho bản đã tạo ở môi trường đó. Cả hai đường dẫn vẫn là tệp trên máy. Lệnh không truy cập Blob, không cần mật khẩu chủ nhóm mới và không công bố nhóm. Mỗi bản phải qua xác thực, kiểm tra SQLite và thử phục hồi trên bản tạm. Chỉ xuất kết quả tổng hợp sau khi dọn xong thư mục tạm. Khi có lỗi, kiểm tra mã thoát và xử lý lỗi trước khi so sánh lại.

| Trường | Cách đọc |
| --- | --- |
| verified | Cả hai bản đã qua thử phục hồi. Hai bản vẫn có thể khác nhau. |
| checkpointOrder | forward hoặc reverse theo giờ bắt đầu chụp đã xác thực. same-start nếu trùng giờ. unknown nếu thiếu thông tin. Không suy ra thời điểm ghi cuối từ tên tệp. |
| items | added chỉ có ở bản thứ hai. missing chỉ có ở bản đầu. advanced khi lịch sử bản đầu là đoạn đầu ngắn hơn của lịch sử bản thứ hai. regressed theo chiều ngược lại. diverged khi khác tác giả, khác chuỗi sự kiện chung hoặc cùng lịch sử nhưng khác dữ liệu. unchanged khi dữ liệu và lịch sử trùng. |
| events | Số sự kiện công việc trong hai bản trước khi thử phục hồi. |
| sources | Ghép theo nguồn và mã. So sánh phiên bản và tiêu đề, kể cả giá trị đánh dấu rút. Phiên bản cao hơn không chứng minh đã nhận đủ các lần thay đổi trung gian. |
| membership | Đếm mã tài khoản có thêm, thiếu hoặc đổi vai trò. Bản sao đã vô hiệu hóa tài khoản ngoài chủ nhóm nên không dùng chỉ số này để đếm người đang hoạt động. |
| audit | common đếm đoạn nhật ký giống nhau từ đầu. firstTail và secondTail đếm các dòng còn lại ở mỗi bên, gồm số lượt gỡ người và đổi vai trò. Nếu cả hai cùng có phần riêng, không lấy hiệu hai số để tính thay đổi ròng. |
| policyChanged | Trạng thái khóa chia sẻ, số phiên bản hoặc cấu hình duyệt mở khóa khác nhau. |

Ví dụ khi bản đầu chỉ có 1/3 phiếu, bản thứ hai có đủ 3/3, kết quả items.added bằng 2. Đảo thứ tự thì items.missing bằng 2. Nếu phát hiện thay đổi vai trò, lượt gỡ người hoặc thay đổi chính sách, đối chiếu với người quản lý quyền trước khi mời lại. Báo cáo không tự hợp nhất, không khôi phục quyền và không bao quát mọi bảng dự án, cặp liên kết hay giao dịch sau cả hai lần chụp.

## Sổ đối chiếu cục bộ

Chỉ dùng với SQLite cục bộ và dữ liệu giả. Tạo thư mục riêng trên ổ độc lập ngoài mã nguồn và ngoài thư mục dữ liệu, chỉ tài khoản vận hành có quyền truy cập (0700 trên POSIX). Đặt CURNUL_WITNESS_DIR thành đường dẫn tuyệt đối tới thư mục và CURNUL_WITNESS_KEY thành 32 byte ngẫu nhiên mã hóa thành 64 ký tự hex thường. Cất khóa riêng, khác mật khẩu bản sao. Bỏ cả hai biến để tắt. Vercel luôn bỏ qua.

Sau khi ghi, nếu thấy CURNUL_WITNESS_UNAVAILABLE, kiểm tra khóa, quyền, tính toàn vẹn và dung lượng. Giao dịch đã hoàn tất. Không gửi lại. Giữ nguyên sổ lỗi để điều tra. Lần ghi hợp lệ sau sẽ bổ sung phần còn thiếu nếu tiền tố khớp.

Dùng cùng cấu hình sổ, CURNUL_DR_DIR và CURNUL_BACKUP_PASSPHRASE của môi trường thử. Chạy `node scripts/workspace-dr.mjs witness local SOURCE FIRST.curnul-backup` với mã nguồn nhóm thay cho SOURCE. Mã thoát 0 nếu khớp, 2 nếu lệch (archive-behind, witness-behind, inconsistent), 1 nếu không thể xác minh. Đối chiếu work và audit riêng. Sổ không chứa dữ liệu để phục hồi.

## K06 · Rà phiếu đang hiển thị

Bộ quy tắc dùng chung nhận diện thêm refresh_token, biến môi trường mật khẩu sao lưu, mật khẩu chủ mới, khóa sổ đối chiếu và một số liên kết riêng thiếu giao thức. Các đường ghi dùng assertPublicText trả SENSITIVE_CONTENT với mẫu bị chặn. Kết quả âm tính không bảo đảm nội dung được phép công bố. Luôn dùng dữ liệu giả.

## K06 · Đo báo nhầm và bỏ sót

Quy tắc chung cho máy chủ và trình duyệt bổ sung tài khoản thụ hưởng, PIN, OTP có lời dẫn, mật khẩu tạm, nhãn hạn chế và đường dẫn riêng. Số giống điện thoại được gắn nhãn điện thoại, có thể thêm định danh khi có nhãn rõ. Mã công việc dài vẫn có thể bị chặn. Không bỏ kiểm tra chỉ vì có tiền tố mã phiếu.

## K06 · Rà phiên bản lưu trên máy chủ

Chỉ nhận `revisionPrivacy` kèm actorId và sessionTag khớp phiên chủ nhóm đang hoạt động. Từ chối mọi trường khác, kể cả danh sách phiếu. Máy chủ dùng phạm vi phiếu của chính phiên đó. Phản hồi gồm workspace thông thường và revisionPrivacy chỉ có số liệu. Trường bổ sung không có nội dung phiên bản cũ, tên người, mã phiếu hay đoạn trích. Truy vấn state thông thường không trả báo cáo.

Nếu lịch cũ cần sửa thì trả STALE_VERSION. Tải lại bằng state để xử lý lịch trước khi rà. Báo cáo không tự cấp quyền, sửa phiếu, thu hồi chứng nhận hay xóa lịch sử.

## K06 · Theo dõi cảnh báo từng phiên bản

Chủ nhóm gửi privacyCases kèm actorId và sessionTag để lấy danh sách cảnh báo trong phạm vi được xem. Mỗi dòng đại diện một phiên bản có cảnh báo, gồm mã phiếu hiện tại, số phiên bản lưu, phiên bản hiện hành, nhóm cảnh báo, trạng thái, số lần đổi trạng thái và mã xác nhận theo phiên. Không gửi văn bản cũ hoặc dấu kiểm tra nội bộ. Không lưu phản hồi vào bộ nhớ trình duyệt lâu dài.

Lệnh triagePrivacy dùng id, version, currentVersion, revision, token và status mới. Các trạng thái theo dõi gồm open, investigating, escalated và falseAlarm. Máy chủ kiểm tra lại phiên, quyền, lịch, nội dung và trạng thái. Danh sách thiếu bản hoặc quyết định cũ không còn khớp sẽ chặn ghi. Khi không nhận được xác nhận, rà lại danh sách để đọc trạng thái đã lưu. Không tự gửi lại lệnh. Nhật ký ghi người thao tác, hành động, thời gian và trạng thái đích. Không ghi nội dung, token hoặc mã phiếu vào nhật ký này.

## K06 · Giao tác giả kiểm tra cảnh báo

triagePrivacy cho phép chuyển open, investigating hoặc escalated sang assigned. Máy chủ suy ra tác giả gốc đủ quyền từ phiếu. Chủ nhóm có thể rút yêu cầu bằng open. Chỉ tác giả thành viên hoặc người duyệt đủ quyền nhận privacyTasks khi tải trạng thái. Trường này vắng mặt nếu không có yêu cầu. ackPrivacy nhận actorId, sessionTag, id, version, currentVersion, revision và token, không nhận văn bản hoặc người nhận. Lệnh hợp lệ chuyển assigned sang acknowledged. Sau đó chủ nhóm mới có thể đóng bằng closed hoặc mở lại bằng open. Từ closed chỉ có thể mở lại. Xác nhận gắn với cảnh báo của bản lưu. Khi phiếu hiện tại thay đổi, cần đọc lại trước khi thao tác. Đóng không xóa bằng chứng hay tắt kiểm tra chia sẻ.

## K06 · Hạn kiểm tra cảnh báo

Chỉ khi triagePrivacy chuyển sang assigned, chủ nhóm có thể gửi dueHours là số 24, 48 hoặc 72. Bỏ trường này để giao không hạn. Máy chủ tính dueAt theo mili giây Unix từ lúc ghi. Không nhận ngày do trình duyệt tự đặt. Thời hạn nằm trong mã xác nhận của cả hai bên. Nếu hạn thay đổi, cần tải lại trước khi phản hồi. Xác nhận muộn vẫn hợp lệ. Không tự đóng, không gửi thông báo ngoài ứng dụng và không dùng thời hạn để chấm điểm.

## Đăng nhập một tài khoản vào nhiều nhóm

Với một nhóm, có thể giữ cấu hình cũ. Để dùng chung nhà cung cấp và client, chuyển workspace, staff và pilotReview vào từng phần tử của mảng workspaces. Giữ các trường kết nối và flowKey ở cấp gốc. Mảng có 1–10 nhóm với mã riêng, tổng cấu hình vẫn tối đa 16.384 ký tự. Không trộn hai định dạng. Một mục sai sẽ tắt đăng nhập tổ chức cho toàn bộ cấu hình. Kiểm tra trên môi trường tách biệt trước khi áp dụng.

Khi có nhiều nhóm, GET /api/organization/status trả thêm requiresWorkspace bằng true. POST /api/organization/start nhận JSON chỉ gồm trường workspace là mã 20 ký tự hex thường. Với một nhóm, gửi {}. Giới hạn 256 byte. Mã hợp lệ về hình thức vẫn dẫn sang nhà cung cấp dù nhóm chưa được cấu hình. Máy chủ chỉ cấp phiên cho danh tính có trong danh sách của đúng nhóm. Không đưa mã nhóm vào URL đăng nhập.

## Chuyển nhóm trong phiên OIDC

POST /api/workspace nhận action switchWorkspace, actorId và sessionTag của phiên hiện tại cùng workspace là mã nhóm đích. Máy chủ kiểm tra danh tính thuộc cả hai danh sách, đối chiếu phiên và thu hồi phiên nguồn trước khi mở kho đích. Phiên mới không kéo dài thời hạn ban đầu. Chủ nhóm vẫn cấp quyền tại từng nhóm. Hai kho ghi độc lập nên lỗi sau bước thu hồi có thể buộc người dùng đăng nhập lại. Kiểm tra phiên hiện tại trước khi thao tác tiếp. Không tự gửi lại yêu cầu.

Khi Blob xác nhận ETag đã thay đổi và từ chối ghi, máy chủ chỉ thử lại bước bị từ chối, tối đa ba lần sau lượt đầu. Mỗi lần mở lại kho tương ứng và kiểm tra phiên hoặc quyền đích trên bản mới. Hai bước dùng chung ngân sách 24 giây kể cả chờ hàng đợi. Sau 21 giây máy chủ ngừng lên lịch thử lại. Đây là ngân sách xử lý, không bảo đảm thời gian phản hồi mạng.

Nếu mất phản hồi sau khi Blob nhận bản ghi, kết quả có thể đã có hiệu lực. Không tự gửi lại lệnh. Phiên nguồn có thể đã bị thu hồi và phiên đích có thể tồn tại mà trình duyệt chưa nhận cookie. Khi đăng nhập lại, kiểm tra danh sách phiên và thu hồi phiên không cần giữ.

Máy chủ đặt VERCEL_BLOB_RETRIES=0 một lần khi nạp server/drBlob.ts. Chính sách áp dụng cho toàn bộ SDK Blob trong tiến trình, gồm cả đọc và phục hồi. Lỗi mạng thoáng qua có thể trả về sớm hơn. Nếu SDK tự lặp PUT đã thành công nhưng mất phản hồi, chính lần ghi trước có thể làm ETag cũ nhận HTTP 412 và khiến ứng dụng chạy lại giao dịch. Khi nâng SDK, chạy lại tests/blobTransport.test.ts để đảm bảo một lần gửi cho tình huống này.

## Thu hồi phiên của một thành viên

Chủ nhóm gửi POST /api/workspace với action `revokeMemberSessions`, actorId, sessionTag, id của thành viên, expectedRole và expectedSessions lấy từ memberSessionGuards[id]. Máy chủ kiểm tra lại quyền chủ nhóm, tài khoản còn hoạt động, vai trò và dấu xác nhận trong cùng giao dịch. Không cho chọn chính mình, chủ nhóm hoặc tài khoản ở nhóm khác. Thiếu hoặc cũ dữ liệu xác nhận trả STALE_VERSION. Lỗi định dạng và trường thừa trả INVALID_INPUT.

Xóa các phiên của tài khoản và thiết lập TOTP dở dang trong nhóm hiện tại. Chỉ ghi sự kiện khi đã xóa ít nhất một phiên còn hạn ở thời điểm đối chiếu. Dọn cả các dòng hết hạn để chúng không có hiệu lực trở lại nếu đồng hồ máy chủ lùi. Không đổi mật khẩu, mã khôi phục, TOTP đã bật, vai trò, dự án, quyền xuất hoặc ca duyệt. Thao tác được dùng phần dung lượng dự phòng cho lệnh an toàn và không tự phát lại. Khi mất phản hồi, đọc lại trạng thái và kiểm tra nhật ký. Không có sự kiện mới có thể do không còn phiên để xóa.

Quyền đăng nhập vẫn còn. Phiên cấp sau giao dịch, phiên ở nhà cung cấp danh tính và phiên các nhóm khác nằm ngoài phạm vi lệnh. Thiết bị đang mở có thể còn hiển thị nội dung cũ đến khi làm mới. Máy chủ từ chối phiên đã thu hồi ở yêu cầu kế tiếp.

## Phục hồi có đối chiếu sổ

Dùng `restore-checked` khi đã bật [sổ đối chiếu cục bộ](#sổ-đối-chiếu-cục-bộ) trước sự cố. Lệnh `restore` thông thường vẫn hoạt động mà không kiểm tra sổ. Khi cần đối chiếu, không tự chuyển sang lệnh thường sau khi bị từ chối.

1. Dừng ghi ở nguồn và sổ. Giữ nguyên đường dẫn trong suốt lần chạy. Bảo vệ thư mục tạm và chỉ dùng bản sao do đơn vị quản lý.
2. Cấp CURNUL_BACKUP_PASSPHRASE, CURNUL_WITNESS_DIR và CURNUL_WITNESS_KEY tương ứng với nhóm nguồn. Đặt CURNUL_DR_DIR trỏ tới kho đích cách ly, ngoài thư mục sổ. Hai thư mục không được trùng hoặc chứa nhau. Cấp CURNUL_NEW_OWNER_PASSWORD mới, khác mật khẩu gốc, mật khẩu bản sao và khóa sổ.
3. Từ gốc kho, thay SOURCE bằng mã nhóm nguồn, PATH bằng đường dẫn đến bản sao. Chỉ hỗ trợ local.

```sh
node scripts/workspace-dr.mjs restore-checked local SOURCE PATH.curnul-backup
```

| Mã thoát | Kết quả | Hành động |
| --- | --- | --- |
| 0 | `relation: match` và mã workspace mới | Đăng nhập bằng tên chủ nhóm cũ và mật khẩu mới. Kiểm tra phiếu, vai trò, lịch sử, trạng thái chia sẻ và danh sách tài khoản trước khi cấp lại quyền. |
| 2 | `archive-behind`, `witness-behind` hoặc `inconsistent` | Không tạo nhóm. Đối chiếu riêng work và audit. Tìm bản mới hơn khi thiếu sự kiện trong bản sao. Khi thiếu sự kiện trong sổ hoặc có khác biệt, giữ nguyên hai bên và điều tra. |
| 1 | Lỗi đầu vào, kho, sổ hoặc bản sao | Dừng. Kiểm tra thông báo, khóa, quyền và đường dẫn. Nếu đã đến bước ghi đích, đối chiếu thư mục trước khi thao tác tiếp. |

Mã 2 vẫn có thể in `verified: true` vì bản sao đã qua kiểm tra trên bản tạm. Trường này không chứng minh bản sao khớp sổ. Không dùng riêng trường này để quyết định chuyển hệ thống. Không đưa mã nhóm, khóa, mật khẩu hoặc bản sao vào nhật ký công khai.

Sổ đối chiếu các sự kiện công việc và truy cập tại thời điểm đọc. Nếu cả sổ lẫn bản sao cùng thiếu một sự kiện, lệnh không phát hiện được. Sổ không so từng bảng hoặc khôi phục phần thiếu. Hãy đối chiếu riêng các nguồn và quyết định phát sinh sau thời điểm chụp.

## K06 · Phiên bản quản trị dự án

Chỉ chủ nhóm nhận `workspace.projects[].revision` qua API. Khi đổi vai trò, thành viên hoặc hạn mức, lấy phiên bản từ phiên chủ nhóm hiện tại. Nếu máy chủ trả `STALE_VERSION`, đọc lại dự án và kiểm tra thay đổi trước khi gửi lệnh mới. Người duyệt vẫn thấy hạn mức của chính mình. Phiên bản phiếu và phiên bản lịch cá nhân giữ nguyên chức năng.

## Sao lưu · Dữ liệu điều phối và lần kiểm tra cuối

Trước khi mã hóa, lệnh `backup` xóa các dòng trong `review_slots`, `review_notices` và `project_authorities` trên bản SQLite tạm. Cả đường sao chép cục bộ và tải từ Blob đều đi qua bước này. Lịch sử phiếu và nhật ký truy cập vẫn được giữ để đối chiếu. Nhật ký `setAuthority` có thể chứa người được cấp quyền, hạn mức và thời hạn tại thời điểm ghi. Hạn chế người được đọc bản sao và giữ khóa tách biệt. Không coi bản sao là dữ liệu ẩn danh. Bản sao cũ không tự thay đổi.

Khi chạy `watch` với số vòng hữu hạn, sau lần đọc phiên bản nguồn cuối, công cụ kiểm tra lại dấu nhận dạng tệp đã công bố và tuổi tính từ lúc bắt đầu chụp. Thiếu tệp, dấu nhận dạng khác, lỗi đọc thuộc tính, đồng hồ lùi về trước giờ chụp hoặc vượt ngưỡng tuổi đều khiến lệnh báo lỗi. Đúng bằng ngưỡng vẫn được chấp nhận. Đây là kiểm tra thuộc tính tệp tại thời điểm kết thúc. Dùng `inspect` để mở và thử phục hồi nội dung.

## Phạm vi thu hồi khi dùng chung nhà cung cấp OIDC

| Thao tác | Phiên đã cấp trong nhóm | Đăng nhập lại trong nhóm |
| --- | --- | --- |
| Bỏ định danh khỏi cấu hình | Yêu cầu mới bị chặn khi cấu hình có hiệu lực. Phiên chưa bị xóa có thể dùng lại nếu khôi phục cấu hình trước khi hết hạn. | Bị chặn trong thời gian tạm dừng. |
| Buộc đăng xuất | Xóa các phiên của tài khoản trong nhóm kể cả khi đang tạm dừng. | Có thể cấp phiên mới khi vẫn đủ quyền. |
| Đổi vai trò | Kết thúc phiên và gỡ quyền dự án. | Dùng vai trò mới nếu vẫn được phép đăng nhập. |
| Xóa thành viên | Vô hiệu hóa tài khoản, giữ liên kết cũ để từ chối cấp lại. | Cùng định danh của cùng issuer và client bị chặn kể cả khi có tên trở lại trong cấu hình. |

Ba thao tác của chủ nhóm không sửa nhà cung cấp hoặc kho nhóm khác. Bảng chỉ áp dụng cho liên kết đã tạo. Nếu một người chưa từng vào nhóm và chưa được cấp tài khoản cục bộ liên kết, phải gỡ mục cho phép trong cấu hình. Khi đổi issuer, client hoặc định danh, kiểm tra lại ánh xạ với tổ chức.
