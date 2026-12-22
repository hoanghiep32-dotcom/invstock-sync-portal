// intel-collect (22/12/2026, lệnh Founder mục B7–B10): thu tin công bố thông tin cho FPT, KOS, MBB, NVL, PNJ trên máy chủ.
// Nguồn: HOSE (API tin tổ chức niêm yết), HNX, UBCKNN, trang quan hệ cổ đông của từng doanh nghiệp.
// Mỗi tin lưu: tiêu đề, thời điểm, link gốc, mã, loại tin, mức P0–P3 GỢI Ý CỦA MÁY (luật từ khóa machine_rule_v1, rules.ts).
// Chỉ admin xem; không công khai, không phát hành cho thành viên, không dùng API AI trả phí.
// Mỗi lần chạy ghi một tệp tóm tắt JSON vào 04_SYNC_REPORTS trên Cloud 2 (qua invstock.lib_registry_outbox, folder 'reports').
//
// POST { action: "run", days?: 1..14, from?: "YYYY-MM-DD", to?: "YYYY-MM-DD" }   admin, hoặc header x-cron-key (intel_scan_cron)
// POST { action: "bulletin", from?, to? }        admin: tin theo ngày + tình trạng nguồn + cảnh báo
// POST { action: "status" }                      admin: các lần chạy gần đây, lịch hằng ngày đang bật hay tắt
// POST { action: "daily", on: boolean, reason }  chỉ Founder: bật/tắt chạy hằng ngày (18:30 giờ VN, T2–T6)
import { cors, json, serviceClient, requireAdmin, requireFounder, HttpError, sha256Hex } from "../_shared/common.ts";
import { classify } from "./rules.ts";

const TICKERS = ["FPT", "KOS", "MBB", "NVL", "PNJ"];
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";
const TIMEOUT = 20000;
const VN = 7 * 3600 * 1000;

type Item = { ticker: string; source: string; source_item_id: string | null; title: string; published_at: string; url: string };
type SourceResult = { source: string; label: string; ok: boolean; error: string | null; http_status: number | null; parsed: number; in_window: number; note?: string };

const vnDate = (d: Date) => new Date(d.getTime() + VN).toISOString().slice(0, 10);
const dmyToIso = (dmy: string) => { const [d, m, y] = dmy.split("/"); return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`; };
// Trang doanh nghiệp chỉ ghi ngày: lưu là 00:00 giờ Việt Nam của ngày đó.
const vnMidnight = (iso: string) => new Date(`${iso}T00:00:00+07:00`).toISOString();
const decode = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 120);

async function get(url: string): Promise<{ status: number; text: string }> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, "Accept": "text/html,application/json;q=0.9,*/*;q=0.8", "Accept-Language": "vi-VN,vi;q=0.9" }, signal: ctl.signal, redirect: "follow" });
    return { status: r.status, text: await r.text() };
  } finally { clearTimeout(t); }
}
const errText = (e: unknown) => { const m = (e as Error)?.message ?? String(e); return (e as Error)?.name === "AbortError" ? "timeout" : m.slice(0, 200); };

/* ---------- Nguồn ---------- */

// HOSE: tin tổ chức niêm yết (catId 21), lọc tiêu đề bắt đầu bằng "MÃ:". Link gốc là trang tin trên hsx.vn.
async function hose(from: string, to: string): Promise<{ r: SourceResult; items: Item[] }> {
  const r: SourceResult = { source: "HOSE", label: "HOSE – tin tổ chức niêm yết", ok: false, error: null, http_status: null, parsed: 0, in_window: 0 };
  const items: Item[] = [];
  try {
    for (let page = 1; page <= 10; page++) {
      const res = await get(`https://api.hsx.vn/n/api/v1/1/news/securitiesType/1?pageIndex=${page}&pageSize=500&startDate=${from}&endDate=${to}`);
      r.http_status = res.status;
      if (res.status !== 200) throw new Error(`http_${res.status}`);
      const j = JSON.parse(res.text);
      const list = (j?.data?.list ?? []) as any[];
      r.parsed += list.length;
      for (const x of list) {
        const m = /^([A-Z0-9]{3})\s*:\s*(.+)$/.exec(String(x.title ?? "").trim());
        if (!m || !TICKERS.includes(m[1])) continue;
        const at = new Date(Number(x.postedDate) * 1000);
        const d = vnDate(at);
        if (d < from || d > to) continue;
        items.push({ ticker: m[1], source: "HOSE", source_item_id: String(x.id), title: String(x.title).trim(), published_at: at.toISOString(),
          url: `https://www.hsx.vn/tin-tuc/${slug(String(x.title))}/${x.id}` });
      }
      if (page >= Number(j?.data?.paging?.totalPages ?? 1)) break;
    }
    r.ok = true;
  } catch (e) { r.error = errText(e); }
  r.in_window = items.length;
  return { r, items };
}

// Nguồn chỉ kiểm khả năng truy cập (chưa có cách đọc danh sách tin ổn định từ máy chủ).
async function probe(source: string, label: string, url: string, note: string): Promise<SourceResult> {
  const r: SourceResult = { source, label, ok: false, error: null, http_status: null, parsed: 0, in_window: 0, note };
  try {
    const res = await get(url);
    r.http_status = res.status;
    if (res.status !== 200) r.error = `http_${res.status}`;
    else { r.ok = true; }
  } catch (e) { r.error = errText(e); }
  return r;
}

type Parser = (html: string, base: string) => { title: string; date: string; url: string }[];
const IR: { ticker: string; url: string; parse: Parser }[] = [
  { ticker: "PNJ", url: "https://www.pnj.com.vn/quan-he-co-dong/thong-bao/", parse: (h) =>
    [...h.replace(/<!--[\s\S]*?-->/g, "").matchAll(/\+\s*([^<+]{6,400}?)\s*\((\d{2}\/\d{2}\/\d{4})\)\s*:\s*<a href="([^"]+)"/g)].map((m) => ({ title: decode(m[1]), date: m[2], url: m[3] })) },
  { ticker: "FPT", url: "https://fpt.com/vi/nha-dau-tu/thong-tin-cong-bo", parse: (h, base) =>
    [...h.matchAll(/<span class="[^"]*font-medium[^"]*">([^<]{4,400})<\/span>[\s\S]{0,400}?Cập nhật(?:<!-- -->)?:\s*(?:<!-- -->)?(\d{2}\/\d{2}\/\d{4})<\/span>\s*<a href="([^"]+)"/g)]
      .map((m) => ({ title: decode(m[1]), date: m[2], url: new URL(decode(m[3]), base).toString() })) },
  { ticker: "NVL", url: "https://www.novaland.com.vn/quan-he-dau-tu/cong-bo-thong-tin/thong-bao", parse: (h, base) =>
    [...h.matchAll(/<a href="(\/Data\/Sites\/1\/media\/[^"]+)" title="([^"]+)"[^>]*>[\s\S]*?<\/a>\s*<\/td>\s*<td>\s*(\d{2}\/\d{2}\/\d{4})\s*<\/td>/g)]
      .map((m) => ({ title: decode(m[2]), date: m[3], url: new URL(m[1], base).toString() })) },
  { ticker: "KOS", url: "https://kosy.vn/shareholder_category/cong-ty-co-phan-kosy/", parse: (h) =>
    [...h.matchAll(/<a href="([^"]+)"[^>]*class="boxtext-holder">[\s\S]*?<p class="meta">(\d{2}\/\d{2}\/\d{4})<\/p>[\s\S]*?<p>([\s\S]*?)<\/p>/g)]
      .map((m) => ({ title: decode(m[3]), date: m[2], url: m[1].trim() })) },
];

async function irPage(src: typeof IR[number], from: string, to: string): Promise<{ r: SourceResult; items: Item[] }> {
  const r: SourceResult = { source: `IR_${src.ticker}`, label: `Trang quan hệ cổ đông ${src.ticker}`, ok: false, error: null, http_status: null, parsed: 0, in_window: 0 };
  const items: Item[] = [];
  try {
    const res = await get(src.url);
    r.http_status = res.status;
    if (res.status !== 200) throw new Error(`http_${res.status}`);
    const rows = src.parse(res.text, src.url);
    r.parsed = rows.length;
    if (!rows.length) throw new Error("parsed_zero_rows (trang có thể đã đổi cấu trúc)");
    const seen = new Set<string>();
    for (const x of rows) {
      const d = dmyToIso(x.date);
      if (d < from || d > to || seen.has(x.url)) continue;
      seen.add(x.url);
      items.push({ ticker: src.ticker, source: r.source, source_item_id: null, title: x.title, published_at: vnMidnight(d), url: x.url });
    }
    r.ok = true;
  } catch (e) { r.error = errText(e); }
  r.in_window = items.length;
  return { r, items };
}

/* ---------- Chạy ---------- */

async function run(db: any, opts: { from: string; to: string; trigger: "manual" | "cron"; actor: string | null }) {
  const { data: runRow, error: re } = await db.from("intel_collect_runs")
    .insert({ trigger: opts.trigger, actor: opts.actor, window_from: opts.from, window_to: opts.to, tickers: TICKERS }).select("run_id").single();
  if (re) throw re;
  const runId = runRow.run_id as number;
  const [h, ...rest] = await Promise.all([
    hose(opts.from, opts.to),
    ...IR.map((s) => irPage(s, opts.from, opts.to)),
  ]);
  const probes = await Promise.all([
    probe("IR_MBB", "Trang quan hệ cổ đông MBB", "https://www.mbbank.com.vn/Investor", "Trang MB chặn máy chủ (Akamai). Tin MBB vẫn có qua HOSE."),
    probe("HNX", "HNX – công bố thông tin", "https://www.hnx.vn/vi-vn/cong-bo-thong-tin.html", "Cả 5 mã niêm yết trên HOSE, HNX không đăng tin của các mã này; chỉ kiểm truy cập."),
    probe("UBCKNN", "UBCKNN – cổng công bố thông tin", "https://congbothongtin.ssc.gov.vn/", "Chỉ kiểm truy cập."),
  ]);
  const results = [h, ...rest];
  const all = results.flatMap((x) => x.items);
  const sources = [...results.map((x) => x.r), ...probes];
  const rows = all.map((it) => { const c = classify(it.title); return { ...it, category: c.category, priority_suggested: c.priority, rule_hit: c.rule, suggested_by: "machine_rule_v1", first_run_id: runId }; });
  let inserted: any[] = [];
  if (rows.length) {
    const { data, error } = await db.from("intel_disclosures").upsert(rows, { onConflict: "source,url", ignoreDuplicates: true }).select("disclosure_id");
    if (error) throw error;
    inserted = data ?? [];
  }
  const failed = sources.filter((s) => !s.ok).length;
  const status = failed === 0 ? "ok" : sources.some((s) => s.ok) ? "partial" : "failed";

  // Tệp tóm tắt cho ChatGPT trên Cloud 2 / 04_SYNC_REPORTS.
  const { data: inWin } = await db.from("intel_disclosures").select("ticker,source,title,published_at,url,category,priority_suggested,rule_hit,suggested_by")
    .gte("published_at", vnMidnight(opts.from)).lt("published_at", new Date(new Date(vnMidnight(opts.to)).getTime() + 86400e3).toISOString())
    .order("published_at", { ascending: false }).limit(1000);
  const list = (inWin ?? []).map((x: any) => ({ ...x, published_vn: new Date(new Date(x.published_at).getTime() + VN).toISOString().slice(0, 16).replace("T", " ") }));
  const count = (k: string) => list.reduce((a: Record<string, number>, x: any) => ({ ...a, [x[k]]: (a[x[k]] ?? 0) + 1 }), {});
  const report = {
    kind: "INVSTOCK_INTEL_DISCLOSURE_RUN_SUMMARY", version: 1, run_id: runId, trigger: opts.trigger,
    generated_at: new Date().toISOString(), window_vn: { from: opts.from, to: opts.to }, tickers: TICKERS, status,
    note: "Mức P0–P3 là GỢI Ý CỦA MÁY theo luật từ khóa machine_rule_v1, chưa được Research hay Founder đánh giá. Tin trang doanh nghiệp chỉ có ngày (giờ ghi 00:00). Trùng tin giữa HOSE và trang doanh nghiệp được giữ cả hai.",
    sources: sources.map(({ source, label, ok, error, http_status, parsed, in_window, note }) => ({ source, label, ok, error, http_status, parsed, in_window, note: note ?? null })),
    counts: { items_in_window: list.length, new_this_run: inserted.length, by_ticker: count("ticker"), by_priority: count("priority_suggested"), by_source: count("source") },
    items: list,
  };
  const text = JSON.stringify(report, null, 2);
  const bytes = new TextEncoder().encode(text);
  const fileName = `INTEL_DISCLOSURES_${opts.to}_run${String(runId).padStart(4, "0")}.json`;
  const { error: oe } = await db.from("lib_registry_outbox").insert({ folder: "reports", file_name: fileName, mime: "application/json", body_text: text, sha256: await sha256Hex(bytes), bytes: bytes.length });
  const { error: ue } = await db.from("intel_collect_runs").update({ finished_at: new Date().toISOString(), status, sources, items_seen: all.length, items_new: inserted.length,
    report_file: oe ? null : fileName, error: oe ? `outbox:${oe.message}` : null }).eq("run_id", runId);
  if (ue) throw ue;
  return { run_id: runId, status, window: { from: opts.from, to: opts.to }, items_seen: all.length, items_new: inserted.length, report_file: oe ? null : fileName, sources };
}

// Cảnh báo nguồn: lỗi ở lần chạy gần nhất, hoặc 0 tin trong khung ở lần chạy cuối của 2 ngày liền nhau.
function alerts(runs: any[]) {
  const byDay = new Map<string, any>();
  for (const r of runs.filter((x) => x.status !== "running")) { const d = vnDate(new Date(r.started_at)); if (!byDay.has(d)) byDay.set(d, r); }
  const days = [...byDay.keys()].sort().reverse();
  const out: { source: string; level: "error" | "zero_2d"; message: string }[] = [];
  const last = runs.find((x) => x.status !== "running");
  if (!last) return out;
  for (const s of (last.sources ?? []) as SourceResult[]) {
    if (!s.ok) { out.push({ source: s.source, level: "error", message: `${s.label}: lỗi ${s.error ?? ""} ở lần chạy ${last.run_id}` }); continue; }
    if (s.source === "HNX" || s.source === "UBCKNN" || s.source === "IR_MBB") continue;
    if (days.length >= 2 && days.slice(0, 2).every((d) => (byDay.get(d).sources ?? []).some((x: SourceResult) => x.source === s.source && x.ok && x.in_window === 0)))
      out.push({ source: s.source, level: "zero_2d", message: `${s.label}: 0 tin trong 2 ngày chạy liền (${days[1]}, ${days[0]})` });
  }
  return out;
}

const isoDay = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: { ...cors, "Access-Control-Allow-Headers": `${cors["Access-Control-Allow-Headers"]}, x-cron-key` } });
  const svc = serviceClient();
  const db = svc.schema("invstock");
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? "");
    let actor: string | null = null, cron = false;
    const key = req.headers.get("x-cron-key");
    if (action === "run" && key) {
      const { data } = await db.rpc("service_key_ok", { p_name: "intel_scan_cron", p_key: key });
      cron = data === true;
    }
    if (!cron) actor = await requireAdmin(req, svc);

    if (action === "run") {
      const today = vnDate(new Date());
      const days = Math.max(1, Math.min(14, Number(body.days ?? 2) || 2));
      const to = isoDay(body.to) ?? today;
      const from = isoDay(body.from) ?? vnDate(new Date(new Date(`${to}T00:00:00Z`).getTime() - (days - 1) * 86400e3));
      if (from > to) throw new HttpError(400, "invalid_window");
      return json({ success: true, ...(await run(db, { from, to, trigger: cron ? "cron" : "manual", actor })) });
    }
    if (action === "status") {
      const { data: runs, error } = await db.from("intel_collect_runs").select("*").order("run_id", { ascending: false }).limit(30);
      if (error) throw error;
      const { data: daily } = await db.rpc("intel_collect_daily_enabled");
      return json({ success: true, runs, daily_enabled: daily === true, alerts: alerts(runs ?? []) }, 200, { "Cache-Control": "no-store" });
    }
    if (action === "bulletin") {
      const to = isoDay(body.to) ?? vnDate(new Date());
      const from = isoDay(body.from) ?? vnDate(new Date(new Date(`${to}T00:00:00Z`).getTime() - 6 * 86400e3));
      const { data: items, error } = await db.from("intel_disclosures")
        .select("disclosure_id,ticker,source,title,published_at,url,category,priority_suggested,rule_hit,suggested_by,fetched_at")
        .gte("published_at", vnMidnight(from)).lt("published_at", new Date(new Date(vnMidnight(to)).getTime() + 86400e3).toISOString())
        .order("published_at", { ascending: false }).limit(1000);
      if (error) throw error;
      const { data: runs } = await db.from("intel_collect_runs").select("*").order("run_id", { ascending: false }).limit(30);
      const { data: daily } = await db.rpc("intel_collect_daily_enabled");
      return json({ success: true, from, to, items: items ?? [], last_run: (runs ?? [])[0] ?? null, alerts: alerts(runs ?? []), daily_enabled: daily === true }, 200, { "Cache-Control": "no-store" });
    }
    if (action === "daily") {
      const founder = await requireFounder(req, svc);
      const reason = String(body.reason ?? "").trim().slice(0, 300);
      if (!reason) throw new HttpError(400, "reason_required");
      const { data, error } = await db.rpc("intel_collect_set_daily", { p_on: body.on === true, p_actor: founder, p_reason: reason });
      if (error) throw new HttpError(String(error.message).includes("not_founder") ? 403 : 400, String(error.message));
      return json({ success: true, ...data });
    }
    throw new HttpError(400, "unknown_action");
  } catch (e) {
    if (e instanceof HttpError) return json({ success: false, error: e.message }, e.status);
    console.error("intel-collect-error", e);
    return json({ success: false, error: (e as Error)?.message ?? "internal_error" }, 500);
  }
});
