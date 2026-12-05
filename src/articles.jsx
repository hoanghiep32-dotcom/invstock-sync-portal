// Bài viết (/bai-viet): trang tạp chí cho bài viết chuyển từ WordPress hoặc viết mới.
// Bố cục lấy cảm hứng từ site cũ của tác giả (kinhtetaichinh.vn): dải chuyên mục tối, thẻ bài ảnh trái, nhãn chuyên mục,
// cột bên chuyên mục và thẻ, đầu trang bài có dải màu. Màu, chữ, sáng/tối dùng chung token của Library.
//   /bai-viet                     trang chủ bài viết
//   /bai-viet/chuyen-muc/<slug>   một chuyên mục
//   /bai-viet/the/<tên thẻ>       một thẻ
//   /bai-viet/tim?q=…             tìm trong bài viết
//   /bai-viet/<slug>              một bài
import React, { useEffect, useMemo, useState } from 'react'
import { supabase, SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'
import { countRead } from './readCount.js'
import { NarrativeBody, narrativeSections, srcSetOf } from './narrative.jsx'
import EnglishLink from './enLink.jsx'
import './articles.css'

const API = `${SUPABASE_URL}/functions/v1/lib-articles`
const PAGE = 12

const cache = new Map()
async function artApi(params) {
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

function useArt(params, deps) {
  const [s, set] = useState({ data: null, loading: Boolean(params), error: '' })
  useEffect(() => {
    if (!params) { set({ data: null, loading: false, error: '' }); return }
    let on = true
    set(x => ({ data: x.data, loading: true, error: '' }))
    artApi(params).then(d => on && set({ data: d, loading: false, error: '' }))
      .catch(e => on && set({ data: null, loading: false, error: e.status === 404 ? 'not_found' : e.message }))
    return () => { on = false }
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  return s
}

export const articleHref = slug => `/bai-viet/${slug}`
// Tránh dòng cuối của tiêu đề chỉ còn 1 từ: nối 2 từ cuối bằng dấu cách không ngắt (tiêu đề từ 3 từ trở lên).
export const noOrphan = (text = '') => {
  const t = String(text || '').trim()
  const w = t.split(/\s+/)
  return w.length < 3 ? t : t.replace(/\s+(\S+)$/, '\u00A0$1')
}
const catHref = slug => `/bai-viet/chuyen-muc/${slug}`
const tagHref = tag => `/bai-viet/the/${encodeURIComponent(tag)}`
const dateVi = v => v ? new Date(v).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }) : ''

function useCategories() {
  const r = useArt({ action: 'categories' }, [])
  const byslug = useMemo(() => Object.fromEntries((r.data?.categories || []).map(c => [c.slug, c])), [r.data])
  return { ...r, byslug, categories: r.data?.categories || [], tags: r.data?.tags || [] }
}

function CatLabel({ slug, cats, small = false }) {
  const c = cats[slug]
  return <a className={`ar-label${small ? ' small' : ''}`} href={catHref(slug)} style={c?.color ? { '--lab': c.color } : undefined}>{c?.name || slug}</a>
}

// Ảnh đại diện trong thẻ bài: cắt quanh điểm lấy nét (cover_focus) nếu có; dùng bản nhỏ 800 / 1.600 px khi đã tạo.
function Cover({ a, className = '' }) {
  return a.cover_image
    ? <img className={`ar-cover ${className}`} src={a.cover_image} srcSet={a.cover_variants ? srcSetOf({ [a.cover_image]: a.cover_variants }, a.cover_image) : undefined}
      sizes="(max-width: 720px) 100vw, 640px" style={a.cover_focus ? { objectPosition: a.cover_focus } : undefined} alt={a.cover_alt || ''} loading="lazy" decoding="async" />
    : <div className={`ar-cover ar-cover-empty ${className}`} aria-hidden="true"><span>{(a.title || '?').slice(0, 1)}</span></div>
}

function Meta({ a }) {
  return <div className="ar-meta">
    {a.written_at && <time dateTime={a.written_at}>{dateVi(a.written_at)}</time>}
    {a.visibility === 'members' && <span className="ar-members">Thành viên</span>}
  </div>
}

// Thẻ bài nằm ngang: ảnh trái, nhãn chuyên mục, tiêu đề, trích đoạn, ngày, "Đọc tiếp".
function RowCard({ a, cats }) {
  return <article className="ar-row">
    <a href={articleHref(a.slug)} className="ar-row-img" tabIndex={-1} aria-hidden="true"><Cover a={a} /></a>
    <div className="ar-row-body">
      <div className="ar-labels">{(a.categories || []).slice(0, 2).map(c => <CatLabel key={c} slug={c} cats={cats} small />)}</div>
      <h3><a href={articleHref(a.slug)}>{noOrphan(a.title)}</a></h3>
      {a.excerpt && <p className="ar-excerpt">{a.excerpt}</p>}
      <div className="ar-row-foot"><Meta a={a} /><a className="ar-more" href={articleHref(a.slug)}>Đọc tiếp →</a></div>
    </div>
  </article>
}

// Trang chủ (/): khối "Thư viện bài viết". Ô lớn xoay vòng 4 bài (8 giây một bài, dừng khi rê chuột hoặc người đọc chọn giảm
// chuyển động); bốn ô nhỏ là 4 bài khác. Cả 8 bài được chọn ngẫu nhiên lại MỖI LẦN người đọc mở trang (mỗi phiên trình duyệt một
// thứ tự, quay lại trang chủ trong cùng phiên vẫn giữ nguyên để không "nhảy" bài), bài nổi bật (featured) luôn được ưu tiên vào ô lớn.
// Bài thuộc loạt đang hiện ở mục "Loạt bài viết về …" bên dưới thì không lặp lại ở đây.
const daySeed = () => { const d = new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate() }
export function seededShuffle(list, seed = daySeed()) {
  const a = [...list]; let x = seed >>> 0 || 1
  const rnd = () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 4294967296 }
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}
// Hạt giống ngẫu nhiên theo phiên: mở trang chủ ở tab/lần mới là một bộ bài mới; trong cùng phiên thì giữ nguyên.
const VISIT_SEED_KEY = 'invstock_home_seed_v1'
function visitSeed() {
  try {
    const v = Number(window.sessionStorage.getItem(VISIT_SEED_KEY))
    if (v) return v
    const n = (Math.random() * 4294967295 >>> 0) || 1
    window.sessionStorage.setItem(VISIT_SEED_KEY, String(n))
    return n
  } catch { return daySeed() }
}
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// Loạt bài admin chọn hiện trên trang chủ (Admin > Bài viết > Loạt bài > "Hiện trên trang chủ").
export function useHomeSeries() {
  const r = useArt({ action: 'home_series' }, [])
  const series = r.data?.series || []
  const slugs = useMemo(() => new Set(series.flatMap(s => s.items.filter(i => i.slug).map(i => i.slug))), [series])
  return { loading: r.loading, error: r.error, series, slugs }
}

export function ArticlesShowcase({ exclude = null, waiting = false }) {
  const r = useArt({ action: 'list', limit: 60 }, [])
  const cat = useCategories()
  const all = useMemo(() => (r.data?.articles || []).filter(a => !exclude?.has(a.slug)), [r.data, exclude])
  const seed = useMemo(visitSeed, [])
  // Ô lớn: tối đa 4 bài (bài nổi bật trước, rồi ngẫu nhiên), luôn chừa đủ 4 bài cho cột bên.
  const spot = useMemo(() => {
    const mixed = [...seededShuffle(all.filter(a => a.featured), seed), ...seededShuffle(all.filter(a => !a.featured), seed)]
    return mixed.slice(0, Math.max(1, Math.min(4, all.length - 4)))
  }, [all, seed])
  const side = useMemo(() => seededShuffle(all.filter(a => !spot.includes(a)), seed + 1).slice(0, 4), [all, spot, seed])
  const [i, setI] = useState(0)
  const [hold, setHold] = useState(false)
  useEffect(() => {
    if (hold || spot.length < 2 || reducedMotion()) return
    const t = setInterval(() => setI(v => (v + 1) % spot.length), 8000)
    return () => clearInterval(t)
  }, [hold, spot.length])
  if (waiting || (r.loading && !all.length)) return <div className="ar-show ar-show-ghost" aria-busy="true"><div /><div /></div>
  if (r.error || !all.length) return <p className="rl-muted">{r.error ? 'Chưa tải được bài viết.' : 'Chưa có bài viết nào được xuất bản.'}</p>
  const big = spot[i % spot.length]
  return <div className="ar ar-show" onMouseEnter={() => setHold(true)} onMouseLeave={() => setHold(false)} onFocus={() => setHold(true)} onBlur={() => setHold(false)}>
    <div className="ar-show-main">
      <div className="ar-show-fade" key={big.slug}><TileCard a={big} cats={cat.byslug} big /></div>
      {spot.length > 1 && <div className="ar-show-dots" role="tablist" aria-label="Bài nổi bật">{spot.map((a, k) =>
        <button key={a.slug} type="button" role="tab" aria-selected={k === i % spot.length} aria-label={a.title} className={k === i % spot.length ? 'on' : ''} onClick={() => setI(k)} />)}</div>}
    </div>
    <div className="ar-show-side">{side.map(a => <TileCard key={a.slug} a={a} cats={cat.byslug} />)}</div>
  </div>
}

// Trang chủ (/): mục "Loạt bài viết về …". Các bài theo đúng thứ tự loạt (Bài 1, 2, …), bài dự kiến hiện tên kèm "Sắp ra mắt".
// Khi admin bật nhiều loạt, người đọc chuyển loạt bằng các nút tên loạt ở đầu mục.
const seriesName = t => String(t || '').replace(/^loạt bài( viết)?( về)?\s*/i, '')
export function HomeSeries({ data, no = 3 }) {
  const [pick, setPick] = useState(0)
  const cat = useCategories()
  const list = data.series
  if (data.loading && !list.length) return <section className="rl-shelf"><div className="ar-series-home ar-show-ghost" aria-busy="true"><div /></div></section>
  if (!list.length) return null
  const s = list[Math.min(pick, list.length - 1)]
  const first = s.items.find(x => x.slug)
  return <section className="rl-shelf ar ar-series-home" aria-labelledby="shelf-series">
    <div className="rl-shelf-head">
      <h2 id="shelf-series"><span className="rl-shelf-no">{no}</span><span>Loạt bài viết về {seriesName(s.title)}</span></h2>
      {first && <span className="rl-push rl-shelf-nav"><a className="rl-shelf-all" href={articleHref(first.slug)}>Đọc từ bài 1 →</a></span>}
    </div>
    {list.length > 1 && <div className="ar-sh-tabs" role="tablist" aria-label="Chọn loạt bài">{list.map((x, k) =>
      <button key={x.slug} type="button" role="tab" aria-selected={x === s} className={x === s ? 'on' : ''} onClick={() => setPick(k)}>{seriesName(x.title)}</button>)}</div>}
    {s.description && <p className="ar-sh-desc">{s.description}</p>}
    <ol className="ar-sh-grid">{s.items.map((a, k) => a.planned
      ? <li key={`p${k}`} className="ar-sh-item planned"><div className="ar-sh-img"><span className="ar-sh-no">Bài {k + 1}</span></div>
        <div className="ar-sh-body"><span className="ar-sh-soon">Sắp ra mắt</span><h3>{noOrphan(a.title)}</h3></div></li>
      : <li key={a.slug} className="ar-sh-item">
        <a href={articleHref(a.slug)} className="ar-sh-img" tabIndex={-1} aria-hidden="true"><Cover a={a} /><span className="ar-sh-no">Bài {k + 1}</span></a>
        <div className="ar-sh-body">
          <div className="ar-labels">{(a.categories || []).slice(0, 1).map(c => <CatLabel key={c} slug={c} cats={cat.byslug} small />)}</div>
          <h3><a href={articleHref(a.slug)}>{noOrphan(a.title)}</a></h3>
          <Meta a={a} />
        </div>
      </li>)}</ol>
  </section>
}

// Hồ sơ cổ phiếu (/co-phieu/<mã>): các bài viết có gắn mã này. Chỉ đọc từ lib-articles, không đụng tới snapshot hay chuyên đề.
export function useStockArticles(ticker) {
  const r = useArt(ticker ? { action: 'list', ticker, limit: 24 } : null, [ticker])
  return { loading: r.loading, error: r.error, articles: r.data?.articles || [], total: r.data?.total || 0 }
}

export function StockArticles({ ticker, res }) {
  const cat = useCategories()
  if (!res?.articles?.length) return null
  return <section className="ar-stock" aria-labelledby="ar-stock-h" id="bai-viet">
    <h2 id="ar-stock-h">Bài viết về {ticker} <small>{res.total}</small></h2>
    <p className="rl-muted rl-small">Bài phân tích, bình luận có gắn mã {ticker} trong mục <a href="/bai-viet">Bài viết</a>. Bài viết là góc nhìn của tác giả; chúng không thay đổi định giá, điểm hay quyết định của bản nghiên cứu hiện hành.</p>
    <div className="ar-rows">{res.articles.map(a => <RowCard key={a.slug} a={a} cats={cat.byslug} />)}</div>
  </section>
}

function TileCard({ a, cats, big = false }) {
  return <article className={`ar-tile${big ? ' big' : ''}`}>
    <a href={articleHref(a.slug)} className="ar-tile-img" tabIndex={-1} aria-hidden="true"><Cover a={a} /></a>
    <div className="ar-tile-body">
      <div className="ar-labels">{(a.categories || []).slice(0, 1).map(c => <CatLabel key={c} slug={c} cats={cats} small />)}</div>
      <h3><a href={articleHref(a.slug)}>{noOrphan(a.title)}</a></h3>
      {big && a.excerpt && <p className="ar-excerpt">{a.excerpt}</p>}
      <Meta a={a} />
    </div>
  </article>
}

function Sidebar({ cat, active }) {
  const [q, setQ] = useState('')
  return <aside className="ar-side">
    <form className="ar-widget ar-search" role="search" onSubmit={e => { e.preventDefault(); if (q.trim()) { window.history.pushState(null, '', `/bai-viet/tim?q=${encodeURIComponent(q.trim())}`); window.dispatchEvent(new Event('rl:navigate')) } }}>
      <h4>Tìm bài viết</h4>
      <div><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Ví dụ: lãi suất" aria-label="Tìm bài viết" /><button type="submit">Tìm</button></div>
    </form>
    <section className="ar-widget">
      <h4>Chuyên mục</h4>
      {cat.loading && !cat.categories.length ? <p className="rl-muted">Đang tải…</p> : <ul className="ar-catlist">
        {cat.categories.filter(c => c.count > 0).map(c => <li key={c.slug} className={active === c.slug ? 'active' : ''}>
          <a href={catHref(c.slug)}><span className="ar-dot" style={c.color ? { background: c.color } : undefined} />{c.name}</a><span>{c.count}</span></li>)}
      </ul>}
    </section>
    {cat.tags.length > 0 && <section className="ar-widget">
      <h4>Thẻ</h4>
      <div className="ar-tags">{cat.tags.slice(0, 30).map(t => <a key={t.tag} href={tagHref(t.tag)}>#{t.tag}</a>)}</div>
    </section>}
  </aside>
}

// Thanh menu chuyên mục do admin sắp đặt (Admin > Bài viết > Thanh menu), không cần đổi CSDL:
// chuyên mục có sort_order < MENU_HIDDEN nằm trên menu theo thứ tự sort_order; từ MENU_HIDDEN trở lên là ẩn.
// Khi admin chưa từng sắp đặt (không chuyên mục nào ≥ MENU_HIDDEN), giữ cách cũ: chuyên mục gốc có bài.
export const MENU_HIDDEN = 1000
export const menuConfigured = cats => cats.some(c => (c.sort_order ?? 0) >= MENU_HIDDEN)
export function menuCats(cats) {
  const list = [...cats].sort((a, b) => (a.sort_order ?? 100) - (b.sort_order ?? 100) || a.name.localeCompare(b.name, 'vi'))
  return menuConfigured(list) ? list.filter(c => (c.sort_order ?? 0) < MENU_HIDDEN) : list.filter(c => !c.parent_slug && (c.count == null || c.count > 0))
}

// Dải chuyên mục tối ngay dưới thanh trên cùng (giống menu chính của site cũ).
function CatBar({ cat, active }) {
  return <nav className="ar-catbar" aria-label="Chuyên mục bài viết">
    <div className="ar-catbar-inner">
      <a href="/bai-viet" className={!active ? 'active' : ''}>Tất cả bài viết</a>
      {menuCats(cat.categories).map(c => <a key={c.slug} href={catHref(c.slug)} className={active === c.slug ? 'active' : ''}>{c.name}</a>)}
    </div>
  </nav>
}

function Pager({ total, offset, onPage }) {
  const pages = Math.ceil(total / PAGE)
  if (pages <= 1) return null
  const cur = Math.floor(offset / PAGE)
  return <nav className="ar-pager" aria-label="Trang">
    {Array.from({ length: pages }, (_, i) => <button key={i} type="button" className={i === cur ? 'active' : ''} aria-current={i === cur ? 'page' : undefined} onClick={() => onPage(i * PAGE)}>{i + 1}</button>)}
  </nav>
}

function Shell({ TopBar, Footer, children, cat, active, header }) {
  return <div className="rl ar">
    <TopBar />
    <CatBar cat={cat} active={active} />
    {header}
    <main className="ar-main">{children}</main>
    <Footer />
  </div>
}

// skip: bỏ qua N bài đầu (trang chủ đã hiện chúng ở khối nổi bật).
function Listing({ params, cats, title, empty, skip = 0 }) {
  const [offset, setOffset] = useState(0)
  const r = useArt({ action: 'list', limit: PAGE, offset: offset + skip, ...params }, [JSON.stringify(params), offset, skip])
  const list = r.data?.articles || []
  return <section>
    {title}
    {r.loading && !list.length && <div className="rl-skeleton"><div /><div /><div /></div>}
    {r.error && <div className="rl-empty bad">Không tải được bài viết ({r.error}).</div>}
    {!r.loading && !r.error && !list.length && <div className="rl-empty">{empty}</div>}
    <div className="ar-rows">{list.map(a => <RowCard key={a.slug} a={a} cats={cats} />)}</div>
    <Pager total={Math.max((r.data?.total || 0) - skip, 0)} offset={offset} onPage={o => { setOffset(o); window.scrollTo({ top: 0, behavior: 'smooth' }) }} />
  </section>
}

function ArticlesHome({ cat }) {
  const top = useArt({ action: 'list', limit: 5 }, [])
  const lead = top.data?.articles || []
  const [hero, ...side] = lead
  return <>
    {hero && <section className="ar-hero">
      <TileCard a={hero} cats={cat.byslug} big />
      <div className="ar-hero-side">{side.slice(0, 4).map(a => <TileCard key={a.slug} a={a} cats={cat.byslug} />)}</div>
    </section>}
    {!top.loading && !lead.length && !top.error && <div className="rl-empty">Chưa có bài viết nào được xuất bản.</div>}
    {top.data && <div className="ar-grid">
      <Listing params={{}} skip={Math.min(lead.length, 5)} cats={cat.byslug} title={<h2 className="ar-h2">Bài mới</h2>} empty="Chưa có thêm bài viết." />
      <Sidebar cat={cat} />
    </div>}
    <Explore cat={cat} />
  </>
}

// Khám phá chuyên mục: mỗi chuyên mục chính một ô màu, số bài và mô tả ngắn.
function Explore({ cat }) {
  const top = cat.categories.filter(c => !c.parent_slug && c.count > 0)
  if (top.length < 2) return null
  const kids = slug => cat.categories.filter(c => c.parent_slug === slug && c.count > 0)
  return <section className="ar-explore">
    <h2 className="ar-h2">Khám phá chuyên mục</h2>
    <div className="ar-explore-grid">{top.map(c => <a key={c.slug} href={catHref(c.slug)} className="ar-topic" style={c.color ? { '--lab': c.color } : undefined}>
      <span className="ar-topic-count">{c.count} bài</span>
      <b>{c.name}</b>
      {c.description && <span className="ar-topic-desc">{c.description}</span>}
      {kids(c.slug).length > 0 && <span className="ar-topic-kids">{kids(c.slug).map(k => k.name).join(' · ')}</span>}
    </a>)}</div>
  </section>
}

// Tạm ẩn tên site cũ: bài nhập từ WordPress mang tác giả "kinhtetaichinh.vn" thì hiện tên tác giả thật.
export const DEFAULT_AUTHOR = 'Hoàng Hiệp'
export const authorName = v => !v || /kinhtetaichinh|taichinhcanhan|\.vn$|\.com$|^admin$/i.test(String(v).trim()) ? DEFAULT_AUTHOR : v

function ArticlePage({ slug, cat, openTab }) {
  const r = useArt({ action: 'get', slug }, [slug])
  const a = r.data?.article
  // Bài đang đọc thành một tab trên hàng tab cố định, như hồ sơ doanh nghiệp.
  useEffect(() => { if (a && openTab) openTab({ path: articleHref(a.slug), kind: 'article', title: a.title }) }, [a?.slug, a?.title]) // eslint-disable-line react-hooks/exhaustive-deps
  const sections = useMemo(() => a ? narrativeSections(a.body_md) : [], [a])
  useEffect(() => { if (a) document.title = `${a.title} · Bài viết · InvStock Tracker` }, [a])
  useEffect(() => { if (a?.slug) countRead('article', a.slug) }, [a?.slug])
  if (r.loading) return <div className="ar-article"><div className="rl-skeleton"><div /><div /><div /></div></div>
  if (r.error === 'not_found') return <div className="rl-empty">Không tìm thấy bài viết này, hoặc bài chỉ dành cho thành viên. <a href="/bai-viet">Về trang Bài viết</a></div>
  if (r.error) return <div className="rl-empty bad">Không tải được bài viết ({r.error}).</div>
  return <><EnglishLink path={articleHref(a.slug)} /><ArticleView a={a} related={r.data.related} cats={cat.byslug} sections={sections} /></>
}

// Dùng chung cho người đọc và xem trước trong admin.
// Bài nhập từ WordPress còn sót mã CSS của plugin khối Spice Blocks (vd "background-color:undefined;",
// "#spice-block-gallery-… {", "}") rải theo từng dòng, có khi nằm trong trích dẫn "> ". Các dòng đó không hiển thị;
// dữ liệu gốc giữ nguyên. Quy tắc đã đối chiếu với toàn bộ bài trên Library ngày 01/12/2026: chỉ bắt dòng mã,
// không bắt dòng chữ thường (giá trị CSS phải là ký tự ASCII, tên thuộc tính viết thường có gạch nối).
const CSS_DECL_G = /(?:^|[\s;{}])[a-z]+(?:-[a-z]+)*\s*:\s*[ -~]{0,80}?;/g
export function isCssLine(raw) {
  const l = raw.replace(/^\s*(?:>\s*)*/, '').replace(/^\/\/\s*/, '').trim()
  if (!l) return false
  return /^[{}]+$/.test(l) || l === 'undefined' || /^@media\b.*\{$/.test(l) || /^\/\\?\*.*\*\\?\/$/.test(l)
    || /^(?:body\s+)?[#.][A-Za-z_\\-][^ ]*.*\{\s*$/.test(l)
    || (/^(?:body\s+)?[#.][A-Za-z_\\-]/.test(l) && /spice|wp-block|\\_/.test(l))
    || /^\}?\s*[a-z]+(?:-[a-z]+)*\s*:\s*[ -~]*;\s*\}?$/.test(l)
    || /^[a-z]+(?:-[a-z]+)*\s*:\s*[ -~]*(?:px|undefined|null|auto|%|#[0-9a-f]{3,6})\s*;?$/i.test(l)
    || (l.match(CSS_DECL_G) || []).length >= 3
}
export function stripCssJunk(md = '') {
  let fence = false
  const out = []
  for (const line of md.split('\n')) {
    if (/^\s*```/.test(line)) fence = !fence
    if (!fence && isCssLine(line)) continue
    out.push(line)
  }
  // Trích dẫn chỉ còn dấu ">" và các dòng trống dồn lại sau khi bỏ mã.
  return out.join('\n').replace(/^(?:\s*>\s*\n)+(?=\s*\n|$)/gm, '').replace(/\n{3,}/g, '\n\n')
}

// Loạt bài: hộp "Bài k/n" ở đầu bài (mở ra để xem cả loạt) và bài trước / bài sau ở cuối bài. Bài dự kiến chỉ có tên.
function SeriesBox({ s }) {
  const n = s.items.length, k = s.items.findIndex(x => x.current)
  return <details className="ar-series">
    <summary><span className="ar-series-kicker">Loạt bài</span><b>{s.title}</b><span className="ar-series-pos">{k >= 0 ? `Bài ${k + 1}/${n}` : `${n} bài`}</span></summary>
    {s.description && <p className="ar-series-desc">{s.description}</p>}
    <ol>{s.items.map((x, j) => <li key={x.slug || `p${j}`} className={x.current ? 'on' : x.planned ? 'planned' : ''}>
      {x.current ? <b>{x.title}</b> : x.planned ? <span>{x.title} <small>sắp ra</small></span> : <a href={articleHref(x.slug)}>{x.title}</a>}</li>)}</ol>
  </details>
}
function SeriesNav({ s }) {
  const k = s.items.findIndex(x => x.current)
  if (k < 0) return null
  const prev = s.items.slice(0, k).reverse().find(x => x.slug), next = s.items.slice(k + 1).find(x => x.slug)
  const soon = !next && s.items.slice(k + 1).find(x => x.planned)
  if (!prev && !next && !soon) return null
  return <nav className="ar-series-nav" aria-label={`Loạt bài ${s.title}`}>
    {prev ? <a href={articleHref(prev.slug)} className="prev"><small>← Bài trước</small><b>{prev.title}</b></a> : <span />}
    {next ? <a href={articleHref(next.slug)} className="next"><small>Bài tiếp theo →</small><b>{next.title}</b></a>
      : soon ? <span className="next soon"><small>Bài tiếp theo (sắp ra)</small><b>{soon.title}</b></span> : <span />}
  </nav>
}

export function ArticleView({ a, related = [], cats = {}, sections = [], preview = false, onImage }) {
  const [copied, setCopied] = useState(false)
  const copy = () => { navigator.clipboard?.writeText(window.location.origin + articleHref(a.slug)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600) }) }
  // Ảnh đại diện đã hiện ở đầu bài thì bỏ ảnh trùng ở dòng đầu thân bài.
  const body = useMemo(() => {
    const md = stripCssJunk(a.body_md)
    if (!a.cover_image) return md
    const first = md.trimStart().split('\n')[0]
    return first.includes(a.cover_image) ? md.trimStart().split('\n').slice(1).join('\n') : md
  }, [a])
  // Trích đoạn tự lấy từ đoạn đầu thì không nhắc lại ở đầu bài.
  const plainStart = body.replace(/[*_`]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim().slice(0, 400)
  const leadInBody = Boolean(a.excerpt) && plainStart.startsWith(a.excerpt.replace(/…$/, '').trim().slice(0, 120))
  return <>
    <header className={`ar-pagehead${sections.length >= 3 ? ' with-toc' : ''}`}>
      <div className="ar-pagehead-inner">
        <div className="ar-labels">{(a.categories || []).map(c => <CatLabel key={c} slug={c} cats={cats} />)}</div>
        <h1>{noOrphan(a.title)}</h1>
        {a.excerpt && !leadInBody && <p className="ar-lead">{a.excerpt}</p>}
        <div className="ar-byline"><b>{authorName(a.author)}</b><Meta a={a} /></div>
      </div>
    </header>
    <div className={`ar-article${sections.length >= 3 ? ' with-toc' : ''}`}>
      {sections.length >= 3 && <nav className="ar-toc" aria-label="Mục lục"><b>Nội dung chính</b>{sections.map(s => <a key={s.id} href={`#${s.id}`} className={`l${s.level}`}>{s.title}</a>)}</nav>}
      <article className="ar-body">
        {a.series?.items?.length > 0 && <SeriesBox s={a.series} />}
        {a.cover_image && <figure className="ar-hero-img"><img src={a.cover_image} srcSet={srcSetOf(a.variants, a.cover_image)} sizes="(max-width: 760px) 100vw, 760px" alt={a.cover_alt || ''} />{a.cover_alt && <figcaption>{a.cover_alt}</figcaption>}</figure>}
        <NarrativeBody text={body} onImage={onImage} variants={a.variants} />
        {a.series?.items?.length > 0 && <SeriesNav s={a.series} />}
        {(a.tags?.length > 0 || a.tickers?.length > 0) && <div className="ar-foot-tags">
          {a.tickers?.map(t => <a key={t} className="ar-ticker" href={`/co-phieu/${t}`}>{t}</a>)}
          {a.tags?.map(t => <a key={t} href={tagHref(t)}>#{t}</a>)}
        </div>}
        <div className="ar-share">
          {!preview && <button type="button" onClick={copy}>{copied ? 'Đã sao chép link' : 'Sao chép link bài'}</button>}
          {!preview && <button type="button" onClick={() => window.print()}>In / lưu PDF</button>}
        </div>
      </article>
    </div>
    {related.length > 0 && <section className="ar-related">
      <h2 className="ar-h2">Bài liên quan</h2>
      <div className="ar-related-grid">{related.slice(0, 3).map(r => <TileCard key={r.slug} a={a.variants?.[r.cover_image] ? { ...r, cover_variants: a.variants[r.cover_image] } : r} cats={cats} />)}</div>
    </section>}
  </>
}

export default function ArticlesRoute({ path, search, TopBar, Footer, openTab }) {
  const cat = useCategories()
  const [kind, arg] = path[1] === 'chuyen-muc' ? ['cat', path[2]] : path[1] === 'the' ? ['tag', path[2] ? decodeURIComponent(path[2]) : ''] : path[1] === 'tim' ? ['search', ''] : path[1] ? ['post', path[1]] : ['home', '']
  useEffect(() => { if (kind !== 'post') document.title = 'Bài viết · InvStock Tracker' }, [kind])
  const q = new URLSearchParams(search).get('q') || ''
  if (kind === 'post') return <Shell TopBar={TopBar} Footer={Footer} cat={cat}><ArticlePage slug={arg.toLowerCase()} cat={cat} openTab={openTab} /></Shell>
  const c = kind === 'cat' ? cat.byslug[arg] : null
  const head = kind === 'home' ? null : <header className="ar-pagehead slim"><div className="ar-pagehead-inner">
    <nav className="ar-crumbs"><a href="/">Trang chủ</a><span>›</span><a href="/bai-viet">Bài viết</a></nav>
    <h1>{kind === 'cat' ? (c?.name || arg) : kind === 'tag' ? `#${arg}` : `Tìm: “${q}”`}</h1>
    {c?.description && <p className="ar-lead">{c.description}</p>}
  </div></header>
  const content = kind === 'home' ? <ArticlesHome cat={cat} />
    : <div className="ar-grid">
      <Listing params={kind === 'cat' ? { cat: arg } : kind === 'tag' ? { tag: arg } : { q }} cats={cat.byslug}
        empty={kind === 'search' ? 'Không có bài nào khớp.' : 'Chưa có bài viết trong mục này.'} />
      <Sidebar cat={cat} active={kind === 'cat' ? arg : ''} />
    </div>
  return <Shell TopBar={TopBar} Footer={Footer} cat={cat} active={kind === 'cat' ? arg : ''} header={head}>{content}</Shell>
}
