# PNJ · Đề xuất chỉ tiêu cho Metric Registry v006

**23/12/2026 · HOSE · BCTC hợp nhất · v002 · Chờ Founder duyệt trên Admin**

Đề nghị chọn **20 mã CORP đã có trong v005**. Bộ này theo dõi doanh thu chuyển thành lợi nhuận như thế nào, vốn nằm ở tồn kho bao nhiêu, doanh nghiệp vay bao nhiêu và tiền thực đi đâu. Chưa đề nghị bật JEWELRY hoặc RETAIL. Không cần mã mới.

| Nhóm | Nháp v005 | MÁY | NGHIÊN CỨU | SỰ KIỆN | Đề xuất active |
|---|---|---|---|---|---|
| CORP | 101 | 63 | 24 | 14 | 20 |
| JEWELRY | 10 | 2 | 6 | 2 | 0 |
| RETAIL | 2 | 1 | 1 | 0 | 0 |
| **Tổng** | 113 | 66 | 31 | 16 | 20 |

**MÁY** lấy được trực tiếp từ báo cáo hoặc bằng phép tính xác định khi đủ đầu vào. **NGHIÊN CỨU** cần ước tính, chọn giả định hoặc xác minh quyền và phạm vi. **SỰ KIỆN** gắn với kế hoạch, phát biểu, quyết định hay giao dịch cụ thể. Phân loại này phục vụ việc chọn nguồn, không thay đổi kiểu kỳ trong v005.

Ngoài 113 mã nháp, `CORP_SUB_STAKE` đang `hold`. Giữ nguyên. Toàn bộ BANK, ánh xạ, dữ liệu cũ, FV, MOS, bảng điểm và Risk Gate giữ nguyên. Gói chỉ chứa định nghĩa. Các số minh họa dưới đây dùng để kiểm cách đọc.

## 1. Hai mươi mã trình duyệt

Mọi dòng ở mục này thuộc loại **MÁY**. Mã dòng và trang theo [BCTC hợp nhất quý III/2026](https://cdn.pnj.io/images/quan-he-co-dong/2026/3b_-_20261030_-_PNJ_-_BCTC_quy_3_nam_2026__Hop_nhat_.pdf). Dùng VND gốc để đối chiếu. Dấu ngoặc là số âm. Các phép kiểm không được dùng để tự điền dòng thiếu.

### Kết quả kinh doanh · B02a-DN/HN · PDF 6

| Mã v005 và định nghĩa | Đơn vị và kỳ | Dòng nguồn | Cách lấy và kiểm | Thiếu số hoặc sai phạm vi |
|---|---|---|---|---|
| `CORP_REVENUE_NET`<br>Doanh thu sau giảm trừ trong kỳ. | tỷ VND<br>Q / YTD | 10 · Doanh thu thuần về bán hàng và cung cấp dịch vụ | 10 = 01 − 02. Đối chiếu TM19.1 theo đúng kỳ. | Thiếu 10, không dùng doanh thu trước giảm trừ. |
| `CORP_GROSS_PROFIT`<br>Doanh thu thuần trừ giá vốn, giữ cả lỗ gộp. | tỷ VND<br>Q / YTD | 20 · Lợi nhuận gộp về bán hàng và cung cấp dịch vụ | 20 = 10 − 11. TM20 chỉ kiểm giá vốn. | Thiếu 20, phép trừ chỉ dùng để kiểm. |
| `CORP_GROSS_MARGIN`<br>Tỷ lệ lãi gộp trên doanh thu thuần, tính theo %. | %<br>Q / YTD | 20 và 10 · Lợi nhuận gộp và doanh thu thuần | 100 × dòng 20 / dòng 10. Cùng kỳ, cùng bản, cùng đơn vị. Không cộng hoặc lấy trung bình các biên. | Thiếu đầu vào hoặc doanh thu ≤ 0 thì để trống. |
| `CORP_PBT`<br>Kết quả kế toán trước thuế TNDN. | tỷ VND<br>Q / YTD | 50 · Tổng (lỗ)/lợi nhuận kế toán trước thuế | 50 = 30 + 40. Giữ dấu âm khi lỗ. | Thiếu 50, không thay bằng lợi nhuận kinh doanh. |
| `CORP_NPAT_TOTAL`<br>Lãi hoặc lỗ sau thuế của cả tập đoàn, gồm lợi ích không kiểm soát. | tỷ VND<br>Q / YTD | 60 · (Lỗ)/lợi nhuận sau thuế TNDN | 60 = 61 + 62 khi đủ hai phần. | Thiếu 60, không thay bằng 61. |
| `CORP_NPAT_PARENT`<br>Phần kết quả hợp nhất phân bổ cho cổ đông công ty mẹ. | tỷ VND<br>Q / YTD | 61 · (Lỗ)/lợi nhuận sau thuế của công ty mẹ | Phân biệt báo cáo riêng và hợp nhất. Dòng 62 có thể âm. | Thiếu 61, không mặc định bằng 60. |
| `CORP_EPS_BASIC`<br>EPS cơ bản do PNJ trình bày cho từng kỳ, đồng trên cổ phiếu. | VND/cp<br>Q / YTD | 70 · (Lỗ)/lãi cơ bản trên cổ phiếu | Giữ dấu, đọc căn cứ điều chỉnh cổ phiếu thưởng, quỹ và mẫu số bình quân. Đối chiếu H1 TM26(a). | Thiếu 70 thì để trống. Thiếu căn cứ điều chỉnh thì HOLD. Không trừ EPS lũy kế hay chia cho số cổ phiếu cuối kỳ. |

### Số dư · B01a-DN/HN · PDF 4–5

| Mã v005 và định nghĩa | Đơn vị và kỳ | Dòng nguồn | Cách lấy và kiểm | Thiếu số hoặc sai phạm vi |
|---|---|---|---|---|
| `CORP_ASSETS`<br>Tổng tài sản theo giá trị ghi sổ cuối kỳ. | tỷ VND<br>POINT | 280 · Tổng cộng tài sản | 280 = 100 + 200 = 440. | Thiếu 280, không lấy số đầu năm. |
| `CORP_EQUITY_TOTAL`<br>Toàn bộ vốn chủ hợp nhất, gồm lợi ích không kiểm soát. | tỷ VND<br>POINT | 400 · Vốn chủ sở hữu | 400 + 300 = 440. Đã gồm 421. | Thiếu 400, không dùng vốn góp 411. |
| `CORP_CASH_EQUIVALENTS`<br>Tiền và tương đương tiền cuối kỳ theo BCTC. | tỷ VND<br>POINT | 110 · Tiền và các khoản tương đương tiền | 110 = 111 + 112 và khớp B03 dòng 70. Loại 120. Tiền khả dụng cần đánh giá riêng. | Thiếu 110, không lấy riêng tiền 111. |
| `CORP_INVENTORY_GROSS`<br>Giá gốc tồn kho trước dự phòng. | tỷ VND<br>POINT | 141 · Hàng tồn kho | Khớp tổng cột giá gốc toàn bộ hàng tại TM7, PDF 21. | Thiếu 141, không lấy bảng con chỉ có hàng lập dự phòng. |
| `CORP_INVENTORY_ALLOWANCE`<br>Số dư dự phòng giảm giá tồn kho, lưu độ lớn dương. | tỷ VND<br>POINT | 142 · Dự phòng giảm giá hàng tồn kho | Nếu số gốc ≤ 0 đã kiểm dấu, lấy giá trị đảo dấu của dòng 142. Đối chiếu TM7, tách dự phòng phải trả TM17. | Thiếu 142 thì để trống. Dấu bất thường thì HOLD. |
| `CORP_INVENTORY_NET`<br>Giá trị còn lại của tồn kho sau dự phòng. | tỷ VND<br>POINT | 140 · Hàng tồn kho | 140 = 141 + 142 gốc = gộp − dự phòng dương. Chỉ đọc 140 một lần. | Thiếu 140, giữ phép kiểm riêng. Không coi tồn kho gộp bằng tồn kho thuần. |
| `CORP_SHORT_TERM_BORROWINGS`<br>Giá trị ghi sổ phần ngắn hạn gồm nợ thuê tài chính nếu có. | tỷ VND<br>POINT | 321 · Vay và nợ thuê tài chính ngắn hạn | Đối chiếu tổng cuối kỳ TM16, PDF 27. Bao gồm khoản vay ngoài ngân hàng. | Thiếu 321 hoặc chưa rõ phạm vi thuê thì không điền. |
| `CORP_BORROWINGS_TOTAL`<br>Tổng vay và nợ thuê tài chính ghi sổ, mọi kỳ hạn. | tỷ VND<br>POINT | 321 và 339 · Vay và nợ thuê tài chính ngắn hạn + dài hạn | 321 + 339. Hai phần cùng ngày. Nếu 339 vắng, đối chiếu 330 với tất cả dòng thành phần trực tiếp được in. Chỉ ghi 339 = 0 khi khớp tuyệt đối và lưu đủ bằng chứng. Không cộng cam kết thuê hoạt động TM24 hoặc cộng lại TM16. | Nếu 330 không khớp hoặc thiếu bằng chứng, không suy 339 từ chênh lệch. Giữ 321 nếu đã xác minh. Để trống tổng khi chưa xác minh được 321 hoặc 339. |

### Lưu chuyển tiền tệ · B03a-DN/HN · PDF 7

| Mã v005 và định nghĩa | Đơn vị và kỳ | Dòng nguồn | Cách lấy và kiểm | Thiếu số hoặc sai phạm vi |
|---|---|---|---|---|
| `CORP_CFO`<br>Tiền thuần kinh doanh sau biến động vốn lưu động, giữ dấu. | tỷ VND<br>YTD | 20 · Lưu chuyển tiền thuần từ hoạt động kinh doanh | Đọc cột lũy kế. Dòng 08 là số trước biến động vốn lưu động. | Thiếu 20, không thay bằng LNST. |
| `CORP_CFI`<br>Tổng thu trừ chi đầu tư, giữ dấu. | tỷ VND<br>YTD | 30 · Lưu chuyển tiền thuần từ hoạt động đầu tư | Bao gồm tiền gửi và các khoản đầu tư theo trình bày của PNJ. | Thiếu 30, không thay bằng chi mua TSCĐ. |
| `CORP_CFF`<br>Tiền thuần tài trợ, gồm vay, trả nợ và phân phối tiền, giữ dấu. | tỷ VND<br>YTD | 40 · Lưu chuyển tiền thuần từ hoạt động tài chính | 20 + 30 + 40 = 50. Dòng 61 là ảnh hưởng tỷ giá, nằm ngoài tổng. | Thiếu 40, không dùng thay đổi dư nợ. |
| `CORP_CAPEX_CASH`<br>Tiền thực chi đầu tư tài sản cố định theo phạm vi dòng 21, lưu độ lớn dương. | tỷ VND<br>YTD | 21 · Tiền chi để mua sắm, xây dựng TSCĐ | Lấy giá trị đảo dấu của dòng 21 sau khi xác minh dấu chi. Không bù thanh lý, không dùng tăng nguyên giá. Xác minh nhóm tài sản riêng từng bản. | Thiếu 21 thì để trống. HOLD nếu chưa tách được tài sản khác hoặc chưa xác minh asset_class. |
| `CORP_DIVIDENDS_PAID_CASH`<br>Cổ tức tiền mặt thực trả trên phạm vi hợp nhất, lưu độ lớn dương. | tỷ VND<br>YTD | 36 · Cổ tức, lợi nhuận đã trả cho chủ sở hữu | Lấy giá trị đảo dấu của dòng 36 sau kiểm dấu và đối chiếu chi trả bằng tiền TM12, PDF 24. Kiểm phần cổ đông không kiểm soát. | Thiếu 36 thì để trống. HOLD nếu trộn phân phối khác chưa tách. Không lấy cổ tức phải trả. |

**Hai công thức.** `CORP_GROSS_MARGIN` = 100 × `CORP_GROSS_PROFIT` / `CORP_REVENUE_NET`. `CORP_BORROWINGS_TOTAL` = B01a-DN/HN dòng 321 + dòng 339. Đầu vào 321 cùng phạm vi với `CORP_SHORT_TERM_BORROWINGS`. Chỉ lấy một lần. Hai công thức không tự chạy khi nhập đề xuất.

## 2. Kim cương và bán lẻ

Báo cáo bán niên dùng TM21(a) cho dự phòng thu đổi. Quý III chuyển sang TM17, còn TM21 là chi phí tài chính. Cần nhận diện cả tên thuyết minh, hàng, cột và thời gian. Những con số về chính sách thu đổi có thể bao gồm nhiều nhóm hàng. Chỉ gắn riêng kim cương khi có bằng chứng tách nhóm.

Trong chín mã mua lại, hai mã có số đọc trực tiếp, năm mã cần nghiên cứu và hai mã là sự kiện. Hai mã đọc trực tiếp vẫn giữ nháp vì một mã dùng khoảng ngày đặc biệt, mã còn lại cần kiểm tính nhất quán giữa các kỳ.

| Mã giữ nháp | Loại | Căn cứ và giới hạn |
|---|---|---|
| `JEWELRY_BUYBACK_COHORT_LOSS` | NGHIÊN CỨU | H1 TM21(a), PDF 40. Chỉ tiêu gộp cách hiểu tổn thất ghi nhận và ước tính cho nhóm hàng mua lại. Phải xác định nhóm, kỳ và phần đã sử dụng dự phòng. |
| `JEWELRY_BUYBACK_CUM_LOSS_EST` | NGHIÊN CỨU | Q3 TM17, PDF 28. Tổn thất lũy kế theo giả định của PNJ. Cần đối chiếu các kỳ sử dụng và trích bổ sung, tránh cộng lại số dư cuối kỳ. |
| `JEWELRY_BUYBACK_EXECUTED_VALUE` | MÁY | H1 TM21(a), PDF 40 ghi riêng giá trị đã mua lại từ 01/07 đến 03/09/2026. Đọc được số thực hiện nhưng khoảng này nằm ngoài kỳ H1 và không trọn Q3. Giữ nháp, không gán Q/YTD hoặc coi là tiền đã chi. |
| `JEWELRY_BUYBACK_FUTURE_BASE` | NGHIÊN CỨU | Q3 TM17. Cơ sở ước tính theo nhóm năm bán và hành vi khách hàng, chưa xác lập quyền đòi tiền hiện tại. |
| `JEWELRY_BUYBACK_LIVE_OBLIGATION` | NGHIÊN CỨU | Phải xác minh từng nhóm hợp đồng, quyền còn hiệu lực và phần đã xử lý. Số dự phòng không xác định được nghĩa vụ này. |
| `JEWELRY_BUYBACK_LOSS_PROVISION_EST` | NGHIÊN CỨU | Q3 TM17. Mức tổn thất ước tính phụ thuộc tỷ lệ bán lại và giá trị thu hồi. Phải tách phần trích, sử dụng và còn lại trước khi so sánh. |
| `JEWELRY_BUYBACK_PROVISION_PLAN` | SỰ KIỆN | Q3 TM27, PDF 34. Kế hoạch được ĐHĐCĐ thông qua ngày 21/10/2026 sau ngày khóa sổ. Không ghi về 30/09 hoặc lấy chênh lệch làm chi phí. |
| `JEWELRY_BUYBACK_PROVISION_REMAINING` | MÁY | Q3 TM17. Đọc đúng ô Cuối kỳ của dòng dự phòng tổn thất phát sinh từ chính sách thu đổi. Giữ nháp để kiểm phạm vi giữa các kỳ. Tổng 322 còn bao gồm bảo hành. |
| `JEWELRY_BUYBACK_REVIEW_BASE_EST` | SỰ KIỆN | Phát biểu của lãnh đạo về phạm vi rà soát tại một thời điểm. Ghi riêng ngày, nguồn và tính ước tính của phát biểu, không đưa vào số dư. |
| `JEWELRY_DIAMOND_LIQUIDATION_PRICE` | NGHIÊN CỨU | Cần đối chiếu 4C, trọng lượng, thị trường, thời điểm và khả năng bán thực tế. |
| `RETAIL_REVENUE_SHARE` | NGHIÊN CỨU | Q3 TM19.1, PDF 30 tách theo sản phẩm, chưa tách đúng kênh bán lẻ. Cần xác minh mẫu số và loại trừ nội bộ. |
| `RETAIL_STORE_COUNT` | MÁY | Q3 phần I, Cơ cấu tổ chức, PDF 8 nêu số cửa hàng cuối kỳ. Giữ nháp đến khi kiểm tính nhất quán về phạm vi cửa hàng. |

## 3. Điều kiện nhận số

**Phạm vi** · Chỉ PNJ trên HOSE, ENT_PNJ, hợp nhất. Khớp mẫu, tên dòng, mã, cột và ngày. B01, B02, B03 dưới đây lần lượt là B01a-DN/HN, B02a-DN/HN, B03a-DN/HN theo bản quý III/2026. Thuyết minh (TM) thuộc B09a-DN/HN. Số trang tính từ trang đầu PDF. Đổi mẫu hoặc nhãn thì kiểm lại trước khi dùng.

**Kỳ** · Q ghi ngày đầu và cuối quý. YTD ghi ngày đầu năm tài chính và cuối kỳ. POINT có period_start = null và period_end là ngày số dư. Xác minh lịch từ báo cáo vì thông tin lịch ENT_PNJ trong v005 còn unverified. Cùng ngày kết thúc vẫn tách Q và YTD.

**Nguồn** · Lưu URL công bố và PDF, SHA-256, ngày công bố, ngày truy cập, trang, dòng, cột, số và đơn vị gốc, phạm vi, bản báo cáo, phép đổi và trạng thái kiểm. Bản quét cần đối chiếu ảnh, nhất là dòng có dấu ngoặc, dấu mộc hoặc trang xoay.

**Đơn vị và dấu** · Tính trên số gốc trước khi làm tròn. Chia VND cho 1.000.000.000 để ra tỷ VND. EPS giữ VND/cp. Biên gộp dùng thang 100. Chỉ đổi dấu 142, 21 và 36 ở đúng mẫu khi xác minh cách trình bày số âm. Luôn giữ số gốc.

**Thiếu và lệch** · Vắng số, không đọc được hoặc gạch ngang chưa xác minh thì lưu null, trạng thái missing và lý do. Chỉ nhận 0 khi có chứng cứ. Nếu mâu thuẫn, sai dấu hoặc thiếu điều kiện bắt buộc thì HOLD và giữ bằng chứng. Không bù từ kỳ trước, số riêng lẻ hoặc số ước tính.

**Bản báo cáo** · Tách số công bố trực tiếp REPORTED với số tính CALCULATED. Giữ riêng bản ban đầu, soát xét và trình bày lại. Tối đa một số ưu tiên cho cùng định danh kỳ, có thể chưa chọn. Không thay đổi ưu tiên đang có.

**Khi đổi mẫu** · Đối chiếu theo tên và nội dung. Bản bán niên soát xét ghi Vay ngắn hạn tại 321 và chi mua tài sản cố định cùng tài sản dài hạn khác tại 21. Không áp thẳng phạm vi quý III cho hai dòng này.

**Dòng tiền** · B03 quý III chỉ trình bày lũy kế. Năm mã B03 đề xuất YTD. Nếu cần kiểm riêng quý, lấy YTD hiện tại trừ YTD liền trước cùng năm khi cùng cơ sở, phạm vi và nhóm tài sản. Kết quả chỉ để đối chiếu, không nhập vào quy tắc REPORTED. Không trừ hai EPS hoặc hai tỷ lệ.

**Công thức** · Hai phép tính đề xuất yêu cầu lưu định danh đầu vào, phiên bản, kỳ, đơn vị, biểu thức và kết quả kiểm. Tổng vay dùng 321 và 339, cho phép xác minh 339 vắng bằng phép đối chiếu 330 dưới đây, không cấp mã dài hạn mới. Mã tổng vay vẫn giữ kind observation của v005, nguồn tính phải được website kiểm và duyệt quy tắc CALCULATED trước khi nhận. Không bật thực thi công thức trong Registry.

## 4. Phép thử trước khi bật

**Tồn kho** · Q3 PDF 4 và 21. 18.855.159.314.530 − 2.228.971.413.641 = 16.626.187.900.889 VND. Đối chiếu đúng 140, loại trường hợp trừ hai lần.

**Phân bổ lỗ** · Q3 PDF 6. (256.865.431.344) + (995.512.105) = (257.860.943.449) VND. Lỗ của cổ đông mẹ khác lỗ hợp nhất.

**Biên gộp** · Q3 PDF 6. 609.050.226.786 / 6.994.690.437.483 × 100 ≈ 8,71%. Nếu doanh thu bằng 0, kết quả phải là null.

**Dòng tiền** · Q3 PDF 7. (883.015.862.398) + 1.828.013.803.822 − 225.345.843.229 = 719.652.098.195 VND lũy kế. Không ghi số này cho riêng quý III.

**Dự phòng** · Q3 PDF 28. 821.394.723.778 VND của chính sách thu đổi cộng 26.643.835.923 VND bảo hành mới bằng 848.038.559.701 VND dòng 322. Tách cả ba khỏi dự phòng hàng tồn kho.

**Vay · CORP_BORROWINGS_TOTAL** · Tại 30/09/2026, tổng vay và nợ thuê tài chính hợp nhất của PNJ theo quy tắc đề xuất là **4.320.567.064.944 VND**. Dòng 321 khớp TM16, PDF 27. Không lấy tổng nợ phải trả 300.

| B01a-DN/HN · PDF 5 · Số cuối kỳ | Giá trị (VND) | Căn cứ |
|---|---:|---|
| 330 · Nợ dài hạn | 12.034.520.333 | Số công bố |
| 338 · Phải trả dài hạn khác | 1.745.384.000 | Số công bố |
| 343 · Dự phòng phải trả dài hạn | 10.289.136.333 | Số công bố |
| Tổng các dòng thành phần đã in | 12.034.520.333 | 338 + 343 |
| Chênh lệch | 0 | 330 − (338 + 343) |
| 339 · Vay và nợ thuê tài chính dài hạn | 0 | Vắng trên báo cáo, suy ra sau đối chiếu |
| 321 · Vay và nợ thuê tài chính ngắn hạn | 4.320.567.064.944 | Số công bố |
| **Tổng vay và nợ thuê tài chính** | **4.320.567.064.944** | **321 + 339** |

Khi 339 có số, dùng số đã xác minh. Khi 339 không được in, có thể dùng bằng chứng riêng xác nhận giá trị hoặc áp dụng phép đối chiếu dưới đây. Ô mờ, ô trống hay dấu gạch trên dòng 339 đã in không được coi là dòng vắng.

Dùng cùng báo cáo hợp nhất, ngày, cột, đơn vị và phiên bản. Đọc đủ các dòng cấp trực tiếp thuộc 330, mỗi dòng một lần, giữ nguyên dấu. Không cộng lại tổng phụ hoặc các dòng chi tiết bên dưới. So sánh ở đơn vị gốc trước khi làm tròn, sai số cho phép bằng 0.

Lưu trang, cột, kỳ, đơn vị, hash nguồn, số gốc 330, mã, tên và số gốc từng thành phần, tổng, chênh lệch và tình trạng vắng dòng 339. Giữ giá trị gốc của 339 là null. Số 0 suy ra mang nhãn CALCULATED, chỉ dùng làm đầu vào của tổng vay.

Nếu chênh dù chỉ 1 đồng, không suy ra 0 và không gán phần chênh cho 339. Nếu thiếu dòng, không đọc rõ hoặc khác phạm vi thì không áp dụng phép đối chiếu. Khi chưa có bằng chứng riêng cho 339, giữ tổng vay là null kèm lý do.

**Kỳ và phiên bản** · H1 soát xét PDF 10 và Q3 PDF 6. Doanh thu 9 tháng trừ bán niên soát xét khớp quý III. Giữ riêng số quý II công bố ban đầu và số hàm ý sau soát xét.

## 5. Website tiếp nhận đề xuất

JSON là phần đề xuất bổ sung trên v005. `metrics` chứa đúng 20 định nghĩa. `classification` chứa 113 mã nháp cùng một mã hold để kiểm phạm vi. Chỉ đọc `proposed_active_ids` như danh sách xin duyệt. Không dùng tệp này thay bản xuất Registry từ cơ sở dữ liệu.

**14 mã** tham chiếu quy tắc staging v1 của v005. Đề xuất giới hạn kỳ và phạm vi chỉ cho PNJ. **6 mã** cần website thiết lập quy tắc mới trước khi kích hoạt gồm `CORP_GROSS_MARGIN`, `CORP_INVENTORY_GROSS`, `CORP_INVENTORY_ALLOWANCE`, `CORP_SHORT_TERM_BORROWINGS`, `CORP_BORROWINGS_TOTAL`, `CORP_DIVIDENDS_PAID_CASH`. Các trường chiều dữ liệu cho sáu mã là đề xuất. Không tự cấp ID hoặc chấp nhận ánh xạ cũ.

Website kiểm cấu trúc, mã, bản cha, dấu, phạm vi, kỳ và phép tính trong vùng thử. Nếu định dạng chưa được hỗ trợ hoặc bản cha lệch, giữ gói ở HELD. Nhận lại cùng phiên bản và hash thì không tạo bản trùng. Cùng phiên bản khác hash phải dừng đối chiếu. Nếu bỏ đề xuất thì loại riêng bản chờ, giữ nguyên v005.

Cờ sẵn sàng trong manifest chỉ cho phép nhận đề xuất. Founder quyết định bật từng chỉ tiêu trên Admin sau khi website nhập và kiểm. Việc nhận gói không cho phép ghi số liệu, chạy công thức, duyệt ánh xạ hoặc xuất bản.

## 6. Nguồn và phiên bản

Đọc ngày 23/12/2026. Ngày công bố đối chiếu tại [trang báo cáo tài chính của PNJ](https://www.pnj.com.vn/quan-he-co-dong/bao-cao-tai-chinh/). SHA-256 PDF dưới đây nhận diện các bản lưu đã đọc. Website cần tính hash trên file thực tải.

**[Quý III/2026 hợp nhất](https://cdn.pnj.io/images/quan-he-co-dong/2026/3b_-_20261030_-_PNJ_-_BCTC_quy_3_nam_2026__Hop_nhat_.pdf)** · Công bố 30/10/2026. Trang PDF 4, 5, 6, 7, 8, 21, 24, 27, 28, 29, 30, 31, 34. Đơn vị VND, EPS theo VND/cp.  
`a7e4de5b56f4ddf8bcc60f2e476877d5f1918d84aadd5b4f1563481b8c82143f`

**[Bán niên 2026 hợp nhất đã soát xét](https://cdn.pnj.io/images/quan-he-co-dong/2026/79c_-_20260903_-_PNJ_-_BCTC_soat_xet_ban_nien_2026__Hop_nhat_.pdf)** · Công bố 03/09/2026. Trang PDF 9, 10, 11, 40, 45, 53. Đơn vị VND, EPS theo VND/cp.  
`18a7d7ed47f75fa3a97426e6471bbc473e2d4e30a1fff2aa3bd522a796e0d601`

[Biểu mẫu hợp nhất theo Thông tư 43/2026/TT-BTC](https://cdn.thuvienphapluat.vn/phap-luat/2022-2/DTTM/THONG-TU-43-2026-TT-BTC.pdf#page=83) · Đối chiếu mã vay dài hạn 339. Trang 5 bản quý III của PNJ không in riêng dòng này.

**Bản cha** · `04_SYNC_REPORTS/METRIC_REGISTRY_v005_2026-12-22.json` · 1.596.177 byte. SHA-256 khớp manifest phát hành.  
`6d99f13be7360af1741d23e5741b08d6f02937667a3dbb5b70a0c5a1df6c57aa`

Bản xuất mang trạng thái `for_acceptance`. Dùng v005 theo chỉ định của Founder ngày 23/12. Không suy trạng thái duyệt trực tiếp trên Admin từ trường trong file xuất.

## Phụ lục · Các mã CORP còn lại

Có 81 mã giữ nháp và một mã giữ hold. Mã phân loại MÁY ở đây chỉ là khả năng lấy số khi có nguồn phù hợp. Chưa đề xuất bật trong đợt PNJ.

### MÁY

| Mã v005 | Nội dung | Lý do phân loại |
|---|---|---|
| `CORP_BOND_CARRYING_AMOUNT` | Giá trị ghi sổ trái phiếu tại ngày báo cáo | Chỉ đọc khi thuyết minh tách đúng công cụ, đồng tiền và cơ sở đo. |
| `CORP_BORROWING_COST_CASH_PAID` | Chi phí đi vay đã trả theo nguồn | Dòng tiền hoặc điều chỉnh riêng trên B03 khi có đúng dòng. |
| `CORP_CFO_INVENTORY_CHANGE` | Khoản điều chỉnh biến động hàng tồn kho trong BCLCTT gián tiếp | Dòng tiền hoặc điều chỉnh riêng trên B03 khi có đúng dòng. |
| `CORP_CFO_INVESTMENT_GAIN_ADJUSTMENT` | Khoản điều chỉnh lãi đầu tư trong BCLCTT gián tiếp | Dòng tiền hoặc điều chỉnh riêng trên B03 khi có đúng dòng. |
| `CORP_CFO_NPAT_TOTAL_RATIO` | CFO/LNST tổng hợp nhất cùng kỳ/phạm vi | Công thức v005 trên số cùng phạm vi, đủ đầu vào và điều kiện mẫu số. |
| `CORP_CFO_PAYABLES_CHANGE` | Khoản điều chỉnh biến động phải trả trong BCLCTT gián tiếp | Dòng tiền hoặc điều chỉnh riêng trên B03 khi có đúng dòng. |
| `CORP_CFO_PRE_WORKING_CAPITAL` | Lợi nhuận hoạt động trước thay đổi vốn lưu động theo BCLCTT | Dòng tiền hoặc điều chỉnh riêng trên B03 khi có đúng dòng. |
| `CORP_CFO_PREPAYMENTS_CHANGE` | Khoản điều chỉnh chi phí chờ phân bổ trong BCLCTT | Dòng tiền hoặc điều chỉnh riêng trên B03 khi có đúng dòng. |
| `CORP_CFO_RECEIVABLES_CHANGE` | Khoản điều chỉnh biến động phải thu trong BCLCTT gián tiếp | Dòng tiền hoặc điều chỉnh riêng trên B03 khi có đúng dòng. |
| `CORP_CURRENT_ASSETS` | Tổng tài sản ngắn hạn theo BCTC | Số dư riêng trên B01 hoặc thuyết minh, cần khớp phạm vi. |
| `CORP_CURRENT_LIABILITIES` | Tổng nợ phải trả ngắn hạn | Số dư riêng trên B01 hoặc thuyết minh, cần khớp phạm vi. |
| `CORP_CURRENT_RATIO` | Tài sản ngắn hạn chia tổng nợ ngắn hạn | Công thức v005 trên số cùng phạm vi, đủ đầu vào và điều kiện mẫu số. |
| `CORP_CURRENT_RECEIVABLES_ALLOWANCE` | Dự phòng giảm giá tổng phải thu ngắn hạn | Số dư riêng trên B01 hoặc thuyết minh, cần khớp phạm vi. |
| `CORP_DEBT_CARRYING_AMOUNT` | Giá trị ghi sổ theo công cụ, ngày, đồng tiền | Chỉ đọc khi thuyết minh tách đúng công cụ, đồng tiền và cơ sở đo. |
| `CORP_DEBT_INCL_LEASE_EQUITY_RATIO` | Nợ vay gồm thuê / VCSH tổng hợp nhất | Công thức v005 trên số cùng phạm vi, đủ đầu vào và điều kiện mẫu số. |
| `CORP_DEBT_INTEREST_BALANCE` | Dư lãi theo công cụ và ngày | Chỉ đọc khi thuyết minh tách đúng công cụ, đồng tiền và cơ sở đo. |
| `CORP_DEBT_PRINCIPAL_BALANCE` | Dư gốc nghĩa vụ theo công cụ, đồng tiền và ngày | Chỉ đọc khi thuyết minh tách đúng công cụ, đồng tiền và cơ sở đo. |
| `CORP_EPS_BONUS_FUND_DEDUCTION` | Khoản quỹ thưởng phúc lợi trừ khi tính EPS theo BCTC | Bảng tính EPS phải tách riêng khoản quỹ cần lấy. Không gộp các quỹ khác. |
| `CORP_EPS_BONUS_FUND_NPAT_PARENT_SHARE` | Khoản quỹ trừ EPS/LNST mẹ cùng kỳ | Công thức v005 trên số cùng phạm vi, đủ đầu vào và điều kiện mẫu số. |
| `CORP_EQUITY_METHOD_PROFIT` | Phần lãi từ liên doanh liên kết theo phương pháp vốn chủ | Chỉ lấy dòng kết quả theo phương pháp vốn chủ khi được trình bày. |
| `CORP_EQUITY_METHOD_PROFIT_DELTA_PBT_DELTA_SHARE` | Chênh lệch lợi nhuận liên kết / chênh lệch LNTT ×100 | Công thức v005 trên số cùng phạm vi, đủ đầu vào và điều kiện mẫu số. |
| `CORP_EQUITY_METHOD_PROFIT_PBT_SHARE` | Lợi nhuận liên kết / LNTT ×100, cùng kỳ và scope, kiểm mẫu số | Công thức v005 trên số cùng phạm vi, đủ đầu vào và điều kiện mẫu số. |
| `CORP_INTEREST_BEARING_DEBT_INCL_LEASE` | Dư nợ vay và nghĩa vụ thuê theo cùng phạm vi, ngày và basis | Có thể đo theo từng kỳ hạn. Tránh trùng tổng vay và vay ngắn hạn đã chọn. |
| `CORP_INTEREST_DIVIDENDS_RECEIVED` | Lãi và cổ tức thực nhận theo BCLCTT | Dòng tiền hoặc điều chỉnh riêng trên B03 khi có đúng dòng. |
| `CORP_INVENTORY_PLEDGED` | Giá trị tồn kho được dùng bảo đảm theo nguồn | TM7 công bố riêng hàng dùng để bảo đảm. Không suy giá trị có thể bán. |
| `CORP_INVESTMENT_DISPOSAL_RECOVERY_CASH` | Dòng tiền thu từ thoái vốn/thu hồi đầu tư | Dòng tiền hoặc điều chỉnh riêng trên B03 khi có đúng dòng. |
| `CORP_NCI_EQUITY` | Lợi ích cổ đông không kiểm soát thuộc vốn chủ hợp nhất | Số dư riêng trên B01 hoặc thuyết minh, cần khớp phạm vi. |
| `CORP_NET_BORROWING_CASH_FLOW` | Tiền vay nhận trừ tiền trả gốc vay cùng kỳ | Lấy tiền vay nhận trừ gốc đã trả trên B03, giữ cùng phạm vi thuê. |
| `CORP_OPERATING_LEASE_COMMITMENT` | Cam kết thanh toán thuê hoạt động theo cửa sổ kỳ hạn xác định | TM24(a) tách cam kết theo thời hạn. Không cộng vào nợ thuê tài chính. |
| `CORP_PBT_COMPARABLE_GROWTH` | Tăng trưởng LNTT cùng phạm vi và kỳ so sánh | Chỉ tính nếu cùng cơ sở so sánh đã xác minh, cùng kỳ và mẫu số dương. |
| `CORP_PBT_EX_EQUITY_METHOD_PROFIT` | LNTT trừ lợi nhuận liên doanh liên kết, cùng scope | Công thức v005 trên số cùng phạm vi, đủ đầu vào và điều kiện mẫu số. |
| `CORP_PBT_EX_EQUITY_METHOD_PROFIT_GROWTH` | Tăng trưởng LNTT loại lãi liên kết trên kỳ so sánh cùng phạm vi | Chỉ tính nếu cùng cơ sở so sánh đã xác minh, cùng kỳ và mẫu số dương. |
| `CORP_RELATED_PARTY_LOAN_BALANCE` | Dư nợ vay từ bên liên quan | Cần bảng giao dịch hoặc số dư với bên liên quan đã định danh, đúng chiều. |
| `CORP_RELATED_PARTY_PAYABLES` | Số dư phải trả bên liên quan | Cần bảng giao dịch hoặc số dư với bên liên quan đã định danh, đúng chiều. |
| `CORP_RELATED_PARTY_PURCHASES` | Giá trị mua hàng từ bên liên quan trong kỳ | Cần bảng giao dịch hoặc số dư với bên liên quan đã định danh, đúng chiều. |
| `CORP_RELATED_PARTY_RECEIVABLES` | Số dư phải thu bên liên quan | Cần bảng giao dịch hoặc số dư với bên liên quan đã định danh, đúng chiều. |
| `CORP_RELATED_PARTY_SALES` | Giá trị bán hàng cho bên liên quan trong kỳ | Cần bảng giao dịch hoặc số dư với bên liên quan đã định danh, đúng chiều. |
| `CORP_RESTRICTED_CASH` | Số dư tiền bị hạn chế theo điều kiện nguồn | Chỉ lấy số tách biệt kèm điều kiện hạn chế hoặc kỳ hạn tiền gửi. |
| `CORP_REVENUE_COMPARABLE_GROWTH` | Tăng trưởng doanh thu cùng phạm vi, kỳ tương ứng, basis tái trình bày | Chỉ tính nếu cùng cơ sở so sánh đã xác minh, cùng kỳ và mẫu số dương. |
| `CORP_SHARES_OUTSTANDING` | Số cổ phiếu phổ thông đang lưu hành | Đọc số đang lưu hành cuối kỳ nếu thuyết minh tách rõ. H1 TM23(a). |
| `CORP_SHORT_TERM_INVESTMENTS` | Đầu tư tài chính ngắn hạn theo BCTC | Số dư riêng trên B01 hoặc thuyết minh, cần khớp phạm vi. |
| `CORP_TERM_DEPOSITS` | Số dư tiền gửi có kỳ hạn theo BCTC | Chỉ lấy số tách biệt kèm điều kiện hạn chế hoặc kỳ hạn tiền gửi. |
| `CORP_TRADE_RECEIVABLES_GROSS` | Số dư phải thu khách hàng trước dự phòng, không phải tổng phải thu | Số dư riêng trên B01 hoặc thuyết minh, cần khớp phạm vi. |

### NGHIÊN CỨU

| Mã v005 | Nội dung | Lý do phân loại |
|---|---|---|
| `CORP_AVAILABLE_CASH` | Tiền thực sự có quyền sử dụng tại phạm vi pháp nhân xác định | Phải xác minh quyền dùng tiền và các nghĩa vụ cùng cửa sổ. |
| `CORP_CAPITALIZED_INTEREST_INVENTORY_PROXY` | Lãi vốn hóa ước tính/tồn kho | Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định. |
| `CORP_CASH_ISSUE_PRE_BONUS_DILUTION_PROXY` | Tỷ lệ tăng cổ phần do phát hành có thu tiền trước cổ phiếu thưởng/cổ tức | Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định. |
| `CORP_CASH_MATURED_PRINCIPAL_PROXY` | Tiền và tương đương/gốc đã đáo hạn cùng ngày | Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định. |
| `CORP_CASH_OVERDUE_PI_PROXY` | Tiền và tương đương/(gốc+lãi quá hạn), cùng phạm vi/ngày | Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định. |
| `CORP_CASH_ST_INVESTMENTS_PROXY` | Tiền và tương đương cộng đầu tư tài chính ngắn hạn theo báo cáo | Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định. |
| `CORP_CASH_TERM_DEPOSITS_PROXY` | Tiền và tương đương tiền cộng tiền gửi kỳ hạn không trùng | Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định. |
| `CORP_CFO_CAPEX_INTEREST_DIVIDEND_CASH_PROXY` | CFO−CAPEX+lãi/cổ tức thực nhận ngoài CFO | Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định. |
| `CORP_DEBT_MATURITY_AMOUNT` | Giá trị nghĩa vụ nợ đến hạn theo bucket/cửa sổ và phương pháp bảng nguồn | Phải xác định nhóm nghĩa vụ, ngày đến hạn và thỏa thuận gia hạn có hiệu lực. |
| `CORP_DEBT_PRINCIPAL_EST` | Ước tính dư gốc công cụ nợ theo mô hình tái lập | Tái lập dư gốc theo mô hình. Kỳ EVENT của v005 chỉ định thời điểm. |
| `CORP_DEBT_PRINCIPAL_MATURED` | Gốc đã đến hạn theo nguồn | Phải xác định nhóm nghĩa vụ, ngày đến hạn và thỏa thuận gia hạn có hiệu lực. |
| `CORP_FCF_CFO_CAPEX_PROXY` | CFO trừ CAPEX tiền mặt độ lớn dương, cùng kỳ/phạm vi | Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định. |
| `CORP_INVESTED_CAPITAL_SHORT_DEBT_PROXY` | VCSH + vay ngắn hạn − tiền − đầu tư tài chính ngắn hạn | Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định. |
| `CORP_LIQUIDITY_COVERAGE_WINDOW` | Nguồn tiền khả dụng xác minh / nghĩa vụ đến hạn xác minh trong cửa sổ | Phải xác minh quyền dùng tiền và các nghĩa vụ cùng cửa sổ. |
| `CORP_NET_CASH_TERM_DEPOSITS_PROXY` | Tiền + tiền gửi kỳ hạn − nợ vay và thuê | Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định. |
| `CORP_OVERDUE_INTEREST` | Lãi nghĩa vụ tài chính quá hạn tại as-of theo công bố | Phải xác định nhóm nghĩa vụ, ngày đến hạn và thỏa thuận gia hạn có hiệu lực. |
| `CORP_OVERDUE_PRINCIPAL` | Gốc nghĩa vụ tài chính quá hạn tại as-of theo công bố | Phải xác định nhóm nghĩa vụ, ngày đến hạn và thỏa thuận gia hạn có hiệu lực. |
| `CORP_OWN_STAKE` | Tỷ lệ sở hữu của cổ đông | Cần phân giải chủ thể và cơ sở tỷ lệ trực tiếp, hiệu dụng hoặc biểu quyết. |
| `CORP_RECEIVABLE_DAYS_END_BALANCE_PROXY` | Phải thu cuối kỳ/doanh thu trong kỳ × số ngày kỳ (R2 273) | Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định. |
| `CORP_ROE_REPORTED` | ROE theo phương pháp công bố | Phải xác minh mẫu số và phương pháp ROE của bên công bố. |
| `CORP_ROIC_NORMALIZED` | NOPAT chuẩn hóa/vốn đầu tư bình quân cùng phạm vi | Phải chuẩn hóa lợi nhuận và vốn, hoặc chọn chi phí vốn. |
| `CORP_ROIC_PROXY_NO_CASH_DEDUCTION` | ROIC proxy theo vốn đầu tư không trừ tiền | Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định. |
| `CORP_ROIC_PROXY_TAX_ASSUMED` | NOPAT proxy với thuế giả định/vốn đầu tư bình quân proxy | Đại lượng thay thế. Phụ thuộc cách chọn phạm vi, đầu vào hoặc giả định. |
| `CORP_ROIC_WACC_SPREAD` | ROIC chuẩn hóa trừ WACC, đơn vị điểm phần trăm | Phải chuẩn hóa lợi nhuận và vốn, hoặc chọn chi phí vốn. |
| `CORP_SUB_STAKE` **[hold]** | Tỷ lệ sở hữu tại công ty con / liên kết | Cần phân giải chủ thể và cơ sở tỷ lệ trực tiếp, hiệu dụng hoặc biểu quyết. |

### SỰ KIỆN

| Mã v005 | Nội dung | Lý do phân loại |
|---|---|---|
| `CORP_CHARTER_CAPITAL` | Vốn điều lệ pháp nhân tại ngày hiệu lực | Gắn với hiệu lực vốn hoặc quyền cổ phiếu theo công bố của tổ chức phát hành. |
| `CORP_COMPENSATION_OBLIGATION` | Nghĩa vụ bồi hoàn có hiệu lực theo nguồn và đối tượng | Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện. |
| `CORP_DEBT_DISCHARGED` | Nợ đã được giải trừ có hiệu lực sau giao dịch vốn | Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện. |
| `CORP_DEBT_PRINCIPAL_EXTENDED` | Gốc được chấp thuận gia hạn theo nguồn | Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện. |
| `CORP_DEBT_SWAP_SHARES` | Số cổ phiếu thực phát hành hoán đổi nợ | Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện. |
| `CORP_FUNDRAISING_TARGET` | Mục tiêu huy động theo phương án | Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện. |
| `CORP_ISSUE_PLAN_PRICE` | Giá phát hành theo phương án | Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện. |
| `CORP_ISSUE_PLAN_SHARES` | Số cổ phiếu phát hành theo phương án | Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện. |
| `CORP_PROJECT_CAPEX_COMMITMENT` | Cam kết CAPEX dự án có căn cứ, cần project_id, ngày hiệu lực, không phải CAPEX thực chi | Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện. |
| `CORP_RESTRICTED_SHARES` | Số cổ phiếu bị hạn chế chuyển nhượng ở ngày báo cáo | Gắn với hiệu lực vốn hoặc quyền cổ phiếu theo công bố của tổ chức phát hành. |
| `CORP_RIGHTS_ISSUE_NET_CASH` | Tiền ròng thực nhận từ đợt quyền mua sau chi phí | Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện. |
| `CORP_SHARES_ISSUED_CASH` | Cổ phiếu thực phát hành có thu tiền trong kỳ | Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện. |
| `CORP_SHARES_ISSUED_STOCK_DIVIDEND` | Số cổ phiếu thực phát hành trả cổ tức trong kỳ | Gắn với phương án, cam kết hoặc giao dịch cụ thể. Tách ngày quyết định và ngày thực hiện. |
| `CORP_SHARES_VOTING` | Số cổ phiếu có quyền biểu quyết theo công bố, không mặc định bằng số lưu hành | Gắn với hiệu lực vốn hoặc quyền cổ phiếu theo công bố của tổ chức phát hành. |
