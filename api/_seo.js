// Dùng chung cho các hàm SEO trên Vercel: đọc thư viện công khai (chỉ nội dung 'public', không gửi token)
// và dựng thẻ <head> + phần tóm tắt tĩnh cho máy tìm kiếm và trình xem trước link (Zalo, Facebook, Slack…).
// Không chứa bí mật: chỉ dùng publishable key giống trình duyệt.

export const SB_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || ''
export const SB_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || ''
export const SITE = 'InvStock'

export const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
export const clip = (s, n = 160) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).replace(/\s+\S*$/, '')}…` : t }
const isNum = v => typeof v === 'number' && Number.isFinite(v)
export const price = v => isNum(v) ? `${Math.round(v).toLocaleString('vi-VN')} đ` : '—'
export const pct = v => isNum(v) ? `${(v * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%` : '—'
export const dateVi = v => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? d.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '' }

export const DECISION_VI = { WATCH: 'Theo dõi', ACCUMULATE: 'Tích lũy', HOLD: 'Nắm giữ', BUY: 'Mua', REDUCE: 'Giảm tỷ trọng', EXIT: 'Bán', AVOID: 'Tránh' }
export const GATE_VI = { PASS: 'Đạt', CAUTION: 'Thận trọng', RESTRICTED: 'Hạn chế', BLOCKED: 'Chặn' }

const cache = new Map()
export const api = (params, ttl = 120000) => fnGet('public-research-library', params, ttl)

// GET một Edge Function công khai (không kèm token người dùng, nên chỉ thấy nội dung công khai).
export async function fnGet(fn, params, ttl = 120000) {
  const key = fn + JSON.stringify(params)
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < ttl) return hit.data
  if (!SB_URL) return null
  const url = new URL(`${SB_URL}/functions/v1/${fn}`)
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000)
    const r = await fetch(url, { headers: { apikey: SB_KEY }, signal: ctl.signal })
    clearTimeout(t)
    const data = r.ok ? await r.json() : null
    const ok = data && data.success ? data : null
    cache.set(key, { at: Date.now(), data: ok })
    return ok
  } catch { return null }
}

export const originOf = req => `${req.headers['x-forwarded-proto'] || 'https'}://${req.headers['x-forwarded-host'] || req.headers.host}`

// Chuỗi văn bản đầu tiên đủ dài trong một khối (dùng làm mô tả).
export function firstText(v, min = 40) {
  if (typeof v === 'string') return v.length >= min ? v : ''
  if (Array.isArray(v)) { for (const x of v) { const t = firstText(x, min); if (t) return t } return '' }
  if (v && typeof v === 'object') { for (const [k, x] of Object.entries(v)) { if (/sha|hash|_id$|^id$|refs/.test(k)) continue; const t = firstText(x, min); if (t) return t } }
  return ''
}
