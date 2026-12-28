// Admin › Registry: InvStock Metric Registry (giai đoạn 1, 2026-12-16).
// Danh mục chỉ tiêu (mọi trạng thái), ánh xạ mã cũ của Research → mã chuẩn, đối tượng (cổ đông, công ty con), hàng Chờ ánh xạ,
// và bản xuất Registry có số phiên bản + sha256 để giao cho Research qua Cloud 2.
// Chỉ mã "Đang dùng" (active) được nhập vào bảng số liệu. Đổi ánh xạ tạo phiên bản mới, không ghi đè.
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { toast, toastError } from './adminToast.jsx'
import './registryAdmin.css'
import WriteBatchPanel from './writeBatchAdmin.jsx'
import RegistryProposalPanel from './registryProposalAdmin.jsx'

const MSTATUS = { active: 'Đang dùng', draft: 'Nháp', hold: 'Tạm giữ', deprecated: 'Ngừng dùng' }
const KIND = { observation: 'Quan sát', derived: 'Dẫn xuất (chỉ tính)', event: 'Sự kiện / phương án', scenario: 'Kịch bản' }
const SECTOR = { bank: 'Ngân hàng', cross: 'Dùng chung', market: 'Thị trường', real_estate: 'Bất động sản', retail_jewelry: 'Bán lẻ trang sức', technology: 'Công nghệ', securities: 'Chứng khoán' }
const ACTION = {
  REUSE_EXISTING: 'Dùng mã có sẵn', NEW_DEFINITION: 'Mã mới', HOLD_DEFINITION: 'Giữ: chờ định nghĩa', HOLD_PERIOD_SCOPE: 'Giữ: chờ kỳ/phạm vi',
  HOLD_STAKE_BASIS: 'Giữ: chờ loại sở hữu', DERIVED_ONLY: 'Chỉ tính, không lưu', GAP_ONLY: 'Chỉ ghi điểm trống', EVENT_ONLY: 'Đưa vào sự kiện',
  SCENARIO_ONLY: 'Đưa vào kịch bản', MODEL_ONLY: 'Dự phóng / mô hình, không phải quan sát', UNKNOWN: 'Chưa hiểu nghĩa',
}
const SCOPES = ['', 'consolidated', 'separate', 'research_loan_book', 'regulatory_consolidated_tbc', 'proxy', 'unknown']
const TABS = [['metrics', 'Danh mục chỉ tiêu'], ['aliases', 'Ánh xạ mã cũ'], ['queue', 'Chờ ánh xạ'], ['entities', 'Đối tượng'], ['receipts', 'Biên nhận lô'], ['exports', 'Bản xuất'], ['proposals', 'Đề xuất duyệt từng mã'], ['batches', 'Lô ghi']]
const APPROVAL = { for_acceptance: 'Chờ nghiệm thu', approved: 'Đã duyệt', superseded: 'Đã thay thế' }
const RCPT = { accepted: 'Đã nhận', held: 'Tạm giữ', rejected: 'Từ chối' }
const dimText = d => Object.entries(d || {}).map(([k, v]) => `${k}=${Array.isArray(v) ? v.join('|') : typeof v === 'object' && v !== null ? JSON.stringify(v) : v}`).join(', ')

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a'); a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

function AliasForm({ init, defs, onSave, onCancel, busy }) {
  const [f, setF] = useState(() => ({
    ticker: init.ticker || '', legacy_key: init.legacy_key || '', label_raw: init.label_raw || '', action_code: init.action || 'REUSE_EXISTING',
    target_metric_id: init.target_metric_id || '', scope: init.scope || '', dims: JSON.stringify(init.dims || {}), note: '',
  }))
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const submit = e => {
    e.preventDefault()
    let dims
    try { dims = JSON.parse(f.dims || '{}'); if (!dims || typeof dims !== 'object' || Array.isArray(dims)) throw 0 } catch { toastError('Chiều (dims) phải là JSON dạng {"khóa":"giá trị"}'); return }
    onSave({ ...f, dims, scope: f.scope || null, target_metric_id: f.target_metric_id || null, source_system: init.source_system || 'research_package' })
  }
  return <form className="reg-form" onSubmit={submit}>
    <div className="reg-form-row">
      <label>Mã CK<input value={f.ticker} onChange={e => set('ticker', e.target.value.toUpperCase())} required disabled={!!init.alias_id || !!init.fromQueue} /></label>
      <label className="wide">Mã cũ<input value={f.legacy_key} onChange={e => set('legacy_key', e.target.value)} required disabled={!!init.alias_id || !!init.fromQueue} /></label>
      <label className="wide">Nhãn gốc<input value={f.label_raw} onChange={e => set('label_raw', e.target.value)} /></label>
    </div>
    <div className="reg-form-row">
      <label>Xử lý<select value={f.action_code} onChange={e => set('action_code', e.target.value)}>{Object.entries(ACTION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="wide">Mã chuẩn<select value={f.target_metric_id} onChange={e => set('target_metric_id', e.target.value)}>
        <option value="">—</option>
        {defs.map(d => <option key={d.metric_id} value={d.metric_id}>{d.metric_id} · {d.name_vi} ({MSTATUS[d.status]})</option>)}
      </select></label>
      <label>Phạm vi<select value={f.scope} onChange={e => set('scope', e.target.value)}>{SCOPES.map(s => <option key={s} value={s}>{s || '—'}</option>)}</select></label>
    </div>
    <div className="reg-form-row">
      <label className="wide">Chiều (JSON)<input value={f.dims} onChange={e => set('dims', e.target.value)} placeholder='{"holder_id":"ENT_VIETTEL"}' /></label>
      <label className="wide">Ghi chú<input value={f.note} onChange={e => set('note', e.target.value)} placeholder="Lý do / nguồn đối chiếu" /></label>
    </div>
    <div className="reg-form-actions">
      <button className="button primary" disabled={busy}>Lưu ánh xạ</button>
      <button type="button" className="link-btn" onClick={onCancel}>Hủy</button>
      {init.alias_id && <span className="muted">Lưu sẽ tạo phiên bản v{(init.alias_version || 0) + 1}; bản v{init.alias_version} chuyển sang ngừng dùng.</span>}
    </div>
  </form>
}

export default function RegistryAdminPanel({ session, callFn }) {
  const [tab, setTab] = useState('metrics')
  const [data, setData] = useState(null)
  const [queue, setQueue] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState(null)
  const [sector, setSector] = useState('')
  const [batch, setBatch] = useState('')

  const load = useCallback(async () => {
    setError('')
    const r = await callFn('lib-registry', { action: 'catalog' }, session)
    if (!r.ok) { setError(r.data.error || `Lỗi ${r.status}`); return }
    setData(r.data)
  }, [session, callFn])
  const loadQueue = useCallback(async () => {
    const r = await callFn('lib-registry', { action: 'queue' }, session)
    if (!r.ok) { toastError(r.data.error || `Lỗi ${r.status}`); return }
    setQueue(r.data.tickers || [])
  }, [session, callFn])
  useEffect(() => { load() }, [load])
  useEffect(() => { if (tab === 'queue' && queue === null) loadQueue() }, [tab, queue, loadQueue])

  const call = async (body, ok) => {
    setBusy(true)
    const r = await callFn('lib-registry', body, session)
    setBusy(false)
    if (!r.ok) { toastError(r.data.error === 'not_founder' ? 'Chỉ tài khoản Founder được duyệt bản phát hành.' : r.data.error === 'not_latest' ? 'Chỉ duyệt được bản Registry mới nhất.' : (r.data.error || `Lỗi ${r.status}`)); return null }
    if (ok) toast(ok)
    return r.data
  }

  const defs = data?.defs || []
  const aliases = data?.aliases || []
  const usedBy = useMemo(() => { const m = {}; for (const a of aliases) if (a.target_metric_id) (m[a.target_metric_id] ||= []).push(a); return m }, [aliases])
  const ql = q.trim().toLowerCase()
  const fDefs = defs.filter(d => (!sector || d.sector === sector) && (!ql || `${d.metric_id} ${d.name_vi} ${d.definition}`.toLowerCase().includes(ql)))
  const batches = useMemo(() => [...new Set(aliases.map(a => a.batch_key || ''))].sort(), [aliases])
  const relBy = useMemo(() => { const m = {}; for (const r of data?.relations || []) { (m[r.child_metric_id] ||= []).push(r); (m[r.parent_metric_id] ||= []).push(r) } return m }, [data])
  const fAliases = aliases.filter(a => ql ? true : (a.batch_key || '') === batch).filter(a => !ql || `${a.ticker} ${a.legacy_key} ${a.label_raw} ${a.target_metric_id} ${a.action}`.toLowerCase().includes(ql))
  const counts = useMemo(() => {
    const c = { active: 0, draft: 0, hold: 0, deprecated: 0 }; for (const d of defs) c[d.status]++
    const a = { import: aliases.filter(x => x.import_allowed).length, total: aliases.length }
    return { ...c, ...a }
  }, [defs, aliases])

  const setStatus = async (d, status) => {
    let note = ''
    if (status === 'deprecated') { note = window.prompt(`Lý do ngừng dùng ${d.metric_id}?`) || ''; if (!note) return }
    const r = await call({ action: 'metric_status', metric_id: d.metric_id, status, note }, `${d.metric_id}: ${MSTATUS[status]}`)
    if (r) load()
  }
  const saveAlias = async f => {
    const r = await call({ action: 'alias_save', ...f }, 'Đã lưu ánh xạ')
    if (r) { setEditing(null); load(); if (queue !== null) loadQueue() }
  }
  const doExport = async () => {
    if (!window.confirm('Tạo bản Registry mới từ database? Bộ quét Cloud 2 sẽ tự đẩy file lên 04_SYNC_REPORTS trong vòng 10 phút.')) return
    const r = await call({ action: 'export' }, null)
    if (!r) return
    toast(`Đã tạo ${r.file_name} · sha256 ${r.sha256.slice(0, 12)}…`)
    load()
  }
  // Chỉ tài khoản Founder bấm được (máy chủ kiểm). Trước khi xác nhận: hiện số chỉ tiêu, mã băm, khác biệt; gõ 8 ký tự cuối sha256 để duyệt.
  const approveExport = async v => {
    const p = await call({ action: 'export_approve_preview', version: v }, null)
    if (!p) return
    const sc = p.import_scope?.counts || {}
    const d = p.diff || {}
    const lines = [
      `Duyệt bản phát hành ${p.file_name}?`,
      `sha256: ${p.sha256}`,
      `Kích thước: ${(p.bytes / 1024).toFixed(1)} KB`,
      p.import_scope ? `Nhập được: ${sc.importable} chỉ tiêu active (quy tắc kiểm kèm theo)${p.import_scope.hold_only?.length ? `, trong đó ${p.import_scope.hold_only.join(', ')} chỉ HOLD` : ''}` : 'Bản này KHÔNG có import_scope.',
      p.import_scope ? `Chưa nhập được: ${sc.draft} draft, ${sc.hold} hold (giữ nguyên)` : '',
      `Khác biệt so với v${p.predecessor?.version ?? '?'}: mã thêm ${(d.metrics_added || []).length}, đổi trạng thái ${(d.metrics_status_changed || []).length}, đổi nội dung ${(d.metrics_changed || []).length}; quy tắc thêm ${(d.typed_rules_changed?.added || []).length}, bỏ ${(d.typed_rules_changed?.retired_or_removed || []).length}, sửa ${(d.typed_rules_changed?.modified || []).length}; đối tượng thêm ${(d.entities_added || []).length}; ánh xạ ${d.aliases_total_prev ?? '?'} → ${d.aliases_total ?? '?'}${d.import_scope?.added ? '; thêm khối import_scope' : ''}`,
      p.proposal ? `Đề xuất ${p.proposal.proposal_id || ''}: khi duyệt sẽ bật ${(p.proposal.activate_on_founder_approval || []).length} mã từ nháp sang active: ${(p.proposal.activate_on_founder_approval || []).join(', ')}` : '',
      p.proposal && (p.proposal.held_draft || []).length ? `Giữ nháp, không bật: ${p.proposal.held_draft.map(h => `${h.metric_id} (${h.reason})`).join('; ')}` : '',
      p.proposal && (p.proposal.rules_switch_on_approval || []).length ? `Quy tắc mới có hiệu lực khi duyệt: ${p.proposal.rules_switch_on_approval.map(r => `${r.rule} thay ${r.replaces || 'không'}`).join('; ')}` : '',
      p.proposal && (p.proposal.fill_guidance_on_approval || []).length ? `Hướng dẫn điền có hiệu lực khi duyệt: ${p.proposal.fill_guidance_on_approval.length} dòng (${[...new Set(p.proposal.fill_guidance_on_approval.map(g => `${g.metric_id}.${g.dim_key}`))].join(', ')})` : '',
      '', 'Sau khi duyệt, cổng nhập mở cho các ánh xạ đã chấp nhận của mã active. Việc này được ghi nhật ký.',
      `Gõ 8 ký tự cuối của sha256 (${p.sha256.slice(-8)}) để xác nhận:`
    ].filter(x => x !== '')
    const typed = window.prompt(lines.join('\n'))
    if (typed === null) return
    if (typed.trim().toLowerCase() !== p.sha256.slice(-8)) { toastError('Mã xác nhận không khớp, chưa duyệt.'); return }
    const shown = { file_name: p.file_name, sha256: p.sha256, bytes: p.bytes, import_scope: sc, diff_summary: lines.find(l => l.startsWith('Khác biệt')), proposal: p.proposal ? { proposal_id: p.proposal.proposal_id, activate_ids: p.proposal.activate_on_founder_approval, held: p.proposal.held_draft, rules_switch: (p.proposal.rules_switch_on_approval || []).map(r => r.rule) } : null, confirmed_with: p.sha256.slice(-8) }
    const r = await call({ action: 'export_approve', version: v, sha256: p.sha256, shown }, `Đã duyệt Registry v${v}`)
    if (r) load()
  }
  const getExport = async x => {
    const r = await call({ action: 'export_get', version: x.version, export_id: x.export_id }, null)
    if (!r) return
    if (!r.sha_ok) { toastError('Bản lưu không khớp sha256, không tải'); return }
    download(r.file_name || `METRIC_REGISTRY_v${String(r.version).padStart(3, '0')}.json`, r.text)
  }

  if (error) return <div className="reg"><p className="error">{error}</p></div>
  if (!data) return <div className="reg"><p className="muted">Đang tải Registry…</p></div>

  return <div className="reg">
    <div className="reg-head">
      <div>
        <h2>Metric Registry</h2>
        <p className="muted">Quy định đo cái gì, đo thế nào. {counts.active} mã đang dùng · {counts.draft} nháp · {counts.hold} tạm giữ · {counts.import}/{counts.total} ánh xạ được phép nhập.</p>
      </div>
      <button className="button primary" onClick={doExport} disabled={busy}>Tạo bản Registry mới</button>
    </div>
    <div className="reg-tabs" role="tablist">
      {TABS.map(([k, v]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{v}</button>)}
      <input type="search" className="reg-search" value={q} onChange={e => setQ(e.target.value)} placeholder="Tìm mã, tên, nhãn" />
    </div>

    {tab === 'metrics' && <>
      <div className="reg-filter">
        <label>Nhóm ngành <select value={sector} onChange={e => setSector(e.target.value)}><option value="">Tất cả</option>{Object.entries(SECTOR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      <div className="table-wrap"><table className="reg-table">
        <thead><tr><th>Mã</th><th>Tên / định nghĩa</th><th>Đơn vị</th><th>Kỳ</th><th>Loại</th><th>Trạng thái</th><th>Ánh xạ</th></tr></thead>
        <tbody>{fDefs.map(d => <tr key={d.metric_id} className={`st-${d.status}`}>
          <td><code>{d.metric_id}</code>{d.is_core && <span className="reg-pill core">cốt lõi</span>}<div className="muted small">{SECTOR[d.sector] || d.sector} · v{d.definition_version}</div></td>
          <td><b>{d.name_vi}</b><div className="small">{d.definition}</div>
            {d.formula_expr && <div className="small mono">= {d.formula_expr}</div>}
            {Object.keys(d.dimension_schema || {}).length > 0 && <div className="small muted">Chiều: {dimText(d.dimension_schema)}</div>}
            {d.review_status && d.review_status !== 'RESEARCH_REVIEWED' && <div className="small muted">Research: {d.review_status}</div>}
            {(relBy[d.metric_id] || []).map(r => <div key={r.rel_id} className="small muted">↔ {r.child_metric_id === d.metric_id ? r.parent_metric_id : r.child_metric_id} · {r.relation === 'CONDITIONAL_EQUIVALENCE' ? 'tương đương có điều kiện' : r.relation} · {r.compare_allowed ? 'được so sánh' : 'chưa được so sánh'} ({r.status})</div>)}</td>
          <td>{d.unit}</td>
          <td className="small">{(d.time_basis || []).join(' · ') || '—'}</td>
          <td className="small">{KIND[d.kind]}</td>
          <td><select value={d.status} disabled={busy} onChange={e => setStatus(d, e.target.value)} aria-label={`Trạng thái ${d.metric_id}`}>
            {Object.entries(MSTATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
          <td className="small">{(usedBy[d.metric_id] || []).length || '—'}</td>
        </tr>)}</tbody>
      </table></div>
    </>}

    {tab === 'aliases' && <>
      <div className="reg-filter"><button className="link-btn" onClick={() => setEditing({})}>+ Thêm ánh xạ</button>
        <label>Lô <select value={batch} onChange={e => setBatch(e.target.value)}>{batches.map(b => <option key={b} value={b}>{b || 'MBB (giai đoạn 1)'} · {aliases.filter(a => (a.batch_key || '') === b).length}</option>)}</select></label>
        <span className="muted small">Ánh xạ chỉ được dùng để nhập khi xử lý là "Dùng mã có sẵn" hoặc "Mã mới" và mã chuẩn đang dùng.</span></div>
      {editing && !editing.alias_id && <AliasForm init={editing} defs={defs} busy={busy} onSave={saveAlias} onCancel={() => setEditing(null)} />}
      <div className="table-wrap"><table className="reg-table">
        <thead><tr><th>Mã CK</th><th>Mã cũ / nhãn gốc</th><th>Xử lý</th><th>Mã chuẩn</th><th>Chiều · phạm vi</th><th>Nhập</th><th></th></tr></thead>
        <tbody>{fAliases.map(a => <React.Fragment key={a.alias_id}>
          <tr>
            <td>{a.ticker}</td>
            <td><code className="small">{a.legacy_key}</code><div>{a.label_raw}</div></td>
            <td className="small">{ACTION[a.action]}<div className="muted">v{a.alias_version} · {a.status === 'proposed' ? 'đề xuất' : a.status === 'accepted' ? 'đã duyệt' : a.status}{a.route_raw && ` · ${a.route_raw}`}</div></td>
            <td>{a.target_metric_id ? <code>{a.target_metric_id}</code> : '—'}</td>
            <td className="small">{dimText(a.dims) || '—'}{a.scope && <div className="muted">{a.scope}</div>}</td>
            <td>{a.import_allowed ? (defs.find(d => d.metric_id === a.target_metric_id)?.status === 'active' ? <span className="reg-pill ok">Có</span> : <span className="reg-pill wait" title="Mã chuẩn chưa ở trạng thái Đang dùng">Chờ mã</span>) : <span className="reg-pill no">Không</span>}</td>
            <td><button className="link-btn" onClick={() => setEditing(editing?.alias_id === a.alias_id ? null : a)}>Sửa</button></td>
          </tr>
          {a.note && <tr className="reg-note"><td /><td colSpan={6} className="small muted">{a.note}</td></tr>}
          {editing?.alias_id === a.alias_id && <tr><td colSpan={7}><AliasForm init={a} defs={defs} busy={busy} onSave={saveAlias} onCancel={() => setEditing(null)} /></td></tr>}
        </React.Fragment>)}</tbody>
      </table></div>
    </>}

    {tab === 'queue' && <>
      <div className="reg-filter"><button className="link-btn" onClick={loadQueue} disabled={busy}>Tải lại</button>
        <span className="muted small">Mã cũ trong các phiên Intelligence đã nhận nhưng chưa có ánh xạ. Hàng này không chặn trạng thái chạy hằng ngày.</span></div>
      {queue === null ? <p className="muted">Đang kiểm…</p> : queue.length === 0 ? <p className="muted">Chưa có phiên Intelligence nào được nhận.</p> :
        queue.map(t => <div key={t.ticker} className="reg-queue">
          <h3>{t.ticker} <span className="muted small">{t.runs} phiên · {t.mapped} mã đã ánh xạ · {t.held.length} đang giữ · {t.unmapped.length} chờ ánh xạ</span></h3>
          {t.unmapped.length === 0 ? <p className="muted small">Không còn mã chờ ánh xạ.</p> :
            <div className="table-wrap"><table className="reg-table"><thead><tr><th>Mã cũ</th><th>Nhãn</th><th>Đơn vị</th><th>Số dòng · kỳ</th><th></th></tr></thead>
              <tbody>{t.unmapped.map(u => <React.Fragment key={u.legacy_key}><tr>
                <td><code className="small">{u.legacy_key}</code></td><td>{u.label_raw}</td><td>{u.unit_raw}</td>
                <td className="small">{u.obs_count} · {u.periods.join(', ')}</td>
                <td><button className="link-btn" onClick={() => setEditing({ ticker: t.ticker, legacy_key: u.legacy_key, label_raw: u.label_raw, fromQueue: true, action: 'UNKNOWN' })}>Ánh xạ</button></td>
              </tr>
              {editing?.fromQueue && editing.legacy_key === u.legacy_key && editing.ticker === t.ticker && <tr><td colSpan={5}><AliasForm init={editing} defs={defs} busy={busy} onSave={saveAlias} onCancel={() => setEditing(null)} /></td></tr>}
              </React.Fragment>)}</tbody></table></div>}
        </div>)}
    </>}

    {tab === 'entities' && <div className="table-wrap"><table className="reg-table">
      <thead><tr><th>Mã đối tượng</th><th>Tên</th><th>Loại</th><th>Mã CK</th><th>Thuộc</th><th>Thành viên</th></tr></thead>
      <tbody>{(data.entities || []).filter(e => !ql || `${e.entity_id} ${e.name}`.toLowerCase().includes(ql)).map(e => <tr key={e.entity_id}>
        <td><code>{e.entity_id}</code></td><td>{e.name}{e.note && <div className="small muted">{e.note}</div>}</td><td className="small">{e.kind}</td>
        <td>{e.ticker || '—'}</td><td className="small">{e.parent_entity_id || '—'}</td><td className="small">{(e.members || []).join(', ') || '—'}</td>
      </tr>)}</tbody>
    </table></div>}

    {tab === 'receipts' && <>
      <p className="muted small">Mỗi lô Research giao qua Cloud 2 được Core kiểm sha256 rồi ghi biên nhận (Đã nhận / Tạm giữ / Từ chối). Biên nhận tự đẩy lên Cloud 2 / 02_RECEIPTS.</p>
      {(data.receipts || []).length === 0 ? <p className="muted">Chưa có biên nhận.</p> :
        <div className="table-wrap"><table className="reg-table"><thead><tr><th>Lô</th><th>File nguồn · sha256</th><th>Kết quả</th><th>Đã nạp</th><th>Cloud 2</th></tr></thead>
          <tbody>{data.receipts.map(r => <tr key={r.receipt_key}><td><b>{r.batch_key}</b><div className="small muted">{new Date(r.created_at).toLocaleString('vi-VN')}</div></td>
            <td className="small">{r.source_file_name}<div className="mono muted">{r.source_sha256.slice(0, 16)}…</div></td>
            <td><span className={`reg-pill ${r.status === 'accepted' ? 'ok' : r.status === 'held' ? 'wait' : 'no'}`}>{RCPT[r.status]}</span></td>
            <td className="small">{Object.entries(r.counts || {}).filter(([, v]) => typeof v !== 'object').map(([k, v]) => `${k}: ${v}`).join(' · ')}</td>
            <td className="small">{r.drive_file_id ? 'Đã đẩy' : 'Chờ lần quét tới'}</td></tr>)}</tbody></table></div>}
    </>}

    {tab === 'exports' && <>
      <p className="muted small">Mỗi bản xuất được dựng trong database (mã, quan hệ, đối tượng, ánh xạ còn hiệu lực, biên nhận) kèm sha256 của đúng nội dung file. Bộ quét Cloud 2 tự đẩy file lên 04_SYNC_REPORTS. Duyệt bản xuất không tự chuyển mã nào sang Đang dùng. Chỉ bản mới nhất có nút duyệt (chỉ Founder).</p>
      {(data.exports || []).length === 0 ? <p className="muted">Chưa có bản xuất nào.</p> :
        <div className="table-wrap"><table className="reg-table"><thead><tr><th>Phiên bản</th><th>sha256</th><th>Hiệu lực</th><th>Trạng thái</th><th>Cloud 2</th><th></th></tr></thead>
          <tbody>{data.exports.map(x => <tr key={x.export_id || `${x.version}-${x.sha256}`}><td>v{x.version}<div className="small muted">{x.file_name} · {(x.bytes / 1024).toFixed(1)} KB</div></td><td className="mono small">{x.sha256}</td>
            <td className="small">{new Date(x.effective_at || x.created_at).toLocaleString('vi-VN')}</td>
            <td className="small">{APPROVAL[x.approval_status] || x.approval_status}{x.approved_at && <div className="muted">{new Date(x.approved_at).toLocaleString('vi-VN')}</div>}</td>
            <td className="small">{x.drive_file_id ? `Đã đẩy ${new Date(x.uploaded_at).toLocaleString('vi-VN')}` : 'Chờ lần quét tới'}</td>
            <td><button className="link-btn" onClick={() => getExport(x)}>Tải</button>
              {x.approval_status === 'for_acceptance' && x.version === Math.max(...data.exports.map(e => e.version)) && <button className="link-btn" onClick={() => approveExport(x.version)} disabled={busy} title="Chỉ tài khoản Founder">Duyệt (Founder)</button>}</td></tr>)}</tbody></table></div>}
    </>}
    {tab === 'proposals' && <RegistryProposalPanel session={session} callFn={callFn} />}
    {tab === 'batches' && <WriteBatchPanel session={session} callFn={callFn} />}
  </div>
}
