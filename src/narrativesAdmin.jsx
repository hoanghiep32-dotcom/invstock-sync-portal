// Admin · Bài đọc (Research Narrative): tải file .md, đối chiếu với snapshot hoặc chuyên đề, xem trước, duyệt bằng mã băm, xuất bản.
// Bài đọc nằm ngoài payload: không sửa snapshot, Note, schema hay validator.
// Sửa bài: sửa ngay trong admin (khi vừa nạp file, hoặc từ một bài đã có) rồi lưu thành phiên bản mới. Bản cũ không bị ghi đè;
// bản nháp cũ chưa từng xuất bản thì xóa hẳn được sau khi lưu bản mới.
import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'
import { NarrativePreview } from './library.jsx'
import { RowMenu, FilePick, Hash } from './adminUi.jsx'
import { narrativeStale, tickerHref } from './adminFresh.js'
import { NARRATIVE_CHECKLIST } from '../supabase/functions/_shared/narrative.js'

const FN = `${SUPABASE_URL}/functions/v1/lib-narratives`
const when = v => v ? new Date(v).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '—'
const STATUS = { draft: ['Nháp', 'warn'], published: ['Đang xuất bản', 'ok'], superseded: ['Đã thay bằng bản mới', ''], withdrawn: ['Đã thu hồi', 'bad'] }
const VIS = { public: 'Công khai', members: 'Chỉ thành viên' }
const SHOW = { main: 'Theo mã', draft: 'Nháp', published: 'Đang xuất bản', old: 'Bản cũ' }
const LEVEL = { ok: ['Đạt', 'ok'], warn: ['Cần xem', 'warn'], error: ['Chặn', 'bad'] }
const PARENT_FK = /parent_narrative_id|lib_narratives_parent_narrative_id_fkey|foreign key/i

export default function NarrativesAdminPanel({ session, lists }) {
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

  const [file, setFile] = useState(null) // { name, text, original, source? }  source = bài đã có đang được sửa
  const [dropSource, setDropSource] = useState(true)
  const editorRef = useRef(null)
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
    setFile({ name: f.name, text, original: text })
    runInspect(text, '')
  }
  // Sửa nội dung: kiểm tra lại sau khi ngừng gõ một chút.
  const editTimer = useRef(null)
  const onEdit = text => {
    setFile(f => ({ ...f, text }))
    clearTimeout(editTimer.current)
    editTimer.current = setTimeout(() => runInspect(text, targetId), 900)
  }
  useEffect(() => () => clearTimeout(editTimer.current), [])
  const dirty = !!file && file.text !== file.original
  useEffect(() => {
    if (!dirty) return
    const warn = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const resetWork = () => { setFile(null); setInspect(null); setTargetId(''); setVisibility(''); setPreview(null) }
  const cancelWork = () => { if (dirty && !window.confirm('Bỏ các chỗ đã sửa chưa lưu?')) return; resetWork(); setMsg(null) }
  // Mở một bài đã có để sửa: nội dung điền sẵn, giữ nguyên đích và phạm vi; lưu ra thành phiên bản mới.
  const editExisting = async n => {
    if (dirty && !window.confirm('Đang có bài sửa dở chưa lưu. Bỏ để mở bài này?')) return
    const res = await fetch(`${FN}?action=admin_get&id=${n.narrative_id}`, { headers })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.success) { setMsg({ tone: 'error', text: `Không mở được: ${data.error || res.status}` }); return }
    setMsg(null); setPreview(null); setInspect(null)
    setFile({ name: data.source_filename || `${data.ticker}-v${data.version}.md`, text: data.body_md, original: data.body_md, source: data })
    setDropSource(data.status === 'draft')
    setTargetId(data.target_id); setVisibility(data.visibility)
    runInspect(data.body_md, data.target_id)
    setTimeout(() => editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }
  const onTarget = id => { setTargetId(id); if (file) runInspect(file.text, id) }
  const blocked = !inspect || inspect.checks.some(c => c.level === 'error') || !target || !visibility
  const nextVersion = Math.max(0, ...list.narratives.filter(n => n.target_id === targetId).map(n => n.version)) + 1
  const visTooWide = target && visibility === 'public' && target.visibility === 'members'
  const upload = async () => {
    setBusy('upload'); setMsg(null)
    clearTimeout(editTimer.current)
    const r = await call({ action: 'upload', body_md: file.text, filename: file.name, target_type: target.type, target_id: target.id, target_sha256: target.sha256, visibility })
    setBusy('')
    if (!r.ok) { setMsg({ tone: 'error', text: `Chưa lưu: ${r.data.error}` }); if (r.data.checks) setInspect(i => ({ ...i, checks: r.data.checks })); return }
    let text = `Đã lưu bản nháp phiên bản ${r.data.narrative.version}${r.data.readback_ok ? ' · đọc lại khớp mã băm' : ' · CẢNH BÁO: đọc lại không khớp mã băm'}.`
    let tone = 'ok'
    const src = file.source
    if (src && src.status === 'draft' && dropSource) {
      const d = await call({ action: 'delete_draft', narrative_id: src.narrative_id })
      if (d.ok) text += ` Đã xóa hẳn bản nháp cũ (phiên bản ${src.version}).`
      else { tone = 'error'; text += ` Chưa xóa được bản nháp cũ phiên bản ${src.version}: ${PARENT_FK.test(String(d.data.error)) ? 'hàm lib-narratives trên máy chủ chưa được cập nhật' : d.data.error}. Có thể bấm Xóa ở danh sách sau.` }
    }
    setMsg({ tone, text: `${text} Duyệt và xuất bản ở danh sách bên dưới.` })
    resetWork()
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
  const [show, setShow] = useState('main')
  const [expanded, setExpanded] = useState({})
  const counts = { main: 0, draft: list.narratives.filter(n => n.status === 'draft').length, published: list.narratives.filter(n => n.status === 'published').length, old: list.narratives.filter(n => n.status === 'superseded' || n.status === 'withdrawn').length }
  // Gom theo mã: bản đang xuất bản và nháp luôn hiện; bản đã thay hoặc thu hồi gập vào "N bản cũ".
  const groups = useMemo(() => {
    const m = new Map()
    const rank = { draft: 0, published: 1, superseded: 2, withdrawn: 3 }
    const keep = n => show === 'main' || (show === 'old' ? n.status === 'superseded' || n.status === 'withdrawn' : n.status === show)
    for (const n of list.narratives) { if (!keep(n)) continue; if (!m.has(n.ticker)) m.set(n.ticker, []); m.get(n.ticker).push(n) }
    return [...m.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0]))).map(([ticker, xs]) => {
      const all = xs.sort((a, b) => rank[a.status] - rank[b.status] || b.version - a.version || String(b.uploaded_at).localeCompare(String(a.uploaded_at)))
      const main = all.filter(n => n.status === 'draft' || n.status === 'published')
      return { ticker, all, main: main.length ? main : all.slice(0, 1), old: main.length ? all.filter(n => !main.includes(n)) : all.slice(1) }
    })
  }, [list.narratives, show])
  const targetLabel = n => list.targets.find(t => t.id === n.target_id)?.label || `${n.target_type === 'record' ? 'Snapshot' : 'Chuyên đề'} ${n.target_id.slice(0, 8)}`

  return <section className="panel">
    <h2 className="dup-title">Bài đọc (Research Narrative)</h2>
    <p className="muted">Tải lên file <b>.md</b> đã biên tập. Bài đọc gắn với đúng một snapshot (record + SHA-256) hoặc một chuyên đề (Note Version + SHA-256),
      hiển thị trước phần số liệu trên hồ sơ cổ phiếu. Bài đọc không thay đổi snapshot, Note hay kết luận. Sửa bài ngay tại đây (bấm <b>Sửa</b> ở danh sách, hoặc sửa ngay sau khi chọn file); bản sửa được lưu thành phiên bản mới, bản cũ giữ nguyên.</p>
    {list.error && <div className="error">Lỗi: {list.error}{/404|not.?found|Failed to fetch/i.test(list.error) ? ' (hàm lib-narratives hoặc bảng lib_narratives chưa triển khai?)' : ''}</div>}
    {msg && <div className={msg.tone === 'error' ? 'error' : 'notice'}>{msg.text}</div>}

    <div ref={editorRef} />
    {file?.source ? <div className="narr-editing">
      <div><b>Đang sửa: {file.source.title}</b>
        <span className="muted">Từ phiên bản {file.source.version} · {STATUS[file.source.status]?.[0] || file.source.status} · tải lên {when(file.source.uploaded_at)}. Bản này giữ nguyên; chỗ sửa được lưu thành phiên bản mới.</span></div>
      <button className="button subtle" onClick={cancelWork}>Đóng</button>
    </div> : <>
    <h3>1. Tải file</h3>
    <div className={`narr-row drop-zone${dragging ? ' over' : ''}`}
      onDragOver={e => { e.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)}
      onDrop={e => { e.preventDefault(); setDragging(false); onFile(e) }}>
      <FilePick label="Chọn file .md" accept=".md,.markdown,text/markdown,text/plain" onChange={onFile} />
      <span className="muted">hoặc kéo thả file .md vào đây</span>
      {busy === 'inspect' && <span className="muted">Đang đối chiếu…</span>}
    </div>
    </>}
    {file?.source && busy === 'inspect' && !inspect && <p className="muted">Đang mở bài…</p>}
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
      <h3>3. Sửa và xem trước</h3>
      <p className="muted">Sửa thẳng nội dung Markdown; bên phải là bài như người đọc sẽ thấy. Phần đối chiếu bên dưới tự kiểm tra lại sau khi bạn ngừng gõ.</p>
      <NarrativeEditor text={file.text} original={file.original} onChange={onEdit}
        meta={{ target_type: target?.type, target_id: target?.id, target_sha256: target?.sha256, visibility }}
        originalLabel={file.source ? `phiên bản ${file.source.version}` : 'file gốc'} />
      <h3>4. Đối chiếu</h3>
      <ul className="narr-checks">{inspect.checks.map((c, i) => <li key={i}><span className={`pill ${LEVEL[c.level][1]}`}>{LEVEL[c.level][0]}</span> {c.message}</li>)}</ul>
      <div className="narr-row">
        <button className="button secondary" onClick={() => setPreview({ md: file.text, meta: { target_type: target?.type, target_id: target?.id, target_sha256: target?.sha256, visibility }, title: `Xem trước: ${file.name}` })}>Xem trước như người đọc</button>
        <button className="button primary" disabled={blocked || visTooWide || !!busy || (file.source && !dirty)} onClick={upload}>
          {busy === 'upload' ? 'Đang lưu…' : file.source || dirty ? `Lưu thành phiên bản ${nextVersion} (nháp)` : 'Lưu bản nháp'}</button>
        <button className="button subtle" disabled={!!busy} onClick={cancelWork}>Hủy</button>
        {file.source && !dirty ? <span className="muted">Chưa có chỗ nào được sửa.</span>
          : blocked && <span className="muted">{!target ? 'Chọn đích.' : !visibility ? 'Chọn phạm vi.' : 'Còn mục bị chặn ở phần đối chiếu.'}</span>}
      </div>
      {file.source?.status === 'draft' && <label className="narr-drop-old">
        <input type="checkbox" checked={dropSource} onChange={e => setDropSource(e.target.checked)} />
        Sau khi lưu, xóa hẳn bản nháp cũ (phiên bản {file.source.version}). Bản này chưa từng xuất bản nên xóa được.</label>}
      {file.source && file.source.status !== 'draft' && <p className="muted">Phiên bản {file.source.version} đã từng xuất bản nên được giữ lại làm lịch sử.
        Khi bạn xuất bản bản mới, bản đang xuất bản tự chuyển sang "Đã thay bằng bản mới".</p>}
    </>}

    <div className="section-head narr-list-head"><h3>Các bài đọc</h3>
      <div className="seg" role="group" aria-label="Lọc theo trạng thái">{Object.entries(SHOW).map(([k, l]) => <button key={k} type="button" className={show === k ? 'on' : ''} onClick={() => setShow(k)}>{l}{counts[k] ? ` · ${counts[k]}` : ''}</button>)}</div></div>
    {list.loading ? <p className="muted">Đang tải…</p> : !list.narratives.length ? <p className="muted">Chưa có bài đọc nào.</p> : !groups.length ? <p className="muted">Không có bài đọc nào ở trạng thái này.</p> :
      <div className="adm-table-wrap"><table className="adm-table narr-table">
        <thead><tr><th>Mã</th><th>Bài đọc</th><th>Trạng thái</th><th>Phạm vi</th><th className="acts"><span className="dup-title">Thao tác</span></th></tr></thead>
        <tbody>{groups.map(g => {
          const open = expanded[g.ticker] || show !== 'main'
          const rows = show === 'main' ? (open ? [...g.main, ...g.old] : g.main) : g.all
          return rows.map((n, k) => <tr key={n.narrative_id} className={show === 'main' && !g.main.includes(n) ? 'sub' : undefined}>
            {k === 0 ? <th scope="row" rowSpan={rows.length} className="narr-ticker"><a href={tickerHref(g.ticker)} title="Mở hồ sơ mã"><b>{g.ticker}</b></a>
              {show === 'main' && g.old.length > 0 && <button type="button" className="link-btn" onClick={() => setExpanded({ ...expanded, [g.ticker]: !open })}>{open ? 'Ẩn bản cũ' : `${g.old.length} bản cũ`}</button>}</th> : null}
            <td><b className="narr-title">{n.title}</b><small>v{n.version} · {targetLabel(n)} · <Hash value={n.body_sha256} />{n.source_filename ? ` · ${n.source_filename}` : ''}</small></td>
            <td className="nowrap"><span className={`pill ${STATUS[n.status]?.[1] || ''}`}>{STATUS[n.status]?.[0] || n.status}</span>
              {(() => { const st = narrativeStale(n, lists?.pub, lists?.ops); return st ? <span className="pill warn narr-stale" title={`${st.text}. Đọc lại bài và tải bản mới nếu số liệu đã đổi.`}>Cần xem lại · R{st.from}→R{st.to}</span> : null })()}<small>{n.status === 'withdrawn' ? `thu hồi ${when(n.withdrawn_at)}` : n.published_at ? `đăng ${when(n.published_at)}` : `tải lên ${when(n.uploaded_at)}`}</small></td>
            <td className="nowrap">{VIS[n.visibility]}</td>
            <td className="acts">
              {n.status === 'draft' && <button className="button primary" onClick={() => setPublishing(n)}>Duyệt…</button>}
              <button className="button subtle" onClick={() => openPreview(n)}>Xem</button>
              <button className="button secondary" onClick={() => editExisting(n)} title="Mở nội dung để sửa, lưu thành phiên bản mới">Sửa</button>
              <RowMenu label={`Thao tác khác cho ${n.ticker} v${n.version}`} items={[
                n.status === 'published' && n.visibility === 'members' && { label: 'Chuyển sang Công khai…', disabled: targetOf(n)?.visibility !== 'public', title: targetOf(n)?.visibility === 'public' ? 'Nội dung và mã băm giữ nguyên.' : 'Đích đang chỉ dành cho thành viên. Công khai đích trước.', onClick: () => changeVisibility(n, 'public') },
                n.status === 'published' && n.visibility === 'public' && { label: 'Chuyển sang Chỉ thành viên…', title: 'Nội dung và mã băm giữ nguyên.', onClick: () => changeVisibility(n, 'members') },
                n.status === 'published' && { label: 'Xem trên trang công khai ↗', href: `/co-phieu/${n.ticker}${n.exchange && n.exchange !== 'HOSE' ? `?san=${n.exchange}` : ''}`, external: true },
                (n.status === 'published' || n.status === 'superseded') && { label: 'Thu hồi…', tone: 'bad', onClick: () => withdraw(n) },
                n.status === 'draft' && { label: 'Xóa bản nháp', tone: 'bad', onClick: () => removeDraft(n) }
              ]} />
            </td>
          </tr>)
        })}</tbody>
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

// Khung sửa bài đọc: soạn Markdown bên trái, xem trước như người đọc bên phải; "So sánh" cho thấy các dòng đã đổi so với bản gốc.
function NarrativeEditor({ text, original, onChange, meta, originalLabel }) {
  const [mode, setMode] = useState('split') // write | split | preview | diff
  const shown = useDeferredValue(text)
  const ref = useRef(null)
  const words = useMemo(() => shown.split(/\s+/).filter(Boolean).length, [shown])
  const changed = text !== original
  const diff = useMemo(() => mode === 'diff' ? lineDiff(original, shown) : null, [mode, original, shown])
  const wrap = (before, after, sample) => {
    const el = ref.current; if (!el) return
    const { selectionStart: a, selectionEnd: b } = el
    const sel = text.slice(a, b) || sample
    onChange(text.slice(0, a) + before + sel + after + text.slice(b))
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + before.length, a + before.length + sel.length) })
  }
  const prefix = p => {
    const el = ref.current; if (!el) return
    const a = text.lastIndexOf('\n', el.selectionStart - 1) + 1
    onChange(text.slice(0, a) + p + text.slice(a))
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(el.selectionStart + p.length, el.selectionStart + p.length) })
  }
  return <div className={`ed narr-ed ed-mode-${mode === 'diff' ? 'preview' : mode}`}>
    <div className="ed-bar">
      {changed ? <span className="ed-dirty">Đã sửa, chưa lưu</span> : <span className="muted">Chưa sửa gì</span>}
      {changed && <button type="button" className="button subtle" onClick={() => { if (window.confirm(`Bỏ hết chỗ đã sửa, quay về ${originalLabel}?`)) onChange(original) }}>Hoàn tác tất cả</button>}
      <span className="ed-modes" role="group" aria-label="Kiểu xem">
        {[['write', 'Soạn'], ['split', 'Song song'], ['preview', 'Xem trước'], ['diff', 'So sánh']].map(([k, l]) =>
          <button key={k} type="button" className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{l}</button>)}
      </span>
    </div>
    {mode === 'diff' ? <DiffView diff={diff} label={originalLabel} /> : <div className="ed-grid">
      <div className="ed-write">
        <div className="ed-tools" role="toolbar" aria-label="Định dạng">
          <button type="button" title="Tiêu đề mục" onClick={() => prefix('## ')}>H2</button>
          <button type="button" title="Tiêu đề nhỏ" onClick={() => prefix('### ')}>H3</button>
          <button type="button" title="In đậm" onClick={() => wrap('**', '**', 'chữ đậm')}><b>B</b></button>
          <button type="button" title="In nghiêng" onClick={() => wrap('*', '*', 'chữ nghiêng')}><i>I</i></button>
          <button type="button" title="Trích dẫn" onClick={() => prefix('> ')}>❝</button>
          <button type="button" title="Danh sách" onClick={() => prefix('- ')}>• List</button>
          <span className="muted ed-count">{words.toLocaleString('vi-VN')} chữ</span>
        </div>
        <textarea ref={ref} className="ed-body" value={text} onChange={e => onChange(e.target.value)} spellCheck={false} aria-label="Nội dung Markdown" />
      </div>
      <div className="ed-preview" aria-label="Xem trước như người đọc">
        <div className="ed-preview-flag">Xem trước như người đọc</div>
        <NarrativePreview md={shown} meta={meta} />
      </div>
    </div>}
  </div>
}

export function DiffView({ diff, label }) {
  if (!diff) return null
  if (diff.tooBig) return <p className="muted">Bài thay đổi quá nhiều để so sánh từng dòng.</p>
  const add = diff.rows.filter(r => r.t === '+').length, del = diff.rows.filter(r => r.t === '-').length
  if (!add && !del) return <p className="muted">Không có dòng nào khác {label}.</p>
  // Chỉ hiện các dòng đổi và 2 dòng xung quanh; phần giống nhau dài thì gộp lại.
  const keep = diff.rows.map((r, i) => r.t !== '=' || diff.rows.slice(Math.max(0, i - 2), i + 3).some(x => x.t !== '='))
  const out = []
  diff.rows.forEach((r, i) => {
    if (keep[i]) out.push(<div key={i} className={`narr-diff-line ${r.t === '+' ? 'add' : r.t === '-' ? 'del' : ''}`}><span>{r.t === '=' ? ' ' : r.t}</span>{r.s || ' '}</div>)
    else if (keep[i - 1] !== false) out.push(<div key={i} className="narr-diff-gap">…</div>)
  })
  return <div className="narr-diff">
    <p className="muted">So với {label}: <b className="narr-diff-n add">+{add}</b> dòng thêm, <b className="narr-diff-n del">−{del}</b> dòng bỏ.</p>
    <div className="narr-diff-body">{out}</div>
  </div>
}

// So sánh theo dòng (dãy con chung dài nhất), bỏ qua phần đầu và cuối giống nhau.
export function lineDiff(a, b) {
  const A = String(a).split('\n'), B = String(b).split('\n')
  let s = 0
  while (s < A.length && s < B.length && A[s] === B[s]) s++
  let ea = A.length, eb = B.length
  while (ea > s && eb > s && A[ea - 1] === B[eb - 1]) { ea--; eb-- }
  const x = A.slice(s, ea), y = B.slice(s, eb), n = x.length, m = y.length
  if ((n + 1) * (m + 1) > 6_000_000) return { tooBig: true }
  const L = new Uint32Array((n + 1) * (m + 1)), W = m + 1
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    L[i * W + j] = x[i] === y[j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1])
  const rows = A.slice(0, s).map(t => ({ t: '=', s: t }))
  let i = 0, j = 0
  while (i < n && j < m) {
    if (x[i] === y[j]) { rows.push({ t: '=', s: x[i] }); i++; j++ }
    else if (L[(i + 1) * W + j] >= L[i * W + j + 1]) rows.push({ t: '-', s: x[i++] })
    else rows.push({ t: '+', s: y[j++] })
  }
  while (i < n) rows.push({ t: '-', s: x[i++] })
  while (j < m) rows.push({ t: '+', s: y[j++] })
  A.slice(ea).forEach(t => rows.push({ t: '=', s: t }))
  return { rows }
}
