# SafeSpend

SafeSpend là ứng dụng quản lý tài chính cá nhân bằng tiếng Việt, gồm web React, API Node.js/Express, MySQL/Prisma, ứng dụng Flutter và tích hợp Ollama chạy local. Các API tài chính dùng dữ liệu gắn với tài khoản đã đăng nhập; không có tài khoản mẫu.

Xem [hướng dẫn 8 chức năng web và cách nâng cấp](docs/web-features.md) để cấu hình Google, nhập giao dịch bằng giọng nói hoặc sao kê, quản lý ví chung, chia tiền bằng QR, khôi phục giao dịch, ẩn số dư, gửi yêu cầu hỗ trợ và phân quyền.

Xem [hướng dẫn giao dịch, trả góp, thẻ tín dụng và ngoại tệ](docs/finance-workspace.md) để cập nhật cơ sở dữ liệu và sử dụng các chức năng quản lý tài chính trên web.

Xem [hướng dẫn tích hợp chuyển khoản qua đối tác thanh toán](docs/payment-provider.md) để biết trạng thái hiện tại, cấu hình fail-closed và hợp đồng adapter.

Xem [hướng dẫn phần 2 và cách nâng cấp](docs/web-part-two.md) để quản lý gói đăng ký, chuyển ngân sách, phân loại tự động, dùng ví gia đình, ghi ngoại tuyến, tham gia thử thách tiết kiệm và cài ứng dụng web.

Xem [hướng dẫn quản trị phần 3](docs/web-part-three.md) để phân công hỗ trợ, xem hoạt động theo ngày, gửi thông báo theo nhóm, bật tắt chức năng và quản lý bảo trì.

Xem [chức năng tài chính nâng cao phần 4](docs/web-part-four.md) để đối soát ví, gắn nhãn giao dịch, lưu báo cáo tháng, tùy chỉnh tổng quan, theo dõi đầu tư và lập kế hoạch dài hạn.

Xem [bảo mật và trải nghiệm phần 5](docs/web-part-five.md) để cấu hình Authenticator, Passkey, thông báo nền, tải dữ liệu, tìm kiếm và hướng dẫn bắt đầu.

## Cấu trúc

```text
SafeSpend/
├── backend/
├── frontend-web/
├── mobile-app/
├── docs/
├── docker-compose.yml
└── README.md
```

## Yêu cầu

- Node.js 20+
- Docker Desktop hoặc Docker Engine
- Ollama và model `qwen2.5:3b` (tùy chọn cho AI)
- Flutter 3.22+ (tùy chọn cho mobile)

## Chạy local

```bash
cp backend/.env.example backend/.env
docker compose up -d mysql
cd backend
npm install
npx prisma generate
npx prisma migrate dev --name init
npm run prisma:seed
npm run dev
```

Trước khi khởi động, thay `JWT_SECRET` trong `backend/.env` bằng giá trị ngẫu nhiên tối thiểu 32 ký tự (ví dụ `openssl rand -hex 32`).

API: `http://localhost:4000/api`

Seed tạo ví/danh mục mặc định cho tài khoản hiện có; không tạo tài khoản demo hay mật khẩu mặc định. Đăng ký tài khoản trong giao diện để bắt đầu.

```bash
cd frontend-web
cp .env.example .env
npm install
npm run dev
```

Web: `http://localhost:5173`

## Đăng nhập trên web

- Chạy web và API cùng phiên bản. Dùng `VITE_API_URL=/api` để Vite chuyển tiếp yêu cầu đến backend ở cổng 4000. Cấu hình `CORS_ORIGIN` đúng địa chỉ web, gồm giao thức và cổng, ví dụ `http://localhost:5173`. Phân tách các địa chỉ bằng dấu phẩy.
- Khi triển khai, bật HTTPS, đặt `NODE_ENV=production`, cấu hình reverse proxy giữ nguyên `/api`, `Origin` và `Set-Cookie`. Cho phép tải lại đường dẫn `/verify-email` bằng SPA fallback. Cấu hình SMTP qua các biến `MAIL_*` trong `backend/.env.example`. Dùng khóa JWT riêng, ngẫu nhiên cho mỗi môi trường.
- Bản web này xóa token cũ khỏi localStorage. Người dùng cần đăng nhập lại một lần và yêu cầu mã mới nếu đang xác minh. Tài khoản chưa xác minh email sẽ được đưa đến trang nhập mã trước khi vào Dashboard. Trong môi trường phát triển, nếu chưa cấu hình SMTP, xem mã thử trong terminal backend.
- Tài khoản đã xác minh có thể bật hoặc tắt 2FA ở **Cài đặt → Xác thực hai bước qua email**. Flutter hiện chưa có màn hình đăng nhập 2FA. Chi tiết giao thức trong [docs/API.md](docs/API.md#health-and-authentication).

## Chạy MySQL + backend bằng Docker

```bash
docker compose up -d
docker compose exec backend npx prisma migrate deploy
docker compose exec backend npm run prisma:seed
```

Compose chỉ dùng cho môi trường phát triển. Đổi mật khẩu mẫu, `JWT_SECRET` và thông tin CORS trước khi triển khai thật.

## Chạy trên GitHub Codespaces

1. Tạo Codespace, mở Terminal và xác nhận Node.js cùng Docker Compose khả dụng.
2. Tạo cấu hình local, không commit `.env`:

   ```bash
   cp backend/.env.example backend/.env
   cp frontend-web/.env.example frontend-web/.env
   ```

3. Trong `backend/.env`, đặt secret ngẫu nhiên (tạo bằng `openssl rand -hex 32`), giữ MySQL URL như mẫu cho Compose local, và đặt:

   ```dotenv
   CORS_ORIGIN=https://<CODESPACE_NAME>-5173.app.github.dev
   ```

   Không dùng secret mặc định khi deploy. Giữ các forwarded ports ở chế độ **Private**; không public database port.

4. Khởi động MySQL và áp dụng migration:

   ```bash
   docker compose up -d mysql
   cd backend
   npm install
   npx prisma generate
   npx prisma migrate dev --name init
   npm run prisma:seed
   ```

   Mẫu `SHADOW_DATABASE_URL` dùng root của MySQL Compose để Prisma tạo shadow database khi phát triển. Với MySQL bên ngoài, cấu hình một shadow DB riêng và chỉ cấp quyền migration cho tài khoản migration.

5. Mở Terminal thứ nhất để chạy API:

   ```bash
   cd backend
   npm run dev
   ```

   Trong tab **Ports**, giữ port `4000` ở chế độ Private và lấy URL forwarded HTTPS, ví dụ `https://<CODESPACE_NAME>-4000.app.github.dev`.

6. Đặt URL API vào `frontend-web/.env`:

   ```dotenv
   VITE_API_URL=/api
   ```

   Mở Terminal thứ hai:

   ```bash
   cd frontend-web
   npm install
   npm run dev -- --host 0.0.0.0
   ```

   Giữ port `5173` ở chế độ Private và mở URL forwarded của port này. `CORS_ORIGIN` phải khớp chính xác origin giao diện, không thêm path `/`.

7. Kiểm tra API tại `https://<CODESPACE_NAME>-4000.app.github.dev/api/health`, sau đó đăng ký tài khoản mới. Không dùng tài khoản mặc định.

Trên thiết bị Flutter thật, truyền URL forwarded API qua `--dart-define=API_URL=https://<CODESPACE_NAME>-4000.app.github.dev/api`. Android emulator local dùng mặc định `http://10.0.2.2:4000/api`.

## Ollama AI local

```bash
ollama serve
ollama pull qwen2.5:3b
```

Mặc định backend kết nối `http://localhost:11434` với model `qwen2.5:3b`. Khi backend chạy trong Compose, `host.docker.internal` trỏ đến host. `/api/ai/status` kiểm tra daemon và model; chatbot trả HTTP 503 nếu Ollama/model chưa sẵn sàng, không giả lập câu trả lời AI.

## Chạy Flutter

```bash
cd mobile-app
flutter pub get
flutter run
```

Android emulator gọi backend qua `10.0.2.2:4000`. Có thể đổi địa chỉ bằng:

```bash
flutter run --dart-define=API_URL=http://192.168.1.10:4000/api
```

## API và chức năng

Danh sách endpoint, payload và quyền truy cập được mô tả tại [docs/API.md](./docs/API.md).

Các nhóm API gồm:

- Tài khoản: đăng ký/đăng nhập, access + refresh token, đăng xuất/thu hồi phiên, OTP email, reset/đổi mật khẩu, hồ sơ, avatar và xóa tài khoản.
- Tài chính: CRUD ví/danh mục/giao dịch/ngân sách; lọc/phân trang giao dịch; chuyển tiền và điều chỉnh số dư ví. Thay đổi số dư và giao dịch được thực hiện trong database transaction.
- Kế hoạch: giao dịch định kỳ, mục tiêu tiết kiệm/đóng góp, khoản phải trả/phải thu/thanh toán, thông báo và cài đặt người dùng.
- AI/OCR: chat có lưu hội thoại theo người dùng, phân loại, phân tích, dự báo/đề xuất và nhận diện hóa đơn. Ollama không sẵn sàng thì API trả trạng thái unavailable hoặc lỗi 503 thay vì tạo câu trả lời giả.
- Báo cáo: tổng hợp theo khoảng ngày và tải CSV, XLSX hoặc PDF.
- Quản trị: API quản trị yêu cầu tài khoản có role `admin`; có thể tạo admin khi seed bằng `ADMIN_EMAIL` và `ADMIN_PASSWORD`.

Web hiện có màn hình Dashboard, Giao dịch, Ví, Danh mục, Ngân sách, Mục tiêu, Khoản nợ, Báo cáo, Thông báo, Trợ lý AI, Cài đặt và Quản trị. OCR có thể được gọi từ biểu mẫu giao dịch: tải/chụp ảnh, xem và sửa kết quả OCR rồi lưu giao dịch. Mobile hiện hỗ trợ đăng nhập/đăng ký, tổng quan, giao dịch, ví và chat; các màn quản lý module còn lại chưa được triển khai đầy đủ trên Flutter.

## Kiểm tra

```bash
cd backend
npm test
./node_modules/.bin/prisma validate
cd ../frontend-web
npm run build
cd ../mobile-app
flutter pub get
```

`npm test` là integration test: cần MySQL đã migrate và API đang chạy tại `http://localhost:4000` (hoặc đặt `TEST_API_URL`). Bộ test hiện kiểm tra health/MySQL, auth, quyền sở hữu dữ liệu, giao dịch/ví/ngân sách, validation và trạng thái Ollama. Flutter SDK phải được cài mới chạy được bước kiểm tra mobile.

## Trạng thái đã kiểm chứng

- Đã validate Prisma schema; cả ba migration đang ở trạng thái up-to-date trên MySQL.
- Backend JavaScript syntax check, integration test API/MySQL và production dependency audit đã chạy thành công (`0 vulnerabilities`).
- Web production build thành công; Vite vẫn cảnh báo bundle JavaScript vượt 500 kB.
- `/api/health` trả trạng thái database connected. API cần biến `JWT_SECRET` có ít nhất 32 ký tự; `.env.example` là giá trị mẫu, không dùng trực tiếp để chạy server.
- Ollama không có trong môi trường kiểm thử; trạng thái unavailable và phản hồi 503 đã được kiểm tra. Chưa xác minh chat với model thực.
- Chưa xác minh OCR với ảnh hóa đơn mẫu hoặc email OTP qua SMTP. OCR cần tải được language data Tesseract lần đầu.
- Flutter/Dart SDK không có trong môi trường hiện tại; ứng dụng mobile chưa được build/analyze/test và các module mobile chưa đầy đủ.