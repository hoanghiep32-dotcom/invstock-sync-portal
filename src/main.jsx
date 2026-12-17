import React, { useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './tokens.css'
import './style.css'
import PublicLibrary, { ReaderPreview, recordFromPayload } from './library.jsx'
import './library.css'
import GlossaryAdminPanel from './glossaryAdmin.jsx'
import ReadersAdminPanel from './readersAdmin.jsx'
import PricesAdminPanel from './pricesAdmin.jsx'
import { MissingTicker } from './tickerCatalog.jsx'
import FactbookAdminPanel from './factbookAdmin.jsx'
import RegistryAdminPanel from './registryAdmin.jsx'
import IntelligenceAdminPanel from './intelligenceAdmin.jsx'
import { useHomeTheme } from './seasonal/SeasonalHero.jsx'
import NarrativesAdminPanel from './narrativesAdmin.jsx'
import ArticlesAdminPanel from './articlesAdmin.jsx'
import ArticleEditor from './articleEditor.jsx'
import MediaAdminPanel from './mediaAdmin.jsx'
import AdminOverview from './adminOverview.jsx'
import { ACCOUNTS_ENABLED } from './account.jsx'
import ResearchOpsPanel from './researchOpsAdmin.jsx'
import { useAdminLists, matches, countTodo } from './adminTodo.jsx'
import TodayPanel from './adminToday.jsx'
import CalendarPanel from './adminCalendar.jsx'
import ThemeAdminPanel from './seasonal/admin.jsx'
import SecurityPanel, { MfaChallenge, useAal } from './adminMfa.jsx'
import { Hash } from './adminUi.jsx'
import TickerProfile from './adminTicker.jsx'
import CompareCurrent from './adminCompare.jsx'
import { currentByTicker, tickerHref } from './adminFresh.js'
import { toast, Toaster } from './adminToast.jsx'
import LogPanel from './adminLog.jsx'
import TranslationsAdminPanel from './translationsAdmin.jsx'

// InvStock Sync Portal – chuẩn v2.0.0
// Quy trình (file 08): PREVIEW -> duyệt đúng SHA-256 -> SYNC -> VERIFY. Xuất bản là bước riêng của admin.

import { supabase, SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'

const FN = name => `${SUPABASE_URL}/functions/v1/${name}`

async function callFn(name, body, session) {
  const res = await fetch(FN(name), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify(body)
  })
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
  return { ok: res.ok, status: res.status, data }
}

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

const fmt = v => v === null || v === undefined ? '—' : typeof v === 'number' ? v.toLocaleString('vi-VN', { maximumFractionDigits: 4 }) : String(v)

function SignIn() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError('')
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error) setError(error.message)
    setBusy(false)
  }
  return <main className="shell">
    <section className="panel auth-panel">
      <div className="eyebrow">INVSTOCK ADMIN</div>
      <h1>Đăng nhập</h1>
      <p className="muted">Chỉ tài khoản admin đang hoạt động mới đồng bộ và xuất bản được.</p>
      <form onSubmit={submit}>
        <label>Email</label>
        <input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required />
        <label>Mật khẩu</label>
        <input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required />
        <button className="button primary" disabled={busy}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</button>
      </form>
      {error && <div className="error">{error}</div>}
      <div className="auth-back-row"><span className="muted">Chỉ đọc bài, không cần đăng nhập</span><a className="auth-back" href={libraryReturn().path} title="Quay về thư viện trên website">{libraryReturn().label}</a></div>
    </section>
  </main>
}

// Nhập nhiều file cùng lúc: mỗi file tự chạy Preview, nhưng sync vẫn duyệt TỪNG file (8 ký tự cuối + ghi chú),
// vì mỗi lần duyệt gắn với đúng bytes của một file.
// Luồng một bản Full Research: tải lên → máy chủ kiểm tra → admin duyệt mã băm và sync → xuất bản (tab Xuất bản).
const FLOW = ['Tải lên', 'Kiểm tra', 'Duyệt & sync', 'Xuất bản']
function FlowSteps({ at, failed = false }) {
  return <ol className="flow-steps" aria-label="Các bước">{FLOW.map((label, i) => <li key={label}
    className={i < at ? 'done' : i === at ? (failed ? 'current failed' : 'current') : undefined} aria-current={i === at ? 'step' : undefined}>
    <span>{i < at ? '✓' : i + 1}</span>{label}</li>)}</ol>
}

function SyncPanel({ session, pub, onSynced, onNext }) {
  const [files, setFiles] = useState([])
  const [viewing, setViewing] = useState(null)
  const [dragging, setDragging] = useState(false)
  async function pick(e) {
    const list = [...(e.target.files || e.dataTransfer?.files || [])].filter(f => /\.json$/i.test(f.name) || f.type === 'application/json')
    if (e.target?.value !== undefined) e.target.value = ''
    const read = await Promise.all(list.map(async f => {
      const buf = await f.arrayBuffer()
      let parsed = null
      try { parsed = JSON.parse(new TextDecoder('utf-8').decode(buf)) } catch { /* lỗi JSON sẽ hiện ở Preview */ }
      return { id: `${f.name}:${f.size}:${f.lastModified}`, file: f, b64: toBase64(buf), parsed }
    }))
    setFiles(cur => [...cur, ...read.filter(r => !cur.some(c => c.id === r.id))])
  }
  const remove = id => setFiles(cur => cur.filter(f => f.id !== id))
  return <section className="panel">
    <div className="section-head"><h2 className="dup-title">Đồng bộ file JSON v2</h2>{files.length > 0 && <button className="button subtle" onClick={() => setFiles([])}>Bỏ tất cả</button>}</div>
    <div className="notice">Sync không tự xuất bản. Sau khi sync, bản ghi là bất biến; muốn sửa phải tạo revision mới có parent_id.</div>
    <p className="muted">Chọn một hoặc nhiều file JSON v2 đã chạy validate.py. Mỗi file được kiểm tra riêng; hash tính trên chính bytes của file, không định dạng lại. Sync vẫn duyệt từng file.</p>
    <div className={`file-row drop-zone${dragging ? ' over' : ''}`}
      onDragOver={e => { e.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)}
      onDrop={e => { e.preventDefault(); setDragging(false); pick(e) }}>
      <span className="button secondary file-button">Chọn file JSON<input type="file" accept=".json,application/json" multiple onChange={pick} /></span>
      <span className="muted">{files.length ? `${files.length} file trong hàng chờ · kéo thả thêm file vào đây` : 'hoặc kéo thả một hay nhiều file .json vào đây'}</span>
    </div>
    {files.map(f => <SyncItem key={f.id} item={f} session={session} pub={pub} onSynced={onSynced} onNext={onNext} onRemove={() => remove(f.id)} onView={setViewing} />)}
    {viewing && <PreviewOverlay data={viewing} onClose={() => setViewing(null)} />}
  </section>
}

function PreviewOverlay({ data, onClose }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = '' }
  }, [onClose])
  return <div className="preview-overlay" role="dialog" aria-modal="true" aria-label="Xem như người đọc">
    <div className="preview-bar"><b>Xem như người đọc · {data.ticker} R{data.revision}</b><span className="muted">Chưa sync, chưa xuất bản. Esc để đóng.</span><button className="button secondary" onClick={onClose}>Đóng</button></div>
    <div className="preview-scroll"><ReaderPreview data={data} /></div>
  </div>
}

function SyncItem({ item, session, pub, onSynced, onNext, onRemove, onView }) {
  const { file, b64 } = item
  const [preview, setPreview] = useState(null)
  const [hashConfirm, setHashConfirm] = useState('')
  const [approvalText, setApprovalText] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const local = item.parsed ? recordFromPayload(item.parsed) : null

  useEffect(() => {
    let live = true
    callFn('lib-sync', { action: 'preview', payload_base64: b64 }, session).then(r => {
      if (!live) return
      if (!r.ok) setError(r.data.error || `Lỗi ${r.status}`); else setPreview(r.data)
      setBusy(false)
    })
    return () => { live = false }
  }, [b64, session])

  async function runSync() {
    setBusy(true); setError('')
    // Người duyệt gõ 8 ký tự cuối để xác nhận đúng bản đang xem; máy chủ vẫn so đủ 64 ký tự với bytes của file.
    const r = await callFn('lib-sync', { action: 'sync', payload_base64: b64, approved_sha256: preview.sha256, approval_text: approvalText }, session)
    setResult(r.data)
    if (!r.ok) setError(r.data.error || r.data.stage || `Lỗi ${r.status}`)
    else onSynced()
    setBusy(false)
  }

  const tail = preview?.sha256 ? preview.sha256.slice(-8) : ''
  const tailOk = Boolean(tail) && hashConfirm.trim().toLowerCase() === tail
  const canSync = preview?.valid && !preview.blockers?.length && tailOk && approvalText.trim().length >= 8 && !result?.success
  const state = result?.success ? ['ok', 'Đã sync'] : busy && !preview ? ['', 'Đang kiểm tra…'] : error && !preview ? ['bad', 'Lỗi'] : !preview ? ['', ''] : !preview.valid ? ['bad', 'Không đạt validator'] : preview.blockers?.length ? ['bad', 'Chưa thể sync'] : ['warn', 'Chờ duyệt']
  const rec = preview?.record
  // Bản hiện hành của cùng mã (nếu có), để so với bản đang nhập.
  const cur = local?.ticker ? currentByTicker(pub).get(local.ticker) : null
  const compareWith = cur && cur.exchange === local.exchange && cur.record_id !== local.record_id ? cur : null

  return <details className="sync-item" open>
    <summary>
      <b>{rec ? (rec.ticker ? `${rec.ticker} R${rec.revision}` : `Screening ${rec.universe} R${rec.revision}`) : file.name}</b>
      <span className="muted">{file.name} · {file.size.toLocaleString('vi-VN')} bytes</span>
      {state[1] && <span className={`pill ${state[0]}`}>{state[1]}</span>}
    </summary>
    <FlowSteps at={result?.success ? 3 : preview?.valid && !preview.blockers?.length ? 2 : 1} failed={Boolean(preview && (!preview.valid || preview.blockers?.length)) || Boolean(error && !preview)} />
    <div className="file-row">
      {local && <button className="button secondary" onClick={() => onView(local)}>Xem như người đọc</button>}
      {!result?.success && <button className="button subtle" onClick={onRemove}>Bỏ khỏi hàng chờ</button>}
    </div>
    {preview && <>
      <div className="summary-grid">
        <div className="summary-cell"><span>Kết quả kiểm tra</span><strong className={preview.valid ? '' : 'danger'}>{preview.valid ? 'Đạt validator v2.0.0' : 'Không đạt'}</strong></div>
        <div className="summary-cell"><span>SHA-256 (máy chủ tính)</span><code>{preview.sha256.slice(0, -8)}<mark>{preview.sha256.slice(-8)}</mark></code></div>
        {rec && <>
          <div className="summary-cell"><span>record_id · revision</span><strong>{rec.record_id} · R{rec.revision}</strong></div>
          <div className="summary-cell"><span>parent_id</span><strong>{rec.parent_id || '— (bản đầu tiên)'}</strong></div>
          <div className="summary-cell"><span>as_of · cutoff</span><strong>{rec.as_of} · {rec.cutoff}</strong></div>
          <div className="summary-cell"><span>Quyết định · Risk gate</span><strong>{fmt(rec.decision_status)} · {fmt(rec.risk_gate)}</strong></div>
          <div className="summary-cell"><span>Thao tác dự kiến</span><strong>{preview.intended}</strong></div>
        </>}
      </div>
      {rec?.ticker && <MissingTicker session={session} ticker={rec.ticker} exchange={rec.exchange} company={local?.company || rec.company} sector={local?.sector || rec.sector} what="bản research này" />}
      {compareWith && local && <CompareCurrent local={local} current={compareWith} loadPayload={async () => {
        const r = await callFn('lib-publish', { action: 'get', record_id: compareWith.record_id }, session)
        if (!r.ok || !r.data.record) throw new Error(r.data.error || `Lỗi ${r.status}`)
        return r.data.record.payload
      }} />}
      {!!preview.errors?.length && <div className="error"><b>Lỗi kiểm tra:</b><ul>{preview.errors.map((e, i) => <li key={i}>{e}</li>)}</ul></div>}
      {!!preview.blockers?.length && <div className="error"><b>Chưa thể sync:</b><ul>{preview.blockers.map(b => <li key={b}>{b}</li>)}</ul></div>}
      {preview.valid && !preview.blockers?.length && !result?.success && <div className="approval">
        <label>Gõ 8 ký tự cuối của SHA-256 ở trên (phần tô đậm) để xác nhận bạn duyệt đúng bản này</label>
        <input value={hashConfirm} onChange={e => setHashConfirm(e.target.value)} placeholder="8 ký tự cuối" maxLength={8} spellCheck="false" autoComplete="off" style={{ maxWidth: 200, fontFamily: 'ui-monospace, monospace' }} />
        {hashConfirm.trim().length === 8 && !tailOk && <div className="error">Chưa khớp 8 ký tự cuối của bản đang xem.</div>}
        <label>Ghi chú duyệt (tối thiểu 8 ký tự)</label>
        <input value={approvalText} onChange={e => setApprovalText(e.target.value)} placeholder="Ví dụ: Duyệt FPT R2 sau khi đọc lại nguồn" />
        <button className="button danger-button" disabled={!canSync || busy} onClick={runSync}>Sync vào thư viện (chưa xuất bản)</button>
      </div>}
    </>}
    {error && <div className="error">{error}</div>}
    {result?.success && <div className="panel success-panel"><div className="success-title">SYNCED & VERIFIED</div>
      <dl className="result-grid"><dt>record_id</dt><dd>{result.record?.record_id}</dd><dt>SHA-256 đọc lại</dt><dd>{result.read_back_sha256}</dd></dl>
      <p className="muted">Bản ghi đã vào thư viện nhưng chưa công khai.</p>
      {onNext && <button className="button primary" onClick={() => onNext(rec?.ticker || '')}>Bước tiếp: xuất bản {rec?.ticker ? `${rec.ticker} R${rec.revision}` : 'bản này'} →</button>}</div>}
  </details>
}

const ROLE_VI = { current: 'Hiện hành', historical: 'Bản lịch sử', withdrawn: 'Đã thu hồi' }
const ERR_VI = {
  current_changed: 'Bản hiện hành vừa bị thay đổi ở nơi khác. Đã tải lại danh sách, hãy kiểm tra rồi thử lại.',
  reason_required: 'Cần nhập lý do (đưa bản cũ trở lại hoặc khôi phục bản đã thu hồi, hoặc thu hồi).',
  record_not_verified: 'Bản này chưa VERIFIED.'
}

function RecordsPanel({ session, refreshKey, filter = '', hideWithdrawn = false }) {
  const [rows, setRows] = useState([])
  const [pubs, setPubs] = useState([])
  const [roles, setRoles] = useState({})
  const [verified, setVerified] = useState(new Set())
  const [vis, setVis] = useState({})
  const [reason, setReason] = useState({})
  const [asking, setAsking] = useState({})
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const load = useCallback(async () => {
    setError('')
    const r = await callFn('lib-publish', { action: 'list' }, session)
    if (!r.ok) { setError(r.data.error || `Lỗi ${r.status}`); return }
    setRows(r.data.records); setPubs(r.data.publications); setVerified(new Set(r.data.verified))
    setRoles(Object.fromEntries((r.data.record_publications || []).map(x => [x.record_id, x])))
  }, [session])
  useEffect(() => { load() }, [load, refreshKey])

  async function act(body, done) {
    setMsg(''); setError('')
    const r = await callFn('lib-publish', body, session)
    if (!r.ok) { const e = r.data.error || `Lỗi ${r.status}`; setError(ERR_VI[e] || e); if (e === 'current_changed') load(); return }
    setMsg(''); toast(done(r.data.result)); load()
  }

  const lineageOf = row => row.record_type === 'research' ? `research:${row.ticker}:${row.exchange}` : null
  const currentOf = key => pubs.find(p => p.lineage_key === key)?.record_id ?? null
  const revOf = id => rows.find(r => r.record_id === id)?.revision
  const matched = rows.filter(r => matches(filter, r.ticker, r.universe, r.strategy))
  const shown = hideWithdrawn ? matched.filter(r => roles[r.record_id]?.role !== 'withdrawn') : matched
  const hiddenW = matched.length - shown.length
  return <section className="panel" id="xuat-ban">
    <h2 className="dup-title">Thư viện & xuất bản</h2>
    <p className="muted">Chỉ bản đã VERIFIED mới xuất bản được. Mỗi mã có một bản hiện hành; xuất bản bản mới thì bản cũ chuyển thành bản lịch sử (vẫn đọc được). Đưa bản cũ trở lại, khôi phục hoặc thu hồi đều cần lý do và được ghi nhật ký.</p>
    {error && <div className="error">{error}</div>}
    {msg && <div className="message">{msg}</div>}
    {!rows.length && <p className="muted">Chưa có bản ghi nào.</p>}
    <div className="rec-toolbar">
      <span className="muted">{rows.length > 0 ? `${filter.trim() ? `Đang lọc theo “${filter.trim()}”: ${shown.length} / ${rows.length} bản ghi.` : `${shown.length} bản ghi.`}${hiddenW > 0 ? ` Đang ẩn ${hiddenW} bản đã thu hồi.` : ''}` : ''}</span>
      <button type="button" className="reload-btn" onClick={load}>Tải lại</button>
    </div>
    {groupRows(shown, row => lineageOf(row) || roles[row.record_id]?.lineage_key || `screening:${row.universe}`).map(g => {
      const gCur = currentOf(g.key)
      const gCurRow = g.rows.find(r => r.record_id === gCur)
      const pending = g.rows.filter(r => verified.has(r.record_id) && !roles[r.record_id] && r.record_id !== gCur).length
      const unverified = g.rows.filter(r => !verified.has(r.record_id)).length
      const first = g.rows[0]
      return <details className="record-group" key={g.key} open={Boolean(filter.trim()) || pending > 0 || g.rows.length === 1}>
        <summary>
          <b>{first.ticker ? `${first.ticker} · ${first.exchange}` : `Screening · ${first.universe}`}</b>
          <span className="muted">{g.rows.length} bản{gCurRow ? ` · hiện hành R${gCurRow.revision}` : ' · chưa có bản hiện hành'}</span>
          {pending > 0 && <span className="pill warn">{pending} chờ xuất bản</span>}
          {unverified > 0 && <span className="pill">{unverified} chưa verified</span>}
          {first.ticker && <a className="link-btn rec-profile" href={tickerHref(first.ticker)} onClick={e => e.stopPropagation()}>Hồ sơ mã →</a>}
        </summary>
        {g.rows.map(row => {
      const role = roles[row.record_id]
      const key = lineageOf(row) || role?.lineage_key
      const cur = key ? currentOf(key) : null
      const isCurrent = cur === row.record_id
      const needsReason = role?.role === 'withdrawn' || (cur && !isCurrent && revOf(cur) > row.revision)
      const why = reason[row.record_id] || ''
      const state = isCurrent ? 'current' : role?.role || 'unpub'
      const visNow = role?.visibility || pubs.find(p => p.record_id === row.record_id)?.visibility
      const canWithdraw = role && role.role !== 'withdrawn'
      return <div className={`rec-card is-${state}`} key={row.record_id}>
        <div className="rec-head">
          <strong className="rec-title">{row.ticker ? row.ticker : `Screening · ${row.universe}`} · R{row.revision}</strong>
          <span className="rec-end"><span className={`rec-state s-${state}`}>{state === 'current' ? 'Hiện hành' : state === 'unpub' ? 'Chưa xuất bản' : ROLE_VI[role.role]}{visNow && state !== 'unpub' ? ` · ${visNow === 'public' ? 'công khai' : 'thành viên'}` : ''}</span>{canWithdraw && !asking[row.record_id] && <button className="rec-withdraw" onClick={() => setAsking({ ...asking, [row.record_id]: true })}>Thu hồi…</button>}</span>
        </div>
        <div className="rec-meta">
          <span>as_of {row.as_of}</span><span>{fmt(row.decision_status)}</span><span>{fmt(row.risk_gate)}</span>
          <span className={verified.has(row.record_id) ? 'ok' : 'warn'}>{verified.has(row.record_id) ? 'VERIFIED' : 'chưa verified'}</span>
          <span className="rec-hash">SHA-256 <Hash value={row.sha256} /></span>
        </div>
        {(role?.superseded_at || role?.withdrawn_at) && <div className="rec-hist">
          {role?.superseded_at ? `Thay thế ${new Date(role.superseded_at).toLocaleString('vi-VN')}` : ''}
          {role?.superseded_at && role?.withdrawn_at ? ' · ' : ''}
          {role?.withdrawn_at ? <>Thu hồi {new Date(role.withdrawn_at).toLocaleString('vi-VN')}: <i>{role.withdraw_reason}</i></> : ''}</div>}
        {(!isCurrent || asking[row.record_id]) && <div className="rec-acts">
          {!isCurrent && <>
            <select value={vis[row.record_id] || role?.visibility || 'public'} onChange={e => setVis({ ...vis, [row.record_id]: e.target.value })} aria-label="Phạm vi">
              <option value="public">Công khai</option><option value="members">Chỉ người đăng nhập</option>
            </select>
            <button className="button secondary" disabled={!verified.has(row.record_id) || (needsReason && !why.trim())}
              onClick={() => act({ action: 'publish', record_id: row.record_id, visibility: vis[row.record_id] || role?.visibility || 'public', expected_current_record_id: cur, reason: why.trim() || undefined },
                res => res.action === 'rolled_back' ? `Đã đưa R${row.revision} trở lại làm bản hiện hành.` : res.action === 'restored' ? `Đã khôi phục R${row.revision}.` : `Đã xuất bản R${row.revision} (${res.visibility})${cur ? `; R${revOf(cur)} chuyển thành bản lịch sử` : ''}.`)}>
              {role?.role === 'withdrawn' ? 'Khôi phục' : needsReason ? `Đưa R${row.revision} trở lại` : 'Xuất bản làm bản hiện hành'}
            </button>
          </>}
          {(needsReason || asking[row.record_id]) && <input type="text" placeholder={asking[row.record_id] ? 'Lý do thu hồi (bắt buộc, ghi nhật ký)' : 'Lý do đưa bản này trở lại (bắt buộc)'} value={why} autoFocus={Boolean(asking[row.record_id])}
            onChange={e => setReason({ ...reason, [row.record_id]: e.target.value })} />}
          {canWithdraw && asking[row.record_id] && <>
            <button className="button danger-solid" disabled={!why.trim()}
              onClick={() => act({ action: 'withdraw', record_id: row.record_id, reason: why.trim() }, () => `Đã thu hồi R${row.revision}.${isCurrent ? ' Mã này hiện không có bản hiện hành.' : ''}`)}>Xác nhận thu hồi</button>
            <button className="button subtle" onClick={() => setAsking({ ...asking, [row.record_id]: false })}>Hủy</button>
          </>}
        </div>}
      </div>
        })}
      </details>
    })}
  </section>
}

// Gom bản ghi theo chuỗi (mỗi mã một nhóm), bản mới nhất lên đầu; nhóm sắp theo tên mã.
function groupRows(rows, keyOf) {
  const m = new Map()
  rows.forEach(r => { const k = keyOf(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r) })
  return [...m.entries()].map(([key, rs]) => ({ key, rows: [...rs].sort((a, b) => (b.revision ?? 0) - (a.revision ?? 0)) }))
    .sort((a, b) => String(a.rows[0].ticker || `~${a.rows[0].universe}`).localeCompare(String(b.rows[0].ticker || `~${b.rows[0].universe}`)))
}

// Quay lại đúng trang thư viện đang đọc dở (bài và tab đang mở được lưu trong trình duyệt).
function libraryReturn() {
  try {
    const v = JSON.parse(localStorage.getItem('invstock_tabs_v1') || '{}')
    const path = typeof v.last === 'string' && v.last.startsWith('/') && !v.last.startsWith('/admin') ? v.last : '/'
    const open = Array.isArray(v.tabs) ? v.tabs.length : 0
    return { path, label: open ? `← Thư viện · ${open} bài đang mở` : '← Thư viện' }
  } catch { return { path: '/', label: '← Thư viện' } }
}

function Admin() {
  const [session, setSession] = useState(null)
  const [ready, setReady] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [filter, setFilter] = useState('')
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true) })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    // Phiên đăng nhập có thể bị thu hồi ở nơi khác (đăng xuất ở tab/máy khác) trong khi token trên máy này chưa hết hạn.
    // Khi một hàm admin trả 401 not_signed_in, xóa phiên trên máy này để hiện lại ô đăng nhập thay vì báo lỗi ở mọi bảng.
    const realFetch = window.fetch
    let clearing = false
    window.fetch = async (...args) => {
      const res = await realFetch(...args)
      const url = String(args[0]?.url ?? args[0])
      if (res.status === 401 && !clearing && url.startsWith(`${SUPABASE_URL}/functions/v1/`)) {
        const body = await res.clone().json().catch(() => ({}))
        if (body.error === 'not_signed_in') { clearing = true; supabase.auth.signOut({ scope: 'local' }).finally(() => { clearing = false }) }
      }
      return res
    }
    return () => { subscription.unsubscribe(); window.fetch = realFetch }
  }, [])
  const aal = useAal(session)
  if (!ready || (session && !aal)) return <main className="shell"><p className="muted">Đang tải…</p></main>
  if (!session) return <SignIn />
  // Tài khoản đã bật xác thực 2 lớp mà phiên mới qua mật khẩu: hỏi mã 6 số trước khi vào admin.
  if (aal.next === 'aal2' && aal.current !== 'aal2') return <MfaChallenge email={session.user.email} />
  return <AdminHome session={session} refreshKey={refreshKey} setRefreshKey={setRefreshKey} filter={filter} setFilter={setFilter} />
}

const ADMIN_TABS = [
  { id: 'tong-quan', label: 'Hôm nay', group: 'Hằng ngày', icon: 'M5 12l4 4L19 6' },
  { id: 'lich', label: 'Lịch', group: 'Hằng ngày', icon: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5' },
  { id: 'co-phieu', label: 'Tổng quan cổ phiếu', group: 'Hằng ngày', icon: 'M4 19V9M10 19V5M16 19v-7M22 19H2' },
  { id: 'intelligence', label: 'Intelligence', group: 'Hằng ngày', icon: 'M12 3a6 6 0 0 0-3.5 10.9V17h7v-3.1A6 6 0 0 0 12 3zM9.5 20h5' },
  { id: 'nhat-ky', label: 'Nhật ký', group: 'Hằng ngày', icon: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z' },
  // Hồ sơ một mã (#ma/HPG): trang con của Tổng quan cổ phiếu, mở bằng cách bấm vào mã ở bất cứ đâu.
  { id: 'ma', label: 'Hồ sơ mã', group: 'Hằng ngày', parent: 'co-phieu', icon: 'M4 19V9M10 19V5M16 19v-7M22 19H2' },
  { id: 'nhap', label: 'Nhập dữ liệu', group: 'Quy trình xuất bản', step: 1, icon: 'M12 4v11M7 10l5 5 5-5M5 20h14' },
  { id: 'xuat-ban', label: 'Xuất bản', group: 'Quy trình xuất bản', step: 2, icon: 'M4 12l16-8-6 16-2-7-8-1z' },
  { id: 'khoi-chuyen-de', label: 'Khối & chuyên đề', group: 'Quy trình xuất bản', step: 3, icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z' },
  { id: 'bai-doc', label: 'Bài đọc', group: 'Quy trình xuất bản', step: 4, icon: 'M4 5h7a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4zM20 5h-7a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h7z' },
  { id: 'bai-viet', label: 'Bài viết', group: 'Nội dung', icon: 'M4 4h16v16H4zM8 8h8M8 12h8M8 16h5' },
  // Trình soạn là trang con của Bài viết: không có mục riêng trên thanh bên (vào bằng "Viết bài mới" hoặc bấm tên bài).
  { id: 'viet-bai', label: 'Soạn bài viết', group: 'Nội dung', parent: 'bai-viet', icon: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4' },
  { id: 'tieng-anh', label: 'English', group: 'Nội dung', icon: 'M4 5h9M8.5 5c0 6-2.5 9-5 10.5M6 9c1.5 3 4 5 6.5 6M13 20l4-9 4 9M14.3 17h5.4' },
  { id: 'anh', label: 'Thư viện ảnh', group: 'Nội dung', icon: 'M4 5h16v14H4zM4 15l5-5 4 4 3-3 4 4M15 9h.01' },
  { id: 'giao-dien', label: 'Giao diện', group: 'Giao diện website', icon: 'M12 3a9 9 0 1 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4A4.6 4.6 0 0 0 22 9.8C22 6 17.5 3 12 3zM6.5 12h.01M9.5 7.5h.01M14.5 7.5h.01M17.5 11h.01' },
  { id: 'thuat-ngu', label: 'Thuật ngữ', group: 'Tham chiếu', icon: 'M6 4h12v16H6zM9 8h6M9 12h6M9 16h3' },
  { id: 'so-lieu', label: 'Số liệu (Factbook)', group: 'Tham chiếu', icon: 'M4 4h16v16H4zM4 10h16M10 4v16' },
  { id: 'registry', label: 'Metric Registry', group: 'Tham chiếu', icon: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5' },
  { id: 'gia', label: 'Giá thị trường', group: 'Tham chiếu', icon: 'M3 17l6-6 4 4 8-8M15 7h6v6' },
  { id: 'bao-mat', label: 'Bảo mật', group: 'Tham chiếu', icon: 'M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6zM9 12l2 2 4-4' },
  ...(ACCOUNTS_ENABLED ? [{ id: 'nguoi-doc', label: 'Người đọc', group: 'Tham chiếu', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0' }] : [])
]
const ADMIN_GROUPS = [...new Set(ADMIN_TABS.map(t => t.group))]

// Bảng lệnh Ctrl/⌘ K của admin: gõ tên mục để nhảy tới, hoặc gõ mã để lọc tab Xuất bản theo mã đó.
function AdminPalette({ open, onClose, tickers, go, setFilter }) {
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  useEffect(() => { if (open) { setQ(''); setI(0) } }, [open])
  if (!open) return null
  const n = q.trim().toLowerCase()
  const fold = v => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase()
  const items = [
    ...ADMIN_TABS.filter(t => !t.parent || t.id === 'viet-bai').filter(t => !n || fold(t.label).includes(fold(n))).map(t => ({ key: `t-${t.id}`, label: t.label, hint: t.group, run: () => go(t.id) })),
    ...tickers.filter(t => n && t.toLowerCase().startsWith(n)).flatMap(t => [
      { key: `m-${t}`, label: `${t} · Hồ sơ mã`, hint: 'mọi thứ của mã này', run: () => { window.location.hash = `ma/${t}` } },
      { key: `x-${t}`, label: `${t} · Xuất bản`, hint: 'lọc theo mã', run: () => { setFilter(t); go('xuat-ban') } },
      { key: `k-${t}`, label: `${t} · Khối & chuyên đề`, hint: 'lọc theo mã', run: () => { setFilter(t); go('khoi-chuyen-de') } }])
  ].slice(0, 12)
  const pick = it => { if (it) { it.run(); onClose() } }
  return <div className="admin-palette-wrap" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className="admin-palette" role="dialog" aria-modal="true" aria-label="Bảng lệnh">
      <input autoFocus value={q} placeholder="Gõ tên mục hoặc mã cổ phiếu…" onChange={e => { setQ(e.target.value); setI(0) }}
        onKeyDown={e => {
          if (e.key === 'Escape') onClose()
          else if (e.key === 'ArrowDown') { e.preventDefault(); setI(x => Math.min(items.length - 1, x + 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setI(x => Math.max(0, x - 1)) }
          else if (e.key === 'Enter') pick(items[i])
        }} />
      <ul>{items.map((it, k) => <li key={it.key} className={k === i ? 'on' : undefined} onMouseEnter={() => setI(k)} onClick={() => pick(it)}><b>{it.label}</b><span>{it.hint}</span></li>)}
        {!items.length && <li className="empty">Không có mục nào khớp.</li>}</ul>
      <div className="admin-palette-foot"><kbd>↑</kbd><kbd>↓</kbd> chọn · <kbd>Enter</kbd> mở · <kbd>Esc</kbd> đóng</div>
    </div>
  </div>
}

const tabFromHash = () => { const h = window.location.hash.slice(1).split('/')[0]; return ADMIN_TABS.some(t => t.id === h) ? h : 'tong-quan' }

// Admin chia theo việc: mỗi tab một trang, địa chỉ #tab để quay lại đúng chỗ. Hộp việc cần làm luôn là tab đầu.
// Nền trang admin theo giao diện đang áp dụng trên website (để đồng bộ). Riêng các mẫu nền hồng (Phụ nữ) thì dùng nền kem chung.
const ADMIN_BG_FALLBACK = '#FAF7F2'
function useAdminBackdrop() {
  const theme = useHomeTheme()
  useEffect(() => {
    const root = document.documentElement
    let bg = theme?.design?.c?.bg
    if (!bg) return undefined // Giao diện đơn giản: giữ nền admin mặc định
    if (/^#FDF8F9$/i.test(bg) || String(theme.design.id).startsWith('phu-nu')) bg = ADMIN_BG_FALLBACK
    root.style.setProperty('--c-bg', bg)
    root.style.setProperty('--c-surface', `color-mix(in srgb, ${bg} 55%, #ffffff)`)
    root.classList.add('adm-season')
    return () => { root.style.removeProperty('--c-bg'); root.style.removeProperty('--c-surface'); root.classList.remove('adm-season') }
  }, [theme])
}

function AdminHome({ session, refreshKey, setRefreshKey, filter, setFilter }) {
  useAdminBackdrop()
  const [hideWithdrawn, setHideWithdrawn] = useState(() => { try { return localStorage.getItem('invstock_hide_withdrawn') !== '0' } catch { return true } })
  const toggleWithdrawn = v => { setHideWithdrawn(v); try { localStorage.setItem('invstock_hide_withdrawn', v ? '1' : '0') } catch { /* ignore */ } }
  const lists = useAdminLists(session, callFn, refreshKey)
  const [tab, setTab] = useState(tabFromHash)
  useEffect(() => {
    const on = () => { setTab(tabFromHash()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const go = id => { if (window.location.hash.slice(1).split('/')[0] !== id) window.location.hash = id; else setTab(id) }
  const [palette, setPalette] = useState(false)
  useEffect(() => {
    const on = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette(p => !p) } }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])
  const tickers = [...new Set((lists.pub?.records || []).map(r => r.ticker).filter(Boolean))].sort()
  const current = ADMIN_TABS.find(t => t.id === tab)
  // Trên điện thoại thanh mục là dải cuộn ngang: kéo mục đang mở vào tầm nhìn.
  useEffect(() => { document.querySelector('.admin-side a.active')?.scrollIntoView?.({ block: 'nearest', inline: 'center' }) }, [tab])
  const pendingCount = id => {
    if (!lists.pub) return 0
    const groups = { 'xuat-ban': ['publish', 'verify', 'stale'], 'khoi-chuyen-de': ['manifest', 'note-review', 'note-publish', 'integrate'] }[id]
    return groups ? countTodo(lists, groups) : 0
  }
  return <main className="shell">
    <header className="topbar">
      <div className="topbar-brand" title="Chuẩn dữ liệu v2.0.0"><img src="/logo-on-light.svg" alt="" width="40" height="40" /><div><div className="eyebrow">INVSTOCK TRACKER SYNC PORTAL</div><h1>Trang biên tập</h1></div></div>
      <div className="admin-navigation">
        <a className="lib-back" href={libraryReturn().path}><img src="/logo.svg" alt="" width="16" height="16" />{libraryReturn().label.replace(/^← /, "")}</a>
        <span className="account-box"><span className="online" /><span className="account-mail">{session.user.email}</span></span>
        <button className="signout-btn" onClick={() => supabase.auth.signOut({ scope: 'local' })}>Đăng xuất</button>
      </div>
    </header>
    <div className="admin-layout">
    <nav className="admin-side" aria-label="Mục quản trị">
      <button type="button" className="admin-find" onClick={() => setPalette(true)}><span>Tìm mục hoặc mã</span><kbd>⌘K</kbd></button>
      {ADMIN_GROUPS.map(g => <div key={g} className="admin-side-group">
        <div className="admin-side-title">{g}</div>
        {ADMIN_TABS.filter(t => t.group === g && !t.parent).map(t => { const on = tab === t.id || current?.parent === t.id; return <a key={t.id} href={`#${t.id}`} className={on ? 'active' : ''} aria-current={on ? 'page' : undefined}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={t.icon} /></svg>
          <span>{t.step ? <small className="admin-step">{t.step}</small> : null}{t.label}</span>
          {pendingCount(t.id) > 0 && <span className="count">{pendingCount(t.id)}</span>}</a> })}
      </div>)}
    </nav>
    <div className="admin-content">
    {tab !== 'ma' && <h2 className="admin-content-title">{current?.label}{current?.step ? <span className="muted"> · bước {current.step} của quy trình xuất bản</span> : null}</h2>}
    {tab === 'tong-quan' && <TodayPanel session={session} lists={lists} setFilter={setFilter} />}
    {tab === 'lich' && <CalendarPanel session={session} />}
    {tab === 'co-phieu' && <AdminOverview session={session} lists={lists} onOpen={t => { setFilter(t); go('xuat-ban') }} />}
    {tab === 'intelligence' && <IntelligenceAdminPanel />}
    {tab === 'nhat-ky' && <LogPanel session={session} lists={lists} />}
    {tab === 'ma' && <TickerProfile session={session} lists={lists} setFilter={setFilter} />}
    {tab === 'nhap' && <SyncPanel session={session} pub={lists.pub} onSynced={() => setRefreshKey(k => k + 1)} onNext={t => { setFilter(t); go('xuat-ban') }} />}
    {(tab === 'xuat-ban' || tab === 'khoi-chuyen-de') && <div className="filter-bar compact">
      <label htmlFor="admin-filter">Lọc mã</label>
      <input id="admin-filter" type="search" value={filter} onChange={e => setFilter(e.target.value)} placeholder="VD: FPT" />
      {filter && <button className="link-btn" onClick={() => setFilter('')}>Bỏ lọc</button>}
      <label className="fb-toggle"><input type="checkbox" checked={!hideWithdrawn} onChange={e => toggleWithdrawn(!e.target.checked)} /> Hiện bản đã thu hồi</label>
      <span className="muted fb-hint">Giữ nguyên khi chuyển giữa Xuất bản và Khối &amp; chuyên đề</span>
    </div>}
    {tab === 'xuat-ban' && <RecordsPanel session={session} refreshKey={refreshKey} filter={filter} hideWithdrawn={hideWithdrawn} />}
    {tab === 'khoi-chuyen-de' && <ResearchOpsPanel session={session} callFn={callFn} refreshKey={refreshKey} filter={filter} hideWithdrawn={hideWithdrawn} />}
    {tab === 'thuat-ngu' && <GlossaryAdminPanel session={session} callFn={callFn} />}
    {tab === 'bai-doc' && <NarrativesAdminPanel session={session} lists={lists} />}
    {tab === 'bai-viet' && <ArticlesAdminPanel session={session} />}
    {tab === 'viet-bai' && <ArticleEditor session={session} />}
    {tab === 'tieng-anh' && <TranslationsAdminPanel session={session} />}
    {tab === 'anh' && <MediaAdminPanel session={session} />}
    {tab === 'giao-dien' && <ThemeAdminPanel session={session} />}
    {tab === 'so-lieu' && <FactbookAdminPanel session={session} callFn={callFn} />}
    {tab === 'registry' && <RegistryAdminPanel session={session} callFn={callFn} />}
    {tab === 'gia' && <PricesAdminPanel session={session} />}
    {tab === 'bao-mat' && <SecurityPanel session={session} />}
    {ACCOUNTS_ENABLED && tab === 'nguoi-doc' && <ReadersAdminPanel session={session} />}
    </div>
    </div>
    <Toaster />
    <AdminPalette open={palette} onClose={() => setPalette(false)} tickers={tickers} go={go} setFilter={setFilter} />
    <footer>InvStock Tracker · Admin</footer>
  </main>
}

function Root() {
  return window.location.pathname.startsWith('/admin') ? <Admin /> : <PublicLibrary />
}

createRoot(document.getElementById('root')).render(<React.StrictMode><Root /></React.StrictMode>)
