import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Term, useGlossary } from './glossary.jsx'
import { Chart } from './narrativeChart.jsx'

// Trình hiển thị Research Narrative: Markdown an toàn (không dùng HTML thô), viết riêng cho văn xuôi dài.
// Khác Markdown của chuyên đề: không tách đoạn thành gạch đầu dòng, tiêu đề có id cho mục lục,
// bảng có chú thích nguồn (đoạn in nghiêng ngay sau bảng), khối code là sơ đồ, phụ lục nguồn thu gọn.

export function slugify(text) {
  return String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'muc'
}

const isAppendix = t => /^phụ lục/i.test(t.trim())

// Chữ thuần của một dòng Markdown (mục lục, tiêu đề tab): bỏ **, __, `, *nghiêng*, link [chữ](url), [[thuật ngữ|nhãn]].
export const plainText = t => String(t || '').replace(/\[\^[^\]]+\]/g, '').replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a, b) => b || a).replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/\*\*|__|`/g, '').replace(/(^|[\s(])[*_]([^*_\s][^*_]*?)[*_](?=$|[\s).,:;!?])/g, '$1$2').replace(/\s{2,}/g, ' ').trim()

// Tiêu đề cấp 1 và 2 làm mục lục (cấp 1 trong thân bài thường là "Luận điểm").
export function narrativeSections(text) {
  const out = [], seen = {}
  let code = false
  for (const l of String(text || '').split('\n')) {
    if (l.startsWith('```')) { code = !code; continue }
    if (code) continue
    const h = /^(#{1,6})\s+(.*)$/.exec(l)
    if (!h) continue
    const t = h[2].trim(), base = slugify(t)
    seen[base] = (seen[base] || 0) + 1
    const id = seen[base] > 1 ? `${base}-${seen[base]}` : base
    if (h[1].length <= 2) out.push({ id, title: plainText(t).replace(/^Luận điểm\s+(\d+)\s*[—–-]\s*/i, 'Luận điểm $1: '), level: h[1].length })
  }
  return out
}

// Tham chiếu số liệu trong bài đọc (đợt C):
//   [chữ hiển thị]{m: Tên chỉ tiêu @ Kỳ}            ví dụ [16 triệu tấn]{m: Công suất thép thô @ 2025}
//   [chữ hiển thị]{m: module/Tên chỉ tiêu @ Kỳ}      khi hai module có chỉ tiêu trùng tên và kỳ
//   [chữ hiển thị]{s: S7}                            dẫn thẳng tới một nguồn trong Full Research
// Người đọc thấy chữ như bình thường, rê chuột hoặc chạm để xem giá trị, kỳ, phân loại và nguồn.
// Trình xem Markdown khác chỉ thấy [chữ] kèm phần {…}, không mất nội dung.
export const NarrativeRefs = createContext(null)
const REF_SRC = '\\[([^\\]]+)\\]\\{\\s*([ms])\\s*:\\s*([^}]+?)\\s*\\}'
export function parseRefSpec(kind, spec) {
  if (kind === 's') return { kind, ids: spec.split(/[,;\s]+/).filter(Boolean) }
  const at = spec.lastIndexOf('@')
  let name = at >= 0 ? spec.slice(0, at) : spec
  const period = at >= 0 ? spec.slice(at + 1).trim() : ''
  let module = ''
  const slash = /^([a-z_]+)\/(.*)$/.exec(name.trim())
  if (slash) { module = slash[1]; name = slash[2] }
  return { kind, module, name: name.trim(), period }
}
// Liệt kê mọi tham chiếu trong bài (dùng cho bước kiểm tra trước khi xuất bản).
export function narrativeRefs(text) {
  const out = [], re = new RegExp(REF_SRC, 'g')
  let m
  const plain = String(text || '').replace(/```[\s\S]*?```/g, '')
  while ((m = re.exec(plain))) out.push({ label: m[1], raw: m[0], ...parseRefSpec(m[2], m[3]) })
  return out
}

function RefSpan({ label, kind, spec, k }) {
  const ctx = useContext(NarrativeRefs)
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  useEffect(() => {
    if (!open) return
    const off = e => { if (box.current && !box.current.contains(e.target)) setOpen(false) }
    const esc = e => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', off); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', off); document.removeEventListener('keydown', esc) }
  }, [open])
  const text = inline(label, `${k}-l`)
  if (!ctx) return <>{text}</>
  const ref = parseRefSpec(kind, spec)
  const hit = ctx.resolve(ref)
  if (!hit) return <span className="nv-ref missing" title={ctx.missingTitle}>{text}</span>
  return <span ref={box} className={`nv-ref nv-ref-${kind}${open ? ' open' : ''}`} tabIndex={0} role="button" aria-expanded={open}
    onClick={e => { if (e.target.closest('a')) return; setOpen(o => !o) }}
    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(o => !o) } }}>
    {text}<span className="nv-ref-pop" role="tooltip">{ctx.render(hit, ref)}</span>
  </span>
}

function inline(text, key = 0) {
  const out = []
  const re = /(\[\[[^\]\n]+\]\]|(?<![\w@./])@[A-Z][A-Z0-9]{2,4}\b|\[\^[^\]\s]+\]|\[[^\]]+\]\{\s*[ms]\s*:[^}]+\}|!\[[^\]]*\]\(((?:https?:\/\/|blob:)[^)\s]+)(?:\s+"[^"]*")?\)|\[!\[[^\]]*\]\(((?:https?:\/\/|blob:)[^)\s]+)\)\]\([^)\s]+\)|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|_[^_\s][^_]*_|`[^`]+`|\[[^\]]+\]\(((?:https?:\/\/|\/)[^)\s]*)\))/g
  let last = 0, m, i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(<Term key={`${key}-t${i++}`}>{text.slice(last, m.index)}</Term>)
    const t = m[0]
    const r = t.startsWith('[') && t.endsWith('}') ? new RegExp(`^${REF_SRC}$`).exec(t) : null
    if (t.startsWith('[[')) { const [name, label] = t.slice(2, -2).split('|'); out.push(<TermLink key={`${key}-${i++}`} name={name.trim()} label={(label || name).trim()} />) }
    else if (t.startsWith('@')) out.push(<a key={`${key}-${i++}`} className="nv-ticker" href={`/co-phieu/${t.slice(1)}`}>{t.slice(1)}</a>)
    else if (/^\[\^[^\]\s]+\]$/.test(t)) out.push(<FootRef key={`${key}-${i++}`} label={t.slice(2, -1)} />)
    else if (r) out.push(<RefSpan key={`${key}-${i++}`} k={`${key}-${i}`} label={r[1]} kind={r[2]} spec={r[3]} />)
    else if (m[2] || m[3]) out.push(<img key={`${key}-${i++}`} className="rl-nv-inline-img" src={m[2] || m[3]} alt={/!\[([^\]]*)\]/.exec(t)[1]} loading="lazy" />)
    else if (t.startsWith('**')) out.push(<strong key={`${key}-${i++}`}>{inline(t.slice(2, -2), `${key}-b${i}`)}</strong>)
    else if (t.startsWith('`')) out.push(<code key={`${key}-${i++}`}>{t.slice(1, -1)}</code>)
    else if (t.startsWith('[')) out.push(m[4].startsWith('/') ? <a key={`${key}-${i++}`} href={m[4]}>{t.slice(1, t.indexOf(']'))}</a>
      : <a key={`${key}-${i++}`} href={m[4]} target="_blank" rel="noopener noreferrer">{t.slice(1, t.indexOf(']'))}</a>)
    else out.push(<em key={`${key}-${i++}`}>{t.slice(1, -1)}</em>)
    last = m.index + t.length
  }
  if (last < text.length) out.push(<Term key={`${key}-t${i++}`}>{text.slice(last)}</Term>)
  return out
}

// [[thuật ngữ]] hoặc [[thuật ngữ|chữ hiển thị]]: luôn thành thuật ngữ có giải thích (kể cả khi tự nhận diện không bắt).
function TermLink({ name, label }) {
  const g = useGlossary()
  const t = g?.byName?.get(name.toLowerCase())
  if (!t) return <span className="nv-termlink" title={g ? `Chưa có thuật ngữ “${name}” trong thư viện thuật ngữ` : `Thuật ngữ: ${name}`}>{label}</span>
  return <span className="gl-term" data-gl={t.slug} tabIndex={0} role="button" aria-label={`${label}: xem giải thích`}>{label}</span>
}

// Bản ảnh nhỏ (800, 1.600 px) cho trang đọc: { <địa chỉ ảnh gốc>: { 800: url, 1600: url, w: rộng gốc } }.
// Ảnh gốc chỉ vào srcset khi biết chiều rộng; không có bản nhỏ thì dùng ảnh gốc như cũ. Phóng to luôn mở ảnh gốc.
export function srcSetOf(variants, src) {
  const v = variants?.[src]
  if (!v) return undefined
  const list = ['800', '1600'].filter(w => v[w]).map(w => `${v[w]} ${w}w`)
  if (v.w && !list.some(x => x.endsWith(` ${v.w}w`))) list.push(`${src} ${v.w}w`)
  return list.length ? list.join(', ') : undefined
}
const SIZES = { cot: '(max-width: 760px) 100vw, 760px', nho: '(max-width: 520px) 100vw, 420px', trai: '(max-width: 520px) 100vw, 340px', phai: '(max-width: 520px) 100vw, 340px', rong: '(max-width: 1100px) 100vw, 1100px', tran: '100vw' }

// Một dòng chỉ có link YouTube (bài viết chuyển từ WordPress) hiện thành video nhúng.
const YT_LINE = /^\[[^\]]*\]\(https:\/\/(?:www\.)?(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?v=)|youtu\.be\/)([\w-]{11})[^)\s]*\)$/
const IMG_LINE = /^(?:!\[([^\]]*)\]\(((?:https?:\/\/|blob:)[^)\s]+)(?:\s+"([^"]*)")?\)|\[!\[([^\]]*)\]\(((?:https?:\/\/|blob:)[^)\s]+)\)\]\([^)\s]+\))$/
const LIST = /^(\s*)([-*+]|\d+[.)])\s+/
const isCaption = l => /^\s*\*[^*].*\*\s*$/.test(l) || /^\s*_[^_].*_\s*$/.test(l)
const isBlockStart = l => /^(#{1,6}\s|```|:::|>|!\[|\[!\[|\s*\||\s*([-*+]|\d+[.)])\s|-{3,}\s*$|\*{3,}\s*$)/.test(l)

const IMG_ATTR = /\s*\{([^{}]*)\}\s*$/
export const CALLOUTS = { 'nhan-dinh': 'Nhận định', 'luu-y': 'Lưu ý', 'so-lieu': 'Số liệu chính', 'dinh-nghia': 'Định nghĩa' }
export const IMAGE_SIZES = { cot: 'Vừa cột chữ', nho: 'Nhỏ, giữa cột', rong: 'Rộng hơn cột', tran: 'Tràn màn hình', trai: 'Nhỏ bên trái, chữ chảy quanh', phai: 'Nhỏ bên phải, chữ chảy quanh' }
// Tùy chọn kiểu  cot=3 cat nguon="Ảnh: Reuters"  → opts { cot: '3', cat: true, nguon: '…' }; chữ thường còn lại vào words.
export function parseDirective(rest) {
  const opts = {}, words = []
  const re = /([a-z][a-z-]*)=("([^"]*)"|\S+)|(\S+)/g
  let m
  while ((m = re.exec(String(rest || '')))) {
    if (m[1]) opts[m[1]] = m[3] !== undefined ? m[3] : m[2]
    else if (/^[a-z][a-z-]*$/.test(m[4]) && !words.length && ['cat', 'phong-to'].includes(m[4])) opts[m[4]] = true
    else words.push(m[4])
  }
  return { opts, words }
}

function parseBlocks(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n')
  const blocks = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i++; continue }
    if (line.startsWith('```')) {
      const body = []; i++
      while (i < lines.length && !lines[i].startsWith('```')) body.push(lines[i++])
      i++
      const cap = []
      let j = i
      while (j < lines.length && !lines[j].trim()) j++
      if (isCaption(lines[j] || '')) { cap.push(lines[j].trim().slice(1, -1)); i = j + 1 }
      blocks.push({ t: 'code', body: body.join('\n'), caption: cap[0] }); continue
    }
    // Khối mở bằng ":::tên tùy-chọn" và đóng bằng ":::" (gallery, slider, ghi-chu, thu-gon, noi-bat). Khối lồng nhau được.
    const dir = /^:::\s*([a-z][a-z-]*)\s*(.*)$/.exec(line.trim())
    if (dir) {
      let depth = 1, j = i + 1
      const inner = []
      while (j < lines.length) {
        const tl = lines[j].trim()
        if (/^:::\s*[a-z]/.test(tl)) depth++
        else if (tl === ':::' && !--depth) break
        inner.push(lines[j]); j++
      }
      i = j + 1
      const { opts, words } = parseDirective(dir[2])
      const kind = dir[1]
      if (['gallery', 'slider', 'canh-nhau', 'so-sanh'].includes(kind)) {
        const items = parseBlocks(inner.join('\n')).filter(b => b.t === 'img')
        let k = i
        while (k < lines.length && !lines[k].trim()) k++
        let caption
        if (isCaption(lines[k] || '')) { caption = lines[k].trim().slice(1, -1); i = k + 1 }
        blocks.push({ t: kind, items, opts, caption }); continue
      }
      if (kind === 'dong-thoi-gian') {
        // Mỗi mục: "- 1945: Sự kiện" (hoặc "- **1949–1950** Sự kiện"); dòng không có mốc thì nối vào mục trước.
        const items = []
        for (const l of inner) {
          const m = /^\s*[-*+]\s+(?:\*\*)?([^*\n]{1,24}?)(?:\*\*)?(?::\s|\s[–—|]\s)\s*(.+)$/.exec(l) || /^\s*[-*+]\s+\*\*([^*]{1,24})\*\*\s+(.+)$/.exec(l)
          if (m) items.push({ when: m[1].trim(), text: m[2].trim() })
          else if (l.trim() && items.length) items[items.length - 1].text += ' ' + l.trim().replace(/^[-*+]\s+/, '')
        }
        blocks.push({ t: 'timeline', title: words.join(' ') || opts['tieu-de'] || '', items }); continue
      }
      if (kind === 'bieu-do') {
        const table = parseBlocks(inner.join('\n')).find(b => b.t === 'table')
        let k = i
        while (k < lines.length && !lines[k].trim()) k++
        let caption
        if (isCaption(lines[k] || '')) { caption = lines[k].trim().slice(1, -1); i = k + 1 }
        blocks.push({ t: 'chart', type: words[0] || 'cot', opts, table: table || { head: [], rows: [] }, caption }); continue
      }
      if (kind === 'noi-bat') {
        const paras = inner.join('\n').split(/\n\s*\n/).map(p => p.replace(/\n/g, ' ').trim()).filter(Boolean)
        const by = paras.length > 1 && /^(—|–|--)\s*/.test(paras[paras.length - 1]) ? paras.pop().replace(/^(—|–|--)\s*/, '') : ''
        blocks.push({ t: 'pull', paras, by }); continue
      }
      const type = kind === 'ghi-chu' && CALLOUTS[words[0]] ? words.shift() : kind
      blocks.push({ t: kind === 'thu-gon' ? 'toggle' : 'callout', type, title: words.join(' '), children: parseBlocks(inner.join('\n')) }); continue
    }
    if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { blocks.push({ t: 'hr' }); i++; continue }
    // Ảnh đứng riêng một dòng (bài viết): ![mô tả](https://…) hoặc [![mô tả](ảnh)](link); dòng in nghiêng ngay sau là chú thích.
    const yt = YT_LINE.exec(line.trim())
    if (yt) { blocks.push({ t: 'video', id: yt[1] }); i++; continue }
    // Ảnh có thể kèm tùy chọn cuối dòng: ![mô tả](url){co=rong nguon="Reuters" link=https://…}
    const attr = /^!?\[/.test(line.trim()) ? IMG_ATTR.exec(line.trim()) : null
    const im = IMG_LINE.exec(attr ? line.trim().slice(0, attr.index) : line.trim())
    if (im) {
      let j = i + 1
      while (j < lines.length && !lines[j].trim()) j++
      let caption
      if (isCaption(lines[j] || '')) { caption = lines[j].trim().slice(1, -1); i = j + 1 } else i++
      blocks.push({ t: 'img', alt: im[1] || im[4] || '', src: im[2] || im[5], title: im[3], caption, opts: attr ? parseDirective(attr[1]).opts : {} }); continue
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line)
    if (h) { blocks.push({ t: 'h', level: h[1].length, text: h[2].trim() }); i++; continue }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const rows = []
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++].trim().slice(1, -1).split('|').map(c => c.trim()))
      const sep = rows.findIndex(r => r.every(c => /^:?-{2,}:?$/.test(c)))
      const align = sep >= 0 ? rows[sep].map(c => c.endsWith(':') ? (c.startsWith(':') ? 'center' : 'right') : 'left') : []
      const body = rows.filter((_, k) => k !== sep)
      let j = i
      while (j < lines.length && !lines[j].trim()) j++
      let caption
      if (isCaption(lines[j] || '')) { caption = lines[j].trim().slice(1, -1); i = j + 1 }
      blocks.push({ t: 'table', head: body[0] || [], rows: body.slice(1), align, caption }); continue
    }
    if (line.startsWith('>')) {
      const body = []
      while (i < lines.length && lines[i].startsWith('>')) body.push(lines[i++].replace(/^>\s?/, ''))
      blocks.push({ t: 'quote', paras: body.join('\n').split(/\n\s*\n/).map(p => p.replace(/\n/g, ' ')) }); continue
    }
    if (LIST.test(line)) {
      const ordered = /^\s*\d/.test(line), items = []
      while (i < lines.length && (LIST.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        const m = LIST.exec(lines[i])
        if (m) items.push({ depth: m[1].length >= 2 ? 1 : 0, text: lines[i].slice(m[0].length) })
        else items[items.length - 1].text += ' ' + lines[i].trim()
        i++
      }
      blocks.push({ t: 'list', ordered, items }); continue
    }
    const para = []
    while (i < lines.length && lines[i].trim() && !(para.length && isBlockStart(lines[i]))) para.push(lines[i++])
    const t = para.join(' ')
    blocks.push(isCaption(t) && blocks.length && ['table', 'code'].includes(blocks[blocks.length - 1].t) ? { t: 'note', text: t.trim().slice(1, -1) } : { t: 'p', text: t })
  }
  return blocks
}

function renderList(b, key) {
  const Tag = b.ordered ? 'ol' : 'ul'
  const out = []
  let k = 0
  while (k < b.items.length) {
    const it = b.items[k]
    const kids = []
    k++
    while (k < b.items.length && b.items[k].depth > it.depth) kids.push(b.items[k++])
    out.push(<li key={k}>{inline(it.text, `${key}-${k}`)}{kids.length > 0 && <ul>{kids.map((c, j) => <li key={j}>{inline(c.text, `${key}-${k}-${j}`)}</li>)}</ul>}</li>)
  }
  return <Tag key={key}>{out}</Tag>
}

function renderBlock(b, key, ids) {
  if (b.t === 'hr') return <hr key={key} />
  if (b.t === 'h') {
    const id = ids.next(b.text)
    if (b.level === 1) {
      const m = /^Luận điểm\s+(\d+)\s*[—–-]\s*(.*)$/i.exec(b.text)
      return <h2 key={key} id={id} className="rl-nv-argument">{m ? <><span className="rl-nv-argnum">Luận điểm {m[1]}</span>{inline(m[2], key)}</> : inline(b.text, key)}</h2>
    }
    const L = Math.min(b.level + 1, 6)
    return React.createElement(`h${L}`, { key, id }, inline(b.text, key))
  }
  if (b.t === 'code') return <figure key={key} className="rl-nv-figure"><pre className="rl-nv-diagram"><code>{b.body}</code></pre>
    {b.caption && <figcaption>{inline(b.caption, key)}</figcaption>}</figure>
  if (b.t === 'table') return <figure key={key} className="rl-nv-figure">
    <div className="rl-table-wrap"><table className="rl-table rl-nv-table">
      <thead><tr>{b.head.map((c, k) => <th key={k} style={{ textAlign: b.align[k] }}>{inline(c, k)}</th>)}</tr></thead>
      <tbody>{b.rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j} style={{ textAlign: b.align[j] }} className={b.align[j] === 'right' ? 'num' : undefined}>{inline(c, `${k}-${j}`)}</td>)}</tr>)}</tbody>
    </table></div>
    {b.caption && <figcaption>{inline(b.caption, key)}</figcaption>}
  </figure>
  if (b.t === 'timeline') return <figure key={key} className="rl-nv-figure rl-nv-timeline">
    {b.title && <div className="rl-nv-timeline-title">{inline(b.title, key)}</div>}
    <ol>{b.items.map((x, j) => <li key={j}><span className="rl-nv-tl-when">{x.when}</span><p>{inline(x.text, `${key}-${j}`)}</p></li>)}</ol>
  </figure>
  if (b.t === 'chart') return <Chart key={key} type={b.type} table={b.table} opts={b.opts} caption={b.caption} renderInline={t => inline(t, key)} />
  if (b.t === 'quote') return <blockquote key={key}>{b.paras.map((p, k) => <p key={k}>{inline(p, `${key}-${k}`)}</p>)}</blockquote>
  if (b.t === 'list') return renderList(b, key)
  if (b.t === 'note') return <p key={key} className="rl-nv-note">{inline(b.text, key)}</p>
  if (b.t === 'video') return <figure key={key} className="rl-nv-figure rl-nv-video">
    <iframe src={`https://www.youtube-nocookie.com/embed/${b.id}`} title="Video YouTube" loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
  </figure>
  if (b.t === 'img') {
    const size = IMAGE_SIZES[b.opts?.co] ? b.opts.co : 'cot'
    const img = <img src={b.src} srcSet={srcSetOf(ids.v, b.src)} sizes={SIZES[size]} alt={b.alt} loading="lazy" decoding="async" data-zoom={b.opts?.link ? undefined : ''} data-cap={plainCaption(b)} />
    return <figure key={key} className={`rl-nv-figure rl-nv-image co-${size}`}>
      {b.opts?.link ? <a href={b.opts.link} target={b.opts.link.startsWith('/') ? undefined : '_blank'} rel="noopener noreferrer">{img}</a> : img}
      <Caption b={b} k={key} />
    </figure>
  }
  if (b.t === 'gallery') {
    const cols = Math.min(4, Math.max(2, parseInt(b.opts.cot, 10) || 3))
    // Mặc định kiểu tường gạch (masonry): giữ nguyên tỉ lệ từng ảnh, xếp kín theo cột; "cat" = lưới 4:3 cắt đều.
    return <figure key={key} className={`rl-nv-figure rl-nv-gallery${b.opts.cat ? ' cat' : ' masonry'}`} style={{ '--cols': cols }}>
      <div className="rl-nv-gallery-grid">{b.items.map((x, j) => <GalleryItem key={j} x={x} k={`${key}-${j}`} v={ids.v} cols={cols} />)}</div>
      {b.caption && <figcaption className="rl-nv-group-cap">{inline(b.caption, key)}</figcaption>}
    </figure>
  }
  // Ảnh cạnh nhau: 2 hoặc 3 ảnh cùng hàng, giữ nguyên tỉ lệ, mỗi ảnh một chú thích; điện thoại xếp dọc.
  if (b.t === 'canh-nhau') return <figure key={key} className="rl-nv-figure rl-nv-pair" style={{ '--cols': Math.min(3, Math.max(2, b.items.length)) }}>
    <div className="rl-nv-pair-row">{b.items.map((x, j) => <figure key={j} className="rl-nv-pair-item">
      <img src={x.src} srcSet={srcSetOf(ids.v, x.src)} sizes="(max-width: 600px) 100vw, 560px" alt={x.alt} loading="lazy" decoding="async" data-zoom="" data-cap={plainCaption(x)} />
      <Caption b={x} k={`${key}-${j}`} />
    </figure>)}</div>
    {b.caption && <figcaption className="rl-nv-group-cap">{inline(b.caption, key)}</figcaption>}
  </figure>
  if (b.t === 'so-sanh') return <Compare key={key} b={b} k={key} v={ids.v} />
  if (b.t === 'slider') return <Slider key={key} b={b} k={key} v={ids.v} />
  if (b.t === 'pull') return <figure key={key} className="rl-nv-pull"><blockquote>{b.paras.map((p, j) => <p key={j}>{inline(p, `${key}-${j}`)}</p>)}</blockquote>
    {b.by && <figcaption>{inline(b.by, key)}</figcaption>}</figure>
  if (b.t === 'callout') return <aside key={key} className={`rl-nv-callout t-${b.type}`}>
    <div className="rl-nv-callout-title">{b.title ? inline(b.title, key) : (CALLOUTS[b.type] || 'Ghi chú')}</div>
    {b.children.map((x, j) => renderBlock(x, `${key}-${j}`, ids))}
  </aside>
  if (b.t === 'toggle') return <details key={key} className="rl-nv-toggle">
    <summary>{b.title ? inline(b.title, key) : 'Xem thêm'}</summary>
    <div>{b.children.map((x, j) => renderBlock(x, `${key}-${j}`, ids))}</div>
  </details>
  return <p key={key}>{inline(b.text, key)}</p>
}

function GalleryItem({ x, k, v, cols }) {
  const [r, setR] = useState(null)
  const known = v?.[x.src]?.w && v?.[x.src]?.h ? v[x.src].w / v[x.src].h : null
  const ratio = Math.min(3, Math.max(0.45, r || known || 1.5))
  return <figure className="rl-nv-gallery-item" style={{ '--r': ratio.toFixed(3) }}>
    <img src={x.src} srcSet={srcSetOf(v, x.src)} sizes={`(max-width: 720px) 50vw, ${Math.round(760 / cols * 1.4)}px`} alt={x.alt} loading="lazy" decoding="async" data-zoom="" data-cap={plainCaption(x)}
      onLoad={e => { const im = e.currentTarget; if (im.naturalWidth && im.naturalHeight) setR(im.naturalWidth / im.naturalHeight) }} />
    <Caption b={x} k={k} />
  </figure>
}

// Phụ lục nguồn (tiêu đề bắt đầu bằng "Phụ lục") được thu gọn: người đọc mở khi cần đối chiếu.
export function NarrativeBody({ text, onImage, variants }) {
  const { body: main, notes, order } = useMemo(() => splitFootnotes(text), [text])
  const blocks = useMemo(() => parseBlocks(main), [main])
  const [zoom, setZoom] = useState(null) // { list, i }
  const onClick = e => {
    const img = e.target.closest?.('img')
    if (!img || !e.currentTarget.contains(img)) return
    if (onImage) {
      const src = img.getAttribute('src')
      const same = [...e.currentTarget.querySelectorAll('img')].filter(x => x.getAttribute('src') === src)
      e.preventDefault(); onImage(src, same.indexOf(img)); return
    }
    if (!img.hasAttribute('data-zoom')) return
    const list = [...e.currentTarget.querySelectorAll('img[data-zoom]')]
    setZoom({ list: list.map(x => ({ src: x.getAttribute('src'), alt: x.alt, cap: x.dataset.cap || '' })), i: Math.max(0, list.indexOf(img)) })
  }
  const seen = {}
  const ids = { v: variants, next: t => { const b = slugify(t); seen[b] = (seen[b] || 0) + 1; return seen[b] > 1 ? `${b}-${seen[b]}` : b } }
  const out = []
  let k = 0
  while (k < blocks.length) {
    const b = blocks[k]
    if (b.t === 'h' && b.level <= 2 && isAppendix(b.text)) {
      const id = ids.next(b.text)
      const inner = []
      k++
      while (k < blocks.length && !(blocks[k].t === 'h' && blocks[k].level <= b.level)) inner.push(blocks[k++])
      // Đường kẻ ngang ngay trước phụ lục không cần nữa.
      if (out.length && out[out.length - 1].type === 'hr') out.pop()
      out.push(<details key={`ap${k}`} id={id} className="rl-nv-appendix">
        <summary>{inline(b.text, `ap${k}`)}<span className="rl-muted"> · nguồn, phạm vi và đích gắn bài</span></summary>
        {inner.map((x, j) => renderBlock(x, `ap${k}-${j}`, ids))}
      </details>)
      continue
    }
    out.push(renderBlock(b, k, ids))
    k++
  }
  return <FootCtx.Provider value={order}><div className={`rl-nv-body${onImage ? ' rl-nv-editing' : ''}`} onClick={onClick}>{out}
    {notes.length > 0 && <section className="rl-nv-footnotes" aria-label="Chú thích nguồn"><div className="rl-nv-footnotes-title">Chú thích và nguồn</div>
      <ol>{notes.map(n => <li key={n.label} id={`fn-${n.n}`}>{inline(n.text, `fn${n.n}`)} <a href={`#fnref-${n.n}`} className="rl-nv-fnback" aria-label="Quay lại chỗ dẫn">↩</a></li>)}</ol>
    </section>}
    {zoom && <Lightbox list={zoom.list} start={zoom.i} onClose={() => setZoom(null)} />}
  </div></FootCtx.Provider>
}

// ---------- Chú thích nguồn đánh số: [^1] trong bài, định nghĩa "[^1]: nội dung" ở bất kỳ đâu (thường cuối bài) ----------
const FootCtx = createContext(null)
function FootRef({ label }) {
  const order = useContext(FootCtx)
  const n = order?.get(label)
  if (!n) return <>[^{label}]</>
  return <sup className="rl-nv-fn" id={`fnref-${n}`}><a href={`#fn-${n}`}>{n}</a></sup>
}
export function splitFootnotes(text) {
  const defs = new Map(), keep = []
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n')
  let fence = false
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('```')) fence = !fence
    const m = !fence && /^\[\^([^\]\s]+)\]:\s?(.*)$/.exec(lines[i])
    if (!m) { keep.push(lines[i]); continue }
    let t = m[2]
    while (i + 1 < lines.length && /^ {2,}\S/.test(lines[i + 1])) t += ' ' + lines[++i].trim()
    defs.set(m[1], t)
  }
  const body = keep.join('\n'), order = new Map()
  if (defs.size) {
    const re = /\[\^([^\]\s]+)\]/g
    let m
    while ((m = re.exec(body))) if (defs.has(m[1]) && !order.has(m[1])) order.set(m[1], order.size + 1)
  }
  return { body, order, notes: [...order].map(([label, n]) => ({ label, n, text: defs.get(label) })) }
}

const plainCaption = b => [b.caption || b.title || '', b.opts?.nguon ? `Ảnh: ${b.opts.nguon}` : ''].filter(Boolean).join(' · ').replace(/[*_`]/g, '')
function Caption({ b, k }) {
  const cap = b.caption || b.title
  if (!cap && !b.opts?.nguon) return null
  return <figcaption>{cap && inline(cap, k)}{b.opts?.nguon && <span className="rl-nv-credit">{cap ? ' · ' : ''}Ảnh: {b.opts.nguon}</span>}</figcaption>
}

// ---------- Slider: một ảnh mỗi lần, vuốt được. Chỉ tự chạy khi khối ghi tu-chay=giây, luôn có nút tạm dừng,
// không tự chạy trên điện thoại hoặc khi máy bật "giảm chuyển động" (WCAG 2.2.2). ----------
function Slider({ b, k, v }) {
  const n = b.items.length
  const [i, setI] = useState(0)
  const secs = Math.min(15, Math.max(3, parseInt(b.opts['tu-chay'], 10) || 0)) * (b.opts['tu-chay'] ? 1 : 0)
  const [allowed, setAllowed] = useState(false)
  const [paused, setPaused] = useState(false)
  const [hover, setHover] = useState(false)
  const box = useRef(null), startX = useRef(null)
  useEffect(() => {
    if (!secs || typeof window.matchMedia !== 'function') return
    setAllowed(!window.matchMedia('(prefers-reduced-motion: reduce)').matches && !window.matchMedia('(max-width: 720px)').matches)
  }, [secs])
  const playing = secs > 0 && allowed && !paused
  useEffect(() => {
    if (!playing || hover || n < 2) return
    const t = setInterval(() => setI(x => (x + 1) % n), secs * 1000)
    return () => clearInterval(t)
  }, [playing, hover, secs, n])
  if (!n) return null
  const go = d => setI(x => (x + d + n) % n)
  const ratio = /^\d+:\d+$/.test(b.opts['ty-le'] || '') ? b.opts['ty-le'].replace(':', ' / ') : '3 / 2'
  const cur = b.items[i]
  return <figure className="rl-nv-figure rl-nv-slider" ref={box} aria-roledescription="băng ảnh" aria-label={b.caption ? plainCaption(b) : 'Băng ảnh'}
    onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
    onKeyDown={e => { if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1) }}
    onPointerDown={e => { startX.current = e.clientX }}
    onPointerUp={e => { if (startX.current === null) return; const dx = e.clientX - startX.current; startX.current = null; if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1) }}>
    <div className="rl-nv-slider-stage" style={{ aspectRatio: ratio }}>
      <div className="rl-nv-slider-track" style={{ transform: `translateX(-${i * 100}%)` }}>
        {b.items.map((x, j) => <div key={j} className="rl-nv-slide" aria-hidden={j !== i}>
          <img src={x.src} srcSet={srcSetOf(v, x.src)} sizes="(max-width: 760px) 100vw, 760px" alt={x.alt} loading={j < 2 ? 'eager' : 'lazy'} decoding="async" data-zoom="" data-cap={plainCaption(x)} draggable={false} />
        </div>)}
      </div>
      {n > 1 && <>
        <button type="button" className="rl-nv-slider-nav prev" onClick={() => go(-1)} aria-label="Ảnh trước">‹</button>
        <button type="button" className="rl-nv-slider-nav next" onClick={() => go(1)} aria-label="Ảnh sau">›</button>
      </>}
    </div>
    <div className="rl-nv-slider-bar">
      {secs > 0 && allowed && <button type="button" className="rl-nv-slider-play" onClick={() => setPaused(p => !p)} aria-label={paused ? 'Chạy tiếp' : 'Tạm dừng'}>{paused ? '▶' : '❚❚'}</button>}
      <span className="rl-nv-slider-dots">{b.items.map((_, j) => <button key={j} type="button" className={j === i ? 'on' : ''} onClick={() => setI(j)} aria-label={`Ảnh ${j + 1}`} />)}</span>
      <span className="rl-nv-slider-count">{i + 1}/{n}</span>
    </div>
    <div className="rl-nv-slider-cap" aria-live={playing ? 'off' : 'polite'}><Caption b={cur} k={`${k}-c`} /></div>
    {b.caption && <figcaption className="rl-nv-group-cap">{inline(b.caption, k)}</figcaption>}
  </figure>
}

// ---------- So sánh trước / sau: hai ảnh chồng lên nhau, kéo thanh giữa (hoặc dùng phím mũi tên) để xem từng phần ----------
function Compare({ b, k, v }) {
  const [x, setX] = useState(50)
  const stage = useRef(null), drag = useRef(false)
  if (b.items.length < 2) return null
  const [a1, a2] = b.items
  const at = e => { const r = stage.current.getBoundingClientRect(); setX(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100))) }
  const lab = (it, d) => (it.caption || d).replace(/[*_`]/g, '')
  return <figure className="rl-nv-figure rl-nv-compare">
    <div className="rl-nv-compare-stage" ref={stage}
      onPointerDown={e => { drag.current = true; e.currentTarget.setPointerCapture?.(e.pointerId); at(e) }}
      onPointerMove={e => { if (drag.current) at(e) }} onPointerUp={() => { drag.current = false }} onPointerCancel={() => { drag.current = false }}>
      <img src={a2.src} srcSet={srcSetOf(v, a2.src)} sizes="(max-width: 760px) 100vw, 760px" alt={a2.alt} draggable={false} />
      <div className="rl-nv-compare-top" style={{ clipPath: `inset(0 ${100 - x}% 0 0)` }}>
        <img src={a1.src} srcSet={srcSetOf(v, a1.src)} sizes="(max-width: 760px) 100vw, 760px" alt={a1.alt} draggable={false} />
      </div>
      <span className="rl-nv-compare-tag l">{lab(a1, 'Trước')}</span><span className="rl-nv-compare-tag r">{lab(a2, 'Sau')}</span>
      <div className="rl-nv-compare-line" style={{ left: `${x}%` }}><span aria-hidden="true">‹ ›</span></div>
      <input type="range" min="0" max="100" step="1" value={Math.round(x)} onChange={e => setX(+e.target.value)} aria-label={`Kéo để so sánh: ${lab(a1, 'trước')} và ${lab(a2, 'sau')}`} />
    </div>
    <figcaption>{b.caption ? inline(b.caption, k) : <>Trái: {lab(a1, 'trước')} · Phải: {lab(a2, 'sau')}{[a1, a2].some(x => x.opts?.nguon) && <span className="rl-nv-credit"> · Ảnh: {[...new Set([a1, a2].map(x => x.opts?.nguon).filter(Boolean))].join(', ')}</span>}</>}</figcaption>
  </figure>
}

// ---------- Phóng to ảnh: bấm ảnh trong bài, chuyển qua lại bằng mũi tên hoặc vuốt, Esc để đóng ----------
function Lightbox({ list, start, onClose }) {
  const [i, setI] = useState(start)
  const n = list.length, startX = useRef(null), closeBtn = useRef(null)
  useEffect(() => {
    const prev = document.activeElement
    closeBtn.current?.focus()
    const onKey = e => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowLeft') setI(x => (x - 1 + n) % n)
      else if (e.key === 'ArrowRight') setI(x => (x + 1) % n)
    }
    window.addEventListener('keydown', onKey)
    const ov = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = ov; prev?.focus?.() }
  }, [n, onClose])
  const x = list[i]
  return <div className="rl-lightbox" role="dialog" aria-modal="true" aria-label="Xem ảnh"
    onClick={e => { if (e.target === e.currentTarget) onClose() }}
    onPointerDown={e => { startX.current = e.clientX }}
    onPointerUp={e => { if (startX.current === null) return; const dx = e.clientX - startX.current; startX.current = null; if (Math.abs(dx) > 50) setI(v => (v + (dx < 0 ? 1 : -1) + n) % n) }}>
    <button ref={closeBtn} type="button" className="rl-lightbox-close" onClick={onClose} aria-label="Đóng">×</button>
    {n > 1 && <button type="button" className="rl-lightbox-nav prev" onClick={() => setI(v => (v - 1 + n) % n)} aria-label="Ảnh trước">‹</button>}
    <figure onClick={e => { if (e.target.tagName !== 'IMG') onClose() }}>
      <img src={x.src} alt={x.alt} />
      <figcaption>{x.cap}{n > 1 && <span className="rl-lightbox-count">{i + 1}/{n}</span>}</figcaption>
    </figure>
    {n > 1 && <button type="button" className="rl-lightbox-nav next" onClick={() => setI(v => (v + 1) % n)} aria-label="Ảnh sau">›</button>}
  </div>
}
