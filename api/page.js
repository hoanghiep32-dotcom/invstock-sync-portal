// Trang HTML cho mọi địa chỉ của thư viện: lấy index.html đã build, chèn tiêu đề, mô tả, thẻ chia sẻ,
// đường dẫn chuẩn và một bản tóm tắt tĩnh vào #root. React thay phần tóm tắt này ngay khi tải xong,
// nên người đọc không thấy khác; máy tìm kiếm và trình xem trước link đọc được nội dung thật.
import { readFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SITE, esc, clip, price, pct, dateVi, api, fnGet, originOf, firstText, DECISION_VI, GATE_VI } from './_seo.js'

let shell = null
// Khung trang: đọc dist/index.html đi kèm hàm (vercel.json includeFiles). Không gọi lại qua HTTP vì
// bản xem trước có lớp đăng nhập Vercel, khi đó hàm sẽ nhận nhầm trang đăng nhập.
async function loadShell(origin) {
  if (shell && Date.now() - shell.at < 300000) return shell.html
  let html = ''
  for (const f of [join(process.cwd(), 'dist', 'index.html'), join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'index.html')]) {
    try { html = await readFile(f, 'utf8'); break } catch { /* thử chỗ khác */ }
  }
  if (!html) {
    const headers = process.env.VERCEL_AUTOMATION_BYPASS_SECRET ? { 'x-vercel-protection-bypass': process.env.VERCEL_AUTOMATION_BYPASS_SECRET } : {}
    const r = await fetch(`${origin}/index.html`, { headers })
    html = await r.text()
  }
  if (!html.includes('<div id="root"></div>')) throw new Error('shell')
  shell = { at: Date.now(), html }
  return html
}

const TABS = { 'phien-ban': 'Phiên bản', 'chuyen-de': 'Chuyên đề', dashboard: 'Dashboard' }
// Cùng thứ tự và tên với MODULES trong src/library.jsx.
const MOD_VI = { executive_summary: 'Tóm tắt điều hành', company_intelligence: 'Hiểu doanh nghiệp', industry_macro: 'Ngành và vĩ mô',
  competitive_advantage: 'Lợi thế cạnh tranh', financial_performance: 'Kết quả tài chính', financial_forensics: 'Soi chất lượng BCTC',
  debt_liquidity: 'Nợ và thanh khoản', ownership_governance: 'Sở hữu và quản trị', assets_projects: 'Tài sản và dự án',
  growth_forecast: 'Dự phóng tăng trưởng', valuation_engine: 'Mô hình định giá', catalysts_expectations: 'Catalyst và kỳ vọng',
  scorecard_risk: 'Scorecard và rủi ro', decision_monitoring: 'Quyết định và theo dõi' }
const ORDER = Object.keys(MOD_VI)
const num1 = v => typeof v === 'number' ? v.toLocaleString('vi-VN', { maximumFractionDigits: 1 }) : v

// Trang tiếng Anh (/en/...): chỉ có nội dung khi bản dịch đã duyệt và còn khớp bản gốc tiếng Việt; không thì noindex + link về bản tiếng Việt.
async function buildEn(parts, search) {
  const san = (search.get('san') || 'HOSE').toUpperCase()
  const qs = san === 'HOSE' ? '' : `?san=${san}`
  const en = { title: `Research and articles in English · ${SITE}`, desc: 'English editions of selected InvStock stock research readings and articles. Vietnamese is the original language of this library.',
    body: '', type: 'website', robots: 'index, follow', lang: 'en' }
  const missing = (vi, title) => ({ ...en, title: `No English version yet${title ? `: ${clip(title, 70)}` : ''} · ${SITE}`, desc: 'This page is available in Vietnamese only.', robots: 'noindex, follow',
    body: `<section><h1>No English version yet</h1><p>Chưa có bản tiếng Anh cho trang này.</p><p><a href="${esc(vi)}">Read the Vietnamese original</a></p></section>`, alt: null })
  const note = vi => `<p><em>English translation of the Vietnamese original. The Vietnamese text is authoritative.</em> <a href="${esc(vi)}" hreflang="vi">Đọc bản tiếng Việt</a></p>`
  const plain = md => String(md || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#*_>|`]/g, '')
  if (!parts.length || (parts[0] === 'bai-viet' && !parts[1])) {
    const r = await fnGet('lib-translations', { action: 'list' })
    const items = (r?.items || []).filter(i => parts[0] !== 'bai-viet' || i.type === 'article')
    return { ...en, alt: { vi: parts[0] === 'bai-viet' ? '/bai-viet' : '/', en: parts[0] === 'bai-viet' ? '/en/bai-viet' : '/en' },
      body: `<h1>Research and articles in English</h1><ul>${items.map(i => `<li><a href="/en${esc(i.path)}">${esc(i.title)}</a>${i.excerpt ? `: ${esc(clip(i.excerpt, 200))}` : ''}</li>`).join('')}</ul>` }
  }
  if (parts[0] === 'bai-viet' && parts[1]) {
    const slug = parts[1].toLowerCase(), vi = `/bai-viet/${slug}`
    const r = await fnGet('lib-translations', { action: 'get', type: 'article', slug })
    if (!r?.available) return missing(vi, r?.source?.title)
    const t = r.translation, a = r.source
    return { ...en, type: 'article', title: `${clip(t.title, 90)} · ${SITE}`, desc: clip(t.excerpt || plain(t.body_md)), image: a.cover_image, robots: a.noindex ? 'noindex, follow' : en.robots,
      alt: { vi, en: `/en${vi}` }, body: `<article><p><a href="/en">English</a></p><h1>${esc(t.title)}</h1>${note(vi)}<p>${esc(clip(plain(t.body_md), 900))}</p></article>`,
      ld: { '@type': 'Article', headline: clip(t.title, 110), datePublished: a.written_at || t.published_at, dateModified: t.updated_at, inLanguage: 'en', image: a.cover_image || undefined,
        translationOfWork: { '@type': 'Article', inLanguage: 'vi', headline: clip(a.title, 110) } } }
  }
  if (parts[0] === 'co-phieu' && parts[1]) {
    const t = parts[1].toUpperCase()
    const id = parts[2] === 'chuyen-de' && parts[3] ? parts[3].toLowerCase() : ''
    const vi = id ? `/co-phieu/${encodeURIComponent(t)}/chuyen-de/${id}${qs}` : `/co-phieu/${encodeURIComponent(t)}${qs}`
    const r = await fnGet('lib-translations', { action: 'ticker', ticker: t, exchange: san })
    let pack = id ? (r?.notes || []).find(x => x.source?.note_version_id === id) : r?.main
    if (pack?.available && id) pack = await fnGet('lib-translations', { action: 'get', type: 'narrative', id: pack.source.narrative_id })
    if (!pack?.available) return missing(vi, pack?.source?.title)
    const tr = pack.translation
    return { ...en, type: 'article', title: `${clip(tr.title, 90)} · ${t} · ${SITE}`, desc: clip(plain(tr.body_md).replace(/^\s*[^\n]*\n/, '')),
      alt: { vi, en: `/en${vi}` }, body: `<article><p><a href="/en">English</a> › ${esc(t)}</p><h1>${esc(tr.title)}</h1>${note(vi)}<p>${esc(clip(plain(tr.body_md), 900))}</p></article>`,
      ld: { '@type': 'Article', headline: clip(tr.title, 110), datePublished: tr.published_at, inLanguage: 'en', about: t } }
  }
  return missing(`/${parts.join('/')}${qs}`)
}

async function build(path, search, origin) {
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent)
  if (parts[0] === 'en') return buildEn(parts.slice(1), search)
  const san = (search.get('san') || 'HOSE').toUpperCase()
  const base = { title: `Thư viện nghiên cứu cổ phiếu · ${SITE}`, desc: 'Báo cáo phân tích cổ phiếu Việt Nam có phiên bản: luận điểm, định giá, điểm chất lượng, rủi ro và lịch sử thay đổi của từng mã.', body: '', type: 'website', robots: 'index, follow', canonical: path, ld: null }

  if (parts[0] === 'co-phieu' && parts[1]) {
    const t = parts[1].toUpperCase()
    const item = { href: `/co-phieu/${encodeURIComponent(t)}${san === 'HOSE' ? '' : `?san=${san}`}` }
    if (parts[2] === 'chuyen-de' && parts[3]) {
      const n = await api({ action: 'note', id: parts[3].toLowerCase() })
      // Không thấy có thể là bài chỉ dành cho thành viên: trả 200 để ứng dụng vẫn mở và người đọc đăng nhập được.
      if (!n) return { ...base, title: `Chuyên đề ${t} · ${SITE}`, robots: 'noindex, follow' }
      const q = n.payload?.research_question || n.research_question || ''
      return { ...base, type: 'article', title: `${clip(n.title, 90)} · ${SITE}`, desc: clip(q || firstText(n.payload?.body)),
        body: `<article><p><a href="${item.href}">${esc(t)}</a> · Chuyên đề</p><h1>${esc(n.title)}</h1>${q ? `<p>${esc(q)}</p>` : ''}<p>${esc(clip(n.payload?.body?.text, 600))}</p></article>`,
        ld: { '@type': 'Article', headline: clip(n.title, 110), datePublished: n.published_at, about: t } }
    }
    const d = parts[2] === 'ban' && parts[3] ? await api({ action: 'record', id: parts[3].toLowerCase() }) : await api({ action: 'research', ticker: t, exchange: san })
    if (!d) return { ...base, title: `${t} · ${SITE}`, desc: `Chưa có báo cáo công khai cho mã ${t}.`, robots: 'noindex, follow', status: parts[2] === 'ban' ? 200 : 404 }
    const p = d.payload || {}
    const summary = firstText(p.modules?.executive_summary) || firstText(p.decision)
    const head = `${t} – ${d.company || t}`
    const facts = [
      ['Kết luận', DECISION_VI[d.decision_status] || d.decision_status], ['Mức rủi ro', GATE_VI[d.risk_gate] || d.risk_gate],
      ['Điểm chất lượng', d.official_total != null ? num1(d.official_total) : d.normalized_score != null ? `${num1(d.normalized_score)}/100 (tạm tính)` : '—'],
      ['Giá trị ước tính', price(d.fair_value)], ['Biên an toàn', pct(d.mos)], ['Dữ liệu đến', dateVi(d.cutoff)]
    ]
    const old = parts[2] === 'ban'
    const tab = TABS[parts[2]] || ''
    const title = `${head}${tab ? ` · ${tab}` : old ? ` · Bản R${d.revision}` : ''}: ${facts[0][1]}, giá trị ước tính ${price(d.fair_value)} · ${SITE}`
    const desc = clip(`${d.company || t} (${t}, ${d.exchange || san}) R${d.revision}, dữ liệu đến ${dateVi(d.cutoff)}. ${summary}`)
    const sections = Object.keys(p.modules || {}).sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99)).map(k => MOD_VI[k] || k.replace(/_/g, ' '))
    return { ...base, type: 'article', title, desc, robots: old && d.role !== 'current' ? 'noindex, follow' : 'index, follow',
      body: `<article><p><a href="/">Thư viện</a> › ${esc(d.sector || '')}</p><h1>${esc(head)}</h1><p>Báo cáo phân tích đầy đủ, bản R${esc(d.revision)}${old && d.role !== 'current' ? ' (bản lịch sử)' : ''}.</p>
<dl>${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>${summary ? `<p>${esc(clip(summary, 700))}</p>` : ''}
${sections.length ? `<p>Các phần: ${esc(sections.join(', '))}.</p>` : ''}<p><a href="${item.href.replace(/(\?|$)/, '/phien-ban$1')}">Các phiên bản</a> · <a href="${item.href.replace(/(\?|$)/, '/chuyen-de$1')}">Chuyên đề</a></p></article>`,
      ld: { '@type': 'Article', headline: clip(`${head}: báo cáo phân tích cổ phiếu`, 110), datePublished: d.published_at || d.as_of, dateModified: d.as_of,
        about: { '@type': 'Corporation', name: d.company, tickerSymbol: `${d.exchange || san}:${t}` }, inLanguage: 'vi' } }
  }

  if (parts[0] === 'nganh' || !parts.length) {
    const list = await api({ action: 'list' })
    const items = list?.research || []
    const links = items.map(i => `<li><a href="/co-phieu/${encodeURIComponent(i.ticker)}${(i.exchange || 'HOSE') === 'HOSE' ? '' : `?san=${i.exchange}`}">${esc(i.ticker)} – ${esc(i.company || '')}</a>: ${esc(DECISION_VI[i.decision_status] || '')}, giá trị ước tính ${esc(price(i.fair_value))}</li>`).join('')
    if (parts[0] === 'nganh') return { ...base, title: `Ngành theo chuẩn ICB · Thư viện ${SITE}`, desc: 'Duyệt báo cáo phân tích cổ phiếu theo ngành ICB.', body: `<h1>Ngành</h1><ul>${links}</ul>` }
    return { ...base, desc: items.length ? clip(`${items.length} báo cáo phân tích đầy đủ: ${items.map(i => i.ticker).join(', ')}. ${base.desc}`) : base.desc, body: `<h1>Thư viện nghiên cứu</h1><ul>${links}</ul>` }
  }

  if (parts[0] === 'bai-viet') {
    // Bài viết (lib-articles): trang bài có tiêu đề, mô tả, ảnh chia sẻ; danh sách có liên kết tới từng bài.
    if (parts[1] && !['chuyen-muc', 'the', 'tim'].includes(parts[1])) {
      const r = await fnGet('lib-articles', { action: 'get', slug: parts[1].toLowerCase() })
      const a = r?.article
      if (!a) return { ...base, title: `Bài viết · ${SITE}`, robots: 'noindex, follow' } // có thể là bài chỉ dành cho thành viên: vẫn trả 200 để ứng dụng mở
      const text = String(a.body_md || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#*_>|`]/g, '')
      // Tab "Chia sẻ và Google" trong trình soạn: tiêu đề, mô tả, ảnh chia sẻ riêng; noindex = không cho Google đưa vào kết quả.
      return { ...base, type: 'article', title: a.seo_title ? clip(a.seo_title, 110) : `${clip(a.title, 90)} · ${SITE}`, desc: clip(a.seo_description || a.excerpt || text),
        image: a.share_image || a.cover_image, robots: a.noindex ? 'noindex, follow' : base.robots,
        body: `<article><p><a href="/bai-viet">Bài viết</a></p><h1>${esc(a.title)}</h1><p>${esc(dateVi(a.written_at))}</p><p>${esc(clip(text, 900))}</p></article>`,
        ld: { '@type': 'Article', headline: clip(a.title, 110), datePublished: a.written_at || a.published_at, dateModified: a.updated_at, image: a.cover_image || undefined, inLanguage: 'vi',
          author: a.author ? { '@type': 'Person', name: a.author } : undefined } }
    }
    const params = parts[1] === 'chuyen-muc' && parts[2] ? { action: 'list', limit: 50, cat: parts[2] } : parts[1] === 'the' && parts[2] ? { action: 'list', limit: 50, tag: parts[2] } : { action: 'list', limit: 50 }
    const r = await fnGet('lib-articles', params)
    const list = r?.articles || []
    return { ...base, title: `Bài viết kinh tế, tài chính · ${SITE}`, desc: 'Bài viết về kinh tế, tài chính cá nhân, bảo hiểm và bài học từ các nền kinh tế, viết đơn giản và dễ hiểu.',
      robots: parts[1] === 'tim' ? 'noindex, follow' : base.robots,
      body: `<h1>Bài viết</h1><ul>${list.map(a => `<li><a href="/bai-viet/${esc(a.slug)}">${esc(a.title)}</a> · ${esc(dateVi(a.written_at))}</li>`).join('')}</ul>` }
  }

  if (parts[0] === 'thuat-ngu') {
    const g = await api({ action: 'glossary' }, 600000)
    const terms = g?.terms || []
    if (parts[1]) {
      const term = terms.find(x => x.slug === parts[1])
      if (term) return { ...base, title: `${term.term}${term.vi_name ? ` (${term.vi_name})` : ''} là gì? · Thuật ngữ ${SITE}`, desc: clip(term.short_def || term.body),
        body: `<article><h1>${esc(term.term)}</h1><p>${esc(term.short_def || '')}</p><p>${esc(clip(term.body, 800))}</p></article>`, ld: { '@type': 'DefinedTerm', name: term.term, description: clip(term.short_def, 300) } }
    }
    return { ...base, title: `Thư viện thuật ngữ đầu tư · ${SITE}`, desc: `${terms.length} thuật ngữ tài chính, định giá và phân tích cổ phiếu, giải thích bằng tiếng Việt.`,
      body: `<h1>Thư viện thuật ngữ</h1><ul>${terms.map(x => `<li><a href="/thuat-ngu/${encodeURIComponent(x.slug)}">${esc(x.term)}</a></li>`).join('')}</ul>` }
  }
  return { ...base, robots: parts[0] === 'compare' ? 'noindex, follow' : base.robots }
}

export default async function handler(req, res) {
  const origin = originOf(req)
  const u = new URL(req.url, origin)
  const path = '/' + (u.searchParams.get('p') || '').replace(/^\/+/, '')
  u.searchParams.delete('p')
  let html
  try { html = await loadShell(origin) } catch { res.status(502).send('Không tải được trang'); return }
  let m
  try { m = await build(path, u.searchParams, origin) } catch { m = { title: `Thư viện nghiên cứu · ${SITE}`, desc: '', body: '', type: 'website', robots: 'index, follow', canonical: path } }
  const qs = u.searchParams.get('san') ? `?san=${encodeURIComponent(u.searchParams.get('san'))}` : ''
  const canonical = `${origin}${m.canonical || path}${qs}`
  // Bản tiếng Anh song song: trang tiếng Việt có bản dịch đã duyệt thì khai báo hreflang cho cả hai chiều.
  if (!m.lang && !m.alt && /^\/(bai-viet\/[^/]+|co-phieu\/[^/]+(\/chuyen-de\/[^/]+)?)$/.test(m.canonical || path)) {
    const list = await fnGet('lib-translations', { action: 'list' }, 600000).catch(() => null)
    const key = `${decodeURIComponent(m.canonical || path).toUpperCase()}${qs.toUpperCase()}`
    const hit = (list?.items || []).find(i => decodeURIComponent(i.path).toUpperCase() === key)
    if (hit) m.alt = { vi: `${m.canonical || path}${qs}`, en: `/en${hit.path}` }
  }
  const alt = m.alt ? `\n    <link rel="alternate" hreflang="vi" href="${esc(origin + m.alt.vi)}" /><link rel="alternate" hreflang="en" href="${esc(origin + m.alt.en)}" /><link rel="alternate" hreflang="x-default" href="${esc(origin + m.alt.vi)}" />` : ''
  const ld = m.ld ? `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...m.ld, url: canonical }).replace(/</g, '\\u003c')}</script>` : ''
  const head = `<title>${esc(m.title)}</title>
    <meta name="description" content="${esc(m.desc)}" />
    <meta name="robots" content="${m.robots}" />
    <link rel="canonical" href="${esc(canonical)}" />
    <meta property="og:site_name" content="${SITE}" /><meta property="og:locale" content="${m.lang === 'en' ? 'en_US' : 'vi_VN'}" />${m.alt ? `<meta property="og:locale:alternate" content="${m.lang === 'en' ? 'vi_VN' : 'en_US'}" />` : ''}${alt}
    <meta property="og:type" content="${m.type}" /><meta property="og:title" content="${esc(m.title)}" />
    <meta property="og:description" content="${esc(m.desc)}" /><meta property="og:url" content="${esc(canonical)}" />
    <meta property="og:image" content="${esc(m.image || `${origin}/og-default.png`)}" /><meta name="twitter:card" content="summary_large_image" />${ld}`
  const out = (m.lang === 'en' ? html.replace('<html lang="vi">', '<html lang="en">') : html).replace(/\s*<meta (name="description"|property="og:[a-z_]+")[^>]*>/g, '').replace(/<title>[\s\S]*?<\/title>/, head)
    .replace('<div id="root"></div>', `<div id="root"><div style="max-width:860px;margin:0 auto;padding:24px;font-family:system-ui,sans-serif;line-height:1.6">${m.body || ''}</div></div>`)
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=86400')
  res.status(m.status || 200).send(out)
}
