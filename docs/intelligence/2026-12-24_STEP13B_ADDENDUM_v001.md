# Bổ sung lệnh 13b (24/12/2026 13:50 giờ VN): dùng máy thu bước 12 và sửa khung dữ liệu

Trạng thái: đã thực hiện, chờ Claude Duet kiểm.

## 1. Tờ dữ liệu = bản tin 18:30
- Không có lịch 17:30. Migration `20261224_intel_07_daily_frame_v2.sql` bỏ `run_intel_daily_sheet`, `intel_sheet_set_daily`, `intel_sheet_daily_enabled` (lịch `invstock-intel-daily-sheet` chưa từng tạo). Bảng `intel_daily_sheets` giữ 2 tờ chạy thử làm lịch sử.
- Bản tin `INTEL_DISCLOSURES_<ngày>_runNNNN.json` của lịch `invstock-intel-collect-daily` (18:30, thứ Hai–thứ Sáu) có thêm:
  - `daily_tickers`: MBB, TCB, PNJ, FPT, NVL (từ `intel_settings.daily_tickers`).
  - `prices.by_ticker`: giá đóng cửa (đồng), khối lượng, giá trị, % đổi, ngày phiên, nguồn, `stored`, `verified`. Lấy từ `daily_price_bars` (lịch giá 18:00). Phiên hôm nay chưa lưu sau 15:30 thì đọc VNDirect, ghi `stored:false`.
  - Nguồn VSDC (chỉ kiểm truy cập; máy chủ lỗi chứng chỉ vsd.vn), cùng HNX, UBCKNN.
  - `category_vi` cho từng tin.
- Giá cũng lưu ở `intel_collect_runs.prices`.
- `intel-collect` hành động `sheet`, `sheet_daily` trả 410 "replaced". `sheets` (admin) trả các lần chạy kèm giá, tình trạng gói DAILY, lịch sử tờ thử.
- Cảnh báo thiếu gói DAILY (`intel_daily_missing`) nay xét theo lịch `invstock-intel-collect-daily`. Giờ dự kiến 19:30, chờ 120 phút (giả định, chưa có giờ trong lệnh). Không chạy bù.

## 2. Khung DAILY (tên trường tiếng Anh)
```
run: ticker, run_key, cutoff, data_status, priority, material_change, summary, brief_md, detail_md,
     coverage { checked[], failed[] }, research_impact
events[]: event_key, title, event_date, published_at, theme, source_tier, source_refs, status
impacts[]: event_key, hyp_key, direction, impact, mechanism, confidence, counterevidence, next_check, metric_id
hypothesis_updates[]: hyp_key, status, reason
watch_updates[]: watch_key (bắt buộc), metric_id (có thể trống), value, period, breached
```
Tên cũ (`lý do`, `giá trị`, `kỳ`, `ly_do`, `gia_tri`, `ky`) bị từ chối, biên nhận ghi tên đúng. `value` dạng chữ: lưu trong payload, `observed_value` để trống, đánh dấu cần người xét.

## 3. Khung THESIS
```
hypotheses[]: hyp_key, statement, mechanism, invalidation, evidence_refs, evidence_needed, evidence_note
watchlist[]: watch_key, hyp_key, origin FULL|PROPOSED, metric, metric_id, metric_ids, input_metric_ids,
  comparison { logic SINGLE|AND|OR|MANUAL, tests[{ indicator, operator, value, unit, periods, metric_id }] },
  period, review_date, review_date_origin, evidence_required, action, source_refs, full_path, full_original
```
- `watch[]` cũ bị từ chối với THESIS.
- `comparison` lưu nguyên JSON. Operator ngoài `> >= < <= = == != between outside` hoặc value không phải số: lưu nguyên dạng chữ, `needs_review = true`, lý do ở `review_reasons`. Logic MANUAL luôn cần người xét.
- `threshold_value/threshold_op` chỉ điền khi logic SINGLE, 1 phép so, value là số, operator là ký hiệu (để xem nhanh).

## 4. Registry
- `registry_status` lưu trạng thái của mọi mã chỉ tiêu gắn với ngưỡng (metric_id, metric_ids, input_metric_ids, comparison.tests[].metric_id), đọc từ `lib_metric_defs` lúc nhận. Không có trong Registry: `unknown`.
- Website không tự tính breached ở bất kỳ ngưỡng nào. Với chỉ tiêu draft, hold hoặc unknown: `breached_basis = research_sent_metric_not_active`, chỉ ghi giá trị Research gửi. Còn lại `research_sent`, hoặc `not_sent` khi Research không gửi.

## Chạy thử 24/12 (giờ VN)
- 13:56 lần chạy #8 (tay): ok, cửa sổ 20–24/12, 0 tin mới (đã có từ lần #5–#7), giá 5 mã phiên 23/12 (chạy trước 15:30). Tệp `INTEL_DISCLOSURES_2026-12-24_run0008.json` lên 04_SYNC_REPORTS lúc 13:58. Lỗi chỉ kiểm truy cập: IR_MBB 403, IR_SSI 403, HNX chứng chỉ, UBCKNN DNS, VSDC chứng chỉ.
- `_SANDBOX/01_INTELLIGENCE`, gói v002:
  - MBB THESIS v002: nhận. 2 giả thuyết, 4 ngưỡng. W_CIR (operator "giảm", value "mô phỏng", BANK_CIR draft), W_ROE_KE (value "Ke", BANK_CASA_REPORTED hold), W_MANUAL (MANUAL) cần người xét; W_NPL (BANK_NPL không có trong Registry) cần người xét.
  - MBB DAILY v002: nhận. 1 sự kiện, 1 tác động (neutral → unclear), 2 cập nhật giả thuyết có reason, 3 watch_updates nối theo watch_key; W_CIR breached=true do Research gửi, chỉ tiêu draft → website không tính; W_ROE_KE value chữ → cần người xét.
  - TCB DAILY v002 (tên trường cũ, thiếu watch_key): từ chối, biên nhận ghi 4 lỗi.
- 0 gói được xuất bản. publish_policy MANUAL_PILOT, kill_switch tắt, 5 lịch cũ không đổi.
- Gọi không đăng nhập: sheet, sheet_daily, sheets, daily_board đều 401.

## Hoàn tác
`20261224_intel_07_down.sql`, rồi chạy lại phần hàm trong intel_06.
