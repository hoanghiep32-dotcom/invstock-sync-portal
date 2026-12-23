// Admin · Bài đọc (Research Narrative): tải file .md, đối chiếu với snapshot hoặc chuyên đề, xem trước, duyệt bằng mã băm, xuất bản.
// Bài đọc nằm ngoài payload: không sửa snapshot, Note, schema hay validator.
// Sửa bài: sửa ngay trong admin (khi vừa nạp file, hoặc từ một bài đã có) rồi lưu thành phiên bản mới. Bản cũ không bị ghi đè;
// bản nháp cũ chưa từng xuất bản thì xóa hẳn được sau khi lưu bản mới.
import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'
import { NarrativePreview } from './library.jsx'
import { RowMenu, FilePick, Hash } from './adminUi.jsx'
import { narrativeStale, tickerHref } from './adminFresh.js'
import { MissingTicker } from './tickerCatalog.jsx'
import { toast, toastLater } from './adminToast.jsx'
import { NARRATIVE_CHECKLIST } from '../supabase/functions/_shared/narrative.js'
import { CALLOUTS } from './narrative.jsx'
import { TableDialog, tableAt, looksTabular, parseTsv, fromRows } from './tableEditor.jsx'
import { useAssist, loadTickers } from './articleEditorAssist.jsx'
import { useGlossaryTerms } from './glossary.jsx'
import { ScheduleDialog, whenVi } from './articleSeo.jsx'

const FN = `${SUPABASE_URL}/functions/v1/lib-narratives`
const when = v => v ? new Date(v).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '—'
const STATUS = { draft: ['Nháp', 'warn'], published: ['Đang xuất bản', 'ok'], superseded: ['Đã thay bằng bản mới', ''], withdrawn: ['Đã thu hồi', 'bad'] }
const VIS = { public: 'Công khai', members: 'Chỉ thành viên' }
const SHOW = { main: 'Theo mã', draft: 'Nháp', published: 'Đang xuất bản', old: 'Bản cũ' }
const LEVEL = { ok: ['Đạt', 'ok'], warn: ['Cần xem', 'warn'], error: ['Chặn', 'bad'] }
const SCHED_ERR = { at_in_past: 'Giờ này đã qua. Chọn giờ sau hiện tại ít nhất 1 phút.', at_too_far: 'Chỉ hẹn được trong vòng một năm.', narrative_not_draft: 'Bài không còn là nháp.' }
// Giờ ngắn kiểu 07:00 06/12 theo giờ Việt Nam, cho nhãn trong bảng.
const whenShort = v => new Date(v).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })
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
  const resetWork = () => { clearNarrDraft(file); setFile(null); setInspect(null); setTargetId(''); setVisibility(''); setPreview(null) }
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
  const sugg = useMemo(() => inspect && file ? suggestTargets(list.targets, inspect, file) : null, [list.targets, inspect?.detected?.id, inspect?.title, inspect?.cutoff, file?.name]) // eslint-disable-line react-hooks/exhaustive-deps
  const otherTargets = sugg ? list.targets.filter(t => t.ticker !== sugg.ticker) : list.targets
  const blocked = !inspect || inspect.checks.some(c => c.level === 'error') || !target || !visibility
  const nextVersion = Math.max(0, ...list.narratives.filter(n => n.target_id === targetId).map(n => n.version)) + 1
  // Chỉ snapshot chặn bài đọc rộng hơn đích; chuyên đề thì bài đọc công khai được dù dữ liệu chuyên đề chỉ thành viên.
  const visTooWide = target && target.type === 'record' && visibility === 'public' && target.visibility === 'members'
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
    if (r.ok) { setMsg(null); toast(`Đã thu hồi bài đọc ${n.ticker} v${n.version}.`) } else setMsg({ tone: 'error', text: `Chưa thu hồi: ${r.data.error}` })
    load()
  }
  // Xóa nháp: ẩn ngay, 10 giây sau mới xóa thật trên máy chủ; bấm Hoàn tác trong lúc đó là giữ lại.
  const [hidden, setHidden] = useState(new Set())
  const removeDraft = n => {
    setHidden(h => new Set(h).add(n.narrative_id))
    const unhide = () => setHidden(h => { const x = new Set(h); x.delete(n.narrative_id); return x })
    toastLater(`Đã xóa bản nháp ${n.ticker} v${n.version}.`, async () => {
      const r = await call({ action: 'delete_draft', narrative_id: n.narrative_id })
      if (!r.ok) throw new Error(r.data.error || 'lỗi')
    }, { onUndo: unhide, onDone: () => { unhide(); load() }, onError: unhide })
  }
  const targetOf = n => list.targets.find(t => t.id === n.target_id)
  const unschedule = async n => {
    const r = await call({ action: 'unschedule', narrative_id: n.narrative_id })
    if (r.ok) { setMsg(null); toast(`Đã bỏ hẹn giờ ${n.ticker} v${n.version}. Bài vẫn là nháp.`) } else setMsg({ tone: 'error', text: `Chưa bỏ được hẹn giờ: ${r.data.error}` })
    load()
  }
  // Đổi phạm vi bài đang xuất bản: Công khai ↔ Chỉ thành viên. Nội dung và mã băm giữ nguyên; lý do được ghi nhật ký.
  // Chỉ đổi phạm vi bài đọc. Phạm vi dữ liệu và bằng chứng của chuyên đề không đổi theo (từ 2026-12-07).
  const changeVisibility = async (n, vis) => {
    const t = targetOf(n)
    const reason = window.prompt(`Chuyển bài đọc "${n.title}" sang ${VIS[vis]}.` +
      (n.target_type === 'note_version' && t ? `\nDữ liệu và bằng chứng của chuyên đề giữ phạm vi ${VIS[t.visibility]}.` : '') +
      `\nLý do (ít nhất 5 ký tự, lưu vào nhật ký):`)
    if (!reason) return
    const r = await call({ action: 'set_visibility', narrative_id: n.narrative_id, expected_sha256: n.body_sha256, visibility: vis, reason })
    const e = String(r.data.error || '')
    if (r.ok) {
      setMsg(null)
      const back = n.visibility
      const noteChanged = r.data.note?.status === 'changed'
      if (r.data.status === 'unchanged' && !noteChanged) toast(`Bài đọc đã ở phạm vi ${VIS[vis]} từ trước.`)
      else toast(`Đã chuyển ${n.ticker} v${n.version}${noteChanged ? ' và chuyên đề' : ''} sang ${VIS[vis]} · đọc lại khớp mã băm.`, { undo: async () => {
        const u = await call({ action: 'set_visibility', narrative_id: n.narrative_id, expected_sha256: n.body_sha256, visibility: back, reason: `Hoàn tác: ${reason}`.slice(0, 500) })
        load()
        if (!u.ok) throw new Error(u.data.error || 'lỗi')
      } })
    } else setMsg({ tone: 'error', text: `Chưa đổi phạm vi: ${visErr(e)}` })
    load()
  }
  const [show, setShow] = useState('main')
  const [scope, setScope] = useState('all') // lọc Phạm vi: all | public | members
  const [tick, setTick] = useState('') // lọc theo mã cổ phiếu, '' = tất cả
  const tickCounts = useMemo(() => { const m = {}; for (const n of list.narratives) m[n.ticker] = (m[n.ticker] || 0) + 1; return Object.entries(m).sort((a, b) => a[0].localeCompare(b[0])) }, [list.narratives])
  const [expanded, setExpanded] = useState({})
  const scopeCounts = { all: list.narratives.length, public: list.narratives.filter(n => n.visibility === 'public').length, members: list.narratives.filter(n => n.visibility === 'members').length }
  const counts = { main: 0, draft: list.narratives.filter(n => n.status === 'draft').length, published: list.narratives.filter(n => n.status === 'published').length, old: list.narratives.filter(n => n.status === 'superseded' || n.status === 'withdrawn').length }
  // Gom theo mã: bản đang xuất bản và nháp luôn hiện; bản đã thay hoặc thu hồi gập vào "N bản cũ".
  const groups = useMemo(() => {
    const m = new Map()
    const rank = { draft: 0, published: 1, superseded: 2, withdrawn: 3 }
    const keep = n => show === 'main' || (show === 'old' ? n.status === 'superseded' || n.status === 'withdrawn' : n.status === show)
    for (const n of list.narratives) { if (!keep(n) || (scope !== 'all' && n.visibility !== scope) || (tick && n.ticker !== tick) || hidden.has(n.narrative_id)) continue; if (!m.has(n.ticker)) m.set(n.ticker, []); m.get(n.ticker).push(n) }
    return [...m.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0]))).map(([ticker, xs]) => {
      const all = xs.sort((a, b) => rank[a.status] - rank[b.status] || b.version - a.version || String(b.uploaded_at).localeCompare(String(a.uploaded_at)))
      const main = all.filter(n => n.status === 'draft' || n.status === 'published')
      return { ticker, all, main: main.length ? main : all.slice(0, 1), old: main.length ? all.filter(n => !main.includes(n)) : all.slice(1) }
    })
  }, [list.narratives, show, scope, tick, hidden])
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
        <div className="ni-title"><span className="muted">Tiêu đề</span><b title={inspect.title || ''}>{inspect.title || '—'}</b>{inspect.subtitle && <small title={inspect.subtitle}>{inspect.subtitle}</small>}</div>
        <div><span className="muted">Độ dài</span><b>{inspect.words.toLocaleString('vi-VN')} từ · ~{inspect.reading_minutes} phút</b><small>{inspect.headings.length} tiêu đề · {(inspect.bytes / 1000).toFixed(1)} KB</small></div>
        <div><span className="muted">Cutoff / biên tập</span><b>{inspect.cutoff || '—'} / {inspect.edited_on || '—'}</b></div>
        <div title={inspect.body_sha256}><span className="muted">Mã băm file</span><b className="mono">…{inspect.body_sha256.slice(-8)}</b><small>SHA-256 (rê chuột xem đủ)</small></div>
        <div><span className="muted">Đích ghi trong bài</span><b>{inspect.detected ? (inspect.detected.type === 'record' ? 'Snapshot' : 'Note Version') : 'Không thấy'}</b>
          {inspect.detected && <small className="mono" title={`${inspect.detected.id} · ${inspect.detected.sha256}`}>{inspect.detected.id} · …{inspect.detected.sha256.slice(-8)}</small>}</div>
      </div>
      <h3>2. Đích và phạm vi</h3>
      <div className="narr-target">
        <label htmlFor="narr-target">Gắn với</label>
        <select id="narr-target" value={targetId} onChange={e => onTarget(e.target.value)}>
          <option value="">Chọn snapshot hoặc chuyên đề…</option>
          {sugg && <optgroup label={`Mã ${sugg.ticker} (${sugg.why})`}>{sugg.ranked.map(t => <option key={t.id} value={t.id}>{t.label} · {VIS[t.visibility]}{inspect.detected?.id === t.id ? ' · khớp bài' : ''}</option>)}</optgroup>}
          {sugg ? <optgroup label="Mã khác">{otherTargets.map(t => <option key={t.id} value={t.id}>{t.label} · {VIS[t.visibility]}</option>)}</optgroup>
            : list.targets.map(t => <option key={t.id} value={t.id}>{t.label} · {VIS[t.visibility]}{inspect.detected?.id === t.id ? ' · khớp bài' : ''}</option>)}
        </select>
        <label htmlFor="narr-vis" title="Chọn lại được ở bước Duyệt và xuất bản">Phạm vi dự kiến</label>
        <select id="narr-vis" value={visibility} onChange={e => setVisibility(e.target.value)}>
          <option value="">Chọn…</option>
          <option value="public" disabled={target?.type === 'record' && target?.visibility === 'members'}>Công khai</option>
          <option value="members">Chỉ thành viên</option>
        </select>
      </div>
      {sugg && sugg.top.length > 0 && <div className="narr-sugg"><span className="muted">Gợi ý gắn với</span>
        {sugg.top.map(t => <button key={t.id} type="button" className={`narr-sugg-chip${t.id === targetId ? ' on' : ''}`} onClick={() => t.id !== targetId && onTarget(t.id)} title={`${t.label} · ${VIS[t.visibility]}${t.cutoff ? ` · cutoff ${t.cutoff}` : ''}`}>
          {t.id === targetId && <i aria-hidden="true">✓</i>}{t.label}{t.hint ? <small>{t.hint}</small> : null}</button>)}
        <small className="muted">Nhận ra mã {sugg.ticker} {sugg.why}.</small></div>}
      {target?.ticker && <MissingTicker session={session} ticker={target.ticker} exchange={target.exchange} what="đích của bài đọc" />}
      <p className="muted">Phạm vi được chốt khi bấm Xuất bản. Bài đã xuất bản vẫn đổi được phạm vi (ghi lý do).</p>
      {target?.type === 'record' && target?.visibility === 'members' && <p className="muted">Snapshot đích chỉ dành cho thành viên nên bài đọc chỉ được ở phạm vi Thành viên. Muốn công khai bài đọc, cần công khai snapshot trước.</p>}
      {target?.type === 'note_version' && target?.visibility === 'members' && <p className="muted">Dữ liệu và bằng chứng của chuyên đề chỉ dành cho thành viên. Bài đọc vẫn để Công khai được: khách đọc được bài, còn phần dữ liệu bị khóa.</p>}
      {visTooWide && <div className="error">Phạm vi bài đọc rộng hơn snapshot.</div>}
      <h3>3. Sửa và xem trước</h3>
      <p className="muted">Sửa thẳng nội dung Markdown; bên phải là bài như người đọc sẽ thấy. Phần đối chiếu bên dưới tự kiểm tra lại sau khi bạn ngừng gõ.</p>
      <NarrativeEditor text={file.text} original={file.original} onChange={onEdit}
        meta={{ target_type: target?.type, target_id: target?.id, target_sha256: target?.sha256, visibility }}
        originalLabel={file.source ? `phiên bản ${file.source.version}` : 'file gốc'}
        draftKey={narrDraftKey(file)} headers={headers} key={narrDraftKey(file)} />
      <h3>4. Đối chiếu</h3>
      <ul className="narr-checks">{inspect.checks.map((c, i) => <li key={i}><span className={`pill ${LEVEL[c.level][1]}`}>{LEVEL[c.level][0]}</span> {c.message}</li>)}</ul>
      <div className="narr-row narr-acts">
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
      {file.source?.scheduled_at && <p className="notice">Phiên bản {file.source.version} đang hẹn đăng {whenVi(file.source.scheduled_at)}. Bản mới có mã băm khác nên không kế thừa giờ hẹn:
        sau khi lưu, hãy Duyệt và hẹn giờ lại cho bản mới{dropSource ? ' (bản cũ bị xóa thì giờ hẹn cũ cũng mất)' : ', và bỏ hẹn giờ ở bản cũ nếu không muốn nó tự đăng'}.</p>}
      {file.source && file.source.status !== 'draft' && <p className="muted">Phiên bản {file.source.version} đã từng xuất bản nên được giữ lại làm lịch sử.
        Khi bạn xuất bản bản mới, bản đang xuất bản tự chuyển sang "Đã thay bằng bản mới".</p>}
    </>}

    <div className="section-head narr-list-head"><h3>Các bài đọc</h3>
    {list.narratives.length > 0 && <>
      <span className="narr-filter narr-tick-filter"><label className="muted" htmlFor="narr-tick">Mã</label>
        <select id="narr-tick" className={`narr-tick${tick ? ' on' : ''}`} value={tick} onChange={e => setTick(e.target.value)}>
          <option value="">Tất cả mã · {tickCounts.length}</option>
          {tickCounts.map(([t, c]) => <option key={t} value={t}>{t} · {c}</option>)}
        </select>{tick && <button type="button" className="link-btn" onClick={() => setTick('')}>Bỏ lọc</button>}</span>
    </>}</div>
    {list.narratives.length > 0 && <div className="narr-filters">
      <span className="narr-filter"><span className="muted">Trạng thái</span>
        <span className="seg" role="group" aria-label="Lọc theo trạng thái">{Object.entries(SHOW).map(([k, l]) => <button key={k} type="button" className={show === k ? 'on' : ''} onClick={() => setShow(k)}>{l}{counts[k] ? ` · ${counts[k]}` : ''}</button>)}</span></span>
      <span className="narr-filter"><span className="muted">Phạm vi</span>
        <span className="seg" role="group" aria-label="Lọc theo phạm vi">{[['all', 'Tất cả'], ['public', 'Công khai'], ['members', 'Chỉ thành viên']].map(([k, l]) => <button key={k} type="button" className={scope === k ? 'on' : ''} onClick={() => setScope(k)}>{l} · {scopeCounts[k]}</button>)}</span></span>
    </div>}
    {list.loading ? <p className="muted">Đang tải…</p> : !list.narratives.length ? <p className="muted">Chưa có bài đọc nào.</p> : !groups.length ? <p className="muted">Không có bài đọc nào khớp bộ lọc.</p> :
      <div className="adm-table-wrap"><table className="adm-table narr-table">
        <thead><tr><th>Mã</th><th>Bài đọc</th><th>Trạng thái</th><th>Phạm vi</th><th className="acts"><span className="dup-title">Thao tác</span></th></tr></thead>
        <tbody>{groups.map(g => {
          const open = expanded[g.ticker] || show !== 'main'
          const rows = show === 'main' ? (open ? [...g.main, ...g.old] : g.main) : g.all
          return rows.map((n, k) => <tr key={n.narrative_id} className={show === 'main' && !g.main.includes(n) ? 'sub' : undefined}>
            {k === 0 ? <th scope="row" rowSpan={rows.length} className="narr-ticker"><a href={tickerHref(g.ticker)} title="Mở hồ sơ mã"><b>{g.ticker}</b></a>
              {show === 'main' && g.old.length > 0 && <button type="button" className="link-btn" onClick={() => setExpanded({ ...expanded, [g.ticker]: !open })}>{open ? 'Ẩn bản cũ' : `${g.old.length} bản cũ`}</button>}</th> : null}
            <td><b className="narr-title">{n.title}</b><small>v{n.version} · {targetLabel(n)} · <Hash value={n.body_sha256} />{n.source_filename ? ` · ${n.source_filename}` : ''}</small></td>
            <td className="narr-status"><span className={`pill ${STATUS[n.status]?.[1] || ''}`}>{STATUS[n.status]?.[0] || n.status}</span>
              {n.status === 'draft' && n.scheduled_at && <button type="button" className="pill info narr-sched" onClick={() => setPublishing(n)} title={`Tự xuất bản vào ${whenVi(n.scheduled_at)}. Bấm để đổi giờ hoặc bỏ hẹn.`}>⏰ Hẹn {whenShort(n.scheduled_at)}</button>}
              {n.status === 'draft' && !n.scheduled_at && n.schedule_error && <span className="pill bad narr-sched" title={`Lúc ${whenVi(n.schedule_failed_at)}: ${n.schedule_error}`}>Hẹn giờ không đăng được</span>}
              {(() => { const st = narrativeStale(n, lists?.pub, lists?.ops); return st ? <span className="pill warn narr-stale" title={`${st.text}. Đọc lại bài và tải bản mới nếu số liệu đã đổi.`}>Cần xem lại · R{st.from}→R{st.to}</span> : null })()}<small>{n.status === 'withdrawn' ? `thu hồi ${when(n.withdrawn_at)}` : n.published_at ? `đăng ${when(n.published_at)}` : `tải lên ${when(n.uploaded_at)}`}</small></td>
            <td className="nowrap">{VIS[n.visibility]}</td>
            <td className="acts narr-acts-cell"><div className="narr-row-acts">
              <button className="button subtle" onClick={() => openPreview(n)}>Xem</button>
              <button className="button secondary" onClick={() => editExisting(n)} title="Mở nội dung để sửa, lưu thành phiên bản mới">Sửa</button>
              {n.status === 'draft' ? <button className="button primary" onClick={() => setPublishing(n)}>Duyệt…</button> : <span aria-hidden="true" />}
              <RowMenu label={`Thao tác khác cho ${n.ticker} v${n.version}`} items={[
                n.status === 'published' && n.visibility === 'members' && { label: 'Chuyển sang Công khai…', disabled: n.target_type === 'record' && targetOf(n)?.visibility !== 'public',
                  title: targetOf(n)?.visibility === 'public' ? 'Nội dung và mã băm giữ nguyên.' : n.target_type === 'note_version' ? 'Chuyên đề đích cũng chuyển sang Công khai. Nội dung và mã băm giữ nguyên.' : 'Snapshot đích đang chỉ dành cho thành viên. Công khai snapshot trước.', onClick: () => changeVisibility(n, 'public') },
                n.status === 'published' && n.visibility === 'public' && { label: 'Chuyển sang Chỉ thành viên…', title: n.target_type === 'note_version' && targetOf(n)?.visibility === 'public' ? 'Chuyên đề đích cũng chuyển sang Chỉ thành viên. Nội dung và mã băm giữ nguyên.' : 'Nội dung và mã băm giữ nguyên.', onClick: () => changeVisibility(n, 'members') },
                n.status === 'published' && { label: 'Xem trên trang công khai ↗', href: `/co-phieu/${n.ticker}${n.exchange && n.exchange !== 'HOSE' ? `?san=${n.exchange}` : ''}`, external: true },
                (n.status === 'published' || n.status === 'superseded') && { label: 'Thu hồi…', tone: 'bad', onClick: () => withdraw(n) },
                n.status === 'draft' && n.scheduled_at && { label: 'Bỏ hẹn giờ', onClick: () => unschedule(n) },
                n.status === 'draft' && { label: 'Xóa bản nháp', tone: 'bad', onClick: () => removeDraft(n) }
              ]} />
            </div></td>
          </tr>)
        })}</tbody>
      </table></div>}

    {publishing && <PublishForm key={publishing.narrative_id} n={publishing} target={targetOf(publishing)} call={call} onClose={() => setPublishing(null)} onDone={text => { setPublishing(null); setMsg({ tone: 'ok', text }); load() }} />}
    {preview && <div className="narr-preview">
      <div className="narr-row"><b>{preview.title}</b><button className="button subtle" onClick={() => setPreview(null)}>Đóng xem trước</button></div>
      <div className="preview-scroll"><NarrativePreview md={preview.md} meta={preview.meta} /></div>
    </div>}
  </section>
}

const visErr = e => e === 'reason_required' ? 'cần lý do ít nhất 5 ký tự'
  : e.startsWith('target_not_public') ? 'snapshot đích chưa công khai, cần công khai snapshot trước'
  : e.startsWith('target_not_published') ? 'chuyên đề đích chưa xuất bản hoặc đã thu hồi'
  : e.startsWith('other_public_narrative') ? 'còn bài đọc công khai khác gắn với chuyên đề này'
  : e

// Gợi ý đích cho file .md vừa nhập: đoán mã (đích ghi trong bài > tên file > tiêu đề > số lần nhắc trong bài),
// rồi xếp các đích của mã đó theo độ khớp (R trong tên file, cutoff, chữ trùng với tiêu đề). Chỉ gợi ý, admin vẫn chọn.
const STOP = new Set(['của', 'và', 'các', 'những', 'một', 'cho', 'với', 'trong', 'khi', 'thì', 'là', 'được', 'không', 'này', 'đến', 'theo', 'từ', 'hay', 'bài', 'đọc'])
const words = s => new Set(String(s || '').toLowerCase().normalize('NFC').split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 3 && !STOP.has(w)))
function suggestTargets(targets, inspect, file) {
  const tickers = new Set(targets.map(t => t.ticker).filter(Boolean))
  if (!tickers.size) return null
  const tokens = s => String(s || '').toUpperCase().split(/[^A-Z0-9]+/).filter(x => tickers.has(x))
  let ticker = null, why = ''
  const det = inspect.detected && targets.find(t => t.id === inspect.detected.id)
  if (det) { ticker = det.ticker; why = 'theo đích ghi trong bài' }
  if (!ticker) { const x = tokens(file.name)[0]; if (x) { ticker = x; why = 'theo tên file' } }
  if (!ticker) { const x = tokens(`${inspect.title || ''} ${inspect.subtitle || ''}`)[0]; if (x) { ticker = x; why = 'theo tiêu đề' } }
  if (!ticker) {
    const head = String(file.text || '').slice(0, 30000).toUpperCase(); let best = 0
    for (const t of tickers) { const c = (head.match(new RegExp(`(^|[^A-Z0-9])${t}(?![A-Z0-9])`, 'g')) || []).length; if (c > best) { best = c; ticker = t } }
    if (best < 2) ticker = null; else why = `vì bài nhắc ${best} lần`
  }
  if (!ticker) return null
  const rev = (String(file.name).match(/(?:^|[^A-Za-z])R(\d+)(?![0-9])/) || [])[1]
  const tw = words(`${inspect.title || ''} ${inspect.subtitle || ''} ${String(file.name).replace(/\.[^.]+$/, '')}`)
  const ranked = targets.filter(t => t.ticker === ticker).map(t => {
    let score = 0; const hints = []
    if (det && t.id === det.id) { score += 100; hints.push('khớp bài') }
    if (rev && t.type === 'record' && new RegExp(`\\bR${rev}\\b`).test(t.label)) { score += 20; hints.push(`R${rev}`) }
    if (inspect.cutoff && t.cutoff && String(t.cutoff).slice(0, 10) === String(inspect.cutoff).slice(0, 10)) { score += 15; hints.push('cùng cutoff') }
    const lw = words(t.label.replace(/^[^·]*·/, '')); let common = 0; for (const w of lw) if (tw.has(w)) common++
    if (common) { score += common * 4; if (common >= 2) hints.push(`${common} chữ trùng tiêu đề`) }
    if (t.type === 'record' && /hiện hành/.test(t.label)) score += 3
    return { ...t, score, hint: hints.join(' · ') }
  }).sort((a, b) => b.score - a.score || a.label.localeCompare(b.label))
  return { ticker, why, ranked, top: ranked.slice(0, 3) }
}

// Duyệt: rà soát theo checklist tài liệu 14 §7 (không chấm điểm), rồi gõ 8 ký tự cuối mã băm của file để xác nhận đúng bytes.
function PublishForm({ n, target, call, onClose, onDone }) {
  const targetMembers = target?.visibility !== 'public'
  // Đích là chuyên đề: phạm vi bài đọc độc lập với phạm vi dữ liệu chuyên đề. Đích là snapshot: bài đọc không rộng hơn snapshot.
  const isNote = n.target_type === 'note_version' && !!target
  const [vis, setVis] = useState(targetMembers && !isNote ? 'members' : n.visibility)
  const visLabel = VIS[vis]
  // Mặc định tick sẵn cả 7 mục rà soát; admin bỏ tick mục nào chưa đạt.
  const [checks, setChecks] = useState(() => Object.fromEntries(NARRATIVE_CHECKLIST.map(([k]) => [k, true])))
  const [note, setNote] = useState('')
  const hash8 = n.body_sha256.slice(-8)
  // Tự điền 8 ký tự cuối của bản đang xem; máy chủ vẫn đối chiếu với bản lưu, bài đổi giữa chừng thì không xuất bản.
  const [typed, setTyped] = useState(hash8)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const hashOk = typed.trim().toLowerCase() === hash8
  const done = useMemo(() => NARRATIVE_CHECKLIST.filter(([k]) => checks[k]).length, [checks])
  // Bấm Duyệt… ở danh sách: tự cuộn xuống khung này.
  const boxRef = useRef(null)
  useEffect(() => { const t = setTimeout(() => boxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30); return () => clearTimeout(t) }, [])
  const [schedOpen, setSchedOpen] = useState(false)
  const [schedBusy, setSchedBusy] = useState(false)
  const approval = `Duyệt xuất bản bài đọc ${typed.trim()}`
  // Hẹn giờ = duyệt ngay bây giờ (cùng mã băm, phạm vi, rà soát), tới giờ máy chủ kiểm tra lại rồi mới đăng.
  const schedule = async iso => {
    setSchedBusy(true); setErr(null)
    const r = await call({ action: 'schedule', narrative_id: n.narrative_id, at: iso, approval_text: approval, visibility: vis, checklist: checks, review_note: note })
    setSchedBusy(false)
    if (!r.ok) { setSchedOpen(false); setErr(r.data.checks ? r.data.checks.filter(c => c.level === 'error').map(c => c.message).join(' ') || r.data.error : SCHED_ERR[r.data.error] || r.data.error); return }
    onDone(`Đã hẹn giờ "${n.title}" · ${visLabel}: tự xuất bản vào ${whenVi(r.data.scheduled_at)}. Tới giờ máy chủ kiểm tra lại mã băm và đích trước khi đăng.`)
  }
  const unschedule = async () => {
    setSchedBusy(true)
    const r = await call({ action: 'unschedule', narrative_id: n.narrative_id })
    setSchedBusy(false)
    if (!r.ok) { setErr(r.data.error); return }
    onDone(`Đã bỏ hẹn giờ "${n.title}". Bài vẫn là nháp.`)
  }
  const submit = async () => {
    setBusy(true); setErr(null)
    const r = await call({ action: 'publish', narrative_id: n.narrative_id, approval_text: approval, visibility: vis, checklist: checks, review_note: note })
    setBusy(false)
    if (!r.ok) { setErr(r.data.checks ? r.data.checks.filter(c => c.level === 'error').map(c => c.message).join(' ') || r.data.error : r.data.error); return }
    onDone(`Đã xuất bản "${n.title}" · ${VIS[vis]}${r.data.note?.status === 'changed' ? `, chuyên đề chuyển sang ${VIS[r.data.note.visibility]}` : ''}${r.data.superseded ? ', bản trước chuyển sang "đã thay"' : ''}${r.data.readback_ok ? ' · đọc lại khớp mã băm.' : ' · CẢNH BÁO: đọc lại không khớp.'}`)
  }
  return <div className="narr-publish" ref={boxRef}>
    <h3>Duyệt và xuất bản: {n.title}</h3>
    <p className="muted">Phiên bản {n.version} · mã băm <span className="mono">{n.body_sha256}</span></p>
    {n.scheduled_at && <p className="notice narr-sched-note">⏰ Đang hẹn tự xuất bản vào <b>{whenVi(n.scheduled_at)}</b> ({VIS[n.visibility]}).
      Bấm Xuất bản để đăng ngay, hoặc Đổi giờ hẹn. <button type="button" className="link-btn" disabled={schedBusy} onClick={unschedule}>Bỏ hẹn giờ</button></p>}
    {!n.scheduled_at && n.schedule_error && <p className="error">Lần hẹn giờ trước không đăng được ({whenVi(n.schedule_failed_at)}): {n.schedule_error}</p>}
    <fieldset className="narr-vis-pick">
      <legend>Ai được đọc bài này?</legend>
      <label className={vis === 'public' ? 'on' : ''}><input type="radio" name="narr-pub-vis" value="public" checked={vis === 'public'} disabled={targetMembers && !isNote} onChange={() => setVis('public')} />
        <b>Công khai</b><span className="muted">Mọi người đọc được, kể cả khách chưa đăng nhập. Xuất hiện trong API và MCP công khai.</span></label>
      <label className={vis === 'members' ? 'on' : ''}><input type="radio" name="narr-pub-vis" value="members" checked={vis === 'members'} onChange={() => setVis('members')} />
        <b>Chỉ thành viên</b><span className="muted">Chỉ thành viên đã đăng nhập và admin đọc được. Khách chưa đăng nhập không thấy bài.</span></label>
      {!isNote && targetMembers && <p className="muted">{target ? 'Snapshot đích đang chỉ dành cho thành viên nên bài đọc chỉ được ở phạm vi Chỉ thành viên.' : 'Không thấy đích đang xuất bản.'}</p>}
      {isNote && <p className="muted">Phạm vi này chỉ áp cho bài đọc. Dữ liệu và bằng chứng của chuyên đề <b>{target.label}</b> giữ phạm vi <b>{VIS[target.visibility]}</b>
        {target.visibility === 'members' && vis === 'public' ? ': khách đọc được bài, phần dữ liệu bị khóa' : ''}. Operation không hiện cho người đọc.</p>}
    </fieldset>
    <p className="muted">Rà soát trước khi xuất bản (tài liệu 14 §7). Đây là ghi chú biên tập, không phải điểm hay Quality Gate.</p>
    <ul className="narr-checklist">{NARRATIVE_CHECKLIST.map(([k, q, d]) => <li key={k}><label>
      <input type="checkbox" checked={!!checks[k]} onChange={e => setChecks(c => ({ ...c, [k]: e.target.checked }))} /> <b>{q}</b> <span className="muted">{d}</span></label></li>)}</ul>
    <textarea value={note} onChange={e => setNote(e.target.value)} placeholder="Ghi chú rà soát (không bắt buộc)" style={{ minHeight: 70 }} />
    <div className="narr-pub-acts">
      <label htmlFor="narr-hash" className="narr-hash-field">
        <span>Mã băm bản đang xem</span>
        <span className={`narr-hash-box${hashOk ? ' ok' : ''}`}><span className="mono">…</span>
          <input id="narr-hash" value={typed} onChange={e => setTyped(e.target.value)} maxLength={8} className="mono" spellCheck={false} autoComplete="off" />
          <i aria-hidden="true">{hashOk ? '✓' : ''}</i></span>
      </label>
      <span className="muted narr-pub-done">Đã rà {done}/{NARRATIVE_CHECKLIST.length} mục</span>
      <span className="narr-pub-btns">
        <button type="button" className="narr-cancel" onClick={onClose}>Hủy</button>
        <button type="button" className="button secondary narr-sched-btn" disabled={busy || schedBusy || !hashOk} onClick={() => setSchedOpen(true)} title="Duyệt bây giờ, tự xuất bản vào giờ bạn chọn">⏰ {n.scheduled_at ? 'Đổi giờ hẹn' : 'Hẹn giờ'}</button>
        <button type="button" className="button primary narr-go" disabled={busy || !hashOk} onClick={submit}>{busy ? 'Đang xuất bản…' : `Xuất bản · ${visLabel}`}</button>
      </span>
    </div>
    {err && <div className="error">Chưa xuất bản: {err}</div>}
    {schedOpen && <ScheduleDialog current={n.scheduled_at} busy={schedBusy} onClose={() => setSchedOpen(false)} onClear={unschedule} onSave={schedule}
      saveLabel={`Duyệt và hẹn giờ · ${visLabel}`}
      note="Phần duyệt (mã băm, phạm vi, rà soát) được chốt ngay bây giờ. Tới giờ máy chủ kiểm tra lại mã băm và đích: nếu đích bị thu hồi hoặc đổi phạm vi thì bài không đăng và báo lỗi tại đây. Muốn sửa nội dung thì lưu phiên bản mới rồi duyệt và hẹn giờ lại." />}
  </div>
}

// Khung sửa bài đọc (N3): cùng thanh công cụ với trình soạn bài viết (trừ ảnh, vì bài đọc không có kho ảnh riêng):
// hộp ghi chú, bảng/biểu đồ sửa theo ô, chú thích nguồn, gợi ý @mã, [[thuật ngữ]], lệnh "/", dán bảng từ Excel.
// Bản đang soạn được giữ tạm trong trình duyệt; lỡ đóng tab thì lần mở lại hỏi có khôi phục không.
export const narrDraftKey = f => f ? `invstock_narr_draft:${f.source ? f.source.narrative_id : `file:${f.name}`}` : ''
const draftGet = k => { try { return JSON.parse(localStorage.getItem(k) || 'null') } catch { return null } }
const draftPut = (k, v) => { try { if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k) } catch { /* bỏ qua */ } }
export const clearNarrDraft = f => { const k = narrDraftKey(f); if (k) draftPut(k, null) }

function NarrativeEditor({ text, original, onChange, meta, originalLabel, draftKey, headers }) {
  const [mode, setMode] = useState('split') // write | split | preview | diff
  const shown = useDeferredValue(text)
  const ref = useRef(null)
  const words = useMemo(() => shown.split(/\s+/).filter(Boolean).length, [shown])
  const changed = text !== original
  const diff = useMemo(() => mode === 'diff' ? lineDiff(original, shown) : null, [mode, original, shown])
  const [tableEdit, setTableEdit] = useState(null)
  const [note, setNote] = useState('')
  // Bản soạn dở trong trình duyệt.
  const [saved, setSaved] = useState(() => { const d = draftGet(draftKey); return d && d.text !== original && d.text !== text ? d : null })
  useEffect(() => {
    if (!draftKey || saved) return
    const t = setTimeout(() => draftPut(draftKey, changed ? { text, at: Date.now() } : null), 600)
    return () => clearTimeout(t)
  }, [draftKey, text, changed, saved])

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
  const block = (open, placeholder) => wrap(`\n${open}\n`, '\n:::\n', placeholder)
  const footnote = () => {
    const el = ref.current, pos = el ? el.selectionEnd : text.length
    const nums = [...text.matchAll(/\[\^(\d+)\]/g)].map(m => +m[1])
    const n = (nums.length ? Math.max(...nums) : 0) + 1
    onChange(`${text.slice(0, pos)}[^${n}]${text.slice(pos).replace(/\s*$/, '')}\n\n[^${n}]: Nguồn: \n`)
    setNote(`Đã thêm chú thích [^${n}]. Gõ nguồn ở dòng "[^${n}]: …" cuối bài.`)
  }
  const openTable = (asChart = false) => {
    const el = ref.current, pos = el ? el.selectionStart : text.length
    const hit = tableAt(text, pos)
    const blank = { type: 'cot', title: '', unit: '' }
    setTableEdit(hit ? { ...hit, chart: hit.chart || (asChart ? blank : null) } : { at: pos, chart: asChart ? blank : null })
  }
  const putBlock = (te, md) => {
    const v = ref.current ? ref.current.value : text
    if (te.start != null) { onChange(v.slice(0, te.start) + md + v.slice(te.end)); return }
    const pre = v.slice(0, te.at), post = v.slice(te.at)
    const lead = !pre.trim() ? '' : pre.endsWith('\n\n') ? '' : pre.endsWith('\n') ? '\n' : '\n\n'
    const trail = post.startsWith('\n\n') ? '' : post.startsWith('\n') ? '\n' : '\n\n'
    onChange(pre + lead + md + trail + post)
  }

  // Gợi ý khi gõ: @mã, [[thuật ngữ]], "/" ở đầu dòng.
  const glossary = useGlossaryTerms()
  const [tickers, setTickers] = useState([])
  const [articles, setArticles] = useState([])
  useEffect(() => { let on = true; loadTickers().then(t => on && setTickers(t)); return () => { on = false } }, [])
  useEffect(() => {
    if (!headers) return
    let on = true
    fetch(`${SUPABASE_URL}/functions/v1/lib-articles?action=admin_list`, { headers }).then(r => r.json()).then(d => on && setArticles(d.articles || [])).catch(() => {})
    return () => { on = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const sources = useMemo(() => ({
    tickers,
    terms: (glossary.terms || []).map(t => ({ term: t.term, slug: t.slug, short: t.short_def, aliases: t.aliases })),
    articles: articles.map(x => ({ slug: x.slug, title: x.title, status: x.status }))
  }), [tickers, glossary.terms, articles])
  const commands = useMemo(() => [
    { key: 'h2', label: 'Tiêu đề mục', hint: '## Tiêu đề', keywords: 'heading h2', text: '## ' },
    { key: 'h3', label: 'Tiêu đề nhỏ', hint: '### Tiêu đề', keywords: 'heading h3', text: '### ' },
    ...Object.entries(CALLOUTS).map(([k, l]) => ({ key: `c-${k}`, label: `Hộp ${l.toLowerCase()}`, hint: 'hộp ghi chú màu', keywords: `ghi chu callout ${k}`, text: `:::ghi-chu ${k}\nNội dung ghi chú\n:::\n`, select: [`:::ghi-chu ${k}\n`.length, `:::ghi-chu ${k}\nNội dung ghi chú`.length] })),
    { key: 'noi-bat', label: 'Trích dẫn nổi bật', hint: 'chữ to giữa bài', keywords: 'pull quote', text: ':::noi-bat\nCâu trích dẫn nổi bật\n\n— Tên người nói\n:::\n', select: [11, 31] },
    { key: 'thu-gon', label: 'Mục thu gọn', hint: 'người đọc bấm để mở', keywords: 'toggle an', text: ':::thu-gon Tiêu đề mục thu gọn\nNội dung chi tiết\n:::\n', select: [11, 31] },
    { key: 'bang', label: 'Bảng', hint: 'sửa theo ô, dán từ Excel', keywords: 'table excel', run: () => openTable() },
    { key: 'bieu-do', label: 'Biểu đồ', hint: 'cột, đường… từ bảng số', keywords: 'chart bieu do do thi', run: () => openTable(true) },
    { key: 'list', label: 'Danh sách', hint: '- mục', keywords: 'list gach dau dong', text: '- ' },
    { key: 'quote', label: 'Trích dẫn', hint: '> đoạn trích', keywords: 'quote', text: '> ' },
    { key: 'nguon', label: 'Chú thích nguồn [1]', hint: 'gom cuối bài', keywords: 'footnote nguon', run: footnote },
    { key: 'link-bai', label: 'Link tới bài viết', hint: 'chọn bài', keywords: 'link lien ket bai' },
    { key: 'ma', label: 'Mã cổ phiếu', hint: 'gõ @ rồi mã', keywords: 'ticker co phieu', text: '@' },
    { key: 'thuat-ngu', label: 'Thuật ngữ', hint: 'gõ [[ rồi tên', keywords: 'term glossary', text: '[[' },
    { key: 'hr', label: 'Đường kẻ ngang', hint: '---', keywords: 'divider', text: '---\n' }
  ], []) // eslint-disable-line react-hooks/exhaustive-deps
  const assist = useAssist({ ref, value: text, setValue: onChange, sources, commands })

  return <div className={`ed narr-ed ed-mode-${mode === 'diff' ? 'preview' : mode}`}>
    {saved && <div className="notice narr-draft">Có bản đang soạn dở lưu trong trình duyệt lúc {when(saved.at)}.
      <button type="button" className="button secondary" onClick={() => { onChange(saved.text); setSaved(null) }}>Khôi phục</button>
      <button type="button" className="button subtle" onClick={() => { draftPut(draftKey, null); setSaved(null) }}>Bỏ bản đó</button></div>}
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
          <button type="button" title="Liên kết ra ngoài" onClick={() => wrap('[', '](https://)', 'chữ liên kết')}>Link</button>
          <button type="button" title="Liên kết tới bài viết trên site" onClick={assist.openArticle}>Link bài</button>
          <button type="button" title="Trích dẫn" onClick={() => prefix('> ')}>❝</button>
          <button type="button" title="Danh sách" onClick={() => prefix('- ')}>• List</button>
          <button type="button" title="Chèn bảng, hoặc sửa bảng đang có con trỏ trong đó (sửa theo ô, dán từ Excel)" onClick={() => openTable()}>Bảng</button>
          <button type="button" title="Biểu đồ vẽ từ bảng số; con trỏ trong một bảng thì biến bảng đó thành biểu đồ" onClick={() => openTable(true)}>Biểu đồ</button>
          <span className="ed-sep" />
          <select className="ed-callout" value="" aria-label="Chèn hộp ghi chú" onChange={e => { if (e.target.value) block(`:::ghi-chu ${e.target.value}`, 'Nội dung ghi chú'); e.target.value = '' }}>
            <option value="">Hộp ghi chú…</option>
            {Object.entries(CALLOUTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <button type="button" title="Trích dẫn nổi bật chữ to giữa bài" onClick={() => block(':::noi-bat', 'Câu trích dẫn nổi bật\n\n— Tên người nói')}>Nổi bật</button>
          <button type="button" title="Mục thu gọn, người đọc bấm để mở" onClick={() => block(':::thu-gon Tiêu đề mục thu gọn', 'Nội dung chi tiết')}>Thu gọn</button>
          <button type="button" title="Chú thích nguồn đánh số [1], gom ở cuối bài" onClick={footnote}>Nguồn [1]</button>
          <span className="muted ed-count">{words.toLocaleString('vi-VN')} chữ</span>
        </div>
        <div className="eda-wrap">
          <textarea ref={ref} className="ed-body" value={text} spellCheck={false} aria-label="Nội dung Markdown"
            onChange={e => { onChange(e.target.value); assist.refresh() }}
            onKeyDown={e => { assist.onKeyDown(e) }}
            onKeyUp={e => { if (!['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(e.key) || !document.querySelector('.eda-pop')) assist.refresh() }}
            onClick={() => assist.refresh()} onScroll={() => assist.close()} onBlur={() => setTimeout(assist.close, 150)}
            onPaste={e => {
              const t = e.clipboardData.getData('text/plain')
              if (looksTabular(t)) { e.preventDefault(); setTableEdit({ at: e.currentTarget.selectionStart, table: fromRows(parseTsv(t)), chart: null, isNew: true }); setNote('Đã nhận bảng dán từ bảng tính. Kiểm tra rồi bấm "Chèn vào bài".') }
            }} />
          {assist.popup}
          {assist.articleBox}
        </div>
        <p className="ed-hint muted">{note || <>Gõ <kbd>/</kbd> ở đầu dòng để chèn khối · <kbd>@</kbd> mã cổ phiếu · <kbd>[[</kbd> thuật ngữ · bản đang soạn được giữ tạm trong trình duyệt</>}</p>
      </div>
      <div className="ed-preview" aria-label="Xem trước như người đọc">
        <div className="ed-preview-flag">Xem trước như người đọc</div>
        <NarrativePreview md={shown} meta={meta} />
      </div>
    </div>}
    {tableEdit && <TableDialog key={`${tableEdit.start ?? tableEdit.at}-${Boolean(tableEdit.chart)}`} initial={tableEdit} onClose={() => setTableEdit(null)}
      onSave={md => { putBlock(tableEdit, md); setTableEdit(null) }}
      onDelete={tableEdit.start != null ? () => { putBlock(tableEdit, ''); setTableEdit(null) } : null} />}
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
