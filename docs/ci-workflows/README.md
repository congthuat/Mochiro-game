# CI workflows

The live copies are in `.github/workflows/`; these are kept in sync as the readable record.
Pushing changes under `.github/workflows` needs a token with the **Workflows: Read and write**
permission.

| File | What it does |
|---|---|
| `ci.yml` | on every push and pull request: backend tests against a fresh Postgres, live-race referee tests, lint, type check, speed engine checks, i18n check, production build |
| `uptime.yml` | every 15 minutes: pings the site, `/api/status` (database included) and the leaderboard; a failure emails the repository's watchers |
| `audit.yml` | every Monday: lists known vulnerabilities in the backend and frontend dependencies |

After `ci.yml` is on, turn on branch protection for `main` and require the `Backend tests` and
`Frontend types and build` checks.

## Bật CI trong 1 phút (việc duy nhất cần chủ repo làm tay)

Trạng thái 25/12/2026: đã thử push lại nhánh `ci-workflows-pending`, GitHub từ chối:
`refusing to allow an OAuth App to create or update workflow ... without workflow scope`.
Token Muse đang dùng không có quyền `workflow`, nên 3 file workflow nằm sẵn ở nhánh
`ci-workflows-pending` (đồng bộ với thư mục này) chờ chủ repo đẩy lên một lần.

Cách nhanh nhất (chọn một):

1. **GitHub CLI** (nếu máy có `gh` đã đăng nhập): chạy
   `gh auth refresh -h github.com -s workflow`
   rồi trong repo: `git push origin ci-workflows-pending` và merge nhánh đó vào `main`
   (hoặc bảo Muse merge sau khi push được).
2. **Token tay**: github.com → Settings → Developer settings → Personal access tokens →
   Fine-grained tokens → chọn repo `Mochiro-game` → Repository permissions →
   **Workflows: Read and write** (kèm Contents: Read and write) → Generate.
   Dùng token đó push một lần: `git push https://<token>@github.com/congthuat/Mochiro-game.git ci-workflows-pending`
   rồi merge vào `main` trên web. Token dùng xong có thể xoá.
3. **Không cần token**: trên github.com mở repo → tab Actions → "set up a workflow yourself",
   dán nội dung `ci.yml` trong thư mục này, commit thẳng vào `main`; lặp lại cho
   `uptime.yml` và `audit.yml`.

Sau khi workflow lên `main`: Settings → Branches → bảo vệ `main`, yêu cầu 2 check
`Backend tests` và `Frontend types and build` xanh mới merge được. Workflow lịch
(uptime/audit) chỉ chạy khi file nằm trên nhánh mặc định.
