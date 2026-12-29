# SafeSpend REST API

Base URL cục bộ là `http://localhost:4000/api`. Các API cần đăng nhập dùng `Authorization: Bearer <accessToken>`. Health check, đăng ký, đăng nhập, xác minh hoặc gửi lại mã đăng nhập 2FA, quên hoặc đặt lại mật khẩu và làm mới phiên không yêu cầu access token.

## Health and authentication

**Web** gửi `X-SafeSpend-Client: web` và bật `withCredentials`. Khi ghi dữ liệu qua `/auth`, trình duyệt phải gửi Origin khớp đúng một mục trong `CORS_ORIGIN`. Dùng đường dẫn cùng nguồn `/api` qua proxy. Access token chỉ nằm trong bộ nhớ. LocalStorage lưu dấu hiệu có phiên để đồng bộ các tab, không lưu token. Refresh token nằm trong cookie `safespend_refresh` với `HttpOnly`, `SameSite=Strict`, `Path=/api/auth` và `Secure` ở production. Khi tải lại trang hoặc gặp 401 trong phiên, web gọi `POST /auth/refresh` với JSON `{}`. Đăng xuất thành công sẽ xóa cookie và thu hồi phiên.

**Client gốc** không gửi header web, nhận refresh token trong JSON và gửi `{ refreshToken }` khi làm mới. Access token mặc định có hạn 15 phút. Refresh token thay đổi sau mỗi lần làm mới, có hạn 30 ngày và phiên kết thúc muộn nhất 90 ngày sau khi tạo.

**Xác minh email** dùng OTP sau đăng ký. Nếu `verificationSent` là `false`, tài khoản đã được tạo và người dùng có thể gửi lại mã. Web yêu cầu xác minh trước Dashboard. API trả 403 với `EMAIL_VERIFICATION_REQUIRED` khi tài khoản chưa xác minh yêu cầu chuyển tiền giữa ví, xuất báo cáo, đổi mật khẩu, bật/tắt 2FA hoặc sử dụng quyền quản trị.

**Mã OTP** gồm 6 chữ số, có hiệu lực 10 phút và tối đa 5 lần thử sai. Chỉ một lần xác minh có thể tiêu thụ mỗi mã. Đăng nhập dùng mã gắn với challenge, thay đổi 2FA dùng mã gắn với thao tác và phiên hiện tại. Mã mới thay thế mã cũ trong cùng bảng. Nếu đăng nhập trả `requiresTwoFactor`, hoàn tất bước 2FA trước khi lưu phiên. Khi gửi lại phải thay thế cả challengeToken. Giới hạn theo IP gồm 15 lượt đăng nhập mỗi 15 phút, 5 lượt yêu cầu mã và 20 lượt xác minh mỗi 10 phút, ngoài giới hạn chung của nhóm API xác thực.

| Method | Path | Mô tả |
|---|---|---|
| GET | `/health` | Kiểm tra API và MySQL |
| POST | `/auth/register` | Tạo tài khoản, ví chính và danh mục mặc định |
| POST | `/auth/google/nonce` | Web lấy nonce và cookie HttpOnly có hạn 10 phút để khởi tạo Google Identity Services |
| POST | `/auth/google` | Gửi `{ credential }` và cookie nonce. Máy chủ xác minh Google ID token, audience, nonce, email và định danh sub. Trả phiên hoặc yêu cầu 2FA |
| POST | `/auth/google/link` | Phiên đã đăng nhập, email đã xác thực trùng với email Google. Gửi `{ credential }` để liên kết chủ động |
| POST | `/auth/login` | Đăng nhập email/mật khẩu |
| POST | `/auth/login/2fa/verify` | Gửi `{ challengeToken, code }` để hoàn tất đăng nhập |
| POST | `/auth/login/2fa/resend` | Gửi `{ challengeToken }` để nhận mã và challenge mới |
| POST | `/auth/security/2fa/request` | Gửi `{ currentPassword, action }` với action là `enable` hoặc `disable` |
| POST | `/auth/security/2fa/verify` | Gửi `{ code, action }` trên cùng phiên để thay đổi 2FA |
| POST | `/auth/refresh` | Xoay refresh token |
| POST | `/auth/logout` | Thu hồi phiên hiện tại |
| GET | `/auth/me` | Hồ sơ tài khoản |
| PUT | `/auth/me` | Cập nhật tên |
| POST | `/auth/me/avatar` | Tải avatar (multipart `avatar`, tối đa 5 MB) |
| GET | `/auth/sessions` | Liệt kê phiên chưa thu hồi, thiết bị, IP và thời hạn |
| GET | `/auth/security/activity` | 30 sự kiện đăng nhập gần nhất, bao gồm đăng nhập thất bại, thiết bị/IP mới |
| GET | `/auth/security/risk` | Tổng hợp lần đăng nhập sai 24 giờ, số IP thử sai và đăng nhập lạ 30 ngày |
| DELETE | `/auth/sessions/:id` | Thu hồi phiên |
| POST | `/auth/email/otp/request` | Yêu cầu OTP xác thực email |
| POST | `/auth/email/otp/verify` | Xác minh OTP 6 chữ số |
| POST | `/auth/forgot-password` | Gửi hướng dẫn reset qua email |
| POST | `/auth/reset-password` | Đặt mật khẩu mới bằng OTP |
| PUT | `/auth/password` | Đổi mật khẩu |
| DELETE | `/auth/me` | Xóa tài khoản sau khi xác nhận mật khẩu |

Khi đăng nhập, SafeSpend so sánh User-Agent và IP với tối đa 30 phiên hoạt động gần nhất. Nếu phát hiện thiết bị hoặc IP chưa từng ghi nhận, hệ thống ghi AuditLog và tạo thông báo bảo mật (kèm push nếu thiết bị đã đăng ký). Các lần nhập sai mật khẩu với email tài khoản đã tồn tại cũng được ghi nhận; từ lần thứ 5 trong 15 phút, hệ thống gửi cảnh báo. `/auth/security/risk` tổng hợp các tín hiệu này. Đây là heuristic, không phải kết luận tài khoản bị xâm nhập; IP có thể thay đổi theo mạng và cảnh báo có thể có false positive. Người dùng có thể xem lịch sử và thu hồi phiên khác trong trang Cài đặt.

Trong development, OTP được ghi ở log backend nếu chưa cấu hình SMTP; production cần cấu hình `MAIL_HOST`, `MAIL_PORT`, `MAIL_USER`, `MAIL_PASSWORD` và `MAIL_FROM`.

## Financial workspace

Các endpoint có thao tác tạo/sửa/xóa dùng JSON và kiểm tra input bằng Zod.

| Method | Path | Mô tả |
|---|---|---|
| GET | `/dashboard` | Số dư, thu/chi và dữ liệu dashboard |\n| GET | `/forecast` | Dự báo số dư cuối tháng theo trung bình 3 tháng hoàn chỉnh trước đó |
| GET | `/cashflow?days=30` | Dòng tiền 1–90 ngày tới từ giao dịch định kỳ và công nợ đến hạn |
| GET, POST | `/wallets` | Danh sách/tạo ví |
| PUT, DELETE | `/wallets/:id` | Sửa/xóa ví |
| POST | `/wallets/transfers` | Chuyển tiền giữa hai ví |
| POST | `/wallets/external-transfers` | Ghi nhận khoản VietQR đã được người dùng chuyển từ app ngân hàng |
| GET | `/wallets/transfers` | Lịch sử chuyển tiền |
| POST | `/wallets/:id/adjustments` | Điều chỉnh số dư có ghi nhận giao dịch |
| GET, POST | `/categories` | Danh sách/tạo danh mục |
| PUT, DELETE | `/categories/:id` | Sửa/xóa danh mục |
| GET, POST | `/transactions` | Danh sách/tạo giao dịch |
| GET | `/transactions/:id` | Chi tiết giao dịch |
| PUT, DELETE | `/transactions/:id` | Sửa/xóa giao dịch |
| POST | `/transactions/check-duplicate` | Kiểm tra giao dịch có khả năng trùng |
| POST | `/transactions/risk-check` | Kiểm tra số tiền bất thường, giao dịch trùng và tần suất giao dịch trước khi lưu |

`/wallets/external-transfers` chỉ ghi nhận khoản người dùng xác nhận đã chuyển qua ứng dụng ngân hàng; SafeSpend tạo VietQR ở trình duyệt nhưng không gửi lệnh tới ngân hàng và không xác minh giao dịch đã hoàn tất.
| GET, POST | `/budgets` | Danh sách/tạo ngân sách |
| PUT, DELETE | `/budgets/:id` | Sửa/xóa ngân sách |

Danh sách giao dịch hỗ trợ lọc và phân trang. Web lưu từng dòng qua `POST /transactions`. Khi nhận HTTP 409 với mã `TRANSACTION_RISK_CONFIRMATION_REQUIRED`, giao diện hiển thị tín hiệu và chỉ gửi lại với `riskAcknowledged: true` sau khi người dùng xác nhận. Client khác có thể dùng `/transactions/risk-check` để xem trước. Các heuristic hiện gồm giao dịch trùng số tiền/thông tin trong khoảng 5 phút, khoản chi lớn hoặc cao gấp 4 lần trung vị lịch sử cùng danh mục, và từ 5 giao dịch trong một ví trong 10 phút. Đây là cảnh báo hỗ trợ kiểm tra, không phải kết luận gian lận và không tự động khóa ví hay xóa giao dịch. Các thay đổi số dư trong giao dịch, chuyển tiền và đóng góp mục tiêu được bảo vệ bằng database transaction; xung đột đồng thời trả HTTP 409 để client thử lại.

## Goals, debts, recurring, notifications, settings

| Method | Path | Mô tả |
|---|---|---|
| GET, POST | `/goals` | Danh sách/tạo mục tiêu tiết kiệm; hiển thị tiến độ và dự báo nguy cơ trễ hạn |
| PUT, DELETE | `/goals/:id` | Sửa/xóa mục tiêu |
| POST | `/goals/:id/contributions` | Đóng góp vào mục tiêu |
| GET, POST | `/assets` | Danh sách/tạo tài sản cá nhân |
| PUT, DELETE | `/assets/:id` | Cập nhật/xóa tài sản |
| GET | `/calendar?year=YYYY&month=M` | Dữ liệu thu chi theo ngày cho lịch/heatmap |
| GET, POST | `/expense-groups` | Danh sách/tạo nhóm chi tiêu và thành viên |
| POST | `/expense-groups/:id/expenses` | Tạo hóa đơn và chia phần cho thành viên |
| PATCH | `/expense-groups/:groupId/shares/:shareId/paid` | Đánh dấu phần chia đã thanh toán |
| DELETE | `/expense-groups/:id` | Xóa nhóm chi tiêu |
| GET, POST | `/debts` | Danh sách/tạo khoản phải trả hoặc phải thu |
| PUT, DELETE | `/debts/:id` | Sửa/xóa khoản nợ |
| POST | `/debts/:id/payments` | Ghi nhận khoản thanh toán |
| GET, POST | `/recurring` | Danh sách/tạo lịch giao dịch định kỳ |
| PUT, DELETE | `/recurring/:id` | Sửa/xóa lịch định kỳ |
| GET | `/recurring/:id/runs` | Lịch sử thực thi lịch định kỳ |
| GET | `/notifications` | Danh sách thông báo |
| PATCH | `/notifications/read-all` | Đánh dấu tất cả đã đọc |
| PATCH | `/notifications/:id/read` | Đánh dấu một thông báo đã đọc |
| DELETE | `/notifications/:id` | Xóa thông báo |
| GET, PUT | `/settings` | Đọc/lưu cài đặt người dùng |

## AI, receipts and reports

| Method | Path | Mô tả |
|---|---|---|
| GET | `/ai/status` | Kiểm tra Ollama/model |
| GET, POST | `/ai/conversations` | Liệt kê/tạo hội thoại |
| GET, DELETE | `/ai/conversations/:id` | Xem/xóa hội thoại của tài khoản |
| POST | `/ai/chat` | Chat dựa trên dữ liệu tài chính của tài khoản hiện tại |
| POST | `/ai/classify` | Đề xuất loại/danh mục giao dịch |
| GET | `/ai/analysis` | Phân tích chi tiêu |
| GET | `/ai/budget-recommendations` | Gợi ý ngân sách |
| POST | `/ai/report` | Tạo báo cáo bằng ngôn ngữ tự nhiên |
| POST | `/receipts` | OCR hóa đơn; multipart field `image`, tối đa 10 MB |
| GET | `/receipts` | Lịch sử hóa đơn của tài khoản |
| GET | `/receipts/:id/file` | Tải ảnh hóa đơn có xác thực |
| POST | `/receipts/:id/attach` | Gắn hóa đơn vào giao dịch |
| DELETE | `/receipts/:id` | Xóa hóa đơn và file |
| GET | `/reports/summary` | Báo cáo tổng hợp, tùy chọn `from`, `to` ISO datetime |
| GET | `/reports/export?format=csv\|xlsx\|pdf` | Tải báo cáo giao dịch |

## Giao dịch và sổ tài chính

`GET /transactions` nhận `page`, `limit`, `sort`, `order`, `search`, `type`, `categoryId`, `walletId`, `from`, `to`, `minAmount`, `maxAmount`. Khoảng ngày dùng ISO UTC. Kết quả là mảng kèm các header `X-Total-Count`, `X-Page` và `X-Page-Size`.

Khi tạo hoặc sửa giao dịch chia nhiều danh mục, gửi `categoryId: null` cùng `parts` gồm 2–20 phần tử `{ categoryId, amount }`. Tổng các phần bằng tổng giao dịch. Gửi `parts: []` khi chuyển về một danh mục. Lịch sử lưu theo lần sửa thành công có thay đổi nội dung.

Nhóm `/money` yêu cầu phiên đăng nhập và email đã xác thực. Xem [quy ước ghi sổ](finance-workspace.md) trước khi tích hợp.

| Method | Path | Dữ liệu hoặc tác dụng |
|---|---|---|
| GET, POST | `/money/templates` | Liệt kê hoặc lưu mẫu từ `{ transactionId, name }` |
| DELETE | `/money/templates/:id` | Bỏ mẫu |
| GET | `/money/transactions/:id/history` | Ngày tạo và các lần sửa với `before`, `after`, `createdAt` |
| GET, POST | `/money/installments` | Liệt kê hoặc tạo từ `{ name, principal, totalInterest, months, firstDue }`. Ngày đầu theo YYYY-MM-DD |
| DELETE | `/money/installments/:id` | Xóa kế hoạch chưa thanh toán |
| POST, DELETE | `/money/periods/:id/pay` | Ghi trả kỳ với `{ walletId }` hoặc hoàn tác |
| GET, POST | `/money/cards` | Liệt kê hoặc tạo thẻ từ `{ name, creditLimit, opening, statementDay, dueDay }` |
| DELETE | `/money/cards/:id` | Xóa thẻ trống |
| POST | `/money/cards/:id/entries` | Ghi `{ kind, amount, note, walletId }`. Loại `charge` để chi, `payment` để trả |
| DELETE | `/money/cards/:id/entries/:entryId` | Hoàn tác bút toán thẻ gần nhất |
| GET | `/money/rates` | Xem các tỷ giá đã lưu |
| PUT | `/money/rates/:currency` | Lưu `{ vndPerUnit }` cho USD hoặc EUR |

Khi trả nợ thẻ hoặc trả góp, bỏ qua `walletId` hoặc truyền `null` để ghi nhận thanh toán ngoài ví. Số tiền dùng VND nguyên và phải dương. Chỉ chọn ví VND thuộc tài khoản hiện tại.

## Thùng rác, ví chung và hỗ trợ

Các API mới dưới đây yêu cầu phiên đã đăng nhập và email đã xác thực. Xem [hướng dẫn web](web-features.md) về phạm vi chia sẻ, giới hạn và cấu hình Google.

| Method | Path | Mô tả |
|---|---|---|
| GET | `/trash` | Giao dịch đã xóa trong 30 ngày của tài khoản |
| POST | `/trash/:id/restore` | Khôi phục giao dịch và cập nhật ví gốc trong cùng giao dịch cơ sở dữ liệu |
| DELETE | `/trash/:id` | Xóa vĩnh viễn bản lưu |
| PUT | `/expense-groups/:id/members/:memberId` | Chủ nhóm mời bằng `{ email }`, gửi `{ email: null }` để thu hồi |
| GET | `/expense-groups/invitations` | Lời mời của tài khoản hiện tại |
| PATCH | `/expense-groups/invitations/:memberId` | Gửi `{ accepted: true }` để tham gia, `false` để từ chối hoặc rời nhóm |
| POST | `/expense-groups/:id/entries` | Chủ nhóm hoặc thành viên đã tham gia gửi `{ type, amount, note }`, số nguyên dương VND, loại income hoặc expense |
| GET | `/tickets?inbox=mine&page=1` | 20 yêu cầu mỗi trang. Hộp thư nhân viên gồm `team`, `assigned` và `unassigned` theo quyền phân công |
| POST | `/tickets` | Tạo yêu cầu với `{ subject, text }` |
| GET | `/tickets/:id` | Chủ yêu cầu, quản trị viên và nhân viên có quyền xử lý đọc hội thoại |
| PATCH | `/tickets/:id` | Gửi `{ text }` để trả lời hoặc `{ closed }` để đóng, mở lại |

## Admin

Các API quản trị yêu cầu xác thực email và quyền Super Admin (`admin`). Riêng `GET /admin/reports` cũng cho phép Admin vận hành (`operator`) đọc số liệu tổng hợp. Quyền xuất CSV chi tiết vẫn dành cho Super Admin.

| Method | Path | Mô tả |
|---|---|---|
| GET | `/admin/roles` | Số lượng tài khoản theo từng vai trò |
| PATCH | `/admin/users/:id/role` | Gửi `{ role }` với user, support, operator hoặc admin |
| GET | `/admin/dashboard` | Số liệu toàn hệ thống |
| GET | `/admin/users` | Tìm kiếm/phân trang user |
| PATCH | `/admin/users/:id/status` | Khóa/mở khóa user |
| GET, POST | `/admin/default-categories` | Quản lý danh mục mặc định |
| PUT, DELETE | `/admin/default-categories/:id` | Sửa/xóa danh mục mặc định |
| GET, PUT | `/admin/settings` | Xem/cập nhật cấu hình quản trị và model |
| GET | `/admin/audit-logs` | Nhật ký thao tác quản trị |
| POST | `/admin/notifications` | Tạo thông báo hệ thống |

## Common errors

- `400`: payload/query không hợp lệ.
- `401`: access/refresh token không hợp lệ hoặc hết hạn.
- `403`: tài khoản bị khóa hoặc thiếu role.
- `404`: tài nguyên không tồn tại hoặc không thuộc tài khoản.
- `409`: dữ liệu trùng hoặc xung đột ghi đồng thời.
- `503`: Ollama/model hoặc dịch vụ phụ thuộc chưa sẵn sàng.


### Smart financial notifications
- Creating or editing an expense can generate an in-app budget threshold alert and a category spending anomaly alert.
- A wallet balance below 100,000 VND can generate a low-balance alert after a transaction, wallet adjustment, transfer, or recurring transaction.
- Category anomaly detection compares the current calendar month's spending with the average monthly spend across the previous three complete calendar months. It alerts at 150% or more when current spend is at least 100,000 VND.
- Alert preferences are stored in `UserSettings.notificationPreferences`: `budget`, `wallet`, and `anomaly` can be toggled independently in Settings.
- FCM push delivery sends the same budget, low-wallet, and spending-anomaly alerts to registered Android/iOS devices. Invalid FCM tokens are removed automatically; device tokens are removed on logout.

### Firebase Cloud Messaging setup
1. Create a Firebase project and register the Android/iOS application IDs. Download `google-services.json` and `GoogleService-Info.plist` into the matching native app folders; never commit service-account credentials.
2. This repository currently contains Flutter source only under `mobile-app/`. Generate native folders locally if missing with `cd mobile-app && flutter create . --platforms=android,ios`, then apply Firebase's FlutterFire setup and the native configuration files.
3. In Firebase Console, create a service account with Firebase Cloud Messaging permissions. Set `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` in the backend deployment environment. Store the private key as a secret; when entering it as an environment value, preserve escaped `\\n` line breaks.
4. Run `npm install` in `backend`, `npx prisma generate`, and `npx prisma migrate deploy`. Run `flutter pub get` in `mobile-app` and build/run on a physical Android/iOS device with notification permission enabled.
5. Without Firebase credentials, the API continues to create in-app notifications and push delivery is skipped. Do not add Firebase service-account JSON or private keys to the repository.
\n\n### Monthly financial forecast\n- `GET /forecast` uses the authenticated user's wallet balances and transactions only.\n- The baseline is the average income/expense across the previous three complete calendar months, prorated for the remaining days in the current month.\n- Response includes actual month-to-date totals, expected remaining income/expense, projected month-end balance, historical category averages, data-confidence label, and warnings.\n- When there is no transaction history in the previous three months, the endpoint does not invent a baseline; expected remaining amounts are zero and confidence is `insufficient`.\n- This is a statistical estimate, not an AI/LLM-generated prediction or a guarantee of future balance.\n

### 30-day cash-flow projection
- `GET /cashflow?days=30` accepts 1–90 days (defaults to 30).
- Includes future occurrences of active recurring transactions within the requested window and outstanding debts with a due date in that window.
- Payable debts are projected as outflows; receivable debts are projected as inflows. Outstanding amount is principal minus paid amount.
- Returns event list, daily inflow/outflow/net and projected closing balance, plus the lowest projected balance/date.
- This is a schedule-based projection, not a guarantee. It excludes unscheduled day-to-day spending, and it does not create or execute transactions.


### Mục tiêu tiết kiệm

`GET /goals` trả về tiến độ, số tiền còn thiếu, mức cần tiết kiệm mỗi ngày/tháng và dự báo nguy cơ trễ hạn dựa trên đóng góp trong 30 ngày gần nhất. Dự báo chỉ là ước tính theo tốc độ gần đây, không phải cam kết kết quả.
\n\n### Nhắc nhở mục tiêu tiết kiệm\n\nBackend scheduler kiểm tra mỗi phút: nhắc trước hạn 7, 3 và 1 ngày; nhắc mục tiêu quá hạn theo ngày; cảnh báo hàng tuần nếu tốc độ đóng góp 30 ngày gần nhất dự báo không đạt mục tiêu. Thông báo dùng loại `goal`, tôn trọng tùy chọn thông báo của người dùng và được chống trùng bằng dedupe key. Push notification cần cấu hình Firebase như phần Push.\n

### Chỉ số sức khỏe tài chính cá nhân
- `GET /financial-health` trả về điểm 0–100, mức đánh giá, độ phủ dữ liệu, các thành phần và khuyến nghị.
- Điểm tổng hợp có trọng số: khả năng tiết kiệm (30%), kiểm soát chi tiêu (25%), quỹ dự phòng (20%), áp lực nợ (15%) và tiến độ mục tiêu (10%). Thành phần không đủ dữ liệu bị loại khỏi phép tính và trọng số được chuẩn hóa lại.
- Thu nhập/chi tiêu và số dư chỉ tính giao dịch/ví VND; thu nhập và chi tiêu bình quân dùng ba tháng lịch hoàn chỉnh trước tháng hiện tại. Dư nợ phải trả không được bù trừ với khoản phải thu.
- Đây là chỉ báo tham khảo, không phải tư vấn tài chính chuyên nghiệp. Dữ liệu thiếu không bị mặc định xem là tình trạng xấu.


### Trợ lý tài chính AI
- `GET /ai/status` kiểm tra Ollama và model đang cấu hình.
- `POST /ai/chat` nhận `message` và `conversationId` tùy chọn; lịch sử hội thoại được lưu theo tài khoản và chỉ chủ tài khoản mới có thể đọc/xóa.
- Ngữ cảnh AI gồm giao dịch gần đây, tổng hợp thu/chi, danh mục chi tiêu, ví, ngân sách, mục tiêu tiết kiệm và khoản nợ. Giao dịch gửi vào ngữ cảnh được giới hạn ở 100 bản ghi mới nhất; tổng hợp này không nhất thiết đại diện toàn bộ lịch sử dài.
- Nội dung ghi chú giao dịch không được đưa vào ngữ cảnh AI. AI chỉ đưa khuyến nghị, không tự thực hiện chuyển tiền hoặc sửa dữ liệu.
- Giao diện hỗ trợ lịch sử hội thoại, tạo/xóa cuộc trò chuyện, câu hỏi gợi ý và hiển thị trạng thái model. Ollama phải được cấu hình và chạy trên backend host.


### Ngữ cảnh phân tích nâng cao của SafeSpend AI
- Trợ lý tổng hợp tối đa 6 tháng giao dịch VND gần nhất, gồm xu hướng thu/chi từng tháng, số dư ròng, nhóm chi tiêu lớn, tình trạng ngân sách, ví, mục tiêu tiết kiệm và dư nợ phải trả.
- Tháng hiện tại được tách riêng; mức trung bình dùng các tháng hoàn chỉnh trước đó, tránh so sánh trực tiếp một tháng chưa kết thúc với tháng đầy đủ.
- Chỉ số tiền VND được tổng hợp cùng nhau; ví ngoại tệ vẫn được cung cấp riêng với mã tiền tệ, không cộng lẫn vào tổng VND.
- Tối đa 5.000 giao dịch được đưa vào phần phân tích theo thời gian; metadata nêu số dòng và giới hạn để AI thông báo khi dữ liệu có thể chưa đầy đủ.
- AI được hướng dẫn phân biệt số liệu thực tế với ước tính, nêu căn cứ trước khi khuyến nghị và hỏi làm rõ khi thiếu dữ liệu.


### AI Agent chủ động và mô phỏng kịch bản
- `GET /ai/agent/insights`: rà soát ngân sách đang hiệu lực, mức tăng chi theo danh mục so với trung bình 3 tháng trước, các cặp giao dịch chi có thể trùng trong vòng 5 phút, và mục tiêu tiết kiệm có nguy cơ chậm tiến độ. Trả về mức độ, căn cứ số liệu, khuyến nghị, số dư VND và dư nợ phải trả.
- `POST /ai/agent/simulate`: nhận `incomeChangePercent` (-100 đến 300), `expenseChangePercent` (-90 đến 300), `months` (1 đến 12); mô phỏng dòng tiền và số dư theo trung bình 3 tháng hoàn chỉnh gần nhất.
- Mô phỏng chỉ sử dụng giao dịch VND và ví VND; không cộng lẫn ngoại tệ. Các khoản chưa ghi nhận, lãi vay và biến động bất thường không nằm trong mô hình.
- Cảnh báo giao dịch trùng chỉ là gợi ý kiểm tra; không tự xóa/sửa giao dịch. Các cảnh báo dựa trên quy tắc xác định, không phải kết luận chắc chắn từ mô hình học máy.


### Kế hoạch tài chính cá nhân 7 ngày
- `GET /ai/agent/weekly-plan`: tạo kế hoạch chi tiêu cho 7 ngày tính từ ngày hiện tại; trả hạn mức mỗi ngày/tuần, mức chi thực tế từng ngày, phần hạn mức còn lại, mục tiêu tiết kiệm ước tính, khoản nợ đến hạn trong tuần và khuyến nghị.
- Hạn mức dựa trên chi tiêu VND của 3 tháng hoàn chỉnh gần nhất, ngân sách đang hiệu lực và số tiền cần dành mỗi ngày cho các mục tiêu tiết kiệm còn hạn. Nếu thiếu dữ liệu lịch sử, hạn mức trả về `null` thay vì tự đoán.
- Tiến độ được tính lại từ giao dịch đã ghi nhận mỗi lần tải hoặc bấm cập nhật; không tạo bảng lưu kế hoạch và không tự động ghi giao dịch/chuyển tiền.
- Kế hoạch là tham khảo; không bao gồm giao dịch chưa nhập và không bảo đảm dự đoán tương lai.


### Nhắc nhở tài chính chủ động
- Backend scheduler kiểm tra định kỳ: cảnh báo khi chi tiêu tuần đạt 80% hoặc 100% hạn mức lũy kế theo số ngày đã qua; chống gửi trùng theo tuần và ngưỡng.
- Tổng kết tuần được gửi vào 20:00 Chủ nhật theo giờ Việt Nam, gồm tổng chi tiêu, tỷ lệ so với hạn mức tuần và số ngày vượt hạn mức ngày. Hạn mức dựa trên dữ liệu VND; nếu thiếu lịch sử thì thông báo rõ thay vì tự đặt số.
- Nhắc ghi nhận chi tiêu lúc 20:00 mỗi ngày chỉ chạy khi người dùng chủ động bật tùy chọn này và chưa có giao dịch chi tiêu trong ngày. Tùy chọn mặc định tắt để tránh làm phiền.
- Các thông báo dùng loại `weekly` hoặc `daily`, lưu trong hộp thông báo và gửi push qua Firebase nếu thiết bị đã đăng ký. Người dùng có thể bật/tắt từng loại trong Cài đặt.
- Scheduler không tạo giao dịch, không chuyển tiền và không gửi nhắc nhở hằng ngày nếu tùy chọn chưa được bật.


### AI phát hiện chi bất thường và cơ hội tiết kiệm
- `GET /ai/agent/savings-opportunities`: phân tích chi tiêu VND theo danh mục, so sánh chi tiêu tháng hiện tại với trung bình của 3 tháng hoàn chỉnh trước đó và ước tính xu hướng cuối tháng theo số ngày đã qua.
- Đánh dấu danh mục có mức chi dự phóng tối thiểu 100.000 VND và cao hơn ít nhất 50% so với trung bình tháng trước đó (khi baseline ít nhất 50.000 VND).
- Trả về số đã chi, mức dự phóng, trung bình lịch sử, tỷ lệ sử dụng ngân sách (nếu có), gợi ý hành động và kịch bản tiết kiệm giả định 10% ở từng danh mục.
- Tổng tiết kiệm tiềm năng là tổng kịch bản giảm 10% trên các danh mục được phân tích; đây không phải cam kết tiết kiệm thực tế. Không tự sửa, xóa giao dịch hoặc thay đổi ngân sách.
- Chỉ dùng giao dịch VND của tài khoản hiện tại; trả metadata nếu truy vấn chạm giới hạn 5.000 giao dịch. Cần kiểm tra các khoản thiết yếu và dữ liệu đã nhập trước khi làm theo khuyến nghị.


### AI đề xuất và áp dụng ngân sách tháng
- `GET /ai/agent/monthly-budget-plan`: lấy giao dịch VND của ba tháng hoàn chỉnh gần nhất, tính chi tiêu và thu nhập trung bình theo tháng, khoản cần dành cho các mục tiêu tiết kiệm còn hạn và phân bổ ngân sách theo tỷ trọng chi tiêu từng danh mục.
- Khi có lịch sử thu nhập VND, tổng ngân sách đề xuất không vượt quá thu nhập trung bình trừ khoản dự phòng mục tiêu tiết kiệm. Nếu chưa có thu nhập lịch sử, endpoint chỉ đưa ra đề xuất tham khảo dựa trên chi tiêu cũ và nêu rõ giới hạn dữ liệu.
- Trả về các danh mục có lịch sử chi tiêu, mức trung bình, ngân sách đang có trong tháng và mức đề xuất. Người dùng có thể chỉnh sửa mức đề xuất trên giao diện.
- `POST /ai/agent/monthly-budget-plan/apply`: nhận danh sách `budgets` gồm `categoryId` và `amount`; xác thực tất cả danh mục thuộc người dùng và là danh mục chi tiêu trước khi ghi. Cập nhật ngân sách tháng hiện có mới nhất theo danh mục hoặc tạo ngân sách mới trong transaction.
- Chỉ áp dụng khi người dùng bấm xác nhận trên giao diện. Không tạo giao dịch, không chuyển tiền và không thay đổi số dư ví. Các mức đề xuất không thay thế việc kiểm tra chi phí thiết yếu.
- Integration assertions bao gồm preview, apply, kiểm tra ngân sách được lưu và từ chối danh mục của tài khoản khác.


### Trung tâm xử lý cảnh báo giao dịch
- `GET /ai/agent/fraud-alerts?status=all&limit=50`: liệt kê cảnh báo đã lưu và thống kê chờ xử lý, đã xác nhận rủi ro, cảnh báo nhầm, giao dịch an toàn. Bộ lọc trạng thái: `pending`, `confirmed`, `false_positive`, `safe`, `all`.
- Khi chạy `GET /ai/agent/fraud-detection`, tín hiệu mới được lưu vào RiskAlert theo fingerprint duy nhất của tài khoản; lần quét lại không ghi đè kết quả người dùng đã xử lý.
- `PATCH /ai/agent/fraud-alerts/:id/review`: body gồm `status` (`confirmed`, `false_positive`, `safe`) và `note` tùy chọn tối đa 500 ký tự. Mỗi lần xử lý được ghi vào AuditLog.
- Giao diện AIChat có trung tâm cảnh báo, bộ lọc, thống kê và thao tác xác nhận rủi ro/cảnh báo nhầm/an toàn.
- Mọi truy vấn và cập nhật đều giới hạn theo userId; người dùng khác không thể xem hoặc xử lý cảnh báo. Việc xác nhận là đánh giá thủ công, không tự khóa ví hay thay đổi giao dịch.

### AI phát hiện giao dịch đáng ngờ
- `GET /ai/agent/fraud-detection?days=90`: rà soát giao dịch chi VND trong 7–180 ngày, mặc định 90 ngày; tối đa 5.000 giao dịch.
- Phát hiện khoản có thể trùng, chi tiêu cao hơn nhiều so với trung vị danh mục và nhiều giao dịch dồn dập trong 30 phút.
- Trả về mức độ cần rà soát, căn cứ, giao dịch liên quan và khuyến nghị xác minh. Giao dịch định kỳ được loại khỏi kiểm tra trùng lặp.
- Đây là cảnh báo heuristic, không phải kết luận gian lận; không khóa ví, xóa giao dịch hoặc tự liên hệ ngân hàng. Chỉ phân tích dữ liệu VND thuộc tài khoản hiện tại.

### AI tối ưu phân bổ tài chính cá nhân
- `GET /ai/agent/financial-optimization`: phân tích thu nhập/chi tiêu VND trong ba tháng hoàn chỉnh, số dư ví VND, dư nợ, khoản đến hạn và mục tiêu tiết kiệm đang hoạt động.
- Đề xuất phân bổ tháng thành chi phí thiết yếu, chi tiêu linh hoạt, trả nợ, quỹ dự phòng (mục tiêu tối đa tương đương ba tháng chi phí thiết yếu) và mục tiêu tiết kiệm. Tên danh mục được đối chiếu bằng từ khóa để ước lượng thiết yếu; người dùng cần kiểm tra phân loại.
- Nếu thiếu lịch sử thu nhập, kế hoạch chuyển sang chế độ tham khảo dựa trên chi tiêu lịch sử và hiển thị cảnh báo, không khẳng định khả năng chi trả.
- `POST /ai/agent/financial-optimization/simulate`: mô phỏng 1–12 tháng theo tỷ lệ giảm chi linh hoạt/thiết yếu và khoản trả nợ thêm; chỉ trả kết quả, không thực hiện thanh toán.
- `POST /ai/agent/financial-optimization/apply`: sau khi người dùng xác nhận, lưu hạn mức ngân sách tháng cho các danh mục chi tiêu hợp lệ thuộc tài khoản. Không tự chuyển tiền, trả nợ hoặc đóng góp mục tiêu.
- Phân tích chỉ gộp VND; tối đa 5.000 giao dịch. Kết quả là ước tính từ lịch sử, không phải tư vấn chuyên nghiệp hoặc bảo đảm tương lai.

### AI dự báo dòng tiền và nguy cơ thiếu tiền
- `GET /ai/agent/cashflow-risk`: dự báo số dư theo ngày trong 30 ngày tới.
- Chỉ cộng số dư ví VND để tránh cộng lẫn các loại tiền. Lịch sử 90 ngày được dùng để ước tính thu/chi nền bình quân ngày; giao dịch đã gắn với recurringId được loại khỏi phần nền để tránh cộng trùng với lịch định kỳ tương lai.
- Mô phỏng các giao dịch định kỳ sắp đến hạn và các khoản công nợ đang mở/quá hạn có ngày đến hạn trong kỳ; khoản phải thu là dòng tiền vào, khoản phải trả là dòng tiền ra.
- Trả về số dư thấp nhất và ngày xảy ra, số dư cuối kỳ, ngày dự kiến âm đầu tiên, số ngày dự phòng ước tính, lịch từng ngày, sự kiện thu/chi và khuyến nghị.
- Trạng thái `critical` khi dự báo số dư âm; `warning` khi số dư thấp nhất dưới mức chi tiêu tương đương 7 ngày; còn lại là `stable`.
- Đây là ước tính theo dữ liệu đã ghi nhận, không tự tạo giao dịch, không tự chuyển tiền và không thể biết các khoản phát sinh chưa nhập. Các ví không phải VND được loại khỏi phép tính.
- Integration assertions kiểm tra cấu trúc 30 ngày, trạng thái hợp lệ, tổng số dư và cách ly tài khoản.


### Trung tâm bảo mật tài chính
- `GET /auth/sessions`: liệt kê các phiên còn hiệu lực của tài khoản hiện tại, gồm User-Agent, IP, thời điểm tạo, hạn dùng và cờ phiên hiện tại.
- `DELETE /auth/sessions/:id`: thu hồi một phiên thuộc tài khoản; nếu thu hồi phiên hiện tại, yêu cầu hiện tại có thể hoàn tất nhưng các yêu cầu tiếp theo cần đăng nhập lại.
- `POST /auth/sessions/revoke-others`: thu hồi tất cả phiên hoạt động khác, giữ nguyên phiên đang gọi API; trả về số phiên đã thu hồi.
- `GET /auth/security/activity`: hiển thị sự kiện đăng nhập, đăng nhập thất bại, thiết bị/IP mới, đổi/đặt lại mật khẩu, thay đổi tên hồ sơ và thu hồi phiên.
- Đổi mật khẩu ghi nhật ký bảo mật, tạo thông báo và thu hồi các phiên khác. Đặt lại mật khẩu bằng OTP thu hồi tất cả phiên và tạo thông báo.
- Giao diện Cài đặt có Trung tâm bảo mật để xem IP/User-Agent, thu hồi từng phiên hoặc đăng xuất tất cả thiết bị khác sau bước xác nhận.
- Việc nhận diện thiết bị dựa trên User-Agent và IP; đây không phải fingerprint phần cứng và IP có thể thay đổi theo mạng/VPN.


### AI phát hiện đăng nhập bất thường nâng cao
- Lịch sử IP và User-Agent của các lần đăng nhập thành công được đối chiếu từ nhật ký bảo mật 90 ngày, kể cả khi phiên cũ đã hết hạn hoặc bị thu hồi.
- `GET /auth/security/risk` trả thêm các tín hiệu: số lần đăng nhập thất bại 24 giờ, IP nhập sai, thiết bị/IP lạ 30 ngày, số lần đăng nhập vào khung giờ UTC chưa từng thấy, các khung giờ đã ghi nhận và mảng `signals` kèm mức độ.
- Khi phát hiện thiết bị mới, IP mới hoặc giờ đăng nhập khác thường, hệ thống ghi nhật ký và tạo thông báo trong ứng dụng; push được gửi nếu thiết bị đã đăng ký FCM.
- Phân tích giờ yêu cầu tối thiểu 5 lần đăng nhập trước trong 90 ngày và dùng giờ UTC; thay đổi múi giờ, lịch sinh hoạt, VPN hoặc mạng di động có thể tạo cảnh báo sai.
- Các tín hiệu là heuristic, không kết luận tài khoản bị xâm nhập và **không tự khóa tài khoản**. Người dùng chủ động kiểm tra lịch sử, đổi mật khẩu hoặc thu hồi phiên.

## Phần 2 trên web

Các đường dẫn dưới đây dùng tiền tố `/api`. Nhóm `/advanced` yêu cầu phiên hợp lệ và email đã xác minh. Xem [hướng dẫn và quy tắc nghiệp vụ](web-part-two.md).

| Phương thức | Đường dẫn | Nội dung |
| --- | --- | --- |
| GET, POST | `/advanced/rules` | Liệt kê hoặc tạo với `keyword`, `categoryId`, tùy chọn `active` |
| PATCH, DELETE | `/advanced/rules/:id` | Sửa, bật/tắt hoặc xóa quy tắc của tài khoản |
| POST, PUT | `/budgets`, `/budgets/:id` | Tùy chọn `rolloverEnabled` cho ngân sách tháng |
| POST | `/advanced/budgets/:id/rollover` | Chốt tháng đã kết thúc, trả `carry` và `destination`. Chuyển lại trả 409 |
| GET, POST | `/advanced/challenges` | Xem tiến độ, huy hiệu hoặc tạo với `name`, `targetAmount`, `challengeDays` |
| POST | `/goals/:id/contributions` | Góp vào thử thách, dùng cùng cơ chế ghi sổ và hoàn tác của mục tiêu |
| GET, POST | `/recurring` | Gói có `isSubscription: true`, `merchant`, `type: expense`, `walletId`, `amount`, `frequency` monthly hoặc yearly và `startAt` |
| PUT, DELETE | `/recurring/:id` | Sửa ngày `nextRunAt`, trạng thái `isActive` hoặc xóa lịch |
| GET, POST | `/expense-groups` | Dùng bộ lọc `?family=true` hoặc tạo với `isFamily: true`, `name`, `members` |
| POST | `/expense-groups/:id/members` | Chủ ví gia đình thêm thành viên bằng `name`, mặc định chỉ xem |
| PATCH | `/expense-groups/:id/members/:memberId/role` | Chủ ví đặt `role` là `viewer`, `contributor` hoặc `editor` |
| POST | `/transactions` | Khi đồng bộ gửi thêm `draftId` UUID, `offlineOwner` và `date`. Lần đầu trả 201, gửi lại thành công trả 200 với `id` và `replayed: true`. Trùng mã nhưng khác nội dung trả 409 |

Nếu giao dịch trả 409 với `TRANSACTION_RISK_CONFIRMATION_REQUIRED`, yêu cầu người dùng xác nhận trước khi gửi lại cùng nội dung và thêm `riskAcknowledged: true`.

## Phần 3 · Vận hành website

Các đường dẫn dưới đây dùng tiền tố `/api`. Chỉ `GET /site` là công khai. Các đường dẫn `/admin` mới yêu cầu Super Admin đã xác minh email. Xem [quy trình vận hành](web-part-three.md).

| Phương thức | Đường dẫn | Nội dung |
| --- | --- | --- |
| GET | `/site` | Trạng thái bảo trì, hạn mở lại, thông báo công khai khi đang bảo trì và danh sách `disabledPages`. Không lưu đệm |
| GET | `/admin/controls` | Trả `catalog` và `settings`, bao gồm `revision` |
| PUT | `/admin/controls` | Gửi `revision`, `disabled` là mảng khóa chức năng, `maintenance` là boolean, `message` tối đa 300 ký tự và `until` là thời gian ISO UTC hoặc null. Phiên bản cũ trả 409 |
| GET | `/admin/activity?days=30` | Khoảng 7, 14, 30 hoặc 90 ngày. Trả `series` theo ngày, số tài khoản riêng biệt `unique` và múi giờ |
| GET | `/admin/support-team` | Danh sách nhân viên đủ điều kiện, số yêu cầu chưa đóng theo nhân viên và số chưa giao |
| PATCH | `/admin/tickets/:id/assignment` | Gửi `assigneeId` mới và `expectedAssigneeId` hiện tại. Dùng null để thể hiện chưa phân công. Xung đột hoặc yêu cầu đã đóng trả 409 |
| GET | `/admin/notifications/preview?audience=support` | Đếm tài khoản đủ điều kiện nhận thông báo |
| POST | `/admin/notifications` | Gửi `title`, `body`, tùy chọn `audience` và `expectedCount`. Mặc định là `all`. Số lượng thay đổi hoặc không có người nhận trả 409 |
| GET | `/admin/notifications` | Lịch sử, gồm nhóm người nhận và số lượt đọc. Mỗi lần gửi mới có mã riêng |

Giá trị `audience` hỗ trợ `all`, `user`, `support`, `operator`, `admin`, `verified`, `unverified` và `active7`. Hộp thư `assigned` và `unassigned` chỉ liệt kê yêu cầu chưa đóng. Hộp thư `team` gồm các yêu cầu nhân viên có thể xử lý. Quản trị viên xem tất cả.

API nghiệp vụ tạm tắt trả 403 với `FEATURE_DISABLED`. Khi bảo trì, API nghiệp vụ của tài khoản ngoài nhóm quản trị trả 503 với `MAINTENANCE`, thông báo và thời điểm mở lại nếu có.

## Phần 4: tài chính nâng cao

Xem [danh sách endpoint, dữ liệu và quy tắc tính toán](web-part-four.md#api).

## Phần 5: bảo mật và trải nghiệm

Xem [cấu hình và API](web-part-five.md#api).
