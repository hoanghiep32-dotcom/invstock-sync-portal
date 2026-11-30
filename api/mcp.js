// InvStock MCP Connector (chỉ đọc): máy chủ MCP qua Streamable HTTP, không trạng thái, tại /api/mcp.
// Mọi công cụ đọc lại REST API /api/v1 (cùng hàm, cùng bộ lọc chỉ nội dung công khai). Không ghi, không đồng bộ, không cần khóa.
// Có thêm search và fetch theo quy ước connector của ChatGPT (deep research).
import v1 from './v1.js'
import { api, originOf } from './_seo.js'

const SERVER = { name: 'invstock-research-library', title: 'InvStock – Thư viện nghiên cứu (chỉ đọc)', version: '1.0.0' }
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05']
const INSTRUCTIONS = [
  'Thư viện nghiên cứu cổ phiếu InvStock, chỉ nội dung đã xuất bản công khai, chỉ đọc.',
  'Khi nghiên cứu một mã: gọi get_research_bundle trước, sau đó get_research_version (toàn bộ nội dung một revision), get_research_narrative, get_research_note khi cần.',
  'Hỏi có gì mới: list_changes. So sánh hai revision: compare_versions, rồi list_snapshot_manifests để biết khối CHANGED/INHERITED.',
  'Trích dẫn luôn kèm mã, revision, as_of, data_cutoff và 8 ký tự cuối sha256. Giá là giá tham chiếu tại ngày phân tích, không phải giá hiện tại. Không phải khuyến nghị đầu tư.',
  'sha256 của phiên bản và chuyên đề là băm bytes file gốc; content là JSON đã đọc lại nên không băm lại được. Bài đọc có body_sha256_verified do máy chủ kiểm tra.'
].join('\n')

const T = { type: 'string' }
const ticker = { type: 'string', pattern: '^[A-Za-z0-9]{2,10}$', description: 'Mã cổ phiếu, ví dụ HPG.' }
const exchange = { type: 'string', description: 'Sàn: HOSE (mặc định), HNX, UPCOM.' }
const uuid = d => ({ type: 'string', format: 'uuid', description: d })
const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const tool = (name, title, description, properties = {}, required = []) =>
  ({ name, title, description, inputSchema: { type: 'object', properties, required, additionalProperties: false }, annotations: { title, ...RO } })

const TOOLS = [
  tool('search', 'Tìm trong thư viện', 'Tìm theo mã, tên công ty hoặc cụm từ trong nội dung báo cáo công khai. Trả danh sách kết quả có id để dùng với fetch.', { query: { ...T, description: 'Từ khóa (tiếng Việt có dấu hoặc không dấu), ít nhất 2 ký tự.' } }, ['query']),
  tool('fetch', 'Đọc một mục theo id', 'Đọc toàn văn một mục từ search: stock:HPG (bản hiện hành), version:<record_id>, narrative:<ticker>:<narrative_id>, note:<ticker>:<note_version_id>.', { id: { ...T, description: 'id từ kết quả search hoặc bundle.' } }, ['id']),
  tool('list_stocks', 'Danh sách mã', 'Các mã có báo cáo hiện hành công khai, kèm kết luận, giá trị hợp lý, điểm và sha256.', { exchange, icb: { ...T, description: 'Tiền tố mã ICB để lọc ngành.' }, decision: { ...T, description: 'Lọc kết luận, ví dụ WATCH.' } }),
  tool('get_research_bundle', 'Hồ sơ gọn một mã', 'Bản hiện hành, các phiên bản kèm change_log, chuyên đề, bài đọc và manifest khối của bản hiện hành. Nên gọi đầu tiên.', { ticker, exchange }, ['ticker']),
  tool('get_current_research', 'Bản hiện hành', 'Tóm tắt bản hiện hành; full=true để kèm toàn bộ nội dung (lớn).', { ticker, exchange, full: { type: 'boolean', description: 'Kèm toàn bộ nội dung.' } }, ['ticker']),
  tool('list_versions', 'Các phiên bản', 'Các revision đã xuất bản, cũ đến mới, kèm change_log và sha256.', { ticker, exchange }, ['ticker']),
  tool('get_research_version', 'Một phiên bản', 'Toàn bộ nội dung một revision theo record_id.', { ticker, record_id: uuid('record_id của revision.') }, ['ticker', 'record_id']),
  tool('compare_versions', 'So sánh hai phiên bản', 'Các số liệu chính đã đổi giữa hai revision (before/after).', { ticker, from: uuid('record_id bản cũ.'), to: uuid('record_id bản mới.') }, ['ticker', 'from', 'to']),
  tool('list_snapshot_manifests', 'Manifest khối', 'Manifest khối của từng revision: khối CHANGED hay INHERITED, block_revision.', { ticker, exchange }, ['ticker']),
  tool('list_research_narratives', 'Danh sách bài đọc', 'Bài đọc (Research Narrative) công khai của một mã.', { ticker, exchange }, ['ticker']),
  tool('get_research_narrative', 'Đọc bài đọc', 'Toàn văn Markdown một bài đọc, kèm body_sha256 và body_sha256_verified.', { ticker, exchange, narrative_id: uuid('narrative_id.') }, ['ticker', 'narrative_id']),
  tool('list_research_notes', 'Danh sách chuyên đề', 'Chuyên đề (Research Note) công khai của một mã, kèm module liên quan.', { ticker, exchange }, ['ticker']),
  tool('get_research_note', 'Đọc chuyên đề', 'Nội dung một chuyên đề theo note_version_id.', { ticker, exchange, note_version_id: uuid('note_version_id.') }, ['ticker', 'note_version_id']),
  tool('list_changes', 'Có gì mới', 'Phiên bản, chuyên đề, bài đọc đã xuất bản công khai từ một mốc thời gian, mới nhất trước.', { since: { ...T, description: 'Ngày giờ ISO 8601, ví dụ 2026-11-01. Mặc định 30 ngày gần nhất.' } }),
  tool('get_glossary_term', 'Thuật ngữ', 'Định nghĩa một thuật ngữ theo slug; bỏ trống slug để lấy danh sách.', { slug: T })
]

class ToolError extends Error {}

// Gọi REST API v1 trong cùng tiến trình; trả JSON đã giải mã.
async function callV1(req, path, query = {}) {
  const u = new URLSearchParams({ p: path })
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') u.set(k, String(v))
  let status = 0, body = ''
  const res = { setHeader() {}, status(s) { status = s; return this }, send(b) { body = b }, end() {} }
  await v1({ method: 'GET', url: `/api/v1?${u}`, headers: req.headers }, res)
  const data = body ? JSON.parse(body) : null
  if (status !== 200) throw new ToolError(data?.error?.message || `Lỗi ${status}`)
  delete data.api_version
  return data
}

const T_RE = /^[A-Za-z0-9]{2,10}$/
const tk = a => { const t = String(a?.ticker || '').trim().toUpperCase(); if (!T_RE.test(t)) throw new ToolError('Thiếu hoặc sai mã cổ phiếu.'); return t }
const sanOf = a => a?.exchange ? String(a.exchange).toUpperCase() : undefined
const P = s => encodeURIComponent(s)

async function runTool(req, name, a = {}) {
  const origin = originOf(req)
  switch (name) {
    case 'list_stocks': return callV1(req, 'stocks', { san: sanOf(a), nganh: a.icb, 'ket-luan': a.decision })
    case 'get_research_bundle': return callV1(req, `stocks/${P(tk(a))}/bundle`, { san: sanOf(a) })
    case 'get_current_research': return callV1(req, `stocks/${P(tk(a))}`, { san: sanOf(a), full: a.full ? 1 : undefined })
    case 'list_versions': return callV1(req, `stocks/${P(tk(a))}/versions`, { san: sanOf(a) })
    case 'get_research_version': return callV1(req, `stocks/${P(tk(a))}/versions/${P(String(a.record_id || ''))}`)
    case 'compare_versions': return callV1(req, `stocks/${P(tk(a))}/compare`, { from: a.from, to: a.to })
    case 'list_snapshot_manifests': return callV1(req, `stocks/${P(tk(a))}/manifests`, { san: sanOf(a) })
    case 'list_research_narratives': return callV1(req, `stocks/${P(tk(a))}/narratives`, { san: sanOf(a) })
    case 'get_research_narrative': return callV1(req, `stocks/${P(tk(a))}/narratives/${P(String(a.narrative_id || ''))}`, { san: sanOf(a) })
    case 'list_research_notes': return callV1(req, `stocks/${P(tk(a))}/notes`, { san: sanOf(a) })
    case 'get_research_note': return callV1(req, `stocks/${P(tk(a))}/notes/${P(String(a.note_version_id || ''))}`, { san: sanOf(a) })
    case 'list_changes': return callV1(req, 'changes', { since: a.since })
    case 'get_glossary_term': return callV1(req, a.slug ? `glossary/${P(String(a.slug))}` : 'glossary')
    case 'search': {
      const q = String(a.query || '').trim()
      if (q.length < 2) throw new ToolError('Từ khóa cần ít nhất 2 ký tự.')
      const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()
      const [list, hits] = await Promise.all([callV1(req, 'stocks'), api({ action: 'search', q: q.slice(0, 80) })])
      const n = fold(q), results = []
      const page = (t, ex) => `${origin}/co-phieu/${P(t)}${ex && ex !== 'HOSE' ? `?san=${ex}` : ''}`
      for (const s of list.items || []) if (fold(s.ticker) === n || fold(s.company).includes(n) || fold(s.sector).includes(n)) {
        results.push({ id: `stock:${s.ticker}${s.exchange !== 'HOSE' ? `:${s.exchange}` : ''}`, title: `${s.ticker} – ${s.company || ''} (R${s.revision}, ${s.as_of})`, url: s.links?.page || page(s.ticker, s.exchange),
          text: `Kết luận ${s.decision}, luận điểm ${s.thesis}, risk gate ${s.risk_gate}. sha256 …${String(s.sha256 || '').slice(-8)}` })
      }
      for (const h of hits?.hits || []) {
        if (h.record_type && h.record_type !== 'research') continue
        const id = `stock:${h.ticker}${h.exchange && h.exchange !== 'HOSE' ? `:${h.exchange}` : ''}`
        results.push({ id, title: `${h.ticker} R${h.revision} – ${h.path}`, url: page(h.ticker, h.exchange), text: h.snippet })
        if (results.length >= 20) break
      }
      return { results }
    }
    case 'fetch': {
      const id = String(a.id || '')
      const [kind, x, y] = id.split(':')
      if (kind === 'stock') {
        const d = await callV1(req, `stocks/${P(String(x).toUpperCase())}`, { san: y, full: 1 })
        return { id, title: `${d.ticker} – ${d.company || ''} R${d.revision} (${d.as_of})`, url: d.links?.page, text: JSON.stringify(d), metadata: { record_id: d.record_id, sha256: d.sha256, revision: d.revision } }
      }
      if (kind === 'version') {
        const r = /^[0-9a-f-]{36}$/.test(String(x)) ? await api({ action: 'record', id: x }) : null
        if (!r?.ticker) throw new ToolError('Không có phiên bản công khai này.')
        const d = await callV1(req, `stocks/${P(String(r.ticker).toUpperCase())}/versions/${P(x)}`)
        return { id, title: `${d.ticker} R${d.revision} (${d.as_of})`, url: d.links?.page, text: JSON.stringify(d), metadata: { record_id: d.record_id, sha256: d.sha256, revision: d.revision, role: d.role } }
      }
      if (kind === 'narrative') {
        const d = await callV1(req, `stocks/${P(String(x).toUpperCase())}/narratives/${P(y)}`)
        return { id, title: d.title, url: `${origin}/co-phieu/${P(d.ticker)}`, text: d.body, metadata: { narrative_id: d.narrative_id, body_sha256: d.body_sha256, body_sha256_verified: d.body_sha256_verified, record_id: d.record_id, note_version_id: d.note_version_id, target_sha256: d.target_sha256 } }
      }
      if (kind === 'note') {
        const d = await callV1(req, `stocks/${P(String(x).toUpperCase())}/notes/${P(y)}`)
        return { id, title: d.title, url: d.links?.page, text: JSON.stringify(d.content), metadata: { note_version_id: d.note_version_id, base_record_id: d.base_record_id, as_of: d.as_of, outcome: d.outcome } }
      }
      throw new ToolError('id không hợp lệ. Dùng stock:HPG, version:<record_id>, narrative:<ticker>:<id>, note:<ticker>:<id>.')
    }
    default: return undefined
  }
}

const rpcResult = (id, result) => ({ jsonrpc: '2.0', id, result })
const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } })

async function handle(req, msg) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcError(msg?.id, -32600, 'Invalid Request')
  const isNotification = msg.id === undefined || msg.id === null
  const { method, params = {} } = msg
  if (isNotification) return null
  switch (method) {
    case 'initialize': {
      const want = params.protocolVersion
      return rpcResult(msg.id, { protocolVersion: PROTOCOLS.includes(want) ? want : PROTOCOLS[0], capabilities: { tools: { listChanged: false } }, serverInfo: SERVER, instructions: INSTRUCTIONS })
    }
    case 'ping': return rpcResult(msg.id, {})
    case 'tools/list': return rpcResult(msg.id, { tools: TOOLS })
    case 'tools/call': {
      if (!TOOLS.some(t => t.name === params.name)) return rpcError(msg.id, -32602, `Unknown tool: ${params.name}`)
      try {
        const data = await runTool(req, params.name, params.arguments || {})
        return rpcResult(msg.id, { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data, isError: false })
      } catch (e) {
        if (!(e instanceof ToolError)) console.error('mcp tool error', params.name, e)
        return rpcResult(msg.id, { content: [{ type: 'text', text: e instanceof ToolError ? e.message : 'Lỗi máy chủ, thử lại sau.' }], isError: true })
      }
    }
    case 'resources/list': return rpcResult(msg.id, { resources: [] })
    case 'prompts/list': return rpcResult(msg.id, { prompts: [] })
    default: return rpcError(msg.id, -32601, `Method not found: ${method}`)
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', 'content-type, mcp-protocol-version, mcp-session-id, authorization')
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS')
  if (req.method === 'OPTIONS') return res.status(204).end()
  // Máy chủ không trạng thái: không mở luồng SSE qua GET.
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST, OPTIONS'); return res.status(405).send('InvStock MCP: dùng POST JSON-RPC tại địa chỉ này.') }
  let body = req.body
  if (typeof body === 'string') { try { body = JSON.parse(body) } catch { body = undefined } }
  if (body === undefined) { res.setHeader('Content-Type', 'application/json'); return res.status(400).send(JSON.stringify(rpcError(null, -32700, 'Parse error'))) }
  const batch = Array.isArray(body)
  const out = (await Promise.all((batch ? body : [body]).map(m => handle(req, m)))).filter(Boolean)
  if (!out.length) return res.status(202).end()
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  return res.status(200).send(JSON.stringify(batch ? out : out[0]))
}
