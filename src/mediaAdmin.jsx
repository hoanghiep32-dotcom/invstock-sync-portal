// Admin · Thư viện ảnh (A6): mọi ảnh đã tải lên cho Bài viết, tìm theo tên / mô tả / bài, xem ảnh nào chưa dùng,
// lưu mô tả (alt), chú thích, nguồn mặc định để lần sau chèn là có sẵn, tạo bản nhỏ cho ảnh cũ (A7).
// Cùng một khung dùng làm "Chọn từ thư viện" trong trình soạn (picker).
import React, { useEffect, useMemo, useState } from 'react'
import { SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'
import { uploadWithVariants, backfillVariants, needsVariants, fmtBytes } from './mediaLib.js'
import { Modal } from './articleEditorTools.jsx'

const FN = `${SUPABASE_URL}/functions/v1/lib-articles`
const fold = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase()
const fileName = p => p.split('/').pop()
const folderOf = p => p.includes('/') ? p.slice(0, p.indexOf('/')) : ''
// Mô tả dùng khi chèn: mô tả lưu trong thư viện, nếu trống thì lấy từ chỗ ảnh đang dùng trong bài.
export const defaultsOf = m => {
  const u = (m.used_in || []).find(x => x.alt || x.caption || x.credit) || {}
  return { alt: m.alt ?? u.alt ?? '', caption: m.caption ?? u.caption ?? '', credit: m.credit ?? u.credit ?? '' }
}

export function useMedia(headers) {
  const [st, setSt] = useState({ loading: true, error: '', media: [] })
  const load = async () => {
    setSt(s => ({ ...s, loading: true, error: '' }))
    try {
      const res = await fetch(`${FN}?action=media_list`, { headers })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`)
      setSt({ loading: false, error: '', media: data.media || [] })
    } catch (e) { setSt(s => ({ ...s, loading: false, error: e.message })) }
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return { ...st, reload: load, setMedia: f => setSt(s => ({ ...s, media: f(s.media) })) }
}

export default function MediaAdminPanel({ session }) {
  const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}` }
  const call = async body => {
    const res = await fetch(FN, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
    return { ok: res.ok && data.success, status: res.status, data }
  }
  return <section className="panel ml-panel">
    <p className="muted">Mọi ảnh đã tải lên cho Bài viết. Bấm một ảnh để lưu mô tả, chú thích và nguồn mặc định (lần sau chèn vào bài là có sẵn), xem bài nào đang dùng, hoặc xóa ảnh không dùng.
      Trong trình soạn, nút <b>Thư viện</b> trên thanh công cụ mở đúng danh sách này để chèn lại ảnh mà không phải tải lên lần nữa.</p>
    <MediaLibrary headers={headers} call={call} />
  </section>
}

export function MediaLibrary({ headers, call, picker = false, onPick, onClose }) {
  const lib = useMedia(headers)
  const [q, setQ] = useState('')
  const [show, setShow] = useState('all')
  const [folder, setFolder] = useState('')
  const [open, setOpen] = useState(null) // path đang xem
  const [sel, setSel] = useState([])     // picker: path theo thứ tự chọn
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState(null)
  const say = (tone, text) => setMsg({ tone, text })

  const folders = useMemo(() => [...new Set(lib.media.map(m => folderOf(m.path)))].sort(), [lib.media])
  const counts = useMemo(() => ({
    unused: lib.media.filter(m => !m.used_in?.length).length,
    novar: lib.media.filter(needsVariants).length,
    nodesc: lib.media.filter(m => !defaultsOf(m).alt && !defaultsOf(m).caption).length
  }), [lib.media])
  const shown = useMemo(() => {
    const n = fold(q.trim())
    return lib.media.filter(m => (!folder || folderOf(m.path) === folder)
      && (show === 'all' || (show === 'unused' && !m.used_in?.length) || (show === 'novar' && needsVariants(m)) || (show === 'nodesc' && !defaultsOf(m).alt && !defaultsOf(m).caption))
      && (!n || fold([m.path, m.alt, m.caption, m.credit, ...(m.used_in || []).flatMap(u => [u.title, u.alt, u.caption])].join(' ')).includes(n)))
  }, [lib.media, q, show, folder])
  const cur = lib.media.find(m => m.path === open)

  const upload = async files => {
    const imgs = [...(files || [])].filter(f => /^image\//.test(f.type))
    if (!imgs.length) return
    const done = []
    for (let k = 0; k < imgs.length; k++) {
      setBusy(`Đang tải ảnh ${k + 1}/${imgs.length}…`)
      const r = await uploadWithVariants(call, 'thu-vien', imgs[k])
      if (r.error) { say('error', `Chưa tải được ${imgs[k].name}: ${r.error}`); break }
      done.push(r.path)
    }
    setBusy('')
    if (done.length) { say('ok', `Đã tải ${done.length} ảnh vào thư viện (kèm bản nhỏ).`); await lib.reload(); if (picker) setSel(s => [...s, ...done]) }
  }
  const makeAll = async () => {
    const todo = lib.media.filter(needsVariants)
    let ok = 0, fail = 0
    for (let k = 0; k < todo.length; k++) {
      setBusy(`Đang tạo bản nhỏ ${k + 1}/${todo.length}…`)
      try { await backfillVariants(call, todo[k]); ok++ } catch { fail++ }
    }
    setBusy('')
    say(fail ? 'error' : 'ok', `Đã tạo bản nhỏ cho ${ok} ảnh${fail ? `; ${fail} ảnh lỗi (thử lại sau)` : ''}. Trang đọc tự dùng bản vừa màn hình.`)
    lib.reload()
  }

  const grid = <>
    <div className="ml-bar">
      <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Tìm ảnh…" title="Tìm theo tên file, mô tả, chú thích, tên bài" aria-label="Tìm ảnh" />
      <select value={folder} onChange={e => setFolder(e.target.value)} aria-label="Thư mục">
        <option value="">Mọi thư mục ({lib.media.length})</option>
        {folders.map(f => <option key={f} value={f}>{f === 'thu-vien' ? 'Tải thẳng vào thư viện' : f}</option>)}
      </select>
      <span className="art-tabs" role="group" aria-label="Lọc">
        {[['all', 'Tất cả', lib.media.length], ['unused', 'Chưa dùng', counts.unused], ['nodesc', 'Chưa có mô tả', counts.nodesc], ['novar', 'Chưa có bản nhỏ', counts.novar]]
          .map(([k, l, n]) => <button key={k} type="button" className={show === k ? 'on' : ''} onClick={() => setShow(k)}>{l} <small>{n}</small></button>)}
      </span>
      <label className="button secondary ed-file ml-upload">Tải ảnh lên<input type="file" accept="image/*" multiple onChange={e => { upload(e.target.files); e.target.value = '' }} /></label>
      {!picker && counts.novar > 0 && <button type="button" className="button subtle" disabled={!!busy} onClick={makeAll} title="Tạo bản WebP 800 và 1.600 px ngay trong trình duyệt">Tạo bản nhỏ cho {counts.novar} ảnh</button>}
    </div>
    {busy && <div className="notice">{busy}</div>}
    {msg && <div className={msg.tone === 'error' ? 'error' : 'notice'}>{msg.text}</div>}
    {lib.error && <div className="error">Không tải được thư viện ảnh ({lib.error}).</div>}
    {lib.loading && !lib.media.length && <p className="muted">Đang tải…</p>}
    <ul className="ml-grid">{shown.slice(0, 400).map(m => {
      const k = sel.indexOf(m.path), d = defaultsOf(m)
      return <li key={m.path} className={`${open === m.path ? 'open' : ''}${k >= 0 ? ' picked' : ''}`}>
        <button type="button" onClick={() => picker ? setSel(s => s.includes(m.path) ? s.filter(x => x !== m.path) : [...s, m.path]) : setOpen(m.path)}
          title={d.caption || d.alt || fileName(m.path)} aria-pressed={picker ? k >= 0 : undefined}>
          <img src={m.variant_urls?.['800'] || m.url} alt="" loading="lazy" decoding="async" />
          {k >= 0 && <span className="ml-num">{k + 1}</span>}
        </button>
        <div className="ml-cap">
          <span className={d.caption || d.alt ? '' : 'missing'}>{d.caption || d.alt || 'Chưa có mô tả'}</span>
          <small>{m.used_in?.length ? `${m.used_in.length} bài` : <b className="ml-unused">chưa dùng</b>}{m.width ? ` · ${m.width}×${m.height}` : ''}{m.bytes ? ` · ${fmtBytes(m.bytes)}` : ''}{needsVariants(m) ? ' · chưa có bản nhỏ' : ''}
            {picker && <> · <button type="button" className="edt-link" onClick={() => setOpen(m.path)}>chi tiết</button></>}</small>
        </div>
      </li>
    })}</ul>
    {shown.length > 400 && <p className="muted">Đang hiện 400 / {shown.length} ảnh. Gõ thêm chữ để thu hẹp.</p>}
    {!lib.loading && !shown.length && <p className="muted">Không có ảnh nào khớp.</p>}
  </>

  const detail = cur && <MediaDetail key={cur.path} m={cur} call={call} say={say} onClose={() => setOpen(null)}
    onSaved={x => lib.setMedia(list => list.map(m => m.path === x.path ? { ...m, ...x } : m))}
    onDeleted={() => { setOpen(null); lib.reload() }} onVariants={() => lib.reload()} />

  if (!picker) return <div className={`ml${cur ? ' with-detail' : ''}`}><div className="ml-main">{grid}</div>{detail}</div>

  const pick = kind => {
    const items = sel.map(p => lib.media.find(m => m.path === p)).filter(Boolean).map(m => ({ url: m.url, ...defaultsOf(m) }))
    onPick(items, kind)
  }
  return <Modal title="Chọn ảnh từ thư viện" onClose={onClose} wide>
    <div className={`ml ml-picker${cur ? ' with-detail' : ''}`}><div className="ml-main">{grid}</div>{detail}</div>
    <div className="edt-actions">
      <span className="muted">{sel.length ? `Đã chọn ${sel.length} ảnh (theo thứ tự bấm).` : 'Bấm ảnh để chọn; chọn nhiều ảnh để chèn thành khối.'}</span>
      {sel.length > 0 && <button type="button" className="edt-link" onClick={() => setSel([])}>Bỏ chọn</button>}
      <button type="button" className="button secondary" onClick={onClose}>Hủy</button>
      {sel.length === 1 && <button type="button" className="button primary" onClick={() => pick('')}>Chèn ảnh</button>}
      {sel.length > 1 && <>
        {sel.length <= 3 && <button type="button" className="button secondary" onClick={() => pick('canh-nhau')}>Chèn cạnh nhau</button>}
        {sel.length === 2 && <button type="button" className="button secondary" onClick={() => pick('so-sanh')}>Chèn so sánh</button>}
        <button type="button" className="button secondary" onClick={() => pick('slider')}>Chèn slider</button>
        <button type="button" className="button primary" onClick={() => pick('gallery')}>Chèn gallery ({sel.length})</button>
      </>}
    </div>
  </Modal>
}

function MediaDetail({ m, call, say, onClose, onSaved, onDeleted, onVariants }) {
  const d = defaultsOf(m)
  const [f, setF] = useState({ alt: m.alt ?? '', caption: m.caption ?? '', credit: m.credit ?? '' })
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    const r = await call({ action: 'media_save', path: m.path, ...f })
    setBusy(false)
    if (!r.ok) { say('error', `Chưa lưu: ${r.data.error}`); return }
    onSaved({ path: m.path, alt: r.data.media.alt, caption: r.data.media.caption, credit: r.data.media.credit }); say('ok', 'Đã lưu mô tả mặc định của ảnh.')
  }
  const md = `![${f.alt || d.alt}](${m.url})${(f.credit || d.credit) ? `{nguon="${f.credit || d.credit}"}` : ''}${(f.caption || d.caption) ? `\n*${f.caption || d.caption}*` : ''}`
  return <aside className="ml-detail" aria-label="Chi tiết ảnh">
    <div className="edt-panel-head"><b>{fileName(m.path)}</b><button type="button" className="edt-x" onClick={onClose} aria-label="Đóng">×</button></div>
    <a href={m.url} target="_blank" rel="noreferrer" className="ml-big"><img src={m.variant_urls?.['800'] || m.url} alt="" /></a>
    <p className="muted ml-facts">{m.width ? `${m.width}×${m.height} px · ` : ''}{fmtBytes(m.bytes)} · {m.content_type}<br />
      Bản nhỏ: {Object.keys(m.variant_urls || {}).length ? Object.keys(m.variant_urls).map(w => `${w} px`).join(', ') : needsVariants(m) ? 'chưa có' : 'không cần (ảnh nhỏ)'}
      {needsVariants(m) && <button type="button" className="edt-link" disabled={busy} onClick={async () => { setBusy(true); try { await backfillVariants(call, m); say('ok', 'Đã tạo bản nhỏ.'); onVariants() } catch (e) { say('error', `Chưa tạo được bản nhỏ: ${e.message}`) } setBusy(false) }}> Tạo ngay</button>}</p>
    <label className="ed-field"><span>Chú thích mặc định</span><textarea rows={2} value={f.caption} placeholder={d.caption || 'Hiện dưới ảnh'} onChange={e => setF({ ...f, caption: e.target.value })} /></label>
    <label className="ed-field"><span>Mô tả ảnh (alt)</span><input value={f.alt} placeholder={d.alt || 'Tả ngắn ảnh có gì'} onChange={e => setF({ ...f, alt: e.target.value })} /></label>
    <label className="ed-field"><span>Nguồn ảnh</span><input value={f.credit} placeholder={d.credit || 'Reuters, Unsplash, tác giả…'} onChange={e => setF({ ...f, credit: e.target.value })} /></label>
    {(!m.alt && !m.caption && (d.alt || d.caption)) && <small className="muted">Chữ mờ là mô tả đang ghi trong bài; để trống thì khi chèn vẫn dùng chữ đó.</small>}
    <div className="ml-detail-act">
      <button type="button" className="button primary" disabled={busy} onClick={save}>Lưu mô tả</button>
      <button type="button" className="button subtle" onClick={() => navigator.clipboard?.writeText(md).then(() => say('ok', 'Đã chép mã Markdown của ảnh.'))}>Chép mã ảnh</button>
    </div>
    <div className="ml-used"><b>Đang dùng trong</b>
      {m.used_in?.length ? <ul>{m.used_in.map(u => <li key={u.slug}><a href={`#viet-bai/${u.slug}`}>{u.title}</a>{u.cover ? <small> · ảnh đại diện</small> : null}{u.status !== 'published' ? <small> · {u.status === 'draft' ? 'nháp' : 'đã gỡ'}</small> : null}</li>)}</ul>
        : <p className="muted">Chưa bài nào dùng ảnh này.</p>}
    </div>
    {!m.used_in?.length && <button type="button" className="button subtle edt-danger" disabled={busy} onClick={async () => {
      if (!window.confirm('Xóa hẳn ảnh này (và bản nhỏ) khỏi máy chủ?')) return
      setBusy(true); const r = await call({ action: 'media_delete', path: m.path }); setBusy(false)
      if (!r.ok) { say('error', r.data.error === 'media_in_use' ? `Ảnh đang được dùng trong: ${(r.data.details || []).join(', ')}` : `Chưa xóa được: ${r.data.error}`); return }
      say('ok', 'Đã xóa ảnh.'); onDeleted()
    }}>Xóa ảnh khỏi máy chủ</button>}
  </aside>
}
