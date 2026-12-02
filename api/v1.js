// API công khai, chỉ đọc: /api/v1/... (vercel.json chuyển mọi đường dẫn con về hàm này với ?p=).
// Chỉ trả nội dung đã xuất bản ở chế độ công khai: hàm gọi thư viện không kèm token người dùng.
// Không chứa bí mật. Bản thu hồi không có số liệu (máy chủ đã lọc).
import { createHash } from 'node:crypto'
import { api, fnGet, originOf } from './_seo.js'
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const sha256Text = t => createHash('sha256').update(Buffer.from(String(t), 'utf8')).digest('hex')
const narr = params => fnGet('lib-narratives', params)
const enc = encodeURIComponent

// Ghi chú về mã băm, trả kèm nội dung để máy đọc tự động biết cái gì kiểm tra được.
const HASH_NOTE = {
  record: 'sha256 tính trên bytes gốc của file JSON đã tải lên. Trường content là JSON đã đọc và ghi lại, nên băm lại content sẽ không ra đúng sha256 này; dùng sha256 làm định danh phiên bản.',
  note: 'sha256 tính trên bytes gốc của file Note. content là JSON đã đọc và ghi lại, không dùng để băm lại.',
  narrative: 'body_sha256 tính trên bytes UTF-8 của body. body_sha256_verified cho biết máy chủ API đã băm lại body và khớp.'
}

const noteSummary = (n, t, origin, q = '') => ({
  note_version_id: n.note_version_id, note_id: n.note_id, note_version: n.note_version ?? null, topic: n.topic ?? null, title: n.title ?? null,
  outcome: n.outcome ?? null, base_record_id: n.base_record_id ?? null, as_of: n.as_of ?? null, data_cutoff: n.cutoff ?? null,
  reviewed_at: n.reviewed_at ?? null, published_at: n.published_at ?? null, modules: (n.links || []).map(l => ({ module: l.module_key, role: l.role })),
  links: { api: `${origin}/api/v1/stocks/${enc(t)}/notes/${n.note_version_id}${q}`, page: `${origin}/co-phieu/${enc(t)}/chuyen-de/${n.note_version_id}${q}` }
})
const narrSummary = (n, t, origin, q = '') => ({
  narrative_id: n.narrative_id, version: n.version ?? null, title: n.title ?? null, subtitle: n.subtitle ?? null,
  target_type: n.target_type, record_id: n.record_id ?? null, note_version_id: n.note_version_id ?? null, target_sha256: n.target_sha256 ?? null,
  body_sha256: n.body_sha256 ?? null, data_cutoff: n.cutoff ?? null, edited_on: n.edited_on ?? null, published_at: n.published_at ?? null,
  words: n.words ?? null, reading_minutes: n.reading_minutes ?? null,
  links: { api: `${origin}/api/v1/stocks/${enc(t)}/narratives/${n.narrative_id}${q}` }
})

// Chạy lần lượt theo nhóm nhỏ để không dồn quá nhiều lời gọi một lúc.
async function mapLimit(xs, n, f) { const out = []; for (let i = 0; i < xs.length; i += n) out.push(...await Promise.all(xs.slice(i, i + n).map(f))); return out }

const send = (res, status, body, ttl = 300, swr = 86400) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Cache-Control', status === 200 ? `public, max-age=60, s-maxage=${ttl}, stale-while-revalidate=${swr}` : 'no-store')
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
      [`GET ${DOCS}/stocks/{ticker}/notes`]: 'Chuyên đề (Research Note) đã xuất bản công khai; /{note_version_id} để lấy nội dung.',
      [`GET ${DOCS}/stocks/{ticker}/narratives`]: 'Bài đọc (Research Narrative) đã xuất bản công khai; /{narrative_id} để lấy toàn văn Markdown.',
      [`GET ${DOCS}/stocks/{ticker}/manifests`]: 'Manifest khối của từng phiên bản (khối nào đổi, khối nào kế thừa).',
      [`GET ${DOCS}/stocks/{ticker}/bundle`]: 'Hồ sơ gọn cho nghiên cứu tự động: bản hiện hành, các phiên bản, chuyên đề, bài đọc, manifest bản hiện hành.',
      [`GET ${DOCS}/changes?since=<ISO 8601>`]: 'Những gì đã xuất bản từ mốc thời gian (phiên bản, chuyên đề, bài đọc), mới nhất trước.',
      [`GET ${DOCS}/openapi.json`]: 'Mô tả OpenAPI 3.1 (dùng cho GPT Actions).',
      [`GET ${DOCS}/glossary`]: 'Thuật ngữ. Thêm /{slug} để lấy một thuật ngữ.'
    },
    cache: 'Dữ liệu được lưu đệm tối đa khoảng 5 phút.'
  }, 3600)

  if (parts[0] === 'changes' && !parts[1]) {
    const sinceRaw = u.searchParams.get('since') || ''
    const since = sinceRaw ? new Date(sinceRaw) : new Date(Date.now() - 30 * 864e5)
    if (isNaN(since)) return send(res, 400, { code: 'bad_since', message: 'since phải là ngày giờ ISO 8601, ví dụ 2026-11-01 hoặc 2026-11-01T00:00:00Z.' })
    const list = await api({ action: 'list' })
    if (!list) return send(res, 502, { code: 'upstream_unavailable', message: 'Không đọc được thư viện, thử lại sau.' })
    const stocks = (list.research || []).filter(r => !r.visibility || r.visibility === 'public').map(r => ({ t: r.ticker, ex: (r.exchange || 'HOSE').toUpperCase() }))
    const after = v => v && new Date(v) >= since
    const events = (await mapLimit(stocks, 4, async ({ t, ex }) => {
      const q = ex === 'HOSE' ? '' : `?san=${ex}`
      const [h, n, r] = await Promise.all([api({ action: 'history', ticker: t, exchange: ex }), api({ action: 'notes', ticker: t, exchange: ex }), narr({ action: 'list', ticker: t, exchange: ex })])
      const out = []
      for (const v of h?.items || []) {
        if (v.role === 'withdrawn') { if (after(v.withdrawn_at)) out.push({ at: v.withdrawn_at, kind: 'version_withdrawn', ticker: t, exchange: ex, record_id: v.record_id, revision: v.revision ?? null }); continue }
        if (v.visibility && v.visibility !== 'public') continue
        if (after(v.first_published_at)) out.push({ at: v.first_published_at, kind: 'version_published', ticker: t, exchange: ex, record_id: v.record_id, revision: v.revision ?? null,
          sha256: v.sha256 ?? null, role: v.role, links: { api: `${origin}/api/v1/stocks/${enc(t)}/versions/${v.record_id}` } })
      }
      for (const x of n?.notes || []) if (x.visibility === 'public' && after(x.published_at))
        out.push({ at: x.published_at, kind: 'note_published', ticker: t, exchange: ex, ...noteSummary(x, t, origin, q) })
      for (const x of r?.narratives || []) if (x.visibility === 'public' && after(x.published_at))
        out.push({ at: x.published_at, kind: 'narrative_published', ticker: t, exchange: ex, ...narrSummary(x, t, origin, q) })
      return out
    })).flat().sort((a, b) => String(b.at).localeCompare(String(a.at)))
    // Trang chủ đọc luồng này: giữ tạm 1 phút để bài vừa xuất bản hiện lên nhanh.
    return send(res, 200, { since: since.toISOString(), count: events.length, items: events.slice(0, 200), truncated: events.length > 200 }, 60, 60)
  }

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
    const q = san === 'HOSE' ? '' : `?san=${san}`
    if (parts[2] === 'notes') {
      const n = await api({ action: 'notes', ticker: t, exchange: san })
      if (!n) return send(res, 502, { code: 'upstream_unavailable', message: 'Không đọc được thư viện, thử lại sau.' })
      const notes = (n.notes || []).filter(x => x.visibility === 'public')
      if (!parts[3]) return send(res, 200, { ticker: t, exchange: san, count: notes.length, items: notes.map(x => noteSummary(x, t, origin, q)) })
      const id = parts[3].toLowerCase()
      if (!UUID.test(id) || parts[4]) return send(res, 400, { code: 'bad_note_version_id', message: 'note_version_id không hợp lệ.' })
      if (!notes.some(x => x.note_version_id === id)) return send(res, 404, { code: 'not_found', message: `Không có chuyên đề công khai này cho ${t}.` })
      const d = await api({ action: 'note', id })
      if (!d || d.visibility !== 'public') return send(res, 404, { code: 'not_found', message: 'Không có chuyên đề công khai này.' })
      return send(res, 200, { ...noteSummary({ ...d, published_at: d.published_at }, t, origin, q), ticker: t, exchange: san, hash_note: HASH_NOTE.note, content: d.payload ?? null }, 3600)
    }
    if (parts[2] === 'narratives') {
      if (!parts[3]) {
        const r = await narr({ action: 'list', ticker: t, exchange: san })
        if (!r) return send(res, 502, { code: 'upstream_unavailable', message: 'Không đọc được bài đọc, thử lại sau.' })
        const items = (r.narratives || []).filter(x => x.visibility === 'public')
        return send(res, 200, { ticker: t, exchange: san, count: items.length, items: items.map(x => narrSummary(x, t, origin, q)) })
      }
      const id = parts[3].toLowerCase()
      if (!UUID.test(id) || parts[4]) return send(res, 400, { code: 'bad_narrative_id', message: 'narrative_id không hợp lệ.' })
      const d = await narr({ action: 'get', id })
      if (!d || d.visibility !== 'public' || String(d.ticker).toUpperCase() !== t) return send(res, 404, { code: 'not_found', message: `Không có bài đọc công khai này cho ${t}.` })
      return send(res, 200, { ...narrSummary(d, t, origin, q), ticker: t, exchange: san, hash_note: HASH_NOTE.narrative,
        body_sha256_verified: typeof d.body_md === 'string' && d.body_sha256 === sha256Text(d.body_md), format: 'markdown', body: d.body_md ?? null }, 3600)
    }
    if (parts[2] === 'manifests' && !parts[3]) {
      const b = await api({ action: 'blocks', ticker: t, exchange: san })
      if (!b) return send(res, 502, { code: 'upstream_unavailable', message: 'Không đọc được thư viện, thử lại sau.' })
      return send(res, 200, { ticker: t, exchange: san, count: (b.records || []).length, items: b.records || [] })
    }
    if (parts[2] === 'bundle' && !parts[3]) {
      const [d, h, n, r, b] = await Promise.all([api({ action: 'research', ticker: t, exchange: san }), api({ action: 'history', ticker: t, exchange: san }),
        api({ action: 'notes', ticker: t, exchange: san }), narr({ action: 'list', ticker: t, exchange: san }), api({ action: 'blocks', ticker: t, exchange: san })])
      if (!d) return send(res, 404, { code: 'not_found', message: `Chưa có báo cáo công khai cho ${t}.` })
      const versions = (h?.items || []).filter(v => !v.visibility || v.visibility === 'public' || v.role === 'withdrawn').map(v => v.role === 'withdrawn'
        ? { record_id: v.record_id, revision: v.revision ?? null, role: 'withdrawn', withdrawn_at: v.withdrawn_at }
        : { record_id: v.record_id, revision: v.revision ?? null, role: v.role, as_of: v.as_of ?? null, sha256: v.sha256 ?? null, first_published_at: v.first_published_at,
            superseded_at: v.superseded_at ?? null, change_log: v.change_log ?? null, links: { api: `${origin}/api/v1/stocks/${enc(t)}/versions/${v.record_id}` } })
      return send(res, 200, {
        ticker: t, exchange: san, generated_at: new Date().toISOString(), hash_note: HASH_NOTE,
        current: { ...summary(d, origin), sections: Object.keys(d.payload?.modules || {}) },
        versions,
        notes: (n?.notes || []).filter(x => x.visibility === 'public').map(x => noteSummary(x, t, origin, q)),
        narratives: (r?.narratives || []).filter(x => x.visibility === 'public').map(x => narrSummary(x, t, origin, q)),
        current_manifest: (b?.records || []).find(m => m.record_id === d.record_id) ?? null,
        partial: [!h && 'versions', !n && 'notes', !r && 'narratives', !b && 'manifests'].filter(Boolean)
      })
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
