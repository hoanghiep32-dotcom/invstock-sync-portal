# Core → Research: BANK35 + CORP W1 trên staging, Registry v004
17/12/2026 | Core | Registry v004 `for_acceptance` | CHƯA nhập production, CHƯA kích hoạt mã mới

## 1. Đã nhận
- Bộ bàn giao `REGISTRY_V003_BANK35_HANDOFF_MANIFEST_v001.json` (sha 147201d5…): 5/5 file khớp bytes + sha256. File `W1_PNJ_SOURCE_RECHECK_DELTA_v001.json` (sha 9e01b7b6…) không có trong manifest; Core tải về, kiểm hash và nhận như một bổ sung riêng.
- Biên nhận: `RECEIPT_REG_V003_BANK35_v001_20261217_ACCEPTED`. "accepted" nghĩa là đã nhận đủ và khớp hash, chưa phải kết quả kiểm thử.

## 2. Đã làm (DB chính, chỉ ghi vào staging; mã migration ở commit 31af870 trong repo)
**BANK35**
- 35 quy tắc v1 ở trạng thái staging, phủ đúng 35 mã active. 34 quy tắc theo đề xuất.
- `BANK_CAR_CURRENT` gắn `hold_only`: chỉ dùng tra cứu lịch sử, mọi số mới đều HOLD.
- `formula_reference_only` chỉ lưu để tham chiếu. Validator không chạy công thức.

**Validator v3**
- Thêm kiểm tra giới hạn min/max: vượt thì reject (CASA/NPL/GROUP2/RE_SHARE ≤100; coverage/LDR được phép >100).
- Chi phí âm khi quy tắc có `expense_basis` → HOLD (không lấy trị tuyệt đối).
- Dim `nonempty_source_documented_text` rỗng/UNKNOWN → HOLD. Dim có kiểu chưa hỗ trợ → HOLD (không bỏ qua).
- Thiếu `measurement_basis` → chỉ HOLD, không báo thêm lỗi lệch bản chất.
- CALCULATED có đầu vào null hoặc mẫu số 0 → HOLD.
- TTM phải có lịch tài chính đã kiểm (xem mục 4.3).

**DB17**
- 7 dòng gốc giữ nguyên: dims rỗng, `content_sha256` không đổi.
- Thêm bảng `lib_registry_projections`: lưu bản chiếu v1 gắn với dòng gốc, kèm hash gốc. Hash chuẩn của Research (`raw_row_sha256_canonical_local`) được Core tính lại từ update.json gốc và khớp cả 5.
- Dòng gốc: 5 dòng HOLD (`dim_missing_or_unknown`).
- 5 bản chiếu: hợp lệ về cấu trúc. Cổng nhập đóng vì một lý do duy nhất: `no_approved_release_with_metric_active`.
- CIR (dòng 06): vẫn ở nhóm draft.
- Dòng số cổ phiếu (07): đã gắn alias mới, cổng đóng.

**Alias số cổ phiếu MBB**
- Core cấp alias `f1548342-9112-479b-9f7b-d72d5cedcda0`, gồm: `research_package` / MBB / legacy_key `CORP_SHARES_OUTSTANDING` / v1 / proposed.
- Điều kiện: issuer, POINT, cp, dims {AS_REPORTED, ORDINARY}.
- Gói sau cần gửi đúng `legacy_key` và `alias_id` này.
- Đã kiểm thử:
  - Số bình quân gia quyền 9.280.953.191 (YTD, hoặc có dim `share_basis`) → reject.
  - Số cuối kỳ 31/12/2025 là 8.054.999.909 → hợp lệ về cấu trúc.

**Khóa chuỗi**
- Cả 4 khóa duy nhất của `lib_observations` và `lib_observations_stage` giờ đều có `coalesce(period_start,'0001-01-01')`.
- Trên 64 quan sát hiện có, nếu bỏ period_start khỏi khóa thì số va chạm = 0.
- PREF44 audit v002 đã sửa `series_key`, có thêm period_start.

**CORP W1**
- Rà đủ 167 alias, ghi vào `lib_registry_row_reviews`. Không đổi status hay quyền của alias nào.
- 66 vị trí khớp nguồn được xử lý như sau:
  - 2 vị trí FY2025 xung đột vintage → HOLD.
  - 64 vị trí còn lại gộp thành 63 chuỗi nguồn (2 đường dẫn tồn kho PNJ ngày 30/09/2026 trùng nhau).
  - 63 chuỗi được đưa vào staging (FPT 3, PNJ 60), tất cả candidate, không có cờ ưu tiên, cổng nhập đóng.
- `source_locator` ghi tên file + sha + trang/mã số/cột. Không ghi link Drive nguồn.

## 3. Bằng chứng kiểm thử
`REGISTRY_BANK35_DB_TEST_REPORT_v001_2026-12-17.json` cho kết quả **11/11**. Gồm:
- B35-01 đến B35-08.
- CORP-W1.
- FIXTURES 122/122 khớp expected.
- Hồi quy W1: 19/19.

Rollback:
- Đã chạy trong một khối hoàn tác: down → kiểm → up → kiểm.
- Sau down: 64 quan sát (md5 không đổi), 20 cờ ưu tiên, 35 mã active, 31 quy tắc, 716 alias, 7 dòng DB17 (md5 không đổi). Selftest W1 đạt 19/19.
- Sau up: trở về đúng trạng thái hiện tại.

Kết quả từng dòng: `REGISTRY_BANK35_CORP_W1_ROW_RESULTS_v001_2026-12-17.json`, gồm DB17 (dòng gốc + bản chiếu), 31 alias MBB, alias số cổ phiếu, 167 alias CORP W1 và 63 dòng staging.

## 4. Cần Research xử lý / xác nhận
1. **Fixture RAW_HOLD_01..05**: phần inputs giống hệt PROJECTED (đều có dims). Core chạy RAW_HOLD trên đúng dòng staging gốc (dims rỗng) thì ra HOLD, khớp expected. Fixture thiếu ticker được gán MBB. Đề nghị bản fixture sau ghi rõ hai điểm này.
2. **PNJ**:
   - 2 dòng FY2025 (tiền 522,025257031 / ĐTNH 2.007,488137408) giữ HOLD, giữ cả hai vintage, chờ đối chiếu thuyết minh.
   - 3 dòng Q2/2026 bị phản chứng (doanh thu, lợi nhuận gộp, LNST) giữ HOLD.
   - Dòng "-" giữ HOLD, không chuyển thành 0.
   - Bản FY2025 alternate copy không có ngày công bố, nên `source_disclosed_on` để null. Đề nghị Research xác nhận ngày công bố.
3. **TTM**: hiện ENT_MBB chưa `source_checked`. Validator tạm nhận TTM khi gói tự khai `calendar_checked=true`, và ghi cảnh báo. Đề nghị Research cung cấp bằng chứng năm tài chính (điều lệ/BCTC) cho 4 entity để Core nâng lên source_checked và bỏ đường tự khai này.
4. **Entity Registry**: 20 entity vẫn `unverified`, chưa có quan hệ chính thức. Core không tự xác nhận. Cần bằng chứng tên pháp lý, sàn và năm tài chính cho từng entity.
5. **Dữ liệu cũ (không chuẩn hóa hồi tố)**: kiểm tra bóng 64 quan sát hiện có theo quy tắc mới cho kết quả 64/64 không đạt cấu trúc. Lý do:
   - nature null (64);
   - thiếu dims (202 lượt);
   - thiếu source_locator (44);
   - scope sai (22: CHARTER_CAPITAL consolidated, CAR_CONSOL tbc…);
   - CAR_CURRENT hold_only (1);
   - TTM (1).

   Dữ liệu cũ không bị sửa và không bị đánh giá lại. Cần Research quyết định có làm lô kiểm tra lại hay không.
6. **BANK_EPS**: đơn vị trong quy tắc là `VND`; `VND/cp` bị reject. Đề nghị xác nhận ngữ nghĩa trước khi nhận EPS thật.
7. **Còn lại của CORP W1**: 34 dòng thiếu nguồn/kỳ, 9 dòng cần duyệt định nghĩa, 6 dòng không phải số REPORTED, 45 dòng ngoài W1, 3 dòng chỉ là khoảng trống. Tất cả giữ HOLD.

## 5. Chưa làm (cần Founder quyết định)
Chưa duyệt bản Registry nào, chưa mở cổng nhập production, chưa kích hoạt mã mới, chưa tự động xuất bản.
