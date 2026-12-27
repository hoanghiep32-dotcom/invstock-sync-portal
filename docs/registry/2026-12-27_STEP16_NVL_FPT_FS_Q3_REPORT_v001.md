# Lệnh 16 · Metric Registry: lô NVL và FPT quý III/2026 (báo cáo v001, 27/12/2026)

Trạng thái: đã thực hiện, chờ Claude Duet kiểm. Hai lô ở trạng thái **staged**: chưa duyệt, chưa áp, không đặt dòng ưu tiên.
Không đụng dữ liệu MBB, TCB, PNJ; không đổi Registry (vẫn v006); không xuất bản; không đọc hay ghi Cloud 1.

## 1. Tài liệu (máy chủ tự tải từ HOSE qua fs-fetch, lưu kho fs-documents)

| Mã | doc_id | Tin HOSE | Ngày công bố | Số trang | SHA-256 PDF |
|---|---|---|---|---|---|
| NVL | 8 | 2510488 | 2026-11-02 | 94 (bản quét) | `cc2dcc034e68f707bbe519d24736aa4ba1d43780725a8a5afb16c1628d93d2e3` |
| FPT | 9 | 2508914 | 2026-10-28 | 54 (bản quét) | `e32a7edba4e40fd08af58587abaf8b95c9c7b70cd120c14e5f33b6153b1c9e14` |

SHA-256 do máy chủ tính, đã đối chiếu với bản tải độc lập (khớp). Số trang ghi qua `lib_fs_set_pages` (SHA phải khớp).
Quy đổi trang: NVL trang in = trang PDF − 6; FPT trang in = trang PDF − 1.

## 2. Xác minh thực thể (lib_entity_verify, kết quả `source_checked`)

- **ENT_NVL**: Công ty Cổ phần Tập đoàn Đầu tư Địa ốc No Va, GCN ĐKDN 0301444753 (thay đổi lần 77 ngày 28/10/2026), mã NVL, giao dịch tại HOSE từ 28/12/2016 (QĐ 500/QĐ-SGDHCM): TM 1, trang PDF 16. Năm tài chính 01/01 đến 31/12: TM 2.2, trang PDF 21.
- **ENT_FPT**: Công ty Cổ phần FPT, GCN ĐKDN 0101248141 (thay đổi lần 62 ngày 20/10/2026), mã FPT, niêm yết HOSE từ 12/2006: TM 1, trang PDF 12. Năm tài chính 01/01 đến 31/12: TM 2, trang PDF 15 (cùng đoạn có lỗi in «kỳ 6 tháng» cho kỳ 01/01–30/09/2026; tiêu đề các báo cáo ghi đúng).
- Lưu ý phạm vi FPT: từ 01/01/2026 thôi hợp nhất Công ty Cổ phần Viễn thông FPT (FTEL), chuyển sang phương pháp vốn chủ sở hữu (TM 1, trang PDF 14). Số liệu 2026 theo phạm vi như báo cáo; mỗi dòng có ghi chú này.

## 3. Lô ghi

| Lô | Dòng | Hợp lệ | HOLD | Từ chối | Ngoài Registry | SHA lô (hash v2) | SHA tệp dòng |
|---|---|---|---|---|---|---|---|
| NVL_FS_Q3_2026_HOSE_v001 | 27 | 23 | 4 | 0 | 0 | `c5206cf5bc345b78fa461d63f188b6013a14f2660e1b4b18de1377b2fb1444ed` | `f729df733b9b8002cb12d2a7cdbb480e1c0b905621d272c1d452cbe02f5502df` |
| FPT_FS_Q3_2026_HOSE_v001 | 27 | 26 | 1 | 0 | 0 | `ddbf5959f2793db7b09e1a8dae396b3d78608ac76d5f7791b266d2486e58ca0b` | `646fc1cbec38e95165c1a7b1595e668eebdb7f37b13d1b3244fa57dd45099c62` |

Preview theo Registry v006 (`lib_write_batch_preview`, registry sha `ed89c369…13b4`): cả 27 dòng mỗi lô là dòng mới (`moi` 27, `khop` 0, `lech` 0), sẽ áp nếu duyệt: NVL 23, FPT 26. Tất cả dòng nằm trong 20 mã CORP active của v006.
Tự kiểm sau khi stage: W1 19/19 (mốc stage ngoài lô đã đăng ký 162 → 189 → 216), B35 11/11 (kho chính không đổi).

Mỗi dòng ghi locator: trang PDF (và trang in), mẫu biểu, mã số chỉ tiêu, tên dòng, cột, số gốc VND và phép kiểm tổng.
Dòng tính (CALCULATED): GROSS_MARGIN (100 × mã 20 / mã 10) và BORROWINGS_TOTAL (321 + 339) có lineage đầu vào.

## 4. Dòng HOLD và lý do

| Lô | Chỉ tiêu | Kỳ | Giá trị in | Lý do |
|---|---|---|---|---|
| NVL | CORP_EPS_BASIC | Q3/2026 | 466 VND/cp | Số cổ phần thay đổi trong kỳ: vốn góp 411 tăng 20.476,1 → 24.020,7 tỷ; 412 giảm 1.617,3 tỷ; 414 1.844,1 tỷ về 0 (trang PDF 11). TM 29(a) trang PDF 80 chỉ nêu bình quân 2.401.260.150 cp (9T2026) và 2.166.428.649 cp (9T2025), không nói mẫu số đã điều chỉnh hồi tố hay chưa, không có mẫu số quý. |
| NVL | CORP_EPS_BASIC | 9T/2026 | 1.245 VND/cp | Như trên. |
| NVL | CORP_SHORT_TERM_BORROWINGS | 30/09/2026 | 29.749,6 tỷ | TM 24 trang PDF 55: gồm trái phiếu (12.503,4 tỷ), vay bên thứ ba, vay bên liên quan; không có nợ thuê tài chính; nhãn in «Vay». v006 chỉ có debt_type BORROWINGS_INCL_FINANCE_LEASE, phạm vi không khớp. |
| NVL | CORP_BORROWINGS_TOTAL | 30/09/2026 | 72.412,8 tỷ (321 + 339) | Dài hạn 339 gồm trái phiếu 9.565,1 tỷ và «hợp tác đầu tư» 5.317,3 tỷ; cùng lý do phạm vi như trên. |
| FPT | CORP_EPS_BASIC | Q3/2026 | 1.174 VND/cp | TM 27 trang PDF 46 chỉ có mẫu số lũy kế (1.877.959.945 cp, đã điều chỉnh cổ phiếu thưởng); EPS quý không tái lập được (2.723,1 tỷ / 1.174 ≈ 2,32 tỷ cp, khác ~1,88 tỷ cp lưu hành). Có cổ tức bằng cổ phiếu ngày 21/9/2026. |

EPS 9T/2026 của FPT (4.142) hợp lệ: TM 27 nêu rõ mẫu số điều chỉnh cho cổ phiếu thưởng trong kỳ, tái lập được 7.778.081.180.761 / 1.877.959.945 = 4.142, và kỳ so sánh đã điều chỉnh hồi tố.

## 5. Phạm vi nợ vay

- **NVL**: dòng 321 «Vay ngắn hạn» và 339 «Vay dài hạn» GỒM trái phiếu, vay bên thứ ba, vay bên liên quan, khoản «hợp tác đầu tư» (dài hạn), trừ chi phí phát hành trái phiếu, chi phí khoản vay và lãi trả trước; KHÔNG có nợ thuê tài chính (TM 24 trang PDF 55). → HOLD cả hai chỉ tiêu.
- **FPT**: dòng 321 «Vay và nợ thuê tài chính ngắn hạn» = vay ngắn hạn ngân hàng 13.824,3 tỷ + vay dài hạn đến hạn trả 492,0 tỷ + nợ thuê tài chính đến hạn trả 0,23 tỷ; dòng 339 = vay ngân hàng 2.279,2 tỷ + nợ thuê tài chính 0,77 tỷ; KHÔNG có trái phiếu (TM 21 trang PDF 40). → Hợp lệ với debt_type BORROWINGS_INCL_FINANCE_LEASE.

## 6. Chỉ tiêu ngành không trích (draft trong Registry v006)

Registry có các chỉ tiêu ngành sau cho ngành của mỗi mã (đề xuất từ Research, Full Research của mã dùng làm luận điểm); tất cả đang **draft** nên không trích. Danh sách lấy từ lib_metric_defs theo ngành; chưa đối chiếu từng chỉ tiêu với bản Full Research:
- NVL (real_estate): RE_BACKLOG_VALUE_EST, RE_NET_CONTRACT_HANDOVER_RATIO, RE_NEW_SALES_UNITS, RE_PROJECT_COLLECTIONS, RE_PROJECT_COST_TO_COMPLETE, RE_PROJECT_MANAGED_CASH, RE_UNITS_HANDED_OVER.
- FPT (technology): TECH_BILLABLE_UTILIZATION, TECH_CUSTOMER_RETENTION, TECH_FX_SENSITIVITY, TECH_INTL_MARKET_SHARE, TECH_INTL_REVENUE_GROWTH, TECH_NEW_CONTRACT_VALUE_GROWTH.
Phần lớn các chỉ tiêu này lấy từ báo cáo quản trị/IR, không có trong BCTC.

## 7. Thay đổi trong cơ sở dữ liệu

- reg_45 (NVL), reg_46 (FPT): số trang doc 8/9; xác minh ENT_NVL/ENT_FPT; stage 27 + 27 dòng; doc 8/9 `staged` kèm stage_batch_key; đăng ký lô (hash v2); mốc W1; nhật ký lib_registry_log. Tệp quay lại: `*_down.sql`.
- Sinh bởi `scripts/registry/gen_nvl_fs_q3_2026_hose.py`, `gen_fpt_fs_q3_2026_hose.py`, `gen_reg45_46_nvl_fpt_stage.py`.
- Không duyệt, không áp, không đổi cờ ưu tiên, không đổi Registry, không đụng MBB/TCB/PNJ.
