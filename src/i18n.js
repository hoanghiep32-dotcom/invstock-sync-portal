// Bản tiếng Anh: đường dẫn /en/... song song với đường dẫn tiếng Việt, và gọi Edge Function lib-translations.
// Tiếng Việt là bản gốc; trang /en chỉ hiện bản dịch đã được admin duyệt và còn khớp bản gốc hiện tại.
import { useEffect, useState } from 'react'
import { supabase, SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'

export const EN = '/en'
export const isEnPath = p => p === EN || p.startsWith(`${EN}/`) || p.startsWith(`${EN}?`)

// Trang tiếng Việt → trang tiếng Anh tương ứng. Trang chưa có bản tiếng Anh (danh sách, thuật ngữ, dữ liệu…) → /en.
export function enPathFor(viPath) {
  const u = new URL(viPath, 'https://x')
  const p = u.pathname.split('/').filter(Boolean)
  const san = u.searchParams.get('san')
  const qs = san && san.toUpperCase() !== 'HOSE' ? `?san=${encodeURIComponent(san.toUpperCase())}` : ''
  if (p[0] === 'bai-viet' && p[1] && !['chuyen-muc', 'the', 'tim'].includes(p[1])) return `${EN}/bai-viet/${p[1]}`
  if (p[0] === 'bai-viet') return `${EN}/bai-viet`
  if (p[0] === 'co-phieu' && p[1]) {
    const t = decodeURIComponent(p[1]).toUpperCase()
    if (p[2] === 'chuyen-de' && p[3]) return `${EN}/co-phieu/${encodeURIComponent(t)}/chuyen-de/${p[3]}${qs}`
    return `${EN}/co-phieu/${encodeURIComponent(t)}${qs}`
  }
  return EN
}

// Trang tiếng Anh → trang tiếng Việt gốc.
export function viPathFor(enPath) {
  const u = new URL(enPath, 'https://x')
  const rest = u.pathname.replace(/^\/en(?=\/|$)/, '') || '/'
  return rest + u.search
}

const API = `${SUPABASE_URL}/functions/v1/lib-translations`
const cache = new Map()
export async function trApi(params) {
  const key = JSON.stringify(params)
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < 120000) return hit.data
  const url = new URL(API)
  Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== '') url.searchParams.set(k, v) })
  const { data: { session } } = await supabase.auth.getSession()
  const headers = { apikey: SUPABASE_KEY }
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`
  const res = await fetch(url, { headers })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.success) { const e = new Error(data.error || `HTTP ${res.status}`); e.status = res.status; throw e }
  cache.set(key, { data, at: Date.now() })
  return data
}

export function useTr(params, deps) {
  const [s, set] = useState({ data: null, loading: Boolean(params), error: '' })
  useEffect(() => {
    if (!params) { set({ data: null, loading: false, error: '' }); return }
    let on = true
    set(x => ({ data: x.data, loading: true, error: '' }))
    trApi(params).then(d => on && set({ data: d, loading: false, error: '' }))
      .catch(e => on && set({ data: null, loading: false, error: e.status === 404 ? 'not_found' : e.message }))
    return () => { on = false }
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  return s
}

// Danh sách bản tiếng Anh đang hiện (dùng chung một lần gọi cho nút "Đọc bằng tiếng Anh" trên trang tiếng Việt).
export function useEnIndex() {
  return useTr({ action: 'list' }, [])
}
const pathKey = p => { const u = new URL(p, 'https://x'); return decodeURIComponent(u.pathname).toUpperCase() + (u.searchParams.get('san') && u.searchParams.get('san').toUpperCase() !== 'HOSE' ? `?${u.searchParams.get('san').toUpperCase()}` : '') }
export function enItemFor(items, viPath) {
  const k = pathKey(viPath)
  return (items || []).find(i => pathKey(i.path) === k) || null
}

export const dateEn = v => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }) : '' }
