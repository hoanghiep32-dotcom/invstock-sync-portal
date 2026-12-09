// Admin · Giá thị trường, phần quản lý (đợt 3):
//   G3 · Danh sách mã lấy giá: thêm mã (tự tải 1 năm giá ngay), tắt hoặc bật lại mã. Không xóa mã: giá cũ vẫn giữ.
//   G4 · Nhập giá bằng file CSV khi cả ba nguồn tự động cùng lỗi. Chỉ thêm phiên còn trống, không ghi đè giá đã lấy;
//        giá nhập tay không hiện trên trang công khai và bị nguồn chính ghi đè ở lần lấy giá sau.
import React, { useEffect, useMemo, useState } from 'react'
import { SUPABASE_URL } from './supabaseClient.js'
import { FilePick } from './adminUi.jsx'
import { parseNum } from './narrativeChart.jsx'
import { toast, toastError } from './adminToast.jsx'
import { IcbSelect, catalogChanged } from './tickerCatalog.jsx'
import { icbName } from './icb.js'

const FN = `${SUPABASE_URL}/functions/v1/market-prices`
const ERR = { bad_ticker: 'Mã phải gồm 3 đến 10 chữ cái hoặc số.', bad_exchange: 'Sàn phải là HOSE, HNX hoặc UPCOM.', bad_icb: 'Ngành ICB không hợp lệ.', no_valid_rows: 'Không có dòng nào hợp lệ.' }
const dmy = v => v ? String(v).slice(0, 10).split('-').reverse().join('/') : '—'

async function post(headers, body) {
  const r = await fetch(FN, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const d = await r.json().catch(() => ({}))
  if (!r.ok || !d.success) { const e = new Error(ERR[d.error] || d.error || `HTTP ${r.status}`); e.data = d; throw e }
  return d
}

export function SecuritiesPanel({ headers, onChanged, session }) {
  const [st, setSt] = useState({ loading: true, error: '', list: [] })
  const [form, setForm] = useState({ ticker: '', exchange: 'HOSE', company_name: '', icb_code: '' })
  const [busy, setBusy] = useState('')
  const load = async () => {
    try {
      const r = await fetch(`${FN}?action=securities`, { headers })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || !d.success) throw new Error(d.error || `HTTP ${r.status}`)
      setSt({ loading: false, error: '', list: d.securities })
    } catch (e) { setSt(s => ({ ...s, loading: false, error: e.message })) }
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const setActive = async (s, active, quiet) => {
    setBusy(s.ticker)
    try {
      await post(headers, { action: 'security', ticker: s.ticker, exchange: s.exchange, active })
      await load(); onChanged?.()
      if (!quiet) toast(active ? `Đã bật lấy giá ${s.ticker}.` : `Đã tắt lấy giá ${s.ticker}. Giá cũ vẫn giữ.`, { undo: () => setActive(s, !active, true) })
    } catch (e) { toastError(`${s.ticker}: ${e.message}`); if (quiet) throw e }
    setBusy('')
  }
  const add = async e => {
    e.preventDefault()
    const t = form.ticker.trim().toUpperCase()
    if (!t) return
    setBusy('add')
    try {
      const r = await post(headers, { action: 'security', ticker: t, exchange: form.exchange, company_name: form.company_name, icb_code: form.icb_code || undefined, active: true })
      setForm({ ticker: '', exchange: form.exchange, company_name: '', icb_code: '' })
      await load()
      if (session) catalogChanged(session).catch(() => {})
      toast(`${r.created ? 'Đã thêm' : 'Đã bật lại'} ${t}. Đang tải giá 1 năm…`)
      setBusy(`sync:${t}`)
      const s = await post(headers, { action: 'sync', days: 370, tickers: [t] })
      toast(s.providers?.[t] ? `Đã tải ${s.records} dòng giá cho ${t}.` : `Chưa lấy được giá ${t}: ${s.missing?.length ? 'các nguồn không có mã này' : s.status}. Kiểm tra lại mã và sàn.`, s.providers?.[t] ? {} : { tone: 'bad' })
      await load(); onChanged?.()
    } catch (err) { toastError(`Chưa thêm được ${t}: ${err.message}`) }
    setBusy('')
  }
  const active = st.list.filter(s => s.is_active).length
  return <div className="sec-manage">
    <h3>Danh sách mã lấy giá</h3>
    <p className="muted">{st.loading ? 'Đang tải…' : `${active} mã đang lấy giá mỗi ngày${st.list.length > active ? `, ${st.list.length - active} mã đang tắt` : ''}.`} Thêm mã thì giá 1 năm được tải ngay. Tắt mã chỉ dừng lấy giá mới, giá cũ vẫn giữ.</p>
    {st.error && <div className="error">{st.error}</div>}
    {st.list.length > 0 && <div className="adm-table-wrap"><table className="adm-table">
      <thead><tr><th>Mã</th><th>Sàn</th><th>Tên</th><th>Ngành ICB</th><th>Phiên gần nhất</th><th>Lấy giá</th></tr></thead>
      <tbody>{st.list.map(s => <tr key={s.ticker} className={s.is_active ? '' : 'sub'}>
        <th scope="row"><a href={`#ma/${s.ticker}`}>{s.ticker}</a></th><td>{s.exchange}</td><td>{s.company_name || <span className="muted-inline">—</span>}</td>
        <td>{s.icb_code ? `${s.icb_code} · ${icbName(s.icb_code)}` : <span className="muted-inline">—</span>}</td>
        <td>{busy === `sync:${s.ticker}` ? 'đang tải…' : dmy(s.last_bar)}</td>
        <td><label className="switch"><input type="checkbox" checked={s.is_active} disabled={!!busy} onChange={e => setActive(s, e.target.checked)} /><span>{s.is_active ? 'Đang bật' : 'Đang tắt'}</span></label></td>
      </tr>)}</tbody>
    </table></div>}
    <form className="sec-add" onSubmit={add}>
      <input value={form.ticker} onChange={e => setForm({ ...form, ticker: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) })} placeholder="Mã, ví dụ VNM" aria-label="Mã mới" />
      <select value={form.exchange} onChange={e => setForm({ ...form, exchange: e.target.value })} aria-label="Sàn"><option>HOSE</option><option>HNX</option><option>UPCOM</option></select>
      <input value={form.company_name} onChange={e => setForm({ ...form, company_name: e.target.value })} placeholder="Tên công ty (không bắt buộc)" aria-label="Tên công ty" />
      <IcbSelect value={form.icb_code} onChange={v => setForm({ ...form, icb_code: v })} />
      <button className="button secondary" disabled={!!busy || form.ticker.length < 3}>{busy === 'add' || busy.startsWith('sync:') ? 'Đang thêm…' : 'Thêm và tải giá 1 năm'}</button>
    </form>
  </div>
}

// CSV: cột mã, ngày, đóng cửa (bắt buộc); mở, cao, thấp, khối lượng (tùy chọn). Nhận tiêu đề tiếng Việt hoặc tiếng Anh.
const COLS = {
  ticker: ['ticker', 'ma', 'symbol', 'code'], trade_date: ['trade_date', 'date', 'ngay', 'phien', 'ngay giao dich'],
  close: ['close', 'dong cua', 'gia dong cua', 'gia', 'price'], open: ['open', 'mo cua', 'gia mo cua'], high: ['high', 'cao nhat', 'cao'], low: ['low', 'thap nhat', 'thap'],
  volume: ['volume', 'khoi luong', 'kl', 'vol']
}
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[_\s]+/g, ' ').trim()
const isoDate = s => { const v = String(s || '').trim(); let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`; m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null }

export function parseCsv(text) {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim())
  if (lines.length < 2) return { rows: [], error: 'Cần một dòng tiêu đề và ít nhất một dòng giá.' }
  const delim = ['\t', ';', ','].find(d => lines[0].includes(d)) || ','
  const head = lines[0].split(delim).map(norm)
  const idx = Object.fromEntries(Object.entries(COLS).map(([k, names]) => [k, head.findIndex(h => names.includes(h))]))
  const missing = ['ticker', 'trade_date', 'close'].filter(k => idx[k] < 0)
  if (missing.length) return { rows: [], error: `Thiếu cột: ${missing.map(k => ({ ticker: 'mã', trade_date: 'ngày', close: 'đóng cửa' })[k]).join(', ')}. Tiêu đề đọc được: ${lines[0]}` }
  const rows = lines.slice(1).map((l, i) => {
    const c = l.split(delim).map(x => x.trim().replace(/^"(.*)"$/, '$1'))
    const get = k => idx[k] >= 0 ? c[idx[k]] : ''
    return { line: i + 2, ticker: String(get('ticker')).trim().toUpperCase(), trade_date: isoDate(get('trade_date')), close: parseNum(get('close')), open: parseNum(get('open')), high: parseNum(get('high')), low: parseNum(get('low')), volume: parseNum(get('volume')) }
  })
  return { rows, error: '' }
}

export function CsvImport({ headers, onDone }) {
  const [file, setFile] = useState(null)
  const [scale, setScale] = useState(null) // null = tự đoán
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState(null)
  const parsed = useMemo(() => file ? parseCsv(file.text) : null, [file])
  const guessK = parsed?.rows.length > 0 && parsed.rows.every(r => !r.close || r.close < 1000)
  const k = scale ?? (guessK ? 1000 : 1)
  const rows = (parsed?.rows || []).map(r => ({ ...r, close: r.close && r.close * k, open: r.open && r.open * k, high: r.high && r.high * k, low: r.low && r.low * k }))
  const local = rows.map(r => !r.ticker ? 'thiếu mã' : !r.trade_date ? 'ngày không đọc được' : !(r.close > 0) ? 'thiếu giá đóng cửa' : '')
  const okRows = rows.filter((_, i) => !local[i])
  const pick = async e => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    setRes(null); setScale(null)
    setFile({ name: f.name, text: await f.text() })
  }
  const run = async () => {
    setBusy(true)
    try {
      const d = await post(headers, { action: 'import_csv', rows: okRows.map(({ line, ...r }) => r) })
      setRes(d); setFile(null)
      toast(`Đã nhập ${d.inserted} phiên giá${d.skipped_existing ? `, bỏ qua ${d.skipped_existing} phiên đã có giá` : ''}${d.bad?.length ? `, ${d.bad.length} dòng lỗi` : ''}.`)
      onDone?.()
    } catch (e) { setRes({ error: e.message, bad: e.data?.bad }) }
    setBusy(false)
  }
  return <details className="adm-details csv-import">
    <summary>Nhập giá bằng file CSV (dự phòng khi các nguồn cùng lỗi)</summary>
    <p className="muted">Cột bắt buộc: <code>ma</code>, <code>ngay</code>, <code>dong_cua</code> (hoặc <code>ticker</code>, <code>date</code>, <code>close</code>); tùy chọn mở, cao, thấp, khối lượng. Ngày dạng 2026-12-01 hoặc 01/12/2026.
      Chỉ thêm phiên còn trống, không ghi đè giá đã lấy tự động. Giá nhập tay ghi nguồn “Nhập tay”, không hiện trên trang công khai, và được nguồn chính thay ở lần lấy giá sau.</p>
    <div className="file-row"><FilePick label={file ? 'Chọn file khác' : 'Chọn file CSV'} accept=".csv,text/csv,.txt" onChange={pick} />{file && <span className="muted">{file.name} · {rows.length} dòng</span>}</div>
    {parsed?.error && <div className="error">{parsed.error}</div>}
    {file && !parsed?.error && <>
      <label className="check"><input type="checkbox" checked={k === 1000} onChange={e => setScale(e.target.checked ? 1000 : 1)} /> Giá trong file tính theo nghìn đồng (nhân 1.000){guessK && scale === null ? ' · tự nhận ra vì mọi giá đều dưới 1.000' : ''}</label>
      <div className="adm-table-wrap"><table className="adm-table">
        <thead><tr><th>Dòng</th><th>Mã</th><th>Phiên</th><th className="num">Đóng cửa (đồng)</th><th className="num">Mở</th><th className="num">Cao</th><th className="num">Thấp</th><th>Kiểm tra</th></tr></thead>
        <tbody>{rows.slice(0, 12).map((r, i) => <tr key={r.line}><td>{r.line}</td><td>{r.ticker}</td><td>{dmy(r.trade_date)}</td>
          {['close', 'open', 'high', 'low'].map(c => <td key={c} className="num">{r[c] ? Math.round(r[c]).toLocaleString('vi-VN') : '—'}</td>)}
          <td>{local[i] ? <span className="pill bad">{local[i]}</span> : <span className="pill ok">Đọc được</span>}</td></tr>)}</tbody>
      </table></div>
      {rows.length > 12 && <p className="muted">… và {rows.length - 12} dòng nữa.</p>}
      <button className="button primary" disabled={busy || !okRows.length} onClick={run}>{busy ? 'Đang nhập…' : `Nhập ${okRows.length} dòng`}</button>
    </>}
    {res?.error && <div className="error">Chưa nhập: {res.error}</div>}
    {res && !res.error && <p className="muted">Vừa nhập {res.inserted} phiên{res.skipped_existing ? ` · bỏ qua ${res.skipped_existing} phiên đã có giá` : ''}.</p>}
    {res?.bad?.length > 0 && <div className="error"><b>Dòng bị từ chối:</b><ul>{res.bad.slice(0, 20).map(b => <li key={b.i}>Dòng {okRows[b.i]?.line ?? b.i + 2}: {b.error}</li>)}</ul></div>}
  </details>
}
