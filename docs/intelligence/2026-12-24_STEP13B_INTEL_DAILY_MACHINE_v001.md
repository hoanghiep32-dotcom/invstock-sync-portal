# Lệnh 13b: Intelligence hằng ngày, phần máy (24/12/2026)

Quyết định Founder 24/12: ChatGPT chấm tác động mọi tin hằng ngày; website thu dữ liệu chính thức, nhận kết quả, lưu và hiển thị. Không đọc hay ghi Cloud 1.
Trạng thái: đã thực hiện, chờ Claude Duet kiểm.

## 1. Tờ dữ liệu hằng ngày
- Edge Function `intel-collect`, action `sheet`. Mã: MBB, TCB, PNJ, FPT, NVL (`intel_settings.daily_tickers`).
- Mỗi lần: thu tin một lượt (HOSE, BCTC trên HOSE, trang IR có bộ đọc; HNX, UBCKNN chỉ kiểm truy cập), kiểm VSDC, lấy giá đóng cửa và khối lượng, ghi trạng thái từng nguồn.
- Công bố mới = tin đăng sau mốc trước (lần xuất tờ thành công gần nhất; tờ đầu lùi 4 ngày), cộng tin đăng muộn máy mới thấy (ngày đăng trong 3 ngày trước mốc).
- Mỗi tin chỉ có tiêu đề, ngày giờ, link, tóm tắt ngắn (loại tin theo tiêu đề) và gợi ý của máy; không chép toàn văn.
- Giá: phiên đã lưu (market-prices). Sau 15:30 ngày làm việc mà phiên hôm nay chưa lưu (lịch giá 18:00) thì đọc trực tiếp VNDirect, ghi `stored: false, verified: false`.
- File: `INTEL_DAILY_SHEET_<ngày>_sheetNNNN.json` → Cloud 2 / 04_SYNC_REPORTS (outbox, máy quét 10 phút).
- Lịch: cron `invstock-intel-daily-sheet` `30 10 * * 1-5` (17:30 giờ VN, thứ Hai–thứ Sáu). **Tạo ở trạng thái TẮT.** Founder bật ở Admin › Intelligence › Tờ dữ liệu (nút "Bật lịch 17:30 (Founder)", cần lý do).
  Tắt nhanh: nút "Tắt lịch 17:30 (Founder)" hoặc `select cron.unschedule('invstock-intel-daily-sheet');`
- Hồ sơ TCB (mẫu banking) đã thêm vào `intel_profiles`.

## 2. Bộ nhận gói THESIS / DAILY
- Thư mục: `01_INTELLIGENCE/<MÃ>/.../<gói>/` gồm `READY.json` (delivery_key, manifest_sha256), `manifest.json` (files: relative_path, bytes, sha256), `update.json`, tùy chọn `brief.md`, `detail.md`.
- Kiểm: SHA-256 manifest = READY, từng file đúng bytes và SHA-256, mã trong gói = tên thư mục, khung dữ liệu (validateV2). Biên nhận `RECEIPT_[SANDBOX_]<THESIS|DAILY>_<MÃ>_...json` vào 02_RECEIPTS.
- `update.json`: `{ package_type: "THESIS" | "DAILY", run: {...}, events[], impacts[], hypotheses[], watch[], hypothesis_updates[], watch_updates[] }`.
  - run: ticker, run_key, cutoff, data_status, priority, material_change, summary, brief_md, detail_md, coverage, research_impact
  - events[]: event_key, title, event_date, published_at, theme, source_tier, source_refs, status
  - impacts[]: event_key, hyp_key, direction (positive/negative/mixed/unclear; neutral → unclear), impact, mechanism, confidence, counterevidence, next_check, metric_id
  - hypotheses[] (THESIS): hyp_key, statement, status, invalidation · watch[] (THESIS): metric_id, metric, threshold_value, threshold_op, threshold, review_date
  - hypothesis_updates[]: hyp_key, status, reason (hoặc "lý do") · watch_updates[]: metric_id, value (hoặc "giá trị"), period (hoặc "kỳ"), breached
- Lưu: `intel_runs` (nguyên JSON trong `payload`, cột `package_type`), `intel_events` (thêm published_at, source_tier), `intel_event_impacts` (thêm hyp_key, mechanism, confidence; một sự kiện tác động nhiều giả thuyết), `intel_hypotheses` (thêm reason, update_kind), `intel_watch` (thêm observed_value, period, breached).
- Luật: P3 chỉ khi data_status = COMPLETE; DAILY bắt buộc priority. run_key trùng mà khác nội dung bị từ chối.
- Làn thử `_SANDBOX/01_INTELLIGENCE/<MÃ>/...`: nhận như gói sandbox (không bao giờ xuất bản; khóa sự kiện mang tiền tố SANDBOX- để không đè sự kiện thật). Làn này chỉ nhận THESIS / DAILY.

## 3. Trang Admin (chỉ Admin)
- Admin › Intelligence › **Phiên hằng ngày**: bản đọc nhanh từng mã theo ngày, lọc mã và P0–P3, bật/tắt gồm sandbox, tác động xếp theo giả thuyết (THESIS gần nhất), cập nhật giả thuyết, giá trị chỉ tiêu theo dõi.
- Admin › Intelligence › **Tờ dữ liệu**: chạy thử, bật/tắt lịch (Founder), các tờ đã xuất, tình trạng gói DAILY hôm nay.
- Giữ `publish_policy = MANUAL_PILOT`, kill_switch không đổi; không tự đăng. Xuất bản vẫn duyệt tay ở Hộp nhận.

## 4. Cảnh báo thiếu gói
- `invstock.intel_daily_missing()`: ngày làm việc, sau giờ dự kiến (`daily_expected_time`, mặc định 19:30 giờ VN) + 120 phút mà mã nào chưa có gói DAILY thật → `SITE_STATUS_latest.json` trường `intel_daily_packages.missing`. Chỉ kiểm khi lịch tờ dữ liệu đang bật. Không chạy bù.
- Giờ dự kiến 19:30 là giả định (lệnh chưa ghi giờ); đổi bằng `update invstock.intel_settings set daily_expected_time = 'HH:MI'`.

## 5. Chạy thử
Xem báo cáo trong thread.
