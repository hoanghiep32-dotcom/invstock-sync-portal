// Biểu đồ giá trong admin (G2): đường giá đóng cửa 12 tháng, các mức định giá của bản hiện hành
// (giá trị hợp lý, giá mua tối đa), mốc ngày đánh giá của từng bản R, và cột tự doanh mua/bán ròng theo ngày.
// Hai biểu đồ riêng dùng chung trục thời gian (không gộp hai thang đo vào một trục). Rê chuột để xem từng phiên.
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { vnd, dmy } from './adminFresh.js'

const PRICE_H = 230, FLOW_H = 80, GAP = 26, PAD_L = 56, PAD_R = 104, PAD_T = 10, AXIS_H = 20
const ty = v => `${(v / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} tỷ`

function useWidth() {
  const ref = useRef(null)
  const [w, setW] = useState(760)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(320, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

function niceTicks(lo, hi, n = 4) {
  const span = hi - lo || 1
  const step0 = span / n, mag = 10 ** Math.floor(Math.log10(step0))
  const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => s >= step0) || mag * 10
  const out = []
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(v)
  return out
}

// bars: [{ trade_date, close }], flows: [{ trade_date, net_value }], refs: [{ label, value, kind: 'fair'|'max' }], marks: [{ date, label }]
export default function PriceFlowChart({ bars, flows, refs = [], marks = [] }) {
  const [ref, W] = useWidth()
  const [hover, setHover] = useState(null)
  const narrow = W < 560
  const padR = narrow ? 8 : PAD_R
  const data = useMemo(() => {
    const fm = new Map((flows || []).map(f => [f.trade_date, Number(f.net_value)]))
    return (bars || []).filter(b => b.close).map(b => ({ d: b.trade_date, c: Number(b.close), f: fm.has(b.trade_date) ? fm.get(b.trade_date) : null }))
  }, [bars, flows])
  if (data.length < 2) return <p className="muted">Chưa đủ dữ liệu giá để vẽ.</p>

  const plotW = W - PAD_L - padR
  const x = i => PAD_L + (i / (data.length - 1)) * plotW
  const vals = [...data.map(p => p.c), ...refs.map(r => r.value).filter(Boolean)]
  let lo = Math.min(...vals), hi = Math.max(...vals)
  const pad = (hi - lo) * 0.06 || hi * 0.05
  lo -= pad; hi += pad
  const yTicks = niceTicks(lo, hi)
  const y = v => PAD_T + (1 - (v - lo) / (hi - lo)) * PRICE_H
  const line = data.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.c).toFixed(1)}`).join('')

  const fTop = PAD_T + PRICE_H + AXIS_H + GAP
  const fMax = Math.max(1, ...data.map(p => Math.abs(p.f || 0)))
  const fy0 = fTop + FLOW_H / 2
  const fy = v => fy0 - (v / fMax) * (FLOW_H / 2 - 2)
  const bw = Math.max(1, Math.min(6, plotW / data.length - 1))
  const hasFlow = data.some(p => p.f !== null)
  const H = fTop + (hasFlow ? FLOW_H + 6 : -GAP)

  // Nhãn tháng ở trục ngang: phiên đầu tiên của mỗi tháng, thưa ra khi hẹp.
  const months = []
  data.forEach((p, i) => { const m = p.d.slice(0, 7); if (!i || m !== data[i - 1].d.slice(0, 7)) months.push({ i, m }) })
  const every = narrow ? 3 : 2
  const idxOf = date => { const i = data.findIndex(p => p.d >= date); return i < 0 ? null : i }

  // Mốc ngày đánh giá: nhãn đặt bên trái vạch; hai mốc sát nhau thì nhãn sau xuống dòng để không chồng chữ.
  const placed = []
  for (const mk of marks) { const i = idxOf(mk.date); if (i === null) continue; const px = x(i); const prev = placed[placed.length - 1]; placed.push({ ...mk, x: px, row: prev && px - prev.x < 26 ? prev.row + 1 : 0 }) }

  function move(e) {
    const r = e.currentTarget.getBoundingClientRect()
    const px = (e.clientX - r.left) * (W / r.width)
    const i = Math.round(((px - PAD_L) / plotW) * (data.length - 1))
    setHover(i >= 0 && i < data.length ? i : null)
  }
  const h = hover !== null ? data[hover] : null

  return <div className="pchart" ref={ref}>
    <div className="pchart-legend">
      <span><i className="sw-line" />Giá đóng cửa (VND, chưa điều chỉnh)</span>
      {refs.filter(r => r.value).map(r => <span key={r.kind}><i className={`sw-ref ${r.kind}`} />{r.label}</span>)}
      {hasFlow && <span><i className="sw-bar buy" /><i className="sw-bar sell" />Tự doanh mua/bán ròng</span>}
    </div>
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Biểu đồ giá đóng cửa và tự doanh" onPointerMove={move} onPointerLeave={() => setHover(null)}>
      {yTicks.map(v => <g key={v}><line className="pc-grid" x1={PAD_L} x2={W - padR} y1={y(v)} y2={y(v)} /><text className="pc-ax" x={PAD_L - 6} y={y(v) + 4} textAnchor="end">{(v / 1000).toLocaleString('vi-VN')}k</text></g>)}
      {months.filter((_, k) => k % every === 0).map(({ i, m }) => <text key={m} className="pc-ax" x={x(i)} y={PAD_T + PRICE_H + 15} textAnchor="middle">{`T${Number(m.slice(5))}/${m.slice(2, 4)}`}</text>)}
      {placed.map(mk => <g key={mk.label}><line className="pc-mark" x1={mk.x} x2={mk.x} y1={PAD_T} y2={PAD_T + PRICE_H} /><text className="pc-mark-t" x={mk.x - 4} y={PAD_T + 11 + mk.row * 13} textAnchor="end">{mk.label}</text></g>)}
      {refs.filter(r => r.value && r.value >= lo && r.value <= hi).map(r => <g key={r.kind}>
        <line className={`pc-ref ${r.kind}`} x1={PAD_L} x2={W - padR} y1={y(r.value)} y2={y(r.value)} />
        {!narrow && <text className="pc-ref-t" x={W - padR + 6} y={y(r.value) + 4}>{r.short} {vnd(r.value)}</text>}
      </g>)}
      <path className="pc-line" d={line} />
      {!narrow && <text className="pc-ref-t strong" x={W - padR + 6} y={y(data[data.length - 1].c) + 4}>{vnd(data[data.length - 1].c)}</text>}
      {hasFlow && <>
        <text className="pc-ax" x={PAD_L - 6} y={fTop + 8} textAnchor="end">{ty(fMax)}</text>
        <line className="pc-grid" x1={PAD_L} x2={W - padR} y1={fy0} y2={fy0} />
        {data.map((p, i) => p.f ? <rect key={p.d} className={p.f > 0 ? 'pc-buy' : 'pc-sell'} x={x(i) - bw / 2} width={bw}
          y={Math.min(fy(p.f), fy0)} height={Math.max(1, Math.abs(fy(p.f) - fy0))} rx={Math.min(2, bw / 2)} /> : null)}
      </>}
      {h && <g>
        <line className="pc-cross" x1={x(hover)} x2={x(hover)} y1={PAD_T} y2={hasFlow ? fTop + FLOW_H : PAD_T + PRICE_H} />
        <circle className="pc-dot" cx={x(hover)} cy={y(h.c)} r="4.5" />
      </g>}
    </svg>
    {h && <div className="pchart-tip" style={{ left: `${Math.min(86, Math.max(2, (x(hover) / W) * 100))}%` }}>
      <b>{dmy(h.d)}</b><span>Giá {vnd(h.c)}</span>
      {h.f !== null && <span>Tự doanh {h.f > 0 ? 'mua ròng' : h.f < 0 ? 'bán ròng' : 'cân bằng'} {ty(Math.abs(h.f))}</span>}
    </div>}
    <details className="adm-details pchart-table"><summary>Xem bảng số liệu 20 phiên gần nhất</summary>
      <div className="adm-table-wrap"><table className="adm-table"><thead><tr><th>Phiên</th><th className="num">Giá đóng cửa</th><th className="num">Tự doanh ròng</th></tr></thead>
        <tbody>{data.slice(-20).reverse().map(p => <tr key={p.d}><td>{dmy(p.d)}</td><td className="num">{vnd(p.c)}</td><td className="num">{p.f === null ? '—' : `${p.f > 0 ? '+' : p.f < 0 ? '−' : ''}${ty(Math.abs(p.f))}`}</td></tr>)}</tbody></table></div>
    </details>
  </div>
}
