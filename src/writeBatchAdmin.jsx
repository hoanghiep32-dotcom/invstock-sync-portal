// Admin › Registry › Lô ghi (reg_20, 22/12/2026): luồng ghi theo lô.
// stage → Founder duyệt đúng mã băm lô → áp vào kho chính (chỉ thêm dòng mới candidate, không đổi cờ ưu tiên) → hoàn tác theo lô.
// Mọi nút đổi trạng thái chỉ tài khoản Founder bấm được (máy chủ kiểm, database kiểm lại).
import React, { useCallback, useEffect, useState } from 'react'
import { toast, toastError } from './adminToast.jsx'

const STATUS = { staged: 'Chờ duyệt', approved: 'Đã duyệt, chưa áp', applied: 'Đã áp vào kho chính', rolled_back: 'Đã hoàn tác' }
const MATCH = { khop: ['Khớp', 'ok'], lech: ['Lệch', 'no'], moi: ['Mới', 'wait'] }
const PT = { POINT: 'Thời điểm', Q: 'Quý', YTD: 'Lũy kế', FY: 'Năm', TTM: '4 quý' }
const ERR = {
  not_founder: 'Chỉ tài khoản Founder được bấm.', sha256_mismatch: 'Mã băm lô đã đổi so với lúc xem, chưa làm gì.',
  batch_changed_since_register: 'Dòng stage của lô đã đổi sau khi đăng ký, không duyệt được.', batch_changed_since_approval: 'Lô đã đổi sau khi duyệt, không áp.',
  no_approved_registry: 'Chưa có bản Registry nào được duyệt.', nothing_to_apply: 'Lô không có dòng nào áp được.', reason_required: 'Cần lý do hoàn tác.',
}
const fmt = v => v === null || v === undefined ? '—' : Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 6 })

export default function WriteBatchPanel({ session, callFn }) {
  const [list, setList] = useState(null)
  const [sel, setSel] = useState('')
  const [pv, setPv] = useState(null)
  const [busy, setBusy] = useState(false)
  const [only, setOnly] = useState('')

  const call = useCallback(async body => {
    setBusy(true)
    const r = await callFn('lib-registry', body, session)
    setBusy(false)
    if (!r.ok) { toastError(ERR[r.data.error] || r.data.error || `Lỗi ${r.status}`); return null }
    return r.data
  }, [callFn, session])
  const loadList = useCallback(async () => {
    const r = await call({ action: 'batch_list' })
    if (r) { setList(r.batches); if (!sel && r.batches[0]) setSel(r.batches[0].batch_key) }
  }, [call, sel])
  const loadPv = useCallback(async key => {
    if (!key) return
    setPv(null)
    const r = await call({ action: 'batch_preview', batch_key: key })
    if (r) setPv(r.preview)
  }, [call])
  useEffect(() => { loadList() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadPv(sel) }, [sel, loadPv])

  const confirmSha = (title, extra) => {
    const typed = window.prompt([title, `Lô: ${pv.batch_key}`, `Mã băm lô: ${pv.sha256}`, `Số dòng: ${pv.rows} · sẽ áp: ${pv.counts.will_apply} · ngoài Registry: ${pv.counts.outside_registry}`,
      `Khớp ${pv.counts.khop} · lệch ${pv.counts.lech} · mới ${pv.counts.moi}`, ...extra, '', `Gõ 8 ký tự cuối của mã băm (${pv.sha256.slice(-8)}) để xác nhận:`].join('\n'))
    if (typed === null) return false
    if (typed.trim().toLowerCase() !== pv.sha256.slice(-8)) { toastError('Mã xác nhận không khớp, chưa làm gì.'); return false }
    return true
  }
  const approve = async () => {
    if (!confirmSha('Duyệt lô này?', ['Duyệt chưa ghi gì vào kho chính. Áp là bước riêng.'])) return
    const shown = { sha256: pv.sha256, rows: pv.rows, counts: pv.counts, registry: pv.registry, confirmed_with: pv.sha256.slice(-8) }
    if (await call({ action: 'batch_approve', batch_key: pv.batch_key, sha256: pv.sha256, shown })) { toast('Đã duyệt lô'); loadList(); loadPv(pv.batch_key) }
  }
  const apply = async () => {
    if (!confirmSha('Áp lô vào kho chính?', [`Sẽ thêm ${pv.counts.will_apply} dòng mới dạng ứng viên (candidate). Không sửa, không xóa, không đổi cờ ưu tiên dòng cũ.`,
      'Kho chính đổi: cần PR cập nhật hằng số tự kiểm B35-07 đi cùng.'])) return
    const r = await call({ action: 'batch_apply', batch_key: pv.batch_key, sha256: pv.sha256 })
    if (r) { toast(`Đã áp ${r.result.inserted} dòng`); loadList(); loadPv(pv.batch_key) }
  }
  const rollback = async () => {
    const reason = window.prompt(`Hoàn tác lô ${pv.batch_key}: xóa đúng ${pv.applied_rows} dòng lô đã thêm vào kho chính. Lý do?`)
    if (!reason) return
    const r = await call({ action: 'batch_rollback', batch_key: pv.batch_key, reason })
    if (r) { toast(`Đã hoàn tác ${r.result.deleted} dòng`); loadList(); loadPv(pv.batch_key) }
  }

  if (list === null) return <p className="muted">Đang tải lô…</p>
  if (list.length === 0) return <p className="muted">Chưa có lô nào được đăng ký.</p>
  const rows = (pv?.row_detail || []).filter(r => !only || (only === 'skip' ? !r.will_apply : r.match === only))
  return <div className="reg-batches">
    <p className="muted small">Số liệu vào stage theo từng lô. Founder xem và duyệt đúng mã băm lô, rồi áp: chỉ thêm dòng mới dạng ứng viên vào kho chính, không sửa dòng cũ, không đổi cờ ưu tiên. Chỉ áp dòng qua bộ kiểm và thuộc bản Registry mới nhất đã duyệt. Hoàn tác xóa đúng các dòng lô đã thêm.</p>
    <div className="reg-filter">
      <select value={sel} onChange={e => setSel(e.target.value)}>{list.map(b => <option key={b.batch_key} value={b.batch_key}>{b.batch_key} · {STATUS[b.status]}</option>)}</select>
      <button className="link-btn" onClick={() => loadPv(sel)} disabled={busy}>Tải lại</button>
    </div>
    {!pv ? <p className="muted">Đang tính…</p> : <>
      <div className="reg-batch-head">
        <div><b>{pv.batch_key}</b> <span className={`reg-pill ${pv.status === 'applied' ? 'ok' : pv.status === 'rolled_back' ? 'no' : 'wait'}`}>{STATUS[pv.status]}</span>
          <div className="small muted">Nguồn: {pv.source}{pv.ticker && ` · ${pv.ticker}`}{pv.fs_doc_id && ` · sổ tài liệu #${pv.fs_doc_id}`}</div></div>
        <div className="small">Số dòng: <b>{pv.rows}</b> · Mã băm lô: <span className="mono">{pv.sha256}</span>
          {!pv.sha_unchanged && <span className="reg-pill no">stage đã đổi sau khi đăng ký</span>}</div>
        <div className="small">Registry: {pv.registry ? `v${pv.registry.version} đã duyệt · ${pv.registry.metric_count} chỉ tiêu nhập được` : <span className="reg-pill no">chưa có bản đã duyệt</span>}</div>
        <div className="reg-batch-counts">
          {[['', `Tất cả ${pv.rows}`], ['khop', `Khớp ${pv.counts.khop}`], ['lech', `Lệch ${pv.counts.lech}`], ['moi', `Mới ${pv.counts.moi}`], ['skip', `Không áp ${pv.rows - pv.counts.will_apply}`]].map(([k, l]) =>
            <button key={k} className={`reg-chip ${only === k ? 'on' : ''}`} onClick={() => setOnly(k)}>{l}</button>)}
          <span className="small muted">Sẽ áp {pv.counts.will_apply} · qua bộ kiểm {pv.counts.valid}/{pv.rows} · ngoài Registry {pv.counts.outside_registry}</span>
        </div>
        <div className="reg-form-actions">
          {pv.status === 'staged' && <button className="primary" onClick={approve} disabled={busy || !pv.registry} title="Chỉ tài khoản Founder">Duyệt lô (Founder)</button>}
          {pv.status === 'approved' && <button className="primary" onClick={apply} disabled={busy} title="Chỉ tài khoản Founder">Áp vào kho chính (Founder)</button>}
          {pv.status === 'applied' && <button className="link-btn" onClick={rollback} disabled={busy} title="Chỉ tài khoản Founder">Hoàn tác lô (Founder)</button>}
          {pv.approved_at && <span className="small muted">Duyệt {new Date(pv.approved_at).toLocaleString('vi-VN')}</span>}
          {pv.applied_at && <span className="small muted"> · Áp {new Date(pv.applied_at).toLocaleString('vi-VN')} ({pv.applied_rows} dòng)</span>}
          {pv.rolled_back_at && <span className="small muted"> · Hoàn tác {new Date(pv.rolled_back_at).toLocaleString('vi-VN')}: {pv.rollback_reason}</span>}
        </div>
      </div>
      <div className="table-wrap"><table className="reg-table"><thead><tr><th>Chỉ tiêu</th><th>Kỳ</th><th>Giá trị lô</th><th>Đối chiếu kho chính</th><th>Áp</th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.source_obs_id}>
          <td><code className="small">{r.metric_id}</code><div className="small muted">{r.scope} · {r.nature === 'CALCULATED' ? 'tính' : 'công bố'}</div></td>
          <td className="small">{PT[r.period_type] || r.period_type}{r.period_start && ` ${r.period_start} →`} {r.period_end}</td>
          <td className="small"><b>{fmt(r.value)}</b> {r.unit}<div className="muted" title={r.source_locator}>{(r.source_locator || '').split(', ').slice(-2).join(', ')}</div></td>
          <td className="small"><span className={`reg-pill ${MATCH[r.match][1]}`}>{MATCH[r.match][0]}</span>
            {r.old.map((o, i) => <div key={i} className={o.same ? 'muted' : ''}>{fmt(o.value)} · {o.source_vintage}{o.is_preferred && ' · ưu tiên'}{o.value === null && ' (trống)'}</div>)}</td>
          <td className="small">{r.will_apply ? <span className="reg-pill ok">Có</span> : <span className="reg-pill no" title={!r.in_registry ? 'Chỉ tiêu không thuộc bản Registry đã duyệt' : `Bộ kiểm: ${r.validation}`}>{!r.in_registry ? 'Ngoài Registry' : r.validation}</span>}</td>
        </tr>)}</tbody></table></div>
    </>}
  </div>
}
