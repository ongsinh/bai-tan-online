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
| `public/js/social.js`, `css/social.css` | Giao diện chat phòng, thả cảm xúc, kênh thoại |
| `public/js/voice.js`, `public/vendor/` | Cuộc gọi thoại qua LiveKit (thư viện chỉ tải khi bấm vào kênh) |
| `public/js/filter.js`, `social-rules.js` | Bộ lọc từ tục; giới hạn tin, danh sách emoji và câu chọc |
| `public/js/memes.js` | Danh sách meme (ghép hình với nhạc) và luật ném, dùng chung server + trình duyệt |
| `public/js/meme.js`, `css/meme.css`, `public/meme/` | Giao diện ném meme; hình và nhạc đã nén |
| `api/_livekit.js` | Ký vé vào kênh thoại, đưa người ra khỏi kênh |
| `db/schema.sql` | Bảng `tan_rooms`, `tan_presence`, `tan_chat`, `tan_memes`, `tan_games` (Neon Postgres) |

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

## Bật kênh thoại

Vercel không giữ được kết nối âm thanh nên tiếng đi qua [LiveKit Cloud](https://cloud.livekit.io). Đặt 3 biến môi trường rồi deploy lại: `LIVEKIT_URL` (dạng `wss://…`), `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`. Thiếu một biến thì nút 🎙️ tự ẩn, các phần khác vẫn chạy.

## Thêm hoặc đổi meme

1. Hình: nền trong suốt, lưu `public/meme/<mã>.webp` (256 px) và `<mã>-s.webp` (96 px).
2. Nhạc: dài 2–5 giây, lưu `public/meme/nhac-<số>.mp3` (tối đa 80 KB). Số 1–6 theo thứ tự các file tên số trong `../nhac mp3` (số 4 chưa dùng); 7–10 là `bo_may_nhin`, `danh_chet_cha`, `ghe_chu`, `sao_may_ngu_the`.
3. Thêm hoặc sửa một dòng trong `MEMES` ở `public/js/memes.js`. `npm test` kiểm tra đủ file và dung lượng.

**Chưa có thông tin nguồn và giấy phép** của hình (có mặt người thật) và nhạc đang dùng. Tài liệu nghiệp vụ mục 8.3 và BR-M13 yêu cầu có đủ trước khi ra mắt.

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
| Người xem | Được chat và vào kênh thoại như người chơi |
| Báo cáo tin 🚩 | Tin ẩn ngay với người báo; 2 người khác nhau báo thì ẩn với cả phòng. Chưa có trang Quản trị |
| Giới hạn chat | 200 ký tự; 5 tin / 10 giây, vượt thì chữ trở lại ô nhập để gửi sau |
| Giới hạn 😂 | 1 lần / 3 giây mỗi người |
| Lịch sử chat | 100 tin gần nhất, giữ qua các ván, xoá cùng phòng |
| Dòng xem nhanh tin mới | 3 giây |
| Bị mời ra | Mời được cả giữa ván (máy đánh thay), không vào lại được phòng đó |
| Giới hạn kênh thoại | 8 người tính cả người chỉ nghe; người thứ 9 bị chặn |
| Quyền trong kênh thoại | Chủ phòng không tắt mic người khác; ai cũng thấy ai đang nói, ai chỉ nghe |
| Từ chối micro / trình duyệt nhúng | Vẫn vào kênh ở chế độ chỉ nghe, có câu hướng dẫn |
| Ghi âm | Không |
| Giới hạn ném meme | Chờ 5 giây; 6 lần/phút; 3 lần/phút tới cùng người; hàng đợi 2; tính chung bộ đếm với 😂 |
| Hai âm meme chồng nhau | Chờ tối đa 3 giây rồi bỏ tiếng, vẫn hiện hình |
| Đang tới lượt | Meme thu nhỏ, không bấm được |
| Bị nhiều người tắt meme | Từ 2 người hoặc nửa bàn thì khoá quyền ném trong phòng đó |
| Người xem, máy | Không ném được; máy nhận được. Người xem vẫn thấy và nghe |
| Luật bàn ném meme | Chủ phòng đổi được giữa ván trong ⚙️ Cài đặt |
| Tắt meme theo người | Nhớ trên máy, giữ qua các phòng |
| Lịch sử ném meme | `tan_memes`, 30 ngày; báo cáo 🚩 nằm ở cột `reporters` |
| Meme gợi ý, yêu thích, mở khoá, máy ném lại | Chưa làm (giai đoạn 2) |
| Đổi game, kết bạn, tài khoản ✓, giao diện tiếng Anh, nhạc nền | Không làm, web này chưa có các phần đó |
| Luật "chuyển", "ghép ba lá tổng 10 hoặc 20" | Không làm |
