# Curnul · NoSleepClub

**[Web demo](https://curnul.vercel.app)** · [Proposal VI / EN](docs/PROPOSAL.md) · [Roadmap](docs/ROADMAP.md) · [Bàn giao](docs/HANDOFF.md)

Curnul theo dõi đóng góp trong vận hành ngân hàng. Một giao dịch đúng 50 triệu đồng có còn cần kiểm soát viên sau khi quy trình đổi từ “từ 50 triệu” sang “trên 50 triệu”? Mở **Change analysis** để thử. Dùng **Contribution map** để xem ai viết và ai kiểm tra, **Coverage simulator** để thử nhân sự vắng mặt, **Blockers** để truy nguyên một hồ sơ đang chờ.

Independent bilingual hackathon prototype. All records are synthetic. Local state is editable. Simulated approvals are not real credentials. Do not enter real data. No backend, production identity, live AI or banking integrations are connected.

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
