# Kiến trúc SafeSpend

- React/Vite là ứng dụng web, gọi API REST qua Axios.
- Flutter là ứng dụng di động, dùng Provider và Dio để đồng bộ cùng API.
- Express quản lý xác thực JWT, middleware bảo vệ tài nguyên và các tác vụ tài chính.
- Prisma ORM ánh xạ MySQL theo mô hình User, Wallet, Category, Transaction và Budget.
- Ollama cung cấp chat local; Tesseract.js thực hiện OCR hóa đơn trên backend.
- MySQL được lưu bằng Docker volume và không phụ thuộc vào dữ liệu giả.
