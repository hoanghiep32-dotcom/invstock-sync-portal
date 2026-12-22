// Luật từ khóa machine_rule_v1 (22/12/2026): gợi ý loại tin và mức P0–P3 cho tin công bố thông tin.
// Đây là GỢI Ý CỦA MÁY, không phải kết luận của Research. Thang dùng theo cách hiểu của pilot 16/12:
// P0 = sự kiện có thể làm đổi ngay luận điểm (pháp lý, niêm yết, vỡ nợ, kiểm toán), P1 = số liệu hoặc quyết định vốn quan trọng,
// P2 = quản trị và giao dịch đáng theo dõi, P3 = thông báo thường lệ.
// Luật đầu tiên khớp (theo thứ tự P0 → P3) quyết định; tiêu đề được so khớp không dấu, chữ thường.

export type Rule = { id: string; priority: "P0" | "P1" | "P2" | "P3"; category: string; any: string[] };

export const RULES: Rule[] = [
  { id: "P0_TRADING_HALT", priority: "P0", category: "NIEM_YET", any: ["dinh chi giao dich", "tam ngung giao dich", "huy niem yet", "huy bo niem yet", "kiem soat dac biet", "dien canh bao", "dien kiem soat", "han che giao dich"] },
  { id: "P0_LEGAL", priority: "P0", category: "PHAP_LY", any: ["khoi to", "tam giam", "bat giu", "pha san", "dieu tra", "thanh tra", "phong toa", "cuong che"] },
  { id: "P0_DEFAULT", priority: "P0", category: "TRAI_PHIEU", any: ["cham thanh toan", "khong thanh toan", "vo no", "gia han thanh toan goc", "gia han thanh toan lai", "thay doi dieu kien trai phieu", "mua lai truoc han bat buoc"] },
  { id: "P0_AUDIT", priority: "P0", category: "BCTC", any: ["ngoai tru", "tu choi dua ra y kien", "khong dua ra y kien"] },
  { id: "P0_MNA", priority: "P0", category: "SAP_NHAP", any: ["chao mua cong khai", "sap nhap", "hop nhat doanh nghiep", "thau tom", "chuyen nhuong quyen kiem soat"] },
  { id: "P1_FINANCIALS", priority: "P1", category: "BCTC", any: ["bao cao tai chinh", "bctc", "giai trinh", "ket qua kinh doanh", "chenh lech loi nhuan", "bien dong loi nhuan", "bao cao kiem toan", "soat xet"] },
  { id: "P1_CAPITAL", priority: "P1", category: "VON_CO_TUC", any: ["co tuc", "ngay dang ky cuoi cung", "chot danh sach", "phat hanh co phieu", "tang von", "esop", "chia thuong", "co phieu quy", "chao ban", "phat hanh rieng le", "thay doi von dieu le"] },
  { id: "P1_BOND", priority: "P1", category: "TRAI_PHIEU", any: ["trai phieu"] },
  { id: "P1_AGM", priority: "P1", category: "DHDCD", any: ["dai hoi dong co dong", "dhdcd", "lay y kien co dong", "lay y kien bang van ban"] },
  { id: "P1_TOP_MGMT", priority: "P1", category: "NHAN_SU", any: ["tong giam doc", "chu tich hoi dong quan tri", "chu tich hdqt", "ceo", "tu nhiem chu tich", "mien nhiem chu tich"] },
  { id: "P1_DIVEST", priority: "P1", category: "DAU_TU_THOAI_VON", any: ["thoai von", "chuyen nhuong toan bo", "chuyen nhuong co phan", "chuyen nhuong von", "mua lai cong ty", "thanh lap ngan hang", "thanh lap cong ty con"] },
  { id: "P1_SANCTION", priority: "P1", category: "PHAP_LY", any: ["xu phat", "quyet dinh xu ly vi pham", "vi pham hanh chinh"] },
  { id: "P1_LISTING_CHANGE", priority: "P1", category: "NIEM_YET", any: ["thay doi dang ky niem yet", "niem yet bo sung", "dang ky niem yet"] },
  { id: "P2_INSIDER", priority: "P2", category: "GIAO_DICH_NOI_BO", any: ["nguoi noi bo", "co dong lon", "nguoi co lien quan", "bao cao ket qua giao dich", "dang ky giao dich", "tro thanh co dong", "khong con la co dong"] },
  { id: "P2_RELATED", priority: "P2", category: "GIAO_DICH_LIEN_QUAN", any: ["hop dong, giao dich", "hop dong giao dich", "giao dich voi", "ben lien quan"] },
  { id: "P2_PERSONNEL", priority: "P2", category: "NHAN_SU", any: ["nhan su", "bo nhiem", "mien nhiem", "tu nhiem", "pho tong giam doc", "ke toan truong", "thanh vien hdqt", "thanh vien hoi dong quan tri", "ban kiem soat"] },
  { id: "P2_BOARD", priority: "P2", category: "QUAN_TRI", any: ["nghi quyet hdqt", "nghi quyet hoi dong quan tri", "quyet dinh cua hdqt", "hdqt thong qua", "bao cao quan tri", "dieu le", "quy che"] },
  { id: "P3_ROUTINE", priority: "P3", category: "KHAC", any: ["chi nhanh", "phong giao dich", "giay chung nhan", "dinh chinh", "thay doi dia diem", "thay doi thong tin", "lich nghi"] },
];

export const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().replace(/\s+/g, " ");

export function classify(title: string): { priority: Rule["priority"]; category: string; rule: string } {
  const t = fold(title);
  for (const r of RULES) if (r.any.some((k) => t.includes(fold(k)))) return { priority: r.priority, category: r.category, rule: r.id };
  return { priority: "P3", category: "KHAC", rule: "P3_DEFAULT" };
}
