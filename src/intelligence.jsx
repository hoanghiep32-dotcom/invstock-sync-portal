// InvStock Intelligence (Handoff v1.2, 2026-12-16): lớp nghiên cứu "sống" theo dõi sự kiện, giả thuyết, chỉ tiêu.
//   Hub /intelligence: bảng tất cả mã đang theo dõi (option A) + sự kiện gần đây.
//   Tab /co-phieu/<MÃ>/intelligence: phiên mới nhất của mã.
// Quyền xem: admin luôn xem; thành viên được admin duyệt chỉ xem khi Chính sách mở cho thành viên, và chỉ bản đã xuất bản. Intelligence không đổi FV/Scorecard, chỉ gợi ý Revision.
// Không hiện null thành 0; không dùng đỏ/xanh để đánh giá; không hiện link nội bộ (máy chủ đã lọc).
import React, { useEffect, useMemo, useState } from 'react'
import { supabase, SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'
import { NarrativeBody } from './narrative.jsx'
import './intelligence.css'

export async function intelApi(action, body = {}, fn = 'lib-intel') {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.access_token) { const e = new Error('not_signed_in'); e.status = 401; throw e }
  const r = await fetch(`${SUPABASE_URL}/functions/v1/${fn}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ action, ...body })
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok || !d.success) { const e = new Error(d.error || `HTTP ${r.status}`); e.status = r.status; e.details = d.details; throw e }
  return d
}

// Ai được xem Intelligence: hỏi máy chủ một lần mỗi lần tải trang (khách chưa đăng nhập không gọi gì).
let accessCheck = null
export function intelAccess() {
  if (!accessCheck) accessCheck = intelApi('access').catch(() => ({ can_view: false, admin: false }))
  return accessCheck
}
export function useIntelAccess() {
  const [v, set] = useState({ can_view: false, admin: false })
  useEffect(() => { let on = true; intelAccess().then(x => { if (on) set(x) }); return () => { on = false } }, [])
  return v
}

/* ---------- Nhãn ---------- */

export const TEMPLATE = { banking: 'Ngân hàng', restructuring: 'Tái cấu trúc', recovery: 'Phục hồi', technology: 'Công nghệ', retail: 'Bán lẻ', general: 'Chung' }
export const STATE = {
  received: ['Đã nhận · chờ duyệt', 'info'], approved: ['Đã duyệt · chưa xuất bản', 'info'], published: ['Đã xuất bản', 'ok'],
  withdrawn: ['Đã thu hồi', 'warn'], rejected: ['Đã loại', 'muted'], superseded: ['Đã có bản mới hơn', 'muted']
}
export const CHECK = { COMPLETE: ['Kiểm tra đủ', 'ok'], PARTIAL: ['Kiểm tra một phần', 'warn'], FAILED: ['Phiên lỗi', 'warn'] }
export const PRIORITY = { P0: ['P0 · khẩn', 'warn'], P1: ['P1 · quan trọng', 'info'], P2: ['P2 · đáng chú ý', 'info'], P3: ['P3 · không đổi trọng yếu', 'muted'] }
export const SCHED = {
  no_schedule: ['Chưa có lịch', 'muted'], upcoming: ['Chờ lượt đầu', 'muted'], on_time: ['Đúng lịch', 'ok'], waiting: ['Chờ dữ liệu phiên', 'info'],
  stale: ['Quá hạn giao nhận', 'warn'], paused: ['Tạm dừng lịch', 'muted'], expired: ['Hết hạn lịch', 'muted']
}
// Phiên tự xuất bản theo chính sách mà chưa có người duyệt xác nhận.
export const AutoChip = ({ run }) => run?.auto_unconfirmed ? <span className="in-chip warn" title="Xuất bản tự động theo chính sách, người duyệt chưa xác nhận">Tự động · chưa được người duyệt xác nhận</span> : null
const DATA_STATUS = { HISTORICAL_BASELINE_NOT_CURRENT_CHECK: 'Dữ liệu nền lịch sử · chưa xác nhận phiên hôm nay' }
const IMPACT = { BASELINE_REVIEW_ONLY: 'Chỉ rà soát dữ liệu nền', NONE: 'Không đề xuất', SUGGEST_REVISION: 'Gợi ý rà soát Revision', REVIEW: 'Cần rà soát' }
const THEME = { liquidity: 'Thanh khoản', legal: 'Pháp lý', capital: 'Vốn', debt: 'Nợ', bond: 'Trái phiếu', operations: 'Hoạt động', earnings: 'Kết quả kinh doanh', governance: 'Quản trị' }
const VERIF = { INHERITED_NOT_REVERIFIED: 'Kế thừa, chưa kiểm lại', VERIFIED: 'Đã xác minh', VERIFIED_HISTORICAL: 'Đã xác minh (lịch sử)', UNVERIFIED: 'Chưa xác minh' }

export const dateVi = s => { if (!s) return '—'; const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${+m[3]}/${+m[2]}/${m[1]}` : String(s) }
export const dateTimeVi = s => {
  if (!s) return '—'
  const d = new Date(s)
  return d.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric', year: 'numeric' })
}
const human = v => String(v ?? '').replace(/_/g, ' ').toLowerCase().replace(/^./, c => c.toUpperCase())
export const fmtNum = (v, unit) => {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—'
  const n = Number(v)
  if (unit === '%') return n.toLocaleString('vi-VN', { maximumFractionDigits: 2 })
  if (Math.abs(n) >= 100) return Math.round(n).toLocaleString('vi-VN')
  return n.toLocaleString('vi-VN', { maximumFractionDigits: 2 })
}
const unitShort = u => u === 'tỷ VND' ? 'tỷ đồng' : u === 'VND' ? 'đồng' : u || ''

export function Chip({ v, map, fallback }) {
  const x = map[v]
  if (!x && !fallback) return null
  return <span className={`in-chip ${x ? x[1] : 'muted'}`}>{x ? x[0] : fallback}</span>
}

const intelHref = ticker => `/co-phieu/${ticker}/intelligence`
const eventWhen = e => e.event_date ? dateVi(e.event_date) : e.event_window || '—'
const todayIso = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)

function useIntel(action, body, deps) {
  const [st, set] = useState({ loading: true, error: null, data: null })
  useEffect(() => {
    let on = true
    set(s => ({ ...s, loading: true, error: null }))
    intelApi(action, body).then(d => on && set({ loading: false, error: null, data: d }))
      .catch(e => on && set({ loading: false, error: e, data: null }))
    return () => { on = false }
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  return st
}

function Locked({ error, what }) {
  const s = error?.status
  return <section className="in-locked">
    <h2>🔒 {what}</h2>
    {s === 401 ? <p>InvStock Intelligence đang chạy thử nội bộ. Hãy đăng nhập bằng tài khoản được cấp quyền.</p>
      : s === 403 ? <p>{error?.message === 'intel_not_open_to_members' ? 'Tài khoản của bạn đã có quyền thành viên, nhưng Intelligence vẫn đang chạy thử nội bộ. Trang sẽ mở khi kết thúc pilot.'
        : 'Intelligence chỉ mở cho thành viên được cấp quyền. Liên hệ quản trị viên nếu bạn cần quyền xem.'}</p>
        : <p>Không tải được dữ liệu Intelligence ({error?.message || 'lỗi không rõ'}).</p>}
  </section>
}

const POLICY_VI = { MANUAL_PILOT: 'duyệt tay từng phiên', AUTO_PHASE_1: 'tự động giai đoạn 1 (P2/P3 tự xuất bản)', AUTO_PHASE_2: 'tự động giai đoạn 2 (P0 giữ trước khi hiện)' }
function PilotBanner({ settings }) {
  if (!settings?.publish_policy) return null // người đọc là thành viên: không cần thông tin vận hành
  return <p className="in-banner"><b>{settings.audience === 'members' ? 'ADMIN' : 'PILOT'}</b>{settings.audience === 'members' ? 'Đang mở cho thành viên được cấp quyền; thành viên chỉ thấy phiên đã xuất bản.' : 'Chỉ quản trị viên xem được.'} Chính sách xuất bản: {POLICY_VI[settings.publish_policy] || settings.publish_policy}.
    {settings?.kill_switch ? ' Đang bật dừng khẩn: mọi xuất bản mới bị chặn.' : ''} Intelligence không thay đổi giá trị hợp lý hay Scorecard của hồ sơ nghiên cứu.</p>
}

/* ---------- Hub ---------- */

export function IntelHubPage({ TopBar, Footer }) {
  const st = useIntel('hub', {}, [])
  useEffect(() => { document.title = 'Intelligence · InvStock Tracker' }, [])
  // Phải nằm trong khung .rl như mọi trang công khai: lấy màu nền, chữ, viền theo giao diện đang áp dụng (cả chế độ tối).
  return <div className="rl in-page">
    <TopBar><div className="rl-topbar-title"><b>Intelligence</b><span>Theo dõi sự kiện và giả thuyết</span></div></TopBar>
    <main className="rl-main in-hub">
      <header className="in-head">
        <div className="in-kicker">InvStock Intelligence</div>
        <h1>Sự kiện, giả thuyết và chỉ tiêu của các mã đang nghiên cứu</h1>
        <p className="in-lede">Mỗi phiên là một lần rà soát tin mới so với hồ sơ gốc. Giá trong nghiên cứu cố định tại ngày dữ liệu.</p>
      </header>
      {st.loading && <div className="rl-skeleton"><div /><div /><div /></div>}
      {st.error && <Locked error={st.error} what="Intelligence" />}
      {st.data && <HubBody d={st.data} />}
    </main>
    <Footer />
  </div>
}

function HubBody({ d }) {
  const rows = d.rows || []
  const runs = rows.map(r => r.latest).filter(Boolean)
  const today = todayIso()
  const events = d.events || []
  const upcoming = events.filter(e => (e.event_date && e.event_date >= today) || (!e.event_date && e.event_window)).sort((a, b) => String(a.event_date || a.event_window).localeCompare(String(b.event_date || b.event_window)))
  const recent = events.filter(e => e.event_date && e.event_date < today).sort((a, b) => b.event_date.localeCompare(a.event_date))
  return <>
    <PilotBanner settings={d.settings} />
    <div className="in-stats">
      <div><span>Mã đang theo dõi</span><b>{rows.length}</b></div>
      <div><span>Mã đã có dữ liệu</span><b>{runs.length}</b><small>{rows.length - runs.length ? `${rows.length - runs.length} mã chưa có gói` : 'đủ'}</small></div>
      <div><span>Phiên hôm nay</span><b>{runs.filter(r => r.check_status && String(r.created_at).slice(0, 10) === today).length}</b><small>{runs.some(r => !r.check_status) ? 'có mã chỉ có dữ liệu nền' : ''}</small></div>
      <div><span>Sự kiện đang theo dõi</span><b>{events.length}</b><small>{upcoming.length} sắp tới</small></div>
    </div>
    <section className="in-section">
      <div className="in-section-head"><h2>Các mã đang theo dõi</h2><span className="in-muted">{rows.length} mã</span></div>
      <div className="in-grid">{rows.map(r => <TickerCard key={r.ticker} r={r} admin={!!d.settings?.publish_policy} />)}</div>
      {d.settings?.publish_policy && <p className="in-note">Sandbox là dữ liệu lịch sử Research gửi để dựng thử, không phải phiên mới và không bao giờ được xuất bản. Mã chưa có lịch chạy không bị tính là quá hạn.</p>}
    </section>
    <div className="in-two">
      <section className="in-card"><h2>Sắp tới</h2><EventList list={upcoming.slice(0, 8)} empty="Chưa có sự kiện nào được hẹn." /></section>
      <section className="in-card"><h2>Đã diễn ra gần đây</h2><EventList list={recent.slice(0, 8)} empty="Chưa có sự kiện nào." /></section>
    </div>
  </>
}

function TickerCard({ r, admin }) {
  const L = r.latest
  // Thành viên chỉ cần biết lượt cập nhật tới; trạng thái giao nhận (quá hạn, chờ…) là thông tin vận hành cho admin.
  const n = v => v ?? '—'
  return <article className="in-tcard">
    <header className="in-tcard-top">
      <a href={intelHref(r.ticker)} className="in-tcard-ticker">{r.ticker}</a>
      <span className="in-tcard-tpl">{TEMPLATE[r.template] || r.template}</span>
    </header>
    <div className="in-chips">
      {L ? <>
        {L.sandbox && <span className="in-chip warn" title="Gói dữ liệu lịch sử để dựng thử, không xuất bản được">Sandbox</span>}
        <Chip v={L.check_status} map={CHECK} fallback={DATA_STATUS[L.data_status] ? 'Dữ liệu nền' : 'Chưa kiểm tra'} />
        {!L.sandbox && <Chip v={L.state} map={STATE} />}
        <Chip v={L.priority} map={PRIORITY} />
        {L.auto_unconfirmed && <span className="in-chip warn" title="Xuất bản tự động theo chính sách, người duyệt chưa xác nhận">Tự động · chưa xác nhận</span>}
      </> : <span className="in-chip muted">{admin ? 'Chưa có gói nào' : 'Chưa có bản cập nhật'}</span>}
    </div>
    <p className="in-tcard-sum">{L?.summary || <span className="in-muted">Chưa có tóm tắt.</span>}</p>
    <dl className="in-tcard-nums">
      <div><dt>Sự kiện</dt><dd>{n(L?.counts?.events)}</dd></div>
      <div><dt>Giả thuyết</dt><dd>{n(L?.counts?.hypotheses)}</dd></div>
      <div><dt>Theo dõi</dt><dd>{n(L?.counts?.watch)}</dd></div>
    </dl>
    <footer className="in-tcard-foot">
      <span>Dữ liệu đến <b>{L ? dateVi(L.cutoff) : '—'}</b></span>
      <span>{admin && <Chip v={r.schedule?.state} map={SCHED} />}{r.schedule?.next ? <span className="in-muted">{admin ? 'lượt tới' : 'Cập nhật tiếp'} {dateTimeVi(r.schedule.next)}</span> : !admin && <span className="in-muted">Chưa có lịch cập nhật</span>}</span>
    </footer>
    <a href={intelHref(r.ticker)} className="in-tcard-go">Xem chi tiết {r.ticker} →</a>
  </article>
}

function EventList({ list, empty }) {
  if (!list.length) return <p className="in-muted">{empty}</p>
  return <ol className="in-events">{list.map(e => <li key={`${e.event_key}-${e.ticker}`}>
    <span className="in-when">{eventWhen(e)}</span>
    <div><a href={intelHref(e.ticker)} className="in-ticker sm">{e.ticker}</a> <b>{e.title}</b>
      {e.reference_value !== null && e.reference_value !== undefined && <span className="in-muted"> · {fmtNum(e.reference_value, e.unit)} {unitShort(e.unit)}</span>}
      {e.next_check && <small className="in-block in-muted">Kiểm tra tiếp: {e.next_check}</small>}</div>
  </li>)}</ol>
}

/* ---------- Tab theo mã ---------- */

const VIEWS = [['tom-tat', 'Tóm tắt'], ['su-kien', 'Sự kiện'], ['gia-thuyet', 'Giả thuyết & theo dõi'], ['chi-tieu', 'Chỉ tiêu'], ['nguon', 'Nguồn & độ phủ']]

export default function IntelTab({ item }) {
  const st = useIntel('ticker', { ticker: item.ticker }, [item.ticker])
  const [view, setView] = useState('tom-tat')
  if (st.loading) return <p className="in-muted in-wait">Đang tải Intelligence…</p>
  if (st.error) return <Locked error={st.error} what={`Intelligence ${item.ticker}`} />
  const d = st.data
  if (!d.run) return <section className="in-locked"><h2>Chưa có dữ liệu Intelligence cho {item.ticker}</h2>
    <p>{d.profile ? 'Mã này đã nằm trong danh sách theo dõi nhưng chưa nhận gói nào từ AI Research.' : 'Mã này chưa nằm trong danh sách theo dõi Intelligence.'}</p>
    <p><a href="/intelligence">Xem tất cả mã đang theo dõi →</a></p></section>
  return <div className="in-tab">
    <RunHeader d={d} />
    <nav className="in-views" aria-label="Phần Intelligence">{VIEWS.map(([id, t]) => <button key={id} type="button" className={view === id ? 'on' : ''} aria-pressed={view === id} onClick={() => setView(id)}>
      {t}{id === 'su-kien' && <small>{d.events.length}</small>}{id === 'gia-thuyet' && <small>{d.hypotheses.length + d.watch.length}</small>}{id === 'chi-tieu' && <small>{d.observations.length}</small>}{id === 'nguon' && <small>{d.evidence.length}</small>}
    </button>)}</nav>
    {view === 'tom-tat' && <Summary d={d} go={setView} />}
    {view === 'su-kien' && <Events list={d.events} />}
    {view === 'gia-thuyet' && <Hypotheses hyp={d.hypotheses} watch={d.watch} />}
    {view === 'chi-tieu' && <Observations list={d.observations} />}
    {view === 'nguon' && <Sources d={d} />}
  </div>
}

function RunHeader({ d }) {
  const r = d.run
  const ri = r.research_impact || {}
  return <section className="in-runhead">
    <div className="in-runhead-top">
      <div>
        <div className="in-kicker">Intelligence · {TEMPLATE[d.profile?.template] || d.profile?.template || 'Chung'}</div>
        <h2>{r.summary || `Phiên mới nhất của ${d.ticker}`}</h2>
      </div>
      <a className="in-hub-link" href="/intelligence">Tất cả mã →</a>
    </div>
    {r.sandbox && <p className="in-banner"><b>SANDBOX</b>Dữ liệu nền lịch sử Research gửi để dựng thử, chưa xác nhận phiên hôm nay. Chỉ quản trị viên xem, không xuất bản được.</p>}
    <dl className="in-facts">
      <div><dt>Dữ liệu đến</dt><dd>{dateVi(r.cutoff)}</dd></div>
      <div><dt>Kết quả kiểm tra</dt><dd><Chip v={r.check_status} map={CHECK} fallback={DATA_STATUS[r.data_status] ? 'Dữ liệu nền lịch sử' : 'Chưa có'} /></dd></div>
      <div><dt>Ưu tiên</dt><dd><Chip v={r.priority} map={PRIORITY} fallback="Chưa xếp" /></dd></div>
      <div><dt>Trạng thái</dt><dd>{r.sandbox ? <span className="in-chip warn">Sandbox · chỉ dựng thử</span> : <Chip v={r.state} map={STATE} />}<AutoChip run={r} /></dd></div>
      <div><dt>Lịch chạy</dt><dd><Chip v={d.schedule?.state} map={SCHED} /></dd></div>
      <div><dt>Ảnh hưởng tới hồ sơ gốc</dt><dd>{IMPACT[ri.action] || (ri.action ? human(ri.action) : '—')}{ri.canonical_change === false && <small className="in-block in-muted">Không đổi FV/Scorecard</small>}</dd></div>
    </dl>
  </section>
}

function Summary({ d, go }) {
  const r = d.run
  const gaps = r.coverage?.material_gaps || []
  const nulls = d.observations.filter(o => o.value === null).length
  const today = todayIso()
  const next = d.events.filter(e => (e.event_date && e.event_date >= today) || (!e.event_date && e.event_window))
    .sort((a, b) => String(a.event_date || a.event_window).localeCompare(String(b.event_date || b.event_window))).slice(0, 5)
  return <div className="in-sum">
    <div className="in-sum-main">
      {r.brief_md ? <article className="in-brief"><NarrativeBody text={r.brief_md} /></article> : <p className="in-muted">Phiên này không kèm bản tóm tắt.</p>}
      {r.detail_md && <details className="in-detail"><summary>Đọc bản chi tiết của phiên</summary><NarrativeBody text={r.detail_md} /></details>}
    </div>
    <aside className="in-sum-side">
      <section className="in-card"><h3>Sắp tới</h3>
        {next.length ? <ol className="in-events compact">{next.map(e => <li key={e.event_key}><span className="in-when">{eventWhen(e)}</span><div><b>{e.title}</b></div></li>)}</ol> : <p className="in-muted">Không có sự kiện hẹn trước.</p>}
        <button type="button" className="in-link" onClick={() => go('su-kien')}>Tất cả {d.events.length} sự kiện →</button></section>
      <section className="in-card"><h3>Điểm còn thiếu</h3>
        {gaps.length ? <ul className="in-gaps">{gaps.map((g, i) => <li key={i}>{g}</li>)}</ul> : <p className="in-muted">Phiên không ghi khoảng trống trọng yếu.</p>}
        {nulls > 0 && <p className="in-note">{nulls} chỉ tiêu chưa có số (để trống, không tính là 0).</p>}</section>
    </aside>
  </div>
}

function Events({ list }) {
  const [theme, setTheme] = useState('')
  const themes = [...new Set(list.map(e => e.theme).filter(Boolean))]
  const shown = theme ? list.filter(e => e.theme === theme) : list
  if (!list.length) return <p className="in-muted">Phiên này không ghi sự kiện nào.</p>
  return <section className="in-card">
    {themes.length > 1 && <div className="in-filter"><button type="button" className={!theme ? 'on' : ''} onClick={() => setTheme('')}>Tất cả</button>
      {themes.map(t => <button key={t} type="button" className={theme === t ? 'on' : ''} onClick={() => setTheme(t)}>{THEME[t] || human(t)}</button>)}</div>}
    <div className="in-table-wrap"><table className="in-table">
      <thead><tr><th>Thời điểm</th><th>Sự kiện</th><th className="num">Giá trị tham chiếu</th><th>Trạng thái</th><th>Tác động / kiểm tra tiếp</th><th>Giả thuyết</th><th>Nguồn</th></tr></thead>
      <tbody>{shown.map(e => <tr key={e.event_key}>
        <td className="nowrap">{eventWhen(e)}{e.published_on && <small className="in-block in-muted">Công bố {dateVi(e.published_on)}</small>}</td>
        <td><b>{e.title}</b>{e.theme && <small className="in-block in-muted">{THEME[e.theme] || human(e.theme)}</small>}</td>
        <td className="num nowrap">{e.reference_value !== null && e.reference_value !== undefined ? <>{fmtNum(e.reference_value, e.unit)} <small>{unitShort(e.unit)}</small></> : '—'}</td>
        <td><span className="in-chip muted">{human(e.status)}</span></td>
        <td>{e.impact && <div>{e.impact}</div>}{e.counterevidence && <small className="in-block in-muted">Phản chứng: {e.counterevidence}</small>}{e.next_check && <small className="in-block">Kiểm tra tiếp: {e.next_check}</small>}{!e.impact && !e.next_check && '—'}</td>
        <td className="nowrap">{(e.hypothesis_keys || []).join(', ') || '—'}</td>
        <td className="nowrap in-muted">{(e.source_refs || []).join(', ') || '—'}</td>
      </tr>)}</tbody>
    </table></div>
  </section>
}

function Hypotheses({ hyp, watch }) {
  return <div className="in-two">
    <section className="in-card"><h3>Giả thuyết đang theo dõi</h3>
      {hyp.length ? <ul className="in-hyps">{hyp.map(h => <li key={h.hyp_key}>
        <div className="in-hyp-top"><span className="in-key">{h.hyp_key}</span><span className="in-chip muted">{human(h.status)}</span></div>
        <p>{h.statement}</p>
        {Array.isArray(h.invalidation) && h.invalidation.length > 0 && <><small className="in-muted">Điều kiện xem lại / bác bỏ:</small><ul>{h.invalidation.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
        {h.evidence_refs?.length > 0 && <small className="in-muted">Nguồn: {h.evidence_refs.join(', ')}</small>}
      </li>)}</ul> : <p className="in-muted">Chưa có giả thuyết.</p>}
    </section>
    <section className="in-card"><h3>Lịch theo dõi</h3>
      {watch.length ? <div className="in-table-wrap"><table className="in-table">
        <thead><tr><th>Theo dõi</th><th>Ngưỡng / bằng chứng cần</th><th>Hành động</th><th>Hạn</th></tr></thead>
        <tbody>{watch.map((w, i) => <tr key={i}>
          <td><b>{w.metric}</b>{w.status && <small className="in-block in-muted">{human(w.status)}</small>}</td>
          <td>{w.threshold || w.required_evidence || '—'}{w.threshold && w.required_evidence && <small className="in-block in-muted">{w.required_evidence}</small>}</td>
          <td>{w.action || '—'}</td>
          <td className="nowrap">{w.review_date ? dateVi(w.review_date) : <span className="in-muted">Chưa hẹn</span>}</td>
        </tr>)}</tbody>
      </table></div> : <p className="in-muted">Chưa có mục theo dõi.</p>}
    </section>
  </div>
}

function Observations({ list }) {
  const [q, setQ] = useState('')
  const [onlyNull, setOnlyNull] = useState(false)
  const [more, setMore] = useState(false)
  const fold = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase()
  const shown = useMemo(() => list.filter(o => (!onlyNull || o.value === null) && (!q || fold(`${o.label} ${o.period} ${o.metric_key}`).includes(fold(q)))), [list, q, onlyNull])
  const nulls = list.filter(o => o.value === null).length
  const unmapped = list.filter(o => o.metric_key && !/^[A-Z][A-Z0-9_]{2,60}$/.test(o.metric_key)).length
  // Phạm vi lặp lại ở đa số dòng: ghi một lần trên bảng, chỉ hiện ở dòng có phạm vi khác.
  const common = useMemo(() => { const c = {}; list.forEach(o => { if (o.scope) c[o.scope] = (c[o.scope] || 0) + 1 }); const top = Object.entries(c).sort((a, b) => b[1] - a[1])[0]; return top && top[1] > 1 ? top[0] : null }, [list])
  if (!list.length) return <p className="in-muted">Phiên này không kèm chỉ tiêu.</p>
  const rows = more ? shown : shown.slice(0, 40)
  return <section className="in-card">
    <div className="in-obs-bar">
      <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Lọc theo tên chỉ tiêu hoặc kỳ…" aria-label="Lọc chỉ tiêu" />
      <label><input type="checkbox" checked={onlyNull} onChange={e => setOnlyNull(e.target.checked)} /> Chỉ ô chưa có số ({nulls})</label>
    </div>
    {common && <p className="in-note">Phạm vi chung: {common}</p>}
    {unmapped > 0 && <p className="in-note">{unmapped}/{list.length} chỉ tiêu đang dùng mã tạm của Research, chưa khớp Metric Registry. Chỉ hiện dạng bảng, chưa nối chuỗi hay vẽ biểu đồ.</p>}
    <div className="in-table-wrap"><table className="in-table">
      <thead><tr><th>Chỉ tiêu</th><th>Kỳ</th><th className="num">Giá trị</th><th>Đơn vị</th><th>Xác minh</th><th>Nguồn</th></tr></thead>
      <tbody>{rows.map((o, i) => <tr key={o.key || i} className={o.value === null ? 'in-null' : ''}>
        <td><b>{o.label}</b>{o.scope && o.scope !== common && <small className="in-block in-muted" title={o.scope}>{o.scope.length > 90 ? o.scope.slice(0, 88) + '…' : o.scope}</small>}</td>
        <td className="nowrap">{o.period || '—'}</td>
        <td className="num nowrap">{o.value === null ? <span title={o.null_reason || 'Chưa có số'}>— <small>chưa có số</small></span> : fmtNum(o.value, o.unit)}</td>
        <td className="nowrap">{unitShort(o.unit)}</td>
        <td><small>{VERIF[o.verification] || human(o.verification) || '—'}</small></td>
        <td className="nowrap in-muted">{o.source_refs.join(', ') || '—'}</td>
      </tr>)}</tbody>
    </table></div>
    {shown.length > 40 && <button type="button" className="in-link" onClick={() => setMore(m => !m)}>{more ? 'Thu gọn' : `Xem cả ${shown.length} dòng`}</button>}
  </section>
}

function Sources({ d }) {
  const r = d.run
  const cov = r.coverage || {}
  return <div className="in-two">
    <section className="in-card"><h3>Nguồn của phiên</h3>
      <ul className="in-sources">{d.evidence.map(e => <li key={e.source_key}>
        <span className="in-key">{e.source_key}</span>
        <div><b>{e.label || '—'}</b>
          <small className="in-block in-muted">{[e.tier ? `Cấp ${e.tier}` : null, e.published_on ? `công bố ${dateVi(e.published_on)}` : null, VERIF[e.status] || (e.status ? human(e.status) : null)].filter(Boolean).join(' · ')}</small>
          {e.locator && <small className="in-block in-loc">{e.locator}</small>}
          {e.internal && <small className="in-block in-muted">Bản lưu trong kho tài liệu nội bộ</small>}</div>
      </li>)}</ul>
    </section>
    <section className="in-card"><h3>Độ phủ và lịch sử kiểm tra</h3>
      {cov.scope && <p>{cov.scope}</p>}
      <dl className="in-cov">
        <div><dt>Dự kiến</dt><dd>{cov.planned ?? '—'}</dd></div><div><dt>Đã thử</dt><dd>{cov.attempted ?? '—'}</dd></div><div><dt>Thành công</dt><dd>{cov.successful ?? '—'}</dd></div>
      </dl>
      {(r.historical_checks || []).length > 0 && <><h4>Các lần kiểm tra trước</h4><ul className="in-gaps">{r.historical_checks.map((c, i) => <li key={i}>
        <b>{c.edition || dateVi(c.date)}</b> · {human(c.status)}{c.scope ? ` · ${c.scope}` : ''}{c.archive_coverage ? ` · ${c.archive_coverage}` : ''}</li>)}</ul></>}
      {d.runs?.length > 0 && <><h4>Các phiên đã nhận</h4><ul className="in-gaps">{d.runs.map(x => <li key={x.run_id}>
        {dateTimeVi(x.created_at)} · <Chip v={x.state} map={STATE} />{x.sandbox && <span className="in-chip warn">Sandbox</span>} <small className="in-muted">{x.run_key}</small></li>)}</ul></>}
    </section>
  </div>
}
