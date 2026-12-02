// Ảnh trong thân bài viết (Markdown): tìm, sửa, xóa, gom thành gallery / slider.
// Mỗi "đơn vị ảnh" = một dòng ![mô tả](url "tiêu đề"){tùy chọn} + dòng in nghiêng ngay dưới làm chú thích (nếu có).
// Mọi hàm nhận chuỗi Markdown và trả chuỗi mới; trình soạn chỉ việc thay body_md.
import { parseDirective } from './narrative.jsx'

const IMG_RE = /^\s*!\[([^\]]*)\]\(((?:https?:\/\/|blob:)[^)\s]+)(?:\s+"([^"]*)")?\)(?:\{([^{}]*)\})?\s*$/
const CAP_RE = /^\s*(?:\*([^*].*)\*|_([^_].*)_)\s*$/
const OPEN_RE = /^\s*:::\s*(gallery|slider|canh-nhau|so-sanh)(?![a-z-])\s*(.*)$/
export const GROUP_KINDS = { gallery: 'Gallery (lưới ảnh)', slider: 'Slider (băng ảnh vuốt)', 'canh-nhau': 'Ảnh cạnh nhau (2–3 ảnh)', 'so-sanh': 'So sánh trước / sau (2 ảnh)' }
// Số ảnh hợp lệ cho từng kiểu khối.
export const GROUP_LIMITS = { gallery: [2, 60], slider: [2, 60], 'canh-nhau': [2, 3], 'so-sanh': [2, 2] }

export function scanImages(md) {
  const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n')
  const units = [], groups = []
  let fence = false, group = null, depth = 0
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (/^\s*```/.test(l)) { fence = !fence; continue }
    if (fence) continue
    const t = l.trim()
    if (group) {
      if (/^:::\s*[a-z]/.test(t)) depth++
      else if (t === ':::' && depth-- === 0) {
        group.end = i
        let k = i + 1
        while (k < lines.length && !lines[k].trim()) k++
        const c = CAP_RE.exec(lines[k] || '')
        if (c && !IMG_RE.test(lines[k])) { group.capLine = k; group.caption = c[1] ?? c[2] }
        groups.push(group); group = null; depth = 0
        continue
      }
    } else {
      const o = OPEN_RE.exec(l)
      if (o) { group = { start: i, end: lines.length - 1, kind: o[1], opts: parseDirective(o[2]).opts, capLine: -1, caption: '', index: groups.length }; continue }
    }
    const m = IMG_RE.exec(l)
    if (!m) continue
    let capLine = -1, caption = ''
    let k = i + 1
    while (k < lines.length && !lines[k].trim() && k - i < 3) k++
    const c = CAP_RE.exec(lines[k] || '')
    if (c && k < lines.length && !(group && lines[k].trim() === ':::')) { capLine = k; caption = c[1] ?? c[2] }
    units.push({ index: units.length, line: i, capLine, alt: m[1], src: m[2], title: m[3] || '', opts: m[4] ? parseDirective(m[4]).opts : {}, caption, group: group ? groups.length : null })
    if (capLine >= 0) i = capLine
  }
  if (group) groups.push(group) // khối chưa đóng: vẫn liệt kê để sửa được
  return { lines, units, groups }
}

export function optsText(opts = {}) {
  const order = ['co', 'cot', 'cat', 'tu-chay', 'ty-le', 'nguon', 'link']
  const keys = [...order.filter(k => k in opts), ...Object.keys(opts).filter(k => !order.includes(k))]
  return keys.filter(k => opts[k] !== '' && opts[k] !== false && opts[k] !== undefined && opts[k] !== null)
    .map(k => opts[k] === true ? k : /[\s"{}]/.test(String(opts[k])) ? `${k}="${String(opts[k]).replace(/"/g, "'")}"` : `${k}=${opts[k]}`).join(' ')
}
const clean = v => String(v || '').replace(/[\r\n]+/g, ' ').trim()
export function imageLine(u) {
  const o = optsText(u.opts)
  return `![${clean(u.alt).replace(/[[\]]/g, '')}](${u.src}${u.title ? ` "${clean(u.title).replace(/"/g, "'")}"` : ''})${o ? `{${o}}` : ''}`
}
const capText = c => { const t = clean(c).replace(/^\*+|\*+$/g, ''); return t ? `*${t}*` : '' }
const unitText = u => [imageLine(u), capText(u.caption)].filter(Boolean)
const join = lines => lines.join('\n').replace(/\n{3,}/g, '\n\n')

// Sửa một ảnh: alt, chú thích, tùy chọn (cỡ, nguồn, link), hoặc đổi file (src).
export function updateImage(md, index, patch) {
  const { lines, units } = scanImages(md)
  const u = units[index]
  if (!u) return md
  const next = { ...u, ...patch, opts: { ...u.opts, ...(patch.opts || {}) } }
  if (next.opts.co === 'cot') delete next.opts.co
  const out = [...lines]
  const cap = capText(next.caption)
  if (u.capLine >= 0) {
    if (cap) out[u.capLine] = cap
    else { out.splice(u.capLine, 1); if (out[u.capLine - 1] !== undefined && !out[u.capLine - 1].trim() && u.capLine - 1 > u.line) out.splice(u.capLine - 1, 1) }
  }
  out[u.line] = imageLine(next)
  if (u.capLine < 0 && cap) out.splice(u.line + 1, 0, cap)
  return join(out)
}

export function removeImage(md, index) {
  const { lines, units } = scanImages(md)
  const u = units[index]
  if (!u) return md
  const out = [...lines]
  out.splice(u.line, (u.capLine >= 0 ? u.capLine : u.line) - u.line + 1)
  return join(out)
}

// Đổi chỗ ảnh với ảnh liền trước / liền sau trong cùng một gallery hoặc slider.
export function moveImage(md, index, dir) {
  const { lines, units } = scanImages(md)
  const a = units[index], b = units[index + dir]
  if (!a || !b || a.group === null || a.group !== b.group) return md
  const [first, second] = dir < 0 ? [b, a] : [a, b]
  const span = u => [u.line, u.capLine >= 0 ? u.capLine : u.line]
  const [f0, f1] = span(first), [s0, s1] = span(second)
  const out = [...lines.slice(0, f0), ...lines.slice(s0, s1 + 1), ...lines.slice(f1 + 1, s0), ...lines.slice(f0, f1 + 1), ...lines.slice(s1 + 1)]
  return join(out)
}

// Gom các ảnh đã chọn (đứng riêng) thành một gallery hoặc slider, đặt ở chỗ ảnh đầu tiên.
export function groupImages(md, indexes, kind = 'gallery', opts = {}) {
  const { lines, units } = scanImages(md)
  const picked = [...new Set(indexes)].map(i => units[i]).filter(u => u && u.group === null).sort((x, y) => x.line - y.line)
  if (picked.length < 2) return md
  const drop = new Set()
  picked.forEach(u => { for (let k = u.line; k <= (u.capLine >= 0 ? u.capLine : u.line); k++) drop.add(k) })
  const o = optsText(kind === 'gallery' ? { cot: 3, ...opts } : opts)
  const block = ['', `:::${kind}${o ? ` ${o}` : ''}`, ...picked.flatMap(unitText), ':::', '']
  const out = []
  lines.forEach((l, k) => {
    if (k === picked[0].line) out.push(...block)
    if (!drop.has(k)) out.push(l)
  })
  return join(out)
}

// Bỏ khung gallery / slider: ảnh trở lại đứng riêng, mỗi ảnh một đoạn.
export function ungroup(md, g) {
  const { lines, units, groups } = scanImages(md)
  const gr = groups[g]
  if (!gr) return md
  const inner = units.filter(u => u.group === g).flatMap(u => ['', ...unitText(u)])
  const endCap = gr.capLine >= 0 ? gr.capLine : gr.end
  return join([...lines.slice(0, gr.start), ...inner, '', ...lines.slice(endCap + 1)])
}

export function updateGroup(md, g, { kind, opts, caption }) {
  const { lines, groups } = scanImages(md)
  const gr = groups[g]
  if (!gr) return md
  const out = [...lines]
  const cap = capText(caption)
  if (gr.capLine >= 0) { if (cap) out[gr.capLine] = cap; else out.splice(gr.capLine, 1) }
  else if (cap) out.splice(gr.end + 1, 0, cap)
  const o = optsText(opts)
  out[gr.start] = `:::${kind}${o ? ` ${o}` : ''}`
  return join(out)
}

// Khối mới từ các ảnh vừa tải lên.
// items: [{ url, alt, caption?, credit? }] (ảnh vừa tải lên hoặc chọn từ thư viện).
export function newGroupText(kind, items, opts = {}) {
  const o = optsText(kind === 'gallery' ? { cot: Math.min(4, Math.max(2, items.length >= 4 ? 3 : items.length)), ...opts } : opts)
  const lines = items.flatMap(x => unitText({ alt: x.alt || '', src: x.url, title: '', opts: x.credit ? { nguon: x.credit } : {}, caption: x.caption || '' }))
  return `\n:::${kind}${o ? ` ${o}` : ''}\n${lines.join('\n')}\n:::\n`
}
// Một ảnh đứng riêng kèm chú thích (nếu có).
export function singleImageText(x) {
  return `\n${unitText({ alt: x.alt || '', src: x.url, title: '', opts: x.credit ? { nguon: x.credit } : {}, caption: x.caption || '' }).join('\n')}\n`
}
