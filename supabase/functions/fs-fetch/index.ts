// fs-fetch (22/12/2026, lệnh Founder bước 3 mục 2): máy chủ tự tải PDF báo cáo tài chính từ HOSE vào kho lưu trữ riêng
// "fs-documents" (không công khai) trên Supabase, ghi SHA-256 và sổ tài liệu invstock.lib_fs_documents (status "fetched").
// Không tạo khóa mới: lượt gọi từ máy chủ dùng đúng khóa intel_scan_cron đã có (header x-cron-key, kiểm bằng service_key_ok);
// lượt bấm tay cần tài khoản Founder. Không có lịch chạy hằng ngày.
//
// POST { action: "fetch", tickers?: string[], year?: number, statement?: "consolidated" | "all", max?: 1..4, news_ids?: number[] }
//      Đọc mục Báo cáo tài chính của từng mã trên HOSE (api.hsx.vn mediafiles/5/{relatedId}), tải file chưa có trong sổ,
//      tính SHA-256 trên đúng các byte đã tải, lưu vào fs-documents/{MÃ}/{tin}/{tên file}, rồi ghi một dòng sổ tài liệu.
//      Mặc định chỉ lấy BCTC hợp nhất; mỗi lượt tải tối đa `max` file để không quá thời gian chạy.
// POST { action: "probe", tickers, year, period: "03.2026" }  (lệnh Founder 20, 28/12/2026) CHỈ ĐỌC: liệt kê tin BCTC đúng kỳ trên HOSE,
//      tải từng PDF vào bộ nhớ, trả mã tin, tên file, số byte, SHA-256, số trang ước tính, có hợp nhất hay không. Không lưu kho,
//      không ghi sổ tài liệu, không ghi bảng nào. Mã chỉ dùng cho probe nằm trong PROBE_ID (không thuộc lượt fetch mặc định).
// POST { action: "list" }                          Founder: các file trong sổ có bản lưu trong kho.
// POST { action: "signed_url", doc_id, ttl? }      khóa máy chủ hoặc Founder: link đọc ngắn hạn (60–900 giây) cho phiên trích.
//      Link chỉ trả trong phản hồi, không ghi vào bảng nào; đọc xong phải đối chiếu SHA-256 với sổ.
import { cors, json, serviceClient, requireFounder, HttpError, sha256Hex } from "../_shared/common.ts";

const BUCKET = "fs-documents";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";
// TCB 2779 thêm 23/12/2026 (lệnh Founder bước 6), lấy từ api.hsx.vn/l/api/v1/1/securities/stock?code=TCB.
// HPG 2458, MSN 2462 thêm 27/12/2026 (lệnh Founder 18), cùng nguồn.
const HOSE_ID: Record<string, number> = { FPT: 2129, HPG: 2458, KOS: 2223, MBB: 2481, MSN: 2462, NVL: 2219, PNJ: 2310, TCB: 2779 };
// Chỉ cho probe (lệnh 20): SSI 2204, VIX 3090 từ api.hsx.vn/l/api/v1/1/securities/stock?code=…; chưa tạo thực thể, chưa đăng ký tài liệu.
const PROBE_ID: Record<string, number> = { SSI: 2204, VIX: 3090 };
// Lệnh Founder 24 (28/12/2026): SSI 2204, VIX 3090 được fetch khi gọi đích danh (tickers), không thuộc lượt fetch mặc định.
// VIX không có BCTC hợp nhất trên HOSE: gọi kèm statement "all" và news_ids để chỉ tải đúng tin đã kiểm (SSI 2510039, VIX 2506211).
const EXPLICIT_ID: Record<string, number> = { SSI: 2204, VIX: 3090 };
const FETCH_ID: Record<string, number> = { ...HOSE_ID, ...EXPLICIT_ID };
const MAX_BYTES = 60 * 1024 * 1024;

type MediaFile = { fileName: string; fileType: string; filePath: string; publishDate: number; createdDate?: number; time: string; type: string };

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();

async function fetchWithTimeout(url: string, ms: number, accept: string): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { headers: { "User-Agent": UA, "Accept": accept, "Accept-Language": "vi-VN,vi;q=0.9" }, signal: ctl.signal, redirect: "follow" });
  } finally { clearTimeout(t); }
}

// Kỳ báo cáo từ trường time/type của HOSE: "03.2026"+"Quý" → Q3/2026; "2026"+"Bán niên" → H1/2026; "2026"+"Năm" → FY2026.
function periodOf(f: MediaFile): { label: string; end: string } | null {
  const kind = fold(f.type ?? "");
  const q = /^0?([1-4])\.(\d{4})$/.exec(f.time ?? "");
  if (kind.startsWith("quy") && q) {
    const [n, y] = [Number(q[1]), q[2]];
    return { label: `Q${n}/${y}`, end: `${y}-${["03-31", "06-30", "09-30", "12-31"][n - 1]}` };
  }
  const y = /^(\d{4})$/.exec(f.time ?? "")?.[1];
  if (!y) return null;
  if (kind.startsWith("ban nien")) return { label: `H1/${y}`, end: `${y}-06-30` };
  if (kind.startsWith("nam")) return { label: `FY${y}`, end: `${y}-12-31` };
  return null;
}

// filePath dạng "~/Uploads/UploadDocuments/{tin}/{tên file}" → link staticfile và số tin.
function fileUrl(f: MediaFile): { url: string; newsId: string; name: string } | null {
  const m = /^~\/Uploads\/UploadDocuments\/(\d+)\/([^/]+)$/.exec(f.filePath ?? "");
  if (!m) return null;
  return { url: `https://staticfile.hsx.vn/Uploads/UploadDocuments/${m[1]}/${encodeURIComponent(m[2])}`, newsId: m[1], name: m[2] };
}

const vnDay = (unix: number) => new Date(unix * 1000 + 7 * 3600e3).toISOString().slice(0, 10);
// Ngày công bố = ngày HOSE tạo file (createdDate, giờ UTC thật → đổi sang ngày VN). publishDate của danh sách mediafiles là
// ngày đầu kỳ (vd. 01/07 cho BCTC quý III), không phải ngày đăng: chỉ dùng khi thiếu createdDate. Sửa 23/12/2026 (lệnh Founder bước 7).
const disclosedDay = (f: MediaFile) => vnDay(Number.isFinite(f.createdDate) && (f.createdDate as number) > 0 ? f.createdDate as number : f.publishDate);

async function doFetch(db: any, svc: any, body: any, actor: string) {
  const tickers = (Array.isArray(body.tickers) && body.tickers.length ? body.tickers : Object.keys(HOSE_ID)).map((t: unknown) => String(t).toUpperCase());
  for (const t of tickers) if (!FETCH_ID[t]) throw new HttpError(400, `unknown_ticker:${t}`);
  // Tùy chọn: chỉ tải các tin HOSE có số trong news_ids (bỏ qua mọi file khác của mã).
  const newsIds = Array.isArray(body.news_ids) && body.news_ids.length ? new Set<string>(body.news_ids.map((n: unknown) => String(n))) : null;
  if (newsIds && [...newsIds].some((n) => !/^\d+$/.test(n))) throw new HttpError(400, "invalid_news_ids");
  const year = Number(body.year ?? new Date(Date.now() + 7 * 3600e3).getUTCFullYear());
  if (!Number.isInteger(year) || year < 2015 || year > 2100) throw new HttpError(400, "invalid_year");
  const onlyConsolidated = body.statement !== "all";
  const max = Math.max(1, Math.min(4, Number(body.max ?? 2) || 2));

  const { data: known, error: ke } = await db.from("lib_fs_documents").select("doc_id,pdf_url,pdf_sha256,storage_path").not("pdf_url", "is", null);
  if (ke) throw ke;
  const byUrl = new Map<string, any>((known ?? []).map((d: any) => [d.pdf_url, d]));

  const report: any[] = [];
  let downloads = 0;
  for (const t of tickers) {
    const listUrl = `https://api.hsx.vn/m/api/v1/1/mediafiles/5/${FETCH_ID[t]}?pageIndex=1&pageSize=50&year=${year}`;
    let files: MediaFile[] = [];
    try {
      const r = await fetchWithTimeout(listUrl, 20000, "application/json");
      if (!r.ok) { report.push({ ticker: t, error: `hose_list_http_${r.status}` }); continue; }
      files = ((await r.json())?.data?.list ?? []) as MediaFile[];
    } catch (e) { report.push({ ticker: t, error: `hose_list:${(e as Error)?.name === "AbortError" ? "timeout" : String((e as Error)?.message ?? e).slice(0, 120)}` }); continue; }

    for (const f of files) {
      if ((f.fileType ?? "").toLowerCase() !== ".pdf") continue;
      const loc = fileUrl(f), per = periodOf(f);
      if (!loc || !per) { report.push({ ticker: t, file: f.fileName, skipped: "unparsed" }); continue; }
      if (newsIds && !newsIds.has(loc.newsId)) continue;
      const consolidated = /hop nhat/.test(fold(f.fileName));
      if (onlyConsolidated && !consolidated) continue;
      const have = byUrl.get(loc.url);
      if (have?.storage_path) { report.push({ ticker: t, period: per.label, file: loc.name, status: "da_co", doc_id: have.doc_id }); continue; }
      if (downloads >= max) { report.push({ ticker: t, period: per.label, file: loc.name, status: "de_luot_sau" }); continue; }
      downloads++;

      let bytes: Uint8Array;
      try {
        const r = await fetchWithTimeout(loc.url, 60000, "application/pdf,*/*;q=0.8");
        if (!r.ok) { report.push({ ticker: t, period: per.label, file: loc.name, error: `pdf_http_${r.status}` }); continue; }
        bytes = new Uint8Array(await r.arrayBuffer());
      } catch (e) { report.push({ ticker: t, period: per.label, file: loc.name, error: `pdf:${(e as Error)?.name === "AbortError" ? "timeout" : "fetch_failed"}` }); continue; }
      const head = new TextDecoder().decode(bytes.slice(0, 5));
      if (head !== "%PDF-") { report.push({ ticker: t, period: per.label, file: loc.name, error: "not_pdf" }); continue; }
      if (bytes.length > MAX_BYTES) { report.push({ ticker: t, period: per.label, file: loc.name, error: "too_large" }); continue; }
      const sha = await sha256Hex(bytes);
      if (have && have.pdf_sha256 && have.pdf_sha256 !== sha) {
        // Sổ đã ghi file này với mã băm khác: không ghi đè, chỉ báo.
        report.push({ ticker: t, period: per.label, file: loc.name, error: "sha_differs_from_register", doc_id: have.doc_id, sha256: sha });
        continue;
      }
      const path = `${t}/${loc.newsId}/${sha.slice(0, 16)}.pdf`;
      const up = await svc.storage.from(BUCKET).upload(path, bytes, { contentType: "application/pdf", upsert: false });
      if (up.error && !/exists|duplicate/i.test(String(up.error.message))) { report.push({ ticker: t, period: per.label, file: loc.name, error: `storage:${String(up.error.message).slice(0, 120)}` }); continue; }

      const { data: rec, error: re } = await db.rpc("lib_fs_record_fetch", {
        p_ticker: t, p_period_label: per.label, p_period_end: per.end, p_statement: consolidated ? "BCTC hợp nhất" : "BCTC riêng lẻ",
        p_source_page_url: `https://api.hsx.vn/n/api/v1/1/news/${loc.newsId}`, p_pdf_url: loc.url, p_sha256: sha, p_bytes: bytes.length,
        p_disclosed_on: disclosedDay(f), p_storage_path: path, p_file_name: loc.name, p_actor: actor,
      });
      if (re) { report.push({ ticker: t, period: per.label, file: loc.name, error: `record:${String(re.message).slice(0, 120)}`, sha256: sha }); continue; }
      report.push({ ticker: t, period: per.label, file: loc.name, status: rec?.status ?? "fetched", doc_id: rec?.doc_id, sha256: sha, bytes: bytes.length });
    }
  }
  const { error: le } = await db.from("lib_registry_log").insert({ action: "fs_fetch", object: "test", object_id: `FS_FETCH_${year}`,
    actor: actor === "server" ? null : actor, after: { by: actor, year, tickers, news_ids: newsIds ? [...newsIds] : null, only_consolidated: onlyConsolidated, max, downloads, report } });
  if (le) console.error("fs-fetch-log", le.message);
  return { year, tickers, news_ids: newsIds ? [...newsIds] : null, downloads, report };
}

// Số trang: đọc cây trang bằng pdf-lib (nạp động, chỉ trong probe, để lỗi thư viện không ảnh hưởng fetch/signed_url).
async function pageCount(bytes: Uint8Array): Promise<number | null> {
  try {
    const { PDFDocument } = await import("npm:pdf-lib@1.17.1");
    return (await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })).getPageCount();
  } catch { return null; }
}

async function doProbe(body: any) {
  const ids: Record<string, number> = { ...HOSE_ID, ...PROBE_ID };
  const tickers = (Array.isArray(body.tickers) ? body.tickers : []).map((t: unknown) => String(t).toUpperCase()).slice(0, 4);
  if (!tickers.length) throw new HttpError(400, "tickers_required");
  for (const t of tickers) if (!ids[t]) throw new HttpError(400, `unknown_ticker:${t}`);
  const year = Number(body.year);
  if (!Number.isInteger(year) || year < 2015 || year > 2100) throw new HttpError(400, "invalid_year");
  const period = String(body.period ?? "");
  if (!/^(0[1-4]\.\d{4}|\d{4})$/.test(period)) throw new HttpError(400, "invalid_period");
  const out: any[] = [];
  for (const t of tickers) {
    const r = await fetchWithTimeout(`https://api.hsx.vn/m/api/v1/1/mediafiles/5/${ids[t]}?pageIndex=1&pageSize=50&year=${year}`, 20000, "application/json");
    if (!r.ok) { out.push({ ticker: t, error: `hose_list_http_${r.status}` }); continue; }
    const files = (((await r.json())?.data?.list ?? []) as MediaFile[]).filter((f) => f.time === period && (f.fileType ?? "").toLowerCase() === ".pdf");
    if (!files.length) out.push({ ticker: t, hose_id: ids[t], period, files: 0 });
    for (const f of files.slice(0, 4)) {
      const loc = fileUrl(f);
      if (!loc) { out.push({ ticker: t, file: f.fileName, skipped: "unparsed" }); continue; }
      const p = await fetchWithTimeout(loc.url, 60000, "application/pdf,*/*;q=0.8");
      if (!p.ok) { out.push({ ticker: t, news_id: loc.newsId, file: loc.name, error: `pdf_http_${p.status}` }); continue; }
      const bytes = new Uint8Array(await p.arrayBuffer());
      if (bytes.length > MAX_BYTES) { out.push({ ticker: t, news_id: loc.newsId, file: loc.name, error: "too_large" }); continue; }
      out.push({ ticker: t, hose_id: ids[t], news_id: loc.newsId, file: loc.name, disclosed_on: disclosedDay(f), consolidated: /hop nhat/.test(fold(f.fileName)),
        is_pdf: new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-", bytes: bytes.length, sha256: await sha256Hex(bytes), pages: await pageCount(bytes) });
    }
  }
  return { year, period, read_only: true, report: out };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: { ...cors, "Access-Control-Allow-Headers": `${cors["Access-Control-Allow-Headers"]}, x-cron-key` } });
  const svc = serviceClient();
  const db = svc.schema("invstock");
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? "");
    let actor: string;
    const key = req.headers.get("x-cron-key");
    if (key && (action === "fetch" || action === "signed_url" || action === "probe")) {
      const { data } = await db.rpc("service_key_ok", { p_name: "intel_scan_cron", p_key: key });
      if (data !== true) throw new HttpError(401, "bad_key");
      actor = "server";
    } else {
      actor = await requireFounder(req, svc);
    }

    if (action === "fetch") return json({ success: true, ...(await doFetch(db, svc, body, actor)) });
    if (action === "probe") return json({ success: true, ...(await doProbe(body)) }, 200, { "Cache-Control": "no-store" });
    if (action === "list") {
      const { data, error } = await db.from("lib_fs_documents")
        .select("doc_id,ticker,period_label,period_end,statement,source_page_url,hose_news_id,pdf_sha256,pdf_bytes,pdf_pages,disclosed_on,status,storage_path,file_name,fetched_at,stage_batch_key")
        .order("doc_id", { ascending: false }).limit(200);
      if (error) throw error;
      return json({ success: true, documents: data }, 200, { "Cache-Control": "no-store" });
    }
    if (action === "signed_url") {
      const id = Number(body.doc_id);
      if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "invalid_doc_id");
      const ttl = Math.max(60, Math.min(900, Number(body.ttl ?? 600) || 600));
      const { data: d, error } = await db.from("lib_fs_documents").select("doc_id,storage_path,pdf_sha256,pdf_bytes").eq("doc_id", id).maybeSingle();
      if (error) throw error;
      if (!d?.storage_path) throw new HttpError(404, "not_in_storage");
      const s = await svc.storage.from(BUCKET).createSignedUrl(d.storage_path, ttl);
      if (s.error) throw new HttpError(500, "sign_failed");
      return json({ success: true, doc_id: id, sha256: d.pdf_sha256, bytes: d.pdf_bytes, expires_in: ttl, url: s.data.signedUrl }, 200, { "Cache-Control": "no-store" });
    }
    throw new HttpError(400, "unknown_action");
  } catch (e) {
    if (e instanceof HttpError) return json({ success: false, error: e.message }, e.status);
    console.error("fs-fetch-error", (e as Error)?.message);
    return json({ success: false, error: "internal_error" }, 500);
  }
});
