// Admin · Nhật ký chung (T2): mọi thao tác đã lưu dấu thời gian, gom một chỗ. Research, chuyên đề, tác vụ, bài đọc
// (như trước ở Tổng quan cổ phiếu) và thêm bài viết, thuật ngữ, các lần lấy giá. Lọc theo loại nội dung, thao tác,
// mã, khoảng thời gian và chữ. Địa chỉ #nhat-ky/HPG mở sẵn bộ lọc theo mã. Chỉ đọc, không cần bảng mới.
import React, { useEffect, useMemo, useState } from 'react'
import { SUPABASE_URL } from './supabaseClient.js'
import { useNarratives, buildEvents, KIND as KIND0, OBJ as OBJ0 } from './adminOverview.jsx'
import { useGet, useGlossary } from './adminToday.jsx'
import { fold } from './adminTodo.jsx'
import { tickerHref } from './adminFresh.js'

const DAY = 86400000
export const KIND = { ...KIND0, run: ['Lấy giá', 'k-run'], fail: ['Lỗi', 'k-withdraw'] }
export const OBJ = { ...OBJ0, art: 'Bài viết', term: 'Thuật ngữ', price: 'Giá' }
const WHERE = { record: 'xuat-ban', note: 'khoi-chuyen-de', op: 'khoi-chuyen-de', narr: 'bai-doc', art: 'bai-viet', term: 'thuat-ngu', price: 'gia' }
const PERIODS = { 1: 'Hôm nay', 7: '7 ngày', 30: '30 ngày', 90: '90 ngày', 0: 'Toàn bộ' }
const RUN = { succeeded: 'thành công', partial: 'thiếu một phần', failed: 'bị lỗi', running: 'đang chạy' }
const TRIGGER = { cron: 'Lấy giá tự động', admin: 'Lấy giá (admin bấm)', manual_csv: 'Nhập giá tay từ CSV' }
const dt = v => v ? new Date(v) : null
const dateVi = d => d.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })
const timeVi = d => d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
const dayKey = d => new Date(d.getTime() + 7 * 3600000).toISOString().slice(0, 10)
const names = (xs, n = 4) => `${xs.slice(0, n).join(', ')}${xs.length > n ? ` và ${xs.length - n} thuật ngữ khác` : ''}`

// Bài viết, thuật ngữ, lần lấy giá → cùng dạng sự kiện với buildEvents.
export function moreEvents({ articles, terms, runs }) {
  const ev = []
  const add = (at, kind, obj, ticker, text, extra = {}) => { const d = dt(at); if (d) ev.push({ at: d, kind, obj, ticker: ticker || '', text, ...extra }) }
  for (const a of articles || []) {
    add(a.uploaded_at, 'upload', 'art', '', `Tạo bài viết “${a.title}”`)
    add(a.first_published_at, 'publish', 'art', '', `Xuất bản bài viết “${a.title}”`)
    if (a.published_at && a.first_published_at && Math.abs(new Date(a.published_at) - new Date(a.first_published_at)) > 60000) add(a.published_at, 'publish', 'art', '', `Đăng lại bài viết “${a.title}”`)
    add(a.unpublished_at, 'withdraw', 'art', '', `Gỡ bài viết “${a.title}”`, { note: a.unpublish_reason })
    const changed = a.updated_at && [a.uploaded_at, a.published_at, a.unpublished_at].every(x => !x || Math.abs(new Date(a.updated_at) - new Date(x)) > 60000)
    if (changed) add(a.updated_at, 'change', 'art', '', `Sửa bài viết “${a.title}” (lần sửa gần nhất)`)
  }
  // Thuật ngữ: gom theo ngày để lần nhập 100 thuật ngữ không thành 100 dòng.
  const byDay = new Map()
  const put = (at, kind, term) => { const d = dt(at); if (!d) return; const k = `${dayKey(d)}|${kind}`; const g = byDay.get(k) || { at: d, kind, terms: [] }; if (d > g.at) g.at = d; g.terms.push(term); byDay.set(k, g) }
  for (const t of terms || []) {
    put(t.created_at, 'upload', t.term)
    if (t.updated_at && (!t.created_at || new Date(t.updated_at) - new Date(t.created_at) > 60000)) put(t.updated_at, 'change', t.term)
  }
  for (const g of byDay.values()) add(g.at, g.kind, 'term', '', `${g.kind === 'upload' ? 'Thêm' : 'Sửa'} ${g.terms.length} thuật ngữ: ${names(g.terms)}`)
  for (const r of runs || []) {
    const m = r.metadata || {}
    const what = m.trigger === 'manual_csv' ? `${r.records_inserted} phiên giá mới (${(m.tickers || []).join(', ')})` : `${(m.tickers || []).length} mã, ${r.records_inserted} dòng giá`
    add(r.started_at, r.status === 'failed' ? 'fail' : 'run', 'price', '', `${TRIGGER[m.trigger] || 'Lấy giá'} ${RUN[r.status] || r.status} · ${what}`,
      { note: m.missing?.length ? `thiếu ${m.missing.join(', ')}` : r.error_summary ? r.error_summary.slice(0, 140) : '' })
  }
  return ev
}

const tickerFromHash = () => decodeURIComponent(window.location.hash.slice(1).split('/')[1] || '').toUpperCase()

export default function LogPanel({ session, lists }) {
  const narr = useNarratives(session)
  const arts = useGet(session, `${SUPABASE_URL}/functions/v1/lib-articles?action=admin_list`, d => d.articles || [])
  const prices = useGet(session, `${SUPABASE_URL}/functions/v1/market-prices?action=status`, d => d.runs || [])
  const gl = useGlossary(session)
  const events = useMemo(() => [...buildEvents(lists.pub, lists.ops, narr.narratives), ...moreEvents({ articles: arts.data, terms: gl.terms, runs: prices.data })].sort((a, b) => b.at - a.at),
    [lists.pub, lists.ops, narr.narratives, arts.data, gl.terms, prices.data])
  const [ticker, setTicker] = useState(tickerFromHash)
  useEffect(() => { const on = () => { if (window.location.hash.startsWith('#nhat-ky')) setTicker(tickerFromHash()) }; window.addEventListener('hashchange', on); return () => window.removeEventListener('hashchange', on) }, [])
  const [obj, setObj] = useState('')
  const [kind, setKind] = useState('')
  const [period, setPeriod] = useState('30')
  const [q, setQ] = useState('')
  const [limit, setLimit] = useState(120)
  const tickers = useMemo(() => [...new Set(events.map(e => e.ticker).filter(Boolean))].sort(), [events])
  const since = Number(period) ? Date.now() - Number(period) * DAY : 0
  const shown = events.filter(e => (!ticker || e.ticker === ticker) && (!obj || e.obj === obj) && (!kind || e.kind === kind) && e.at.getTime() >= since && (!q.trim() || fold(`${e.text} ${e.note || ''} ${e.ticker}`).includes(fold(q.trim()))))
  const days = []
  for (const e of shown.slice(0, limit)) {
    const k = dayKey(e.at)
    if (!days.length || days[days.length - 1].key !== k) days.push({ key: k, at: e.at, items: [] })
    days[days.length - 1].items.push(e)
  }
  const count = Object.fromEntries(Object.keys(OBJ).map(k => [k, events.filter(e => e.obj === k && e.at.getTime() >= since).length]))
  const loading = lists.loading || narr.loading || arts.loading || prices.loading || gl.loading
  const pickTicker = t => { setTicker(t); try { window.history.replaceState(null, '', `#nhat-ky${t ? `/${t}` : ''}`) } catch { /* bỏ qua */ } }

  return <section className="panel ov-panel log-panel">
    <div className="ov-filters">
      <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Tìm trong nhật ký" aria-label="Tìm trong nhật ký" />
      <select value={ticker} onChange={e => pickTicker(e.target.value)} aria-label="Mã"><option value="">Mọi mã</option>{tickers.map(t => <option key={t} value={t}>{t}</option>)}</select>
      <select value={kind} onChange={e => setKind(e.target.value)} aria-label="Thao tác"><option value="">Mọi thao tác</option>{Object.entries(KIND).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
      <select value={period} onChange={e => setPeriod(e.target.value)} aria-label="Khoảng thời gian">{Object.entries(PERIODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      {(ticker || kind || obj || q) && <button type="button" className="button subtle" onClick={() => { pickTicker(''); setKind(''); setObj(''); setQ('') }}>Bỏ lọc</button>}
    </div>
    <div className="seg log-seg" role="group" aria-label="Loại nội dung">
      <button type="button" className={!obj ? 'on' : ''} onClick={() => setObj('')}>Tất cả</button>
      {Object.entries(OBJ).map(([k, l]) => <button key={k} type="button" className={obj === k ? 'on' : ''} onClick={() => setObj(k)}>{l}{count[k] ? ` · ${count[k]}` : ''}</button>)}
    </div>
    <p className="muted">{loading ? 'Đang gom nhật ký…' : `${shown.length} sự kiện${ticker ? ` của ${ticker}` : ''} · ${PERIODS[period].toLowerCase()}`}. Chỉ có một tài khoản admin nên chưa ghi người làm.</p>
    {days.map(d => <div className="ov-day" key={d.key}>
      <h3>{dateVi(d.at)}</h3>
      <ol>{d.items.map((e, i) => <li key={i}>
        <time>{timeVi(e.at)}</time>
        <span className={`ov-kind ${KIND[e.kind][1]}`}>{KIND[e.kind][0]}</span>
        {e.ticker ? <a className="ov-ticker" href={tickerHref(e.ticker)} title="Mở hồ sơ mã">{e.ticker}</a> : <span className="ov-ticker static">—</span>}
        <span className="ov-text">{e.text}{(e.note || e.hash || e.file) && <small>{[e.file, e.note && `Lý do/ghi chú: ${e.note}`, e.hash && `…${e.hash.slice(-8)}`].filter(Boolean).join(' · ')}</small>}</span>
        <a className="ov-obj" href={`#${WHERE[e.obj]}`}>{OBJ[e.obj]} →</a>
      </li>)}</ol>
    </div>)}
    {!loading && !shown.length && <p className="muted">Không có sự kiện nào khớp bộ lọc.</p>}
    {shown.length > limit && <button type="button" className="button secondary" onClick={() => setLimit(l => l + 200)}>Xem thêm ({shown.length - limit} sự kiện)</button>}
  </section>
}
