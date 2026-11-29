// TẠM THỜI: thử các nguồn giá không chính thức từ máy chủ Vercel. Sẽ xóa sau khi chọn nguồn.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'
const now = () => Math.floor(Date.now() / 1000)
const ddmmyyyy = d => `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`
const SOURCES = {
  vci: t => fetch('https://trading.vietcap.com.vn/api/chart/OHLCChart/gap-chart', { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': UA, Referer: 'https://trading.vietcap.com.vn/', Origin: 'https://trading.vietcap.com.vn' }, body: JSON.stringify({ timeFrame: 'ONE_DAY', symbols: [t], to: now(), countBack: 5 }) }),
  dnse: t => fetch(`https://services.entrade.com.vn/chart-api/v2/ohlcs/stock?from=${now() - 15 * 86400}&to=${now()}&symbol=${t}&resolution=1D`, { headers: { 'User-Agent': UA } }),
  kbs: t => fetch(`https://kbbuddywts.kbsec.com.vn/iis-server/investment/stocks/${t}/data_day?sdate=${ddmmyyyy(new Date(Date.now() - 15 * 86400e3))}&edate=${ddmmyyyy(new Date())}`, { headers: { 'User-Agent': UA } }),
  tcbs: t => fetch(`https://apipubaws.tcbs.com.vn/stock-insight/v2/stock/bars-long-term?ticker=${t}&type=stock&resolution=D&to=${now()}&countBack=5`, { headers: { 'User-Agent': UA } }),
  ssi_iboard: t => fetch(`https://iboard-query.ssi.com.vn/v2/stock/${t}`, { headers: { 'User-Agent': UA, Origin: 'https://iboard.ssi.com.vn', Referer: 'https://iboard.ssi.com.vn/' } }),
  vndirect: t => fetch(`https://api-finfo.vndirect.com.vn/v4/stock_prices?sort=date&q=code:${t}&size=5&page=1`, { headers: { 'User-Agent': UA } })
}
export default async function handler(req, res) {
  const t = String(new URL(req.url, 'http://x').searchParams.get('t') || 'FPT').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const out = {}
  await Promise.all(Object.entries(SOURCES).map(async ([k, f]) => {
    const t0 = Date.now()
    try {
      const r = await Promise.race([f(t), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout 10s')), 10000))])
      const text = await r.text()
      out[k] = { status: r.status, ms: Date.now() - t0, sample: text.slice(0, 700) }
    } catch (e) { out[k] = { error: String(e.message || e), ms: Date.now() - t0 } }
  }))
  res.setHeader('Cache-Control', 'no-store')
  res.status(200).json({ region: process.env.VERCEL_REGION || null, ticker: t, at: new Date().toISOString(), out })
}
