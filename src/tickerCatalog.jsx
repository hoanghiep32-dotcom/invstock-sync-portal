// Danh mục mã (invstock.securities). Mã phải có trong danh mục thì mới dựng được manifest, nhập được chuyên đề
// (profile_id) và lấy được giá. Khi tải lên một bài của mã chưa có, MissingTicker cảnh báo ngay và cho thêm mã tại chỗ
// (sàn, tên, ngành ICB cấp 2). Thêm mã qua Edge Function market-prices (action "security"), rồi tải giá 1 năm.
import React, { useEffect, useState } from 'react'
import { SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js'
import { ICB, icbOf, icbIndustries, icbChildren } from './icb.js'
import { toast, toastError } from './adminToast.jsx'

const FN = `${SUPABASE_URL}/functions/v1/market-prices`
const EVENT = 'invstock:ticker-catalog'
const ERR = { bad_ticker: 'Mã phải gồm 3 đến 10 chữ cái hoặc số.', bad_exchange: 'Sàn phải là HOSE, HNX hoặc UPCOM.', bad_icb: 'Ngành ICB không hợp lệ.' }
const headersOf = session => ({ apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}` })

// Một lần tải cho cả trang; thêm mã xong thì tải lại và báo cho mọi ô cảnh báo đang mở.
let cache = null
export function loadCatalog(session, fresh = false) {
  if (!cache || fresh) {
    cache = fetch(`${FN}?action=securities`, { headers: headersOf(session) })
      .then(async r => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok || !d.success) throw new Error(d.error || `HTTP ${r.status}`)
        return new Map(d.securities.map(s => [s.ticker, s]))
      })
      .catch(e => { cache = null; throw e })
  }
  return cache
}
export function catalogChanged(session) {
  return loadCatalog(session, true).finally(() => window.dispatchEvent(new Event(EVENT)))
}

// Trạng thái của một mã trong danh mục: 'ok' | 'missing' | 'exchange' | 'loading' | 'error'.
export function useTickerStatus(session, ticker, exchange) {
  const [st, setSt] = useState({ state: 'loading', row: null })
  useEffect(() => {
    if (!ticker || !session) return
    let live = true
    const run = () => loadCatalog(session).then(m => {
      if (!live) return
      const row = m.get(ticker) || null
      setSt({ state: !row ? 'missing' : exchange && row.exchange !== exchange ? 'exchange' : 'ok', row })
    }, e => live && setSt({ state: 'error', row: null, error: e.message }))
    run()
    window.addEventListener(EVENT, run)
    return () => { live = false; window.removeEventListener(EVENT, run) }
  }, [session, ticker, exchange])
  return st
}

async function post(session, body) {
  const r = await fetch(FN, { method: 'POST', headers: { ...headersOf(session), 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const d = await r.json().catch(() => ({}))
  if (!r.ok || !d.success) throw new Error(ERR[d.error] || d.error || `HTTP ${r.status}`)
  return d
}

// Ô chọn ngành ICB cấp 2, nhóm theo ngành cấp 1.
export function IcbSelect({ value, onChange, ...rest }) {
  return <select value={value} onChange={e => onChange(e.target.value)} aria-label="Ngành ICB" {...rest}>
    <option value="">Chọn ngành ICB…</option>
    {icbIndustries().map(top => <optgroup key={top} label={ICB[top].vi}>
      {icbChildren(top).map(c => <option key={c} value={c}>{c} · {ICB[c].vi}</option>)}
    </optgroup>)}
  </select>
}

// Đoán ngành cấp 2 từ ngành ghi tự do trong bài; chỉ đoán khi ra đúng một nhánh.
function guessIcb(sector) {
  const code = icbOf({ sector }).code
  if (!code) return ''
  if (code.length === 4) return code
  const kids = icbChildren(code)
  return kids.length === 1 ? kids[0] : ''
}

// Cảnh báo + form thêm mã. Không hiện gì khi mã đã có trong danh mục đúng sàn.
// company/sector lấy từ bài (nếu có) để điền sẵn tên và đoán ngành.
// compact: chỉ một dòng cảnh báo + nút mở form (dùng trong ô nhỏ như ô manifest).
export function MissingTicker({ session, ticker, exchange, company = '', sector = '', what = 'bài này', compact = false }) {
  const st = useTickerStatus(session, ticker, exchange)
  const guess = guessIcb(sector)
  const [form, setForm] = useState({ exchange: exchange || 'HOSE', company_name: company || '', icb_code: guess })
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(!compact)
  useEffect(() => { setForm({ exchange: exchange || 'HOSE', company_name: company || '', icb_code: guess }) }, [ticker, exchange, company, guess])
  if (!ticker || st.state === 'ok' || st.state === 'loading') return null
  if (st.state === 'error') return <div className="ticker-missing warn"><b>Chưa kiểm tra được danh mục mã:</b> {st.error}</div>

  const save = async e => {
    e.preventDefault()
    setBusy(true)
    try {
      const r = await post(session, { action: 'security', ticker, exchange: form.exchange, company_name: form.company_name, icb_code: form.icb_code || undefined, active: true })
      await catalogChanged(session)
      toast(st.state === 'exchange' ? `Đã đổi sàn của ${ticker} sang ${form.exchange}.` : `Đã thêm ${ticker} vào danh mục mã. Đang tải giá 1 năm…`)
      if (r.created) post(session, { action: 'sync', days: 370, tickers: [ticker] })
        .then(s => toast(s.providers?.[ticker] ? `Đã tải ${s.records} dòng giá cho ${ticker}.` : `Chưa lấy được giá ${ticker}. Kiểm tra lại mã và sàn ở tab Giá.`, s.providers?.[ticker] ? {} : { tone: 'bad' }))
        .catch(err => toastError(`Chưa tải được giá ${ticker}: ${err.message}`))
    } catch (err) { toastError(`Chưa lưu được ${ticker}: ${err.message}`) }
    setBusy(false)
  }

  if (st.state === 'exchange') return <form className="ticker-missing" onSubmit={save}>
    <div><b>Sàn không khớp danh mục mã.</b> Danh mục ghi {ticker} ở sàn {st.row.exchange}, {what} ghi sàn {exchange}. Phải khớp thì mới dựng được manifest.</div>
    <div className="sec-add">
      <button className="button secondary" disabled={busy}>{busy ? 'Đang lưu…' : `Đổi sàn ${ticker} trong danh mục sang ${exchange}`}</button>
    </div>
  </form>

  if (!open) return <div className="ticker-missing compact">
    <b>{ticker} chưa có trong danh mục mã</b> nên chưa dựng được manifest.
    <button type="button" className="button secondary" onClick={() => setOpen(true)}>Thêm {ticker} vào danh mục…</button>
  </div>

  return <form className="ticker-missing" onSubmit={save}>
    <div><b>Mã {ticker} chưa có trong danh mục mã.</b> Vẫn tải {what} lên được, nhưng chưa thêm mã thì không dựng được manifest, không nhập được chuyên đề và không có giá. Thêm ngay tại đây:</div>
    <div className="sec-add">
      <input value={ticker} readOnly aria-label="Mã" />
      <select value={form.exchange} onChange={e => setForm({ ...form, exchange: e.target.value })} aria-label="Sàn"><option>HOSE</option><option>HNX</option><option>UPCOM</option></select>
      <input value={form.company_name} onChange={e => setForm({ ...form, company_name: e.target.value })} placeholder="Tên công ty" aria-label="Tên công ty" />
      <IcbSelect value={form.icb_code} onChange={v => setForm({ ...form, icb_code: v })} />
      <button className="button primary" disabled={busy || !form.icb_code}>{busy ? 'Đang thêm…' : `Thêm ${ticker} vào danh mục`}</button>
    </div>
    {guess && form.icb_code === guess && <div className="muted">Ngành ICB đoán từ ngành ghi trong bài, kiểm tra lại trước khi thêm.</div>}
  </form>
}
