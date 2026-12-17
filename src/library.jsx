import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import './tokens.css'
import './style.css'
import { supabase, SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'
import { countRead } from './readCount.js'
import { GlossaryProvider, GlossaryScope, GlossaryPage, Term, useGlossaryTerms } from './glossary.jsx'
import { ICB, icbOf, icbName, icbChildren } from './icb.js'
import { AccountButton, queuePrefsSync, useAccount, PREFS_EVENT } from './account.jsx'
import { NarrativeBody, narrativeSections, NarrativeRefs, narrativeRefs } from './narrative.jsx'
import { parseNarrative } from '../supabase/functions/_shared/narrative.js'
import ArticlesRoute, { useStockArticles, StockArticles, ArticlesShowcase, HomeSeries, useHomeSeries, seededShuffle, noOrphan } from './articles.jsx'
import EnglishRoutes from './english.jsx'
import { EN, isEnPath, enPathFor, viPathFor } from './i18n.js'
import EnglishLink from './enLink.jsx'
import FactbookTab from './factbook.jsx'
import IntelTab, { IntelHubPage, useIntelAccess } from './intelligence.jsx'
import { SeasonProvider, useSeason, SeasonalHero, SeasonFooter, SeasonMark } from './seasonal/SeasonalHero.jsx'
import './landing.css'

// Thư viện công khai v2 – giao diện đọc.
// Chỉ đọc bản đã xuất bản qua Edge Function public-research-library.

const API = `${SUPABASE_URL}/functions/v1/public-research-library`
// Bài đọc (Research Narrative) đi qua function riêng; tham số _fn: 'narr' chọn function này.
const NARR_API = `${SUPABASE_URL}/functions/v1/lib-narratives`
// Chỉ admin (đã đăng nhập ở trang quản trị cùng trình duyệt) mới thấy phần so sánh nội dung theo khối.
// Kiểm tra một lần mỗi lần tải trang bằng một lệnh chỉ dành cho admin; khách và thành viên không gọi gì thêm.
let adminCheck = null
function checkAdmin() {
  if (!adminCheck) adminCheck = (async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) return false
      const res = await fetch(`${SUPABASE_URL}/functions/v1/lib-research-ops`, { method: 'POST',
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'list', ticker: '-' }) })
      return res.ok
    } catch { return false }
  })()
  return adminCheck
}
function useIsAdmin() {
  const [v, set] = useState(false)
  useEffect(() => { let on = true; checkAdmin().then(x => { if (on) set(x) }); return () => { on = false } }, [])
  return v
}
const READING_PROGRESS_KEY = 'invstock_last_reading_v2'
const READER_SIZE_KEY = 'invstock_reader_size'

const storage = {
  get(key, fallback = null) {
    try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v) } catch { return fallback }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* local storage may be unavailable */ }
  }
}

async function readApi(params) {
  const { _fn, ...rest } = params
  const url = new URL(_fn === 'narr' ? NARR_API : API)
  Object.entries(rest).forEach(([k, v]) => url.searchParams.set(k, v))
  // Người đã đăng nhập gửi kèm token để xem thêm nội dung 'members'.
  const { data: { session } } = await supabase.auth.getSession()
  const headers = { apikey: SUPABASE_KEY }
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`
  const response = await fetch(url, { headers })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || !data.success) throw new Error(data.error || `HTTP ${response.status}`)
  return data
}

// Bộ nhớ đệm trong phiên: chuyển qua lại giữa các tab không phải tải lại bài.
const CACHE_MS = 5 * 60 * 1000
const apiCache = new Map()
const cacheKey = params => JSON.stringify(params)
const cachedData = params => {
  const c = apiCache.get(cacheKey(params))
  return c && Date.now() - c.at < CACHE_MS ? c.data : null
}
function fetchCached(params) {
  const hit = cachedData(params)
  if (hit) return Promise.resolve(hit)
  return readApi(params).then(data => { apiCache.set(cacheKey(params), { data, at: Date.now() }); return data })
}

// params = null: chưa cần gọi (ví dụ chưa biết id), trả trạng thái rỗng.
function useApi(params, deps) {
  const [state, setState] = useState(() => {
    if (!params) return { data: null, loading: false, error: '' }
    const hit = cachedData(params)
    return hit ? { data: hit, loading: false, error: '' } : { data: null, loading: true, error: '' }
  })
  useEffect(() => {
    let active = true
    if (!params) { setState({ data: null, loading: false, error: '' }); return }
    const hit = cachedData(params)
    if (hit) { setState({ data: hit, loading: false, error: '' }); return }
    setState({ data: null, loading: true, error: '' })
    fetchCached(params)
      .then(data => { if (active) setState({ data, loading: false, error: '' }) })
      .catch(err => { if (active) setState({ data: null, loading: false, error: err.message }) })
    return () => { active = false }
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  return state
}

/* ---------- Điều hướng trong thư viện (không tải lại trang) ---------- */

const NAV_EVENT = 'rl:navigate'
const currentPath = () => window.location.pathname + window.location.search

function navigate(to, { replace = false } = {}) {
  if (to === currentPath() + window.location.hash) return
  window.history[replace ? 'replaceState' : 'pushState'](null, '', to)
  window.dispatchEvent(new Event(NAV_EVENT))
}

function useLocationPath() {
  const [path, setPath] = useState(currentPath)
  useEffect(() => {
    const on = () => setPath(currentPath())
    window.addEventListener('popstate', on)
    window.addEventListener(NAV_EVENT, on)
    return () => { window.removeEventListener('popstate', on); window.removeEventListener(NAV_EVENT, on) }
  }, [])
  return path
}

// Bắt các liên kết nội bộ để mở bài ngay trong thư viện. /admin vẫn tải trang bình thường;
// Ctrl/⌘ + click hoặc chuột giữa vẫn mở tab trình duyệt mới như thường.
function useLinkInterceptor() {
  useEffect(() => {
    const onClick = e => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = e.target.closest?.('a[href]')
      if (!a || a.target || a.hasAttribute('download')) return
      const href = a.getAttribute('href')
      if (!href || href.startsWith('#')) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin || url.pathname.startsWith('/admin') || url.pathname.startsWith('/api/')) return
      if (url.pathname + url.search === currentPath() && url.hash) return
      e.preventDefault()
      navigate(url.pathname + url.search + url.hash)
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [])
}

/* ---------- Nhớ vị trí đọc của từng trang ---------- */

const SCROLL_KEY = 'invstock_scroll_v1'
const scrollState = { key: null, ready: false }

function saveScroll(key, y) {
  const map = storage.get(SCROLL_KEY, {}) || {}
  map[key] = { y: Math.round(y), at: Date.now() }
  const keys = Object.keys(map).sort((a, b) => (map[b].at || 0) - (map[a].at || 0))
  keys.slice(40).forEach(k => { delete map[k] })
  storage.set(SCROLL_KEY, map)
}

function useScrollSaver() {
  useEffect(() => {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual'
    let timer = 0
    const on = () => {
      if (!scrollState.ready || timer) return
      const key = scrollState.key
      timer = setTimeout(() => { timer = 0; if (scrollState.ready && scrollState.key === key) saveScroll(key, window.scrollY) }, 200)
    }
    window.addEventListener('scroll', on, { passive: true })
    return () => { clearTimeout(timer); window.removeEventListener('scroll', on) }
  }, [])
}

// Trang gọi hook này với khóa riêng; khi nội dung sẵn sàng sẽ cuộn về chỗ đang đọc dở.
function useScrollMemory(key, ready) {
  useLayoutEffect(() => {
    scrollState.key = key; scrollState.ready = false
    if (!window.location.hash) window.scrollTo(0, 0)
  }, [key])
  useEffect(() => {
    if (!ready || scrollState.key !== key) return
    const hash = decodeURIComponent(window.location.hash.slice(1))
    const saved = (storage.get(SCROLL_KEY, {}) || {})[key]
    requestAnimationFrame(() => {
      if (hash && document.getElementById(hash)) document.getElementById(hash).scrollIntoView()
      else window.scrollTo({ top: Number(saved?.y) || 0, behavior: 'instant' })
      scrollState.ready = true
    })
  }, [key, ready])
}

/* ---------- Tab bài đang mở (lưu trong trình duyệt) ---------- */

const LIB = '/thu-vien' // trang thư viện đầy đủ (lọc, thẻ, bảng); trang chủ / là trang giới thiệu hai phần
const TABS_KEY = 'invstock_tabs_v1'
const TABS_EVENT = 'rl:tabs'
const MAX_TABS = 8

// Đổi địa chỉ cũ (/research/FPT?exchange=HOSE&tab=...) sang dạng mới; địa chỉ khác giữ nguyên.
function modernPath(path) {
  const m = /^\/research\/([^/?#]+)(?:\/(r|n)\/([0-9a-f-]{36}))?(\?[^#]*)?/i.exec(path)
  if (!m) return path
  const q = new URLSearchParams(m[4] || '')
  const item = { ticker: decodeURIComponent(m[1]).toUpperCase(), exchange: (q.get('exchange') || 'HOSE').toUpperCase() }
  if (m[2]) return (m[2].toLowerCase() === 'r' ? recordHref : noteHref)(item, m[3].toLowerCase())
  const tab = LEGACY_TABS[q.get('tab')] || q.get('tab')
  const href = profileHref(item, PROFILE_TABS.some(t => t.id === tab) ? tab : '')
  return q.get('so-sanh') ? withParam(href, 'so-sanh', q.get('so-sanh')) : href
}

function readTabs() {
  const v = storage.get(TABS_KEY, null) || {}
  return {
    tabs: Array.isArray(v.tabs) ? v.tabs.filter(t => t && typeof t.path === 'string' && t.path.startsWith('/')).map(t => ({ ...t, path: withoutProfileTab(modernPath(t.path)) })) : [],
    home: typeof v.home === 'string' && v.home.startsWith('/') && v.home !== '/' ? v.home : LIB,
    last: typeof v.last === 'string' && v.last.startsWith('/') ? modernPath(v.last) : '/'
  }
}
function writeTabs(next) {
  storage.set(TABS_KEY, next)
  window.dispatchEvent(new Event(TABS_EVENT))
}
function patchTabs(patch) {
  const s = readTabs()
  if (Object.entries(patch).every(([k, v]) => s[k] === v)) return
  writeTabs({ ...s, ...patch })
}
function upsertTab(tab) {
  const s = readTabs()
  const i = s.tabs.findIndex(t => t.path === tab.path)
  if (i >= 0) {
    const merged = { ...s.tabs[i], ...tab }
    if (JSON.stringify(merged) === JSON.stringify(s.tabs[i])) return
    s.tabs[i] = merged
  } else {
    s.tabs.push(tab)
    while (s.tabs.length > MAX_TABS) {
      const drop = s.tabs.findIndex(t => t.path !== currentPath())
      s.tabs.splice(drop < 0 ? 0 : drop, 1)
    }
  }
  writeTabs(s)
}
function closeTab(path) {
  const s = readTabs()
  const i = s.tabs.findIndex(t => t.path === path)
  if (i < 0) return
  s.tabs.splice(i, 1)
  writeTabs(s)
  if (path === currentPath()) navigate((s.tabs[i] || s.tabs[i - 1])?.path || '/')
}
function useTabs() {
  const [state, setState] = useState(readTabs)
  useEffect(() => {
    const on = () => setState(readTabs())
    const onStorage = e => { if (e.key === TABS_KEY) on() }
    window.addEventListener(TABS_EVENT, on)
    window.addEventListener('storage', onStorage)
    return () => { window.removeEventListener(TABS_EVENT, on); window.removeEventListener('storage', onStorage) }
  }, [])
  return state
}

/* ---------- Định dạng ---------- */

const isNum = v => typeof v === 'number' && Number.isFinite(v)
const dateText = v => {
  if (!v) return '—'
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('vi-VN')
}
const num = (v, digits = 2) => isNum(v) ? v.toLocaleString('vi-VN', { maximumFractionDigits: digits }) : '—'
const price = v => isNum(v) ? Math.round(v).toLocaleString('vi-VN') : '—'
const pct = v => isNum(v) ? `${(v * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%` : '—'
const score = v => isNum(v) ? v.toLocaleString('vi-VN', { maximumFractionDigits: 1 }) : '—'
const titleCase = key => String(key).replace(/_/g, ' ').replace(/\b\w/g, s => s.toUpperCase())
const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()

/* ---------- Nhãn tiếng Việt ---------- */

export const DECISION = {
  WATCH: { vi: 'Theo dõi', tone: 'blue' },
  ACCUMULATE: { vi: 'Tích lũy', tone: 'green' },
  HOLD: { vi: 'Nắm giữ', tone: 'teal' },
  'TAKE PROFIT': { vi: 'Chốt lời', tone: 'amber' },
  'EXIT/RE-EVALUATE': { vi: 'Thoát / đánh giá lại', tone: 'red' }
}
export const GATE = {
  PASS: { vi: 'Đạt', tone: 'green' },
  CAUTION: { vi: 'Thận trọng', tone: 'amber' },
  RESTRICTED: { vi: 'Hạn chế', tone: 'orange' },
  BLOCKED: { vi: 'Bị chặn', tone: 'red' }
}
const THESIS = {
  STRENGTHENING: { vi: 'Đang mạnh lên', tone: 'green' },
  INTACT: { vi: 'Giữ nguyên', tone: 'blue' },
  WEAKENING: { vi: 'Đang yếu đi', tone: 'amber' },
  INVALIDATED: { vi: 'Mất hiệu lực', tone: 'red' }
}
const LEVEL = {
  LOW: { vi: 'Thấp', tone: 'green' },
  MEDIUM: { vi: 'Trung bình', tone: 'amber' },
  HIGH: { vi: 'Cao', tone: 'orange' },
  CRITICAL: { vi: 'Nghiêm trọng', tone: 'red' },
  UNKNOWN: { vi: 'Chưa rõ', tone: 'gray' }
}
const CONFIDENCE = { HIGH: { vi: 'Cao', tone: 'green' }, MEDIUM: { vi: 'Trung bình', tone: 'amber' }, LOW: { vi: 'Thấp', tone: 'orange' } }
const CLASSIFICATION = { REPORTED: 'Công bố', CALCULATED: 'Tính toán', ESTIMATED: 'Ước tính', FORECAST: 'Dự phóng', ASSUMPTION: 'Giả định', UNAVAILABLE: 'Không có' }
const DISPOSITION = {
  RANKED: { vi: 'Xếp hạng', tone: 'green' },
  PROVISIONAL: { vi: 'Tạm thời', tone: 'amber' },
  EXCLUDED: { vi: 'Loại', tone: 'red' },
  NOT_CHECKED: { vi: 'Chưa kiểm tra', tone: 'gray' }
}
const GROUP = { business: 'Kinh doanh', financial: 'Tài chính', governance: 'Quản trị', valuation: 'Định giá', timing: 'Thời điểm' }
export const MODULES = {
  executive_summary: 'Tóm tắt điều hành',
  company_intelligence: 'Hiểu doanh nghiệp',
  industry_macro: 'Ngành và vĩ mô',
  competitive_advantage: 'Lợi thế cạnh tranh',
  financial_performance: 'Kết quả tài chính',
  financial_forensics: 'Soi chất lượng BCTC',
  debt_liquidity: 'Nợ và thanh khoản',
  ownership_governance: 'Sở hữu và quản trị',
  assets_projects: 'Tài sản và dự án',
  growth_forecast: 'Dự phóng tăng trưởng',
  valuation_engine: 'Mô hình định giá',
  catalysts_expectations: 'Catalyst và kỳ vọng',
  scorecard_risk: 'Scorecard và rủi ro',
  decision_monitoring: 'Quyết định và theo dõi'
}
const COMMITTEE = {
  equity: 'Chuyên gia cổ phiếu',
  forensic: 'Soi số liệu',
  valuation: 'Định giá',
  market: 'Thị trường',
  risk: 'Quản trị rủi ro',
  portfolio: 'Quản lý danh mục'
}

function Badge({ map, value, code = false, className = '' }) {
  if (!value) return <span className="rl-badge tone-gray">—</span>
  const m = map[value]
  return <span className={`rl-badge tone-${m?.tone || 'gray'} ${className}`} title={value}>
    {m?.vi || value}{code && m && m.vi !== value ? <small>{value}</small> : null}
  </span>
}

/* ---------- Nguồn tham khảo ---------- */

const SourcesContext = createContext({})
// Tiền tố id để một bài có thể hiển thị nhiều lần trên cùng trang (chế độ so sánh).
const IdPrefix = createContext('')

function Refs({ ids }) {
  const sources = useContext(SourcesContext)
  const prefix = useContext(IdPrefix)
  if (!ids?.length) return null
  return <span className="rl-refs">{ids.map(id => (
    <a key={id} href={`#${prefix}src-${id}`} className="rl-ref" title={sources[id]?.title || id}>{id}</a>
  ))}</span>
}

function Gaps({ items, title = 'Còn thiếu' }) {
  if (!items?.length) return null
  return <div className="rl-gaps"><strong>{title}</strong><ul>{items.map((g, i) => <li key={i}><Term>{g}</Term></li>)}</ul></div>
}

/* ---------- Khung trang ---------- */

// Logo InvStock (ruy băng chữ S + dấu tích, vẽ lại vector từ InvStock_Brand_Kit). Ở trang chủ, lần đầu mở trong phiên, logo tự vẽ một lần.
const MARK_V = 'M752 853 L559 1023 L1024 1484 L1528 984'
const MARK_S = 'M1342 882 L1024 564 L869 716 L1177 1023 L1024 1177 L828 982'
function BrandMark() {
  const [draw] = useState(() => {
    try {
      if (window.location.pathname !== '/' || sessionStorage.getItem('invstock_logo_drawn')) return false
      sessionStorage.setItem('invstock_logo_drawn', '1'); return true
    } catch { return false }
  })
  return <svg className={`rl-brand-mark${draw ? ' draw' : ''}`} viewBox="470 470 1130 1130" width="32" height="32" aria-hidden="true">
    <g fill="none" strokeLinejoin="miter" strokeWidth="108"><path d={MARK_V} stroke="#52B7A5" pathLength="100" /><path d={MARK_S} stroke="#F4F4F4" pathLength="100" /></g>
  </svg>
}

// Chiều cao thật của thanh trên cùng (kể cả hàng tab) ghi vào --rl-head để mục lục dính và điểm nhảy tới mục
// luôn nằm ngay dưới thanh, không bị che mất phần trên.
function useHeadHeight(ref) {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const set = () => document.documentElement.style.setProperty('--rl-head', `${Math.round(el.getBoundingClientRect().height)}px`)
    set()
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(set) : null
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [ref])
}

// Nút chuyển ngôn ngữ: trang tiếng Việt ↔ trang /en tương ứng (trang /en tự báo khi chưa có bản tiếng Anh).
function LangSwitch() {
  const here = currentPath()
  const en = isEnPath(here)
  const vi = en ? viPathFor(here) : here
  const enHref = en ? here : enPathFor(here)
  return <span className="rl-lang" role="group" aria-label="Ngôn ngữ / Language">
    <a href={vi} hrefLang="vi" lang="vi" className={en ? '' : 'on'} aria-current={en ? undefined : 'true'} title="Tiếng Việt">VI</a>
    <a href={enHref} hrefLang="en" lang="en" className={en ? 'on' : ''} aria-current={en ? 'true' : undefined} title="English">EN</a>
  </span>
}

function TopBar({ children, progress, lang }) {
  const ref = useRef(null)
  const intel = useIntelAccess()
  useHeadHeight(ref)
  return <header className="rl-topbar" ref={ref}>
    <div className="rl-topbar-inner">
      <a className="rl-brand" href="/" aria-label="Trang chủ InvStock Tracker">
        <BrandMark />
        <span className="rl-brand-text"><strong>InvStock</strong><em>Tracker</em></span>
      </a>
      <div className="rl-topbar-mid">{children}</div>
      <nav className="rl-topbar-nav">{lang === 'en'
        ? <><a href={EN}>English</a><a href={LIB} lang="vi">Stock Tracker</a><a href="/bai-viet" lang="vi">Bài viết</a></>
        : <><a href={LIB}>Stock Tracker</a><a href="/bai-viet">Bài viết</a><a href="/thuat-ngu">Thuật ngữ</a>{intel.can_view && <a href="/intelligence">Intelligence</a>}<a href="/admin" className="rl-nav-admin">Admin</a></>}
        <LangSwitch />
        <button type="button" className="rl-find rl-icon-btn" onClick={openPalette} title="Tìm kiếm (Ctrl/⌘ K)" aria-label="Tìm kiếm"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg></button>
        <ThemeToggle /><AccountButton /></nav>
    </div>
    <TabStrip />
    {progress !== undefined && <div className="rl-progress" style={{ transform: `scaleX(${progress})` }} />}
  </header>
}

const DocIcon = () => <svg className="rl-tab-doc" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.5h7l4 4V20.5H7z" /><path d="M14 3.5v4h4M9.5 12h6M9.5 15.5h6" /></svg>
const HomeIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11.5 12 5l8 6.5" /><path d="M6.5 10v9h11v-9" /></svg>

// Hàng tab: Thư viện luôn ở đầu, sau đó là các bài đang mở. Đóng tab không xóa bài, chỉ bỏ khỏi hàng.
// Tab hồ sơ (Tổng quan / Lịch sử…) vẫn thuộc cùng một tab bài đang mở.
const withoutProfileTab = path => path.replace(/^(\/co-phieu\/[^/?]+)\/(phien-ban|chuyen-de)(?=$|\?)/, '$1').replace(/[?&]so-sanh=[0-9-]+/, '').replace(/^([^?]*)&/, '$1?')

function TabStrip() {
  const { tabs } = useTabs()
  const here = withoutProfileTab(currentPath())
  const onCompare = window.location.pathname === '/compare'
  const research = tabs.filter(t => t.kind === 'research' && t.ticker)
  const stripRef = useRef(null)
  useEffect(() => {
    const el = stripRef.current?.querySelector('.rl-tab.active')
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [here, tabs.length])
  if (!tabs.length && !onCompare) return null
  const isHome = !tabs.some(t => t.path === here) && !onCompare
  return <div className="rl-tabstrip">
    <div className="rl-tabstrip-inner" ref={stripRef} role="tablist" aria-label="Bài đang mở">
      <a href="/" className={`rl-tab rl-tab-home ${isHome ? 'active' : ''}`} role="tab" aria-selected={isHome} title="Trang chủ"><HomeIcon /><span>Trang chủ</span></a>
      {tabs.map(t => <div key={t.path} className={`rl-tab ${t.path === here ? 'active' : ''}`} role="tab" aria-selected={t.path === here}
        onAuxClick={e => { if (e.button === 1) { e.preventDefault(); closeTab(t.path) } }}>
        <a href={t.path} title={[t.title, t.sub].filter(Boolean).join(' · ')}>
          {t.kind === 'article' ? <><DocIcon /><span className="rl-tab-art">{t.title}</span></> : <><b>{t.title}</b>{t.sub && <span>{t.sub}</span>}</>}
        </a>
        <button type="button" onClick={() => closeTab(t.path)} aria-label={`Đóng ${t.title}`} title="Đóng tab">×</button>
      </div>)}
      {(research.length >= 2 || onCompare) && <a href={compareHref(research.slice(-3))} className={`rl-tab rl-tab-compare ${onCompare ? 'active' : ''}`} role="tab" aria-selected={onCompare}
        title="So sánh các bài đang mở"><span aria-hidden="true">⇆</span><span>So sánh</span></a>}
    </div>
  </div>
}

function Footer({ lang }) {
  const theme = useSeason()
  if (theme && lang !== 'en') return <SeasonFooter theme={theme}>
    Nội dung chỉ phục vụ nghiên cứu và tham khảo, không phải khuyến nghị mua bán chứng khoán. · <a href="/api/v1">API công khai</a>
  </SeasonFooter>
  if (lang === 'en') return <footer className="rl-footer" lang="en">
    InvStock Tracker · For research and reference only; not a recommendation to buy or sell securities. Vietnamese is the original language of this library.
  </footer>
  return <footer className="rl-footer">
    InvStock Tracker · Nội dung chỉ phục vụ nghiên cứu và tham khảo, không phải khuyến nghị mua bán chứng khoán. · <a href="/api/v1">API công khai</a>
  </footer>
}

function Empty({ children, tone = '' }) {
  return <div className={`rl-empty ${tone}`}>{children}</div>
}

function Skeleton({ rows = 3 }) {
  return <div className="rl-skeleton">{Array.from({ length: rows }, (_, i) => <div key={i} />)}</div>
}

/* ---------- Trang chủ ---------- */

const SORTS = {
  recent: { label: 'Mới công bố', fn: (a, b) => String(b.published_at || '').localeCompare(String(a.published_at || '')) },
  score: { label: 'Điểm cao nhất', fn: (a, b) => (b.official_total ?? b.normalized_score ?? -1) - (a.official_total ?? a.normalized_score ?? -1) },
  mos: { label: 'MOS cao nhất', fn: (a, b) => (b.mos ?? -9) - (a.mos ?? -9) },
  ticker: { label: 'Mã A → Z', fn: (a, b) => String(a.ticker).localeCompare(String(b.ticker)) }
}

function readQuery() {
  const q = new URLSearchParams(window.location.search)
  return {
    tab: q.get('tab') === 'screening' ? 'screening' : 'research',
    q: q.get('q') || '',
    decision: q.get('decision') || '',
    gate: q.get('gate') || '',
    sector: q.get('sector') || '',
    watch: q.get('theo-doi') === '1',
    narr: q.get('bai-doc') === '1',
    minScore: /^\d{1,3}$/.test(q.get('diem') || '') ? q.get('diem') : '',
    minMos: /^-?\d{1,3}$/.test(q.get('mos') || '') ? q.get('mos') : '',
    sort: SORTS[q.get('sort')] ? q.get('sort') : 'recent',
    view: ['table', 'sector'].includes(q.get('view')) ? q.get('view') : 'cards'
  }
}

function writeQuery(state) {
  const q = new URLSearchParams()
  if (state.tab !== 'research') q.set('tab', state.tab)
  if (state.q) q.set('q', state.q)
  if (state.decision) q.set('decision', state.decision)
  if (state.gate) q.set('gate', state.gate)
  if (state.sector) q.set('sector', state.sector)
  if (state.watch) q.set('theo-doi', '1')
  if (state.narr) q.set('bai-doc', '1')
  if (state.minScore) q.set('diem', state.minScore)
  if (state.minMos) q.set('mos', state.minMos)
  if (state.sort !== 'recent') q.set('sort', state.sort)
  if (state.view !== 'cards') q.set('view', state.view)
  const s = q.toString()
  const path = s ? `${LIB}?${s}` : LIB
  if (path !== currentPath()) window.history.replaceState(null, '', path)
  patchTabs({ home: path, last: path })
}

// Địa chỉ dễ đọc (đợt 3): /co-phieu/FPT, /co-phieu/FPT/phien-ban, /co-phieu/FPT/ban/<id>, /co-phieu/FPT/chuyen-de/<id>.
// Sàn HOSE là mặc định; mã sàn khác thêm ?san=HNX. Địa chỉ cũ /research/... vẫn mở được và tự chuyển sang dạng mới.
const stockBase = item => `/co-phieu/${encodeURIComponent(String(item.ticker).toUpperCase())}`
const sanQuery = item => (item.exchange || 'HOSE').toUpperCase() === 'HOSE' ? '' : `?san=${encodeURIComponent(item.exchange.toUpperCase())}`
const withParam = (href, k, v) => `${href}${href.includes('?') ? '&' : '?'}${k}=${v}`
const researchHref = item => stockBase(item) + sanQuery(item)
const screeningHref = item => `/screening/${encodeURIComponent(item.lineage_key)}`
const compareHref = items => `/compare?items=${items.map(i => `${i.ticker}.${i.exchange || 'HOSE'}`).join(',')}`
const researchTab = (item, company) => ({ path: researchHref(item), kind: 'research', ticker: item.ticker, exchange: item.exchange || 'HOSE', title: item.ticker, sub: company || item.company || 'Full Research' })

// Danh sách theo dõi: lưu trong trình duyệt; đã đăng nhập thì đồng bộ theo tài khoản (account.jsx). Đồng bộ giữa các tab qua sự kiện storage.
const WATCH_KEY = 'invstock_watch_v1'
const watchId = item => `${item.ticker}:${item.exchange || 'HOSE'}`
const watchListeners = new Set()
function readWatch() { const v = storage.get(WATCH_KEY, []); return Array.isArray(v) ? v : [] }
function toggleWatch(item) {
  const id = watchId(item), cur = readWatch()
  storage.set(WATCH_KEY, cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id])
  watchListeners.forEach(fn => fn())
  queuePrefsSync()
}
function useWatch() {
  const [list, setList] = useState(readWatch)
  useEffect(() => {
    const fn = () => setList(readWatch())
    const onStorage = e => { if (e.key === WATCH_KEY) fn() }
    watchListeners.add(fn); window.addEventListener('storage', onStorage); window.addEventListener(PREFS_EVENT, fn)
    return () => { watchListeners.delete(fn); window.removeEventListener('storage', onStorage); window.removeEventListener(PREFS_EVENT, fn) }
  }, [])
  return useMemo(() => new Set(list), [list])
}
function StarButton({ item }) {
  const watched = useWatch().has(watchId(item))
  const theme = useSeason()
  return <button type="button" className={`rl-star ${watched ? 'on' : ''}${theme ? ' rl-star-season' : ''}`} aria-pressed={watched}
    title={watched ? 'Bỏ khỏi danh sách theo dõi' : 'Thêm vào danh sách theo dõi'}
    onClick={e => { e.preventDefault(); e.stopPropagation(); toggleWatch(item) }}>
    {theme ? <SeasonMark theme={theme} /> : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.5 2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" /></svg>}
    <span className="rl-sr">{watched ? 'Đang theo dõi' : 'Theo dõi'}</span>
  </button>
}

// Bộ lọc đã lưu: tên + chuỗi truy vấn, lưu trong trình duyệt.
const SAVED_KEY = 'invstock_saved_filters_v1'
// Ô lọc dạng viên thuốc: chiều rộng ô chọn theo đúng chữ đang chọn (chữ ẩn làm thước, select phủ lên trên).
function PillSelect({ label, value, onChange, options }) {
  const current = (options.find(([k]) => k === value) || options[0])?.[1] || ''
  return <label className="rl-pill"><span>{label}</span>
    <span className="rl-pill-val"><span className="rl-pill-sizer" aria-hidden="true">{current}</span>
      <select value={value} onChange={e => onChange(e.target.value)} aria-label={label}>{options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></span></label>
}
// Ba kiểu hiển thị danh sách: icon cùng khung 20×20, nét 1.6 để cân nhau.
const VIEW_MODES = [
  ['cards', 'Dạng thẻ', <><rect x="3" y="3" width="5.5" height="5.5" rx="1.2" /><rect x="11.5" y="3" width="5.5" height="5.5" rx="1.2" /><rect x="3" y="11.5" width="5.5" height="5.5" rx="1.2" /><rect x="11.5" y="11.5" width="5.5" height="5.5" rx="1.2" /></>],
  ['table', 'Dạng danh sách', <><path d="M3.5 5h13M3.5 10h13M3.5 15h13" /></>],
  ['sector', 'Theo ngành', <><rect x="3" y="3" width="14" height="4" rx="1.2" /><path d="M6 11h11M6 15h11M3.5 11h.01M3.5 15h.01" /></>]
]
const FILTER_KEYS = ['q', 'decision', 'gate', 'sector', 'watch', 'narr', 'minScore', 'minMos']
function filterSummary(f) {
  const parts = []
  if (f.watch) parts.push('đang theo dõi')
  if (f.narr) parts.push('có bài đọc')
  if (f.decision) parts.push(DECISION[f.decision]?.vi || f.decision)
  if (f.gate) parts.push(`rủi ro ${GATE[f.gate]?.vi || f.gate}`)
  if (f.sector) parts.push(ICB[f.sector]?.vi || f.sector)
  if (f.minScore) parts.push(`điểm ≥ ${f.minScore}`)
  if (f.minMos) parts.push(`biên an toàn ≥ ${f.minMos}%`)
  if (f.q) parts.push(`"${f.q}"`)
  return parts.join(', ')
}
function SavedFilters({ f, set }) {
  const [saved, setSaved] = useState(() => { const v = storage.get(SAVED_KEY, []); return Array.isArray(v) ? v : [] })
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const persist = next => { setSaved(next); storage.set(SAVED_KEY, next); queuePrefsSync() }
  useEffect(() => {
    const on = () => { const v = storage.get(SAVED_KEY, []); setSaved(Array.isArray(v) ? v : []) }
    window.addEventListener(PREFS_EVENT, on)
    return () => window.removeEventListener(PREFS_EVENT, on)
  }, [])
  const active = FILTER_KEYS.some(k => f[k])
  const same = s => FILTER_KEYS.every(k => (s.filter[k] || '') === (f[k] || ''))
  const save = e => {
    e.preventDefault()
    const n = name.trim() || filterSummary(f)
    persist([...saved.filter(s => s.name !== n), { name: n, filter: Object.fromEntries(FILTER_KEYS.map(k => [k, f[k]])) }])
    setNaming(false); setName('')
  }
  if (!saved.length && !active) return null
  return <div className="rl-saved" aria-label="Bộ lọc đã lưu">
    {saved.length > 0 && <span className="rl-saved-label">Bộ lọc của bạn</span>}
    {saved.map(s => <span key={s.name} className={`rl-saved-chip ${same(s) ? 'active' : ''}`}>
      <button type="button" onClick={() => set({ ...Object.fromEntries(FILTER_KEYS.map(k => [k, k === 'watch' ? false : ''])), ...s.filter })} title={filterSummary(s.filter)}>{s.name}</button>
      <button type="button" className="x" onClick={() => persist(saved.filter(x => x !== s))} aria-label={`Xóa bộ lọc ${s.name}`} title="Xóa bộ lọc này">×</button>
    </span>)}
    {active && !saved.some(same) && (naming
      ? <form className="rl-saved-form" onSubmit={save}>
        <input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder={filterSummary(f)} aria-label="Tên bộ lọc" maxLength={40}
          onKeyDown={e => { if (e.key === 'Escape') setNaming(false) }} />
        <button type="submit" className="rl-link">Lưu</button><button type="button" className="rl-link" onClick={() => setNaming(false)}>Hủy</button>
      </form>
      : <button type="button" className="rl-link" onClick={() => setNaming(true)}>+ Lưu bộ lọc này</button>)}
  </div>
}

// Nút mở bài vào tab mà không rời trang hiện tại, để gom 2–3 bài rồi đọc/so sánh.
function OpenTabButton({ item, compact = false }) {
  const { tabs } = useTabs()
  const open = tabs.some(t => t.path === researchHref(item))
  return <button type="button" className={`rl-open-tab ${open ? 'is-open' : ''} ${compact ? 'compact' : ''}`}
    title={open ? 'Bài này đang mở trong tab' : 'Mở trong tab, vẫn ở lại trang này'}
    onClick={e => { e.preventDefault(); e.stopPropagation(); if (!open) upsertTab(researchTab(item)) }}>
    {open ? '✓ Đang mở' : '+ Mở tab'}
  </button>
}

// Độ tươi dữ liệu theo ngày cutoff: quá 1 quý thì nhắc, quá 2 quý thì cần cập nhật. Vừa công bố trong 14 ngày thì báo mới.
const DAY = 86400000
function freshness(item) {
  const age = item.cutoff ? (Date.now() - new Date(item.cutoff).getTime()) / DAY : null
  const sincePub = item.published_at ? (Date.now() - new Date(item.published_at).getTime()) / DAY : null
  if (isNum(age) && age > 190) return { tone: 'orange', vi: 'Cần cập nhật', tip: `Dữ liệu đã ${Math.round(age)} ngày, quá 2 quý báo cáo` }
  if (isNum(age) && age > 100) return { tone: 'amber', vi: 'Dữ liệu hơn 1 quý', tip: `Dữ liệu đã ${Math.round(age)} ngày` }
  if (isNum(sincePub) && sincePub <= 14) return { tone: 'blue', vi: item.previous ? 'Mới cập nhật' : 'Mới công bố', tip: `Công bố ${dateText(item.published_at)}` }
  return null
}
function FreshTag({ item }) {
  const f = freshness(item)
  return f ? <span className={`rl-badge tone-${f.tone} rl-fresh`} title={f.tip}>{f.vi}</span> : null
}
// Mũi tên thay đổi so với bản liền trước (list trả kèm previous khi mã đã có bản lịch sử).
function Delta({ item, value, kind = 'rel' }) {
  const prev = item.previous
  if (!prev) return null
  const a = value(prev), b = value(item)
  if (!isNum(a) || !isNum(b) || a === b) return null
  const up = b > a
  const text = kind === 'rel' ? `${up ? '+' : ''}${((b / a - 1) * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`
    : kind === 'pp' ? `${up ? '+' : ''}${((b - a) * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} đ%`
    : `${up ? '+' : ''}${(b - a).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}`
  return <small className={`rl-delta ${up ? 'up' : 'down'}`} title={`So với R${prev.revision}`}>{up ? '▲' : '▼'} {text}</small>
}
const scoreOf = d => d.official_total ?? d.normalized_score
function CardChange({ item }) {
  const prev = item.previous
  if (!prev) return null
  const parts = []
  if (prev.decision_status !== item.decision_status) parts.push(<span key="d">kết luận <Badge map={DECISION} value={prev.decision_status} /> → <Badge map={DECISION} value={item.decision_status} /></span>)
  if (prev.risk_gate !== item.risk_gate) parts.push(<span key="g">mức rủi ro <Badge map={GATE} value={prev.risk_gate} /> → <Badge map={GATE} value={item.risk_gate} /></span>)
  if (isNum(scoreOf(prev)) && isNum(scoreOf(item)) && scoreOf(prev) !== scoreOf(item)) parts.push(<span key="s">điểm <Delta item={item} value={scoreOf} kind="abs" /></span>)
  return <div className="rl-card-change">So với R{prev.revision}: {parts.length ? parts : <span className="rl-muted">kết luận và điểm giữ nguyên</span>}</div>
}

function ScoreMeter({ value, provisional }) {
  const v = isNum(value) ? Math.max(0, Math.min(100, value)) : null
  return <div className="rl-meter" title={provisional ? 'Điểm tạm: chưa đủ coverage để thành điểm chính thức' : 'Điểm chính thức'}>
    <div className="rl-meter-top"><span>Điểm chất lượng</span><b>{score(value)}<small>/100</small>{provisional && v !== null && <em>tạm</em>}</b></div>
    <div className="rl-meter-bar"><i style={{ width: `${v ?? 0}%` }} className={provisional ? 'provisional' : ''} /></div>
  </div>
}

/* ---------- Giá thị trường mới nhất (API công khai không chính thức, cập nhật sau giờ đóng cửa) ---------- */

const PRICES_API = `${SUPABASE_URL}/functions/v1/market-prices?action=latest`
const HISTORY_API = `${SUPABASE_URL}/functions/v1/market-prices?action=history`
const PROVIDER_VI = { vndirect_public: 'VNDirect', vietcap_public: 'Vietcap', dnse_public: 'DNSE' }
let pricesPromise = null
const loadPrices = () => (pricesPromise ??= fetch(PRICES_API, { headers: { apikey: SUPABASE_KEY } })
  .then(r => r.ok ? r.json() : null).then(d => d?.success ? d : null).catch(() => null))

// Không có giá (hàm chưa bật, lỗi mạng) thì trả null và giao diện giữ nguyên như cũ.
function useMarketPrice(ticker) {
  const [d, setD] = useState(null)
  useEffect(() => { let on = true; loadPrices().then(x => { if (on) setD(x) }); return () => { on = false } }, [])
  const q = d?.prices?.[String(ticker || '').toUpperCase()]
  return q && isNum(q.close) ? { ...q, updated_at: d.updated_at } : null
}

// Chuỗi giá 3 tháng của mọi mã cho biểu đồ mini ở trang chủ (một lần gọi cho cả trang).
const SPARK_API = `${SUPABASE_URL}/functions/v1/market-prices?action=spark&days=92`
let sparkPromise = null
const loadSpark = () => (sparkPromise ??= fetch(SPARK_API, { headers: { apikey: SUPABASE_KEY } })
  .then(r => r.ok ? r.json() : null).then(d => d?.success ? d.series : null).catch(() => null))
function useSpark(ticker) {
  const [s, setS] = useState(null)
  useEffect(() => { let on = true; loadSpark().then(x => { if (on) setS(x) }); return () => { on = false } }, [])
  return s?.[String(ticker || '').toUpperCase()] || null
}

// Đường giá mảnh, không trục: điểm cuối là giá mới nhất; vạch đứt là giá mua tối đa của bài khi nằm trong khoảng giá.
function Sparkline({ series, maxBuy, w = 96, h = 26 }) {
  const pts = (series || []).map(p => p[1]).filter(v => v > 0)
  if (pts.length < 5) return null
  const lo = Math.min(...pts), hi = Math.max(...pts), span = hi - lo || 1
  const x = i => 1 + (i / (pts.length - 1)) * (w - 4), y = v => 2 + (1 - (v - lo) / span) * (h - 4)
  const d = pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')
  const mb = isNum(maxBuy) && maxBuy >= lo && maxBuy <= hi ? y(maxBuy) : null
  return <svg className="rl-spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
    {mb !== null && <line x1="0" x2={w} y1={mb} y2={mb} className="mb" />}
    <path d={d} /><circle cx={x(pts.length - 1)} cy={y(pts[pts.length - 1])} r="2" />
  </svg>
}

// VN-Index, VN30 cuối ngày: chỉ hiện phiên có điểm đóng cửa khớp giữa VNDirect và Vietcap. Không có dữ liệu thì ẩn hẳn.
const INDICES_API = `${SUPABASE_URL}/functions/v1/market-prices?action=indices&days=92`
const INDEX_NAME = { VNINDEX: 'VN-Index', VN30: 'VN30' }
let indicesPromise = null
const loadIndices = () => (indicesPromise ??= fetch(INDICES_API, { headers: { apikey: SUPABASE_KEY } })
  .then(r => r.ok ? r.json() : null).then(d => d?.success ? d.indices : null).catch(() => null))
const points = v => isNum(v) ? v.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'

function IndexStrip() {
  const [list, setList] = useState(null)
  useEffect(() => { let on = true; loadIndices().then(x => { if (on) setList(x) }); return () => { on = false } }, [])
  if (!list?.length) return null
  const day = list[0].trade_date
  return <div className="rl-idx" aria-label="Chỉ số thị trường cuối phiên" title={`Điểm đóng cửa phiên ${dateText(day)}, nguồn VNDirect, đã đối chiếu Vietcap (API công khai không chính thức). Đường mini: 3 tháng.`}>
    {list.map(x => <span className="rl-idx-i" key={x.code}>
      <span className="rl-idx-n">{INDEX_NAME[x.code] || x.code}</span><b>{points(x.close)}</b>
      {isNum(x.change) && <em className={x.change > 0 ? 'up' : x.change < 0 ? 'down' : ''}>{x.change > 0 ? '+' : ''}{(x.change * 100).toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%</em>}
      <Sparkline series={x.series} w={44} h={16} />
    </span>)}
    <small>{shortDate(day)}</small>
  </div>
}

const ageDays = date => (Date.now() - new Date(`${date}T15:00:00+07:00`).getTime()) / 86400000
const liveMos = (fv, px) => isNum(fv) && fv > 0 && isNum(px) ? (fv - px) / fv : null
const signedPct = v => isNum(v) ? `${v > 0 ? '+' : ''}${pct(v)}` : ''
const shortDate = v => { const m = /^\d{4}-(\d{2})-(\d{2})/.exec(String(v || '')); return m ? `${+m[2]}/${+m[1]}` : String(v || '') }

function CardMarket({ item }) {
  const q = useMarketPrice(item.ticker)
  if (!q) return null
  const m = liveMos(item.fair_value, q.close)
  const ok = isNum(m) && isNum(item.required_mos) && m >= item.required_mos
  return <div className="rl-card-market" title={`Giá đóng cửa phiên ${dateText(q.trade_date)} · nguồn ${PROVIDER_VI[q.provider] || q.provider} (không chính thức). Biên an toàn tính lại theo giá này với giá trị ước tính của bài.`}>
    <span>Giá {shortDate(q.trade_date)} <b>{price(q.close)}</b>{isNum(q.change) && <em className={q.change > 0 ? 'up' : q.change < 0 ? 'down' : ''}>{signedPct(q.change)}</em>}</span>
    {isNum(m) && <span>Biên an toàn theo giá này <b className={ok ? 'good' : ''}>{pct(m)}</b></span>}
  </div>
}

function MarketBand({ data, p }) {
  const q = useMarketPrice(data.ticker)
  if (!q) return null
  const v = p.valuation || {}
  const fv = v.fair_value ?? data.fair_value, req = v.required_mos ?? data.required_mos, maxBuy = v.max_buy ?? data.max_buy
  const refPx = v.price ?? data.price, refDate = v.price_date ?? data.price_date
  const m = liveMos(fv, q.close), up = isNum(fv) && q.close > 0 ? (fv - q.close) / q.close : null
  const ok = isNum(m) && isNum(req) && m >= req
  const stale = ageDays(q.trade_date) > 6
  // Sự kiện quyền (cổ tức, thưởng, phát hành) sau ngày giá tham chiếu: giá trị ước tính trong bài tính trên số cổ phiếu cũ.
  const event = q.adjustment_before && refDate && String(q.adjustment_before) >= String(refDate).slice(0, 10)
  const src = PROVIDER_VI[q.provider] || q.provider
  return <section className="rl-market" aria-label="Giá thị trường mới nhất">
    <div className="rl-market-main">
      <span className="rl-market-label">Giá thị trường mới nhất</span>
      <strong>{price(q.close)}<small> đ</small></strong>
      {isNum(q.change) && <em className={q.change > 0 ? 'up' : q.change < 0 ? 'down' : ''}>{signedPct(q.change)}</em>}
      <span className="rl-muted">phiên {dateText(q.trade_date)}{stale ? ' · giá cũ' : ''}</span>
    </div>
    <dl className="rl-market-facts">
      <div><dt>Biên an toàn theo giá này</dt><dd className={isNum(m) ? (ok ? 'good' : 'warn') : ''}>{pct(m)}</dd></div>
      <div><dt>Tiềm năng tăng theo giá này</dt><dd>{pct(up)}</dd></div>
      <div><dt>So với giá mua tối đa</dt><dd>{isNum(maxBuy) ? (q.close <= maxBuy ? <span className="good">Thấp hơn {price(maxBuy)}</span> : <>Cao hơn {price(maxBuy)}</>) : '—'}</dd></div>
    </dl>
    {event && <p className="rl-market-warn">Có sự kiện quyền (cổ tức, thưởng hoặc phát hành thêm) sau ngày giá tham chiếu của bài. Giá trị ước tính trong bài chưa điều chỉnh theo sự kiện này, nên biên an toàn theo giá mới chỉ để tham khảo.</p>}
    <p className="rl-market-note">Bài phân tích không thay đổi: các con số ở trên dùng giá tham chiếu {isNum(refPx) ? `${price(refPx)} đ ngày ${dateText(refDate)}` : 'trong bài'}. Nguồn giá: {src} (API công khai không chính thức), cập nhật sau giờ đóng cửa và có thể chậm hoặc sai. Không phải khuyến nghị đầu tư.</p>
  </section>
}


// Biểu đồ giá đóng cửa (giá đã điều chỉnh quyền để đường giá liền mạch) + khối lượng khớp lệnh từng phiên.
// Ô nhỏ nằm cạnh tên doanh nghiệp; nút phóng to mở bảng lớn có thêm hai mốc của bài (giá trị ước tính, giá mua tối đa).
const RANGES = [['3T', 92], ['6T', 183], ['1N', 366]]
const rangeName = d => ({ 92: '3 tháng', 183: '6 tháng', 366: '1 năm' })[d] || ''
const historyCache = new Map()
const loadHistory = t => {
  if (!historyCache.has(t)) historyCache.set(t, fetch(`${HISTORY_API}&ticker=${encodeURIComponent(t)}&days=400`, { headers: { apikey: SUPABASE_KEY } })
    .then(r => r.ok ? r.json() : null).then(d => d?.success ? d.bars : []).catch(() => []))
  return historyCache.get(t)
}
function usePriceHistory(ticker) {
  const [bars, setBars] = useState(null)
  useEffect(() => { let on = true; setBars(null); loadHistory(String(ticker || '').toUpperCase()).then(b => { if (on) setBars(b) }); return () => { on = false } }, [ticker])
  return bars
}
function useWidth(ref, dep) {
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [dep]) // eslint-disable-line react-hooks/exhaustive-deps
  return w
}
const volText = v => !isNum(v) ? '—' : v >= 1e6 ? `${(v / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: v >= 1e8 ? 0 : 1 })} tr` : v >= 1e3 ? `${(v / 1e3).toLocaleString('vi-VN', { maximumFractionDigits: 0 })} nghìn` : String(v)
const axisPrice = v => v >= 1e5 ? `${(v / 1e3).toLocaleString('vi-VN', { maximumFractionDigits: 0 })}k` : v >= 1e4 ? `${(v / 1e3).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}k` : price(v)
// Mốc trục tung "tròn" (1, 2, 2,5, 5 × 10^n) phủ khoảng [lo, hi].
function niceTicks(lo, hi, n) {
  const raw = (hi - lo) / Math.max(1, n), mag = 10 ** Math.floor(Math.log10(raw || 1))
  const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => s >= raw) || 10 * mag
  const out = []
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 100) / 100)
  return out
}
function pricePoints(bars, range) {
  const from = new Date(Date.now() - range * 86400000).toISOString().slice(0, 10)
  const all = (bars || []).map(b => ({ d: b.trade_date, v: Number(b.adjusted_close ?? b.close), vol: Number(b.volume) || 0 })).filter(p => p.v > 0)
  // Cột khối lượng tô xanh khi giá đóng cửa không thấp hơn phiên trước, đỏ khi thấp hơn.
  return all.map((p, i) => ({ ...p, up: i === 0 || p.v >= all[i - 1].v })).filter(p => p.d >= from)
}

function PricePlot({ ticker, pts, H, refs = [], big = false, note = null }) {
  const box = useRef(null)
  const w = useWidth(box, pts.length)
  const [hover, setHover] = useState(null)
  useEffect(() => setHover(null), [pts])
  const hasVol = pts.some(p => p.vol > 0)
  const L = big ? 52 : 40, R = big && refs.length ? 96 : 6, T = 8, B = 20
  const VH = hasVol ? Math.round((H - T - B) * (big ? 0.2 : 0.22)) : 0, GAP = hasVol ? 6 : 0
  const pBottom = H - B - VH - GAP
  const vals = [...pts.map(p => p.v), ...refs.map(r => r.v)]
  let lo = Math.min(...vals), hi = Math.max(...vals)
  const pad = (hi - lo) * 0.08 || hi * 0.03; lo -= pad; hi += pad
  const iw = Math.max(1, w - L - R)
  const x = i => L + (pts.length > 1 ? (i / (pts.length - 1)) * iw : iw / 2)
  const y = v => T + (1 - (v - lo) / (hi - lo || 1)) * (pBottom - T)
  const maxVol = Math.max(1, ...pts.map(p => p.vol))
  const bw = Math.max(1, Math.min(8, iw / pts.length - (big ? 1.5 : 1)))
  const yt = niceTicks(lo, hi, big ? 5 : 3).filter(v => y(v) >= T - 1 && y(v) <= pBottom + 1)
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('')
  const area = `${path}L${x(pts.length - 1).toFixed(1)},${pBottom}L${x(0).toFixed(1)},${pBottom}Z`
  const nTicks = note ? 2 : big && iw > 480 ? 5 : 3
  const ticks = [...new Set(Array.from({ length: nTicks }, (_, k) => Math.round(k * (pts.length - 1) / (nTicks - 1))))]
  const onMove = e => {
    const r = e.currentTarget.getBoundingClientRect()
    setHover(Math.max(0, Math.min(pts.length - 1, Math.round(((e.clientX - r.left - L) / iw) * (pts.length - 1)))))
  }
  const hp = hover !== null ? pts[hover] : null
  const first = pts[0], last = pts[pts.length - 1]
  const gid = `pxg-${ticker}-${big ? 'b' : 's'}`
  return <div className={`rl-px-plot${big ? ' big' : ''}`} ref={box} style={{ height: H }}>
    {w > 0 && pts.length > 1 && <svg width={w} height={H} role="img"
      aria-label={`Biểu đồ giá ${ticker} từ ${dateText(first.d)} đến ${dateText(last.d)}, từ ${price(first.v)} đến ${price(last.v)} đồng`}
      onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
      <defs><linearGradient id={gid} x1="0" x2="0" y1="0" y2="1"><stop offset="0" className="a0" /><stop offset="1" className="a1" /></linearGradient></defs>
      {yt.map(v => <g key={v} className="grid"><line x1={L} x2={L + iw} y1={y(v)} y2={y(v)} /><text x={L - 6} y={y(v) + 4} textAnchor="end">{big ? price(v) : axisPrice(v)}</text></g>)}
      {hasVol && <g className="vol">
        {big && <text x={L - 6} y={H - B - VH + 8} textAnchor="end">{volText(maxVol)}</text>}
        {pts.map((p, i) => p.vol > 0 && <rect key={p.d} className={p.up ? 'up' : 'down'} x={x(i) - bw / 2} width={bw}
          y={H - B - (p.vol / maxVol) * VH} height={Math.max(0.5, (p.vol / maxVol) * VH)} opacity={hover === null || hover === i ? 1 : 0.55} />)}
      </g>}
      {refs.map(r => <g key={r.cls} className={`ref ${r.cls}`}>
        <line x1={L} x2={L + iw} y1={y(r.v)} y2={y(r.v)} />
        <text x={L + iw + 6} y={y(r.v) - 2}>{r.label}</text><text x={L + iw + 6} y={y(r.v) + 11} className="v">{price(r.v)}</text>
      </g>)}
      <path d={area} fill={`url(#${gid})`} className="area" />
      <path d={path} className="line" />
      {ticks.map(i => <text key={i} x={x(i)} y={H - 5} className="tick" textAnchor={i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle'}>{shortDate(pts[i].d)}</text>)}
      {!hp && <circle cx={x(pts.length - 1)} cy={y(last.v)} r={big ? 4 : 3} className="dot" />}
      {hp && <g><line className="cross" x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} /><circle cx={x(hover)} cy={y(hp.v)} r={big ? 4 : 3} className="dot" /></g>}
    </svg>}
    {note && !hp && <div className="rl-px-plotnote">{note}</div>}
    {hp && <div className="rl-px-tip" style={{ left: Math.min(Math.max(x(hover), 70), w - 70) }}>
      <b>{price(hp.v)} đ</b><span>{dateText(hp.d)}</span>{hp.vol > 0 && <span>KL {hp.vol.toLocaleString('vi-VN')}</span>}
    </div>}
  </div>
}

function RangeToggle({ range, setRange }) {
  return <div className="rl-px-ranges" role="group" aria-label="Khoảng thời gian">{RANGES.map(([k, d]) =>
    <button key={k} type="button" aria-pressed={range === d} className={range === d ? 'on' : ''} onClick={() => setRange(d)}>{k}</button>)}</div>
}
const ChangeText = ({ pts, range }) => {
  const chg = pts.length > 1 ? pts[pts.length - 1].v / pts[0].v - 1 : null
  return isNum(chg) ? <b className={chg >= 0 ? 'up' : 'down'} title={`Thay đổi trong ${rangeName(range)}`}>{signedPct(chg)}</b> : null
}

// Ô giá nhỏ ở góc phải đầu trang hồ sơ mã. Chỉ hiện khi giá mới nhất đã khớp hai nguồn (cùng điều kiện với dải giá bên dưới).
function HeaderPrice({ data, p }) {
  const q = useMarketPrice(data.ticker)
  const bars = usePriceHistory(q ? data.ticker : null)
  const [range, setRange] = useState(183)
  const [open, setOpen] = useState(false)
  if (!q || !bars || bars.length < 5) return null
  const pts = pricePoints(bars, range)
  if (pts.length < 2) return null
  const v = p?.valuation || {}
  const fv = v.fair_value ?? data.fair_value, maxBuy = v.max_buy ?? data.max_buy
  return <div className="rl-px" aria-label={`Giá cổ phiếu ${data.ticker}`}>
    <div className="rl-px-head">
      <span className="rl-px-now" title={`Giá đóng cửa phiên ${dateText(q.trade_date)}`}><b>{price(q.close)}</b><small> đ</small>{isNum(q.change) && <em className={q.change > 0 ? 'up' : q.change < 0 ? 'down' : ''}>{signedPct(q.change)}</em>}</span>
      <RangeToggle range={range} setRange={setRange} />
      <button type="button" className="rl-px-zoom" onClick={() => setOpen(true)} aria-label="Phóng to biểu đồ giá" title="Phóng to biểu đồ">
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
    </div>
    <PricePlot ticker={data.ticker} pts={pts} H={104} note={<>{rangeName(range)} <ChangeText pts={pts} range={range} /></>} />
    {open && <PriceDialog ticker={data.ticker} company={data.company} bars={bars} range={range} setRange={setRange} fv={fv} maxBuy={maxBuy} q={q} onClose={() => setOpen(false)} />}
  </div>
}

function PriceDialog({ ticker, company, bars, range, setRange, fv, maxBuy, q, onClose }) {
  const ref = useRef(null)
  const [wide, setWide] = useState(() => typeof window === 'undefined' || window.innerWidth > 640)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal?.()
    const onResize = () => setWide(window.innerWidth > 640)
    window.addEventListener('resize', onResize)
    // Không gọi close() khi gỡ: sự kiện close sẽ gọi onClose lần nữa; gỡ thẻ khỏi trang là đủ để thoát chế độ modal.
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const pts = pricePoints(bars, range)
  const refs = [isNum(fv) && { v: fv, label: 'Giá trị ước tính', cls: 'fv' }, isNum(maxBuy) && { v: maxBuy, label: 'Mua tối đa', cls: 'mb' }].filter(Boolean)
  const hasVol = pts.some(p => p.vol > 0)
  return <dialog ref={ref} className="rl-px-dialog" aria-label={`Biểu đồ giá ${ticker}`} onClose={onClose} onCancel={onClose}
    onClick={e => { if (e.target === ref.current) onClose() }}>
    <div className="rl-px-dlg">
      <div className="rl-px-dlg-head">
        <div><h2>{ticker} <span>{company}</span></h2>
          <div className="rl-px-dlg-sub"><b>{price(q.close)} đ</b> phiên {dateText(q.trade_date)} · {rangeName(range)} <ChangeText pts={pts} range={range} /></div></div>
        <RangeToggle range={range} setRange={setRange} />
        <button type="button" className="rl-px-close" onClick={onClose} aria-label="Đóng" autoFocus>
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M4 4l10 10M14 4 4 14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </div>
      {pts.length > 1 ? <PricePlot ticker={ticker} pts={pts} H={wide ? 400 : 280} refs={wide ? refs : []} big /> : <p className="rl-muted">Chưa đủ dữ liệu cho khoảng này.</p>}
      <ul className="rl-px-legend">
        <li><i className="ln" />Giá đóng cửa (đã điều chỉnh)</li>
        {hasVol && <li><i className="vb" />Khối lượng khớp lệnh (cổ phiếu)</li>}
        {refs.map(r => <li key={r.cls}><i className={`rf ${r.cls}`} />{r.label} {price(r.v)} đ</li>)}
      </ul>
      <p className="rl-px-note">Giá đã điều chỉnh theo cổ tức, thưởng và phát hành thêm, nên các phiên cũ có thể khác giá giao dịch thực tế hôm đó. Khối lượng là khối lượng khớp lệnh thực tế của phiên, chưa điều chỉnh. Nguồn: VNDirect (API công khai không chính thức), cập nhật sau giờ đóng cửa và có thể chậm hoặc sai. Không phải khuyến nghị đầu tư.</p>
    </div>
  </dialog>
}

function ResearchCard({ item, narr }) {
  const provisional = item.official_total == null && item.normalized_score != null
  return <a className="rl-card" href={researchHref(item)}>
    <div className="rl-card-id">
      <div className="rl-card-head">
        <div className="rl-card-ticker">{item.ticker}<span>{item.exchange}</span></div>
        <div className="rl-card-tr"><Badge map={DECISION} value={item.decision_status} code={false} /><StarButton item={item} /></div>
      </div>
      <h3>{noOrphan(item.company || item.ticker)}</h3>
      <div className="rl-card-sector">{icbOf(item).label}</div>
    </div>
    <ScoreMeter value={item.official_total ?? item.normalized_score} provisional={provisional} />
    <CardChange item={item} />
    <dl className="rl-card-facts">
      <div><dt title={KF.value.what}>Giá trị ước tính</dt><dd>{price(item.fair_value)}<Delta item={item} value={d => d.fair_value} /></dd></div>
      <div><dt title={KF.mos.what}>Biên an toàn</dt><dd className={isNum(item.mos) && isNum(item.required_mos) && item.mos >= item.required_mos ? 'good' : ''}>{pct(item.mos)}</dd></div>
      <div><dt title={KF.risk.what}>Mức rủi ro</dt><dd><Badge map={GATE} value={item.risk_gate} code={false} /></dd></div>
    </dl>
    <CardMarket item={item} />
    {narr && <div className="rl-card-narr" title="Bài đọc dài"><em>{noOrphan(narr.title)}</em></div>}
    <div className="rl-card-foot">
      <span className="rl-card-date">Dữ liệu đến {dateText(item.cutoff)}<span className="rl-card-rev"> · R{item.revision}</span>{item.visibility === 'members' ? ' · Thành viên' : ''}</span>
      <span className="rl-card-actions"><FreshTag item={item} /><OpenTabButton item={item} /></span>
    </div>
  </a>
}

function ResearchTable({ items }) {
  return <div className="rl-table-wrap"><table className="rl-table rl-table-list">
    <thead><tr><th><span className="rl-sr">Theo dõi</span></th><th>Mã</th><th>Công ty</th><th title={KF.decision.what}>Kết luận</th><th title={KF.risk.what}>Mức rủi ro</th><th className="num" title={KF.score.what}>Điểm</th><th className="num" title={KF.value.what}>Giá trị ước tính</th><th className="num" title={KF.mos.what}>Biên an toàn</th><th>Dữ liệu đến</th><th><span className="rl-sr">Mở tab</span></th></tr></thead>
    <tbody>{items.map(item => <tr key={item.lineage_key} onClick={() => navigate(researchHref(item))}>
      <td className="rl-td-star"><StarButton item={item} /></td>
      <td><a href={researchHref(item)} className="rl-strong">{item.ticker}</a><small className="rl-muted"> {item.exchange}</small></td>
      <td>{item.company}<div className="rl-muted rl-small">{icbOf(item).label}</div></td>
      <td><Badge map={DECISION} value={item.decision_status} code={false} /></td>
      <td><Badge map={GATE} value={item.risk_gate} code={false} /></td>
      <td className="num">{score(item.official_total ?? item.normalized_score)}{item.official_total == null && item.normalized_score != null && <small className="rl-muted"> tạm</small>}<Delta item={item} value={scoreOf} kind="abs" /></td>
      <td className="num">{price(item.fair_value)}<Delta item={item} value={d => d.fair_value} /></td>
      <td className="num">{pct(item.mos)}</td>
      <td>{dateText(item.cutoff)} <small className="rl-muted">R{item.revision}</small><FreshTag item={item} /></td>
      <td><OpenTabButton item={item} compact /></td>
    </tr>)}</tbody>
  </table></div>
}

function ScreeningCard({ item }) {
  return <a className="rl-card" href={screeningHref(item)}>
    <div className="rl-card-head">
      <div>
        <div className="rl-card-ticker">SCREENING<span>R{item.revision}</span></div>
        <h3>{item.strategy || 'Screening'}</h3>
        <div className="rl-card-sector">{item.universe || '—'}</div>
      </div>
    </div>
    <dl className="rl-card-facts">
      <div><dt>Số mã</dt><dd>{item.candidate_count ?? '—'}</dd></div>
      <div><dt>Thời điểm</dt><dd>{dateText(item.as_of)}</dd></div>
      <div><dt>Công bố</dt><dd>{dateText(item.published_at)}</dd></div>
    </dl>
    <div className="rl-card-foot"><span>Dữ liệu đến {dateText(item.cutoff)}</span><span className="rl-card-cta">Xem kết quả →</span></div>
  </a>
}

/* ---------- Mới trên thư viện (đợt B) ---------- */

// Dùng chính luồng /api/v1/changes (công khai) để trang chủ và ChatGPT thấy cùng một danh sách thay đổi.
const VISIT_KEY = 'invstock_last_visit_v1'
const PREV_VISIT = (() => { const v = storage.get(VISIT_KEY); return typeof v === 'string' ? v : null })()
let feedPromise = null
function loadFeed() {
  if (!feedPromise) feedPromise = fetch('/api/v1/changes?since=2020-01-01', { headers: { accept: 'application/json' } })
    .then(r => r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))
    .then(d => Array.isArray(d.items) ? d.items : [])
    .catch(err => { feedPromise = null; throw err })
  return feedPromise
}
function useFeed() {
  const [st, setSt] = useState({ items: null, error: '' })
  useEffect(() => {
    let on = true
    loadFeed().then(items => on && setSt({ items, error: '' })).catch(e => on && setSt({ items: [], error: e.message }))
    // Ghi mốc lần ghé này sau vài giây, để lần sau biết mục nào là mới.
    const t = setTimeout(() => storage.set(VISIT_KEY, new Date().toISOString()), 4000)
    return () => { on = false; clearTimeout(t) }
  }, [])
  return st
}
// Bài đọc mới nhất cho từng bản Full Research (theo record_id).
function narrativeIndex(items) {
  const m = new Map()
  for (const x of items || []) if (x.kind === 'narrative_published' && x.record_id && !m.has(x.record_id)) m.set(x.record_id, x)
  return m
}
const FEED_KIND = {
  version_published: { vi: 'Bản mới', tone: 'blue' },
  narrative_published: { vi: 'Bài đọc', tone: 'teal' },
  note_published: { vi: 'Chuyên đề', tone: 'amber' },
  version_withdrawn: { vi: 'Thu hồi', tone: 'red' }
}
function feedHref(x) {
  const item = { ticker: x.ticker, exchange: x.exchange }
  if (x.kind === 'note_published') return noteHref(item, x.note_version_id)
  if (x.kind === 'version_published' && x.role !== 'current') return recordHref(item, x.record_id)
  return profileHref(item)
}
function LibraryFeed({ feed, byTicker, watch }) {
  const [more, setMore] = useState(false)
  const items = (feed.items || []).filter(x => FEED_KIND[x.kind])
  if (feed.items === null) return <section className="rl-new" aria-busy="true"><div className="rl-new-head"><h2>Mới trên thư viện</h2></div><Skeleton rows={2} /></section>
  if (!items.length) return null
  const fresh = PREV_VISIT ? items.filter(x => x.at > PREV_VISIT).length : 0
  const shown = more ? items.slice(0, 24) : items.slice(0, 6)
  return <section className="rl-new" aria-label="Mới trên thư viện">
    <div className="rl-new-head">
      <h2>Mới trên thư viện</h2>
      {fresh > 0 && <span className="rl-new-count">{fresh} mục mới kể từ lần bạn ghé trước</span>}
      {items.length > 6 && <button type="button" className="rl-link rl-push" onClick={() => setMore(m => !m)}>{more ? 'Thu gọn' : `Xem ${Math.min(items.length, 24)} mục gần nhất`}</button>}
    </div>
    <ol className={`rl-new-list${more ? ' more' : ''}`}>{shown.map((x, i) => {
      const k = FEED_KIND[x.kind], r = byTicker.get(x.ticker), w = watch.has(`${x.ticker}:${x.exchange || 'HOSE'}`)
      const title = x.kind === 'version_published' ? `${r?.company || x.ticker} · R${x.revision}` : x.title
      return <li key={`${x.kind}-${x.at}-${i}`} className={PREV_VISIT && x.at > PREV_VISIT ? 'fresh' : undefined}>
        <a href={feedHref(x)}>
          <span className="rl-new-top"><b className="rl-new-ticker">{x.ticker}</b>{w && <span className="rl-new-star" title="Bạn đang theo dõi mã này">★</span>}<span className={`rl-badge sm tone-${k.tone}`}>{k.vi}</span><time dateTime={x.at}>{dateText(x.at)}</time></span>
          <span className="rl-new-title">{title}</span>
          <span className="rl-new-sub">{x.kind === 'narrative_published' ? 'Bài đọc dài' : x.kind === 'version_published' ? (x.role === 'current' ? 'Bản hiện hành' : 'Đã có bản mới hơn') : x.kind === 'note_published' ? 'Chuyên đề nghiên cứu sâu' : ''}</span>
        </a>
      </li>
    })}</ol>
  </section>
}

function ContinueReading() {
  const saved = storage.get(READING_PROGRESS_KEY)
  if (!saved?.path || !saved?.title) return null
  if (Date.now() - (saved.savedAt || 0) > 1000 * 60 * 60 * 24 * 30) return null
  // Đã đọc gần hết thì không nhắc nữa.
  if ((saved.percent || 0) >= 95) return null
  // Đường dẫn cũ /research/FPT?exchange=HOSE → /co-phieu/FPT (sàn khác giữ ?san=).
  const legacy = /^\/research\/([A-Z0-9]+)(?:\?exchange=([A-Z]+))?/.exec(saved.path)
  const href = legacy ? `/co-phieu/${legacy[1]}${legacy[2] && legacy[2] !== 'HOSE' ? `?san=${legacy[2]}` : ''}` : saved.path
  return <a className="rl-continue" href={href}>
    <span className="rl-continue-label">Đọc tiếp</span>
    <strong>{saved.title}</strong>
    <span className="rl-muted">{saved.percent ? `đã đọc ${saved.percent}%` : ''}</span>
    <span className="rl-card-cta">→</span>
  </a>
}

const sectorHref = code => `/nganh/${code}`
const median = xs => { const v = xs.filter(isNum).sort((a, b) => a - b); return v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null }

// Gom bài theo ngành ICB cấp 1, trong mỗi ngành chia nhỏ theo cấp 2 khi có từ 2 nhóm trở lên.
function groupBySector(items) {
  const groups = new Map()
  items.forEach(item => {
    const c = icbOf(item)
    const k = c.industry || '_'
    if (!groups.has(k)) groups.set(k, { code: c.industry, name: c.industryLabel, items: [] })
    groups.get(k).items.push(item)
  })
  return [...groups.values()].sort((a, b) => (a.code || '99').localeCompare(b.code || '99'))
}

function SectorStats({ items }) {
  const dec = Object.keys(DECISION).map(d => [d, items.filter(i => i.decision_status === d).length]).filter(([, n]) => n)
  return <div className="rl-sector-stats">
    <span><b>{items.length}</b> mã</span>
    <span title="Trung vị điểm chất lượng">điểm trung vị <b>{score(median(items.map(scoreOf)))}</b></span>
    <span title="Trung vị biên an toàn">biên an toàn trung vị <b>{pct(median(items.map(i => i.mos)))}</b></span>
    {dec.map(([d, n]) => <span key={d}><Badge map={DECISION} value={d} /> {n}</span>)}
  </div>
}

function SectorView({ items }) {
  return <div className="rl-sector-groups">{groupBySector(items).map(g => <section className="rl-sector-group" key={g.code || '_'}>
    <div className="rl-sector-head">
      <h2>{g.code ? <a href={sectorHref(g.code)}>{g.name}</a> : g.name}{g.code && <small>ICB {g.code}</small>}</h2>
      <SectorStats items={g.items} />
    </div>
    <ResearchTable items={g.items} />
  </section>)}</div>
}

/* ---------- Trang chủ (/) : Thư viện nghiên cứu + Thư viện bài viết ---------- */

const readQueryKeys = search => ['tab', 'q', 'decision', 'gate', 'sector', 'theo-doi', 'bai-doc', 'diem', 'mos', 'sort', 'view'].some(k => new URLSearchParams(search).has(k))
const BookIcon = () => <svg className="rl-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h6a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h6z" /></svg>
const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// Thẻ gọn cho trang chủ: một dòng tên công ty, ba số then chốt, nhãn "Bài đọc" khi mã đã có bài đọc.
function MiniCard({ item, narr }) {
  const sc = scoreOf(item)
  const q = useMarketPrice(item.ticker)
  const spark = useSpark(item.ticker)
  return <a className="rl-mini" href={researchHref(item)}>
    <div className="rl-mini-top"><b>{item.ticker}</b><span>{item.exchange}</span><Badge map={DECISION} value={item.decision_status} code={false} className="sm" /></div>
    <div className="rl-mini-name" title={item.company}>{item.company || item.ticker}</div>
    <div className="rl-mini-sector">{icbOf(item).label}</div>
    {q && <div className="rl-mini-px" title={`Giá đóng cửa phiên ${dateText(q.trade_date)}, nguồn ${PROVIDER_VI[q.provider] || q.provider} (không chính thức). Đường giá 3 tháng${isNum(item.max_buy) ? '; vạch đứt là giá mua tối đa của bài' : ''}.`}>
      <span className="rl-mini-px-v"><b>{price(q.close)}</b>{isNum(q.change) && <em className={q.change > 0 ? 'up' : q.change < 0 ? 'down' : ''}>{signedPct(q.change)}</em>}<small>{shortDate(q.trade_date)}</small></span>
      <Sparkline series={spark} maxBuy={item.max_buy} />
    </div>}
    <dl className="rl-mini-facts">
      <div><dt>Điểm</dt><dd>{isNum(sc) ? score(sc) : '—'}</dd></div>
      <div><dt>Biên an toàn</dt><dd className={isNum(item.mos) && item.mos < 0 ? 'neg' : ''}>{pct(item.mos)}</dd></div>
      <div><dt>Rủi ro</dt><dd>{GATE[item.risk_gate]?.vi || '—'}</dd></div>
    </dl>
    <div className="rl-mini-foot">
      {narr ? <span className="rl-mini-narr" title={narr.title}><BookIcon />Bài đọc</span> : <span className="rl-muted">R{item.revision} · {dateText(item.cutoff)}</span>}
      <span className="rl-mini-go" aria-hidden="true">→</span>
    </div>
  </a>
}

// Dải thẻ trượt ngang: tự sang thẻ kế mỗi 5 giây, hết thì quay về đầu; dừng khi rê chuột, chạm hoặc focus; có nút ‹ ›.
function useAutoScroll(ref, { every = 5000, enabled = true } = {}) {
  const [hold, setHold] = useState(false)
  const step = dir => {
    const el = ref.current; if (!el) return
    const card = el.firstElementChild; const w = card ? card.getBoundingClientRect().width + 14 : el.clientWidth
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4
    if (dir > 0 && end) el.scrollTo({ left: 0, behavior: 'smooth' })
    else if (dir < 0 && el.scrollLeft <= 4) el.scrollTo({ left: el.scrollWidth, behavior: 'smooth' })
    else el.scrollBy({ left: dir * w, behavior: 'smooth' })
  }
  useEffect(() => {
    if (!enabled || hold || prefersReducedMotion()) return
    const t = setInterval(() => { const el = ref.current; if (el && el.scrollWidth > el.clientWidth + 4) step(1) }, every)
    return () => clearInterval(t)
  }, [enabled, hold, every]) // eslint-disable-line react-hooks/exhaustive-deps
  const bind = { onMouseEnter: () => setHold(true), onMouseLeave: () => setHold(false), onTouchStart: () => setHold(true), onFocus: () => setHold(true), onBlur: () => setHold(false) }
  return { step, bind }
}

// Thanh tin mới: một dòng mảnh chạy liên tục (dừng khi rê chuột), thay cho ô "Mới trên thư viện" lớn ở đầu trang.
function NewsTicker({ feed, byTicker }) {
  const items = (feed.items || []).filter(x => FEED_KIND[x.kind]).slice(0, 12)
  if (!items.length) return null
  const row = items.map((x, i) => {
    const k = FEED_KIND[x.kind], r = byTicker.get(x.ticker)
    const title = x.kind === 'version_published' ? `${r?.company || x.ticker} · R${x.revision}` : x.title
    return <a key={i} href={feedHref(x)} className={PREV_VISIT && x.at > PREV_VISIT ? 'fresh' : undefined}>
      <b>{x.ticker}</b><span className={`rl-tick-kind tone-${k.tone}`}>{k.vi}</span><span className="rl-tick-title">{title}</span><time dateTime={x.at}>{dateText(x.at)}</time></a>
  })
  return <div className="rl-ticker" aria-label="Mới trên thư viện">
    <span className="rl-ticker-label"><i aria-hidden="true" />Mới</span>
    <div className="rl-ticker-view"><div className="rl-ticker-track" style={{ '--n': items.length }}>{row}<span aria-hidden="true" className="rl-ticker-dup">{row}</span></div></div>
  </div>
}

function Landing() {
  const { data, loading, error } = useApi({ action: 'list' }, [])
  const feed = useFeed()
  const narrByRecord = useMemo(() => narrativeIndex(feed.items), [feed.items])
  useEffect(() => { document.title = 'InvStock Tracker · Stock Tracker và bài viết' }, [])
  useScrollMemory('home', !loading)
  const all = data?.research || []
  // Thứ tự: mã công bố hoặc cập nhật trong 7 ngày đứng đầu (mới nhất trước), các mã còn lại xáo ngẫu nhiên theo ngày.
  const ordered = useMemo(() => {
    const recent = x => x.published_at && Date.now() - new Date(x.published_at).getTime() <= 7 * DAY
    return [...all.filter(recent).sort((a, b) => String(b.published_at).localeCompare(String(a.published_at))), ...seededShuffle(all.filter(x => !recent(x)))]
  }, [all])
  const railRef = useRef(null)
  const { step, bind } = useAutoScroll(railRef, { enabled: ordered.length > 1 })
  const series = useHomeSeries()
  const theme = useSeason()
  return <div className="rl rl-landing">
    <TopBar />
    <SeasonalHero theme={theme} libHref={LIB} />
    <main className="rl-main">
      <h1 className="rl-sr-only">InvStock Tracker</h1>
      <div className="rl-topline">
        <IndexStrip />
        {!loading && !error && <NewsTicker feed={feed} byTicker={new Map(all.map(r => [r.ticker, r]))} />}
      </div>

      <section className="rl-shelf" aria-labelledby="shelf-research">
        <div className="rl-shelf-head">
          <h2 id="shelf-research"><span className="rl-shelf-no">1</span><a href={LIB}>Stock Tracker<span className="rl-shelf-sub"> – Hiểu doanh nghiệp qua các câu hỏi lớn</span></a></h2>
          <span className="rl-push rl-shelf-nav">
            {ordered.length > 1 && <><button type="button" onClick={() => step(-1)} aria-label="Thẻ trước">‹</button><button type="button" onClick={() => step(1)} aria-label="Thẻ sau">›</button></>}
            <a className="rl-shelf-all" href={LIB}>Mở Stock Tracker →</a>
          </span>
        </div>
        {loading && <div className="rl-rail">{[0, 1, 2, 3].map(i => <div className="rl-mini rl-card-ghost" key={i}><Skeleton rows={3} /></div>)}</div>}
        {error && <Empty tone="error">Không tải được thư viện ({error}).</Empty>}
        {!loading && !error && (ordered.length
          ? <div className="rl-rail" ref={railRef} {...bind}>{ordered.map(item => <MiniCard key={item.lineage_key} item={item} narr={narrByRecord.get(item.record_id)} />)}</div>
          : <Empty>Chưa có Full Research nào được xuất bản.</Empty>)}
        <ContinueReading />
      </section>

      <section className="rl-shelf" aria-labelledby="shelf-articles">
        <div className="rl-shelf-head">
          <h2 id="shelf-articles"><span className="rl-shelf-no">2</span><a href="/bai-viet">Thư viện bài viết<span className="rl-shelf-sub"> – Góc nhìn độc đáo và thú vị của kinh tế tài chính</span></a></h2>
          <span className="rl-push rl-shelf-nav"><a className="rl-shelf-all" href="/bai-viet">Tất cả bài viết →</a></span>
        </div>
        <ArticlesShowcase exclude={series.slugs} waiting={series.loading} />
      </section>

      <HomeSeries data={series} no={3} />
    </main>
    <Footer />
  </div>
}

function LibraryHome() {
  const { data, loading, error } = useApi({ action: 'list' }, [])
  const [f, setF] = useState(readQuery)
  const watch = useWatch()
  const feed = useFeed()
  const narrByRecord = useMemo(() => narrativeIndex(feed.items), [feed.items])
  const set = patch => setF(prev => ({ ...prev, ...patch }))
  useEffect(() => { writeQuery(f) }, [f])
  useEffect(() => { document.title = 'Stock Tracker · InvStock' }, [])
  useScrollMemory('thu-vien', !loading)

  const all = data?.research || []
  const screenings = data?.screenings || []
  const options = useMemo(() => ({
    decisions: Object.keys(DECISION).filter(d => all.some(r => r.decision_status === d)),
    gates: Object.keys(GATE).filter(g => all.some(r => r.risk_gate === g)),
    sectors: [...new Set(all.map(r => icbOf(r).industry).filter(Boolean))].sort()
  }), [all])

  const needle = fold(f.q.trim())
  const minScore = f.minScore === '' ? null : Number(f.minScore)
  const minMos = f.minMos === '' ? null : Number(f.minMos) / 100
  const research = useMemo(() => all
    .filter(r => !needle || fold(`${r.ticker} ${r.company} ${r.sector} ${r.exchange} ${icbOf(r).label} ${icbOf(r).industryLabel}`).includes(needle))
    .filter(r => !f.decision || r.decision_status === f.decision)
    .filter(r => !f.gate || r.risk_gate === f.gate)
    .filter(r => !f.sector || (ICB[f.sector] ? (icbOf(r).industry === f.sector || icbOf(r).code === f.sector) : r.sector === f.sector))
    .filter(r => !f.watch || watch.has(watchId(r)))
    .filter(r => !f.narr || narrByRecord.has(r.record_id))
    .filter(r => minScore === null || (isNum(scoreOf(r)) && scoreOf(r) >= minScore))
    .filter(r => minMos === null || (isNum(r.mos) && r.mos >= minMos))
    .sort(SORTS[f.sort].fn), [all, needle, f.decision, f.gate, f.sector, f.sort, f.watch, f.narr, narrByRecord, watch, minScore, minMos])
  const screeningList = useMemo(() => screenings.filter(s => !needle || fold(`${s.strategy} ${s.universe}`).includes(needle)), [screenings, needle])
  const lastUpdate = useMemo(() => [...all, ...screenings].map(x => x.published_at).filter(Boolean).sort().pop(), [all, screenings])
  const hasFilters = FILTER_KEYS.some(k => f[k])
  const watchCount = all.filter(r => watch.has(watchId(r))).length
  const theme = useSeason()

  return <div className="rl">
    <TopBar />
    <main className="rl-main">
      <section className="rl-intro rl-intro-stack">
        <h1>Stock Tracker</h1>
        {!loading && !error && <p className="rl-intro-meta">{all.length} Full Research · {screenings.length} Screening{lastUpdate ? ` · cập nhật ${dateText(lastUpdate)}` : ''}</p>}
      </section>
      {!loading && !error && <NewsTicker feed={feed} byTicker={new Map(all.map(r => [r.ticker, r]))} />}

      <div className="rl-tabs" role="tablist">
        <button role="tab" aria-selected={f.tab === 'research'} className={f.tab === 'research' ? 'active' : ''} onClick={() => set({ tab: 'research' })}>
          Full Research <span>{all.length}</span>
        </button>
        <button role="tab" aria-selected={f.tab === 'screening'} className={f.tab === 'screening' ? 'active' : ''} onClick={() => set({ tab: 'screening' })}>
          Screening <span>{screenings.length}</span>
        </button>
        <div className="rl-tabs-tools">
          {f.tab === 'research' && <>
            {options.sectors.length > 0 && <PillSelect label="Ngành" value={f.sector} onChange={v => set({ sector: v })} options={[['', 'Tất cả'], ...options.sectors.map(s => [s, icbName(s)])]} />}
            {options.gates.length > 0 && <PillSelect label="Mức rủi ro" value={f.gate} onChange={v => set({ gate: v })} options={[['', 'Tất cả'], ...options.gates.map(g => [g, GATE[g].vi])]} />}
            <label className="rl-pill rl-pill-num"><span>Điểm từ</span>
              <input type="number" inputMode="numeric" min="0" max="100" step="5" value={f.minScore} placeholder="0" style={{ width: `${Math.max(1, String(f.minScore).length) + 0.3}ch` }} onChange={e => set({ minScore: e.target.value.replace(/[^\d]/g, '').slice(0, 3) })} /></label>
            <label className="rl-pill rl-pill-num"><span>Biên an toàn từ</span>
              <input type="number" inputMode="numeric" min="-100" max="100" step="5" value={f.minMos} placeholder="–" style={{ width: `${Math.max(1, String(f.minMos).length) + 0.3}ch` }} onChange={e => set({ minMos: e.target.value.replace(/[^\d-]/g, '').slice(0, 4) })} /><em>%</em></label>
            <PillSelect label="Sắp xếp" value={f.sort} onChange={v => set({ sort: v })} options={Object.entries(SORTS).map(([k, s]) => [k, s.label])} />
          </>}
          <a className="rl-tabs-link" href="/nganh">Ngành <span aria-hidden="true">→</span></a>
        </div>
      </div>

      {f.tab === 'research' && <>
        <div className="rl-filters">
          <div className="rl-filter-bar">
            <div className="rl-chips" role="group" aria-label="Lọc theo kết luận">
              <button className={!f.decision && !f.watch && !f.narr ? 'active' : ''} onClick={() => set({ decision: '', watch: false, narr: false })}>Tất cả</button>
              <button className={f.watch ? 'active rl-chip-watch' : 'rl-chip-watch'} onClick={() => set({ watch: !f.watch })} title="Chỉ hiện mã bạn đã gắn sao">{theme ? <SeasonMark theme={theme} /> : '★'} Đã gắn sao <span>{watchCount}</span></button>
              {narrByRecord.size > 0 && <button className={f.narr ? 'active' : ''} onClick={() => set({ narr: !f.narr })} title="Chỉ hiện mã đã có bài đọc dài cho bản hiện hành">Có bài đọc <span>{all.filter(r => narrByRecord.has(r.record_id)).length}</span></button>}
              {options.decisions.map(d => <button key={d} className={f.decision === d ? `active tone-${DECISION[d].tone}` : ''} onClick={() => set({ decision: f.decision === d ? '' : d })}>{DECISION[d].vi}</button>)}
            </div>
            <div className="rl-view-toggle" role="group" aria-label="Kiểu hiển thị">
              {VIEW_MODES.map(([k, label, icon]) => <button key={k} type="button" className={f.view === k ? 'active' : ''} onClick={() => set({ view: k })} title={label} aria-label={label} aria-pressed={f.view === k}>
                <svg viewBox="0 0 20 20" aria-hidden="true">{icon}</svg></button>)}
            </div>
          </div>
          <SavedFilters f={f} set={set} />
        </div>
        {!loading && !error && hasFilters && <div className="rl-result-line">
          {`${research.length} / ${all.length} báo cáo phù hợp`}
          <button className="rl-link" onClick={() => set({ q: '', decision: '', gate: '', sector: '', watch: false, narr: false, minScore: '', minMos: '' })}>Xóa bộ lọc</button>
        </div>}
        {loading && <div className="rl-cards">{[0, 1, 2].map(i => <div className="rl-card rl-card-ghost" key={i}><Skeleton rows={4} /></div>)}</div>}
        {error && <Empty tone="error">Không tải được thư viện ({error}). Hãy thử tải lại trang.</Empty>}
        {!loading && !error && (research.length
          ? (f.view === 'table' ? <ResearchTable items={research} /> : f.view === 'sector' ? <SectorView items={research} /> : <div className="rl-cards">{research.map(item => <ResearchCard item={item} narr={narrByRecord.get(item.record_id)} key={item.lineage_key} />)}</div>)
          : <Empty>{f.watch && !watchCount ? 'Bạn chưa theo dõi mã nào. Bấm ngôi sao trên thẻ để thêm.' : all.length ? 'Không có báo cáo nào khớp với bộ lọc.' : 'Chưa có Full Research nào được xuất bản.'}</Empty>)}
      </>}

      {f.tab === 'screening' && <>
        {loading && <Skeleton rows={3} />}
        {error && <Empty tone="error">Không tải được thư viện ({error}).</Empty>}
        {!loading && !error && (screeningList.length
          ? <div className="rl-cards">{screeningList.map(item => <ScreeningCard item={item} key={item.lineage_key} />)}</div>
          : <Empty>{screenings.length ? 'Không có Screening nào khớp với tìm kiếm.' : 'Chưa có Screening nào được xuất bản.'}</Empty>)}
      </>}
      {!loading && !error && <LibraryFeed feed={feed} byTicker={new Map(all.map(r => [r.ticker, r]))} watch={watch} />}
    </main>
    <Footer />
  </div>
}

// Trang ngành: /nganh (mọi ngành ICB cấp 1) và /nganh/<mã> (một ngành cấp 1 hoặc cấp 2).
function SectorPage({ code }) {
  const { data, loading, error } = useApi({ action: 'list' }, [])
  const all = data?.research || []
  const node = ICB[code]
  useEffect(() => { document.title = `${node ? node.vi : 'Ngành'} · Thư viện InvStock` }, [code]) // eslint-disable-line react-hooks/exhaustive-deps
  const inCode = c => r => { const x = icbOf(r); return x.industry === c || x.code === c }
  const items = useMemo(() => code ? all.filter(inCode(code)).sort(SORTS.score.fn) : [], [all, code]) // eslint-disable-line react-hooks/exhaustive-deps
  const industries = useMemo(() => Object.keys(ICB).filter(k => k.length === 2).map(k => ({ code: k, items: all.filter(inCode(k)) })), [all]) // eslint-disable-line react-hooks/exhaustive-deps
  const unassigned = all.filter(r => !icbOf(r).industry)
  const subs = node && !node.parent ? icbChildren(code).map(c => ({ code: c, n: items.filter(inCode(c)).length })).filter(s => s.n) : []

  return <div className="rl">
    <TopBar />
    <main className="rl-main">
      <nav className="rl-crumbs"><a href={LIB}>Stock Tracker</a><span>›</span>{code ? <><a href="/nganh">Ngành</a>{node?.parent && <><span>›</span><a href={sectorHref(node.parent)}>{icbName(node.parent)}</a></>}</> : <span>Ngành</span>}</nav>
      {!code && <>
        <section className="rl-intro"><div className="rl-intro-head"><h1>Ngành</h1><span className="rl-intro-meta">Phân ngành theo chuẩn ICB</span></div></section>
        {loading && <Skeleton rows={4} />}
        {error && <Empty tone="error">Không tải được thư viện ({error}).</Empty>}
        {!loading && !error && <div className="rl-sector-index">
          {industries.map(g => <a key={g.code} href={sectorHref(g.code)} className={`rl-sector-tile ${g.items.length ? '' : 'empty'}`}>
            <small>ICB {g.code}</small><b>{icbName(g.code)}</b>
            <span>{g.items.length ? `${g.items.length} mã · ${g.items.map(i => i.ticker).slice(0, 5).join(', ')}` : 'Chưa có bài'}</span>
          </a>)}
          {unassigned.length > 0 && <div className="rl-sector-tile empty"><small>—</small><b>Chưa phân ngành</b><span>{unassigned.map(i => i.ticker).join(', ')}</span></div>}
        </div>}
      </>}
      {code && <>
        <section className="rl-intro">
          <div className="rl-intro-head"><h1>{node ? node.vi : `Ngành ${code}`}</h1><span className="rl-intro-meta">ICB {code}{node ? ` · ${node.en}` : ''}</span></div>
          {!loading && !error && items.length > 0 && <SectorStats items={items} />}
          {subs.length > 1 && <div className="rl-chips rl-sub-chips">{subs.map(s => <a key={s.code} href={sectorHref(s.code)}>{icbName(s.code)} <span>{s.n}</span></a>)}</div>}
        </section>
        {loading && <Skeleton rows={4} />}
        {error && <Empty tone="error">Không tải được thư viện ({error}).</Empty>}
        {!loading && !error && (items.length ? <>
          <div className="rl-cards">{items.map(item => <ResearchCard item={item} key={item.lineage_key} />)}</div>
          {items.length >= 2 && <p className="rl-result-line"><a className="rl-link" href={compareHref(items.slice(0, 3))}>So sánh {Math.min(3, items.length)} mã điểm cao nhất trong ngành →</a></p>}
        </> : <Empty>Ngành này chưa có bài nào được xuất bản.</Empty>)}
      </>}
    </main>
    <Footer />
  </div>
}

/* ---------- Tiện ích trang đọc ---------- */

function useReadingProgress(path, title, ready) {
  const [progress, setProgress] = useState(0)
  useEffect(() => {
    if (!ready) return
    let frame = 0
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const max = document.documentElement.scrollHeight - window.innerHeight
        const p = max > 0 ? Math.min(1, window.scrollY / max) : 0
        setProgress(p)
        storage.set(READING_PROGRESS_KEY, { path, title, scrollY: window.scrollY, percent: Math.round(p * 100), savedAt: Date.now() })
      })
    }
    window.addEventListener('scroll', update, { passive: true })
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', update) }
  }, [path, title, ready])
  useScrollMemory(path, ready)
  return progress
}

// Mục đang đọc = tiêu đề cuối cùng đã đi qua mép trên (dưới thanh trên). Tính theo vị trí cuộn nên đúng cả khi nhảy xa
// (bấm mục lục, mở đường dẫn có #mục), không chỉ khi tiêu đề lướt qua một dải quan sát.
function useScrollSpy(ids, ready) {
  const [active, setActive] = useState(ids[0])
  useEffect(() => {
    if (!ready) return
    let frame = 0
    const update = () => {
      frame = 0
      const els = ids.map(id => document.getElementById(id)).filter(Boolean)
      if (!els.length) return
      const line = 140
      let cur = els[0].id
      for (const el of els) { if (el.getBoundingClientRect().top - line <= 0) cur = el.id; else break }
      setActive(cur)
    }
    const on = () => { if (!frame) frame = requestAnimationFrame(update) }
    update()
    window.addEventListener('scroll', on, { passive: true }); window.addEventListener('resize', on)
    return () => { window.removeEventListener('scroll', on); window.removeEventListener('resize', on); if (frame) cancelAnimationFrame(frame) }
  }, [ids.join('|'), ready]) // eslint-disable-line react-hooks/exhaustive-deps
  return ids.includes(active) ? active : ids[0]
}

function useReaderSize() {
  const [size, setSize] = useState(() => {
    const v = Number(storage.get(READER_SIZE_KEY, 1))
    return [0.92, 1, 1.1, 1.2].includes(v) ? v : 1
  })
  useEffect(() => { storage.set(READER_SIZE_KEY, size) }, [size])
  return [size, setSize]
}

function SectionNav({ sections, active, label = 'Mục lục' }) {
  const listRef = useRef(null)
  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-id="${active}"]`)
    if (el && listRef.current && window.matchMedia('(max-width: 960px)').matches) {
      const box = listRef.current
      box.scrollTo({ left: el.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2, behavior: 'smooth' })
    }
  }, [active])
  return <nav className="rl-toc" aria-label={label}>
    <div className="rl-toc-title">{label}</div>
    <div className="rl-toc-list" ref={listRef}>
      {sections.map(s => <a key={s.id} data-id={s.id} href={`#${s.id}`} className={[active === s.id ? 'active' : '', s.level === 1 ? 'rl-toc-major' : ''].join(' ').trim() || undefined}>{s.title}</a>)}
    </div>
  </nav>
}

// Độ rộng cột chữ của bài đọc: hẹp (dễ theo dòng) hoặc rộng (màn hình lớn). Đặt trên <html> để mọi trang đọc dùng chung.
const MEASURE_KEY = 'invstock_reader_measure_v2'
const applyMeasure = m => { document.documentElement.dataset.measure = m === 'narrow' ? 'narrow' : 'wide' }
function useMeasure() {
  const [m, setM] = useState(() => storage.get(MEASURE_KEY, 'wide') === 'narrow' ? 'narrow' : 'wide')
  useEffect(() => { applyMeasure(m); storage.set(MEASURE_KEY, m) }, [m])
  return [m, setM]
}

function SizeControl({ size, setSize }) {
  const steps = [0.92, 1, 1.1, 1.2]
  const i = steps.indexOf(size)
  const [m, setM] = useMeasure()
  const wide = m === 'wide'
  return <div className="rl-size" role="group" aria-label="Cỡ chữ và độ rộng">
    <button onClick={() => setSize(steps[Math.max(0, i - 1)])} disabled={i <= 0} title="Chữ nhỏ hơn">A−</button>
    <button onClick={() => setSize(steps[Math.min(steps.length - 1, i + 1)])} disabled={i >= steps.length - 1} title="Chữ lớn hơn">A+</button>
    <button className="rl-size-measure" onClick={() => setM(wide ? 'narrow' : 'wide')} aria-pressed={wide} title={wide ? 'Thu hẹp cột chữ' : 'Mở rộng cột chữ'}>
      <svg viewBox="0 0 24 24" aria-hidden="true">{wide ? <path d="M9 5v14M15 5v14M3 12h4M21 12h-4M5 10l-2 2 2 2M19 10l2 2-2 2" /> : <path d="M9 5v14M15 5v14M2 12h5M22 12h-5M5 10l2 2-2 2M19 10l-2 2 2 2" />}</svg>
    </button>
  </div>
}

// Giao diện người đọc: theo máy (mặc định), sáng hoặc tối. Lưu trong trình duyệt; index.html áp dụng trước khi vẽ trang để không nháy.
const THEME_KEY = 'invstock_theme'
const THEMES = [
  { id: 'auto', label: 'Theo máy', icon: <><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></> },
  { id: 'light', label: 'Sáng', icon: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></> },
  { id: 'dark', label: 'Tối', icon: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" /> }
]
const applyTheme = t => {
  const root = document.documentElement
  if (t === 'light' || t === 'dark') root.dataset.theme = t
  else delete root.dataset.theme
}
// Sáng/tối: biểu tượng mặt trời khi đang sáng, mặt trăng khi đang tối; bấm để đổi. Chưa chọn thì theo máy.
const systemDark = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
function ThemeToggle() {
  const [theme, setTheme] = useState(() => { const t = storage.get(THEME_KEY, 'auto'); return t === 'light' || t === 'dark' ? t : (systemDark() ? 'dark' : 'light') })
  const chosen = useRef(storage.get(THEME_KEY, 'auto') !== 'auto')
  useEffect(() => { if (chosen.current) { applyTheme(theme); storage.set(THEME_KEY, theme) } else applyTheme('auto') }, [theme])
  const cur = THEMES.find(x => x.id === theme), next = theme === 'dark' ? 'light' : 'dark'
  return <button type="button" className="rl-theme rl-icon-btn" onClick={() => { chosen.current = true; setTheme(next) }}
    title={`Giao diện ${cur.label.toLowerCase()}. Bấm để chuyển sang giao diện ${next === 'dark' ? 'tối' : 'sáng'}`} aria-label={`Giao diện ${cur.label.toLowerCase()}, chuyển sang ${next === 'dark' ? 'tối' : 'sáng'}`}>
    <svg viewBox="0 0 24 24" aria-hidden="true">{cur.icon}</svg>
  </button>
}

function BackToTop() {
  const [show, setShow] = useState(false)
  useEffect(() => {
    const on = () => setShow(window.scrollY > 900)
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])
  return show ? <button className="rl-top" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="Lên đầu trang">↑</button> : null
}

function ReportSection({ id, title, kicker, blocks, children }) {
  const prefix = useContext(IdPrefix)
  return <section className="rl-section" id={prefix + id}>
    {kicker && <div className="rl-kicker">{kicker}</div>}
    <h2>{title}{blocks && <BlockTag paths={blocks} />}</h2>
    {children}
  </section>
}

// Mã trạng thái tiếng Anh viết trong văn bản (WATCH, RESTRICTED…) được đọc thành nhãn tiếng Việt.
// Chỉ thay đúng mã viết hoa đứng riêng; nội dung gốc trong JSON không đổi.
const CODE_VI = Object.fromEntries([DECISION, GATE, THESIS].flatMap(m => Object.entries(m).map(([k, v]) => [k, v.vi])))
const CODE_RE = new RegExp(`(?<![A-Za-z0-9_-])(${Object.keys(CODE_VI).sort((a, b) => b.length - a.length).map(k => k.replace(/[/]/g, '\\/')).join('|')})(?![A-Za-z0-9_-])`, 'g')
const viCodes = text => typeof text === 'string' ? text.replace(CODE_RE, m => CODE_VI[m]) : text

function Prose({ text }) {
  if (!text) return null
  return <div className="rl-prose">{viCodes(String(text)).split(/\n{2,}/).map((p, i) => <p key={i}><Term>{p}</Term></p>)}</div>
}

function BulletList({ items, tone = '' }) {
  if (!items?.length) return <p className="rl-muted">Không có.</p>
  return <ul className={`rl-bullets ${tone}`}>{items.map((x, i) => <li key={i}><Term>{viCodes(x)}</Term></li>)}</ul>
}

/* ---------- Các khối của Full Research ---------- */

// Ô giải thích thuật ngữ: rê chuột (hoặc focus bằng bàn phím) để xem nhanh, bấm để ghim mở; Esc hoặc bấm ra ngoài để đóng.
function InfoTip({ label, children }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const onDoc = e => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const onKey = e => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDoc); document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey) }
  }, [open])
  return <span className={`rl-info ${open ? 'open' : ''}`} ref={ref}>
    <button type="button" className="rl-info-btn" aria-expanded={open} aria-label={`Giải thích: ${label}`}
      onClick={e => { e.preventDefault(); e.stopPropagation(); setOpen(!open) }}>?</button>
    <span className="rl-info-pop" role="tooltip">{children}</span>
  </span>
}

// Tên dễ hiểu cho 5 chỉ số đầu bài, kèm giải thích; thuật ngữ gốc của khung phân tích vẫn ghi ở cuối mỗi giải thích.
const KF = {
  decision: { label: 'Kết luận', term: 'Quyết định (Decision)',
    what: 'Hành động mà bài nghiên cứu đề xuất với cổ phiếu này ở thời điểm đánh giá.',
    how: 'Theo dõi: quan sát, chưa mua thêm. Tích lũy: có thể mua dần khi giá phù hợp. Nắm giữ: giữ nếu đang có. Chốt lời: cân nhắc bán bớt. Thoát / đánh giá lại: luận điểm không còn đúng.' },
  risk: { label: 'Mức rủi ro', term: 'Cổng rủi ro (Risk Gate)',
    what: 'Bộ lọc an toàn đứng trước kết luận: dù định giá hấp dẫn, rủi ro chưa qua cổng thì vẫn không nâng kết luận lên mua.',
    how: 'Đạt: không có rủi ro chặn. Thận trọng: có rủi ro cần theo dõi. Hạn chế: còn điểm trọng yếu chưa xác minh, chưa mua thêm. Bị chặn: rủi ro nghiêm trọng.' },
  score: { label: 'Điểm chất lượng', term: 'Scorecard 15 tiêu chí',
    what: 'Điểm tổng hợp từ 15 tiêu chí về kinh doanh, tài chính, quản trị, định giá và thời điểm, thang 0–100.',
    how: 'Điểm "tạm" khi dữ liệu chưa đủ để chấm chính thức. Độ phủ dữ liệu cho biết bao nhiêu phần trăm tiêu chí có bằng chứng; độ phủ thấp thì điểm kém chắc chắn.' },
  value: { label: 'Giá trị ước tính', term: 'Giá trị hợp lý (Fair Value)',
    what: 'Giá trị một cổ phiếu theo mô hình định giá của bài (VND/cổ phiếu), không phải giá mục tiêu ngắn hạn.',
    how: 'So với giá tham chiếu: giá thấp hơn giá trị ước tính càng nhiều thì càng có dư địa. Xem mục Định giá để biết phương pháp và các kịch bản.' },
  mos: { label: 'Biên an toàn', term: 'Margin of Safety (MOS)',
    what: 'Phần giá đang thấp hơn giá trị ước tính, tính bằng 1 − giá ÷ giá trị ước tính.',
    how: 'Khung phân tích chỉ xem xét mua khi biên an toàn đạt mức tối thiểu (ví dụ 35%), để chừa chỗ cho sai số của mô hình. "Giá mua tối đa" là mức giá để đạt đúng mức tối thiểu đó.' }
}
const DECISION_PLAIN = { WATCH: 'Quan sát, chưa mua thêm', ACCUMULATE: 'Có thể mua dần', HOLD: 'Giữ nếu đang có, không mua thêm',
  'TAKE PROFIT': 'Cân nhắc bán bớt', 'EXIT/RE-EVALUATE': 'Thoát hoặc đánh giá lại' }
const GATE_PLAIN = { PASS: 'Không có rủi ro chặn quyết định', CAUTION: 'Có rủi ro cần theo dõi', RESTRICTED: 'Chưa mua thêm cho tới khi xác minh xong', BLOCKED: 'Rủi ro nghiêm trọng, không xem xét mua' }

function KfLabel({ k }) {
  const d = KF[k]
  return <span className="rl-kf-label">{d.label}<InfoTip label={d.label}>
    <b>{d.label}</b>{d.what}<span className="rl-info-how">{d.how}</span><small>Thuật ngữ gốc: {d.term}</small>
  </InfoTip></span>
}

function KeyFacts({ data, p }) {
  const v = p.valuation || {}
  const sc = p.scorecard || {}
  const provisional = data.official_total == null
  const fv = v.fair_value ?? data.fair_value, px = v.price ?? data.price
  const mos = v.mos ?? data.mos, req = v.required_mos ?? data.required_mos
  const mosOk = isNum(mos) && isNum(req) && mos >= req
  const gaps = p.risk?.critical_gaps?.length || 0
  const thesis = data.thesis_status || p.decision?.thesis_status
  return <div className="rl-keyfacts">
    <div className="rl-kf">
      <KfLabel k="decision" />
      <Badge map={DECISION} value={data.decision_status} className="lg" />
      <small>{DECISION_PLAIN[data.decision_status] || '—'}{thesis ? <> · luận điểm <span className={`rl-tone-text tone-${THESIS[thesis]?.tone || 'gray'}`}>{(THESIS[thesis]?.vi || thesis).toLowerCase()}</span></> : null}</small>
    </div>
    <div className="rl-kf">
      <KfLabel k="risk" />
      <Badge map={GATE} value={data.risk_gate} className="lg" />
      <small>{gaps ? `${gaps} điểm trọng yếu cần xác minh` : GATE_PLAIN[data.risk_gate] || '—'}</small>
    </div>
    <div className="rl-kf">
      <KfLabel k="score" />
      <strong>{score(data.official_total ?? data.normalized_score)}<small>/100</small>{provisional && <em className="rl-kf-tag">tạm</em>}</strong>
      <small>Dựa trên {num(sc.coverage ?? data.score_coverage, 0)}% dữ liệu cần có · độ tin cậy {(CONFIDENCE[sc.confidence || data.score_confidence]?.vi || '—').toLowerCase()}</small>
    </div>
    <div className="rl-kf">
      <KfLabel k="value" />
      <strong>{price(fv)}<small> đ</small></strong>
      <small>{isNum(px) ? `Giá tham chiếu ${price(px)} (${dateText(v.price_date ?? data.price_date)})` : 'Chưa có giá tham chiếu'}</small>
    </div>
    <div className="rl-kf">
      <KfLabel k="mos" />
      <strong className={isNum(mos) ? (mosOk ? 'good' : 'warn') : ''}>{pct(mos)}</strong>
      {isNum(mos) && isNum(req) && <div className="rl-kf-bar" title={`Biên an toàn ${pct(mos)} / yêu cầu ${pct(req)}`}>
        <i style={{ width: `${Math.max(0, Math.min(100, (mos / req) * 100))}%` }} className={mosOk ? 'ok' : ''} /></div>}
      <small>{isNum(mos) && isNum(req)
        ? (mosOk ? `Đạt mức tối thiểu ${pct(req)}` : `Cần tối thiểu ${pct(req)}${isNum(v.max_buy ?? data.max_buy) ? `, tức giá ≤ ${price(v.max_buy ?? data.max_buy)}` : ''}`)
        : 'Chưa đủ căn cứ để tính'}</small>
    </div>
  </div>
}

function ThesisBlock({ decision }) {
  if (!decision) return null
  return <>
    <div className="rl-two">
      <div className="rl-panel tone-green-soft"><h3>Luận điểm tích cực</h3><BulletList items={decision.bull_thesis} /></div>
      <div className="rl-panel tone-red-soft"><h3>Luận điểm tiêu cực</h3><BulletList items={decision.bear_thesis} /></div>
    </div>
    <div className="rl-two">
      <div className="rl-panel"><h3>Điều kiện hành động</h3><BulletList items={decision.conditions} /></div>
      <div className="rl-panel"><h3>Khi nào luận điểm sai</h3><BulletList items={decision.invalidation} /></div>
    </div>
    <dl className="rl-deflist">
      {decision.investment_type && <div><dt>Loại cơ hội</dt><dd><Term>{decision.investment_type}</Term></dd></div>}
      {decision.horizon && <div><dt>Khung thời gian</dt><dd><Term>{decision.horizon}</Term></dd></div>}
      {decision.position_context && <div><dt>Bối cảnh vị thế</dt><dd><Term>{decision.position_context}</Term></dd></div>}
    </dl>
  </>
}

function ValuationBlock({ v }) {
  if (!v) return null
  const scen = ['bear', 'base', 'bull'].map(k => ({ k, ...(v[k] || {}) }))
  const marks = [...scen.map(s => s.value), v.price, v.max_buy, v.fair_value].filter(isNum)
  const lo = marks.length ? Math.min(...marks) * 0.9 : 0
  const hi = marks.length ? Math.max(...marks) * 1.05 : 1
  const pos = x => `${((x - lo) / (hi - lo || 1)) * 100}%`
  const names = { bear: 'Xấu', base: 'Cơ sở', bull: 'Tốt' }
  const sameMethod = scen.every(x => x.method && x.method === scen[0].method)
  // Giá hiện tại ghi trên trục, Mua tối đa ghi dưới trục: hai vạch gần nhau không đè nhãn.
  // Nếu giá hiện tại sát một kịch bản (nhãn kịch bản cũng ở trên), đẩy nhãn giá lên hàng thứ hai.
  const frac = x => (x - lo) / (hi - lo || 1)
  const priceHigh = isNum(v.price) && scen.some(s => isNum(s.value) && Math.abs(frac(s.value) - frac(v.price)) < 0.16)
  return <>
    {marks.length > 1 && <div className={`rl-scale${priceHigh ? ' price-high' : ''}`} aria-label="Thang định giá">
      <div className="rl-scale-track">
        {isNum(scen[0].value) && isNum(scen[2].value) && <div className="rl-scale-range" style={{ left: pos(scen[0].value), width: `calc(${pos(scen[2].value)} - ${pos(scen[0].value)})` }} />}
        {scen.filter(s => isNum(s.value)).map(s => <div key={s.k} className={`rl-scale-mark scen ${s.k}`} style={{ left: pos(s.value) }}><span>{names[s.k]}<b>{price(s.value)}</b></span></div>)}
        {isNum(v.price) && <div className={`rl-scale-mark price${priceHigh ? ' high' : ''}`} style={{ left: pos(v.price) }}><span>Giá hiện tại<b>{price(v.price)}</b></span></div>}
        {isNum(v.max_buy) && <div className="rl-scale-mark maxbuy" style={{ left: pos(v.max_buy) }}><span>Mua tối đa<b>{price(v.max_buy)}</b></span></div>}
      </div>
    </div>}
    {[v.upside, v.downside, v.reward_risk, v.target_price].some(isNum) && <div className="rl-stat-row">
      <div><span>Tiềm năng tăng</span><b className="good">{pct(v.upside)}</b></div>
      <div><span>Rủi ro giảm</span><b className="warn">{pct(v.downside)}</b></div>
      <div><span>Lợi nhuận / rủi ro</span><b>{isNum(v.reward_risk) ? `${num(v.reward_risk)}x` : "—"}</b></div>
      <div><span>Giá mục tiêu</span><b>{price(v.target_price)}</b></div>
    </div>}
    {v.target_horizon && <p className="rl-note">Giá mục tiêu: {v.target_horizon}</p>}
    <div className="rl-scenarios">
      {scen.map(s => <div key={s.k} className={`rl-panel scen-${s.k}`}>
        <div className="rl-scen-head"><h3>Kịch bản {names[s.k].toLowerCase()}</h3><b>{price(s.value)}</b></div>
        {isNum(s.probability) && <div className="rl-muted rl-small">Xác suất {pct(s.probability)}</div>}
        <BulletList items={s.assumptions} />
        {s.method && !sameMethod && <p className="rl-note"><Term>{s.method}</Term> <Refs ids={s.source_ids} /></p>}
      </div>)}
    </div>
    {sameMethod && <p className="rl-note"><b>Phương pháp các kịch bản:</b> <Term>{scen[0].method}</Term> <Refs ids={[...new Set(scen.flatMap(s => s.source_ids || []))]} /></p>}
    {v.limitations?.length > 0 && <Gaps items={v.limitations} title="Giới hạn của định giá" />}
    {(v.methods?.length > 0 || v.sensitivity?.length > 0) && <details className="rl-more">
      <summary>Phương pháp và độ nhạy</summary>
      <div className="rl-two">
        {v.methods?.length > 0 && <div><h3>Phương pháp</h3><BulletList items={v.methods} /></div>}
        {v.sensitivity?.length > 0 && <div><h3>Độ nhạy</h3><BulletList items={v.sensitivity} /></div>}
      </div>
    </details>}
  </>
}

function ScoreBar({ value }) {
  if (!isNum(value)) return <div className="rl-scorebar empty"><span>Chưa chấm</span></div>
  return <div className={`rl-scorebar s${Math.round(value)}`}><i style={{ width: `${value * 10}%` }} /><b>{value}</b></div>
}

function ScorecardBlock({ scorecard, criteria }) {
  const [open, setOpen] = useState(null)
  if (!scorecard?.criteria) return <p className="rl-muted">Không có scorecard.</p>
  const meta = Object.fromEntries((criteria || []).map(c => [c.criterion_id, c]))
  const rows = Object.entries(scorecard.criteria).map(([id, c]) => ({ id, ...c, meta: meta[id] }))
  const groups = []
  rows.forEach(r => {
    const g = r.meta?.grp || 'other'
    let grp = groups.find(x => x.g === g)
    if (!grp) { grp = { g, rows: [] }; groups.push(grp) }
    grp.rows.push(r)
  })
  return <>
    <div className="rl-stat-row">
      <div><span>Điểm chuẩn hóa</span><b>{score(scorecard.normalized_score)}</b></div>
      <div><span>Điểm chính thức</span><b>{score(scorecard.official_total)}</b></div>
      <div><span>Độ phủ dữ liệu</span><b>{num(scorecard.coverage, 0)}%</b></div>
      <div><span>Độ tin cậy</span><b><Badge map={CONFIDENCE} value={scorecard.confidence} code={false} /></b></div>
    </div>
    {scorecard.confidence_reason && <p className="rl-note">{scorecard.confidence_reason}</p>}
    <div className="rl-criteria">
      {groups.map(grp => <div key={grp.g} className="rl-criteria-group">
        <div className="rl-criteria-group-title">{GROUP[grp.g] || (grp.g === 'other' ? 'Tiêu chí' : titleCase(grp.g))}</div>
        {grp.rows.map(r => <div key={r.id} className={`rl-criterion ${open === r.id ? 'open' : ''}`}>
          <button className="rl-criterion-row" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
            <span className="rl-criterion-name"><b>{r.id}</b> {r.meta?.name || ''}{r.meta?.is_critical && <em title="Tiêu chí trọng yếu">trọng yếu</em>}</span>
            <span className="rl-criterion-weight">{r.meta?.weight != null ? `×${r.meta.weight}` : ''}</span>
            <ScoreBar value={r.score} />
          </button>
          {open === r.id && <div className="rl-criterion-detail">
            <p><Term>{r.rationale || '—'}</Term> <Refs ids={r.source_ids} /></p>
            {r.benchmark && <p className="rl-muted rl-small">So sánh với: {r.benchmark}</p>}
          </div>}
        </div>)}
      </div>)}
    </div>
    <p className="rl-muted rl-small">Bấm vào từng tiêu chí để xem lý do chấm điểm. Thang điểm 0–10; ×n là trọng số.</p>
  </>
}

function RiskBlock({ risk }) {
  if (!risk) return null
  return <>
    <div className="rl-gate-line">Mức rủi ro: <Badge map={GATE} value={risk.gate} className="lg" /></div>
    {risk.critical_gaps?.length > 0 && <Gaps items={risk.critical_gaps} title="Điểm trọng yếu chưa xác minh" />}
    <div className="rl-risks">
      {(risk.items || []).map((r, i) => <div className="rl-risk" key={i}>
        <div className="rl-risk-head">
          <h3><Term>{r.description}</Term></h3>
          <div className="rl-risk-tags">
            <span>Khả năng <Badge map={LEVEL} value={r.likelihood} code={false} /></span>
            <span>Tác động <Badge map={LEVEL} value={r.impact} code={false} /></span>
          </div>
        </div>
        <p><span className="rl-muted">Cách theo dõi / giảm thiểu:</span> <Term>{r.mitigation}</Term> <Refs ids={r.source_ids} /></p>
      </div>)}
    </div>
  </>
}

/* Danh sách phản biện gọn: mỗi dòng một kết luận, bằng chứng và phần còn thiếu ngay bên dưới. */
function OpinionList({ items, labels, numbered }) {
  const entries = Object.entries(items || {})
  if (!entries.length) return null
  const impacts = [...new Set(entries.map(([, x]) => x.decision_impact).filter(Boolean))]
  const sharedImpact = impacts.length === 1 && entries.length > 2 ? impacts[0] : null
  return <>
    {sharedImpact && <p className="rl-note"><b>Tác động chung đến quyết định:</b> <Term>{sharedImpact}</Term></p>}
    <ol className={`rl-qa ${numbered ? 'numbered' : 'labelled'}`}>{entries.map(([key, x], i) => <li key={key}>
      <div className="rl-qa-row">
        <span className="rl-qa-key">{numbered ? String(i + 1).padStart(2, '0') : (labels?.[key] || titleCase(key))}</span>
        <span className="rl-qa-title"><Term>{x.conclusion}</Term></span>
        <Badge map={CONFIDENCE} value={x.confidence} code={false} className="sm" />
      </div>
      <div className="rl-qa-body">
        <div className="rl-qa-evidence"><Term>{x.evidence}</Term> <Refs ids={x.source_ids} /></div>
        {x.decision_impact && !sharedImpact && <div className="rl-qa-extra"><span>Tác động:</span> <Term>{x.decision_impact}</Term></div>}
        {x.gaps?.length > 0 && <div className="rl-qa-extra"><span>Còn thiếu:</span> <Term>{x.gaps.join('; ')}</Term></div>}
      </div>
    </li>)}</ol>
  </>
}

/* ---------- Số liệu ---------- */

const UNIT_PCT = new Set(['%'])
const UNIT_FRACTION = new Set(['fraction'])
const UNIT_MULTIPLE = new Set(['x', 'lần'])

function formatMetric(m) {
  if (!isNum(m.value)) return null
  const v = m.value
  if (UNIT_FRACTION.has(m.unit)) return `${(v * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`
  if (UNIT_PCT.has(m.unit)) return `${v.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`
  if (UNIT_MULTIPLE.has(m.unit)) return `${v.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}x`
  const abs = Math.abs(v)
  return v.toLocaleString('vi-VN', { maximumFractionDigits: abs >= 100 ? 0 : abs >= 10 ? 1 : 2 })
}
const unitLabel = u => (UNIT_PCT.has(u) || UNIT_FRACTION.has(u) || UNIT_MULTIPLE.has(u)) ? '' : u

function MetricCell({ m }) {
  const text = formatMetric(m)
  const tip = [m.period, CLASSIFICATION[m.classification], m.verification === 'VERIFIED' ? 'Đã xác minh' : m.verification === 'UNVERIFIED' ? 'Chưa xác minh' : null, m.method, m.missing_reason].filter(Boolean).join(' · ')
  return <span className={`rl-val ${m.verification === 'UNVERIFIED' ? 'unverified' : ''} ${(m.value ?? 0) < 0 ? 'neg' : ''}`} title={tip}>
    {text ?? <span className="rl-muted">—</span>}
  </span>
}

// Nhóm kỳ: năm, quý, lũy kế/khác, để bảng không bị trải dài và thưa.
function periodGroup(p) {
  const s = String(p)
  if (/^(FY)?\d{4}[A-Z]?$/i.test(s)) return 'year'
  if (/^Q\d/i.test(s) || /^\d{4}Q\d/i.test(s)) return 'quarter'
  return 'other'
}
const PERIOD_GROUP_TITLE = { year: 'Theo năm', quarter: 'Theo quý', other: 'Lũy kế / thời điểm khác' }

function PivotTable({ rows, periods, title }) {
  return <div className="rl-pivot-block">
    {title && <div className="rl-pivot-title">{title}</div>}
    <div className="rl-table-wrap"><table className="rl-table rl-pivot">
      <thead><tr><th>Chỉ tiêu</th>{periods.map(p => <th key={p} className="num">{p}</th>)}</tr></thead>
      <tbody>{rows.map(r => <tr key={r.key}>
        <th scope="row"><Term>{r.name}</Term>{unitLabel(r.unit) && <small>{r.unit}</small>}</th>
        {periods.map(p => { const m = r.byPeriod.get(p); return <td key={p} className="num">{m ? <MetricCell m={m} /> : ''}</td> })}
      </tr>)}</tbody>
    </table></div>
  </div>
}

function MetricTiles({ metrics }) {
  return <div className="rl-tiles">{metrics.map((m, i) => <div className="rl-tile" key={i}>
    <span className="rl-tile-name"><Term>{m.name}</Term></span>
    <span className="rl-tile-value"><MetricCell m={m} />{isNum(m.value) && unitLabel(m.unit) && <small>{m.unit}</small>}</span>
    <span className="rl-tile-period">{m.period}{m.verification === 'UNVERIFIED' ? ' · chưa xác minh' : ''}</span>
  </div>)}</div>
}

function MetricsDetail({ metrics }) {
  return <div className="rl-table-wrap"><table className="rl-table rl-flat">
    <thead><tr><th>Chỉ tiêu</th><th>Kỳ</th><th className="num">Giá trị</th><th>Loại</th><th>Nguồn</th></tr></thead>
    <tbody>{metrics.map((m, i) => <tr key={i}>
      <th scope="row"><Term>{m.name}</Term>{m.method && <small>{m.method}</small>}{m.missing_reason && <small>Thiếu: {m.missing_reason}</small>}</th>
      <td>{m.period}</td>
      <td className="num"><MetricCell m={m} />{isNum(m.value) && unitLabel(m.unit) && <small className="rl-muted"> {m.unit}</small>}</td>
      <td><span className="rl-cls">{CLASSIFICATION[m.classification] || m.classification}{m.verification === 'VERIFIED' ? ' · ✓' : ''}</span></td>
      <td><Refs ids={m.source_ids} /></td>
    </tr>)}</tbody>
  </table></div>
}

function MetricsView({ metrics }) {
  const [detail, setDetail] = useState(false)
  if (!metrics?.length) return null
  const byName = new Map()
  metrics.forEach(m => {
    const key = `${m.name}|${m.unit}`
    if (!byName.has(key)) byName.set(key, { key, name: m.name, unit: m.unit, list: [] })
    byName.get(key).list.push(m)
  })
  const series = [...byName.values()].filter(r => new Set(r.list.map(m => m.period)).size > 1)
  const inSeries = new Set(series.flatMap(r => r.list))
  const singles = metrics.filter(m => !inSeries.has(m))
  const groups = ['year', 'quarter', 'other'].map(g => {
    const periods = [...new Set(series.flatMap(r => r.list.map(m => m.period)).filter(p => periodGroup(p) === g))]
    const rows = series.map(r => ({ ...r, byPeriod: new Map(r.list.filter(m => periodGroup(m.period) === g).map(m => [m.period, m])) }))
      .filter(r => r.byPeriod.size > 0)
    return { g, periods, rows }
  }).filter(x => x.periods.length && x.rows.length)
  const multi = groups.length > 1
  const unverified = metrics.filter(m => m.verification === 'UNVERIFIED').length
  return <div className="rl-metrics">
    {detail ? <MetricsDetail metrics={metrics} /> : <>
      {groups.map(x => <PivotTable key={x.g} rows={x.rows} periods={x.periods} title={multi ? PERIOD_GROUP_TITLE[x.g] : null} />)}
      {singles.length > 0 && <MetricTiles metrics={singles} />}
    </>}
    <div className="rl-metrics-foot">
      <span>{unverified ? `${unverified}/${metrics.length} số liệu chưa xác minh (chữ nghiêng)` : 'Số liệu đã xác minh'}</span>
      <button className="rl-link" onClick={() => setDetail(!detail)}>{detail ? 'Xem dạng gọn' : 'Xem nguồn và phương pháp'}</button>
    </div>
  </div>
}

function ModuleBody({ m, showGaps = true }) {
  if (!m) return null
  return <>
    <Prose text={m.analysis} />
    {m.source_ids?.length > 0 && <div className="rl-refs-line"><span>Nguồn:</span><Refs ids={m.source_ids} /></div>}
    <MetricsView metrics={m.metrics} />
    {showGaps && <Gaps items={m.gaps} />}
  </>
}

function Chapter({ modules, keys }) {
  const prefix = useContext(IdPrefix)
  const present = keys.filter(k => modules?.[k])
  if (!present.length) return null
  return present.map(k => <div className="rl-sub" id={`${prefix}module-${k}`} key={k}>
    {present.length > 1 ? <h3 className="rl-sub-title">{MODULES[k] || titleCase(k)}<BlockTag paths={[`/modules/${k}`]} /></h3>
      : <BlockTag paths={[`/modules/${k}`]} standalone />}
    <ModuleBody m={modules[k]} />
  </div>)
}

function CatalystBlock({ items }) {
  if (!items?.length) return <p className="rl-muted">Không có catalyst.</p>
  return <ol className="rl-publine">{items.map((c, i) => <li key={i}>
    <div className="rl-timeline-when">{c.window}</div>
    <div className="rl-timeline-body">
      <h3><Term>{c.event}</Term> <Refs ids={c.source_ids} /></h3>
      <dl className="rl-deflist compact">
        <div><dt>Điều kiện</dt><dd><Term>{c.condition}</Term></dd></div>
        <div><dt>Nếu xảy ra</dt><dd><Term>{c.impact}</Term></dd></div>
        <div><dt>Nếu không</dt><dd><Term>{c.failure_effect}</Term></dd></div>
      </dl>
    </div>
  </li>)}</ol>
}

function MonitoringBlock({ items }) {
  if (!items?.length) return <p className="rl-muted">Không có chỉ tiêu theo dõi.</p>
  const sorted = [...items].sort((a, b) => String(a.review_date || '9').localeCompare(String(b.review_date || '9')))
  return <div className="rl-table-wrap"><table className="rl-table rl-stack">
    <thead><tr><th>Chỉ tiêu</th><th>Ngưỡng</th><th>Hành động</th><th>Ngày xem lại</th></tr></thead>
    <tbody>{sorted.map((m, i) => <tr key={i}>
      <th scope="row" data-label="Chỉ tiêu"><Term>{m.metric}</Term></th><td data-label="Ngưỡng"><Term>{m.threshold}</Term></td><td data-label="Hành động"><Term>{m.action}</Term></td><td data-label="Xem lại">{dateText(m.review_date)}</td>
    </tr>)}</tbody>
  </table></div>
}

const TIER = { 1: 'Bậc 1 · Công bố chính thức', 2: 'Bậc 2', 3: 'Bậc 3', 4: 'Bậc 4 · Công ty chứng khoán', 5: 'Bậc 5' }

function SourcesBlock({ sources }) {
  const prefix = useContext(IdPrefix)
  if (!sources?.length) return <p className="rl-muted">Không có nguồn.</p>
  return <ol className="rl-sources">{sources.map(s => <li key={s.id} id={`${prefix}src-${s.id}`}>
    <span className="rl-source-id">{s.id}</span>
    <div>
      <div className="rl-source-title">{/^https?:\/\//i.test(s.locator) ? <a href={s.locator} target="_blank" rel="noreferrer">{s.title}</a> : s.title}</div>
      <div className="rl-muted rl-small">{TIER[s.tier] || `Bậc ${s.tier}`} · Công bố {dateText(s.published_on)} · Truy cập {dateText(s.accessed_on)}{!/^https?:\/\//i.test(s.locator) && s.locator ? ` · ${s.locator}` : ''}</div>
    </div>
  </li>)}</ol>
}

// Dòng phụ dưới tiêu đề bài: ngành (liên kết tới trang ngành ICB), kỳ báo cáo, nút theo dõi.
function SectorSub({ data, star = true }) {
  const c = icbOf(data)
  return <>{c.industry ? <a href={sectorHref(c.code)} className="rl-sector-link" title={`Ngành ICB ${c.code}${data.sector && data.sector !== c.label ? ` · ${data.sector}` : ''}`}>{c.label}</a> : data.sector}
    {data.reporting_period ? ` · Kỳ báo cáo: ${data.reporting_period}` : ''}
    {star && data.ticker && <span className="rl-sub-star"><StarButton item={data} /></span>}</>
}

function ReportHeader({ kicker, title, sub, chips, back, aside }) {
  const main = <>
    {kicker && <div className="rl-kicker">{kicker}</div>}
    <h1>{title}</h1>
    {sub && <div className="rl-report-sub">{sub}</div>}
    {chips}
  </>
  const backLink = back || <a className="rl-back" href={LIB}>← Stock Tracker</a>
  // Có ô giá bên phải: liên kết quay lại nằm trong cột trái để hai cột cao bằng nhau, không để khoảng trống dưới tên.
  return <section className={`rl-report-head${aside ? ' has-aside' : ''}`}>
    {aside ? <div className="rl-report-cols"><div className="rl-report-main">{backLink}{main}</div>{aside}</div> : <>{backLink}{main}</>}
  </section>
}

// Bố cục bài research theo trình tự đọc: kết luận → định giá → doanh nghiệp → tài chính → rủi ro → theo dõi → phản biện.
const CHAPTERS = [
  { id: 'doanh-nghiep', title: 'Doanh nghiệp và ngành', keys: ['company_intelligence', 'industry_macro', 'competitive_advantage', 'assets_projects'] },
  { id: 'tai-chinh', title: 'Tài chính', keys: ['financial_performance', 'financial_forensics', 'debt_liquidity'] },
  { id: 'quan-tri', title: 'Sở hữu và quản trị', keys: ['ownership_governance'] },
  { id: 'du-phong', title: 'Dự phóng tăng trưởng', keys: ['growth_forecast'] }
]
const PLACED = new Set(['executive_summary', 'decision_monitoring', 'valuation_engine', 'scorecard_risk', 'catalysts_expectations', ...CHAPTERS.flatMap(c => c.keys)])

// Danh sách mục của một bài, dùng cho mục lục và cho ô "Đi tới mục" trong chế độ so sánh.
function researchSections(data) {
  if (!data) return []
  const p = data.payload || {}
  const mods = p.modules || {}
  const other = Object.keys(mods).some(k => !PLACED.has(k))
  return [
    { id: 'tom-tat', title: 'Tóm tắt', show: true },
    { id: 'luan-diem', title: 'Luận điểm', show: !!p.decision },
    { id: 'dinh-gia', title: 'Định giá', show: !!p.valuation || !!mods.valuation_engine },
    ...CHAPTERS.map(c => ({ id: c.id, title: c.title, show: c.keys.some(k => mods[k]) })),
    { id: 'khac', title: 'Phân tích khác', show: other },
    { id: 'scorecard', title: 'Scorecard', show: !!p.scorecard },
    { id: 'rui-ro', title: 'Rủi ro', show: !!p.risk },
    { id: 'catalyst', title: 'Catalyst và theo dõi', show: !!p.catalysts?.length || !!p.monitoring?.length || !!mods.catalysts_expectations },
    { id: 'phan-bien', title: 'Phản biện', show: !!p.core10 || !!p.committee },
    { id: 'nguon', title: 'Nguồn', show: true }
  ].filter(s => s.show).map(({ id, title }) => ({ id, title }))
}

// Nội dung bài research; dùng chung cho trang đọc và các khung đọc song song.
function ResearchArticle({ data, criteria }) {
  const p = data.payload || {}
  const mods = p.modules || {}
  const otherKeys = Object.keys(mods).filter(k => !PLACED.has(k))
  return <GlossaryScope sector={data.sector}><article className="rl-article">
    <ReportSection id="tom-tat" title="Tóm tắt" blocks={['/modules/executive_summary']}>
      {mods.executive_summary ? <div className="rl-summary">
        <ModuleBody m={mods.executive_summary} />
      </div> : <p className="rl-muted">Không có tóm tắt.</p>}
    </ReportSection>

    {p.decision && <ReportSection id="luan-diem" title="Luận điểm đầu tư" blocks={['/decision', '/modules/decision_monitoring']}>
      {mods.decision_monitoring?.analysis && <Prose text={mods.decision_monitoring.analysis} />}
      <ThesisBlock decision={p.decision} />
      {mods.decision_monitoring?.metrics?.length > 0 && <MetricsView metrics={mods.decision_monitoring.metrics} />}
      <Gaps items={mods.decision_monitoring?.gaps} />
    </ReportSection>}

    {(p.valuation || mods.valuation_engine) && <ReportSection id="dinh-gia" title="Định giá" blocks={['/valuation', '/modules/valuation_engine']} kicker={`Đơn vị: ${p.valuation?.currency || 'VND'}/cổ phiếu`}>
      <ValuationBlock v={p.valuation} />
      {mods.valuation_engine && <div className="rl-sub">
        <h3 className="rl-sub-title">Mô hình định giá</h3>
        <ModuleBody m={mods.valuation_engine} />
      </div>}
    </ReportSection>}

    {CHAPTERS.map(c => c.keys.some(k => mods[k]) && <ReportSection id={c.id} title={c.title} key={c.id}>
      <Chapter modules={mods} keys={c.keys} />
    </ReportSection>)}

    {otherKeys.length > 0 && <ReportSection id="khac" title="Phân tích khác"><Chapter modules={mods} keys={otherKeys} /></ReportSection>}

    {p.scorecard && <ReportSection id="scorecard" title="Scorecard 15 tiêu chí" blocks={['/scorecard']}><ScorecardBlock scorecard={p.scorecard} criteria={criteria} /></ReportSection>}

    {p.risk && <ReportSection id="rui-ro" title="Rủi ro" blocks={['/risk', '/modules/scorecard_risk']}>
      {mods.scorecard_risk?.analysis && <Prose text={mods.scorecard_risk.analysis} />}
      <RiskBlock risk={p.risk} />
      {mods.scorecard_risk?.metrics?.length > 0 && <MetricsView metrics={mods.scorecard_risk.metrics} />}
    </ReportSection>}

    {(p.catalysts?.length > 0 || p.monitoring?.length > 0 || mods.catalysts_expectations) && <ReportSection id="catalyst" title="Catalyst và theo dõi" blocks={['/catalysts', '/monitoring', '/modules/catalysts_expectations']}>
      {mods.catalysts_expectations && <ModuleBody m={mods.catalysts_expectations} />}
      {p.catalysts?.length > 0 && <><h3 className="rl-sub-title">Sự kiện sắp tới</h3><CatalystBlock items={p.catalysts} /></>}
      {p.monitoring?.length > 0 && <><h3 className="rl-sub-title">Chỉ tiêu cần theo dõi</h3><MonitoringBlock items={p.monitoring} /></>}
    </ReportSection>}

    {(p.core10 || p.committee) && <ReportSection id="phan-bien" title="Phản biện" blocks={['/core10', '/committee']}>
      {p.core10 && <div className="rl-sub"><h3 className="rl-sub-title">10 câu hỏi cốt lõi</h3><OpinionList items={p.core10} numbered /></div>}
      {p.committee && <div className="rl-sub"><h3 className="rl-sub-title">Hội đồng đầu tư · 6 góc nhìn</h3><OpinionList items={p.committee} labels={COMMITTEE} /></div>}
    </ReportSection>}

    <ReportSection id="nguon" title="Nguồn tham khảo">
      <SourcesBlock sources={p.sources} />
      {p.metadata?.change_log?.length > 0 && <details className="rl-changelog"><summary>Lịch sử thay đổi (R{data.revision})</summary><BulletList items={p.metadata.change_log} /></details>}
      <div className="rl-meta">Công bố {dateText(data.published_at)} · R{data.revision} · Schema {data.schema_version} · SHA-256 <code>{data.sha256}</code></div>
    </ReportSection>
  </article></GlossaryScope>
}

const useSourceMap = data => useMemo(() => Object.fromEntries((data?.payload?.sources || []).map(s => [s.id, s])), [data])

/* ---------- Khối nội dung (tài liệu 13, giai đoạn 2: đọc trực tiếp 14 module và cấu phần top-level) ---------- */

// Danh mục khối theo key của schema 02. Chưa có registry/manifest chính thức: trạng thái "đổi / giữ nguyên"
// dưới đây là so sánh hiển thị giữa các bản đã xuất bản, không phải content hash hay block version.
const BLOCKS = [
  ...Object.keys(MODULES).map(k => ({ path: `/modules/${k}`, title: MODULES[k], kind: 'module' })),
  { path: '/valuation', title: 'Định giá (số liệu chính thức)', kind: 'component' },
  { path: '/scorecard', title: 'Scorecard (điểm chính thức)', kind: 'component' },
  { path: '/risk', title: 'Rủi ro (cổng rủi ro)', kind: 'component' },
  { path: '/decision', title: 'Quyết định', kind: 'component' },
  { path: '/core10', title: '10 câu hỏi cốt lõi', kind: 'component' },
  { path: '/committee', title: 'Hội đồng 6 góc nhìn', kind: 'component' },
  { path: '/catalysts', title: 'Catalyst', kind: 'component' },
  { path: '/monitoring', title: 'Chỉ tiêu theo dõi', kind: 'component' },
  { path: '/sources', title: 'Nguồn', kind: 'component' },
  { path: '/identity', title: 'Định danh', kind: 'component' }
]
const pointer = (obj, path) => path.split('/').slice(1).reduce((o, k) => (o == null ? undefined : o[k]), obj)
const stable = v => Array.isArray(v) ? `[${v.map(stable).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`
  : JSON.stringify(v ?? null)

// Với chuỗi các bản đã xuất bản (theo revision), tính cho từng khối: mới / đổi / giữ nguyên so với bản liền trước.
function blockLineage(versions) {
  const out = {}
  BLOCKS.forEach(b => {
    let prev = null, since = null
    out[b.path] = versions.map((v, i) => {
      const cur = pointer(v.payload, b.path)
      const key = cur === undefined ? null : stable(cur)
      let state
      if (key === null) state = 'ABSENT'
      else if (i === 0 || prev === null) state = 'INITIAL'
      else state = key === prev ? 'INHERITED' : 'CHANGED'
      if (state === 'INITIAL' || state === 'CHANGED') since = v.revision
      prev = key
      return { revision: v.revision, record_id: v.record_id, state, since: key === null ? null : since }
    })
  })
  return out
}

// Tải nội dung các bản đã xuất bản (được phép xem) cùng chuỗi, đến revision đang đọc.
function useVersions(history, upToRevision) {
  const items = (history?.items || []).filter(i => i.role !== 'withdrawn' && (upToRevision == null || i.revision <= upToRevision))
  const key = items.map(i => i.record_id).join(',')
  const [state, setState] = useState({ key: '', versions: [] })
  useEffect(() => {
    if (!items.length) return
    let active = true
    Promise.all(items.map(i => fetchCached({ action: 'record', id: i.record_id }).catch(() => null)))
      .then(rs => { if (active) setState({ key, versions: rs.filter(Boolean).sort((a, b) => a.revision - b.revision) }) })
    return () => { active = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return state.key === key ? state.versions : []
}

const BlockContext = createContext(null)
const BLOCK_STATE = {
  CHANGED: { vi: 'Cập nhật', tone: 'blue' },
  INHERITED: { vi: 'Giữ nguyên', tone: 'gray' },
  INITIAL: { vi: 'Bản đầu', tone: 'gray' }
}

// Nhãn cạnh tiêu đề mục: khối này đổi ở bản đang đọc hay giữ nguyên từ bản trước.
function BlockTag({ paths, standalone = false }) {
  const ctx = useContext(BlockContext)
  const notes = useContext(NotesContext)
  const linked = notes ? [...new Map(paths.flatMap(p => notes.byPath[p] || []).map(n => [n.note_version_id, n])).values()] : []
  const noteTag = linked.length > 0 && <a className="rl-block-tag rl-note-tag" href={notes.href(linked.length === 1 ? linked[0] : null)}
    title={linked.map(n => n.title).join('\n')}>{linked.length === 1 ? 'Chuyên đề liên quan' : `${linked.length} chuyên đề liên quan`}</a>
  let tag = null
  if (ctx && ctx.count >= 2) {
    const rows = paths.map(p => ctx.at[p]).filter(r => r && r.state !== 'ABSENT')
    if (rows.length) {
      const changed = rows.some(r => r.state === 'CHANGED')
      const since = Math.max(...rows.map(r => r.since || 0))
      const text = changed ? `Cập nhật ở R${ctx.revision}` : rows.every(r => r.state === 'INITIAL') ? `Từ R${ctx.revision}` : `Giữ nguyên từ R${since}`
      tag = <span className={`rl-block-tag ${changed ? 'changed' : ''}`} title={changed ? `Nội dung khác bản R${ctx.prevRevision}` : `Nội dung giống bản R${ctx.prevRevision}`}>{text}</span>
    }
  }
  if (!tag && !noteTag) return null
  return standalone ? <div className="rl-block-tag-line">{tag}{noteTag}</div> : <>{tag}{noteTag}</>
}

// Chuyên đề đã xuất bản theo mục (chỉ dùng cho bản hiện hành: không ghép chuyên đề mới vào bản lịch sử).
const NotesContext = createContext(null)
const noteHref = (item, id) => `${stockBase(item)}/chuyen-de/${id}${sanQuery(item)}`
function NotesProvider({ item, notes, children }) {
  const value = useMemo(() => {
    if (!notes?.length) return null
    const byPath = {}
    notes.forEach(n => (n.links || []).forEach(l => { (byPath[`/modules/${l.module_key}`] ||= []).push(n) }))
    return { byPath, href: n => n ? noteHref(item, n.note_version_id) : profileHref(item, 'chuyen-de') }
  }, [notes, item.ticker, item.exchange]) // eslint-disable-line react-hooks/exhaustive-deps
  return <NotesContext.Provider value={value}>{children}</NotesContext.Provider>
}

function BlockProvider({ data, history, children }) {
  const versions = useVersions(history, data?.revision)
  const value = useMemo(() => {
    if (!data || versions.length < 2) return null
    const lin = blockLineage(versions)
    const idx = versions.findIndex(v => v.record_id === data.record_id)
    if (idx < 1) return null
    return { count: versions.length, revision: data.revision, prevRevision: versions[idx - 1].revision,
      at: Object.fromEntries(Object.entries(lin).map(([p, row]) => [p, row[idx]])) }
  }, [data, versions])
  return <BlockContext.Provider value={value}>{children}</BlockContext.Provider>
}

// Bảng khối × bản: đọc nhanh khối nào đổi ở từng revision.
// Mặc định chỉ hiện các khối có cập nhật ở ít nhất một bản; đường dẫn kỹ thuật (/modules/…) chỉ hiện khi rê chuột.
const REG_STATE = { CHANGED: 'Cập nhật', INHERITED: 'Giữ nguyên', INITIAL: 'Bản đầu' }
function MatrixTable({ heads, cells, intro }) {
  const [all, setAll] = useState(false)
  const changed = BLOCKS.filter(b => cells(b).some(c => c?.state === 'CHANGED'))
  const rows = all || !changed.length ? BLOCKS : changed
  return <>
    <h2 className="rl-ptab-h">Khối nội dung theo từng bản</h2>
    <p className="rl-muted rl-small">{intro}</p>
    <div className="rl-matrix-bar">
      <span>{changed.length ? `${changed.length} / ${BLOCKS.length} khối có cập nhật` : 'Chưa khối nào thay đổi giữa các bản'}</span>
      {changed.length > 0 && <button type="button" className="rl-link" onClick={() => setAll(!all)}>{all ? 'Chỉ hiện khối có cập nhật' : `Hiện cả ${BLOCKS.length} khối`}</button>}
    </div>
    <div className="rl-table-wrap"><table className="rl-table rl-block-matrix">
      <thead><tr><th scope="col">Khối</th>{heads}</tr></thead>
      <tbody>{rows.map(b => <tr key={b.path}>
        <th scope="row" title={b.path}>{b.title}</th>
        {cells(b).map((c, i) => <td key={i} className={c ? `rl-bm-${c.state.toLowerCase()}` : ''}>
          {!c || c.state === 'ABSENT' ? <span className="rl-muted">—</span> : <>
            {c.state === 'CHANGED' ? <b>{REG_STATE.CHANGED}</b> : c.state === 'INHERITED' ? <span className="rl-muted">{REG_STATE.INHERITED}</span> : REG_STATE.INITIAL}
            {c.note && <small className="rl-bm-rev">{c.note}</small>}</>}
        </td>)}
      </tr>)}</tbody>
    </table></div>
  </>
}

function BlockMatrix({ history, item }) {
  const versions = useVersions(history, null)
  const reg = useApi(item ? { action: 'blocks', ticker: item.ticker, exchange: item.exchange } : null, [item?.ticker, item?.exchange])
  const regRecords = reg.data?.records || []
  if (regRecords.length >= 1 && regRecords.length >= versions.length) return <RegistryMatrix records={regRecords} />
  if (versions.length < 2) return null
  const lin = blockLineage(versions)
  const changedCount = v => BLOCKS.filter(b => lin[b.path][v].state === 'CHANGED').length
  return <MatrixTable
    intro="So sánh nội dung giữa các bản đã xuất bản để biết khối nào được cập nhật, khối nào giữ nguyên."
    heads={versions.map((v, i) => <th key={v.record_id} scope="col">R{v.revision}{i > 0 && <small>{changedCount(i)} khối đổi</small>}</th>)}
    cells={b => lin[b.path]} />
}

// Bảng khối × bản theo manifest chính thức (registry, tài liệu 13): B<n> là phiên bản của khối.
function RegistryMatrix({ records }) {
  const at = records.map(r => Object.fromEntries(r.blocks.map(b => [b.path, b])))
  const changedCount = i => BLOCKS.filter(b => at[i][b.path]?.disposition === 'CHANGED').length
  return <MatrixTable
    intro={<>Theo manifest khối của từng bản, dựng từ dữ liệu gốc đã duyệt. <b>B</b> là phiên bản của khối: khối giữ nguyên thì giữ số cũ, khối cập nhật thì tăng số.{records.some(r => r.provenance_kind === 'LEGACY_BACKFILL') && ' Manifest của các bản cũ được lập bổ sung sau khi xuất bản.'}</>}
    heads={records.map((r, i) => <th key={r.record_id} scope="col">R{r.revision}{i > 0 && <small>{changedCount(i)} khối đổi</small>}</th>)}
    cells={b => at.map(row => { const c = row[b.path]; return c && { state: c.disposition, note: `B${c.block_revision}${c.change_class === 'SOURCE_REMAP' ? ' · chỉ đổi mã nguồn' : ''}` } })} />
}

// Hồ sơ cổ phiếu (tài liệu 12): Tổng quan = bản hiện hành; Chuyên đề; Cập nhật; Lịch sử các bản từng xuất bản.
// Research Narrative First (2026-11-29): mã có bài đọc thì tab đầu là "Hiểu doanh nghiệp" (bài đọc), số liệu có cấu trúc
// chuyển sang tab "Dữ liệu & định giá". Mã chưa có bài đọc giữ nguyên: tab đầu là Tổng quan (số liệu).
const PROFILE_TABS = [
  { id: 'tong-quan', title: 'Tổng quan', narrTitle: 'Hiểu doanh nghiệp' },
  { id: 'chuyen-de', title: 'Chuyên đề' },
  { id: 'du-lieu', title: 'Dữ liệu & định giá', narrOnly: true },
  { id: 'phien-ban', title: 'Phiên bản' },
  // Dashboard theo dõi: chỉ thành viên (hiện là admin) thấy tab; khách mở đường dẫn thì thấy thông báo.
  { id: 'so-lieu', title: '🔒 Số liệu', membersOnly: true },
  // InvStock Intelligence (pilot 2026-12): chỉ admin thấy tab.
  { id: 'intelligence', title: '🔒 Intelligence', membersOnly: true }
]
// Hai tab cũ Cập nhật và Lịch sử đã gộp vào Phiên bản; địa chỉ cũ vẫn mở đúng tab mới.
const LEGACY_TABS = { 'cap-nhat': 'phien-ban', 'lich-su': 'phien-ban' }
const ROLE = {
  current: { vi: 'Hiện hành', tone: 'green' },
  historical: { vi: 'Bản lịch sử', tone: 'gray' },
  withdrawn: { vi: 'Đã thu hồi', tone: 'red' }
}
const recordHref = (item, id) => `${stockBase(item)}/ban/${id}${sanQuery(item)}`
const profileHref = (item, tab) => stockBase(item) + (tab && tab !== 'tong-quan' ? `/${tab}` : '') + sanQuery(item)

function ProfileTabs({ item, tab, history, noteCount = 0, narrative = false }) {
  const n = history?.items?.length || 0
  const member = useIsAdmin()
  const intel = useIntelAccess().can_view
  return <nav className="rl-ptabs" aria-label="Hồ sơ cổ phiếu">
    {PROFILE_TABS.filter(t => (narrative || !t.narrOnly || tab === t.id) && (!t.membersOnly || (t.id === 'intelligence' ? intel : member) || tab === t.id)).map(t => <a key={t.id} href={profileHref(item, t.id)} className={tab === t.id ? 'active' : ''} aria-current={tab === t.id ? 'page' : undefined}>
      {narrative && t.narrTitle ? t.narrTitle : t.title}{t.id === 'phien-ban' && n > 0 && <small>{n}</small>}{t.id === 'chuyen-de' && noteCount > 0 && <small>{noteCount}</small>}
    </a>)}
  </nav>
}

// Dòng trạng thái: các mốc thời gian và độ phủ của bản đang đọc.
function RecordStatus({ data, role, item, history }) {
  const sc = data.payload?.scorecard || {}
  return <div className="rl-status-line">
    {item && history?.items?.some(i => i.role !== 'withdrawn' && i.record_id !== data.record_id)
      ? <RevisionSwitcher item={item} items={history.items} data={data} />
      : <>{role && <Badge map={ROLE} value={role} />}<span>R{data.revision}</span></>}
    <span>Thời điểm đánh giá <b>{dateText(data.as_of)}</b></span>
    <span>Dữ liệu đến <b>{dateText(data.cutoff)}</b></span>
    <span>Công bố <b>{dateText(data.published_at)}</b></span>
    <span>Độ phủ dữ liệu <b>{num(sc.coverage ?? data.score_coverage, 0)}%</b> · Tin cậy <b>{CONFIDENCE[sc.confidence || data.score_confidence]?.vi || '—'}</b></span>
  </div>
}

// Bộ chọn phiên bản trên đầu bài: thấy ngay có bao nhiêu bản và chuyển sang bản khác.
function RevisionSwitcher({ item, items, data }) {
  const readable = [...items].filter(i => i.role !== 'withdrawn').reverse()
  const me = readable.find(i => i.record_id === data.record_id)
  const role = me?.role || data.role || 'current'
  return <details className="rl-rev-switch">
    <summary><Badge map={ROLE} value={role} /><b>R{data.revision}</b><span className="rl-muted">· {readable.length} phiên bản</span><span aria-hidden="true">▾</span></summary>
    <ul role="list">{readable.map(i => <li key={i.record_id}>
      <a href={i.role === 'current' ? profileHref(item) : recordHref(item, i.record_id)} aria-current={i.record_id === data.record_id ? 'page' : undefined}
        className={i.record_id === data.record_id ? 'active' : ''}>
        <b>R{i.revision}</b><span>{ROLE[i.role]?.vi}</span><small>Công bố {dateText(i.first_published_at)} · Dữ liệu đến {dateText(i.cutoff)}</small>
        {Array.isArray(i.change_log) && i.change_log[0] && <em>{viCodes(String(i.change_log[0])).slice(0, 140)}</em>}
      </a></li>)}
      <li className="rl-rev-switch-all"><a href={profileHref(item, 'phien-ban')}>So sánh các phiên bản →</a></li>
    </ul>
  </details>
}

// "Có gì mới từ lần bạn đọc trước": trình duyệt nhớ bản đã đọc của từng mã; khi có bản mới hơn thì tóm tắt thay đổi chính
// và liệt kê các mục có khối nội dung đổi (theo manifest), bấm là nhảy tới mục đó.
const SEEN_KEY = 'invstock_seen_v1'
const PATH_SECTION = {
  '/modules/executive_summary': 'tom-tat', '/decision': 'luan-diem', '/modules/decision_monitoring': 'luan-diem',
  '/valuation': 'dinh-gia', '/modules/valuation_engine': 'dinh-gia', '/scorecard': 'scorecard',
  '/risk': 'rui-ro', '/modules/scorecard_risk': 'rui-ro', '/catalysts': 'catalyst', '/monitoring': 'catalyst',
  '/modules/catalysts_expectations': 'catalyst', '/core10': 'phan-bien', '/committee': 'phan-bien', '/sources': 'nguon',
  ...Object.fromEntries(CHAPTERS.flatMap(c => c.keys.map(k => [`/modules/${k}`, c.id])))
}
function useSeenRevision(item, data) {
  const key = `${item.ticker}:${item.exchange}`
  const [before] = useState(() => (storage.get(SEEN_KEY, {}) || {})[key] || null)
  useEffect(() => {
    if (!data) return
    const all = storage.get(SEEN_KEY, {}) || {}
    if (all[key]?.revision >= data.revision) return
    all[key] = { revision: data.revision, record_id: data.record_id, at: Date.now() }
    storage.set(SEEN_KEY, all)
  }, [key, data?.record_id]) // eslint-disable-line react-hooks/exhaustive-deps
  return before
}

function WhatsNew({ item, data, history, sections }) {
  const seen = useSeenRevision(item, data)
  const [open, setOpen] = useState(true)
  const reg = useApi({ action: 'blocks', ticker: item.ticker, exchange: item.exchange }, [item.ticker, item.exchange])
  if (!open || !seen || !(seen.revision < data.revision)) return null
  const items = history?.items || []
  const old = items.find(i => i.revision === seen.revision && i.role !== 'withdrawn')
  const cur = items.find(i => i.record_id === data.record_id) || data
  const facts = []
  if (old) {
    if (old.decision_status !== cur.decision_status) facts.push(<>Kết luận: <Badge map={DECISION} value={old.decision_status} /> → <Badge map={DECISION} value={cur.decision_status} /></>)
    if (old.risk_gate !== cur.risk_gate) facts.push(<>Mức rủi ro: <Badge map={GATE} value={old.risk_gate} /> → <Badge map={GATE} value={cur.risk_gate} /></>)
    const rows = [['Giá trị ước tính', d => d.fair_value, price, 'rel'], ['Biên an toàn', d => d.mos, pct, 'pp'], ['Điểm chất lượng', d => d.official_total ?? d.normalized_score, score, 'abs']]
    rows.forEach(([label, value, fmt, delta]) => {
      const a = value(old), b = value(cur)
      if (isNum(a) && isNum(b) && a !== b) facts.push(<>{label}: {fmt(a)} → <b>{fmt(b)}</b> <span className="rl-muted">({deltaText({ value, delta }, old, cur)})</span></>)
    })
  }
  const recs = reg.data?.records || []
  const ra = recs.find(r => r.revision === seen.revision), rb = recs.find(r => r.record_id === data.record_id)
  let changedSections = []
  if (ra && rb) {
    const va = Object.fromEntries(ra.blocks.map(b => [b.path, b.block_revision]))
    const ids = new Set(rb.blocks.filter(b => va[b.path] !== b.block_revision).map(b => PATH_SECTION[b.path]).filter(Boolean))
    changedSections = sections.filter(s => ids.has(s.id))
  }
  return <div className="rl-banner rl-whatsnew" role="note">
    <button type="button" className="rl-banner-close" onClick={() => setOpen(false)} aria-label="Ẩn">×</button>
    <b>Có gì mới từ lần bạn đọc trước.</b> Lần trước bạn đọc R{seen.revision}{seen.at ? ` (${dateText(new Date(seen.at).toISOString())})` : ''}; bản hiện hành là R{data.revision}.
    {facts.length > 0 && <ul>{facts.map((f, i) => <li key={i}>{f}</li>)}</ul>}
    {changedSections.length > 0 && <div className="rl-whatsnew-secs"><span>Mục có cập nhật:</span>{changedSections.map(s => <a key={s.id} href={`#${s.id}`}>{s.title}</a>)}</div>}
    <a href={withParam(profileHref(item, 'phien-ban'), 'so-sanh', `${seen.revision}-${data.revision}`)}>So sánh R{seen.revision} với R{data.revision} →</a>
  </div>
}

function ResearchPage({ ticker, exchange, tab }) {
  const item = { ticker, exchange }
  const report = useApi({ action: 'research', ticker, exchange }, [ticker, exchange])
  const history = useApi({ action: 'history', ticker, exchange }, [ticker, exchange])
  const notes = useApi({ action: 'notes', ticker, exchange }, [ticker, exchange])
  const arts = useStockArticles(ticker)
  const crit = useApi({ action: 'criteria' }, [])
  const narrList = useApi({ _fn: 'narr', action: 'list', ticker, exchange }, [ticker, exchange])
  const [size, setSize] = useReaderSize()
  const data = report.data
  useEffect(() => { if (data?.ticker) countRead('ticker', data.ticker) }, [data?.ticker])
  const p = data?.payload || {}
  const sourceMap = useSourceMap(data)
  const title = data ? `${ticker} · ${data.company || ''}` : ticker
  // Chỉ bài đọc gắn đúng snapshot hiện hành mới làm trang mặc định (tài liệu 12: không dùng bài lịch sử như bản hiện hành).
  // Chưa có thì hiện dữ liệu có cấu trúc kèm thông báo. Function bài đọc lỗi hoặc chưa triển khai: hồ sơ hiện như cũ.
  const narrs = narrList.data?.narratives || []
  const recNarrs = narrs.filter(n => n.target_type === 'record')
  const mainNarr = data ? recNarrs.find(n => n.record_id === data.record_id) || null : null
  const olderNarr = data && !mainNarr ? recNarrs[0] : null
  const narr = useApi(mainNarr ? { _fn: 'narr', action: 'get', id: mainNarr.narrative_id } : null, [mainNarr?.narrative_id])
  const parsed = useMemo(() => narr.data?.body_md ? parseNarrative(narr.data.body_md) : null, [narr.data])
  const narrSections = useMemo(() => parsed ? narrativeSections(parsed.body) : [], [parsed])
  const reading = tab === 'tong-quan' && Boolean(mainNarr)
  const narrPending = tab === 'tong-quan' && narrList.loading
  const overview = (tab === 'tong-quan' && !mainNarr && !narrPending) || tab === 'du-lieu'
  useEffect(() => { document.title = `${title} · InvStock` }, [title])
  useEffect(() => { upsertTab(researchTab(item, data?.company)) }, [ticker, exchange, data?.company]) // eslint-disable-line react-hooks/exhaustive-deps

  const sections = useMemo(() => researchSections(data), [data])
  const spy = reading ? narrSections : sections
  const active = useScrollSpy(spy.map(s => s.id), Boolean(data) && (overview || (reading && Boolean(parsed))))
  const progress = useReadingProgress(researchHref(item), title, Boolean(data) && (overview || reading))
  // Liên kết cũ tới một mục số liệu (#dinh-gia…) trên trang chính: chuyển sang tab Dữ liệu & định giá.
  useEffect(() => {
    const h = decodeURIComponent(window.location.hash.slice(1))
    if (reading && h && sections.some(s => s.id === h)) navigate(profileHref(item, 'du-lieu') + '#' + h, { replace: true })
  }, [reading, sections]) // eslint-disable-line react-hooks/exhaustive-deps
  // Mã chưa có bản hiện hành (ví dụ vừa thu hồi) vẫn mở được tab Lịch sử nếu còn bản lịch sử được phép xem.
  const hasHistory = (history.data?.items || []).some(i => i.role !== 'withdrawn')

  return <SourcesContext.Provider value={sourceMap}>
    <div className="rl rl-reader" style={{ '--reader-scale': size }}>
      <TopBar progress={data && (overview || reading) ? progress : undefined}>
        {data && <div className="rl-topbar-title"><b>{ticker}</b><span>{data.company}</span></div>}
        {data && (overview || reading) && <SizeControl size={size} setSize={setSize} />}
      </TopBar>
      <main className="rl-main">
        {report.loading && <><Skeleton rows={2} /><Skeleton rows={5} /></>}
        {report.error && <><a className="rl-back" href={LIB}>← Stock Tracker</a>
          <Empty tone="error">Không mở được bản hiện hành của {ticker} ({report.error}). Báo cáo có thể chưa được xuất bản, đã thu hồi, hoặc chỉ dành cho thành viên.</Empty>
          {hasHistory && <><ProfileTabs item={item} tab="phien-ban" history={history.data} /><VersionsTab item={item} history={history} currentId={null} /></>}</>}
        {data && <>
          <ReportHeader
            kicker={`Báo cáo phân tích đầy đủ · Dữ liệu đến ${dateText(data.cutoff)}`}
            title={<>{data.company || ticker} <span className="rl-ticker-pill">{ticker} · {data.exchange}</span></>}
            sub={<SectorSub data={data} />}
            aside={<HeaderPrice data={data} p={p} />} />
          <ProfileTabs item={item} tab={tab} history={history.data} noteCount={(notes.data?.notes?.length || 0) + arts.total} narrative={Boolean(mainNarr)} />
          {narrPending && <Skeleton rows={5} />}
          {reading && <NarrativeView item={item} data={data} meta={mainNarr} narr={narr} parsed={parsed} sections={narrSections} active={active}
            history={history.data} noteNarrs={narrs.filter(n => n.target_type === 'note_version')} notes={notes.data?.notes || []} arts={arts} />}
          {overview && tab === 'tong-quan' && narrList.data && <p className="rl-nv-none">Bản R{data.revision} chưa có bài đọc (Research Narrative) đã duyệt; dưới đây là dữ liệu nghiên cứu có cấu trúc.{olderNarr ? ` Bài đọc hiện có viết cho một bản trước nên không hiển thị như bản hiện hành.` : ''}</p>}
          {overview && <>
            <RecordStatus data={data} role="current" item={item} history={history.data} />
            <WhatsNew item={item} data={data} history={history.data} sections={sections} />
            <KeyFacts data={data} p={p} />
            <MarketBand data={data} p={p} />
            <NotesProvider item={item} notes={notes.data?.notes}><BlockProvider data={data} history={history.data}><div className="rl-layout">
              <SectionNav sections={sections} active={active} />
              <ResearchArticle data={data} criteria={crit.data?.criteria} />
            </div></BlockProvider></NotesProvider>
          </>}
          {tab === 'chuyen-de' && <TopicsTab item={item} notes={notes} current={data} narrs={narrs} arts={arts} />}
          {tab === 'phien-ban' && <VersionsTab item={item} history={history} currentId={data.record_id} />}
          {tab === 'so-lieu' && <FactbookTab item={item} />}
          {tab === 'intelligence' && <IntelTab item={item} />}
        </>}
      </main>
      {(overview || reading) && <BackToTop />}
      <Footer />
    </div>
  </SourcesContext.Provider>
}

/* ---------- Research Narrative: bài đọc dài, hiển thị trước số liệu ---------- */

// Một dòng kết luận ở đầu bài đọc: người đọc biết ngay kết luận, rồi đọc để hiểu vì sao.
// Dải phiên bản ngay trên bài đọc: R1 → R2 …, bấm một mốc để đọc bản đó, hoặc so sánh hai bản gần nhất.
function VersionRail({ item, items, currentId, readingId }) {
  const list = (items || []).filter(i => i.role !== 'withdrawn').sort((a, b) => a.revision - b.revision)
  if (list.length < 2) return null
  const last2 = list.slice(-2)
  return <nav className="rl-vrail" aria-label="Các phiên bản">
    <span className="rl-vrail-label">Phiên bản</span>
    <ol>{list.map(i => <li key={i.record_id} className={[i.record_id === readingId ? 'on' : '', i.record_id === currentId ? 'cur' : ''].join(' ').trim() || undefined}>
      <a href={i.record_id === currentId ? profileHref(item) : recordHref(item, i.record_id)} aria-current={i.record_id === readingId ? 'true' : undefined}
        title={`R${i.revision} · dữ liệu đến ${dateText(i.cutoff)}${i.record_id === currentId ? ' · bản hiện hành' : ''}`}>
        <b>R{i.revision}</b><small>{dateText(i.cutoff)}</small>{isNum(scoreOf(i)) && <em title="Điểm chất lượng">{score(scoreOf(i))}</em>}</a></li>)}</ol>
    <a className="rl-vrail-cmp" href={withParam(profileHref(item, 'phien-ban'), 'so-sanh', `${last2[0].revision}-${last2[1].revision}`)}>So sánh R{last2[0].revision} ↔ R{last2[1].revision} →</a>
  </nav>
}

function DecisionStrip({ item, data }) {
  return <div className="rl-nv-strip" role="note" aria-label="Kết luận của bản hiện hành">
    <span className="rl-nv-strip-label">Kết luận R{data.revision}</span>
    <Badge map={DECISION} value={data.decision_status} />
    {isNum(data.fair_value) && <span>Giá trị ước tính <b>{price(data.fair_value)} đ</b></span>}
    {isNum(data.mos) && <span>Biên an toàn <b>{pct(data.mos)}</b></span>}
    {data.risk_gate && <span>Rủi ro <Badge map={GATE} value={data.risk_gate} /></span>}
    <a href={profileHref(item, 'du-lieu')}>Dữ liệu & định giá →</a>
  </div>
}

function NarrativeMeta({ n, revision }) {
  return <div className="rl-nv-meta">
    <span>Viết cho <b>{n.target_type === 'record' ? `R${revision ?? '?'}` : 'chuyên đề'}</b>{n.cutoff ? <> · dữ liệu đến <b>{dateText(n.cutoff)}</b></> : null}</span>
    {n.edited_on && <span>Biên tập <b>{dateText(n.edited_on)}</b></span>}
    <span>Xuất bản <b>{dateText(n.published_at)}</b></span>
    {n.version > 1 && <span>Bài đọc phiên bản {n.version}</span>}
    {n.visibility === 'members' && <span>Dành cho thành viên</span>}
    <button type="button" className="rl-nv-print" onClick={() => window.print()} title="In bài hoặc lưu thành PDF">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z" /></svg>In / PDF</button>
  </div>
}

// compact: trang đã có tiêu đề bài ở đầu trang (trang chuyên đề), không lặp lại tiêu đề.
/* ---------- Tham chiếu số liệu trong bài đọc (đợt C) ---------- */

const normRef = v => String(v ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim()

// Đọc số đầu tiên trong chữ hiển thị theo kiểu Việt Nam ("34.491" = 34491; "12,7" = 12.7).
function labelNumber(label) {
  const m = /-?\d[\d.,]*/.exec(String(label).replace(/\u2212/g, '-'))
  if (!m) return null
  let t = m[0].replace(/[.,]$/, '')
  if (/,\d+$/.test(t)) t = t.replace(/\./g, '').replace(',', '.')
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '')
  const v = Number(t)
  return Number.isFinite(v) ? v : null
}
// Số trong bài có khớp giá trị dữ liệu không, cho phép làm tròn và đổi đơn vị nghìn/triệu/tỷ, phần trăm.
function labelMatches(label, m) {
  const a = labelNumber(label), v = m?.value
  if (a === null || !isNum(v) || v === 0) return null
  const cands = [v, v * 100, v / 1000, v * 1000, v / 1e6, v * 1e6, Math.abs(v)]
  return cands.some(c => Math.abs(a - c) <= Math.max(Math.abs(c) * 0.006, 0.051))
}

function buildRefIndex(payload) {
  const idx = new Map()
  for (const [mod, body] of Object.entries(payload?.modules || {})) {
    for (const m of body?.metrics || []) {
      const key = `${normRef(m.name)}@${normRef(m.period)}`
      if (!idx.has(key)) idx.set(key, [])
      idx.get(key).push({ module: mod, m })
    }
  }
  return idx
}

// Ngữ cảnh cho thẻ số liệu: tra chỉ tiêu theo tên và kỳ trong bản Full Research mà bài đọc gắn vào.
function useNarrativeRefContext({ payload, revision, asOf, href, extraSources }) {
  return useMemo(() => {
    if (!payload && !extraSources?.length) return null
    const idx = buildRefIndex(payload)
    const sources = Object.fromEntries([...(payload?.sources || []), ...(extraSources || [])].map(x => [x.id, x]))
    const resolve = ref => {
      if (ref.kind === 's') { const list = ref.ids.map(id => sources[id]).filter(Boolean); return list.length ? { sources: list } : null }
      const hits = idx.get(`${normRef(ref.name)}@${normRef(ref.period)}`) || []
      const pick = ref.module ? hits.filter(h => h.module === ref.module) : hits
      return pick.length === 1 ? pick[0] : null
    }
    const srcList = ids => (ids || []).map(id => sources[id] || { id }).map(x => <li key={x.id}><b>{x.id}</b> {x.locator && /^https?:/.test(x.locator) ? <a href={x.locator} target="_blank" rel="noopener noreferrer">{x.title || x.locator}</a> : (x.title || '')}{x.published_on ? <span className="rl-muted"> · {dateText(x.published_on)}</span> : null}</li>)
    const render = hit => {
      if (hit.sources) return <><span className="nv-ref-kicker">Nguồn trong R{revision ?? '?'}</span><ul className="nv-ref-src">{srcList(hit.sources.map(x => x.id))}</ul></>
      const { m, module } = hit
      const val = formatMetric(m), unit = unitLabel(m.unit)
      return <>
        <span className="nv-ref-kicker">{MODULES[module] || module} · R{revision ?? '?'}</span>
        <span className="nv-ref-name">{m.name}</span>
        <span className="nv-ref-val">{val ?? '—'}{val && unit ? <small> {unit}</small> : null}</span>
        <span className="nv-ref-meta">Kỳ {m.period || '—'} · {CLASSIFICATION[m.classification] || m.classification || '—'} · {m.verification === 'VERIFIED' ? 'đã xác minh' : 'chưa xác minh'}</span>
        {m.method && <span className="nv-ref-method">{m.method}</span>}
        {m.source_ids?.length > 0 && <ul className="nv-ref-src">{srcList(m.source_ids)}</ul>}
        {href && <a className="nv-ref-more" href={href}>Xem trong Dữ liệu & định giá →</a>}
      </>
    }
    return { resolve, render, missingTitle: `Chưa tìm thấy chỉ tiêu này trong R${revision ?? '?'}${asOf ? ` (dữ liệu đến ${dateText(asOf)})` : ''}` }
  }, [payload, revision, asOf, href, extraSources])
}

// Kiểm tra tham chiếu trước khi xuất bản: khớp, không tìm thấy, hoặc số trong bài khác dữ liệu.
function RefCheck({ text, payload }) {
  const rows = useMemo(() => {
    const idx = buildRefIndex(payload), src = new Set((payload?.sources || []).map(x => x.id))
    return narrativeRefs(text).map(r => {
      if (r.kind === 's') { const miss = r.ids.filter(id => !src.has(id)); return { ...r, status: miss.length ? 'missing' : 'ok', note: miss.length ? `Không có nguồn ${miss.join(', ')}` : '' } }
      const hits = (idx.get(`${normRef(r.name)}@${normRef(r.period)}`) || []).filter(h => !r.module || h.module === r.module)
      if (!hits.length) return { ...r, status: 'missing', note: 'Không tìm thấy tên chỉ tiêu và kỳ này' }
      if (hits.length > 1) return { ...r, status: 'missing', note: `Trùng ở ${hits.map(h => h.module).join(', ')}: thêm module/ trước tên` }
      const ok = labelMatches(r.label, hits[0].m)
      return { ...r, status: ok === false ? 'diff' : 'ok', note: ok === false ? `Dữ liệu: ${formatMetric(hits[0].m)} ${unitLabel(hits[0].m.unit)}`.trim() : '' }
    })
  }, [text, payload])
  if (!rows.length) return <div className="nv-refcheck"><b>Tham chiếu số liệu:</b> bài chưa có tham chiếu nào. Cú pháp: <code>[16 triệu tấn]{'{'}m: Tên chỉ tiêu @ Kỳ{'}'}</code>.</div>
  if (!payload) return <div className="nv-refcheck"><b>Tham chiếu số liệu:</b> {rows.length} chỗ. Chưa tải được bản Full Research đích nên chưa kiểm tra được.</div>
  const bad = rows.filter(r => r.status !== 'ok')
  return <details className="nv-refcheck" open={bad.length > 0}>
    <summary><b>Tham chiếu số liệu:</b> {rows.length} chỗ · {rows.length - bad.length} khớp{bad.length ? ` · ${bad.length} cần xem` : ''}</summary>
    <table className="rl-table"><tbody>{rows.map((r, i) => <tr key={i} className={`nv-rc-${r.status}`}>
      <td>{r.status === 'ok' ? '✓' : r.status === 'diff' ? '≠' : '✗'}</td><td>{r.label}</td>
      <td><code>{r.kind === 's' ? r.ids.join(', ') : `${r.module ? r.module + '/' : ''}${r.name} @ ${r.period}`}</code></td><td>{r.note}</td></tr>)}</tbody></table>
  </details>
}

// Bôi đen một đoạn trong bài đọc để sao chép kèm nguồn (tiêu đề, revision, đường dẫn tới mục), tiện dán vào ChatGPT hay ghi chú.
function QuoteCopy({ articleRef, cite }) {
  const [pos, setPos] = useState(null)
  const [done, setDone] = useState(false)
  useEffect(() => {
    const check = () => {
      const sel = window.getSelection?.()
      const art = articleRef.current
      if (!sel || sel.isCollapsed || !art || sel.rangeCount === 0) { setPos(null); return }
      const range = sel.getRangeAt(0)
      const body = art.querySelector('.rl-nv-body')
      if (!body || !body.contains(range.commonAncestorContainer) || sel.toString().trim().length < 12) { setPos(null); return }
      const r = range.getBoundingClientRect()
      setPos({ x: Math.min(Math.max(r.left + r.width / 2, 90), window.innerWidth - 90), y: r.top })
      setDone(false)
    }
    const later = () => setTimeout(check, 0)
    document.addEventListener('mouseup', later); document.addEventListener('keyup', later); document.addEventListener('touchend', later)
    window.addEventListener('scroll', check, { passive: true })
    return () => { document.removeEventListener('mouseup', later); document.removeEventListener('keyup', later); document.removeEventListener('touchend', later); window.removeEventListener('scroll', check) }
  }, [articleRef])
  if (!pos) return null
  const copy = async () => {
    const sel = window.getSelection()
    const text = sel.toString().replace(/\s+/g, ' ').trim()
    // Mục gần nhất phía trên đoạn được chọn, để đường dẫn mở đúng chỗ.
    let anchor = ''
    const node = sel.anchorNode?.nodeType === 1 ? sel.anchorNode : sel.anchorNode?.parentElement
    const heads = [...(articleRef.current?.querySelectorAll('.rl-nv-body [id]') || [])]
    for (const h of heads) if (node && (h.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)) anchor = h.id
    const url = window.location.origin + window.location.pathname + window.location.search + (anchor ? `#${anchor}` : '')
    const out = `“${text}”\n— ${cite}. InvStock. ${url}`
    try { await navigator.clipboard.writeText(out) } catch { /* trình duyệt chặn clipboard: để người dùng tự sao chép */ }
    setDone(true)
    setTimeout(() => setPos(null), 1200)
  }
  return <button type="button" className="rl-quote-copy" style={{ left: pos.x, top: Math.max(pos.y - 44, 8) }}
    onMouseDown={e => e.preventDefault()} onClick={copy}>{done ? 'Đã sao chép ✓' : 'Sao chép trích dẫn'}</button>
}

function NarrativeArticle({ n, parsed, revision, kicker, warn, compact = false, refs = null, cite, children }) {
  const artRef = useRef(null)
  const citeText = cite || [n.title, revision ? `R${revision}` : null].filter(Boolean).join(' · ')
  return <NarrativeRefs.Provider value={refs}><article className="rl-nv" lang="vi" ref={artRef}>
    <QuoteCopy articleRef={artRef} cite={citeText} />
    <header className="rl-nv-head">
      <div className="rl-nv-kicker">{kicker}</div>
      {!compact && <h2 className="rl-nv-title">{n.title}</h2>}
      {n.subtitle && <p className="rl-nv-sub">{n.subtitle}</p>}
      <NarrativeMeta n={n} revision={revision} />
      {warn}
      {parsed?.lead && <aside className="rl-nv-lead"><b>Ghi chú biên tập.</b> <Term>{parsed.lead}</Term></aside>}
    </header>
    <NarrativeBody text={parsed?.body || ''} />
    {children}
  </article></NarrativeRefs.Provider>
}

function NarrativeView({ item, data, meta, narr, parsed, sections, active, history, noteNarrs, notes, arts }) {
  const n = narr.data
  const target = (history?.items || []).find(i => i.record_id === meta.record_id)
  const revision = meta.record_id === data.record_id ? data.revision : target?.revision
  const older = meta.record_id !== data.record_id
  // Thẻ số liệu tra trong bản mà bài đọc gắn vào; nếu bài viết cho bản cũ thì tải bản đó.
  const targetRec = useApi(older && meta.record_id ? { action: 'record', id: meta.record_id } : null, [older, meta.record_id])
  const refs = useNarrativeRefContext({ payload: older ? targetRec.data?.payload : data.payload, revision, asOf: older ? targetRec.data?.cutoff : data.cutoff, href: profileHref(item, 'du-lieu') })
  return <>
    <DecisionStrip item={item} data={data} />
    <VersionRail item={item} items={history?.items} currentId={data.record_id} readingId={meta.record_id} />
    {!older && <EnglishLink path={profileHref(item)} />}
    {narr.loading && <Skeleton rows={6} />}
    {narr.error && <Empty tone="error">Chưa tải được bài đọc ({narr.error}). <a href={profileHref(item, 'du-lieu')}>Mở Dữ liệu & định giá</a>.</Empty>}
    {n && parsed && <div className="rl-layout rl-nv-layout">
      <SectionNav sections={sections} active={active} />
      <NarrativeArticle n={n} parsed={parsed} revision={revision} refs={refs} cite={`${n.title}, ${item.ticker} R${revision ?? '?'}`} kicker={`Bài đọc · ${data.company || item.ticker}`}
        warn={older && <div className="rl-nv-warn">Bài đọc này viết cho R{revision ?? '?'}. Bản hiện hành là R{data.revision}; kết luận ở dòng trên theo R{data.revision}. Số liệu trong bài có thể đã thay đổi.</div>}>
        <NarrativeNext item={item} noteNarrs={noteNarrs} notes={notes} arts={arts} />
      </NarrativeArticle>
    </div>}
  </>
}

// Cuối bài đọc: đi tiếp sang chuyên đề có bài đọc và sang phần số liệu.
function NarrativeNext({ item, noteNarrs, notes, arts }) {
  const title = id => notes.find(x => x.note_version_id === id)
  return <nav className="rl-nv-next" aria-label="Đọc tiếp">
    <div className="rl-nv-next-title">Đọc tiếp</div>
    <div className="rl-nv-next-grid">
      {noteNarrs.map(x => <a key={x.narrative_id} href={noteHref(item, x.note_version_id)}>
        <small>Chuyên đề{title(x.note_version_id) ? ` · ${NOTE_TOPIC[title(x.note_version_id).topic] || ''}` : ''}</small>
        <b>{x.title}</b>{x.subtitle && <span>{x.subtitle}</span>}</a>)}
      <a href={profileHref(item, 'du-lieu')}><small>Nâng cao</small><b>Dữ liệu & định giá</b><span>Định giá, điểm chất lượng, rủi ro, tài chính và nguồn theo từng mục của bản nghiên cứu.</span></a>
      <a href={profileHref(item, 'chuyen-de')}><small>Tất cả</small><b>Chuyên đề của {item.ticker}</b><span>Các nghiên cứu bổ sung được duyệt và xuất bản riêng.</span></a>
      {arts?.total > 0 && <a href={profileHref(item, 'chuyen-de') + '#bai-viet'}><small>{arts.total} bài</small><b>Bài viết về {item.ticker}</b><span>{arts.articles.slice(0, 2).map(a => a.title).join(' · ')}</span></a>}
    </div>
  </nav>
}

const NOTE_TOPIC = { OWNERSHIP: 'Sở hữu', FORENSICS: 'Chất lượng lợi nhuận', RISK: 'Rủi ro', EVENT: 'Sự kiện', INDUSTRY: 'Ngành',
  VALUATION: 'Định giá', GOVERNANCE: 'Quản trị', OTHER: 'Chuyên đề' }
const NOTE_OUTCOME = {
  SUPPLEMENT_ONLY: { vi: 'Bổ sung tham khảo', tone: 'gray' },
  PROPOSE_INTEGRATION: { vi: 'Đề xuất đưa vào bản sau', tone: 'blue' },
  URGENT_REVIEW: { vi: 'Cần rà soát gấp', tone: 'red' }
}

function TopicsTab({ item, notes, current, narrs = [], arts }) {
  const list = notes.data?.notes || []
  const hasArts = arts?.total > 0
  return <section className="rl-ptab-body">
    {notes.loading && <Skeleton rows={2} />}
    {notes.error && <Empty tone="error">Chưa tải được chuyên đề ({notes.error}).</Empty>}
    {!notes.loading && !notes.error && !list.length && !hasArts && <Empty>Chưa có bài chuyên đề nào cho {item.ticker}.<br />
      <span className="rl-small">Chuyên đề (Deep Dive, sở hữu, chất lượng lợi nhuận…) được duyệt và xuất bản riêng, hiển thị tại đây và tại đúng mục của bài. Chuyên đề không tự thay đổi định giá, điểm hay quyết định của bản hiện hành.</span>
    </Empty>}
    {list.length > 0 && <>
      <p className="rl-muted rl-small">Chuyên đề được duyệt và xuất bản riêng. Chúng không tự thay đổi định giá, điểm hay quyết định của bản hiện hành{current ? ` (R${current.revision})` : ''}; khi được tích hợp sẽ có bản mới.</p>
      <div className="rl-note-list">{list.map(n => <NoteCard key={n.note_version_id} item={item} n={n} current={current} narr={narrs.find(x => x.note_version_id === n.note_version_id)} />)}</div>
    </>}
    <StockArticles ticker={item.ticker} res={arts} />
  </section>
}

function NoteCard({ item, n, current, narr }) {
  const primary = (n.links || []).find(l => l.role === 'PRIMARY')
  const other = (n.links || []).filter(l => l.role !== 'PRIMARY')
  // Dữ liệu chuyên đề chỉ thành viên; nếu bài đọc công khai thì cả bài vẫn đọc được, chỉ phần dữ liệu bị khóa.
  const members = n.visibility === 'members'
  const openRead = members && narr?.visibility === 'public'
  const tag = !members ? null : openRead || n.restricted ? '🔒 Dữ liệu: chỉ thành viên' : '🔒 Chỉ thành viên'
  return <a className={`rl-note-card${members && !openRead && !n.restricted ? ' is-members' : ''}`} href={noteHref(item, n.note_version_id)}>
    <div className="rl-note-kicker">{tag && <span className="rl-members-tag">{tag}</span>}{NOTE_TOPIC[n.topic] || n.topic} · Dữ liệu đến {dateText(n.cutoff)}{n.note_version > 1 ? ` · Phiên bản ${n.note_version}` : ''}</div>
    <h3>{narr ? narr.title : n.title}</h3>
    {narr?.subtitle && <p className="rl-note-sub">{narr.subtitle}</p>}
    <div className="rl-note-meta">
      {narr && <span className="rl-badge tone-teal">Có bài đọc</span>}
      <Badge map={NOTE_OUTCOME} value={n.outcome} code={false} />
      {primary && <span>Mục chính: <b>{MODULES[primary.module_key] || primary.module_key}</b></span>}
      {other.length > 0 && <span>Liên quan: {other.map(l => MODULES[l.module_key] || l.module_key).join(', ')}</span>}
      {current && n.base_record_id && n.base_record_id !== current.record_id && <span className="rl-muted">Viết trên một bản trước bản hiện hành</span>}
    </div>
  </a>
}

// Markdown tối giản và an toàn (không dùng HTML thô): tiêu đề, đoạn, danh sách, trích dẫn, code, đậm/nghiêng, liên kết http(s).
function mdInline(text, key = 0) {
  const out = []
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\((https?:\/\/[^)\s]+)\))/g
  let last = 0, m, i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(<Term key={`${key}-t${i++}`}>{text.slice(last, m.index)}</Term>)
    const t = m[0]
    if (t.startsWith('**')) out.push(<strong key={`${key}-${i++}`}>{t.slice(2, -2)}</strong>)
    else if (t.startsWith('`')) out.push(<code key={`${key}-${i++}`}>{t.slice(1, -1)}</code>)
    else if (t.startsWith('[')) out.push(<a key={`${key}-${i++}`} href={m[2]} target="_blank" rel="noopener noreferrer">{t.slice(1, t.indexOf(']'))}</a>)
    else out.push(<em key={`${key}-${i++}`}>{t.slice(1, -1)}</em>)
    last = m.index + t.length
  }
  if (last < text.length) out.push(<Term key={`${key}-t${i++}`}>{text.slice(last)}</Term>)
  return out
}
function Markdown({ text }) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n')
  const blocks = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i++; continue }
    if (line.startsWith('```')) {
      const body = []; i++
      while (i < lines.length && !lines[i].startsWith('```')) body.push(lines[i++])
      i++; blocks.push(<pre key={blocks.length}><code>{body.join('\n')}</code></pre>); continue
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line)
    // Tiêu đề là khóa module (financial_forensics) thì hiện tên tiếng Việt của module.
    if (h) { const L = Math.min(h[1].length + 1, 5); const t = MODULES[h[2].trim()] || h[2]; blocks.push(React.createElement(`h${L}`, { key: blocks.length }, mdInline(t, blocks.length))); i++; continue }
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line), items = []
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, ''))
      const Tag = ordered ? 'ol' : 'ul'
      blocks.push(<Tag key={blocks.length}>{items.map((t, k) => <li key={k}>{mdInline(t, `${blocks.length}-${k}`)}</li>)}</Tag>); continue
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const rows = []
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++].trim().slice(1, -1).split('|').map(c => c.trim()))
      const body = rows.filter(r => !r.every(c => /^:?-{2,}:?$/.test(c)))
      const [head, ...rest] = body
      blocks.push(<div className="rl-table-wrap" key={blocks.length}><table className="rl-table"><thead><tr>{head.map((c, k) => <th key={k}>{mdInline(c, k)}</th>)}</tr></thead>
        <tbody>{rest.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}>{CODE_VI[c] ? <span title={c}>{CODE_VI[c]}</span> : mdInline(c, j)}</td>)}</tr>)}</tbody></table></div>); continue
    }
    if (line.startsWith('>')) {
      const body = []
      while (i < lines.length && lines[i].startsWith('>')) body.push(lines[i++].replace(/^>\s?/, ''))
      blocks.push(<blockquote key={blocks.length}>{mdInline(body.join(' '), blocks.length)}</blockquote>); continue
    }
    const para = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|>|\s*\||\s*([-*]|\d+\.)\s)/.test(lines[i])) para.push(lines[i++])
    // Đoạn dày đặc số liệu nối bằng dấu chấm phẩy (thường gặp trong chuyên đề) được tách thành gạch đầu dòng cho dễ đọc.
    // Chỉ đổi cách hiển thị, không sửa nội dung gốc.
    const text = para.join(' ')
    const parts = text.length > 160 ? text.split(/;\s+|\.\s+(?=[A-ZĐÀ-Ỹ0-9])/u).map(x => x.trim().replace(/[.;]$/, '')).map(x => x.charAt(0).toUpperCase() + x.slice(1)).filter(Boolean) : []
    if (parts.length >= 3) blocks.push(<ul key={blocks.length} className="rl-md-split">{parts.map((t, k) => <li key={k}>{mdInline(t, `${blocks.length}-${k}`)}</li>)}</ul>)
    else blocks.push(<p key={blocks.length}>{mdInline(text, blocks.length)}</p>)
  }
  return <div className="rl-md">{blocks}</div>
}

const EVIDENCE_KIND = { FACT: 'Dữ kiện', METRIC: 'Chỉ số', ASSUMPTION: 'Giả định', EXTERNAL_VIEW: 'Quan điểm bên ngoài', COUNTEREVIDENCE: 'Phản chứng' }
const EVIDENCE_STATUS = { VERIFIED: 'Đã đối chiếu', REPORTED: 'Được công bố', ESTIMATED: 'Ước tính', UNVERIFIED: 'Chưa xác minh' }
const IMPACT = { CHANGE: { vi: 'Cần thay đổi', tone: 'blue' }, NO_CHANGE: { vi: 'Không đổi', tone: 'gray' }, NEEDS_REVIEW: { vi: 'Cần rà soát', tone: 'amber' } }

// Trang đọc một chuyên đề (đường dẫn cố định theo note_version_id).
// Theo đặc tả "Một chuyên đề – một bài đọc chính – một lớp dữ liệu kiểm chứng":
// bài đọc chính = Narrative đã công bố gắn đúng Note Version (server chỉ trả bản đã công bố, đủ quyền); nếu không có thì dùng body của Note.
// Phần dữ liệu bên dưới là lớp kiểm chứng của cùng bài, không render lại toàn văn, không hiện Operation hay đánh giá tác động nội bộ.
// Dòng in nghiêng đầu bài: "Chuyên đề 02 — phụ đề. Ghi chú…" hoặc "Chuyên đề 01 | Phạm vi… | Thông tin… ". Tách số chuyên đề và phụ đề lên đầu trang.
function splitLead(lead) {
  const text = String(lead || '').trim()
  const head = /^Chuyên đề\s+0*(\d+)\s*([—–|-])\s*/i.exec(text)
  if (!head) return { no: null, sub: null, rest: text }
  let body = text.slice(head[0].length), sub = null
  if (head[2] !== '|') { const m = /^([^.|]+)[.|]\s*/.exec(body); if (m) { sub = m[1].trim(); body = body.slice(m[0].length) } }
  // Câu nhắc lại ngày dữ liệu đã có ở dòng metadata nên bỏ; phần còn lại (phạm vi, đơn vị) giữ làm ghi chú biên tập.
  const rest = body.split(/\s*\|\s*|(?<=\.)\s+/).filter(x => x && !/^Thông tin nghiên cứu đến ngày/i.test(x)).map(x => /[.!?:;]$/.test(x) ? x : `${x}.`).join(' ').trim()
  return { no: head[1].padStart(2, '0'), sub, rest }
}
const QUALITY_SCOPE = { SCOPED_PARTIAL: 'Nghiên cứu trong phạm vi đã nêu, còn phần chưa xác minh', FULL: 'Đầy đủ trong phạm vi đã nêu' }

function NotePage({ ticker, exchange, id }) {
  const item = { ticker, exchange }
  const res = useApi({ action: 'note', id }, [id])
  const n = res.data
  const p = n?.payload || {}
  const sourceMap = useMemo(() => Object.fromEntries((p.sources || []).map(s => [s.id, s])), [p.sources])
  const path = noteHref(item, id)
  const narrList = useApi({ _fn: 'narr', action: 'list', ticker, exchange }, [ticker, exchange])
  // Chỉ Narrative gắn đúng phiên bản chuyên đề này (không lấy bài đọc Full Research, không lấy bản mới nhất của cả mã).
  const nm = (narrList.data?.narratives || []).find(x => x.target_type === 'note_version' && x.note_version_id === id) || null
  const narr = useApi(nm ? { _fn: 'narr', action: 'get', id: nm.narrative_id } : null, [nm?.narrative_id])
  const narrOk = Boolean(nm && narr.data?.body_md)
  const waitingNarr = narrList.loading || (nm && narr.loading)
  const source = narrOk ? narr.data.body_md : (!waitingNarr && p.body?.text) || ''
  const parsed = useMemo(() => source ? parseNarrative(source) : null, [source])
  const lead = splitLead(parsed?.lead)
  const sections = useMemo(() => parsed ? narrativeSections(parsed.body) : [], [parsed])
  const title = (narrOk && narr.data.title) || n?.title || `${ticker} · chuyên đề`
  useEffect(() => { document.title = `${title} · InvStock` }, [title])
  useEffect(() => { if (n) upsertTab({ path, kind: 'note', title: `${ticker} · ${NOTE_TOPIC[n.topic] || 'Chuyên đề'}`, sub: title }) }, [path, title]) // eslint-disable-line react-hooks/exhaustive-deps
  const baseRec = useApi(parsed && n?.base_record_id ? { action: 'record', id: n.base_record_id } : null, [Boolean(parsed), n?.base_record_id])
  const noteRefs = useNarrativeRefContext({ payload: baseRec.data?.payload, revision: baseRec.data?.revision, asOf: baseRec.data?.cutoff, extraSources: p.sources })
  const active = useScrollSpy(sections.map(s => s.id), Boolean(parsed))
  const [size, setSize] = useReaderSize()
  const articleMeta = narrOk ? { ...narr.data, subtitle: null } : { title: n?.title, target_type: 'note_version', cutoff: n?.cutoff, published_at: n?.published_at, visibility: n?.visibility }
  const ev = p.evidence || [], src = p.sources || []
  // Bài đọc công khai nhưng dữ liệu và bằng chứng chỉ dành cho thành viên: máy chủ chỉ trả thông tin chung (restricted).
  const locked = Boolean(n?.restricted)
  const base = p.base || n?.base || null
  return <SourcesContext.Provider value={sourceMap}>
    <div className="rl rl-reader" style={{ '--reader-scale': size }}>
      <TopBar>{n && <div className="rl-topbar-title"><b>{ticker}</b><span>{NOTE_TOPIC[n.topic] || 'Chuyên đề'}</span></div>}
        {parsed && <SizeControl size={size} setSize={setSize} />}</TopBar>
      <main className="rl-main rl-note-page">
        {!n && <a className="rl-back" href={profileHref(item, 'chuyen-de')}>← Chuyên đề của {ticker}</a>}
        {res.loading && <Skeleton rows={4} />}
        {res.error && <Empty tone="error">Không mở được chuyên đề ({res.error}). Chuyên đề có thể đã thu hồi hoặc chỉ dành cho thành viên.</Empty>}
        {n && <>
          <ReportHeader back={<a className="rl-back" href={profileHref(item, 'chuyen-de')}>← Chuyên đề của {ticker}</a>}
            kicker={<>InvStock / <a href={researchHref(item)}>{ticker}</a> / Chuyên đề</>} title={title}
            sub={<>
              {(parsed?.subtitle || lead.sub) && <p className="rl-note-sub">{parsed?.subtitle || lead.sub}</p>}
              <p className="rl-note-line">{lead.no ? `Chuyên đề ${lead.no} · ` : ''}{NOTE_TOPIC[n.topic] || 'Chuyên đề'} · Dữ liệu đến {dateText(n.cutoff)} · Công bố {dateText(n.published_at)}{n.note_version > 1 ? ` · Phiên bản ${n.note_version}` : ''}</p>
            </>} />
          <div className="rl-status-line">
            <Badge map={NOTE_OUTCOME} value={n.outcome} code={false} />
            {base && <span>Viết trên <a href={recordHref(item, base.record_id)}>R{base.revision}</a></span>}
            {!base && !locked && <span className="rl-muted">Chưa có bản Full Research làm cơ sở</span>}
            <span className="rl-muted">Chuyên đề là nghiên cứu bổ sung, không tự thay đổi định giá, điểm hay quyết định của bản hiện hành.</span>
          </div>
          <nav className="rl-note-tabs" aria-label="Phần của chuyên đề">
            <a href="#bai-nghien-cuu">Bài nghiên cứu</a>
            {locked ? <a href="#du-lieu">🔒 Dữ liệu và bằng chứng</a> : <>
              <a href="#du-lieu">Dữ liệu và bằng chứng <small>{ev.length}</small></a>
              <a href="#nguon">Nguồn <small>{src.length}</small></a>
            </>}
            {narrOk && <EnglishLink path={path} />}
          </nav>
          <div id="bai-nghien-cuu" className="rl-anchor" />
          {waitingNarr && <Skeleton rows={6} />}
          {parsed && <div className="rl-layout rl-nv-layout">
            <SectionNav sections={sections} active={active} />
            <NarrativeArticle n={articleMeta} parsed={{ ...parsed, lead: lead.rest || '' }} revision={null} refs={noteRefs}
              cite={`${title}, chuyên đề ${ticker}`} kicker={narrOk ? `Bài nghiên cứu · ${ticker}` : `Bài nghiên cứu · ${ticker} · toàn văn chuyên đề`} compact />
          </div>}
          {!waitingNarr && !parsed && <Empty>Chuyên đề này chưa có toàn văn. Phần dữ liệu và bằng chứng ở bên dưới.</Empty>}
          {locked ? <NoteMembersOnly n={n} /> : <NoteEvidence item={item} n={n} p={p} />}
        </>}
      </main>
      {parsed && <BackToTop />}
      <Footer />
    </div>
  </SourcesContext.Provider>
}

// Người đọc chưa được xem dữ liệu của chuyên đề: chỉ hiện câu hỏi nghiên cứu và lời mời đăng nhập.
function NoteMembersOnly({ n }) {
  return <section className="rl-note-data rl-note-locked" id="du-lieu" aria-labelledby="du-lieu-h">
    <h2 id="du-lieu-h">🔒 Dữ liệu và bằng chứng của chuyên đề</h2>
    {n.research_question && <div className="rl-note-facts"><div><b>Câu hỏi nghiên cứu</b><p><Term>{n.research_question}</Term></p></div></div>}
    <p>Bảng bằng chứng định lượng, nguồn tài liệu, rủi ro và các vấn đề còn mở của chuyên đề này chỉ dành cho thành viên.
      Bài nghiên cứu phía trên vẫn đọc được đầy đủ.</p>
    <p className="rl-muted rl-small">Đã là thành viên? Đăng nhập rồi tải lại trang để xem phần này.</p>
  </section>
}

// Lớp kiểm chứng của chuyên đề: mặc định hiện câu hỏi, phạm vi và số lượng; độc giả mở từng nhóm để xem đủ.
function NoteEvidence({ item, n, p }) {
  const ev = p.evidence || [], src = p.sources || [], risks = p.risks || [], gaps = p.gaps || []
  const [q, setQ] = useState(''), [kind, setKind] = useState(''), [status, setStatus] = useState(''), [period, setPeriod] = useState('')
  const count = (list, key) => list.reduce((m, x) => (m[x[key]] = (m[x[key]] || 0) + 1, m), {})
  const kinds = count(ev, 'kind'), statuses = count(ev, 'status'), periods = count(ev, 'period')
  const nq = normRef(q)
  const shown = ev.filter(e => (!kind || e.kind === kind) && (!status || e.status === status) && (!period || e.period === period) && (!nq || normRef(e.statement).includes(nq)))
  const material = gaps.filter(g => g.materiality === 'MATERIAL').length
  const links = [...(n.links || p.module_links || [])].sort((a, b) => (a.role === 'PRIMARY' ? -1 : 0) - (b.role === 'PRIMARY' ? -1 : 0))
  const summary = (m, map) => Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} ${(map[k] || k).toLowerCase()}`).join(' · ')
  return <section className="rl-note-data" id="du-lieu" aria-labelledby="du-lieu-h">
    <h2 id="du-lieu-h">Dữ liệu và bằng chứng của chuyên đề{n.visibility === 'members' && <span className="rl-members-tag"> 🔒 Chỉ thành viên</span>}</h2>
    <p className="rl-muted">Phần kiểm chứng cho bài nghiên cứu phía trên, không phải một bài viết khác.</p>
    <div className="rl-note-facts">
      <div><b>Câu hỏi nghiên cứu</b><p><Term>{p.research_question}</Term></p></div>
      <div><b>Phạm vi, kỳ dữ liệu và phương pháp</b>
        <p><Term>{p.scope}</Term></p>
        <p className="rl-small">Dữ liệu đến <b>{dateText(p.cutoff || n.cutoff)}</b>{p.base ? <> · Nền: <a href={recordHref(item, p.base.record_id)}>Full Research R{p.base.revision}</a></> : null}{p.quality?.scope_level ? <> · Mức độ: {QUALITY_SCOPE[p.quality.scope_level] || p.quality.scope_level}</> : null}</p>
        {p.quality?.notes && <p className="rl-small rl-muted"><Term>{p.quality.notes}</Term></p>}
      </div>
    </div>
    {ev.length > 0 && <details className="rl-note-group">
      <summary><b>Bằng chứng định lượng</b><span>{ev.length} mục · {summary(statuses, EVIDENCE_STATUS)}</span></summary>
      <div className="rl-ev-filters" role="search">
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Tìm trong bằng chứng…" aria-label="Tìm trong bằng chứng" />
        <select value={kind} onChange={e => setKind(e.target.value)} aria-label="Loại bằng chứng"><option value="">Mọi loại</option>{Object.keys(kinds).map(k => <option key={k} value={k}>{EVIDENCE_KIND[k] || k} ({kinds[k]})</option>)}</select>
        <select value={period} onChange={e => setPeriod(e.target.value)} aria-label="Kỳ"><option value="">Mọi kỳ</option>{Object.keys(periods).map(k => <option key={k} value={k}>{k} ({periods[k]})</option>)}</select>
        <select value={status} onChange={e => setStatus(e.target.value)} aria-label="Trạng thái"><option value="">Mọi trạng thái</option>{Object.keys(statuses).map(k => <option key={k} value={k}>{EVIDENCE_STATUS[k] || k} ({statuses[k]})</option>)}</select>
        <span className="rl-muted rl-small" aria-live="polite">{shown.length}/{ev.length}</span>
      </div>
      <div className="rl-table-wrap"><table className="rl-table rl-ev-table"><thead><tr><th>Loại</th><th>Nội dung</th><th className="num">Giá trị</th><th>Kỳ</th><th>Trạng thái</th><th>Nguồn</th></tr></thead>
        <tbody>{shown.map((e, k) => <tr key={k}><td>{EVIDENCE_KIND[e.kind] || e.kind}</td><td><Term>{e.statement}</Term></td>
          <td className="num">{e.value == null ? '—' : typeof e.value === 'number' ? num(e.value) : e.value}{e.unit ? ` ${e.unit}` : ''}</td>
          <td>{e.period || '—'}</td><td><span className={`rl-ev-st st-${String(e.status).toLowerCase()}`}>{EVIDENCE_STATUS[e.status] || e.status}</span></td><td><Refs ids={e.source_ids} /></td></tr>)}</tbody></table></div>
    </details>}
    <details className="rl-note-group" id="nguon">
      <summary><b>Nguồn tài liệu</b><span>{src.length} tài liệu</span></summary>
      <SourcesBlock sources={src} />
    </details>
    {(risks.length > 0 || gaps.length > 0) && <details className="rl-note-group">
      <summary><b>Rủi ro và vấn đề chưa được giải quyết</b><span>{risks.length} rủi ro · {gaps.length} vấn đề còn mở{material ? `, ${material} trọng yếu` : ''}</span></summary>
      {risks.length > 0 && <><h3>Rủi ro</h3><BulletList items={risks} /></>}
      {gaps.length > 0 && <><h3>Vấn đề chưa xác minh</h3><ul className="rl-gap-list">{gaps.map((g, k) => <li key={k}>
        <span className={`rl-ev-st ${g.materiality === 'MATERIAL' ? 'st-material' : ''}`}>{g.materiality === 'MATERIAL' ? 'Trọng yếu' : 'Nhỏ'}</span> <Term>{g.description}</Term>
        {g.impact && <div className="rl-muted rl-small">Ảnh hưởng: <Term>{g.impact}</Term></div>}</li>)}</ul></>}
    </details>}
    {(links.length > 0 || p.base) && <details className="rl-note-group">
      <summary><b>Nội dung nghiên cứu liên quan</b><span>{links.length} mục của bài chính{p.base ? ` · R${p.base.revision}` : ''}</span></summary>
      <ul className="rl-note-links">
        {p.base && <li><a href={recordHref(item, p.base.record_id)}>Full Research {item.ticker} R{p.base.revision}</a> <span className="rl-muted rl-small">bản làm nền của chuyên đề</span></li>}
        {links.map(l => <li key={l.module_key}>{MODULES[l.module_key] || l.module_key}{l.role === 'PRIMARY' && <span className="rl-ev-st st-verified"> Mục chính</span>}</li>)}
      </ul>
    </details>}
  </section>
}

function HistoryState({ history }) {
  if (history.loading) return <Skeleton rows={3} />
  if (history.error) return <Empty tone="error">Chưa tải được lịch sử xuất bản ({history.error}).</Empty>
  if (!history.data?.items?.length) return <Empty>Chưa có lịch sử xuất bản.</Empty>
  return null
}

// Dòng thời gian: các lần công bố, thay thế, thu hồi, kèm nhật ký thay đổi của từng bản (mới nhất ở trên).
function PublicationTimeline({ item, items }) {
  const byId = Object.fromEntries(items.map(i => [i.record_id, i]))
  const events = []
  items.forEach(i => {
    if (i.role === 'withdrawn') {
      events.push({ at: i.withdrawn_at, kind: 'withdrawn', i })
      return
    }
    events.push({ at: i.first_published_at, kind: 'published', i })
    if (i.superseded_at) events.push({ at: i.superseded_at, kind: 'superseded', i, by: byId[i.superseded_by] })
  })
  events.sort((a, b) => String(b.at).localeCompare(String(a.at)))
  if (!events.length) return null
  return <ol className="rl-publine">
    {events.map((e, n) => <li key={n} className={`rl-pl-${e.kind}`}>
      <time>{dateText(e.at)}</time>
      {e.kind === 'published' && <div>
        <b>Công bố R{e.i.revision}</b>{e.i.role === 'current' && <> <Badge map={ROLE} value="current" /></>}
        <p className="rl-muted rl-small">Thời điểm đánh giá {dateText(e.i.as_of)} · Dữ liệu đến {dateText(e.i.cutoff)} · <Badge map={DECISION} value={e.i.decision_status} /> <Badge map={GATE} value={e.i.risk_gate} /> · Giá trị ước tính {price(e.i.fair_value)}</p>
        {Array.isArray(e.i.change_log) && e.i.change_log.length > 0 && <details className="rl-changelog"><summary>Nhật ký thay đổi ({e.i.change_log.length})</summary><BulletList items={e.i.change_log} /></details>}
        <a href={e.i.role === 'current' ? profileHref(item) : recordHref(item, e.i.record_id)}>Đọc R{e.i.revision} →</a>
      </div>}
      {e.kind === 'superseded' && <div><b>R{e.i.revision} chuyển thành bản lịch sử</b>
        <p className="rl-muted rl-small">{e.by ? `Được thay bằng R${e.by.revision}.` : 'Được thay bằng bản mới hơn.'}</p></div>}
      {e.kind === 'withdrawn' && <div><b>R{e.i.revision} đã thu hồi</b><p className="rl-muted rl-small">Nội dung bản này không còn hiển thị.</p></div>}
    </li>)}
  </ol>
}

const DIFF_ROWS = [
  { label: 'Kết luận', cell: d => <Badge map={DECISION} value={d.decision_status} code={false} />, key: d => d.decision_status },
  { label: 'Mức rủi ro', cell: d => <Badge map={GATE} value={d.risk_gate} code={false} />, key: d => d.risk_gate },
  { label: 'Giá trị ước tính', value: d => d.fair_value, fmt: price, delta: 'rel' },
  { label: 'Giá tham chiếu', value: d => d.price, fmt: price, delta: 'rel', note: d => dateText(d.price_date) },
  { label: 'Biên an toàn', value: d => d.mos, fmt: pct, delta: 'pp' },
  { label: 'Upside', value: d => d.upside, fmt: pct, delta: 'pp' },
  { label: 'Điểm chất lượng', value: d => d.official_total ?? d.normalized_score, fmt: score, delta: 'abs' },
  { label: 'Độ phủ dữ liệu', value: d => d.score_coverage, fmt: v => `${num(v, 0)}%`, delta: 'abs' },
  { label: 'Thời điểm đánh giá', cell: d => dateText(d.as_of), key: d => d.as_of },
  { label: 'Dữ liệu đến (cutoff)', cell: d => dateText(d.cutoff), key: d => d.cutoff },
  { label: 'Kỳ báo cáo', cell: d => d.reporting_period || '—', key: d => d.reporting_period },
  { label: 'Rubric · schema', cell: d => `${d.scorecard_version || '—'} · ${d.schema_version || '—'}`, key: d => `${d.scorecard_version}|${d.schema_version}` }
]
function deltaText(r, a, b) {
  const x = r.value(a), y = r.value(b)
  if (!isNum(x) || !isNum(y)) return ''
  if (r.delta === 'rel') return x === 0 ? '' : `${y >= x ? '+' : ''}${((y / x - 1) * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`
  if (r.delta === 'pp') return `${y >= x ? '+' : ''}${((y - x) * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} điểm %`
  return `${y >= x ? '+' : ''}${(y - x).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}`
}

// So sánh hai revision: tách các yếu tố, cảnh báo khi khác cutoff/kỳ/rubric (tài liệu 12, mục 9).
function RevisionDiff({ a, b }) {
  const warn = []
  if (a.scorecard_version !== b.scorecard_version || a.schema_version !== b.schema_version) warn.push('Hai bản dùng rubric hoặc schema khác nhau: điểm số không so sánh trực tiếp được.')
  if (a.reporting_period !== b.reporting_period) warn.push('Hai bản khác kỳ báo cáo.')
  if (a.cutoff !== b.cutoff) warn.push('Hai bản khác ngày dữ liệu (cutoff).')
  else warn.push('Hai bản cùng cutoff: chênh lệch đến từ giả định, phương pháp, chất lượng nguồn hoặc tiêu chuẩn chấm điểm, không phải dữ liệu thị trường mới.')
  return <div className="rl-rev-diff">
    <div className="rl-table-wrap"><table className="rl-table rl-diff-table">
      <thead><tr><th scope="col">Chỉ tiêu</th><th scope="col">R{a.revision}</th><th scope="col">R{b.revision}</th><th scope="col">Thay đổi</th></tr></thead>
      <tbody>{DIFF_ROWS.map(r => {
        const changed = r.key ? r.key(a) !== r.key(b) : deltaText(r, a, b) && r.value(a) !== r.value(b)
        return <tr key={r.label} className={changed ? 'rl-changed' : ''}>
          <th scope="row">{r.label}</th>
          {[a, b].map((d, i) => <td key={i} className={r.value ? 'num' : ''}>{r.cell ? r.cell(d) : r.fmt(r.value(d))}{r.note && <small className="rl-muted"> · {r.note(d)}</small>}</td>)}
          <td className="num">{r.value ? deltaText(r, a, b) : (changed ? 'Khác' : '—')}</td>
        </tr>
      })}</tbody>
    </table></div>
    <ul className="rl-diff-notes">{warn.map((w, i) => <li key={i}>{w}</li>)}</ul>
    <p className="rl-muted rl-small">Độ phủ dữ liệu thấp hơn không có nghĩa doanh nghiệp xấu đi: có thể do tiêu chuẩn bằng chứng chặt hơn. Giá trị lịch sử lấy nguyên từ từng bản, không tính lại theo giá hiện tại.</p>
  </div>
}

/* ---------- So sánh nội dung từng khối giữa hai bản ---------- */

const SKIP_KEY = /sha256|hash|^metadata$|source_ids|^refs$|_id$|^id$/
// Trải payload thành các ô lá { đường dẫn: giá trị }, nhóm theo khối (/modules/x, /valuation…).
function flattenPayload(payload) {
  const blocks = new Map()
  const walk = (v, path, block) => {
    if (v === null || v === undefined) return
    if (Array.isArray(v)) { v.forEach((x, i) => walk(x, `${path}[${i}]`, block)); return }
    if (typeof v === 'object') { Object.entries(v).forEach(([k, x]) => { if (!SKIP_KEY.test(k)) walk(x, path ? `${path}.${k}` : k, block) }); return }
    if (!blocks.has(block)) blocks.set(block, new Map())
    blocks.get(block).set(path, typeof v === 'number' ? v : String(v))
  }
  Object.entries(payload || {}).forEach(([k, v]) => {
    if (SKIP_KEY.test(k)) return
    if (k === 'modules' && v && typeof v === 'object') Object.entries(v).forEach(([m, x]) => walk(x, `modules.${m}`, `/modules/${m}`))
    else walk(v, k, `/${k}`)
  })
  return blocks
}
const blockTitle = b => b.startsWith('/modules/') ? (MODULES[b.slice(9)] || b.slice(9)) : ({ '/decision': 'Luận điểm và quyết định', '/valuation': 'Định giá', '/scorecard': 'Scorecard', '/risk': 'Rủi ro', '/catalysts': 'Catalyst', '/monitoring': 'Theo dõi', '/core10': 'Phản biện 10 điểm', '/committee': 'Hội đồng phản biện', '/sources': 'Nguồn' })[b] || b.slice(1)
const fieldLabel = path => path.split('.').slice(path.startsWith('modules.') ? 2 : 1).join(' › ').replace(/\[(\d+)\]/g, (_, n) => ` #${Number(n) + 1}`).replace(/_/g, ' ') || 'nội dung'

// So khớp theo từ (LCS). Văn bản quá dài thì hiện cả đoạn cũ/mới thay vì tô từng từ.
function wordDiff(a, b) {
  const x = a.split(/(\s+)/), y = b.split(/(\s+)/)
  if (x.length * y.length > 400000) return null
  const m = x.length, n = y.length
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1))
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const out = []
  let i = 0, j = 0
  const push = (t, s) => { const last = out[out.length - 1]; if (last && last.t === t) last.s += s; else out.push({ t, s }) }
  while (i < m && j < n) {
    if (x[i] === y[j]) { push('=', x[i]); i++; j++ }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { push('-', x[i]); i++ }
    else { push('+', y[j]); j++ }
  }
  while (i < m) push('-', x[i++])
  while (j < n) push('+', y[j++])
  // Hai đoạn khác nhau quá nhiều thì tô từng từ khó đọc: hiện nguyên đoạn cũ rồi đoạn mới.
  const same = out.filter(p => p.t === '=' && p.s.trim()).reduce((k, p) => k + p.s.length, 0)
  if (same < 0.5 * Math.max(a.length, b.length)) return null
  // Gộp các mảnh thay đổi chỉ cách nhau bởi khoảng trắng hoặc một từ ngắn, để thành cụm liền.
  const merged = []
  for (let k = 0; k < out.length; k++) {
    const p = out[k], prev = merged[merged.length - 1]
    if (p.t === '=' && p.s.length <= 4 && prev && prev.t !== '=' && out[k + 1] && out[k + 1].t !== '=') {
      merged.push({ t: '-', s: p.s }); merged.push({ t: '+', s: p.s }); continue
    }
    merged.push(p)
  }
  const final = []
  for (let k = 0; k < merged.length;) {
    if (merged[k].t === '=') { final.push(merged[k++]); continue }
    let del = '', ins = ''
    while (k < merged.length && merged[k].t !== '=') { if (merged[k].t === '-') del += merged[k].s; else ins += merged[k].s; k++ }
    if (del) final.push({ t: '-', s: del })
    if (ins) final.push({ t: '+', s: ins })
  }
  return final
}
function TextDiff({ a, b }) {
  const parts = typeof a === 'string' && typeof b === 'string' ? wordDiff(a, b) : null
  if (!parts) return <div className="rl-tdiff rl-tdiff-block"><del>{String(a)}</del><ins>{String(b)}</ins></div>
  return <div className="rl-tdiff">{parts.map((p, i) => p.t === '=' ? <span key={i}>{p.s.length > 220 ? `${p.s.slice(0, 90)} … ${p.s.slice(-90)}` : p.s}</span> : p.t === '-' ? <del key={i}>{p.s}</del> : <ins key={i}>{p.s}</ins>)}</div>
}

function diffBlocks(pa, pb) {
  const A = flattenPayload(pa), B = flattenPayload(pb)
  const keys = [...new Set([...A.keys(), ...B.keys()])]
  return keys.map(block => {
    const a = A.get(block) || new Map(), b = B.get(block) || new Map()
    const fields = [...new Set([...a.keys(), ...b.keys()])].map(path => ({ path, a: a.get(path), b: b.get(path) }))
      .filter(f => f.a !== f.b)
      .map(f => ({ ...f, kind: f.a === undefined ? 'added' : f.b === undefined ? 'removed' : 'changed' }))
    return { block, title: blockTitle(block), fields, status: !a.size ? 'added' : !b.size ? 'removed' : fields.length ? 'changed' : 'same', total: Math.max(a.size, b.size) }
  }).sort((x, y) => (x.status === 'same') - (y.status === 'same') || y.fields.length - x.fields.length)
}

const FIELD_KIND = { added: 'Thêm', removed: 'Bỏ', changed: 'Sửa' }
function ContentDiff({ a, b }) {
  const ra = useApi({ action: 'record', id: a.record_id }, [a.record_id])
  const rb = useApi({ action: 'record', id: b.record_id }, [b.record_id])
  const [showSame, setShowSame] = useState(false)
  const rows = useMemo(() => ra.data && rb.data ? diffBlocks(ra.data.payload, rb.data.payload) : [], [ra.data, rb.data])
  if (ra.loading || rb.loading) return <Skeleton rows={3} />
  if (ra.error || rb.error) return <Empty tone="error">Không tải được nội dung để so sánh ({ra.error || rb.error}).</Empty>
  const changed = rows.filter(r => r.status !== 'same')
  const shown = showSame ? rows : changed
  const nFields = changed.reduce((n, r) => n + r.fields.length, 0)
  return <div className="rl-cdiff">
    <p className="rl-muted rl-small">{changed.length ? `${changed.length} / ${rows.length} khối có thay đổi, ${nFields} ô nội dung khác nhau. Chữ gạch đỏ là của R${a.revision}, chữ xanh là của R${b.revision}.` : 'Nội dung hai bản giống nhau.'}
      {' '}<button type="button" className="rl-link" onClick={() => setShowSame(s => !s)}>{showSame ? 'Chỉ hiện khối có thay đổi' : `Hiện cả ${rows.length - changed.length} khối giữ nguyên`}</button></p>
    {shown.map(r => <details key={r.block} className={`rl-cdiff-block is-${r.status}`} open={r.status !== 'same' && changed.length <= 4}>
      <summary><b>{r.title}</b><span className={`rl-cdiff-tag is-${r.status}`}>{r.status === 'same' ? 'Giữ nguyên' : r.status === 'added' ? 'Khối mới' : r.status === 'removed' ? 'Khối bị bỏ' : `${r.fields.length} thay đổi`}</span></summary>
      {r.fields.slice(0, 40).map(f => <div key={f.path} className={`rl-cdiff-field is-${f.kind}`} title={f.path}>
        <div className="rl-cdiff-label"><span>{FIELD_KIND[f.kind]}</span>{fieldLabel(f.path)}</div>
        {f.kind === 'changed' ? <TextDiff a={f.a} b={f.b} /> : f.kind === 'added' ? <div className="rl-tdiff"><ins>{String(f.b)}</ins></div> : <div className="rl-tdiff"><del>{String(f.a)}</del></div>}
      </div>)}
      {r.fields.length > 40 && <p className="rl-muted rl-small">Còn {r.fields.length - 40} ô khác trong khối này.</p>}
    </details>)}
  </div>
}

// Tab Phiên bản (gộp Cập nhật + Lịch sử): bảng các bản, so sánh hai bản bất kỳ, khối nội dung đã đổi, dòng thời gian.
// Hai bản được so sánh nằm trong địa chỉ (&so-sanh=1-2) để gửi cho người khác đúng phần so sánh.
function VersionsTab({ item, history, currentId }) {
  const isAdmin = useIsAdmin()
  const items = history.data?.items || []
  const readable = items.filter(i => i.role !== 'withdrawn')
  const fromUrl = (new URLSearchParams(window.location.search).get('so-sanh') || '').split('-').map(Number)
  const urlPick = readable.filter(i => fromUrl.includes(i.revision)).map(i => i.record_id)
  const [pick, setPick] = useState(urlPick.length === 2 ? urlPick : null)
  const sel = pick || readable.slice(-2).map(i => i.record_id)
  const pair = readable.filter(i => sel.includes(i.record_id))
  const toggle = id => {
    const cur = sel.includes(id) ? sel.filter(x => x !== id) : [...sel, id].slice(-2)
    setPick(cur)
    const revs = readable.filter(i => cur.includes(i.record_id)).map(i => i.revision)
    if (revs.length === 2) window.history.replaceState(null, '', withParam(profileHref(item, 'phien-ban'), 'so-sanh', `${revs.join('-')}`))
  }
  return <section className="rl-ptab-body">
    <HistoryState history={history} />
    {items.length > 0 && <div className="rl-table-wrap"><table className="rl-table rl-history">
      <thead><tr><th scope="col">Bản</th><th scope="col">Vai trò</th><th scope="col">Thời điểm đánh giá</th><th scope="col">Công bố</th><th scope="col">Kết luận</th><th scope="col" className="num">Giá trị ước tính</th><th scope="col" className="num">Độ phủ</th><th scope="col">So sánh</th></tr></thead>
      <tbody>{[...items].reverse().map(i => i.role === 'withdrawn'
        ? <tr key={i.record_id} className="rl-withdrawn"><th scope="row">R{i.revision}</th><td><Badge map={ROLE} value="withdrawn" /></td><td colSpan={6} className="rl-muted">Đã thu hồi ngày {dateText(i.withdrawn_at)}. Nội dung không còn hiển thị.</td></tr>
        : <tr key={i.record_id}>
          <th scope="row"><a href={i.record_id === currentId ? profileHref(item) : recordHref(item, i.record_id)}>R{i.revision}</a><small>Dữ liệu đến {dateText(i.cutoff)}</small></th>
          <td><Badge map={ROLE} value={i.role} />{i.superseded_at && <small className="rl-muted rl-block">Thay thế {dateText(i.superseded_at)}</small>}</td>
          <td>{dateText(i.as_of)}</td>
          <td>{dateText(i.first_published_at)}</td>
          <td><Badge map={DECISION} value={i.decision_status} /> <Badge map={GATE} value={i.risk_gate} /></td>
          <td className="num">{price(i.fair_value)}</td>
          <td className="num">{num(i.score_coverage, 0)}%</td>
          <td><label className="rl-check"><input type="checkbox" checked={sel.includes(i.record_id)} onChange={() => toggle(i.record_id)} disabled={readable.length < 2} /> Chọn</label></td>
        </tr>)}</tbody>
    </table></div>}
    {readable.length > 2 && <p className="rl-muted rl-small">Đánh dấu hai bản bất kỳ ở cột So sánh để xem khác biệt.</p>}
    {pair.length === 2 && <><h2 className="rl-ptab-h">So sánh R{pair[0].revision} và R{pair[1].revision}</h2><RevisionDiff a={pair[0]} b={pair[1]} />
      {isAdmin && <><h3 className="rl-ptab-h3">Nội dung đã sửa theo từng khối <small className="rl-muted">· chỉ admin thấy</small></h3><ContentDiff key={pair.map(x => x.record_id).join()} a={pair[0]} b={pair[1]} /></>}</>}
    <BlockMatrix history={history.data} item={item} />
    {items.length > 0 && <><h2 className="rl-ptab-h">Dòng thời gian xuất bản</h2><PublicationTimeline item={item} items={items} /></>}
    {readable.length === 1 && <p className="rl-muted rl-small">Mới có một bản được xuất bản. Khi có bản mới, bản cũ vẫn đọc được tại đây.</p>}
  </section>
}

// Trong biểu ngữ bản cũ: bản hiện hành là R mấy, giá trị hợp lý đã đổi bao nhiêu, và lối tắt sang so sánh.
function CurrentHint({ item, data, history }) {
  const cur = history?.items?.find(i => i.record_id === data.current_record_id)
  if (!cur) return <> <a href={profileHref(item)}>Mở bản hiện hành →</a></>
  const fv = isNum(data.fair_value) && isNum(cur.fair_value) && data.fair_value !== cur.fair_value
    ? ` Giá trị ước tính ở R${cur.revision}: ${price(cur.fair_value)} (${deltaText({ value: d => d.fair_value, delta: 'rel' }, data, cur)}).` : ''
  return <>{` Bản hiện hành là R${cur.revision}.${fv}`} <a href={profileHref(item)}>Đọc R{cur.revision} →</a>{' · '}
    <a href={withParam(profileHref(item, 'phien-ban'), 'so-sanh', `${data.revision}-${cur.revision}`)}>Xem khác biệt</a></>
}

// Đường dẫn cố định một bản theo record_id. Bản lịch sử luôn có cảnh báo, không tự chuyển sang bản hiện hành.
function RecordPage({ ticker, exchange, id }) {
  const item = { ticker, exchange }
  const report = useApi({ action: 'record', id }, [id])
  const history = useApi({ action: 'history', ticker, exchange }, [ticker, exchange])
  const crit = useApi({ action: 'criteria' }, [])
  const [size, setSize] = useReaderSize()
  const data = report.data
  const p = data?.payload || {}
  const sourceMap = useSourceMap(data)
  const historical = data && data.role !== 'current'
  const title = data ? `${data.ticker} R${data.revision}${historical ? ' (lịch sử)' : ''}` : `${ticker} · bản lưu`
  const path = recordHref(item, id)
  useEffect(() => { document.title = `${title} · InvStock` }, [title])
  useEffect(() => { if (data) upsertTab({ path, kind: 'record', title: `${data.ticker} R${data.revision}`, sub: historical ? 'Bản lịch sử' : 'Bản hiện hành' }) }, [path, data?.revision, historical]) // eslint-disable-line react-hooks/exhaustive-deps
  const sections = useMemo(() => researchSections(data), [data])
  const active = useScrollSpy(sections.map(s => s.id), Boolean(data))
  const progress = useReadingProgress(path, title, Boolean(data))
  const wrongTicker = data && (data.ticker !== ticker || data.exchange !== exchange)

  return <SourcesContext.Provider value={sourceMap}>
    <div className="rl rl-reader" style={{ '--reader-scale': size }}>
      <TopBar progress={data ? progress : undefined}>
        {data && <div className="rl-topbar-title"><b>{data.ticker} · R{data.revision}</b><span>{historical ? 'Bản lịch sử' : data.company}</span></div>}
        {data && <SizeControl size={size} setSize={setSize} />}
      </TopBar>
      <main className="rl-main">
        {report.loading && <><Skeleton rows={2} /><Skeleton rows={5} /></>}
        {report.error && <><a className="rl-back" href={profileHref(item, 'phien-ban')}>← Hồ sơ {ticker}</a>
          <Empty tone="error">{report.error === 'record_withdrawn' ? 'Bản này đã được thu hồi, nội dung không còn hiển thị.' : `Không mở được bản này (${report.error}). Bản có thể chưa được xuất bản hoặc chỉ dành cho thành viên.`}</Empty></>}
        {wrongTicker && <Empty tone="error">Mã bản ghi không khớp đường dẫn. <a href={recordHref(data, id)}>Mở đúng địa chỉ</a></Empty>}
        {data && !wrongTicker && <>
          {historical
            ? <div className="rl-banner warn" role="note">
                <b>Không phải đánh giá hiện hành.</b> Đây là bản R{data.revision} (thời điểm đánh giá {dateText(data.as_of)}){data.superseded_at ? `, đã được thay thế ngày ${dateText(data.superseded_at)}` : ''}. Định giá, điểm và quyết định trong bản này chỉ có giá trị tham khảo lịch sử.
                {data.current_record_id ? <CurrentHint item={item} data={data} history={history.data} /> : <> Hiện chưa có bản hiện hành bạn được phép xem.</>}
              </div>
            : <div className="rl-banner" role="note">Đây là bản hiện hành của {data.ticker}. <a href={profileHref(item)}>Mở hồ sơ {data.ticker} →</a></div>}
          <ReportHeader back={<a className="rl-back" href={profileHref(item, 'phien-ban')}>← Các phiên bản {data.ticker}</a>}
            kicker={`Báo cáo phân tích đầy đủ · Dữ liệu đến ${dateText(data.cutoff)}`}
            title={<>{data.company || ticker} <span className="rl-ticker-pill">{data.ticker} · {data.exchange}</span></>}
            sub={<SectorSub data={data} star={false} />} />
          <RecordStatus data={data} role={data.role} item={item} history={history.data} />
          <KeyFacts data={data} p={p} />
          <BlockProvider data={data} history={history.data}><div className="rl-layout">
            <SectionNav sections={sections} active={active} />
            <ResearchArticle data={data} criteria={crit.data?.criteria} />
          </div></BlockProvider>
        </>}
      </main>
      <BackToTop />
      <Footer />
    </div>
  </SourcesContext.Provider>
}

/* ---------- Screening ---------- */

function ScreeningPage({ lineageKey }) {
  const report = useApi({ action: 'screening', lineage_key: lineageKey }, [lineageKey])
  const list = useApi({ action: 'list' }, [])
  const [open, setOpen] = useState(null)
  const [q, setQ] = useState('')
  const data = report.data
  const p = data?.payload || {}
  const sourceMap = useMemo(() => Object.fromEntries((p.sources || []).map(s => [s.id, s])), [p.sources])
  const published = useMemo(() => new Set((list.data?.research || []).map(r => `${r.ticker}:${r.exchange}`)), [list.data])
  const cands = useMemo(() => [...(p.candidates || [])]
    .filter(c => !q || fold(c.ticker).includes(fold(q)))
    .sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || String(a.ticker).localeCompare(String(b.ticker))), [p.candidates, q])
  useEffect(() => { document.title = `${data?.strategy || 'Screening'} · InvStock` }, [data])
  useEffect(() => { upsertTab({ path: screeningHref({ lineage_key: lineageKey }), kind: 'screening', title: 'Screening', sub: data?.strategy || '' }) }, [lineageKey, data?.strategy])
  useScrollMemory(screeningHref({ lineage_key: lineageKey }), Boolean(data))

  return <SourcesContext.Provider value={sourceMap}>
    <div className="rl rl-reader">
      <TopBar>{data && <div className="rl-topbar-title"><b>Screening</b><span>{data.strategy}</span></div>}</TopBar>
      <main className="rl-main rl-narrow">
        {report.loading && <Skeleton rows={5} />}
        {report.error && <><a className="rl-back" href={`${LIB}?tab=screening`}>← Stock Tracker</a><Empty tone="error">Không mở được Screening ({report.error}).</Empty></>}
        {data && <>
          <ReportHeader kicker={`Screening · R${data.revision} · Dữ liệu đến ${dateText(data.cutoff)}`} title={data.strategy || 'Screening'} />

          <ReportSection id="ung-vien" title="Danh sách ứng viên">
            {(p.candidates?.length || 0) > 8 && <div className="rl-search sm"><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Lọc theo mã…" /></div>}
            <div className="rl-candidates">{cands.map(c => {
              const key = `${c.exchange}-${c.ticker}`
              const total = c.scorecard?.official_total ?? c.scorecard?.normalized_score
              return <div className={`rl-candidate ${open === key ? 'open' : ''}`} key={key}>
                <button className="rl-candidate-row" onClick={() => setOpen(open === key ? null : key)} aria-expanded={open === key}>
                  <span className="rl-candidate-rank">{c.rank ? `#${c.rank}` : '—'}</span>
                  <span className="rl-candidate-ticker"><b>{c.ticker}</b><small>{c.exchange}</small></span>
                  <span className="rl-candidate-badge"><Badge map={DISPOSITION} value={c.disposition} code={false} /></span>
                  <span className="rl-candidate-num"><small>Điểm</small>{score(total)}</span>
                  <span className="rl-candidate-num"><small>MOS</small>{pct(c.mos)}</span>
                  <span className="rl-candidate-badge"><Badge map={GATE} value={c.risk_gate} code={false} /></span>
                </button>
                {open === key && <div className="rl-candidate-body">
                  <p><Term>{c.rationale}</Term> <Refs ids={c.source_ids} /></p>
                  {published.has(`${c.ticker}:${c.exchange}`) && <a className="rl-button" href={researchHref(c)}>Đọc Full Research {c.ticker} →</a>}
                  {c.scorecard && <ScorecardBlock scorecard={c.scorecard} criteria={[]} />}
                </div>}
              </div>
            })}</div>
            {!cands.length && <Empty>Không có ứng viên.</Empty>}
          </ReportSection>
          <ReportSection id="nguon" title="Nguồn tham khảo"><SourcesBlock sources={p.sources} /></ReportSection>
        </>}
      </main>
      <Footer />
    </div>
  </SourcesContext.Provider>
}

/* ---------- So sánh 2–3 bài ---------- */

function parseCompare(search) {
  const raw = new URLSearchParams(search).get('items') || ''
  const seen = new Set()
  return raw.split(',').map(x => x.trim()).filter(Boolean).map(x => {
    const [t, e] = x.split('.')
    return { ticker: String(t).toUpperCase(), exchange: String(e || 'HOSE').toUpperCase() }
  }).filter(x => /^[A-Z0-9]{2,10}$/.test(x.ticker) && /^[A-Z]{2,10}$/.test(x.exchange) && !seen.has(x.ticker + x.exchange) && seen.add(x.ticker + x.exchange)).slice(0, 3)
}

function useMany(items) {
  const key = items.map(i => `${i.ticker}.${i.exchange}`).join(',')
  const init = () => items.map(i => {
    const hit = cachedData({ action: 'research', ticker: i.ticker, exchange: i.exchange })
    return hit ? { data: hit, loading: false, error: '' } : { data: null, loading: true, error: '' }
  })
  const [state, setState] = useState(init)
  useEffect(() => {
    let active = true
    setState(init())
    items.forEach((i, n) => {
      fetchCached({ action: 'research', ticker: i.ticker, exchange: i.exchange })
        .then(data => { if (active) setState(s => s.map((x, k) => k === n ? { data, loading: false, error: '' } : x)) })
        .catch(err => { if (active) setState(s => s.map((x, k) => k === n ? { data: null, loading: false, error: err.message } : x)) })
    })
    return () => { active = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return state
}

// Hàng của bảng so sánh. best: 'max' tô đậm giá trị tốt nhất giữa các bài.
const COMPARE_ROWS = [
  { group: 'Tổng quan' },
  { label: 'Kết luận', cell: d => <Badge map={DECISION} value={d.decision_status} code={false} /> },
  { label: 'Luận điểm', cell: d => <Badge map={THESIS} value={d.thesis_status || d.payload?.decision?.thesis_status} code={false} /> },
  { label: 'Mức rủi ro', cell: d => <Badge map={GATE} value={d.risk_gate} code={false} /> },
  { label: 'Điểm chất lượng', value: d => d.official_total ?? d.normalized_score, best: 'max',
    cell: d => <>{score(d.official_total ?? d.normalized_score)}<small className="rl-muted">/100{d.official_total == null && d.normalized_score != null ? ' · tạm' : ''}</small></> },
  { label: 'Độ phủ · tin cậy', cell: d => `${num(d.payload?.scorecard?.coverage ?? d.score_coverage, 0)}% · ${CONFIDENCE[d.payload?.scorecard?.confidence || d.score_confidence]?.vi || '—'}` },
  { group: 'Định giá' },
  { label: 'Giá thị trường', cell: d => <>{price(d.payload?.valuation?.price ?? d.price)}<small className="rl-muted"> · {dateText(d.payload?.valuation?.price_date ?? d.price_date)}</small></> },
  { label: 'Giá trị ước tính', cell: d => price(d.payload?.valuation?.fair_value ?? d.fair_value) },
  { label: 'Biên an toàn', value: d => d.payload?.valuation?.mos ?? d.mos, best: 'max',
    cell: d => { const v = d.payload?.valuation || {}; const m = v.mos ?? d.mos; const r = v.required_mos ?? d.required_mos
      return <><span className={isNum(m) && isNum(r) ? (m >= r ? 'good' : 'warn') : ''}>{pct(m)}</span><small className="rl-muted"> · yêu cầu {pct(r)}</small></> } },
  { label: 'Upside / downside', value: d => d.payload?.valuation?.upside ?? d.upside, best: 'max',
    cell: d => `${pct(d.payload?.valuation?.upside ?? d.upside)} / ${pct(d.payload?.valuation?.downside ?? d.downside)}` },
  { label: 'Reward / risk', value: d => d.payload?.valuation?.reward_risk ?? d.reward_risk, best: 'max', cell: d => num(d.payload?.valuation?.reward_risk ?? d.reward_risk) },
  { label: 'Giá mua tối đa', cell: d => price(d.payload?.valuation?.max_buy ?? d.max_buy) },
  { group: 'Dữ liệu' },
  { label: 'Ngành', cell: d => icbOf(d).label || '—' },
  { label: 'Kỳ báo cáo', cell: d => d.reporting_period || '—' },
  { label: 'Dữ liệu đến', cell: d => `${dateText(d.cutoff)} · R${d.revision}` }
]

function CompareTable({ items, results }) {
  const cols = items.map((it, i) => ({ it, ...results[i] }))
  return <div className="rl-table-wrap rl-cmp-wrap"><table className="rl-table rl-cmp-table" style={{ '--cols': cols.length }}>
    <thead><tr><th className="rl-cmp-label" />
      {cols.map(({ it, data }) => <th key={it.ticker + it.exchange} scope="col">
        <a href={researchHref(it)} className="rl-cmp-head" title="Mở bài đầy đủ">
          <b>{it.ticker}</b><span>{data?.company || it.exchange}</span>
        </a>
      </th>)}
    </tr></thead>
    <tbody>{COMPARE_ROWS.map((r, ri) => {
      if (r.group) return <tr key={ri} className="rl-cmp-group"><th colSpan={cols.length + 1}>{r.group}</th></tr>
      const vals = r.best ? cols.map(c => (c.data ? r.value(c.data) : null)) : []
      const nums = vals.filter(isNum)
      const top = nums.length > 1 ? Math.max(...nums) : null
      return <tr key={ri}>
        <th scope="row" className="rl-cmp-label">{r.label}</th>
        {cols.map((c, ci) => <td key={ci} className={top !== null && vals[ci] === top ? 'rl-cmp-best' : ''}>
          {c.loading ? <span className="rl-muted">…</span> : c.error ? <span className="rl-muted">Không tải được</span> : r.cell(c.data)}
        </td>)}
      </tr>
    })}</tbody>
  </table></div>
}

function sectionTop(pane, el) {
  return el.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop - 6
}

function ComparePane({ index, item, result, criteria, sectionsRef, onSection }) {
  const paneRef = useRef(null)
  const prefix = `p${index}-`
  const data = result.data
  const sections = useMemo(() => researchSections(data), [data])
  const sourceMap = useSourceMap(data)
  const [active, setActive] = useState('')
  useEffect(() => {
    sectionsRef.current[index] = id => {
      const pane = paneRef.current
      const el = pane?.querySelector(`#${prefix}${id}`)
      if (pane && el) pane.scrollTo({ top: sectionTop(pane, el), behavior: 'smooth' })
    }
  })
  useEffect(() => {
    const pane = paneRef.current
    if (!pane || !data) return
    let frame = 0
    const on = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        let cur = sections[0]?.id || ''
        for (const s of sections) {
          const el = pane.querySelector(`#${prefix}${s.id}`)
          if (el && sectionTop(pane, el) <= pane.scrollTop + 40) cur = s.id
        }
        setActive(cur)
      })
    }
    on()
    pane.addEventListener('scroll', on, { passive: true })
    return () => { cancelAnimationFrame(frame); pane.removeEventListener('scroll', on) }
  }, [data, sections, prefix])
  // Liên kết nguồn [S1] cuộn trong khung thay vì nhảy cả trang.
  const onClick = e => {
    const a = e.target.closest?.('a[href^="#"]')
    if (!a || !paneRef.current) return
    const el = paneRef.current.querySelector(`#${CSS.escape(decodeURIComponent(a.getAttribute('href').slice(1)))}`)
    if (!el) return
    e.preventDefault()
    paneRef.current.scrollTo({ top: sectionTop(paneRef.current, el), behavior: 'smooth' })
  }
  return <section className="rl-pane" aria-label={`Bài ${item.ticker}`}>
    <header className="rl-pane-head">
      <a href={researchHref(item)} className="rl-pane-title" title="Mở bài đầy đủ"><b>{item.ticker}</b><span>{data?.company || item.exchange}</span></a>
      {sections.length > 0 && <label className="rl-select sm"><span className="rl-sr">Đi tới mục</span>
        <select value={active} onChange={e => onSection(index, e.target.value)}>
          {sections.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
        </select></label>}
    </header>
    <div className="rl-pane-body" ref={paneRef} onClick={onClick}>
      {result.loading && <Skeleton rows={6} />}
      {result.error && <Empty tone="error">Không mở được {item.ticker} ({result.error}).</Empty>}
      {data && <IdPrefix.Provider value={prefix}><SourcesContext.Provider value={sourceMap}>
        <ResearchArticle data={data} criteria={criteria} />
      </SourcesContext.Provider></IdPrefix.Provider>}
    </div>
  </section>
}

function ComparePage({ search }) {
  const items = useMemo(() => parseCompare(search), [search])
  const results = useMany(items)
  const crit = useApi({ action: 'criteria' }, [])
  const { tabs } = useTabs()
  const [size, setSize] = useReaderSize()
  const [sync, setSync] = useState(true)
  const [mobilePane, setMobilePane] = useState(0)
  const sectionsRef = useRef([])
  const research = tabs.filter(t => t.kind === 'research' && t.ticker)
  const chosen = new Set(items.map(i => `${i.ticker}.${i.exchange}`))
  const pool = [...items, ...research.filter(t => !chosen.has(`${t.ticker}.${t.exchange}`))]
  useEffect(() => { document.title = `So sánh ${items.map(i => i.ticker).join(' · ')} · InvStock` }, [items])
  useEffect(() => { patchTabs({ last: currentPath() }) }, [search])
  useScrollMemory('/compare', results.every(r => !r.loading))
  sectionsRef.current.length = items.length
  useEffect(() => { if (mobilePane >= items.length) setMobilePane(0) }, [items.length, mobilePane])

  const toggle = it => {
    const k = `${it.ticker}.${it.exchange}`
    const next = chosen.has(k) ? items.filter(i => `${i.ticker}.${i.exchange}` !== k) : [...items, { ticker: it.ticker, exchange: it.exchange }].slice(-3)
    navigate(compareHref(next), { replace: true })
  }
  const onSection = (from, id) => {
    sectionsRef.current.forEach((go, i) => { if (go && (sync || i === from)) go(id) })
  }
  const common = useMemo(() => {
    const lists = results.map(r => researchSections(r.data)).filter(l => l.length)
    return lists[0] || []
  }, [results])

  return <div className="rl rl-reader rl-compare" style={{ '--reader-scale': size, '--panes': Math.max(items.length, 1) }}>
    <TopBar>
      <div className="rl-topbar-title"><b>So sánh</b><span>{items.map(i => i.ticker).join(' · ') || 'Chọn bài'}</span></div>
      <SizeControl size={size} setSize={setSize} />
    </TopBar>
    <main className="rl-main rl-wide">
      <section className="rl-cmp-intro">
        <div>
          <h1>So sánh báo cáo</h1>
          <p className="rl-muted">Chọn 2–3 bài đang mở. Bấm tên mã để mở bài đầy đủ trong tab.</p>
        </div>
        <div className="rl-chips" role="group" aria-label="Bài đưa vào so sánh">
          {pool.map(t => {
            const k = `${t.ticker}.${t.exchange}`
            return <button key={k} className={chosen.has(k) ? 'active' : ''} aria-pressed={chosen.has(k)} onClick={() => toggle(t)}>
              {chosen.has(k) ? '✓ ' : '+ '}{t.ticker}
            </button>
          })}
          {!pool.length && <span className="rl-muted">Chưa có bài nào đang mở. Về Stock Tracker và bấm “+ Mở tab” ở 2–3 bài.</span>}
        </div>
      </section>

      {items.length > 0 && <CompareTable items={items} results={results} />}
      {items.length === 1 && <Empty>Chọn thêm ít nhất 1 bài để so sánh.</Empty>}

      {items.length > 0 && <>
        <div className="rl-cmp-toolbar">
          <h2>Đọc song song</h2>
          {common.length > 0 && <label className="rl-select"><span>Mở cùng mục</span>
            <select defaultValue="" onChange={e => { if (e.target.value) { onSection(-1, e.target.value); e.target.value = '' } }}>
              <option value="" disabled>Chọn mục…</option>
              {common.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select></label>}
          {items.length > 1 && <label className="rl-check"><input type="checkbox" checked={sync} onChange={e => setSync(e.target.checked)} /> Đổi mục ở một khung thì các khung khác đi theo</label>}
          {items.length > 1 && <div className="rl-pane-switch" role="tablist" aria-label="Chọn bài">
            {items.map((it, i) => <button key={i} role="tab" aria-selected={mobilePane === i} className={mobilePane === i ? 'active' : ''} onClick={() => setMobilePane(i)}>{it.ticker}</button>)}
          </div>}
        </div>
        <div className="rl-panes">
          {items.map((it, i) => <div key={`${it.ticker}.${it.exchange}`} className={`rl-pane-slot ${mobilePane === i ? 'mobile-active' : ''}`}>
            <ComparePane index={i} item={it} result={results[i] || { loading: true }} criteria={crit.data?.criteria} sectionsRef={sectionsRef} onSection={onSection} />
          </div>)}
        </div>
      </>}
    </main>
    <Footer />
  </div>
}

/* ---------- Bộ định tuyến ---------- */

/* ---------- Tìm kiếm toàn thư viện (Ctrl/⌘ K) ---------- */

const PALETTE_EVENT = 'invstock:palette'
const openPalette = () => window.dispatchEvent(new Event(PALETTE_EVENT))
// Đường dẫn trong payload (modules.valuation_engine.text) → mục trong bài.
const sectionForPath = path => {
  const parts = String(path).replace(/\[\d+\]/g, '').split('.')
  return PATH_SECTION[parts[0] === 'modules' ? `/modules/${parts[1]}` : `/${parts[0]}`] || 'tom-tat'
}
const sectionTitle = id => ({ 'tom-tat': 'Tóm tắt', 'luan-diem': 'Luận điểm', 'dinh-gia': 'Định giá', scorecard: 'Scorecard', 'rui-ro': 'Rủi ro', catalyst: 'Catalyst và theo dõi', 'phan-bien': 'Phản biện', nguon: 'Nguồn' })[id] || CHAPTERS.find(c => c.id === id)?.title || 'Bài viết'

function Highlight({ text, needle }) {
  if (!needle) return text
  const f = fold(text), at = f.indexOf(needle)
  if (at < 0) return text
  return <>{text.slice(0, at)}<mark>{text.slice(at, at + needle.length)}</mark>{text.slice(at + needle.length)}</>
}

function CommandPalette() {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const [remote, setRemote] = useState({ q: '', hits: [], loading: false, error: '' })
  const inputRef = useRef(null)
  const listRef = useRef(null)
  const lastFocus = useRef(null)
  const { terms } = useGlossaryTerms()
  const [list, setList] = useState(null)
  const watch = useWatch()

  useEffect(() => {
    const show = () => { lastFocus.current = document.activeElement; setOpen(true) }
    const onKey = e => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(o => { if (!o) lastFocus.current = document.activeElement; return !o }) }
    }
    window.addEventListener(PALETTE_EVENT, show)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener(PALETTE_EVENT, show); window.removeEventListener('keydown', onKey) }
  }, [])
  useEffect(() => {
    if (!open) { lastFocus.current?.focus?.(); return }
    setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select() }, 0)
    if (!list) fetchCached({ action: 'list' }).then(setList).catch(() => setList({ research: [], screenings: [] }))
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const needle = fold(q.trim())
  // Tìm trong nội dung bài: gọi máy chủ khi gõ từ 3 ký tự, chờ 300 ms sau phím cuối.
  useEffect(() => {
    if (!open || needle.length < 3) { setRemote({ q: '', hits: [], loading: false, error: '' }); return }
    setRemote(r => ({ ...r, loading: true }))
    const t = setTimeout(() => {
      fetchCached({ action: 'search', q: q.trim() })
        .then(d => setRemote({ q: needle, hits: d.hits || [], truncated: d.truncated, loading: false, error: '' }))
        .catch(e => setRemote({ q: needle, hits: [], loading: false, error: e.message }))
    }, 300)
    return () => clearTimeout(t)
  }, [needle, open]) // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo(() => {
    const research = list?.research || []
    const out = []
    if (!needle) {
      const watched = research.filter(r => watch.has(watchId(r)))
      if (watched.length) out.push({ title: 'Đang theo dõi', items: watched.map(r => ({ key: `w-${r.lineage_key}`, href: researchHref(r), main: r.ticker, sub: r.company, tag: icbOf(r).label })) })
      out.push({ title: 'Đi nhanh', items: [
        { key: 'g-home', href: '/', main: 'Trang chủ', sub: 'Stock Tracker và bài viết' },
        { key: 'g-watch', href: '/?theo-doi=1', main: 'Danh sách theo dõi', sub: `${watched.length} mã` },
        { key: 'g-sector', href: '/nganh', main: 'Ngành', sub: 'Duyệt theo chuẩn ICB' },
        { key: 'g-gloss', href: '/thuat-ngu', main: 'Thuật ngữ', sub: `${terms.length} mục` }
      ] })
      return out
    }
    const tick = research.filter(r => fold(`${r.ticker} ${r.company}`).includes(needle))
      .sort((a, b) => (fold(a.ticker).startsWith(needle) ? 0 : 1) - (fold(b.ticker).startsWith(needle) ? 0 : 1)).slice(0, 6)
    if (tick.length) out.push({ title: 'Mã cổ phiếu', items: tick.map(r => ({ key: `r-${r.lineage_key}`, href: researchHref(r), main: <Highlight text={r.ticker} needle={needle} />, sub: <Highlight text={r.company || ''} needle={needle} />, tag: `${DECISION[r.decision_status]?.vi || ''}` })) })
    const sect = Object.entries(ICB).filter(([c, n]) => fold(`${n.vi} ${n.en} ${c}`).includes(needle) && (n.parent ? !Object.entries(ICB).some(([pc, pn]) => pc === n.parent && pn.vi === n.vi) : true)).slice(0, 5)
    if (sect.length) out.push({ title: 'Ngành', items: sect.map(([c, n]) => ({ key: `s-${c}`, href: sectorHref(c), main: <Highlight text={n.vi} needle={needle} />, sub: `ICB ${c} · ${n.en}`, tag: `${research.filter(r => icbOf(r).industry === c || icbOf(r).code === c).length} mã` })) })
    const gl = terms.filter(t => fold([t.term, t.vi_name, t.full_name, ...(t.aliases || [])].join(' ')).includes(needle)).slice(0, 6)
    if (gl.length) out.push({ title: 'Thuật ngữ', items: gl.map(t => ({ key: `t-${t.slug}`, href: `/thuat-ngu/${t.slug}`, main: <Highlight text={t.term} needle={needle} />, sub: t.vi_name || t.short_def })) })
    if (remote.hits.length) {
      // Gộp kết quả theo bài và mục, mỗi mục giữ đoạn trích đầu tiên.
      const seen = new Map()
      remote.hits.forEach(h => {
        const sec = sectionForPath(h.path)
        const k = `${h.lineage_key}#${sec}`
        if (!seen.has(k)) seen.set(k, { ...h, sec, n: 1 }); else seen.get(k).n++
      })
      out.push({ title: `Trong nội dung bài${remote.truncated ? ' (40 kết quả đầu)' : ''}`, items: [...seen.values()].slice(0, 12).map(h => ({
        key: `c-${h.lineage_key}-${h.sec}`, href: h.record_type === 'screening' ? `/screening/${encodeURIComponent(h.lineage_key)}` : `${researchHref(h)}#${h.sec}`,
        main: `${h.ticker || 'Screening'} · ${sectionTitle(h.sec)}`, sub: <Highlight text={h.snippet} needle={needle} />, tag: h.n > 1 ? `${h.n} chỗ` : '', snippet: true })) })
    }
    return out
  }, [list, needle, terms, remote, watch])
  const flat = groups.flatMap(g => g.items)
  useEffect(() => { setSel(0) }, [needle])
  useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' }) }, [sel])

  const go = item => {
    if (!item) return
    setOpen(false); setQ('')
    const url = new URL(item.href, window.location.origin)
    if (url.pathname + url.search === currentPath() && url.hash) {
      window.history.replaceState(null, '', item.href)
      document.getElementById(decodeURIComponent(url.hash.slice(1)))?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    } else navigate(item.href)
  }
  const onKey = e => {
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setSel(i => Math.min(flat.length - 1, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(i => Math.max(0, i - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); go(flat[sel]) }
  }
  if (!open) return null
  let idx = -1
  return <div className="rl rl-palette-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setOpen(false) }}>
    <div className="rl-palette" role="dialog" aria-modal="true" aria-label="Tìm kiếm toàn thư viện" onKeyDown={onKey}>
      <div className="rl-palette-input">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input ref={inputRef} value={q} onChange={e => setQ(e.target.value)} placeholder="Tìm mã, ngành, thuật ngữ hoặc nội dung trong bài…"
          role="combobox" aria-expanded="true" aria-controls="rl-palette-list" aria-activedescendant={flat[sel] ? `pi-${sel}` : undefined} />
        <kbd>Esc</kbd>
      </div>
      <div className="rl-palette-list" id="rl-palette-list" role="listbox" ref={listRef}>
        {groups.map(g => <div key={g.title} className="rl-palette-group">
          <div className="rl-palette-gtitle">{g.title}</div>
          {g.items.map(item => { idx++; const i = idx; return <a key={item.key} id={`pi-${i}`} href={item.href} role="option" aria-selected={i === sel}
            className={`rl-palette-item ${item.snippet ? 'snippet' : ''}`} onMouseMove={() => setSel(i)} onClick={e => { e.preventDefault(); go(item) }}>
            <b>{item.main}</b>{item.sub && <span>{item.sub}</span>}{item.tag && <em>{item.tag}</em>}
          </a> })}
        </div>)}
        {needle && needle.length < 3 && <p className="rl-palette-note">Gõ từ 3 ký tự để tìm cả trong nội dung bài.</p>}
        {remote.loading && <p className="rl-palette-note">Đang tìm trong nội dung bài…</p>}
        {remote.error && <p className="rl-palette-note">Chưa tìm được trong nội dung bài ({remote.error}).</p>}
        {needle && !flat.length && !remote.loading && <p className="rl-palette-note">Không có kết quả cho “{q.trim()}”.</p>}
      </div>
      <div className="rl-palette-foot"><span><kbd>↑</kbd><kbd>↓</kbd> chọn</span><span><kbd>Enter</kbd> mở</span><span><kbd>Ctrl</kbd>/<kbd>⌘</kbd> <kbd>K</kbd> bật tắt</span></div>
    </div>
  </div>
}

function LibraryRoutes() {
  const loc = useLocationPath()
  useLinkInterceptor()
  useScrollSaver()
  const url = new URL(loc, window.location.origin)
  const path = url.pathname.split('/').filter(Boolean)
  // Địa chỉ cũ /research/... được đổi sang /co-phieu/... (thay thế trong lịch sử, giữ #mục).
  const legacy = path[0] === 'research' ? modernPath(url.pathname + url.search)
    : !path.length && url.search && readQueryKeys(url.search) ? LIB + url.search : ''
  const stock = path[0] === 'co-phieu' && path[1] ? path : null
  const exchange = (url.searchParams.get('san') || 'HOSE').toUpperCase()
  const ticker = stock ? decodeURIComponent(stock[1]).toUpperCase() : ''
  const uuid = v => /^[0-9a-f-]{36}$/i.test(v || '') ? v.toLowerCase() : ''
  const recordId = stock && stock[2] === 'ban' ? uuid(stock[3]) : ''
  const noteId = stock && stock[2] === 'chuyen-de' ? uuid(stock[3]) : ''
  const tab = stock && !stock[3] && PROFILE_TABS.some(t => t.id === stock[2]) ? stock[2] : 'tong-quan'
  const pair = tab === 'phien-ban' && /^\d+-\d+$/.test(url.searchParams.get('so-sanh') || '') ? url.searchParams.get('so-sanh') : ''
  // Chuẩn hóa để tab nhận ra cùng một bài (ví dụ /co-phieu/fpt → /co-phieu/FPT).
  const canonical = legacy || (recordId ? recordHref({ ticker, exchange }, recordId) : noteId ? noteHref({ ticker, exchange }, noteId)
    : ticker ? (pair ? withParam(profileHref({ ticker, exchange }, tab), 'so-sanh', pair) : profileHref({ ticker, exchange }, tab)) : '')
  useEffect(() => { if (canonical && canonical !== loc) navigate(canonical + window.location.hash, { replace: true }) }, [canonical, loc])
  useEffect(() => { if (path[0] !== 'compare' && path.length) patchTabs({ last: loc }) }, [loc]) // eslint-disable-line react-hooks/exhaustive-deps
  if (legacy) return null
  if (noteId) return <NotePage key={canonical} ticker={ticker} exchange={exchange} id={noteId} />
  if (recordId) return <RecordPage key={canonical} ticker={ticker} exchange={exchange} id={recordId} />
  if (ticker) return <ResearchPage key={researchHref({ ticker, exchange })} ticker={ticker} exchange={exchange} tab={tab} />
  if (path[0] === 'screening' && path[1]) return <ScreeningPage key={loc} lineageKey={decodeURIComponent(path[1])} />
  if (path[0] === 'compare') return <ComparePage search={url.search} />
  if (path[0] === 'nganh') return <SectorPage key={url.pathname} code={path[1] && /^\d{2}(\d{2})?$/.test(path[1]) ? path[1] : ''} />
  if (path[0] === 'en') return <EnglishRoutes key={url.pathname + url.search} path={path} search={url.search} TopBar={TopBar} Footer={Footer} SectionNav={SectionNav} />
  if (path[0] === 'bai-viet') return <ArticlesRoute key={url.pathname + url.search} path={path} search={url.search} TopBar={TopBar} Footer={Footer} openTab={upsertTab} />
  if (path[0] === 'thuat-ngu') return <GlossaryPage key={url.pathname} slug={path[1] ? decodeURIComponent(path[1]) : ''} TopBar={TopBar} Footer={Footer} />
  if (path[0] === 'intelligence') return <IntelHubPage TopBar={TopBar} Footer={Footer} />
  if (path[0] === 'thu-vien') return <LibraryHome key={loc} />
  return <Landing key={loc} />
}

// GlossaryProvider bọc toàn bộ thư viện: thuật ngữ trong mọi bài đọc đều có tooltip.
// Đăng nhập hoặc đăng xuất (đổi người dùng) thì bỏ dữ liệu đã tải và vẽ lại: thành viên thấy thêm bài 'members'.
function useAuthEpoch() {
  const { ready, session } = useAccount()
  const uid = session?.user?.id ?? ''
  const seen = useRef(null)
  const [epoch, setEpoch] = useState(0)
  useEffect(() => {
    if (!ready) return
    if (seen.current === null) { seen.current = uid; return }
    if (seen.current !== uid) { seen.current = uid; apiCache.clear(); setEpoch(e => e + 1) }
  }, [ready, uid])
  return epoch
}

export default function PublicLibrary() {
  const epoch = useAuthEpoch()
  return <SeasonProvider><GlossaryProvider><LibraryRoutes key={epoch} /><CommandPalette /></GlossaryProvider></SeasonProvider>
}

// Xem trước một file JSON v2 đúng như người đọc sẽ thấy (dùng trong admin, trước khi sync). Chỉ gọi máy chủ để lấy tiêu chí và thuật ngữ.
export function recordFromPayload(d) {
  const m = d?.metadata || {}
  if (d?.schema_name !== 'invstock_research_v2' || !d.identity?.ticker) return null
  const v = d.valuation || {}, s = d.scorecard || {}
  return { record_id: m.record_id, record_type: 'research', revision: m.revision, as_of: m.as_of, cutoff: m.cutoff, reporting_period: m.reporting_period,
    schema_version: d.schema_version, scorecard_version: m.scorecard_version,
    ticker: d.identity?.ticker, exchange: d.identity?.exchange, company: d.identity?.company, sector: d.identity?.sector,
    decision_status: d.decision?.status, thesis_status: d.decision?.thesis_status, risk_gate: d.risk?.gate,
    price: v.price, price_date: v.price_date, fair_value: v.fair_value, mos: v.mos, upside: v.upside, downside: v.downside, reward_risk: v.reward_risk,
    required_mos: v.required_mos, max_buy: v.max_buy, target_price: v.target_price, score_coverage: s.coverage, normalized_score: s.normalized_score,
    official_total: s.official_total, score_confidence: s.confidence, payload: d }
}
export function ReaderPreview({ data }) {
  const crit = useApi({ action: 'criteria' }, [])
  const sourceMap = useSourceMap(data)
  const p = data.payload || {}
  return <GlossaryProvider><SourcesContext.Provider value={sourceMap}><div className="rl rl-reader rl-preview">
    <main className="rl-main">
      <ReportHeader back={<span className="rl-preview-flag">Bản xem trước · chưa sync, chưa xuất bản</span>}
        kicker={`Báo cáo phân tích đầy đủ · Dữ liệu đến ${dateText(data.cutoff)}`}
        title={<>{data.company || data.ticker} <span className="rl-ticker-pill">{data.ticker} · {data.exchange}</span></>}
        sub={<SectorSub data={data} star={false} />} />
      <KeyFacts data={data} p={p} />
      <ResearchArticle data={data} criteria={crit.data?.criteria} />
    </main>
  </div></SourcesContext.Provider></GlossaryProvider>
}

// Xem trước một bài đọc Markdown đúng như người đọc sẽ thấy (dùng trong admin, trước khi xuất bản).
export function NarrativePreview({ md, meta }) {
  const parsed = useMemo(() => parseNarrative(md), [md])
  const sections = useMemo(() => narrativeSections(parsed.body), [parsed])
  const n = { title: parsed.title || '(chưa có tiêu đề)', subtitle: parsed.subtitle, cutoff: parsed.cutoff, edited_on: parsed.edited_on,
    published_at: null, version: meta?.version || 1, target_type: meta?.target_type || parsed.target?.type || 'record',
    target_id: meta?.target_id || parsed.target?.id, target_sha256: meta?.target_sha256 || parsed.target?.sha256 || '', visibility: meta?.visibility }
  // Tham chiếu số liệu chỉ tra được khi bài gắn với một bản Full Research đã công khai.
  const recId = n.target_type === 'record' ? n.target_id : parsed.base?.record_id
  const rec = useApi(recId ? { action: 'record', id: recId } : null, [recId])
  const revision = meta?.revision ?? rec.data?.revision ?? parsed.revision_mentioned
  const refs = useNarrativeRefContext({ payload: rec.data?.payload, revision, asOf: rec.data?.cutoff })
  return <GlossaryProvider><div className="rl rl-reader rl-preview">
    <main className="rl-main">
      <span className="rl-preview-flag">Bản xem trước · chưa xuất bản</span>
      <RefCheck text={parsed.body} payload={rec.loading ? undefined : rec.data?.payload} />
      <div className="rl-layout rl-nv-layout">
        <SectionNav sections={sections} active={sections[0]?.id} />
        <NarrativeArticle n={n} parsed={parsed} revision={revision} refs={refs} kicker="Bài đọc · xem trước" />
      </div>
    </main>
  </div></GlossaryProvider>
}

// Dùng chung cho tab Số liệu (src/factbook.jsx).
export { checkAdmin, recordHref }
