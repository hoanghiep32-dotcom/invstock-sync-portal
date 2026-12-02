// Kiểm tra bài viết trước khi xuất bản: chỉ nhắc, không chặn. Mục nào sửa tự động được thì kèm fix(bài) → bài mới.
// Dùng chung cho trình soạn (nút Kiểm tra) và việc dọn các bài cũ nhập từ WordPress.
import { stripCssJunk } from './articles.jsx'
import { scanImages, updateImage } from './mdImages.js'
import { splitFootnotes } from './narrative.jsx'

const fold = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const nonEmpty = s => s.split('\n').filter(l => l.trim()).length
const JPEGMINI = /^[ \t]*[*_]?[ \t]*Optimized by JPEGmini[^\n]*$/gim

// Alt chỉ là tên bài (WordPress tự điền) hoặc tên file / chữ "Video": không mô tả gì cho người đọc hay Google Ảnh.
export function altIsTitle(alt, title) {
  const a = fold(alt), t = fold(title)
  return Boolean(a && t && (a === t || a.endsWith(t) || a.startsWith(t)))
}
export const altIsJunk = alt => /^(video|image|images?\s*\d*|anh|ảnh|untitled)$/i.test(String(alt).trim()) || /\.(jpe?g|png|webp|gif)$/i.test(alt) || /\d{8,}/.test(alt)

// Sửa tự động: bỏ rác CSS/JPEGmini, bỏ alt trùng tên bài (thay bằng chú thích nếu có).
export function cleanJunk(md) {
  const noJpeg = String(md || '').replace(JPEGMINI, '')
  return stripCssJunk(noJpeg).replace(/\n{3,}/g, '\n\n').trim() + '\n'
}
export function fixAlts(md, title) {
  let out = md
  for (;;) {
    const u = scanImages(out).units.find(x => altIsTitle(x.alt, title) || altIsJunk(x.alt))
    if (!u) return out
    out = updateImage(out, u.index, { alt: u.caption || '' })
    if (scanImages(out).units[u.index]?.alt === u.alt) return out // phòng vòng lặp
  }
}

export function checkArticle(a, { slugs = [] } = {}) {
  const out = []
  const add = (level, text, fix, fixLabel) => out.push({ level, text, fix, fixLabel })
  const md = a.body_md || ''
  if (!a.title?.trim()) add('bad', 'Chưa có tiêu đề.')
  else if (a.title.length > 110) add('warn', `Tiêu đề dài ${a.title.length} ký tự; Google thường cắt sau khoảng 60–70 ký tự.`)
  const ex = (a.excerpt || '').trim()
  if (!ex || /^[-–—*_\s]+$/.test(ex)) add('warn', 'Tóm tắt đang trống: thẻ bài ở trang chủ và ảnh chia sẻ link sẽ thiếu mô tả.')
  else if (ex.length > 320) add('warn', `Tóm tắt dài ${ex.length} ký tự; nên dưới khoảng 300.`)
  if (!(a.categories || []).length) add('warn', 'Chưa chọn chuyên mục.')
  if (!a.cover_image) add('warn', 'Chưa có ảnh đại diện (dùng cho thẻ bài và ảnh chia sẻ link).')
  else if (!(a.cover_alt || '').trim()) add('warn', 'Ảnh đại diện chưa có mô tả / chú thích.')

  const junk = nonEmpty(md) - nonEmpty(cleanJunk(md))
  if (junk > 0) add('warn', `Còn ${junk} dòng rác từ WordPress (mã CSS, "Optimized by JPEGmini"…).`, x => ({ ...x, body_md: cleanJunk(x.body_md) }), 'Xóa rác')

  const { units, groups } = scanImages(md)
  const dupAlt = units.filter(u => altIsTitle(u.alt, a.title) || altIsJunk(u.alt))
  if (dupAlt.length) add('warn', `${dupAlt.length} ảnh có mô tả (alt) chỉ là tên bài, tên file hoặc chữ "Video".`, x => ({ ...x, body_md: fixAlts(x.body_md, x.title) }), 'Thay bằng chú thích')
  const noAlt = units.filter(u => !u.alt.trim() && !u.caption.trim() && !dupAlt.includes(u))
  if (noAlt.length) add('warn', `${noAlt.length} ảnh chưa có mô tả lẫn chú thích. Bấm vào ảnh ở khung xem trước để điền.`)
  const noCap = units.filter(u => u.group === null && !u.caption.trim())
  if (noCap.length) add('info', `${noCap.length} ảnh đứng riêng chưa có chú thích.`)
  let run = 0, maxRun = 0
  const { lines } = scanImages(md)
  units.filter(u => u.group === null).forEach((u, i, arr) => {
    const prev = arr[i - 1]
    const between = prev ? lines.slice((prev.capLine >= 0 ? prev.capLine : prev.line) + 1, u.line).every(l => !l.trim()) : false
    run = between ? run + 1 : 1; maxRun = Math.max(maxRun, run)
  })
  if (maxRun >= 4) add('warn', `Có ${maxRun} ảnh đứng liền nhau: nên gom thành gallery hoặc slider (mở "Ảnh trong bài", chọn ảnh, bấm Gom).`)
  groups.filter(g => g.end === lines.length - 1 && lines[g.end].trim() !== ':::').forEach(() => add('bad', 'Có khối gallery / slider chưa đóng bằng dòng ":::".'))
  const opens = lines.filter(l => /^\s*:::\s*[a-z]/.test(l)).length, closes = lines.filter(l => l.trim() === ':::').length
  if (opens !== closes) add('bad', `Số dòng mở khối (:::tên) là ${opens} nhưng số dòng đóng (:::) là ${closes}.`)

  const known = new Set(slugs.concat(a.slug ? [a.slug] : []))
  const broken = [...new Set([...md.matchAll(/\]\(\/bai-viet\/([a-z0-9-]+)\/?\)/g)].map(m => m[1]).filter(s => !known.has(s)))]
  if (broken.length) add('bad', `Link nội bộ tới bài không tồn tại: ${broken.map(s => `/bai-viet/${s}`).join(', ')}.`)
  const old = (md.match(/\]\(https?:\/\/(www\.)?kinhtetaichinh\.vn[^)]*\)/g) || []).length
  if (old) add('warn', `${old} link còn trỏ về kinhtetaichinh.vn (trang cũ).`)
  const http = (md.match(/\]\(http:\/\/[^)]+\)/g) || []).length
  if (http) add('info', `${http} link dùng http:// (không bảo mật).`)
  const starHeads = lines.filter(l => /^#{1,6}\s+\*\*.*\*\*\s*$/.test(l)).length
  if (starHeads) add('info', `${starHeads} tiêu đề mục bọc trong **…** thừa (tiêu đề đã đậm sẵn).`,
    x => ({ ...x, body_md: x.body_md.replace(/^(#{1,6}[ \t]+)\*\*(.*)\*\*[ \t]*$/gm, '$1$2') }), 'Bỏ dấu **')
  const fn = splitFootnotes(md)
  const refs = [...new Set([...fn.body.matchAll(/\[\^([^\]\s]+)\]/g)].map(m => m[1]))]
  const missing = refs.filter(r => !fn.order.has(r))
  if (missing.length) add('warn', `Chú thích nguồn [^${missing.join('], [^')}] chưa có nội dung (thêm dòng "[^${missing[0]}]: …").`)
  return out
}
export const countIssues = list => list.filter(x => x.level !== 'info').length
