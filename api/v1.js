// API công khai, chỉ đọc: /api/v1/... (vercel.json chuyển mọi đường dẫn con về hàm này với ?p=).
// Chỉ trả nội dung đã xuất bản ở chế độ công khai: hàm gọi thư viện không kèm token người dùng.
// Không chứa bí mật. Bản thu hồi không có số liệu (máy chủ đã lọc).
import { api, originOf } from './_seo.js'
import { openapi } from './_openapi.js'

const VERSION = '1.0'
const DOCS = '/api/v1'

// Các trường tóm tắt của một bản phân tích; giá là giá tham chiếu trong báo cáo, không phải giá trực tiếp.
function summary(r, origin) {
  const ex = (r.exchange || 'HOSE').toUpperCase()
  const q = ex === 'HOSE' ? '' : `?san=${ex}`
  return {
    ticker: r.ticker, exchange: ex, company: r.company ?? null, sector: r.sector ?? null, icb_code: r.icb_code ?? null,
    record_id: r.record_id, revision: r.revision ?? null, as_of: r.as_of ?? null, data_cutoff: r.cutoff ?? null,
    published_at: r.published_at ?? r.became_current_at ?? null,
    decision: r.decision_status ?? null, thesis: r.thesis_status ?? null, risk_gate: r.risk_gate ?? null,
    reference_price: r.price ?? null, reference_price_date: r.price_date ?? null,
    fair_value: r.fair_value ?? null, margin_of_safety: r.mos ?? null, upside: r.upside ?? null, required_margin_of_safety: r.required_mos ?? null,
    max_buy_price: r.max_buy ?? null,
    score: { official: r.official_total ?? null, provisional: r.normalized_score ?? null, coverage_pct: r.score_coverage ?? null, confidence: r.score_confidence ?? null },
    sha256: r.sha256 ?? null,
    links: { page: `${origin}/co-phieu/${encodeURIComponent(r.ticker)}${q}`, api: `${origin}/api/v1/stocks/${encodeURIComponent(r.ticker)}${q}` }
  }
}

const send = (res, status, body, ttl = 300) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Cache-Control', status === 200 ? `public, max-age=60, s-maxage=${ttl}, stale-while-revalidate=86400` : 'no-store')
  res.status(status).send(JSON.stringify(status === 200 ? { api_version: VERSION, ...body } : { api_version: VERSION, error: body }, null, 2))
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') { res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS'); res.status(204).end(); return }
  if (req.method !== 'GET') return send(res, 405, { code: 'method_not_allowed', message: 'Chỉ hỗ trợ GET.' })
  const origin = originOf(req)
  const u = new URL(req.url, origin)
  const parts = (u.searchParams.get('p') || '').split('/').filter(Boolean).map(decodeURIComponent)
  const san = (u.searchParams.get('san') || 'HOSE').toUpperCase()
  if (!/^[A-Z]{2,10}$/.test(san)) return send(res, 400, { code: 'bad_exchange', message: 'Tham số san không hợp lệ.' })

  // Trả nguyên tài liệu OpenAPI (không bọc api_version) để công cụ nhập như GPT Actions đọc được.
  if (parts[0] === 'openapi.json' && !parts[1]) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=3600, stale-while-revalidate=86400')
    return res.status(200).send(JSON.stringify(openapi(origin), null, 2))
  }

  if (!parts.length) return send(res, 200, {
    name: 'InvStock – API thư viện nghiên cứu (chỉ đọc)',
    note: 'Chỉ gồm nội dung đã xuất bản công khai. Giá trong báo cáo là giá tham chiếu tại ngày phân tích, không phải giá trực tiếp. Không phải khuyến nghị đầu tư.',
    endpoints: {
      [`GET ${DOCS}/stocks`]: 'Danh sách mã có báo cáo hiện hành. Lọc: ?nganh=<mã ICB>, ?ket-luan=WATCH, ?san=HNX (lọc sàn).',
      [`GET ${DOCS}/stocks/{ticker}`]: 'Tóm tắt bản hiện hành. Thêm ?full=1 để lấy toàn bộ nội dung bài. Sàn khác HOSE: ?san=HNX.',
      [`GET ${DOCS}/stocks/{ticker}/versions`]: 'Các phiên bản đã xuất bản, cũ đến mới.',
      [`GET ${DOCS}/stocks/{ticker}/versions/{record_id}`]: 'Một phiên bản cụ thể (kèm nội dung).',
      [`GET ${DOCS}/stocks/{ticker}/compare?from=<record_id>&to=<record_id>`]: 'So sánh số liệu chính giữa hai phiên bản.',
      [`GET ${DOCS}/openapi.json`]: 'Mô tả OpenAPI 3.1 (dùng cho GPT Actions).',
      [`GET ${DOCS}/glossary`]: 'Thuật ngữ. Thêm /{slug} để lấy một thuật ngữ.'
    },
    cache: 'Dữ liệu được lưu đệm tối đa khoảng 5 phút.'
  }, 3600)

  if (parts[0] === 'stocks' && !parts[1]) {
    const list = await api({ action: 'list' })
    if (!list) return send(res, 502, { code: 'upstream_unavailable', message: 'Không đọc được thư viện, thử lại sau.' })
    let items = (list.research || []).filter(r => !r.visibility || r.visibility === 'public').map(r => summary(r, origin))
    const nganh = u.searchParams.get('nganh'), kl = (u.searchParams.get('ket-luan') || '').toUpperCase()
    if (u.searchParams.get('san')) items = items.filter(i => i.exchange === san)
    if (nganh) items = items.filter(i => i.icb_code && String(i.icb_code).startsWith(nganh))
    if (kl) items = items.filter(i => i.decision === kl)
    items.sort((a, b) => a.ticker.localeCompare(b.ticker))
    return send(res, 200, { count: items.length, items })
  }

  if (parts[0] === 'stocks' && parts[1]) {
    const t = parts[1].toUpperCase()
    if (!/^[A-Z0-9]{2,10}$/.test(t)) return send(res, 400, { code: 'bad_ticker', message: 'Mã cổ phiếu không hợp lệ.' })
    if (parts[2] === 'versions' && parts[3]) {
      const id = parts[3].toLowerCase()
      if (!/^[0-9a-f-]{36}$/.test(id)) return send(res, 400, { code: 'bad_record_id', message: 'record_id không hợp lệ.' })
      const d = await api({ action: 'record', id })
      if (!d || String(d.ticker).toUpperCase() !== t) return send(res, 404, { code: 'not_found', message: 'Không có phiên bản công khai này.' })
      return send(res, 200, { ...summary(d, origin), role: d.role ?? null, superseded_at: d.superseded_at ?? null, content: d.payload ?? null }, 3600)
    }
    if (parts[2] === 'compare' && !parts[3]) {
      const a = (u.searchParams.get('from') || '').toLowerCase(), b = (u.searchParams.get('to') || '').toLowerCase()
      if (!/^[0-9a-f-]{36}$/.test(a) || !/^[0-9a-f-]{36}$/.test(b)) return send(res, 400, { code: 'bad_record_id', message: 'Cần from và to là record_id hợp lệ.' })
      const [x, y] = await Promise.all([api({ action: 'record', id: a }), api({ action: 'record', id: b })])
      if (!x || !y || String(x.ticker).toUpperCase() !== t || String(y.ticker).toUpperCase() !== t) return send(res, 404, { code: 'not_found', message: 'Không có một trong hai phiên bản công khai này.' })
      const sa = summary(x, origin), sb = summary(y, origin), changes = {}
      for (const k of ['revision', 'as_of', 'data_cutoff', 'decision', 'thesis', 'risk_gate', 'reference_price', 'reference_price_date', 'fair_value', 'margin_of_safety', 'upside', 'required_margin_of_safety', 'max_buy_price', 'sha256'])
        if (JSON.stringify(sa[k]) !== JSON.stringify(sb[k])) changes[k] = { before: sa[k] ?? null, after: sb[k] ?? null }
      for (const k of Object.keys({ ...sa.score, ...sb.score })) if (sa.score[k] !== sb.score[k]) changes[`score.${k}`] = { before: sa.score[k] ?? null, after: sb.score[k] ?? null }
      return send(res, 200, { ticker: t, from: sa, to: sb, changes }, 3600)
    }
    if (parts[2] === 'versions') {
      const h = await api({ action: 'history', ticker: t, exchange: san })
      if (!h) return send(res, 502, { code: 'upstream_unavailable', message: 'Không đọc được thư viện, thử lại sau.' })
      const items = (h.items || []).filter(r => !r.visibility || r.visibility === 'public' || r.role === 'withdrawn').map(r => r.role === 'withdrawn'
        ? { record_id: r.record_id, revision: r.revision, role: 'withdrawn', withdrawn_at: r.withdrawn_at }
        : { ...summary(r, origin), role: r.role, first_published_at: r.first_published_at, superseded_at: r.superseded_at ?? null,
            change_log: r.change_log ?? null, links: { api: `${origin}/api/v1/stocks/${encodeURIComponent(t)}/versions/${r.record_id}` } })
      if (!items.length) return send(res, 404, { code: 'not_found', message: `Chưa có báo cáo công khai cho ${t}.` })
      return send(res, 200, { ticker: t, exchange: san, count: items.length, items })
    }
    if (parts[2]) return send(res, 404, { code: 'not_found', message: 'Đường dẫn không tồn tại. Xem /api/v1.' })
    const d = await api({ action: 'research', ticker: t, exchange: san })
    if (!d) return send(res, 404, { code: 'not_found', message: `Chưa có báo cáo công khai cho ${t}.` })
    const full = u.searchParams.get('full') === '1'
    if (d.icb_code == null) { const l = await api({ action: 'list' }); d.icb_code = l?.research?.find(r => r.ticker === d.ticker && (r.exchange || 'HOSE') === (d.exchange || 'HOSE'))?.icb_code ?? null }
    return send(res, 200, { ...summary(d, origin), sections: Object.keys(d.payload?.modules || {}), ...(full ? { content: d.payload ?? null } : {}) })
  }

  if (parts[0] === 'glossary') {
    const g = await api({ action: 'glossary' }, 600000)
    if (!g) return send(res, 502, { code: 'upstream_unavailable', message: 'Không đọc được thư viện, thử lại sau.' })
    const pick = x => ({ slug: x.slug, term: x.term, full_name: x.full_name ?? null, vi_name: x.vi_name ?? null, short_def: x.short_def ?? null,
      body: x.body ?? null, formula: x.formula ?? null, example: x.example ?? null, related: x.related ?? [], updated_at: x.updated_at ?? null,
      links: { page: `${origin}/thuat-ngu/${encodeURIComponent(x.slug)}` } })
    if (parts[1]) {
      const x = (g.terms || []).find(z => z.slug === parts[1])
      return x ? send(res, 200, pick(x), 3600) : send(res, 404, { code: 'not_found', message: 'Không có thuật ngữ này.' })
    }
    return send(res, 200, { count: (g.terms || []).length, items: (g.terms || []).map(pick) }, 3600)
  }

  return send(res, 404, { code: 'not_found', message: 'Đường dẫn không tồn tại. Xem /api/v1.' })
}
