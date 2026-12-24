// Admin › Intelligence (lệnh Founder 13b, 24/12/2026): phần máy của Intelligence hằng ngày. Chỉ admin thấy.
// - Phiên hằng ngày: bản đọc nhanh gói DAILY do Research (ChatGPT) chấm, theo ngày và mã, lọc P0–P3, tác động xếp theo giả thuyết.
// - Tờ dữ liệu: tờ website xuất cho Research lúc 17:30 (công bố mới, giá đóng cửa, trạng thái nguồn); lịch chỉ Founder bật/tắt.
// Website không chấm tác động, không tự đăng. Xuất bản vẫn theo chính sách hiện hành (MANUAL_PILOT) ở mục Hộp nhận.
import React, { useEffect, useState } from 'react'
import { intelApi, Chip, STATE, dateVi, dateTimeVi } from './intelligence.jsx'
import { toast, toastError } from './adminToast.jsx'

const collectApi = (action, body) => intelApi(action, body, 'intel-collect')
const msg = e => ({ not_founder: 'Chỉ tài khoản Founder được làm thao tác này.', reason_required: 'Cần ghi lý do.', not_admin: 'Tài khoản này không có quyền admin.' }[e?.message] || e?.message || String(e))
const PRI_CLS = { P0: 'warn', P1: 'warn', P2: '', P3: 'muted' }
const DIR = { positive: ['Tích cực', 'ok'], negative: ['Tiêu cực', 'warn'], mixed: ['Hai chiều', ''], unclear: ['Chưa rõ', 'muted'] }
const vnToday = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)

export function DailyBoard() {
  const [f, setF] = useState({ date: '', ticker: '', priority: '', include_sandbox: true })
  const [b, setB] = useState(null)
  const [err, setErr] = useState('')
  const [open, setOpen] = useState({})
  useEffect(() => {
    let on = true
    intelApi('daily_board', { date: f.date || null, ticker: f.ticker || null, priority: f.priority || null, include_sandbox: f.include_sandbox })
      .then(x => on && (setB(x), setErr(''))).catch(e => on && setErr(msg(e)))
    return () => { on = false }
  }, [f.date, f.ticker, f.priority, f.include_sandbox])
  if (err) return <p className="error">Không tải được phiên hằng ngày: {err}</p>
  if (!b) return <p className="muted">Đang tải…</p>
  const byDay = {}
  for (const r of b.runs) (byDay[r.cutoff || '—'] ||= []).push(r)
  return <>
    <p className="muted">Gói <b>DAILY</b> do Research chấm tác động, website chỉ nhận, lưu và hiện. Mỗi mã một bản đọc nhanh theo ngày dữ liệu (cutoff); tác động xếp theo giả thuyết của gói <b>THESIS</b> gần nhất. Chỉ admin xem; xuất bản vẫn duyệt tay ở mục Hộp nhận. Gói từ <code>_SANDBOX</code> mang nhãn sandbox và không bao giờ xuất bản được.</p>
    <section className="in-card in-form">
      <label>Ngày <select value={f.date} onChange={e => setF(x => ({ ...x, date: e.target.value }))}><option value="">Mọi ngày</option>{b.dates.map(d => <option key={d} value={d}>{dateVi(d)}</option>)}</select></label>
      <label>Mã <select value={f.ticker} onChange={e => setF(x => ({ ...x, ticker: e.target.value }))}><option value="">Tất cả</option>{['MBB', 'TCB', 'PNJ', 'FPT', 'NVL'].map(x => <option key={x}>{x}</option>)}</select></label>
      <label>Mức <select value={f.priority} onChange={e => setF(x => ({ ...x, priority: e.target.value }))}><option value="">P0–P3</option>{['P0', 'P1', 'P2', 'P3'].map(x => <option key={x}>{x}</option>)}</select></label>
      <label className="check"><input type="checkbox" checked={f.include_sandbox} onChange={e => setF(x => ({ ...x, include_sandbox: e.target.checked }))} /> Gồm gói sandbox</label>
    </section>
    {!b.runs.length ? <p className="muted">Chưa có phiên DAILY nào khớp bộ lọc.</p> : Object.keys(byDay).sort().reverse().map(day => <section key={day} className="in-card">
      <h3>{day === '—' ? 'Không ghi ngày' : dateVi(day)}</h3>
      {byDay[day].map(r => <article key={r.run_id} className="in-daily">
        <header>
          <b>{r.ticker}</b> <span className={`in-chip ${PRI_CLS[r.priority] || ''}`}>{r.priority || '—'}</span>
          {r.material_change && <span className="in-chip warn">Thay đổi trọng yếu</span>}
          {r.sandbox && <span className="in-chip muted">sandbox</span>}
          <Chip map={STATE} v={r.state} /> <small className="muted">{r.data_status || 'chưa ghi trạng thái dữ liệu'} · nhận {dateTimeVi(r.created_at)} · <code>{r.run_key}</code></small>
        </header>
        {r.summary && <p>{r.summary}</p>}
        {r.brief_md && <details><summary>Bản đọc nhanh</summary><pre className="in-pre">{r.brief_md}</pre></details>}
        <button type="button" className="button secondary small" onClick={() => setOpen(o => ({ ...o, [r.run_id]: !o[r.run_id] }))}>{open[r.run_id] ? 'Ẩn tác động' : `Tác động theo giả thuyết (${r.by_hypothesis.reduce((a, h) => a + h.impacts.length, 0)})`}</button>
        {open[r.run_id] && <div className="in-hyps">
          {r.by_hypothesis.map(h => <div key={h.hyp_key} className="in-hyp">
            <p><b>{h.hyp_key}</b>{h.statement && <> · {h.statement}</>}{h.update && <> <span className="in-chip">{h.update.status}</span>{h.update.reason && <small className="muted"> {h.update.reason}</small>}</>}</p>
            {!h.impacts.length ? <p className="muted"><small>Không có tác động trong phiên này.</small></p> : <div className="in-table-wrap"><table className="in-table"><thead><tr><th>Sự kiện</th><th>Chiều</th><th>Tác động</th><th>Cơ chế</th><th>Độ tin</th><th>Phản chứng</th><th>Kiểm tiếp</th></tr></thead>
              <tbody>{h.impacts.map((x, i) => <tr key={i}>
                <td>{x.intel_events?.title}<div><small className="muted">{x.intel_events?.event_date || ''} {x.intel_events?.source_tier ? `· nguồn ${x.intel_events.source_tier}` : ''}</small></div>{(x.intel_events?.source_refs || []).filter(u => /^https?:\/\//.test(u)).map(u => <div key={u}><small><a href={u} target="_blank" rel="noreferrer">link gốc</a></small></div>)}</td>
                <td><span className={`in-chip ${(DIR[x.direction] || [])[1] || ''}`}>{(DIR[x.direction] || [x.direction])[0]}</span></td>
                <td><small>{x.impact}</small></td><td><small>{x.mechanism}</small></td><td><small>{x.confidence}</small></td><td><small>{x.counterevidence}</small></td><td><small>{x.next_check}{x.metric_id ? ` (${x.metric_id})` : ''}</small></td>
              </tr>)}</tbody></table></div>}
          </div>)}
          {r.watch_updates.length > 0 && <div className="in-table-wrap"><table className="in-table"><thead><tr><th>Chỉ tiêu theo dõi</th><th>Giá trị</th><th>Kỳ</th><th>Vượt ngưỡng</th></tr></thead>
            <tbody>{r.watch_updates.map((w, i) => <tr key={i}><td>{w.metric} <small className="muted">{w.metric_id}</small></td><td>{w.observed_value ?? '—'}</td><td>{w.period || '—'}</td><td>{w.breached == null ? '—' : w.breached ? <span className="in-chip warn">Có</span> : 'Không'}</td></tr>)}</tbody></table></div>}
        </div>}
      </article>)}
    </section>)}
  </>
}

export function DailySheets() {
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () => collectApi('sheets').then(x => { setD(x); setErr('') }).catch(e => setErr(msg(e)))
  useEffect(() => { load() }, [])
  const runNow = async () => {
    if (!window.confirm('Chạy thử tờ dữ liệu ngay? Máy thu tin một lượt, lấy giá đóng cửa, rồi ghi một tệp INTEL_DAILY_SHEET lên Cloud 2 / 04_SYNC_REPORTS.')) return
    setBusy(true)
    try { const r = await collectApi('sheet'); toast(`Tờ #${r.sheet_id}: ${r.status}, ${r.counts?.disclosures_new ?? 0} công bố mới.`); load() } catch (e) { toastError(msg(e)) } finally { setBusy(false) }
  }
  const toggle = async () => {
    const on = !d.sheet_daily_enabled
    const reason = window.prompt(`${on ? 'BẬT' : 'TẮT'} lịch xuất tờ dữ liệu (17:30 giờ VN, thứ Hai–thứ Sáu)? Chỉ tài khoản Founder.\n\nLý do (bắt buộc, ghi nhật ký):`)
    if (!reason || !reason.trim()) return
    try { await collectApi('sheet_daily', { on, reason: reason.trim() }); toast(on ? 'Đã bật lịch tờ dữ liệu.' : 'Đã tắt lịch tờ dữ liệu.'); load() } catch (e) { toastError(msg(e)) }
  }
  if (err) return <p className="error">Không tải được tờ dữ liệu: {err}</p>
  if (!d) return <p className="muted">Đang tải…</p>
  const m = d.daily_missing || {}
  return <>
    <p className="muted">Tờ dữ liệu hằng ngày cho Research (MBB, TCB, PNJ, FPT, NVL): công bố mới từ mốc trước (HOSE, BCTC trên HOSE, trang quan hệ cổ đông; HNX, VSDC, UBCKNN chỉ kiểm truy cập), giá đóng cửa và khối lượng, trạng thái từng nguồn. Chỉ tiêu đề, ngày, link, tóm tắt ngắn; không chép toàn văn. Tệp ghi vào Cloud 2 / 04_SYNC_REPORTS.</p>
    <section className="in-card in-form">
      <button className="button" disabled={busy} onClick={runNow}>{busy ? 'Đang chạy…' : 'Chạy thử ngay'}</button>
      <button className="button secondary" onClick={toggle}>{d.sheet_daily_enabled ? 'Tắt lịch 17:30 (Founder)' : 'Bật lịch 17:30 (Founder)'}</button>
      <p className="wide muted"><small>Lịch tờ dữ liệu: <b>{d.sheet_daily_enabled ? 'đang bật' : 'đang tắt'}</b> (cron <code>invstock-intel-daily-sheet</code>, 17:30 giờ VN, thứ Hai–thứ Sáu). Tắt nhanh bằng SQL: <code>select cron.unschedule('invstock-intel-daily-sheet');</code></small></p>
      <p className="wide"><small>Gói DAILY ngày {m.date_vn ? dateVi(m.date_vn) : '—'}: dự kiến {m.expected_vn || '—'}, chờ thêm {m.grace_minutes ?? '—'} phút. Đã nhận: {(m.received || []).join(', ') || 'chưa có'}.
        {m.checked ? (m.missing?.length ? <> <span className="in-chip warn">Thiếu {m.missing.join(', ')}</span> (đã ghi vào SITE_STATUS; không chạy bù)</> : ' Đủ gói.') : ' Chưa đến giờ kiểm hoặc lịch đang tắt.'}</small></p>
    </section>
    {!d.sheets.length ? <p className="muted">Chưa có tờ dữ liệu nào.</p> : <div className="in-table-wrap"><table className="in-table">
      <thead><tr><th>#</th><th>Lúc</th><th>Mốc</th><th>Trạng thái</th><th>Công bố mới</th><th>Nguồn</th><th>Tệp</th></tr></thead>
      <tbody>{d.sheets.map(s => <tr key={s.sheet_id}>
        <td>{s.sheet_id}</td><td className="nowrap">{dateTimeVi(s.started_at)}<div><small className="muted">{s.trigger === 'cron' ? 'tự động' : 'chạy tay'}</small></div></td>
        <td><small>{dateTimeVi(s.mark_from)} → {dateTimeVi(s.mark_to)}</small></td>
        <td><span className={`in-chip ${s.status === 'ok' ? 'ok' : s.status === 'running' ? '' : 'warn'}`}>{s.status}</span>{s.error && <div><small className="error">{s.error}</small></div>}</td>
        <td><small>{s.counts ? Object.entries(s.counts.by_ticker || {}).map(([t, n]) => `${t} ${n}`).join(', ') : '—'}</small></td>
        <td><small>{(s.sources || []).map(x => <span key={x.source} className={`in-chip ${x.ok ? 'ok' : x.probe_only ? 'muted' : 'warn'}`} title={x.note || x.error || ''}>{x.source}{x.ok ? '' : ': lỗi'}</span>)}</small></td>
        <td><small>{s.file_name || '—'}</small></td>
      </tr>)}</tbody></table></div>}
  </>
}
