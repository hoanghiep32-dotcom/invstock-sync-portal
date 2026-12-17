// Đọc file ZIP ngay trong trình duyệt (không thư viện ngoài): đọc mục lục cuối file, giải nén deflate bằng DecompressionStream.
// Trả [{ name, text() }]. Chỉ dùng cho gói Intelligence (vài chục file nhỏ); không hỗ trợ ZIP64 hay mã hóa.
export async function readZip(file) {
  const buf = new Uint8Array(await file.arrayBuffer())
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw new Error('Không phải file ZIP hợp lệ')
  const count = dv.getUint16(eocd + 10, true)
  let p = dv.getUint32(eocd + 16, true)
  const dec = new TextDecoder()
  const out = []
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Mục lục ZIP bị hỏng')
    const flags = dv.getUint16(p + 8, true)
    const method = dv.getUint16(p + 10, true)
    const csize = dv.getUint32(p + 20, true)
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true)
    const local = dv.getUint32(p + 42, true)
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen))
    p += 46 + nameLen + extraLen + commentLen
    if (name.endsWith('/') || flags & 1) continue
    const lNameLen = dv.getUint16(local + 26, true), lExtraLen = dv.getUint16(local + 28, true)
    const start = local + 30 + lNameLen + lExtraLen
    const raw = buf.subarray(start, start + csize)
    out.push({
      name,
      async bytes() {
        if (method === 0) return raw
        if (method !== 8) throw new Error(`Không giải nén được ${name} (kiểu ${method})`)
        const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
        return new Uint8Array(await new Response(stream).arrayBuffer())
      },
      async text() { return new TextDecoder().decode(await this.bytes()) }
    })
  }
  return out
}

// Gom file theo thư mục chứa update.json: mỗi thư mục là một gói (một mã).
export function groupPackages(entries) {
  const want = ['update.json', 'brief.md', 'detail.md', 'manifest.json']
  const dirs = new Map()
  for (const e of entries) {
    const parts = e.name.split('/')
    const base = parts.pop()
    if (!want.includes(base) || parts.some(x => x.startsWith('__MACOSX') || x.startsWith('.'))) continue
    const dir = parts.join('/')
    if (!dirs.has(dir)) dirs.set(dir, {})
    dirs.get(dir)[base] = e
  }
  return [...dirs.entries()].filter(([, f]) => f['update.json']).map(([dir, f]) => ({ dir: dir || '(gốc)', entries: f }))
}
