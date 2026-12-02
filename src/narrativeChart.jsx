// Biểu đồ vẽ từ bảng trong bài viết (B4). Cú pháp:
//   :::bieu-do cot tieu-de="GDP Nhật Bản" don-vi="%"
//   | Năm | Tăng trưởng | Lạm phát |
//   |---|---:|---:|
//   | 1990 | 4,9 | 3,1 |
//   :::
//   *Nguồn: World Bank*            ← dòng in nghiêng ngay sau là chú thích
// Cột đầu là nhãn (trục ngang), mỗi cột số còn lại là một dãy. Kiểu: cot, cot-chong, ngang, duong.
// Màu theo thứ tự cố định (--ch-1 … --ch-8, có bản cho giao diện tối); luôn có chú giải khi từ 2 dãy, có bảng số liệu để đọc bằng trình đọc màn hình.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

export const CHART_TYPES = { cot: 'Cột', 'cot-chong': 'Cột chồng', ngang: 'Thanh ngang', duong: 'Đường' }
const MAX_SERIES = 8

// Số kiểu Việt (1.234,5) hoặc kiểu Anh (1,234.5); bỏ %, đơn vị, khoảng trắng. Không đọc được thì null.
export function parseNum(raw) {
  let s = String(raw ?? '').replace(/\*\*|__|\*/g, '').replace(/[\s %]/g, '').replace(/[−–]/g, '-').replace(/[^\d.,-]/g, '')
  if (!/\d/.test(s)) return null
  const neg = /^\(.*\)$/.test(String(raw).trim()) || s.startsWith('-')
  s = s.replace(/-/g, '')
  const dots = (s.match(/\./g) || []).length, commas = (s.match(/,/g) || []).length
  if (dots && commas) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')
  else if (commas > 1) s = s.replace(/,/g, '')
  else if (commas === 1) s = s.replace(',', '.')
  else if (dots > 1 || /^\d{1,3}\.\d{3}$/.test(s)) s = s.replace(/\./g, '')
  const v = Number(s)
  return Number.isFinite(v) ? (neg ? -v : v) : null
}

// Bảng → nhãn + các dãy số. Cột được coi là số khi ít nhất một nửa ô có chữ đọc được thành số.
export function chartData(table) {
  const head = table?.head || [], rows = (table?.rows || []).filter(r => r.some(c => String(c).trim()))
  const labels = rows.map(r => String(r[0] ?? '').replace(/\*\*/g, '').trim())
  const series = []
  for (let c = 1; c < head.length; c++) {
    const cells = rows.map(r => r[c])
    const filled = cells.filter(x => String(x ?? '').trim())
    const values = cells.map(parseNum)
    if (filled.length && values.filter(v => v !== null).length >= filled.length / 2) series.push({ name: String(head[c] || `Dãy ${c}`).replace(/\*\*/g, '').trim(), values })
  }
  return { labels, series: series.slice(0, MAX_SERIES), dropped: Math.max(0, series.length - MAX_SERIES) }
}

const fmt = (v, d = 2) => v === null || v === undefined ? '—' : v.toLocaleString('vi-VN', { maximumFractionDigits: d })

function niceTicks(lo, hi, count = 5) {
  if (lo === hi) { lo = lo === 0 ? 0 : lo - Math.abs(lo) * 0.1; hi = hi === 0 ? 1 : hi + Math.abs(hi) * 0.1 }
  const raw = (hi - lo) / count, mag = 10 ** Math.floor(Math.log10(raw)), n = raw / mag
  const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag
  const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step
  const ticks = []
  for (let t = a; t <= b + step / 2; t += step) ticks.push(Math.abs(t) < step / 1e6 ? 0 : +t.toPrecision(12))
  return { lo: a, hi: b, ticks, dec: Math.max(0, -Math.floor(Math.log10(step)) + (step / mag === 2.5 ? 1 : 0)) }
}

// Thanh có đầu bo 4px ở phía dữ liệu, gốc thẳng trên đường 0.
function barPath(x, y0, y1, w, r = 4, horizontal = false) {
  if (horizontal) { // y0 = gốc (x), y1 = đầu thanh (x); x = y trên, w = cao
    const [a, b] = [y0, y1], dir = b >= a ? 1 : -1, len = Math.abs(b - a), rr = Math.min(r, len, w / 2)
    if (len < 0.5) return ''
    return dir > 0 ? `M${a},${x}H${b - rr}Q${b},${x} ${b},${x + rr}V${x + w - rr}Q${b},${x + w} ${b - rr},${x + w}H${a}Z`
      : `M${a},${x}H${b + rr}Q${b},${x} ${b},${x + rr}V${x + w - rr}Q${b},${x + w} ${b + rr},${x + w}H${a}Z`
  }
  const up = y1 <= y0, len = Math.abs(y1 - y0), rr = Math.min(r, len, w / 2)
  if (len < 0.5) return ''
  return up ? `M${x},${y0}V${y1 + rr}Q${x},${y1} ${x + rr},${y1}H${x + w - rr}Q${x + w},${y1} ${x + w},${y1 + rr}V${y0}Z`
    : `M${x},${y0}V${y1 - rr}Q${x},${y1} ${x + rr},${y1}H${x + w - rr}Q${x + w},${y1} ${x + w},${y1 - rr}V${y0}Z`
}

const useWidth = (ref, fallback = 680) => {
  const [w, setW] = useState(fallback)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const set = () => setW(Math.max(260, Math.round(el.clientWidth || fallback)))
    set()
    const Obs = el.ownerDocument.defaultView?.ResizeObserver || window.ResizeObserver
    if (!Obs) return
    const ro = new Obs(set)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref, fallback])
  return w
}

const textW = (s, px = 12) => String(s).length * px * 0.56

export function Chart({ type: type0, table, opts = {}, caption, renderInline = x => x }) {
  const type = CHART_TYPES[type0] ? type0 : 'cot'
  const { labels, series, dropped } = useMemo(() => chartData(table), [table])
  const box = useRef(null)
  const W = useWidth(box)
  const [hover, setHover] = useState(null)
  const unit = opts['don-vi'] || ''
  const title = opts['tieu-de'] || ''
  useEffect(() => { if (hover !== null && hover >= labels.length) setHover(null) }, [labels.length, hover])

  if (!series.length || !labels.length) return <figure className="rl-nv-figure rl-chart rl-chart-empty"><p>Biểu đồ chưa có số liệu: cần một bảng có cột nhãn và ít nhất một cột số.</p></figure>

  const all = series.flatMap(s => s.values).filter(v => v !== null)
  const stacked = type === 'cot-chong'
  let lo = Math.min(0, ...all), hi = Math.max(0, ...all)
  if (stacked) {
    const pos = labels.map((_, i) => series.reduce((t, s) => t + Math.max(0, s.values[i] || 0), 0))
    const neg = labels.map((_, i) => series.reduce((t, s) => t + Math.min(0, s.values[i] || 0), 0))
    lo = Math.min(0, ...neg); hi = Math.max(0, ...pos)
  }
  if (type === 'duong') { lo = Math.min(...all); hi = Math.max(...all); if (lo > 0 && lo < (hi - lo) * 0.6) lo = 0 }
  const sc = niceTicks(lo, hi, type === 'ngang' ? 4 : 5)
  const color = k => `var(--ch-${k + 1})`
  const legend = series.length > 1 && <ul className="rl-chart-legend">{series.map((s, k) =>
    <li key={k}><i className={type === 'duong' ? 'line' : ''} style={{ background: color(k) }} />{s.name}</li>)}</ul>

  let svg, tipLeft = W / 2
  if (type === 'ngang') {
    const lw = Math.min(160, Math.max(48, Math.max(...labels.map(l => textW(l))) + 10))
    const single = series.length === 1
    const rowH = Math.max(22, series.length * 12 + 10), top = 20, H = top + labels.length * rowH + 8
    const right = single ? 56 : 16
    const x = v => lw + ((v - sc.lo) / (sc.hi - sc.lo)) * (W - lw - right)
    const bh = Math.min(16, (rowH - 8) / series.length)
    svg = <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Biểu đồ thanh ngang${title ? `: ${title}` : ''}`}>
      {sc.ticks.map(t => <g key={t}><line x1={x(t)} x2={x(t)} y1={top - 4} y2={H - 6} className={t === 0 ? 'rl-ch-zero' : 'rl-ch-grid'} />
        <text x={x(t)} y={12} textAnchor="middle" className="rl-ch-tick">{fmt(t, sc.dec)}</text></g>)}
      {labels.map((l, i) => {
        const y = top + i * rowH, gy = y + (rowH - bh * series.length - (series.length - 1) * 2) / 2
        return <g key={i} className={hover === i ? 'on' : ''} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => setHover(i)}>
          <rect x={0} y={y} width={W} height={rowH} className="rl-ch-hit" />
          <text x={lw - 8} y={y + rowH / 2 + 4} textAnchor="end" className="rl-ch-label">{l.length > 22 ? `${l.slice(0, 21)}…` : l}</text>
          {series.map((s, k) => s.values[i] === null ? null : <path key={k} d={barPath(gy + k * (bh + 2), x(0), x(s.values[i]), bh, 4, true)} fill={color(k)} />)}
          {single && series[0].values[i] !== null && <text x={x(series[0].values[i]) + (series[0].values[i] >= 0 ? 6 : -6)} y={y + rowH / 2 + 4} textAnchor={series[0].values[i] >= 0 ? 'start' : 'end'} className="rl-ch-value">{fmt(series[0].values[i])}</text>}
        </g>
      })}
    </svg>
  } else {
    const H = 300, top = 14, bottom = 30
    const left = Math.max(28, ...sc.ticks.map(t => textW(fmt(t, sc.dec), 11))) + 8
    const endLabels = type === 'duong' && series.length <= 4 && W >= 480
    const right = endLabels ? Math.min(120, Math.max(...series.map(s => textW(s.name.slice(0, 16)))) + 14) : 12
    const pw = W - left - right, band = pw / labels.length
    const y = v => top + (1 - (v - sc.lo) / (sc.hi - sc.lo)) * (H - top - bottom)
    const every = Math.max(1, Math.ceil(labels.length / Math.max(1, Math.floor(pw / (Math.max(...labels.map(l => textW(l, 11)), 24) + 10)))))
    const cx = i => left + band * (i + 0.5)
    if (hover !== null) tipLeft = cx(hover)
    const groups = []
    if (type === 'duong') {
      series.forEach((s, k) => {
        let d = '', pen = false
        s.values.forEach((v, i) => { if (v === null) { pen = false; return } d += `${pen ? 'L' : 'M'}${cx(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true })
        groups.push(<path key={`l${k}`} d={d} fill="none" stroke={color(k)} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />)
        if (labels.length <= 24) s.values.forEach((v, i) => v !== null && groups.push(<circle key={`m${k}-${i}`} cx={cx(i)} cy={y(v)} r={hover === i ? 5 : 3.5} fill={color(k)} className="rl-ch-dot" />))
        if (endLabels) {
          const last = s.values.map((v, i) => [v, i]).filter(([v]) => v !== null).pop()
          if (last) groups.push(<text key={`e${k}`} x={cx(last[1]) + 8} y={y(last[0]) + 4} className="rl-ch-end">{s.name.length > 16 ? `${s.name.slice(0, 15)}…` : s.name}</text>)
        }
      })
    } else {
      const inner = band * 0.72, n = stacked ? 1 : series.length
      const bw = Math.min(32, Math.max(3, (inner - (n - 1) * 2) / n))
      labels.forEach((_, i) => {
        const gx = cx(i) - (bw * n + (n - 1) * 2) / 2
        if (stacked) {
          let up = 0, down = 0
          const top0 = series.map((s, k) => [s.values[i], k]).filter(([v]) => v)
          const lastPos = top0.filter(([v]) => v > 0).pop()?.[1], lastNeg = top0.filter(([v]) => v < 0).pop()?.[1]
          series.forEach((s, k) => {
            const v = s.values[i]
            if (!v) return
            const base = v > 0 ? up : down, end = base + v
            if (v > 0) up = end; else down = end
            const isEnd = k === (v > 0 ? lastPos : lastNeg)
            groups.push(isEnd ? <path key={`b${i}-${k}`} d={barPath(gx, y(base), y(end), bw)} fill={color(k)} className="rl-ch-seg" />
              : <rect key={`b${i}-${k}`} x={gx} y={Math.min(y(base), y(end))} width={bw} height={Math.abs(y(end) - y(base))} fill={color(k)} className="rl-ch-seg" />)
          })
        } else series.forEach((s, k) => s.values[i] !== null && groups.push(<path key={`b${i}-${k}`} d={barPath(gx + k * (bw + 2), y(0), y(s.values[i]), bw)} fill={color(k)} />))
      })
    }
    svg = <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Biểu đồ ${CHART_TYPES[type].toLowerCase()}${title ? `: ${title}` : ''}`}>
      {sc.ticks.map(t => <g key={t}><line x1={left} x2={W - right} y1={y(t)} y2={y(t)} className={t === 0 && type !== 'duong' ? 'rl-ch-zero' : 'rl-ch-grid'} />
        <text x={left - 8} y={y(t) + 4} textAnchor="end" className="rl-ch-tick">{fmt(t, sc.dec)}</text></g>)}
      {hover !== null && <rect x={left + band * hover} y={top} width={band} height={H - top - bottom} className="rl-ch-band" />}
      {groups}
      {labels.map((l, i) => i % every === 0 && <text key={i} x={cx(i)} y={H - 10} textAnchor="middle" className="rl-ch-label">{l.length > 14 ? `${l.slice(0, 13)}…` : l}</text>)}
      {labels.map((_, i) => <rect key={`h${i}`} x={left + band * i} y={top} width={band} height={H - top - bottom + 20} className="rl-ch-hit"
        onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => setHover(i)} />)}
    </svg>
  }

  return <figure className="rl-nv-figure rl-chart">
    {title && <div className="rl-chart-title">{title}</div>}
    {(unit || legend) && <div className="rl-chart-meta">{unit && <span className="rl-chart-unit">Đơn vị: {unit}</span>}{legend}</div>}
    <div className="rl-chart-plot" ref={box} tabIndex={0} aria-describedby={undefined}
      onKeyDown={e => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); setHover(h => h === null ? 0 : Math.min(labels.length - 1, h + 1)) }
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); setHover(h => h === null ? labels.length - 1 : Math.max(0, h - 1)) }
        else if (e.key === 'Escape') setHover(null)
      }} onBlur={() => setHover(null)}>
      {svg}
      {hover !== null && <div className={`rl-chart-tip${type !== 'ngang' && hover > labels.length / 2 ? ' left' : ''}`}
        style={type === 'ngang' ? { left: W / 2, top: 8 } : { left: tipLeft }} role="status">
        <b>{labels[hover]}</b>
        {series.map((s, k) => <span key={k}><i style={{ background: color(k) }} />{series.length > 1 && <>{s.name}: </>}<strong>{fmt(s.values[hover])}{unit && s.values[hover] !== null ? ` ${unit}` : ''}</strong></span>)}
        {stacked && series.length > 1 && <span className="sum">Tổng: <strong>{fmt(series.reduce((t, s) => t + (s.values[hover] || 0), 0))}</strong></span>}
      </div>}
    </div>
    {caption && <figcaption>{renderInline(caption)}</figcaption>}
    {dropped > 0 && <p className="rl-chart-note">Chỉ vẽ {MAX_SERIES} dãy đầu; {dropped} dãy còn lại có trong bảng số liệu.</p>}
    <details className="rl-chart-data"><summary>Bảng số liệu</summary>
      <div className="rl-table-wrap"><table className="rl-table rl-nv-table">
        <thead><tr>{table.head.map((c, k) => <th key={k} style={{ textAlign: k ? 'right' : 'left' }}>{renderInline(c)}</th>)}</tr></thead>
        <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k} className={k ? 'num' : undefined} style={{ textAlign: k ? 'right' : 'left' }}>{renderInline(c)}</td>)}</tr>)}</tbody>
      </table></div>
    </details>
  </figure>
}
