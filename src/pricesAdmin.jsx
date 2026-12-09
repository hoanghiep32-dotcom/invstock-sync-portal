// Admin · Giá thị trường: các lần lấy giá đóng cửa (API công khai không chính thức), kết quả đối chiếu nguồn, và nút chạy ngay.
import React, { useEffect, useState } from 'react'
import { SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'
import { StatCards } from './adminUi.jsx'
import { SecuritiesPanel, CsvImport } from './pricesManage.jsx'

const FN = `${SUPABASE_URL}/functions/v1/market-prices`
const when = v => v ? new Date(v).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '—'
const STATUS = { succeeded: ['Thành công', 'ok'], partial: ['Thiếu một phần', 'warn'], failed: ['Lỗi', 'bad'], running: ['Đang chạy', ''] }
const SRC = { vndirect_public: 'VNDirect', vietcap_public: 'Vietcap', dnse_public: 'DNSE', cafef_public: 'CafeF' }
const ty = v => v == null ? '—' : (v / 1e9).toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const vol = v => v == null ? '—' : Math.round(v).toLocaleString('vi-VN')

// Tự doanh và khối ngoại theo mã (chỉ admin): số VNDirect, cột cuối cho biết CafeF có trả cùng số không.
const netCls = v => v == null || v === 0 ? '' : v > 0 ? 'flow-buy' : 'flow-sell'
const signed = v => `${(v || 0) > 0 ? '+' : ''}${ty(v)}`
function FlowSide({ title, note, rows, loading }) {
  const main = rows.filter(r => r.provider_key === 'vndirect_public').slice(0, 20)
  const sum = main.slice(0, 20).reduce((a, r) => a + (r.net_value || 0), 0)
  return <div className="flow-side">
    <div className="flow-head"><b>{title}</b>{!!main.length && <span className="muted">Ròng 20 phiên: <b className={netCls(sum)}>{signed(sum)} tỷ</b></span>}</div>
    {loading ? <p className="muted">Đang tải…</p> : !main.length ? <p className="muted">{note}</p> :
      <div className="table-wrap"><table className="readers-table flow-table">
        <thead><tr><th>Phiên</th><th className="num">Mua</th><th className="num">Bán</th><th className="num">Ròng</th><th className="num">KL ròng</th><th>CafeF</th></tr></thead>
        <tbody>{main.map(r => <tr key={r.trade_date}>
          <td>{r.trade_date.slice(5).split('-').reverse().join('/')}</td><td className="num">{ty(r.buy_value)}</td><td className="num">{ty(r.sell_value)}</td>
          <td className={`num ${netCls(r.net_value)}`}>{signed(r.net_value)}</td><td className={`num ${netCls(r.net_volume)}`}>{vol(r.net_volume)}</td>
          <td>{r.extra?.matched === true ? <span className="pill ok" title={r.extra?.put_through_value ? `Ròng khớp CafeF. VNDirect tính thêm ${ty(r.extra.put_through_value)} tỷ thỏa thuận ở cả mua và bán` : r.extra?.volume_matched === false ? 'Giá trị khớp; khối lượng CafeF khác' : 'Khớp với CafeF'}>Khớp</span> : r.extra?.matched === false ? <span className="pill warn">Lệch</span> : <span className="pill">—</span>}</td>
        </tr>)}</tbody>
      </table></div>}
  </div>
}
function FlowsTable({ headers, tickers }) {
  const [t, setT] = useState(tickers[0] || '')
  const [st, setSt] = useState({ loading: false, error: '', rows: [] })
  useEffect(() => { if (!t && tickers[0]) setT(tickers[0]) }, [tickers]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!t) return
    let on = true
    setSt(s => ({ ...s, loading: true, error: '' }))
    fetch(`${FN}?action=flows&ticker=${encodeURIComponent(t)}`, { headers }).then(r => r.json().then(d => ({ ok: r.ok, d })))
      .then(({ ok, d }) => { if (!on) return; if (!ok || !d.success) throw new Error(d.error || 'HTTP'); setSt({ loading: false, error: '', rows: d.flows }) })
      .catch(e => on && setSt({ loading: false, error: e.message, rows: [] }))
    return () => { on = false }
  }, [t]) // eslint-disable-line react-hooks/exhaustive-deps
  return <>
    <div className="ops-sec-head flow-sec"><h3>Tự doanh và nước ngoài theo mã</h3>
      <select value={t} onChange={e => setT(e.target.value)} aria-label="Chọn mã">{tickers.map(x => <option key={x} value={x}>{x}</option>)}</select></div>
    <p className="muted flow-note">Giá trị tính bằng tỷ đồng. Nguồn VNDirect, đối chiếu CafeF (API công khai không chính thức). Khối ngoại: VNDirect tính cả thỏa thuận, CafeF chỉ khớp lệnh, nên đối chiếu theo giá trị ròng. Số <span className="flow-buy">xanh</span> là mua ròng, số <span className="flow-sell">đỏ</span> là bán ròng. Chỉ hiện trong admin.</p>
    {st.error && <div className="error">Lỗi: {st.error}</div>}
    <div className="flow-grid">
      <FlowSide title="Tự doanh" note="Chưa có số liệu tự doanh cho mã này." rows={st.rows.filter(r => r.investor === 'proprietary')} loading={st.loading} />
      <FlowSide title="Nước ngoài" note="Chưa có số liệu khối ngoại. Bấm Cập nhật giá ngay (hoặc Tải lại 1 năm) để lấy." rows={st.rows.filter(r => r.investor === 'foreign')} loading={st.loading} />
    </div>
  </>
}

export default function PricesAdminPanel({ session }) {
  const [state, setState] = useState({ loading: true, error: '', runs: [], checks: [], providers: [], cron_key_set: false })
  const [busy, setBusy] = useState('')
  const [last, setLast] = useState(null)
  const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}` }
  const load = async () => {
    setState(s => ({ ...s, loading: true, error: '' }))
    try {
      const res = await fetch(`${FN}?action=status`, { headers })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`)
      setState({ loading: false, error: '', ...data })
    } catch (e) { setState(s => ({ ...s, loading: false, error: e.message })) }
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const run = async days => {
    setBusy(String(days)); setLast(null)
    try {
      const res = await fetch(FN, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'sync', days }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`)
      setLast(data)
      await load()
    } catch (e) { setState(s => ({ ...s, error: e.message })) }
    setBusy('')
  }
  const cross = state.checks.filter(c => c.check_type === 'cross_source_close')
  const idx = state.checks.filter(c => c.check_type === 'index_cross_source_close')
  const other = state.checks.filter(c => !['cross_source_close', 'index_cross_source_close', 'proprietary_cross_source', 'foreign_cross_source'].includes(c.check_type))
  const autoRuns = state.runs.filter(r => r.provider_key !== 'manual_csv')
  const tickers = autoRuns.find(r => r.metadata?.tickers?.length)?.metadata.tickers || []
  const prop = state.checks.filter(c => c.check_type === 'proprietary_cross_source')
  const lastRun = autoRuns[0]
  const crossOff = cross.filter(c => !c.passed)
  const crossOk = cross.length - crossOff.length
  const idxOk = idx.filter(c => c.passed).length
  const propOk = prop.filter(c => c.passed && c.severity === 'info').length
  const frn = state.checks.filter(c => c.check_type === 'foreign_cross_source')
  const frnOk = frn.filter(c => c.passed).length
  const crossRow = c => <tr key={c.ticker}>
    <td>{c.ticker}</td><td>{c.trade_date}</td><td>{SRC[c.details?.provider] || c.details?.provider}</td>
    <td className="num">{c.details?.close?.toLocaleString('vi-VN') ?? '—'}</td>
    <td className="num">{c.details?.reference?.toLocaleString('vi-VN') ?? '—'}</td>
    <td className="num">{c.details?.diff_pct != null ? `${c.details.diff_pct}%` : '—'}</td>
    <td>{c.passed ? <span className="pill ok">Khớp</span> : <span className="pill warn">{c.details?.reference == null ? 'Chưa đối chiếu' : 'Lệch'}</span>}</td>
  </tr>
  const crossTable = rows => <div className="adm-table-wrap scroll"><table className="adm-table">
    <thead><tr><th>Mã</th><th>Phiên</th><th>Nguồn</th><th className="num">Đóng cửa</th><th className="num">Vietcap</th><th className="num">Lệch</th><th>Kết quả</th></tr></thead>
    <tbody>{rows.map(crossRow)}</tbody></table></div>
  return <section className="panel prices-panel">
    <h2 className="dup-title">Giá thị trường</h2>
    <p className="muted">Giá đóng cửa và chỉ số VN-Index, VN30 hằng ngày lấy từ API công khai <b>không chính thức</b>: VNDirect là nguồn chính, Vietcap để đối chiếu và dự phòng, DNSE dự phòng cuối. Tự doanh và khối ngoại lấy từ VNDirect, đối chiếu CafeF.
      Tự chạy lúc 18:00 thứ Hai đến thứ Sáu. Giá chỉ hiện thêm bên cạnh bài, không thay đổi số liệu trong bài.</p>
    {state.error && <div className="error">Lỗi: {state.error}{/404|not.?found|Failed to fetch/i.test(state.error) ? ' (hàm market-prices chưa deploy?)' : ''}</div>}
    <div className="price-run">
      <div className="price-run-row">
        <button className="button primary" disabled={!!busy} onClick={() => run(10)}>{busy === '10' ? 'Đang lấy giá…' : 'Cập nhật giá ngay'}</button>
        <button className="button subtle" disabled={!!busy} onClick={() => run(260)} title="Lấy khoảng một năm giao dịch, dùng khi mới bật hoặc thêm mã mới">{busy === '260' ? 'Đang tải…' : 'Tải lại 1 năm'}</button>
        <span className="muted">Tự chạy 18:00 thứ Hai đến thứ Sáu</span>
      </div>
      {last && <div className="price-run-result"><b>Kết quả cập nhật:</b> {STATUS[last.status]?.[0] || last.status} · {last.records} dòng giá · {last.tickers} mã{last.proprietary ? ` · tự doanh ${last.proprietary.matched}/${last.proprietary.compared} phiên khớp CafeF` : ''}{last.foreign ? ` · nước ngoài ${last.foreign.matched}/${last.foreign.compared} phiên khớp CafeF` : ''}{last.missing?.length ? ` · thiếu ${last.missing.join(', ')}` : ''}</div>}
    </div>
    {state.loading ? <p className="muted">Đang tải…</p> : <>
      <StatCards cards={[
        { label: 'Lần chạy gần nhất', value: lastRun ? (STATUS[lastRun.status]?.[0] || lastRun.status) : 'Chưa chạy', hint: lastRun ? `${when(lastRun.started_at)} · ${lastRun.metadata?.trigger === 'cron' ? 'tự động' : 'admin'}` : '', tone: !lastRun ? '' : lastRun.status === 'succeeded' ? 'ok' : lastRun.status === 'failed' ? 'bad' : 'warn' },
        { label: cross[0] ? `Giá phiên ${cross[0].trade_date}` : 'Giá đóng cửa', value: cross.length ? `${crossOk}/${cross.length}` : '—', hint: 'mã khớp VNDirect và Vietcap', tone: !cross.length ? '' : crossOff.length ? 'warn' : 'ok' },
        { label: 'VN-Index, VN30', value: idx.length ? `${idxOk}/${idx.length}` : '—', hint: idx.length ? idx.map(c => `${c.ticker} ${c.details?.close?.toLocaleString('vi-VN') ?? '—'}`).join(' · ') : 'chưa có', tone: !idx.length ? '' : idxOk === idx.length ? 'ok' : 'warn' },
        { label: 'Tự doanh', value: prop.length ? `${propOk}/${prop.length}` : '—', hint: 'mã khớp giá trị với CafeF', tone: !prop.length ? '' : propOk === prop.length ? 'ok' : 'warn' },
        { label: 'Nước ngoài', value: frn.length ? `${frnOk}/${frn.length}` : '—', hint: frn.length ? 'mã khớp giá trị với CafeF' : 'chưa có, chạy cập nhật', tone: !frn.length ? '' : frnOk === frn.length ? 'ok' : 'warn' }
      ]} />
      {!!state.runs.length && <div className="run-strip" aria-label="Các lần chạy gần đây, cũ bên trái">
        <span className="muted">10 lần chạy gần đây</span>
        {[...state.runs].reverse().map(r => <i key={r.id} className={`run-dot ${STATUS[r.status]?.[1] || ''}`} title={`${when(r.started_at)} · ${STATUS[r.status]?.[0] || r.status} · ${r.records_inserted} dòng`} />)}
      </div>}
      {!!cross.length && <>
        <h3>Đối chiếu giá đóng cửa phiên {cross[0].trade_date}</h3>
        {crossOff.length ? crossTable(crossOff) : <p className="muted">Cả {cross.length} mã đều khớp hai nguồn: {cross.map(c => c.ticker).join(', ')}.</p>}
        {crossOk > 0 && crossOff.length > 0 && <details className="adm-details"><summary>Xem {crossOk} mã đã khớp</summary>{crossTable(cross.filter(c => c.passed))}</details>}
        {!crossOff.length && <details className="adm-details"><summary>Xem bảng đối chiếu</summary>{crossTable(cross)}</details>}
      </>}
      {!!other.length && <details className="adm-details"><summary>Ghi chú của lần chạy ({other.length})</summary><ul className="muted">{other.map((c, i) => <li key={i}>{c.ticker} · {c.check_type === 'corporate_action_adjustment' ? `có sự kiện quyền sau ${c.trade_date}` : c.check_type === 'source_available' ? 'không lấy được từ nguồn nào' : c.check_type}</li>)}</ul></details>}
      {!!tickers.length && <FlowsTable headers={headers} tickers={tickers} />}
      <SecuritiesPanel headers={headers} session={session} onChanged={load} />
      <CsvImport headers={headers} onDone={load} />
      <h3>Các lần chạy</h3>
      {!state.runs.length ? <p className="muted">Chưa chạy lần nào.</p> : <details className="adm-details"><summary>Xem chi tiết {state.runs.length} lần chạy gần nhất</summary><div className="table-wrap"><table className="readers-table">
        <thead><tr><th>Bắt đầu</th><th>Kích hoạt</th><th>Kết quả</th><th className="num">Dòng giá</th><th>Ghi chú</th></tr></thead>
        <tbody>{state.runs.map(r => <tr key={r.id}>
          <td>{when(r.started_at)}</td><td>{r.metadata?.trigger === 'cron' ? `Tự động · ${r.metadata?.days} phiên` : r.metadata?.trigger === 'manual_csv' ? `Nhập tay CSV · ${r.metadata?.rows} dòng` : `Admin · ${r.metadata?.days} phiên`}</td>
          <td><span className={`pill ${STATUS[r.status]?.[1] || ''}`}>{STATUS[r.status]?.[0] || r.status}</span></td>
          <td className="num">{r.records_inserted}</td>
          <td className="muted">{r.metadata?.missing?.length ? `Thiếu ${r.metadata.missing.join(', ')}. ` : ''}{r.error_summary ? r.error_summary.slice(0, 160) : ''}</td>
        </tr>)}</tbody>
      </table></div></details>}
      {!!state.providers.length && <p className="muted">Nguồn: {state.providers.map(p => `${p.display_name}${p.is_active ? '' : ' (tắt)'}`).join(' · ')}. Chưa có thỏa thuận dữ liệu bằng văn bản với các nguồn này.</p>}
    </>}
  </section>
}
