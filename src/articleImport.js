// Đọc thư mục bài viết (định dạng bản lưu trữ WordPress 2026-11-30, cũng là mẫu để soạn bài mới):
//   <thư mục bài>/bai-viet.md   front matter YAML + nội dung Markdown, ảnh trỏ tới anh/<số>-<tên>
//   <thư mục bài>/anh/00-anh-dai-dien.jpg, 01-….jpg, 02-…   ảnh theo thứ tự trong bài
// Một lần chọn có thể là một thư mục bài, thư mục 03-bai-viet, hoặc cả thư mục bản lưu (có 05-chuyen-muc-the.json).

export function slugify(text) {
  return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 110)
}

// YAML tối giản: khóa: giá trị, chuỗi có/không ngoặc, danh sách "- mục" hoặc [a, b], đối tượng lồng một cấp trong danh sách.
function scalar(v) {
  const t = v.trim()
  if (t === '' || t === '~' || t === 'null') return null
  if (t === 'true') return true
  if (t === 'false') return false
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t)
  if ((t.startsWith('"') && t.endsWith('"'))) { try { return JSON.parse(t) } catch { return t.slice(1, -1) } }
  if (t.startsWith("'") && t.endsWith("'")) return t.slice(1, -1).replace(/''/g, "'")
  if (t.startsWith('[') && t.endsWith(']')) {
    const inner = t.slice(1, -1).trim()
    if (!inner) return []
    try { return JSON.parse(t) } catch { /* dạng [a, b] không ngoặc kép */ }
    return inner.split(',').map(x => scalar(x))
  }
  return t
}

export function parseFrontMatter(text) {
  const src = String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n')
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(src)
  if (!m) return { meta: {}, body: src }
  const meta = {}
  const lines = m[1].split('\n')
  let key = null, list = null, item = null, block = null
  for (const raw of lines) {
    if (!raw.trim() || raw.trim().startsWith('#')) { if (block) block.push(''); continue }
    if (block && /^\s+/.test(raw)) { block.push(raw.replace(/^\s{2}/, '')); continue }
    if (block) { meta[key] = block.join('\n').trim(); block = null }
    const li = /^(\s*)-\s*(.*)$/.exec(raw)
    if (li && key && list) {
      const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(li[2])
      if (kv && !li[2].startsWith('"')) { item = { [kv[1]]: scalar(kv[2]) }; list.push(item) } else { item = null; list.push(scalar(li[2])) }
      continue
    }
    const sub = /^\s{2,}([A-Za-z_][\w-]*):\s*(.*)$/.exec(raw)
    if (sub && item) { item[sub[1]] = scalar(sub[2]); continue }
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(raw)
    if (kv) {
      key = kv[1]; item = null
      if (kv[2].trim() === '' ) { list = []; meta[key] = list; continue }
      if (/^[|>][-+]?$/.test(kv[2].trim())) { block = []; list = null; continue }
      list = null; meta[key] = scalar(kv[2])
    }
  }
  if (block) meta[key] = block.join('\n').trim()
  // Danh sách rỗng do khóa không có giá trị: để null.
  for (const k of Object.keys(meta)) if (Array.isArray(meta[k]) && !meta[k].length && !['categories', 'tags', 'images'].includes(k)) meta[k] = null
  return { meta, body: src.slice(m[0].length) }
}

const asList = v => Array.isArray(v) ? v.map(x => typeof x === 'object' && x ? (x.slug || x.name || '') : String(x ?? '')).filter(Boolean)
  : typeof v === 'string' && v.trim() ? v.split(/\s*[,;]\s*/).filter(Boolean) : []

// Gom các file đã chọn thành từng bài. files: FileList/File[] có webkitRelativePath.
export async function collectFolders(files) {
  const all = [...files].filter(f => !/(^|\/)\./.test(f.webkitRelativePath || f.name))
  const rel = f => f.webkitRelativePath || f.name
  const mds = all.filter(f => /(^|\/)bai-viet\.md$/i.test(rel(f)) || (/\.md$/i.test(rel(f)) && !/readme\.md$/i.test(rel(f)) && !rel(f).includes('/')))
  const catalog = all.find(f => /05-chuyen-muc-the\.json$/i.test(rel(f)))
  const posts = []
  for (const md of mds) {
    const dir = rel(md).includes('/') ? rel(md).slice(0, rel(md).lastIndexOf('/') + 1) : ''
    const images = new Map()
    for (const f of all) {
      const r = rel(f)
      if (dir && r.startsWith(dir) && r !== rel(md) && /\.(jpe?g|png|webp|gif|avif|svg|pdf)$/i.test(r)) images.set(r.slice(dir.length), f)
    }
    const text = await md.text()
    posts.push(buildPost({ text, dir, folder: dir.replace(/\/$/, '').split('/').pop() || md.name, images, filename: md.name }))
  }
  let categories = null, tagsCatalog = null
  if (catalog) {
    try {
      const j = JSON.parse(await catalog.text())
      categories = (j.categories || []).map(c => ({ slug: slugify(c.slug || c.name), name: c.name, parent: c.parent || c.parent_slug || null, description: c.description || '', count: c.count ?? null }))
      tagsCatalog = (j.tags || []).map(t => ({ slug: t.slug, name: t.name || t.slug, count: t.count }))
    } catch { /* bỏ qua file hỏng */ }
  }
  return { posts: posts.sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))), categories, tags: tagsCatalog }
}

const IMG_REF = /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g

export function buildPost({ text, dir = '', folder = '', images = new Map(), filename = '' }) {
  const { meta, body } = parseFrontMatter(text)
  let md = body.trim()
  let title = meta.title ? String(meta.title) : ''
  // Tiêu đề lấy từ front matter; nếu thân bài mở đầu bằng "# Tiêu đề" trùng thì bỏ dòng đó.
  const h1 = /^#\s+(.+)\n+/.exec(md)
  if (h1 && (!title || h1[1].trim() === title.trim())) { title = title || h1[1].trim(); md = md.slice(h1[0].length) }
  // Đường dẫn mới lấy theo tiêu đề tiếng Việt (nhiều bài WordPress còn slug tiếng Anh của bài mẫu); slug cũ vẫn được nhớ để đổi link.
  const oldSlug = meta.slug ? slugify(decodeURIComponentSafe(String(meta.slug))) : ''
  const slug = (meta.library_slug ? slugify(meta.library_slug) : '') || slugify(title) || oldSlug || slugify(folder)
  const clean = cleanBody(md)
  md = clean.md
  const refs = []
  const missing = []
  for (const m of md.matchAll(IMG_REF)) {
    const src = m[2]
    if (/^https?:\/\//i.test(src)) continue
    const key = src.replace(/^\.\//, '')
    if (!refs.includes(key)) { refs.push(key); if (!images.has(key)) missing.push(key) }
  }
  const featured = meta.featured_image || meta.featured || meta.cover || null
  let coverKey = null
  if (featured) {
    const f = String(typeof featured === 'object' ? featured.file || featured.path || '' : featured).replace(/^\.\//, '')
    coverKey = images.has(f) ? f : images.has(`anh/${f}`) ? `anh/${f}` : null
  }
  if (!coverKey) coverKey = [...images.keys()].find(k => /(^|\/)00-/.test(k)) || null
  // Ảnh đại diện đứng đầu thân bài thì bỏ (trang bài đã hiện ảnh đại diện ở trên).
  if (coverKey) {
    const first = /^\s*!\[[^\]]*\]\(\s*<?(?:\.\/)?([^)\s>]+)>?[^)]*\)\s*\n/.exec(md)
    if (first && first[1] === coverKey) md = md.slice(first[0].length)
  }
  const plain = md.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\]\([^)]*\)/g, ']')
  const vi = (plain.match(/[ăâđêôơưàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ]/gi) || []).length
  const words = plain.split(/\s+/).filter(w => /[\p{L}\d]/u.test(w)).length
  const status = String(meta.status || 'publish')
  const kind = String(meta.type || meta.kind || 'post') === 'page' ? 'page' : 'post'
  const tickers = asList(meta.tickers).map(t => t.toUpperCase()).filter(t => /^[A-Z0-9]{2,10}$/.test(t))
  return {
    key: dir || filename, folder, filename, slug, title, md, meta, images, refs, missing, coverKey,
    excerpt: meta.excerpt ? String(meta.excerpt).replace(/\s+/g, ' ').trim() : autoExcerpt(md),
    categories: asList(meta.categories).map(slugify), categoryNames: asList(meta.categories),
    tags: asList(meta.tags), tickers, author: meta.author || meta.author_display_name || null,
    date: meta.date || meta.post_date || null, kind, wpStatus: status,
    wpId: meta.id ?? meta.wp_id ?? null, originalUrl: meta.original_url || meta.link || null, oldSlug,
    words, looksDemo: words > 80 && vi / Math.max(plain.length, 1) < 0.004, cleaned: clean.removed,
  }
}

// Dọn rác do plugin WordPress để lại khi chuyển sang Markdown: đoạn JavaScript nạp font và luật CSS của Spice Blocks.
// Đổi <https://…> thành link Markdown; bỏ tên file kích thước (abc-1024x683) WordPress chèn vào mô tả ảnh.
export function cleanBody(md) {
  let removed = 0
  const lines = md.split('\n').filter(l => {
    const t = l.trim()
    const junk = /document\.head\.appendChild|^var\s+fontfamily/i.test(t) || /^\.spice-blocks?[-\w#.\s,:>()]*\{/.test(t) || /^\}\s*$/.test(t) && false
    if (junk) removed++
    return !junk
  })
  let out = lines.join('\n').replace(/\n{3,}/g, '\n\n')
  out = out.replace(/<(https?:\/\/[^>\s]+)>/g, '[$1]($1)')
  out = out.replace(/!\[([^\]]*)\]/g, (all, alt) => `![${alt.replace(/^[\w.()-]+-\d+x\d+\s+/, '').replace(/^[\w.()-]+\.(?:jpe?g|png|webp)\s*/i, '').trim()}]`)
  return { md: out, removed }
}

function decodeURIComponentSafe(s) { try { return decodeURIComponent(s) } catch { return s } }

function autoExcerpt(md) {
  const para = md.split(/\n\s*\n/).map(p => p.trim()).find(p => p && !/^(#|!\[|\[!\[|\||>|```|[-*+] |\d+[.)] )/.test(p))
  if (!para) return ''
  const t = para.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim()
  return t.length > 240 ? t.slice(0, 237).replace(/\s+\S*$/, '') + '…' : t
}

// Đổi link nội bộ của site cũ sang /bai-viet/… khi biết slug; link chuyên mục/thẻ cũ sang trang tương ứng.
export function rewriteLinks(md, { oldHosts = ['kinhtetaichinh.vn', 'www.kinhtetaichinh.vn', 'taichinhcanhan.ai', 'localhost:10003'], slugMap = new Map() } = {}) {
  const hostRe = oldHosts.map(h => h.replace(/[.]/g, '\\.')).join('|')
  const re = new RegExp(`\\]\\((https?:\\/\\/(?:${hostRe}))(\\/[^)\\s]*)?\\)`, 'gi')
  let changed = 0
  const out = md.replace(re, (all, _host, path = '/') => {
    const p = decodeURIComponentSafe(path.split(/[?#]/)[0]).replace(/\/+$/, '')
    const parts = p.split('/').filter(Boolean)
    let to = null
    if (!parts.length) to = '/bai-viet'
    else if (parts[0] === 'category' && parts.length >= 2) to = `/bai-viet/chuyen-muc/${slugify(parts[parts.length - 1])}`
    else if (parts[0] === 'tag' && parts[1]) to = `/bai-viet/the/${encodeURIComponent(parts[1])}`
    else if (/^wp-content\//.test(parts.join('/'))) to = null
    else { const last = slugify(parts[parts.length - 1]); if (slugMap.has(last)) to = `/bai-viet/${slugMap.get(last)}` }
    if (!to) return all
    changed++
    return `](${to})`
  })
  return { md: out, changed }
}

// Ảnh quá lớn: thu về cạnh dài 2400 px (JPEG/WebP giữ định dạng, PNG lớn chuyển JPEG). Ảnh nhỏ giữ nguyên bytes.
export async function prepareImage(file, { maxSide = 2400, maxBytes = 2_500_000 } = {}) {
  const type = file.type || guessType(file.name)
  if (!/^image\/(jpeg|png|webp)$/.test(type) || file.size <= maxBytes) return { blob: file, type, name: safeName(file.name), resized: false }
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale)
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
    const outType = type === 'image/webp' ? 'image/webp' : 'image/jpeg'
    const blob = await new Promise(r => c.toBlob(r, outType, 0.86))
    if (!blob || blob.size >= file.size) return { blob: file, type, name: safeName(file.name), resized: false }
    const name = safeName(file.name.replace(/\.(png|jpe?g|webp)$/i, outType === 'image/webp' ? '.webp' : '.jpg'))
    return { blob, type: outType, name, resized: true }
  } catch { return { blob: file, type, name: safeName(file.name), resized: false } }
}

export function guessType(name) {
  const ext = String(name).split('.').pop().toLowerCase()
  return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', svg: 'image/svg+xml', pdf: 'application/pdf' }[ext] || ''
}

export function safeName(name) {
  const base = String(name).split('/').pop()
  const dot = base.lastIndexOf('.')
  const stem = slugify(dot > 0 ? base.slice(0, dot) : base) || 'anh'
  const ext = dot > 0 ? base.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : 'bin'
  return `${stem}.${ext}`.slice(0, 150)
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] || '')
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })
}

export async function sha256Text(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('')
}
