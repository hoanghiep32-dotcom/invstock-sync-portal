// Admin · Tổng quan cổ phiếu: một chỗ để xem từng mã hoặc toàn bộ thư viện, lọc, và xem lịch sử tải lên/duyệt/xuất bản.
// Chỉ đọc: gom dữ liệu từ lib-publish, lib-research-ops và lib-narratives (các danh sách admin đã có), không sửa gì.
import React, { useEffect, useMemo, useState } from 'react'
import { SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'
import { buildTodo, fold } from './adminTodo.jsx'
import { RowMenu } from './adminUi.jsx'
import { FRESH, freshFlags, useLatestPrices, tickerHref } from './adminFresh.js'

const DAY = 86400000
const VIS = { public: 'công khai', members: 'thành viên' }
export const KIND = {
  upload: ['Tải lên', 'k-upload'],
  review: ['Duyệt', 'k-review'],
  publish: ['Xuất bản', 'k-publish'],
  change: ['Thay bản', 'k-change'],
  withdraw: ['Thu hồi', 'k-withdraw']
}
export const OBJ = { record: 'Bản research', note: 'Chuyên đề', op: 'Tác vụ', narr: 'Bài đọc' }
const dt = v => v ? new Date(v) : null
const dateVi = d => d.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })
const timeVi = d => d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
const shortDate = v => v ? new Date(v).toLocaleDateString('vi-VN') : '—'
const h8 = s => s ? s.slice(-8) : ''

export function useNarratives(session) {
  const [s, set] = useState({ loading: true, error: '', narratives: [] })
  useEffect(() => {
    let on = true
    fetch(`${SUPABASE_URL}/functions/v1/lib-narratives?action=admin_list`, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}` } })
      .then(r => r.json().then(d => ({ ok: r.ok, d })))
      .then(({ ok, d }) => { if (on) set(ok && d.success ? { loading: false, error: '', narratives: d.narratives || [] } : { loading: false, error: d.error || 'Không tải được bài đọc', narratives: [] }) })
      .catch(e => { if (on) set({ loading: false, error: e.message, narratives: [] }) })
    return () => { on = false }
  }, [session])
  return s
}

// Mọi sự kiện suy ra từ các mốc thời gian đã lưu (nhập, duyệt, xuất bản, thay thế, thu hồi).
export function buildEvents(pub, ops, narratives) {
  const records = pub?.records || []
  const byId = Object.fromEntries(records.map(r => [r.record_id, r]))
  const lab = r => r ? (r.ticker ? `${r.ticker} R${r.revision}` : `Screening ${r.universe || ''} R${r.revision}`) : '—'
  const ev = []
  const add = (at, kind, obj, ticker, text, extra = {}) => { const d = dt(at); if (d) ev.push({ at: d, kind, obj, ticker: ticker || '', text, ...extra }) }
  for (const r of records) add(r.created_at, 'upload', 'record', r.ticker, `Nhập ${r.record_type === 'screening' ? 'bản screening' : 'bản research'} ${lab(r)}`, { hash: r.sha256 })
  for (const p of pub?.record_publications || []) {
    const r = byId[p.record_id]
    add(p.first_published_at, 'publish', 'record', r?.ticker, `Xuất bản ${lab(r)} (${VIS[p.visibility] || p.visibility})`)
    add(p.superseded_at, 'change', 'record', r?.ticker, `${lab(r)} chuyển thành bản lịch sử`)
    add(p.withdrawn_at, 'withdraw', 'record', r?.ticker, `Thu hồi ${lab(r)}`, { note: p.withdraw_reason })
  }
  const noteTicker = n => byId[n.base_record_id]?.ticker
  const notes = Object.fromEntries((ops?.notes || []).map(n => [n.note_version_id, n]))
  for (const n of ops?.notes || []) {
    add(n.created_at, 'upload', 'note', noteTicker(n), `Nhập chuyên đề "${n.title}" v${n.note_version}`, { hash: n.sha256 })
    if (n.reviewed_at) add(n.reviewed_at, 'review', 'note', noteTicker(n), `${n.status === 'rejected' ? 'Từ chối' : 'Duyệt'} chuyên đề "${n.title}"`, { note: n.review_note })
  }
  for (const p of ops?.note_publications || []) {
    const n = notes[p.note_version_id]
    if (!n) continue
    add(p.published_at, 'publish', 'note', noteTicker(n), `Xuất bản chuyên đề "${n.title}" (${VIS[p.visibility] || p.visibility})`)
    add(p.withdrawn_at, 'withdraw', 'note', noteTicker(n), `Thu hồi chuyên đề "${n.title}"`, { note: p.withdraw_reason })
  }
  for (const o of ops?.operations || []) add(o.created_at, 'upload', 'op', byId[o.base_record_id]?.ticker, `Nhập tác vụ ${o.operation_type} · ${o.outcome}`, { hash: o.sha256 })
  for (const g of ops?.integrations || []) add(g.created_at, 'review', 'op', byId[g.record_id]?.ticker || byId[g.base_record_id]?.ticker, `Tích hợp tác vụ thành ${lab(byId[g.record_id])}`)
  for (const n of narratives || []) {
    add(n.uploaded_at, 'upload', 'narr', n.ticker, `Tải bài đọc v${n.version}: ${n.title}`, { hash: n.body_sha256, file: n.source_filename })
    add(n.published_at, 'publish', 'narr', n.ticker, `Xuất bản bài đọc v${n.version} (${VIS[n.visibility] || n.visibility})`)
    add(n.withdrawn_at, 'withdraw', 'narr', n.ticker, `Thu hồi bài đọc v${n.version}`, { note: n.withdraw_reason })
  }
  return ev.sort((a, b) => b.at - a.at)
}

function buildStocks(pub, ops, narratives, events, prices = {}) {
  const m = new Map()
  const get = t => { if (!m.has(t)) m.set(t, { ticker: t, exchange: '', records: [], current: null, notes: 0, notesPub: 0, narrPub: 0, narrDraft: 0, pending: 0, last: null, count: 0 }); return m.get(t) }
  const records = pub?.records || []
  const byId = Object.fromEntries(records.map(r => [r.record_id, r]))
  const roles = new Map((pub?.record_publications || []).map(p => [p.record_id, p]))
  for (const r of records) if (r.ticker) { const s = get(r.ticker); s.exchange = r.exchange || s.exchange; s.records.push(r) }
  for (const p of pub?.record_publications || []) if (p.role === 'current') { const r = byId[p.record_id]; if (r?.ticker) get(r.ticker).current = { ...r, visibility: p.visibility } }
  const notePub = new Map((ops?.note_publications || []).map(p => [p.note_version_id, p]))
  for (const n of ops?.notes || []) { const t = byId[n.base_record_id]?.ticker; if (!t) continue; const s = get(t); s.notes++; if (notePub.get(n.note_version_id)?.role === 'published') s.notesPub++ }
  for (const n of narratives || []) { if (!n.ticker) continue; const s = get(n.ticker); if (n.status === 'published') s.narrPub++; if (n.status === 'draft') s.narrDraft++ }
  for (const g of buildTodo(pub, ops)) for (const i of g.items) if (i.ticker && m.has(i.ticker)) get(i.ticker).pending++
  for (const e of events) if (e.ticker && m.has(e.ticker)) { const s = get(e.ticker); s.count++; if (!s.last || e.at > s.last) s.last = e.at }
  for (const s of m.values()) {
    s.revisions = s.records.filter(r => r.record_type !== 'screening').length
    s.withdrawn = s.records.filter(r => roles.get(r.record_id)?.role === 'withdrawn').length
    s.flags = freshFlags(s.current, prices[s.ticker])
  }
  return [...m.values()]
}

const STATUS_FILTERS = {
  all: ['Tất cả mã', () => true],
  pending: ['Có việc chờ', s => s.pending > 0],
  nonarr: ['Chưa có bài đọc xuất bản', s => s.narrPub === 0],
  unpublished: ['Chưa có bản hiện hành', s => !s.current],
  members: ['Hiện hành chỉ cho thành viên', s => s.current?.visibility === 'members'],
  fresh: ['Nên đánh giá lại', s => s.flags.length > 0],
  stale: [`Đánh giá quá ${FRESH.maxAgeDays} ngày`, s => s.flags.some(f => f.key === 'age')]
}
const SORTS = {
  recent: ['Hoạt động gần nhất', (a, b) => (b.last || 0) - (a.last || 0)],
  ticker: ['Mã A → Z', (a, b) => a.ticker.localeCompare(b.ticker)],
  pending: ['Nhiều việc chờ nhất', (a, b) => b.pending - a.pending || a.ticker.localeCompare(b.ticker)],
  revisions: ['Nhiều bản nhất', (a, b) => b.revisions - a.revisions || a.ticker.localeCompare(b.ticker)]
}
const PERIODS = { 7: '7 ngày', 30: '30 ngày', 90: '90 ngày', 365: '12 tháng', 0: 'Toàn bộ' }

export default function AdminOverview({ session, lists, onOpen }) {
  const narr = useNarratives(session)
  const events = useMemo(() => buildEvents(lists.pub, lists.ops, narr.narratives), [lists.pub, lists.ops, narr.narratives])
  const latest = useLatestPrices()
  const stocks = useMemo(() => buildStocks(lists.pub, lists.ops, narr.narratives, events, latest.prices), [lists.pub, lists.ops, narr.narratives, events, latest.prices])

  const [q, setQ] = useState('')
  const [status, setStatus] = useState('all')
  const [sort, setSort] = useState('recent')
  const [ticker, setTicker] = useState('')
  const [kind, setKind] = useState('')
  const [obj, setObj] = useState('')
  const [period, setPeriod] = useState('30')
  const [limit, setLimit] = useState(80)

  const shown = stocks.filter(s => (!q.trim() || fold(s.ticker).includes(fold(q.trim()))) && STATUS_FILTERS[status][1](s)).sort(SORTS[sort][1])
  const since = Number(period) ? Date.now() - Number(period) * DAY : 0
  const evShown = events.filter(e => (!ticker || e.ticker === ticker) && (!kind || e.kind === kind) && (!obj || e.obj === obj) && e.at.getTime() >= since)
  const days = []
  for (const e of evShown.slice(0, limit)) {
    const k = e.at.toDateString()
    if (!days.length || days[days.length - 1].key !== k) days.push({ key: k, at: e.at, items: [] })
    days[days.length - 1].items.push(e)
  }
  const pick = t => { setTicker(t === ticker ? '' : t); setLimit(80); document.getElementById('ov-history')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }

  const totals = {
    stocks: stocks.length,
    current: stocks.filter(s => s.current).length,
    revisions: stocks.reduce((n, s) => n + s.revisions, 0),
    notes: stocks.reduce((n, s) => n + s.notesPub, 0),
    narr: stocks.reduce((n, s) => n + s.narrPub, 0),
    pending: stocks.reduce((n, s) => n + s.pending, 0),
    fresh: stocks.filter(s => s.flags.length).length
  }
  const loading = lists.loading || narr.loading

  return <>
    <section className="panel ov-panel">
      <div className="section-head"><h2 className="dup-title">Tổng quan cổ phiếu</h2><span className="muted">{loading ? 'Đang tải…' : `${stocks.length} mã trong thư viện`}</span></div>
      {lists.error && <div className="error">{lists.error}</div>}
      {narr.error && <div className="error">Bài đọc: {narr.error}</div>}
      <div className="ov-kpis">
        <div><span>Mã</span><b>{totals.stocks}</b></div>
        <div><span>Có bản hiện hành</span><b>{totals.current}</b></div>
        <div><span>Bản research</span><b>{totals.revisions}</b></div>
        <div><span>Chuyên đề đang xuất bản</span><b>{totals.notes}</b></div>
        <div><span>Bài đọc đang xuất bản</span><b>{totals.narr}</b></div>
        <div className={totals.fresh ? 'warn' : ''}><span>Nên đánh giá lại</span><b>{totals.fresh}</b></div>
        <div className={totals.pending ? 'warn' : ''}><span>Việc đang chờ</span><b>{totals.pending}</b></div>
      </div>
      <div className="ov-filters">
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Tìm mã, ví dụ HPG" aria-label="Tìm mã" />
        <select value={status} onChange={e => setStatus(e.target.value)} aria-label="Lọc trạng thái">{Object.entries(STATUS_FILTERS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
        <select value={sort} onChange={e => setSort(e.target.value)} aria-label="Sắp xếp">{Object.entries(SORTS).map(([k, [l]]) => <option key={k} value={k}>Sắp xếp: {l}</option>)}</select>
        <span className="muted">{shown.length}/{stocks.length} mã</span>
      </div>
      <div className="ov-table-wrap"><table className="ov-table">
        <thead><tr><th>Mã</th><th>Bản hiện hành</th><th>Độ mới</th><th>Số bản</th><th>Chuyên đề</th><th>Bài đọc</th><th>Việc chờ</th><th>Hoạt động gần nhất</th><th /></tr></thead>
        <tbody>{shown.map(s => <tr key={s.ticker} className={ticker === s.ticker ? 'active' : ''}>
          <th scope="row"><a className="ov-ticker" href={tickerHref(s.ticker)} title="Mở hồ sơ mã">{s.ticker}</a><small>{s.exchange}</small></th>
          <td>{s.current ? <>R{s.current.revision} · {VIS[s.current.visibility]}<small>đánh giá {shortDate(s.current.as_of)}</small></> : <span className="muted-inline">Chưa xuất bản</span>}</td>
          <td className="ov-fresh">{!s.current ? <span className="muted-inline">—</span> : s.flags.length ? s.flags.map(f => <span key={f.key} className="ov-pill warn" title={f.text}>{f.short}</span>) : <span className="muted-inline">Còn mới</span>}</td>
          <td>{s.revisions}{s.withdrawn > 0 && <small>{s.withdrawn} đã thu hồi</small>}</td>
          <td>{s.notes ? `${s.notesPub}/${s.notes}` : '—'}{s.notes > 0 && <small>đang xuất bản / tổng</small>}</td>
          <td>{s.narrPub ? `${s.narrPub} đang xuất bản` : <span className="muted-inline">Chưa có</span>}{s.narrDraft > 0 && <small>{s.narrDraft} bản nháp</small>}</td>
          <td>{s.pending ? <span className="ov-pill warn">{s.pending}</span> : <span className="muted-inline">0</span>}</td>
          <td>{s.last ? shortDate(s.last) : '—'}<small>{s.count} sự kiện</small></td>
          <td className="ov-actions"><RowMenu label={`Thao tác cho ${s.ticker}`} items={[
            { label: 'Mở hồ sơ mã', href: tickerHref(s.ticker) },
            { label: 'Mở ở Xuất bản', onClick: () => onOpen(s.ticker) },
            { label: 'Xem lịch sử của mã', onClick: () => pick(s.ticker) },
            { label: 'Xem trang công khai ↗', href: `/co-phieu/${s.ticker}${s.exchange && s.exchange !== 'HOSE' ? `?san=${s.exchange}` : ''}`, external: true }]} /></td>
        </tr>)}
        {!loading && !shown.length && <tr><td colSpan={9} className="muted-inline">Không có mã nào khớp bộ lọc.</td></tr>}</tbody>
      </table></div>
    </section>

    <section className="panel ov-panel" id="ov-history">
      <div className="section-head"><h2>Lịch sử tải lên và xuất bản</h2><span className="muted">{evShown.length} sự kiện{ticker ? ` của ${ticker}` : ''}</span></div>
      <div className="ov-filters">
        <select value={ticker} onChange={e => { setTicker(e.target.value); setLimit(80) }} aria-label="Mã">
          <option value="">Tất cả mã</option>{[...stocks].sort((a, b) => a.ticker.localeCompare(b.ticker)).map(s => <option key={s.ticker} value={s.ticker}>{s.ticker}</option>)}
        </select>
        <select value={obj} onChange={e => setObj(e.target.value)} aria-label="Loại nội dung"><option value="">Mọi loại nội dung</option>{Object.entries(OBJ).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select value={kind} onChange={e => setKind(e.target.value)} aria-label="Loại thao tác"><option value="">Mọi thao tác</option>{Object.entries(KIND).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
        <select value={period} onChange={e => setPeriod(e.target.value)} aria-label="Khoảng thời gian">{Object.entries(PERIODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        {(ticker || kind || obj) && <button type="button" className="button subtle" onClick={() => { setTicker(''); setKind(''); setObj('') }}>Bỏ lọc</button>}
      </div>
      {days.map(d => <div className="ov-day" key={d.key}>
        <h3>{dateVi(d.at)}</h3>
        <ol>{d.items.map((e, i) => <li key={i}>
          <time>{timeVi(e.at)}</time>
          <span className={`ov-kind ${KIND[e.kind][1]}`}>{KIND[e.kind][0]}</span>
          {e.ticker ? <button type="button" className="ov-ticker" onClick={() => pick(e.ticker)}>{e.ticker}</button> : <span className="ov-ticker static">—</span>}
          <span className="ov-text">{e.text}
            {(e.note || e.hash || e.file) && <small>{[e.file, e.note && `Lý do/ghi chú: ${e.note}`, e.hash && `…${h8(e.hash)}`].filter(Boolean).join(' · ')}</small>}
          </span>
          <span className="ov-obj">{OBJ[e.obj]}</span>
        </li>)}</ol>
      </div>)}
      {!loading && !evShown.length && <p className="muted">Không có sự kiện nào trong khoảng này.</p>}
      {evShown.length > limit && <button type="button" className="button secondary" onClick={() => setLimit(l => l + 120)}>Xem thêm ({evShown.length - limit} sự kiện)</button>}
    </section>
  </>
}
