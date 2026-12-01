// Admin · Bài đọc (Research Narrative): tải file .md, đối chiếu với snapshot hoặc chuyên đề, xem trước, duyệt bằng mã băm, xuất bản.
// Bài đọc nằm ngoài payload: không sửa snapshot, Note, schema hay validator.
import React, { useEffect, useMemo, useState } from 'react'
import { SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'
import { NarrativePreview } from './library.jsx'
import { NARRATIVE_CHECKLIST } from '../supabase/functions/_shared/narrative.js'

const FN = `${SUPABASE_URL}/functions/v1/lib-narratives`
const when = v => v ? new Date(v).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '—'
const STATUS = { draft: ['Nháp', 'warn'], published: ['Đang xuất bản', 'ok'], superseded: ['Đã thay bằng bản mới', ''], withdrawn: ['Đã thu hồi', 'bad'] }
const VIS = { public: 'Công khai', members: 'Chỉ thành viên' }
const LEVEL = { ok: ['Đạt', 'ok'], warn: ['Cần xem', 'warn'], error: ['Chặn', 'bad'] }

export default function NarrativesAdminPanel({ session }) {
  const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}` }
  const call = async (body) => {
    const res = await fetch(FN, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
    return { ok: res.ok && data.success, status: res.status, data }
  }
  const [list, setList] = useState({ loading: true, error: '', narratives: [], targets: [] })
  const load = async () => {
    setList(s => ({ ...s, loading: true, error: '' }))
    try {
      const res = await fetch(`${FN}?action=admin_list`, { headers })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`)
      setList({ loading: false, error: '', ...data })
    } catch (e) { setList(s => ({ ...s, loading: false, error: e.message })) }
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const [file, setFile] = useState(null) // { name, text }
  const [targetId, setTargetId] = useState('')
  const [visibility, setVisibility] = useState('')
  const [inspect, setInspect] = useState(null)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState(null)
  const [preview, setPreview] = useState(null) // { md, meta }
  const [publishing, setPublishing] = useState(null)

  const target = list.targets.find(t => t.id === targetId)
  const runInspect = async (text, tid) => {
    const t = list.targets.find(x => x.id === tid)
    setBusy('inspect')
    const r = await call({ action: 'inspect', body_md: text, ...(t ? { target_type: t.type, target_id: t.id, target_sha256: t.sha256 } : {}), visibility: visibility || undefined })
    setBusy('')
    if (!r.ok) { setMsg({ tone: 'error', text: `Không kiểm tra được: ${r.data.error}` }); return }
    setInspect(r.data)
    if (!tid && r.data.target?.id) setTargetId(r.data.target.id)
    if (!visibility && r.data.visibility) setVisibility(r.data.visibility)
  }
  const [dragging, setDragging] = useState(false)
  const onFile = async e => {
    const f = e.target.files?.[0] || e.dataTransfer?.files?.[0]
    if (e.target?.value !== undefined) e.target.value = ''
    setMsg(null); setInspect(null); setTargetId(''); setVisibility(''); setPreview(null)
    if (!f) { setFile(null); return }
    if (f.size > 400_000) { setMsg({ tone: 'error', text: 'File quá lớn (tối đa 400 KB).' }); return }
    const text = await f.text()
    setFile({ name: f.name, text })
    runInspect(text, '')
  }
  const onTarget = id => { setTargetId(id); if (file) runInspect(file.text, id) }
  const blocked = !inspect || inspect.checks.some(c => c.level === 'error') || !target || !visibility
  const visTooWide = target && visibility === 'public' && target.visibility === 'members'
  const upload = async () => {
    setBusy('upload'); setMsg(null)
    const r = await call({ action: 'upload', body_md: file.text, filename: file.name, target_type: target.type, target_id: target.id, target_sha256: target.sha256, visibility })
    setBusy('')
    if (!r.ok) { setMsg({ tone: 'error', text: `Chưa lưu: ${r.data.error}` }); if (r.data.checks) setInspect(i => ({ ...i, checks: r.data.checks })); return }
    setMsg({ tone: 'ok', text: `Đã lưu bản nháp phiên bản ${r.data.narrative.version}${r.data.readback_ok ? ' · đọc lại khớp mã băm' : ' · CẢNH BÁO: đọc lại không khớp mã băm'}. Duyệt và xuất bản ở danh sách bên dưới.` })
    setFile(null); setInspect(null); setTargetId(''); setVisibility('')
    load()
  }
  const openPreview = async n => {
    const res = await fetch(`${FN}?action=admin_get&id=${n.narrative_id}`, { headers })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.success) { setMsg({ tone: 'error', text: `Không mở được: ${data.error || res.status}` }); return }
    setPreview({ md: data.body_md, meta: data, title: `${data.ticker} · phiên bản ${data.version} · ${STATUS[data.status]?.[0]}` })
  }
  const withdraw = async n => {
    const reason = window.prompt('Lý do thu hồi bài đọc (người đọc sẽ không còn thấy bài này):')
    if (!reason) return
    const r = await call({ action: 'withdraw', narrative_id: n.narrative_id, reason })
    setMsg(r.ok ? { tone: 'ok', text: 'Đã thu hồi.' } : { tone: 'error', text: `Chưa thu hồi: ${r.data.error}` })
    load()
  }
  const removeDraft = async n => {
    if (!window.confirm(`Xóa bản nháp "${n.title}" (phiên bản ${n.version})?`)) return
    const r = await call({ action: 'delete_draft', narrative_id: n.narrative_id })
    setMsg(r.ok ? { tone: 'ok', text: 'Đã xóa bản nháp.' } : { tone: 'error', text: `Chưa xóa: ${r.data.error}` })
    load()
  }
  const targetOf = n => list.targets.find(t => t.id === n.target_id)
  // Đổi phạm vi bài đang xuất bản: Công khai ↔ Chỉ thành viên. Nội dung và mã băm giữ nguyên; lý do được ghi nhật ký.
  const changeVisibility = async (n, vis) => {
    const reason = window.prompt(`Chuyển "${n.title}" sang ${VIS[vis]}. Lý do (ít nhất 5 ký tự, lưu vào nhật ký):`)
    if (!reason) return
    const r = await call({ action: 'set_visibility', narrative_id: n.narrative_id, expected_sha256: n.body_sha256, visibility: vis, reason })
    const e = String(r.data.error || '')
    setMsg(r.ok ? { tone: 'ok', text: r.data.status === 'unchanged' ? `Bài đọc đã ở phạm vi ${VIS[vis]} từ trước.` : `Đã chuyển sang ${VIS[vis]} · đọc lại khớp mã băm.` }
      : { tone: 'error', text: `Chưa đổi phạm vi: ${e === 'reason_required' ? 'cần lý do ít nhất 5 ký tự' : e.startsWith('target_not_public') ? 'đích (snapshot/chuyên đề) chưa công khai, cần công khai đích trước' : /lib_narrative_set_visibility|function .* does not exist/i.test(e) ? 'chưa chạy migration 20261201_narr_03' : e}` })
    load()
  }
  const targetLabel = n => list.targets.find(t => t.id === n.target_id)?.label || `${n.target_type === 'record' ? 'Snapshot' : 'Chuyên đề'} ${n.target_id.slice(0, 8)}`

  return <section className="panel">
    <h2>Bài đọc (Research Narrative)</h2>
    <p className="muted">Tải lên file <b>.md</b> đã biên tập. Bài đọc gắn với đúng một snapshot (record + SHA-256) hoặc một chuyên đề (Note Version + SHA-256),
      hiển thị trước phần số liệu trên hồ sơ cổ phiếu. Bài đọc không thay đổi snapshot, Note hay kết luận; sửa bài thì tải phiên bản mới.</p>
    {list.error && <div className="error">Lỗi: {list.error}{/404|not.?found|Failed to fetch/i.test(list.error) ? ' (hàm lib-narratives hoặc bảng lib_narratives chưa triển khai?)' : ''}</div>}
    {msg && <div className={msg.tone === 'error' ? 'error' : 'notice'}>{msg.text}</div>}

    <h3>1. Tải file</h3>
    <div className={`narr-row drop-zone${dragging ? ' over' : ''}`}
      onDragOver={e => { e.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)}
      onDrop={e => { e.preventDefault(); setDragging(false); onFile(e) }}>
      <input type="file" accept=".md,.markdown,text/markdown,text/plain" onChange={onFile} aria-label="Chọn file Markdown" />
      <span className="muted">hoặc kéo thả file .md vào đây</span>
      {busy === 'inspect' && <span className="muted">Đang đối chiếu…</span>}
    </div>
    {inspect && file && <>
      <div className="narr-inspect">
        <div><span className="muted">Tiêu đề</span><b>{inspect.title || '—'}</b>{inspect.subtitle && <small>{inspect.subtitle}</small>}</div>
        <div><span className="muted">Độ dài</span><b>{inspect.words.toLocaleString('vi-VN')} từ · ~{inspect.reading_minutes} phút</b><small>{inspect.headings.length} tiêu đề · {(inspect.bytes / 1000).toFixed(1)} KB</small></div>
        <div><span className="muted">Cutoff / biên tập</span><b>{inspect.cutoff || '—'} / {inspect.edited_on || '—'}</b></div>
        <div><span className="muted">Mã băm file</span><b className="mono">…{inspect.body_sha256.slice(-8)}</b><small className="mono">{inspect.body_sha256}</small></div>
        <div><span className="muted">Đích ghi trong bài</span><b>{inspect.detected ? (inspect.detected.type === 'record' ? 'Snapshot' : 'Note Version') : 'Không thấy'}</b>
          {inspect.detected && <small className="mono">{inspect.detected.id} · …{inspect.detected.sha256.slice(-8)}</small>}</div>
      </div>
      <h3>2. Đích và phạm vi</h3>
      <div className="narr-row">
        <label htmlFor="narr-target">Gắn với</label>
        <select id="narr-target" value={targetId} onChange={e => onTarget(e.target.value)}>
          <option value="">Chọn snapshot hoặc chuyên đề…</option>
          {list.targets.map(t => <option key={t.id} value={t.id}>{t.label} · {VIS[t.visibility]}{inspect.detected?.id === t.id ? ' · khớp bài' : ''}</option>)}
        </select>
        <label htmlFor="narr-vis" title="Chọn lại được ở bước Duyệt và xuất bản">Phạm vi dự kiến</label>
        <select id="narr-vis" value={visibility} onChange={e => setVisibility(e.target.value)}>
          <option value="">Chọn…</option>
          <option value="public" disabled={target?.visibility === 'members'}>Công khai</option>
          <option value="members">Chỉ thành viên</option>
        </select>
      </div>
      <p className="muted">Phạm vi được chốt khi bấm Xuất bản. Bài đã xuất bản vẫn đổi được phạm vi (ghi lý do).</p>
      {target?.visibility === 'members' && <p className="muted">Đích chỉ dành cho thành viên nên bài đọc chỉ được ở phạm vi Thành viên. Muốn công khai bài đọc, cần công khai đích trước.</p>}
      {visTooWide && <div className="error">Phạm vi bài đọc rộng hơn đích.</div>}
      <h3>3. Đối chiếu</h3>
      <ul className="narr-checks">{inspect.checks.map((c, i) => <li key={i}><span className={`pill ${LEVEL[c.level][1]}`}>{LEVEL[c.level][0]}</span> {c.message}</li>)}</ul>
      <div className="narr-row">
        <button className="button secondary" onClick={() => setPreview({ md: file.text, meta: { target_type: target?.type, target_id: target?.id, target_sha256: target?.sha256, visibility }, title: `Xem trước: ${file.name}` })}>Xem trước như người đọc</button>
        <button className="button primary" disabled={blocked || visTooWide || !!busy} onClick={upload}>{busy === 'upload' ? 'Đang lưu…' : 'Lưu bản nháp'}</button>
        {blocked && <span className="muted">{!target ? 'Chọn đích.' : !visibility ? 'Chọn phạm vi.' : 'Còn mục bị chặn ở phần đối chiếu.'}</span>}
      </div>
    </>}

    <h3>Các bài đọc</h3>
    {list.loading ? <p className="muted">Đang tải…</p> : !list.narratives.length ? <p className="muted">Chưa có bài đọc nào.</p> :
      <div className="table-wrap"><table className="readers-table">
        <thead><tr><th>Mã</th><th>Bài đọc</th><th>Gắn với</th><th>Bản</th><th>Trạng thái</th><th>Phạm vi</th><th>Tải lên</th><th></th></tr></thead>
        <tbody>{list.narratives.map(n => <tr key={n.narrative_id}>
          <td>{n.ticker}</td>
          <td><b>{n.title}</b><div className="muted">~{n.reading_minutes} phút · …{n.body_sha256.slice(-8)}{n.source_filename ? ` · ${n.source_filename}` : ''}</div></td>
          <td>{targetLabel(n)}</td>
          <td>v{n.version}</td>
          <td><span className={`pill ${STATUS[n.status]?.[1] || ''}`}>{STATUS[n.status]?.[0] || n.status}</span>{n.published_at && <div className="muted">{when(n.published_at)}</div>}</td>
          <td>{VIS[n.visibility]}</td>
          <td>{when(n.uploaded_at)}</td>
          <td className="narr-actions">
            <button className="button subtle" onClick={() => openPreview(n)}>Xem</button>
            {n.status === 'draft' && <button className="button primary" onClick={() => setPublishing(n)}>Duyệt…</button>}
            {n.status === 'draft' && <button className="button subtle" onClick={() => removeDraft(n)}>Xóa</button>}
            {n.status === 'published' && n.visibility === 'members' && <button className="button secondary" disabled={targetOf(n)?.visibility !== 'public'}
              title={targetOf(n)?.visibility === 'public' ? 'Nội dung và mã băm giữ nguyên.' : 'Đích đang chỉ dành cho thành viên. Công khai đích trước.'} onClick={() => changeVisibility(n, 'public')}>Chuyển sang Công khai…</button>}
            {n.status === 'published' && n.visibility === 'public' && <button className="button subtle" title="Nội dung và mã băm giữ nguyên." onClick={() => changeVisibility(n, 'members')}>Chuyển sang Chỉ thành viên…</button>}
            {(n.status === 'published' || n.status === 'superseded') && <button className="button subtle" onClick={() => withdraw(n)}>Thu hồi</button>}
          </td>
        </tr>)}</tbody>
      </table></div>}

    {publishing && <PublishForm n={publishing} target={targetOf(publishing)} call={call} onClose={() => setPublishing(null)} onDone={text => { setPublishing(null); setMsg({ tone: 'ok', text }); load() }} />}
    {preview && <div className="narr-preview">
      <div className="narr-row"><b>{preview.title}</b><button className="button subtle" onClick={() => setPreview(null)}>Đóng xem trước</button></div>
      <div className="preview-scroll"><NarrativePreview md={preview.md} meta={preview.meta} /></div>
    </div>}
  </section>
}

// Duyệt: rà soát theo checklist tài liệu 14 §7 (không chấm điểm), rồi gõ 8 ký tự cuối mã băm của file để xác nhận đúng bytes.
function PublishForm({ n, target, call, onClose, onDone }) {
  const targetMembers = target?.visibility !== 'public'
  const [vis, setVis] = useState(targetMembers ? 'members' : n.visibility)
  const [checks, setChecks] = useState({})
  const [note, setNote] = useState('')
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const hash8 = n.body_sha256.slice(-8)
  const done = useMemo(() => NARRATIVE_CHECKLIST.filter(([k]) => checks[k]).length, [checks])
  const submit = async () => {
    setBusy(true); setErr(null)
    const r = await call({ action: 'publish', narrative_id: n.narrative_id, approval_text: `Duyệt xuất bản bài đọc ${typed.trim()}`, visibility: vis, checklist: checks, review_note: note })
    setBusy(false)
    if (!r.ok) { setErr(r.data.checks ? r.data.checks.filter(c => c.level === 'error').map(c => c.message).join(' ') || r.data.error : r.data.error); return }
    onDone(`Đã xuất bản "${n.title}" · ${VIS[vis]}${r.data.superseded ? ', bản trước chuyển sang "đã thay"' : ''}${r.data.readback_ok ? ' · đọc lại khớp mã băm.' : ' · CẢNH BÁO: đọc lại không khớp.'}`)
  }
  return <div className="narr-publish">
    <h3>Duyệt và xuất bản: {n.title}</h3>
    <p className="muted">Phiên bản {n.version} · mã băm <span className="mono">{n.body_sha256}</span></p>
    <fieldset className="narr-vis-pick">
      <legend>Ai được đọc bài này?</legend>
      <label className={vis === 'public' ? 'on' : ''}><input type="radio" name="narr-pub-vis" value="public" checked={vis === 'public'} disabled={targetMembers} onChange={() => setVis('public')} />
        <b>Công khai</b><span className="muted">Mọi người đọc được, kể cả khách chưa đăng nhập. Xuất hiện trong API và MCP công khai.</span></label>
      <label className={vis === 'members' ? 'on' : ''}><input type="radio" name="narr-pub-vis" value="members" checked={vis === 'members'} onChange={() => setVis('members')} />
        <b>Chỉ thành viên</b><span className="muted">Chỉ thành viên đã đăng nhập và admin đọc được. Khách chưa đăng nhập không thấy bài.</span></label>
      {targetMembers && <p className="muted">{target ? 'Đích đang chỉ dành cho thành viên nên bài đọc chỉ được ở phạm vi Chỉ thành viên.' : 'Không thấy đích đang xuất bản.'}</p>}
    </fieldset>
    <p className="muted">Rà soát trước khi xuất bản (tài liệu 14 §7). Đây là ghi chú biên tập, không phải điểm hay Quality Gate.</p>
    <ul className="narr-checklist">{NARRATIVE_CHECKLIST.map(([k, q, d]) => <li key={k}><label>
      <input type="checkbox" checked={!!checks[k]} onChange={e => setChecks(c => ({ ...c, [k]: e.target.checked }))} /> <b>{q}</b> <span className="muted">{d}</span></label></li>)}</ul>
    <textarea value={note} onChange={e => setNote(e.target.value)} placeholder="Ghi chú rà soát (không bắt buộc)" style={{ minHeight: 70 }} />
    <div className="narr-row">
      <label htmlFor="narr-hash">Gõ 8 ký tự cuối mã băm</label>
      <input id="narr-hash" value={typed} onChange={e => setTyped(e.target.value)} placeholder={'…' + '•'.repeat(8)} maxLength={8} style={{ width: 140 }} className="mono" />
      <button className="button primary" disabled={busy || typed.trim().toLowerCase() !== hash8} onClick={submit}>{busy ? 'Đang xuất bản…' : 'Xuất bản'}</button>
      <button className="button subtle" onClick={onClose}>Hủy</button>
      <span className="muted">Đã rà {done}/{NARRATIVE_CHECKLIST.length} mục</span>
    </div>
    {err && <div className="error">Chưa xuất bản: {err}</div>}
  </div>
}
