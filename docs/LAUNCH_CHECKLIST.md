# Checklist ra mắt Mochiro / Mochi Speed

Cập nhật 25/12/2026, sau 5 phần nâng cấp (cảm giác lái, online WebSocket, polish hình ảnh,
mùa giải + Tết, hạ tầng ra mắt). Đánh dấu `[x]` là đã có bằng chứng trong repo/bản live;
`[ ]` là việc còn lại, kèm người làm. Chi tiết rủi ro gốc: `docs/LAUNCH_REVIEW.md`.

## 1. Kỹ thuật

- [x] Build production xanh (frontend client + SSR), Vercel deploy tự động từ `main`
- [x] Game chunk tải lười: hub không tải three.js/game cho tới khi bấm chơi
- [x] Cache dài hạn cho `/assets` + model xe; cache 7 ngày cho ảnh hub/thumbnail/trang phục
- [x] Header bảo mật: CSP, `frame-ancestors 'none'`, Permissions-Policy, HSTS, nosniff
- [x] Online đua WebSocket relay (Durable Objects) + fallback polling; phòng riêng 6 người, quick-join
- [x] Chống gian lận kinh tế: thưởng đúng-một-lần, kiểm replay phía server, trần hợp lý cho điểm
- [ ] **Bật CI GitHub Actions** — workflow đã viết xong, kẹt quyền `workflow` của token;
      chủ repo làm theo `docs/ci-workflows/README.md` (1 phút), rồi bật bảo vệ nhánh `main`
- [ ] Giám sát uptime/lỗi: workflow `uptime.yml` ping 15 phút/lần (bật cùng CI);
      đặt `ANALYTICS_ADMIN_KEY` và xem `/api/events/summary` hằng tuần
- [ ] Sao lưu DB: bật PITR trên Neon, ghi lại cách khôi phục, thử khôi phục một lần
- [ ] Kiểm thử API cho luồng có tiền (mua Vàng/USDC testnet, quà, claim) — hiện CI đã có
      backend test + referee test, cần rà độ phủ trước khi quảng bá rộng
- [ ] Đo FPS trên điện thoại thật tầm trung (bản nhẹ) và máy tính yếu; ghi số vào đây
- [ ] Rà dependency có lỗ hổng (`audit.yml` chạy hằng tuần khi CI bật), cập nhật có kiểm thử

## 2. Pháp lý, license, credit

- [x] Trang điều khoản + quyền riêng tư song ngữ (`/terms.html`, `/privacy.html`),
      ghi rõ Arc Testnet, token thử nghiệm không có giá trị thật
- [x] Xoá tài khoản và dữ liệu trong game (mục quyền riêng tư)
- [x] Credit model xe CC BY trong game + `frontend/public/speed/CREDITS.md`
      (vinish.dev, mẫu xe Việt từ Sketchfab, decal Arc/USDC logo gốc không đổi màu)
- [x] Thương hiệu xe Việt đổi thành "Vinfets", không dùng logo hãng; landing ghi rõ
      không phải hợp tác chính thức
- [x] Dòng ghi nhãn hiệu Arc/USDC của Circle trong điều khoản + landing
- [ ] Nhân vật dựng theo người thật: xin văn bản đồng ý từng người, hoặc đổi tên/diện mạo
      thành hư cấu trước khi quảng bá rộng (rủi ro lớn nhất còn lại — xem LAUNCH_REVIEW P0-1)
- [ ] Huy hiệu/logo giống CLB/hãng thật trên trang phục: rà lại, thay bằng thiết kế riêng
- [ ] Điều khoản bổ sung: độ tuổi tối thiểu, luật điều chỉnh; luật sư xem lại nếu bán bằng
      USDC thật (hiện chỉ testnet)
- [ ] Nếu lên mainnet: ví thu chính thức (`MOCHIRO_TREASURY`), đối soát giao dịch,
      quy trình hoàn tiền, kiểm toán xác minh giao dịch

## 3. Cộng đồng và ra mắt

- [x] Trang giới thiệu song ngữ `/about.html` (hero ảnh game thật, 5 đường, 37 xe,
      dấu ấn Việt, nút chơi ngay), gắn link từ hub + sitemap
- [x] OG/Twitter card cho trang chủ và trang giới thiệu
- [ ] Bài giới thiệu Arc House bản mới nhất (sau phần 1–5) + ảnh chụp thật từ bản live
- [ ] Bài X ra mắt: hook số liệu (5 đường/37 xe/đua online 6 người), link ở reply đầu
- [ ] Kênh hỗ trợ người chơi: một địa chỉ liên hệ công khai + mẫu báo lỗi (máy, trình duyệt,
      ảnh chụp) — email đã có trong điều khoản
- [ ] Kế hoạch sự kiện tuần đầu: giải tuần, thử thách tuần, mùa giải 6 tuần đang chạy;
      chuẩn bị bài nhắc giữa mùa và tổng kết cuối mùa
- [ ] Soft launch giới hạn trước (nhóm nhỏ) 1–2 tuần, sửa lỗi nóng, rồi mới quảng bá rộng

## 4. Đo lường

- [x] Analytics ẩn danh trong game (mã phiên ngẫu nhiên, tôn trọng Do Not Track)
- [x] Số đo tải trang ghi ở mục 5 dưới đây, đo lại sau mỗi đợt tối ưu lớn
- [ ] Bảng theo dõi hằng tuần: người chơi mới, tỉ lệ quay lại D1/D7, số trận online,
      tỉ lệ hoàn thành onboarding, lỗi client (`client_error`)
- [ ] Mục tiêu số cho đợt ra mắt (ví dụ: X người chơi tuần đầu, Y trận online/ngày)
      và ngưỡng "dừng quảng bá để sửa" khi lỗi tăng
- [ ] Kiểm tra trang giới thiệu trên Google Search Console sau khi live 1 tuần

## 5. Số đo tải trang (25/12/2026, build production, gzip)

| Hạng mục | Kích thước |
|---|---|
| HTML trang chủ | ~2,1 KB |
| JS hub (entry + React + App) | ~153 KB gzip (16 + 195 + 262 KB thô) |
| CSS hub | ~12 KB gzip |
| Ảnh bìa hub (2 game) | ~102 KB (speed 55 KB + runner 47 KB) |
| **Tổng hub lần đầu** | **~270 KB** — game/three.js chưa tải |
| Chunk Mochi Speed (khi bấm chơi) | 389 KB thô / 123 KB gzip + three.js 815/232 KB |
| Chunk Mochi Run | 749 KB thô / 231 KB gzip |
| Toàn bộ dist | 84 MB, trong đó 76 MB model xe tải theo từng xe khi cần |
| TTFB live mochiro.xyz (đo từ máy dev) | ~0,6–0,9 s |

Đã tối ưu đợt này: preload chunk React/App bỏ waterfall khởi động; cache 7 ngày cho
ảnh hub/thumbnail xe/trang phục (trước đây không có cache dài). Việc nặng còn lại nếu cần:
tách chunk wallet khỏi App để hub nhẹ thêm; nén sprite `speed-flip.webp` (225 KB, chỉ tải
khi rê chuột xem trước).
