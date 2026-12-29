# Phần 5 – Bảo mật và trải nghiệm

## Tính năng

- **Cài đặt → Google Authenticator:** xác minh email, quét QR hoặc nhập khóa TOTP, xác nhận mã 6 số. TOTP chuẩn RFC 6238 (SHA-1, 30 giây, dung sai một bước), khóa riêng được mã hóa AES-256-GCM, ràng buộc tài khoản. Mã đã dùng không thể dùng lại; thử sai bị giới hạn. Lưu 8 mã khôi phục dùng một lần (chỉ lưu HMAC trên máy chủ); có thể tạo lại hoặc tắt bằng xác minh email và mã Authenticator/khôi phục. Khi thay đổi TOTP, các phiên khác bị thu hồi. Nếu cả OTP email và TOTP được bật, ưu tiên TOTP; không dùng email để bỏ qua Authenticator. Mất cả thiết bị lẫn mã khôi phục không tự động bỏ qua 2FA: liên hệ hỗ trợ.
- **Cài đặt → Passkey / Face ID:** xác minh email (và TOTP nếu bật), tạo passkey trên thiết bị; dùng nút Passkey ở trang đăng nhập. Trình duyệt/hệ điều hành quyết định Face ID, vân tay, PIN hay khóa bảo mật. SafeSpend dùng SimpleWebAuthn, kiểm tra challenge dùng một lần, origin, RP ID, chữ ký và user verification; chỉ giữ khóa công khai, không thu thập sinh trắc học. Passkey vẫn phải đi qua 2FA nếu tài khoản đã bật. Có thể xóa credential từ Cài đặt với xác minh tăng cường kể cả khi tên miền cũ không còn dùng.
- **Thông báo nền:** bật cho từng trình duyệt sau khi cấp quyền. Service worker bản production nhận Web Push (khác FCM cho Flutter), hiện lời nhắc chung không chứa nội dung tài chính; bấm để mở hộp thông báo. Máy chủ kiểm tra thông báo chưa đọc mỗi phút, gửi theo phiên còn hiệu lực, bỏ subscription hết hạn/thu hồi. Độ trễ, khả năng nhận lúc đóng/trình duyệt hạn chế phụ thuộc hệ điều hành và dịch vụ push. iOS/iPadOS cần web app đã thêm vào màn hình chính và môi trường hỗ trợ.
- **Sao lưu cá nhân:** xác minh email và Authenticator nếu bật, tải JSON có phiên bản chứa hồ sơ, ví, giao dịch (gồm thẻ, phần chia, lịch sử), ngân sách, chuyển tiền, trả góp, thẻ, báo cáo, tác vụ, tài sản, đầu tư, kế hoạch, cấu hình, thông báo, trò chuyện, yêu cầu hỗ trợ, metadata/OCR hóa đơn và phần dữ liệu nhóm thuộc người dùng. Không xuất mật khẩu, hash mật khẩu, token, secret/khóa xác thực, subscription push, ảnh hóa đơn/avatar gốc, dữ liệu riêng của thành viên nhóm khác hay log hệ thống. File chưa mã hóa, lưu riêng tư. Đây là bản xuất dữ liệu tối đa 25 MB, không phải bản restore tự động hay sao lưu MySQL cho admin.
- **Tìm kiếm toàn web:** nút tìm kiếm ở trang chính, Ctrl/Cmd+K, tìm tên chức năng không dấu và dữ liệu cá nhân (giao dịch, ví, danh mục, ngân sách, đầu tư, mục tiêu, tài sản, khoản nợ, nhóm, hỗ trợ và hơn thế). API chỉ trả dữ liệu của tài khoản hoặc nhóm chấp nhận tham gia, loại chức năng bị tắt. Nhấp giao dịch áp dụng bộ lọc; mục khác mở trang tương ứng.
- **Hướng dẫn bắt đầu:** checklist Tổng quan dựa trên dữ liệu thật: ví chính, giao dịch đầu tiên, ngân sách, mục tiêu, bảo mật. Có thể ẩn và hiện lại trong Cài đặt. Tiến độ lưu theo tài khoản.

## Cấu hình triển khai

Cập nhật `main`, sao lưu DB theo quy trình sẵn có, cài dependencies và migrate:

```bash
git pull origin main
cd backend
npm install
npx prisma generate
npx prisma migrate deploy
```

Migration thêm năm bảng và hai cột, không xóa dữ liệu cũ. Khi dùng Docker Compose, các biến tùy chọn dưới đây lấy từ môi trường hoặc file .env đặt cạnh compose; chạy migrate trong backend container. Không commit bí mật.

1. **Authenticator**: thiết lập `TOTP_ENCRYPTION_KEY` (64 ký tự hex) trong môi trường backend. Tạo khóa bằng `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` trên máy chủ, lưu an toàn và sao lưu khóa riêng. Không đổi/xóa khóa tùy tiện vì TOTP đã bật sẽ không giải mã được. Dùng JWT_SECRET ổn định để xác minh mã khôi phục; SMTP phải hoạt động với cấu hình MAIL_* trong production.
2. **Passkey**: đặt `WEBAUTHN_ORIGIN=https://your-public-frontend.example` (không slash cuối), `WEBAUTHN_RP_ID=your-public-frontend.example` (chỉ hostname), và thêm đúng origin vào `CORS_ORIGIN`. HTTP localhost được chấp nhận trong dev. Khi Codespaces đổi tên miền, passkey cũ gắn với RP cũ; chọn địa chỉ triển khai ổn định. Không cấp root domain rộng hơn hostname.
3. **Web Push**: chạy `npx web-push generate-vapid-keys` tại backend, giữ một cặp ổn định, điền `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, `WEB_PUSH_SUBJECT=mailto:your-admin@example.com`. Chưa cấu hình thì giao diện thông báo rõ, không gửi giả. Chỉ cho các push endpoint HTTPS của dịch vụ trình duyệt được hỗ trợ.
4. Khởi động lại backend. Trong frontend-web chạy `npm ci && npm run build`, triển khai cả dist/sw.js (không dùng Vite dev để kiểm tra Push thật). Web HTTPS production hoặc localhost, origin phải khớp cấu hình API.

## API

Tiền tố `/api`; các thao tác tài khoản yêu cầu session và email đã xác thực.

- `GET /auth/security/methods`, `POST /auth/security/step-up/request` (action), `POST /auth/security/totp/setup`, `POST /auth/security/totp/enable`, `POST /auth/security/totp/disable`, `POST /auth/security/totp/recovery`.
- `GET /auth/passkeys/available`; `POST /auth/security/passkeys/options`, `POST /auth/security/passkeys/verify`, `DELETE /auth/security/passkeys/:id`; `POST /auth/passkeys/options`, `POST /auth/passkeys/verify` (public đăng nhập).
- `POST /auth/login/2fa/verify` hỗ trợ mã TOTP/khôi phục khi challenge trả `method: "totp"`. Luồng OTP email hiện có được giữ nguyên.
- `GET /web-push/config`, `POST /web-push/subscriptions`, `DELETE /web-push/subscriptions`.
- `POST /personal-data/export` với xác minh step-up.
- `GET /search?q=...`, `GET /onboarding`, `PUT /onboarding` với dismissed boolean.

Kiểm thử: backend `node --test test/security-part-five.unit.test.js`, integration với MySQL `node --test test/security-part-five.integration.test.js` gồm thiết bị WebAuthn mô phỏng bằng chữ ký ECDSA thực, TOTP/mã khôi phục, cách ly dữ liệu, Push mô phỏng transport. Frontend `npm test`, `npm run build`. Các thử nghiệm này không thay thế kiểm tra thực tế Face ID, SMTP và Push trên môi trường HTTPS đã cấu hình. Flutter chưa có UI Authenticator/Passkey.
