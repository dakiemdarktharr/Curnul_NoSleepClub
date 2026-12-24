# Curnul · NoSleepClub

**[Workspace đăng nhập](https://curnul.vercel.app/#workspace)** · **[Web demo](https://curnul.vercel.app)** · [Proposal VI / EN](docs/PROPOSAL.md) · [Roadmap](docs/ROADMAP.md) · [Bàn giao](docs/HANDOFF.md)

[Tài khoản demo Gia Bình](https://curnul.vercel.app/) có hai dự án cá nhân Folio và Atlas, hai nhóm riêng Pixel Studio và NoSleep Club, cùng nhóm công ty [Northstar Bank](https://curnul.vercel.app/#demo/company) do Bình quản lý. Chọn ngày để xem đóng góp của Bình hoặc vào công ty để xem cả nhóm. Chỉ dùng dữ liệu giả lập.

Trong Northstar Bank, mở hàng đợi để phân công người duyệt. Một giao dịch đúng 50 triệu đồng có còn cần kiểm soát viên sau khi quy trình đổi từ “từ 50 triệu” sang “trên 50 triệu”? Mở **Change analysis** để thử. Dùng **Contribution map** để xem ai viết và ai kiểm tra, **Coverage simulator** để thử nhân sự vắng mặt, **Blockers** để truy nguyên một hồ sơ đang chờ.

Two modes share the same site. The public dashboard runs local simulations. Sign in for a separate, server-backed workspace with SQLite, invitations, scoped access and versioned evidence. Only use fictional data and unique test passwords. No verified real-world identity, live AI or banking integration.

**Thử với hai tài khoản** — Chọn Đăng nhập → Tạo không gian. Lưu mã nhóm, tên và mật khẩu thử. Mời một thành viên và mở cửa sổ riêng tư để nhận lời mời. Thành viên gửi đóng góp. Chủ nhóm làm mới, duyệt và cho phép xuất. Thành viên xác nhận, tải về hoặc chia sẻ cho người xem. Xem [backend](docs/BACKEND.md) và [điều kiện kết nối VNPT](docs/VNPT.md).

Trong **Hồ sơ của tôi**, xem lịch theo ngày và tải các chứng nhận được phép giữ. [Mở tệp đã lưu](https://curnul.vercel.app/#wallet) ngay trên thiết bị. Chữ ký bản demo giúp kiểm tra nội dung khi ngoại tuyến. Chưa xác minh nơi làm việc hoặc hiệu lực hiện tại.

Trong bản mã hiện tại, chủ nhóm có thể vào **Thành viên → Buộc đăng xuất** để kết thúc phiên của một người trên mọi thiết bị trong nhóm đó. Người này vẫn có thể đăng nhập lại. Xem [hướng dẫn khi mất thiết bị](docs/HANDOFF.md#khi-thành-viên-mất-thiết-bị).

## Chạy cục bộ

Node 24 + npm. Dùng một bản sao riêng cho mỗi thành viên.

```sh
git clone https://github.com/dakiemdarktharr/Curnul_NoSleepClub.git
cd Curnul_NoSleepClub
npm ci
npm run dev
```

Mở địa chỉ Vite in ra. Chọn VI hoặc EN ở thanh trên. Dùng Settings → Reset demo để khôi phục các đóng góp và phê duyệt mẫu đã lưu trong trình duyệt. Các bài mô phỏng độc lập được đặt lại khi rời màn hình.

## Kiểm tra trước khi bàn giao

```sh
node scripts/audit.mjs
npm run check
npx playwright install chromium --only-shell
npm run e2e
```

## Tài liệu

| Việc cần làm | Điểm bắt đầu |
|---|---|
| Tiếp quản từ máy khác | [AGENTS](AGENTS.md) · [Handoff](docs/HANDOFF.md) · [Agent workflow](docs/AGENT_WORKFLOW.md) |
| Xem sản phẩm và phạm vi đã duyệt | [Proposal](docs/PROPOSAL.md) · [Decisions](docs/DECISIONS.md) |
| Phát triển | [Kiến trúc](docs/ARCHITECTURE.md) · [Lộ trình](docs/ROADMAP.md) |
| Nghiệm thu | [QA](docs/QA.md) · [Rủi ro vòng K](docs/RISKS.md) |
| Đối chiếu thị trường | [VERYFY và tiêu chí 3.2](docs/COMPETITION.md) · [Workforce planning](docs/WORKFORCE.md) |

Mục tiêu 5/11 nhiệm vụ khác biệt (45,5%) chưa được kiểm chứng. Số bài test tự động thành công không phải số tính năng khác biệt.
