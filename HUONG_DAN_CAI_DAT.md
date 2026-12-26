# Hướng Dẫn Triển Khai App Quản Lý Đội Xe 30 Chiếc (GitHub Pages + Google Drive — Chi Phí 0 Đồng)

Hệ thống chạy theo kiến trúc **Hướng 2**:
- **Giao diện (`index.html`):** Chạy trên **GitHub Pages** (link đẹp, tải siêu nhanh, không có thanh banner Google, ghim ra màn hình điện thoại như app thật).
- **Cơ sở dữ liệu & AI Quét Gmail (`Code.gs`):** Chạy trên **Google Sheets + Google Apps Script** trong Google Drive của anh (**0 đồng hoàn toàn**).
- **Chịu tải 1.000+ dòng Booking/tháng:** Backend tự lọc theo **Tháng đang chọn**, bảng Booking có **phân trang 50 dòng/trang**, và có sẵn hàm **`archiveClosedBookings`** chốt lưu trữ năm cũ.

---

## Bước 1: Tạo Google Sheets & Cài Backend API (`Code.gs`) trên Google Drive
1. Mở [Google Drive](https://drive.google.com) → tạo file **Google Trang tính** tên `CSDL_QuanLyDoiXe_30Xe`.
2. Chọn **Tiện ích mở rộng (Extensions)** → **Apps Script**.
3. Dán toàn bộ nội dung file `Code.gs` vào mục `Code.gs` rồi bấm **Lưu (Ctrl+S)**.
4. Chọn hàm **`initDatabase`** trên thanh công cụ → bấm **Chạy (Run)** (cấp quyền lần đầu) để tự tạo 11 sheet CSDL và 6 tài khoản mặc định trong sheet `Users` (nhớ đổi mật khẩu `123456`).
5. Bấm **Triển khai (Deploy)** → **Tùy chọn triển khai mới (New deployment)** → chọn **Ứng dụng web (Web app)**:
   - **Thực thi với tư cách (Execute as):** `Tôi (Me)`
   - **Người có quyền truy cập (Who has access):** `Bất kỳ ai (Anyone)`
6. Bấm **Triển khai** → **Copy đường dẫn Web App URL** (dạng `https://script.google.com/macros/s/.../exec`).

## Bước 2: Gắn đường dẫn API vào `index.html` & Đẩy lên GitHub Pages
1. Mở file `index.html`, tìm dòng:
   ```js
   const DEFAULT_API_URL = '';
   ```
   Dán đường dẫn Web App URL vừa copy ở Bước 1 vào giữa cặp dấu nháy đơn rồi lưu lại. *(Hoặc anh có thể để trống rồi nhập trực tiếp tại mục `⚙️ Cấu hình kết nối Google Drive API` trên màn hình đăng nhập).*
2. Tạo 1 repository mới trên [GitHub](https://github.com/new) (VD: `quan-ly-doi-xe`).
   - *Lưu ý:* Với gói GitHub miễn phí, để bật **GitHub Pages** thì repo cần ở chế độ **Public** (nhưng toàn bộ dữ liệu mật của công ty đều nằm trên Google Drive của anh và bắt buộc đăng nhập tài khoản/mật khẩu trong sheet `Users`, không có bất kỳ dữ liệu thật nào trong `index.html`!).
3. Đẩy file `index.html` lên nhánh `main` của GitHub.
4. Vào **Settings → Pages → Source: Deploy from a branch (`main` / `/root`)** → Save. Sau 1–2 phút sẽ có link app đẹp:
   `https://<ten-github-cua-anh>.github.io/quan-ly-doi-xe/`

## Bước 3: Kích hoạt AI Quét Gmail tự động (0 đồng)
1. Lấy API Key miễn phí tại [Google AI Studio](https://aistudio.google.com/apikey).
2. Trong Apps Script → **Cài đặt dự án (Project Settings)** → **Script Properties** → thêm `GEMINI_API_KEY` = mã vừa tạo.
3. Vào **Trình kích hoạt (Triggers)** → thêm lịch chạy hàm **`scanGmailBookingsByAI`** mỗi **10 phút**.

## Bước 4: Lưu trữ cuối năm (khi vượt 10.000+ dòng Booking)
- Cuối năm (hoặc cuối quý), mở Apps Script và chạy hàm **`archiveClosedBookings('2026')`** — hệ thống tự động chuyển toàn bộ các chuyến đã chốt (`is_locked = TRUE`) sang sheet `Bookings_Archive_2026`, giữ sheet `Bookings` chính luôn nhẹ và tải cực nhanh!
