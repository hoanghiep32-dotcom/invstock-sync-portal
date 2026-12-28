# Lệnh Founder 20 · Nhận đề xuất Registry v007 vào Admin (28/12/2026)

Trạng thái: đã thực hiện, chờ Claude Duet kiểm. Chỉ nhận để Founder duyệt: không xuất Registry v007, không đổi quy tắc hay trạng thái mã,
không ghi observations, không áp lô, không đổi dòng ưu tiên, không đọc hay ghi Cloud 1. Chạy 08:15–08:55 giờ VN (ngoài khung 18h30–21h00).

## 1. Nhận gói từ Cloud 2/00_DATA_INTERFACE

| Tệp | Byte | SHA-256 | Khớp manifest | Khớp lệnh |
|---|---:|---|---|---|
| REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001_2026-12-28.md | 28.673 | e7b7606c…f869202 | có | có |
| REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001_2026-12-28.json | 134.992 | 51ea464c…a8553729 | có | có |
| REGISTRY_v007_PROPOSAL_DEBT_EPS_BANK_BROKER_v001_2026-12-28_MANIFEST.json | 3.630 | 489c4cb8…923fc2 | (chính nó) | có |

- Bản cha trong manifest và JSON: METRIC_REGISTRY_v006_2026-12-24.json, 1.616.961 byte, SHA ed89c369…121e13b4 = export 152 (v6, đã duyệt, bản mới nhất). Khớp.
- Cờ manifest: approved=false, activate_on_import=false, production_import_allowed=false, formula_exec_allowed=false, publication_allowed=false,
  allowed_action=STAGE_DEFINITIONS_FOR_ADMIN_REVIEW_ONLY, observations rỗng. Đúng.
- Bộ v007 tiền tố SEC_ ở Cloud 1: không nhận, không đọc.
- Cách nhận: hàm lib-intel-drive (hành động mới `registry_proposal_pull`, chỉ đọc) đọc đúng ba tệp theo tên trong 00_DATA_INTERFACE và gửi nguyên văn cho
  `invstock.lib_registry_proposal_intake`; database tự kiểm mã băm từng tệp so với manifest và so với số Founder ghi trong lệnh, bản cha, cờ, danh sách mã.
  Lệch thì HOLD và không ghi gì. Không chuyển, không đổi tên tệp nào trên Cloud 2.
- Gói JSON có hai đường dẫn tới bản lưu của Research ở Cloud 1 (mục sources SSI/VIX). Vì repo công khai, gói KHÔNG được đưa vào repo; thân gói chỉ nằm
  trong database. Màn Admin không trả thân gói hay mục sources (đã kiểm: kết quả `lib_registry_proposal_list` không chứa đường dẫn nào).

## 2. Kiểm trong vùng thử (không ghi Registry thật)

So typed_rule của gói với quy tắc đang hiệu lực trong kho (`lib_metric_rules`):

| Mã | Hành động | Khác biệt | Trạng thái trong kho |
|---|---|---|---|
| CORP_SHORT_TERM_BORROWINGS | Chỉ nối debt_type | chỉ `dimensions.required.debt_type.allowed`: giữ BORROWINGS_INCL_FINANCE_LEASE, thêm BORROWINGS_INCL_BONDS_AND_FINANCE_LEASE, BORROWINGS_INCL_BONDS_NO_FINANCE_LEASE, BORROWINGS_COMPOSITION_UNVERIFIED | active |
| CORP_BORROWINGS_TOTAL | Chỉ nối debt_type | như trên | active |
| CORP_EPS_BASIC | Chỉ hướng dẫn | không khác | active |
| BANK_CIR | Đề xuất bật | không khác (quy tắc v2) | draft |
| BANK_PROVISION_USED | Đề xuất bật | không khác (quy tắc v1) | draft |
| 25 mã BROKER_ | Mã mới, nháp | chưa có trong kho | chưa có |

- 53 mã đang bật còn lại: quy tắc không đổi (md5 mọi quy tắc ngoài hai quy tắc nợ trước/sau mô phỏng bằng nhau).
- Trường status trong JSON ("draft" cả với mã đang active) không được dùng. Ba mã CORP vẫn active.
- BROKER_: 25 mã, không trùng nhau, không trùng mã, quy tắc hay ánh xạ nào trong kho; tạo thử 25 định nghĩa nháp + 25 quy tắc staging trong giao dịch
  quay lại: được. Lưu ý khi áp: kho chưa có nhóm ngành chứng khoán (ràng buộc sector chỉ có bank, cross, market, real_estate, retail_jewelry, technology);
  BROKER_ASSETS và BROKER_EQUITY trùng tên hiển thị với BANK_ASSETS, BANK_EQUITY (khác mã). Phạm vi `issuer` (VIX) đã được bảng observations chấp nhận.

### Mô phỏng như thể v007 đã duyệt (18 dòng stage)

Chạy trong khối con có hoàn tác (reg_55; bản chạy tay: scripts/registry/sim_v007_sandbox.sql). Điền thử debt_type theo mục 2 và share_adjustment_basis
theo mẫu mục 4 của tệp .md.

| Dòng | Chỉ tiêu | Hiện nay | Sau v007 | Kỳ vọng |
|---|---|---|---|---|
| NVL-21, NVL-22 | vay ngắn hạn, tổng vay | HOLD debt_type | Qua (BORROWINGS_INCL_BONDS_NO_FINANCE_LEASE) | đúng |
| MSN-21, MSN-22 | vay ngắn hạn, tổng vay | HOLD debt_type | Qua (BORROWINGS_INCL_BONDS_AND_FINANCE_LEASE) | đúng |
| NVL-11, FPT-11, MSN-11 | EPS quý | HOLD share_adjustment_basis | Qua (mẫu REPORTED_Q_DENOMINATOR_YTD_ONLY) | đúng |
| MBB-36/38/39, TCB-29/31/32 | CIR quý/lũy kế, dự phòng đã dùng | qua bộ kiểm, ngoài Registry | Qua, vào phạm vi nhập | đúng |
| HPG-19, HPG-20 | vay ngắn hạn, tổng vay | HOLD debt_type | Vẫn HOLD | đúng |
| PNJ v002-11, v002-12 | EPS quý, lũy kế | HOLD share_adjustment_basis | Vẫn HOLD (không có mẫu PNJ) | đúng |
| NVL-12 | EPS lũy kế | HOLD | Bỏ qua (EPS 9T NVL đã vào kho qua lô EPS_SUPPLEMENT) | đúng |

18/18 đúng kỳ vọng. Điểm cần Founder biết:
- HPG-19/20: khi điền BORROWINGS_COMPOSITION_UNVERIFIED, bộ kiểm máy cho QUA. Lý do vẫn HOLD là điều kiện v006 của dòng 321 (văn bản: thiếu 321 hoặc
  chưa rõ phạm vi thuê thì không điền), mà bộ kiểm máy không đọc. Nếu áp v007 nên có chốt máy giữ HOLD cho giá trị này (cần duyệt riêng, gói đã nói
  "muốn dùng phải duyệt riêng ngoại lệ").
- Các dòng trên thuộc lô đã áp. Đưa chúng vào kho chính sau khi duyệt v007 cần lô bổ sung mới (không làm trong lệnh này).

## 3. Đưa lên Admin

Admin › Registry › tab "Đề xuất duyệt từng mã": 30 mã (2 nối debt_type, 1 hướng dẫn EPS, 2 đề xuất bật, 25 BROKER_ nháp), mỗi mã có quy tắc hiện có,
quy tắc đề xuất, khác biệt, lý do của Research, nút Duyệt / Không duyệt / Trả về chờ (chỉ Founder). Kèm bảng mô phỏng 18 dòng.
Bấm duyệt chỉ GHI NHẬN quyết định (bảng lib_registry_proposal_items + nhật ký). Không đổi quy tắc, không bật mã, không dựng v007: áp làm theo lệnh riêng.
Hiện cả 30 mã: Chờ Founder. Đề xuất ở trạng thái `received`.

## 4. BCTC quý III/2026 SSI và VIX trên HOSE (chỉ đọc)

Tải qua fs-fetch (hành động mới `probe`: tải vào bộ nhớ, tính SHA-256, đếm trang; không lưu kho, không ghi sổ tài liệu: lib_fs_documents vẫn 8 dòng),
đối chiếu thêm bằng tải trực tiếp từ container: cùng kết quả.

| Mã | Mã tin HOSE | Tệp | Ngày đăng | Trang | Byte | SHA-256 | So với bản ChatGPT đã đọc |
|---|---|---|---|---:|---:|---|---|
| SSI (hợp nhất) | 2510039 | 20261030 - SSI - Bao cao tai chinh hop nhat Quy 3 nam 2026_signed.pdf | 30/10/2026 | 76 | 8.529.624 | ee59d475…9724e7a | KHỚP từng byte |
| VIX | 2506211 | 20261019 - VIX - Baocaotaichinh Quy 3 nam 2026 (kem cong van giai trinh).pdf | 20/10/2026 | 42 | 5.278.675 | e272123d…bed28a | KHỚP từng byte |

- SSI: tệp hợp nhất gồm thư công bố thông tin (trang 1–2) và báo cáo; có 3 trường chữ ký số. HOSE còn có bản riêng (tin 2506236, 72 trang,
  SHA 91b6eab9…, không dùng).
- VIX: bản scan, trang 1–2 là công văn giải trình 721/2026/VIX-KT ngày 19/10/2026 về chênh lệch lợi nhuận sau thuế, sau đó là báo cáo (mục lục
  không ghi "hợp nhất"); có 1 trường chữ ký số. Trên HOSE kỳ Q3/2026 của VIX chỉ có đúng một tệp này: KHÔNG có bản hợp nhất trên HOSE.
- Mã HOSE: SSI 2204, VIX 3090 (api.hsx.vn securities). Chỉ nằm trong danh sách riêng của probe, không thuộc lượt fetch mặc định.
- Chưa tạo thực thể, chưa đăng ký tài liệu, chưa tạo lô.

## 5. Thay đổi kỹ thuật

- reg_54: bảng lib_registry_proposal_items; hàm lib_registry_proposal_intake, lib_registry_proposal_item_decide (chỉ Founder, chỉ ghi nhận),
  lib_registry_proposal_list (không trả thân gói), lib_registry_rule_typed, run_registry_proposal_pull; thêm 4 cột cho lib_registry_proposals;
  nhật ký nhận thêm object proposal / proposal_item. Kiểm bất biến định nghĩa và quy tắc.
- reg_55: ghi kết quả mô phỏng vào cột simulation; kiểm bất biến: định nghĩa, quy tắc, observations 320 / ưu tiên 179 / md5 a1b2128e…, không có export v7,
  B35 11/11, W1 19/19.
- Hàm: lib-intel-drive v17 (`registry_proposal_pull`), lib-registry v11 (`proposal_list`, `proposal_item_decide`), fs-fetch v5 (`probe`).
- Admin: src/registryProposalAdmin.jsx (tab mới), src/registryAdmin.jsx thêm 3 dòng.
- Quay lại: reg_55_down rồi reg_54_down.
