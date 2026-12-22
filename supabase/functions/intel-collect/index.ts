// intel-collect (22/12/2026, lệnh Founder mục B7–B10): thu tin công bố thông tin cho FPT, KOS, MBB, NVL, PNJ trên máy chủ.
// Nguồn: HOSE (API tin tổ chức niêm yết), HNX, UBCKNN, trang quan hệ cổ đông của từng doanh nghiệp.
// Mỗi tin lưu: tiêu đề, thời điểm, link gốc, mã, loại tin, mức P0–P3 GỢI Ý CỦA MÁY (luật từ khóa trong rules.ts).
// Chỉ admin xem; không công khai, không phát hành cho thành viên, không dùng API AI trả phí.
// Mỗi lần chạy ghi một tệp tóm tắt JSON vào 04_SYNC_REPORTS trên Cloud 2 (qua invstock.lib_registry_outbox, folder 'reports').
//
// POST { action: "run", days?: 1..14, from?: "YYYY-MM-DD", to?: "YYYY-MM-DD", trigger?: "manual" }
//      admin, hoặc header x-cron-key (intel_scan_cron). Mỗi lượt lùi ít nhất 4 ngày trước ngày "to" (khóa chống trùng source+url
//      giữ tin không bị ghi hai lần) để không sót tin tối thứ Sáu và cuối tuần. Lượt gọi bằng khóa có trigger "manual" ghi là chạy tay.
// Bước 2 (22/12): luật mức P machine_rule_v2 theo chuẩn pilot 16/12; gộp tin trùng nhiều nguồn khi đọc (groupEvents, giữ link mọi nguồn);
//      thêm nguồn HOSE_BCTC (mục Báo cáo tài chính của từng mã trên HOSE); báo khoảng thời gian HOSE bao phủ.
// POST { action: "bulletin", from?, to? }        admin: tin theo ngày + tình trạng nguồn + cảnh báo
// POST { action: "status" }                      admin: các lần chạy gần đây, lịch hằng ngày đang bật hay tắt
// POST { action: "fs_fetch", ticker, period_label, period_end, statement, news_id, file_name, download? }
//      admin, hoặc header x-fs-key (service_key_hashes tên "fs_fetch"). Tải BCTC PDF đăng trên HOSE (Founder cho phép 22/12 khi trang
//      doanh nghiệp chặn máy chủ), kiểm đúng là PDF, tính SHA-256, ghi invstock.lib_fs_documents (nguồn HOSE, link tin, ngày đăng).
//      download=true trả về đúng các byte PDF (để phiên trích đọc), kèm header x-pdf-sha256.
// POST { action: "daily", on: boolean, reason }  chỉ Founder: bật/tắt chạy hằng ngày (18:30 giờ VN mọi ngày, mỗi lượt lùi 5 ngày)
import { cors, json, serviceClient, requireAdmin, requireFounder, HttpError, sha256Hex } from "../_shared/common.ts";
import { classify, groupEvents, RULE_SET } from "./rules.ts";

const TICKERS = ["FPT", "KOS", "MBB", "NVL", "PNJ"];
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";
const TIMEOUT = 20000;
const VN = 7 * 3600 * 1000;

type Item = { ticker: string; source: string; source_item_id: string | null; title: string; published_at: string; url: string };
type SourceResult = { source: string; label: string; ok: boolean; error: string | null; http_status: number | null; parsed: number; in_window: number; note?: string;
  coverage?: { oldest_vn: string | null; newest_vn: string | null; covers_window: boolean; pages: number; all_tickers_in_window: number }; by_ticker?: Record<string, number> };
// Mã chứng khoán trên HOSE (relatedId) để đọc mục Báo cáo tài chính.
const HOSE_ID: Record<string, number> = { FPT: 2129, KOS: 2223, MBB: 2481, NVL: 2219, PNJ: 2310 };
const vnStamp = (d: Date) => new Date(d.getTime() + VN).toISOString().slice(0, 16).replace("T", " ");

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
  let oldest: number | null = null, newest: number | null = null, pages = 0, allIn = 0;
  // API lọc theo ngày hiệu lực (publishFrom), không theo giờ đăng: tin đăng sáng sớm ngày D có thể mang ngày D-1.
  // Nên hỏi rộng hơn 2 ngày trước và 1 ngày sau, rồi lọc theo giờ đăng (postedDate, giờ Việt Nam).
  const qFrom = vnDate(new Date(new Date(`${from}T00:00:00Z`).getTime() - 2 * 86400e3));
  const qTo = vnDate(new Date(new Date(`${to}T00:00:00Z`).getTime() + 86400e3));
  try {
    for (let page = 1; page <= 20; page++) {
      const res = await get(`https://api.hsx.vn/n/api/v1/1/news/securitiesType/1?pageIndex=${page}&pageSize=500&startDate=${qFrom}&endDate=${qTo}`);
      r.http_status = res.status;
      if (res.status !== 200) throw new Error(`http_${res.status}`);
      const j = JSON.parse(res.text);
      const list = (j?.data?.list ?? []) as any[];
      pages = page;
      r.parsed += list.length;
      for (const x of list) {
        const ts = Number(x.postedDate) * 1000;
        if (Number.isFinite(ts) && ts > 0) {
          oldest = oldest === null ? ts : Math.min(oldest, ts); newest = newest === null ? ts : Math.max(newest, ts);
          const dd = vnDate(new Date(ts)); if (dd >= from && dd <= to) allIn++;
        }
        const m = /^([A-Z0-9]{3})\s*:\s*(.+)$/.exec(String(x.title ?? "").trim());
        if (!m || !TICKERS.includes(m[1])) continue;
        const at = new Date(ts);
        const d = vnDate(at);
        if (d < from || d > to) continue;
        items.push({ ticker: m[1], source: "HOSE", source_item_id: String(x.id), title: String(x.title).trim(), published_at: at.toISOString(),
          url: `https://www.hsx.vn/tin-tuc/${slug(String(x.title))}/${x.id}` });
      }
      if (page >= Number(j?.data?.paging?.totalPages ?? 1)) break;
    }
    r.ok = true;
  } catch (e) { r.error = errText(e); }
  // Khoảng thời gian thực sự đọc được: tin cũ nhất và mới nhất trong mọi trang. Chưa phủ tới ngày "from" thì ghi rõ.
  r.coverage = { oldest_vn: oldest ? vnStamp(new Date(oldest)) : null, newest_vn: newest ? vnStamp(new Date(newest)) : null,
    covers_window: oldest !== null && vnDate(new Date(oldest)) <= from, pages, all_tickers_in_window: allIn };
  if (r.ok && !r.coverage.covers_window) r.note = `Tin cũ nhất đọc được là ${r.coverage.oldest_vn}, chưa phủ tới ${from} (có thể do không có tin những ngày đầu).`;
  r.in_window = items.length;
  r.by_ticker = Object.fromEntries(TICKERS.map((t) => [t, items.filter((x) => x.ticker === t).length]));
  return { r, items };
}

// HOSE – mục Báo cáo tài chính của từng mã (BCTC không nằm trong danh sách tin tổ chức niêm yết ở trên).
// Mỗi file PDF là một dòng; link gốc là file trên hsx.vn; thời điểm = lúc HOSE đăng file (createdDate).
async function hoseFinancials(from: string, to: string): Promise<{ r: SourceResult; items: Item[] }> {
  const r: SourceResult = { source: "HOSE_BCTC", label: "HOSE – báo cáo tài chính theo mã", ok: false, error: null, http_status: null, parsed: 0, in_window: 0 };
  const items: Item[] = [];
  const years = [...new Set([from.slice(0, 4), to.slice(0, 4)])];
  try {
    for (const t of TICKERS) for (const y of years) {
      const res = await get(`https://api.hsx.vn/m/api/v1/1/mediafiles/5/${HOSE_ID[t]}?pageIndex=1&pageSize=100&year=${y}`);
      r.http_status = res.status;
      if (res.status !== 200) throw new Error(`http_${res.status}`);
      const list = (JSON.parse(res.text)?.data?.list ?? []) as any[];
      r.parsed += list.length;
      for (const x of list) {
        const at = new Date(Number(x.createdDate) * 1000);
        const d = vnDate(at);
        if (d < from || d > to) continue;
        const path = String(x.filePath ?? "").replace(/^~\//, "");
        if (!path) continue;
        const name = String(x.fileName ?? path.split("/").pop());
        items.push({ ticker: t, source: "HOSE_BCTC", source_item_id: path.split("/")[2] ?? null, title: `${t}: Báo cáo tài chính – ${name.replace(/\.pdf$/i, "")}`,
          published_at: at.toISOString(), url: `https://www.hsx.vn/${path.split("/").map(encodeURIComponent).join("/")}` });
      }
    }
    r.ok = true;
  } catch (e) { r.error = errText(e); }
  r.in_window = items.length;
  r.by_ticker = Object.fromEntries(TICKERS.map((t) => [t, items.filter((x) => x.ticker === t).length]));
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
    hoseFinancials(opts.from, opts.to),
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
  const rows = all.map((it) => { const c = classify(it.title, Boolean(it.url)); return { ...it, category: c.category, priority_suggested: c.priority, rule_hit: c.rule, suggested_by: RULE_SET, first_run_id: runId }; });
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
  // Tin đã lưu từ lượt trước (luật cũ) được chấm lại theo luật hiện hành khi xuất báo cáo; bảng giữ nguyên dòng gốc.
  const raw = (inWin ?? []).map((x: any) => { const c = classify(x.title, Boolean(x.url)); return { ...x, priority_suggested: c.priority, category: c.category, rule_hit: c.rule, suggested_by: RULE_SET }; });
  const list = groupEvents(raw).map((x: any) => ({ ...x, published_vn: vnStamp(new Date(x.published_at)), sources: x.sources.map((s: any) => ({ ...s, published_vn: vnStamp(new Date(s.published_at)) })) }));
  const count = (k: string) => list.reduce((a: Record<string, number>, x: any) => ({ ...a, [x[k]]: (a[x[k]] ?? 0) + 1 }), {});
  const report = {
    kind: "INVSTOCK_INTEL_DISCLOSURE_RUN_SUMMARY", version: 1, run_id: runId, trigger: opts.trigger,
    generated_at: new Date().toISOString(), window_vn: { from: opts.from, to: opts.to }, tickers: TICKERS, status,
    note: `Mức P0–P3 là GỢI Ý CỦA MÁY theo luật ${RULE_SET} (chuẩn pilot 16/12), chưa được Research hay Founder đánh giá. Tin trang doanh nghiệp chỉ có ngày (giờ ghi 00:00). Tin trùng giữa các nguồn được gộp thành một tin, giữ link mọi nguồn trong "sources".`,
    sources: sources.map(({ source, label, ok, error, http_status, parsed, in_window, note, coverage, by_ticker }) => ({ source, label, ok, error, http_status, parsed, in_window, note: note ?? null, coverage: coverage ?? null, by_ticker: by_ticker ?? null })),
    counts: { events_in_window: list.length, source_rows_in_window: raw.length, new_rows_this_run: inserted.length, by_ticker: count("ticker"), by_priority: count("priority_suggested") },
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
  if (req.method === "OPTIONS") return new Response("ok", { headers: { ...cors, "Access-Control-Allow-Headers": `${cors["Access-Control-Allow-Headers"]}, x-cron-key, x-fs-key` } });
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
    let fsKey = false;
    const fk = req.headers.get("x-fs-key");
    if (action === "fs_fetch" && fk) {
      const { data } = await db.rpc("service_key_ok", { p_name: "fs_fetch", p_key: fk });
      fsKey = data === true;
    }
    if (!cron && !fsKey) actor = await requireAdmin(req, svc);

    if (action === "fs_fetch") {
      const ticker = String(body.ticker ?? "").toUpperCase();
      if (!HOSE_ID[ticker]) throw new HttpError(400, "invalid_ticker");
      const newsId = String(body.news_id ?? "");
      if (!/^\d{5,9}$/.test(newsId)) throw new HttpError(400, "invalid_news_id");
      const fileName = String(body.file_name ?? "");
      if (!/^[\w .,()\-]+\.pdf$/i.test(fileName)) throw new HttpError(400, "invalid_file_name");
      const periodEnd = isoDay(body.period_end);
      if (!periodEnd) throw new HttpError(400, "invalid_period_end");
      // Tin trên HOSE: lấy ngày đăng và kiểm file thuộc đúng tin, đúng mã.
      const n = await get(`https://api.hsx.vn/n/api/v1/1/news/${newsId}`);
      const news = n.status === 200 ? JSON.parse(n.text)?.data : null;
      if (!news || news.code !== ticker) throw new HttpError(409, "news_not_found_or_wrong_ticker");
      const f = await get(`https://api.hsx.vn/m/api/v1/1/mediafiles/1/${newsId}?pageIndex=1&pageSize=50&year=0`);
      const files = f.status === 200 ? (JSON.parse(f.text)?.data?.list ?? []) as any[] : [];
      const meta = files.find((x) => x.fileName === fileName);
      if (!meta) throw new HttpError(409, "file_not_in_news");
      const url = `https://www.hsx.vn/Uploads/UploadDocuments/${newsId}/${encodeURIComponent(fileName)}`;
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 90000);
      let bytes: Uint8Array;
      try {
        const r = await fetch(url, { headers: { "User-Agent": UA, "Accept": "application/pdf,*/*" }, signal: ctl.signal });
        bytes = new Uint8Array(await r.arrayBuffer());
        if (r.status !== 200) throw new HttpError(502, `pdf_http_${r.status}`);
      } finally { clearTimeout(tm); }
      if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") throw new HttpError(502, "not_a_pdf");
      const sha = await sha256Hex(bytes);
      const postedAt = new Date(Number(meta.createdDate ?? news.createdDate) * 1000);
      const disclosed = vnDate(postedAt);
      const row = { ticker, period_label: String(body.period_label ?? "").slice(0, 20), period_end: periodEnd, statement: String(body.statement ?? "BCTC").slice(0, 80),
        source_page_url: `https://www.hsx.vn/tin-tuc/${slug(String(news.title ?? ticker))}/${newsId}`, pdf_url: url, pdf_sha256: sha, pdf_bytes: bytes.length,
        disclosed_on: disclosed, extraction_mode: "claude_session",
        mode_reason: "Nguồn HOSE (Founder cho phép 22/12 vì trang doanh nghiệp chặn máy chủ). BCTC ngân hàng là bản quét, bảng và thuyết minh đổi bố cục theo kỳ: trích theo đợt bằng phiên Claude; code tải file, tính SHA-256, chạy bộ kiểm và ghi stage.",
        status: "fetched", missing_reason: null };
      const { data: ex } = await db.from("lib_fs_documents").select("doc_id").eq("pdf_sha256", sha).eq("status", "fetched").maybeSingle();
      let docId = ex?.doc_id ?? null;
      if (!docId) {
        const { data: ins, error } = await db.from("lib_fs_documents").insert(row).select("doc_id").single();
        if (error) throw error;
        docId = ins.doc_id;
      }
      if (body.download === true) return new Response(bytes as BodyInit, { headers: { ...cors, "Content-Type": "application/pdf", "x-pdf-sha256": sha, "x-doc-id": String(docId), "x-disclosed-on": disclosed, "Cache-Control": "no-store" } });
      return json({ success: true, doc_id: docId, sha256: sha, bytes: bytes.length, disclosed_on: disclosed, posted_at: postedAt.toISOString(), pdf_url: url, source_page_url: row.source_page_url });
    }

    if (action === "run") {
      const today = vnDate(new Date());
      const days = Math.max(1, Math.min(14, Number(body.days ?? 2) || 2));
      const to = isoDay(body.to) ?? today;
      const asked = isoDay(body.from) ?? vnDate(new Date(new Date(`${to}T00:00:00Z`).getTime() - (days - 1) * 86400e3));
      if (asked > to) throw new HttpError(400, "invalid_window");
      const back4 = vnDate(new Date(new Date(`${to}T00:00:00Z`).getTime() - 4 * 86400e3));
      const from = asked < back4 ? asked : back4;
      const trigger = !cron || body.trigger === "manual" ? "manual" : "cron";
      return json({ success: true, ...(await run(db, { from, to, trigger, actor })) });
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
      const rescored = (items ?? []).map((x: any) => { const c = classify(x.title, Boolean(x.url)); return { ...x, priority_suggested: c.priority, category: c.category, rule_hit: c.rule, suggested_by: RULE_SET }; });
      return json({ success: true, from, to, items: groupEvents(rescored), rule_set: RULE_SET, last_run: (runs ?? [])[0] ?? null, alerts: alerts(runs ?? []), daily_enabled: daily === true }, 200, { "Cache-Control": "no-store" });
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
