// Admin · Bài viết: nhập nguyên thư mục bài (bai-viet.md + anh/), xem trước như người đọc, tải ảnh, lưu nháp, xuất bản.
// Định dạng thư mục chính là bản lưu trữ WordPress (2026-11-30); bài mới soạn theo đúng mẫu đó.
import React, { useEffect, useMemo, useState } from 'react'
import { toast, toastLater } from './adminToast.jsx'
import { SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'
import { ArticleView, MENU_HIDDEN, menuCats, menuConfigured } from './articles.jsx'
import { narrativeSections } from './narrative.jsx'
import { collectFolders, rewriteLinks, prepareImage, blobToBase64, sha256Text, slugify, safeName } from './articleImport.js'
import './articles.css'

const FN = `${SUPABASE_URL}/functions/v1/lib-articles`
const PUBLIC_BASE = `${SUPABASE_URL}/storage/v1/object/public/lib-articles`
const STATUS = { draft: ['Nháp', 'warn'], published: ['Đang xuất bản', 'ok'], unpublished: ['Đã gỡ xuống', 'bad'] }
const when = v => v ? new Date(v).toLocaleDateString('vi-VN') : '—'
// Màu riêng cho nhãn chuyên mục là tùy chọn; để trống thì nhãn dùng mint nhạt của thương hiệu. Các màu gợi ý hợp với navy + mint.
// Bỏ xanh lá (trùng màu mặc định), đen và xám. Nút "Tự động" chọn một màu chưa chuyên mục nào dùng.
const PALETTE = ['#2F6F8F', '#6B4F8F', '#8A5A2B']
const AUTO_COLORS = ['#2F6F8F', '#6B4F8F', '#8A5A2B', '#B5532A', '#A23B5C', '#3D5A9E', '#7A6A1F', '#2E7D8C', '#8E44AD', '#C0392B', '#5D6D2E', '#1F6F5C']
const autoColor = (rows, i) => {
  const used = new Set(rows.filter((_, k) => k !== i).map(r => (r.color || '').toLowerCase()))
  const free = AUTO_COLORS.filter(c => !used.has(c.toLowerCase()) && c.toLowerCase() !== (rows[i].color || '').toLowerCase())
  if (free.length) return free[0]
  let h = 0; for (const ch of rows[i].slug || rows[i].name || String(i)) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return AUTO_COLORS[h % AUTO_COLORS.length]
}

const TEMPLATE = `---
title: "Tiêu đề bài viết"
slug: tieu-de-bai-viet
date: 2026-12-01 08:00:00
author: Hoang Hiep
categories:
  - Nhìn ra thế giới
tags:
  - lãi suất
  - kinh tế vĩ mô
tickers: [FPT]
excerpt: "Một hai câu tóm tắt hiện ở thẻ bài và đầu bài."
featured_image: anh/00-anh-dai-dien.jpg
---

Đoạn mở đầu của bài viết.

## Tiêu đề mục

Nội dung. **In đậm**, *in nghiêng*, [liên kết](https://example.com), liên kết nội bộ [bài khác](/bai-viet/slug-bai-khac).

![Mô tả ảnh](anh/01-ten-anh.jpg)
*Chú thích ảnh (dòng in nghiêng ngay dưới ảnh).*

| Chỉ tiêu | 2025 |
|---|---:|
| GDP | 7,1% |
`

export default function ArticlesAdminPanel({ session }) {
  const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}` }
  const call = async body => {
    const res = await fetch(FN, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
    return { ok: res.ok && data.success, status: res.status, data }
  }
  const [server, setServer] = useState({ loading: true, error: '', articles: [], categories: [], series: [] })
  const load = async () => {
    setServer(s => ({ ...s, loading: true, error: '' }))
    try {
      const res = await fetch(`${FN}?action=admin_list`, { headers })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`)
      setServer({ loading: false, error: '', articles: data.articles, categories: data.categories, series: data.series || [] })
    } catch (e) { setServer(s => ({ ...s, loading: false, error: e.message })) }
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const [msg, setMsg] = useState(null)
  const [preview, setPreview] = useState(null)
  const [importing, setImporting] = useState(false)
  const say = (tone, text) => setMsg({ tone, text })

  return <section className="panel art-admin">
    <div className="art-head">
      <a className="button primary" href="#viet-bai">+ Viết bài mới</a>
      <button type="button" className={`button ${importing ? 'secondary' : 'subtle'}`} onClick={() => setImporting(v => !v)} aria-expanded={importing}>{importing ? 'Đóng nhập thư mục' : 'Nhập thư mục bài…'}</button>
      <a className="button subtle" href="#anh">Thư viện ảnh</a>
      <a className="button art-site" href="/bai-viet" target="_blank" rel="noreferrer" title="Mở trang Bài viết trên website (tab mới)">Mở trang Bài viết ↗</a>
    </div>
    {server.error && <div className="error">Lỗi: {server.error}{/404|not.?found|Failed to fetch/i.test(server.error) ? ' (hàm lib-articles hoặc bảng lib_articles chưa triển khai: chạy migration 20261130_art_01_lib_articles.sql và deploy hàm)' : ''}</div>}
    {msg?.text && <div className={msg.tone === 'error' ? 'error' : 'notice'}>{msg.text}</div>}
    {importing && <div className="art-import-box">
      <p className="muted">Nhập bằng cách chọn <b>cả thư mục</b>: một bài (<code>bai-viet.md</code> + <code>anh/</code>), thư mục <code>03-bai-viet</code>, hoặc nguyên bản lưu trữ WordPress.</p>
      <Importer server={server} call={call} reload={load} say={say} onPreview={setPreview} />
    </div>}
    <Published server={server} call={call} reload={load} say={say} headers={headers} onPreview={setPreview} />
    <SeriesAdmin server={server} call={call} reload={load} say={say} />
    <Categories server={server} call={call} reload={load} say={say} />
    {preview && <PreviewOverlay {...preview} onClose={() => setPreview(null)} />}
  </section>
}

function PreviewOverlay({ article, cats, onClose }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = '' }
  }, [onClose])
  const sections = useMemo(() => narrativeSections(article.body_md), [article])
  return <div className="preview-overlay" role="dialog" aria-modal="true" aria-label="Xem như người đọc">
    <div className="preview-bar"><b>Xem như người đọc · {article.title}</b><span className="muted">/bai-viet/{article.slug} · Esc để đóng</span><button className="button secondary" onClick={onClose}>Đóng</button></div>
    <div className="preview-scroll"><div className="rl ar"><ArticleView a={article} cats={cats} sections={sections} preview /></div></div>
  </div>
}

/* ---------- 1. Nhập thư mục ---------- */

function Importer({ server, call, reload, say, onPreview }) {
  const [batch, setBatch] = useState(null) // { posts, categories, tags }
  const [picked, setPicked] = useState({})
  const [publishNow, setPublishNow] = useState(false)
  const [visibility, setVisibility] = useState('public')
  const [busy, setBusy] = useState(false)
  const [log, setLog] = useState([])
  const [hashes, setHashes] = useState({})
  const existing = useMemo(() => new Map(server.articles.map(a => [a.slug, a])), [server.articles])
  const catSlugs = useMemo(() => new Set(server.categories.map(c => c.slug)), [server.categories])
  const catByName = useMemo(() => {
    const m = new Map()
    server.categories.forEach(c => { m.set(slugify(c.name), c.slug); m.set(c.slug, c.slug) })
    batch?.categories?.forEach(c => { if (!m.has(slugify(c.name))) m.set(slugify(c.name), c.slug) })
    return m
  }, [server.categories, batch])
  const mapCats = p => p.categoryNames.map(n => catByName.get(slugify(n)) || slugify(n))

  const onPick = async e => {
    const files = [...(e.target.files || [])]
    e.target.value = ''
    if (!files?.length) return
    say('notice', `Đang đọc ${files.length.toLocaleString('vi-VN')} file…`)
    const b = await collectFolders(files)
    if (!b.posts.length) { say('error', 'Không thấy file bai-viet.md (hoặc file .md) nào trong thư mục đã chọn.'); return }
    // Hai bài cùng tiêu đề (ví dụ hai trang Privacy Policy) thì thêm -2, -3 vào đường dẫn.
    const seen = {}
    b.posts.forEach(p => { seen[p.slug] = (seen[p.slug] || 0) + 1; if (seen[p.slug] > 1) p.slug = `${p.slug}-${seen[p.slug]}` })
    setBatch(b)
    setPicked(Object.fromEntries(b.posts.map(p => [p.key, p.kind === 'post' && /publish/.test(p.wpStatus) && !p.missing.length && !p.looksDemo && p.words > 30])))
    setLog([])
    say('notice', `Đọc được ${b.posts.length} bài${b.categories ? ` và ${b.categories.length} chuyên mục` : ''}. Đã chọn sẵn các bài viết đã đăng; trang (page), bản nháp, bài trống và bài có vẻ là bài mẫu tiếng Anh để bạn tự chọn.`)
  }

  // Nội dung cuối cùng sẽ lưu (ảnh trỏ về Storage, link cũ đổi sang /bai-viet), để so với bản trên Library.
  const slugMap = useMemo(() => {
    const m = new Map(server.articles.map(a => [a.slug, a.slug]))
    batch?.posts.forEach(p => {
      m.set(p.slug, p.slug)
      if (p.oldSlug) m.set(p.oldSlug, p.slug)
      if (p.originalUrl) { const last = slugify(decodeURIComponent(p.originalUrl.replace(/\/+$/, '').split('/').pop() || '')); if (last) m.set(last, p.slug) }
    })
    return m
  }, [batch, server.articles])
  const finalMd = (p, names) => {
    let md = p.md.replace(/!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?((?:\s+"[^"]*")?)\s*\)/g, (all, alt, src, title) => {
      const key = src.replace(/^\.\//, '')
      return names.has(key) ? `![${alt}](${PUBLIC_BASE}/${p.slug}/${names.get(key)}${title})` : all
    })
    return rewriteLinks(md, { slugMap })
  }
  useEffect(() => {
    if (!batch) return
    let on = true
    ;(async () => {
      const out = {}
      for (const p of batch.posts) {
        // Ảnh giữ tên gốc (ảnh lớn được thu nhỏ khi tải lên nên có thể khác; khi đó coi là "có thay đổi").
        const names = new Map([...p.images.keys()].map(k => [k, safeName(k)]))
        out[p.key] = await sha256Text(finalMd(p, names).md)
      }
      if (on) setHashes(out)
    })()
    return () => { on = false }
  }, [batch, slugMap]) // eslint-disable-line react-hooks/exhaustive-deps

  const stateOf = p => {
    const cur = existing.get(p.slug)
    if (!cur) return ['Mới', 'ok']
    if (hashes[p.key] && hashes[p.key] === cur.body_sha256) return ['Đã có, giống hệt', '']
    return [`Đã có (${STATUS[cur.status]?.[0] || cur.status}), sẽ cập nhật`, 'warn']
  }
  const localPreview = p => {
    const urls = new Map([...p.images].map(([k, f]) => [k, URL.createObjectURL(f)]))
    const md = p.md.replace(/!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?((?:\s+"[^"]*")?)\s*\)/g, (all, alt, src) => urls.has(src.replace(/^\.\//, '')) ? `![${alt}](${urls.get(src.replace(/^\.\//, ''))})` : all)
    const cats = Object.fromEntries([...server.categories.map(c => [c.slug, c]), ...(batch.categories || []).map(c => [c.slug, { ...c, color: null }])])
    onPreview({ cats, article: { slug: p.slug, title: p.title, excerpt: p.excerpt, body_md: md,
      cover_image: p.coverKey ? urls.get(p.coverKey) : null, categories: mapCats(p), tags: p.tags, tickers: p.tickers, author: p.author,
      written_at: p.date ? new Date(String(p.date).replace(' ', 'T')).toISOString() : null, original_url: p.originalUrl, words: null, reading_minutes: null } })
  }

  const chosen = batch ? batch.posts.filter(p => picked[p.key]) : []
  const unknownCats = [...new Set(chosen.flatMap(mapCats).filter(c => !catSlugs.has(c)))]
  // Tạo chuyên mục còn thiếu: mọi chuyên mục trong bản lưu (05-chuyen-muc-the.json) chưa có trên Library, cộng chuyên mục bài nhắc tới.
  const catalogMissing = (batch?.categories || []).filter(c => !catSlugs.has(c.slug))
  const createMissingCats = async () => {
    const src = batch.categories || []
    const slugs = [...new Set([...catalogMissing.map(c => c.slug), ...unknownCats])]
    const parentSlug = name => { if (!name) return null; const k = slugify(name); return catByName.get(k) || src.find(x => slugify(x.name) === k)?.slug || null }
    const rows = slugs.map((slug, i) => {
      const c = src.find(x => x.slug === slug) || { name: chosen.flatMap(p => p.categoryNames).find(n => slugify(n) === slug) || slug }
      return { slug, name: c.name, description: c.description || null, parent_slug: parentSlug(c.parent),
        color: null, sort_order: (menuConfigured(server.categories) ? MENU_HIDDEN : 0) + (server.categories.length + i + 1) * 10 }
    })
    const r = await call({ action: 'categories_save', categories: rows })
    if (!r.ok) { say('error', `Chưa tạo được chuyên mục: ${r.data.error} ${JSON.stringify(r.data.details || '')}`); return }
    say('notice', `Đã tạo ${rows.length} chuyên mục.`)
    reload()
  }

  const run = async () => {
    setBusy(true); setLog([])
    const add = line => setLog(l => [...l, line])
    let ok = 0
    for (const p of chosen) {
      try {
        const names = new Map()
        const images = []
        let n = 0
        for (const [key, file] of p.images) {
          n++
          const prep = await prepareImage(file)
          const name = prep.name
          const r = await call({ action: 'upload_image', slug: p.slug, name, content_type: prep.type, content_base64: await blobToBase64(prep.blob) })
          if (!r.ok) throw new Error(`ảnh ${key}: ${r.data.error}`)
          names.set(key, name)
          images.push({ n, file: key, url: r.data.url, bytes: r.data.bytes, resized: prep.resized })
        }
        const { md, changed } = finalMd(p, names)
        const cover = p.coverKey && names.has(p.coverKey) ? `${PUBLIC_BASE}/${p.slug}/${names.get(p.coverKey)}` : null
        const article = { slug: p.slug, title: p.title, excerpt: p.excerpt, body_md: md, cover_image: cover, cover_alt: null, images,
          categories: mapCats(p), tags: p.tags, tickers: p.tickers, author: p.author, kind: p.kind, visibility,
          written_at: p.date ? String(p.date).replace(' ', 'T') : null,
          source: { system: p.wpId != null ? 'wordpress' : 'folder', ...(p.wpId != null ? { wp_id: String(p.wpId) } : {}), original_url: p.originalUrl, folder: p.folder, wp_status: p.wpStatus } }
        const s = await call({ action: 'save', article })
        if (!s.ok) throw new Error(`lưu: ${s.data.error}${s.data.details ? ` ${JSON.stringify(s.data.details)}` : ''}`)
        let pub = ''
        if (publishNow) {
          const r = await call({ action: 'publish', slug: p.slug })
          pub = r.ok ? ', đã xuất bản' : `, CHƯA xuất bản (${r.data.error})`
        }
        ok++
        add(['ok', `${p.title}: ${s.data.created ? 'tạo mới' : s.data.changed ? 'cập nhật' : 'không đổi nội dung'}, ${images.length} ảnh${changed ? `, đổi ${changed} link cũ` : ''}${pub}.`])
      } catch (e) { add(['bad', `${p.title}: lỗi ${e.message}`]) }
    }
    setBusy(false)
    say(ok === chosen.length ? 'notice' : 'error', `Xong ${ok}/${chosen.length} bài.${publishNow ? '' : ' Các bài đang là bản nháp; xuất bản ở danh sách bên dưới.'}`)
    reload()
  }

  const download = () => {
    const url = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/markdown' }))
    const a = document.createElement('a'); a.href = url; a.download = 'bai-viet.md'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return <>
    <h3>1. Chọn thư mục bài</h3>
    <div className="file-row">
      <span className="button secondary file-button">Chọn thư mục…<input type="file" webkitdirectory="" directory="" multiple onChange={onPick} /></span>
      <span className="button subtle file-button">Hoặc chọn file .md + ảnh<input type="file" multiple accept=".md,.markdown,image/*,.json" onChange={onPick} /></span>
      <button className="button subtle" type="button" onClick={download}>Tải file mẫu bai-viet.md</button>
    </div>
    <p className="muted">Ảnh trong bài trỏ tới <code>anh/01-…</code>, <code>anh/02-…</code> theo thứ tự; <code>anh/00-…</code> là ảnh đại diện. Ảnh trên 2,5 MB được thu về cạnh dài 2.400 px khi tải lên. Link cũ tới kinhtetaichinh.vn được đổi sang <code>/bai-viet/…</code> nếu bài đích cũng có trên Library.</p>
    {batch && <>
      <div className="art-table-wrap"><table className="art-table">
        <thead><tr><th><input type="checkbox" aria-label="Chọn tất cả" checked={chosen.length === batch.posts.length} onChange={e => setPicked(Object.fromEntries(batch.posts.map(p => [p.key, e.target.checked])))} /></th>
          <th>Bài</th><th>Ngày</th><th>Loại</th><th>Chuyên mục</th><th>Ảnh</th><th>Trên Library</th><th /></tr></thead>
        <tbody>{batch.posts.map(p => {
          const st = stateOf(p)
          return <tr key={p.key} className={picked[p.key] ? 'on' : ''}>
            <td><input type="checkbox" checked={Boolean(picked[p.key])} onChange={e => setPicked(x => ({ ...x, [p.key]: e.target.checked }))} aria-label={`Chọn ${p.title}`} /></td>
            <td><b>{p.title || '(không có tiêu đề)'}</b><small className="mono">/bai-viet/{p.slug}{p.oldSlug && p.oldSlug !== p.slug ? ` (cũ: ${p.oldSlug})` : ''}</small>
              <small>{p.words.toLocaleString('vi-VN')} chữ
                {p.looksDemo && <span className="pill warn" title="Gần như không có chữ tiếng Việt: có thể là bài mẫu của theme">bài mẫu?</span>}
                {p.words <= 30 && <span className="pill warn">gần như trống</span>}
                {p.cleaned > 0 && <span className="pill" title="Dòng JavaScript/CSS của plugin bị lẫn vào nội dung, đã bỏ khi nhập">bỏ {p.cleaned} dòng mã rác</span>}</small></td>
            <td>{p.date ? String(p.date).slice(0, 10) : '—'}</td>
            <td>{p.kind === 'page' ? 'Trang' : 'Bài'}{p.wpStatus !== 'publish' && <span className="pill warn">{p.wpStatus === 'draft' ? 'nháp' : p.wpStatus}</span>}</td>
            <td>{mapCats(p).map(c => <span key={c} className={`pill ${catSlugs.has(c) ? '' : 'warn'}`} title={catSlugs.has(c) ? '' : 'Chuyên mục chưa có trên Library'}>{server.categories.find(x => x.slug === c)?.name || p.categoryNames[mapCats(p).indexOf(c)] || c}</span>)}</td>
            <td>{p.images.size}{p.missing.length > 0 && <span className="pill bad" title={p.missing.join('\n')}>thiếu {p.missing.length}</span>}</td>
            <td><span className={`pill ${st[1]}`}>{st[0]}</span></td>
            <td><button className="button subtle" type="button" onClick={() => localPreview(p)}>Xem trước</button></td>
          </tr>
        })}</tbody>
      </table></div>
      {(unknownCats.length > 0 || catalogMissing.length > 0) && <div className="notice">{catalogMissing.length > 0 ? `Bản lưu có ${catalogMissing.length} chuyên mục chưa có trên Library (kèm mô tả và quan hệ cha con).` : ''}
        {unknownCats.length > 0 ? ` Bài đã chọn dùng ${unknownCats.length} chuyên mục chưa có: ${unknownCats.join(', ')}.` : ''}
        <button className="button secondary" type="button" onClick={createMissingCats} style={{ marginLeft: 10 }}>Tạo chuyên mục</button></div>}
      <h3>2. Tải lên</h3>
      <div className="file-row">
        <label><input type="checkbox" checked={publishNow} onChange={e => setPublishNow(e.target.checked)} /> Xuất bản ngay sau khi tải</label>
        <label>Ai được đọc <select value={visibility} onChange={e => setVisibility(e.target.value)}><option value="public">Công khai</option><option value="members">Chỉ thành viên</option></select></label>
        <button className="button primary" type="button" disabled={busy || !chosen.length || unknownCats.length > 0} onClick={run}>
          {busy ? `Đang tải ${log.length + 1}/${chosen.length}…` : `Tải ${chosen.length} bài lên${publishNow ? ' và xuất bản' : ' (bản nháp)'}`}</button>
      </div>
      {log.length > 0 && <ul className="art-log">{log.map((l, i) => <li key={i} className={l[0]}>{l[1]}</li>)}</ul>}
    </>}
  </>
}

/* ---------- 2. Chuyên mục ---------- */

function Categories({ server, call, reload, say }) {
  const [rows, setRows] = useState([])
  const [menu, setMenu] = useState([])   // slug theo thứ tự hiển thị trên thanh menu /bai-viet
  const [open, setOpen] = useState(false)
  const [dirty, setDirty] = useState(false)
  const counts = useMemo(() => {
    const m = new Map()
    for (const a of server.articles) if (a.status === 'published') for (const c of a.categories || []) m.set(c, (m.get(c) || 0) + 1)
    return m
  }, [server.articles])
  useEffect(() => {
    setRows(server.categories.map(c => ({ ...c })))
    setMenu(menuCats(server.categories.map(c => ({ ...c, count: counts.get(c.slug) || 0 }))).map(c => c.slug))
    setDirty(false)
  }, [server.categories, counts])
  const set = (i, k, v) => { setDirty(true); setRows(r => r.map((x, j) => j === i ? { ...x, [k]: v } : x)) }
  const byslug = Object.fromEntries(rows.filter(x => x.slug).map(x => [x.slug, x]))
  const moveMenu = (k, d) => { setDirty(true); setMenu(m => { const n = [...m]; const j = k + d; if (j < 0 || j >= n.length) return m; [n[k], n[j]] = [n[j], n[k]]; return n }) }
  const offMenu = rows.filter(x => x.slug && !menu.includes(x.slug))
  const save = async () => {
    const named = rows.filter(x => x.name.trim()).map(x => ({ ...x, slug: x.slug || slugify(x.name) }))
    // Thứ tự lưu vào sort_order: mục trên menu 10, 20, 30…; mục ẩn từ MENU_HIDDEN trở lên, giữ thứ tự tên.
    const hidden = named.filter(x => !menu.includes(x.slug)).sort((a, b) => a.name.localeCompare(b.name, 'vi'))
    const out = named.map(x => ({ ...x, sort_order: menu.includes(x.slug) ? (menu.indexOf(x.slug) + 1) * 10 : MENU_HIDDEN + (hidden.indexOf(x) + 1) * 10 }))
    const r = await call({ action: 'categories_save', categories: out })
    if (!r.ok) { say('error', `Chưa lưu chuyên mục: ${r.data.error}`); return }
    say('notice', 'Đã lưu chuyên mục và thanh menu.'); reload()
  }
  return <details className="art-cats" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary><h3 style={{ display: 'inline' }}>Chuyên mục ({server.categories.length})</h3></summary>

    <section className="art-menu">
      <h4>Thanh menu trên trang Bài viết</h4>
      <p className="hint">Các mục dưới đây hiện trên thanh tối ngay sau "Tất cả bài viết", đúng theo thứ tự này. Dùng ↑ ↓ để đổi chỗ, ✕ để bỏ khỏi menu.{!menuConfigured(server.categories) && ' (Hiện đang tự lấy các chuyên mục gốc có bài; lưu một lần để dùng thứ tự của bạn.)'}</p>
      <div className="art-menu-preview" aria-hidden="true"><span className="on">Tất cả bài viết</span>{menu.map(sl => <span key={sl}>{byslug[sl]?.name || sl}</span>)}</div>
      <ol className="art-menu-list">{menu.map((sl, k) => <li key={sl}>
        <span className="art-menu-no">{k + 1}</span>
        <b>{byslug[sl]?.name || sl}</b>
        <small>{counts.get(sl) || 0} bài{byslug[sl]?.parent_slug ? ` · thuộc ${byslug[byslug[sl].parent_slug]?.name || byslug[sl].parent_slug}` : ''}</small>
        <span className="art-menu-act">
          <button type="button" className="button subtle" onClick={() => moveMenu(k, -1)} disabled={k === 0} aria-label="Lên">↑</button>
          <button type="button" className="button subtle" onClick={() => moveMenu(k, 1)} disabled={k === menu.length - 1} aria-label="Xuống">↓</button>
          <button type="button" className="button subtle" onClick={() => { setDirty(true); setMenu(m => m.filter(x => x !== sl)) }} aria-label="Bỏ khỏi menu">✕</button>
        </span>
      </li>)}</ol>
      {offMenu.length > 0 && <label className="art-menu-add">Thêm vào menu
        <select value="" onChange={e => { if (e.target.value) { setDirty(true); setMenu(m => [...m, e.target.value]) } }}>
          <option value="">Chọn chuyên mục…</option>
          {offMenu.map(x => <option key={x.slug} value={x.slug}>{x.name} ({counts.get(x.slug) || 0} bài)</option>)}
        </select></label>}
    </section>

    <h4>Danh sách chuyên mục</h4>
    <div className="art-table-wrap"><table className="art-table art-cat-table">
      <thead><tr><th>Tên</th><th>Đường dẫn</th><th>Thuộc</th><th>Màu nhãn</th><th>Mô tả</th></tr></thead>
      <tbody>{rows.map((c, i) => <tr key={i}>
        <td><input value={c.name} onChange={e => set(i, 'name', e.target.value)} /></td>
        <td>{server.categories.some(x => x.slug === c.slug) ? <code>{c.slug}</code> : <input value={c.slug} placeholder={slugify(c.name)} onChange={e => set(i, 'slug', slugify(e.target.value))} />}</td>
        <td><select value={c.parent_slug || ''} onChange={e => set(i, 'parent_slug', e.target.value || null)}><option value="">—</option>{rows.filter(x => x.slug && x.slug !== c.slug).map(x => <option key={x.slug} value={x.slug}>{x.name}</option>)}</select></td>
        <td className="art-color">
          <span className="art-swatches" role="radiogroup" aria-label={`Màu nhãn của ${c.name || 'chuyên mục'}`}>
            <button type="button" role="radio" aria-checked={!c.color} className={`art-sw none${!c.color ? ' on' : ''}`} title="Màu mặc định" onClick={() => set(i, 'color', null)} />
            {PALETTE.map(x => <button key={x} type="button" role="radio" aria-checked={c.color?.toLowerCase() === x.toLowerCase()} className={`art-sw${c.color?.toLowerCase() === x.toLowerCase() ? ' on' : ''}`} style={{ background: x }} title={x} onClick={() => set(i, 'color', x)} />)}
            <label className={`art-sw custom${c.color && !PALETTE.some(x => x.toLowerCase() === c.color.toLowerCase()) ? ' on' : ''}`} title="Màu khác…" style={c.color && !PALETTE.some(x => x.toLowerCase() === c.color.toLowerCase()) ? { background: c.color } : undefined}>
              <input type="color" value={c.color || '#26786C'} onChange={e => set(i, 'color', e.target.value)} aria-label="Chọn màu khác" />
            </label>
            <button type="button" className="art-sw-auto" title="Tự động chọn một màu chưa chuyên mục nào dùng" onClick={() => set(i, 'color', autoColor(rows, i))}>Tự động</button>
          </span>
          <span className="art-lab-preview" style={{ '--lab': c.color || '#26786C' }}>{c.name || 'Nhãn'}</span>
        </td>
        <td><input value={c.description || ''} onChange={e => set(i, 'description', e.target.value)} /></td>
      </tr>)}</tbody>
    </table></div>
    <div className="file-row art-cat-save">
      <button className="button subtle" type="button" onClick={() => { setDirty(true); setRows(r => [...r, { slug: '', name: '', parent_slug: null, color: null, sort_order: MENU_HIDDEN + (r.length + 1) * 10, description: '' }]) }}>Thêm chuyên mục</button>
      <button className="button secondary" type="button" onClick={save}>Lưu chuyên mục và menu</button>
      {dirty && <span className="art-unsaved">Có thay đổi chưa lưu</span>}
    </div>
  </details>
}

/* ---------- 3. Bài trên Library ---------- */

function Published({ server, call, reload, say, headers, onPreview }) {
  const [filter, setFilter] = useState('')
  const [tab, setTab] = useState('all')
  const [sel, setSel] = useState([])
  const [bulkBusy, setBulkBusy] = useState(false)
  const cats = Object.fromEntries(server.categories.map(c => [c.slug, c]))
  const [hidden, setHidden] = useState(new Set())
  const shown = server.articles.filter(a => !hidden.has(a.slug)).filter(a => (tab === 'all' || a.status === tab) && (!filter.trim() || `${a.title} ${a.slug} ${(a.categories || []).map(c => cats[c]?.name || c).join(' ')}`.toLowerCase().includes(filter.trim().toLowerCase())))
  const act = async (body, done, undo) => {
    const r = await call(body)
    if (!r.ok) { say('error', `Chưa thực hiện: ${r.data.error}`); return }
    say('notice', ''); toast(done, undo ? { undo: async () => { const u = await call(undo); reload(); if (!u.ok) throw new Error(u.data.error || 'lỗi') } } : {}); reload()
  }
  // Xóa nháp: ẩn ngay, 10 giây sau mới xóa trên máy chủ; Hoàn tác trong lúc đó là giữ lại.
  const removeDraft = a => {
    setHidden(h => new Set(h).add(a.slug))
    const unhide = () => setHidden(h => { const x = new Set(h); x.delete(a.slug); return x })
    toastLater(`Đã xóa bản nháp “${a.title}”.`, async () => { const r = await call({ action: 'delete', slug: a.slug }); if (!r.ok) throw new Error(r.data.error || 'lỗi') },
      { onUndo: unhide, onDone: () => { unhide(); reload() }, onError: unhide })
  }
  const open = async a => {
    const res = await fetch(`${FN}?action=admin_get&slug=${a.slug}`, { headers })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.success) { say('error', `Không mở được: ${data.error || res.status}`); return }
    onPreview({ article: data.article, cats })
  }
  const counts = server.articles.reduce((m, a) => ({ ...m, [a.status]: (m[a.status] || 0) + 1 }), {})
  const picked = sel.filter(x => shown.some(a => a.slug === x))
  // E1. Thao tác hàng loạt trên các bài đã chọn.
  const bulk = async (op, extra = {}, label) => {
    setBulkBusy(true)
    const r = await call({ action: 'bulk', op, slugs: picked, ...extra })
    setBulkBusy(false)
    if (!r.ok) { say('error', `Chưa thực hiện: ${r.data.error}${r.data.details ? ` (${r.data.details.join(', ')})` : ''}`); return }
    say('notice', `${label}: ${r.data.done.length} bài${r.data.skipped.length ? `, ${r.data.skipped.length} bài không cần đổi` : ''}.`)
    setSel([]); reload()
  }
  return <>
    <h3>Bài trên Library ({server.articles.length}{server.articles.length ? `: ${counts.published || 0} đang xuất bản, ${counts.draft || 0} nháp${counts.unpublished ? `, ${counts.unpublished} đã gỡ` : ''}` : ''})</h3>
    {server.loading && <p className="muted">Đang tải…</p>}
    {server.articles.length > 0 && <div className="filter-bar art-filter">
      <span className="art-tabs" role="group" aria-label="Trạng thái">{[['all', 'Tất cả', server.articles.length], ['published', 'Đang xuất bản', counts.published || 0], ['draft', 'Nháp', counts.draft || 0], ['unpublished', 'Đã gỡ', counts.unpublished || 0]]
        .filter(([k, , n]) => k === 'all' || n > 0).map(([k, l, n]) => <button key={k} type="button" className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l} <small>{n}</small></button>)}</span>
      <input id="art-filter" type="search" value={filter} onChange={e => setFilter(e.target.value)} placeholder="Lọc theo tên bài, chuyên mục…" aria-label="Lọc" /></div>}
    {picked.length > 0 && <div className="art-bulk" role="toolbar" aria-label="Thao tác với các bài đã chọn">
      <b>Đã chọn {picked.length} bài</b>
      <button type="button" className="button secondary" disabled={bulkBusy} onClick={() => bulk('publish', {}, 'Đã xuất bản')}>Xuất bản</button>
      <button type="button" className="button subtle" disabled={bulkBusy} onClick={() => { const reason = window.prompt(`Lý do gỡ ${picked.length} bài xuống (người đọc sẽ không thấy):`); if (reason) bulk('unpublish', { reason }, 'Đã gỡ xuống') }}>Gỡ xuống</button>
      <select value="" disabled={bulkBusy} aria-label="Thêm chuyên mục" onChange={e => { const c = e.target.value; e.target.value = ''; if (c) bulk('add_category', { category: c }, `Đã thêm chuyên mục “${cats[c]?.name || c}”`) }}>
        <option value="">Thêm chuyên mục…</option>{server.categories.map(c => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select>
      <select value="" disabled={bulkBusy} aria-label="Bỏ chuyên mục" onChange={e => { const c = e.target.value; e.target.value = ''; if (c) bulk('remove_category', { category: c }, `Đã bỏ chuyên mục “${cats[c]?.name || c}”`) }}>
        <option value="">Bỏ chuyên mục…</option>{[...new Set(server.articles.filter(a => picked.includes(a.slug)).flatMap(a => a.categories || []))].map(c => <option key={c} value={c}>{cats[c]?.name || c}</option>)}</select>
      <button type="button" className="button subtle" disabled={bulkBusy} onClick={() => bulk('feature', {}, 'Đã đặt nổi bật')}>Đặt nổi bật</button>
      <button type="button" className="button subtle" disabled={bulkBusy} onClick={() => bulk('unfeature', {}, 'Đã bỏ nổi bật')}>Bỏ nổi bật</button>
      <button type="button" className="edt-link" onClick={() => setSel([])}>Bỏ chọn</button>
    </div>}
    {server.articles.length > 0 && <div className="art-table-wrap"><table className="art-table">
      <thead><tr><th className="art-sel"><input type="checkbox" aria-label="Chọn tất cả bài đang hiện" checked={shown.length > 0 && picked.length === shown.length}
        onChange={e => setSel(e.target.checked ? shown.map(a => a.slug) : [])} /></th><th>Bài</th><th className="art-date">Ngày</th><th className="art-cats-col">Chuyên mục</th><th className="art-st">Trạng thái</th><th className="art-acts-h">Thao tác</th></tr></thead>
      <tbody>{shown.map(a => <tr key={a.slug} className={picked.includes(a.slug) ? 'on' : ''}>
        <td className="art-sel"><input type="checkbox" aria-label={`Chọn ${a.title}`} checked={picked.includes(a.slug)} onChange={() => setSel(s => s.includes(a.slug) ? s.filter(x => x !== a.slug) : [...s, a.slug])} /></td>
        <td className="art-main"><div className="art-cell">{a.cover_image ? <img className="art-thumb" src={a.cover_image} alt="" loading="lazy" style={a.cover_focus ? { objectPosition: a.cover_focus } : undefined} /> : <span className="art-thumb" />}<div><a className="art-title" href={`#viet-bai/${a.slug}`} title="Mở trình soạn">{a.featured && <span title="Nổi bật">★ </span>}{a.title}</a>
          <small className="mono">/bai-viet/{a.slug}{a.kind === 'page' ? ' · trang' : ''}{a.visibility === 'members' ? ' · thành viên' : ''}</small></div></div></td>
        <td className="art-date">{when(a.written_at)}</td>
        <td className="art-cats-col">{(a.categories || []).map(c => <span key={c} className="pill">{cats[c]?.name || c}</span>)}</td>
        <td className="art-st"><span className={`pill ${STATUS[a.status]?.[1] || ''}`}>{STATUS[a.status]?.[0] || a.status}</span>{a.published_at && <small>{when(a.published_at)}</small>}
          {a.scheduled_at && a.status !== 'published' && <span className="pill info" title="Tự xuất bản vào giờ này">⏰ Hẹn {new Date(a.scheduled_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}</span>}
          {a.noindex && <span className="pill" title="Không hiện trên Google">ẩn Google</span>}</td>
        <td className="art-actions"><div className="row-acts">
          <button className="button subtle" type="button" onClick={() => open(a)}>Xem</button>
          <a className="button secondary" href={`#viet-bai/${a.slug}`}>Sửa</a>
          {a.status !== 'published' ? <button className="button primary" type="button" onClick={() => act({ action: 'publish', slug: a.slug }, `Đã xuất bản “${a.title}”.`)}>Xuất bản</button> : <span aria-hidden="true" />}
          <details className="art-more" onToggle={e => { if (e.currentTarget.open) document.querySelectorAll('.art-more[open]').forEach(d => { if (d !== e.currentTarget) d.open = false }) }}>
            <summary aria-label="Thao tác khác" title="Thao tác khác">⋯</summary>
            <div className="art-more-menu">
              {a.status === 'published' && <a href={`/bai-viet/${a.slug}`} target="_blank" rel="noreferrer">Mở trang bài ↗</a>}
              <button type="button" onClick={() => act({ action: 'set_featured', slug: a.slug, featured: !a.featured }, a.featured ? 'Đã bỏ nổi bật.' : 'Đã đặt nổi bật (lên đầu trang Bài viết).', { action: 'set_featured', slug: a.slug, featured: a.featured })}>{a.featured ? 'Bỏ nổi bật' : 'Đặt nổi bật'}</button>
              {a.status === 'published' && <button type="button" onClick={() => { const reason = window.prompt('Lý do gỡ bài xuống (người đọc sẽ không thấy bài):'); if (reason) act({ action: 'unpublish', slug: a.slug, reason }, `Đã gỡ “${a.title}”.`) }}>Gỡ xuống</button>}
              {!a.first_published_at && <button type="button" className="danger" onClick={() => removeDraft(a)}>Xóa bản nháp</button>}
            </div>
          </details>
        </div></td>
      </tr>)}</tbody>
    </table></div>}
  </>
}


/* ---------- Loạt bài (B2) ---------- */

// Mỗi loạt là danh sách bài theo thứ tự; có thể thêm "bài dự kiến" (chỉ có tên, chưa viết) để người đọc biết loạt còn tiếp.
// Trang bài tự hiện "Bài k/n", danh sách cả loạt, bài trước và bài sau. Một bài chỉ thuộc một loạt.
function SeriesAdmin({ server, call, reload, say }) {
  const [open, setOpen] = useState(false)
  const [edit, setEdit] = useState(null) // bản đang sửa (slug cũ hoặc '' cho loạt mới)
  const titles = useMemo(() => new Map(server.articles.map(a => [a.slug, a])), [server.articles])
  const inSeries = useMemo(() => new Map(server.series.flatMap(s => (s.items || []).filter(i => i.slug).map(i => [i.slug, s.title]))), [server.series])
  const save = async s => {
    const r = await call({ action: 'series_save', series: s })
    if (!r.ok) { say('error', `Chưa lưu loạt bài: ${r.data.error}`); return }
    say('notice', `Đã lưu loạt “${s.title}”.`); setEdit(null); reload()
  }
  const remove = async s => {
    if (!window.confirm(`Xóa loạt “${s.title}”? Các bài vẫn giữ nguyên, chỉ bỏ liên kết loạt.`)) return
    const r = await call({ action: 'series_delete', slug: s.slug })
    if (!r.ok) { say('error', `Chưa xóa được: ${r.data.error}`); return }
    say('notice', 'Đã xóa loạt bài.'); setEdit(null); reload()
  }
  return <details className="art-cats art-series" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary><h3 style={{ display: 'inline' }}>Loạt bài ({server.series.length})</h3></summary>
    <p className="hint">Gom các bài cùng chủ đề thành loạt (ví dụ “Kinh tế Nhật Bản 1945–2026”). Trang bài tự hiện vị trí “Bài 2/5”, cả danh sách loạt, bài trước và bài sau; không cần gõ tay danh sách bài nữa.</p>
    <ul className="art-series-list">{server.series.map(s => edit?.key === s.slug ? null : <li key={s.slug}>
      <div><b>{s.title}{s.home_featured && <span className="art-home-badge" title="Đang hiện ở mục Loạt bài trên trang chủ">Trên trang chủ</span>}</b><small className="mono">{s.slug}</small>{s.description && <small>{s.description}</small>}
        <ol>{(s.items || []).map((i, k) => <li key={i.slug || `p${k}`}>{i.slug ? <>{titles.get(i.slug)?.title || i.slug}{titles.get(i.slug) && titles.get(i.slug).status !== 'published' ? <small> · chưa xuất bản</small> : null}</> : <span className="muted">{i.title} <small>(dự kiến)</small></span>}</li>)}</ol></div>
      <button type="button" className="button subtle" onClick={() => setEdit({ key: s.slug, ...s, items: [...(s.items || [])] })}>Sửa</button>
    </li>)}</ul>
    {edit ? <SeriesForm s={edit} isNew={!edit.key} articles={server.articles} inSeries={inSeries} onCancel={() => setEdit(null)} onSave={save} onDelete={edit.key ? () => remove(edit) : null} />
      : <button type="button" className="button secondary" onClick={() => setEdit({ key: '', slug: '', title: '', description: '', items: [] })}>+ Tạo loạt bài mới</button>}
  </details>
}

function SeriesForm({ s, isNew, articles, inSeries, onCancel, onSave, onDelete }) {
  const [f, setF] = useState(s)
  const [planned, setPlanned] = useState('')
  const by = new Map(articles.map(a => [a.slug, a]))
  const move = (k, d) => setF(x => { const it = [...x.items]; const j = k + d; if (j < 0 || j >= it.length) return x; [it[k], it[j]] = [it[j], it[k]]; return { ...x, items: it } })
  const free = articles.filter(a => !f.items.some(i => i.slug === a.slug))
  return <div className="art-series-form">
    <div className="ed-row">
      <label className="ed-field"><span>Tên loạt</span><input value={f.title} onChange={e => setF({ ...f, title: e.target.value, slug: isNew ? slugify(e.target.value) : f.slug })} placeholder="Kinh tế Nhật Bản 1945–2026" /></label>
      <label className="ed-field"><span>Đường dẫn</span><input value={f.slug} disabled={!isNew} onChange={e => setF({ ...f, slug: slugify(e.target.value) })} /></label>
    </div>
    <label className="ed-field"><span>Mô tả ngắn (hiện khi người đọc mở danh sách loạt và dưới tên loạt trên trang chủ)</span><input value={f.description || ''} onChange={e => setF({ ...f, description: e.target.value })} /></label>
    <label className="art-home-check"><input type="checkbox" checked={Boolean(f.home_featured)} onChange={e => setF({ ...f, home_featured: e.target.checked })} />
      <span><b>Hiện trên trang chủ</b> (mục “Loạt bài viết về …” dưới Thư viện bài viết). Bài của loạt này sẽ không lặp lại ở khối bài viết phía trên. Bật nhiều loạt thì người đọc chuyển loạt bằng nút tên loạt; thứ tự theo số thứ tự loạt.</span></label>
    <ol className="art-menu-list">{f.items.map((i, k) => <li key={i.slug || `p${k}`}>
      <span className="art-menu-no">{k + 1}</span>
      {i.slug ? <b>{by.get(i.slug)?.title || i.slug}</b> : <input value={i.title} aria-label="Tên bài dự kiến" onChange={e => setF(x => ({ ...x, items: x.items.map((y, j) => j === k ? { title: e.target.value } : y) }))} />}
      <small>{i.slug ? (by.get(i.slug)?.status === 'published' ? 'đang xuất bản' : 'chưa xuất bản (người đọc chưa thấy)') : 'bài dự kiến: hiện tên, chưa có link'}</small>
      <span className="art-menu-act">
        <button type="button" className="button subtle" onClick={() => move(k, -1)} disabled={k === 0} aria-label="Lên">↑</button>
        <button type="button" className="button subtle" onClick={() => move(k, 1)} disabled={k === f.items.length - 1} aria-label="Xuống">↓</button>
        <button type="button" className="button subtle" onClick={() => setF(x => ({ ...x, items: x.items.filter((_, j) => j !== k) }))} aria-label="Bỏ khỏi loạt">✕</button>
      </span>
    </li>)}</ol>
    <div className="file-row">
      <label className="art-menu-add">Thêm bài
        <select value="" onChange={e => { const v = e.target.value; if (v) setF(x => ({ ...x, items: [...x.items, { slug: v }] })) }}>
          <option value="">Chọn bài…</option>
          {free.map(a => <option key={a.slug} value={a.slug}>{a.title}{inSeries.get(a.slug) ? ` (đang ở loạt “${inSeries.get(a.slug)}”)` : ''}</option>)}
        </select></label>
      <label className="art-menu-add">Thêm bài dự kiến
        <input value={planned} onChange={e => setPlanned(e.target.value)} placeholder="Bài 3 – Hiệp định Plaza…" onKeyDown={e => { if (e.key === 'Enter' && planned.trim()) { e.preventDefault(); setF(x => ({ ...x, items: [...x.items, { title: planned.trim() }] })); setPlanned('') } }} />
        <button type="button" className="button subtle" disabled={!planned.trim()} onClick={() => { setF(x => ({ ...x, items: [...x.items, { title: planned.trim() }] })); setPlanned('') }}>Thêm</button></label>
    </div>
    <div className="file-row art-cat-save">
      {onDelete && <button type="button" className="button subtle edt-danger" onClick={onDelete}>Xóa loạt</button>}
      <button type="button" className="button subtle" onClick={onCancel}>Hủy</button>
      <button type="button" className="button primary" disabled={!f.title.trim() || !f.slug} onClick={() => onSave({ slug: f.slug, title: f.title.trim(), description: f.description, items: f.items.filter(i => i.slug || i.title?.trim()), sort_order: f.sort_order, home_featured: Boolean(f.home_featured) })}>Lưu loạt bài</button>
    </div>
  </div>
}
