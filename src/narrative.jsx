import React from 'react'
import { Term } from './glossary.jsx'

// Trình hiển thị Research Narrative: Markdown an toàn (không dùng HTML thô), viết riêng cho văn xuôi dài.
// Khác Markdown của chuyên đề: không tách đoạn thành gạch đầu dòng, tiêu đề có id cho mục lục,
// bảng có chú thích nguồn (đoạn in nghiêng ngay sau bảng), khối code là sơ đồ, phụ lục nguồn thu gọn.

export function slugify(text) {
  return String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'muc'
}

const isAppendix = t => /^phụ lục/i.test(t.trim())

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
    if (h[1].length <= 2) out.push({ id, title: t.replace(/^Luận điểm\s+(\d+)\s*[—–-]\s*/i, 'Luận điểm $1: '), level: h[1].length })
  }
  return out
}

function inline(text, key = 0) {
  const out = []
  const re = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|_[^_\s][^_]*_|`[^`]+`|\[[^\]]+\]\((https?:\/\/[^)\s]+)\))/g
  let last = 0, m, i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(<Term key={`${key}-t${i++}`}>{text.slice(last, m.index)}</Term>)
    const t = m[0]
    if (t.startsWith('**')) out.push(<strong key={`${key}-${i++}`}>{inline(t.slice(2, -2), `${key}-b${i}`)}</strong>)
    else if (t.startsWith('`')) out.push(<code key={`${key}-${i++}`}>{t.slice(1, -1)}</code>)
    else if (t.startsWith('[')) out.push(<a key={`${key}-${i++}`} href={m[2]} target="_blank" rel="noopener noreferrer">{t.slice(1, t.indexOf(']'))}</a>)
    else out.push(<em key={`${key}-${i++}`}>{t.slice(1, -1)}</em>)
    last = m.index + t.length
  }
  if (last < text.length) out.push(<Term key={`${key}-t${i++}`}>{text.slice(last)}</Term>)
  return out
}

const LIST = /^(\s*)([-*+]|\d+[.)])\s+/
const isCaption = l => /^\s*\*[^*].*\*\s*$/.test(l) || /^\s*_[^_].*_\s*$/.test(l)
const isBlockStart = l => /^(#{1,6}\s|```|>|\s*\||\s*([-*+]|\d+[.)])\s|-{3,}\s*$|\*{3,}\s*$)/.test(l)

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
    if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { blocks.push({ t: 'hr' }); i++; continue }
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
  if (b.t === 'quote') return <blockquote key={key}>{b.paras.map((p, k) => <p key={k}>{inline(p, `${key}-${k}`)}</p>)}</blockquote>
  if (b.t === 'list') return renderList(b, key)
  if (b.t === 'note') return <p key={key} className="rl-nv-note">{inline(b.text, key)}</p>
  return <p key={key}>{inline(b.text, key)}</p>
}

// Phụ lục nguồn (tiêu đề bắt đầu bằng "Phụ lục") được thu gọn: người đọc mở khi cần đối chiếu.
export function NarrativeBody({ text }) {
  const blocks = parseBlocks(text)
  const seen = {}
  const ids = { next: t => { const b = slugify(t); seen[b] = (seen[b] || 0) + 1; return seen[b] > 1 ? `${b}-${seen[b]}` : b } }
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
  return <div className="rl-nv-body">{out}</div>
}
