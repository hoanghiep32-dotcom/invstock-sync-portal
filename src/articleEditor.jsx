// Admin · Soạn bài viết: viết mới hoặc sửa bài trong /bai-viet, xem trước song song đúng như người đọc thấy.
// Lưu qua lib-articles (action save, upload_image, publish); mỗi lần lưu nội dung đổi đều có lịch sử (lib_article_revisions).
// Bản đang gõ được giữ tạm trong trình duyệt, nên lỡ đóng tab vẫn khôi phục được.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'
import { ArticleView } from './articles.jsx'
import { narrativeSections, CALLOUTS } from './narrative.jsx'
import { slugify } from './articleImport.js'
import { ImageDialog, GroupDialog, ImagePanel, CheckPanel, Modal } from './articleEditorTools.jsx'
import { checkArticle, countIssues } from './articleChecks.js'
import { scanImages, newGroupText, singleImageText, GROUP_KINDS, GROUP_LIMITS } from './mdImages.js'
import { uploadWithVariants } from './mediaLib.js'
import { MediaLibrary } from './mediaAdmin.jsx'
import { useAssist, PreviewFrame, syncPreview, loadTickers } from './articleEditorAssist.jsx'
import { GlossaryProvider, useGlossaryTerms } from './glossary.jsx'
import { DiffView, lineDiff } from './narrativesAdmin.jsx'
import { TableDialog, tableAt, looksTabular, parseTsv, fromRows } from './tableEditor.jsx'
import { ChipInput } from './chipInput.jsx'
import { SeoPanel, ScheduleDialog, whenVi } from './articleSeo.jsx'
import './articles.css'

const FN = `${SUPABASE_URL}/functions/v1/lib-articles`
const DRAFT_KEY = slug => `invstock_article_draft_v1:${slug || 'moi'}`
const PREFS_KEY = 'invstock_article_editor_prefs_v1'
const STATUS = { draft: ['Nháp', 'warn'], published: ['Đang xuất bản', 'ok'], unpublished: ['Đã gỡ xuống', 'bad'] }
const today = () => new Date().toISOString().slice(0, 10)
const EMPTY = { slug: '', title: '', excerpt: '', body_md: '', cover_image: '', cover_alt: '', cover_focus: '', seo_title: '', seo_description: '', share_image: '', noindex: false, categories: [], tags: [], tickers: [], author: '', visibility: 'public', written_at: today(), featured: false }
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null') } catch { return null } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* bộ nhớ trình duyệt bị chặn: bỏ qua */ } },
  del(k) { try { localStorage.removeItem(k) } catch { /* như trên */ } }
}
const slugFromHash = () => { const m = /^#viet-bai\/([a-z0-9-]+)$/.exec(window.location.hash); return m ? m[1] : '' }
const when = v => new Date(v).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export default function ArticleEditor({ session }) {
  const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}` }
  const call = async body => {
    const res = await fetch(FN, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
    return { ok: res.ok && data.success, status: res.status, data }
  }
  const [lists, setLists] = useState({ articles: [], categories: [], series: [], error: '' })
  const loadLists = async () => {
    try {
      const res = await fetch(`${FN}?action=admin_list`, { headers })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`)
      setLists({ articles: data.articles || [], categories: data.categories || [], series: data.series || [], error: '' })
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
      <a className="button subtle" href="#bai-viet">← Danh sách bài viết</a>
      <label className="ed-open"><span>Mở bài khác</span>
        <select value={slugOpen} onChange={e => open(e.target.value)}>
          <option value="">— Bài mới —</option>
          {lists.articles.map(a => <option key={a.slug} value={a.slug}>{a.title}{a.status !== 'published' ? ` (${STATUS[a.status]?.[0] || a.status})` : ''}</option>)}
        </select></label>
      <button className="button secondary" type="button" onClick={() => open('')}>+ Bài mới</button>
    </div>
    {lists.error && <div className="error">Không tải được danh sách bài ({lists.error}).</div>}
    <GlossaryProvider>
      <Editor key={slugOpen || 'new'} slug={slugOpen} headers={headers} call={call} categories={lists.categories} series={lists.series} articles={lists.articles}
        existing={lists.articles.map(x => x.slug)} allSlugs={lists.articles.filter(x => x.status === 'published').map(x => x.slug)}
        onSaved={(a, created) => { loadLists(); if (created) open(a.slug) }} />
    </GlossaryProvider>
  </section>
}

function Editor({ slug, headers, call, categories, series, articles, existing, allSlugs, onSaved }) {
  const [a, setA] = useState(slug ? null : { ...EMPTY })
  const [server, setServer] = useState(null) // bài như đang lưu trên máy chủ
  const [variants, setVariants] = useState({})
  const [revisions, setRevisions] = useState([])
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState('')
  const prefs = useMemo(() => ({ mode: 'split', device: 'desk', theme: 'auto', follow: true, ...(store.get(PREFS_KEY) || {}) }), [])
  const [mode, setMode] = useState(prefs.mode) // split | write | preview
  const [device, setDevice] = useState(prefs.device) // desk | phone
  const [theme, setTheme] = useState(prefs.theme) // auto | light | dark
  const [follow, setFollow] = useState(prefs.follow) // cuộn song song theo con trỏ
  const [focus, setFocus] = useState(false) // viết toàn màn hình
  useEffect(() => { store.set(PREFS_KEY, { mode, device, theme, follow }) }, [mode, device, theme, follow])
  const [restore, setRestore] = useState(null)
  const [slugTouched, setSlugTouched] = useState(Boolean(slug))
  const bodyRef = useRef(null), previewBox = useRef(null), frameRoot = useRef(null)
  const imgFile = useRef(null), blockFile = useRef(null), blockKind = useRef('gallery')
  const say = (tone, text) => setMsg({ tone, text })
  const [panel, setPanel] = useState(false) // danh sách "Ảnh trong bài"
  const [imgEdit, setImgEdit] = useState(null) // chỉ số ảnh đang sửa
  const [groupEdit, setGroupEdit] = useState(null)
  const [checkOpen, setCheckOpen] = useState(null) // null | 'view' | 'publish'
  const [libOpen, setLibOpen] = useState(false) // false | true (chèn vào bài) | 'share' (ảnh chia sẻ)
  const [tableEdit, setTableEdit] = useState(null) // B5: bảng / biểu đồ đang sửa
  const [schedOpen, setSchedOpen] = useState(false)
  const [schedPending, setSchedPending] = useState(null)
  const [revView, setRevView] = useState(null) // { rev, loading }
  const [sizeWarn, setSizeWarn] = useState([])
  const seriesNow = useMemo(() => series.find(s => (s.items || []).some(i => i.slug && i.slug === (slug || a?.slug))) || null, [series, slug, a?.slug])
  const [seriesSel, setSeriesSel] = useState(null) // null = chưa đổi
  const seriesPick = seriesSel ?? seriesNow?.slug ?? ''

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
      const { variants: vv, ...x } = d.article
      const loaded = { ...EMPTY, ...x, excerpt: x.excerpt || '', cover_image: x.cover_image || '', cover_alt: x.cover_alt || '', cover_focus: x.cover_focus || '', author: x.author || '', seo_title: x.seo_title || '', seo_description: x.seo_description || '', share_image: x.share_image || '', noindex: Boolean(x.noindex),
        written_at: x.written_at ? x.written_at.slice(0, 10) : '', categories: x.categories || [], tags: x.tags || [], tickers: x.tickers || [] }
      setA(loaded); setServer(loaded); setRevisions(d.revisions || []); setVariants(vv || {})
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

  const dirty = useMemo(() => a && (JSON.stringify(a) !== JSON.stringify(server || EMPTY) || (seriesSel !== null && seriesSel !== (seriesNow?.slug || ''))), [a, server, seriesSel, seriesNow])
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

  // Loạt bài: thêm bài vào cuối loạt đã chọn (máy chủ tự bỏ bài khỏi loạt cũ), hoặc bỏ khỏi loạt.
  const saveSeries = async articleSlug => {
    if (seriesSel === null || seriesSel === (seriesNow?.slug || '')) return ''
    const target = series.find(s => s.slug === seriesSel)
    const r = target
      ? await call({ action: 'series_save', series: { ...target, items: [...(target.items || []).filter(i => i.slug !== articleSlug), { slug: articleSlug }] } })
      : await call({ action: 'series_save', series: { ...seriesNow, items: (seriesNow.items || []).filter(i => i.slug !== articleSlug) } })
    if (!r.ok) return ` Chưa đổi được loạt bài (${r.data.error}).`
    setSeriesSel(null)
    return target ? ` Đã thêm vào loạt “${target.title}”.` : ' Đã bỏ khỏi loạt bài.'
  }

  // Lưu: giữ nguyên ảnh và nguồn đã có của bài (máy chủ ghi đè các trường gửi lên).
  const save = async ({ publish = false, checked = false, scheduleAt = '' } = {}) => {
    if ((publish || scheduleAt) && !checked && a.status !== 'published' && countIssues(checkArticle(a, { slugs: allSlugs })) > 0) { setSchedPending(scheduleAt || null); setCheckOpen('publish'); return }
    if (!a.title.trim()) { say('error', 'Cần tiêu đề.'); return }
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(a.slug)) { say('error', 'Đường dẫn chỉ gồm chữ thường không dấu, số và dấu gạch ngang.'); return }
    if (!a.body_md.trim()) { say('error', 'Bài chưa có nội dung.'); return }
    if (!slug && existing.includes(a.slug)) { say('error', `Đã có bài với đường dẫn /bai-viet/${a.slug}. Đổi đường dẫn khác.`); return }
    setBusy(publish ? 'publish' : scheduleAt ? 'schedule' : 'save'); setMsg(null)
    const article = { ...a, written_at: a.written_at || null, images: server?.images || [], source: server?.source || { editor: 'admin' }, kind: server?.kind || 'post' }
    const r = await call({ action: 'save', article })
    if (!r.ok) { setBusy(''); say('error', `Chưa lưu: ${r.data.error === 'unknown_categories' ? `chuyên mục không tồn tại (${(r.data.details || []).join(', ')})` : r.data.error}`); return }
    let saved = r.data.article
    if (publish && saved.status !== 'published') {
      const p = await call({ action: 'publish', slug: saved.slug })
      if (!p.ok) { setBusy(''); say('error', `Đã lưu nhưng chưa xuất bản: ${p.data.error}`); return }
      saved = p.data.article
    }
    if (scheduleAt) {
      const sc = await call({ action: 'schedule', slug: saved.slug, at: scheduleAt })
      if (!sc.ok) { setBusy(''); say('error', `Đã lưu nhưng chưa hẹn giờ được: ${{ time_in_past: 'giờ hẹn đã qua', already_published: 'bài đã xuất bản' }[sc.data.error] || sc.data.error}`); return }
      saved = sc.data.article
      setSchedOpen(false)
    }
    const seriesNote = await saveSeries(saved.slug)
    const next = { ...a, status: saved.status, scheduled_at: saved.scheduled_at ?? null, published_at: saved.published_at, first_published_at: saved.first_published_at, updated_at: saved.updated_at, body_sha256: saved.body_sha256 }
    setA(next); setServer(next); store.del(DRAFT_KEY(slug)); store.del(DRAFT_KEY(''))
    if (r.data.changed) setRevisions(rs => [{ revision_id: `new-${Date.now()}`, title: a.title, body_sha256: saved.body_sha256, saved_at: new Date().toISOString(), fresh: true }, ...rs])
    setBusy('')
    say('ok', scheduleAt ? `Đã lưu và hẹn giờ: bài tự xuất bản vào ${whenVi(saved.scheduled_at)}.${seriesNote}` : (saved.status === 'published'
      ? (publish && server?.status !== 'published' ? `Đã xuất bản tại /bai-viet/${saved.slug}.` : `Đã lưu. Bài đang xuất bản nên người đọc thấy ngay bản mới${r.data.changed ? ' (có ghi lịch sử)' : ''}.`)
      : `Đã lưu nháp${r.data.changed ? ' (có ghi lịch sử)' : ''}. ${saved.scheduled_at ? `Bài sẽ tự xuất bản vào ${whenVi(saved.scheduled_at)}.` : 'Người đọc chưa thấy bài.'}`) + seriesNote)
    onSaved(saved, r.data.created)
  }
  useEffect(() => {
    const onKey = e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (a && !busy) save() }
      else if (e.key === 'Escape' && focus && !document.querySelector('.edt-modal-wrap, .eda-pop, .eda-article')) leaveFocus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Chèn vào vị trí con trỏ. Tính trên nội dung mới nhất (ảnh tải lâu mà vẫn gõ tiếp thì không mất chữ).
  const insert = (before, after = '', placeholder = '') => {
    const el = bodyRef.current
    const s0 = el ? el.selectionStart : null, e0 = el ? el.selectionEnd : null
    const caret = []
    setA(prev => {
      const v = prev.body_md, s = s0 ?? v.length, e = e0 ?? v.length
      const sel = v.slice(s, e) || placeholder
      caret[0] = s + before.length; caret[1] = s + before.length + sel.length
      return { ...prev, body_md: v.slice(0, s) + before + sel + after + v.slice(e) }
    })
    requestAnimationFrame(() => { if (el && caret.length) { el.focus(); el.selectionStart = caret[0]; el.selectionEnd = caret[1] } })
  }
  const linePrefix = prefix => {
    const el = bodyRef.current
    const s = el ? el.selectionStart : null
    setA(prev => { const v = prev.body_md, p = s ?? v.length, start = v.lastIndexOf('\n', p - 1) + 1; return { ...prev, body_md: v.slice(0, start) + prefix + v.slice(start) } })
  }

  // Ảnh: tải lên thư mục của bài (kèm bản nhỏ 800 / 1.600 px) rồi chèn vào vị trí con trỏ.
  const uploadImage = async (file, meta) => {
    if (!a.slug) { say('error', 'Đặt tiêu đề (hoặc đường dẫn) trước khi chèn ảnh.'); return null }
    const r = await uploadWithVariants(call, a.slug, file, meta)
    if (r.error) { say('error', `Chưa tải được ảnh: ${r.error}`); return null }
    return r.url
  }
  const altOf = f => f.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').replace(/^\d+\s+/, '').trim()
  // Một ảnh: chèn ảnh + dòng chú thích. Nhiều ảnh cùng lúc: chèn thành gallery (hoặc kiểu khối đã chọn).
  const pickImage = async (files, asCover = false, kind = '') => {
    const imgs = [...(files || [])].filter(x => /^image\//.test(x.type))
    if (!imgs.length) return
    if (kind && GROUP_LIMITS[kind] && (imgs.length < GROUP_LIMITS[kind][0] || imgs.length > GROUP_LIMITS[kind][1])) {
      const [lo, hi] = GROUP_LIMITS[kind]
      say('error', `${GROUP_KINDS[kind]} cần ${lo === hi ? lo : `${lo} đến ${hi}`} ảnh; bạn đã chọn ${imgs.length}.`); return
    }
    if (asCover) {
      setBusy('image'); const url = await uploadImage(imgs[0]); setBusy('')
      if (url) set({ cover_image: url, cover_focus: '' })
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
    if (done.length > 1 || kind) say('ok', `Đã chèn ${done.length} ảnh thành ${GROUP_KINDS[kind || 'gallery'].split(' (')[0].toLowerCase()}. Mở "Ảnh trong bài" để thêm chú thích và đổi cài đặt.`)
  }
  const pickBlock = kind => { blockKind.current = kind; blockFile.current?.click() }
  const fromLibrary = (items, kind) => {
    setLibOpen(false)
    if (!items.length) return
    if (!kind) insert(items[0].caption ? singleImageText(items[0]) : `${singleImageText(items[0]).trimEnd()}\n*`, items[0].caption ? '' : '*\n', items[0].caption ? '' : 'Chú thích ảnh')
    else insert(newGroupText(kind, items), '', '')
    say('ok', `Đã chèn ${items.length} ảnh từ thư viện${kind ? ` thành ${GROUP_KINDS[kind].split(' (')[0].toLowerCase()}` : ''}.`)
  }
  const setMd = body_md => set({ body_md })
  const clearSchedule = async () => {
    setBusy('schedule')
    const r = await call({ action: 'schedule', slug: a.slug, at: null })
    setBusy('')
    if (!r.ok) { say('error', `Chưa bỏ được hẹn giờ: ${r.data.error}`); return }
    setA(p => ({ ...p, scheduled_at: null })); setServer(p => p && ({ ...p, scheduled_at: null })); setSchedOpen(false)
    say('ok', 'Đã bỏ hẹn giờ. Bài vẫn là nháp.')
  }
  const uploadShare = async file => {
    if (!file) return
    setBusy('share'); const url = await uploadImage(file); setBusy('')
    if (url) set({ share_image: url })
  }

  // B5. Bảng theo ô: con trỏ đang trong bảng (hoặc biểu đồ) thì sửa bảng đó, không thì chèn bảng mới.
  const openTable = (asChart = false) => {
    const el = bodyRef.current, md = el ? el.value : '', pos = el ? el.selectionStart : md.length
    const hit = tableAt(md, pos)
    const blank = { type: 'cot', title: '', unit: '' }
    setTableEdit(hit ? { ...hit, chart: hit.chart || (asChart ? blank : null) } : { at: pos, chart: asChart ? blank : null })
  }
  const putBlock = (te, text) => setA(prev => {
    const v = prev.body_md
    if (te.start != null) return { ...prev, body_md: v.slice(0, te.start) + text + v.slice(te.end) }
    const pre = v.slice(0, te.at), post = v.slice(te.at)
    const lead = !pre.trim() ? '' : pre.endsWith('\n\n') ? '' : pre.endsWith('\n') ? '\n' : '\n\n'
    const trail = post.startsWith('\n\n') ? '' : post.startsWith('\n') ? '\n' : '\n\n'
    return { ...prev, body_md: pre + lead + text + trail + post }
  })
  const block = (open, placeholder) => insert(`\n${open}\n`, '\n:::\n', placeholder)
  const footnote = () => {
    const el = bodyRef.current, pos0 = el ? el.selectionEnd : null
    let n = 1
    setA(prev => {
      const v = prev.body_md, pos = pos0 ?? v.length
      const nums = [...v.matchAll(/\[\^(\d+)\]/g)].map(m => +m[1])
      n = (nums.length ? Math.max(...nums) : 0) + 1
      return { ...prev, body_md: `${v.slice(0, pos)}[^${n}]${v.slice(pos).replace(/\s*$/, '')}\n\n[^${n}]: Nguồn: ` + '\n' }
    })
    setTimeout(() => say('ok', `Đã thêm chú thích [^${n}]. Gõ nội dung nguồn ở dòng "[^${n}]: …" cuối bài.`), 0)
  }

  // B3. Gợi ý khi gõ: @mã, [[thuật ngữ]], thanh lệnh "/".
  const glossary = useGlossaryTerms()
  const [tickers, setTickers] = useState([])
  useEffect(() => { let on = true; loadTickers().then(t => on && setTickers(t)); return () => { on = false } }, [])
  const sources = useMemo(() => {
    const known = new Map(tickers.map(t => [t.code, t]))
    articles.forEach(x => (x.tickers || []).forEach(t => { if (!known.has(t)) known.set(t, { code: t, name: 'có trong bài viết' }) }))
    return {
      tickers: [...known.values()].sort((p, q) => p.code.localeCompare(q.code)),
      terms: (glossary.terms || []).map(t => ({ term: t.term, slug: t.slug, short: t.short_def, aliases: t.aliases })),
      articles: articles.filter(x => x.slug !== a?.slug).map(x => ({ slug: x.slug, title: x.title, status: x.status }))
    }
  }, [tickers, glossary.terms, articles, a?.slug])
  const tagSuggestions = useMemo(() => {
    const n = new Map()
    articles.forEach(x => (x.tags || []).forEach(t => { const k = String(t).trim(); if (k) n.set(k, (n.get(k) || 0) + 1) }))
    return [...n].sort((p, q) => q[1] - p[1] || p[0].localeCompare(q[0], 'vi')).map(([value, c]) => ({ value, hint: `${c} bài` }))
  }, [articles])
  const tickerSuggestions = useMemo(() => sources.tickers.map(t => ({ value: t.code, hint: t.name })), [sources.tickers])
  const commands = useMemo(() => [
    { key: 'h2', label: 'Tiêu đề mục', hint: '## Tiêu đề', keywords: 'heading h2', text: '## ' },
    { key: 'h3', label: 'Tiêu đề nhỏ', hint: '### Tiêu đề', keywords: 'heading h3', text: '### ' },
    { key: 'anh', label: 'Ảnh', hint: 'tải ảnh từ máy', keywords: 'image hinh', run: () => imgFile.current?.click() },
    { key: 'thu-vien', label: 'Ảnh từ thư viện', hint: 'dùng lại ảnh đã tải', keywords: 'image library media', run: () => setLibOpen(true) },
    ...Object.entries(GROUP_KINDS).map(([k, l]) => ({ key: `k-${k}`, label: l.split(' (')[0], hint: l.includes('(') ? l.slice(l.indexOf('(') + 1, -1) : '', keywords: `${k} anh`, run: () => pickBlock(k) })),
    ...Object.entries(CALLOUTS).map(([k, l]) => ({ key: `c-${k}`, label: `Hộp ${l.toLowerCase()}`, hint: 'hộp ghi chú màu', keywords: `ghi chu callout ${k}`, text: `:::ghi-chu ${k}\nNội dung ghi chú\n:::\n`, select: [`:::ghi-chu ${k}\n`.length, `:::ghi-chu ${k}\nNội dung ghi chú`.length] })),
    { key: 'noi-bat', label: 'Trích dẫn nổi bật', hint: 'chữ to giữa bài', keywords: 'pull quote', text: ':::noi-bat\nCâu trích dẫn nổi bật\n\n— Tên người nói\n:::\n', select: [11, 31] },
    { key: 'thu-gon', label: 'Mục thu gọn', hint: 'người đọc bấm để mở', keywords: 'toggle an', text: ':::thu-gon Tiêu đề mục thu gọn\nNội dung chi tiết\n:::\n', select: [11, 31] },
    { key: 'bang', label: 'Bảng', hint: 'sửa theo ô, dán từ Excel', keywords: 'table excel', run: () => openTable() },
    { key: 'bieu-do', label: 'Biểu đồ', hint: 'cột, đường… từ bảng số', keywords: 'chart bieu do do thi', run: () => openTable(true) },
    { key: 'dong-thoi-gian', label: 'Dòng thời gian', hint: 'năm: sự kiện', keywords: 'timeline moc', text: ':::dong-thoi-gian Tiêu đề dòng thời gian\n- 1945: Sự kiện\n- 1950: Sự kiện\n:::\n', select: [18, 40] },
    { key: 'list', label: 'Danh sách', hint: '- mục', keywords: 'list gach dau dong', text: '- ' },
    { key: 'quote', label: 'Trích dẫn', hint: '> đoạn trích', keywords: 'quote', text: '> ' },
    { key: 'nguon', label: 'Chú thích nguồn [1]', hint: 'gom cuối bài', keywords: 'footnote nguon', run: footnote },
    { key: 'link-bai', label: 'Link tới bài viết', hint: 'chọn bài', keywords: 'link lien ket bai' },
    { key: 'ma', label: 'Mã cổ phiếu', hint: 'gõ @ rồi mã', keywords: 'ticker co phieu', text: '@' },
    { key: 'thuat-ngu', label: 'Thuật ngữ', hint: 'gõ [[ rồi tên', keywords: 'term glossary', text: '[[' },
    { key: 'hr', label: 'Đường kẻ ngang', hint: '---', keywords: 'divider', text: '---\n' }
  ], []) // eslint-disable-line react-hooks/exhaustive-deps
  const assist = useAssist({ ref: bodyRef, value: a?.body_md || '', setValue: setMd, sources, commands })

  // C2. Cuộn song song: khung xem trước đi theo dòng đang soạn.
  const syncRaf = useRef(0)
  const scroller = () => frameRoot.current && frameRoot.current.ownerDocument !== document ? frameRoot.current.ownerDocument.scrollingElement : previewBox.current
  const sync = (byScroll = false) => {
    if (!follow || mode !== 'split' || !bodyRef.current) return
    cancelAnimationFrame(syncRaf.current)
    syncRaf.current = requestAnimationFrame(() => {
      const el = bodyRef.current
      if (!el) return
      const total = el.value.split('\n').length
      const line = byScroll ? Math.round((el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight)) * total)
        : el.value.slice(0, el.selectionStart).split('\n').length - 1
      syncPreview(scroller(), frameRoot.current, el.value, line)
    })
  }
  const enterFocus = () => { setFocus(true); setMode(m => m === 'preview' ? 'split' : m); document.documentElement.requestFullscreen?.().catch(() => {}) }
  const leaveFocus = () => { setFocus(false); if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}) }
  useEffect(() => {
    const on = () => { if (!document.fullscreenElement) setFocus(false) }
    document.addEventListener('fullscreenchange', on)
    return () => document.removeEventListener('fullscreenchange', on)
  }, [])
  useEffect(() => { document.body.classList.toggle('ed-focus-on', focus); return () => document.body.classList.remove('ed-focus-on') }, [focus])

  // C3. Xem một lần lưu: so với bản đang soạn, khôi phục vào ô soạn.
  const openRevision = async r => {
    setRevView({ r, loading: true })
    try {
      const res = await fetch(`${FN}?action=admin_revision&id=${r.revision_id}`, { headers })
      const d = await res.json().catch(() => ({}))
      if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`)
      setRevView({ r, rev: d.revision })
    } catch (e) { setRevView(null); say('error', `Không mở được lần lưu này: ${e.message}`) }
  }
  const restoreRevision = rev => {
    if (dirty && !window.confirm('Ô soạn đang có thay đổi chưa lưu. Thay bằng nội dung lần lưu này?')) return
    set({ title: rev.title, body_md: rev.body_md })
    setRevView(null)
    say('ok', `Đã đưa nội dung lần lưu ${when(rev.saved_at)} vào ô soạn. Bấm Lưu để ghi lại; nội dung hiện tại vẫn còn trong lịch sử.`)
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
      const big = rs.filter(([u, n]) => n > 1_000_000 && !variants[u])
      setSizeWarn(big.length ? [{ level: 'warn', text: `${big.length} ảnh nặng trên 1 MB chưa có bản nhỏ (lớn nhất ${(Math.max(...big.map(x => x[1])) / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MB): điện thoại tải chậm. Mở Admin › Thư viện ảnh, bấm "Tạo bản nhỏ".` }] : [])
    })
    return () => { on = false }
  }, [checkOpen]) // eslint-disable-line react-hooks/exhaustive-deps

  // Loạt bài trong khung xem trước (theo lựa chọn hiện tại, kể cả khi chưa lưu).
  const previewSeries = useMemo(() => {
    const s = series.find(x => x.slug === seriesPick)
    if (!s || !a) return null
    const items = (s.items || []).filter(i => i.slug !== a.slug)
    const at = (s.items || []).findIndex(i => i.slug === a.slug)
    items.splice(at >= 0 ? at : items.length, 0, { slug: a.slug })
    const by = new Map(articles.map(x => [x.slug, x]))
    return { ...s, items: items.map(i => i.slug ? (i.slug === a.slug ? { slug: a.slug, title: a.title || 'Bài đang soạn', current: true } : by.get(i.slug) ? { slug: i.slug, title: by.get(i.slug).title } : null) : { title: i.title, planned: true }).filter(Boolean) }
  }, [series, seriesPick, articles, a])

  if (!a) return <p className="muted">Đang mở bài…</p>
  const cats = Object.fromEntries(categories.map(c => [c.slug, c]))
  const words = a.body_md.split(/\s+/).filter(Boolean).length
  const preview = { ...a, words, reading_minutes: Math.max(1, Math.round(words / 220)), variants, series: previewSeries }
  const sections = narrativeSections(a.body_md)
  const st = STATUS[a.status] || ['Chưa lưu', '']
  const curSha = server?.body_sha256

  return <div className={`ed ed-mode-${mode}${focus ? ' ed-focus' : ''}`}>
    <div className="ed-bar">
      <span className={`pill ${st[1]}`}>{st[0]}</span>
      {a.scheduled_at && a.status !== 'published' && <button type="button" className="pill info ed-sched-pill" onClick={() => setSchedOpen(true)} title="Đổi hoặc bỏ giờ hẹn">⏰ Hẹn đăng {whenVi(a.scheduled_at)}</button>}
      {dirty && <span className="ed-dirty">Có thay đổi chưa lưu</span>}
      <button type="button" className={`ed-check-btn${countIssues(checks) ? ' has' : ''}`} onClick={() => setCheckOpen('view')} title="Kiểm tra trước khi xuất bản">
        {countIssues(checks) ? `Kiểm tra · ${countIssues(checks)} lưu ý` : 'Kiểm tra · ổn'}</button>
      <span className="ed-modes" role="group" aria-label="Kiểu xem">
        {[['write', 'Soạn'], ['split', 'Song song'], ['preview', 'Xem trước']].map(([k, l]) => <button key={k} type="button" className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{l}</button>)}
      </span>
      <button type="button" className={`ed-focus-btn${focus ? ' on' : ''}`} onClick={() => focus ? leaveFocus() : enterFocus()} title={focus ? 'Thoát toàn màn hình (Esc)' : 'Viết toàn màn hình, ẩn menu admin'} aria-label={focus ? 'Thoát toàn màn hình' : 'Viết toàn màn hình'}>{focus ? '⤡ Thoát' : '⤢'}</button>
      <span className="ed-actions">
        <button className="button secondary" type="button" disabled={!!busy} onClick={() => save()} title="Ctrl/⌘ S">{busy === 'save' ? 'Đang lưu…' : a.status === 'published' ? 'Lưu và cập nhật' : 'Lưu nháp'}</button>
        {a.status !== 'published' && <button className={`ed-focus-btn${a.scheduled_at ? ' on' : ''}`} type="button" disabled={!!busy} onClick={() => setSchedOpen(true)} title={a.scheduled_at ? 'Đổi hoặc bỏ giờ hẹn' : 'Hẹn giờ: tự xuất bản vào giờ chọn'} aria-label="Hẹn giờ xuất bản">⏰ Hẹn giờ</button>}
        {a.status !== 'published' && <button className="button primary" type="button" disabled={!!busy} onClick={() => save({ publish: true })}>{busy === 'publish' ? 'Đang xuất bản…' : 'Lưu và xuất bản'}</button>}
        {a.status === 'published' && <a className="button ed-open-site" href={`/bai-viet/${a.slug}`} target="_blank" rel="noreferrer" title="Mở bài trên website (tab mới)">Mở bài ↗</a>}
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
          <summary>Thông tin bài: chuyên mục, loạt bài, thẻ, mã cổ phiếu, ảnh đại diện, phạm vi</summary>
          <div className="ed-field"><span>Chuyên mục</span><div className="ed-cats">{categories.length ? categories.map(c => {
            const on = a.categories.includes(c.slug)
            return <button key={c.slug} type="button" className={on ? 'on' : ''} style={on && c.color ? { background: c.color, borderColor: c.color } : undefined}
              onClick={() => set({ categories: on ? a.categories.filter(x => x !== c.slug) : [...a.categories, c.slug] })}>{c.name}</button>
          }) : <small className="muted">Chưa có chuyên mục. Tạo ở Danh sách bài viết.</small>}</div></div>
          <SeriesField series={series} value={seriesPick} onChange={v => setSeriesSel(v)} preview={previewSeries} />
          <div className="ed-field"><span>Thẻ</span>
            <ChipInput label="Thẻ" value={a.tags} onChange={v => set({ tags: v })} suggestions={tagSuggestions} placeholder="Gõ thẻ rồi nhấn dấu phẩy hoặc Enter, vd: lãi suất, Nhật Bản" />
            <small className="muted">Dấu phẩy hoặc Enter để tạo thẻ (dấu cách giữ lại vì thẻ có thể nhiều chữ như "lãi suất"). Gõ vài chữ sẽ hiện thẻ đã có để chọn.</small></div>
          <div className="ed-field"><span>Mã cổ phiếu</span>
            <ChipInput label="Mã cổ phiếu" upper splitOnSpace value={a.tickers} onChange={v => set({ tickers: v })} suggestions={tickerSuggestions} placeholder="HPG, FPT"
              validate={t => /^[A-Z0-9]{2,10}$/.test(t)} invalidHint="mã chỉ gồm 2–10 chữ cái hoặc số" />
            <small className="muted">Dấu cách, dấu phẩy hoặc Enter để tách mã. Bài sẽ hiện ở mục "Bài viết về mã" trên hồ sơ cổ phiếu. Trong thân bài gõ @HPG để thành link tới hồ sơ mã.</small></div>
          <div className="ed-row">
            <label className="ed-field"><span>Tác giả</span><input value={a.author} onChange={e => set({ author: e.target.value })} /></label>
            <label className="ed-field"><span>Ngày viết</span><input type="date" value={a.written_at || ''} onChange={e => set({ written_at: e.target.value })} /></label>
            <label className="ed-field"><span>Ai được đọc</span><select value={a.visibility} onChange={e => set({ visibility: e.target.value })}>
              <option value="public">Công khai</option><option value="members">Chỉ thành viên</option></select></label>
          </div>
          <div className="ed-field"><span>Ảnh đại diện</span>
            <div className="ed-cover">
              {a.cover_image ? <FocusPicker src={a.cover_image} focus={a.cover_focus} onChange={v => set({ cover_focus: v })} /> : <div className="ed-cover-empty">Chưa có ảnh</div>}
              <div className="ed-cover-side">
                <span className="ed-cover-btns"><label className="button subtle ed-file">{busy === 'image' ? 'Đang tải ảnh…' : a.cover_image ? 'Đổi ảnh' : 'Chọn ảnh'}<input type="file" accept="image/*" onChange={e => pickImage(e.target.files, true)} /></label>
                {a.cover_image && <button className="btn-cancel" type="button" onClick={() => set({ cover_image: '', cover_focus: '' })}>Bỏ ảnh</button>}</span>
                <input value={a.cover_alt} onChange={e => set({ cover_alt: e.target.value })} placeholder="Mô tả ảnh / chú thích" />
              </div>
            </div>
            {a.cover_image && <CoverFrames src={a.cover_image} focus={a.cover_focus} title={a.title} onReset={() => set({ cover_focus: '' })} />}
          </div>
        </details>
        <details className="ed-meta ed-seo">
          <summary>Chia sẻ và Google: tiêu đề, mô tả, ảnh khi chia sẻ link{(a.seo_title || a.seo_description || a.share_image || a.noindex) ? ' · đã chỉnh' : ''}</summary>
          <SeoPanel a={a} set={set} origin={typeof window !== 'undefined' ? window.location.host : ''} onUpload={uploadShare} onLibrary={() => setLibOpen('share')} busy={busy} />
        </details>

        <div className="ed-tools" role="toolbar" aria-label="Định dạng">
          <button type="button" title="Tiêu đề mục" onClick={() => linePrefix('## ')}>H2</button>
          <button type="button" title="Tiêu đề nhỏ" onClick={() => linePrefix('### ')}>H3</button>
          <button type="button" title="In đậm" onClick={() => insert('**', '**', 'chữ đậm')}><b>B</b></button>
          <button type="button" title="In nghiêng" onClick={() => insert('*', '*', 'chữ nghiêng')}><i>I</i></button>
          <button type="button" title="Liên kết ra ngoài" onClick={() => insert('[', '](https://)', 'chữ liên kết')}>Link</button>
          <button type="button" title="Liên kết tới bài viết khác trên site" onClick={assist.openArticle}>Link bài</button>
          <button type="button" title="Trích dẫn" onClick={() => linePrefix('> ')}>❝</button>
          <button type="button" title="Danh sách" onClick={() => linePrefix('- ')}>• List</button>
          <button type="button" title="Chèn bảng, hoặc sửa bảng đang có con trỏ trong đó (sửa theo ô, dán từ Excel)" onClick={() => openTable()}>Bảng</button>
          <button type="button" title="Biểu đồ vẽ từ bảng số; con trỏ trong một bảng thì biến bảng đó thành biểu đồ" onClick={() => openTable(true)}>Biểu đồ</button>
          <span className="ed-sep" />
          <label className="ed-file" title="Chèn ảnh từ máy; chọn nhiều ảnh thì thành gallery (hoặc kéo thả / dán ảnh vào ô soạn)">Ảnh<input ref={imgFile} type="file" accept="image/*" multiple onChange={e => { pickImage(e.target.files); e.target.value = '' }} /></label>
          <button type="button" title="Chọn lại ảnh đã tải lên trước đây" onClick={() => setLibOpen(true)}>Thư viện</button>
          <select className="ed-callout" value="" aria-label="Chèn khối ảnh" title="Chọn kiểu khối rồi chọn ảnh từ máy" onChange={e => { if (e.target.value) pickBlock(e.target.value); e.target.value = '' }}>
            <option value="">Khối ảnh…</option>
            {Object.entries(GROUP_KINDS).map(([k, l]) => <option key={k} value={k}>{l.split(' (')[0]}</option>)}
          </select>
          <input ref={blockFile} type="file" accept="image/*" multiple hidden onChange={e => { pickImage(e.target.files, false, blockKind.current); e.target.value = '' }} />
          <button type="button" className={panel ? 'on' : ''} title="Danh sách ảnh: sửa chú thích, gom gallery / slider" onClick={() => setPanel(p => !p)}>Ảnh trong bài ({scanImages(a.body_md).units.length})</button>
          <span className="ed-sep" />
          <select className="ed-callout" value="" aria-label="Chèn hộp ghi chú" onChange={e => { if (e.target.value) block(`:::ghi-chu ${e.target.value}`, 'Nội dung ghi chú'); e.target.value = '' }}>
            <option value="">Hộp ghi chú…</option>
            {Object.entries(CALLOUTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <button type="button" title="Trích dẫn nổi bật chữ to giữa bài" onClick={() => block(':::noi-bat', 'Câu trích dẫn nổi bật\n\n— Tên người nói')}>Nổi bật</button>
          <button type="button" title="Mục thu gọn, người đọc bấm để mở" onClick={() => block(':::thu-gon Tiêu đề mục thu gọn', 'Nội dung chi tiết')}>Thu gọn</button>
          <button type="button" title="Chú thích nguồn đánh số [1], gom ở cuối bài" onClick={footnote}>Nguồn [1]</button>
          <span className="muted ed-count">{busy.startsWith('image') ? `Đang tải ảnh ${busy.slice(6)}…` : `${words.toLocaleString('vi-VN')} chữ · ~${preview.reading_minutes} phút đọc`}</span>
        </div>
        <div className="eda-wrap">
          <textarea ref={bodyRef} className="ed-body" value={a.body_md} onChange={e => { set({ body_md: e.target.value }); assist.refresh() }} spellCheck={false}
            placeholder={'Viết bằng Markdown. Gõ / ở đầu dòng để chèn khối (ảnh, gallery, hộp ghi chú…), @ để chèn mã cổ phiếu, [[ để chèn thuật ngữ.\n\nĐoạn mở đầu…\n\n## Tiêu đề mục\n\nNội dung, **in đậm**, *in nghiêng*.\n\nKéo thả hoặc dán ảnh vào đây để chèn.'}
            onKeyDown={e => { assist.onKeyDown(e) }}
            onKeyUp={e => { if (!['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(e.key) || !document.querySelector('.eda-pop')) assist.refresh(); sync() }}
            onClick={() => { assist.refresh(); sync() }} onScroll={() => { assist.close(); sync(true) }} onBlur={() => setTimeout(assist.close, 150)}
            onDragOver={e => e.preventDefault()} onDrop={e => { if (e.dataTransfer.files?.length) { e.preventDefault(); pickImage(e.dataTransfer.files) } }}
            onPaste={e => {
              if (e.clipboardData.files?.length) { e.preventDefault(); pickImage(e.clipboardData.files); return }
              const text = e.clipboardData.getData('text/plain')
              if (looksTabular(text)) { e.preventDefault(); setTableEdit({ at: e.currentTarget.selectionStart, table: fromRows(parseTsv(text)), chart: null, isNew: true }); say('ok', 'Đã nhận bảng dán từ bảng tính. Kiểm tra rồi bấm "Chèn vào bài".') }
            }} />
          {assist.popup}
          {assist.articleBox}
        </div>
        <p className="ed-hint muted">Gõ <kbd>/</kbd> ở đầu dòng để chèn khối · <kbd>@</kbd> mã cổ phiếu · <kbd>[[</kbd> thuật ngữ · <kbd>Ctrl/⌘ S</kbd> lưu</p>
        {revisions.length > 0 && <details className="ed-revs"><summary>Lịch sử lưu ({revisions.length} lần): so sánh, khôi phục</summary>
          <ul>{revisions.map((r, i) => <li key={r.revision_id || i}><span>{when(r.saved_at)}</span><b>{r.title}</b>
            {r.body_sha256 && r.body_sha256 === curSha && i === revisions.findIndex(x => x.body_sha256 === curSha) ? <small className="pill ok">đang dùng</small> : <small className="mono">…{String(r.body_sha256 || '').slice(-8)}</small>}
            {!r.fresh && <button type="button" className="edt-link" onClick={() => openRevision(r)}>So sánh / khôi phục</button>}</li>)}</ul>
        </details>}
      </div>
      <div className="ed-preview" ref={previewBox} aria-label="Xem trước như người đọc">
        <div className="ed-preview-flag">
          <span>Xem trước như người đọc · bấm vào ảnh để sửa</span>
          <span className="ed-pv-opts">
            <span className="ed-seg" role="group" aria-label="Thiết bị">{[['desk', 'Máy tính'], ['phone', 'Điện thoại']].map(([k, l]) => <button key={k} type="button" className={device === k ? 'on' : ''} onClick={() => setDevice(k)}>{l}</button>)}</span>
            <span className="ed-seg" role="group" aria-label="Giao diện">{[['auto', 'Tự động'], ['light', 'Sáng'], ['dark', 'Tối']].map(([k, l]) => <button key={k} type="button" className={theme === k ? 'on' : ''} onClick={() => setTheme(k)}>{l}</button>)}</span>
            {mode === 'split' && <label className="ed-follow" title="Khung xem trước tự cuộn tới đoạn đang soạn"><input type="checkbox" checked={follow} onChange={e => setFollow(e.target.checked)} /> Theo con trỏ</label>}
          </span>
        </div>
        <PreviewFrame device={device} theme={theme} frameRef={frameRoot}>
          <GlossaryProvider><div className="rl ar"><ArticleView a={preview} cats={cats} sections={sections} preview onImage={onPreviewImage} /></div></GlossaryProvider>
        </PreviewFrame>
      </div>
    </div>
    {panel && <ImagePanel md={a.body_md} setMd={setMd} title={a.title} onClose={() => setPanel(false)} onEdit={setImgEdit} onEditGroup={setGroupEdit} />}
    {imgEdit !== null && <ImageDialog key={imgEdit} md={a.body_md} index={imgEdit} setMd={setMd} title={a.title} onClose={() => setImgEdit(null)} onReplace={uploadImage} />}
    {groupEdit !== null && <GroupDialog key={`g${groupEdit}`} md={a.body_md} g={groupEdit} setMd={setMd} onClose={() => setGroupEdit(null)} />}
    {libOpen && <MediaLibrary headers={headers} call={call} picker onPick={libOpen === 'share' ? (items => { setLibOpen(false); if (items[0]) set({ share_image: items[0].url }) }) : fromLibrary} onClose={() => setLibOpen(false)} />}
    {tableEdit && <TableDialog key={`${tableEdit.start ?? tableEdit.at}-${Boolean(tableEdit.chart)}`} initial={tableEdit} onClose={() => setTableEdit(null)}
      onSave={text => { putBlock(tableEdit, text); setTableEdit(null) }}
      onDelete={tableEdit.start != null ? () => { putBlock(tableEdit, ''); setTableEdit(null) } : null} />}
    {schedOpen && <ScheduleDialog current={a.scheduled_at} busy={busy === 'schedule'} onClose={() => setSchedOpen(false)} onClear={clearSchedule} onSave={iso => save({ scheduleAt: iso })} />}
    {revView && <Modal title={`Lần lưu ${when(revView.r.saved_at)}`} onClose={() => setRevView(null)} wide>
      {revView.loading ? <p className="muted">Đang tải…</p> : <>
        {revView.rev.title !== a.title && <p className="muted">Tiêu đề lúc đó: <b>{revView.rev.title}</b></p>}
        {revView.rev.body_md === a.body_md ? <p className="edt-ok">Nội dung giống hệt bản đang soạn.</p>
          : <DiffView diff={lineDiff(revView.rev.body_md, a.body_md)} label="lần lưu này (dòng + là có trong bản đang soạn, dòng − chỉ có trong lần lưu này)" />}
        {revView.rev.meta?.note && <p className="muted">Ghi chú: {revView.rev.meta.note}</p>}
        <div className="edt-actions"><span />
          <button type="button" className="button secondary" onClick={() => setRevView(null)}>Đóng</button>
          {revView.rev.body_md !== a.body_md && <button type="button" className="button primary" onClick={() => restoreRevision(revView.rev)}>Khôi phục bản này vào ô soạn</button>}
        </div>
      </>}
    </Modal>}
    {checkOpen && <CheckPanel items={checks} sizes={sizeWarn} onClose={() => setCheckOpen(null)}
      onFix={x => { setA(prev => x.fix(prev)); say('ok', 'Đã sửa trong ô soạn. Bấm Lưu để ghi lại.') }}
      anywayLabel={schedPending ? 'Vẫn lưu và hẹn giờ' : undefined} onPublishAnyway={checkOpen === 'publish' ? () => { setCheckOpen(null); schedPending ? save({ scheduleAt: schedPending, checked: true }) : save({ publish: true, checked: true }) } : null} />}
  </div>
}

// ---------- B2. Chọn loạt bài cho bài đang soạn ----------
function SeriesField({ series, value, onChange, preview }) {
  const k = preview ? preview.items.findIndex(x => x.current) : -1
  return <label className="ed-field"><span>Loạt bài</span>
    <select value={value} onChange={e => onChange(e.target.value)}>
      <option value="">Không thuộc loạt nào</option>
      {series.map(s => <option key={s.slug} value={s.slug}>{s.title} ({(s.items || []).length} bài)</option>)}
    </select>
    <small className="muted">{preview ? `Bài ${k + 1}/${preview.items.length} trong loạt. Trang bài tự hiện vị trí, bài trước và bài sau. ` : ''}Tạo loạt mới và đổi thứ tự ở Danh sách bài viết › Loạt bài.</small>
  </label>
}

// ---------- A8. Điểm lấy nét ảnh đại diện + xem trước trong các khuôn ----------
const parseFocus = f => { const m = /^(\d{1,3})% (\d{1,3})%$/.exec(f || ''); return m ? [+m[1], +m[2]] : [50, 50] }
function FocusPicker({ src, focus, onChange }) {
  const [x, y] = parseFocus(focus)
  const at = e => {
    const r = e.currentTarget.getBoundingClientRect()
    const fx = Math.round(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)))
    const fy = Math.round(Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100)))
    onChange(`${fx}% ${fy}%`)
  }
  return <button type="button" className="ed-focus-pick" onClick={at} title="Bấm vào chỗ quan trọng nhất của ảnh (ví dụ khuôn mặt) để thẻ bài không cắt mất"
    onKeyDown={e => {
      const d = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[e.key]
      if (d) { e.preventDefault(); onChange(`${Math.min(100, Math.max(0, x + d[0]))}% ${Math.min(100, Math.max(0, y + d[1]))}%`) }
    }} aria-label={`Điểm lấy nét ${x}% ngang, ${y}% dọc. Bấm vào ảnh hoặc dùng phím mũi tên để đổi`}>
    <img src={src} alt="" draggable={false} />
    <span className="ed-focus-dot" style={{ left: `${x}%`, top: `${y}%` }} aria-hidden="true" />
  </button>
}
function CoverFrames({ src, focus, title, onReset }) {
  const pos = focus || '50% 50%'
  return <div className="ed-frames">
    <div className="ed-frames-head"><small className="muted">Bấm vào ảnh bên trái để đặt điểm lấy nét{focus ? ` (đang ở ${focus})` : ' (đang ở giữa ảnh)'}. Xem trước các khuôn:</small>
      {focus && <button type="button" className="edt-link" onClick={onReset}>Về giữa ảnh</button>}</div>
    <div className="ed-frames-row">
      <figure><div className="ed-frame r43"><img src={src} alt="" style={{ objectPosition: pos }} /></div><figcaption>Thẻ bài nhỏ</figcaption></figure>
      <figure><div className="ed-frame r169"><img src={src} alt="" style={{ objectPosition: pos }} /></div><figcaption>Thẻ lớn trang chủ</figcaption></figure>
      <figure><div className="ed-frame r191 share"><img src={src} alt="" /><span>{title || 'Tiêu đề bài'}</span></div><figcaption>Chia sẻ Facebook / Zalo (tự cắt giữa ảnh)</figcaption></figure>
    </div>
  </div>
}
