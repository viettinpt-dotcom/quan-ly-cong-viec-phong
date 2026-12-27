# Hệ thống Quản lý & Điều hành Công việc cấp Phòng (Bản đóng gói v1.0)

Ứng dụng Web quản lý giao việc, tự động đọc **Trích yếu & Số/Ký hiệu** từ văn bản Word/PDF kéo thả vào, theo dõi tiến độ, phê duyệt kết quả và thống kê họp giao ban dành cho **Trưởng phòng, Phó Trưởng phòng và Cán bộ/Chuyên viên**.

---

## 1. Chạy ngay trên máy tính Windows (Không cần biết lập trình)

1. **Cài đặt môi trường chạy (chỉ làm 1 lần đầu tiên)**:
   - Tải và cài đặt **Node.js (bản 22 LTS trở lên)** miễn phí tại [https://nodejs.org](https://nodejs.org).
2. **Khởi chạy ứng dụng**:
   - Giải nén tệp `Quan_Ly_Cong_Viec_Phong_v1.0.zip` ra một thư mục cố định trên máy (ví dụ `D:\QuanLyCongViecPhong`).
   - Nhấp đúp chuột vào tệp **`CHAY_UNG_DUNG_WINDOWS.bat`**.
   - Ứng dụng sẽ tự động cài thư viện nhẹ ở lần đầu (~10 giây) và tự mở trình duyệt tại `http://localhost:3001`.

> **Dùng trên macOS hoặc Linux**: Mở Terminal tại thư mục giải nén và chạy `./chay_ung_dung_mac_linux.sh`.

---

## 2. Dùng chung cho toàn bộ Lãnh đạo & Cán bộ trong phòng

- Khi chạy trên 1 máy tính tại phòng, cửa sổ khởi động (và trang **Nhân sự & Đơn vị**) sẽ hiển thị **Địa chỉ mạng nội bộ (LAN)** dạng `http://192.168.x.x:3001`.
- Mọi cán bộ dùng máy tính hoặc điện thoại kết nối cùng mạng cơ quan / Wi-Fi phòng chỉ cần mở đường dẫn đó trên trình duyệt (Chrome, Edge, Safari, Cốc Cốc) là đăng nhập làm việc chung theo thời gian thực.

---

## 3. Chuyển từ chế độ Dùng thử sang Dùng chính thức

1. Đăng nhập tài khoản Trưởng phòng mặc định: `truongphong` / mật khẩu `123456`.
2. Vào mục **Nhân sự & Đơn vị**:
   - Đổi **Tên Phòng chuyên môn** và **Tên Cơ quan** đúng với đơn vị bạn.
   - Tạo tài khoản cho các Phó Trưởng phòng và Chuyên viên, cập nhật lại mật khẩu bảo mật.
   - Nhấn nút **Xóa công việc mẫu** để làm sạch dữ liệu mẫu, bắt đầu đánh mã công việc thật từ `001`.

---

## 4. Triển khai 24/7 trên Máy chủ Cơ quan / Cloud bằng Docker

Nếu đơn vị có máy chủ nội bộ hoặc VPS cài sẵn Docker, chỉ cần chạy:

```bash
docker compose up -d
```

Dữ liệu công việc (`./data`) và các tệp văn bản đính kèm (`./uploads`) được ánh xạ trực tiếp ra ngoài thư mục gốc để đảm bảo an toàn và dễ dàng sao lưu định kỳ.
