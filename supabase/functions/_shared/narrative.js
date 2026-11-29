// Đọc thông tin đầu bài của một Research Narrative (Markdown). Dùng chung cho Edge Function lib-narratives
// và giao diện (xem trước trong admin, dựng bài đọc). Không phụ thuộc thư viện nào.
//
// Đích gắn bài được nhận theo thứ tự:
//   1) Khối front matter đầu file (tùy chọn):
//        ---
//        target_type: record | note_version
//        target_id: <uuid>
//        target_sha256: <64 hex>
//        visibility: public | members
//        ---
//   2) Câu trong phụ lục, như hai bài HPG đang viết:
//        "Target snapshot: … record `<uuid>`, SHA-256 `<sha>`"
//        "Target Note Version: `<uuid>`; note SHA-256 `<sha>`; base R2 record `<uuid>` và hash `<sha>`"

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const SHA = '[0-9a-f]{64}'

export const NARRATIVE_CHECKLIST = [
  ['explains', 'Người không biết ngành có hiểu?', 'Thuật ngữ, chuỗi giá trị, cơ chế được giải thích'],
  ['numbers', 'Vì sao số liệu đáng quan tâm?', 'Có mẫu số, kỳ, đối chứng, giải thích kinh tế'],
  ['counter', 'Có thể phản biện?', 'Có cách giải thích thay thế và giới hạn bằng chứng'],
  ['increment', 'Có tri thức gia tăng?', 'Chỉ rõ trước/sau, điều mới, điều chưa rõ'],
  ['investment', 'Có nối tới đầu tư?', 'Giải thích dòng tiền, hiệu quả vốn, rủi ro, kỳ vọng'],
  ['consistent', 'Có nhất quán với snapshot?', 'Đối chiếu nguồn và số liệu, không sửa kết luận ngầm'],
  ['readable', 'Có thể đọc liền mạch?', 'Văn xuôi là chính; không cần mở JSON để hiểu']
]

const isoFromVi = (d, m, y) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`

function frontMatter(text) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text)
  if (!m) return { meta: {}, rest: text }
  const meta = {}
  for (const line of m[1].split('\n')) {
    const kv = /^\s*([a-z_0-9]+)\s*:\s*(.*?)\s*$/i.exec(line)
    if (kv) meta[kv[1].toLowerCase()] = kv[2].replace(/^["']|["']$/g, '')
  }
  return { meta, rest: text.slice(m[0].length) }
}

export function normalizeMarkdown(text) {
  return String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n')
}

export function parseNarrative(raw) {
  const text = normalizeMarkdown(raw)
  const { meta, rest } = frontMatter(text)
  const lines = rest.split('\n')
  let i = 0
  while (i < lines.length && !lines[i].trim()) i++
  let title = '', subtitle = ''
  if (/^#\s+/.test(lines[i] || '')) { title = lines[i].replace(/^#\s+/, '').trim(); i++ }
  let j = i
  while (j < lines.length && !lines[j].trim()) j++
  if (title && /^##\s+/.test(lines[j] || '')) { subtitle = lines[j].replace(/^##\s+/, '').trim(); i = j + 1 }
  // Đoạn in nghiêng ngay sau tiêu đề là ghi chú biên tập (phạm vi, cutoff, trạng thái).
  let k = i
  while (k < lines.length && !lines[k].trim()) k++
  let lead = ''
  if (/^\*[^*].*\*\s*$/.test(lines[k] || '') || /^_[^_].*_\s*$/.test(lines[k] || '')) { lead = lines[k].trim().slice(1, -1).trim(); i = k + 1 }
  const body = lines.slice(i).join('\n').replace(/^\n+/, '')

  // Đích gắn bài.
  let target = null, base = null
  const fmId = (meta.target_id || meta.record_id || meta.note_version_id || '').toLowerCase()
  const fmSha = (meta.target_sha256 || meta.sha256 || '').toLowerCase()
  if (new RegExp(`^${UUID}$`).test(fmId) && new RegExp(`^${SHA}$`).test(fmSha)) {
    const type = meta.target_type === 'note_version' || meta.note_version_id ? 'note_version' : 'record'
    target = { type, id: fmId, sha256: fmSha, from: 'front_matter' }
  }
  const low = text.toLowerCase()
  const note = new RegExp(`target\\s+note\\s+version[^\\n]*?\`(${UUID})\`[^\\n]*?\`(${SHA})\``).exec(low)
  const rec = new RegExp(`target\\s+snapshot[^\\n]*?\`(${UUID})\`[^\\n]*?\`(${SHA})\``).exec(low)
  if (!target && note) target = { type: 'note_version', id: note[1], sha256: note[2], from: 'appendix' }
  if (!target && rec) target = { type: 'record', id: rec[1], sha256: rec[2], from: 'appendix' }
  if (target?.type === 'note_version') {
    const b = new RegExp(`base\\s+r?\\d*\\s*record\\s+\`(${UUID})\`[^\\n]*?\`(${SHA})\``).exec(low)
    if (b) base = { record_id: b[1], sha256: b[2] }
  }

  const cut = /cutoff\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/i.exec(text)
  const ed = /biên tập ngày\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/i.exec(text)
  const rev = /\bR(\d{1,3})\b/.exec(`${title}\n${subtitle}\n${lead}`)
  const headings = []
  let inCode = false
  for (const l of body.split('\n')) {
    if (l.startsWith('```')) { inCode = !inCode; continue }
    if (inCode) continue
    const h = /^(#{1,3})\s+(.*)$/.exec(l)
    if (h) headings.push({ level: h[1].length, text: h[2].trim() })
  }
  const words = body.replace(/```[\s\S]*?```/g, ' ').split(/\s+/).filter(Boolean).length
  return {
    meta, title, subtitle, lead, body, target, base,
    visibility: ['public', 'members'].includes(meta.visibility) ? meta.visibility : null,
    cutoff: cut ? isoFromVi(cut[1], cut[2], cut[3]) : null,
    edited_on: ed ? isoFromVi(ed[1], ed[2], ed[3]) : null,
    revision_mentioned: rev ? Number(rev[1]) : null,
    headings, words,
    reading_minutes: Math.max(1, Math.round(words / 220)),
    has_html: /<\/?[a-z][a-z0-9-]*(\s[^>]*)?>/i.test(body.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '')),
    has_images: /!\[[^\]]*\]\([^)]*\)/.test(body)
  }
}

// Định dạng số kiểu Việt Nam để dò số liệu then chốt trong bài (15911 → "15.911"; 0.2507 → "25,07").
export function viNumber(v, digits = 0) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return ''
  const [a, b] = Math.abs(v).toFixed(digits).split('.')
  return a.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (b ? `,${b}` : '')
}
