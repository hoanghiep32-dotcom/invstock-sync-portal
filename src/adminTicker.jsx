// Admin · Hồ sơ mã (#ma/HPG): mọi thứ của một mã trên một trang. Cờ "nên đánh giá lại", số liệu định giá
// so với giá hôm nay, biểu đồ giá + tự doanh, các bản research, và dòng thời gian R1 → chuyên đề → R2 → bài đọc
// với nút đi thẳng tới chỗ xử lý. Chỉ đọc; mọi thao tác vẫn làm ở tab tương ứng.
import React, { useEffect, useMemo, useState } from 'react'
import { SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'
import { buildTodo } from './adminTodo.jsx'
import { useNarratives, buildEvents, KIND, OBJ } from './adminOverview.jsx'
import { StatCards } from './adminUi.jsx'
import { currentByTicker, freshFlags, narrativeStale, useLatestPrices, vnd, pct, dmy, ageDays, tickerHref } from './adminFresh.js'
import { DECISION, GATE } from './library.jsx'
import PriceFlowChart from './adminChart.jsx'
import { useReads } from './adminReads.jsx'

const ROLE = { current: ['Hiện hành', 'ok'], historical: ['Bản lịch sử', ''], withdrawn: ['Đã thu hồi', 'bad'] }
const score = v => v === null || v === undefined ? '—' : Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 1 })
const timeVi = d => d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })
const tickerFromHash = () => decodeURIComponent(window.location.hash.slice(1).split('/')[1] || '').toUpperCase()

function useJson(url, session, deps) {
  const [s, set] = useState({ loading: true, data: null, error: '' })
  useEffect(() => {
    if (!url) { set({ loading: false, data: null, error: '' }); return }
    let on = true
    set(x => ({ ...x, loading: true }))
    fetch(url, { headers: { apikey: SUPABASE_KEY, ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}) } })
      .then(r => r.json()).then(d => { if (on) set({ loading: false, data: d, error: d.error || '' }) })
      .catch(e => { if (on) set({ loading: false, data: null, error: e.message }) })
    return () => { on = false }
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  return s
}

// Tự doanh theo ngày: ưu tiên VNDirect, thiếu ngày nào thì lấy CafeF.
function propFlows(flows) {
  const m = new Map()
  for (const f of flows || []) if (f.investor === 'proprietary' && (f.provider_key === 'vndirect_public' || !m.has(f.trade_date))) m.set(f.trade_date, f)
  return [...m.values()]
}

export default function TickerProfile({ session, lists, setFilter }) {
  const [ticker, setTicker] = useState(tickerFromHash)
  useEffect(() => {
    const on = () => { if (window.location.hash.startsWith('#ma/')) setTicker(tickerFromHash()) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const narr = useNarratives(session)
  const latest = useLatestPrices()
  const reads = useReads(session)
  const hist = useJson(ticker ? `${SUPABASE_URL}/functions/v1/market-prices?action=history&ticker=${ticker}&days=370` : null, null, [ticker])
  const flows = useJson(ticker ? `${SUPABASE_URL}/functions/v1/market-prices?action=flows&ticker=${ticker}` : null, session, [ticker, session])

  const pub = lists.pub, ops = lists.ops
  const allTickers = useMemo(() => [...new Set([...(pub?.records || []).map(r => r.ticker).filter(Boolean), ...Object.keys(latest.prices)])].sort(), [pub, latest.prices])
  const recs = useMemo(() => (pub?.records || []).filter(r => r.ticker === ticker).sort((a, b) => (b.revision ?? 0) - (a.revision ?? 0)), [pub, ticker])
  const roles = useMemo(() => new Map((pub?.record_publications || []).map(p => [p.record_id, p])), [pub])
  const cur = currentByTicker(pub).get(ticker) || null
  const px = latest.prices[ticker]
  const flags = freshFlags(cur, px)
  const narratives = (narr.narratives || []).filter(n => n.ticker === ticker)
  const stale = narratives.map(n => narrativeStale(n, pub, ops)).filter(Boolean)
  const todos = buildTodo(pub, ops).flatMap(g => g.items.filter(i => i.ticker === ticker).map(i => ({ ...i, title: g.title, where: g.where })))
  const events = useMemo(() => buildEvents(pub, ops, narr.narratives).filter(e => e.ticker === ticker), [pub, ops, narr.narratives, ticker])
  const first = recs[0]

  const open = (tab, t = ticker) => { setFilter(t); window.location.hash = tab }
  const WHERE = { record: ['Xuất bản', 'xuat-ban'], note: ['Khối & chuyên đề', 'khoi-chuyen-de'], op: ['Khối & chuyên đề', 'khoi-chuyen-de'], narr: ['Bài đọc', 'bai-doc'] }

  if (!ticker) return <section className="panel"><p className="muted">Chọn một mã ở <a href="#co-phieu">Tổng quan cổ phiếu</a>.</p></section>
  const loading = lists.loading || narr.loading
  const close = px?.close
  const mosNow = close && cur?.fair_value ? 1 - close / cur.fair_value : null
  const sinceEval = close && cur?.price ? close / cur.price - 1 : null
  const alerts = [
    ...flags.map(f => ({ tone: 'look', text: f.text, act: 'Mở ở Xuất bản', run: () => open('xuat-ban') })),
    ...stale.map(s => ({ tone: 'todo', text: s.text, act: 'Mở Bài đọc', run: () => open('bai-doc') })),
    ...todos.map(t => ({ tone: 'todo', text: `${t.title}: ${t.text}`, act: 'Mở', run: () => open(t.where.slice(1)) }))
  ]

  return <div className="tp">
    <div className="tp-head">
      <a className="link-btn" href="#co-phieu">← Tổng quan cổ phiếu</a>
      <div className="tp-title">
        <b>{ticker}</b>
        <span className="muted">{[first?.company, first?.exchange].filter(Boolean).join(' · ') || (px ? 'Chỉ có giá hằng ngày' : '')}</span>
        {cur && <span className={`pill ${flags.length ? 'warn' : 'ok'}`}>{flags.length ? `${flags.length} dấu hiệu nên đánh giá lại` : 'Bản hiện hành còn mới'}</span>}
      </div>
      <div className="tp-tools">
        <select value={ticker} onChange={e => { window.location.hash = `ma/${e.target.value}` }} aria-label="Chọn mã khác">
          {allTickers.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
        <a className="button subtle" href={`/co-phieu/${ticker}${first?.exchange && first.exchange !== 'HOSE' ? `?san=${first.exchange}` : ''}`} target="_blank" rel="noreferrer">Trang công khai ↗</a>
      </div>
    </div>

    {lists.error && <div className="error">{lists.error}</div>}
    {alerts.length > 0 && <div className="panel today-list tp-alerts"><ul>{alerts.map((a, i) => <li key={i} className={`t-${a.tone}`}>
      <span className={`pill ${a.tone === 'todo' ? 'warn' : 'info'}`}>{a.tone === 'todo' ? 'Cần làm' : 'Nên xem'}</span>
      <span className="today-text">{a.text}</span>
      <button type="button" className="link-btn" onClick={a.run}>{a.act} →</button></li>)}</ul></div>}

    <StatCards cards={[
      { label: px ? `Giá phiên ${dmy(px.trade_date)}` : 'Giá đóng cửa', value: close ? vnd(close) : latest.loading ? '…' : '—', hint: sinceEval !== null ? `${pct(sinceEval, true)} so với ngày đánh giá` : close ? 'chưa có bản đánh giá để so' : 'chưa theo dõi giá mã này', tone: flags.some(f => f.key === 'move') ? 'warn' : '' },
      { label: cur ? `Giá trị hợp lý · R${cur.revision}` : 'Giá trị hợp lý', value: cur ? vnd(cur.fair_value) : '—', hint: cur ? `đánh giá ${dmy(cur.as_of)} · ${ageDays(cur.as_of)} ngày trước` : 'chưa có bản hiện hành', tone: flags.some(f => f.key === 'age') ? 'warn' : '' },
      { label: 'Giá mua tối đa', value: cur ? vnd(cur.max_buy) : '—', hint: cur?.max_buy && close ? (close > cur.max_buy ? `giá đang cao hơn ${pct(close / cur.max_buy - 1)}` : `giá còn thấp hơn ${pct(1 - close / cur.max_buy)}`) : '', tone: flags.some(f => f.key === 'maxbuy') ? 'warn' : cur?.max_buy && close ? 'ok' : '' },
      { label: 'Biên an toàn hôm nay', value: mosNow !== null ? pct(mosNow) : '—', hint: cur?.mos !== undefined && cur?.mos !== null ? `lúc đánh giá ${pct(cur.mos)}${cur.required_mos ? ` · yêu cầu ${pct(cur.required_mos)}` : ''}` : '' },
      { label: 'Điểm · kết luận', value: cur ? score(cur.normalized_score) : '—', hint: cur ? [DECISION[cur.decision_status]?.vi || cur.decision_status, GATE[cur.risk_gate] ? `rủi ro ${GATE[cur.risk_gate].vi.toLowerCase()}` : cur.risk_gate].filter(Boolean).join(' · ') : '' },
      { label: 'Lượt xem hồ sơ · 30 ngày', value: reads.ready ? (reads.byTicker.get(ticker)?.n || 0).toLocaleString('vi-VN') : reads.loading ? '…' : '—', hint: reads.ready ? `7 ngày: ${(reads.byTicker.get(ticker)?.n7 || 0).toLocaleString('vi-VN')} · tự đếm, không cookie` : 'chưa bật đếm lượt đọc' }
    ]} />

    <section className="panel">
      <div className="section-head"><h3>Giá 12 tháng và tự doanh</h3><span className="muted">Nguồn VNDirect, đối chiếu Vietcap và CafeF. Chỉ để tham khảo khi duyệt.</span></div>
      {hist.loading ? <p className="muted">Đang tải giá…</p> : hist.error ? <div className="error">Giá: {hist.error}</div> :
        <PriceFlowChart bars={hist.data?.bars} flows={propFlows(flows.data?.flows)}
          refs={cur ? [{ kind: 'fair', label: `Giá trị hợp lý R${cur.revision}`, short: 'Hợp lý', value: cur.fair_value }, { kind: 'max', label: 'Giá mua tối đa', short: 'Mua tối đa', value: cur.max_buy }] : []}
          marks={[...recs].reverse().filter(r => r.as_of).map(r => ({ date: String(r.as_of).slice(0, 10), label: `R${r.revision}` }))} />}
      {flows.error && <p className="muted">Tự doanh: {flows.error}</p>}
    </section>

    <section className="panel">
      <div className="section-head"><h3>Các bản research</h3><span className="muted">{recs.length} bản</span></div>
      {!recs.length ? <p className="muted">{loading ? 'Đang tải…' : <>Mã này chưa có bản research nào. <a href="#nhap">Nhập dữ liệu →</a></>}</p> :
        <div className="adm-table-wrap"><table className="adm-table tp-recs">
          <thead><tr><th>Bản</th><th>Đánh giá</th><th>Kết luận</th><th className="num">Giá lúc đó</th><th className="num">Hợp lý</th><th className="num">Mua tối đa</th><th className="num">MOS</th><th className="num">Điểm</th><th>Trạng thái</th><th className="acts"><span className="dup-title">Thao tác</span></th></tr></thead>
          <tbody>{recs.map((r, k) => { const role = roles.get(r.record_id); const prev = recs[k + 1]; return <tr key={r.record_id} className={role?.role === 'current' ? 'on' : ''}>
            <th scope="row">R{r.revision}</th>
            <td>{dmy(r.as_of)}</td>
            <td>{DECISION[r.decision_status]?.vi || r.decision_status || '—'}</td>
            <td className="num">{vnd(r.price)}</td>
            <td className="num">{vnd(r.fair_value)}{prev?.fair_value && r.fair_value ? <small className={r.fair_value >= prev.fair_value ? 'up' : 'down'}>{pct(r.fair_value / prev.fair_value - 1, true)}</small> : null}</td>
            <td className="num">{vnd(r.max_buy)}</td>
            <td className="num">{pct(r.mos)}</td>
            <td className="num">{score(r.normalized_score)}</td>
            <td>{role ? <span className={`pill ${ROLE[role.role][1]}`}>{ROLE[role.role][0]}</span> : <span className="muted-inline">Chưa xuất bản</span>}</td>
            <td className="acts"><button type="button" className="link-btn" onClick={() => open('xuat-ban')}>Mở →</button></td>
          </tr> })}</tbody>
        </table></div>}
    </section>

    <section className="panel">
      <div className="section-head"><h3>Dòng thời gian</h3><span className="muted">{events.length} sự kiện · mới nhất ở trên</span></div>
      {!events.length ? <p className="muted">{loading ? 'Đang tải…' : 'Chưa có sự kiện nào.'}</p> :
        <ol className="tp-timeline">{events.map((e, i) => <li key={i} className={`o-${e.obj}`}>
          <time>{timeVi(e.at)}</time>
          <span className={`ov-kind ${KIND[e.kind][1]}`}>{KIND[e.kind][0]}</span>
          <span className="tp-ev">{e.text}<small>{OBJ[e.obj]}{e.note ? ` · ${e.note}` : ''}</small></span>
          <button type="button" className="link-btn" onClick={() => open(WHERE[e.obj][1])}>{WHERE[e.obj][0]} →</button>
        </li>)}</ol>}
    </section>
  </div>
}

export { tickerHref }
