# Đường trích BCTC, đối chiếu MBB và đề xuất gộp luồng ghi

Lệnh Founder 22/12/2026, mục A3, A4, A5. Trạng thái: đã thực hiện, chờ Claude Duet kiểm.

## A3. Đường trích BCTC

Các bước, mỗi bước để lại dấu vết trong database:

1. **Lấy PDF** từ trang công bố chính thức của doanh nghiệp. Ghi vào `invstock.lib_fs_documents` (reg_17): trang công bố, link PDF, SHA-256 và kích thước file, ngày công bố, PDF có lớp chữ hay là bản quét.
2. **Chọn cách trích theo đợt** và ghi lý do vào `extraction_mode` + `mode_reason`:
   - `code`: PDF có lớp chữ, bố cục bảng ổn định qua các kỳ (VD BCTC FPT). Rẻ, lặp lại được.
   - `claude_session`: PDF quét hoặc số nằm rải trong thuyết minh có bố cục thay đổi theo kỳ (VD BCTC ngân hàng MB: bản bán niên 2026 là PDF quét). Phiên Claude đọc trang, ghi số kèm số trang và mục thuyết minh; code vẫn lo tải file, tính SHA-256, chạy bộ kiểm và ghi stage.
3. **Mỗi số trích ra** mang: trang, mục thuyết minh, SHA-256 của PDF, ngày công bố (`source_disclosed_on`), kỳ có `period_start`/`period_end`.
4. **Qua bộ kiểm** (quy tắc kiểu hóa `metric_id@v1` trong import_scope của Registry; chỉ 35 chỉ tiêu active).
5. **Chỉ vào stage** (`lib_observations_stage`) theo một mã lô. Không ghi kho chính.
6. Trang quét không đọc được hoặc bị chặn → dòng `status = 'missing'` kèm lý do. Không đoán số.

### Chạy thử: BCTC hợp nhất quý III/2026 của MBB

| Hạng mục | Kết quả |
|---|---|
| Trang công bố | https://www.mbbank.com.vn/Investor |
| Lấy PDF | **Không được.** Máy chủ Supabase nhận HTTP 403 (Akamai). Từ container: mbbank.com.vn nằm ngoài danh sách mạng, webcdn.mbbank.com.vn trả 403. |
| Ghi nhận | `lib_fs_documents` doc 1: status `missing`, cách trích dự kiến `claude_session` |
| Số trích | 0. Không đoán. |
| Stage | 99 dòng, không đổi. Kho chính 124 dòng, không đổi. |
| Tự kiểm PR 109 | Không phải sửa (không đổi số dòng). Chạy lại: B35 11/11, W1 19/19. |

Muốn chạy được MBB cần một trong hai: Founder (hoặc Research) tải PDF từ trang MB lên Cloud 2 để website tính SHA-256 và trích; hoặc dùng bản đăng trên HOSE nếu Founder chấp nhận HOSE là nguồn chính thức thay cho trang doanh nghiệp.

## A4. Đối chiếu với 124 dòng hiện có

Không có số trích mới nên **khớp 0, lệch 0, mới 0**. Phạm vi sẽ được đối chiếu khi có PDF: 56 trong 124 dòng có kỳ kết thúc 30/09/2026 (15 dòng kỳ quý), thuộc 28 trong 35 chỉ tiêu active. Không sửa dòng cũ nào.

## A5. Đề xuất (chưa làm): một luồng ghi duy nhất

Hiện có ba đường ghi riêng: stage theo lô (`lib_observations_stage`), vùng thử DB17 (`lib_observations_trial`), phạm vi chuẩn hóa NORM (reg_14, ghi thẳng ứng viên vào kho chính). Đề xuất gộp:

1. **Một bảng lô** `lib_write_batches`: mã lô, nguồn (BCTC, gói Research, chuẩn hóa), SHA-256 của nội dung lô, số dòng, kết quả bộ kiểm, trạng thái `staged → approved → applied → rolled_back`.
2. **Mọi số vào stage trước**, kể cả chuẩn hóa và thử nghiệm. Vùng thử trở thành một lô stage có cờ `trial`.
3. **Founder duyệt từng lô trong Admin**: nút chỉ Founder bấm (dùng `lib_founders` như nút duyệt Registry), hiện số dòng, SHA-256 lô, số dòng hợp lệ/HOLD/loại, các dòng trùng khóa kinh tế với kho chính. Duyệt đúng SHA-256 vừa xem.
4. **Áp lô vào kho chính** trong một giao dịch: chỉ thêm dòng mới dạng ứng viên (không đổi cờ ưu tiên, không ghi đè), ghi `batch_key` lên từng dòng, cập nhật tự kiểm trong cùng lần.
5. **Hoàn tác theo lô**: một lệnh xóa đúng các dòng mang `batch_key` đó (chỉ dòng do lô thêm), trả trạng thái lô về `rolled_back`, ghi nhật ký. Dòng cũ không bao giờ bị chạm.
6. Ba đường cũ giữ nguyên dữ liệu đã ghi; các lô DB17, NORM và stage hiện có được đăng ký ngược vào bảng lô để hoàn tác được như nhau.

Cần Founder quyết trước khi làm: có cho chuẩn hóa (NORM) đi qua stage như các nguồn khác không, và ai được bấm hoàn tác (đề xuất: chỉ Founder).
