// Dashboard theo mã (phần 1, 2026-12-07): bốn khối dùng lâu dài, chỉ đọc dữ liệu đã xuất bản, không đổi database.
//   1. Giá so với giá trị: giá đóng cửa, giá trị ước tính và giá mua tối đa theo từng phiên bản (dạng bậc thang), MOS theo giá mới nhất.
//   2. Điều cần theo dõi: ngưỡng trong monitoring[] đối chiếu với số mới nhất của chính bản nghiên cứu, sự kiện chờ, điểm chưa xác minh.
//   3. Kết quả kinh doanh: chuỗi có từ 3 kỳ trở lên trong bản hiện hành, số thực tế nét liền, dự phóng (kịch bản cơ sở) nét đứt.
//   4. Điểm 15 tiêu chí qua các phiên bản: ô xám là chưa chấm (N/A), không phải 0.
// Chỉ thành viên (hiện là admin). Số liệu lấy từ bản Full Research (không lấy bằng chứng chuyên đề).
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { isNum, dateText, num, price, pct, fetchCached, usePriceHistory, useMarketPrice, checkAdmin, formatMetric, unitLabel, CLASSIFICATION, GROUP, recordHref } from './library.jsx'
import './dashboard.css'

/* ---------- Kỳ dữ liệu: đưa các cách ghi khác nhau về một trục thời gian ---------- */

// Y = năm tài chính, Q = quý, D = thời điểm (ngày), YTD = lũy kế trong năm. Trả null nếu không đọc được.
export function periodInfo(p) {
  const s = String(p ?? '').trim()
  let m
  if ((m = /^(?:FY)?(\d{4})$/i.exec(s))) return { kind: 'Y', key: m[1], t: +m[1] + 0.999, label: m[1] }
  if ((m = /^Q([1-4])\s*[/_\- ]\s*(\d{2}|\d{4})$/i.exec(s)) || (m = /^(\d{4})\s*Q([1-4])$/i.exec(s))) {
    const [q, y] = /^Q/i.test(s) ? [+m[1], +m[2]] : [+m[2], +m[1]]
    const yy = y < 100 ? 2000 + y : y
    return { kind: 'Q', key: `${yy}Q${q}`, t: yy + q / 4 - 0.001, label: `Q${q}/${String(yy).slice(2)}` }
  }
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) return { kind: 'D', key: `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`, t: +m[3] + (+m[2] - 1) / 12 + (+m[1]) / 366, label: s }
  if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) return { kind: 'D', key: s, t: +m[1] + (+m[2] - 1) / 12 + (+m[3]) / 366, label: `${+m[3]}/${+m[2]}/${m[1]}` }
  if ((m = /^(\d{1,2})T\s*(\d{4})$/i.exec(s)) || (m = /^H([12])\s*[/ ]?\s*(\d{4})$/i.exec(s))) {
    const months = /^H/i.test(s) ? +m[1] * 6 : +m[1]
    return { kind: 'YTD', key: `${m[2]}-${months}M`, t: +m[2] + months / 12 - 0.002, label: s }
  }
  return null
}

const CLASS_RANK = { REPORTED: 0, CALCULATED: 1, ESTIMATED: 2, FORECAST: 3, ASSUMPTION: 4 }
const SCENARIO = /^(base|cơ sở|kịch bản cơ sở)\s*[–—-]\s*/i
const OTHER_SCENARIO = /^(bear|bull|stub|xấu|tốt|kịch bản xấu|kịch bản tốt)\s*[–—-]\s*/i
const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim()

// Mọi chỉ tiêu có số của bản nghiên cứu, kèm kỳ đã chuẩn hóa.
function allMetrics(payload) {
  const out = []
  for (const [mod, body] of Object.entries(payload?.modules || {})) {
    for (const m of body?.metrics || []) {
      if (!isNum(m.value)) continue
      const info = periodInfo(m.period)
      if (!info) continue
      out.push({ ...m, module: mod, info })
    }
  }
  return out
}

// Chuỗi để vẽ: cùng tên, cùng đơn vị, cùng loại kỳ (năm hoặc quý), ít nhất 3 kỳ thực tế. Dự phóng kịch bản cơ sở nối vào chuỗi năm.
const PRIORITY = ['lnst', 'loi nhuan sau thue', 'lntt', 'doanh thu', 'toi', 'nii', 'ppop', 'bien gop', 'bien ebitda', 'roe', 'npl', 'casa', 'nim', 'cir', 'no vay', 'fcf']
function buildSeries(metrics) {
  const groups = new Map()
  for (const m of metrics) {
    if (m.info.kind !== 'Y' && m.info.kind !== 'Q') continue
    if (OTHER_SCENARIO.test(m.name)) continue
    const forecast = m.classification === 'FORECAST'
    const name = forecast ? m.name.replace(SCENARIO, '') : m.name
    const key = `${fold(name)}|${m.unit}|${m.info.kind}`
    if (!groups.has(key)) groups.set(key, { key, name, unit: m.unit, kind: m.info.kind, pts: new Map() })
    const g = groups.get(key)
    const prev = g.pts.get(m.info.key)
    if (!prev || (CLASS_RANK[m.classification] ?? 9) < (CLASS_RANK[prev.classification] ?? 9)) g.pts.set(m.info.key, { ...m, forecast })
  }
  const prio = name => { const f = fold(name); const i = PRIORITY.findIndex(k => f.startsWith(k) || f.includes(k)); return i < 0 ? 99 : i }
  return [...groups.values()].map(g => {
    const pts = [...g.pts.values()].sort((a, b) => a.info.t - b.info.t)
    return { ...g, pts, actual: pts.filter(p => !p.forecast).length }
  }).filter(g => g.actual >= 3)
    .sort((a, b) => prio(a.name) - prio(b.name) || b.actual - a.actual)
}

/* ---------- Ngưỡng theo dõi ---------- */

const ALIAS = { coverage: 'bao phu', 'loan/deposit': 'loan/deposit proxy' }
export function parseThreshold(text) {
  // Ngưỡng tương đối ("tăng >20% so với Q3") không so được với một số tuyệt đối: để theo dõi thủ công.
  if (/so với|tăng|giảm|lần lượt/i.test(String(text || ''))) return null
  const m = /([<>]=?|≥|≤)\s*(-?\d+(?:[.,]\d+)?)\s*(%|x|lần)?/.exec(String(text || ''))
  if (!m) return null
  const op = m[1] === '≥' ? '>=' : m[1] === '≤' ? '<=' : m[1]
  return { op, v: Number(m[2].replace(',', '.')), unit: m[3] || null }
}
function matchMetric(label, metrics, thr) {
  const base = fold(String(label || '').split('(')[0])
  if (!base) return null
  const want = ALIAS[base] || base
  const cands = metrics.filter(m => m.classification !== 'FORECAST' && m.info.kind !== 'YTD' && !OTHER_SCENARIO.test(m.name))
  const exact = cands.filter(m => fold(m.name) === want)
  const loose = exact.length ? exact : cands.filter(m => fold(m.name).startsWith(want + ' ') || fold(m.name).startsWith(want + '='))
  let list = loose
  if (thr?.unit === '%') list = list.filter(m => m.unit === '%') // "Nợ nhóm 2" có cả tỷ đồng lẫn %
  if (!list.length) return null
  return list.sort((a, b) => b.info.t - a.info.t)[0]
}
function judge(thr, v) {
  if (!thr || !isNum(v)) return null
  const hit = thr.op === '>' ? v > thr.v : thr.op === '>=' ? v >= thr.v : thr.op === '<' ? v < thr.v : v <= thr.v
  return { hit, gap: Math.abs(v - thr.v) }
}

/* ---------- Thành viên ---------- */

function useMemberState() {
  const [v, set] = useState(null)
  useEffect(() => { let on = true; checkAdmin().then(x => { if (on) set(Boolean(x)) }); return () => { on = false } }, [])
  return v
}

export default function DashboardTab({ item, data, history, criteria }) {
  const member = useMemberState()
  if (member === null) return <p className="rl-muted db-wait">Đang kiểm tra quyền xem…</p>
  if (!member) return <section className="db-locked">
    <h2>🔒 Dashboard theo dõi {item.ticker}</h2>
    <p>Dashboard (giá so với giá trị theo thời gian, ngưỡng cần theo dõi, xu hướng kết quả kinh doanh, điểm qua các phiên bản) chỉ dành cho thành viên.</p>
    <p className="rl-muted rl-small">Đã là thành viên? Đăng nhập rồi tải lại trang.</p>
  </section>
  return <div className="db">
    <p className="db-intro">Số liệu lấy từ bản Full Research R{data.revision} (dữ liệu đến {dateText(data.cutoff)}) và giá thị trường cuối ngày. Ô trống hoặc xám là chưa có số, không phải 0. Không phải khuyến nghị đầu tư.</p>
    <ValueTracker data={data} history={history} />
    <WatchBoard data={data} />
    <Trends data={data} />
    <ScoreEvolution item={item} data={data} history={history} criteria={criteria} />
  </div>
}

/* ---------- 1. Giá so với giá trị ---------- */

const DAY = 86400000
const RANGES = [['3T', 92], ['6T', 183], ['1N', 366]]

function ValueTracker({ data, history }) {
  const bars = usePriceHistory(data.ticker)
  const q = useMarketPrice(data.ticker)
  const [range, setRange] = useState(183)
  const p = data.payload || {}, v = p.valuation || {}
  const fv = v.fair_value ?? data.fair_value, maxBuy = v.max_buy ?? data.max_buy, req = v.required_mos ?? data.required_mos
  const refPx = v.price ?? data.price, refDate = v.price_date ?? data.price_date
  // Các bản còn hiệu lực xem được (hiện hành + lịch sử). Bản đã thu hồi không vẽ: số của bản đó không còn được công nhận.
  const steps = useMemo(() => (history.data?.items || []).filter(i => i.role === 'current' || i.role === 'historical')
    .map(i => ({ rev: i.revision, from: String(i.became_current_at || i.first_published_at || '').slice(0, 10), to: i.superseded_at ? String(i.superseded_at).slice(0, 10) : null, fv: i.fair_value, mb: i.max_buy }))
    .filter(s => s.from).sort((a, b) => a.from.localeCompare(b.from)), [history.data])
  const pts = useMemo(() => {
    const from = new Date(Date.now() - range * DAY).toISOString().slice(0, 10)
    return (bars || []).map(b => ({ d: b.trade_date, c: Number(b.close), a: Number(b.adjusted_close ?? b.close) })).filter(x => x.c > 0 && x.d >= from)
  }, [bars, range])
  const last = q?.close ?? pts[pts.length - 1]?.c
  const lastDate = q?.trade_date ?? pts[pts.length - 1]?.d
  const mos = isNum(fv) && fv > 0 && isNum(last) ? 1 - last / fv : null
  const toMax = isNum(maxBuy) && isNum(last) && last > 0 ? maxBuy / last - 1 : null
  const sinceRef = isNum(refPx) && refPx > 0 && isNum(last) ? last / refPx - 1 : null
  const age = data.cutoff ? Math.floor((Date.now() - new Date(data.cutoff).getTime()) / DAY) : null
  const inZone = isNum(maxBuy) && isNum(last) && last <= maxBuy
  return <section className="db-card" aria-labelledby="db-value">
    <header className="db-head"><h2 id="db-value">Giá so với giá trị</h2>
      <div className="db-ranges" role="group" aria-label="Khoảng thời gian">{RANGES.map(([k, d]) => <button key={k} type="button" className={range === d ? 'on' : ''} aria-pressed={range === d} onClick={() => setRange(d)}>{k}</button>)}</div>
    </header>
    <div className="db-kpis">
      <Kpi label={`Giá ${lastDate ? dateText(lastDate) : ''}`} value={isNum(last) ? `${price(last)} đ` : '—'} sub={isNum(sinceRef) ? `${sinceRef >= 0 ? '+' : ''}${pct(sinceRef)} so với giá tham chiếu ${price(refPx)} (${dateText(refDate)})` : null} />
      <Kpi label="Biên an toàn theo giá này" value={pct(mos)} tone={isNum(mos) && isNum(req) ? (mos >= req ? 'good' : 'warn') : ''} sub={isNum(req) ? `Yêu cầu ${pct(req)} · giá trị ước tính ${price(fv)} đ` : null} />
      <Kpi label="Giá mua tối đa" value={isNum(maxBuy) ? `${price(maxBuy)} đ` : '—'} tone={inZone ? 'good' : ''}
        sub={isNum(toMax) ? (inZone ? 'Giá hiện đang thấp hơn mức này' : `Giá cần giảm ${pct(-toMax)} để chạm mức này`) : 'Bản nghiên cứu chưa có mức này'} />
      <Kpi label="Độ mới của nghiên cứu" value={isNum(age) ? `${age} ngày` : '—'} tone={isNum(age) && age > 120 ? 'warn' : ''} sub={`Dữ liệu đến ${dateText(data.cutoff)} · R${data.revision}`} />
    </div>
    {bars === null ? <p className="rl-muted">Đang tải giá…</p> : pts.length < 2 ? <p className="rl-muted">Chưa có giá thị trường cho mã này.</p>
      : <ValueChart pts={pts} steps={steps} />}
    <p className="db-note">Đường giá dùng giá đóng cửa đã điều chỉnh quyền. Giá trị ước tính và giá mua tối đa là các mốc của từng phiên bản (R), vẽ từ ngày bản đó có hiệu lực; mỗi bản chỉ có một mốc, không nội suy. {steps.length <= 1 ? 'Mã này mới có một phiên bản còn hiệu lực nên chỉ có một mốc.' : ''} Chưa có dữ liệu sự kiện quyền, nên so sánh giá trước ngày có sự kiện với giá trị ước tính chỉ mang tính tham khảo.</p>
  </section>
}

function Kpi({ label, value, sub, tone = '' }) {
  return <div className={`db-kpi ${tone}`}><span>{label}</span><b>{value}</b>{sub && <small>{sub}</small>}</div>
}

// Vẽ theo đúng bề rộng khung để chữ trên trục không bị co nhỏ trên điện thoại.
function useBoxWidth(ref) {
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [ref])
  return w
}

function ValueChart(props) {
  const ref = useRef(null)
  const w = useBoxWidth(ref)
  return <div className="db-chart-wrap" ref={ref}>{w > 0 && <ValueSvg {...props} W={w} />}
    <ul className="db-legend"><li><i className="px" />Giá đóng cửa (điều chỉnh)</li><li><i className="fv" />Giá trị ước tính theo phiên bản</li><li><i className="mb" />Giá mua tối đa theo phiên bản</li></ul></div>
}

function ValueSvg({ pts, steps, W }) {
  const narrow = W < 560
  const H = narrow ? 220 : 280, L = narrow ? 44 : 56, R = narrow ? 92 : 130, T = 12, B = 26
  const iw = W - L - R, ih = H - T - B
  const first = pts[0].d, lastD = pts[pts.length - 1].d
  const visible = steps.filter(s => !s.to || s.to >= first)
  const vals = [...pts.map(x => x.a), ...visible.flatMap(s => [s.fv, s.mb]).filter(isNum)]
  let lo = Math.min(...vals), hi = Math.max(...vals)
  const pad = (hi - lo) * 0.08 || hi * 0.05; lo -= pad; hi += pad
  const idx = new Map(pts.map((x, i) => [x.d, i]))
  const xi = i => L + (pts.length > 1 ? i / (pts.length - 1) : 0.5) * iw
  // Ngày bất kỳ → vị trí theo phiên gần nhất không sau ngày đó.
  const xd = d => { if (d <= first) return xi(0); if (d >= lastD) return xi(pts.length - 1); let i = idx.get(d); if (i === undefined) { i = pts.findIndex(x => x.d > d) - 1 } return xi(Math.max(0, i)) }
  const y = v => T + (1 - (v - lo) / (hi - lo || 1)) * ih
  const line = pts.map((x, i) => `${i ? 'L' : 'M'}${xi(i).toFixed(1)},${y(x.a).toFixed(1)}`).join('')
  const ticks = [0, Math.floor((pts.length - 1) / 2), pts.length - 1]
  const yt = niceTicks(lo, hi, 4)
  const seg = (s, k) => {
    if (!isNum(s[k])) return null
    const x1 = xd(s.from < first ? first : s.from), x2 = s.to ? xd(s.to) : xi(pts.length - 1)
    return <line x1={x1} x2={Math.max(x2, x1 + 2)} y1={y(s[k])} y2={y(s[k])} />
  }
  const cur = visible[visible.length - 1]
  return <svg className="db-chart" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Giá đóng cửa so với giá trị ước tính và giá mua tối đa theo phiên bản">
    {yt.map(v => <g key={v} className="grid"><line x1={L} x2={L + iw} y1={y(v)} y2={y(v)} /><text x={L - 6} y={y(v) + 4} textAnchor="end">{narrow && v >= 1e4 ? `${num(v / 1e3, 1)}k` : price(v)}</text></g>)}
    <path className="px" d={line} />
    <g className="fv">{visible.map(s => <React.Fragment key={s.rev}>{seg(s, 'fv')}{isNum(s.fv) && <circle cx={xd(s.from < first ? first : s.from)} cy={y(s.fv)} r="3"><title>{`R${s.rev} từ ${dateText(s.from)}: giá trị ước tính ${price(s.fv)} đ`}</title></circle>}</React.Fragment>)}</g>
    <g className="mb">{visible.map(s => <React.Fragment key={s.rev}>{seg(s, 'mb')}</React.Fragment>)}</g>
    {cur && isNum(cur.fv) && <text className="lbl fv" x={L + iw + 6} y={y(cur.fv) + 4}>{narrow ? 'FV' : `FV R${cur.rev}`} {price(cur.fv)}</text>}
    {cur && isNum(cur.mb) && <text className="lbl mb" x={L + iw + 6} y={y(cur.mb) + 4}>{narrow ? 'Mua' : 'Mua tối đa'} {price(cur.mb)}</text>}
    <text className="lbl px" x={L + iw + 6} y={y(pts[pts.length - 1].a) + (cur && isNum(cur.mb) && Math.abs(y(cur.mb) - y(pts[pts.length - 1].a)) < 14 ? 16 : 4)}>Giá {price(pts[pts.length - 1].a)}</text>
    {ticks.map(i => <text key={i} className="tick" x={xi(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle'}>{dateText(pts[i].d)}</text>)}
  </svg>
}

function niceTicks(lo, hi, n) {
  const raw = (hi - lo) / Math.max(1, n), mag = 10 ** Math.floor(Math.log10(raw || 1))
  const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => s >= raw) || 10 * mag
  const out = []
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 100) / 100)
  return out
}

/* ---------- 2. Điều cần theo dõi ---------- */

function WatchBoard({ data }) {
  const p = data.payload || {}
  const metrics = useMemo(() => allMetrics(p), [p])
  const rows = (p.monitoring || []).map(m => {
    const thr = parseThreshold(m.threshold)
    const hit = thr ? matchMetric(m.metric, metrics, thr) : null
    return { ...m, thr, hit, j: judge(thr, hit?.value) }
  })
  const breached = rows.filter(r => r.j?.hit).length
  const cats = p.catalysts || []
  const gaps = p.risk?.critical_gaps || []
  if (!rows.length && !cats.length && !gaps.length) return null
  return <section className="db-card" aria-labelledby="db-watch">
    <header className="db-head"><h2 id="db-watch">Điều cần theo dõi</h2>
      {rows.length > 0 && <span className={`db-pill ${breached ? 'bad' : 'ok'}`}>{breached ? `${breached} ngưỡng đang bị vượt` : 'Chưa ngưỡng nào bị vượt'} · {rows.filter(r => r.j).length}/{rows.length} đối chiếu được tự động</span>}
    </header>
    {rows.length > 0 && <div className="db-table-wrap"><table className="db-table db-watch-t">
      <thead><tr><th>Chỉ tiêu</th><th className="num">Số mới nhất</th><th>Ngưỡng</th><th>Trạng thái</th><th>Việc cần làm</th><th>Hẹn xem lại</th></tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i} className={r.j?.hit ? 'hit' : ''}>
        <th scope="row">{r.metric}</th>
        <td className="num" data-l="Số mới nhất">{r.hit ? <><b>{formatMetric(r.hit)}</b>{unitLabel(r.hit.unit) && <small> {r.hit.unit}</small>}<small className="db-sub">{r.hit.period} · {CLASSIFICATION[r.hit.classification] || r.hit.classification}</small></> : <span className="rl-muted">—</span>}</td>
        <td data-l="Ngưỡng">{r.threshold}</td>
        <td data-l="Trạng thái">{r.j ? (r.j.hit ? <span className="db-st bad">Vượt ngưỡng</span> : <span className="db-st ok">Trong ngưỡng<small>cách {num(r.j.gap, 2)}{r.thr.unit === '%' ? ' điểm %' : ''}</small></span>)
          : <span className="db-st manual">{r.thr ? 'Chưa có số trong bản' : 'Theo dõi thủ công'}</span>}</td>
        <td data-l="Việc cần làm">{r.action}</td>
        <td data-l="Hẹn xem lại">{r.review_date ? dateText(r.review_date) : <span className="rl-muted">Chưa hẹn</span>}</td>
      </tr>)}</tbody>
    </table></div>}
    <div className="db-two">
      {cats.length > 0 && <div><h3>Sự kiện chờ ({cats.length})</h3><ul className="db-list">{cats.map((c, i) => <li key={i}>
        <b>{c.event}</b>{c.window && <span className="db-when">{c.window}</span>}
        {c.condition && <div className="db-sub">Điều kiện: {c.condition}</div>}
        {c.failure_effect && <div className="db-sub">Nếu không đạt: {c.failure_effect}</div>}</li>)}</ul></div>}
      {gaps.length > 0 && <div><h3>Điểm trọng yếu chưa xác minh ({gaps.length})</h3><ul className="db-list">{gaps.map((g, i) => <li key={i}>{typeof g === 'string' ? g : g.description || JSON.stringify(g)}</li>)}</ul></div>}
    </div>
    <p className="db-note">"Số mới nhất" là số của kỳ gần nhất trong bản nghiên cứu, không phải dữ liệu cập nhật hằng ngày. Ngưỡng ghi bằng chữ (ví dụ "dưới yêu cầu pháp lý", "hai quý liên tiếp") cần kiểm tra thủ công.</p>
  </section>
}

/* ---------- 3. Kết quả kinh doanh ---------- */

function Trends({ data }) {
  const series = useMemo(() => buildSeries(allMetrics(data.payload)), [data.payload])
  const [all, setAll] = useState(false)
  if (!series.length) return null
  const shown = all ? series : series.slice(0, 6)
  return <section className="db-card" aria-labelledby="db-trend">
    <header className="db-head"><h2 id="db-trend">Kết quả kinh doanh: thực tế và dự phóng</h2><span className="rl-muted rl-small">{series.length} chuỗi có từ 3 kỳ trở lên</span></header>
    <div className="db-grid">{shown.map(s => <TrendChart key={s.key} s={s} />)}</div>
    {series.length > 6 && <button type="button" className="rl-link" onClick={() => setAll(!all)}>{all ? 'Thu gọn' : `Xem thêm ${series.length - 6} chuỗi`}</button>}
    <p className="db-note">Nét liền: số thực tế (công bố hoặc tính toán). Nét đứt, nhãn E: dự phóng kịch bản cơ sở của bản nghiên cứu. Số lũy kế (9T, 6T) không trộn vào chuỗi năm; năm chưa có số cả năm để trống.</p>
  </section>
}

function TrendChart({ s }) {
  const W = 340, H = 150, L = 8, R = 8, T = 22, B = 22
  const pts = s.pts
  const vals = pts.map(p => p.value)
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals)
  const iw = W - L - R, ih = H - T - B
  const n = pts.length
  const x = i => L + (n > 1 ? (i + 0.5) / n : 0.5) * iw
  const y = v => T + (1 - (v - lo) / (hi - lo || 1)) * ih
  const isRatio = s.unit === '%' || s.unit === 'lần' || s.unit === 'x'
  const bw = Math.max(4, Math.min(28, iw / n - 6))
  const lastA = [...pts].reverse().find(p => !p.forecast)
  const firstA = pts.find(p => !p.forecast)
  const chg = lastA && firstA && lastA !== firstA && !isRatio && firstA.value > 0 ? lastA.value / firstA.value - 1 : null
  const label = p => `${p.forecast ? 'E ' : ''}${p.info.label}: ${formatMetric(p)}${unitLabel(s.unit) ? ' ' + s.unit : ''} · ${CLASSIFICATION[p.classification] || p.classification}${p.verification === 'UNVERIFIED' ? ' · chưa xác minh' : ''}`
  const aLine = pts.map((p, i) => p.forecast ? null : `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).filter(Boolean)
  const fIdx = pts.findIndex(p => p.forecast)
  const fLine = fIdx < 0 ? [] : pts.map((p, i) => i >= fIdx - 1 && (p.forecast || i === fIdx - 1) ? `${x(i).toFixed(1)},${y(p.value).toFixed(1)}` : null).filter(Boolean)
  return <figure className="db-trend">
    <figcaption><b>{s.name}</b><span>{unitLabel(s.unit) || (s.unit === '%' ? '%' : s.unit)} · {s.kind === 'Q' ? 'theo quý' : 'theo năm'}</span>
      {lastA && <em>{lastA.info.label}: {formatMetric(lastA)}{isNum(chg) ? <i className={chg >= 0 ? 'up' : 'down'}> {chg >= 0 ? '+' : ''}{pct(chg)} từ {firstA.info.label}</i> : null}</em>}</figcaption>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${s.name}: ${pts.map(label).join('; ')}`}>
      {lo < 0 && <line className="zero" x1={L} x2={L + iw} y1={y(0)} y2={y(0)} />}
      {isRatio ? <>
        {aLine.length > 1 && <polyline className="a" points={aLine.join(' ')} />}
        {fLine.length > 1 && <polyline className="f" points={fLine.join(' ')} />}
        {pts.map((p, i) => <circle key={p.info.key} className={p.forecast ? 'f' : 'a'} cx={x(i)} cy={y(p.value)} r="3"><title>{label(p)}</title></circle>)}
      </> : pts.map((p, i) => <rect key={p.info.key} className={p.forecast ? 'f' : p.verification === 'UNVERIFIED' ? 'a u' : 'a'}
        x={x(i) - bw / 2} width={bw} y={Math.min(y(p.value), y(0))} height={Math.max(1, Math.abs(y(p.value) - y(0)))}><title>{label(p)}</title></rect>)}
      {pts.map((p, i) => (n <= 8 || i % 2 === 0 || i === n - 1) && <text key={p.info.key} className={`tick${p.forecast ? ' f' : ''}`} x={x(i)} y={H - 6} textAnchor="middle">{p.forecast ? `${p.info.label}E` : p.info.label}</text>)}
      {[firstA, lastA].filter((p, k, a) => p && a.indexOf(p) === k).map(p => { const i = pts.indexOf(p); return <text key={'v' + i} className="val" x={x(i)} y={y(p.value) - 5} textAnchor="middle">{formatMetric(p)}</text> })}
    </svg>
  </figure>
}

/* ---------- 4. Điểm 15 tiêu chí qua các phiên bản ---------- */

function ScoreEvolution({ item, data, history, criteria }) {
  const revs = useMemo(() => (history.data?.items || []).filter(i => i.role === 'current' || i.role === 'historical').sort((a, b) => a.revision - b.revision), [history.data])
  const [payloads, setPayloads] = useState({})
  useEffect(() => {
    let on = true
    const need = revs.filter(r => r.record_id !== data.record_id)
    Promise.all(need.map(r => fetchCached({ action: 'record', id: r.record_id }).then(d => [r.record_id, d.payload]).catch(() => [r.record_id, null])))
      .then(list => { if (on) setPayloads(Object.fromEntries(list)) })
    return () => { on = false }
  }, [revs, data.record_id])
  const cols = revs.map(r => ({ ...r, sc: r.record_id === data.record_id ? data.payload?.scorecard : payloads[r.record_id]?.scorecard }))
  if (!cols.length) return null
  const ids = [...new Set(cols.flatMap(c => Object.keys(c.sc?.criteria || {})))].sort()
  if (!ids.length) return null
  const meta = Object.fromEntries((criteria || []).map(c => [c.criterion_id, c]))
  const groups = []
  ids.forEach(id => { const g = meta[id]?.grp || 'other'; let x = groups.find(z => z.g === g); if (!x) { x = { g, ids: [] }; groups.push(x) } x.ids.push(id) })
  const cur = cols[cols.length - 1].sc
  const scored = ids.filter(id => isNum(cur?.criteria?.[id]?.score)).length
  return <section className="db-card" aria-labelledby="db-score">
    <header className="db-head"><h2 id="db-score">Điểm 15 tiêu chí qua các phiên bản</h2>
      <span className={`db-pill ${scored < ids.length / 2 ? 'warn' : 'ok'}`}>Bản hiện hành chấm {scored}/{ids.length} tiêu chí · độ phủ {num(cur?.coverage, 0)}%</span></header>
    <div className="db-table-wrap"><table className="db-table db-score">
      <thead><tr><th>Tiêu chí</th>{cols.map(c => <th key={c.record_id} className="num"><a href={recordHref(item, c.record_id)}>R{c.revision}</a><small className="db-sub">{dateText(c.as_of)}</small></th>)}</tr></thead>
      <tbody>
        {groups.map(g => <React.Fragment key={g.g}>
          <tr className="grp"><th colSpan={cols.length + 1}>{GROUP[g.g] || 'Tiêu chí'}{meta[g.ids[0]]?.weight != null ? '' : ''}</th></tr>
          {g.ids.map(id => <tr key={id}><th scope="row"><b>{id}</b> {meta[id]?.name || ''}</th>
            {cols.map((c, k) => { const x = c.sc?.criteria?.[id]; const s = x?.score; const prev = k > 0 ? cols[k - 1].sc?.criteria?.[id]?.score : null
              return <td key={c.record_id} className={`num sc ${isNum(s) ? `s${Math.max(0, Math.min(10, Math.round(s)))}` : 'na'}`} title={x?.rationale || 'Chưa chấm'}>
                {isNum(s) ? num(s, 1) : 'N/A'}{isNum(s) && isNum(prev) && s !== prev ? <i className={s > prev ? 'up' : 'down'}>{s > prev ? '▲' : '▼'}</i> : null}</td> })}
          </tr>)}
        </React.Fragment>)}
        <tr className="sum"><th>Điểm chuẩn hóa / độ phủ</th>{cols.map(c => <td key={c.record_id} className="num">{isNum(c.sc?.normalized_score) ? num(c.sc.normalized_score, 1) : '—'}<small className="db-sub">{isNum(c.sc?.coverage) ? `${num(c.sc.coverage, 0)}%` : ''}</small></td>)}</tr>
        <tr className="sum"><th>Điểm chính thức</th>{cols.map(c => <td key={c.record_id} className="num">{isNum(c.sc?.official_total) ? num(c.sc.official_total, 1) : 'N/A'}</td>)}</tr>
      </tbody>
    </table></div>
    <p className="db-note">Rê chuột vào một ô để xem lý do chấm. N/A là chưa đủ bằng chứng để chấm, không phải 0 điểm; nhiều ô N/A cho biết phần nghiên cứu còn thiếu. Bản đã thu hồi không hiện.</p>
  </section>
}
