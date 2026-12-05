// Ô nhập dạng thẻ (chip) cho Thẻ và Mã cổ phiếu trong trình soạn bài viết.
//   Dấu phẩy, dấu chấm phẩy hoặc Enter: chốt chữ đang gõ thành một thẻ. Dấu cách được giữ (thẻ "lãi suất" có dấu cách),
//   trừ khi splitOnSpace (mã cổ phiếu không có dấu cách nên cách cũng tách).
//   Khi gõ, hiện gợi ý từ những thẻ đã có; ↑ ↓ chọn, Enter / Tab lấy, Esc đóng.
//   Backspace khi ô trống: bỏ thẻ cuối. Dán "a, b, c" thành 3 thẻ. Rời ô thì chữ còn lại tự thành thẻ.
import React, { useMemo, useRef, useState } from 'react'

const fold = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase()

// suggestions: [{ value, hint }]
export function ChipInput({ value, onChange, suggestions = [], placeholder, upper = false, splitOnSpace = false, validate, invalidHint, label }) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const [warn, setWarn] = useState('')
  const inputRef = useRef(null)
  const list = value || []
  const norm = v => { const t = String(v || '').trim().replace(/\s+/g, ' '); return upper ? t.toUpperCase() : t }
  const has = v => list.some(x => fold(x) === fold(v))

  const add = raw => {
    const parts = String(raw).split(splitOnSpace ? /[,;\n\s]+/ : /[,;\n]+/).map(norm).filter(Boolean)
    if (!parts.length) return
    const bad = validate ? parts.filter(p => !validate(p)) : []
    const good = []
    parts.filter(p => !bad.includes(p)).forEach(p => { if (!has(p) && !good.some(g => fold(g) === fold(p))) good.push(p) })
    if (good.length) onChange([...list, ...good])
    setWarn(bad.length ? `${bad.join(', ')}: ${invalidHint || 'không hợp lệ'}` : '')
  }
  const remove = i => onChange(list.filter((_, j) => j !== i))

  const items = useMemo(() => {
    const q = fold(text.trim())
    if (!q) return []
    const seen = new Set(list.map(fold))
    const starts = [], contains = []
    suggestions.forEach(s => {
      const f = fold(s.value)
      if (seen.has(f)) return
      if (f.startsWith(q)) starts.push(s)
      else if (f.includes(q) || (q.length > 1 && s.hint && fold(s.hint).includes(q))) contains.push(s)
    })
    return [...starts, ...contains].slice(0, 8)
  }, [text, suggestions, list])
  const showList = open && items.length > 0

  const pick = s => { add(s.value); setText(''); setHi(0); inputRef.current?.focus() }
  const onInput = e => {
    let v = e.target.value
    if (upper) v = v.toUpperCase()
    const sep = splitOnSpace ? /[,;\n\s]/ : /[,;\n]/
    if (sep.test(v)) {
      // Ký tự tách vừa gõ (hoặc dán): mọi phần trước dấu tách cuối cùng thành thẻ, phần sau giữ lại để gõ tiếp.
      const re = splitOnSpace ? /[,;\n\s](?=[^,;\n\s]*$)/ : /[,;\n](?=[^,;\n]*$)/
      const m = re.exec(v)
      add(v.slice(0, m.index)); v = v.slice(m.index + 1)
    } else setWarn('')
    setText(v); setOpen(true); setHi(0)
  }
  const onKey = e => {
    if (e.nativeEvent.isComposing) return // đang gõ dấu tiếng Việt bằng bộ gõ
    if (e.key === 'ArrowDown' && showList) { e.preventDefault(); setHi((hi + 1) % items.length) }
    else if (e.key === 'ArrowUp' && showList) { e.preventDefault(); setHi((hi - 1 + items.length) % items.length) }
    else if (e.key === 'Enter') {
      e.preventDefault()
      if (showList) pick(items[hi])
      else if (text.trim()) { add(text); setText('') }
    } else if (e.key === 'Tab' && showList && text.trim()) { e.preventDefault(); pick(items[hi]) }
    else if (e.key === 'Escape' && showList) { e.preventDefault(); setOpen(false) }
    else if (e.key === 'Backspace' && !text && list.length) { e.preventDefault(); remove(list.length - 1) }
  }
  const onBlur = () => { setTimeout(() => setOpen(false), 120); if (text.trim()) { add(text); setText('') } }

  return <div className="chip-field">
    <div className="chip-box" onClick={() => inputRef.current?.focus()}>
      {list.map((t, i) => <span className="chip" key={t}>{t}
        <button type="button" aria-label={`Bỏ ${t}`} onClick={e => { e.stopPropagation(); remove(i) }}>×</button></span>)}
      <input ref={inputRef} value={text} onChange={onInput} onKeyDown={onKey} onBlur={onBlur} onFocus={() => setOpen(true)}
        placeholder={list.length ? '' : placeholder} aria-label={label} role="combobox" aria-expanded={showList} aria-autocomplete="list"
        autoComplete="off" spellCheck={!upper} />
    </div>
    {showList && <ul className="chip-pop" role="listbox">
      {items.map((s, i) => <li key={s.value} role="option" aria-selected={i === hi} className={i === hi ? 'on' : ''}
        onMouseDown={e => { e.preventDefault(); pick(s) }} onMouseEnter={() => setHi(i)}>
        <b>{s.value}</b>{s.hint ? <small>{s.hint}</small> : null}</li>)}
    </ul>}
    {warn && <small className="chip-warn">{warn}</small>}
  </div>
}
