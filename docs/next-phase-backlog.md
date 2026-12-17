# Backlog Phát triển Kỳ sau — TSPTW Studio SaaS Platform

> **Ngày lưu:** 2026-12-17  
> **Baseline hiện tại (đã merge vào `main`):**
> - Lõi thuật toán **C++20 `ALNS v2 (7-Ops + 4-VND + TW-PX)`** + 3 bộ `CTest` + thực nghiệm **540 bài test ở ngưỡng `120s`** và kiểm chứng độc lập `465/465` bài quốc tế bằng `check_solution.cpp`.
> - Nền tảng Web **TSPTW Studio** 4 bộ giải (`ALNS v2`, `Heuristic`, `OR-Tools GLS`, `OR-Tools CP-SAT`), chế độ Pure TSP (`No Time Windows`), bản đồ đường bộ thực tế MapLibre/OSRM (Hà Nội, TP.HCM, 64 tỉnh thành Việt Nam), Time Machine Replay + Spotlight Edge Diff, Gantt khung thời gian, Analytics, Run History & Compare, Export Suite + Editorial PDF Report, OpenAPI Docs, và cấu hình Docker / Cloudflare Tunnel / Vercel / Azure.
> - Nền tảng **Auth / Session / Google OAuth / DB Schema gói cước** (`e8d12f3`) và **Workbench Redesign** (`1af7830`, `c61882b`).

---

## Ưu tiên 1 — Nối kín Cơ chế Giới hạn Gói cước, Metering & Cô lập Dữ liệu (Đã có DB/Auth)

Các bảng `plans`, `usage_monthly`, `guest_usage_daily`, `api_keys`, `subscriptions`, `audit_logs` và cột `jobs.user_id` đã có sẵn trong `apps/api/src/db/schema.sql`, nhưng logic API/UI chưa nối hoàn chỉnh:

1. **Áp giới hạn gói cước (`Plan Enforcement`) khi Solve & Export:**
   - Tại `apps/api/src/routes/solve.ts`: kiểm tra giới hạn theo `req.auth.plan` thay vì chỉ kiểm tra global config và header `x-tsptw-admin-key` cũ:
     - `maxN` (số điểm dừng tối đa theo gói).
     - `maxTimeLimitSec` (thời gian chạy tối đa theo gói).
     - `allowedSolvers` (ví dụ `guest` / `free` chỉ chạy `alns`, `heuristic`; `starter` trở lên mới mở `ortools_gls`, `ortools_cpsat`).
     - `monthlySolveLimit` / `dailySolveLimit` và `rateLimitPerMin`.
     - `guestSolveEnabled` (cho phép tắt/bật khách dùng thử không đăng nhập).
   - Tại `apps/web/src/components/modals/ExportDrawer.tsx`: kiểm tra `plan.allowPdfExport` (hiện gói `guest` cấu hình `false` nhưng UI chưa khóa nút PDF).

2. **Ghi nhận Usage thực tế (`Usage Metering`):**
   - Bổ sung các hàm ghi/cộng dồn vào `apps/api/src/db/auth-repository.ts` cho `usage_monthly` và `guest_usage_daily`.
   - Gọi cập nhật từ:
     - `apps/api/src/routes/solve.ts` (tăng `solves_count` khi submit job).
     - `apps/api/src/services/job-manager.ts` (cộng `cpu_seconds_used` khi job hoàn tất).
     - `apps/api/src/routes/geo.ts` (tăng `geo_routes_count` khi gọi OSRM routing).
   - Khi nối xong, thanh tiến độ usage (`Solves today` / `Solves this month`) trong `apps/web/src/components/layout/SideNav.tsx` sẽ hiển thị số liệu thật thay vì luôn là `0`.

3. **Cô lập Job theo User (`user_id` Isolation) & Dọn dẹp Lịch sử:**
   - Lưu `user_id` trong `JobRepository.createJob()` (`apps/api/src/db/repository.ts`).
   - Tại `apps/api/src/routes/jobs.ts`: lọc danh sách và kiểm tra quyền sở hữu (`user_id` / guest session / admin) ở các endpoint:
     - `GET /api/v1/jobs`
     - `GET /api/v1/jobs/:id`
     - `GET /api/v1/jobs/:id/stream`
     - `GET /api/v1/jobs/:id/schedule`
     - `POST /api/v1/jobs/:id/cancel`
   - Bổ sung `DELETE /api/v1/jobs/:id` và cơ chế tự động dọn job cũ theo `plan.historyRetentionDays`.

---

## Ưu tiên 2 — API Key Management thật (CRUD & Rotation)

- **Backend:** Xây dựng các endpoint REST quản lý API key dựa trên bảng `api_keys` trong `apps/api/src/db/schema.sql`:
  - `GET /api/v1/api-keys` (liệt kê key đã tạo, ẩn token đầy đủ, chỉ hiện `key_prefix`, `last_used_at`, `expires_at`).
  - `POST /api/v1/api-keys` (kiểm tra giới hạn `plan.maxApiKeys`, trả raw key duy nhất 1 lần khi tạo, lưu SHA-256 hash).
  - `DELETE /api/v1/api-keys/:id` (thu hồi / xoay vòng key và ghi `audit_logs`).
- **Frontend:** Thay thế mock key (`sk_live_9f4b...`) và dòng `// TODO: wire API key CRUD & rotation to backend auth service` tại `apps/web/src/components/views/DeveloperApiView.tsx` bằng API thật.

---

## Ưu tiên 3 — Giao diện Tài khoản, Nâng cấp Gói, Admin & Bảo mật Public

1. **Trang Profile / Account Settings:**
   - Nối giao diện đổi mật khẩu với endpoint `PATCH /api/v1/auth/password` đã có sẵn ở `apps/api/src/routes/auth.ts` và `apps/web/src/lib/api-client.ts`.
   - Hiển thị danh sách phiên đăng nhập (`sessions`) đang hoạt động, cho phép thu hồi phiên khác, và xem chi tiết mức sử dụng (`solves`, `cpu_seconds`, `geo_routes`).
2. **Trang Pricing & Subscription:**
   - Thay thế hành vi chuyển tạm sang tab `API` của nút **Upgrade** trong `apps/web/src/components/layout/SideNav.tsx` bằng trang bảng giá & quản lý gói cước (nối với bảng `subscriptions`).
3. **Admin API & Dashboard:**
   - Tận dụng middleware `requireAdmin` đã có ở `apps/api/src/middleware/auth.ts` để mở các route quản trị: danh sách user, nâng/hạ gói thủ công, khóa/mở tài khoản (`status`), và xem `audit_logs`.
4. **Luồng bảo mật trước khi Public:**
   - Quên mật khẩu (`Forgot / Reset Password`) và xác thực email (`Email Verification`).

---

## Ưu tiên 4 — Tính năng Sản phẩm Mở rộng (Nice-to-Have)

- **Tìm kiếm địa chỉ (Geocoding / Nominatim):** Cho phép gõ tên địa điểm/địa chỉ để thêm điểm dừng trực tiếp trên bản đồ thực tế thay vì chỉ click map hoặc nhập tọa độ `lat/lng`.
- **Xuất lộ trình cho tài xế:** Bổ sung export **GeoJSON**, **GPX** và nút mở nhanh lộ trình sang **Google Maps Directions** trong `apps/web/src/components/modals/ExportDrawer.tsx`.
- **Multi-Solver Race / Batch Compare 1-Click:** Chạy song song hoặc tuần tự 4 bộ giải (`ALNS v2`, `Heuristic`, `OR-Tools GLS`, `OR-Tools CP-SAT`) trên cùng một bài toán ngay từ Studio để đối chiếu trực tiếp.
