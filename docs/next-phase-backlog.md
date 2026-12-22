# Backlog Phát triển Kỳ sau — TSPTW Studio SaaS Platform

> **Ngày cập nhật:** 2026-12-22  
> **Baseline hiện tại (đã merge vào `main`):**
> - Lõi thuật toán **C++20 `ALNS v2 (7-Ops + 4-VND + TW-PX)`** + 3 bộ `CTest` + thực nghiệm **540 bài test ở ngưỡng `120s`** và kiểm chứng độc lập `465/465` bài quốc tế bằng `check_solution.cpp`.
> - Nền tảng Web **TSPTW Studio** 4 bộ giải (`ALNS v2`, `Heuristic`, `OR-Tools GLS`, `OR-Tools CP-SAT`), chế độ Pure TSP (`No Time Windows`), bản đồ đường bộ thực tế MapLibre/OSRM (Hà Nội, TP.HCM, 64 tỉnh thành Việt Nam), Time Machine Replay + Spotlight Edge Diff, Gantt khung thời gian, Analytics, Run History & Compare, Export Suite + Editorial PDF Report, OpenAPI Docs, và cấu hình Docker / Cloudflare Tunnel / Vercel / Azure.
> - Nền tảng **Auth / Session / Google OAuth / DB Schema gói cước** (`e8d12f3`) và **Workbench Redesign** (`1af7830`, `c61882b`).

---

## Ưu tiên 1 — Nối kín Cơ chế Giới hạn Gói cước, Metering & Cô lập Dữ liệu (Đã có DB/Auth)

Các bảng `plans`, `usage_monthly`, `guest_usage_daily`, `api_keys`, `subscriptions`, `audit_logs` và cột `jobs.user_id` đã có sẵn trong `apps/api/src/db/schema.sql`:

- [x] **Áp giới hạn gói cước (`Plan Enforcement`) khi Solve & Export:**
  - `apps/api/src/routes/solve.ts`: kiểm tra `maxN`, `maxTimeLimitSec`, `allowedSolvers`, `monthlySolveLimit` / `dailySolveLimit`, `rateLimitPerMin`, và `guestSolveEnabled` theo `req.auth.plan`.
  - `apps/web/src/components/modals/ExportDrawer.tsx`: kiểm tra `plan.allowPdfExport`.
  - `apps/web/src/components/controls/SolverConfigPanel.tsx`: khóa solver ngoài `plan.allowedSolvers` (nhãn `Starter+`), hiển thị `Plan cap: ≤ ...s`, và cảnh báo khi `instance.n > plan.maxN`.
- [x] **Ghi nhận Usage thực tế (`Usage Metering`):**
  - Cập nhật `usage_monthly` và `guest_usage_daily` từ `solve.ts`, `job-manager.ts`, và `geo.ts`.
  - Hiển thị số liệu thật trên thanh tiến độ usage trong `apps/web/src/components/layout/SideNav.tsx`.
- [x] **Cô lập Job theo User (`user_id` Isolation) & Dọn dẹp Lịch sử:**
  - Lưu `user_id` trong `JobRepository.createJob()` (`apps/api/src/db/repository.ts`).
  - Lọc danh sách và kiểm tra quyền sở hữu ở `GET /api/v1/jobs`, `GET /api/v1/jobs/:id`, `stream`, `schedule`, `cancel`, và `DELETE /api/v1/jobs/:id`.
  - Dọn job cũ theo `plan.historyRetentionDays`.

---

## Ưu tiên 2 — API Key Management thật (CRUD & Rotation)

- [x] **Backend:** `GET /api/v1/api-keys`, `POST /api/v1/api-keys` (giới hạn `plan.maxApiKeys`, SHA-256 hash), `DELETE /api/v1/api-keys/:id`, và xoay vòng key có ghi `audit_logs`.
- [x] **Frontend:** Nối API thật tại `apps/web/src/components/views/DeveloperApiView.tsx`.

---

## Ưu tiên 3 — Giao diện Tài khoản, Nâng cấp Gói, Admin & Bảo mật Public

- [x] **Trang Profile / Account Settings:** Đổi mật khẩu (`PATCH /api/v1/auth/password`), quản lý phiên đăng nhập (`sessions`), xem chi tiết usage (`solves`, `cpu_seconds`, `geo_routes`).
- [x] **Trang Pricing & Subscription:** Bảng giá & quản lý gói cước, VietQR / Sandbox Checkout Modal (`POST /api/v1/subscriptions/checkout`, `POST /api/v1/subscriptions/webhook`), và bảng lịch sử **Billing Orders** (`GET /api/v1/subscriptions/orders`).
- [x] **Admin API & Dashboard:** Danh sách user, nâng/hạ gói thủ công, khóa/mở tài khoản (`status`), và xem `audit_logs`.
- [x] **Luồng bảo mật trước khi Public:** Quên mật khẩu (`Forgot / Reset Password`) và xác thực email (`Email Verification`).

---

## Ưu tiên 4 — Tính năng Sản phẩm Mở rộng

- [x] **Tìm kiếm địa chỉ (Geocoding / Nominatim):** Endpoint `GET /api/v1/geo/search` và client helper `searchGeoPlaces()` cho phép tìm địa điểm theo tên/địa chỉ.
- [x] **Xuất lộ trình cho tài xế:** Export **GeoJSON**, **GPX** và nút mở nhanh lộ trình sang **Google Maps Directions** trong `apps/web/src/components/modals/ExportDrawer.tsx`.
- [x] **Multi-Solver Race / Batch Compare 1-Click:** Mở từ nút **Race** trong Studio (`MultiSolverRaceModal`) để so sánh trực tiếp các bộ giải (`ALNS v2`, `Heuristic`, `OR-Tools GLS`, `OR-Tools CP-SAT`).

---

## Production Environment Checklist

Trước khi bật môi trường production, cấu hình đầy đủ các biến môi trường sau cho API service:

- [ ] `RESEND_API_KEY` — API key Resend để gửi email quên mật khẩu và xác thực email.
- [ ] `MAIL_FROM` — Địa chỉ người gửi đã xác minh trên Resend (ví dụ `TSPTW Studio <no-reply@yourdomain.com>`).
- [ ] `VIETQR_BANK_ID` — Mã ngân hàng VietQR nhận thanh toán (ví dụ `MB`, `VCB`, `TCB`).
- [ ] `VIETQR_ACCOUNT_NO` — Số tài khoản ngân hàng nhận thanh toán gói cước.
- [ ] `VIETQR_ACCOUNT_NAME` — Tên chủ tài khoản hiển thị trên mã VietQR.
- [ ] `BILLING_WEBHOOK_SECRET` — Chuỗi bí mật xác thực webhook thanh toán (tắt giả lập sandbox trên production).
- [ ] `ALLOW_SELF_SERVE_PLAN_SWITCH` — Đặt `false` trên production để bắt buộc thanh toán qua checkout/webhook khi nâng gói.
- [ ] `NOMINATIM_BASE_URL` — Endpoint Nominatim geocoding (ví dụ instance tự host hoặc `https://nominatim.openstreetmap.org`).
