# INTEL_PACKAGE_INTERFACE_v002

Đặc tả gói Intelligence gửi website InvStock qua Cloud 2. Bản v002 áp dụng từ 26/12/2026 theo lệnh Founder 13d, thay v001 (24/12/2026, lệnh 13c). Bản v001 vẫn được giữ.

Thay đổi so với v001: `run.cutoff` của gói DAILY nhận thêm dạng ISO 8601 có giờ và múi giờ (mục 4). Các mục khác giữ nguyên.

Bản này thay mẫu thư mục `READY.json` cho gói thật. Mẫu thư mục chỉ còn dùng ở `_SANDBOX`.

## 1. Vị trí và tên tệp

Mỗi gói gồm 3 tệp, đặt thẳng trong `01_INTELLIGENCE/<MÃ>/`, không dùng thư mục con:

| Tệp | Nội dung |
|---|---|
| `<MÃ>_<LOẠI>_<YYYYMMDD>_vNNN.json` | Nội dung gói (UTF-8) |
| `<MÃ>_<LOẠI>_<YYYYMMDD>_vNNN.md` | Bản đọc nhanh (UTF-8) |
| `<MÃ>_<LOẠI>_<YYYYMMDD>_vNNN_MANIFEST.json` | Cờ sẵn sàng, SHA-256 từng tệp, điều khoản giao nhận |

- `<MÃ>`: 2–10 chữ in hoa hoặc số, trùng tên thư mục.
- `<LOẠI>`: `THESIS` hoặc `DAILY`.
- `<YYYYMMDD>`: ngày dữ liệu theo giờ Việt Nam.
- `vNNN`: ba chữ số, ví dụ `v002`.
- `package_id` là tên tệp bỏ phần đuôi, ví dụ `MBB_THESIS_20261224_v002`. Website dùng `package_id` làm khóa của gói.

Hãy đặt manifest sau cùng, khi hai tệp kia đã tải xong. Bộ quét chạy mỗi 10 phút.

## 2. Manifest

| Trường | Bắt buộc | Giá trị |
|---|---|---|
| `kind` | có | `INVSTOCK_INTELLIGENCE_THESIS_MANIFEST` hoặc `INVSTOCK_INTELLIGENCE_DAILY_MANIFEST` |
| `package_id` | có | đúng tên tệp bỏ đuôi |
| `ticker` | có | trùng `<MÃ>` |
| `version` | có | số nguyên, trùng `NNN` (ví dụ `2`) |
| `ready` | có | `true` thì website nhận. Khác `true` thì website bỏ qua và không ghi biên nhận |
| `hash_algorithm` | có | `SHA-256` |
| `files[]` | có | đúng 2 dòng `{file_name, bytes, sha256, role}` cho tệp `.json` và `.md`. `sha256` là 64 ký tự hex thường. `role` gợi ý: `THESIS` / `DAILY` cho tệp .json, `READER` cho tệp .md |
| `activate_on_import` | có | `false` |
| `publication_allowed` | có | `false` |
| `allowed_action` | có | THESIS: `STAGE_THESIS_BASELINE_ONLY`. DAILY: `STAGE_DAILY_SESSION_ONLY` |
| `on_unknown_schema_or_parent_mismatch` | có | `HOLD` |
| `on_duplicate_same_hash` | có | `NO_OP` |
| `on_same_version_different_hash` | có | `HOLD` |
| `predecessor` | THESIS, khi có bản trước | `{package_id, version, files}` của bản trước |
| `thesis_package_id` | DAILY: có | `package_id` của nền THESIS đã được Founder kích hoạt cho mã |
| `review_status` | không | THESIS: `TEMPORARY` hoặc `PROVISIONAL` thì Admin gắn nhãn "tạm thời" |
| các trường khác (`exchange`, `created_on_vn`, `scope`, `authorization`, `review_note`…) | không | lưu nguyên |

## 3. Gói THESIS (nền luận điểm)

JSON không có khối `run` và không có `package_type`. Ở cấp gốc:

- Bắt buộc: `ticker`, `version` (ví dụ `"v002"`), `hypotheses[]`, `watchlist[]`.
- Nên có: `as_of_vn` (YYYY-MM-DD), `review_status`, `question`, `full_research`.
- Mọi khối khác (`context`, `scope`, `first_check`, `daily_sources`, `evidence`, `registry`, `crosschecks`, `daily_template`, `daily_rules`…) được lưu nguyên.

`hypotheses[]`: `hyp_key` (bắt buộc, không trùng), `statement` (bắt buộc), `mechanism`, `invalidation`, `evidence_refs[]`, `evidence_needed`, `evidence_note`.

`watchlist[]`:

- Bắt buộc:
  - `watch_key`, không trùng.
  - `comparison` gồm `{logic, tests[]}`. `logic` là một trong `SINGLE`, `AND`, `OR`, `MANUAL`. Mỗi phần tử của `tests[]` có dạng `{indicator, operator, value, unit, periods, metric_id}`.
- Các trường khác: `hyp_key` (phải có trong `hypotheses`), `origin` (`FULL` hoặc `PROPOSED`), `metric`, `metric_id`, `metric_ids[]`, `input_metric_ids[]`, `period`, `review_date` (YYYY-MM-DD), `review_date_origin`, `evidence_required`, `action`, `source_refs[]`, `full_path`, `full_original`. `full_original` là object hoặc null và được lưu nguyên.

Website máy so được khi `operator` thuộc `> >= < <= = == != between outside` và `value` là số (hoặc cặp số với `between`/`outside`).

Ngoài các trường hợp đó, website lưu nguyên dạng chữ và đánh dấu "cần người xét". Ví dụ: operator là "giảm", value là "Ke" hoặc "mô phỏng". Logic `MANUAL` luôn được đánh dấu "cần người xét".

Gói THESIS được nhập ở trạng thái **staged** (chờ kích hoạt). Chỉ Founder kích hoạt, từng mã một, trong Admin. Khi kích hoạt nền mới, nền cũ của mã chuyển sang "đã thay" và dữ liệu cũ được giữ nguyên.

## 4. Gói DAILY (phiên hằng ngày)

JSON gồm các khối sau (tên trường tiếng Anh):

```
run: ticker, run_key, cutoff, data_status, priority, material_change, summary, brief_md, detail_md,
     coverage { checked[], failed[] }, research_impact
events[]: event_key, title, event_date, published_at, theme, source_tier, source_refs[], status
impacts[]: event_key, hyp_key, direction, impact, mechanism, confidence, counterevidence, next_check, metric_id
hypothesis_updates[]: hyp_key, status, reason
watch_updates[]: watch_key, metric_id, value, period, breached
```

- `run.ticker` trùng mã. `run.priority` bắt buộc, nhận `P0`, `P1`, `P2` hoặc `P3`. `P3` chỉ hợp lệ khi `run.data_status` là `COMPLETE`.
- `run.cutoff` bắt buộc, nhận một trong hai dạng:
  - `YYYY-MM-DD`, ví dụ `2026-12-28`.
  - ISO 8601 có giờ và múi giờ, ví dụ `2026-12-28T20:05:00+07:00`. Nên dùng múi `+07:00`. `Z` hoặc múi khác vẫn được nhận.
  - Thời điểm không ghi múi giờ bị từ chối, vì website không đoán múi giờ.
  - Website lưu nguyên giá trị gửi lên. Ngày dữ liệu (dùng để lọc theo ngày và tính cảnh báo thiếu gói) là ngày theo giờ Việt Nam của thời điểm đó.
- `run.data_status` nhận `COMPLETE`, `PARTIAL` hoặc `FAILED`. `run.material_change` là `true` hoặc `false`.
- `run.run_key` nên bằng `package_id`. Nếu khác, website vẫn dùng `package_id` làm khóa và ghi cảnh báo.
- `events[].published_at` theo ISO 8601, ví dụ `2026-12-24T09:00:00+07:00`.
- `impacts[].direction` nhận `positive`, `negative`, `mixed` hoặc `unclear` (`neutral` được hiểu là `unclear`).
- `watch_updates[].watch_key` bắt buộc và phải có trong `watchlist` của nền đã kích hoạt. `metric_id` có thể null. `value` là số (dạng chữ thì lưu nguyên và đánh dấu "cần người xét"). `breached` là `true`, `false` hoặc null.
- Website không tự tính `breached`, chỉ ghi giá trị Research gửi. Với chỉ tiêu draft, hold hoặc không có trong Registry, biên nhận ghi rõ "chỉ tiêu chưa active".
- Tên trường cũ (`lý do`, `giá trị`, `kỳ`) bị từ chối.
- Tệp `.md` là bản đọc nhanh hiện trong Admin.

Gói DAILY chỉ được nối vào nền THESIS đã kích hoạt của mã. Nếu mã chưa có nền kích hoạt, hoặc `thesis_package_id` khác nền đang kích hoạt, gói bị HOLD.

Giờ dự kiến theo giờ Việt Nam, các ngày từ thứ Hai đến thứ Sáu:

| Mã | Giờ dự kiến |
|---|---|
| NVL, PNJ | 19:00 |
| MBB, TCB | 19:30 |
| FPT | 20:00 |

Quá 120 phút sau giờ dự kiến của một mã mà chưa có gói DAILY, website ghi cảnh báo vào `SITE_STATUS_latest.json` (mục `intel_daily_packages`). Website không chạy bù.

## 5. Kết quả và biên nhận

Biên nhận nằm ở `02_RECEIPTS/RECEIPT_<LOẠI>_<MÃ>_<package_id>_<thời điểm UTC>_<KẾT QUẢ>.json`.

| Kết quả | Khi nào | Tệp gói |
|---|---|---|
| `ACCEPTED` | Đúng hết. THESIS vào trạng thái staged, DAILY được nối vào nền | chuyển vào `01_INTELLIGENCE/<MÃ>/_DA_NHAN` (giữ ID, tên, nội dung) |
| `NO_OP` | Trùng hash với gói đã nhận | để nguyên |
| `HOLD` | Khung lạ hoặc thiếu trường bắt buộc trong JSON; lệch gói cha (`predecessor` / `thesis_package_id`); cùng `package_id` nhưng khác hash; DAILY chưa có nền kích hoạt | để nguyên, chờ bản mới hoặc Founder |
| `REJECTED` | Manifest sai mẫu hoặc thiếu điều khoản; thiếu tệp, kích hoạt khi nhập, cho phép xuất bản; kích thước hoặc SHA-256 không khớp; tệp không phải UTF-8 | để nguyên; sửa rồi đặt manifest mới |

Mỗi manifest (theo ID và md5 trên Drive) chỉ được xử lý một lần. Muốn gửi lại, hãy đặt một manifest mới. Muốn đổi nội dung, hãy dùng phiên bản mới (`vNNN` tăng lên).

Biên nhận ghi:

- SHA-256 thực của từng tệp.
- Số giả thuyết và số ngưỡng nhập được, cùng số ngưỡng cần người xét.
- Các điều khoản đọc từ manifest.
- Lỗi và cảnh báo.

## 6. Những việc website không làm

- Không xuất bản. Không đổi `publish_policy` (MANUAL_PILOT) hay kill switch.
- Không tự kích hoạt nền luận điểm.
- Không tự tính breached hay chấm tác động.
- Không sửa, đổi tên hay xóa tệp của Research. Việc duy nhất website làm với tệp là chuyển gói ACCEPTED vào `_DA_NHAN`.
