// Thành phần dùng chung cho các bảng trong admin: nút "⋯" gom thao tác phụ, ô chọn file tự vẽ,
// mã băm rút gọn có nút sao chép, và dải ô số liệu tóm tắt ở đầu trang.
import React, { useEffect, useRef, useState } from 'react'

// Nút "⋯" mở danh sách thao tác. items: [{ label, onClick, href, disabled, title, tone }]; mục falsy bị bỏ qua.
export function RowMenu({ items, label = 'Thao tác khác' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const list = (items || []).filter(Boolean)
  useEffect(() => {
    if (!open) return
    const close = e => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const key = e => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', key) }
  }, [open])
  if (!list.length) return null
  return <span className="row-menu" ref={ref}>
    <button type="button" className="row-menu-btn" aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen(o => !o)}>⋯</button>
    {open && <span className="row-menu-list" role="menu">
      {list.map((it, i) => it.href
        ? <a key={i} role="menuitem" href={it.href} target={it.external ? '_blank' : undefined} rel={it.external ? 'noreferrer' : undefined} title={it.title} onClick={() => setOpen(false)}>{it.label}</a>
        : <button key={i} type="button" role="menuitem" className={it.tone === 'bad' ? 'bad' : undefined} disabled={it.disabled} title={it.title}
          onClick={() => { setOpen(false); it.onClick?.() }}>{it.label}</button>)}
    </span>}
  </span>
}

// Ô chọn file thay cho "Choose File" mặc định của trình duyệt.
export function FilePick({ label = 'Chọn file', accept, multiple, onChange, className = 'button secondary' }) {
  return <span className={`${className} file-button`}>{label}<input type="file" accept={accept} multiple={multiple} onChange={onChange} aria-label={label} /></span>
}

// Mã băm rút gọn: …8 ký tự cuối (đủ để đối chiếu khi duyệt), bấm để sao chép cả chuỗi.
export function Hash({ value, tail = 8, prefix = '' }) {
  const [copied, setCopied] = useState(false)
  if (!value) return <span className="muted-inline">—</span>
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1400) } catch { /* trình duyệt chặn: vẫn còn title để xem */ }
  }
  return <button type="button" className="hash-chip" title={`${value} · bấm để sao chép`} onClick={copy}>
    {prefix}…{value.slice(-tail)}<span aria-live="polite">{copied ? ' ✓ đã chép' : ''}</span></button>
}

// Dải ô số liệu: cards = [{ label, value, tone: 'ok'|'warn'|'bad', hint, href, onClick }]
export function StatCards({ cards }) {
  return <div className="stat-cards">{cards.filter(Boolean).map((c, i) => {
    const body = <><span>{c.label}</span><b>{c.value}</b>{c.hint && <small>{c.hint}</small>}</>
    const cls = `stat-card${c.tone ? ` ${c.tone}` : ''}`
    return c.href ? <a key={i} className={cls} href={c.href}>{body}</a>
      : c.onClick ? <button key={i} type="button" className={cls} onClick={c.onClick}>{body}</button>
        : <div key={i} className={cls}>{body}</div>
  })}</div>
}
