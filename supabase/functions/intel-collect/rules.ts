// Luật mức P machine_rule_v2 (22/12/2026, lệnh Founder bước 2 mục 3), theo chuẩn pilot 16/12:
//   P0 Khẩn     – có thể thay đổi căn bản luận điểm, giá trị hoặc quyền cổ đông, cần kiểm ngay.
//   P1 Cao      – thay đổi đáng kể động lực, rủi ro hoặc chất xúc tác, đọc trong ngày.
//   P2 Theo dõi – tín hiệu có ích nhưng chưa đủ để đổi luận điểm.
//   P3 Lưu      – không thấy thay đổi trọng yếu. Thiếu nguồn (không có link gốc hoặc nguồn lỗi) thì không xếp P3 mà xếp P2.
// Đây là GỢI Ý CỦA MÁY. Luật đầu tiên khớp (theo đúng thứ tự trong RULES) quyết định; tiêu đề so khớp không dấu, chữ thường.
// Thứ tự có chủ ý: hủy niêm yết/đình chỉ (P0) đứng trước niêm yết bổ sung (P2), niêm yết bổ sung đứng trước nhóm vốn/cổ tức (P1).

export type Priority = "P0" | "P1" | "P2" | "P3";
export type Rule = { id: string; priority: Priority; category: string; any: string[]; why: string; strip?: string[] };

export const RULE_SET = "machine_rule_v2";

export const RULES: Rule[] = [
  { id: "P0_DELIST_HALT", priority: "P0", category: "NIEM_YET", why: "Hủy niêm yết, đình chỉ hoặc hạn chế giao dịch: quyền cổ đông và thanh khoản đổi ngay.",
    any: ["huy niem yet", "huy bo niem yet", "huy dang ky niem yet", "huy dang ky giao dich", "dinh chi giao dich", "tam ngung giao dich", "han che giao dich", "kiem soat dac biet", "dien kiem soat", "dien canh bao", "dua vao dien canh bao", "ngung giao dich"] },
  { id: "P0_LEGAL", priority: "P0", category: "PHAP_LY", why: "Khởi tố, bắt giữ, phá sản, phong tỏa: có thể đổi căn bản luận điểm.",
    any: ["khoi to", "tam giam", "bat giu", "bat tam giam", "pha san", "phong toa", "cuong che", "dinh chi hoat dong", "thu hoi giay phep"] },
  { id: "P0_DEFAULT", priority: "P0", category: "TRAI_PHIEU", why: "Chậm trả, không trả gốc lãi hoặc đổi điều kiện trái phiếu: rủi ro tín dụng của chính doanh nghiệp.",
    any: ["cham thanh toan", "khong thanh toan", "chua thanh toan", "vo no", "gia han thanh toan", "thay doi dieu kien trai phieu", "thay doi phuong an tra no"] },
  { id: "P0_AUDIT", priority: "P0", category: "BCTC", why: "Kiểm toán ngoại trừ hoặc từ chối ý kiến: số liệu nền có thể không dùng được.",
    any: ["ngoai tru", "tu choi dua ra y kien", "khong dua ra y kien", "khong the dua ra y kien"] },
  { id: "P0_CONTROL", priority: "P0", category: "SAP_NHAP", why: "Chào mua công khai, sáp nhập, thâu tóm, đổi quyền kiểm soát: đổi quyền cổ đông.",
    any: ["chao mua cong khai", "sap nhap", "hop nhat doanh nghiep", "thau tom", "chuyen nhuong quyen kiem soat", "thay doi quyen kiem soat"] },
  { id: "P2_LISTING_ADD", priority: "P2", category: "NIEM_YET", why: "Thay đổi đăng ký niêm yết / niêm yết bổ sung (thưởng, ESOP, cổ tức bằng cổ phiếu): thủ tục sau quyết định vốn đã biết.",
    any: ["thay doi dang ky niem yet", "niem yet bo sung", "dang ky niem yet bo sung", "thay doi dang ky giao dich", "giao dich bo sung", "dieu chinh thong tin so luong chung khoan", "thay doi so luong chung khoan"] },
  { id: "P1_FINANCIALS", priority: "P1", category: "BCTC", why: "BCTC, kết quả kinh doanh, giải trình chênh lệch: động lực lợi nhuận.",
    any: ["bao cao tai chinh", "bctc", "giai trinh", "ket qua kinh doanh", "chenh lech loi nhuan", "bien dong loi nhuan", "bao cao kiem toan", "soat xet"] },
  { id: "P1_CAPITAL", priority: "P1", category: "VON_CO_TUC", why: "Cổ tức, phát hành, tăng vốn, chào bán, cổ phiếu quỹ: chất xúc tác và pha loãng.",
    any: ["co tuc", "phat hanh co phieu", "tang von", "esop", "chia thuong", "co phieu thuong", "co phieu quy", "chao ban", "phat hanh rieng le", "thay doi von dieu le", "phuong an phat hanh"] },
  { id: "P1_BOND", priority: "P1", category: "TRAI_PHIEU", why: "Phát hành, mua lại trái phiếu: cơ cấu nợ.", any: ["trai phieu"] },
  { id: "P1_AGM", priority: "P1", category: "DHDCD", why: "ĐHĐCĐ, lấy ý kiến cổ đông: kế hoạch và quyết định lớn.",
    any: ["dai hoi dong co dong", "dhdcd", "lay y kien co dong", "lay y kien bang van ban", "ke hoach kinh doanh"] },
  { id: "P1_TOP_MGMT", priority: "P1", category: "NHAN_SU", why: "Đổi Chủ tịch HĐQT hoặc Tổng giám đốc: rủi ro điều hành.",
    any: ["chu tich hoi dong quan tri", "chu tich hdqt", "tong giam doc", "ceo", "tu nhiem chu tich", "mien nhiem chu tich"], strip: ["pho tong giam doc", "pho chu tich"] },
  { id: "P1_DEAL", priority: "P1", category: "DAU_TU_THOAI_VON", why: "Thoái vốn, mua bán công ty con, lập pháp nhân mới: đổi cấu trúc tập đoàn.",
    any: ["thoai von", "chuyen nhuong toan bo", "chuyen nhuong co phan", "chuyen nhuong von", "mua lai cong ty", "thanh lap ngan hang", "thanh lap cong ty con", "goi von", "dau tu vao"] },
  { id: "P1_SANCTION", priority: "P1", category: "PHAP_LY", why: "Xử phạt, vi phạm: rủi ro pháp lý.", any: ["xu phat", "xu ly vi pham", "vi pham hanh chinh", "truy thu"] },
  { id: "P2_INSIDER", priority: "P2", category: "GIAO_DICH_NOI_BO", why: "Giao dịch người nội bộ, cổ đông lớn: tín hiệu, chưa đủ đổi luận điểm.",
    any: ["nguoi noi bo", "co dong lon", "nguoi co lien quan", "bao cao ket qua giao dich", "dang ky giao dich", "tro thanh co dong", "khong con la co dong"] },
  { id: "P2_RELATED", priority: "P2", category: "GIAO_DICH_LIEN_QUAN", why: "Hợp đồng, giao dịch với bên liên quan: theo dõi.",
    any: ["hop dong, giao dich", "hop dong giao dich", "giao dich giua", "giao dich voi", "ben lien quan"] },
  { id: "P2_PERSONNEL", priority: "P2", category: "NHAN_SU", why: "Nhân sự khác (Phó TGĐ, KTT, thành viên HĐQT/BKS).",
    any: ["nhan su", "bo nhiem", "mien nhiem", "tu nhiem", "pho tong giam doc", "ke toan truong", "thanh vien hdqt", "thanh vien hoi dong quan tri", "ban kiem soat"] },
  { id: "P3_ROUTINE", priority: "P3", category: "KHAC", why: "Thủ tục thường lệ: chi nhánh, giấy phép đổi thông tin, đính chính, báo cáo định kỳ.",
    any: ["chi nhanh", "phong giao dich", "giay phep", "giay chung nhan", "dinh chinh", "thay doi dia diem", "thay doi thong tin", "lich nghi", "bao cao quan tri", "bao cao thuong nien", "bao cao phat trien ben vung", "bao cao tinh hinh quan tri"] },
  { id: "P2_BOARD", priority: "P2", category: "QUAN_TRI", why: "Nghị quyết HĐQT, điều lệ, quy chế, ngày đăng ký cuối cùng.",
    any: ["nghi quyet hdqt", "nghi quyet hoi dong quan tri", "quyet dinh cua hdqt", "hdqt thong qua", "dieu le", "quy che", "ngay dang ky cuoi cung", "chot danh sach"] },
];

export const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().replace(/\s+/g, " ");

// hasSource = có link gốc và nguồn đọc được. Thiếu nguồn thì P3 nâng lên P2 (không bao giờ P3).
export function classify(title: string, hasSource = true): { priority: Priority; category: string; rule: string } {
  const t = fold(title);
  let hit: { priority: Priority; category: string; rule: string } = { priority: "P3", category: "KHAC", rule: "P3_DEFAULT" };
  for (const r of RULES) if (r.any.some((k) => (r.strip ?? []).reduce((x, w) => x.split(w).join(" "), t).includes(k))) { hit = { priority: r.priority, category: r.category, rule: r.id }; break; }
  if (hit.priority === "P3" && !hasSource) return { ...hit, priority: "P2", rule: `${hit.rule}+NO_SOURCE` };
  return hit;
}

// Gộp tin trùng: cùng mã, ngày đăng cách nhau ≤ 3 ngày, và (cùng số văn bản, hoặc từ khóa tiêu đề trùng ≥ 80% so với tiêu đề ngắn hơn).
const STOP = new Set(["ve", "viec", "cua", "va", "cho", "tai", "theo", "cac", "nhung", "mot", "so", "nam", "ngay", "hose", "sgdhcm", "cbtt", "cong", "bo", "thong", "tin", "tb", "qd", "vv", "v", "file", "pdf"]);
const tokens = (title: string) => new Set(fold(title).replace(/^[a-z0-9]{3}\s*[:\-–]\s*/, "").split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w) && !/^\d{4,}$/.test(w)));
const docNo = (title: string) => (fold(title).match(/\b(\d{2,5})\s*\/\s*(?:\d{4}\s*\/\s*)?(?:qd|nq|tb|cv|ubck|sgd)/) ?? [])[1] ?? null;

export function sameEvent(a: { ticker: string; title: string; published_at: string }, b: { ticker: string; title: string; published_at: string }) {
  if (a.ticker !== b.ticker) return false;
  if (Math.abs(new Date(a.published_at).getTime() - new Date(b.published_at).getTime()) > 3 * 86400e3) return false;
  const na = docNo(a.title), nb = docNo(b.title);
  if (na && nb) return na === nb;
  const ta = tokens(a.title), tb = tokens(b.title);
  if (!ta.size || !tb.size) return false;
  let inter = 0; for (const w of ta) if (tb.has(w)) inter++;
  return inter / Math.min(ta.size, tb.size) >= 0.8;
}

export type Grouped<T> = T & { sources: { source: string; url: string; title: string; published_at: string }[] };
const RANK: Record<Priority, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };
// Tin đại diện: ưu tiên HOSE (có giờ), rồi tin sớm nhất. Mức P của nhóm = mức cao nhất trong nhóm.
export function groupEvents<T extends { ticker: string; source: string; title: string; published_at: string; url: string; priority_suggested: Priority; rule_hit: string | null; category: string }>(items: T[]): Grouped<T>[] {
  const groups: T[][] = [];
  for (const it of [...items].sort((x, y) => x.published_at.localeCompare(y.published_at))) {
    const g = groups.find((gr) => gr.some((o) => sameEvent(o, it)));
    if (g) g.push(it); else groups.push([it]);
  }
  return groups.map((g) => {
    const lead = g.find((x) => x.source === "HOSE") ?? g[0];
    const top = g.reduce((a, b) => (RANK[b.priority_suggested] < RANK[a.priority_suggested] ? b : a));
    return { ...lead, priority_suggested: top.priority_suggested, rule_hit: top.rule_hit, category: top.category,
      sources: g.map((x) => ({ source: x.source, url: x.url, title: x.title, published_at: x.published_at })) };
  }).sort((x, y) => y.published_at.localeCompare(x.published_at));
}
