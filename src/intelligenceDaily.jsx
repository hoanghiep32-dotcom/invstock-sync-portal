// Admin › Intelligence (lệnh Founder 13b, 24/12/2026): phần máy của Intelligence hằng ngày. Chỉ admin thấy.
// - Phiên hằng ngày: bản đọc nhanh gói DAILY do Research (ChatGPT) chấm, theo ngày và mã, lọc P0–P3, tác động xếp theo giả thuyết.
// - Tờ dữ liệu: bản tin INTEL_DISCLOSURES của máy thu 18:30 (bổ sung 13b: công bố mới, giá đóng cửa, khối lượng, trạng thái nguồn).
// Website không chấm tác động, không tự đăng. Xuất bản vẫn theo chính sách hiện hành (MANUAL_PILOT) ở mục Hộp nhận.
import React, { useEffect, useState } from 'react'
import { intelApi, Chip, STATE, dateVi, dateTimeVi } from './intelligence.jsx'

const collectApi = (action, body) => intelApi(action, body, 'intel-collect')
const msg = e => ({ not_founder: 'Chỉ tài khoản Founder được làm thao tác này.', reason_required: 'Cần ghi lý do.', not_admin: 'Tài khoản này không có quyền admin.' }[e?.message] || e?.message || String(e))
const PRI_CLS = { P0: 'warn', P1: 'warn', P2: '', P3: 'muted' }
const DIR = { positive: ['Tích cực', 'ok'], negative: ['Tiêu cực', 'warn'], mixed: ['Hai chiều', ''], unclear: ['Chưa rõ', 'muted'] }
const BASIS = { research_sent: 'do Research gửi', research_sent_metric_not_active: 'do Research gửi; chỉ tiêu chưa active, website không tính', not_sent: 'Research chưa gửi' }
const RegStatus = ({ m }) => { const e = Object.entries(m || {}); return e.length ? <small>{e.map(([k, v]) => <span key={k} className={`in-chip ${v === 'active' ? 'ok' : 'warn'}`} title={k}>{k}: {v}</span>)}</small> : <small className="muted">—</small> }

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
    <ThesisBaselines />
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
          {r.watch_updates.length > 0 && <div className="in-table-wrap"><table className="in-table"><thead><tr><th>Ngưỡng theo dõi</th><th>Giá trị Research gửi</th><th>Kỳ</th><th>Vượt ngưỡng (Research)</th><th>Registry</th></tr></thead>
            <tbody>{r.watch_updates.map((w, i) => <tr key={i}><td><code>{w.watch_key}</code> {w.metric} <small className="muted">{w.metric_id}{w.hyp_key ? ` · ${w.hyp_key}` : ''}</small>
              {w.needs_review && <div><span className="in-chip warn">Cần người xét</span> <small className="muted">{(w.review_reasons || []).join('; ')}</small></div>}</td>
              <td>{w.observed_value ?? '—'}</td><td>{w.period || '—'}</td>
              <td>{w.breached == null ? '—' : w.breached ? <span className="in-chip warn">Có</span> : 'Không'}<div><small className="muted">{BASIS[w.breached_basis] || ''}</small></div></td>
              <td><RegStatus m={w.registry_status} /></td></tr>)}</tbody></table></div>}
          {r.thesis_run?.watchlist?.length > 0 && <details><summary>Ngưỡng trong THESIS gần nhất ({r.thesis_run.watchlist.length})</summary>
            <div className="in-table-wrap"><table className="in-table"><thead><tr><th>watch_key</th><th>Chỉ tiêu</th><th>So sánh</th><th>Kỳ · xét lại</th><th>Registry</th></tr></thead>
              <tbody>{r.thesis_run.watchlist.map(w => <tr key={w.watch_key}><td><code>{w.watch_key}</code><div><small className="muted">{w.hyp_key} · {w.origin || '—'}</small></div></td>
                <td>{w.metric}<div><small className="muted">{[w.metric_id, ...(w.metric_ids || []), ...(w.input_metric_ids || [])].filter(Boolean).join(', ')}</small></div></td>
                <td><small>{w.comparison?.logic}: {(w.comparison?.tests || []).map((t, j) => <span key={j}>{j ? ' · ' : ''}{t.indicator} {String(t.operator ?? '')} {JSON.stringify(t.value)}{t.unit ? ` ${t.unit}` : ''}</span>)}</small>
                  {w.needs_review && <div><span className="in-chip warn">Cần người xét</span> <small className="muted">{(w.review_reasons || []).join('; ')}</small></div>}</td>
                <td><small>{w.period || '—'} · {w.review_date ? dateVi(w.review_date) : '—'}{w.review_date_origin ? ` (${w.review_date_origin})` : ''}</small></td>
                <td><RegStatus m={w.registry_status} /></td></tr>)}</tbody></table></div></details>}
        </div>}
      </article>)}
    </section>)}
  </>
}

// Lệnh 13c: nền luận điểm (gói THESIS thật) nhập ở trạng thái staged; Founder kích hoạt từng mã. Gói DAILY chỉ nối nền đã kích hoạt.
const BASE = { staged: ['Chờ kích hoạt', ''], active: ['Đã kích hoạt', 'ok'], superseded: ['Đã thay', 'muted'] }
function ThesisBaselines() {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const load = () => intelApi('thesis_baselines').then(x => { setRows(x.baselines); setErr('') }).catch(e => setErr(msg(e)))
  useEffect(() => { load() }, [])
  const activate = async r => {
    const reason = window.prompt(`Kích hoạt nền luận điểm ${r.package_id} cho ${r.ticker}? Chỉ tài khoản Founder. Từ đó gói DAILY của ${r.ticker} nối vào nền này.\n\nLý do (bắt buộc, ghi nhật ký):`)
    if (!reason || !reason.trim()) return
    try { await intelApi('thesis_activate', { run_id: r.run_id, reason: reason.trim() }); load() } catch (e) { window.alert(msg(e)) }
  }
  if (err) return <p className="error">Không tải được nền luận điểm: {err}</p>
  if (!rows) return null
  if (!rows.length) return <p className="muted">Chưa có nền luận điểm (gói THESIS thật) nào.</p>
  return <section className="in-card">
    <h3>Nền luận điểm</h3>
    <div className="in-table-wrap"><table className="in-table"><thead><tr><th>Mã</th><th>Gói</th><th>Trạng thái</th><th>Giả thuyết · ngưỡng</th><th></th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.run_id}>
        <td><b>{r.ticker}</b></td>
        <td><code>{r.package_id}</code>{r.provisional && <> <span className="in-chip warn" title={r.review_status || ''}>tạm thời</span></>}<div><small className="muted">nhận {dateTimeVi(r.created_at)}</small></div></td>
        <td><span className={`in-chip ${(BASE[r.baseline_state] || [])[1] || ''}`}>{(BASE[r.baseline_state] || [r.baseline_state || '—'])[0]}</span>{r.activated_at && <div><small className="muted">{dateTimeVi(r.activated_at)}</small></div>}</td>
        <td><small>{r.counts?.hypotheses ?? '—'} · {r.counts?.watch ?? '—'}{r.watch_needs_review ? <>, <span className="in-chip warn">{r.watch_needs_review} cần người xét</span></> : ''}</small></td>
        <td>{r.baseline_state === 'staged' && <button type="button" className="button small" onClick={() => activate(r)}>Kích hoạt nền luận điểm (Founder)</button>}</td>
      </tr>)}</tbody></table></div>
  </section>
}

export function DailySheets() {
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => { collectApi('sheets').then(x => { setD(x); setErr('') }).catch(e => setErr(msg(e))) }, [])
  if (err) return <p className="error">Không tải được tờ dữ liệu: {err}</p>
  if (!d) return <p className="muted">Đang tải…</p>
  const m = d.daily_missing || {}
  return <>
    <p className="muted">Tờ dữ liệu cho Research là bản tin <code>INTEL_DISCLOSURES_&lt;ngày&gt;_runNNNN.json</code> của máy thu tin hằng ngày (lịch <code>invstock-intel-collect-daily</code>, 18:30 giờ VN, thứ Hai–thứ Sáu; bật/tắt ở mục Bản tin ngày). Bản tin gồm công bố mới từ lần chạy thành công trước, giá đóng cửa và khối lượng của MBB, TCB, PNJ, FPT, NVL, trạng thái từng nguồn (HNX, VSDC, UBCKNN chỉ kiểm truy cập). Chỉ tiêu đề, ngày, link; không chép toàn văn. Tệp ghi vào Cloud 2 / 04_SYNC_REPORTS. Không có lịch 17:30 riêng.</p>
    <section className="in-card">
      <p><small>Lịch máy thu: <b>{d.daily_enabled ? 'đang bật' : 'đang tắt'}</b>. Gói DAILY ngày {m.date_vn ? dateVi(m.date_vn) : '—'}: dự kiến {m.expected_vn || '—'}, chờ thêm {m.grace_minutes ?? '—'} phút. Đã nhận: {(m.received || []).join(', ') || 'chưa có'}.
        {m.checked ? (m.missing?.length ? <> <span className="in-chip warn">Thiếu {m.missing.join(', ')}</span> (đã ghi vào SITE_STATUS; không chạy bù)</> : ' Đủ gói.') : ' Chưa đến giờ kiểm hoặc lịch đang tắt.'}</small></p>
    </section>
    {!d.runs.length ? <p className="muted">Chưa có lần chạy nào.</p> : <div className="in-table-wrap"><table className="in-table">
      <thead><tr><th>#</th><th>Lúc</th><th>Cửa sổ</th><th>Trạng thái</th><th>Tin mới</th><th>Giá đóng cửa · khối lượng</th><th>Tệp</th></tr></thead>
      <tbody>{d.runs.map(r => <tr key={r.run_id}>
        <td>{r.run_id}</td><td className="nowrap">{dateTimeVi(r.started_at)}<div><small className="muted">{r.trigger === 'cron' ? 'tự động' : 'chạy tay'}</small></div></td>
        <td><small>{r.window_from} → {r.window_to}</small></td>
        <td><span className={`in-chip ${r.status === 'ok' ? 'ok' : r.status === 'running' ? '' : 'warn'}`}>{r.status}</span>{r.error && <div><small className="error">{r.error}</small></div>}</td>
        <td>{r.items_new ?? '—'}</td>
        <td><small>{r.prices?.by_ticker ? Object.entries(r.prices.by_ticker).map(([t, p]) => <div key={t}><b>{t}</b> {p ? <>{Number(p.close).toLocaleString('vi-VN')} · {Number(p.volume).toLocaleString('vi-VN')} cp <span className="muted">({dateVi(p.trade_date)}{p.stored === false ? ', chưa lưu' : ''})</span></> : <span className="muted">không có</span>}</div>) : <span className="muted">chưa có (lần chạy trước bổ sung 13b)</span>}</small></td>
        <td><small>{r.report_file || '—'}</small></td>
      </tr>)}</tbody></table></div>}
    {d.trial_sheets?.length > 0 && <p className="muted"><small>Lịch sử: {d.trial_sheets.length} tờ chạy thử theo lệnh 13b trước bổ sung ({d.trial_sheets.map(s => s.file_name).filter(Boolean).join(', ')}); lịch 17:30 đã bỏ.</small></p>}
  </>
}
