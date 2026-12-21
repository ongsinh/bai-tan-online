# Bài Tấn online

Web chơi bài Tấn 2–6 người: tạo phòng online bằng mã/link, hoặc chơi với máy. Làm theo `../tai-lieu-nghiep-vu-game-tan.md`.

## Cấu trúc

| Đường dẫn | Vai trò |
|---|---|
| `public/js/engine.js` | Luật bài (mục 4) và máy. Hàm thuần, chạy được cả ở server lẫn trình duyệt |
| `public/js/room.js` | Phòng, Luật bàn, quyền chủ phòng, góc nhìn từng người (không lộ bài) |
| `public/js/net.js` | Bàn online (hỏi server mỗi giây) và bàn chơi với máy (chạy tại chỗ) |
| `public/js/main.js`, `cards.js`, `css/app.css` | Giao diện |
| `api/room.js` | API duy nhất: GET hỏi trạng thái, POST hành động |
| `db/schema.sql` | Bảng `tan_rooms`, `tan_presence`, `tan_games` (Neon Postgres) |

Online do server quyết định mọi nước đi. Người chơi được nhận diện bằng token ngẫu nhiên trong `localStorage`, không cần tài khoản.

## Lệnh

```
npx vercel env pull .env.local   # lấy DATABASE_URL
npm install
npm run migrate                  # tạo bảng, chạy lại không sao
npm test
npm run dev                      # http://localhost:3000, dùng chung DB với bản chạy thật
git push                         # đẩy lên main là Vercel tự deploy bản thật
```

## Các điểm [CẦN CHỐT] đang được làm như thế nào

| Điểm | Đang chọn |
|---|---|
| Số lá chia | 8 (chọn được 6) |
| Người tấn đầu | Cách A; có cả B và C trong Luật bàn |
| Đổi 2 chủ | Tắt; nếu bật thì có 12 giây trước lượt đầu để đổi |
| Tấn thêm sau khi ôm | Tắt |
| Thứ tự tấn thêm | Ai ra trước được trước, không ưu tiên người tấn chính |
| Kết thúc ván | Chơi tới khi biết người thua |
| Thời gian mỗi hành động | 30 giây (15/30/60); chơi với máy mặc định không giới hạn |
| Chủ phòng thoát hoặc mất kết nối | Chuyển quyền cho người vào sớm nhất |
| Vào phòng đang chơi | Được xem, ván sau được chia bài |
| Mất kết nối (20 giây) | Máy đánh thay tới khi quay lại |
| Máy lấp chỗ trống | Có, chủ phòng tự thêm; người thật vào phòng đầy thì thay chỗ máy |
| Chéo cánh khi một người đã hết bài | Bỏ qua đồng đội, tấn đối thủ kế tiếp |
| Thống kê | Thắng/thua từng người trong phòng; mỗi ván lưu vào `tan_games` |
| Luật "chuyển", "ghép ba lá tổng 10 hoặc 20" | Không làm |
