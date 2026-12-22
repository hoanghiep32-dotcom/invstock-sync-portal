// market-prices v5: giá đóng cửa hằng ngày từ các API công khai KHÔNG CHÍNH THỨC (không có hợp đồng dữ liệu).
// Nguồn chính VNDirect (giá chưa điều chỉnh + giá điều chỉnh), đối chiếu và dự phòng bằng Vietcap, dự phòng cuối DNSE.
// Giá lưu bằng đồng (VND) vào invstock.daily_price_bars; mỗi lần chạy ghi market_data_ingestion_runs và quality_checks.
//
// GET  ?action=latest                      (công khai) → giá gần nhất của mọi mã đang theo dõi
// GET  ?action=history&ticker=FPT&days=120 (công khai) → chuỗi giá đóng cửa
// GET  ?action=status                      (admin)     → các lần chạy gần đây và lỗi kiểm tra
// GET  ?action=spark&days=92              (công khai) → chuỗi giá đóng cửa điều chỉnh của mọi mã, cho biểu đồ mini ở trang chủ
// GET  ?action=indices&days=92            (công khai) → VN-Index, VN30: điểm mới nhất đã khớp hai nguồn + chuỗi điểm đóng cửa
// GET  ?action=flows&ticker=FPT           (admin)     → khối ngoại, tự doanh theo ngày (chưa công khai)
// GET  ?action=securities                  (admin)     → danh sách mã lấy giá (cả mã đang tắt) + phiên gần nhất đã lưu
// POST { action: "security", ticker, exchange, company_name?, active }  (admin) → thêm mã hoặc bật/tắt lấy giá
// POST { action: "import_csv", rows: [{ ticker, trade_date, close, open?, high?, low?, volume? }] }  (admin)
//      → giá nhập tay (nguồn manual_csv), chỉ thêm phiên còn trống, không hiện trên trang công khai
// Mỗi lần sync còn lấy: chỉ số VNINDEX, VN30 (VNDirect, đối chiếu Vietcap) và tự doanh theo mã (VNDirect, đối chiếu CafeF).
// POST { action: "sync", days?, tickers? }  (admin hoặc header x-cron-key: secret MARKET_PRICES_CRON_KEY
//                                            hoặc khóa có băm trong invstock.service_key_hashes, tên "market_prices_cron")
// SSI FastConnect Data: chỉ chạy khi provider ssi_fastconnect được bật VÀ có secret SSI_FC_CONSUMER_ID, SSI_FC_CONSUMER_SECRET.
import { cors, json, serviceClient, requireAdmin, HttpError } from "../_shared/common.ts";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";
const TIMEOUT = 12000;
// Giá chỉ được coi là đã kiểm tra khi Vietcap trả đúng cùng giá (chênh lệch 0 sau khi làm tròn đến đồng).
const vnDate = (sec: number) => new Date((sec + 7 * 3600) * 1000).toISOString().slice(0, 10);
// Mốc thời gian có thể là giây hoặc mili giây, số hoặc chuỗi.
const tsSec = (x: unknown) => { const n = Number(x); return n > 1e12 ? Math.floor(n / 1000) : n; };
const today = () => vnDate(Math.floor(Date.now() / 1000));
// Phiên hôm nay chỉ được lưu sau 15:30 giờ Việt Nam (đã đóng cửa), tránh lưu giá đang khớp trong phiên.
const closedToday = () => { const d = new Date(Date.now() + 7 * 3600 * 1000); return d.getUTCHours() * 60 + d.getUTCMinutes() >= 15 * 60 + 30; };
const settled = (bars: Bar[]) => { const t = today(), ok = closedToday(); return bars.filter((b) => b.date < t || (b.date === t && ok)); };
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

// Vietcap: giá theo đồng, ĐÃ điều chỉnh quyền (khác giá gốc trước ngày không hưởng quyền).
// Gọi từng mã một: từ 12/2026 gửi nhiều mã trong một lần thì Vietcap trả mảng rỗng (đây là lý do đối chiếu chưa từng khớp).
async function vietcapOne(t: string, days: number): Promise<Bar[]> {
  const d = await get("https://trading.vietcap.com.vn/api/chart/OHLCChart/gap-chart", {
    method: "POST",
    headers: { "Content-Type": "application/json", Referer: "https://trading.vietcap.com.vn/", Origin: "https://trading.vietcap.com.vn" },
    body: JSON.stringify({ timeFrame: "ONE_DAY", symbols: [t], to: Math.floor(Date.now() / 1000), countBack: days }),
  });
  const s = (Array.isArray(d) ? d : [d]).find((x: any) => String(x?.symbol ?? t).toUpperCase() === t);
  if (!s || !Array.isArray(s.c) || !Array.isArray(s.t)) return [];
  return s.c.map((c: unknown, j: number) => ({
    date: vnDate(tsSec(s.t[j])), open: vnd(s.o?.[j], 1), high: vnd(s.h?.[j], 1), low: vnd(s.l?.[j], 1), close: vnd(c, 1)!,
    adj: vnd(c, 1), volume: Math.max(0, Math.round(Number(s.v?.[j]) || 0)), value: null, raw: { source: "vietcap", t: s.t[j], o: s.o?.[j], h: s.h?.[j], l: s.l?.[j], c, v: s.v?.[j] },
  })).filter((b: Bar) => b.close);
}

async function vietcap(tickers: string[], days: number, errors: string[]): Promise<Record<string, Bar[]>> {
  const out: Record<string, Bar[]> = {};
  for (let i = 0; i < tickers.length; i += 4) {
    await Promise.all(tickers.slice(i, i + 4).map(async (t) => {
      try { const b = await vietcapOne(t, days); if (b.length) out[t] = b; else errors.push(`vietcap ${t}: no_data`); }
      catch (e) { errors.push(`vietcap ${t}: ${(e as Error).message}`); }
    }));
  }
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

// ---------- Chỉ số thị trường: VNDirect (nguồn chính) đối chiếu Vietcap; khớp khi điểm đóng cửa trùng đến 2 chữ số thập phân ----------
const INDICES = ["VNINDEX", "VN30"];
const r2 = (x: unknown) => { const n = Number(x); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null; };

async function indexSync(db: any, days: number, runId: string, errors: string[], checks: any[]) {
  const since = vnDate(Math.floor(Date.now() / 1000) - Math.ceil(days * 1.6 + 7) * 86400);
  const vd: Record<string, Bar[]> = {}, vc: Record<string, Map<string, number>> = {};
  try {
    const d = await get(`https://api-finfo.vndirect.com.vn/v4/vnmarket_prices?sort=date&size=${days * INDICES.length + 10}&page=1&q=code:${INDICES.join(",")}~date:gte:${since}`);
    for (const r of d?.data ?? []) {
      const code = String(r.code ?? ""), close = r2(r.close);
      if (!INDICES.includes(code) || !close || !/^\d{4}-\d{2}-\d{2}$/.test(String(r.date))) continue;
      (vd[code] ??= []).push({ date: r.date, open: r2(r.open), high: r2(r.high), low: r2(r.low), close, adj: null,
        volume: Math.max(0, Math.round(Number(r.accumulatedVol) || 0)), value: pos(r.accumulatedVal), raw: r });
    }
  } catch (e) { errors.push(`vndirect index: ${(e as Error).message}`); }
  await Promise.all(INDICES.map(async (code) => {
    try {
      const d = await get("https://trading.vietcap.com.vn/api/chart/OHLCChart/gap-chart", {
        method: "POST",
        headers: { "Content-Type": "application/json", Referer: "https://trading.vietcap.com.vn/", Origin: "https://trading.vietcap.com.vn" },
        body: JSON.stringify({ timeFrame: "ONE_DAY", symbols: [code], to: Math.floor(Date.now() / 1000), countBack: days }),
      });
      const s = (Array.isArray(d) ? d : [d]).find((x: any) => String(x?.symbol ?? "").toUpperCase() === code);
      if (s?.c && s?.t) vc[code] = new Map(s.c.map((c: unknown, j: number) => [vnDate(tsSec(s.t[j])), r2(c)]));
    } catch (e) { errors.push(`vietcap ${code}: ${(e as Error).message}`); }
  }));
  const rows: any[] = [];
  for (const code of INDICES) {
    const bars = settled(vd[code] ?? []);
    if (!bars.length) { errors.push(`index ${code}: no_data`); continue; }
    const ref = vc[code] ?? new Map();
    const latest = bars.reduce((a, b) => (a.date > b.date ? a : b));
    for (const b of bars) {
      const other = ref.get(b.date) ?? null, verified = other !== null && other === b.close;
      const ok = (b.high === null || b.high >= b.close) && (b.low === null || b.low <= b.close);
      rows.push({ index_code: code, trade_date: b.date, open: ok ? b.open : null, high: ok ? b.high : null, low: ok ? b.low : null, close: b.close,
        volume: b.volume, value_traded: b.value, provider_key: "vndirect_public", reference_close: other, reference_provider: other !== null ? "vietcap_public" : null,
        is_verified: verified, raw_data: b.raw ?? {}, ingestion_run_id: runId, updated_at: new Date().toISOString() });
      if (b.date === latest.date) checks.push({ ingestion_run_id: runId, ticker: code, trade_date: b.date, check_type: "index_cross_source_close",
        severity: other === null ? "warning" : verified ? "info" : "warning", passed: verified,
        details: { provider: "vndirect_public", close: b.close, reference: other, reference_provider: other !== null ? "vietcap_public" : null } });
    }
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from("market_index_bars").upsert(rows.slice(i, i + 500), { onConflict: "index_code,trade_date" });
    if (error) { errors.push(`index upsert: ${error.message}`); return { rows: 0 }; }
  }
  return { rows: rows.length, verified_latest: checks.filter((c) => c.check_type === "index_cross_source_close" && c.passed).length };
}

// ---------- Tự doanh theo mã: VNDirect (nguồn chính) và CafeF (đối chiếu). Mỗi nguồn lưu một dòng; admin xem có khớp không. ----------
const dmyIso = (x: unknown) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(x ?? "").trim()); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const flowRow = (t: string, date: string, provider: string, bv: number | null, sv: number | null, bval: number | null, sval: number | null, runId: string, extra: unknown = {}) => ({
  ticker: t, trade_date: date, investor: "proprietary", provider_key: provider, buy_volume: bv, sell_volume: sv, buy_value: bval, sell_value: sval,
  net_volume: bv !== null && sv !== null ? bv - sv : null, net_value: bval !== null && sval !== null ? bval - sval : null,
  extra, ingestion_run_id: runId, updated_at: new Date().toISOString() });

async function proprietarySync(db: any, tickers: string[], days: number, runId: string, errors: string[], checks: any[]) {
  const rows: any[] = [];
  let matched = 0, compared = 0;
  for (let i = 0; i < tickers.length; i += 3) {
    await Promise.all(tickers.slice(i, i + 3).map(async (t) => {
      const mine = new Map<string, any>(), theirs = new Map<string, any>();
      try {
        const d = await get(`https://api-finfo.vndirect.com.vn/v4/proprietary_trading?sort=date&size=${days}&page=1&q=code:${t}`);
        for (const r of d?.data ?? []) {
          if (String(r.code) !== t || !/^\d{4}-\d{2}-\d{2}$/.test(String(r.date))) continue;
          mine.set(r.date, flowRow(t, r.date, "vndirect_public", num(r.buyingVol), num(r.sellingVol), num(r.buyingVal), num(r.sellingVal), runId,
            { buy_value_pct: num(r.buyingValPct), sell_value_pct: num(r.sellingValPct), floor: r.floor ?? null }));
        }
      } catch (e) { errors.push(`vndirect tu doanh ${t}: ${(e as Error).message}`); }
      try {
        const d = await get(`https://cafef.vn/du-lieu/Ajax/PageNew/DataHistory/GDTuDoanh.ashx?Symbol=${t}&StartDate=&EndDate=&PageIndex=1&PageSize=${days}`,
          { headers: { Referer: "https://cafef.vn/" } });
        for (const r of d?.Data?.Data?.ListDataTudoanh ?? []) {
          const date = dmyIso(r.Date);
          if (!date || String(r.Symbol ?? "").toUpperCase() !== t) continue;
          theirs.set(date, flowRow(t, date, "cafef_public", num(r.KLcpMua), num(r.KlcpBan), num(r.GtMua), num(r.GtBan), runId));
        }
      } catch (e) { errors.push(`cafef tu doanh ${t}: ${(e as Error).message}`); }
      // Khớp khi giá trị mua và bán (đồng) của hai nguồn trùng nhau. Khối lượng ghi riêng: CafeF đôi khi thiếu phần khối lượng
      // (ví dụ giá trị mua 41,85 tỷ nhưng khối lượng mua 0), còn VNDirect thì khối lượng và giá trị khớp với giá cổ phiếu.
      for (const [date, a] of mine) {
        const b = theirs.get(date);
        if (!b) continue;
        compared++;
        const ok = a.buy_value === b.buy_value && a.sell_value === b.sell_value;
        const volOk = a.buy_volume === b.buy_volume && a.sell_volume === b.sell_volume;
        a.extra = { ...a.extra, matched: ok, volume_matched: volOk }; b.extra = { matched: ok, volume_matched: volOk };
        if (ok) matched++;
      }
      const last = [...mine.keys()].sort().pop();
      if (last) checks.push({ ingestion_run_id: runId, ticker: t, trade_date: last, check_type: "proprietary_cross_source", severity: theirs.has(last) ? (mine.get(last).extra.matched ? "info" : "warning") : "warning",
        passed: Boolean(mine.get(last).extra.matched), details: { provider: "vndirect_public", reference_provider: "cafef_public", net_value: mine.get(last).net_value, reference_net_value: theirs.get(last)?.net_value ?? null } });
      rows.push(...mine.values(), ...theirs.values());
    }));
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from("daily_investor_flows").upsert(rows.slice(i, i + 500), { onConflict: "ticker,trade_date,investor,provider_key" });
    if (error) { errors.push(`tu doanh upsert: ${error.message}`); return { rows: 0 }; }
  }
  return { rows: rows.length, compared, matched };
}

// ---------- Khối ngoại theo mã: VNDirect /v4/foreigns (nguồn chính) và CafeF GDKhoiNgoai (đối chiếu). ----------
// VNDirect tính cả giao dịch thỏa thuận giữa hai nhà đầu tư nước ngoài (cộng cùng một số vào cả mua và bán), CafeF chỉ tính khớp lệnh;
// vì vậy so giá trị ròng: khớp khi ròng lệch không quá 0,5% tổng giá trị giao dịch (cộng 1 triệu đồng cho làm tròn).
const netNear = (a: any, b: any) => a.net_value !== null && b.net_value !== null &&
  Math.abs(a.net_value - b.net_value) <= Math.max(a.buy_value ?? 0, a.sell_value ?? 0, b.buy_value ?? 0, b.sell_value ?? 0) * 0.005 + 1e6;
async function foreignSync(db: any, tickers: string[], days: number, runId: string, errors: string[], checks: any[]) {
  const rows: any[] = [];
  let matched = 0, compared = 0;
  const now = today();
  for (let i = 0; i < tickers.length; i += 3) {
    await Promise.all(tickers.slice(i, i + 3).map(async (t) => {
      const mine = new Map<string, any>(), theirs = new Map<string, any>();
      try {
        const d = await get(`https://api-finfo.vndirect.com.vn/v4/foreigns?sort=tradingDate&size=${days}&page=1&q=code:${t}`);
        for (const r of d?.data ?? []) {
          const date = String(r.tradingDate ?? "");
          if (String(r.code) !== t || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
          // Phiên hôm nay trước giờ giao dịch trả toàn số 0: bỏ qua để không ghi đè bằng số rỗng.
          if (date === now && !num(r.buyVal) && !num(r.sellVal)) continue;
          mine.set(date, { ...flowRow(t, date, "vndirect_public", num(r.buyVol), num(r.sellVol), num(r.buyVal), num(r.sellVal), runId,
            { total_room: num(r.totalRoom), current_room: num(r.currentRoom), floor: r.floor ?? null }), investor: "foreign" });
        }
      } catch (e) { errors.push(`vndirect khoi ngoai ${t}: ${(e as Error).message}`); }
      try {
        const d = await get(`https://cafef.vn/du-lieu/Ajax/PageNew/DataHistory/GDKhoiNgoai.ashx?Symbol=${t}&StartDate=&EndDate=&PageIndex=1&PageSize=${days}`,
          { headers: { Referer: "https://cafef.vn/" } });
        for (const r of d?.Data?.Data ?? []) {
          const date = dmyIso(r.Ngay);
          if (!date || String(r.Symbol ?? "").toUpperCase() !== t) continue;
          theirs.set(date, { ...flowRow(t, date, "cafef_public", num(r.KLMua), num(r.KLBan), num(r.GtMua), num(r.GtBan), runId,
            { owned_pct: num(r.DangSoHuu), room_left: num(r.RoomConLai) }), investor: "foreign" });
        }
      } catch (e) { errors.push(`cafef khoi ngoai ${t}: ${(e as Error).message}`); }
      for (const [date, a] of mine) {
        const b = theirs.get(date);
        if (!b) continue;
        compared++;
        const ok = netNear(a, b);
        const pt = ok && a.buy_value !== null && b.buy_value !== null && a.buy_value - b.buy_value > 1e9 ? a.buy_value - b.buy_value : 0;
        a.extra = { ...a.extra, matched: ok, put_through_value: pt || undefined }; b.extra = { ...b.extra, matched: ok };
        if (ok) matched++;
      }
      const last = [...mine.keys()].sort().pop();
      if (last) checks.push({ ingestion_run_id: runId, ticker: t, trade_date: last, check_type: "foreign_cross_source", severity: theirs.has(last) ? (mine.get(last).extra.matched ? "info" : "warning") : "warning",
        passed: Boolean(mine.get(last).extra.matched), details: { provider: "vndirect_public", reference_provider: "cafef_public", net_value: mine.get(last).net_value, reference_net_value: theirs.get(last)?.net_value ?? null } });
      rows.push(...mine.values(), ...theirs.values());
    }));
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from("daily_investor_flows").upsert(rows.slice(i, i + 500), { onConflict: "ticker,trade_date,investor,provider_key" });
    if (error) { errors.push(`khoi ngoai upsert: ${error.message}`); return { rows: 0 }; }
  }
  return { rows: rows.length, compared, matched };
}

// ---------- SSI FastConnect Data (chính thức; cần tài khoản SSI). Chưa thử với khóa thật. ----------
const SSI = "https://fc-data.ssi.com.vn/api/v2/Market";
const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const isoFromSsi = (x: unknown) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(String(x ?? "")); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const num = (x: unknown) => { const n = Number(String(x ?? "").replace(/,/g, "")); return Number.isFinite(n) ? n : null; };

async function ssiSync(db: any, tickers: string[], days: number, runId: string) {
  const id = Deno.env.get("SSI_FC_CONSUMER_ID"), secret = Deno.env.get("SSI_FC_CONSUMER_SECRET");
  if (!id || !secret) return "no_credentials";
  const { data: prov } = await db.from("market_data_providers").select("is_active").eq("provider_key", "ssi_fastconnect").maybeSingle();
  if (!prov?.is_active) return "provider_off";
  const tok = await get(`${SSI}/AccessToken`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ consumerID: id, consumerSecret: secret }) });
  const token = tok?.data?.accessToken;
  if (!token) throw new Error(`token ${String(tok?.message ?? "").slice(0, 80)}`);
  const from = ddmmyyyy(vnDate(Math.floor(Date.now() / 1000) - Math.ceil(days * 1.6 + 7) * 86400)), to = ddmmyyyy(today());
  const flows: any[] = [];
  for (const t of tickers) {
    const d = await get(`${SSI}/DailyStockPrice?symbol=${t}&fromDate=${from}&toDate=${to}&pageIndex=1&pageSize=1000&market=`, { headers: { Authorization: `Bearer ${token}` } });
    for (const r of d?.data ?? []) {
      const date = isoFromSsi(r.TradingDate);
      if (!date || String(r.Symbol ?? t).toUpperCase() !== t) continue;
      const bv = num(r.ForeignBuyVolTotal), sv = num(r.ForeignSellVolTotal), bval = num(r.ForeignBuyValTotal), sval = num(r.ForeignSellValTotal);
      flows.push({ ticker: t, trade_date: date, investor: "foreign", provider_key: "ssi_fastconnect", buy_volume: bv, sell_volume: sv, buy_value: bval, sell_value: sval,
        net_volume: bv !== null && sv !== null ? bv - sv : null, net_value: bval !== null && sval !== null ? bval - sval : null,
        extra: { close: num(r.ClosePrice), close_adjusted: num(r.ClosePriceAdjusted), total_volume: num(r.TotalTradedVol), total_value: num(r.TotalTradedValue), foreign_room: num(r.ForeignCurrentRoom) },
        ingestion_run_id: runId, updated_at: new Date().toISOString() });
    }
  }
  for (let i = 0; i < flows.length; i += 500) {
    const { error } = await db.from("daily_investor_flows").upsert(flows.slice(i, i + 500), { onConflict: "ticker,trade_date,investor,provider_key" });
    if (error) throw error;
  }
  return { rows: flows.length };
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
  const ref = await vietcap(tickers, opts.days, errors);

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
    bars = settled(bars);
    if (!bars.length && ref[t]?.length) { bars = settled(ref[t]); provider = "vietcap_public"; }
    if (!bars.length) { try { bars = settled(await dnse(t, opts.days)); provider = "dnse_public"; } catch (e) { errors.push(`dnse ${t}: ${(e as Error).message}`); } }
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
  // Chỉ số và tự doanh: lỗi ở đây chỉ ghi vào errors, không làm hỏng lần chạy giá.
  let indexInfo: unknown = null, propInfo: unknown = null, foreignInfo: unknown = null;
  try { indexInfo = await indexSync(db, opts.days, run.id, errors, checks); } catch (e) { errors.push(`index: ${(e as Error).message}`); }
  try { propInfo = await proprietarySync(db, tickers, opts.days, run.id, errors, checks); } catch (e) { errors.push(`tu doanh: ${(e as Error).message}`); }
  try { foreignInfo = await foreignSync(db, tickers, opts.days, run.id, errors, checks); } catch (e) { errors.push(`khoi ngoai: ${(e as Error).message}`); }

  if (checks.length) { const { error } = await db.from("market_data_quality_checks").insert(checks); if (error) errors.push(`checks: ${error.message}`); }

  // SSI FastConnect (tắt mặc định): khối ngoại theo ngày + giá SSI để đối chiếu trong admin. Lỗi SSI không làm hỏng lần chạy giá.
  let ssiInfo: unknown = "disabled";
  try { ssiInfo = await ssiSync(db, tickers, opts.days, run.id); } catch (e) { errors.push(`ssi: ${(e as Error).message}`); ssiInfo = "error"; }

  const missing = tickers.filter((t: string) => !used[t]);
  const status = !Object.keys(used).length ? "failed" : missing.length || rejected ? "partial" : "succeeded";
  const dates = rows.map((r) => r.trade_date).sort();
  await db.from("market_data_ingestion_runs").update({
    status, finished_at: new Date().toISOString(), records_received: received, records_inserted: inserted, records_rejected: rejected,
    requested_from: dates[0] ?? null, error_summary: errors.length ? errors.join(" | ").slice(0, 2000) : null,
    metadata: { trigger: opts.trigger, days: opts.days, tickers, providers: used, missing, unofficial_sources: true,
      vietcap_tickers: Object.keys(ref).length, verified_latest: checks.filter((c) => c.check_type === "cross_source_close" && c.passed).length, ssi: ssiInfo, indices: indexInfo, proprietary: propInfo, foreign: foreignInfo },
  }).eq("id", run.id);
  return { run_id: run.id, status, tickers: tickers.length, providers: used, missing, records: inserted, indices: indexInfo, proprietary: propInfo, foreign: foreignInfo, errors };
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
        db.from("market_data_ingestion_runs").select("finished_at,status").eq("dataset", "daily_prices").neq("provider_key", "manual_csv").in("status", ["succeeded", "partial"]).order("finished_at", { ascending: false }).limit(1).maybeSingle(),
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

    if (req.method === "GET" && q.get("action") === "spark") {
      // Một lần gọi cho cả trang chủ: giá đóng cửa điều chỉnh, cũ → mới. Trang chỉ vẽ khi giá mới nhất của mã đã khớp hai nguồn.
      const days = Math.min(200, Math.max(20, Number(q.get("days")) || 92));
      const { data, error } = await db.from("daily_price_bars").select("ticker,trade_date,close,adjusted_close").eq("provider_key", "vndirect_public")
        .gte("trade_date", vnDate(Math.floor(Date.now() / 1000) - days * 86400)).order("trade_date").limit(10000);
      if (error) throw error;
      const series: Record<string, [string, number][]> = {};
      for (const b of data ?? []) (series[b.ticker] ??= []).push([b.trade_date, Number(b.adjusted_close ?? b.close)]);
      return json({ success: true, unofficial: true, series }, 200, { "Cache-Control": "public, max-age=300, s-maxage=1800" });
    }

    if (req.method === "GET" && q.get("action") === "indices") {
      // Điểm mới nhất chỉ lấy từ phiên đã khớp hai nguồn; chuỗi điểm cho đường mini lấy cả các phiên trước đó.
      const days = Math.min(400, Math.max(20, Number(q.get("days")) || 92));
      const { data, error } = await db.from("market_index_bars").select("index_code,trade_date,close,is_verified")
        .gte("trade_date", vnDate(Math.floor(Date.now() / 1000) - days * 86400)).order("trade_date").limit(2000);
      if (error) throw error;
      const by: Record<string, any[]> = {};
      for (const b of data ?? []) (by[b.index_code] ??= []).push(b);
      const indices = INDICES.map((code) => {
        const list = by[code] ?? [];
        let i = list.length - 1;
        while (i >= 0 && !list[i].is_verified) i--;
        if (i < 0) return null;
        const a = list[i], p = list[i - 1];
        return { code, close: Number(a.close), trade_date: a.trade_date, prev_close: p ? Number(p.close) : null,
          change: p ? Math.round((Number(a.close) / Number(p.close) - 1) * 10000) / 10000 : null,
          series: list.slice(0, i + 1).map((b) => [b.trade_date, Number(b.close)]) };
      }).filter(Boolean);
      return json({ success: true, unofficial: true, indices }, 200, { "Cache-Control": "public, max-age=300, s-maxage=1800" });
    }

    if (req.method === "GET" && q.get("action") === "flows") {
      await requireAdmin(req, svc);
      const t = String(q.get("ticker") ?? "").toUpperCase();
      let fq = db.from("daily_investor_flows").select("ticker,trade_date,investor,provider_key,buy_volume,buy_value,sell_volume,sell_value,net_volume,net_value,extra").order("trade_date", { ascending: false }).limit(1000);
      if (/^[A-Z0-9]{2,10}$/.test(t)) fq = fq.eq("ticker", t);
      const { data, error } = await fq;
      if (error) throw error;
      return json({ success: true, flows: data ?? [] }, 200, { "Cache-Control": "no-store" });
    }

    if (req.method === "GET" && q.get("action") === "status") {
      await requireAdmin(req, svc);
      const { data: runs, error } = await db.from("market_data_ingestion_runs").select("id,provider_key,status,started_at,finished_at,records_received,records_inserted,records_rejected,error_summary,metadata")
        .eq("dataset", "daily_prices").order("created_at", { ascending: false }).limit(10);
      if (error) throw error;
      // Kiểm tra đối chiếu lấy từ lần chạy tự động gần nhất (lần nhập tay không có kiểm tra).
      const last = runs?.find((r: any) => r.provider_key !== "manual_csv")?.id;
      const { data: checks } = last ? await db.from("market_data_quality_checks").select("ticker,trade_date,check_type,severity,passed,details").eq("ingestion_run_id", last).order("ticker")
        : { data: [] };
      const { data: providers } = await db.from("market_data_providers").select("provider_key,display_name,licensing_status,is_active,notes").in("provider_key", ["vndirect_public", "vietcap_public", "dnse_public", "cafef_public"]);
      return json({ success: true, runs: runs ?? [], checks: checks ?? [], providers: providers ?? [], cron_key_set: Boolean(Deno.env.get("MARKET_PRICES_CRON_KEY")) }, 200, { "Cache-Control": "no-store" });
    }

    if (req.method === "GET" && q.get("action") === "securities") {
      await requireAdmin(req, svc);
      const { data: secs, error } = await db.from("securities").select("ticker,exchange,company_name,icb_code,is_active,created_at,updated_at").order("ticker");
      if (error) throw error;
      // Phiên gần nhất đã lưu của từng mã: một truy vấn mỗi mã (danh sách mã nhỏ).
      const lastBy: Record<string, string> = {};
      await Promise.all((secs ?? []).map(async (s: any) => {
        const { data } = await db.from("daily_price_bars").select("trade_date").eq("ticker", s.ticker).order("trade_date", { ascending: false }).limit(1).maybeSingle();
        if (data) lastBy[s.ticker] = data.trade_date;
      }));
      return json({ success: true, securities: (secs ?? []).map((s: any) => ({ ...s, last_bar: lastBy[s.ticker] ?? null })) }, 200, { "Cache-Control": "no-store" });
    }

    if (req.method === "POST") {
      const body = await req.json().catch(() => ({}));
      if (body.action === "security") {
        await requireAdmin(req, svc);
        const t = String(body.ticker ?? "").trim().toUpperCase();
        if (!/^[A-Z0-9]{3,10}$/.test(t)) throw new HttpError(400, "bad_ticker");
        const exchange = String(body.exchange ?? "HOSE").toUpperCase();
        if (!["HOSE", "HNX", "UPCOM"].includes(exchange)) throw new HttpError(400, "bad_exchange");
        const { data: cur } = await db.from("securities").select("ticker").eq("ticker", t).maybeSingle();
        const row: Record<string, unknown> = { is_active: body.active !== false, exchange, updated_at: new Date().toISOString() };
        if (typeof body.company_name === "string" && body.company_name.trim()) row.company_name = body.company_name.trim().slice(0, 200);
        // Ngành ICB cấp 2 (4 chữ số). sector/industry (tên tiếng Anh) điền theo bảng lib_icb để các chỗ cũ đọc sector vẫn đúng.
        if (body.icb_code !== undefined && body.icb_code !== null && body.icb_code !== "") {
          const code = String(body.icb_code);
          if (!/^[0-9]{4}$/.test(code)) throw new HttpError(400, "bad_icb");
          const { data: icb } = await db.from("lib_icb").select("code,name_en,parent").eq("code", code).maybeSingle();
          if (!icb) throw new HttpError(400, "bad_icb");
          const { data: top } = icb.parent ? await db.from("lib_icb").select("name_en").eq("code", icb.parent).maybeSingle() : { data: null };
          row.icb_code = code;
          row.industry = icb.name_en;
          if (top?.name_en) row.sector = top.name_en;
        }
        const res = cur ? await db.from("securities").update(row).eq("ticker", t).select().single()
          : await db.from("securities").insert({ ticker: t, currency: "VND", ...row }).select().single();
        if (res.error) throw res.error;
        return json({ success: true, security: res.data, created: !cur }, 200, { "Cache-Control": "no-store" });
      }
      if (body.action === "import_csv") {
        const actor = await requireAdmin(req, svc);
        const input = Array.isArray(body.rows) ? body.rows.slice(0, 5000) : [];
        if (!input.length) throw new HttpError(400, "no_rows");
        const { data: secs } = await db.from("securities").select("ticker");
        const known = new Set((secs ?? []).map((s: any) => s.ticker));
        const bad: { i: number; error: string }[] = [];
        const rows: any[] = [];
        const num = (x: unknown) => x === null || x === undefined || x === "" ? null : Number(x);
        input.forEach((r: any, i: number) => {
          const t = String(r.ticker ?? "").trim().toUpperCase(), d = String(r.trade_date ?? "").trim();
          const close = num(r.close), open = num(r.open), high = num(r.high), low = num(r.low), volume = num(r.volume);
          if (!known.has(t)) return bad.push({ i, error: `mã ${t || "?"} chưa có trong danh sách mã` });
          if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)) || d > today()) return bad.push({ i, error: "ngày không hợp lệ" });
          if (!close || !(close > 0)) return bad.push({ i, error: "giá đóng cửa phải lớn hơn 0" });
          if ([open, high, low].some((v) => v !== null && !(v > 0)) || (high !== null && (high < close || (low !== null && high < low))) || (low !== null && low > close))
            return bad.push({ i, error: "giá mở/cao/thấp không khớp giá đóng cửa" });
          rows.push({ ticker: t, trade_date: d, open, high, low, close, adjusted_close: null, volume: volume && volume >= 0 ? Math.round(volume) : 0, value_traded: null,
            provider_key: "manual_csv", is_verified: false, raw_data: { manual: true, actor }, updated_at: new Date().toISOString() });
        });
        if (!rows.length) return json({ success: false, error: "no_valid_rows", bad }, 400);
        const dates = rows.map((r) => r.trade_date).sort();
        const { data: run, error: re } = await db.from("market_data_ingestion_runs").insert({
          provider_key: "manual_csv", dataset: "daily_prices", market: "VN", status: "running", started_at: new Date().toISOString(),
          requested_from: dates[0], requested_to: dates[dates.length - 1], metadata: { trigger: "manual_csv", rows: rows.length, tickers: [...new Set(rows.map((r) => r.ticker))] },
        }).select("id").single();
        if (re) throw re;
        // Chỉ thêm phiên còn trống: không bao giờ ghi đè giá đã lấy tự động.
        const { data: ins, error: ie } = await db.from("daily_price_bars").upsert(rows.map((r) => ({ ...r, ingestion_run_id: run.id })), { onConflict: "ticker,trade_date", ignoreDuplicates: true }).select("ticker,trade_date");
        const inserted = ins?.length ?? 0;
        await db.from("market_data_ingestion_runs").update({
          status: ie ? "failed" : "succeeded", finished_at: new Date().toISOString(), records_received: input.length, records_inserted: inserted,
          records_rejected: bad.length + (ie ? rows.length : 0), error_summary: ie ? ie.message.slice(0, 500) : null,
          metadata: { trigger: "manual_csv", rows: rows.length, tickers: [...new Set(rows.map((r) => r.ticker))], skipped_existing: rows.length - inserted, bad: bad.slice(0, 50) },
        }).eq("id", run.id);
        if (ie) throw ie;
        return json({ success: true, run_id: run.id, inserted, skipped_existing: rows.length - inserted, bad }, 200, { "Cache-Control": "no-store" });
      }
      if (body.action !== "sync") throw new HttpError(400, "unknown_action");
      const key = Deno.env.get("MARKET_PRICES_CRON_KEY"), sent = req.headers.get("x-cron-key") ?? "";
      let cron = Boolean(key) && sent === key;
      if (!cron && sent) { const { data } = await db.rpc("service_key_ok", { p_name: "market_prices_cron", p_key: sent }); cron = data === true; }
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
