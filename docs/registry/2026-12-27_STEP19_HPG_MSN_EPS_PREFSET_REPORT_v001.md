# Bước 19 · Đề xuất dòng ưu tiên HPG, MSN và lô bổ sung EPS (27/12/2026)

Lệnh Founder 19 (27/12/2026 20:51 giờ VN). Trạng thái: đã thực hiện, chờ Claude Duet kiểm. Không đổi giá trị, Registry, cờ ưu tiên; không xuất bản; không Cloud 1.

## 1. Kiểm kho chính (reg_52)

Founder duyệt và áp: EPS_SUPPLEMENT_Q3_2026_v001 lúc 20:49, MSN_FS_Q3_2026_HOSE_v001 lúc 20:50, HPG_FS_Q3_2026_HOSE_v001 lúc 20:50 (giờ VN). SHA khi duyệt trùng SHA đăng ký (02b6d193…, 9272dece…, 1d660b3d…).

| Lô | Dòng áp | fs_doc | Khớp stage từng trường | HOLD lọt vào kho |
|---|---|---|---|---|
| HPG_FS_Q3_2026_HOSE_v001 | 23 | 10 | có | không (HPG-19, -20 ở lại stage) |
| MSN_FS_Q3_2026_HOSE_v001 | 24 | 11 | có | không (MSN-11, -21, -22 ở lại stage) |
| EPS_SUPPLEMENT_Q3_2026_v001 | 1 (NVL EPS 9T 1.245) | 8 | có | không (NVL-11, -12 ở lại stage) |

Các trường so: giá trị, đơn vị, loại kỳ, ngày đầu và cuối kỳ, phạm vi, dims, locator, chỉ tiêu, nature.

| | Trước | Sau |
|---|---|---|
| Kho chính | 272 | 320 |
| md5 kho chính (B35-07) | 15b35171… | 7fbac007… (khớp log áp lô HPG) |
| Dòng ưu tiên | 131 (MBB 20, TCB 37, PNJ 25, NVL 23, FPT 26) | 131, chưa đổi |
| Doc 10, 11 | staged | applied (doc 8 giữ applied) |

W1 19/19, B35 11/11 sau reg_52.

## 2. Đề xuất PREFSET (chờ Founder duyệt trong Admin)

| Danh sách | Đề xuất | Bỏ qua | Thay dòng ưu tiên cũ |
|---|---|---|---|
| PREFSET:HPG_FS_Q3_2026_HOSE_v001 | 23 | 0 | không |
| PREFSET:MSN_FS_Q3_2026_HOSE_v001 | 24 | 0 | không |
| PREFSET:EPS_SUPPLEMENT_Q3_2026_v001 | 1 | 0 | không (chuỗi mới NVL CORP_EPS_BASIC 9T/2026) |

Kiểm: mỗi chuỗi (mã, chỉ tiêu, loại kỳ, ngày đầu, ngày cuối) một dòng; không chuỗi nào đã có dòng ưu tiên; không dòng nào ngoài HPG, MSN và dòng EPS NVL; không đụng MBB, TCB, PNJ, NVL, FPT đã có. Nếu Founder duyệt cả ba: ưu tiên 131 → 179.

reg_53 đã chuẩn bị, CHỈ chạy sau khi Founder duyệt cả ba danh sách: B35-07 md5 7fbac007… → a1b2128e… (mô phỏng trên kho thật, cùng cách reg_48 đã khớp). Duyệt thiếu danh sách nào thì reg_53 dừng, không đổi gì.

## 3. Dòng HOLD còn trong stage (đầu vào Registry v007)

### 3.1 Lô đã áp: dòng HOLD theo bộ kiểm

| Dòng | Chỉ tiêu, kỳ | Giá trị | Lý do bộ kiểm | Lý do nghiệp vụ | Gợi ý cho v007 |
|---|---|---|---|---|---|
| NVL-11 | EPS_BASIC Q | 466 | thiếu share_adjustment_basis | TM 29 không có mẫu số quý | quy tắc EPS quý khi chỉ có mẫu số lũy kế |
| NVL-12 | EPS_BASIC YTD | 1.245 | thiếu share_adjustment_basis | đã thay bằng dòng hợp lệ ở lô bổ sung EPS; giữ để truy vết | không cần |
| NVL-21 | SHORT_TERM_BORROWINGS | 29.749,60 tỷ | thiếu debt_type | gồm trái phiếu, vay bên thứ ba, bên liên quan; không có thuê tài chính | thêm debt_type gồm trái phiếu, không thuê tài chính |
| NVL-22 | BORROWINGS_TOTAL | 72.412,83 tỷ | thiếu debt_type | như trên, thêm «hợp tác đầu tư» 5.317,29 tỷ ở dài hạn | debt_type gồm khoản không phải vay, hoặc tách phần BCC |
| FPT-11 | EPS_BASIC Q | 1.174 | thiếu share_adjustment_basis | không có mẫu số quý | như NVL-11 |
| PNJ v002-11 | EPS_BASIC Q | (569) | thiếu share_adjustment_basis | BCTC quý không có thuyết minh EPS; mẫu số suy ra ≈ 451,4 triệu cp không khớp | quy tắc EPS khi có cổ phiếu thưởng trong kỳ (20/05/2026, 2:1) |
| PNJ v002-12 | EPS_BASIC YTD | 1.011 | thiếu share_adjustment_basis | mẫu số suy ra ≈ 466,5 triệu cp, không khớp ≈ 511,9 triệu (điều chỉnh) hay ≈ 425 triệu (không điều chỉnh) | như trên |
| HPG-19 | SHORT_TERM_BORROWINGS | 78.615,05 tỷ | thiếu debt_type | nhãn «Vay và nợ thuê tài chính», không có thuyết minh chi tiết vay trong BCTC quý | debt_type «chưa rõ cấu phần» hoặc lấy chi tiết từ BCTC bán niên/năm |
| HPG-20 | BORROWINGS_TOTAL | 105.736,76 tỷ | thiếu debt_type | như trên | như trên |
| MSN-11 | EPS_BASIC Q | 2.400 | thiếu share_adjustment_basis | không có mẫu số quý; tính thử 2.408 | như NVL-11 |
| MSN-21 | SHORT_TERM_BORROWINGS | 35.919,63 tỷ | thiếu debt_type | gồm trái phiếu (TM 20–21) và thuê tài chính | debt_type gồm trái phiếu và thuê tài chính |
| MSN-22 | BORROWINGS_TOTAL | 69.656,44 tỷ | thiếu debt_type | như trên | như trên |

Tổng hợp: EPS 6 dòng (4 thiếu mẫu số quý, 2 PNJ cổ phiếu thưởng; NVL-12 đã có bản thay); nợ vay 6 dòng (NVL, MSN gồm trái phiếu; HPG không rõ cấu phần). v006 chỉ có một debt_type BORROWINGS_INCL_FINANCE_LEASE.

### 3.2 Lô đã áp: dòng ngoài Registry (không phải HOLD bộ kiểm, không áp vì chỉ tiêu không nhập được)

| Dòng | Chỉ tiêu, kỳ | Giá trị |
|---|---|---|
| MBB-36, MBB-38 | BANK_CIR Q, YTD | 26,17 %, 26,28 % |
| MBB-39 | BANK_PROVISION_USED YTD | 7.877,18 tỷ |
| TCB-29, TCB-31 | BANK_CIR Q, YTD | 31,92 %, 30,49 % |
| TCB-32 | BANK_PROVISION_USED YTD | 1.170,82 tỷ |

### 3.3 Stage không thuộc lô đã đăng ký (lịch sử, không áp)

CORP_W1_SOURCE_RECHECK_v001 (63), CORP_W1_NVL_SOURCE_RECHECK_v001 (22, trong đó 1 dòng EPS thiếu eps_basis và share_adjustment_basis), MBB DB17 staging (7, dims cũ), PNJ_RECONCILIATION_STAGE_v001 (7), PNJ_FS_Q3_2026_HOSE_v001 (26, lô đã thay bằng v002). Không cần xử lý cho v007 ngoài việc ghi nhận.

## 4. Tệp

- `supabase/migrations/20261227_reg_52_hpg_msn_eps_prefset_docs_selftest(.sql/_down.sql)`: đã chạy (SHA c470a136…).
- `supabase/migrations/20261227_reg_53_selftest_after_hpg_msn_eps_prefset(.sql/_down.sql)`: chuẩn bị, chưa chạy.
