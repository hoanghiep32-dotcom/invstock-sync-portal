// Admin · Soạn bài viết: viết mới hoặc sửa bài trong /bai-viet, xem trước song song đúng như người đọc thấy.
// Lưu qua lib-articles (action save, upload_image, publish); mỗi lần lưu nội dung đổi đều có lịch sử (lib_article_revisions).
// Bản đang gõ được giữ tạm trong trình duyệt, nên lỡ đóng tab vẫn khôi phục được.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'
import { ArticleView } from './articles.jsx'
import { narrativeSections } from './narrative.jsx'
import { prepareImage, blobToBase64, slugify } from './articleImport.js'
import { ImageDialog, GroupDialog, ImagePanel, CheckPanel } from './articleEditorTools.jsx'
import { checkArticle, countIssues } from './articleChecks.js'
import { scanImages, newGroupText } from './mdImages.js'
import { CALLOUTS } from './narrative.jsx'
import './articles.css'

const FN = `${SUPABASE_URL}/functions/v1/lib-articles`
const DRAFT_KEY = slug => `invstock_article_draft_v1:${slug || 'moi'}`
const STATUS = { draft: ['Nháp', 'warn'], published: ['Đang xuất bản', 'ok'], unpublished: ['Đã gỡ xuống', 'bad'] }
const today = () => new Date().toISOString().slice(0, 10)
const EMPTY = { slug: '', title: '', excerpt: '', body_md: '', cover_image: '', cover_alt: '', categories: [], tags: [], tickers: [], author: '', visibility: 'public', written_at: today(), featured: false }
const listText = v => (v || []).join(', ')
const parseList = (t, upper = false) => [...new Set(String(t || '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean).map(x => upper ? x.toUpperCase() : x))]
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null') } catch { return null } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* bộ nhớ trình duyệt bị chặn: bỏ qua */ } },
  del(k) { try { localStorage.removeItem(k) } catch { /* như trên */ } }
}
const slugFromHash = () => { const m = /^#viet-bai\/([a-z0-9-]+)$/.exec(window.location.hash); return m ? m[1] : '' }

export default function ArticleEditor({ session }) {
  const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}` }
  const call = async body => {
    const res = await fetch(FN, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
    return { ok: res.ok && data.success, status: res.status, data }
  }
  const [lists, setLists] = useState({ articles: [], categories: [], error: '' })
  const loadLists = async () => {
    try {
      const res = await fetch(`${FN}?action=admin_list`, { headers })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`)
      setLists({ articles: data.articles || [], categories: data.categories || [], error: '' })
    } catch (e) { setLists(s => ({ ...s, error: e.message })) }
  }
  useEffect(() => { loadLists() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const [slugOpen, setSlugOpen] = useState(slugFromHash)
  useEffect(() => {
    const on = () => setSlugOpen(slugFromHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const open = slug => { window.location.hash = slug ? `viet-bai/${slug}` : 'viet-bai' }

  return <section className="panel art-editor-panel">
    <div className="ed-top">
      <label className="ed-open"><span>Mở bài để sửa</span>
        <select value={slugOpen} onChange={e => open(e.target.value)}>
          <option value="">— Bài mới —</option>
          {lists.articles.map(a => <option key={a.slug} value={a.slug}>{a.title}{a.status !== 'published' ? ` (${STATUS[a.status]?.[0] || a.status})` : ''}</option>)}
        </select></label>
      <button className="button secondary" type="button" onClick={() => open('')}>+ Bài mới</button>
      <a className="button subtle" href="#bai-viet">Danh sách và nhập thư mục</a>
    </div>
    {lists.error && <div className="error">Không tải được danh sách bài ({lists.error}).</div>}
    <Editor key={slugOpen || 'new'} slug={slugOpen} headers={headers} call={call} categories={lists.categories} existing={lists.articles.map(x => x.slug)} allSlugs={lists.articles.filter(x => x.status === 'published').map(x => x.slug)}
      onSaved={(a, created) => { loadLists(); if (created) open(a.slug) }} />
  </section>
}

function Editor({ slug, headers, call, categories, existing, allSlugs, onSaved }) {
  const [a, setA] = useState(slug ? null : { ...EMPTY })
  const [server, setServer] = useState(null) // bài như đang lưu trên máy chủ
  const [revisions, setRevisions] = useState([])
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState('')
  const [mode, setMode] = useState('split') // split | write | preview
  const [restore, setRestore] = useState(null)
  const [slugTouched, setSlugTouched] = useState(Boolean(slug))
  const bodyRef = useRef(null)
  const say = (tone, text) => setMsg({ tone, text })
  const [panel, setPanel] = useState(false) // danh sách "Ảnh trong bài"
  const [imgEdit, setImgEdit] = useState(null) // chỉ số ảnh đang sửa
  const [groupEdit, setGroupEdit] = useState(null)
  const [checkOpen, setCheckOpen] = useState(null) // null | 'view' | 'publish'
  const [sizeWarn, setSizeWarn] = useState([])

  // Mở bài có sẵn.
  useEffect(() => {
    if (!slug) {
      const d = store.get(DRAFT_KEY(''))
      if (d?.a?.title || d?.a?.body_md) setRestore(d)
      return
    }
    let on = true
    fetch(`${FN}?action=admin_get&slug=${slug}`, { headers }).then(r => r.json()).then(d => {
      if (!on) return
      if (!d.success) { say('error', `Không mở được bài: ${d.error}`); return }
      const x = d.article
      const loaded = { ...EMPTY, ...x, excerpt: x.excerpt || '', cover_image: x.cover_image || '', cover_alt: x.cover_alt || '', author: x.author || '',
        written_at: x.written_at ? x.written_at.slice(0, 10) : '', categories: x.categories || [], tags: x.tags || [], tickers: x.tickers || [] }
      setA(loaded); setServer(loaded); setRevisions(d.revisions || [])
      const local = store.get(DRAFT_KEY(slug))
      if (local?.a && local.at > Date.parse(x.updated_at || 0) && local.a.body_md !== loaded.body_md) setRestore(local)
    }).catch(e => on && say('error', `Không mở được bài: ${e.message}`))
    return () => { on = false }
  }, [slug]) // eslint-disable-line react-hooks/exhaustive-deps

  // Giữ bản đang gõ trong trình duyệt (2 giây sau lần gõ cuối).
  useEffect(() => {
    if (!a) return
    const t = setTimeout(() => store.set(DRAFT_KEY(slug), { at: Date.now(), a }), 2000)
    return () => clearTimeout(t)
  }, [a, slug])

  const dirty = useMemo(() => a && JSON.stringify(a) !== JSON.stringify(server || EMPTY), [a, server])
  useEffect(() => {
    const warn = e => { if (dirty) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const set = patch => setA(prev => {
    const next = { ...prev, ...patch }
    if ('title' in patch && !slug && !slugTouched) next.slug = slugify(patch.title)
    return next
  })

  // Lưu: giữ nguyên ảnh và nguồn đã có của bài (máy chủ ghi đè các trường gửi lên).
  const save = async ({ publish = false, checked = false } = {}) => {
    if (publish && !checked && a.status !== 'published' && countIssues(checkArticle(a, { slugs: allSlugs })) > 0) { setCheckOpen('publish'); return }
    if (!a.title.trim()) { say('error', 'Cần tiêu đề.'); return }
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(a.slug)) { say('error', 'Đường dẫn chỉ gồm chữ thường không dấu, số và dấu gạch ngang.'); return }
    if (!a.body_md.trim()) { say('error', 'Bài chưa có nội dung.'); return }
    if (!slug && existing.includes(a.slug)) { say('error', `Đã có bài với đường dẫn /bai-viet/${a.slug}. Đổi đường dẫn khác.`); return }
    setBusy(publish ? 'publish' : 'save'); setMsg(null)
    const article = { ...a, written_at: a.written_at || null, images: server?.images || [], source: server?.source || { editor: 'admin' }, kind: server?.kind || 'post' }
    const r = await call({ action: 'save', article })
    if (!r.ok) { setBusy(''); say('error', `Chưa lưu: ${r.data.error === 'unknown_categories' ? `chuyên mục không tồn tại (${(r.data.details || []).join(', ')})` : r.data.error}`); return }
    let saved = r.data.article
    if (publish && saved.status !== 'published') {
      const p = await call({ action: 'publish', slug: saved.slug })
      if (!p.ok) { setBusy(''); say('error', `Đã lưu nhưng chưa xuất bản: ${p.data.error}`); return }
      saved = p.data.article
    }
    const next = { ...a, status: saved.status, published_at: saved.published_at, first_published_at: saved.first_published_at, updated_at: saved.updated_at }
    setA(next); setServer(next); store.del(DRAFT_KEY(slug)); store.del(DRAFT_KEY(''))
    setBusy('')
    say('ok', saved.status === 'published'
      ? (publish && server?.status !== 'published' ? `Đã xuất bản tại /bai-viet/${saved.slug}.` : `Đã lưu. Bài đang xuất bản nên người đọc thấy ngay bản mới${r.data.changed ? ' (có ghi lịch sử)' : ''}.`)
      : `Đã lưu nháp${r.data.changed ? ' (có ghi lịch sử)' : ''}. Người đọc chưa thấy bài.`)
    onSaved(saved, r.data.created)
  }
  useEffect(() => {
    const onKey = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (a && !busy) save() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Ảnh: tải lên thư mục của bài trên Storage rồi chèn vào vị trí con trỏ.
  const uploadImage = async file => {
    if (!a.slug) { say('error', 'Đặt tiêu đề (hoặc đường dẫn) trước khi chèn ảnh.'); return null }
    const prep = await prepareImage(file)
    const name = `${Date.now().toString(36)}-${prep.name}`
    const r = await call({ action: 'upload_image', slug: a.slug, name, content_type: prep.type, content_base64: await blobToBase64(prep.blob) })
    if (!r.ok) { say('error', `Chưa tải được ảnh: ${r.data.error}`); return null }
    return r.data.url
  }
  const insert = (before, after = '', placeholder = '') => {
    const el = bodyRef.current
    const v = a.body_md, s = el ? el.selectionStart : v.length, e = el ? el.selectionEnd : v.length
    const sel = v.slice(s, e) || placeholder
    const out = v.slice(0, s) + before + sel + after + v.slice(e)
    set({ body_md: out })
    requestAnimationFrame(() => { if (el) { el.focus(); el.selectionStart = s + before.length; el.selectionEnd = s + before.length + sel.length } })
  }
  const linePrefix = prefix => {
    const el = bodyRef.current, v = a.body_md
    const s = el ? el.selectionStart : v.length
    const start = v.lastIndexOf('\n', s - 1) + 1
    set({ body_md: v.slice(0, start) + prefix + v.slice(start) })
  }
  const altOf = f => f.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').replace(/^\d+\s+/, '').trim()
  // Một ảnh: chèn ảnh + dòng chú thích. Nhiều ảnh cùng lúc: chèn thành gallery (hoặc slider nếu chọn nút Slider).
  const pickImage = async (files, asCover = false, kind = '') => {
    const imgs = [...(files || [])].filter(x => /^image\//.test(x.type))
    if (!imgs.length) return
    if (asCover) {
      setBusy('image'); const url = await uploadImage(imgs[0]); setBusy('')
      if (url) set({ cover_image: url })
      return
    }
    const done = []
    for (let k = 0; k < imgs.length; k++) {
      setBusy(imgs.length > 1 ? `image ${k + 1}/${imgs.length}` : 'image')
      const url = await uploadImage(imgs[k])
      if (url) done.push({ url, alt: altOf(imgs[k]) })
    }
    setBusy('')
    if (!done.length) return
    if (done.length === 1 && !kind) insert(`\n![${done[0].alt}](${done[0].url})\n*`, '*\n', 'Chú thích ảnh')
    else insert(newGroupText(kind || 'gallery', done), '', '')
    if (done.length > 1 || kind) say('ok', `Đã chèn ${done.length} ảnh thành ${kind === 'slider' ? 'slider' : 'gallery'}. Mở "Ảnh trong bài" để thêm chú thích và đổi cài đặt.`)
  }
  const setMd = body_md => set({ body_md })
  const block = (open, placeholder) => insert(`\n${open}\n`, '\n:::\n', placeholder)
  const footnote = () => {
    const nums = [...a.body_md.matchAll(/\[\^(\d+)\]/g)].map(m => +m[1])
    const n = (nums.length ? Math.max(...nums) : 0) + 1
    const el = bodyRef.current, v = a.body_md, pos = el ? el.selectionEnd : v.length
    set({ body_md: `${v.slice(0, pos)}[^${n}]${v.slice(pos).replace(/\s*$/, '')}\n\n[^${n}]: Nguồn: ` + '\n' })
    say('ok', `Đã thêm chú thích [^${n}]. Gõ nội dung nguồn ở dòng "[^${n}]: …" cuối bài.`)
  }
  // Bấm ảnh trong khung xem trước: tìm đúng ảnh trong Markdown theo địa chỉ ảnh và thứ tự xuất hiện.
  const onPreviewImage = (src, nth) => {
    const units = scanImages(a.body_md).units.filter(u => u.src === src)
    const firstLine = a.body_md.trimStart().split('\n')[0]
    const skip = a.cover_image && src === a.cover_image && firstLine.includes(a.cover_image) ? 1 : 0
    const u = units[nth + skip] || units[nth]
    if (u) setImgEdit(u.index)
  }
  const checks = useMemo(() => a ? checkArticle(a, { slugs: allSlugs }) : [], [a, allSlugs])
  useEffect(() => {
    if (!checkOpen || !a) return
    let on = true
    const srcs = [...new Set(scanImages(a.body_md).units.map(u => u.src))].filter(x => /^https:/.test(x)).slice(0, 40)
    Promise.all(srcs.map(u => fetch(u, { method: 'HEAD' }).then(r => [u, +r.headers.get('content-length') || 0]).catch(() => [u, 0]))).then(rs => {
      if (!on) return
      const big = rs.filter(([, n]) => n > 1_000_000)
      setSizeWarn(big.length ? [{ level: 'warn', text: `${big.length} ảnh nặng trên 1 MB (lớn nhất ${(Math.max(...big.map(x => x[1])) / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MB): điện thoại tải chậm. Thay bằng bản nhỏ hơn qua "Ảnh trong bài".` }] : [])
    })
    return () => { on = false }
  }, [checkOpen]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!a) return <p className="muted">Đang mở bài…</p>
  const cats = Object.fromEntries(categories.map(c => [c.slug, c]))
  const preview = { ...a, words: a.body_md.split(/\s+/).filter(Boolean).length, reading_minutes: Math.max(1, Math.round(a.body_md.split(/\s+/).filter(Boolean).length / 220)) }
  const sections = narrativeSections(a.body_md)
  const st = STATUS[a.status] || ['Chưa lưu', '']

  return <div className={`ed ed-mode-${mode}`}>
    <div className="ed-bar">
      <span className={`pill ${st[1]}`}>{st[0]}</span>
      {dirty && <span className="ed-dirty">Có thay đổi chưa lưu</span>}
      <button type="button" className={`ed-check-btn${countIssues(checks) ? ' has' : ''}`} onClick={() => setCheckOpen('view')} title="Kiểm tra trước khi xuất bản">
        {countIssues(checks) ? `Kiểm tra · ${countIssues(checks)} lưu ý` : 'Kiểm tra · ổn'}</button>
      <span className="ed-modes" role="group" aria-label="Kiểu xem">
        {[['write', 'Soạn'], ['split', 'Song song'], ['preview', 'Xem trước']].map(([k, l]) => <button key={k} type="button" className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{l}</button>)}
      </span>
      <span className="ed-actions">
        <button className="button secondary" type="button" disabled={!!busy} onClick={() => save()} title="Ctrl/⌘ S">{busy === 'save' ? 'Đang lưu…' : a.status === 'published' ? 'Lưu và cập nhật' : 'Lưu nháp'}</button>
        {a.status !== 'published' && <button className="button primary" type="button" disabled={!!busy} onClick={() => save({ publish: true })}>{busy === 'publish' ? 'Đang xuất bản…' : 'Lưu và xuất bản'}</button>}
        {a.status === 'published' && <a className="button subtle" href={`/bai-viet/${a.slug}`} target="_blank" rel="noreferrer">Mở bài ↗</a>}
      </span>
    </div>
    {msg && <div className={msg.tone === 'error' ? 'error' : 'notice'}>{msg.text}</div>}
    {restore && <div className="notice ed-restore">Có bản đang gõ dở lưu trong trình duyệt lúc {new Date(restore.at).toLocaleString('vi-VN')}.
      <button className="button subtle" type="button" onClick={() => { setA({ ...a, ...restore.a, slug: slug || restore.a.slug }); setRestore(null) }}>Khôi phục</button>
      <button className="button subtle" type="button" onClick={() => { store.del(DRAFT_KEY(slug)); setRestore(null) }}>Bỏ</button></div>}

    <div className="ed-grid">
      <div className="ed-write">
        <input className="ed-title" value={a.title} onChange={e => set({ title: e.target.value })} placeholder="Tiêu đề bài viết" aria-label="Tiêu đề" />
        <div className="ed-slug"><span>/bai-viet/</span>
          <input value={a.slug} disabled={Boolean(slug)} onChange={e => { setSlugTouched(true); set({ slug: slugify(e.target.value) }) }} aria-label="Đường dẫn" />
          {slug && <small className="muted">Đường dẫn cố định sau khi tạo để link cũ không hỏng.</small>}</div>
        <textarea className="ed-excerpt" value={a.excerpt} onChange={e => set({ excerpt: e.target.value })} placeholder="Tóm tắt 1–2 câu (hiện ở thẻ bài và đầu bài)" rows={2} />

        <details className="ed-meta" open={!slug}>
          <summary>Thông tin bài: chuyên mục, thẻ, mã cổ phiếu, ảnh đại diện, phạm vi</summary>
          <div className="ed-field"><span>Chuyên mục</span><div className="ed-cats">{categories.length ? categories.map(c => {
            const on = a.categories.includes(c.slug)
            return <button key={c.slug} type="button" className={on ? 'on' : ''} style={on && c.color ? { background: c.color, borderColor: c.color } : undefined}
              onClick={() => set({ categories: on ? a.categories.filter(x => x !== c.slug) : [...a.categories, c.slug] })}>{c.name}</button>
          }) : <small className="muted">Chưa có chuyên mục. Tạo ở tab Bài viết.</small>}</div></div>
          <label className="ed-field"><span>Thẻ</span><input value={listText(a.tags)} onChange={e => set({ tags: parseList(e.target.value) })} placeholder="lãi suất, Nhật Bản" /></label>
          <label className="ed-field"><span>Mã cổ phiếu</span><input value={listText(a.tickers)} onChange={e => set({ tickers: parseList(e.target.value, true).filter(t => /^[A-Z0-9]{2,10}$/.test(t)) })} placeholder="HPG, FPT" />
            <small className="muted">Bài sẽ hiện ở mục "Bài viết về mã" trên hồ sơ cổ phiếu.</small></label>
          <div className="ed-row">
            <label className="ed-field"><span>Tác giả</span><input value={a.author} onChange={e => set({ author: e.target.value })} /></label>
            <label className="ed-field"><span>Ngày viết</span><input type="date" value={a.written_at || ''} onChange={e => set({ written_at: e.target.value })} /></label>
            <label className="ed-field"><span>Ai được đọc</span><select value={a.visibility} onChange={e => set({ visibility: e.target.value })}>
              <option value="public">Công khai</option><option value="members">Chỉ thành viên</option></select></label>
          </div>
          <div className="ed-field"><span>Ảnh đại diện</span>
            <div className="ed-cover">
              {a.cover_image ? <img src={a.cover_image} alt="" /> : <div className="ed-cover-empty">Chưa có ảnh</div>}
              <div>
                <label className="button subtle ed-file">{busy === 'image' ? 'Đang tải ảnh…' : a.cover_image ? 'Đổi ảnh' : 'Chọn ảnh'}<input type="file" accept="image/*" onChange={e => pickImage(e.target.files, true)} /></label>
                {a.cover_image && <button className="button subtle" type="button" onClick={() => set({ cover_image: '' })}>Bỏ ảnh</button>}
                <input value={a.cover_alt} onChange={e => set({ cover_alt: e.target.value })} placeholder="Mô tả ảnh / chú thích" />
              </div>
            </div></div>
        </details>

        <div className="ed-tools" role="toolbar" aria-label="Định dạng">
          <button type="button" title="Tiêu đề mục" onClick={() => linePrefix('## ')}>H2</button>
          <button type="button" title="Tiêu đề nhỏ" onClick={() => linePrefix('### ')}>H3</button>
          <button type="button" title="In đậm" onClick={() => insert('**', '**', 'chữ đậm')}><b>B</b></button>
          <button type="button" title="In nghiêng" onClick={() => insert('*', '*', 'chữ nghiêng')}><i>I</i></button>
          <button type="button" title="Liên kết" onClick={() => insert('[', '](https://)', 'chữ liên kết')}>Link</button>
          <button type="button" title="Trích dẫn" onClick={() => linePrefix('> ')}>❝</button>
          <button type="button" title="Danh sách" onClick={() => linePrefix('- ')}>• List</button>
          <button type="button" title="Bảng" onClick={() => insert('\n| Chỉ tiêu | 2025 |\n|---|---:|\n| ', ' | |\n', 'Tên')}>Bảng</button>
          <span className="ed-sep" />
          <label className="ed-file" title="Chèn ảnh; chọn nhiều ảnh thì thành gallery (hoặc kéo thả / dán ảnh vào ô soạn)">Ảnh<input type="file" accept="image/*" multiple onChange={e => { pickImage(e.target.files); e.target.value = '' }} /></label>
          <label className="ed-file" title="Chọn nhiều ảnh, chèn thành lưới ảnh">Gallery<input type="file" accept="image/*" multiple onChange={e => { pickImage(e.target.files, false, 'gallery'); e.target.value = '' }} /></label>
          <label className="ed-file" title="Chọn nhiều ảnh, chèn thành băng ảnh vuốt được">Slider<input type="file" accept="image/*" multiple onChange={e => { pickImage(e.target.files, false, 'slider'); e.target.value = '' }} /></label>
          <button type="button" className={panel ? 'on' : ''} title="Danh sách ảnh: sửa chú thích, gom gallery / slider" onClick={() => setPanel(p => !p)}>Ảnh trong bài ({scanImages(a.body_md).units.length})</button>
          <span className="ed-sep" />
          <select className="ed-callout" value="" aria-label="Chèn hộp ghi chú" onChange={e => { if (e.target.value) block(`:::ghi-chu ${e.target.value}`, 'Nội dung ghi chú'); e.target.value = '' }}>
            <option value="">Hộp ghi chú…</option>
            {Object.entries(CALLOUTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <button type="button" title="Trích dẫn nổi bật chữ to giữa bài" onClick={() => block(':::noi-bat', 'Câu trích dẫn nổi bật\n\n— Tên người nói')}>Nổi bật</button>
          <button type="button" title="Mục thu gọn, người đọc bấm để mở" onClick={() => block(':::thu-gon Tiêu đề mục thu gọn', 'Nội dung chi tiết')}>Thu gọn</button>
          <button type="button" title="Chú thích nguồn đánh số [1], gom ở cuối bài" onClick={footnote}>Nguồn [1]</button>
          <span className="muted ed-count">{busy.startsWith('image') ? `Đang tải ảnh ${busy.slice(6)}…` : `${preview.words.toLocaleString('vi-VN')} chữ · ~${preview.reading_minutes} phút đọc`}</span>
        </div>
        <textarea ref={bodyRef} className="ed-body" value={a.body_md} onChange={e => set({ body_md: e.target.value })} spellCheck={false}
          placeholder={'Viết bằng Markdown. Ví dụ:\n\nĐoạn mở đầu…\n\n## Tiêu đề mục\n\nNội dung, **in đậm**, *in nghiêng*.\n\nKéo thả hoặc dán ảnh vào đây để chèn.'}
          onDragOver={e => e.preventDefault()} onDrop={e => { if (e.dataTransfer.files?.length) { e.preventDefault(); pickImage(e.dataTransfer.files) } }}
          onPaste={e => { if (e.clipboardData.files?.length) { e.preventDefault(); pickImage(e.clipboardData.files) } }} />
        {revisions.length > 0 && <details className="ed-revs"><summary>Lịch sử lưu ({revisions.length} lần)</summary>
          <ul>{revisions.map((r, i) => <li key={r.revision_id || i}><span>{new Date(r.saved_at).toLocaleString('vi-VN')}</span><b>{r.title}</b><small className="mono">…{String(r.body_sha256 || '').slice(-8)}</small></li>)}</ul>
        </details>}
      </div>
      <div className="ed-preview" aria-label="Xem trước như người đọc">
        <div className="ed-preview-flag">Xem trước như người đọc · bấm vào ảnh để sửa</div>
        <div className="rl ar"><ArticleView a={preview} cats={cats} sections={sections} preview onImage={onPreviewImage} /></div>
      </div>
    </div>
    {panel && <ImagePanel md={a.body_md} setMd={setMd} title={a.title} onClose={() => setPanel(false)} onEdit={setImgEdit} onEditGroup={setGroupEdit} />}
    {imgEdit !== null && <ImageDialog key={imgEdit} md={a.body_md} index={imgEdit} setMd={setMd} title={a.title} onClose={() => setImgEdit(null)} onReplace={uploadImage} />}
    {groupEdit !== null && <GroupDialog key={`g${groupEdit}`} md={a.body_md} g={groupEdit} setMd={setMd} onClose={() => setGroupEdit(null)} />}
    {checkOpen && <CheckPanel items={checks} sizes={sizeWarn} onClose={() => setCheckOpen(null)}
      onFix={x => { setA(prev => x.fix(prev)); say('ok', 'Đã sửa trong ô soạn. Bấm Lưu để ghi lại.') }}
      onPublishAnyway={checkOpen === 'publish' ? () => { setCheckOpen(null); save({ publish: true, checked: true }) } : null} />}
  </div>
}
