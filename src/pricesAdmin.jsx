// Admin · Giá thị trường: các lần lấy giá đóng cửa (API công khai không chính thức), kết quả đối chiếu nguồn, và nút chạy ngay.
import React, { useEffect, useState } from 'react'
import { SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'

const FN = `${SUPABASE_URL}/functions/v1/market-prices`
const when = v => v ? new Date(v).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '—'
const STATUS = { succeeded: ['Thành công', 'ok'], partial: ['Thiếu một phần', 'warn'], failed: ['Lỗi', 'bad'], running: ['Đang chạy', ''] }
const SRC = { vndirect_public: 'VNDirect', vietcap_public: 'Vietcap', dnse_public: 'DNSE' }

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
  const other = state.checks.filter(c => c.check_type !== 'cross_source_close')
  return <section className="panel">
    <h2>Giá thị trường</h2>
    <p className="muted">Giá đóng cửa hằng ngày lấy từ API công khai <b>không chính thức</b>: VNDirect là nguồn chính, Vietcap để đối chiếu và dự phòng, DNSE dự phòng cuối.
      Tự chạy lúc 18:00 thứ Hai đến thứ Sáu. Giá chỉ hiện thêm bên cạnh bài, không thay đổi số liệu trong bài.</p>
    {state.error && <div className="error">Lỗi: {state.error}{/404|not.?found|Failed to fetch/i.test(state.error) ? ' (hàm market-prices chưa deploy?)' : ''}</div>}
    <div className="filter-bar">
      <button className="button primary" disabled={!!busy} onClick={() => run(10)}>{busy === '10' ? 'Đang lấy giá…' : 'Cập nhật giá ngay'}</button>
      <button className="button subtle" disabled={!!busy} onClick={() => run(260)} title="Lấy khoảng một năm giao dịch, dùng khi mới bật hoặc thêm mã mới">{busy === '260' ? 'Đang tải…' : 'Tải lại 1 năm'}</button>
      <span className="muted">{state.cron_key_set ? 'Lịch tự động: đã có khóa' : 'Lịch tự động: chưa đặt MARKET_PRICES_CRON_KEY'}</span>
    </div>
    {last && <p className="muted">Vừa chạy: {STATUS[last.status]?.[0] || last.status} · {last.records} dòng giá · {last.tickers} mã{last.missing?.length ? ` · thiếu ${last.missing.join(', ')}` : ''}</p>}
    {state.loading ? <p className="muted">Đang tải…</p> : <>
      {!!cross.length && <><h3>Lần chạy gần nhất: đối chiếu giá đóng cửa</h3>
        <div className="table-wrap"><table className="readers-table">
          <thead><tr><th>Mã</th><th>Phiên</th><th>Nguồn</th><th className="num">Đóng cửa</th><th className="num">Vietcap</th><th className="num">Lệch</th><th>Kết quả</th></tr></thead>
          <tbody>{cross.map(c => <tr key={c.ticker}>
            <td>{c.ticker}</td><td>{c.trade_date}</td><td>{SRC[c.details?.provider] || c.details?.provider}</td>
            <td className="num">{c.details?.close?.toLocaleString('vi-VN') ?? '—'}</td>
            <td className="num">{c.details?.reference?.toLocaleString('vi-VN') ?? '—'}</td>
            <td className="num">{c.details?.diff_pct != null ? `${c.details.diff_pct}%` : '—'}</td>
            <td>{c.passed ? <span className="pill ok">Khớp</span> : <span className="pill">{c.details?.reference == null ? 'Chưa đối chiếu' : 'Lệch'}</span>}</td>
          </tr>)}</tbody>
        </table></div></>}
      {!!other.length && <ul className="muted">{other.map((c, i) => <li key={i}>{c.ticker} · {c.check_type === 'corporate_action_adjustment' ? `có sự kiện quyền sau ${c.trade_date}` : c.check_type === 'source_available' ? 'không lấy được từ nguồn nào' : c.check_type}</li>)}</ul>}
      <h3>Các lần chạy</h3>
      {!state.runs.length ? <p className="muted">Chưa chạy lần nào.</p> : <div className="table-wrap"><table className="readers-table">
        <thead><tr><th>Bắt đầu</th><th>Kích hoạt</th><th>Kết quả</th><th className="num">Dòng giá</th><th>Ghi chú</th></tr></thead>
        <tbody>{state.runs.map(r => <tr key={r.id}>
          <td>{when(r.started_at)}</td><td>{r.metadata?.trigger === 'cron' ? 'Tự động' : 'Admin'} · {r.metadata?.days} phiên</td>
          <td><span className={`pill ${STATUS[r.status]?.[1] || ''}`}>{STATUS[r.status]?.[0] || r.status}</span></td>
          <td className="num">{r.records_inserted}</td>
          <td className="muted">{r.metadata?.missing?.length ? `Thiếu ${r.metadata.missing.join(', ')}. ` : ''}{r.error_summary ? r.error_summary.slice(0, 160) : ''}</td>
        </tr>)}</tbody>
      </table></div>}
      {!!state.providers.length && <p className="muted">Nguồn: {state.providers.map(p => `${p.display_name}${p.is_active ? '' : ' (tắt)'}`).join(' · ')}. Chưa có thỏa thuận dữ liệu bằng văn bản với các nguồn này.</p>}
    </>}
  </section>
}
