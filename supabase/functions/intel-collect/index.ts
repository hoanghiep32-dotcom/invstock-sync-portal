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
// POST { action: "daily", on: boolean, reason }  chỉ Founder: bật/tắt chạy hằng ngày (18:30 giờ VN, thứ Hai–thứ Sáu)
// Bước 12 (24/12/2026, Founder duyệt bật Intelligence hằng ngày): thêm SSI, TCB, VIX; mode "since_last_success" lấy cửa sổ từ lần chạy
//      thành công trước (HOSE đọc được) đến hôm nay, vẫn lùi ít nhất 4 ngày để không sót tin cuối tuần (khóa source+url chống trùng).
//      Nguồn chỉ kiểm truy cập (HNX, UBCKNN, trang cổ đông chưa có bộ đọc) lỗi thì ghi lại nhưng không làm lần chạy thành "partial".
// Lệnh 13b (24/12/2026): tờ dữ liệu hằng ngày cho Research (ChatGPT chấm tác động). 17:30 giờ VN, thứ Hai–thứ Sáu, lịch tạo ở trạng thái TẮT.
// POST { action: "sheet", trigger? }   admin, hoặc header x-cron-key: thu tin (như "run"), kiểm VSDC, lấy giá đóng cửa và khối lượng,
//      rồi ghi INTEL_DAILY_SHEET_<ngày>_sheetNNNN.json vào 04_SYNC_REPORTS. Chỉ tiêu đề, ngày, link, tóm tắt ngắn; không chép toàn văn.
// POST { action: "sheet_daily", on, reason }  chỉ Founder: bật/tắt lịch xuất tờ dữ liệu.
import { cors, json, serviceClient, requireAdmin, requireFounder, HttpError, sha256Hex } from "../_shared/common.ts";
import { classify, groupEvents, RULE_SET } from "./rules.ts";

const TICKERS = ["FPT", "KOS", "MBB", "NVL", "PNJ", "SSI", "TCB", "VIX"];
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";
const TIMEOUT = 20000;
const VN = 7 * 3600 * 1000;

type Item = { ticker: string; source: string; source_item_id: string | null; title: string; published_at: string; url: string };
type SourceResult = { source: string; label: string; ok: boolean; error: string | null; http_status: number | null; parsed: number; in_window: number; note?: string; probe_only?: boolean;
  coverage?: { oldest_vn: string | null; newest_vn: string | null; covers_window: boolean; pages: number; all_tickers_in_window: number }; by_ticker?: Record<string, number> };
// Mã chứng khoán trên HOSE (relatedId) để đọc mục Báo cáo tài chính.
const HOSE_ID: Record<string, number> = { FPT: 2129, KOS: 2223, MBB: 2481, NVL: 2219, PNJ: 2310, SSI: 2204, TCB: 2779, VIX: 3090 };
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
        // HOSE lưu giờ Việt Nam dưới dạng số giây như thể là UTC (publishFrom luôn rơi đúng 00:00 UTC): trừ 7 giờ để ra UTC thật.
        const ts = Number(x.postedDate) * 1000 - VN;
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
        const at = new Date(Number(x.createdDate) * 1000 - VN); // giờ Việt Nam lưu như UTC, xem hose()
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
  const r: SourceResult = { source, label, ok: false, error: null, http_status: null, parsed: 0, in_window: 0, note, probe_only: true };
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

async function run(db: any, opts: { from: string; to: string; trigger: "manual" | "cron"; actor: string | null; basis?: Record<string, unknown> }) {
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
    probe("IR_TCB", "Trang quan hệ cổ đông TCB", "https://techcombank.com/nha-dau-tu/cong-bo-thong-tin", "Danh sách tin nạp bằng JavaScript, chưa có bộ đọc; chỉ kiểm truy cập. Tin TCB vẫn có qua HOSE."),
    probe("IR_SSI", "Trang quan hệ cổ đông SSI", "https://www.ssi.com.vn/quan-he-nha-dau-tu/cong-bo-thong-tin", "Trang SSI chặn máy chủ (Security Check); chỉ kiểm truy cập. Tin SSI vẫn có qua HOSE."),
    probe("IR_VIX", "Trang quan hệ cổ đông VIX", "https://vixs.vn/quan-he-co-dong", "Trang chưa có danh sách tin đọc được; chỉ kiểm truy cập. Tin VIX vẫn có qua HOSE."),
    probe("HNX", "HNX – công bố thông tin", "https://www.hnx.vn/vi-vn/cong-bo-thong-tin.html", "Cả 8 mã niêm yết trên HOSE, HNX không đăng tin của các mã này; chỉ kiểm truy cập."),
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
  // Trạng thái lần chạy chỉ tính các nguồn có bộ đọc; nguồn chỉ kiểm truy cập lỗi thì ghi vào probe_errors, không chặn lần chạy.
  const core = sources.filter((s) => !s.probe_only);
  const failed = core.filter((s) => !s.ok).length;
  const status = failed === 0 ? "ok" : core.some((s) => s.ok) ? "partial" : "failed";
  const probeErrors = sources.filter((s) => s.probe_only && !s.ok).map((s) => ({ source: s.source, error: s.error }));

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
    generated_at: new Date().toISOString(), window_vn: { from: opts.from, to: opts.to }, window_basis: opts.basis ?? null, tickers: TICKERS, status,
    items_new: inserted.length, probe_errors: probeErrors,
    policy: "Chỉ Admin xem; không tự đăng ra ngoài; không chấm tác động; không đổi số liệu, Registry, FV, MOS hay bảng điểm.",
    note: `Mức P0–P3 là GỢI Ý CỦA MÁY theo luật ${RULE_SET} (chuẩn pilot 16/12), chưa được Research hay Founder đánh giá. Tin trang doanh nghiệp chỉ có ngày (giờ ghi 00:00). Tin trùng giữa các nguồn được gộp thành một tin, giữ link mọi nguồn trong "sources".`,
    sources: sources.map(({ source, label, ok, error, http_status, parsed, in_window, note, coverage, by_ticker, probe_only }) => ({ source, label, ok, error, http_status, parsed, in_window, probe_only: probe_only === true, note: note ?? null, coverage: coverage ?? null, by_ticker: by_ticker ?? null })),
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
  return { run_id: runId, status, window: { from: opts.from, to: opts.to }, window_basis: opts.basis ?? null, items_seen: all.length, items_new: inserted.length, report_file: oe ? null : fileName, probe_errors: probeErrors, sources };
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
    if (!s.ok && s.probe_only) continue; // nguồn chỉ kiểm truy cập: lỗi đã ghi trong lần chạy, không báo động
    if (!s.ok) { out.push({ source: s.source, level: "error", message: `${s.label}: lỗi ${s.error ?? ""} ở lần chạy ${last.run_id}` }); continue; }
    if (s.probe_only || s.source === "HNX" || s.source === "UBCKNN" || s.source === "IR_MBB") continue;
    if (days.length >= 2 && days.slice(0, 2).every((d) => (byDay.get(d).sources ?? []).some((x: SourceResult) => x.source === s.source && x.ok && x.in_window === 0)))
      out.push({ source: s.source, level: "zero_2d", message: `${s.label}: 0 tin trong 2 ngày chạy liền (${days[1]}, ${days[0]})` });
  }
  return out;
}

const isoDay = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

// Cửa sổ "từ lần chạy thành công trước đến hôm nay" (tối đa 14 ngày), luôn lùi ít nhất 4 ngày.
async function sinceLastSuccess(db: any, to: string) {
  const { data: prev } = await db.from("intel_collect_runs").select("run_id,started_at,window_to,status,sources")
    .in("status", ["ok", "partial"]).not("finished_at", "is", null).order("run_id", { ascending: false }).limit(50);
  const last = (prev ?? []).find((x: any) => ((x.sources ?? []) as SourceResult[]).some((s) => s.source === "HOSE" && s.ok));
  const cap = vnDate(new Date(new Date(`${to}T00:00:00Z`).getTime() - 13 * 86400e3));
  const since = last ? vnDate(new Date(last.started_at)) : null;
  const asked = since && since > cap ? since : cap;
  const back4 = vnDate(new Date(new Date(`${to}T00:00:00Z`).getTime() - 4 * 86400e3));
  return { from: asked < back4 ? asked : back4, basis: { mode: "since_last_success", last_success_run_id: last?.run_id ?? null,
    last_success_started_vn: last ? vnStamp(new Date(last.started_at)) : null, capped_14_days: !since || since < cap, min_lookback_days: 4 } };
}

/* ---------- Tờ dữ liệu hằng ngày (lệnh 13b) ---------- */
const CATEGORY_VI: Record<string, string> = { NIEM_YET: "Niêm yết", PHAP_LY: "Pháp lý", TRAI_PHIEU: "Trái phiếu", BCTC: "Báo cáo tài chính",
  SAP_NHAP: "Sáp nhập, quyền kiểm soát", VON_CO_TUC: "Vốn, cổ tức", DHDCD: "Đại hội cổ đông", NHAN_SU: "Nhân sự", DAU_TU_THOAI_VON: "Đầu tư, thoái vốn",
  GIAO_DICH_NOI_BO: "Giao dịch nội bộ, cổ đông lớn", GIAO_DICH_LIEN_QUAN: "Giao dịch bên liên quan", QUAN_TRI: "Quản trị, HĐQT", KHAC: "Thủ tục, khác" };

// Giá đóng cửa: phiên đã lưu (market-prices, VNDirect đối chiếu Vietcap). Sau 15:30 ngày làm việc mà phiên hôm nay chưa lưu
// (lịch giá chạy 18:00) thì đọc trực tiếp VNDirect, ghi rõ "chưa lưu, chưa đối chiếu". Không ghi vào bảng giá.
async function prices(db: any, tickers: string[]) {
  const today = vnDate(new Date());
  const now = new Date(Date.now() + VN);
  const afterClose = now.getUTCHours() * 60 + now.getUTCMinutes() >= 15 * 60 + 30;
  const weekday = now.getUTCDay() >= 1 && now.getUTCDay() <= 5;
  const out: Record<string, unknown> = {};
  const status: SourceResult[] = [];
  const { data } = await db.from("daily_price_bars").select("ticker,trade_date,close,volume,value_traded,is_verified,provider_key")
    .in("ticker", tickers).gte("trade_date", vnDate(new Date(Date.now() - 14 * 86400e3))).order("trade_date", { ascending: false });
  for (const t of tickers) {
    const bars = (data ?? []).filter((b: any) => b.ticker === t);
    const last = bars[0] ?? null, prev = bars[1] ?? null;
    let row: any = last ? { trade_date: last.trade_date, close: Number(last.close), volume: Number(last.volume), value_traded: last.value_traded == null ? null : Number(last.value_traded),
      change_pct: prev ? Math.round((Number(last.close) / Number(prev.close) - 1) * 10000) / 100 : null, source: last.provider_key, stored: true, verified: last.is_verified === true } : null;
    const r: SourceResult = { source: `PRICE_${t}`, label: `Giá đóng cửa ${t}`, ok: Boolean(row), error: row ? null : "no_stored_bar", http_status: null, parsed: bars.length, in_window: row ? 1 : 0 };
    if ((!row || row.trade_date < today) && weekday && afterClose) {
      try {
        const res = await get(`https://api-finfo.vndirect.com.vn/v4/stock_prices?sort=date&q=code:${t}&size=3&page=1`);
        r.http_status = res.status;
        if (res.status !== 200) throw new Error(`http_${res.status}`);
        const live = (JSON.parse(res.text)?.data ?? []).find((x: any) => x.code === t && x.date === today);
        if (live) {
          const close = Math.round(Number(live.close) * 1000);
          row = { trade_date: today, close, volume: Math.round(Number(live.nmVolume) || 0), value_traded: Number(live.nmValue) || null,
            change_pct: row ? Math.round((close / row.close - 1) * 10000) / 100 : null, source: "vndirect_public", stored: false, verified: false };
          r.ok = true; r.error = null; r.note = "Phiên hôm nay đọc trực tiếp VNDirect, chưa lưu và chưa đối chiếu (lịch giá lưu lúc 18:00).";
        } else if (row) r.note = `Chưa có phiên ${today}; dùng phiên đã lưu gần nhất ${row.trade_date}.`;
      } catch (e) { r.note = `Không đọc được VNDirect (${errText(e)}); dùng phiên đã lưu gần nhất.`; }
    }
    out[t] = row;
    status.push(r);
  }
  return { prices: out, status };
}

async function sheet(db: any, opts: { trigger: "manual" | "cron"; actor: string | null }) {
  const { data: set } = await db.from("intel_settings").select("daily_tickers").eq("id", 1).single();
  const tickers: string[] = (set?.daily_tickers ?? ["MBB", "TCB", "PNJ", "FPT", "NVL"]).filter((t: string) => TICKERS.includes(t));
  const { data: lastSheet } = await db.from("intel_daily_sheets").select("sheet_id,mark_to").in("status", ["ok", "partial"]).order("sheet_id", { ascending: false }).limit(1).maybeSingle();
  const markTo = new Date();
  const markFrom = lastSheet?.mark_to ? new Date(lastSheet.mark_to) : new Date(markTo.getTime() - 4 * 86400e3);
  const { data: row, error } = await db.from("intel_daily_sheets").insert({ trigger: opts.trigger, actor: opts.actor, tickers, mark_from: markFrom.toISOString(), mark_to: markTo.toISOString() })
    .select("sheet_id").single();
  if (error) throw error;
  const sheetId = row.sheet_id as number;
  try {
    // 1) Thu tin như lượt hằng ngày (HOSE, BCTC HOSE, trang IR; HNX, UBCKNN chỉ kiểm truy cập), rồi kiểm VSDC.
    const to = vnDate(markTo);
    const w = await sinceLastSuccess(db, to);
    const collected = await run(db, { from: w.from, to, trigger: opts.trigger, actor: opts.actor, basis: { ...w.basis, for_sheet: sheetId } });
    const vsdc = await probe("VSDC", "VSDC – Tổng công ty Lưu ký và Bù trừ", "https://vsd.vn/vi/tin-thi-truong", "Chỉ kiểm truy cập; chưa có bộ đọc tin theo mã.");
    // 2) Công bố mới từ mốc trước: tin đăng hoặc tin máy mới thấy sau mốc.
    const cols = "disclosure_id,ticker,source,title,published_at,url,category,priority_suggested,fetched_at";
    const [byPub, byFetch] = await Promise.all([
      db.from("intel_disclosures").select(cols).in("ticker", tickers).gt("published_at", markFrom.toISOString()).lte("published_at", markTo.toISOString()).limit(1000),
      // Tin đăng muộn (trang IR chỉ có ngày): máy mới thấy sau mốc, ngày đăng trong vòng 3 ngày trước mốc.
      db.from("intel_disclosures").select(cols).in("ticker", tickers).gt("fetched_at", markFrom.toISOString())
        .gt("published_at", new Date(markFrom.getTime() - 3 * 86400e3).toISOString()).limit(1000),
    ]);
    if (byPub.error) throw byPub.error;
    if (byFetch.error) throw byFetch.error;
    const seen = new Map<number, any>();
    for (const x of [...(byPub.data ?? []), ...(byFetch.data ?? [])]) seen.set(x.disclosure_id, x);
    const rescored = [...seen.values()].map((x: any) => { const c = classify(x.title, Boolean(x.url)); return { ...x, category: c.category, priority_suggested: c.priority, rule_hit: c.rule }; });
    const grouped = groupEvents(rescored);
    const disclosures = Object.fromEntries(tickers.map((t) => [t, grouped.filter((x: any) => x.ticker === t).map((x: any) => ({
      title: x.title, published_vn: vnStamp(new Date(x.published_at)), date_vn: vnDate(new Date(x.published_at)),
      links: x.sources.map((s: any) => ({ source: s.source, url: s.url })),
      short_summary: `${CATEGORY_VI[x.category] ?? x.category} (phân loại theo tiêu đề)`,
      machine_hint: { category: x.category, priority: x.priority_suggested, rule_set: RULE_SET, note: "Gợi ý của máy, không phải chấm tác động" },
    }))]));
    // 3) Giá đóng cửa và khối lượng.
    const px = await prices(db, tickers);
    // 4) Trạng thái nguồn.
    const relevant = (s: SourceResult) => !/^IR_/.test(s.source) || tickers.includes(s.source.slice(3));
    const srcOut = [...collected.sources.filter(relevant), vsdc, ...px.status].map((s: SourceResult) => ({ source: s.source, label: s.label, ok: s.ok, error: s.error, http_status: s.http_status,
      probe_only: s.probe_only === true, note: s.note ?? null,
      by_ticker: s.by_ticker ? Object.fromEntries(tickers.map((t) => [t, s.by_ticker![t] ?? 0])) : null }));
    const core = srcOut.filter((s) => !s.probe_only);
    const status = core.every((s) => s.ok) ? "ok" : core.some((s) => s.ok) ? "partial" : "failed";
    const counts = { tickers: tickers.length, disclosures_new: Object.values(disclosures).reduce((a: number, l: any) => a + l.length, 0),
      by_ticker: Object.fromEntries(tickers.map((t) => [t, (disclosures[t] as any[]).length])), prices: Object.values(px.prices).filter(Boolean).length };
    const date = vnDate(markTo);
    const report = {
      kind: "INVSTOCK_INTEL_DAILY_SHEET", version: 1, sheet_id: sheetId, trigger: opts.trigger, generated_at: markTo.toISOString(), date_vn: date,
      mark: { from_utc: markFrom.toISOString(), to_utc: markTo.toISOString(), from_vn: vnStamp(markFrom), to_vn: vnStamp(markTo),
        basis: lastSheet ? `lần xuất tờ thành công trước (#${lastSheet.sheet_id})` : "chưa có tờ trước: lùi 4 ngày" },
      tickers, status, collect_run_id: collected.run_id,
      policy: "Tờ dữ liệu cho Research chấm tác động. Chỉ tiêu đề, ngày, link, tóm tắt ngắn; không chép toàn văn. Giá là giá đóng cửa đã lưu (hoặc ghi rõ nếu đọc trực tiếp). Website không chấm tác động, không đổi số liệu, Registry, FV, MOS hay bảng điểm.",
      counts, per_ticker: Object.fromEntries(tickers.map((t) => [t, { price: px.prices[t] ?? null, disclosures: disclosures[t] }])),
      sources: srcOut,
    };
    const text = JSON.stringify(report, null, 2);
    const bytes = new TextEncoder().encode(text);
    const sha = await sha256Hex(bytes);
    const fileName = `INTEL_DAILY_SHEET_${date}_sheet${String(sheetId).padStart(4, "0")}.json`;
    const { error: oe } = await db.from("lib_registry_outbox").insert({ folder: "reports", file_name: fileName, mime: "application/json", body_text: text, sha256: sha, bytes: bytes.length });
    await db.from("intel_daily_sheets").update({ finished_at: new Date().toISOString(), collect_run_id: collected.run_id, status: oe ? "failed" : status, sources: srcOut, counts,
      file_name: oe ? null : fileName, sha256: oe ? null : sha, error: oe ? `outbox:${oe.message}` : null }).eq("sheet_id", sheetId);
    return { sheet_id: sheetId, status: oe ? "failed" : status, file_name: oe ? null : fileName, sha256: sha, counts, mark: report.mark, sources: srcOut };
  } catch (e) {
    await db.from("intel_daily_sheets").update({ finished_at: new Date().toISOString(), status: "failed", error: errText(e) }).eq("sheet_id", sheetId);
    throw e;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: { ...cors, "Access-Control-Allow-Headers": `${cors["Access-Control-Allow-Headers"]}, x-cron-key` } });
  const svc = serviceClient();
  const db = svc.schema("invstock");
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? "");
    let actor: string | null = null, cron = false;
    const key = req.headers.get("x-cron-key");
    if ((action === "run" || action === "sheet") && key) {
      const { data } = await db.rpc("service_key_ok", { p_name: "intel_scan_cron", p_key: key });
      cron = data === true;
    }
    if (!cron) actor = await requireAdmin(req, svc);

    if (action === "run") {
      const today = vnDate(new Date());
      const days = Math.max(1, Math.min(14, Number(body.days ?? 2) || 2));
      const to = isoDay(body.to) ?? today;
      let asked = isoDay(body.from) ?? vnDate(new Date(new Date(`${to}T00:00:00Z`).getTime() - (days - 1) * 86400e3));
      let basis: Record<string, unknown> = { mode: isoDay(body.from) ? "from_to" : "days", days };
      if (body.mode === "since_last_success" && !isoDay(body.from)) {
        const w = await sinceLastSuccess(db, to);
        asked = w.from; basis = w.basis;
      }
      const back4 = vnDate(new Date(new Date(`${to}T00:00:00Z`).getTime() - 4 * 86400e3));
      const from = asked < back4 ? asked : back4;
      const trigger = !cron || body.trigger === "manual" ? "manual" : "cron";
      return json({ success: true, ...(await run(db, { from, to, trigger, actor, basis: { ...basis, min_lookback_days: 4 } })) });
    }
    if (action === "sheet") {
      const trigger = !cron || body.trigger === "manual" ? "manual" : "cron";
      return json({ success: true, ...(await sheet(db, { trigger, actor })) });
    }
    if (action === "sheet_daily") {
      const founder = await requireFounder(req, svc);
      const reason = String(body.reason ?? "").trim().slice(0, 300);
      if (!reason) throw new HttpError(400, "reason_required");
      const { data, error } = await db.rpc("intel_sheet_set_daily", { p_on: body.on === true, p_actor: founder, p_reason: reason });
      if (error) throw new HttpError(String(error.message).includes("not_founder") ? 403 : 400, String(error.message));
      return json({ success: true, ...data });
    }
    if (action === "sheets") {
      const { data: sheets, error } = await db.from("intel_daily_sheets").select("sheet_id,started_at,finished_at,trigger,tickers,mark_from,mark_to,collect_run_id,status,counts,file_name,sha256,error,sources")
        .order("sheet_id", { ascending: false }).limit(20);
      if (error) throw error;
      const { data: on } = await db.rpc("intel_sheet_daily_enabled");
      const { data: missing } = await db.rpc("intel_daily_missing");
      return json({ success: true, sheets, sheet_daily_enabled: on === true, daily_missing: missing }, 200, { "Cache-Control": "no-store" });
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
