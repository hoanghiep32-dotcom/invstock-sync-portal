// S1: lượt đọc tự đếm theo bài viết và theo mã (bảng lib_read_counts). Không cookie, không IP: chỉ là số lần mở trang
// mỗi ngày, mở lại trong cùng tab không tính. Số thô, chưa lọc bot kỹ: dùng để so bài nào, mã nào được đọc nhiều hơn.
import React, { useMemo, useState } from 'react'
import { SUPABASE_URL } from './supabaseClient.js'
import { useGet } from './adminToday.jsx'
import { tickerHref } from './adminFresh.js'

const vn = n => Number(n || 0).toLocaleString('vi-VN')
const dayVi = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`
const todayVn = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)
const shift = (d, k) => new Date(Date.parse(`${d}T00:00:00Z`) + k * 86400e3).toISOString().slice(0, 10)

export function useReads(session, days = 30) {
  const r = useGet(session, `${SUPABASE_URL}/functions/v1/lib-articles?action=reads&days=${days}`, d => d)
  return useMemo(() => {
    const d = r.data
    if (!d) return { loading: r.loading, error: r.error, ready: false }
    const end = todayVn(), w7 = shift(end, -6)
    const series = Array.from({ length: d.days }, (_, i) => ({ day: shift(end, i - d.days + 1), article: 0, ticker: 0 }))
    const at = new Map(series.map(s => [s.day, s]))
    const agg = { article: new Map(), ticker: new Map() }
    for (const x of d.rows) {
      const s = at.get(x.day); if (s) s[x.kind] += x.n
      const m = agg[x.kind]; if (!m) continue
      const g = m.get(x.key) || { key: x.key, n: 0, n7: 0 }
      g.n += x.n; if (x.day >= w7) g.n7 += x.n
      m.set(x.key, g)
    }
    const top = m => [...m.values()].sort((a, b) => b.n - a.n)
    const sum = (k, from = '') => series.filter(s => s.day >= from).reduce((t, s) => t + s[k], 0)
    return { loading: false, error: '', ready: d.ready, days: d.days, series, articles: top(agg.article), tickers: top(agg.ticker),
      total: sum('article') + sum('ticker'), total7: sum('article', w7) + sum('ticker', w7), byTicker: agg.ticker }
  }, [r.data, r.loading, r.error])
}

// Cột theo ngày: bài viết và hồ sơ mã chồng lên nhau; rê chuột xem số từng ngày.
function DayBars({ series }) {
  const [hover, setHover] = useState(null)
  const W = 640, H = 120, pad = 30, n = series.length
  const max = Math.max(1, ...series.map(s => s.article + s.ticker))
  const bw = (W - pad) / n
  const y = v => H - pad - (v / max) * (H - pad - 8)
  const h = hover !== null ? series[hover] : null
  return <div className="reads-chart">
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Lượt đọc ${n} ngày`} onMouseLeave={() => setHover(null)}>
      <line x1={pad} x2={W} y1={H - pad} y2={H - pad} className="reads-axis" />
      <text x={pad - 6} y={y(max) + 4} textAnchor="end" className="reads-tick">{vn(max)}</text>
      {series.map((s, i) => {
        const x = pad + i * bw + 1, w = Math.max(2, bw - 2)
        const ya = y(s.article), yt = y(s.article + s.ticker)
        return <g key={s.day} onMouseEnter={() => setHover(i)}>
          <rect x={pad + i * bw} y={0} width={bw} height={H - pad} fill="transparent" />
          {s.article > 0 && <rect x={x} y={ya} width={w} height={H - pad - ya} rx={Math.min(2, w / 2)} className="reads-a" />}
          {s.ticker > 0 && <rect x={x} y={yt} width={w} height={Math.max(0, ya - yt - (s.article ? 1 : 0))} rx={Math.min(2, w / 2)} className="reads-t" />}
          {(n - 1 - i) % 7 === 0 && <text x={i === n - 1 ? x + w : x + w / 2} y={H - 4} textAnchor={i === n - 1 ? 'end' : 'middle'} className="reads-tick">{dayVi(s.day)}</text>}
        </g>
      })}
      {h && <line x1={pad + hover * bw + bw / 2} x2={pad + hover * bw + bw / 2} y1={4} y2={H - pad} className="reads-cross" />}
    </svg>
    <div className="reads-legend">
      {h ? <span><b>{dayVi(h.day)}</b> · bài viết {vn(h.article)} · hồ sơ mã {vn(h.ticker)}</span>
        : <><span><i className="reads-a" />Bài viết</span><span><i className="reads-t" />Hồ sơ mã</span></>}
    </div>
  </div>
}

export function ReadsPanel({ reads, articles }) {
  if (reads.loading) return <section className="panel reads"><p className="muted">Đang tải lượt đọc…</p></section>
  if (reads.error) return <section className="panel reads"><p className="muted">Lượt đọc: {reads.error}</p></section>
  if (!reads.ready) return <section className="panel reads"><h3>Lượt đọc</h3><p className="muted">Chưa bật đếm lượt đọc trên máy chủ (bảng lib_read_counts chưa tạo).</p></section>
  const title = new Map((articles || []).map(a => [a.slug, a.title]))
  return <section className="panel reads">
    <div className="section-head"><h3>Lượt đọc {reads.days} ngày</h3>
      <span className="muted">{vn(reads.total)} lượt · 7 ngày gần nhất {vn(reads.total7)}. Tự đếm, không cookie, không lưu IP; mở lại trong cùng tab không tính.</span></div>
    {reads.total ? <>
      <DayBars series={reads.series} />
      <div className="reads-tops">
        <div><h4>Bài viết đọc nhiều</h4><ol>{reads.articles.slice(0, 6).map(a => <li key={a.key}>
          <a href={`/bai-viet/${a.key}`} target="_blank" rel="noreferrer">{title.get(a.key) || a.key}</a><b>{vn(a.n)}</b><small>{a.n7 ? `7 ngày: ${vn(a.n7)}` : ''}</small></li>)}
          {!reads.articles.length && <li className="muted">Chưa có lượt nào.</li>}</ol></div>
        <div><h4>Mã được xem nhiều</h4><ol>{reads.tickers.slice(0, 6).map(t => <li key={t.key}>
          <a className="mono" href={tickerHref(t.key)}>{t.key}</a><b>{vn(t.n)}</b><small>{t.n7 ? `7 ngày: ${vn(t.n7)}` : ''}</small></li>)}
          {!reads.tickers.length && <li className="muted">Chưa có lượt nào.</li>}</ol></div>
      </div>
    </> : <p className="muted">Chưa có lượt đọc nào trong {reads.days} ngày. Số bắt đầu tăng khi người đọc mở bài viết hoặc hồ sơ mã.</p>}
  </section>
}
