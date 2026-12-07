// Link lịch iCal của admin: /lich/<token>.ics (vercel.json chuyển về đây với ?t=<token>).
// Google Calendar, Apple Calendar đăng ký link này để tự cập nhật lịch đăng bài và nhắc nhở.
// Token bí mật nằm trong link (do admin tạo trong mục Lịch), hàm lib-calendar kiểm tra. Không chứa bí mật trong code.
import { SB_URL, SB_KEY, originOf } from './_seo.js'

export default async function handler(req, res) {
  const t = String(req.query.t || '').replace(/\.ics$/i, '')
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(t) || !SB_URL) return res.status(404).send('Not found')
  const url = new URL(`${SB_URL}/functions/v1/lib-calendar`)
  url.searchParams.set('feed', t)
  url.searchParams.set('origin', originOf(req))
  try {
    const r = await fetch(url, { headers: { apikey: SB_KEY, 'x-calendar-agent': String(req.headers['user-agent'] || '').slice(0, 200) } })
    const body = await r.text()
    res.setHeader('Content-Type', r.ok ? 'text/calendar; charset=utf-8' : 'text/plain; charset=utf-8')
    res.setHeader('Cache-Control', 'private, max-age=300')
    res.setHeader('X-Robots-Tag', 'noindex, nofollow')
    res.status(r.ok ? 200 : r.status === 404 ? 404 : 502).send(body)
  } catch {
    res.status(502).send('Calendar unavailable')
  }
}
