# Bước 18 · Lô HPG, MSN quý III/2026 và lô bổ sung EPS (27/12/2026)

Lệnh Founder 18 (27/12/2026 20:15 giờ VN). Quyết định Founder trong lệnh: «Chấp nhận, ghi nguồn HOSE» (dùng dữ liệu niêm yết của HOSE làm bằng chứng sàn cho HPG, MSN; tên pháp lý và năm tài chính vẫn lấy từ BCTC).
Trạng thái: đã thực hiện, chờ Claude Duet kiểm. Không duyệt, không áp, không đặt dòng ưu tiên, không đổi Registry, không đụng dữ liệu đã áp, không xuất bản, không Cloud 1.

## 1. Tài liệu (máy chủ tự tải, fs-fetch v4)

| Mã | doc | Tin HOSE | Ngày công bố | Trang | SHA-256 PDF | Ghi chú |
|---|---|---|---|---|---|---|
| HPG | 10 | 2509615 | 30/10/2026 | 36 | `2ad37ccd3812a3bc021b61da1ef50df8d63dc065b08e2a8e0c32cb4bc9a6675e` | có lớp chữ nhưng lỗi mã hóa, đọc ảnh trang; trang in = PDF − 1; đơn vị VND |
| MSN | 11 | 2506950 | 22/10/2026 | 75 | `9b12cf1a94d3c39aeab5dbe7238ed868a4442994fe858bd4c22729603743ef2a` | bản quét; trang in = PDF − 4; đơn vị triệu VND |

fs-fetch: thêm mã nội bộ HOSE HPG 2458, MSN 2462 (commit e7807dc, bản triển khai v4 ghim đúng commit đó). SHA máy chủ khớp bản tải độc lập.

## 2. Thực thể

| Thực thể | Tên pháp lý (BCTC) | GCN ĐKDN | Năm tài chính (BCTC) | Sàn |
|---|---|---|---|---|
| ENT_HPG (tạo mới) | Công ty Cổ phần Tập đoàn Hòa Phát, TM I.1 trang PDF 9 | Thuyết minh không ghi số và ngày; mã số doanh nghiệp 0900189284 chỉ có trên con dấu và chữ ký số (trang PDF 1, 5, 6, 36) | 01/01–31/12, TM II.1 trang PDF 11 | HOSE, theo dữ liệu HOSE (mã 2458) và quyết định Founder |
| ENT_MSN (tạo mới) | Công ty Cổ phần Tập đoàn Masan, TM 1 trang PDF 17 | 0303576603 ngày 18/11/2004, thay đổi gần nhất 17/07/2026 (trang PDF 5) | 01/01–31/12, TM 2(c) trang PDF 23 | HOSE, theo dữ liệu HOSE (mã 2462) và quyết định Founder; thư công bố gửi UBCKNN, HNX, HOSE |

Cả hai `source_checked`, bản xác minh v1 (lib_entity_verifications), bằng chứng ghi trang, thuyết minh, nguồn HOSE và mã thẻ quyết định Founder.

## 3. Lô và mã băm (bản 2)

| Lô | Dòng | Hợp lệ | HOLD | SHA-256 lô (hash v2) | SHA tệp dòng |
|---|---|---|---|---|---|
| HPG_FS_Q3_2026_HOSE_v001 | 25 | 23 | 2 | `02b6d193ee84da71f4946dd352eb629db55659d63d75a87480535faa9379b651` | `eb502837…` |
| MSN_FS_Q3_2026_HOSE_v001 | 27 | 24 | 3 | `9272dece1922417c2e9fcbbcedfa284a3fb85d52bb652e952f35b49359393b92` | `a4d067ae…` |
| EPS_SUPPLEMENT_Q3_2026_v001 | 1 | 1 | 0 | `1d660b3de28ae347370dd64e5d88c4ec1d6133cd6d005be818a5d74bf09c5b33` | `0e51c9bd…` |

Preview v006 (Registry sha `ed89c369…`, 54 chỉ tiêu): cả 3 lô đều toàn dòng mới, 0 khớp, 0 lệch, 0 ngoài Registry; sẽ áp HPG 23, MSN 24, EPS 1 nếu Founder duyệt.
HPG không có dòng EPS: B02 không trình bày mã số 70 và thuyết minh không có mục lãi trên cổ phiếu, nên 20 mã chỉ ra 25 dòng (MSN 27).

## 4. Danh sách HOLD

| Dòng | Chỉ tiêu | Lý do |
|---|---|---|
| HPG-19 | CORP_SHORT_TERM_BORROWINGS 78.615,05 tỷ | Dòng 321 «Vay và nợ thuê tài chính ngắn hạn» không dẫn chiếu thuyết minh; BCTC quý không có thuyết minh chi tiết vay (VI chỉ đến VI.17); không biết có gồm trái phiếu hay khoản không phải vay. Phạm vi không rõ, để trống debt_type |
| HPG-20 | CORP_BORROWINGS_TOTAL 105.736,76 tỷ (321 + 339) | Như trên |
| MSN-11 | CORP_EPS_BASIC quý 2.400 | TM 31 chỉ có mẫu số 9 tháng; 3.670.901 tr / 1.524.517.186 = 2.408 ≠ 2.400; không tái lập được |
| MSN-21 | CORP_SHORT_TERM_BORROWINGS 35.919,63 tỷ | Nhãn «Vay, trái phiếu phát hành và nợ thuê tài chính»; TM 20–21 trang PDF 62: gồm trái phiếu 5.778.905 + 4.096.850 tr; không xếp vào BORROWINGS_INCL_FINANCE_LEASE |
| MSN-22 | CORP_BORROWINGS_TOTAL 69.656,44 tỷ | Như trên |

HOLD cũ giữ nguyên: NVL_FS_Q3_2026_HOSE_v001-11 (EPS quý), -12 (EPS 9T, nay có bản hợp lệ ở lô bổ sung), -21, -22; FPT -11; PNJ v002 EPS quý và 9T.

## 5. Phép tái lập EPS

| Mã | Kỳ | Tử số (LNST cổ đông mẹ) | Mẫu số bình quân | Kết quả | In | Kết luận |
|---|---|---|---|---|---|---|
| MSN | 9T/2026 | 8.041.863 triệu | 1.524.517.186 (1.520.491.927 + 4.025.259 phát hành thu tiền, TM 24), TM 31 trang PDF 69 | 5.275,0 | 5.275 | Hợp lệ |
| MSN | Q3/2026 | 3.670.901 triệu | không có mẫu số quý | 2.407,9 (nếu dùng mẫu số 9T) | 2.400 | HOLD |
| NVL | 9T/2026 | 2.988.780.736.353 | 2.401.260.150, TM 29(a) trang PDF 80 | 1.244,67 | 1.245 | Hợp lệ, vào lô bổ sung |
| PNJ | 9T/2026 | 471.664.357.528 | BCTC quý không có thuyết minh EPS | mẫu số suy ra ≈ 466,5 triệu cp | 1.011 | HOLD |
| PNJ | Q3/2026 | (256.865.431.344) | không có | mẫu số suy ra ≈ 451,4 triệu cp | (569) | HOLD |
| FPT (đối chiếu, lô cũ) | 9T/2026 | — | TM 27, đã điều chỉnh cổ phiếu thưởng | — | — | Hợp lệ từ lệnh 16 |

NVL: theo xác nhận của Founder trong lệnh 18, vốn tăng là phát hành mới nên không điều chỉnh hồi tố. Để Claude Duet lưu ý: bảng cân đối NVL cho thấy vốn góp tăng 3.544,58 tỷ trong khi thặng dư vốn giảm 1.617,30 tỷ và vốn khác 1.844,09 tỷ về 0 (trang PDF 11), tức phần lớn đến từ chuyển các khoản trong vốn chủ (ví dụ chuyển đổi). Tử số và mẫu số TM 29 vẫn tái lập đúng số in.

PNJ: TM 18 trang PDF 29 ghi phát hành cổ phiếu từ vốn chủ sở hữu tỷ lệ 2:1 ngày 20/05/2026 (chuyển 1.705.728.520.000 từ thặng dư; vốn 3.413,19 → 5.118,92 tỷ). Nếu điều chỉnh hồi tố, mẫu số phải ≈ 511,9 triệu cp; nếu bình quân theo thời gian không điều chỉnh, ≈ 425 triệu cp. Mẫu số suy ra (466,5 và 451,4 triệu) không khớp cách nào, và BCTC quý không có thuyết minh EPS (chính sách 3.17 trang PDF 15 chỉ nêu phương pháp chung). Không xác định được mẫu số đã điều chỉnh cho cổ phiếu thưởng hay chưa, nên giữ HOLD, không đưa vào lô.

## 6. Phạm vi hợp nhất thay đổi trong năm

- HPG: 30/09/2026 hợp nhất 4 công ty con; Công ty CP Phát triển Bất động sản Hòa Phát là công ty liên kết 26,547% (TM I.4 trang PDF 10); dòng «Thanh lý công ty con» trong biến động vốn chủ (trang PDF 28); lợi thế thương mại 51,5 tỷ và bất động sản đầu tư về 0; lợi ích cổ đông không kiểm soát 2.039 → 773 tỷ; đầu tư vào công ty liên kết từ 0 lên 12.664 tỷ. Vốn góp tăng 7.674,99 tỷ từ lợi nhuận chưa phân phối (về bản chất là cổ tức bằng cổ phiếu); không ảnh hưởng vì HPG không trình bày EPS.
- MSN: hợp nhất kinh doanh trong kỳ (B03 mã 25: (232.918) triệu; TM 12 «Tăng từ hợp nhất kinh doanh»), thu thanh lý một phần lợi ích công ty con 854.307 triệu (mã 26); số đầu năm có phân loại lại; sau kỳ (01/10/2026) công ty con gián tiếp chuyển nhượng 4,99% MSR.

## 7. Kiểm sau khi chạy

- reg_49 (HPG), reg_50 (MSN), reg_51 (EPS) chạy qua pg_net, SHA tệp khớp commit afc355e; mỗi tệp có bản hoàn tác (chạy ngược 51 → 50 → 49).
- W1 19/19 (mốc stage ngoài lô 216 → 241 → 268 → 269), B35 11/11 (B35-07 md5 `15b351719f0682403a8bc3e0c1a9b3c2` không đổi).
- Kho chính 272 dòng, ưu tiên 131 (không đổi). Stage 339 dòng. Doc 10, 11 `staged`; doc 8 giữ `applied`.
- Ba lô chưa duyệt, chưa áp.

## 8. Tệp

- `scripts/registry/gen_hpg_msn_fs_q3_2026_hose.py`, `scripts/registry/gen_eps_supplement_q3_2026.py`, `scripts/registry/gen_reg49_51_hpg_msn_eps_stage.py`
- `docs/registry/2026-12-27_HPG_FS_Q3_2026_HOSE_ROWS_v001.json`, `..._MSN_...`, `2026-12-27_EPS_SUPPLEMENT_Q3_2026_ROWS_v001.json`
- `supabase/migrations/20261227_reg_49_hpg_fs_q3_stage(.sql/_down.sql)`, `reg_50_msn_...`, `reg_51_eps_supplement_stage...`
- `supabase/functions/fs-fetch/index.ts` (mã HOSE HPG, MSN)
