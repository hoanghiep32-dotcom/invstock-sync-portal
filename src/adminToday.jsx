// Admin · Hôm nay: một trang gom việc của mọi khu vực (research, chuyên đề, bài đọc, bài viết, giá, thuật ngữ).
// Chỉ đọc các danh sách admin đã có; mỗi dòng có nút đi thẳng tới chỗ xử lý.
import React, { useEffect, useState } from 'react'
import { SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'
import { buildTodo } from './adminTodo.jsx'
import { useNarratives } from './adminOverview.jsx'
import { StatCards } from './adminUi.jsx'
import { useReads, ReadsPanel } from './adminReads.jsx'
import { useAal } from './adminMfa.jsx'
import { currentByTicker, freshFlags, narrativeStale, useLatestPrices } from './adminFresh.js'

const DAY = 86400000
const vnDate = (d = new Date()) => d.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: '2-digit', month: '2-digit' })
const vnShort = v => new Date(v).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })
const isoDay = v => v ? String(v).slice(0, 10).split('-').reverse().join('/') : '—'

export function useGet(session, url, pick) {
  const [s, set] = useState({ loading: true, error: '', data: null })
  useEffect(() => {
    let on = true
    fetch(url, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}` } })
      .then(r => r.json().then(d => ({ ok: r.ok, d })).catch(() => ({ ok: false, d: { error: `HTTP ${r.status}` } })))
      .then(({ ok, d }) => { if (on) set(ok && d.success ? { loading: false, error: '', data: pick(d) } : { loading: false, error: d.error || 'Không tải được', data: null }) })
      .catch(e => { if (on) set({ loading: false, error: e.message, data: null }) })
    return () => { on = false }
  }, [session, url]) // eslint-disable-line react-hooks/exhaustive-deps
  return s
}

export function useGlossary(session) {
  const [s, set] = useState({ loading: true, terms: [] })
  useEffect(() => {
    let on = true
    fetch(`${SUPABASE_URL}/functions/v1/lib-glossary`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ action: 'list' }) })
      .then(r => r.json()).then(d => { if (on) set({ loading: false, terms: d.terms || [] }) }).catch(() => on && set({ loading: false, terms: [] }))
    return () => { on = false }
  }, [session])
  return s
}

// Giờ Việt Nam hiện tại: dùng để biết lịch giá 18:00 đã chạy hôm nay chưa.
const vnNow = () => { const d = new Date(Date.now() + 7 * 3600000); return { dow: d.getUTCDay(), hm: d.getUTCHours() * 60 + d.getUTCMinutes(), day: d.toISOString().slice(0, 10) } }

export function buildToday({ pub, ops, narratives, articles, prices, terms, mfaOff, latest = {} }) {
  const rows = []
  const add = (tone, text, act, go, extra = {}) => rows.push({ tone, text, act, go, ...extra })

  // Research và chuyên đề: dùng lại các nhóm việc của hộp "Việc cần làm" cũ.
  for (const g of buildTodo(pub, ops)) for (const i of g.items) add('todo', `${g.title}: ${i.text}`, 'Mở', g.where.slice(1), { ticker: i.ticker })

  // Bài đọc
  const narr = narratives || []
  for (const n of narr.filter(n => n.status === 'draft')) add('todo', `Bài đọc nháp chờ duyệt: ${n.ticker} v${n.version} · ${n.title}`, 'Duyệt', 'bai-doc')
  const current = new Map()
  for (const p of pub?.record_publications || []) if (p.role === 'current') { const r = (pub.records || []).find(x => x.record_id === p.record_id); if (r?.ticker) current.set(r.ticker, r) }
  const withNarr = new Set(narr.filter(n => n.status === 'published').map(n => n.ticker))
  const noNarr = [...current.keys()].filter(t => !withNarr.has(t)).sort()
  if (noNarr.length) add('look', `${noNarr.join(', ')} chưa có bài đọc đang xuất bản`, 'Tải bài đọc', 'bai-doc')
  // Bài đọc viết cho bản research cũ (đã có R mới hơn làm hiện hành).
  for (const n of narr) { const s = narrativeStale(n, pub, ops); if (s) add('todo', `${s.text}: cần xem lại`, 'Mở bài đọc', 'bai-doc', { ticker: n.ticker }) }

  // Độ mới của research (quá hạn ngày đã có trong nhóm việc ở trên): giá vượt giá mua tối đa, giá đi xa, sự kiện quyền.
  for (const [t, rec] of currentByTicker(pub)) {
    const flags = freshFlags(rec, latest[t]).filter(f => f.key !== 'age')
    if (flags.length) add('look', `${t} R${rec.revision} nên đánh giá lại: ${flags.map(f => f.text.replace(/^./, c => c.toLowerCase())).join('; ')}`, 'Hồ sơ mã', `ma/${t}`, { ticker: t })
  }

  // Bài viết
  const arts = articles || []
  const soon = arts.filter(a => a.scheduled_at && a.status !== 'published' && new Date(a.scheduled_at) - Date.now() < 7 * DAY && new Date(a.scheduled_at) > Date.now() - DAY)
  for (const a of soon) add('plan', `Bài viết hẹn đăng ${vnShort(a.scheduled_at)}: ${a.title}`, 'Xem', 'bai-viet')
  const drafts = arts.filter(a => a.status !== 'published' && !soon.includes(a))
  if (drafts.length) add('look', `${drafts.length} bài viết chưa đăng${drafts.length <= 3 ? `: ${drafts.map(a => a.title).join('; ')}` : ''}`, 'Xem', 'bai-viet')

  // Giá
  // Lần nhập giá tay (CSV) không phải lần lấy giá tự động: bỏ ra khi xét lịch và kết quả đối chiếu.
  const runs = (prices?.runs || []).filter(r => r.provider_key !== 'manual_csv')
  const last = runs[0]
  if (last && (last.status === 'failed' || last.status === 'partial')) add('todo', `Lần lấy giá ${vnShort(last.started_at)} ${last.status === 'failed' ? 'bị lỗi' : 'thiếu một phần'}${last.metadata?.missing?.length ? ` (thiếu ${last.metadata.missing.join(', ')})` : ''}`, 'Xem', 'gia')
  const cross = (prices?.checks || []).filter(c => c.check_type === 'cross_source_close')
  const off = cross.filter(c => !c.passed)
  if (off.length) add('todo', `Giá chưa khớp Vietcap: ${off.map(c => c.ticker).join(', ')} (người đọc chưa thấy giá các mã này)`, 'Xem', 'gia')
  const priced = runs.find(r => r.metadata?.tickers?.length)?.metadata.tickers || []
  const noResearch = priced.filter(t => !current.has(t))
  if (noResearch.length) add('look', `${noResearch.join(', ')} có giá hằng ngày nhưng chưa có bản research`, 'Nhập dữ liệu', 'nhap')
  const now = vnNow()
  if (now.dow >= 1 && now.dow <= 5) {
    const ranToday = runs.some(r => r.metadata?.trigger === 'cron' && new Date(new Date(r.started_at).getTime() + 7 * 3600000).toISOString().slice(0, 10) === now.day && new Date(new Date(r.started_at).getTime() + 7 * 3600000).getUTCHours() >= 18)
    if (now.hm < 18 * 60) add('plan', 'Giá đóng cửa tự cập nhật lúc 18:00 hôm nay', 'Xem lần chạy', 'gia')
    else if (now.hm > 18 * 60 + 30 && !ranToday && runs.length) add('todo', 'Đã quá 18:30 mà lịch lấy giá hôm nay chưa chạy', 'Chạy ngay', 'gia')
  }

  if (mfaOff) add('look', 'Tài khoản admin chưa bật xác thực 2 lớp', 'Bật', 'bao-mat')

  // Thuật ngữ
  const t = terms || []
  const noBody = t.filter(x => !String(x.body || '').trim()).length
  if (noBody) add('data', `${noBody}/${t.length} thuật ngữ chưa có phần giải thích đầy đủ`, 'Lọc', 'thuat-ngu/thieu-giai-thich')
  const hidden = t.filter(x => !x.is_published).length
  if (hidden) add('data', `${hidden} thuật ngữ đang ẩn`, 'Xem', 'thuat-ngu')

  return rows
}

const TONE = { todo: ['Cần làm', 'warn'], look: ['Nên xem', 'info'], plan: ['Lịch', ''], data: ['Dữ liệu', ''] }
const ORDER = ['todo', 'look', 'plan', 'data']

export default function TodayPanel({ session, lists, setFilter }) {
  const narr = useNarratives(session)
  const arts = useGet(session, `${SUPABASE_URL}/functions/v1/lib-articles?action=admin_list`, d => d.articles || [])
  const prices = useGet(session, `${SUPABASE_URL}/functions/v1/market-prices?action=status`, d => d)
  const gl = useGlossary(session)
  const aal = useAal(session)
  const latest = useLatestPrices()
  const reads = useReads(session)
  const loading = lists.loading || narr.loading || arts.loading || prices.loading || gl.loading
  const rows = buildToday({ pub: lists.pub, ops: lists.ops, narratives: narr.narratives, articles: arts.data, prices: prices.data, terms: gl.terms, mfaOff: aal?.next === 'aal1', latest: latest.prices })
    .sort((a, b) => ORDER.indexOf(a.tone) - ORDER.indexOf(b.tone))
  const todo = rows.filter(r => r.tone === 'todo').length

  const p = prices.data
  const cross = (p?.checks || []).filter(c => c.check_type === 'cross_source_close')
  const idx = (p?.checks || []).filter(c => c.check_type === 'index_cross_source_close')
  const day = cross[0]?.trade_date || idx[0]?.trade_date
  const okN = cross.filter(c => c.passed).length
  const idxOk = idx.filter(c => c.passed).length
  const artList = arts.data || []
  const unpub = artList.filter(a => a.status !== 'published').length

  return <section className="today">
    <p className="muted today-date">{vnDate()} · {loading ? 'đang tải…' : todo ? `${todo} việc cần làm` : 'không có việc gấp'}</p>
    <StatCards cards={[
      { label: day ? `Giá phiên ${isoDay(day)}` : 'Giá đóng cửa', value: p ? (cross.length ? `${okN}/${cross.length}` : '—') : '…', hint: p ? (cross.length ? 'mã khớp hai nguồn' : 'chưa có lần chạy') : prices.error || '', tone: !p ? '' : cross.length && okN === cross.length ? 'ok' : cross.length ? 'warn' : '', href: '#gia' },
      { label: 'Chỉ số VN-Index, VN30', value: p ? (idx.length ? `${idxOk}/${idx.length}` : '—') : '…', hint: 'khớp Vietcap, hiện trên trang chủ', tone: !p || !idx.length ? '' : idxOk === idx.length ? 'ok' : 'warn', href: '#gia' },
      { label: 'Research và chuyên đề', value: lists.pub ? buildTodo(lists.pub, lists.ops).reduce((n, g) => n + g.items.length, 0) : '…', hint: 'việc đang chờ', tone: lists.pub && buildTodo(lists.pub, lists.ops).some(g => g.items.length) ? 'warn' : 'ok', href: '#khoi-chuyen-de' },
      { label: 'Bài viết', value: arts.data ? artList.filter(a => a.status === 'published').length : '…', hint: arts.data ? `đang đăng${unpub ? ` · ${unpub} chưa đăng` : ''}` : arts.error || '', href: '#bai-viet' }
    ]} />
    {lists.error && <div className="error">{lists.error}</div>}
    <div className="panel today-list">
      {loading && !rows.length ? <p className="muted">Đang gom việc…</p> : !rows.length ? <p className="muted">Mọi thứ đều ổn. Không có việc nào đang chờ.</p> :
        <ul>{rows.map((r, i) => <li key={i} className={`t-${r.tone}`}>
          <span className={`pill ${TONE[r.tone][1]}`}>{TONE[r.tone][0]}</span>
          <span className="today-text">{r.text}</span>
          <button type="button" className="link-btn" onClick={() => { setFilter(r.ticker || ''); window.location.hash = r.go }}>{r.act} →</button>
        </li>)}</ul>}
    </div>
    <ReadsPanel reads={reads} articles={arts.data} />
  </section>
}
