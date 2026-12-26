# Lệnh 13d · Chỉnh nhỏ sau phiên thử DAILY đầu tiên (26/12/2026)

Trạng thái: đã thực hiện, chờ Claude Duet kiểm. Không đổi lịch 18:30, không xuất bản, giữ MANUAL_PILOT và kill switch.

## 1. run.cutoff nhận hai dạng

- Nhận `YYYY-MM-DD` hoặc ISO 8601 có giờ và múi giờ (ví dụ `2026-12-28T20:05:00+07:00`; `Z` hay múi khác vẫn nhận).
- Thời điểm không ghi múi giờ bị từ chối, vì website không đoán múi giờ.
- Lưu nguyên giá trị gửi lên ở `intel_runs.cutoff_raw` (và trong payload như trước). Có giờ thì lưu thêm `cutoff_at` (timestamptz).
- `intel_runs.cutoff` (ngày dữ liệu) = ngày theo giờ Việt Nam: `(cutoff_at at time zone 'Asia/Ho_Chi_Minh')::date`.
- Kiểm ở hai nơi: `validateV2` (máy quét) và `intel_ingest_v2` (CSDL, lỗi `invalid_cutoff`).
- Migration `20261226_intel_09_cutoff_iso.sql` đã chạy (sha256 09b998f8…). Có file hoàn tác `intel_09_down`. Các dòng cũ được điền `cutoff_raw` từ payload; không đổi dữ liệu nào khác.
- Thử: `2026-12-28T20:05:00+07:00` → ngày 2026-12-28; `2026-12-28T23:30:00Z` → 2026-12-29 (giờ VN); `2026-12-28T20:05:00` → từ chối; thử khô một gói DAILY sandbox (rollback) cho cutoff 2026-12-28, cutoff_raw nguyên văn, cutoff_at 13:05 UTC.
- Đặc tả mới: `INTEL_PACKAGE_INTERFACE_v002.md` (giữ v001), đã đưa lên 04_SYNC_REPORTS.

## 2. Nguồn HNX, VSDC, UBCKNN

Kiểm tra chứng chỉ không tắt ở bất kỳ đâu.

| Nguồn | Nguyên nhân | Cách sửa | Kết quả chạy thử |
|---|---|---|---|
| VSDC | `www.vsd.vn` dùng chứng chỉ không khớp tên miền. Địa chỉ chính thức là `vsdc.vn`. | Đổi sang `https://www.vsdc.vn/tin-tuc`. | HTTP 200 |
| HNX | Máy chủ hnx.vn không gửi chứng chỉ trung gian trong bắt tay TLS. Chứng chỉ hnx.vn (cấp 23/12/2026) do GlobalSign GCC R46 EV/OV TLS CA 2025 cấp; trình duyệt tự tải bổ sung nên vẫn mở được, máy chủ thì báo UnknownIssuer. Đường dẫn cũ `/vi-vn/cong-bo-thong-tin.html` cũng đã trả 404. | Bổ sung 4 chứng chỉ trung gian công khai của GlobalSign (lấy từ support.globalsign.com, kiểm SHA-256 và chữ ký tới gốc Mozilla) qua `Deno.createHttpClient({ caCerts })`, chỉ dùng cho HNX. Đổi sang trang chủ `https://www.hnx.vn/`. | HTTP 200 (chuỗi chứng chỉ xác thực được, kiểm tra vẫn bật) |
| UBCKNN | `congbothongtin.ssc.gov.vn` (và `cbtt`, `ids`) không còn bản ghi tên miền. `www.ssc.gov.vn` phân giải và bắt tay TLS được nhưng không trả lời HTTP trong 60 giây từ máy chủ ở nước ngoài, nhiều khả năng chặn theo vùng. | Đổi sang trang chính thức `https://www.ssc.gov.vn/`. Không có cách sửa đúng phía website khi máy chủ UBCKNN không trả lời; vẫn chỉ kiểm truy cập và ghi lỗi. | timeout (không sửa được, nguyên nhân phía máy chủ UBCKNN) |

Cả ba nguồn vẫn chỉ kiểm truy cập (`probe_only`), lỗi không làm lượt thu thành partial.

Chứng chỉ trung gian (công khai, `supabase/functions/_shared/ca_intermediates.ts`):

- GlobalSign GCC R46 EV TLS CA 2025, SHA-256 DER 73cb0fd1…6161, gốc GlobalSign Root R46.
- GlobalSign GCC R46 OV TLS CA 2025, d160e2de…63f9, gốc GlobalSign Root R46.
- GlobalSign GCC R3 EV TLS CA 2025, 1b292802…9a26, gốc GlobalSign Root CA - R3.
- GlobalSign RSA OV SSL CA 2018, b676ffa3…764a, gốc GlobalSign Root CA - R3.

## 3. Triển khai

- intel-collect v11 (pin 7917b7a), lib-intel-drive v16 (pin 6069b78).
- Chạy thử thủ công run_intel_collect(5, true): lượt 11 (VSDC 200), 12 (HNX bắt tay TLS được nhưng đường dẫn cũ 404), 13 (HNX 200, VSDC 200, UBCKNN timeout). Lượt 13 trạng thái ok. Lượt thủ công, không phải lịch.
