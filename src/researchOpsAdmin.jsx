import React, { useCallback, useEffect, useState } from 'react'
import { matches } from './adminTodo.jsx'
import { noteStale } from './adminFresh.js'
import { Hash } from './adminUi.jsx'
import { MissingTicker } from './tickerCatalog.jsx'

// GĐ 3–5 (tài liệu 13): manifest khối, chuyên đề (Research Note), tác vụ (Research Operation) và tích hợp.
// Mọi bước đều qua Edge Function lib-research-ops (chỉ admin). Không bước nào đổi bản hiện hành: tích hợp tạo bản mới chưa xuất bản.

const ERR_VI = {
  APPROVAL_HASH_MISMATCH: 'Nội dung đã khác bản bạn vừa xem (sai SHA-256). Tải lại rồi duyệt lại.',
  not_approved: 'Chuyên đề chưa được duyệt.',
  reason_required: 'Cần nhập lý do (ít nhất 5 ký tự khi công khai).',
  manifest_not_registered: 'Bản này chưa có manifest.',
  validation_failed: 'File chưa đạt contract, xem danh sách lỗi.',
  integration_blocked: 'Chưa tích hợp được, xem danh sách lỗi.',
  BASE_STALE: 'Head của mã đã đổi sau khi xem trước. Xem trước lại rồi duyệt lại.',
  approval_text_required: 'Cần nhập nội dung phê duyệt (ít nhất 8 ký tự).'
}
const DISP_VI = { INHERITED: 'kế thừa', CHANGED: 'đổi', INITIAL: 'mới' }
const STATUS_VI = { draft: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Từ chối' }
const TOPIC_VI = { OWNERSHIP: 'Sở hữu', FORENSICS: 'Chất lượng lợi nhuận', RISK: 'Rủi ro', EVENT: 'Sự kiện', INDUSTRY: 'Ngành',
  VALUATION: 'Định giá', GOVERNANCE: 'Quản trị', OTHER: 'Khác' }
const errText = d => {
  const e = d?.error || ''
  const plain = e.match(/^(?:ticker_not_in_catalog|ticker_exchange_mismatch): (.*)$/s)
  if (plain) return plain[1]
  const key = Object.keys(ERR_VI).find(k => e.startsWith(k))
  return key ? ERR_VI[key] : e || 'Lỗi không xác định'
}

function Errors({ list }) {
  if (!list?.length) return null
  return <ul className="error" style={{ margin: '8px 0', paddingLeft: 20 }}>
    {list.slice(0, 30).map(([code, msg], i) => <li key={i}><b>{code}</b> {msg}</li>)}
    {list.length > 30 && <li>… và {list.length - 30} lỗi khác</li>}
  </ul>
}

// Ô nhập file JSON: chọn file hoặc dán văn bản. Giữ nguyên văn để SHA-256 đúng bytes gốc.
function JsonInput({ value, onChange, placeholder }) {
  return <>
    <div className="file-row">
      <input type="file" accept=".json,application/json" style={{ maxWidth: "100%" }} onChange={async e => { const f = e.target.files?.[0]; if (f) onChange(await f.text()) }} />
      {value && <button className="button subtle" onClick={() => onChange('')}>Xóa</button>}
    </div>
    <textarea value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} rows={5}
      style={{ width: '100%', fontFamily: 'ui-monospace, monospace', fontSize: 12 }} />
  </>
}

function ImportBox({ kind, session, callFn, onDone }) {
  const [text, setText] = useState('')
  const [check, setCheck] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const label = kind === 'note' ? 'chuyên đề' : 'tác vụ'
  // Mã/sàn ghi trong file (identity), để cảnh báo ngay khi mã chưa có trong danh mục.
  const ident = (() => { try { const j = JSON.parse(text); return j?.identity?.ticker ? j.identity : null } catch { return null } })()
  async function run(action) {
    setBusy(true); setMsg('')
    const r = await callFn('lib-research-ops', { action: `${action}_${kind === 'note' ? 'note' : 'operation'}`, text }, session)
    setBusy(false)
    if (action === 'validate') { setCheck(r.data); return }
    if (!r.ok) { setCheck(r.data); setMsg(errText(r.data)); return }
    setMsg(r.data.result.status === 'unchanged' ? `File này đã được nhập trước đó.` : `Đã nhập ${label} (SHA-256 ${r.data.result.sha256.slice(0, 12)}…).`)
    setText(''); setCheck(null); onDone()
  }
  return <div className="summary-cell" style={{ margin: '10px 0' }}>
    <strong>Nhập {label} (JSON theo contract 0.1.0)</strong>
    <JsonInput value={text} onChange={v => { setText(v); setCheck(null) }} placeholder={`Dán JSON ${label} ở đây hoặc chọn file`} />
    <div className="file-row">
      <button className="button secondary" disabled={!text.trim() || busy} onClick={() => run('validate')}>Kiểm tra</button>
      <button className="button primary" disabled={!check?.success || busy} onClick={() => run('import')}>Nhập vào thư viện</button>
    </div>
    {ident && <MissingTicker session={session} ticker={ident.ticker} exchange={ident.exchange} what={`${label} này`} />}
    {check && check.success && <div className="message">Đạt contract. SHA-256 <code>{check.sha256}</code></div>}
    {check && !check.success && <Errors list={check.errors || [[check.error, '']]} />}
    {msg && <div className="message">{msg}</div>}
  </div>
}

// GĐ 5: tích hợp một operation CANDIDATE_SNAPSHOT thành bản mới. Xem trước → duyệt đúng bundle hash → tạo bản (chưa xuất bản).
function IntegrationBox({ op, session, callFn, onDone }) {
  const [text, setText] = useState('')
  const [pv, setPv] = useState(null)
  const [approval, setApproval] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  async function preview() {
    setBusy(true); setMsg('')
    const r = await callFn('lib-research-ops', { action: 'preview_integration', operation_id: op.operation_id, text }, session)
    setBusy(false)
    if (!r.data?.result) { setPv(null); setMsg(errText(r.data)); return }
    setPv(r.data.result)
  }
  async function approve() {
    setBusy(true); setMsg('')
    const r = await callFn('lib-research-ops', { action: 'approve_integration', operation_id: op.operation_id, text,
      expected_head: pv.head.record_id, expected_bundle_sha256: pv.bundle_sha256, approval_text: approval }, session)
    setBusy(false)
    if (!r.ok || !r.data.success) { setMsg(errText(r.data)); if (r.data?.errors) setPv({ ...pv, blockers: r.data.errors }); return }
    onDone(`Đã tạo R${r.data.result.revision} (SHA-256 ${r.data.result.sha256.slice(0, 12)}…), đã đọc lại khớp. Bản này CHƯA xuất bản: vào tab Xuất bản khi sẵn sàng.`)
  }
  const changed = pv?.entries?.filter(e => e.disposition === 'CHANGED') || []
  return <div style={{ marginTop: 8 }}>
    <JsonInput value={text} onChange={v => { setText(v); setPv(null) }} placeholder="Dán Full JSON bản ứng viên (đúng file có SHA-256 ghi trong operation) hoặc chọn file" />
    <div className="file-row">
      <button className="button secondary" disabled={!text.trim() || busy} onClick={preview}>Xem trước tích hợp</button>
    </div>
    {pv && <div className="message" style={{ display: 'grid', gap: 6 }}>
      <span>Head hiện tại R{pv.head.revision}{pv.base.revision !== pv.head.revision ? ` (operation lập trên R${pv.base.revision})` : ''} → bản mới R{pv.revision}</span>
      {pv.entries?.length > 0 && <span>{changed.length} khối đổi: {changed.map(e => `${e.path} (rev ${e.block_revision}${e.change_class === 'SOURCE_REMAP' ? ', đổi nguồn' : ''})`).join(', ')}; {pv.entries.length - changed.length} khối {DISP_VI.INHERITED}.</span>}
      {pv.warnings?.map((w, i) => <span key={i} className="muted">Lưu ý: {w}</span>)}
      <Errors list={pv.blockers} />
      {pv.bundle_sha256 && <span>Bundle SHA-256 <code>{pv.bundle_sha256}</code></span>}
    </div>}
    {pv && !pv.blockers?.length && pv.bundle_sha256 && <div className="file-row">
      <input type="text" placeholder="Nội dung phê duyệt (ít nhất 8 ký tự)" value={approval} onChange={e => setApproval(e.target.value)} style={{ minWidth: 0, flex: "1 1 240px" }} />
      <button className="button primary" disabled={busy || approval.trim().length < 8} onClick={approve}>Duyệt bundle này và tạo R{pv.revision}</button>
    </div>}
    {msg && <div className="message">{msg}</div>}
  </div>
}

export default function ResearchOpsPanel({ session, callFn, refreshKey, filter = '', hideWithdrawn = false }) {
  const [state, setState] = useState(null)
  const [records, setRecords] = useState([])
  const [pubList, setPubList] = useState(null)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [inputs, setInputs] = useState({})
  const [verify, setVerify] = useState({})
  // Bộ lọc phạm vi chuyên đề (all | members | public | hide) và trạng thái thu gọn Tác vụ: nhớ giữa các lần mở
  const [scope, setScopeState] = useState(() => { try { return localStorage.getItem('invstock_notes_scope') || 'all' } catch { return 'all' } })
  const setScope = v => { setScopeState(v); try { localStorage.setItem('invstock_notes_scope', v) } catch { /* bỏ qua */ } }
  const [opsOpen, setOpsOpenState] = useState(() => { try { return localStorage.getItem('invstock_ops_open') !== '0' } catch { return true } })
  const setOpsOpen = v => { setOpsOpenState(v); try { localStorage.setItem('invstock_ops_open', v ? '1' : '0') } catch { /* bỏ qua */ } }
  const load = useCallback(async () => {
    setError('')
    const [a, b] = await Promise.all([callFn('lib-research-ops', { action: 'list' }, session), callFn('lib-publish', { action: 'list' }, session)])
    if (!a.ok) { setError(errText(a.data)); return }
    setState(a.data)
    if (b.ok) setPubList(b.data)
    if (b.ok) setRecords(b.data.records.filter(r => r.record_type === 'research').sort((x, y) => (x.ticker || '').localeCompare(y.ticker || '') || x.revision - y.revision))
  }, [session, callFn])
  useEffect(() => { load() }, [load, refreshKey])

  async function act(body, done) {
    setMsg(''); setError('')
    const r = await callFn('lib-research-ops', body, session)
    if (!r.ok || r.data.success === false) { setError(errText(r.data)); return r.data }
    setMsg(done(r.data.result)); load(); return r.data
  }
  const input = (id, k) => inputs[id]?.[k] ?? ''
  const setInput = (id, k, v) => setInputs({ ...inputs, [id]: { ...inputs[id], [k]: v } })
  const manifestOf = id => state?.manifests?.find(m => m.record_id === id)
  const pubOf = id => state?.note_publications?.find(p => p.note_version_id === id)
  const tickerOf = id => records.find(r => r.record_id === id)?.ticker
  const shownRecords = records.filter(r => matches(filter, r.ticker))
  const matchedNotes = (state?.notes || []).filter(n => matches(filter, tickerOf(n.base_record_id), n.title))
  const shownNotes = hideWithdrawn ? matchedNotes.filter(n => pubOf(n.note_version_id)?.role !== 'withdrawn') : matchedNotes
  const hiddenNotes = matchedNotes.length - shownNotes.length
  // Phạm vi: bản đang xuất bản theo phạm vi thực tế, bản chưa xuất bản theo phạm vi Note đề nghị
  const scopeOf = n => { const p = pubOf(n.note_version_id); return (p?.role === 'published' ? p.visibility : n.requested_visibility) === 'public' ? 'public' : 'members' }
  const scopeCounts = { all: shownNotes.length, members: shownNotes.filter(n => scopeOf(n) === 'members').length, public: shownNotes.filter(n => scopeOf(n) === 'public').length }
  const listedNotes = scope === 'hide' ? [] : scope === 'all' ? shownNotes : shownNotes.filter(n => scopeOf(n) === scope)
  const shownOps = (state?.operations || []).filter(o => matches(filter, tickerOf(o.base_record_id), o.operation_type))

  return <section className="panel" id="khoi-chuyen-de">
    <h2 className="dup-title">Khối, chuyên đề & tác vụ</h2>
    {error && <div className="error">{error}</div>}
    {msg && <div className="message">{msg}</div>}

    <div className="ops-sec-head ops-first"><h3>Chuyên đề</h3><span className="muted">{shownNotes.length} chuyên đề{hiddenNotes ? ` · ẩn ${hiddenNotes} đã thu hồi` : ''}</span>
      <span className="seg ops-seg" role="group" aria-label="Hiện chuyên đề theo phạm vi">{[['all', 'Tất cả'], ['members', 'Thành viên'], ['public', 'Công khai'], ['hide', 'Ẩn']].map(([k, l]) =>
        <button key={k} type="button" className={scope === k ? 'on' : ''} aria-pressed={scope === k} onClick={() => setScope(k)}>{l}{k !== 'hide' ? ` · ${scopeCounts[k]}` : ''}</button>)}</span></div>
    {scope === 'hide' ? <button type="button" className="ops-folded" onClick={() => setScope('all')}>Đang ẩn {shownNotes.length} chuyên đề · bấm để hiện lại</button> : <>
    <details className="import-fold"><summary>+ Nhập chuyên đề mới (JSON)</summary><ImportBox kind="note" session={session} callFn={callFn} onDone={load} /></details>
    {state && shownNotes.length > 0 && !listedNotes.length && <p className="muted">Không có chuyên đề {scope === 'public' ? 'công khai' : 'chỉ thành viên'} nào.</p>}
    {listedNotes.map(n => {
      const pub = pubOf(n.note_version_id)
      const primary = (n.links || []).find(l => l.role === 'PRIMARY')?.module_key
      const base = records.find(r => r.record_id === n.base_record_id)
      const id = n.note_version_id
      const stt = n.status === 'rejected' ? 'rejected' : n.status === 'draft' ? 'draft' : pub?.role === 'published' ? 'current' : pub?.role === 'withdrawn' ? 'withdrawn' : 'approved'
      const label = { current: `Đang xuất bản · ${pub?.visibility === 'public' ? 'công khai' : 'thành viên'}`, withdrawn: 'Đã thu hồi', draft: 'Chờ duyệt', approved: 'Đã duyệt, chưa xuất bản', rejected: 'Từ chối' }[stt]
      const st = noteStale(n, pubList, pub)
      const asking = input(id, 'ask')
      return <div className={`rec-card note-card is-${stt === 'current' ? 'current' : stt}`} key={id}>
        <div className="rec-head">
          {base?.ticker && <span className="note-ticker">{base.ticker}</span>}
          <strong className="rec-title">{n.title}</strong>
          <span className="rec-end"><span className={`rec-state s-${stt === 'current' ? 'current' : stt === 'rejected' ? 'withdrawn' : stt === 'draft' ? 'unpub' : stt === 'approved' ? 'historical' : 'withdrawn'}`}>{label}</span>{pub?.role === 'published' && !asking && <button className="rec-withdraw" onClick={() => setInput(id, 'ask', '1')}>Thu hồi…</button>}</span>
        </div>
        <div className="rec-meta">
          <span>{TOPIC_VI[n.topic] || n.topic}</span><span>v{n.note_version}</span>
          {base && <span>viết trên R{base.revision}</span>}
          {primary && <span>mục chính {primary}</span>}<span>dữ liệu đến {n.cutoff}</span>
          <span className="rec-hash">SHA-256 <Hash value={n.sha256} /></span>
        </div>
        {(pub?.role === 'withdrawn' || n.review_note) && <div className="rec-hist">
          {pub?.role === 'withdrawn' && <>Thu hồi{pub.withdrawn_at ? ` ${new Date(pub.withdrawn_at).toLocaleString('vi-VN')}` : ''}: <i>{pub.withdraw_reason}</i></>}
          {pub?.role === 'withdrawn' && n.review_note ? ' · ' : ''}{n.review_note && <>Ghi chú duyệt: <i>{n.review_note}</i></>}</div>}
        {st && <p className="note-stale">Viết trên <b>R{st.from}</b>, bản hiện hành đã là <b>R{st.to}</b>. Người đọc vẫn thấy chuyên đề kèm dòng “Viết trên một bản trước bản hiện hành”. Xem lại nội dung; nếu không còn đúng thì thu hồi.</p>}
        {(n.status === 'draft' || (n.status === 'approved' && pub?.role !== 'published') || asking || (n.status === 'approved' && n.requested_visibility !== 'public' && pub?.role === 'published' && pub.visibility !== 'public')) && <div className="rec-acts">
          {n.status === 'draft' && <>
            <input type="text" placeholder="Ghi chú duyệt (bắt buộc khi từ chối)" value={input(id, 'why')} onChange={e => setInput(id, 'why', e.target.value)} />
            <button className="button secondary" onClick={() => act({ action: 'review_note', note_version_id: id, expected_sha256: n.sha256, decision: 'approved', note: input(id, 'why') || undefined }, () => 'Đã duyệt chuyên đề.')}>Duyệt đúng SHA-256 này</button>
            <button className="button subtle" disabled={!input(id, 'why').trim()} onClick={() => act({ action: 'review_note', note_version_id: id, expected_sha256: n.sha256, decision: 'rejected', note: input(id, 'why') }, () => 'Đã từ chối.')}>Từ chối</button>
          </>}
          {n.status === 'approved' && pub?.role !== 'published' && <>
            <select value={input(id, 'vis') || 'members'} onChange={e => setInput(id, 'vis', e.target.value)} aria-label="Phạm vi">
              <option value="members">Chỉ người đăng nhập</option>
              {n.requested_visibility === 'public' && <option value="public">Công khai</option>}
            </select>
            <button className="button secondary" onClick={() => act({ action: 'publish_note', note_version_id: id, expected_sha256: n.sha256, visibility: input(id, 'vis') || 'members' }, res => `Đã xuất bản (${res.visibility}).`)}>{pub?.role === 'withdrawn' ? 'Xuất bản lại' : 'Xuất bản chuyên đề'}</button>
          </>}
          {n.status === 'approved' && n.requested_visibility !== 'public' && !(pub?.role === 'published' && pub.visibility === 'public') && !asking && <>
            <input type="text" placeholder="Lý do công khai (bắt buộc, lưu vào nhật ký)" value={input(id, 'pubwhy')} onChange={e => setInput(id, 'pubwhy', e.target.value)} />
            <button className="button secondary" disabled={input(id, 'pubwhy').trim().length < 5}
              title="Note tự ghi phạm vi thành viên. Admin vẫn có thể công khai; nội dung và SHA-256 của Note không đổi."
              onClick={() => act({ action: 'publish_note_public_override', note_version_id: id, expected_sha256: n.sha256, reason: input(id, 'pubwhy').trim() }, res => res.status === 'unchanged' ? 'Chuyên đề đã công khai từ trước.' : 'Đã công khai chuyên đề (ghi lý do vào nhật ký).')}>Công khai (ghi lý do)</button>
          </>}
          {asking && pub?.role === 'published' && <>
            <input type="text" autoFocus placeholder="Lý do thu hồi (bắt buộc, ghi nhật ký)" value={input(id, 'why')} onChange={e => setInput(id, 'why', e.target.value)} />
            <button className="button danger-solid" disabled={!input(id, 'why').trim()} onClick={async () => { await act({ action: 'withdraw_note', note_version_id: id, reason: input(id, 'why') }, () => 'Đã thu hồi chuyên đề.'); setInput(id, 'ask', '') }}>Xác nhận thu hồi</button>
            <button className="button subtle" onClick={() => setInput(id, 'ask', '')}>Hủy</button>
          </>}
        </div>}
      </div>
    })}
    {state && !state.notes?.length && <p className="muted">Chưa có chuyên đề nào.</p>}
    </>}

    <div className="ops-sec-head"><h3>Tác vụ nghiên cứu</h3><span className="muted">{shownOps.length} tác vụ{!opsOpen && shownOps.some(o => o.outcome === 'CANDIDATE_SNAPSHOT' && !state?.integrations?.find(g => g.operation_id === o.operation_id)) ? ' · có tác vụ chờ tích hợp' : ''}</span>
      <button type="button" className="ops-fold-btn" aria-expanded={opsOpen} onClick={() => setOpsOpen(!opsOpen)}>{opsOpen ? 'Thu gọn' : 'Mở rộng'}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></button></div>
    {!opsOpen ? <button type="button" className="ops-folded" onClick={() => setOpsOpen(true)}>Đang thu gọn {shownOps.length} tác vụ · bấm để mở</button> : <>
    <details className="import-fold"><summary>+ Nhập tác vụ mới (JSON)</summary><ImportBox kind="operation" session={session} callFn={callFn} onDone={load} /></details>
    <div className="ops-grid">{shownOps.map(o => {
      const integ = state?.integrations?.find(g => g.operation_id === o.operation_id)
      const made = integ && records.find(r => r.record_id === integ.record_id)
      const t = tickerOf(o.base_record_id)
      const waiting = o.outcome === 'CANDIDATE_SNAPSHOT' && !integ
      return <div className={`rec-card op-card${waiting ? ' wide' : ''}`} key={o.operation_id}>
        <div className="rec-head">
          {t && <span className="note-ticker">{t}</span>}
          <strong className="rec-title">{o.operation_type}</strong>
          <span className="rec-end"><span className={`rec-state ${integ ? 's-current' : waiting ? 's-unpub' : 's-historical'}`}>{integ ? `Đã tích hợp${made ? ` → R${made.revision}` : ''}` : waiting ? 'Chờ tích hợp' : o.outcome === 'NOTE_ONLY' ? 'Chỉ ghi chú' : o.outcome}</span></span>
        </div>
        <div className="rec-meta"><span>dữ liệu đến {o.cutoff}</span><span>nhập {new Date(o.created_at).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })}</span>
          <span className="rec-hash"><Hash value={o.sha256} /></span></div>
        {waiting && <IntegrationBox op={o} session={session} callFn={callFn} onDone={m => { setError(''); setMsg(m); load() }} />}
      </div>
    })}</div>
    </>}

    <div className="ops-sec-head"><h3>Manifest theo bản</h3><span className="muted">27 khối mỗi bản, dựng từ bytes gốc</span><button type="button" className="reload-btn ops-reload" onClick={load}>Tải lại</button></div>
    <div className="man-grid">{shownRecords.map(r => {
      const m = manifestOf(r.record_id)
      const v = verify[r.record_id]
      return <div className={`man-cell${m ? '' : ' missing'}`} key={r.record_id}>
        <div className="man-top"><b>{r.ticker} · R{r.revision}</b>
          <span className={`man-kind${m ? '' : ' warn'}`}>{m ? (m.provenance_kind === 'LEGACY_BACKFILL' ? 'backfill' : 'builder') : 'chưa có'}</span></div>
        {m ? <div className="man-row"><Hash value={m.manifest_sha256} />
          <button type="button" className="man-check" title="Đọc lại bytes gốc, dựng lại manifest và so mã băm" onClick={async () => {
            setVerify({ ...verify, [r.record_id]: { busy: true } })
            const res = await callFn('lib-research-ops', { action: 'verify_manifest', record_id: r.record_id }, session)
            setVerify(x => ({ ...x, [r.record_id]: res.data }))
          }}>{v?.busy ? 'Đang kiểm…' : 'Kiểm tra'}</button></div>
          : <><MissingTicker session={session} ticker={r.ticker} exchange={r.exchange} company={r.company} what="bản research này" compact /><button className="button secondary man-build" onClick={() => act({ action: 'build_manifest', record_id: r.record_id }, res => `Đã đăng ký manifest R${r.revision} (${res.entries || 27} khối).`)}>Dựng manifest</button></>}
        {v && !v.busy && <div className={v.success ? 'man-ok' : 'man-bad'}>{v.success ? `✓ Khớp ${v.result.entries} khối, ${v.result.changed} khối đổi` : `✗ Không khớp: ${errText(v)}${v.result ? ` (bytes ${v.result.bytes_match ? 'khớp' : 'lệch'})` : ''}`}</div>}
      </div>
    })}</div>
    <p className="muted ops-foot">Manifest kê 27 khối của mỗi bản, dựng từ bytes gốc. Chuyên đề được duyệt đúng SHA-256 rồi xuất bản riêng; không làm đổi bản hiện hành, điểm hay quyết định. Tác vụ có bản ứng viên (CANDIDATE_SNAPSHOT) được tích hợp thành bản mới sau khi xem trước và duyệt đúng bundle SHA-256; bản mới chưa được xuất bản cho tới khi bạn xuất bản ở tab Xuất bản.</p>
  </section>
}
