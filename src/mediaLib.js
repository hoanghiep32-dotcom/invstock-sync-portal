// Ảnh của Bài viết: tải lên kèm bản nhỏ WebP (800 và 1.600 px) tạo ngay trong trình duyệt, không tốn dịch vụ đổi cỡ ảnh.
// Ảnh gốc vẫn giữ (dùng khi phóng to); trang đọc chọn bản vừa màn hình qua srcset.
import { prepareImage, blobToBase64 } from './articleImport.js'

export const VARIANT_WIDTHS = [800, 1600]
const RESIZABLE = /^image\/(jpeg|png|webp)$/

async function bitmapOf(blob) {
  try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }) } catch { return await createImageBitmap(blob) }
}

// Bản nhỏ cho một ảnh: chỉ các cỡ nhỏ hơn ảnh gốc (ảnh rộng 1.200 px chỉ có bản 800).
export async function makeVariants(blob) {
  if (!RESIZABLE.test(blob.type || '')) return { width: 0, height: 0, variants: [] }
  const bmp = await bitmapOf(blob)
  const out = []
  for (const w of VARIANT_WIDTHS) {
    if (bmp.width <= w) continue
    const c = document.createElement('canvas')
    c.width = w; c.height = Math.round(bmp.height * (w / bmp.width))
    const ctx = c.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bmp, 0, 0, c.width, c.height)
    const b = await new Promise(r => c.toBlob(r, 'image/webp', 0.82))
    if (b && b.type === 'image/webp') out.push({ width: w, blob: b })
  }
  const dims = { width: bmp.width, height: bmp.height }
  bmp.close?.()
  return { ...dims, variants: out }
}

const stemOf = path => path.split('/').pop().replace(/\.[a-z0-9]+$/i, '')

// Tải bản nhỏ cho một ảnh gốc đã có trên máy chủ (path trong bucket). Trả số bản đã tải.
export async function uploadVariants(call, path, blob) {
  const { width, height, variants } = await makeVariants(blob)
  let n = 0
  for (const v of variants) {
    const r = await call({ action: 'upload_image', slug: 'thu-vien', variant_of: path, variant: String(v.width), name: `${stemOf(path)}-${v.width}.webp`,
      content_type: 'image/webp', content_base64: await blobToBase64(v.blob), width, height })
    if (!r.ok) throw new Error(r.data.error)
    n++
  }
  return { n, width, height }
}

// Tải một ảnh mới vào thư mục (slug bài, hoặc "thu-vien" cho ảnh tải thẳng vào thư viện) + bản nhỏ.
// meta: { alt, caption, credit } lưu làm mô tả mặc định trong thư viện ảnh.
export async function uploadWithVariants(call, folder, file, meta = {}) {
  const prep = await prepareImage(file)
  const name = `${Date.now().toString(36)}-${prep.name}`
  let dims = { width: 0, height: 0 }
  try { if (RESIZABLE.test(prep.type)) { const b = await bitmapOf(prep.blob); dims = { width: b.width, height: b.height }; b.close?.() } } catch { /* không đọc được kích thước: bỏ qua */ }
  const r = await call({ action: 'upload_image', slug: folder, name, content_type: prep.type, content_base64: await blobToBase64(prep.blob), ...dims, ...meta })
  if (!r.ok) return { error: r.data.error }
  let variants = 0
  try { variants = (await uploadVariants(call, r.data.path, prep.blob)).n } catch { /* ảnh gốc đã lưu; bản nhỏ tạo lại được trong Thư viện ảnh */ }
  return { url: r.data.url, path: r.data.path, variants }
}

// Ảnh cũ chưa có bản nhỏ: tải ảnh gốc về trình duyệt rồi tạo bản nhỏ.
export async function backfillVariants(call, media) {
  const res = await fetch(media.url, { mode: 'cors', cache: 'no-store' })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const blob = await res.blob()
  const out = await uploadVariants(call, media.path, blob.type ? blob : new Blob([blob], { type: media.content_type || 'image/jpeg' }))
  // Ảnh nhỏ sẵn (không cần bản nhỏ): vẫn ghi kích thước để không bị đếm lại.
  if (!out.n && out.width) await call({ action: 'media_save', path: media.path, width: out.width, height: out.height })
  return out
}

export const needsVariants = m => RESIZABLE.test(m.content_type || '') && !(m.variant_urls?.['800']) && !(m.width && m.width <= 800)
export const fmtBytes = n => !n ? '' : n > 1e6 ? `${(n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MB` : `${Math.round(n / 1e3)} KB`
