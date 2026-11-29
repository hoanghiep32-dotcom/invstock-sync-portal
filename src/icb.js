// Phân ngành ICB (Industry Classification Benchmark), cấp 1 (Industry, 2 chữ số) và cấp 2 (Supersector, 4 chữ số).
// Bảng này là bản dự phòng phía giao diện; khi bảng invstock.lib_icb đã có trên máy chủ thì danh sách list trả về
// icb_code cho từng mã và giao diện dùng mã đó. Khi chưa có, giao diện suy ra cấp 1 từ tên ngành tự do của bài.

export const ICB = {
  '10': { vi: 'Công nghệ', en: 'Technology' },
  '1010': { vi: 'Công nghệ', en: 'Technology', parent: '10' },
  '15': { vi: 'Viễn thông', en: 'Telecommunications' },
  '1510': { vi: 'Viễn thông', en: 'Telecommunications', parent: '15' },
  '20': { vi: 'Y tế', en: 'Health Care' },
  '2010': { vi: 'Y tế', en: 'Health Care', parent: '20' },
  '30': { vi: 'Tài chính', en: 'Financials' },
  '3010': { vi: 'Ngân hàng', en: 'Banks', parent: '30' },
  '3020': { vi: 'Dịch vụ tài chính', en: 'Financial Services', parent: '30' },
  '3030': { vi: 'Bảo hiểm', en: 'Insurance', parent: '30' },
  '35': { vi: 'Bất động sản', en: 'Real Estate' },
  '3510': { vi: 'Bất động sản', en: 'Real Estate', parent: '35' },
  '40': { vi: 'Tiêu dùng không thiết yếu', en: 'Consumer Discretionary' },
  '4010': { vi: 'Ô tô và phụ tùng', en: 'Automobiles and Parts', parent: '40' },
  '4020': { vi: 'Sản phẩm và dịch vụ tiêu dùng', en: 'Consumer Products and Services', parent: '40' },
  '4030': { vi: 'Truyền thông', en: 'Media', parent: '40' },
  '4040': { vi: 'Bán lẻ', en: 'Retail', parent: '40' },
  '4050': { vi: 'Du lịch và giải trí', en: 'Travel and Leisure', parent: '40' },
  '45': { vi: 'Tiêu dùng thiết yếu', en: 'Consumer Staples' },
  '4510': { vi: 'Thực phẩm, đồ uống và thuốc lá', en: 'Food, Beverage and Tobacco', parent: '45' },
  '4520': { vi: 'Chăm sóc cá nhân, dược phẩm và tạp hóa', en: 'Personal Care, Drug and Grocery Stores', parent: '45' },
  '50': { vi: 'Công nghiệp', en: 'Industrials' },
  '5010': { vi: 'Xây dựng và vật liệu', en: 'Construction and Materials', parent: '50' },
  '5020': { vi: 'Hàng hóa và dịch vụ công nghiệp', en: 'Industrial Goods and Services', parent: '50' },
  '55': { vi: 'Nguyên vật liệu', en: 'Basic Materials' },
  '5510': { vi: 'Tài nguyên cơ bản', en: 'Basic Resources', parent: '55' },
  '5520': { vi: 'Hóa chất', en: 'Chemicals', parent: '55' },
  '60': { vi: 'Năng lượng', en: 'Energy' },
  '6010': { vi: 'Năng lượng', en: 'Energy', parent: '60' },
  '65': { vi: 'Tiện ích', en: 'Utilities' },
  '6510': { vi: 'Tiện ích', en: 'Utilities', parent: '65' }
}

// Tên ngành tự do (GICS hoặc tiếng Việt) → mã ICB cấp 1. Chỉ dùng khi máy chủ chưa trả icb_code.
const GUESS = [
  [/information technology|technology|cong nghe|software|it services/, '10'],
  [/telecom|communication|vien thong/, '15'],
  [/health|y te|pharma|duoc/, '20'],
  [/bank|ngan hang/, '3010'],
  [/insurance|bao hiem/, '3030'],
  [/broker|securities|chung khoan|financial services/, '3020'],
  [/financ|tai chinh/, '30'],
  [/real estate|bat dong san/, '35'],
  [/consumer discretionary|retail|ban le|khong thiet yeu/, '40'],
  [/consumer staples|food|thuc pham|thiet yeu/, '45'],
  [/industrial|cong nghiep|construction|xay dung/, '50'],
  [/material|steel|thep|chemical|hoa chat|nguyen vat lieu/, '55'],
  [/energy|oil|dau khi|nang luong/, '60'],
  [/utilit|tien ich|dien|power/, '65']
]
const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()

export function icbOf(item) {
  const code = item?.icb_code && ICB[item.icb_code] ? item.icb_code : (GUESS.find(([re]) => re.test(fold(item?.sector))) || [])[1] || ''
  if (!code) return { code: '', industry: '', label: item?.sector || 'Chưa phân ngành', industryLabel: 'Chưa phân ngành' }
  const industry = ICB[code].parent || code
  return { code, industry, label: ICB[code].vi, industryLabel: ICB[industry].vi, supersector: ICB[code].parent ? code : '' }
}

export const icbName = code => ICB[code]?.vi || code
export const icbIndustries = () => Object.keys(ICB).filter(k => k.length === 2)
export const icbChildren = code => Object.keys(ICB).filter(k => ICB[k].parent === code)
