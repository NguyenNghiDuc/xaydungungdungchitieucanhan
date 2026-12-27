# Chuyển khoản qua đối tác thanh toán

## Trạng thái hiện tại

SafeSpend hiện chưa có adapter đối tác ngân hàng/thanh toán hoặc thông tin xác thực merchant. Vì vậy chuyển khoản liên ngân hàng bị khóa mặc định: API trả trạng thái chưa sẵn sàng, không trừ số dư, và luồng VietQR xác nhận thủ công cũ trả HTTP 410. Không chọn endpoint hay diễn giải VietQR/NAPAS như dịch vụ chi tiền nếu chưa có hợp đồng API chính thức.

Migration bổ sung trạng thái chuyển khoản, khóa idempotency, mã tham chiếu theo từng đối tác và biên nhận webhook. Các chuyển khoản ngoài cũ được giữ trạng thái chờ đối soát, không tự động báo thành công hoặc hoàn tiền.

## Cấu hình

Các biến cấu hình backend trong `backend/.env`:

```dotenv
PAYMENT_PROVIDER=
PAYMENT_ENVIRONMENT=SANDBOX
PAYMENT_ENABLE_PRODUCTION=false
PAYMENT_MAX_TRANSFER_VND=
PAYMENT_DAILY_LIMIT_VND=
```

Giữ trống provider và hạn mức đến khi đã cài adapter và được đối tác cấp tài khoản, credentials, quyền chi tiền và tài liệu tích hợp chính thức. Giữ các secret ở môi trường backend/secret manager; không đưa chúng vào frontend, database, log, mã nguồn hoặc file `.env` được commit.

Adapter phải báo chưa sẵn sàng nếu thiếu credential hoặc cấu hình môi trường. `PRODUCTION` luôn bị khóa trừ khi bật rõ `PAYMENT_ENABLE_PRODUCTION=true`; không chuyển sang production để thử nghiệm. Cấu hình sandbox và production phải dùng bộ credentials, URL và webhook secret tách biệt theo tài liệu của đối tác. Thiết lập hạn mức giao dịch/ngày trước khi bật.

## Hợp đồng adapter

Registry tại `backend/src/services/payment-provider.js` hiện rỗng. Chỉ đăng ký adapter sau khi xác minh tài liệu chính thức của đối tác. Mỗi adapter cần:

- `name`, `isConfigured({ environment, env })` và `capabilities.idempotency === true`.
- `listBanks()` trả danh sách `{ code, name, shortName? }`.
- `lookupRecipient({ bankCode, accountNumber })` là tùy chọn; nếu có, chỉ trả tên nhận được xác minh từ đối tác.
- `initiateTransfer({ bankCode, accountNumber, recipientName, amount, currency, note, idempotencyKey })` trả trạng thái chuẩn `PENDING`, `PROCESSING`, `SUCCESS`, `FAILED` hoặc `REVERSED`, kèm `providerReference` khi được cấp.
- `getTransferStatus({ providerReference, idempotencyKey })` truy vấn trạng thái thật từ đối tác.
- `verifyWebhook({ rawBody, headers })` xác minh chữ ký trên raw body, kiểm tra tính mới/replay theo đúng spec của đối tác rồi mới chuẩn hóa event `{ eventId, providerReference, status, ... }`.

Chỉ đánh dấu lỗi khởi tạo là từ chối chắc chắn khi tài liệu/API của đối tác đảm bảo lệnh không được tiếp nhận. Timeout hoặc kết quả không rõ ràng phải để giao dịch chờ đối soát và truy vấn lại bằng cùng idempotency key; không gửi lệnh mới với key khác. Không log request/response chứa credentials, OTP hoặc dữ liệu thanh toán nhạy cảm.

Mỗi đối tác có thể yêu cầu bước xác thực người dùng riêng. Không tự dựng OTP, redirect hay bước xác nhận chung khi chưa có API contract; bổ sung luồng đó trong adapter và giao diện chỉ sau khi đối tác xác nhận quy trình, callback và dữ liệu được phép chuyển.

## API ứng dụng

- `GET /api/payments/provider`: trạng thái sẵn sàng và môi trường, không trả credentials.
- `GET /api/payments/banks`: danh sách ngân hàng từ đối tác.
- `POST /api/payments/recipients/lookup`: tra cứu tên nếu adapter hỗ trợ.
- `POST /api/payments/transfers` với header `Idempotency-Key`: tạo lệnh chuyển.
- `GET /api/payments/transfers/:id?refresh=true`: truy vấn và đối soát trạng thái.
- `POST /api/webhooks/payments/:provider`: nhận webhook trên raw request body.

Các API ứng dụng yêu cầu tài khoản đã xác minh email. Lệnh chuyển kiểm tra quyền sở hữu ví VND, số dư, hạn mức, ngân hàng và idempotency; cập nhật giao dịch/số dư cùng Prisma transaction. Giao dịch thất bại hoặc bị đảo ngược được hoàn số dư đúng một lần; webhook lặp được deduplicate theo provider và event ID.

Sau khi triển khai, dùng `docker compose exec backend npx prisma migrate deploy` và chạy các test backend trước khi bật sandbox. Không coi mock trong test là adapter hay kết quả giao dịch thật.
