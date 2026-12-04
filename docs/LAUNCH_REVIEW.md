# Mochiro: đánh giá sẵn sàng vận hành (3/12/2026)

Người đánh giá: góc nhìn nhà làm game khắt khe, đọc mã nguồn, chạy thử API, dựng bản build, chụp màn hình các màn hình chính ở nhiều cỡ, rà dependency và tài liệu pháp lý. Mọi mục đều ghi bằng chứng. Mục nào mình **chưa kiểm chứng được** thì nói rõ ở cuối.

## 1. Kết luận một đoạn

Mochiro đã là một game chạy hoàn chỉnh về mặt kỹ thuật: vòng chơi, kinh tế, shop, mùa giải, đội, quà, bóng ma, giải tuần, ví USDC trên Arc Testnet, giao diện hai ngôn ngữ, PWA, đua trực tiếp. Điểm yếu không nằm ở tính năng mà nằm ở **bốn thứ chưa an toàn để quảng bá rộng**: (1) rủi ro thương hiệu và hình ảnh người thật, (2) không có kiểm thử và không có quy trình phát hành, (3) hạ tầng chưa được "cứng hoá" (di trú cơ sở dữ liệu, giới hạn tần suất, header bảo mật, giám sát), (4) dữ liệu điểm do máy khách tự báo nên bảng xếp hạng và thưởng tuần dễ bị làm giả khi có người chơi thật. Sửa nhóm P0 và P1 bên dưới mất khoảng 2 đến 3 tuần làm việc, sau đó có thể mở thử (soft launch) với số người giới hạn.

| Hạng mục | Điểm (A đến F) | Độ chắc chắn | Ghi chú ngắn |
| --- | --- | --- | --- |
| Tính năng và chiều sâu nội dung | A- | cao | 8 nhân vật, mùa giải, đội, quà, bóng ma, đua trực tiếp |
| Giao diện và trải nghiệm | B+ | trung bình | đã đồng bộ kiểu arcade, còn việc đo trên máy thật |
| Kinh tế và công bằng | B- | cao | chống gian lận ở mức "hợp lý", chưa chống được bot có chủ đích |
| Bảo mật ứng dụng | B- | cao | đăng nhập tốt, thiếu CSP, giới hạn tần suất, vài lỗ hổng thư viện |
| Hạ tầng và vận hành | C | cao | chưa có giám sát, di trú DB chạy ngầm, tài liệu lệch |
| Kiểm thử và chất lượng mã | D | cao | gần như không có kiểm thử tự động, tệp rất lớn |
| Pháp lý, thương hiệu, quyền riêng tư | D+ | cao | **phần cần xử lý trước tiên** |
| Hiệu năng trên máy yếu | chưa đánh giá | thấp | không có thiết bị thật để đo |

## 2. Việc phải làm trước khi quảng bá (P0)

### P0-1. Thương hiệu và hình ảnh người thật
- **Logo Arc đang bị đổi màu trên bản chạy thật.** Giai đoạn trước mình tô logo Arc trên đồng vàng sang màu vàng sẫm. Bản sửa trả về logo gốc đã làm trong sandbox nhưng **chưa commit**, nên `mochiro.xyz` vẫn đang hiện bản đổi màu. Chính sách thương hiệu của Circle nói rõ: không đổi màu, không biến dạng, không chồng chữ lên, không "vẽ lại gần giống". **Commit bản sửa này ngay.**
- **Logo vẽ lại.** `persona.ts` dòng 184 ghi "mark traced from the official logo" (mũ của Sam), đồng USDC cầm tay của Sam do mình vẽ, và biểu tượng mũi vòm vẽ bằng mã (`drawArchEmblem`) hiện khi logo thật chưa tải. Tất cả đều là "vẽ lại", trái chính sách. Thay bằng tệp Brand Kit chính thức (đang chờ bạn tải lên).
- **Huy hiệu và chữ giống CLB bóng đá thật** trên áo Lecter (huy hiệu "club world champions", kiểu áo Chelsea). Bạn đã chọn giữ nguyên, nhưng đây là rủi ro bản quyền thật khi game có hoạt động quảng bá.
- **Logo trên túi áo Tim** vẽ theo ảnh, giống logo một hãng thể thao (`persona.ts` quanh dòng 4916).
- **Người thật.** Nhân vật được dựng theo ảnh và tên của người thật (trong đó có Jeremy Allaire, CEO của Circle, kèm kỹ năng riêng). Cần **văn bản đồng ý của từng người** (dùng hình ảnh, tên, chân dung, kèm quyền rút lại). Đặc biệt với Circle, một nhân vật mang tên CEO của chính chủ thương hiệu Arc và USDC dễ bị hiểu thành **được bảo trợ chính thức**. Nếu chưa có đồng ý, đổi tên và đổi diện mạo thành nhân vật hư cấu trước khi quảng bá.
- **Điều khoản Arc:** logo chỉ dùng được khi "xây trên Arc", thương hiệu của bạn phải nổi hơn logo Arc, không đặt tên Arc vào tên sản phẩm. Cần dòng ghi nhận "Arc is a trademark of Circle Internet Group, Inc." và liên hệ xin Circle duyệt cách dùng.

### P0-2. Không có kiểm thử và không có quy trình phát hành
- Toàn dự án chỉ có **một tệp kiểm thử** (`realtime/test/logic.test.mjs`, 16 ca, tất cả đạt). Không có kiểm thử cho backend (kinh tế, mua bán, xác minh USDC, quà, claim) hay frontend.
- Không có `.github/workflows`. Mỗi lần đẩy lên `main` là Vercel deploy ngay, không ai chặn lỗi kiểu (TypeScript) hay build hỏng.
- Lint ở gốc đang báo lỗi `no-require-imports` trên toàn bộ backend (cấu hình lint không khớp CommonJS), nên lint không còn là cổng kiểm tra đáng tin.
- **Việc cần làm:** (a) bộ kiểm thử API cho các luồng có tiền (mua bằng vàng, mua bằng USDC với giao dịch giả, quà, claim, mùa giải, đội), (b) GitHub Actions chạy `tsc`, build, kiểm thử, (c) bảo vệ nhánh `main` (cần review hoặc cần CI xanh).

### P0-3. Cơ sở dữ liệu thật và quy trình di trú
- `DEPLOY.md` nói cơ sở dữ liệu là "Surf gateway qua `SURF_API_KEY`", trong khi `backend/db/client.js` dùng Neon qua `DATABASE_URL`. **Tài liệu sai** nên người mới (hoặc chính bạn sau vài tháng) sẽ cấu hình nhầm.
- Mọi bảng và cột mới của shop, mùa giải, quà, đội, bóng ma, số liệu được **tạo ngầm ở request đầu tiên** (`db/ensure.js`). Cách này an toàn cho lần ra mắt đầu, nhưng có ba rủi ro: lệnh `ALTER TABLE` có thể khoá bảng `runner_runs` lúc đông người, vai trò cơ sở dữ liệu có thể không đủ quyền, và không có lịch sử phiên bản schema.
- **Việc cần làm:** viết một tệp SQL di trú có đánh số, chạy tay một lần trên Neon trước đợt quảng bá, rồi giữ `ensure.js` chỉ như phương án dự phòng. Bật sao lưu theo thời điểm (PITR) và ghi lại cách khôi phục. Sửa `DEPLOY.md`.

### P0-4. Lớp phòng thủ web cơ bản
- `vercel.json` chỉ có `X-Content-Type-Options` và `Referrer-Policy`. **Không có CSP, `frame-ancestors`** (trang chạy được trong iframe của kẻ khác: clickjacking), **không có `Permissions-Policy`**.
- Phiên đăng nhập là token trong `localStorage`. Chấp nhận được, nhưng chỉ an toàn khi có CSP chặt để hạn chế XSS.
- Thư viện có lỗ hổng: frontend 14 (1 nghiêm trọng, 4 cao: `cross-spawn`, `ws` DoS, `zod`, `launch-editor`), backend 8 (3 cao: `ws`, `body-parser` DoS, `drizzle` SQL injection ở lớp thư viện). Phần lớn là phụ thuộc gián tiếp của công cụ phát triển hoặc WalletConnect, nhưng `body-parser` và `drizzle` nằm trên đường chạy của backend. Truy vấn do mình viết đều tham số hoá và không nối chuỗi từ dữ liệu người dùng (đã rà), nên rủi ro thực tế thấp hơn mức điểm số.
- **Việc cần làm:** thêm CSP và `frame-ancestors 'none'`, chạy `bun update` có kiểm thử, và đặt lịch quét thư viện hằng tuần.

## 3. Việc nên xong trong 2 tuần đầu (P1)

### P1-1. Điểm số do máy khách tự báo
- Số xu, quãng đường, điểm đều do trình duyệt gửi lên. Máy chủ chỉ kiểm tra mức hợp lý (`LIMITS` trong `runner.js`: xu theo giây và theo mét, thời gian không vượt vé). Đủ để chặn người chơi thường, nhưng **một script có chủ đích có thể nộp lượt chạy "vừa đủ hợp lý" liên tục**: làm sai bảng xếp hạng, giải tuần, mục tiêu cộng đồng 3 triệu vàng, XP mùa giải, và cày vàng để mua đồ hoặc tặng quà.
- Lượt dùng hỗ trợ được máy khách tự khai (`boosts` trong vé), nên bảng "Thuần kỹ năng" chỉ đúng với người trung thực.
- **Việc cần làm (theo thứ tự rẻ đến đắt):** trần vàng và XP mỗi ngày mỗi tài khoản; phát hiện bất thường từ bảng sự kiện (phân phối điểm theo tài khoản, nhịp độ chơi 24/24); **kiểm lại bằng bóng ma**: đường chạy đã ghi mỗi 0,25 giây có thể dùng để kiểm tra tốc độ, quãng đường và đoạn nhảy của top 10 trước khi trao giải; chặn nộp quá nhanh nhiều lượt liền nhau.

### P1-2. Giới hạn tần suất và lạm dụng
- Giới hạn bằng **bộ nhớ trong tiến trình** (`events.js`, `runner.js`) không hiệu quả trên serverless vì mỗi bản chạy có bộ đếm riêng. Chỉ phần nonce đăng nhập dùng cơ sở dữ liệu (đúng).
- Nhiều đường ghi chưa giới hạn riêng cho từng tài khoản: tạo và rời đội liên tục (rác bảng `runner_teams`), đặt loadout, trang bị, nhận quà. `POST /api/events` cho phép gửi không cần đăng nhập, chỉ chặn theo IP trong bộ nhớ.
- **Việc cần làm:** bật Vercel Firewall (giới hạn theo IP và theo đường dẫn), đưa bộ đếm của `events` và tạo đội vào cơ sở dữ liệu, giới hạn số đội một người được tạo mỗi ngày.

### P1-3. Kiểm duyệt nội dung
- Tên người chơi có danh sách chặn (`runner.js` dòng 154 đến 161). **Tên đội, lời nhắn quà tặng và tên bóng ma** (sao chép tên người chơi) không dùng chung bộ lọc này, nên có thể chứa chữ xúc phạm hiển thị cho người khác.
- Chưa có chức năng báo cáo, chặn hay xoá nội dung xấu.
- **Việc cần làm:** một bộ lọc dùng chung cho mọi chuỗi người chơi nhập, một nút "báo cáo" đơn giản ghi vào bảng và gửi email cho bạn.

### P1-4. Quyền riêng tư và điều khoản
- **Không có đường xoá tài khoản hay dữ liệu** (không có route nào). Với người dùng châu Âu hoặc người dùng muốn xoá thì đây là yêu cầu bắt buộc theo luật bảo vệ dữ liệu.
- Điều khoản chưa có: độ tuổi tối thiểu, luật điều chỉnh, giới hạn trách nhiệm cho mua bằng USDC, tuyên bố rõ **USDC trong game là USDC thử nghiệm không có giá trị tiền thật**. Trang `terms.html` đã có mục cửa hàng và hoàn tiền nhưng cần luật sư xem lại trước khi bán bằng USDC thật.
- Phân tích ẩn danh đã làm đúng hướng (mã phiên ngẫu nhiên, tôn trọng Do Not Track), nhưng tên "Google sign-in" và ví vẫn là dữ liệu cá nhân nên cần mục xoá.
- **Việc cần làm:** route xoá tài khoản (xoá hồ sơ, kho đồ, bóng ma, thành viên đội, giữ lại biên lai theo luật), cập nhật điều khoản, thêm độ tuổi và quốc gia chịu trách nhiệm.

### P1-5. Mainnet và tiền thật
- Mọi thứ hiện chạy trên **Arc Testnet**, rủi ro tiền thật gần bằng không. Muốn chuyển mainnet cần: địa chỉ ví thu (hiện `wallet.js` còn **địa chỉ dự phòng viết cứng**, nên bắt buộc đặt `MOCHIRO_TREASURY` ở môi trường), đối soát giao dịch (đối chiếu số dư ví thu với bảng `runner_topups`), quy trình hoàn tiền thủ công, rà soát pháp lý về bán vật phẩm ảo và tiền mã hoá ở nơi bạn hoạt động, và kiểm toán độc lập phần xác minh giao dịch.

### P1-6. Phụ thuộc vào Surf
- Backend dùng `@surf-ai/sdk` làm khung máy chủ, và logo Arc lấy qua `SURF_API_KEY` (README ghi khoá này "hết hạn"). Khi khoá hết hạn hoặc nhà cung cấp đổi, logo Arc và nghệ thuật đồng xu rơi về hình vẽ lại (mà theo chính sách thương hiệu không nên có).
- README vẫn mô tả dự án là "Surf Studio Games - Mochiro & Aetherfall" (hai game) trong khi chỉ còn Mochiro.
- **Việc cần làm:** đưa logo chính thức vào repo (`public/brand/`) để không phụ thuộc khoá; viết lại README; quyết định có tách khỏi SDK hay giữ.

## 4. Việc nên có trong 3 đến 6 tuần (P2)

1. **Giám sát và cảnh báo:** hiện chỉ có `console.error`. Cần theo dõi thời gian hoạt động (route `/api/health` đã có), cảnh báo khi lỗi 5xx hoặc `client_error` tăng, dashboard từ `/api/events/summary`. Đặt `ANALYTICS_ADMIN_KEY`.
2. **Hiệu năng tải trang:** bản build có `App-*.js` **1,6 MB (458 kB nén)** cộng khoảng 1 MB nén các khối khác và 4 MB mô hình 3D. Tải lần đầu khoảng 5 đến 6 MB. Nên tách mã theo lối vào (ví và WalletConnect chỉ tải khi mở, đua trực tiếp chỉ tải khi vào đua, bảng Tiến độ và Đội tải theo yêu cầu), đặt ngân sách: màn chính chơi được trong 4 giây trên 4G, 60 khung hình trên máy tầm trung.
3. **Chất lượng mã:** `persona.ts` 5.259 dòng, `Runner.ts` 4.168 dòng, `RushApp.tsx` 1.717 dòng. Khó đọc, khó sửa, mỗi thay đổi nhỏ có nguy cơ vỡ chỗ khác. Tách `persona.ts` theo từng nhân vật, tách `Runner.ts` theo hệ thống (ghi hình, va chạm, sinh vật cản), và `RushApp.tsx` thành các hook.
4. **Kịch bản dọn dẹp:** các tệp trong `frontend/scripts/` (kiểm tra trình duyệt) còn nhắm vào menu cũ; tệp `backend/dev-local.js` chỉ để chạy thử, nên thêm vào `.gitignore`.
5. **Trải nghiệm người mới:** bản chạy thật yêu cầu **đăng nhập (ví hoặc Google) trước khi chơi lượt đầu** (`gated` trong `RushApp.tsx`; chế độ khách chỉ có khi phát triển). Với game chạy, đây có thể là chỗ rớt người lớn nhất. Dùng số liệu phễu `app_open` → `run_start` để đo tỉ lệ rớt; nếu cao, cho chơi thử một lượt với ví tạo trên thiết bị rồi mới đề nghị đăng nhập.
6. **Cân bằng kinh tế:** chưa có dữ liệu thật. Sau một tuần mở thử, xem lại giá shop, mức XP, mục tiêu cộng đồng, thưởng đội theo số liệu người chơi. Các hằng số đã gom trong `docs/LIVEOPS.md`.
7. **Khả năng tiếp cận:** đã có giảm chuyển động, rung điều chỉnh được, viền cho bàn phím, chế độ tay trái. Còn thiếu mô tả cho trình đọc màn hình ở màn chạy (3D khó), kiểm tra độ tương phản bằng công cụ tự động, thử với người dùng thật.
8. **Hồ sơ cửa hàng ứng dụng nếu muốn đóng gói:** biểu tượng maskable riêng (hiện dùng cùng một ảnh), ảnh chụp màn hình trong manifest, chính sách quyền riêng tư theo mẫu cửa hàng.

## 5. Điểm mạnh nên giữ

- **Đăng nhập (SIWE) làm đúng:** thông điệp gắn với địa chỉ ví và tên miền, chỉ chấp nhận tên miền của bạn trên bản thật, token băm trong cơ sở dữ liệu, nonce có giới hạn theo IP và theo địa chỉ lưu trong cơ sở dữ liệu.
- **Xác minh thanh toán USDC chặt:** đúng chuỗi, đúng người gửi, đúng ví thu, đủ số tiền, có ghi chú, còn trong hạn, **mỗi mã giao dịch chỉ được cộng một lần**, quà và vật phẩm giao qua một lệnh nguyên tử.
- **Mọi thay đổi vàng và vật phẩm đều ở phía máy chủ**, mỗi lần nhận thưởng là một dòng khoá riêng nên gửi lại không nhận hai lần. Mình đã thử các luồng này và không thấy cách nhận trùng.
- **Truy vấn tham số hoá** (không thấy nối chuỗi từ đầu vào người dùng), dữ liệu ghi nhật ký vàng (`runner_ledger`) để đối soát.
- **Xử lý lỗi và ngoại tuyến:** hàng đợi lượt chạy chưa gửi, `ErrorBoundary`, thử lại có giãn cách.
- **Bộ chuỗi dịch sạch:** 884 khoá, không thiếu khoá nào đang dùng trong mã, cả tiếng Việt và tiếng Anh.
- **Bản build thành công, kiểm tra kiểu sạch**, trải nghiệm người dùng đã đồng bộ kiểu arcade, tài liệu vận hành mùa giải (`docs/LIVEOPS.md`).

## 6. Kế hoạch đề xuất đến lúc mở thử

| Tuần | Việc |
| --- | --- |
| 1 | Commit bản sửa logo Arc. Nhận Brand Kit, thay mọi logo vẽ lại. Xử lý người thật (đồng ý hoặc đổi nhân vật). Di trú cơ sở dữ liệu và bật sao lưu. Header bảo mật và CSP. Cập nhật thư viện. |
| 2 | Bộ kiểm thử API cho luồng có tiền + GitHub Actions + bảo vệ `main`. Giới hạn tần suất trên Vercel Firewall và trong cơ sở dữ liệu. Bộ lọc nội dung dùng chung và nút báo cáo. Route xoá tài khoản. Viết lại README và `DEPLOY.md`. |
| 3 | Giám sát và cảnh báo. Kiểm lại top 10 bằng bóng ma. Tách mã tải theo lối vào. Thử trên ít nhất 3 máy Android tầm thấp đến trung và 2 iPhone. |
| 4 | **Mở thử** cho 50 đến 200 người. Xem phễu, thời gian chơi, lỗi, kinh tế. Chỉnh giá và mục tiêu. |
| 5+ | Quảng bá rộng khi: tỉ lệ rớt ở đăng nhập chấp nhận được, lỗi 5xx dưới 0,5%, không có báo cáo gian lận lớn, pháp lý đã duyệt. |

## 7. Những gì mình chưa kiểm chứng được

- **Hiệu năng trên điện thoại thật** (tốc độ khung hình, nhiệt, pin, bộ nhớ). Mình chỉ có trình duyệt ảo chạy phần mềm nên không đo được.
- **Mua bằng USDC thật trên Arc Testnet** từ đầu đến cuối với ví thật (mình chỉ thử logic xác minh bằng giao dịch giả).
- **Tải đồng thời** (nhiều người cùng lúc) và độ trễ cơ sở dữ liệu ở Neon.
- **Máy chủ đua trực tiếp** (Cloudflare) ngoài 16 ca kiểm thử logic: triển khai, bí mật `RESULT_KEY`, độ trễ mạng.
- **Cảm giác chơi qua nhiều giờ** (độ khó, mệt mỏi, độ lặp lại). Cần người thử thật và số liệu.
- **Giá trị pháp lý** của các nhận định thương hiệu, quyền hình ảnh và quyền riêng tư: đây là nhận định kỹ thuật, không phải tư vấn pháp luật. Bạn nên nhờ luật sư rà soát trước khi quảng bá.

## 8. Việc còn dở trong dự án (để không bị sót)

- Bản sửa đồng vàng về logo Arc gốc: **chưa commit**.
- `git stash`: có một bản làm mềm vai bằng trọng số xương (chưa dùng, chưa quyết bỏ hay giữ).
- Bộ Brand Kit: chờ bạn tải lên, kế hoạch trang phục "Arc Builders" đang dừng ở bước này.
- Hai mục chưa làm của giai đoạn 1: xem thử diện mạo trên bục màn chính, trang phục riêng theo nhân vật.
- Tệp `backend/dev-local.js`: chỉ để chạy thử, chưa được bỏ qua trong `.gitignore`.


---

## Status after the first hardening pass

Done in the repository (brand and likeness items were set aside on purpose: the team agreed to them):

| Item | Where |
|---|---|
| Schema as numbered SQL migrations and a runner; deploy guide and README corrected | `backend/db/migrations`, `backend/scripts/migrate.js`, `DEPLOY.md`, `README.md` |
| 48 backend tests (shop, gifts, teams, progress, ghosts, events, reports, deletion, limits, migrations, a full run submit) and CI on every push and pull request | `backend/test`, `.github/workflows/ci.yml` |
| Uptime check every 15 minutes, weekly dependency audit | `.github/workflows/uptime.yml`, `audit.yml` |
| Security headers; full CSP in report-only, verified in a browser with zero violations; inline scripts removed | `vercel.json`, `frontend/public/boot.js`, `frontend/index.html` |
| Dependencies: backend 8 → 1 advisory, frontend 14 → 3 (dev tooling and wallet internals) | `package.json` overrides |
| Shared database rate limiter on events, teams, shop, gifts, claims, reports | `backend/lib/limits.js` |
| Name and note filter shared by player names, team names and gift notes; report button and endpoint | `backend/lib/moderation.js`, `backend/routes/reports.js` |
| Delete my account and data (Settings), with matching terms and privacy text | `backend/routes/privacy.js`, `RushScreens.tsx` |
| Daily caps on run Gold (60,000) and XP (3,000); ghost speed and distance checks | `backend/routes/runner.js`, `backend/lib/ghosts.js` |
| Main script chunk halved (1.6 MB → 0.82 MB) with three.js cached separately; wallet, shop, badges and gift panels load on demand | `frontend/vite.config.ts`, `RushApp.tsx` |

Still open (needs a decision or real-world data, not code): promote the CSP from report-only
after a week of traffic; real-device performance and a load test; a mainnet-grade treasury
and key management; splitting `persona.ts` and `Runner.ts` once the tests above cover more of
the client; replay checks for the top scores; the Brand Kit outfits.
