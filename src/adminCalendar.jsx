// Admin · Lịch: xem theo tháng hoặc theo tuần những gì sắp diễn ra (bài đọc, bài viết đã hẹn giờ, sự kiện quyền)
// cùng nhắc nhở admin tự thêm. Link iCal bí mật để Google Calendar / Apple Calendar tự cập nhật trên điện thoại.
// Mọi ngày giờ tính theo giờ Việt Nam (UTC+7), không theo múi giờ của máy đang mở.
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'
import { Modal } from './articleEditorTools.jsx'
import { toast } from './adminToast.jsx'

const DAY = 86400000
const VN = 7 * 3600000
const FN = `${SUPABASE_URL}/functions/v1/lib-calendar`
const WD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
const VIEW_KEY = 'invstock_cal_view'
const PUB_KEY = 'invstock_cal_published'

// Ngày theo giờ Việt Nam dạng 'YYYY-MM-DD'; cộng ngày trên chuỗi để khỏi lệch múi giờ.
const dayKey = v => new Date(new Date(v).getTime() + VN).toISOString().slice(0, 10)
const addDays = (k, n) => new Date(Date.parse(`${k}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)
const dow = k => (new Date(`${k}T00:00:00Z`).getUTCDay() + 6) % 7 // 0 = thứ Hai
const startOfVnDay = k => new Date(`${k}T00:00:00+07:00`).toISOString()
const hm = v => new Date(new Date(v).getTime() + VN).toISOString().slice(11, 16)
const dm = k => `${k.slice(8, 10)}/${k.slice(5, 7)}`
const todayKey = () => dayKey(Date.now())
const fullDay = k => new Date(`${k}T12:00:00+07:00`).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })

async function call(session, body) {
  const r = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify(body) })
  const d = await r.json().catch(() => ({ error: `HTTP ${r.status}` }))
  if (!r.ok || !d.success) throw new Error(ERR[d.error] || d.error || `HTTP ${r.status}`)
  return d
}
const ERR = { title_invalid: 'Cần nhập nội dung nhắc nhở (tối đa 200 ký tự).', ticker_invalid: 'Mã cổ phiếu không hợp lệ.', starts_at_invalid: 'Ngày giờ không hợp lệ.', not_admin: 'Tài khoản không có quyền admin.', mfa_required: 'Cần xác thực 2 lớp.' }

// Nhắc nhở lặp lại: sinh các lần trong [fromKey, toKey). Tháng không có ngày đó (31/2…) thì bỏ qua như lịch điện thoại.
export function expandReminder(r, fromKey, toKey) {
  const base = new Date(new Date(r.starts_at).getTime() + VN)
  const out = []
  const until = r.repeat_until && r.repeat !== 'none' ? r.repeat_until : null
  const step = { weekly: [0, 7], monthly: [1, 0], quarterly: [3, 0], yearly: [12, 0] }[r.repeat]
  for (let i = 0; i < 1000; i++) {
    let d
    if (!step) { if (i) break; d = base }
    else {
      d = new Date(base)
      if (step[1]) d.setUTCDate(d.getUTCDate() + step[1] * i)
      else { d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + step[0] * i); const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); if (base.getUTCDate() > last) continue; d.setUTCDate(base.getUTCDate()) }
    }
    const k = d.toISOString().slice(0, 10)
    if (k >= toKey || (until && k > until)) break
    if (k >= fromKey) out.push({ id: `r-${r.reminder_id}-${k}`, kind: 'reminder', status: r.done_at ? 'done' : 'todo', title: r.title, ticker: r.ticker, at: new Date(d.getTime() - VN).toISOString(), all_day: r.all_day, day: k, reminder: r })
  }
  return out
}

const KIND = { narrative: 'Bài đọc', article: 'Bài viết', corporate: 'Sự kiện quyền', reminder: 'Nhắc nhở' }
const STATUS = { scheduled: 'Hẹn đăng', published: 'Đã đăng', failed: 'Hẹn giờ lỗi', info: '', todo: '', done: 'Đã xong' }
const evClass = e => `cal-ev k-${e.kind} s-${e.status}`
const sortEv = (a, b) => a.day.localeCompare(b.day) || (b.all_day - a.all_day) || a.at.localeCompare(b.at) || a.title.localeCompare(b.title)

function EvLabel({ e, compact }) {
  return <>
    {!e.all_day && <span className="cal-ev-time">{hm(e.at)}</span>}
    {e.status === 'scheduled' && <span aria-hidden="true">⏰</span>}{e.status === 'failed' && <span aria-hidden="true">⚠</span>}{e.status === 'published' && <span aria-hidden="true">✓</span>}{e.status === 'done' && <span aria-hidden="true">✓</span>}
    <span className="cal-ev-title">{compact && e.kind === 'reminder' && e.ticker ? `${e.ticker} · ` : ''}{e.title}</span>
  </>
}

export default function CalendarPanel({ session }) {
  const [view, setView] = useState(() => { try { return localStorage.getItem(VIEW_KEY) || 'month' } catch { return 'month' } })
  const [showPub, setShowPub] = useState(() => { try { return localStorage.getItem(PUB_KEY) !== '0' } catch { return true } })
  const [anchor, setAnchor] = useState(todayKey)
  const [data, setData] = useState({ loading: true, error: '', events: [], reminders: [] })
  const [edit, setEdit] = useState(null) // nhắc nhở đang sửa/tạo
  const [open, setOpen] = useState(null) // sự kiện nội dung đang xem
  const [feedOpen, setFeedOpen] = useState(false)
  const [tick, setTick] = useState(0)
  const reload = () => setTick(t => t + 1)
  const saveView = v => { setView(v); try { localStorage.setItem(VIEW_KEY, v) } catch { /* bỏ qua */ } }
  const savePub = v => { setShowPub(v); try { localStorage.setItem(PUB_KEY, v ? '1' : '0') } catch { /* bỏ qua */ } }

  // Khung ngày đang hiện: tháng = 6 tuần bắt đầu thứ Hai; tuần = 7 ngày.
  const { gridStart, gridDays, title } = useMemo(() => {
    if (view === 'week') {
      const s = addDays(anchor, -dow(anchor)), e = addDays(s, 6)
      return { gridStart: s, gridDays: 7, title: `Tuần ${dm(s)} – ${dm(e)}/${e.slice(0, 4)}` }
    }
    const first = `${anchor.slice(0, 7)}-01`
    const s = addDays(first, -dow(first))
    const nextMonth = addDays(`${anchor.slice(0, 7)}-28`, 4).slice(0, 7) + '-01'
    const weeks = Math.ceil((Date.parse(nextMonth) - Date.parse(s)) / DAY / 7)
    return { gridStart: s, gridDays: weeks * 7, title: `Tháng ${Number(anchor.slice(5, 7))}, ${anchor.slice(0, 4)}` }
  }, [view, anchor])
  const today = todayKey()
  // Tải cả khung đang xem và 14 ngày tới (cho danh sách "Sắp tới").
  const fromKey = gridStart < today ? gridStart : today
  const gridEnd = addDays(gridStart, gridDays)
  const toKey = gridEnd > addDays(today, 15) ? gridEnd : addDays(today, 15)

  useEffect(() => {
    let on = true
    setData(d => ({ ...d, loading: true, error: '' }))
    call(session, { action: 'events', from: startOfVnDay(fromKey), to: startOfVnDay(toKey) })
      .then(d => on && setData({ loading: false, error: '', events: d.events || [], reminders: d.reminders || [] }))
      .catch(e => on && setData(d => ({ ...d, loading: false, error: e.message })))
    return () => { on = false }
  }, [session, fromKey, toKey, tick])

  // Mở thẳng một nhắc nhở từ link trong lịch điện thoại: #lich/<id>.
  useEffect(() => {
    const id = window.location.hash.split('/')[1]
    if (id && data.reminders.length) { const r = data.reminders.find(x => x.reminder_id === id); if (r) { setEdit(r); setAnchor(dayKey(r.starts_at)); window.history.replaceState(null, '', '#lich') } }
  }, [data.reminders])

  const all = useMemo(() => {
    const ev = data.events.filter(e => showPub || e.status !== 'published').map(e => ({ ...e, day: dayKey(e.at) }))
    const rem = data.reminders.flatMap(r => expandReminder(r, fromKey, toKey))
    return [...ev, ...rem].sort(sortEv)
  }, [data, showPub, fromKey, toKey])
  const byDay = useMemo(() => { const m = {}; for (const e of all) (m[e.day] ||= []).push(e); return m }, [all])

  const move = n => setAnchor(a => {
    if (view === 'week') return addDays(a, 7 * n)
    const d = new Date(`${a.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10)
  })
  const newOn = k => setEdit({ title: '', starts_at: new Date(`${k}T08:00:00+07:00`).toISOString(), all_day: false, duration_min: 30, repeat: 'none', alert_min: 15, ticker: '', note: '' })
  const pick = e => e.kind === 'reminder' ? setEdit(e.reminder) : setOpen(e)

  const toggleDone = async r => {
    try { await call(session, { action: 'reminder_done', reminder_id: r.reminder_id, done: !r.done_at }); reload(); toast(r.done_at ? 'Đã mở lại nhắc nhở.' : 'Đã đánh dấu xong.') } catch (e) { toast(e.message, { tone: 'bad' }) }
  }

  const upcoming = all.filter(e => e.day >= today && e.day < addDays(today, 14) && e.status !== 'published' && e.status !== 'done')
  const days = Array.from({ length: gridDays }, (_, i) => addDays(gridStart, i))
  const month = anchor.slice(0, 7)
  const counts = { sched: data.events.filter(e => e.status === 'scheduled' && e.at >= new Date().toISOString()).length, rem: upcoming.filter(e => e.kind === 'reminder').length }

  return <section className="cal">
    <div className="cal-bar">
      <div className="cal-nav">
        <button type="button" className="cal-arrow" onClick={() => move(-1)} aria-label={view === 'week' ? 'Tuần trước' : 'Tháng trước'}>‹</button>
        <button type="button" className="button subtle cal-today" onClick={() => setAnchor(today)}>Hôm nay</button>
        <button type="button" className="cal-arrow" onClick={() => move(1)} aria-label={view === 'week' ? 'Tuần sau' : 'Tháng sau'}>›</button>
        <h3 className="cal-title">{title}</h3>
        {data.loading && <span className="muted cal-loading">đang tải…</span>}
      </div>
      <div className="cal-tools">
        <span className="seg" role="group" aria-label="Kiểu xem">
          <button type="button" className={view === 'month' ? 'on' : ''} onClick={() => saveView('month')}>Tháng</button>
          <button type="button" className={view === 'week' ? 'on' : ''} onClick={() => saveView('week')}>Tuần</button>
        </span>
        <button type="button" className="button secondary" onClick={() => setFeedOpen(true)}>📱 Thêm vào điện thoại</button>
        <button type="button" className="button primary cal-add" onClick={() => newOn(view === 'week' || anchor.slice(0, 7) !== today.slice(0, 7) ? (anchor < today && anchor.slice(0, 7) === today.slice(0, 7) ? today : anchor) : today)}>+ Nhắc nhở</button>
      </div>
    </div>
    <div className="cal-legend">
      <span className="cal-key k-narrative">Bài đọc</span><span className="cal-key k-article">Bài viết</span><span className="cal-key k-reminder">Nhắc nhở</span><span className="cal-key k-corporate">Sự kiện quyền</span>
      <span className="muted">⏰ hẹn đăng · ✓ đã đăng/đã xong</span>
      <label className="fb-toggle cal-pub"><input type="checkbox" checked={showPub} onChange={e => savePub(e.target.checked)} /> Hiện bài đã đăng</label>
    </div>
    {data.error && <div className="error">{data.error}</div>}

    {view === 'month' ? <div className="cal-month" role="grid" aria-label={title}>
      {WD.map(w => <div key={w} className="cal-wd" role="columnheader">{w}</div>)}
      {days.map(k => { const ev = byDay[k] || []; const more = ev.length - 3; return <div key={k} role="gridcell"
        className={`cal-cell${k.slice(0, 7) !== month ? ' out' : ''}${k === today ? ' today' : ''}${k < today ? ' past' : ''}`}
        onClick={e => { if (e.target === e.currentTarget || e.target.classList.contains('cal-num')) newOn(k) }} title="Bấm vào chỗ trống để thêm nhắc nhở ngày này">
        <span className="cal-num">{Number(k.slice(8))}</span>
        {ev.slice(0, more > 0 ? 2 : 3).map(e => <button key={e.id} type="button" className={evClass(e)} onClick={() => pick(e)} title={`${KIND[e.kind]}${STATUS[e.status] ? ` · ${STATUS[e.status]}` : ''}: ${e.title}`}><EvLabel e={e} compact /></button>)}
        {more > 0 && <button type="button" className="cal-more" onClick={() => { setAnchor(k); saveView('week') }}>+{more + 1}<span className="cal-more-t"> mục nữa</span></button>}
      </div> })}
    </div>
      : <div className="cal-week">
        {days.map(k => { const ev = byDay[k] || []; return <div key={k} className={`cal-wcol${k === today ? ' today' : ''}${k < today ? ' past' : ''}`}>
          <div className="cal-whead"><b>{WD[dow(k)]}</b><span>{dm(k)}</span></div>
          <div className="cal-wbody">
            {ev.map(e => <button key={e.id} type="button" className={`${evClass(e)} big`} onClick={() => pick(e)}>
              <span className="cal-ev-kind">{e.all_day ? 'Cả ngày' : hm(e.at)} · {KIND[e.kind]}{e.status === 'scheduled' ? ' ⏰' : e.status === 'published' || e.status === 'done' ? ' ✓' : e.status === 'failed' ? ' ⚠' : ''}</span>
              <span className="cal-ev-title">{e.kind === 'reminder' && e.ticker ? `${e.ticker} · ` : ''}{e.title}</span></button>)}
            <button type="button" className="cal-wadd" onClick={() => newOn(k)}>+ Thêm</button>
          </div>
        </div> })}
      </div>}

    <div className="panel cal-agenda">
      <h3>Sắp tới 14 ngày <span className="muted">· {counts.sched} nội dung hẹn đăng · {counts.rem} nhắc nhở</span></h3>
      {!upcoming.length ? <p className="muted">{data.loading ? 'Đang tải…' : 'Chưa có gì trong 14 ngày tới.'}</p>
        : <ul>{Object.entries(upcoming.reduce((m, e) => ((m[e.day] ||= []).push(e), m), {})).map(([k, ev]) => <li key={k}>
          <div className="cal-ag-day">{k === today ? 'Hôm nay' : k === addDays(today, 1) ? 'Ngày mai' : fullDay(k).replace(/,? \d{4}$/, '')}</div>
          <div className="cal-ag-items">{ev.map(e => <div key={e.id} className="cal-ag-row">
            <span className="cal-ag-time">{e.all_day ? 'Cả ngày' : hm(e.at)}</span>
            <span className={`cal-dot k-${e.kind}`} aria-hidden="true" />
            <button type="button" className="cal-ag-title" onClick={() => pick(e)}><small>{KIND[e.kind]}{STATUS[e.status] ? ` · ${STATUS[e.status]}` : ''}</small>{e.kind === 'reminder' && e.ticker ? `${e.ticker} · ` : ''}{e.title}</button>
            {e.kind === 'reminder' && e.reminder.repeat === 'none' && <button type="button" className="today-done" onClick={() => toggleDone(e.reminder)}>Xong</button>}
            {e.go && <a className="link-btn" href={`#${e.go}`}>Mở →</a>}
          </div>)}</div>
        </li>)}</ul>}
    </div>

    {edit && <ReminderDialog session={session} r={edit} onClose={() => setEdit(null)} onSaved={msg => { setEdit(null); reload(); toast(msg) }} onToggleDone={r => { setEdit(null); toggleDone(r) }} />}
    {open && <Modal title={KIND[open.kind]} onClose={() => setOpen(null)}>
      <div className="cal-detail">
        <p className="cal-detail-title">{open.title}</p>
        <p className="muted">{open.all_day ? fullDay(open.day) : `${hm(open.at)} · ${fullDay(open.day)}`}{STATUS[open.status] ? ` · ${STATUS[open.status]}` : ''}</p>
        {open.detail && <p>{open.detail}</p>}
        {open.status === 'scheduled' && <p className="muted">Đổi giờ hoặc bỏ hẹn ở trang {open.kind === 'narrative' ? 'Bài đọc' : 'soạn bài viết'}. Lịch tự cập nhật theo.</p>}
        <div className="edt-actions"><span /><button type="button" className="btn-cancel" onClick={() => setOpen(null)}>Đóng</button>
          <a className="button primary" href={`#${open.go}`} onClick={() => setOpen(null)}>Mở {KIND[open.kind].toLowerCase()} →</a></div>
      </div>
    </Modal>}
    {feedOpen && <FeedDialog session={session} onClose={() => setFeedOpen(false)} />}
  </section>
}

const ALERTS = [['', 'Không báo'], ['0', 'Đúng giờ'], ['15', 'Trước 15 phút'], ['60', 'Trước 1 giờ'], ['1440', 'Trước 1 ngày'], ['10080', 'Trước 1 tuần']]
const ALERTS_ALLDAY = [['', 'Không báo'], ['-480', '8:00 sáng hôm đó'], ['960', '8:00 sáng hôm trước'], ['9600', '8:00 sáng, trước 1 tuần']]
const REPEAT = [['none', 'Không lặp'], ['weekly', 'Hằng tuần'], ['monthly', 'Hằng tháng'], ['quarterly', 'Hằng quý'], ['yearly', 'Hằng năm']]

function ReminderDialog({ session, r, onClose, onSaved, onToggleDone }) {
  const local = new Date(new Date(r.starts_at).getTime() + VN).toISOString()
  const [f, setF] = useState({ title: r.title || '', day: local.slice(0, 10), time: local.slice(11, 16), all_day: !!r.all_day, ticker: r.ticker || '', repeat: r.repeat || 'none', repeat_until: r.repeat_until || '', alert_min: r.alert_min == null ? '' : String(r.alert_min), duration_min: r.duration_min ?? 30, note: r.note || '' })
  const [busy, setBusy] = useState(false)
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const setAllDay = v => setF(x => ({ ...x, all_day: v, alert_min: x.alert_min === '' ? '' : v ? '-480' : '15' }))
  const save = async () => {
    setBusy(true)
    try {
      const starts_at = new Date(`${f.day}T${f.all_day ? '00:00' : f.time || '08:00'}:00+07:00`).toISOString()
      // Nhắc cả ngày: số phút tính trước 00:00 của ngày đó, số âm = sau 00:00 (-480 = 8 giờ sáng hôm đó).
      const alert_min = f.alert_min === '' ? null : Number(f.alert_min)
      await call(session, { action: 'reminder_save', reminder: { reminder_id: r.reminder_id, title: f.title, note: f.note, ticker: f.ticker.trim().toUpperCase() || null, starts_at, all_day: f.all_day, duration_min: Number(f.duration_min) || 0, repeat: f.repeat, repeat_until: f.repeat_until || null, alert_min } })
      onSaved(r.reminder_id ? 'Đã lưu nhắc nhở.' : 'Đã thêm nhắc nhở. Lịch trên điện thoại cập nhật ở lần đồng bộ tới.')
    } catch (e) { toast(e.message, { tone: 'bad' }); setBusy(false) }
  }
  const del = async () => {
    if (!window.confirm(`Xóa nhắc nhở "${r.title}"${r.repeat !== 'none' ? ' (mọi lần lặp)' : ''}?`)) return
    setBusy(true)
    try { await call(session, { action: 'reminder_delete', reminder_id: r.reminder_id }); onSaved('Đã xóa nhắc nhở.') } catch (e) { toast(e.message, { tone: 'bad' }); setBusy(false) }
  }
  return <Modal title={r.reminder_id ? 'Sửa nhắc nhở' : 'Thêm nhắc nhở'} onClose={onClose}>
    <div className="cal-form">
      <label className="ed-field"><span>Nội dung</span><input autoFocus value={f.title} maxLength={200} placeholder="VD: Xem KQKD quý 4 của MBB, họp ĐHCĐ HPG…" onChange={e => set('title', e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && f.title.trim()) save() }} /></label>
      <div className="cal-form-row">
        <label className="ed-field"><span>Ngày</span><input type="date" value={f.day} onChange={e => set('day', e.target.value)} /></label>
        {!f.all_day && <label className="ed-field"><span>Giờ (giờ Việt Nam)</span><input type="time" value={f.time} onChange={e => set('time', e.target.value)} /></label>}
        <label className="cal-check"><input type="checkbox" checked={f.all_day} onChange={e => setAllDay(e.target.checked)} /> Cả ngày</label>
      </div>
      <div className="cal-form-row">
        <label className="ed-field"><span>Mã cổ phiếu (không bắt buộc)</span><input value={f.ticker} maxLength={10} placeholder="VD: HPG" onChange={e => set('ticker', e.target.value.toUpperCase())} /></label>
        <label className="ed-field"><span>Báo trên điện thoại</span><select value={f.alert_min} onChange={e => set('alert_min', e.target.value)}>{(f.all_day ? ALERTS_ALLDAY : ALERTS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      </div>
      <div className="cal-form-row">
        <label className="ed-field"><span>Lặp lại</span><select value={f.repeat} onChange={e => set('repeat', e.target.value)}>{REPEAT.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        {f.repeat !== 'none' && <label className="ed-field"><span>Lặp đến ngày (để trống = mãi)</span><input type="date" value={f.repeat_until} onChange={e => set('repeat_until', e.target.value)} /></label>}
      </div>
      <label className="ed-field"><span>Ghi chú</span><textarea className="cal-note" value={f.note} maxLength={4000} placeholder="Việc cần chuẩn bị, link tài liệu…" onChange={e => set('note', e.target.value)} /></label>
      <div className="edt-actions">
        {r.reminder_id && <button type="button" className="button subtle danger" disabled={busy} onClick={del}>Xóa</button>}
        {r.reminder_id && r.repeat === 'none' && <button type="button" className="button subtle" disabled={busy} onClick={() => onToggleDone(r)}>{r.done_at ? 'Mở lại' : '✓ Đánh dấu xong'}</button>}
        <span />
        <button type="button" className="btn-cancel" onClick={onClose}>Hủy</button>
        <button type="button" className="button primary" disabled={busy || !f.title.trim() || !f.day} onClick={save}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
      </div>
    </div>
  </Modal>
}

const agentName = a => !a ? '' : /google/i.test(a) ? 'Google Calendar' : /ios|iphone|ipad|dataaccessd|calendar.*mac|mac os|darwin|apple/i.test(a) ? 'Apple Calendar' : /outlook|microsoft/i.test(a) ? 'Outlook' : 'ứng dụng lịch'

function FeedDialog({ session, onClose }) {
  const [feed, setFeed] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(action => {
    setBusy(true)
    call(session, { action }).then(d => { setFeed(d.feed); if (d.rotated) toast('Đã tạo link mới. Link cũ đã ngừng hoạt động: xóa lịch cũ trên điện thoại rồi thêm lại bằng link mới.') }).catch(e => setErr(e.message)).finally(() => setBusy(false))
  }, [session])
  useEffect(() => { load('feed_get') }, [load])
  const url = feed ? `${window.location.origin}/lich/${feed.token}.ics` : ''
  const webcal = url.replace(/^https?:/, 'webcal:')
  const google = `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast('Đã sao chép link lịch.') } catch { toast('Trình duyệt chặn sao chép: chọn ô link rồi sao chép tay.', { tone: 'bad' }) } }
  return <Modal title="Xem lịch trên điện thoại" onClose={onClose} wide>
    <div className="cal-feed">
      <p>Link bí mật dưới đây chứa toàn bộ lịch: bài đọc và bài viết đã hẹn giờ, bài đã đăng trong 90 ngày qua, sự kiện quyền và nhắc nhở của anh. Thêm link một lần, sau đó Google Calendar hoặc Apple Calendar tự cập nhật. Lịch trên điện thoại chỉ để xem; thêm, sửa nhắc nhở thì làm ở đây.</p>
      {err && <div className="error">{err}</div>}
      <div className="cal-feed-link">
        <input readOnly value={url || 'Đang tạo link…'} onFocus={e => e.target.select()} aria-label="Link lịch" />
        <button type="button" className="button secondary" disabled={!url} onClick={copy}>Sao chép</button>
      </div>
      <div className="cal-feed-grid">
        <div className="cal-feed-card">
          <h4>iPhone, iPad, Mac (Apple Calendar)</h4>
          <a className={`button primary${url ? '' : ' disabled'}`} href={webcal || undefined}>Mở bằng Apple Calendar</a>
          <ol>
            <li>Mở trang này trên iPhone, bấm nút trên rồi chọn <b>Đăng ký</b>.</li>
            <li>Hoặc: <b>Cài đặt → Ứng dụng → Lịch → Tài khoản → Thêm tài khoản → Khác → Thêm lịch đã đăng ký</b>, dán link.</li>
            <li>Trên Mac: Lịch → Tệp → Đăng ký lịch mới, dán link, chọn <b>Tự động làm mới: Mỗi giờ</b>.</li>
          </ol>
          <p className="muted">Apple cập nhật nhanh, thường trong vòng 1 giờ, và hiện cả lời báo trước của nhắc nhở.</p>
        </div>
        <div className="cal-feed-card">
          <h4>Google Calendar (Android, máy tính)</h4>
          <a className={`button primary${url ? '' : ' disabled'}`} href={url ? google : undefined} target="_blank" rel="noreferrer">Thêm vào Google Calendar</a>
          <ol>
            <li>Bấm nút trên khi đã đăng nhập Google trên máy tính, xác nhận <b>Thêm</b>.</li>
            <li>Hoặc: calendar.google.com → <b>Lịch khác → + → Từ URL</b>, dán link.</li>
            <li>Ứng dụng Google Calendar trên điện thoại tự có lịch "InvStock" (bật trong Cài đặt nếu chưa thấy).</li>
          </ol>
          <p className="notice">Google chỉ đọc lại link vài giờ một lần, có khi tới 12–24 giờ, và không hỗ trợ lời báo trước của lịch đăng ký. Cần báo đúng giờ thì nên dùng Apple Calendar.</p>
        </div>
      </div>
      <p className="muted cal-feed-status">{feed?.last_fetched_at ? `Đã được ${agentName(feed.last_agent)} đọc lần cuối lúc ${new Date(feed.last_fetched_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} (${feed.fetch_count} lần).` : feed ? 'Chưa có ứng dụng lịch nào đọc link này.' : ''}</p>
      <div className="edt-actions">
        <button type="button" className="button subtle danger" disabled={busy || !feed} title="Link cũ ngừng hoạt động ngay" onClick={() => { if (window.confirm('Tạo link mới? Link cũ ngừng hoạt động ngay, anh cần thêm lại lịch trên mọi thiết bị.')) load('feed_rotate') }}>Đổi link (nếu lỡ chia sẻ)</button>
        <span /><button type="button" className="btn-cancel" onClick={onClose}>Đóng</button>
      </div>
    </div>
  </Modal>
}
