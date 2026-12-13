// Giao diện trang chủ theo mùa và sự kiện: danh mục 20 mẫu, lịch tự bật và cách chọn giao diện đang áp dụng.
// Dữ liệu từng mẫu (màu, chữ, hình) nằm ở public/seasonal/<id>.json, xuất từ bản thiết kế đã duyệt (2026-12-13).
import { lunarToSolar, canChi, chiOf } from './lunar.js'

export const SIMPLE = 'don-gian'

// Các mẫu (20). Mẫu thuộc một dịp lễ, hoặc là chủ đề bật tay (manual).
export const DESIGNS = {
  tet: { name: 'Tết Nguyên đán', short: 'Câu đối, cành mai' },
  'thay-thuoc': { name: 'Ngày Thầy thuốc Việt Nam', short: 'Trái tim, nhịp tim' },
  'phu-nu-83-boho': { name: 'Quốc tế Phụ nữ 8/3 · hoa boho', short: 'Hoa boho nền kem' },
  'phu-nu-83-hoa-cuc': { name: 'Quốc tế Phụ nữ 8/3 · thiệp hoa cúc', short: 'Thiệp hoa cúc hồng' },
  'phu-nu-bo-hoa': { name: 'Ngày Phụ nữ · bó hoa', short: 'Bó hoa, dùng cho cả 8/3 và 20/10' },
  'mua-he': { name: 'Mùa hè', short: 'Vịnh Hạ Long' },
  'quoc-khanh-co': { name: 'Quốc khánh · cờ đỏ sao vàng', short: 'Cờ bay, đường chân trời vàng' },
  'quoc-khanh-phao-hoa': { name: 'Quốc khánh · pháo hoa đêm', short: 'Pháo hoa, đường chân trời vàng' },
  'trung-thu': { name: 'Tết Trung thu', short: 'Trăng rằm, đèn lồng' },
  'phu-nu-2010-hoa-hong': { name: 'Phụ nữ Việt Nam 20/10 · hoa hồng', short: 'Hoa hồng biểu tượng' },
  'phu-nu-2010-non-la': { name: 'Phụ nữ Việt Nam 20/10 · nón lá', short: 'Nón lá, cành hoa' },
  'nha-giao': { name: 'Ngày Nhà giáo Việt Nam', short: 'Khuê Văn Các' },
  'giang-sinh': { name: 'Giáng sinh', short: 'Cây thông, tuyết' },
  'van-hoa-viet': { name: 'Văn hóa Việt', short: 'Trống đồng, chim Lạc' },
  'bo-va-gau': { name: 'Bò và Gấu', short: 'Bò xanh, gấu đỏ' },
  'viet-nam-doc-lap': { name: 'Việt Nam độc lập', short: 'Bản đồ Tổ quốc' },
  'tu-hao-viet-nam': { name: 'Tự hào Việt Nam', short: 'Cờ bay trên hoàng hôn' },
  'dong-lua-viet-nam': { name: 'Đồng lúa Việt Nam', short: 'Ruộng bậc thang, em bé chăn trâu' },
  'vuon-ra-bien-lon': { name: 'Vươn ra biển lớn', short: 'Ngư dân quăng chài lúc bình minh' },
  'ngoai-giao-cay-tre': { name: 'Ngoại giao cây tre Việt Nam', short: 'Lũy tre làng, gánh hàng, cổng làng' }
}

// Dịp lễ theo thứ tự trong năm. date(y) trả về ngày lễ của năm y (Date, giờ địa phương).
// Mặc định tự bật trước lễ 6 ngày, tắt sau lễ 1 ngày; Mùa hè là một khoảng cố định.
const D = (y, m, d) => new Date(y, m - 1, d)
const lunar = (d, m) => y => { const [dd, mm, yy] = lunarToSolar(d, m, y); return D(yy, mm, dd) }
export const OCCASIONS = [
  { id: 'tet', name: 'Tết Nguyên đán', when: 'Mùng 1 tháng Giêng âm lịch', date: lunar(1, 1), designs: ['tet'] },
  { id: 'thay-thuoc', name: 'Ngày Thầy thuốc Việt Nam', when: '27/2', date: y => D(y, 2, 27), designs: ['thay-thuoc'] },
  { id: 'phu-nu-83', name: 'Ngày Quốc tế Phụ nữ', when: '8/3', date: y => D(y, 3, 8), designs: ['phu-nu-83-boho', 'phu-nu-83-hoa-cuc', 'phu-nu-bo-hoa'] },
  { id: 'mua-he', name: 'Mùa hè', when: '1/6 – 31/8', range: y => [D(y, 6, 1), D(y, 8, 31)], designs: ['mua-he'] },
  { id: 'quoc-khanh', name: 'Quốc khánh', when: '2/9', date: y => D(y, 9, 2), designs: ['quoc-khanh-co', 'quoc-khanh-phao-hoa'] },
  { id: 'trung-thu', name: 'Tết Trung thu', when: 'Rằm tháng Tám âm lịch', date: lunar(15, 8), designs: ['trung-thu'] },
  { id: 'phu-nu-2010', name: 'Ngày Phụ nữ Việt Nam', when: '20/10', date: y => D(y, 10, 20), designs: ['phu-nu-2010-hoa-hong', 'phu-nu-2010-non-la', 'phu-nu-bo-hoa'] },
  { id: 'nha-giao', name: 'Ngày Nhà giáo Việt Nam', when: '20/11', date: y => D(y, 11, 20), designs: ['nha-giao'] },
  { id: 'giang-sinh', name: 'Giáng sinh', when: '25/12', date: y => D(y, 12, 25), designs: ['giang-sinh'] }
]
// Chủ đề chỉ bật tay (không có lịch).
export const MANUAL = ['van-hoa-viet', 'bo-va-gau', 'viet-nam-doc-lap', 'tu-hao-viet-nam', 'dong-lua-viet-nam', 'vuon-ra-bien-lon', 'ngoai-giao-cay-tre']

export const DEFAULT_SETTINGS = { version: 1, default: 'van-hoa-viet', pin: null, occasions: {} }
export const BEFORE = 6, AFTER = 1
const DAY = 864e5
const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

export function occasionConfig(settings, id) {
  const o = settings?.occasions?.[id] || {}
  const occ = OCCASIONS.find(x => x.id === id)
  return {
    enabled: o.enabled !== false,
    design: occ.designs.includes(o.design) ? o.design : occ.designs[0],
    before: Number.isFinite(o.before) ? o.before : BEFORE,
    after: Number.isFinite(o.after) ? o.after : AFTER
  }
}

// Khoảng tự bật [từ, đến] (cả hai ngày) của một dịp trong năm y, kèm ngày lễ.
export function windowOf(occ, y, cfg) {
  if (occ.range) { const [a, b] = occ.range(y); return { from: a, to: b, day: a } }
  const day = occ.date(y)
  return { from: addDays(day, -cfg.before), to: addDays(day, cfg.after), day }
}

// Lần tới (hoặc đang diễn ra) của một dịp, tính từ ngày now.
export function nextWindow(occ, cfg, now = new Date()) {
  const t = startOfDay(now)
  for (const y of [t.getFullYear() - 1, t.getFullYear(), t.getFullYear() + 1]) {
    const w = windowOf(occ, y, cfg)
    if (w.to >= t) return { ...w, year: y }
  }
  return null
}

// Chọn giao diện cho ngày now: ghim của admin (nếu còn hạn) > dịp lễ đang trong khoảng tự bật > giao diện mặc định.
export function resolveTheme(settings, now = new Date()) {
  const s = { ...DEFAULT_SETTINGS, ...(settings || {}) }
  const t = startOfDay(now)
  if (s.pin?.design && (!s.pin.until || startOfDay(new Date(s.pin.until)) >= t) && (s.pin.design === SIMPLE || DESIGNS[s.pin.design])) {
    return { design: s.pin.design, source: 'pin', ctx: contextFor(s.pin.design, null, t) }
  }
  // Dịp lễ cụ thể thắng mùa (Quốc khánh 27/8 – 3/9 thắng Mùa hè).
  const hits = []
  for (const occ of OCCASIONS) {
    const cfg = occasionConfig(s, occ.id)
    if (!cfg.enabled) continue
    for (const y of [t.getFullYear() - 1, t.getFullYear()]) {
      const w = windowOf(occ, y, cfg)
      if (w.from <= t && t <= w.to) hits.push({ occ, cfg, w, y, span: (w.to - w.from) / DAY })
    }
  }
  hits.sort((a, b) => a.span - b.span)
  if (hits.length) {
    const h = hits[0]
    return { design: h.cfg.design, source: 'auto', occasion: h.occ.id, ctx: contextFor(h.cfg.design, h.occ.id, t, h.y) }
  }
  const d = s.default === SIMPLE || DESIGNS[s.default] ? s.default : DEFAULT_SETTINGS.default
  return { design: d, source: 'default', ctx: contextFor(d, null, t) }
}

// Năm cần chúc mừng: năm của lần lễ gần nhất (đang diễn ra hoặc sắp tới) tính từ ngày t.
function holidayYear(designId, t) {
  const occ = OCCASIONS.find(o => o.designs.includes(designId))
  if (!occ) return t.getFullYear()
  const w = nextWindow(occ, { before: BEFORE, after: AFTER }, t)
  return w ? w.year : t.getFullYear()
}

export function contextFor(designId, occasionId, t = new Date(), year) {
  const y = year ?? holidayYear(designId, t)
  let pn = occasionId
  if (designId === 'phu-nu-bo-hoa' && !pn) {
    // Bó hoa dùng cho cả hai ngày: lấy ngày gần nhất phía trước.
    const a = nextWindow(OCCASIONS.find(o => o.id === 'phu-nu-83'), { before: BEFORE, after: AFTER }, t)
    const b = nextWindow(OCCASIONS.find(o => o.id === 'phu-nu-2010'), { before: BEFORE, after: AFTER }, t)
    pn = a && b && b.to < a.to ? 'phu-nu-2010' : 'phu-nu-83'
  }
  return { year: y, occasion: pn }
}

const THU = ['Chủ nhật', 'thứ Hai', 'thứ Ba', 'thứ Tư', 'thứ Năm', 'thứ Sáu', 'thứ Bảy']
const CHI_LINE = {
  'Tý': 'Năm Tý, năm của sự nhanh nhạy và tháo vát.',
  'Sửu': 'Năm Sửu, năm của sự cần cù và bền bỉ.',
  'Dần': 'Năm Dần, năm của sự mạnh mẽ và quyết đoán.',
  'Mão': 'Năm Mão, năm của sự ôn hòa và khéo léo.',
  'Thìn': 'Năm Thìn, năm của khát vọng vươn xa.',
  'Tỵ': 'Năm Tỵ, năm của sự điềm tĩnh và sâu sắc.',
  'Ngọ': 'Năm Ngọ, năm của sự bền bỉ trên chặng đường dài.',
  'Mùi': 'Năm Mùi, năm của sự hiền hòa và bền bỉ.',
  'Thân': 'Năm Thân, năm của sự linh hoạt và sáng tạo.',
  'Dậu': 'Năm Dậu, năm của sự chăm chỉ và đúng hẹn.',
  'Tuất': 'Năm Tuất, năm của sự trung thành và tận tụy.',
  'Hợi': 'Năm Hợi, năm của sự đủ đầy và an vui.'
}

// Thay các chỗ theo năm trong chữ của mẫu: năm, can chi, số năm Quốc khánh, ngày Trung thu.
export function fillText(s, ctx) {
  if (!s || s.indexOf('{') < 0) return s
  const y = ctx.year
  const [td, tm, ty] = lunarToSolar(15, 8, y)
  const tt = new Date(ty, tm - 1, td)
  return s
    .replace(/\{Y\}/g, String(y))
    .replace(/\{CC\}/g, canChi(y))
    .replace(/\{QKN\}/g, String(y - 1945))
    .replace(/\{CHI_LINE\}/g, CHI_LINE[chiOf(y)])
    .replace(/\{TTDATE\}/g, `ngày ${THU[tt.getDay()]} ${td}/${tm}/${ty}`)
    .replace(/\{PN_EYEBROW\}/g, ctx.occasion === 'phu-nu-2010' ? '20/10 · Ngày Phụ nữ Việt Nam' : '8/3 · Ngày Quốc tế Phụ nữ')
}

export const designName = id => id === SIMPLE ? 'Giao diện đơn giản' : DESIGNS[id]?.name || id
export const fmtDay = d => `${d.getDate()}/${d.getMonth() + 1}`
