// Mô tả OpenAPI 3.1 của API công khai chỉ đọc /api/v1 (dùng cho GPT Actions của ChatGPT và máy khác).
// Không chứa bí mật; không cần khóa vì chỉ phục vụ nội dung đã xuất bản công khai.
const err = { description: 'Lỗi', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } }
const ok = (ref, d = 'Thành công') => ({ description: d, content: { 'application/json': { schema: { $ref: `#/components/schemas/${ref}` } } } })
const ticker = { name: 'ticker', in: 'path', required: true, schema: { type: 'string', pattern: '^[A-Za-z0-9]{2,10}$' }, description: 'Mã cổ phiếu, ví dụ FPT.' }
const san = { name: 'san', in: 'query', required: false, schema: { type: 'string', default: 'HOSE', pattern: '^[A-Za-z]{2,10}$' }, description: 'Sàn: HOSE (mặc định), HNX, UPCOM.' }

export const openapi = origin => ({
  openapi: '3.1.0',
  info: {
    title: 'InvStock – API thư viện nghiên cứu (chỉ đọc)',
    version: '1.0',
    description: 'Đọc các báo cáo nghiên cứu cổ phiếu đã xuất bản công khai. Giá là giá tham chiếu tại ngày phân tích, không phải giá trực tiếp. Không phải khuyến nghị đầu tư. Chỉ GET; không ghi, không đồng bộ.'
  },
  servers: [{ url: origin }],
  paths: {
    '/api/v1/stocks': { get: { operationId: 'listStocks', summary: 'Danh sách mã có báo cáo hiện hành',
      parameters: [
        { name: 'nganh', in: 'query', schema: { type: 'string' }, description: 'Tiền tố mã ICB.' },
        { name: 'ket-luan', in: 'query', schema: { type: 'string' }, description: 'Kết luận, ví dụ WATCH, ACCUMULATE.' },
        { ...san, description: 'Chỉ lọc theo sàn khi có tham số này.' }],
      responses: { 200: ok('StockList'), 502: err } } },
    '/api/v1/stocks/{ticker}': { get: { operationId: 'getStock', summary: 'Tóm tắt bản hiện hành của một mã',
      parameters: [ticker, san, { name: 'full', in: 'query', schema: { type: 'string', enum: ['1'] }, description: '1 = kèm toàn bộ nội dung bài (lớn).' }],
      responses: { 200: ok('Stock'), 400: err, 404: err } } },
    '/api/v1/stocks/{ticker}/versions': { get: { operationId: 'listVersions', summary: 'Các phiên bản đã xuất bản, cũ đến mới',
      parameters: [ticker, san], responses: { 200: ok('VersionList'), 404: err, 502: err } } },
    '/api/v1/stocks/{ticker}/versions/{record_id}': { get: { operationId: 'getVersion', summary: 'Một phiên bản cụ thể kèm nội dung',
      parameters: [ticker, { name: 'record_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      responses: { 200: ok('Stock'), 400: err, 404: err } } },
    '/api/v1/stocks/{ticker}/compare': { get: { operationId: 'compareVersions', summary: 'So sánh số liệu chính giữa hai phiên bản',
      parameters: [ticker, san,
        { name: 'from', in: 'query', required: true, schema: { type: 'string', format: 'uuid' }, description: 'record_id bản cũ.' },
        { name: 'to', in: 'query', required: true, schema: { type: 'string', format: 'uuid' }, description: 'record_id bản mới.' }],
      responses: { 200: ok('Compare'), 400: err, 404: err } } },
    '/api/v1/glossary': { get: { operationId: 'listGlossary', summary: 'Thuật ngữ', responses: { 200: ok('Glossary') } } },
    '/api/v1/glossary/{slug}': { get: { operationId: 'getGlossaryTerm', summary: 'Một thuật ngữ',
      parameters: [{ name: 'slug', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: ok('Glossary'), 404: err } } }
  },
  components: { schemas: {
    Error: { type: 'object', properties: { api_version: { type: 'string' }, error: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' } } } } },
    Stock: { type: 'object', additionalProperties: true, description: 'Tóm tắt (ticker, revision, decision, fair_value, score, sha256…); có content khi full=1 hoặc theo phiên bản.' },
    StockList: { type: 'object', properties: { count: { type: 'integer' }, items: { type: 'array', items: { $ref: '#/components/schemas/Stock' } } }, additionalProperties: true },
    VersionList: { type: 'object', properties: { ticker: { type: 'string' }, count: { type: 'integer' }, items: { type: 'array', items: { type: 'object', additionalProperties: true } } }, additionalProperties: true },
    Compare: { type: 'object', additionalProperties: true, description: 'from/to (tóm tắt hai bản) và changes (trường đổi: before, after).' },
    Glossary: { type: 'object', additionalProperties: true }
  } }
})
