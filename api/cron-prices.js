// KHÔNG còn dùng làm lịch chính (12/2026): lịch chạy trong Supabase (pg_cron job invstock_market_prices_eod, migration 20261202_prices_03).
// Giữ lại để gọi tay khi cần, nếu đặt CRON_SECRET và MARKET_PRICES_CRON_KEY trên Vercel.
// Vercel tự gửi "Authorization: Bearer $CRON_SECRET". Hàm chuyển tiếp bằng header x-cron-key = MARKET_PRICES_CRON_KEY.
// Cả hai là biến môi trường trên Vercel (không nằm trong repo). MARKET_PRICES_CRON_KEY cũng phải đặt làm secret của Supabase.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: 'unauthorized' })
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL
  const key = process.env.MARKET_PRICES_CRON_KEY
  if (!url || !key) return res.status(500).json({ error: 'missing_env', need: ['VITE_SUPABASE_URL', 'MARKET_PRICES_CRON_KEY'].filter(k => !process.env[k]) })
  const apikey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''
  try {
    const r = await fetch(`${url}/functions/v1/market-prices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-cron-key': key, ...(apikey ? { apikey } : {}) },
      body: JSON.stringify({ action: 'sync', days: 10 })
    })
    const data = await r.json().catch(() => ({}))
    return res.status(r.ok ? 200 : 502).json({ status: r.status, ...data })
  } catch (e) {
    return res.status(502).json({ error: String(e.message || e) })
  }
}
