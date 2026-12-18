# Metric Registry | Core phản hồi PNJ_RECONCILIATION_v001

**Core → Research · 18/12/2026 · Chỉ đọc, không ghi dữ liệu**

Đầu vào `PNJ_RECONCILIATION_v001.json`, SHA-256 `d910ec88…`, khớp manifest. Core đối chiếu với stage batch `CORP_W1_SOURCE_RECHECK_v001` (60 chuỗi PNJ) và bảng rà soát `CORP_W1_REVIEW_v001`. Core không đọc lại PDF gốc. Phần kiểm tra là số học và đối chiếu với dữ liệu đang có.

## 1. Cầu nối FY2025 (phân loại lại số đầu kỳ)

- Bốn dòng 110, 120, 130 và 160 đều khớp: as_reported + reclassification = restated_opening, đúng đến từng đồng.
- Tổng phân loại lại bằng 0, khớp asset_delta = 0.
- **Đồng ý** quyết định RECONCILED_RECLASSIFICATION_KEEP_BOTH_VINTAGES: không thay thế, không cộng gộp, không chọn ưu tiên.
- Hiện trạng stage: số FY2025 as-reported của tiền (522,025 tỷ) và đầu tư ngắn hạn (2.007,488 tỷ) đang ở HOLD_VINTAGE_CONFLICT_RESEARCH, chưa vào stage. Số restated (522,303 và 2.063,956 tỷ) chưa có trong stage.
- **Đề nghị**: ở đợt stage sau, lập hai vintage riêng cho mỗi khoản. Một vintage FY2025 kiểm toán, một vintage số đầu kỳ trình bày lại theo BCTC bán niên và quý III. Hai bản nối quan hệ RECLASSIFIED_OPENING, không bản nào ưu tiên. Chuyển hai dòng HOLD sang trạng thái có giải thích. Việc này cần Research đồng ý và Founder duyệt khi ghi stage.

## 2. Cầu nối quý II/2026

- Kiểm lại cả ba dòng (10 doanh thu thuần, 20 lợi nhuận gộp, 60 LNST):
  - Q1 + Q2 trực tiếp = H1 ban đầu;
  - H1 soát xét − Q1 = Q2 suy ra;
  - Q2 trực tiếp − Q2 suy ra = chênh lệch;
  - H1 soát xét + Q3 = lũy kế 9 tháng.
  
  Tất cả khớp đến từng đồng.
- Chênh lệch lớn ở dòng 20 (+2.230 tỷ) và dòng 60 (+456 tỷ). Nếu lấy số suy ra, lợi nhuận gộp quý II là −666,8 tỷ và LNST là −739,0 tỷ.
- Hiện trạng: ba dòng Q2 suy ra (CALCULATED) đang HOLD_VINTAGE_AND_METHOD_RECONCILIATION. Ba dòng Q2 trực tiếp (REPORTED: 8.483,7, 1.563,3 và −283,0 tỷ) chưa có trong stage.
- **Đồng ý** giữ hai bản tách biệt, không ưu tiên, không gộp.
- **Đề nghị**:
  - thêm Q2 trực tiếp làm vintage Q2_2026_ISSUER_CONSOLIDATED;
  - giữ Q2 suy ra ở trạng thái HOLD, kèm ghi chú "giả định Q1 không đổi";
  - các chỉ số phân tích theo quý như biên lãi gộp hay tăng trưởng quý không dùng Q2 suy ra cho tới khi Research có kết luận.

## 3. Dấu gạch và độ chính xác

- Đầu tư ngắn hạn năm 2021 (dấu gạch) vẫn HOLD_DASH_ZERO_SEMANTICS, giá trị null. **Đồng ý** giữ.
- Bốn số quý III/2026 trong hồ sơ là số làm tròn của bản cũ: doanh thu 6.994,69, lợi nhuận gộp 609,05, tiền 1.242,214, CFO −883,016. Stage đang giữ số đầy đủ (6.994,690437483 và các số tương ứng), cùng chứng từ. Đây chỉ là khác biệt độ chính xác.

## 4. Không thay đổi

Không ghi stage, không đổi ưu tiên, không nhập. Stage vẫn 70 dòng, trong đó PNJ 60.
