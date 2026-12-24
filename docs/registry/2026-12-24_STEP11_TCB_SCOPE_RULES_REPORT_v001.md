# Bước 11: nợ xấu, nhóm 2, CASA, bao phủ cho TCB theo quy tắc phạm vi mới

Lệnh Founder 24/12/2026, 08:56 giờ VN. Trạng thái: đã thực hiện, chờ Claude Duet kiểm.

## 1. Gói quy tắc
- Gói BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001, lấy trong Cloud 2/00_DATA_INTERFACE.
- Mã băm đều khớp manifest:
  - JSON `0ee107df…db38`, 36.089 byte.
  - Bản đọc .md `7c38a91f…9025`, 12.247 byte.
  - MANIFEST `af41bb51…37ef`.
- Bản cha là Registry v005 `6d99f13b…57aa`. Bản này khớp đúng bản v005 Founder đã duyệt trong `lib_registry_exports`.
- Gói được lưu vào bảng mới `lib_registry_scope_rules` ở trạng thái `staged`, đúng `STAGE_SCOPE_RULES_ONLY`:
  - 15 chỉ tiêu.
  - Registry không đổi, không chỉ tiêu nào được bật.
  - Nội dung .md có đường dẫn nội bộ nên không đưa vào repo; chỉ lưu mã băm của nó.

## 2. Trang trên bản HOSE (doc 6, SHA-256 fd82d64d…0199, 174 trang)

| Thuyết minh | Bản Techcombank (theo quy tắc) | Bản HOSE (trang PDF) | Trang in |
|---|---:|---:|---:|
| TM 9 và 9.1 chất lượng nợ | 45 | **47** | 43 |
| TM 10 dự phòng | 47 | **49** | 45 |
| TM 18 tiền gửi khách hàng | 56 | **58** | 54 |

Mọi số gốc trong quy tắc khớp với bản HOSE.

## 3. Lô TCB_FS_Q3_2026_HOSE_SCOPE_v001
- 9 dòng, mã băm bản 2 `d075570b459defa525bdacae08e21dce9ac777009098acf09f54f904c4b46b15`.
- Trạng thái `staged`. Chưa duyệt, chưa áp.

| Chỉ tiêu | Giá trị | Loại số |
|---|---:|---|
| BANK_LOANS_RESEARCH | 813.733,754 tỷ | REPORTED, OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK |
| BANK_GROUP2_AMT | 7.640,722 tỷ | REPORTED |
| BANK_GROUP3_AMT | 3.235,156 tỷ | REPORTED |
| BANK_GROUP4_AMT | 2.462,069 tỷ | REPORTED |
| BANK_GROUP5_AMT | 5.350,874 tỷ | REPORTED |
| BANK_NPL_RESEARCH | 1,357704% (hiển thị 1,36%) | CALCULATED_MATCHED |
| BANK_GROUP2_RESEARCH | 0,938971% (0,94%) | CALCULATED_MATCHED |
| BANK_CASA (hẹp) | 31,046139% (31,05%) | CALCULATED_MATCHED |
| BANK_COVERAGE_RESEARCH | 107,042886% (107,04%) | CALCULATED_MATCHED |

- Mỗi số tính lưu đủ tử số, mẫu số, phần loại trừ và đầu vào gốc (triệu đồng).
- Xem trước: 9 hợp lệ, 9 sẽ áp, 8 mới, 1 lệch. Dòng lệch là BANK_LOANS_RESEARCH: dòng cũ 868.473,392 tỷ gồm ký quỹ.
- Có 0 dòng ngoài Registry.
- BANK_LLR không nằm trong lô, giữ nguyên 11.832,114 tỷ REPORTED.

### Bao phủ: được đưa vào lô
Quy tắc kiểm v005 của BANK_COVERAGE_RESEARCH (rule v1) chỉ nhận `CALCULATED` với `measurement_basis = CALCULATED_MATCHED`. Quy tắc này đòi có dòng dõi đầu vào và không đòi tử số phải bằng một số dư công bố khớp sẵn. `formula_expr` chỉ để tham chiếu (`formula_exec_allowed = false`). Vì vậy dòng 11.826.204 / 11.048.099 qua bộ kiểm ở trạng thái `valid`. Tử số gồm:
- dự phòng chung 6.062.872;
- dự phòng cụ thể 5.763.332;
- không gồm 5.910 dự phòng của ký quỹ.

## 4. Đề xuất đổi ưu tiên (soạn sẵn, `reg_41`)
`reg_41` chỉ chạy sau khi Founder áp lô:
- Cập nhật tự kiểm B35-07: 214 → 223 dòng, md5 lấy theo log áp lô.
- Đề xuất đổi ưu tiên BANK_LOANS_RESEARCH TCB từ dòng 868.473,392 tỷ sang dòng 813.733,754 tỷ. Dòng cũ giữ lại.

Kết quả chạy thử trọn đường (đã hoàn tác):
- Duyệt và áp lô → kho 223 dòng, B35 10/11 (B35-07). Chạy `reg_41` → B35 11/11, W1 19/19, có một đề xuất ở trạng thái `proposed`.
- Duyệt đổi ưu tiên → số dòng ưu tiên giữ 74. Dòng cũ còn `verified`, không ưu tiên. md5 kho sẽ thành `9da86173…`, nên cần thêm một migration tự kiểm sau lần duyệt này.
- 8 chuỗi mới (nhóm 2–5, NPL, nhóm 2 %, CASA, bao phủ) chưa có dòng ưu tiên. Muốn hiện trong tab Số liệu thì cần thêm một danh sách ưu tiên như bước 8 và bước 10.

## 5. Không làm
- Không duyệt, không áp.
- Không đổi Registry, BANK_LLR hay dòng MBB nào.
- Không đọc Cloud 1.
- Không đổi FV, MOS hay bảng điểm.
- Không bật thu tin hằng ngày.
