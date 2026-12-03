// sitemap.xml: trang chủ, ngành, thuật ngữ, và trang bản hiện hành của mỗi mã công khai (kèm ngày cập nhật).
import { api, fnGet, originOf, esc } from './_seo.js'

export default async function handler(req, res) {
  const origin = originOf(req)
  const [list, gl, arts, en] = await Promise.all([api({ action: 'list' }), api({ action: 'glossary' }, 600000), fnGet('lib-articles', { action: 'list', limit: 100 }, 600000),
    fnGet('lib-translations', { action: 'list' }, 600000)])
  const urls = [{ loc: '/', mod: list?.research?.map(i => i.published_at).sort().pop() }, { loc: '/thu-vien', mod: list?.research?.map(i => i.published_at).sort().pop() }, { loc: '/nganh' }, { loc: '/thuat-ngu' }]
  for (const i of list?.research || []) {
    if (i.visibility && i.visibility !== 'public') continue
    const href = `/co-phieu/${encodeURIComponent(i.ticker)}${(i.exchange || 'HOSE') === 'HOSE' ? '' : `?san=${i.exchange}`}`
    urls.push({ loc: href, mod: i.published_at }, { loc: href.replace(/(\?|$)/, '/phien-ban$1'), mod: i.published_at })
  }
  if (arts?.articles?.length) urls.push({ loc: '/bai-viet', mod: arts.articles[0].published_at })
  for (const a of arts?.articles || []) if (a.visibility === 'public' && !a.noindex) urls.push({ loc: `/bai-viet/${encodeURIComponent(a.slug)}`, mod: a.updated_at })
  // Bản tiếng Anh đã duyệt (đã lọc: chỉ bản còn khớp bản gốc và bản gốc công khai).
  if (en?.items?.length) urls.push({ loc: '/en', mod: en.items[0].published_at })
  for (const i of en?.items || []) if (!i.noindex) urls.push({ loc: `/en${i.path}`, mod: i.updated_at })
  for (const t of gl?.terms || []) urls.push({ loc: `/thuat-ngu/${encodeURIComponent(t.slug)}`, mod: t.updated_at })
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u =>
    `  <url><loc>${esc(origin + u.loc)}</loc>${u.mod ? `<lastmod>${new Date(u.mod).toISOString().slice(0, 10)}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`
  res.setHeader('Content-Type', 'application/xml; charset=utf-8')
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=600')
  res.status(200).send(xml)
}
