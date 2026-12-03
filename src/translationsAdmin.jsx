// Admin · Tiếng Anh: bản dịch tiếng Anh của Bài viết và Bài đọc.
// Tiếng Việt là bản gốc. Bản dịch là bản nháp cho tới khi admin duyệt; không bao giờ tự xuất bản.
// Bản gốc đổi sau khi dịch → bản dịch "lỗi thời", trang công khai tự ẩn cho tới khi cập nhật và duyệt lại.
// Dịch theo yêu cầu: nhắn "dịch bài …" trong project; Claude ghi bản nháp bằng invstock.lib_translation_save_draft (docs/ban-tieng-anh.md).
import React, { useEffect, useMemo, useState } from 'react'
import { SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'
import { NarrativeBody } from './narrative.jsx'
import { parseNarrative } from '../supabase/functions/_shared/narrative.js'
import { Hash } from './adminUi.jsx'
import { toast, toastError } from './adminToast.jsx'
import './english.css'

const FN = `${SUPABASE_URL}/functions/v1/lib-translations`
const when = v => v ? new Date(v).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '—'
const SHOW = { todo: 'Chưa dịch', draft: 'Nháp chờ duyệt', live: 'Đang hiện', stale: 'Lỗi thời', all: 'Tất cả' }
const SRC_STATUS = { draft: 'nháp', published: 'đang xuất bản', unpublished: 'đã gỡ', superseded: 'đã có bản mới', withdrawn: 'đã thu hồi' }
const PUBLISH_CHECKS = [
  ['read', 'Đã đọc hết bản tiếng Anh', 'Đọc song song với bản gốc, không chỉ lướt.'],
  ['numbers', 'Số liệu, mã, đơn vị, bảng giữ nguyên', 'Giá trị không đổi; chỉ đổi dấu phân cách theo kiểu tiếng Anh (21.917 → 21,917; 16,11% → 16.11%).'],
  ['meaning', 'Không thêm, bớt hay tóm tắt ý', 'Giữ đủ các điều kiện, giả định, cảnh báo của bản gốc.'],
  ['terms', 'Thuật ngữ khớp bảng thuật ngữ', 'Xem danh sách thuật ngữ bên dưới.'],
]

// Tách số theo kiểu Việt Nam (1.002 = 1002; 16,11 = 16.11) và kiểu tiếng Anh (1,002; 16.11) để so giá trị, bỏ qua ngày tháng và mã băm.
function numbersOf(text, lang) {
  const t = String(text || '').replace(/`[^`]*`/g, ' ').replace(/\b[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, ' ').replace(/\b[0-9a-f]{40,64}\b/gi, ' ')
    .replace(/\(https?:[^)]*\)/g, ' ').replace(/\b\d{1,2}\/\d{1,2}\/\d{4}\b/g, ' ')
    .replace(/\b\d{1,2}\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}\b/gi, ' ')
    .replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},\s+\d{4}\b/gi, ' ')
  const out = new Map()
  for (const m of t.matchAll(/\d[\d.,]*\d|\d/g)) {
    let s = m[0], v
    if (lang === 'vi') {
      if (/,/.test(s)) v = Number(s.replace(/\./g, '').replace(',', '.'))
      else if (/^\d{1,3}(\.\d{3})+$/.test(s)) v = Number(s.replace(/\./g, ''))
      else v = Number(s)
    } else {
      v = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? Number(s.replace(/,/g, '')) : Number(s.replace(/,/g, ''))
    }
    if (!Number.isFinite(v)) continue
    const k = String(Math.round(v * 1e6) / 1e6)
    out.set(k, (out.get(k) || 0) + 1)
  }
  return out
}
function structureOf(md) {
  const lines = String(md || '').split('\n')
  return {
    headings: lines.filter(l => /^#{1,4}\s/.test(l)).length,
    tableRows: lines.filter(l => /^\s*\|.*\|\s*$/.test(l)).length,
    images: (md.match(/!\[[^\]]*\]\([^)]+\)/g) || []).length,
    links: (md.match(/(?<!!)\[[^\]]+\]\([^)]+\)/g) || []).length,
    paragraphs: md.split(/\n\s*\n/).filter(p => p.trim()).length,
  }
}
function checkTranslation(vi, en) {
  const a = structureOf(vi), b = structureOf(en)
  const rows = [
    ['Tiêu đề mục', a.headings, b.headings], ['Dòng bảng', a.tableRows, b.tableRows], ['Ảnh', a.images, b.images], ['Liên kết', a.links, b.links], ['Đoạn', a.paragraphs, b.paragraphs],
  ].map(([label, x, y]) => ({ label, vi: x, en: y, ok: label === 'Đoạn' ? Math.abs(x - y) <= Math.max(2, x * 0.1) : x === y }))
  const nv = numbersOf(vi, 'vi'), ne = numbersOf(en, 'en')
  const missing = [...nv.entries()].filter(([k, c]) => (ne.get(k) || 0) < c).map(([k, c]) => ({ value: k, vi: c, en: ne.get(k) || 0 }))
  const extra = [...ne.entries()].filter(([k, c]) => (nv.get(k) || 0) < c).map(([k, c]) => ({ value: k, vi: nv.get(k) || 0, en: c }))
  return { rows, missing, extra }
}

// So đoạn của bản gốc lúc dịch với bản gốc hiện tại (để biết đoạn nào cần dịch lại).
function paraDiff(oldMd, newMd) {
  const split = s => String(s || '').split(/\n\s*\n/).map(x => x.trim()).filter(Boolean)
  const A = split(oldMd), B = split(newMd)
  const setA = new Set(A), setB = new Set(B)
  return { removed: A.filter(p => !setB.has(p)), added: B.filter(p => !setA.has(p)) }
}

function stateOf(s) {
  const p = s.published, d = s.draft
  if (p && p.status === 'published' && p.fresh) return { key: 'live', label: 'Đang hiện', tone: 'ok' }
  if (p && p.status === 'published' && !p.fresh) return { key: 'stale', label: 'Lỗi thời · đang ẩn', tone: 'bad' }
  if (d) return { key: 'draft', label: d.fresh ? 'Nháp chờ duyệt' : 'Nháp · bản gốc đã đổi', tone: 'warn' }
  if (p && p.status === 'unpublished') return { key: 'off', label: 'Đã gỡ', tone: '' }
  return { key: 'todo', label: 'Chưa dịch', tone: '' }
}

const publicEnPath = s => s.type === 'article' ? `/en/bai-viet/${s.source}` : null

export default function TranslationsAdminPanel({ session }) {
  const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}` }
  const get = async params => {
    const url = new URL(FN); Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))
    const res = await fetch(url, { headers }); const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`)
    return data
  }
  const post = async body => {
    const res = await fetch(FN, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
    return { ok: res.ok && data.success, data }
  }
  const [list, setList] = useState({ loading: true, error: '', sources: [] })
  const load = async () => {
    setList(s => ({ ...s, loading: true, error: '' }))
    try { const d = await get({ action: 'admin_list' }); setList({ loading: false, error: '', sources: d.sources }) } catch (e) { setList(s => ({ ...s, loading: false, error: e.message })) }
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [show, setShow] = useState('draft')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(null) // { type, source }
  const rows = useMemo(() => list.sources.map(s => ({ ...s, st: stateOf(s) })), [list.sources])
  const counts = useMemo(() => {
    const c = { all: rows.length }
    for (const r of rows) {
      if (r.st.key === 'todo' && r.status === 'published') c.todo = (c.todo || 0) + 1
      if (r.draft) c.draft = (c.draft || 0) + 1
      if (r.st.key === 'live') c.live = (c.live || 0) + 1
      if (r.st.key === 'stale' || (r.draft && !r.draft.fresh)) c.stale = (c.stale || 0) + 1
    }
    return c
  }, [rows])
  const fold = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase()
  const shown = rows.filter(r => (show === 'all' || (show === 'todo' && r.st.key === 'todo' && r.status === 'published') || (show === 'draft' && r.draft)
    || (show === 'live' && r.st.key === 'live') || (show === 'stale' && (r.st.key === 'stale' || (r.draft && !r.draft.fresh))))
    && (!q || fold(`${r.title} ${r.ticker || ''} ${r.source} ${r.published?.title || ''} ${r.draft?.title || ''}`).includes(fold(q))))

  if (open) return <TranslationEditor key={`${open.type}:${open.source}`} target={open} get={get} post={post} onClose={() => { setOpen(null); load() }} />
  return <section className="panel tr-admin">
    <div className="notice">
      <b>Cách dịch một bài:</b> nhắn trong project Research Library, ví dụ “<i>dịch bài Tốc độ lưu thông tiền tệ</i>” hoặc “<i>dịch bài đọc HPG</i>”.
      Claude dịch theo hướng dẫn trong repo (<span className="mono">docs/ban-tieng-anh.md</span>) và lưu thành <b>bản nháp</b> ở đây. Bản nháp không bao giờ tự xuất bản:
      bạn đọc song song, sửa nếu cần, rồi bấm Xuất bản. Bản tiếng Việt là bản gốc; nếu bản gốc đổi, bản tiếng Anh tự ẩn cho tới khi được cập nhật và duyệt lại.
    </div>
    <div className="section-head"><div className="seg" role="group" aria-label="Lọc">{Object.entries(SHOW).map(([k, l]) =>
      <button key={k} type="button" className={show === k ? 'on' : ''} onClick={() => setShow(k)}>{l}{counts[k] ? ` · ${counts[k]}` : ''}</button>)}</div>
      <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Tìm tên bài hoặc mã" aria-label="Tìm" className="tr-search" /></div>
    {list.loading ? <p className="muted">Đang tải…</p> : list.error ? <div className="error">Không tải được danh sách ({list.error}).</div> : !shown.length ? <p className="muted">Không có bài nào ở mục này.</p> :
      <div className="adm-table-wrap"><table className="adm-table">
        <thead><tr><th>Loại</th><th>Bài (tiếng Việt → tiếng Anh)</th><th>Bản tiếng Anh</th><th className="acts"><span className="dup-title">Thao tác</span></th></tr></thead>
        <tbody>{shown.map(r => <tr key={`${r.type}:${r.id}`}>
          <td className="nowrap">{r.type === 'article' ? 'Bài viết' : <>Bài đọc · <b>{r.ticker}</b><small>v{r.version} · {r.target_type === 'record' ? 'bản Full Research' : 'chuyên đề'}</small></>}</td>
          <td><b>{r.title}</b>{(r.draft || r.published) && <small lang="en">EN: {(r.draft || r.published).title}</small>}
            <small>Bản gốc {SRC_STATUS[r.status] || r.status}{r.visibility === 'members' ? ' · chỉ thành viên' : ''}</small></td>
          <td className="nowrap"><span className={`pill ${r.st.tone}`}>{r.st.label}</span>
            {r.draft && r.published && r.st.key !== 'draft' && <span className={`pill ${r.draft.fresh ? 'warn' : 'bad'}`}>có bản nháp mới</span>}
            <small>{r.published?.published_at ? `xuất bản ${when(r.published.published_at)}` : r.draft ? `lưu ${when(r.draft.updated_at)} · ${r.draft.translator || ''}` : ''}</small></td>
          <td className="acts"><button className={`button ${r.draft ? 'primary' : 'secondary'}`} onClick={() => setOpen({ type: r.type, source: r.source })}>{r.draft ? 'Duyệt…' : r.published ? 'Mở' : 'Dịch tay…'}</button></td>
        </tr>)}</tbody>
      </table></div>}
  </section>
}

function TranslationEditor({ target, get, post, onClose }) {
  const [d, setD] = useState({ loading: true, error: '' })
  const load = async () => {
    try { const x = await get({ action: 'admin_get', type: target.type, source: target.source }); setD({ loading: false, error: '', ...x }); return x } catch (e) { setD({ loading: false, error: e.message }) }
  }
  const [form, setForm] = useState(null) // { title, excerpt, body_md, from }
  useEffect(() => { load().then(x => { if (x) { const t = x.draft || x.published; setForm(t ? { title: t.title, excerpt: t.excerpt || '', body_md: t.body_md, from: t.status } : { title: '', excerpt: '', body_md: '', from: 'new' }) } }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [mode, setMode] = useState('split')
  const [busy, setBusy] = useState('')
  const [checks, setChecks] = useState({})
  const [confirming, setConfirming] = useState(false)
  const src = d.source
  const isNarr = target.type === 'narrative'
  const base = d.draft || d.published
  const dirty = form && base ? (form.title !== base.title || (form.excerpt || '') !== (base.excerpt || '') || form.body_md !== base.body_md) : Boolean(form?.body_md)
  const qa = useMemo(() => src && form?.body_md ? checkTranslation(src.body_md, form.body_md) : null, [src, form?.body_md])
  const diff = useMemo(() => d.source_at_translation ? paraDiff(d.source_at_translation.body_md, src?.body_md) : null, [d.source_at_translation, src])
  const enTitle = form ? (isNarr ? (parseNarrative(form.body_md).title || form.title) : form.title) : ''

  if (d.loading || !form) return <section className="panel"><p className="muted">Đang tải…</p></section>
  if (d.error) return <section className="panel"><div className="error">Không mở được ({d.error}).</div><button className="button subtle" onClick={onClose}>← Về danh sách</button></section>

  const save = async () => {
    setBusy('save')
    const r = await post({ action: 'save', type: target.type, source: target.source, title: enTitle, excerpt: isNarr ? null : form.excerpt, body_md: form.body_md })
    setBusy('')
    if (!r.ok) { toastError(`Chưa lưu được: ${r.data.error}`); return }
    toast(r.data.fresh ? 'Đã lưu bản nháp.' : 'Đã lưu bản nháp. Bản gốc đã đổi kể từ lúc dịch: cập nhật nội dung rồi bấm "Đã theo bản gốc mới".')
    const x = await load(); const t = x?.draft; if (t) setForm({ title: t.title, excerpt: t.excerpt || '', body_md: t.body_md, from: 'draft' })
  }
  const rebase = async () => {
    if (dirty) { toastError('Lưu nháp trước đã.'); return }
    if (!window.confirm('Xác nhận bản nháp tiếng Anh đã được cập nhật theo bản gốc tiếng Việt HIỆN TẠI (đã đối chiếu các đoạn thay đổi)?')) return
    setBusy('rebase')
    const r = await post({ action: 'rebase', type: target.type, source: target.source })
    setBusy('')
    if (!r.ok) { toastError(`Chưa được: ${r.data.error}`); return }
    toast('Bản nháp đã gắn với bản gốc hiện tại.'); load()
  }
  const publish = async () => {
    const t = d.draft || (d.published?.status === 'unpublished' ? d.published : null)
    if (!t) return
    setBusy('publish')
    const r = await post({ action: 'publish', translation_id: t.translation_id, expected_sha256: t.body_sha256 })
    setBusy('')
    if (!r.ok) { toastError(r.data.error === 'source_changed_since_translation' ? 'Bản gốc đã đổi kể từ lúc dịch: cập nhật bản dịch trước.' : r.data.error === 'source_not_published' ? 'Bản gốc chưa xuất bản (hoặc đã có bản mới hơn).' : `Chưa xuất bản được: ${r.data.error}`); return }
    toast('Đã xuất bản bản tiếng Anh.'); setConfirming(false); setChecks({})
    const x = await load(); const p = x?.published; if (p) setForm({ title: p.title, excerpt: p.excerpt || '', body_md: p.body_md, from: 'published' })
  }
  const unpublish = async () => {
    const reason = window.prompt('Lý do gỡ bản tiếng Anh (người đọc sẽ thấy thông báo "chưa có bản tiếng Anh"):')
    if (!reason || reason.trim().length < 3) return
    const r = await post({ action: 'unpublish', translation_id: d.published.translation_id, reason })
    if (!r.ok) { toastError(`Chưa gỡ được: ${r.data.error}`); return }
    toast('Đã gỡ bản tiếng Anh.'); load()
  }
  const removeDraft = async () => {
    if (!window.confirm('Xóa bản nháp tiếng Anh này?')) return
    const r = await post({ action: 'delete_draft', translation_id: d.draft.translation_id })
    if (!r.ok) { toastError(`Chưa xóa được: ${r.data.error}`); return }
    toast('Đã xóa bản nháp.')
    const x = await load(); const t = x?.published; setForm(t ? { title: t.title, excerpt: t.excerpt || '', body_md: t.body_md, from: t.status } : { title: '', excerpt: '', body_md: '', from: 'new' })
  }
  const pubPath = src && (target.type === 'article' ? `/en/bai-viet/${src.slug}` : src.target_type === 'record' ? `/en/co-phieu/${src.ticker}` : `/en/co-phieu/${src.ticker}/chuyen-de/${src.note_version_id}`)
  const viPath = src && (target.type === 'article' ? `/bai-viet/${src.slug}` : src.target_type === 'record' ? `/co-phieu/${src.ticker}` : `/co-phieu/${src.ticker}/chuyen-de/${src.note_version_id}`)
  const canPublish = d.draft && d.draft.fresh && !dirty && src.status === 'published'
  const allChecked = PUBLISH_CHECKS.every(([k]) => checks[k])
  const editingPublished = form.from === 'published' || form.from === 'unpublished'
  const viBody = src.body_md

  return <section className="panel tr-editor">
    <div className="section-head"><button className="button subtle" onClick={onClose}>← Danh sách</button>
      <h3 className="tr-h">{src.title}</h3></div>
    <div className="tr-status">
      <span>Bản gốc: <b>{target.type === 'article' ? 'Bài viết' : `Bài đọc ${src.ticker} v${src.version}`}</b> · {SRC_STATUS[src.status] || src.status} · <Hash value={src.body_sha256} /></span>
      {d.published && <span>Đang xuất bản: <span className={`pill ${d.published.status === 'published' && d.published.fresh ? 'ok' : 'bad'}`}>{d.published.status === 'unpublished' ? 'đã gỡ' : d.published.fresh ? 'đang hiện' : 'lỗi thời · đang ẩn'}</span> v{d.published.version} · {when(d.published.published_at)}
        {d.published.status === 'published' && d.published.fresh && <> · <a href={pubPath} target="_blank" rel="noreferrer">Xem trang ↗</a></>}</span>}
      {d.draft && <span>Bản nháp: <span className={`pill ${d.draft.fresh ? 'warn' : 'bad'}`}>{d.draft.fresh ? 'khớp bản gốc' : 'bản gốc đã đổi'}</span> v{d.draft.version} · {d.draft.translator || '—'} · {when(d.draft.updated_at)}</span>}
      <a href={viPath} target="_blank" rel="noreferrer">Bản tiếng Việt ↗</a>
    </div>
    {d.draft?.note && <div className="notice"><b>Ghi chú của người dịch:</b> {d.draft.note}</div>}
    {base && !base.fresh && <div className="notice">
      <b>Bản gốc tiếng Việt đã đổi sau khi dịch.</b> Bản tiếng Anh {d.published?.fresh === false ? 'đang ẩn khỏi trang công khai' : 'chưa xuất bản được'} cho tới khi cập nhật theo bản gốc mới.
      Cách nhanh nhất: nhắn “dịch lại bài này” trong project. Hoặc sửa tay các đoạn dưới đây, Lưu nháp, rồi bấm <b>Đã theo bản gốc mới</b>.
      {diff && <details className="tr-diff"><summary>{diff.added.length} đoạn mới / sửa · {diff.removed.length} đoạn cũ bỏ đi</summary>
        {diff.added.map((p, i) => <p key={`a${i}`} className="add">+ {p}</p>)}{diff.removed.map((p, i) => <p key={`r${i}`} className="del">− {p}</p>)}</details>}
      {!diff && target.type === 'narrative' && <p className="muted">Bài đọc là bất biến; bản gốc "đổi" nghĩa là đã có phiên bản bài đọc mới. Hãy dịch phiên bản mới.</p>}
    </div>}
    {editingPublished && <p className="muted">Đang xem bản đã xuất bản. Sửa rồi Lưu nháp sẽ tạo bản nháp mới; bản đang hiện giữ nguyên tới khi bạn xuất bản bản nháp.</p>}
    {form.from === 'new' && <p className="muted">Chưa có bản dịch. Bạn có thể dịch tay ở đây, nhưng thường chỉ cần nhắn “dịch bài này” trong project.</p>}

    <div className="seg" role="group" aria-label="Chế độ">{[['split', 'Song song'], ['preview', 'Xem trước'], ['write', 'Chỉ bản tiếng Anh']].map(([k, l]) =>
      <button key={k} type="button" className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{l}</button>)}</div>
    {!isNarr && <div className="tr-fields">
      <label>Tiêu đề tiếng Anh<input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} /></label>
      <label>Mô tả ngắn (tiếng Anh)<textarea rows={2} value={form.excerpt} onChange={e => setForm({ ...form, excerpt: e.target.value })} /></label>
      <small className="muted">Gốc: {src.title}{src.excerpt ? ` — ${src.excerpt}` : ''}</small>
    </div>}
    <div className={`tr-grid ${mode}`}>
      {mode !== 'write' && <div className="tr-col" lang="vi"><div className="tr-col-head">Tiếng Việt (bản gốc, chỉ đọc)</div>
        {mode === 'split' ? <textarea readOnly value={viBody} className="tr-text mono" /> : <div className="tr-render"><NarrativeBody text={isNarr ? parseNarrative(viBody).body : viBody} /></div>}</div>}
      <div className="tr-col" lang="en"><div className="tr-col-head">English {dirty && <span className="pill warn">chưa lưu</span>}</div>
        {mode === 'preview' ? <div className="tr-render">{!isNarr && <h1>{form.title}</h1>}<NarrativeBody text={isNarr ? parseNarrative(form.body_md).body : form.body_md} /></div>
          : <textarea value={form.body_md} onChange={e => setForm({ ...form, body_md: e.target.value })} className="tr-text mono" spellCheck lang="en" placeholder="Markdown tiếng Anh…" />}</div>
    </div>

    <div className="tr-actions">
      <button className="button primary" disabled={!dirty || busy || !form.body_md.trim() || !enTitle.trim()} onClick={save}>{busy === 'save' ? 'Đang lưu…' : 'Lưu nháp'}</button>
      {d.draft && !d.draft.fresh && <button className="button secondary" disabled={busy} onClick={rebase}>Đã theo bản gốc mới</button>}
      {d.draft && <button className="button secondary" disabled={!canPublish || busy} onClick={() => setConfirming(true)}
        title={canPublish ? '' : dirty ? 'Lưu nháp trước' : !d.draft.fresh ? 'Bản gốc đã đổi' : 'Bản gốc chưa xuất bản'}>Xuất bản…</button>}
      {!d.draft && d.published?.status === 'unpublished' && d.published.fresh && <button className="button secondary" disabled={busy} onClick={() => setConfirming(true)}>Đăng lại…</button>}
      {d.published?.status === 'published' && <button className="button subtle" onClick={unpublish}>Gỡ bản tiếng Anh…</button>}
      {d.draft && <button className="button subtle" onClick={removeDraft}>Xóa bản nháp</button>}
    </div>

    {confirming && <div className="narr-publish">
      <h3>Xuất bản bản tiếng Anh</h3>
      <p className="muted">Bản tiếng Anh hiện ở <span className="mono">{pubPath}</span> với cùng phạm vi người đọc như bản gốc{src.visibility === 'members' ? ' (chỉ thành viên)' : ''}. Bản tiếng Việt không thay đổi.</p>
      <ul className="narr-checklist">{PUBLISH_CHECKS.map(([k, q, dsc]) => <li key={k}><label>
        <input type="checkbox" checked={!!checks[k]} onChange={e => setChecks(c => ({ ...c, [k]: e.target.checked }))} /> <b>{q}</b> <span className="muted">{dsc}</span></label></li>)}</ul>
      {qa && qa.missing.length > 0 && <p className="tr-warn">Còn {qa.missing.length} số của bản gốc chưa thấy trong bản tiếng Anh (xem phần Kiểm tra bên dưới).</p>}
      <div className="tr-actions"><button className="button primary" disabled={!allChecked || busy} onClick={publish}>{busy === 'publish' ? 'Đang xuất bản…' : 'Xuất bản'}</button>
        <button className="button subtle" onClick={() => setConfirming(false)}>Hủy</button></div>
    </div>}

    {qa && <details className="tr-qa" open={qa.missing.length > 0 || qa.rows.some(r => !r.ok)}>
      <summary>Kiểm tra tự động · {qa.rows.filter(r => !r.ok).length + (qa.missing.length ? 1 : 0) ? <span className="pill warn">cần xem</span> : <span className="pill ok">khớp</span>}</summary>
      <table className="adm-table"><thead><tr><th>Cấu trúc</th><th className="num">Tiếng Việt</th><th className="num">English</th><th /></tr></thead>
        <tbody>{qa.rows.map(r => <tr key={r.label}><td>{r.label}</td><td className="num">{r.vi}</td><td className="num">{r.en}</td><td>{r.ok ? '✓' : <span className="pill warn">lệch</span>}</td></tr>)}</tbody></table>
      <p className="muted">Số liệu: so theo giá trị (bỏ qua dấu phân cách, ngày tháng, mã băm). {qa.missing.length ? `Thiếu trong bản tiếng Anh: ${qa.missing.slice(0, 40).map(x => `${x.value}${x.vi > 1 ? ` ×${x.vi - x.en}` : ''}`).join(', ')}.` : 'Mọi số của bản gốc đều có trong bản tiếng Anh.'}
        {qa.extra.length > 0 && ` Có thêm trong bản tiếng Anh: ${qa.extra.slice(0, 20).map(x => x.value).join(', ')}.`}</p>
    </details>}
    {d.glossary?.length > 0 && <details className="tr-qa">
      <summary>Thuật ngữ trong bài · {d.glossary.length}{d.glossary.some(g => g.in_translation === false) ? <> · <span className="pill warn">{d.glossary.filter(g => g.in_translation === false).length} chưa thấy</span></> : null}</summary>
      <table className="adm-table"><thead><tr><th>Thuật ngữ</th><th>Tiếng Việt</th><th>Tiếng Anh nên dùng</th><th /></tr></thead>
        <tbody>{d.glossary.map(g => <tr key={g.slug}><td><b>{g.term}</b></td><td>{g.vi_name}</td><td>{g.en || '—'}</td>
          <td>{g.in_translation === null ? '' : g.in_translation ? '✓' : <span className="pill warn">chưa thấy</span>}</td></tr>)}</tbody></table>
      <p className="muted">Theo bảng Thuật ngữ đã xuất bản. "Chưa thấy" chỉ là gợi ý (bài có thể dùng cách diễn đạt khác).</p>
    </details>}
    {d.versions?.length > 0 && <details className="tr-qa"><summary>Các phiên bản bản dịch · {d.versions.length}</summary>
      <ul className="tr-versions">{d.versions.map(v => <li key={v.translation_id}>v{v.version} · {v.status} · {v.translator || '—'} · {when(v.updated_at)} · <Hash value={v.body_sha256} /> · gốc <Hash value={v.source_sha256} />{v.fresh ? '' : ' (bản gốc cũ)'}</li>)}</ul></details>}
  </section>
}
