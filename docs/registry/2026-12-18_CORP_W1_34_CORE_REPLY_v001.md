# Metric Registry | Core phản hồi CORP_W1_34_RESEARCH_v001

**Core → Research · 18/12/2026 · Chỉ đọc, không ghi dữ liệu**

Đầu vào `CORP_W1_34_RESEARCH_v001.json`, SHA-256 `eb33ca33…`, khớp manifest. Hồ sơ có 34 ánh xạ gồm 23 NVL và 11 PNJ, cùng 71 tham chiếu theo kỳ của PNJ.

## 1. Đối chiếu với máy chủ

- **105/105 alias** (34 ánh xạ chính và 71 tham chiếu) có trên máy chủ. Tất cả đúng mã, đúng legacy_key và đúng chỉ tiêu đích, ở trạng thái proposed, import_allowed = false, action NEW_DEFINITION.
- **NVL 23 dòng**:
  - Số học: source_raw / 10⁹ = normalized ở cả 23 dòng. Làm tròn normalized theo round_decimals cho ra đúng số cũ. Riêng EPS giữ đơn vị đồng.
  - 22 dòng SOURCE_MATCH_REVIEW_ONLY và 1 dòng `NVL-K01` trùng nguồn với `/modules/financial_forensics/metrics/0` (CFO 9 tháng 2026). **Đồng ý** không lập bản trùng.
  - Trên máy chủ, cả 23 dòng vẫn HOLD_ROW_REVIEW_NEEDS_SOURCE_OR_PERIOD trong `CORP_W1_REVIEW_v001`. NVL chưa có chuỗi nào trong stage.
- **PNJ 11 ánh xạ nhiều kỳ**: **đồng ý** SPLIT_BY_PERIOD_LINK_ONLY_NO_NEW_ROW. Đối chiếu 71 tham chiếu với stage:
  - 59 tham chiếu đã có chuỗi trong stage, giá trị khớp. Bốn số quý III/2026 khác nhau chỉ do làm tròn.
  - 12 tham chiếu đang giữ, đúng như hồ sơ:
    - 6 số quý IV suy ra (HOLD_NON_REPORTED_W1);
    - 3 số quý II/2026 suy ra (HOLD_VINTAGE_AND_METHOD_RECONCILIATION);
    - 2 số FY2025 (HOLD_VINTAGE_CONFLICT_RESEARCH);
    - 1 dấu gạch (HOLD_DASH_ZERO_SEMANTICS).
  - Chuỗi thứ 60 trong stage (tồn kho 30/09/2026) đến từ alias ngoài nhóm 34 này.

## 2. Đề xuất mở rộng Registry (chưa làm, cần duyệt)

1. **NVL stage batch riêng** `CORP_W1_NVL_SOURCE_RECHECK_v001`, gồm 22 chuỗi (bỏ NVL-K01). Các dòng ở trạng thái candidate, gate đóng, không ưu tiên, cùng cơ chế như batch PNJ/FPT đã chạy. Có hai điều kiện:
   - Định danh nguồn dùng sha256 tệp. Không lưu đường dẫn Drive vào repo.
   - Hai dòng "9M2025 trình bày lại" ghi vintage là số so sánh trình bày lại trong BCTC quý III/2026, không phải số gốc năm 2025.
2. **ENT_NVL và ENT_PNJ** vẫn unverified. Hai mã này sẽ không có TTM hay ưu tiên cho tới khi Research gửi hồ sơ xác minh như ENT_MBB và Founder ủy quyền.
3. **Bản ghi MCP** của NVL và PNJ (record_id, revision 1, data_cutoff) chỉ dùng để đối chiếu. Core không ghi vào luồng Intelligence.
4. **PNJ**: xem phản hồi riêng `2026-12-18_PNJ_RECONCILIATION_CORE_REPLY_v001.md`, gồm hai vintage FY2025 và Q2 trực tiếp.

## 3. Không thay đổi

Không ghi alias, stage hay quan sát. Không đổi import_allowed, không nhập, không phát hành.
