# Luật mức P – machine_rule_v2 (22/12/2026)

Lệnh Founder bước 2 mục 3. Đây là **gợi ý của máy**, chưa phải đánh giá của Research. Trạng thái: chờ Claude Duet kiểm.

Thang theo chuẩn pilot 16/12:

- **P0 Khẩn**: có thể thay đổi căn bản luận điểm, giá trị hoặc quyền cổ đông, cần kiểm ngay.
- **P1 Cao**: thay đổi đáng kể động lực, rủi ro hoặc chất xúc tác, đọc trong ngày.
- **P2 Theo dõi**: tín hiệu có ích nhưng chưa đủ để đổi luận điểm.
- **P3 Lưu**: không thấy thay đổi trọng yếu. **Thiếu nguồn (không có link gốc) thì không xếp P3 mà xếp P2.**

Cách chấm: tiêu đề được bỏ dấu, viết thường; đi lần lượt từ trên xuống, luật đầu tiên có từ khóa khớp quyết định. Không khớp luật nào → P3 (`P3_DEFAULT`). Khi nhiều nguồn cùng đưa một sự kiện, tin gộp lấy mức cao nhất trong nhóm.

| Thứ tự | Luật | Mức | Loại tin | Vì sao | Từ khóa (không dấu) |
|---|---|---|---|---|---|
| 1 | P0_DELIST_HALT | P0 | NIEM_YET | Hủy niêm yết, đình chỉ hoặc hạn chế giao dịch: quyền cổ đông và thanh khoản đổi ngay. | huy niem yet; huy bo niem yet; huy dang ky niem yet; huy dang ky giao dich; dinh chi giao dich; tam ngung giao dich; han che giao dich; kiem soat dac biet; dien kiem soat; dien canh bao; dua vao dien canh bao; ngung giao dich |
| 2 | P0_LEGAL | P0 | PHAP_LY | Khởi tố, bắt giữ, phá sản, phong tỏa: có thể đổi căn bản luận điểm. | khoi to; tam giam; bat giu; bat tam giam; pha san; phong toa; cuong che; dinh chi hoat dong; thu hoi giay phep |
| 3 | P0_DEFAULT | P0 | TRAI_PHIEU | Chậm trả, không trả gốc lãi hoặc đổi điều kiện trái phiếu: rủi ro tín dụng của chính doanh nghiệp. | cham thanh toan; khong thanh toan; chua thanh toan; vo no; gia han thanh toan; thay doi dieu kien trai phieu; thay doi phuong an tra no |
| 4 | P0_AUDIT | P0 | BCTC | Kiểm toán ngoại trừ hoặc từ chối ý kiến: số liệu nền có thể không dùng được. | ngoai tru; tu choi dua ra y kien; khong dua ra y kien; khong the dua ra y kien |
| 5 | P0_CONTROL | P0 | SAP_NHAP | Chào mua công khai, sáp nhập, thâu tóm, đổi quyền kiểm soát: đổi quyền cổ đông. | chao mua cong khai; sap nhap; hop nhat doanh nghiep; thau tom; chuyen nhuong quyen kiem soat; thay doi quyen kiem soat |
| 6 | P2_LISTING_ADD | P2 | NIEM_YET | Thay đổi đăng ký niêm yết / niêm yết bổ sung (thưởng, ESOP, cổ tức bằng cổ phiếu): thủ tục sau quyết định vốn đã biết. | thay doi dang ky niem yet; niem yet bo sung; dang ky niem yet bo sung; thay doi dang ky giao dich; giao dich bo sung; dieu chinh thong tin so luong chung khoan; thay doi so luong chung khoan |
| 7 | P1_FINANCIALS | P1 | BCTC | BCTC, kết quả kinh doanh, giải trình chênh lệch: động lực lợi nhuận. | bao cao tai chinh; bctc; giai trinh; ket qua kinh doanh; chenh lech loi nhuan; bien dong loi nhuan; bao cao kiem toan; soat xet |
| 8 | P1_CAPITAL | P1 | VON_CO_TUC | Cổ tức, phát hành, tăng vốn, chào bán, cổ phiếu quỹ: chất xúc tác và pha loãng. | co tuc; phat hanh co phieu; tang von; esop; chia thuong; co phieu thuong; co phieu quy; chao ban; phat hanh rieng le; thay doi von dieu le; phuong an phat hanh |
| 9 | P1_BOND | P1 | TRAI_PHIEU | Phát hành, mua lại trái phiếu: cơ cấu nợ. | trai phieu |
| 10 | P1_AGM | P1 | DHDCD | ĐHĐCĐ, lấy ý kiến cổ đông: kế hoạch và quyết định lớn. | dai hoi dong co dong; dhdcd; lay y kien co dong; lay y kien bang van ban; ke hoach kinh doanh |
| 11 | P1_TOP_MGMT | P1 | NHAN_SU | Đổi Chủ tịch HĐQT hoặc Tổng giám đốc: rủi ro điều hành. | chu tich hoi dong quan tri; chu tich hdqt; tong giam doc; ceo; tu nhiem chu tich; mien nhiem chu tich (bỏ qua: pho tong giam doc; pho chu tich) |
| 12 | P1_DEAL | P1 | DAU_TU_THOAI_VON | Thoái vốn, mua bán công ty con, lập pháp nhân mới: đổi cấu trúc tập đoàn. | thoai von; chuyen nhuong toan bo; chuyen nhuong co phan; chuyen nhuong von; mua lai cong ty; thanh lap ngan hang; thanh lap cong ty con; goi von; dau tu vao |
| 13 | P1_SANCTION | P1 | PHAP_LY | Xử phạt, vi phạm: rủi ro pháp lý. | xu phat; xu ly vi pham; vi pham hanh chinh; truy thu |
| 14 | P2_INSIDER | P2 | GIAO_DICH_NOI_BO | Giao dịch người nội bộ, cổ đông lớn: tín hiệu, chưa đủ đổi luận điểm. | nguoi noi bo; co dong lon; nguoi co lien quan; bao cao ket qua giao dich; dang ky giao dich; tro thanh co dong; khong con la co dong |
| 15 | P2_RELATED | P2 | GIAO_DICH_LIEN_QUAN | Hợp đồng, giao dịch với bên liên quan: theo dõi. | hop dong, giao dich; hop dong giao dich; giao dich giua; giao dich voi; ben lien quan |
| 16 | P2_PERSONNEL | P2 | NHAN_SU | Nhân sự khác (Phó TGĐ, KTT, thành viên HĐQT/BKS). | nhan su; bo nhiem; mien nhiem; tu nhiem; pho tong giam doc; ke toan truong; thanh vien hdqt; thanh vien hoi dong quan tri; ban kiem soat |
| 17 | P3_ROUTINE | P3 | KHAC | Thủ tục thường lệ: chi nhánh, giấy phép đổi thông tin, đính chính, báo cáo định kỳ. | chi nhanh; phong giao dich; giay phep; giay chung nhan; dinh chinh; thay doi dia diem; thay doi thong tin; lich nghi; bao cao quan tri; bao cao thuong nien; bao cao phat trien ben vung; bao cao tinh hinh quan tri |
| 18 | P2_BOARD | P2 | QUAN_TRI | Nghị quyết HĐQT, điều lệ, quy chế, ngày đăng ký cuối cùng. | nghi quyet hdqt; nghi quyet hoi dong quan tri; quyet dinh cua hdqt; hdqt thong qua; dieu le; quy che; ngay dang ky cuoi cung; chot danh sach |
| – | P3_DEFAULT | P3 | KHAC | Không khớp luật nào. Thiếu link gốc → P2 (P3_DEFAULT+NO_SOURCE). | – |

Ghi chú theo lệnh: tin thay đổi đăng ký niêm yết do niêm yết bổ sung (thưởng, ESOP, cổ tức) xếp P2 (`P2_LISTING_ADD`, đứng trước nhóm vốn P1 để từ "cổ phiếu thưởng" không kéo lên P1). Hủy niêm yết, đình chỉ hoặc hạn chế giao dịch xếp P0 (`P0_DELIST_HALT`, đứng đầu).

## Gộp tin trùng

Cùng mã, đăng cách nhau tối đa 3 ngày, và: cùng số văn bản (VD 890/QĐ-SGDHCM) hoặc từ khóa tiêu đề trùng từ 80% trở lên (so với tiêu đề ngắn hơn, sau khi bỏ tên mã và từ nối). Tin đại diện ưu tiên bản HOSE (có giờ đăng); mọi link nguồn giữ trong `sources`. Dòng gốc của từng nguồn vẫn lưu riêng trong `intel_disclosures`.
