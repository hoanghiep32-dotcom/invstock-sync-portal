// Admin · Hôm nay: một trang gom việc của mọi khu vực (research, chuyên đề, bài đọc, bài viết, giá, thuật ngữ).
// Chỉ đọc các danh sách admin đã có; mỗi dòng có nút đi thẳng tới chỗ xử lý.
import React, { useEffect, useState } from 'react'
import { SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'
import { buildTodo } from './adminTodo.jsx'
import { useNarratives } from './adminOverview.jsx'
import { StatCards, RowMenu } from './adminUi.jsx'
import { toast } from './adminToast.jsx'
import { useReads, ReadsPanel } from './adminReads.jsx'
import { useAal } from './adminMfa.jsx'
import { currentByTicker, freshFlags, narrativeStale, noteStale, useLatestPrices, FRESH, dmy } from './adminFresh.js'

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
  // key: lời nhắc nào (cố định); sig: dữ liệu đang nhắc. Ẩn một lời nhắc là nhớ cặp key + sig; sig đổi thì nhắc lại.
  const add = (tone, text, act, go, extra = {}) => rows.push({ tone, text, act, go, key: extra.key || text, sig: '', ...extra })

  // Research và chuyên đề: dùng lại các nhóm việc của hộp "Việc cần làm" cũ.
  for (const g of buildTodo(pub, ops)) for (const i of g.items) add('todo', `${g.title}: ${i.text}`, 'Mở', g.where.slice(1), { ticker: i.ticker, key: `todo:${g.title}:${i.text}` })

  // Bài đọc
  const narr = narratives || []
  for (const n of narr.filter(n => n.status === 'draft')) {
    if (n.scheduled_at) add('plan', `Bài đọc hẹn đăng ${vnShort(n.scheduled_at)}: ${n.ticker} v${n.version} · ${n.title}`, 'Xem', 'bai-doc', { key: `narr-sched:${n.narrative_id}`, sig: n.scheduled_at })
    else if (n.schedule_error) add('todo', `Bài đọc hẹn giờ không đăng được: ${n.ticker} v${n.version} · ${n.schedule_error}`, 'Duyệt lại', 'bai-doc', { key: `narr-schedfail:${n.narrative_id}`, sig: n.schedule_failed_at })
    else add('todo', `Bài đọc nháp chờ duyệt: ${n.ticker} v${n.version} · ${n.title}`, 'Duyệt', 'bai-doc', { key: `narr-draft:${n.narrative_id}` })
  }
  const current = new Map()
  for (const p of pub?.record_publications || []) if (p.role === 'current') { const r = (pub.records || []).find(x => x.record_id === p.record_id); if (r?.ticker) current.set(r.ticker, r) }
  const withNarr = new Set(narr.filter(n => n.status === 'published').map(n => n.ticker))
  const noNarr = [...current.keys()].filter(t => !withNarr.has(t)).sort()
  if (noNarr.length) add('look', `${noNarr.join(', ')} chưa có bài đọc đang xuất bản`, 'Tải bài đọc', 'bai-doc', { key: 'no-narr', sig: noNarr.join(',') })
  // Bài đọc viết cho bản research cũ (đã có R mới hơn làm hiện hành).
  for (const n of narr) { const s = narrativeStale(n, pub, ops); if (s) add('todo', `${s.text}: cần xem lại`, 'Mở bài đọc', 'bai-doc', { ticker: n.ticker, key: `narr-stale:${n.narrative_id}`, sig: s.text }) }

  // Chuyên đề viết trên bản cũ: không tự ẩn, chỉ nhắc xem lại hoặc thu hồi.
  for (const note of ops?.notes || []) {
    const st = noteStale(note, pub, (ops?.note_publications || []).find(p => p.note_version_id === note.note_version_id))
    if (st) add('look', `${st.text}: xem lại nội dung hoặc thu hồi`, 'Mở chuyên đề', 'khoi-chuyen-de', { ticker: st.ticker, key: `note-stale:${note.note_version_id}`, sig: `R${st.to}` })
  }

  // Độ mới của research (quá hạn ngày đã có trong nhóm việc ở trên): giá vượt giá mua tối đa, giá đi xa, sự kiện quyền.
  for (const [t, rec] of currentByTicker(pub)) {
    const flags = freshFlags(rec, latest[t]).filter(f => f.key !== 'age')
    // Đã xem rồi thì chỉ nhắc lại khi có bản research mới, xuất hiện dấu hiệu khác, hoặc giá đổi từ 10% so với lúc ẩn.
    if (flags.length) add('look', `${t} R${rec.revision} nên đánh giá lại: ${flags.map(f => f.text.replace(/^./, c => c.toLowerCase())).join('; ')}`, 'Hồ sơ mã', `ma/${t}`,
      { ticker: t, key: `fresh:${t}`, sig: `R${rec.revision}|${flags.map(f => f.key).sort().join(',')}`, num: latest[t]?.close || 0,
        why: `Quy tắc: so giá đóng cửa mới nhất (VNDirect, đã khớp Vietcap) với bản research hiện hành R${rec.revision} (đánh giá ${dmy(rec.as_of)}). Nhắc khi giá cao hơn giá mua tối đa, khi giá đi quá ±${FRESH.moveLimit * 100}% so với giá lúc đánh giá, hoặc khi có sự kiện quyền sau ngày đánh giá.` })
  }

  // Bài viết
  const arts = articles || []
  const soon = arts.filter(a => a.scheduled_at && a.status !== 'published' && new Date(a.scheduled_at) - Date.now() < 7 * DAY && new Date(a.scheduled_at) > Date.now() - DAY)
  for (const a of soon) add('plan', `Bài viết hẹn đăng ${vnShort(a.scheduled_at)}: ${a.title}`, 'Xem', 'bai-viet', { key: `sched:${a.slug}`, sig: a.scheduled_at })
  const drafts = arts.filter(a => a.status !== 'published' && !soon.includes(a))
  if (drafts.length) add('look', `${drafts.length} bài viết chưa đăng${drafts.length <= 3 ? `: ${drafts.map(a => a.title).join('; ')}` : ''}`, 'Xem', 'bai-viet', { key: 'art-drafts', sig: drafts.map(a => a.slug).sort().join(',') })

  // Giá
  // Lần nhập giá tay (CSV) không phải lần lấy giá tự động: bỏ ra khi xét lịch và kết quả đối chiếu.
  const runs = (prices?.runs || []).filter(r => r.provider_key !== 'manual_csv')
  const last = runs[0]
  if (last && (last.status === 'failed' || last.status === 'partial')) add('todo', `Lần lấy giá ${vnShort(last.started_at)} ${last.status === 'failed' ? 'bị lỗi' : 'thiếu một phần'}${last.metadata?.missing?.length ? ` (thiếu ${last.metadata.missing.join(', ')})` : ''}`, 'Xem', 'gia', { key: `run:${last.started_at}` })
  const cross = (prices?.checks || []).filter(c => c.check_type === 'cross_source_close')
  const off = cross.filter(c => !c.passed)
  if (off.length) add('todo', `Giá chưa khớp Vietcap: ${off.map(c => c.ticker).join(', ')} (người đọc chưa thấy giá các mã này)`, 'Xem', 'gia', { key: 'px-off', sig: `${cross[0]?.trade_date}|${off.map(c => c.ticker).join(',')}` })
  const priced = runs.find(r => r.metadata?.tickers?.length)?.metadata.tickers || []
  const noResearch = priced.filter(t => !current.has(t))
  if (noResearch.length) add('look', `${noResearch.join(', ')} có giá hằng ngày nhưng chưa có bản research`, 'Nhập dữ liệu', 'nhap', { key: 'no-research', sig: noResearch.join(',') })
  const now = vnNow()
  if (now.dow >= 1 && now.dow <= 5) {
    const ranToday = runs.some(r => r.metadata?.trigger === 'cron' && new Date(new Date(r.started_at).getTime() + 7 * 3600000).toISOString().slice(0, 10) === now.day && new Date(new Date(r.started_at).getTime() + 7 * 3600000).getUTCHours() >= 18)
    if (now.hm < 18 * 60) add('plan', 'Giá đóng cửa tự cập nhật lúc 18:00 hôm nay', 'Xem lần chạy', 'gia', { key: 'plan-1800', sig: now.day })
    else if (now.hm > 18 * 60 + 30 && !ranToday && runs.length) add('todo', 'Đã quá 18:30 mà lịch lấy giá hôm nay chưa chạy', 'Chạy ngay', 'gia', { key: 'cron-miss', sig: now.day })
  }

  if (mfaOff) add('look', 'Tài khoản admin chưa bật xác thực 2 lớp', 'Bật', 'bao-mat', { key: 'mfa' })

  // Thuật ngữ
  const t = terms || []
  const noBody = t.filter(x => !String(x.body || '').trim()).length
  if (noBody) add('data', `${noBody}/${t.length} thuật ngữ chưa có phần giải thích đầy đủ`, 'Lọc', 'thuat-ngu/thieu-giai-thich', { key: 'terms-body' })
  const hidden = t.filter(x => !x.is_published).length
  if (hidden) add('data', `${hidden} thuật ngữ đang ẩn`, 'Xem', 'thuat-ngu', { key: 'terms-hidden', sig: String(hidden) })

  return rows
}

// Lời nhắc đã xử lý: nhớ trong trình duyệt này { key: { sig, num, until, forever, at } }.
//   Đã xem       → ẩn đến khi dữ liệu của lời nhắc đổi (sig khác, hoặc giá đổi từ 10%)
//   Nhắc lại sau → ẩn tới hạn, hoặc sớm hơn nếu dữ liệu đổi
//   Không nhắc   → ẩn hẳn lời nhắc này, kể cả khi dữ liệu đổi (bật lại ở mục "Đã ẩn")
const HIDE_KEY = 'invstock_today_hidden'
const readHidden = () => { try { return JSON.parse(localStorage.getItem(HIDE_KEY) || '{}') } catch { return {} } }
export function isHidden(row, h, now = Date.now()) {
  const d = h[row.key]
  if (!d) return false
  if (d.forever) return true
  if (d.sig !== row.sig) return false
  if (d.until && now >= d.until) return false
  if (row.num && d.num && Math.abs(row.num / d.num - 1) >= 0.1) return false
  return true
}
function useHidden() {
  const [h, set] = useState(readHidden)
  const save = next => { set(next); try { localStorage.setItem(HIDE_KEY, JSON.stringify(next)) } catch { /* bỏ qua */ } }
  const hide = (row, how) => {
    const prev = h[row.key]
    const days = how === 'snooze1' ? 1 : how === 'snooze7' ? 7 : 0
    save({ ...h, [row.key]: { sig: row.sig, num: row.num || 0, at: Date.now(), until: days ? Date.now() + days * DAY : null, forever: how === 'forever', text: row.text } })
    const msg = how === 'forever' ? 'Đã tắt lời nhắc này. Bật lại ở mục "Đã ẩn" cuối danh sách.' : days ? `Sẽ nhắc lại sau ${days} ngày, hoặc sớm hơn nếu dữ liệu đổi.` : 'Đã xem. Lời nhắc sẽ hiện lại khi dữ liệu đổi.'
    toast(msg, { undo: () => { const n = readHidden(); if (prev) n[row.key] = prev; else delete n[row.key]; save(n) } })
  }
  const show = key => { const n = { ...h }; delete n[key]; save(n) }
  return { h, hide, show }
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
  const hidden = useHidden()
  const [showHidden, setShowHidden] = useState(false)
  const visible = rows.filter(r => !isHidden(r, hidden.h))
  const hiddenRows = rows.filter(r => isHidden(r, hidden.h))
  const todo = visible.filter(r => r.tone === 'todo').length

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
      {loading && !rows.length ? <p className="muted">Đang gom việc…</p> : !visible.length ? <p className="muted">{rows.length ? 'Đã xử lý hết lời nhắc. Lời nhắc sẽ hiện lại khi dữ liệu đổi.' : 'Mọi thứ đều ổn. Không có việc nào đang chờ.'}</p> :
        <ul>{visible.map(r => <li key={r.key} className={`t-${r.tone}`}>
          <span className={`pill ${TONE[r.tone][1]}`}>{TONE[r.tone][0]}</span>
          <span className="today-text">{r.text}{r.why && <details className="today-why"><summary>Vì sao nhắc?</summary>{r.why}</details>}</span>
          <span className="today-acts">
            <button type="button" className="link-btn" onClick={() => { setFilter(r.ticker || ''); window.location.hash = r.go }}>{r.act} →</button>
            <button type="button" className="today-done" title="Ẩn đến khi dữ liệu của lời nhắc này đổi" onClick={() => hidden.hide(r, 'seen')}>Đã xem</button>
            <RowMenu label="Bỏ qua lời nhắc" items={[
              { label: 'Nhắc lại ngày mai', onClick: () => hidden.hide(r, 'snooze1') },
              { label: 'Nhắc lại sau 7 ngày', onClick: () => hidden.hide(r, 'snooze7') },
              { label: 'Không phù hợp, đừng nhắc nữa', tone: 'bad', onClick: () => hidden.hide(r, 'forever') }
            ]} />
          </span>
        </li>)}</ul>}
      {hiddenRows.length > 0 && <div className="today-hidden">
        <button type="button" className="link-btn" onClick={() => setShowHidden(v => !v)}>{showHidden ? 'Thu gọn' : `Đã ẩn ${hiddenRows.length} lời nhắc`}</button>
        {showHidden && <ul>{hiddenRows.map(r => { const d = hidden.h[r.key]; return <li key={r.key}>
          <span className="today-text muted">{r.text}<small>{d.forever ? 'Không nhắc nữa' : d.until ? `Nhắc lại ${new Date(d.until).toLocaleDateString('vi-VN')}` : 'Đã xem, nhắc lại khi dữ liệu đổi'}</small></span>
          <button type="button" className="link-btn" onClick={() => hidden.show(r.key)}>Hiện lại</button>
        </li> })}</ul>}
      </div>}
    </div>
    <ReadsPanel reads={reads} articles={arts.data} />
  </section>
}
