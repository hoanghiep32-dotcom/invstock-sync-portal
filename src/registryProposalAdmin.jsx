// Admin › Registry › Đề xuất (reg_54, lệnh Founder 20, 28/12/2026): đề xuất Registry duyệt từng mã.
// Nút Duyệt / Không duyệt chỉ ghi nhận quyết định của Founder (máy chủ và database kiểm Founder). Không đổi quy tắc nhập,
// không bật mã, không dựng hay xuất bản Registry mới: áp vào Registry làm theo lệnh riêng sau khi Founder duyệt xong.
import React, { useCallback, useEffect, useState } from 'react'
import { toast, toastError } from './adminToast.jsx'

const ACT = {
  APPEND_DEBT_TYPE_ONLY: 'Chỉ nối giá trị debt_type', GUIDANCE_ONLY: 'Chỉ hướng dẫn điền, không đổi quy tắc',
  PROPOSE_ACTIVE_AFTER_APPROVAL: 'Đề xuất bật (nháp → đang dùng)', PROPOSE_NEW_DRAFT: 'Mã mới, tạo ở dạng nháp',
}
const DEC = { pending: ['Chờ Founder', 'wait'], approved: ['Founder duyệt', 'ok'], rejected: ['Không duyệt', 'no'] }
const MST = { active: 'Đang dùng', draft: 'Nháp', hold: 'Tạm giữ', deprecated: 'Ngừng dùng' }
const PSTATUS = { received: 'Đã nhận, chờ duyệt từng mã', built: 'Đã dựng bản xuất', approved: 'Đã duyệt', dropped: 'Bỏ', superseded: 'Đã thay thế' }
const ERR = { not_founder: 'Chỉ tài khoản Founder được bấm.', proposal_not_open: 'Đề xuất không còn mở để duyệt.', reason_required: 'Cần ghi lý do.' }

function change(it) {
  if (it.review_action === 'APPEND_DEBT_TYPE_ONLY') {
    const cur = it.current_rule?.dimensions?.required?.debt_type?.allowed || []
    const add = (it.proposed_rule?.dimensions?.required?.debt_type?.allowed || []).filter(x => !cur.includes(x))
    return `debt_type giữ ${cur.join(', ')}; thêm ${add.join(', ')}. Khóa khác nhau: ${(it.rule_diff || []).join(', ') || 'không'}`
  }
  if (it.new_code) return `Mã mới: ${(it.proposed_rule?.allowed_period_types || []).join('/')} · ${(it.proposed_rule?.scope_allowed || []).join(', ')} · ${it.unit || ''}`
  return (it.rule_diff || []).length ? `Khóa khác nhau: ${it.rule_diff.join(', ')}` : 'Quy tắc nhập giữ nguyên'
}

export default function RegistryProposalPanel({ session, callFn }) {
  const [list, setList] = useState(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState({})
  const call = useCallback(async body => {
    setBusy(true)
    const r = await callFn('lib-registry', body, session)
    setBusy(false)
    if (!r.ok) { toastError(ERR[r.data.error] || r.data.error || `Lỗi ${r.status}`); return null }
    return r.data
  }, [callFn, session])
  const load = useCallback(async () => { const r = await call({ action: 'proposal_list' }); if (r) setList(r.proposals) }, [call])
  useEffect(() => { load() }, [load])

  const decide = async (p, it, decision) => {
    const head = decision === 'approved'
      ? `Founder duyệt ${it.metric_id} (${ACT[it.review_action] || it.review_action}) trong ${p.proposal_id}.\nChỉ ghi nhận quyết định: chưa đổi quy tắc, chưa bật mã, chưa xuất Registry v${p.target_version}.`
      : decision === 'rejected' ? `Không duyệt ${it.metric_id} trong ${p.proposal_id}.` : `Trả ${it.metric_id} về "Chờ Founder".`
    const reason = window.prompt(`${head}\n\nLý do${decision === 'approved' ? ' (không bắt buộc)' : ' (bắt buộc)'}:`)
    if (reason === null) return
    if (decision !== 'approved' && !reason.trim()) { toastError('Cần ghi lý do.'); return }
    const r = await call({ action: 'proposal_item_decide', proposal_id: p.proposal_id, metric_id: it.metric_id, decision, reason: reason.trim() })
    if (r) { toast('Đã ghi nhận quyết định'); load() }
  }

  if (list === null) return <p className="muted">Đang tải…</p>
  if (!list.length) return <p className="muted">Chưa có đề xuất nào chờ duyệt từng mã.</p>
  return <div className="reg-proposals">
    {list.map(p => {
      const n = k => p.items.filter(i => i.decision === k).length
      const sim = p.simulation
      return <div key={p.proposal_id} className="reg-pref-set">
        <div><b>{p.proposal_id}</b> <span className={`reg-pill ${p.status === 'received' ? 'wait' : 'ok'}`}>{PSTATUS[p.status] || p.status}</span></div>
        <div className="small">Bản cha v{p.parent_version} <span className="mono">{p.parent_sha256.slice(0, 12)}…</span> → đề xuất cho v{p.target_version} ·
          JSON <span className="mono">{p.proposal_sha256.slice(0, 12)}…</span> · manifest <span className="mono">{p.manifest_sha256.slice(0, 12)}…</span>
          {p.checks?.sha_vs_founder_order && <span className="reg-pill ok">Mã băm khớp manifest và lệnh Founder</span>}</div>
        <div className="small muted">Duyệt ở đây chỉ ghi nhận quyết định từng mã. Chưa đổi quy tắc, chưa bật mã, chưa xuất Registry v{p.target_version}: áp làm theo lệnh riêng.
          Trường status trong JSON là giá trị lúc xuất bản cha, không dùng; cột "Trong kho" là trạng thái thật.</div>
        <div className="small">{p.items.length} mã · chờ {n('pending')} · duyệt {n('approved')} · không duyệt {n('rejected')}
          {p.held?.length > 0 && <> · giữ nguyên HOLD: {p.held.map(h => h.metric_id).join(', ')}</>}</div>
        {sim && <>
          <button className="link-btn" onClick={() => setOpen(o => ({ ...o, [p.proposal_id + ':sim']: !o[p.proposal_id + ':sim'] }))}>{open[p.proposal_id + ':sim'] ? 'Ẩn' : 'Xem'} mô phỏng vùng thử ({sim.rows?.length || 0} dòng stage)</button>
          {open[p.proposal_id + ':sim'] && <div className="table-wrap"><table className="reg-table"><thead><tr><th>Dòng stage</th><th>Chỉ tiêu</th><th>Hiện nay</th><th>Như thể v{p.target_version} đã duyệt</th><th>Kỳ vọng</th></tr></thead>
            <tbody>{sim.rows.map(r => <tr key={r.id}>
              <td className="small mono">{r.id}</td><td className="small">{r.metric} · {r.pt}</td>
              <td className="small">{r.before_holds?.length ? r.before_holds.join(', ') : (r.in_scope_now ? 'qua' : 'qua bộ kiểm, ngoài Registry')}</td>
              <td className="small"><span className={`reg-pill ${r.result === 'pass' ? 'ok' : r.result === 'skip' ? 'wait' : 'no'}`}>{r.result === 'pass' ? 'Qua' : r.result === 'skip' ? 'Bỏ qua' : 'Vẫn HOLD'}</span> {r.note}</td>
              <td className="small">{r.expected === r.result ? 'Đúng kỳ vọng' : <b>Khác kỳ vọng ({r.expected})</b>}</td>
            </tr>)}</tbody></table>
            {sim.notes?.length > 0 && <ul className="small">{sim.notes.map((x, i) => <li key={i}>{x}</li>)}</ul>}</div>}
        </>}
        <div className="table-wrap"><table className="reg-table"><thead><tr><th>Mã</th><th>Đề xuất</th><th>Trong kho</th><th>Thay đổi quy tắc</th><th>Lý do của Research</th><th>Founder</th></tr></thead>
          <tbody>{p.items.map(it => <tr key={it.metric_id}>
            <td><code className="small">{it.metric_id}</code><div className="small muted">{it.name_vi}</div></td>
            <td className="small">{ACT[it.review_action] || it.review_action}</td>
            <td className="small">{it.status_now ? MST[it.status_now] || it.status_now : 'Chưa có'}{it.status_now !== it.status_at_intake && <div className="muted">lúc nhận: {it.status_at_intake || 'chưa có'}</div>}</td>
            <td className="small">{change(it)}</td>
            <td className="small"><div className="reg-clamp" title={it.reason}>{it.reason}</div></td>
            <td className="small"><span className={`reg-pill ${DEC[it.decision][1]}`}>{DEC[it.decision][0]}</span>
              {it.decision_reason && <div className="muted">{it.decision_reason}</div>}
              {p.status === 'received' && <div className="reg-cell-acts">
                {it.decision !== 'approved' && <button className="button primary" disabled={busy} onClick={() => decide(p, it, 'approved')} title="Chỉ tài khoản Founder">Duyệt (Founder)</button>}
                {it.decision !== 'rejected' && <button className="link-btn" disabled={busy} onClick={() => decide(p, it, 'rejected')}>Không duyệt</button>}
                {it.decision !== 'pending' && <button className="link-btn" disabled={busy} onClick={() => decide(p, it, 'pending')}>Trả về chờ</button>}
              </div>}</td>
          </tr>)}</tbody></table></div>
      </div>
    })}
  </div>
}
