// Admin › Số liệu: duyệt quan sát Factbook (spec Fundamental Monitor v2).
// Mỗi số ứng viên phải được đối chiếu với tài liệu gốc rồi ghi vị trí (ví dụ "S1 tr.5, bảng cân đối") mới thành "Đã xác minh"
// và hiện ở Production. Loại số phải ghi lý do. Mọi thay đổi có nhật ký (người duyệt, thời điểm, trước/sau).
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { periodLabel, fmtVal } from './factbook.jsx'
import { toast, toastError } from './adminToast.jsx'

const STATUS = { candidate: 'Chờ duyệt', verified: 'Đã xác minh', rejected: 'Đã loại' }
const GROUPS = { scale: 'Quy mô và nguồn vốn', results: 'Kết quả kinh doanh', credit: 'Chất lượng tín dụng', efficiency: 'An toàn vốn và hiệu quả' }
const SCOPE = { consolidated: 'Hợp nhất', separate: 'Riêng lẻ', research_loan_book: 'Dư nợ nghiên cứu', regulatory_consolidated_tbc: 'Theo quy định (cần kiểm tra)', proxy: 'Proxy', unknown: 'Chưa xác định' }
const GORDER = { scale: 0, results: 1, credit: 2, efficiency: 3 }
const raw = v => v === null || v === undefined ? '—' : Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 10 })

// Kiểm tra số học giữa các quan sát cùng kỳ (giúp phát hiện số chép sai trước khi xác minh).
function checks(obs) {
  const get = (id, pt, end) => obs.find(o => o.metric_id === id && o.period_type === pt && o.period_end === end && o.status !== 'rejected' && o.value !== null)
  const out = []
  const ends = [...new Set(obs.map(o => `${o.period_type}|${o.period_end}`))]
  for (const k of ends) {
    const [pt, end] = k.split('|')
    const ppop = get('BANK_PPOP', pt, end), prov = get('BANK_PROVISION_EXP', pt, end), pbt = get('BANK_PBT', pt, end)
    if (ppop && prov && pbt) out.push({ label: `PPOP − dự phòng = LNTT (${periodLabel(pt, end)})`, ok: Math.abs(ppop.value - prov.value - pbt.value) < 0.5, detail: `${raw(ppop.value)} − ${raw(prov.value)} = ${raw(ppop.value - prov.value)} · LNTT ${raw(pbt.value)}` })
    const loans = get('BANK_LOANS_RESEARCH', pt, end), g2 = get('BANK_GROUP2_AMT', pt, end), g3 = get('BANK_GROUP3_AMT', pt, end), g4 = get('BANK_GROUP4_AMT', pt, end), g5 = get('BANK_GROUP5_AMT', pt, end)
    const npl = get('BANK_NPL_RESEARCH', pt, end), cov = get('BANK_COVERAGE_RESEARCH', pt, end), llr = get('BANK_LLR', pt, end), g2p = get('BANK_GROUP2_RESEARCH', pt, end)
    const bad = g3 && g4 && g5 ? Number(g3.value) + Number(g4.value) + Number(g5.value) : null
    if (loans && bad !== null && npl) { const c = bad / loans.value * 100; out.push({ label: `NPL = nhóm 3–5 / dư nợ (${periodLabel(pt, end)})`, ok: Math.abs(c - npl.value) < 0.005, detail: `tính lại ${c.toFixed(4)}% · ghi ${Number(npl.value).toFixed(4)}%` }) }
    if (llr && bad !== null && cov) { const c = llr.value / bad * 100; out.push({ label: `Bao phủ = dự phòng / nhóm 3–5 (${periodLabel(pt, end)})`, ok: Math.abs(c - cov.value) < 0.05, detail: `tính lại ${c.toFixed(2)}% · ghi ${Number(cov.value).toFixed(2)}%` }) }
    if (loans && g2 && g2p) { const c = g2.value / loans.value * 100; out.push({ label: `Nợ nhóm 2 % = nhóm 2 / dư nợ (${periodLabel(pt, end)})`, ok: Math.abs(c - g2p.value) < 0.005, detail: `tính lại ${c.toFixed(4)}% · ghi ${Number(g2p.value).toFixed(4)}%` }) }
  }
  return out
}

export default function FactbookAdminPanel({ session, callFn }) {
  const [tickers, setTickers] = useState([])
  const [ticker, setTicker] = useState('')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [st, setSt] = useState('candidate')
  const [open, setOpen] = useState(null) // obs_id đang mở form
  const [busy, setBusy] = useState(false)

  const loadTickers = useCallback(async () => {
    const r = await callFn('lib-observations', { action: 'tickers' }, session)
    if (!r.ok) { setError(r.data.error || `Lỗi ${r.status}`); return }
    setTickers(r.data.tickers || [])
    setTicker(t => t || r.data.tickers?.[0]?.ticker || '')
  }, [session, callFn])
  const load = useCallback(async () => {
    if (!ticker) return
    setError('')
    const r = await callFn('lib-observations', { action: 'list', ticker }, session)
    if (!r.ok) { setError(r.data.error || `Lỗi ${r.status}`); return }
    setData(r.data)
  }, [ticker, session, callFn])
  useEffect(() => { loadTickers() }, [loadTickers])
  useEffect(() => { load() }, [load])

  const defs = useMemo(() => Object.fromEntries((data?.defs || []).map(d => [d.metric_id, d])), [data])
  const obs = data?.obs || []
  const counts = { candidate: 0, verified: 0, rejected: 0 }
  obs.forEach(o => { counts[o.status]++ })
  const list = obs.filter(o => st === 'all' || o.status === st)
    .sort((a, b) => (GORDER[defs[a.metric_id]?.grp] ?? 9) - (GORDER[defs[b.metric_id]?.grp] ?? 9) || (defs[a.metric_id]?.sort ?? 0) - (defs[b.metric_id]?.sort ?? 0) || a.period_end.localeCompare(b.period_end))
  const chk = useMemo(() => checks(obs), [obs])

  async function act(o, action, extra) {
    setBusy(true)
    const r = await callFn('lib-observations', { action, obs_id: o.obs_id, ...extra }, session)
    setBusy(false)
    if (!r.ok) { toastError(`Không lưu được: ${r.data.error || r.status}`); return false }
    setData(d => ({ ...d, obs: d.obs.map(x => x.obs_id === o.obs_id ? r.data.obs : x) }))
    setOpen(null)
    const name = defs[o.metric_id]?.name_vi || o.metric_id
    toast(action === 'verify' ? `Đã xác minh ${name} ${periodLabel(o.period_type, o.period_end)}.` : action === 'reject' ? `Đã loại ${name}.` : `Đã mở lại ${name}.`,
      action === 'reopen' ? {} : { undo: async () => { const u = await callFn('lib-observations', { action: 'reopen', obs_id: o.obs_id, note: 'Hoàn tác' }, session); load(); if (!u.ok) throw new Error(u.data.error || 'lỗi') } })
    loadTickers()
    return true
  }

  return <div className="fba">
    <p className="muted">Số ứng viên lấy từ bản nghiên cứu, chưa đối chiếu. Mở tài liệu gốc, kiểm đúng số, kỳ, đơn vị và phạm vi, rồi ghi vị trí để xác minh. Chỉ số đã xác minh hiện ở Production của tab 🔒 Số liệu trên hồ sơ mã.</p>
    {error && <p className="error">{error}</p>}
    <div className="filter-bar compact">
      <label htmlFor="fba-ticker">Mã</label>
      <select id="fba-ticker" value={ticker} onChange={e => setTicker(e.target.value)}>
        {tickers.map(t => <option key={t.ticker} value={t.ticker}>{t.ticker} · {t.verified}/{t.total - t.rejected} đã xác minh</option>)}
      </select>
      <div className="fba-tabs" role="group" aria-label="Trạng thái">
        {[['candidate', 'Chờ duyệt'], ['verified', 'Đã xác minh'], ['rejected', 'Đã loại'], ['all', 'Tất cả']].map(([k, t]) => <button key={k} type="button" className={st === k ? 'on' : ''} aria-pressed={st === k} onClick={() => setSt(k)}>{t}{k !== 'all' ? ` (${counts[k]})` : ` (${obs.length})`}</button>)}
      </div>
      {ticker && <a className="link-btn" href={`/co-phieu/${ticker}/so-lieu`} target="_blank" rel="noopener noreferrer">Xem Monitor ↗</a>}
    </div>
    {chk.length > 0 && <details className="fba-checks"><summary>Kiểm tra số học: {chk.filter(c => c.ok).length}/{chk.length} khớp{chk.some(c => !c.ok) ? ` · ${chk.filter(c => !c.ok).length} lệch` : ''}</summary>
      <ul>{chk.map((c, i) => <li key={i} className={c.ok ? 'ok' : 'bad'}>{c.ok ? '✓' : '✗'} {c.label} <span className="muted">{c.detail}</span></li>)}</ul>
      <p className="muted small">Khớp số học chưa phải là xác minh: hai số chép sai cùng một cách vẫn khớp nhau. Vẫn cần mở tài liệu gốc.</p></details>}
    {!data ? <p className="muted">Đang tải…</p> : !list.length ? <p className="muted">Không có số nào ở trạng thái này.</p>
      : <div className="table-wrap"><table className="fba-table">
        <thead><tr><th>Chỉ số</th><th>Kỳ</th><th className="num">Giá trị gốc</th><th>Phạm vi</th><th>Nguồn trong bản nghiên cứu</th><th>Trạng thái</th><th></th></tr></thead>
        <tbody>{list.map((o, i) => { const d = defs[o.metric_id]; const prevGrp = i > 0 ? defs[list[i - 1].metric_id]?.grp : null
          const srcs = (data.sources?.[o.record_id] || [])
          return <React.Fragment key={o.obs_id}>
            {d?.grp !== prevGrp && <tr className="grp"><th colSpan={7}>{GROUPS[d?.grp] || 'Khác'}</th></tr>}
            <tr className={`st-${o.status}`}>
              <th scope="row">{d?.name_vi || o.metric_id}<small>{o.metric_id} · ghi “{o.name_raw}”{o.preview_ok ? '' : ' · không hiện trên Monitor'}</small></th>
              <td>{periodLabel(o.period_type, o.period_end)}<small>“{o.period_raw}”</small></td>
              <td className="num"><b>{raw(o.value)}</b> <small>{o.unit}</small>{o.value === null && <small>{o.missing_reason}</small>}</td>
              <td>{SCOPE[o.scope] || o.scope}</td>
              <td>{o.source_ids.map(id => { const s = srcs.find(x => x.id === id); return <span key={id} className="fba-src">{s?.locator ? <a href={s.locator} target="_blank" rel="noopener noreferrer" title={s.title || ''}>{id} ↗</a> : <b title={s?.title || 'không thấy trong bản'}>{id}</b>}</span> })}
                {o.method && <small>{o.method}</small>}</td>
              <td><span className={`fba-st ${o.status}`}>{STATUS[o.status]}</span>{o.source_locator && <small>{o.source_locator}</small>}{o.review_note && <small>{o.review_note}</small>}</td>
              <td className="actions">{o.status === 'candidate' ? <>
                  <button type="button" className="button primary sm" disabled={busy || o.value === null} onClick={() => setOpen({ id: o.obs_id, kind: 'verify' })}>Xác minh</button>
                  <button type="button" className="link-btn" disabled={busy} onClick={() => setOpen({ id: o.obs_id, kind: 'reject' })}>Loại</button></>
                : <button type="button" className="link-btn" disabled={busy} onClick={() => act(o, 'reopen', {})}>Mở lại</button>}</td>
            </tr>
            {open?.id === o.obs_id && <tr className="fba-form-row"><td colSpan={7}><ReviewForm o={o} kind={open.kind} busy={busy} onCancel={() => setOpen(null)} onSubmit={v => act(o, open.kind, v)} /></td></tr>}
          </React.Fragment> })}</tbody>
      </table></div>}
  </div>
}

function ReviewForm({ o, kind, busy, onCancel, onSubmit }) {
  const [loc, setLoc] = useState(o.source_locator || `${o.source_ids[0] || 'S?'} tr. `)
  const [note, setNote] = useState('')
  const verify = kind === 'verify'
  const ok = verify ? loc.trim().length >= 4 && !/tr\.\s*$/.test(loc.trim()) : note.trim().length >= 3
  return <form className="fba-form" onSubmit={e => { e.preventDefault(); if (ok) onSubmit(verify ? { source_locator: loc.trim(), note: note.trim() || undefined } : { note: note.trim() }) }}>
    {verify ? <>
      <label>Vị trí trong tài liệu gốc <input autoFocus value={loc} onChange={e => setLoc(e.target.value)} placeholder="VD: S1 tr.5, bảng cân đối hợp nhất, dòng Tổng tài sản" maxLength={300} /></label>
      <p className="muted small">Xác nhận: số {raw(o.value)} {o.unit}, kỳ {periodLabel(o.period_type, o.period_end)}, phạm vi {SCOPE[o.scope]} khớp đúng tài liệu.</p>
    </> : null}
    <label>{verify ? 'Ghi chú (không bắt buộc)' : 'Lý do loại (bắt buộc)'} <input autoFocus={!verify} value={note} onChange={e => setNote(e.target.value)} maxLength={1000} placeholder={verify ? '' : 'VD: số trong BCTC là 1.615.764, lệch do làm tròn sai'} /></label>
    <div className="row"><button type="submit" className={verify ? 'button primary' : 'button danger'} disabled={!ok || busy}>{verify ? 'Xác minh số này' : 'Loại số này'}</button><button type="button" className="link-btn" onClick={onCancel}>Hủy</button></div>
  </form>
}
