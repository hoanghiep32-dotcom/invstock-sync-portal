// market-prices v1: giá đóng cửa hằng ngày từ các API công khai KHÔNG CHÍNH THỨC (không có hợp đồng dữ liệu).
// Nguồn chính VNDirect (giá chưa điều chỉnh + giá điều chỉnh), đối chiếu và dự phòng bằng Vietcap, dự phòng cuối DNSE.
// Giá lưu bằng đồng (VND) vào invstock.daily_price_bars; mỗi lần chạy ghi market_data_ingestion_runs và quality_checks.
//
// GET  ?action=latest                      (công khai) → giá gần nhất của mọi mã đang theo dõi
// GET  ?action=history&ticker=FPT&days=120 (công khai) → chuỗi giá đóng cửa
// GET  ?action=status                      (admin)     → các lần chạy gần đây và lỗi kiểm tra
// POST { action: "sync", days?, tickers? }  (admin hoặc header x-cron-key = secret MARKET_PRICES_CRON_KEY)
import { cors, json, serviceClient, requireAdmin, HttpError } from "../_shared/common.ts";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";
const TIMEOUT = 12000;
// Giá chỉ được coi là đã kiểm tra khi Vietcap trả đúng cùng giá (chênh lệch 0 sau khi làm tròn đến đồng).
const vnDate = (sec: number) => new Date((sec + 7 * 3600) * 1000).toISOString().slice(0, 10);
const today = () => vnDate(Math.floor(Date.now() / 1000));
const pos = (x: unknown) => { const n = Number(x); return Number.isFinite(n) && n > 0 ? n : null; };
const vnd = (x: unknown, k: number) => { const n = pos(x); return n === null ? null : Math.round(n * k); };

type Bar = { date: string; open: number | null; high: number | null; low: number | null; close: number; adj: number | null; volume: number; value: number | null; raw: unknown };

async function get(url: string, init: RequestInit = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const r = await fetch(url, { ...init, signal: ctl.signal, headers: { "User-Agent": UA, Accept: "application/json", ...(init.headers ?? {}) } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(timer); }
}

// VNDirect finfo: giá theo nghìn đồng; close/open/high/low chưa điều chỉnh, adClose đã điều chỉnh quyền.
async function vndirect(t: string, days: number): Promise<Bar[]> {
  const d = await get(`https://api-finfo.vndirect.com.vn/v4/stock_prices?sort=date&q=code:${t}&size=${days}&page=1`);
  return (d?.data ?? []).filter((r: any) => r.code === t && /^\d{4}-\d{2}-\d{2}$/.test(r.date)).map((r: any) => ({
    date: r.date, open: vnd(r.open, 1000), high: vnd(r.high, 1000), low: vnd(r.low, 1000), close: vnd(r.close, 1000)!,
    adj: vnd(r.adClose, 1000), volume: Math.max(0, Math.round(Number(r.nmVolume) || 0)), value: pos(r.nmValue), raw: r,
  })).filter((b: Bar) => b.close);
}

// Vietcap: một lần gọi cho nhiều mã; giá theo đồng, ĐÃ điều chỉnh quyền (khác giá gốc trước ngày không hưởng quyền).
async function vietcap(tickers: string[], days: number): Promise<Record<string, Bar[]>> {
  const d = await get("https://trading.vietcap.com.vn/api/chart/OHLCChart/gap-chart", {
    method: "POST",
    headers: { "Content-Type": "application/json", Referer: "https://trading.vietcap.com.vn/", Origin: "https://trading.vietcap.com.vn" },
    body: JSON.stringify({ timeFrame: "ONE_DAY", symbols: tickers, to: Math.floor(Date.now() / 1000), countBack: days }),
  });
  const out: Record<string, Bar[]> = {};
  (Array.isArray(d) ? d : [d]).forEach((s: any, i: number) => {
    const sym = String(s?.symbol ?? tickers[i] ?? "").toUpperCase();
    if (!sym || !Array.isArray(s?.c)) return;
    out[sym] = s.c.map((c: unknown, j: number) => ({
      date: vnDate(Number(s.t[j])), open: vnd(s.o?.[j], 1), high: vnd(s.h?.[j], 1), low: vnd(s.l?.[j], 1), close: vnd(c, 1)!,
      adj: vnd(c, 1), volume: Math.max(0, Math.round(Number(s.v?.[j]) || 0)), value: null, raw: { source: "vietcap", t: s.t[j], o: s.o?.[j], h: s.h?.[j], l: s.l?.[j], c, v: s.v?.[j] },
    })).filter((b: Bar) => b.close);
  });
  if (!Object.keys(out).length) throw new Error(`no_data ${JSON.stringify(d).slice(0, 160)}`);
  return out;
}

// DNSE (Entrade): giá theo nghìn đồng, đã điều chỉnh.
async function dnse(t: string, days: number): Promise<Bar[]> {
  const to = Math.floor(Date.now() / 1000), from = to - Math.ceil(days * 1.6 + 7) * 86400;
  const d = await get(`https://services.entrade.com.vn/chart-api/v2/ohlcs/stock?from=${from}&to=${to}&symbol=${t}&resolution=1D`);
  return (d?.t ?? []).map((ts: number, j: number) => ({
    date: vnDate(Number(ts)), open: vnd(d.o?.[j], 1000), high: vnd(d.h?.[j], 1000), low: vnd(d.l?.[j], 1000), close: vnd(d.c?.[j], 1000)!,
    adj: vnd(d.c?.[j], 1000), volume: Math.max(0, Math.round(Number(d.v?.[j]) || 0)), value: null, raw: { source: "dnse", t: ts, o: d.o?.[j], h: d.h?.[j], l: d.l?.[j], c: d.c?.[j], v: d.v?.[j] },
  })).filter((b: Bar) => b.close).slice(-days);
}

// Bỏ high/low/open nếu mâu thuẫn với ràng buộc của bảng (high ≥ close ≥ low).
function sane(b: Bar): Bar {
  const ok = (b.high === null || b.high >= b.close) && (b.low === null || b.low <= b.close) && (b.high === null || b.low === null || b.high >= b.low);
  return ok ? b : { ...b, open: null, high: null, low: null };
}

async function sync(db: any, opts: { days: number; tickers?: string[]; trigger: string }) {
  let q = db.from("securities").select("ticker,exchange").eq("is_active", true);
  if (opts.tickers?.length) q = q.in("ticker", opts.tickers);
  const { data: secs, error: se } = await q;
  if (se) throw se;
  const tickers = (secs ?? []).map((s: any) => String(s.ticker));
  if (!tickers.length) throw new HttpError(400, "no_active_securities");

  const started = new Date().toISOString();
  const { data: run, error: re } = await db.from("market_data_ingestion_runs").insert({
    provider_key: "vndirect_public", dataset: "daily_prices", market: "VN", status: "running", started_at: started,
    requested_to: today(), metadata: { trigger: opts.trigger, days: opts.days, tickers, unofficial_sources: true },
  }).select("id").single();
  if (re) throw re;

  const errors: string[] = [];
  let ref: Record<string, Bar[]> = {};
  try { ref = await vietcap(tickers, opts.days); } catch (e) { errors.push(`vietcap: ${(e as Error).message}`); }

  const checks: any[] = [];
  const rows: any[] = [];
  const used: Record<string, string> = {};
  let received = 0, rejected = 0;
  for (const t of tickers) {
    let bars: Bar[] = [], provider = "";
    try {
      bars = await vndirect(t, opts.days); provider = "vndirect_public";
      // Có sự kiện quyền trong cửa sổ: lấy lại cả năm để giá điều chỉnh của các phiên cũ (dùng cho biểu đồ) được cập nhật theo.
      if (opts.days < 260 && bars.some((b) => b.adj && Math.abs(b.adj / b.close - 1) > 0.005)) bars = await vndirect(t, 260);
    } catch (e) { errors.push(`vndirect ${t}: ${(e as Error).message}`); }
    if (!bars.length && ref[t]?.length) { bars = ref[t]; provider = "vietcap_public"; }
    if (!bars.length) { try { bars = await dnse(t, opts.days); provider = "dnse_public"; } catch (e) { errors.push(`dnse ${t}: ${(e as Error).message}`); } }
    if (!bars.length) {
      checks.push({ ingestion_run_id: run.id, ticker: t, check_type: "source_available", severity: "error", passed: false, details: { errors: errors.filter((x) => x.includes(t)) } });
      continue;
    }
    used[t] = provider;
    received += bars.length;
    // Đối chiếu với nguồn thứ hai. Vietcap trả giá đã điều chỉnh nên so với giá điều chỉnh (adClose) của VNDirect.
    const refBy = new Map((provider === "vietcap_public" ? [] : ref[t] ?? []).map((b) => [b.date, b.close]));
    const latest = bars.reduce((a, b) => (a.date > b.date ? a : b));
    for (const b of bars) {
      const other = refBy.get(b.date);
      const mine = b.adj ?? b.close;
      const diff = other ? Math.abs(mine - other) / other : null;
      const verified = other !== undefined && other === mine;
      if (b.date === latest.date) {
        checks.push({ ingestion_run_id: run.id, ticker: t, trade_date: b.date, check_type: "cross_source_close", severity: diff === null ? "warning" : verified ? "info" : "warning",
          passed: verified, details: { provider, close: b.close, adjusted_close: b.adj, reference: other ?? null, reference_provider: other ? "vietcap_public" : null, diff_pct: diff === null ? null : Math.round(diff * 10000) / 100 } });
      }
      const s = sane(b);
      rows.push({ ticker: t, trade_date: s.date, open: s.open, high: s.high, low: s.low, close: s.close, adjusted_close: s.adj, volume: s.volume, value_traded: s.value,
        provider_key: provider, ingestion_run_id: run.id, is_verified: verified, raw_data: s.raw ?? {}, updated_at: new Date().toISOString() });
    }
    // Hệ số điều chỉnh khác 1 trong cửa sổ: vừa có sự kiện quyền (cổ tức, thưởng, phát hành).
    const adjEvent = bars.filter((b) => b.adj && Math.abs(b.adj / b.close - 1) > 0.005);
    if (provider === "vndirect_public" && adjEvent.length) {
      checks.push({ ingestion_run_id: run.id, ticker: t, trade_date: adjEvent.reduce((a, b) => (a.date > b.date ? a : b)).date, check_type: "corporate_action_adjustment", severity: "info", passed: true,
        details: { note: "Giá điều chỉnh khác giá gốc: có sự kiện quyền sau các ngày này.", dates: adjEvent.map((b) => b.date).slice(-5) } });
    }
  }

  let inserted = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const { error, count } = await db.from("daily_price_bars").upsert(rows.slice(i, i + 500), { onConflict: "ticker,trade_date", count: "exact" });
    if (error) { rejected += rows.slice(i, i + 500).length; errors.push(`upsert: ${error.message}`); } else inserted += count ?? 0;
  }
  if (checks.length) { const { error } = await db.from("market_data_quality_checks").insert(checks); if (error) errors.push(`checks: ${error.message}`); }

  const missing = tickers.filter((t) => !used[t]);
  const status = !Object.keys(used).length ? "failed" : missing.length || rejected ? "partial" : "succeeded";
  const dates = rows.map((r) => r.trade_date).sort();
  await db.from("market_data_ingestion_runs").update({
    status, finished_at: new Date().toISOString(), records_received: received, records_inserted: inserted, records_rejected: rejected,
    requested_from: dates[0] ?? null, error_summary: errors.length ? errors.join(" | ").slice(0, 2000) : null,
    metadata: { trigger: opts.trigger, days: opts.days, tickers, providers: used, missing, unofficial_sources: true },
  }).eq("id", run.id);
  return { run_id: run.id, status, tickers: tickers.length, providers: used, missing, records: inserted, errors };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: { ...cors, "Access-Control-Allow-Headers": `${cors["Access-Control-Allow-Headers"]}, x-cron-key` } });
  try {
    const svc = serviceClient();
    const db = svc.schema("invstock");
    const q = new URL(req.url).searchParams;

    if (req.method === "GET" && (q.get("action") ?? "latest") === "latest") {
      const since = vnDate(Math.floor(Date.now() / 1000) - 120 * 86400);
      const [{ data: bars, error }, { data: run }] = await Promise.all([
        // Trang công khai chỉ dùng một nguồn: VNDirect. Giá được hiện khi đã khớp đúng với Vietcap.
        db.from("daily_price_bars").select("ticker,trade_date,close,adjusted_close,provider_key,is_verified").eq("provider_key", "vndirect_public").gte("trade_date", since).order("trade_date", { ascending: false }).limit(5000),
        db.from("market_data_ingestion_runs").select("finished_at,status").eq("dataset", "daily_prices").in("status", ["succeeded", "partial"]).order("finished_at", { ascending: false }).limit(1).maybeSingle(),
      ]);
      if (error) throw error;
      const prices: Record<string, unknown> = {};
      const by: Record<string, any[]> = {};
      for (const b of bars ?? []) (by[b.ticker] ??= []).push(b);
      for (const [t, list] of Object.entries(by)) {
        const i = list.findIndex((b) => b.is_verified);
        if (i < 0) continue;
        const a = list[i], p = list[i + 1];
        // Ngày gần nhất mà giá điều chỉnh khác giá gốc: sự kiện quyền xảy ra sau ngày đó.
        const adj = list.find((b) => b.adjusted_close && Math.abs(Number(b.adjusted_close) / Number(b.close) - 1) > 0.005);
        // Thay đổi so với phiên trước tính trên giá điều chỉnh (đúng cả khi vừa qua ngày giao dịch không hưởng quyền).
        const ca = Number(a.adjusted_close ?? a.close), cp = p ? Number(p.adjusted_close ?? p.close) : null;
        prices[t] = { close: Number(a.close), trade_date: a.trade_date, prev_close: p ? Number(p.close) : null,
          change: cp ? Math.round((ca / cp - 1) * 10000) / 10000 : null,
          provider: a.provider_key, verified: a.is_verified, adjustment_before: adj?.trade_date ?? null };
      }
      return json({ success: true, updated_at: run?.finished_at ?? null, unofficial: true,
        note: "Giá đóng cửa từ API công khai không chính thức của VNDirect, chỉ hiện khi khớp đúng với Vietcap. Có thể chậm hoặc sai; không dùng để giao dịch.", prices },
        200, { "Cache-Control": "public, max-age=120, s-maxage=600" });
    }

    if (req.method === "GET" && q.get("action") === "history") {
      const t = String(q.get("ticker") ?? "").toUpperCase();
      if (!/^[A-Z0-9]{2,10}$/.test(t)) throw new HttpError(400, "bad_ticker");
      const days = Math.min(800, Math.max(5, Number(q.get("days")) || 120));
      const { data, error } = await db.from("daily_price_bars").select("trade_date,open,high,low,close,adjusted_close,volume,is_verified")
        .eq("ticker", t).eq("provider_key", "vndirect_public").gte("trade_date", vnDate(Math.floor(Date.now() / 1000) - days * 86400)).order("trade_date");
      if (error) throw error;
      return json({ success: true, ticker: t, unofficial: true, bars: data ?? [] }, 200, { "Cache-Control": "public, max-age=300, s-maxage=1800" });
    }

    if (req.method === "GET" && q.get("action") === "status") {
      await requireAdmin(req, svc);
      const { data: runs, error } = await db.from("market_data_ingestion_runs").select("id,provider_key,status,started_at,finished_at,records_received,records_inserted,records_rejected,error_summary,metadata")
        .eq("dataset", "daily_prices").order("created_at", { ascending: false }).limit(10);
      if (error) throw error;
      const last = runs?.[0]?.id;
      const { data: checks } = last ? await db.from("market_data_quality_checks").select("ticker,trade_date,check_type,severity,passed,details").eq("ingestion_run_id", last).order("ticker")
        : { data: [] };
      const { data: providers } = await db.from("market_data_providers").select("provider_key,display_name,licensing_status,is_active,notes").in("provider_key", ["vndirect_public", "vietcap_public", "dnse_public"]);
      return json({ success: true, runs: runs ?? [], checks: checks ?? [], providers: providers ?? [], cron_key_set: Boolean(Deno.env.get("MARKET_PRICES_CRON_KEY")) }, 200, { "Cache-Control": "no-store" });
    }

    if (req.method === "POST") {
      const body = await req.json().catch(() => ({}));
      if (body.action !== "sync") throw new HttpError(400, "unknown_action");
      const key = Deno.env.get("MARKET_PRICES_CRON_KEY");
      const cron = Boolean(key) && req.headers.get("x-cron-key") === key;
      if (!cron) await requireAdmin(req, svc);
      const days = Math.min(500, Math.max(1, Math.round(Number(body.days) || 10)));
      const tickers = Array.isArray(body.tickers) ? body.tickers.map((x: unknown) => String(x).toUpperCase()).filter((x: string) => /^[A-Z0-9]{2,10}$/.test(x)).slice(0, 100) : undefined;
      const result = await sync(db, { days, tickers, trigger: cron ? "cron" : "admin" });
      return json({ success: true, ...result }, 200, { "Cache-Control": "no-store" });
    }
    throw new HttpError(405, "method_not_allowed");
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error("market-prices-error", e);
    return json({ error: "market_prices_failed" }, 500);
  }
});
