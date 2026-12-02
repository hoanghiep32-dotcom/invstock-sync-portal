// B5 + B4 trong trình soạn: sửa bảng theo ô (dán từ Excel / Google Sheets), và biến bảng thành biểu đồ.
// Bảng vẫn lưu dạng Markdown | ô | ô |; biểu đồ là bảng đó bọc trong :::bieu-do kiểu tieu-de="…" don-vi="…" … :::
import React, { useMemo, useRef, useState } from 'react'
import { Modal } from './articleEditorTools.jsx'
import { Chart, CHART_TYPES, parseNum } from './narrativeChart.jsx'
import { parseDirective } from './narrative.jsx'

const ROW = /^\s*\|.*\|\s*$/
const SEP = c => /^\s*:?-{2,}:?\s*$/.test(c)
const splitRow = l => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim())

export function parseMdTable(lines) {
  const rows = lines.filter(l => ROW.test(l)).map(splitRow)
  const sep = rows.findIndex(r => r.length && r.every(SEP))
  const align = sep >= 0 ? rows[sep].map(c => c.endsWith(':') ? (c.startsWith(':') ? 'center' : 'right') : 'left') : []
  const body = rows.filter((_, k) => k !== sep)
  const n = Math.max(1, ...body.map(r => r.length))
  const pad = r => [...r, ...Array(n - r.length).fill('')].slice(0, n)
  return { head: pad(body[0] || []), rows: body.slice(1).map(pad), align: pad(align).map(a => a || 'left') }
}

const cellOut = c => String(c ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '/').trim()
export function tableToMd({ head, rows, align }) {
  const a = head.map((_, k) => ({ center: ':---:', right: '---:' }[align[k]] || '---'))
  return [head, a, ...rows].map((r, i) => `| ${(i === 1 ? r : r.map(cellOut)).join(' | ')} |`).join('\n')
}

// Chữ dán từ bảng tính: cột cách bằng Tab, dòng bằng xuống dòng; ô có xuống dòng nằm trong ngoặc kép.
export function parseTsv(text) {
  const out = [[]]
  let cell = '', q = false
  const s = String(text).replace(/\r\n?/g, '\n').replace(/\n$/, '')
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (q) { if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++ } else if (ch === '"') q = false; else cell += ch }
    else if (ch === '"' && !cell) q = true
    else if (ch === '\t') { out[out.length - 1].push(cell); cell = '' }
    else if (ch === '\n') { out[out.length - 1].push(cell); cell = ''; out.push([]) }
    else cell += ch
  }
  out[out.length - 1].push(cell)
  return out.map(r => r.map(c => c.trim()))
}
export const looksTabular = t => { const rows = parseTsv(t); return rows.length >= 2 && rows.filter(r => r.length >= 2).length >= 2 && !/^\s*\|/.test(t) }

// Bảng (hoặc biểu đồ) chứa vị trí con trỏ: { start, end, table, chart } — start/end là vị trí ký tự để thay.
export function tableAt(md, pos) {
  const lines = md.split('\n')
  const offs = []; let o = 0
  for (const l of lines) { offs.push(o); o += l.length + 1 }
  let li = offs.findIndex((x, k) => pos >= x && pos <= x + lines[k].length)
  if (li < 0) return null
  const isOpen = l => /^:::\s*bieu-do\b/.test(l.trim())
  if (isOpen(lines[li]) && ROW.test(lines[li + 1] || '')) li++
  else if (lines[li].trim() === ':::' && ROW.test(lines[li - 1] || '')) li--
  if (!ROW.test(lines[li])) return null
  let a = li, b = li
  while (a > 0 && ROW.test(lines[a - 1])) a--
  while (b < lines.length - 1 && ROW.test(lines[b + 1])) b++
  const table = parseMdTable(lines.slice(a, b + 1))
  let chart = null
  if (a > 0 && isOpen(lines[a - 1]) && (lines[b + 1] || '').trim() === ':::') {
    const rest = lines[a - 1].trim().replace(/^:::\s*bieu-do\s*/, '')
    const { opts, words } = parseDirective(rest)
    chart = { type: CHART_TYPES[words[0]] ? words[0] : 'cot', title: opts['tieu-de'] || '', unit: opts['don-vi'] || '' }
    a--; b++
  }
  return { start: offs[a], end: offs[b] + lines[b].length, table, chart }
}

const q = s => String(s || '').replace(/"/g, '”').trim()
export function blockText(t, chart) {
  const md = tableToMd(t)
  if (!chart) return md
  return `:::bieu-do ${chart.type}${chart.title ? ` tieu-de="${q(chart.title)}"` : ''}${chart.unit ? ` don-vi="${q(chart.unit)}"` : ''}\n${md}\n:::`
}

const NEW_TABLE = { head: ['Chỉ tiêu', '2024', '2025'], rows: [['', '', ''], ['', '', '']], align: ['left', 'right', 'right'] }
const NEW_CHART = { head: ['Năm', 'Giá trị'], rows: [['2021', ''], ['2022', ''], ['2023', ''], ['2024', ''], ['2025', '']], align: ['left', 'right'] }
const ALIGN = [['left', '⟸', 'Canh trái'], ['center', '⟺', 'Canh giữa'], ['right', '⟹', 'Canh phải (số)']]

// Cột phần lớn là số thì canh phải (dễ so hàng đơn vị).
const autoAlign = t => ({ ...t, align: t.head.map((_, k) => {
  const cells = t.rows.map(r => r[k]).filter(c => String(c).trim())
  return k > 0 && cells.length && cells.filter(c => parseNum(c) !== null && /^[\s\d.,%()+\-−–]+$/.test(c)).length >= cells.length * 0.6 ? 'right' : (t.align[k] || 'left')
}) })

export function fromRows(rows) {
  const n = Math.max(...rows.map(r => r.length))
  const pad = r => [...r, ...Array(n - r.length).fill('')]
  return autoAlign({ head: pad(rows[0]), rows: rows.slice(1).map(pad), align: Array(n).fill('left') })
}

export function TableDialog({ initial, onSave, onDelete, onClose }) {
  const editing = Boolean(initial?.table) && !initial?.isNew
  const [t, setT] = useState(() => initial?.table ? { ...initial.table } : initial?.chart ? NEW_CHART : NEW_TABLE)
  const [chart, setChart] = useState(initial?.chart || null)
  const grid = useRef(null)
  const cols = t.head.length

  const setCell = (r, c, v) => setT(p => r < 0 ? { ...p, head: p.head.map((x, k) => k === c ? v : x) } : { ...p, rows: p.rows.map((row, i) => i === r ? row.map((x, k) => k === c ? v : x) : row) })
  const addRow = (at = t.rows.length) => setT(p => ({ ...p, rows: [...p.rows.slice(0, at), Array(p.head.length).fill(''), ...p.rows.slice(at)] }))
  const addCol = () => setT(p => ({ head: [...p.head, `Cột ${p.head.length + 1}`], rows: p.rows.map(r => [...r, '']), align: [...p.align, 'right'] }))
  const delRow = i => setT(p => ({ ...p, rows: p.rows.filter((_, k) => k !== i) }))
  const delCol = c => setT(p => ({ head: p.head.filter((_, k) => k !== c), rows: p.rows.map(r => r.filter((_, k) => k !== c)), align: p.align.filter((_, k) => k !== c) }))
  const move = (c, d) => setT(p => {
    const sw = arr => { const x = [...arr]; [x[c], x[c + d]] = [x[c + d], x[c]]; return x }
    return { head: sw(p.head), rows: p.rows.map(sw), align: sw(p.align) }
  })
  const focusCell = (r, c) => setTimeout(() => grid.current?.querySelector(`[data-cell="${r}:${c}"]`)?.focus(), 0)

  // Dán một vùng từ bảng tính vào ô (r, c): điền từ ô đó sang phải và xuống dưới, tự thêm dòng / cột.
  const paste = (e, r, c) => {
    const text = e.clipboardData.getData('text/plain')
    if (!/[\t\n]/.test(text.replace(/\n$/, ''))) return
    e.preventDefault()
    const data = parseTsv(text)
    setT(p => {
      const needCols = Math.max(p.head.length, c + Math.max(...data.map(x => x.length)))
      const grow = row => [...row, ...Array(needCols - row.length).fill('')]
      let head = grow(p.head), rows = p.rows.map(grow)
      const align = [...p.align, ...Array(needCols - p.align.length).fill('right')]
      data.forEach((line, i) => {
        const ri = r + i
        line.forEach((v, j) => {
          if (ri < 0) head[c + j] = v
          else { while (rows.length <= ri) rows.push(Array(needCols).fill('')); rows[ri][c + j] = v }
        })
      })
      return autoAlign({ head, rows, align })
    })
  }
  const key = (e, r, c) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (r === t.rows.length - 1) addRow()
      focusCell(r + 1, c)
    }
  }

  const chartTable = useMemo(() => ({ head: t.head, rows: t.rows }), [t])
  const numericCols = useMemo(() => t.head.map((_, k) => k > 0 && t.rows.some(r => parseNum(r[k]) !== null)), [t])
  const save = () => {
    const clean = { ...t, rows: t.rows.filter(r => r.some(c => String(c).trim())) }
    onSave(blockText(clean.rows.length ? clean : t, chart))
  }

  return <Modal title={editing ? (chart ? 'Sửa biểu đồ' : 'Sửa bảng') : (chart ? 'Chèn biểu đồ' : 'Chèn bảng')} onClose={onClose} wide>
    <div className="tbe">
      <div className="tbe-top">
        <span className="ed-seg" role="group" aria-label="Hiện thành">
          <button type="button" className={!chart ? 'on' : ''} onClick={() => setChart(null)}>Bảng</button>
          <button type="button" className={chart ? 'on' : ''} onClick={() => setChart(c => c || { type: 'cot', title: '', unit: '' })}>Biểu đồ</button>
        </span>
        {chart && <>
          <label>Kiểu <select value={chart.type} onChange={e => setChart({ ...chart, type: e.target.value })}>{Object.entries(CHART_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="grow">Tiêu đề <input value={chart.title} onChange={e => setChart({ ...chart, title: e.target.value })} placeholder="VD: Tăng trưởng GDP Nhật Bản" /></label>
          <label>Đơn vị <input value={chart.unit} onChange={e => setChart({ ...chart, unit: e.target.value })} placeholder="%, tỷ USD" size={8} /></label>
        </>}
      </div>
      <p className="muted tbe-hint">{chart
        ? 'Cột đầu là nhãn (năm, tên…), mỗi cột số còn lại là một dãy trên biểu đồ. Người đọc vẫn mở được bảng số liệu bên dưới biểu đồ.'
        : 'Gõ từng ô, Enter để xuống dòng.'} Dán một vùng từ Excel hoặc Google Sheets vào ô bất kỳ để điền cả vùng.</p>
      <div className="tbe-grid-wrap">
        <table className="tbe-grid" ref={grid}>
          <thead>
            <tr className="tbe-ctl"><td />{t.head.map((_, c) => <td key={c}>
              <span className="tbe-align" role="group" aria-label={`Canh cột ${c + 1}`}>{ALIGN.map(([v, s, l]) =>
                <button key={v} type="button" title={l} aria-label={l} className={t.align[c] === v ? 'on' : ''} onClick={() => setT(p => ({ ...p, align: p.align.map((x, k) => k === c ? v : x) }))}>{s}</button>)}</span>
              <button type="button" className="tbe-mini" title="Chuyển cột sang trái" disabled={c === 0} onClick={() => move(c, -1)}>‹</button>
              <button type="button" className="tbe-mini" title="Chuyển cột sang phải" disabled={c === cols - 1} onClick={() => move(c, 1)}>›</button>
              <button type="button" className="tbe-mini del" title="Xóa cột" disabled={cols <= 1} onClick={() => delCol(c)}>×</button>
              {chart && c > 0 && <small className={numericCols[c] ? 'ok' : 'warn'}>{numericCols[c] ? 'dãy số' : 'không phải số'}</small>}
            </td>)}</tr>
            <tr><th className="tbe-rn">Đầu</th>{t.head.map((v, c) => <th key={c}>
              <input data-cell={`-1:${c}`} value={v} style={{ textAlign: t.align[c] }} onChange={e => setCell(-1, c, e.target.value)} onPaste={e => paste(e, -1, c)} onKeyDown={e => key(e, -1, c)} aria-label={`Tiêu đề cột ${c + 1}`} />
            </th>)}</tr>
          </thead>
          <tbody>{t.rows.map((row, r) => <tr key={r}>
            <td className="tbe-rn">{r + 1}<button type="button" className="tbe-mini del" title="Xóa dòng" onClick={() => delRow(r)}>×</button></td>
            {row.map((v, c) => <td key={c}><input data-cell={`${r}:${c}`} value={v} style={{ textAlign: t.align[c] }} onChange={e => setCell(r, c, e.target.value)}
              onPaste={e => paste(e, r, c)} onKeyDown={e => key(e, r, c)} aria-label={`Dòng ${r + 1}, cột ${c + 1}`} /></td>)}
          </tr>)}</tbody>
        </table>
      </div>
      <div className="tbe-add"><button type="button" className="button subtle" onClick={() => { addRow(); focusCell(t.rows.length, 0) }}>+ Dòng</button>
        <button type="button" className="button subtle" onClick={addCol}>+ Cột</button>
        <small className="muted">{t.rows.length} dòng · {cols} cột</small></div>
      {chart && <div className="tbe-preview rl ar"><Chart type={chart.type} table={chartTable} opts={{ 'tieu-de': chart.title, 'don-vi': chart.unit }} /></div>}
      <div className="edt-actions">
        {editing && onDelete ? <button type="button" className="button subtle danger" onClick={onDelete}>Xóa {chart ? 'biểu đồ' : 'bảng'}</button> : null}
        <span />
        <button type="button" className="button secondary" onClick={onClose}>Hủy</button>
        <button type="button" className="button primary" onClick={save}>{editing ? 'Cập nhật' : 'Chèn vào bài'}</button>
      </div>
    </div>
  </Modal>
}
