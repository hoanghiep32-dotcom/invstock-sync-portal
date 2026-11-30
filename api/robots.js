// robots.txt: cho phép lập chỉ mục thư viện, chặn admin và trang so sánh (tổ hợp vô hạn), trỏ tới sitemap.
// /api/v1 (API công khai chỉ đọc) được mở để ChatGPT và công cụ nghiên cứu tự động đọc được; các hàm /api/ khác vẫn chặn.
// Bản xem trước của Vercel (*.vercel.app) chặn toàn bộ để không trùng nội dung với tên miền chính.
import { originOf } from './_seo.js'

export default function handler(req, res) {
  const origin = originOf(req)
  const preview = process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production'
  const body = preview ? 'User-agent: *\nDisallow: /\n'
    : `User-agent: *\nAllow: /\nAllow: /api/v1\nDisallow: /admin\nDisallow: /compare\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`
  res.setHeader('Content-Type', 'text/plain; charset=utf-8')
  res.setHeader('Cache-Control', 'public, max-age=3600')
  res.status(200).send(body)
}
