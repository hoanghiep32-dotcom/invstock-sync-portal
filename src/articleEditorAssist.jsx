// Trợ giúp gõ trong ô soạn bài viết (B3) và khung xem trước (C2).
//   @    gợi ý mã cổ phiếu → @HPG (trang đọc thành link tới hồ sơ mã)
//   [[   gợi ý thuật ngữ → [[lạm phát]] (trang đọc thành thuật ngữ có giải thích)
//   /    ở đầu dòng: thanh lệnh chọn khối (ảnh, gallery, slider, hộp ghi chú, bảng, link bài…), giống Notion và Gutenberg
// Khung xem trước: theo con trỏ (cuộn song song), xem theo khung điện thoại (iframe thật, nên đúng giao diện điện thoại), sáng / tối.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const fold = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase()

// Tọa độ con trỏ trong textarea (so với góc trên trái của textarea), bằng một khối div sao chép kiểu chữ.
const COPY = ['boxSizing', 'width', 'height', 'overflowX', 'overflowY', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
  'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'fontStyle', 'fontVariant', 'fontWeight', 'fontStretch', 'fontSize', 'lineHeight',
  'fontFamily', 'textAlign', 'textTransform', 'textIndent', 'letterSpacing', 'wordSpacing', 'tabSize']
export function caretXY(el, pos) {
  const div = document.createElement('div'), cs = window.getComputedStyle(el)
  COPY.forEach(p => { div.style[p] = cs[p] })
  Object.assign(div.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', top: '0', left: '-9999px' })
  div.textContent = el.value.slice(0, pos)
  const span = document.createElement('span')
  span.textContent = el.value.slice(pos) || '.'
  div.appendChild(span)
  document.body.appendChild(div)
  const out = { x: span.offsetLeft + parseInt(cs.borderLeftWidth, 10), y: span.offsetTop + parseInt(cs.borderTopWidth, 10) - el.scrollTop, h: parseInt(cs.lineHeight, 10) || 24 }
  document.body.removeChild(div)
  return out
}

// Chữ ngay trước con trỏ quyết định đang gợi ý gì.
function triggerAt(value, pos) {
  const before = value.slice(Math.max(0, pos - 60), pos)
  let m = /(?:^|\n)\/([^\n/]{0,24})$/.exec(before)
  if (m && !/\s{2}/.test(m[1])) return { kind: 'slash', q: m[1], start: pos - m[1].length - 1 }
  m = /\[\[([^\]\n[]{0,40})$/.exec(before)
  if (m) return { kind: 'term', q: m[1], start: pos - m[1].length - 2 }
  m = /(?:^|[\s(“"])@([A-Za-z0-9]{0,6})$/.exec(before)
  if (m) return { kind: 'ticker', q: m[1], start: pos - m[1].length - 1 }
  return null
}

// Mã cổ phiếu để gợi ý khi gõ @: danh sách mã có báo cáo trên Stock Tracker (một lần mỗi trang).
let tickerPromise = null
export const loadTickers = () => {
  if (!tickerPromise) tickerPromise = fetch('/api/v1/stocks').then(r => r.ok ? r.json() : { items: [] }).then(d => (d.items || []).map(x => ({ code: x.ticker, name: x.company || '' }))).catch(() => [])
  return tickerPromise
}

// sources: { tickers: [{code, name}], terms: [{term, slug, short}], articles: [{slug, title}] }
// commands: [{ key, label, hint, keywords, run(): void | text: string }]
export function useAssist({ ref, value, setValue, sources, commands }) {
  const [st, setSt] = useState(null) // { kind, q, start, x, y, i }
  const [article, setArticle] = useState(null) // chế độ chọn bài để chèn link: { q, pos }
  const items = useMemo(() => {
    if (!st) return []
    const q = fold(st.q.trim())
    if (st.kind === 'slash') return commands.filter(c => !q || fold(`${c.label} ${c.keywords || ''}`).includes(q)).slice(0, 12)
    if (st.kind === 'ticker') {
      const Q = st.q.toUpperCase()
      const list = sources.tickers.filter(t => !Q || t.code.startsWith(Q) || fold(t.name).includes(q)).slice(0, 8)
      return /^[A-Z][A-Z0-9]{2,4}$/.test(Q) && !list.some(t => t.code === Q) ? [...list, { code: Q, name: 'mã khác (gõ tay)' }] : list
    }
    if (st.kind === 'term') return sources.terms.filter(t => !q || fold(t.term).includes(q) || (t.aliases || []).some(a => fold(a).includes(q))).slice(0, 8)
    return []
  }, [st, sources, commands])

  const refresh = () => {
    const el = ref.current
    if (!el || el.selectionStart !== el.selectionEnd) { setSt(null); return }
    const t = triggerAt(el.value, el.selectionStart)
    if (!t) { setSt(null); return }
    const p = caretXY(el, t.start)
    setSt(s => ({ ...t, x: p.x, y: p.y + p.h, i: s && s.kind === t.kind ? Math.min(s.i, 50) : 0 }))
  }
  const replace = (start, end, text, caret = text.length) => {
    const el = ref.current
    const v = el.value
    setValue(v.slice(0, start) + text + v.slice(end))
    requestAnimationFrame(() => { el.focus(); el.selectionStart = el.selectionEnd = start + caret })
  }
  const pick = it => {
    const el = ref.current
    if (!st || !it || !el) return
    const end = el.selectionStart
    if (st.kind === 'ticker') replace(st.start, end, `@${it.code} `)
    else if (st.kind === 'term') replace(st.start, end, `[[${it.term}]]`)
    else if (st.kind === 'slash') {
      if (it.key === 'link-bai') { replace(st.start, end, ''); setArticle({ q: '', pos: st.start }) }
      else if (typeof it.text === 'string') { const sel = it.select || [it.text.length, it.text.length]; replace(st.start, end, it.text, sel[0]); requestAnimationFrame(() => { el.selectionStart = st.start + sel[0]; el.selectionEnd = st.start + sel[1] }) }
      else { replace(st.start, end, ''); requestAnimationFrame(() => it.run()) }
    }
    setSt(null)
  }
  const onKeyDown = e => {
    if (!st || !items.length) return false
    if (e.key === 'ArrowDown') { e.preventDefault(); setSt(s => ({ ...s, i: (s.i + 1) % items.length })); return true }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSt(s => ({ ...s, i: (s.i - 1 + items.length) % items.length })); return true }
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(items[Math.min(st.i, items.length - 1)]); return true }
    if (e.key === 'Escape') { e.preventDefault(); setSt(null); return true }
    return false
  }
  const insertArticle = a => {
    const el = ref.current, v = el.value, pos = article.pos
    const text = `[${a.title}](/bai-viet/${a.slug})`
    setValue(v.slice(0, pos) + text + v.slice(pos))
    setArticle(null)
    requestAnimationFrame(() => { el.focus(); el.selectionStart = el.selectionEnd = pos + text.length })
  }
  const openArticle = () => { const el = ref.current; setArticle({ q: '', pos: el ? el.selectionStart : value.length }) }

  const popup = st && items.length > 0 && <div className="eda-pop" style={{ left: Math.min(st.x, (ref.current?.clientWidth || 400) - 300), top: st.y + 4 }} role="listbox"
    onMouseDown={e => e.preventDefault()}>
    <div className="eda-pop-head">{st.kind === 'slash' ? 'Chèn khối' : st.kind === 'ticker' ? 'Mã cổ phiếu' : 'Thuật ngữ'}<span>↑↓ chọn · Enter chèn · Esc đóng</span></div>
    {items.map((it, k) => <button key={it.key || it.code || it.slug} type="button" role="option" aria-selected={k === st.i} className={k === st.i ? 'on' : ''}
      onMouseEnter={() => setSt(s => ({ ...s, i: k }))} onClick={() => pick(it)}>
      {st.kind === 'slash' ? <><b>{it.label}</b><small>{it.hint}</small></>
        : st.kind === 'ticker' ? <><b className="mono">{it.code}</b><small>{it.name}</small></>
        : <><b>{it.term}</b><small>{it.short || ''}</small></>}
    </button>)}
  </div>
  const articleBox = article && <ArticlePick articles={sources.articles} onPick={insertArticle} onClose={() => { setArticle(null); ref.current?.focus() }} />
  return { refresh, onKeyDown, popup, articleBox, openArticle, close: () => setSt(null) }
}

function ArticlePick({ articles, onPick, onClose }) {
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const list = articles.filter(a => !q.trim() || fold(`${a.title} ${a.slug}`).includes(fold(q.trim()))).slice(0, 10)
  return <div className="eda-article" role="dialog" aria-label="Chèn link tới bài viết">
    <input autoFocus value={q} placeholder="Gõ tên bài để chèn link…" onChange={e => { setQ(e.target.value); setI(0) }}
      onKeyDown={e => {
        if (e.key === 'Escape') onClose()
        else if (e.key === 'ArrowDown') { e.preventDefault(); setI(x => Math.min(list.length - 1, x + 1)) }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setI(x => Math.max(0, x - 1)) }
        else if (e.key === 'Enter' && list[i]) { e.preventDefault(); onPick(list[i]) }
      }} onBlur={() => setTimeout(onClose, 150)} />
    <ul>{list.map((a, k) => <li key={a.slug}><button type="button" className={k === i ? 'on' : ''} onMouseDown={e => e.preventDefault()} onClick={() => onPick(a)}>
      <b>{a.title}</b><small>/bai-viet/{a.slug}{a.status && a.status !== 'published' ? ' · chưa xuất bản' : ''}</small></button></li>)}
      {!list.length && <li className="muted">Không có bài nào khớp.</li>}</ul>
  </div>
}

// ---------- C2. Khung xem trước: máy tính hoặc điện thoại, sáng hoặc tối ----------
// Điện thoại, hoặc ép sáng / tối: vẽ trong iframe (rộng 390 px cho điện thoại) để CSS theo cỡ màn hình và giao diện tối chạy đúng
// mà không đổi giao diện của cả trang admin. Máy tính + tự động: vẽ thẳng như trước.
export function PreviewFrame({ device, theme, children, frameRef }) {
  const framed = device === 'phone' || theme !== 'auto'
  const iframe = useRef(null)
  const [doc, setDoc] = useState(null)
  useLayoutEffect(() => {
    if (!framed) { setDoc(null); return }
    const d = iframe.current?.contentDocument
    if (!d) return
    d.open(); d.write('<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body class="eda-frame-body"></body></html>'); d.close()
    // Dùng chung kiểu trình bày với trang chính (Vite chèn <style> khi chạy thử, <link> khi build).
    document.querySelectorAll('link[rel="stylesheet"], style').forEach(n => d.head.appendChild(n.cloneNode(true)))
    setDoc(d)
  }, [framed])
  // Kiểu trình bày nạp thêm sau (Vite nạp theo trang) cũng phải có trong khung.
  useEffect(() => {
    if (!doc) return
    const obs = new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeName === 'STYLE' || (n.nodeName === 'LINK' && n.rel === 'stylesheet')) doc.head.appendChild(n.cloneNode(true)) })))
    obs.observe(document.head, { childList: true })
    return () => obs.disconnect()
  }, [doc])
  useEffect(() => {
    const r = doc?.documentElement
    if (!r) return
    if (theme === 'auto') delete r.dataset.theme; else r.dataset.theme = theme
  }, [theme, doc])
  if (!framed) return <div ref={frameRef} className="eda-desk">{children}</div>
  return <div className={`eda-frame ${device === 'phone' ? 'phone' : 'desk'}`}><iframe ref={iframe} title={device === 'phone' ? 'Xem trước trên điện thoại' : 'Xem trước'} />
    {doc && createPortal(<div ref={frameRef} className="eda-frame-root">{children}</div>, doc.body)}</div>
}

// Cuộn song song: dòng đang soạn → vị trí trong khung xem trước, nội suy giữa các mốc (tiêu đề, ảnh, khối) theo thứ tự.
export function anchorsOf(md) {
  const out = []
  let fence = false
  String(md || '').split('\n').forEach((l, i) => {
    if (/^\s*```/.test(l)) { fence = !fence; return }
    if (fence) return
    if (/^#{1,6}\s/.test(l)) out.push({ line: i, kind: 'h' })
  })
  return out
}
export function syncPreview(scroller, root, md, line) {
  if (!scroller || !root) return
  const body = root.querySelector('.ar-body')
  if (!body) return
  const heads = [...body.querySelectorAll('.rl-nv-body h2[id], .rl-nv-body h3[id], .rl-nv-body h4[id], .rl-nv-body h5[id], .rl-nv-body h6[id], .rl-nv-body details[id]')]
  const md0 = anchorsOf(md)
  const total = String(md || '').split('\n').length
  const off = el => { let y = 0, n = el; while (n && n !== scroller && n !== scroller.ownerDocument.body) { y += n.offsetTop; n = n.offsetParent } return y }
  const marks = [{ line: 0, y: off(body) }]
  md0.forEach((a, k) => { if (heads[k]) marks.push({ line: a.line, y: off(heads[k]) }) })
  marks.push({ line: total, y: off(body) + body.offsetHeight })
  let k = 0
  while (k < marks.length - 2 && marks[k + 1].line <= line) k++
  const a = marks[k], b = marks[k + 1]
  const y = a.y + (b.line > a.line ? ((line - a.line) / (b.line - a.line)) * (b.y - a.y) : 0)
  const h = scroller.clientHeight || scroller.ownerDocument?.defaultView?.innerHeight || 600
  scroller.scrollTo({ top: Math.max(0, y - h * 0.3), behavior: 'smooth' })
}
