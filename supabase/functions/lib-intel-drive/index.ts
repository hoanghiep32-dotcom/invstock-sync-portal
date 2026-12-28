// lib-intel-drive: bộ quét Google Drive Cloud 2 cho InvStock Intelligence (2026-12-17).
//
// Kết nối: tài khoản Google riêng của Cloud 2 cấp quyền một lần qua OAuth (Admin › Intelligence › Cloud 2).
//   Refresh token chỉ nằm trong Supabase Vault (invstock.intel_drive_store_token). ID thư mục gốc do admin nhập, không ghi trong repo.
//   Cần 2 secret của Edge Function: GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET.
//   Redirect URI đăng ký trong Google Cloud = <SUPABASE_URL>/functions/v1/lib-intel-drive
//
// Quy ước giao nhận (Cloud 2, v0.1 phía Core):
//   <gốc>/01_INTELLIGENCE/<MÃ>/.../<thư mục gói>/  chứa READY.json + manifest.json + update.json (+ brief.md, detail.md, CSV…)
//   READY.json = { delivery_key, manifest_sha256 }. Bộ quét kiểm sha256(manifest.json) = manifest_sha256, rồi kiểm từng file
//   trong manifest.files (relative_path, bytes, sha256). Đúng hết mới nhận; mã trong update.json phải trùng thư mục <MÃ>.
//   Mỗi READY (theo id + md5) chỉ xử lý một lần; biên nhận JSON ghi vào <gốc>/02_RECEIPTS.
//   Lịch chạy: <gốc>/00_DATA_INTERFACE/INTELLIGENCE_SCHEDULE_REGISTRY_*.json → invstock.intel_apply_schedule_registry.
//   Trạng thái nội bộ cho Research: <gốc>/04_SYNC_REPORTS/SITE_STATUS_latest.json (xem site_status.ts), ghi khi đổi.
//   Chiều ra (quy ước Cloud 2 bản 1, 22/12/2026): báo cáo → 04_SYNC_REPORTS, phản hồi → 03_ADMIN_FEEDBACK, biên nhận → 02_RECEIPTS.
//   Bản 2 (22/12/2026): bản xuất METRIC_REGISTRY_* và manifest phát hành cũng ghi vào 04_SYNC_REPORTS.
//   Website không ghi file nào vào 00_DATA_INTERFACE ngoài việc chuyển gói đã nhận vào _DA_NHAN.
//   Bản 3 (22/12/2026): gói trong 00 được tự chuyển vào _DA_NHAN khi mọi file trong manifest có biên nhận ACCEPTED (cloud2.ts).
//   _TRUOC_QUY_UOC giữ file trao đổi trước quy ước, bộ quét không đọc.
//   Lệnh 13b (24/12/2026): gói THESIS / DAILY (update.json có package_type) đi qua intel_ingest_v2. Làn thử
//   <gốc>/_SANDBOX/01_INTELLIGENCE/<MÃ>/.../READY.json được nhận như gói sandbox (không bao giờ xuất bản, sự kiện mang tiền tố SANDBOX-).
//   Lệnh 13c (24/12/2026): gói tệp phẳng trong 01_INTELLIGENCE/<MÃ>/ (<MÃ>_<THESIS|DAILY>_<YYYYMMDD>_vNNN.json + .md + _MANIFEST.json),
//   cờ sẵn sàng ready=true trong manifest (xem _shared/intel_flat.ts). THESIS nhập staged, Founder kích hoạt; DAILY chỉ nối nền đã kích hoạt.
//   Gói accepted được chuyển (giữ ID, tên, nội dung) vào 01_INTELLIGENCE/<MÃ>/_DA_NHAN; gói hold / rejected / no_op để nguyên.
//
// GET  ?code&state                     callback OAuth từ Google → lưu token → quay về trang Admin
// POST { action: "status" }            (admin) trạng thái kết nối, biên nhận gần đây, các revision lịch
//      { action: "connect", return_url } (admin) trả URL đăng nhập Google
//      { action: "save_root", root_folder_id } (admin)
//      { action: "disconnect" }        (admin) xóa token khỏi Vault
//      { action: "scan" }              (admin, hoặc lịch pg_cron với header x-cron-key)
//      { action: "inventory" }         (header x-cron-key) kiểm kê Cloud 2, chỉ đọc
//      { action: "moves", batch, group } (header x-cron-key) chuyển một nhóm trong lib_cloud2_moves (xem cloud2.ts)
//      { action: "registry_proposal_pull", package_id, expected } (header x-cron-key, lệnh 20 ngày 28/12/2026) đọc đúng ba tệp
//                                      <package_id>_<ngày>.json/.md/_MANIFEST.json trong 00_DATA_INTERFACE (chỉ đọc, không chuyển, không ghi),
//                                      gửi nguyên văn cho invstock.lib_registry_proposal_intake; database kiểm mã băm so với số Founder ghi trong lệnh.
import { cors, json, serviceClient, requireAdmin, HttpError, sha256Hex } from "../_shared/common.ts";
import { packageOf, packageType, validate, validateV2 } from "../_shared/intel.ts";
import { readZip } from "../../../src/zipRead.js";
import { buildSiteStatus, SITE_STATUS_FILE, SITE_STATUS_KIND } from "./site_status.ts";
import { archiveAccepted, inventory, runMoves, RECEIVED } from "./cloud2.ts";
import { parseFlatName, checkFlatManifest, synthFlat, isProvisional, type FlatName } from "../_shared/intel_flat.ts";

const SCOPE = "openid email https://www.googleapis.com/auth/drive";
const DRIVE = "https://www.googleapis.com/drive/v3";
const FOLDER = "application/vnd.google-apps.folder";
const MAX_PER_SCAN = 5;
const MAX_FOLDERS = 300;
const MAX_BYTES = 5_000_000;
const dec = new TextDecoder();

const selfUrl = () => `${Deno.env.get("SUPABASE_URL")}/functions/v1/lib-intel-drive`;
const oauthEnv = () => ({ id: Deno.env.get("GOOGLE_OAUTH_CLIENT_ID") ?? "", secret: Deno.env.get("GOOGLE_OAUTH_CLIENT_SECRET") ?? "" });
const randomHex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const q = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

function jwtPayload(t: string) {
  try {
    const p = t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(p + "===".slice((p.length + 3) % 4)));
  } catch { return {}; }
}

async function tokenCall(params: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(502, `google_token_${data.error ?? res.status}`);
  return data;
}

/* ---------- Drive ---------- */

class Drive {
  constructor(private token: string) {}
  private async call(url: string, init: RequestInit = {}) {
    const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${this.token}`, ...(init.headers ?? {}) } });
    if (!res.ok) {
      const t = await res.text().catch(() => "");
      throw new HttpError(502, `drive_${res.status}`, t.slice(0, 300));
    }
    return res;
  }
  async list(query: string, fields = "id,name,mimeType,md5Checksum,size,modifiedTime,parents") {
    const out: any[] = [];
    let page = "";
    for (let i = 0; i < 10; i++) {
      const u = new URL(`${DRIVE}/files`);
      u.searchParams.set("q", query);
      u.searchParams.set("fields", `nextPageToken,files(${fields})`);
      u.searchParams.set("pageSize", "200");
      u.searchParams.set("supportsAllDrives", "true");
      u.searchParams.set("includeItemsFromAllDrives", "true");
      if (page) u.searchParams.set("pageToken", page);
      const data = await (await this.call(u.toString())).json();
      out.push(...(data.files ?? []));
      page = data.nextPageToken ?? "";
      if (!page) break;
    }
    return out;
  }
  async meta(id: string, fields: string) {
    return await (await this.call(`${DRIVE}/files/${encodeURIComponent(id)}?supportsAllDrives=true&fields=${encodeURIComponent(fields)}`)).json();
  }
  /** Chỉ đổi thư mục cha; giữ ID, tên, nội dung. */
  async move(id: string, from: string, to: string) {
    const u = `${DRIVE}/files/${encodeURIComponent(id)}?supportsAllDrives=true&addParents=${encodeURIComponent(to)}&removeParents=${encodeURIComponent(from)}&fields=id,parents`;
    return await (await this.call(u, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: "{}" })).json();
  }
  async createFolder(parent: string, name: string) {
    const r = await this.call(`${DRIVE}/files?supportsAllDrives=true&fields=id`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, parents: [parent], mimeType: FOLDER }),
    });
    return (await r.json()).id as string;
  }
  async bytes(id: string) {
    const r = await this.call(`${DRIVE}/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`);
    const b = new Uint8Array(await r.arrayBuffer());
    if (b.length > MAX_BYTES) throw new HttpError(413, "file_too_large");
    return b;
  }
  /** Ghi đúng từng byte của chuỗi (để sha256 file trên Drive = sha256 đã lưu trong database). */
  async createText(parent: string, name: string, text: string, mime = "application/json") {
    const boundary = `invstock${randomHex(8)}`;
    const meta = JSON.stringify({ name, parents: [parent], mimeType: mime });
    const enc = new TextEncoder();
    const parts = [enc.encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`), enc.encode(text), enc.encode(`\r\n--${boundary}--`)];
    const payload = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0; for (const p of parts) { payload.set(p, o); o += p.length; }
    const r = await this.call(`https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,md5Checksum,size`, {
      method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body: payload,
    });
    return await r.json() as { id: string; md5Checksum?: string; size?: string };
  }
  /** Ghi đè (hoặc tạo) một file theo tên trong thư mục; appProperties lưu kèm để so lần sau. */
  async putText(parent: string, name: string, text: string, appProperties: Record<string, string>, existingId?: string) {
    const boundary = `invstock${randomHex(8)}`;
    const meta = JSON.stringify(existingId ? { appProperties } : { name, parents: [parent], mimeType: "application/json", appProperties });
    const payload = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${text}\r\n--${boundary}--`;
    const url = existingId
      ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingId)}?uploadType=multipart&supportsAllDrives=true&fields=id`
      : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id`;
    const r = await this.call(url, { method: existingId ? "PATCH" : "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body: payload });
    return (await r.json()).id as string;
  }
  async createJson(parent: string, name: string, body: unknown) {
    const boundary = `invstock${randomHex(8)}`;
    const meta = JSON.stringify({ name, parents: [parent], mimeType: "application/json" });
    const payload = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(body, null, 2)}\r\n--${boundary}--`;
    const r = await this.call(`https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id`, {
      method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body: payload,
    });
    return (await r.json()).id as string;
  }
}

async function driveFor(db: any) {
  const { data: row, error } = await db.from("intel_drive").select("*").eq("id", 1).single();
  if (error) throw error;
  const { data: refresh, error: te } = await db.rpc("intel_drive_token");
  if (te) throw te;
  if (!refresh) throw new HttpError(409, "drive_not_connected");
  if (!row.root_folder_id) throw new HttpError(409, "root_folder_missing");
  const env = oauthEnv();
  if (!env.id || !env.secret) throw new HttpError(500, "oauth_client_not_configured");
  const t = await tokenCall({ client_id: env.id, client_secret: env.secret, refresh_token: refresh, grant_type: "refresh_token" });
  return { drive: new Drive(t.access_token), row };
}

/* ---------- Metric Registry → Cloud 2 ---------- */

type OutFolders = { root?: string; receipts?: string; reports?: string; feedback?: string };

async function registryOutbox(db: any, drive: Drive, to: OutFolders) {
  const reportsId = to.reports, receiptsId = to.receipts;
  const out: Record<string, unknown[]> = { exports: [], receipts: [], outbox: [] };
  if (reportsId) {
    const { data, error } = await db.from("lib_registry_exports").select("export_id,version,sha256,file_name,body_text")
      .is("drive_file_id", null).not("body_text", "is", null).order("version").limit(3);
    if (error) throw error;
    for (const x of data ?? []) {
      if ((await sha256Hex(new TextEncoder().encode(x.body_text))) !== x.sha256) { out.exports.push({ version: x.version, error: "sha_mismatch" }); continue; }
      const f = await drive.createText(reportsId, x.file_name ?? `METRIC_REGISTRY_v${String(x.version).padStart(3, "0")}.json`, x.body_text);
      await db.from("lib_registry_exports").update({ drive_file_id: f.id, uploaded_at: new Date().toISOString() }).eq("export_id", x.export_id);
      out.exports.push({ version: x.version, file_id: f.id });
    }
  }
  if (receiptsId) {
    const { data, error } = await db.from("lib_registry_receipts").select("receipt_id,receipt_key,body").is("drive_file_id", null).order("receipt_id").limit(20);
    if (error) throw error;
    for (const r of data ?? []) {
      const f = await drive.createText(receiptsId, `${r.receipt_key}.json`, JSON.stringify(r.body, null, 2));
      await db.from("lib_registry_receipts").update({ drive_file_id: f.id, uploaded_at: new Date().toISOString() }).eq("receipt_id", r.receipt_id);
      out.receipts.push({ receipt_key: r.receipt_key, file_id: f.id });
    }
  }
  // Hộp thư đi của Registry (manifest phát hành, báo cáo kiểm thử, phản hồi Core): đúng từng byte, kiểm sha256 trước khi tải
  {
    const { data, error } = await db.from("lib_registry_outbox").select("outbox_id,folder,file_name,mime,body_text,sha256,bytes")
      .is("drive_file_id", null).order("outbox_id").limit(10);
    if (error) throw error;
    for (const x of data ?? []) {
      // 00_DATA_INTERFACE là chiều vào: website không ghi. Gốc Cloud 2 chỉ nhận file quy ước.
      if (x.folder === "interface" || (x.folder === "root" && !x.file_name.startsWith("README_CLOUD2_"))) { out.outbox.push({ file: x.file_name, error: "wrong_folder" }); continue; }
      const parent = to[x.folder as keyof OutFolders];
      if (!parent) { out.outbox.push({ file: x.file_name, error: "folder_missing" }); continue; }
      const bytes = new TextEncoder().encode(x.body_text);
      if ((await sha256Hex(bytes)) !== x.sha256 || bytes.length !== x.bytes) { out.outbox.push({ file: x.file_name, error: "sha_mismatch" }); continue; }
      const f = await drive.createText(parent, x.file_name, x.body_text, x.mime || "application/json");
      await db.from("lib_registry_outbox").update({ drive_file_id: f.id, uploaded_at: new Date().toISOString() }).eq("outbox_id", x.outbox_id);
      out.outbox.push({ file: x.file_name, file_id: f.id });
    }
  }
  return out;
}

/** Luôn cập nhật đúng file đã có theo ID, dù file đang ở thư mục nào; chỉ tạo mới (trong 04_SYNC_REPORTS) khi chưa từng có. */
async function siteStatusOut(db: any, drive: Drive, reportsId?: string, lastId?: string, cloud2?: unknown) {
  const body = await buildSiteStatus(db, cloud2);
  const contentSha = await sha256Hex(new TextEncoder().encode(JSON.stringify(body)));
  const found = await drive.list(`trashed = false and name = '${q(SITE_STATUS_FILE)}' and appProperties has { key='kind' and value='${SITE_STATUS_KIND}' }`, "id,appProperties,parents");
  const cur = found.find((f: any) => f.id === lastId) ?? (found.length === 1 ? found[0] : undefined);
  if (!cur && (found.length || lastId)) throw new Error(found.length ? "site_status_not_unique" : "site_status_file_missing");
  if (cur?.appProperties?.content_sha256 === contentSha) return { changed: false, file_id: cur.id, content_sha256: contentSha };
  if (!cur && !reportsId) return { skipped: "no_reports_folder" };
  const text = JSON.stringify({ generated_at: new Date().toISOString(), content_sha256: contentSha, ...body }, null, 2);
  const id = await drive.putText(reportsId ?? "", SITE_STATUS_FILE, text, { content_sha256: contentSha, kind: SITE_STATUS_KIND }, cur?.id);
  return { changed: true, file_id: id, content_sha256: contentSha, summary: body.summary };
}

/* ---------- Làn thử nghiệm _SANDBOX (Registry DB17) ----------
   Chỉ file ZIP đúng mẫu tên trong thư mục gốc/_SANDBOX. Giải nén trong bộ nhớ, gửi nguyên văn từng file cho
   invstock.lib_registry_stage_package (DB kiểm READY → manifest → sha256 từng file, kind/cờ sandbox, rồi validator + cổng
   và chỉ ghi lib_observations_stage). Mỗi (file id, md5) xử lý một lần; gói bị từ chối có biên nhận rejected. */
const SANDBOX_ZIP = /^[A-Z0-9][A-Z0-9_]*_STAGING_v\d{3}\.zip$/;
const SANDBOX_MAX_BYTES = 5 * 1024 * 1024;

async function sandboxLane(db: any, drive: Drive, sandboxId?: string) {
  const out: unknown[] = [];
  if (!sandboxId) return out;
  const files = await drive.list(`'${q(sandboxId)}' in parents and trashed = false and mimeType != '${FOLDER}'`, "id,name,md5Checksum,size");
  for (const f of files.filter((x: any) => SANDBOX_ZIP.test(x.name)).slice(0, 5)) {
    const { data: seen } = await db.from("lib_registry_stage_packages").select("package_id").eq("drive_file_id", f.id).eq("drive_md5", f.md5Checksum ?? "").limit(1);
    if (seen?.length) continue;
    const { data: rej } = await db.from("lib_registry_receipts").select("receipt_id").eq("source_file_id", f.id).eq("status", "rejected").contains("body", { drive_md5: f.md5Checksum ?? "" }).limit(1);
    if (rej?.length) continue;
    let zipSha = "";
    try {
      if (Number(f.size ?? 0) > SANDBOX_MAX_BYTES) throw new Error("stage_reject: zip_too_large");
      const bytes = await drive.bytes(f.id);
      zipSha = await sha256Hex(bytes);
      const entries = await readZip(new Blob([bytes]));
      const texts: Record<string, string> = {};
      for (const e of entries) {
        if (e.name.startsWith("__MACOSX/") || e.name.split("/").pop()!.startsWith(".")) continue;
        if (e.name.includes("/") || e.name.includes("\\") || e.name.includes("..")) throw new Error(`stage_reject: nested_or_unsafe_path:${e.name}`);
        if (Object.keys(texts).length >= 20) throw new Error("stage_reject: too_many_files");
        const b = await e.bytes();
        if (b.length > 2 * 1024 * 1024) throw new Error(`stage_reject: file_too_large:${e.name}`);
        texts[e.name] = new TextDecoder("utf-8", { fatal: true }).decode(b);
      }
      const meta = { folder: "_SANDBOX", zip_name: f.name, zip_sha256: zipSha, drive_file_id: f.id, drive_md5: f.md5Checksum ?? null };
      const { data, error } = await db.rpc("lib_registry_stage_package", { p_meta: meta, p_files: texts, p_acl_ok: true });
      if (error) throw new Error(error.message);
      out.push({ name: f.name, result: data });
    } catch (e) {
      const msg = (e as Error).message;
      const ts = new Date().toISOString().replace(/[-:]/g, "").slice(0, 13) + "Z";
      const key = `RECEIPT_STAGE_${f.name.replace(/\.zip$/, "").replace(/[^A-Za-z0-9_-]/g, "_")}_${ts}_REJECTED`;
      await db.from("lib_registry_receipts").insert({
        receipt_key: key, batch_key: f.name, source_file_name: f.name, source_file_id: f.id,
        source_sha256: zipSha || "0".repeat(64), status: "rejected", counts: {}, reasons: [msg],
        body: { kind: "INVSTOCK_STAGE_PACKAGE_RECEIPT", receipt_key: key, status: "rejected", zip_name: f.name, zip_sha256: zipSha || null, drive_md5: f.md5Checksum ?? "", reason: msg, production_writes: 0 },
      });
      out.push({ name: f.name, error: msg });
    }
  }
  return out;
}

/* ---------- Đề xuất Registry trong 00_DATA_INTERFACE (lệnh 20, 28/12/2026) ----------
   Chỉ chạy khi được gọi rõ với package_id (không tự quét). Tìm đúng tệp manifest <package_id>_<YYYY-MM-DD>_MANIFEST.json,
   rồi đúng các tệp manifest.files liệt kê (cùng thư mục, trùng tên tuyệt đối). Không chuyển, không đổi tên, không ghi gì ở Cloud 2.
   Nội dung đi nguyên văn vào database; mọi kiểm tra (mã băm, kích thước, bản cha, cờ) làm ở invstock.lib_registry_proposal_intake. */
const PROPOSAL_ID = /^REGISTRY_v\d{3}_PROPOSAL_[A-Z0-9_]+_v\d{3}$/;
async function registryProposalPull(db: any, body: any) {
  const pkg = String(body.package_id ?? "");
  if (!PROPOSAL_ID.test(pkg)) throw new HttpError(400, "invalid_package_id");
  const expected = body.expected && typeof body.expected === "object" ? body.expected : null;
  if (!expected) throw new HttpError(400, "expected_sha256_required");
  const { drive, row } = await driveFor(db);
  const top = await drive.list(`'${q(row.root_folder_id)}' in parents and trashed = false and mimeType = '${FOLDER}' and name = '00_DATA_INTERFACE'`, "id,name");
  if (top.length !== 1) throw new HttpError(409, "interface_folder_missing");
  const iface = top[0].id as string;
  const files = (await drive.list(`'${q(iface)}' in parents and trashed = false and mimeType != '${FOLDER}' and name contains '${q(pkg)}'`, "id,name,size,md5Checksum,owners(emailAddress)"))
    .filter((f: any) => f.name.startsWith(pkg + "_"));
  const mans = files.filter((f: any) => new RegExp(`^${pkg}_\\d{4}-\\d{2}-\\d{2}_MANIFEST\\.json$`).test(f.name));
  if (mans.length !== 1) throw new HttpError(409, `manifest_count_${mans.length}`);
  const dec = new TextDecoder("utf-8", { fatal: true });
  const texts: Record<string, string> = { [mans[0].name]: dec.decode(await drive.bytes(mans[0].id)) };
  let listed: any[] = [];
  try { listed = JSON.parse(texts[mans[0].name]).files ?? []; } catch { throw new HttpError(409, "manifest_not_json"); }
  if (!Array.isArray(listed) || listed.length < 1 || listed.length > 5) throw new HttpError(409, "manifest_files_invalid");
  const meta: any[] = [{ name: mans[0].name, drive_file_id: mans[0].id, drive_md5: mans[0].md5Checksum ?? null, owner: mans[0].owners?.[0]?.emailAddress ?? null }];
  for (const it of listed) {
    const hits = files.filter((f: any) => f.name === it.file_name);
    if (hits.length !== 1) throw new HttpError(409, `listed_file_count_${hits.length}:${String(it.file_name).slice(0, 120)}`);
    texts[hits[0].name] = dec.decode(await drive.bytes(hits[0].id));
    meta.push({ name: hits[0].name, drive_file_id: hits[0].id, drive_md5: hits[0].md5Checksum ?? null, owner: hits[0].owners?.[0]?.emailAddress ?? null });
  }
  const { data, error } = await db.rpc("lib_registry_proposal_intake", {
    p_meta: { package_id: pkg, folder: "00_DATA_INTERFACE", manifest_file: mans[0].name, files: meta, expected }, p_files: texts });
  if (error) return { package_id: pkg, status: "hold", reason: String(error.message ?? error).slice(0, 500) };
  return { package_id: pkg, ...data };
}

/* ---------- Quét ---------- */

const sanitize = (s: string) => s.replace(/[^A-Za-z0-9_.-]+/g, "_").slice(0, 80);

async function scan(db: any) {
  const { drive, row } = await driveFor(db);
  const root = row.root_folder_id as string;
  const top = await drive.list(`'${q(root)}' in parents and trashed = false and mimeType = '${FOLDER}'`, "id,name");
  const byName = (n: string) => top.find((f: any) => f.name === n)?.id as string | undefined;
  const intelId = byName("01_INTELLIGENCE"), receiptsId = byName("02_RECEIPTS"), ifaceId = byName("00_DATA_INTERFACE");
  const feedbackId = byName("03_ADMIN_FEEDBACK"), reportsId = byName("04_SYNC_REPORTS");
  const detail: Record<string, unknown> = { folders: { intelligence: Boolean(intelId), receipts: Boolean(receiptsId), interface: Boolean(ifaceId), feedback: Boolean(feedbackId), reports: Boolean(reportsId) }, packages: [], schedule: [] };

  // 1) Lịch chạy: từ 22/12/2026 lịch giữ ở Supabase (Founder sửa trong Admin). Bộ quét chỉ liệt kê file lịch trên Cloud 2, không tải, không áp dụng.
  if (ifaceId) {
    const regs = await drive.list(`'${q(ifaceId)}' in parents and trashed = false and name contains 'INTELLIGENCE_SCHEDULE_REGISTRY'`, "id,name,md5Checksum");
    regs.sort((a: any, b: any) => a.name.localeCompare(b.name));
    for (const f of regs.filter((x: any) => /\.json$/i.test(x.name))) {
      (detail.schedule as any[]).push({ name: f.name, file_id: f.id, md5: f.md5Checksum ?? null, result: "not_applied:schedules_in_supabase" });
    }
  }

  // 1b) Metric Registry: đẩy bản xuất và báo cáo (04), biên nhận (02), phản hồi (03) chưa lên Cloud 2
  detail.registry = await registryOutbox(db, drive, { root, receipts: receiptsId, reports: reportsId, feedback: feedbackId }).catch((e) => ({ error: (e as Error).message }));
  // 1b1) Gói trong 00_DATA_INTERFACE có đủ biên nhận ACCEPTED → _DA_NHAN; gói còn lại để nguyên kèm lý do
  const cloud2 = ifaceId ? await archiveAccepted(db, drive, root, ifaceId).catch((e) => ({ error: (e as Error).message })) : [];
  detail.archive = cloud2;
  // 1b2) Ảnh chụp trạng thái nội bộ cho Research (04_SYNC_REPORTS/SITE_STATUS_latest.json), chỉ ghi khi đổi
  const lastStatusId = row.last_scan_detail?.site_status?.file_id as string | undefined;
  detail.site_status = await siteStatusOut(db, drive, reportsId, lastStatusId, cloud2)
    .catch((e) => ({ error: (e as Error).message, ...(lastStatusId ? { file_id: lastStatusId } : {}) }));
  // 1c) Làn thử nghiệm _SANDBOX: chỉ staging; biên nhận được tải ở lượt quét kế tiếp
  detail.sandbox = await sandboxLane(db, drive, byName("_SANDBOX")).catch((e) => ({ error: (e as Error).message }));

  // 2) Gói READY trong 01_INTELLIGENCE (duyệt cây, sâu tối đa 4 tầng); làn thử _SANDBOX/01_INTELLIGENCE nhận như sandbox
  const ready: Ready[] = [];
  if (intelId) ready.push(...await findReady(drive, intelId, "01_INTELLIGENCE", false));
  const sandboxRoot = byName("_SANDBOX");
  if (sandboxRoot) {
    const sbIntel = (await drive.list(`'${q(sandboxRoot)}' in parents and trashed = false and mimeType = '${FOLDER}' and name = '01_INTELLIGENCE'`, "id,name"))[0];
    if (sbIntel) ready.push(...await findReady(drive, sbIntel.id, "_SANDBOX/01_INTELLIGENCE", true));
  }
  const todo: typeof ready = [];
  for (const r of ready) {
    const { data } = await db.from("intel_receipts").select("receipt_id").eq("ready_file_id", r.file.id).eq("ready_md5", r.file.md5Checksum ?? "").maybeSingle();
    if (!data) todo.push(r);
  }
  todo.sort((a, b) => String(a.file.modifiedTime).localeCompare(String(b.file.modifiedTime)));
  // 2b) Gói tệp phẳng (lệnh 13c): THESIS trước DAILY, cũ trước mới
  detail.flat = intelId ? await flatLane(db, drive, intelId, receiptsId).catch((e) => ({ error: (e as Error).message })) : [];
  for (const r of todo.slice(0, MAX_PER_SCAN)) (detail.packages as any[]).push(await ingestOne(db, drive, r, receiptsId));
  detail.ready_found = ready.length;
  detail.pending_after = Math.max(0, todo.length - MAX_PER_SCAN);

  const status = !intelId ? "missing_intelligence_folder" : "ok";
  await db.from("intel_drive").update({ last_scan_at: new Date().toISOString(), last_scan_status: status, last_scan_detail: detail, updated_at: new Date().toISOString() }).eq("id", 1);
  return { status, ...detail };
}

type Ready = { file: any; folder: string; path: string; ticker: string; sandbox: boolean };

async function findReady(drive: Drive, rootId: string, rootPath: string, sandbox: boolean): Promise<Ready[]> {
  const out: Ready[] = [];
  let queue: { id: string; path: string; ticker: string }[] = [{ id: rootId, path: rootPath, ticker: "" }];
  let seen = 0;
  for (let depth = 0; depth < 5 && queue.length; depth++) {
    const next: typeof queue = [];
    for (const f of queue) {
      if (++seen > MAX_FOLDERS) break;
      const kids = await drive.list(`'${q(f.id)}' in parents and trashed = false and (mimeType = '${FOLDER}' or name = 'READY.json')`);
      for (const k of kids) {
        if (k.mimeType === FOLDER) {
          if (depth < 4 && !k.name.startsWith("_")) next.push({ id: k.id, path: `${f.path}/${k.name}`, ticker: f.ticker || k.name.toUpperCase() });
        } else if (f.ticker) out.push({ file: k, folder: f.id, path: f.path, ticker: f.ticker, sandbox });
      }
    }
    queue = next;
  }
  return out;
}

async function ingestOne(db: any, drive: Drive, r: Ready, receiptsId?: string) {
  const errors: string[] = [];
  let warnings: string[] = [];
  let status: "accepted" | "duplicate" | "rejected" | "error" = "rejected";
  let pkgType: string | null = null;
  let deliveryKey: string | null = null, runKey: string | null = null, pkgSha: string | null = null, runId: string | null = null, policy: string | null = null, manifestSha: string | null = null, state: string | null = null;
  try {
    const readyJson = JSON.parse(dec.decode(await drive.bytes(r.file.id)).replace(/^\uFEFF/, ""));
    deliveryKey = String(readyJson.delivery_key ?? "").trim() || null;
    if (!deliveryKey) errors.push("READY.json thiếu delivery_key");
    if (!/^[0-9a-f]{64}$/.test(String(readyJson.manifest_sha256 ?? ""))) errors.push("READY.json thiếu manifest_sha256 (64 ký tự hex)");
    const files = await drive.list(`'${q(r.folder)}' in parents and trashed = false and mimeType != '${FOLDER}'`, "id,name,size,md5Checksum");
    const byName = new Map(files.map((f: any) => [f.name, f]));
    const mf = byName.get("manifest.json");
    if (!mf) errors.push("Thiếu manifest.json");
    if (errors.length) throw new Error("stop");
    const mBytes = await drive.bytes(mf.id);
    manifestSha = await sha256Hex(mBytes);
    if (manifestSha !== readyJson.manifest_sha256) { errors.push("SHA-256 của manifest.json không khớp READY.json"); throw new Error("stop"); }
    const manifest = JSON.parse(dec.decode(mBytes).replace(/^\uFEFF/, ""));
    const listed = Array.isArray(manifest.files) ? manifest.files : [];
    if (!listed.length) errors.push("manifest.files trống");
    if (manifest.delivery_key && deliveryKey && manifest.delivery_key !== deliveryKey) errors.push("delivery_key trong manifest khác READY.json");
    const texts: Record<string, string> = { "manifest.json": dec.decode(mBytes) };
    for (const it of listed) {
      const name = String(it?.relative_path ?? "");
      if (!name || name.includes("/") || name.includes("\\")) { errors.push(`Đường dẫn không hỗ trợ: ${name || "(trống)"}`); continue; }
      const f = byName.get(name);
      if (!f) { errors.push(`Thiếu file ${name}`); continue; }
      const b = await drive.bytes(f.id);
      if (typeof it.bytes === "number" && it.bytes !== b.length) errors.push(`${name}: kích thước ${b.length} khác manifest ${it.bytes}`);
      if ((await sha256Hex(b)) !== String(it.sha256 ?? "").toLowerCase()) errors.push(`${name}: SHA-256 không khớp manifest`);
      if (["update.json", "brief.md", "detail.md"].includes(name)) texts[name] = dec.decode(b);
    }
    if (!texts["update.json"]) errors.push("manifest không liệt kê update.json");
    if (errors.length) throw new Error("stop");
    const pk = await packageOf(texts);
    pkgSha = pk.sha;
    pkgType = packageType(pk.payload, manifest);
    if (pkgType && !pk.payload.package_type) pk.payload.package_type = pkgType;
    if (pkgType) {
      // Gói THESIS / DAILY (lệnh 13b): kiểm khung, rồi intel_ingest_v2.
      const v2 = validateV2(pk.payload);
      warnings = v2.warnings;
      runKey = String(pk.payload.run?.run_key ?? "") || null;
      if (v2.ticker && v2.ticker !== r.ticker) errors.push(`Mã trong update.json (${v2.ticker}) khác thư mục ${r.ticker}`);
      errors.push(...v2.errors);
      if (r.sandbox) warnings.push("Gói trong _SANDBOX: chỉ admin xem, không bao giờ xuất bản");
      if (errors.length) throw new Error("stop");
    }
    const v = pkgType ? { warnings, ticker: r.ticker, errors: [] as string[] } : validate(pk.payload);
    warnings = v.warnings;
    if (!pkgType) runKey = String(pk.payload.run_key ?? "") || null;
    if (!pkgType && r.sandbox) errors.push("Làn _SANDBOX/01_INTELLIGENCE chỉ nhận gói THESIS / DAILY");
    if (v.ticker && v.ticker !== r.ticker) errors.push(`Mã trong update.json (${v.ticker}) khác thư mục ${r.ticker}`);
    errors.push(...v.errors);
    if (errors.length) throw new Error("stop");
    const { data: dup } = await db.from("intel_runs").select("run_id,package_sha256,state").eq("run_key", runKey).maybeSingle();
    if (dup && dup.package_sha256 === pk.sha) { status = "duplicate"; runId = dup.run_id; state = dup.state; }
    else {
      const { data, error } = pkgType
        ? await db.rpc("intel_ingest_v2", { p_payload: pk.payload, p_brief: pk.texts["brief.md"] ?? null, p_detail: pk.texts["detail.md"] ?? null,
          p_sha: pk.sha, p_files: pk.list, p_source: "scanner", p_actor: null, p_force_sandbox: r.sandbox })
        : await db.rpc("intel_ingest", { p_payload: pk.payload, p_brief: pk.texts["brief.md"] ?? null, p_detail: pk.texts["detail.md"] ?? null,
          p_sha: pk.sha, p_files: pk.list, p_source: "scanner", p_actor: null });
      if (error) { errors.push(String(error.message || error).replace(/^intel: /, "")); throw new Error("stop"); }
      runId = data; status = "accepted";
      const pr = await db.rpc("intel_apply_policy", { p_run: runId });
      policy = pr.error ? `error:${pr.error.message}` : pr.data;
      const { data: after } = await db.from("intel_runs").select("state").eq("run_id", runId).single();
      state = after?.state ?? null;
      await db.from("intel_audit").insert({ action: "scan_ingest", actor: null, run_id: runId, ticker: r.ticker, detail: { delivery_key: deliveryKey, policy, package_type: pkgType, sandbox: r.sandbox } });
    }
  } catch (e) {
    if (e instanceof HttpError) { status = "rejected"; errors.push(e.message); }
    else if ((e as Error).message !== "stop") { status = "error"; errors.push((e as Error).message); }
    else status = "rejected";
  }
  const at = new Date().toISOString();
  const receipt = {
    kind: "INTELLIGENCE_RECEIPT", receipt_version: "0.2", scanner: "lib-intel-drive v15",
    delivery_key: deliveryKey, ticker: r.ticker, run_key: runKey, folder_path: r.path, package_type: pkgType, sandbox: r.sandbox,
    ready_file_id: r.file.id, ready_md5: r.file.md5Checksum ?? null,
    status, errors, warnings, manifest_sha256: manifestSha, package_sha256: pkgSha,
    run_state: state, policy_result: policy, received_at: at,
    note: status === "accepted" ? "Đã nhận vào website. Xuất bản theo chính sách hiện hành; gói sandbox không bao giờ xuất bản." : null,
  };
  let receiptFile: string | null = null;
  if (receiptsId) {
    try { receiptFile = await drive.createJson(receiptsId, `RECEIPT_${r.sandbox ? "SANDBOX_" : ""}${pkgType ? `${pkgType}_` : ""}${sanitize(r.ticker)}_${sanitize(deliveryKey ?? r.file.id)}_${at.replace(/[-:]/g, "").slice(0, 15)}Z_${status}.json`, receipt); }
    catch (e) { warnings.push(`Không ghi được biên nhận lên Drive: ${(e as Error).message}`); }
  }
  await db.from("intel_receipts").upsert({ ready_file_id: r.file.id, ready_md5: r.file.md5Checksum ?? "", folder_id: r.folder, folder_path: r.path, ticker: r.ticker,
    run_key: runKey, status, errors, warnings, package_sha256: pkgSha, run_id: runId, policy_result: policy, receipt_file_id: receiptFile }, { onConflict: "ready_file_id,ready_md5", ignoreDuplicates: true });
  return { path: r.path, status, errors: errors.slice(0, 5), policy, package_type: pkgType, sandbox: r.sandbox };
}

/* ---------- Gói tệp phẳng (lệnh 13c) ---------- */

const MAX_FLAT_PER_SCAN = 10;

async function flatLane(db: any, drive: Drive, intelId: string, receiptsId?: string) {
  const out: unknown[] = [];
  const tickers = (await drive.list(`'${q(intelId)}' in parents and trashed = false and mimeType = '${FOLDER}'`, "id,name"))
    .filter((f: any) => /^[A-Z0-9]{2,10}$/.test(f.name));
  const found: { file: any; folder: string; ticker: string; n: FlatName }[] = [];
  for (const t of tickers) {
    const files = await drive.list(`'${q(t.id)}' in parents and trashed = false and mimeType != '${FOLDER}' and name contains '_MANIFEST.json'`);
    for (const f of files) { const n = parseFlatName(f.name); if (n) found.push({ file: f, folder: t.id, ticker: t.name, n }); }
  }
  const todo = [];
  for (const x of found) {
    const { data } = await db.from("intel_receipts").select("receipt_id").eq("ready_file_id", x.file.id).eq("ready_md5", x.file.md5Checksum ?? "").maybeSingle();
    if (!data) todo.push(x);
  }
  todo.sort((a, b) => (a.n.type === b.n.type ? 0 : a.n.type === "THESIS" ? -1 : 1) || a.n.packageId.localeCompare(b.n.packageId));
  for (const x of todo.slice(0, MAX_FLAT_PER_SCAN)) out.push(await ingestFlat(db, drive, x, receiptsId));
  return out;
}

async function ingestFlat(db: any, drive: Drive, x: { file: any; folder: string; ticker: string; n: FlatName }, receiptsId?: string) {
  const { n } = x;
  const errors: string[] = [], warnings: string[] = [];
  let status: "accepted" | "no_op" | "hold" | "rejected" | "error" = "rejected";
  let manifest: any = null, manifestSha: string | null = null, pkgSha: string | null = null, runId: string | null = null;
  let counts: Record<string, number> | null = null, archived: unknown = null, provisional = false;
  const checked: { file_name: string; bytes: number; sha256: string; drive_file_id: string; ok: boolean }[] = [];
  try {
    const mBytes = await drive.bytes(x.file.id);
    manifestSha = await sha256Hex(mBytes);
    try { manifest = JSON.parse(dec.decode(mBytes).replace(/^\uFEFF/, "")); } catch { errors.push("Manifest không phải JSON hợp lệ"); throw new Error("stop"); }
    if (manifest?.ready !== true) return { package_id: n.packageId, status: "waiting", note: "manifest.ready chưa là true; chưa nhận, chưa ghi biên nhận" };
    errors.push(...checkFlatManifest(manifest, n, x.ticker));
    if (errors.length) throw new Error("stop");
    const files = await drive.list(`'${q(x.folder)}' in parents and trashed = false and mimeType != '${FOLDER}'`, "id,name,size,md5Checksum");
    const texts: Record<string, string> = {};
    let jsonBytes: Uint8Array | null = null;
    for (const it of manifest.files) {
      const hits = files.filter((f: any) => f.name === it.file_name);
      if (hits.length !== 1) { errors.push(`${it.file_name}: cần đúng một tệp trong thư mục ${x.ticker}, thấy ${hits.length}`); continue; }
      const b = await drive.bytes(hits[0].id);
      const sha = await sha256Hex(b);
      const ok = sha === it.sha256 && b.length === it.bytes;
      checked.push({ file_name: it.file_name, bytes: b.length, sha256: sha, drive_file_id: hits[0].id, ok });
      if (b.length !== it.bytes) errors.push(`${it.file_name}: kích thước ${b.length} khác manifest ${it.bytes}`);
      if (sha !== it.sha256) errors.push(`${it.file_name}: SHA-256 không khớp manifest`);
      try { texts[it.file_name] = new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { errors.push(`${it.file_name}: không phải UTF-8`); }
      if (it.file_name.endsWith(".json")) jsonBytes = b;
    }
    if (errors.length) throw new Error("stop");
    pkgSha = await sha256Hex(jsonBytes!);
    // Từ đây trở đi, lỗi khung / gói cha / phiên bản là HOLD theo điều khoản manifest.
    let doc: any;
    try { doc = JSON.parse(texts[`${n.packageId}.json`].replace(/^\uFEFF/, "")); } catch { errors.push("Tệp JSON không đọc được"); status = "hold"; throw new Error("hold"); }
    provisional = n.type === "THESIS" && isProvisional(manifest, doc);
    const sf = synthFlat(doc, n);
    warnings.push(...sf.warnings);
    errors.push(...sf.errors);
    if (sf.synth) {
      const v2 = validateV2(sf.synth);
      warnings.push(...v2.warnings);
      errors.push(...v2.errors);
    }
    if (errors.length) { status = "hold"; throw new Error("hold"); }
    const { data: dup } = await db.from("intel_runs").select("run_id,package_sha256").or(`package_id.eq.${n.packageId},run_key.eq.${n.packageId}`).limit(1).maybeSingle();
    if (dup && dup.package_sha256 === pkgSha) { status = "no_op"; runId = dup.run_id; warnings.push("Trùng hash với gói đã nhận: NO_OP"); }
    else {
      const { data, error } = await db.rpc("intel_ingest_flat", { p_doc: doc, p_synth: sf.synth, p_manifest: manifest, p_type: n.type, p_package_id: n.packageId,
        p_md: texts[`${n.packageId}.md`] ?? null, p_sha: pkgSha, p_files: checked.map(({ file_name, bytes, sha256 }) => ({ name: file_name, bytes, sha256 })), p_provisional: provisional });
      if (error) {
        const msg = String(error.message || error).replace(/^intel: /, "");
        errors.push(msg.replace(/^hold: /, ""));
        status = msg.startsWith("hold:") || msg.includes("run_key_exists_with_different_hash") ? "hold" : "rejected";
        throw new Error(status === "hold" ? "hold" : "stop");
      }
      runId = data; status = "accepted";
      await db.from("intel_audit").insert({ action: "scan_ingest_flat", actor: null, run_id: runId, ticker: n.ticker, detail: { package_id: n.packageId, package_type: n.type, provisional } });
    }
    if (runId) {
      const [h, w] = await Promise.all([
        db.from("intel_hypotheses").select("hyp_key", { count: "exact", head: true }).eq("run_id", runId),
        db.from("intel_watch").select("needs_review").eq("run_id", runId),
      ]);
      counts = { hypotheses: h.count ?? 0, watch: (w.data ?? []).length, watch_needs_review: (w.data ?? []).filter((r: any) => r.needs_review).length };
    }
    if (status === "accepted") archived = await archiveFlat(drive, x.folder, [...checked.map((c) => ({ id: c.drive_file_id, name: c.file_name })), { id: x.file.id, name: x.file.name }])
      .catch((e) => ({ moved: false, error: (e as Error).message }));
  } catch (e) {
    const m = (e as Error).message;
    if (m === "hold") status = "hold";
    else if (m === "stop") status = status === "hold" ? "hold" : "rejected";
    else { status = "error"; errors.push(e instanceof HttpError ? e.message : m); }
  }
  const at = new Date().toISOString();
  const receipt = {
    kind: "INTELLIGENCE_RECEIPT", receipt_version: "0.3", scanner: "lib-intel-drive v15 (13c)",
    package_id: n.packageId, package_type: n.type, ticker: n.ticker, folder_path: `01_INTELLIGENCE/${x.ticker}`,
    manifest_file: x.file.name, manifest_file_id: x.file.id, manifest_md5: x.file.md5Checksum ?? null, manifest_sha256: manifestSha,
    status: status.toUpperCase(), errors, warnings, files: checked, package_sha256: pkgSha, run_id: runId,
    baseline_state: status === "accepted" && n.type === "THESIS" ? "staged" : null, provisional, counts,
    manifest_terms: manifest ? Object.fromEntries(["ready", "review_status", "activate_on_import", "publication_allowed", "allowed_action",
      "on_unknown_schema_or_parent_mismatch", "on_duplicate_same_hash", "on_same_version_different_hash"].map((k) => [k, manifest[k] ?? null])) : null,
    archived, published: false, received_at: at,
    note: status === "accepted" ? (n.type === "THESIS" ? "Đã nhập nền luận điểm ở trạng thái staged. Chưa kích hoạt; Founder kích hoạt trong Admin. Không xuất bản." : "Đã nhận phiên DAILY, nối vào nền đã kích hoạt. Không xuất bản.")
      : status === "hold" ? "HOLD theo điều khoản manifest. Gói để nguyên trong thư mục; sửa rồi đặt phiên bản mới hoặc chờ Founder."
      : status === "no_op" ? "Trùng hash với gói đã nhận: không làm gì." : "Không nhận. Sửa theo lỗi rồi đặt manifest mới.",
  };
  let receiptFile: string | null = null;
  if (receiptsId) {
    try { receiptFile = await drive.createJson(receiptsId, `RECEIPT_${n.type}_${n.ticker}_${n.packageId}_${at.replace(/[-:]/g, "").slice(0, 15)}Z_${status.toUpperCase()}.json`, receipt); }
    catch (e) { warnings.push(`Không ghi được biên nhận lên Drive: ${(e as Error).message}`); }
  }
  await db.from("intel_receipts").upsert({ ready_file_id: x.file.id, ready_md5: x.file.md5Checksum ?? "", folder_id: x.folder, folder_path: `01_INTELLIGENCE/${x.ticker}`,
    ticker: n.ticker, run_key: n.packageId, package_id: n.packageId, package_type: n.type, status, errors, warnings, package_sha256: pkgSha, run_id: runId,
    policy_result: "not_applied:publication_allowed=false", receipt_file_id: receiptFile, detail: { counts, provisional, archived } }, { onConflict: "ready_file_id,ready_md5", ignoreDuplicates: true });
  return { package_id: n.packageId, status, errors: errors.slice(0, 8), counts, provisional, archived };
}

/** Chuyển gói đã nhận vào <MÃ>/_DA_NHAN: chỉ đổi thư mục cha, đọc lại để kiểm. Một tệp lỗi thì trả các tệp đã chuyển về chỗ cũ. */
async function archiveFlat(drive: Drive, folder: string, files: { id: string; name: string }[]) {
  const sub = await drive.list(`'${q(folder)}' in parents and trashed = false and mimeType = '${FOLDER}' and name = '${RECEIVED}'`, "id,name");
  if (sub.length > 1) return { moved: false, error: `folder_not_unique:${RECEIVED}` };
  const target = sub[0]?.id ?? await drive.createFolder(folder, RECEIVED);
  for (const f of files) {
    const m = await drive.meta(f.id, "id,name,parents,capabilities(canMoveItemWithinDrive)");
    if (m.name !== f.name || !(m.parents ?? []).includes(folder)) return { moved: false, error: `changed:${f.name}` };
    if (m.capabilities?.canMoveItemWithinDrive === false) return { moved: false, error: `no_move_permission:${f.name}` };
  }
  const done: string[] = [];
  try {
    for (const f of files) {
      await drive.move(f.id, folder, target);
      const after = await drive.meta(f.id, "id,parents");
      if ((after.parents ?? []).join() !== target) throw new Error(`verify_failed:${f.name}`);
      done.push(f.id);
    }
    return { moved: true, folder: `${RECEIVED}`, files: files.map((f) => f.name) };
  } catch (e) {
    for (const id of done.reverse()) await drive.move(id, target, folder).catch(() => {});
    return { moved: false, error: (e as Error).message, reverted: done.length };
  }
}

/* ---------- Máy chủ ---------- */

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const svc = serviceClient();
  const db = svc.schema("invstock");
  try {
    if (req.method === "GET") {
      // Callback OAuth từ Google.
      const u = new URL(req.url);
      const state = u.searchParams.get("state") ?? "", code = u.searchParams.get("code") ?? "";
      const { data: row } = await db.from("intel_drive").select("oauth_state,oauth_state_at,oauth_return").eq("id", 1).single();
      const back = (msg: string) => {
        const to = row?.oauth_return && /^https?:\/\//.test(row.oauth_return) ? row.oauth_return : null;
        if (!to) return new Response(msg === "ok" ? "Đã kết nối Google Drive. Có thể đóng trang này." : `Lỗi: ${msg}`, { status: msg === "ok" ? 200 : 400, headers: { "Content-Type": "text/plain; charset=utf-8" } });
        return new Response(null, { status: 302, headers: { Location: `${to}?drive=${encodeURIComponent(msg)}#intelligence` } });
      };
      if (!state || !row?.oauth_state || state !== row.oauth_state) return back("state_mismatch");
      if (Date.now() - Date.parse(row.oauth_state_at) > 15 * 60e3) return back("state_expired");
      if (u.searchParams.get("error")) return back(`google_${u.searchParams.get("error")}`);
      const env = oauthEnv();
      let t: any;
      try { t = await tokenCall({ code, client_id: env.id, client_secret: env.secret, redirect_uri: selfUrl(), grant_type: "authorization_code" }); }
      catch (e) { return back((e as Error).message); }
      if (!t.refresh_token) return back("no_refresh_token");
      const email = jwtPayload(t.id_token ?? "").email ?? null;
      const { error } = await db.rpc("intel_drive_store_token", { p_token: t.refresh_token, p_email: email });
      if (error) throw error;
      await db.from("intel_audit").insert({ action: "drive_connect", actor: null, detail: { email } });
      return back("ok");
    }
    if (req.method !== "POST") return json({ success: false, error: "method_not_allowed" }, 405);
    const body = await req.json().catch(() => ({}));

    if (["scan", "inventory", "moves", "registry_proposal_pull"].includes(body.action) && req.headers.get("x-cron-key")) {
      const { data } = await db.rpc("service_key_ok", { p_name: "intel_scan_cron", p_key: req.headers.get("x-cron-key") });
      if (data !== true) throw new HttpError(401, "bad_cron_key");
      if (body.action === "scan") return json({ success: true, ...(await scan(db)) });
      if (body.action === "registry_proposal_pull") return json({ success: true, ...(await registryProposalPull(db, body)) });
      const { drive, row } = await driveFor(db);
      if (body.action === "inventory") return json({ success: true, ...(await inventory(drive, row.root_folder_id)) });
      return json({ success: true, ...(await runMoves(db, drive, row.root_folder_id, String(body.batch ?? ""), String(body.group ?? ""))) });
    }
    const actor = await requireAdmin(req, svc);
    switch (body.action) {
      case "status": {
        const env = oauthEnv();
        const [d, rc, sv] = await Promise.all([
          db.from("intel_drive").select("root_folder_id,account_email,connected_at,token_secret_id,last_scan_at,last_scan_status,last_scan_detail").eq("id", 1).single(),
          db.from("intel_receipts").select("receipt_id,folder_path,ticker,run_key,status,errors,warnings,package_sha256,run_id,policy_result,receipt_file_id,created_at").order("created_at", { ascending: false }).limit(50),
          db.from("intel_schedule_versions").select("revision,sha256,verified_on,grace_minutes,imported_at,imported_by").order("revision", { ascending: false }).limit(20),
        ]);
        if (d.error || rc.error || sv.error) throw d.error || rc.error || sv.error;
        const { token_secret_id, ...drive } = d.data;
        return json({ success: true, configured: Boolean(env.id && env.secret), redirect_uri: selfUrl(), connected: Boolean(token_secret_id), drive, receipts: rc.data, schedule_versions: sv.data });
      }
      case "connect": {
        const env = oauthEnv();
        if (!env.id || !env.secret) throw new HttpError(409, "oauth_client_not_configured");
        const ret = String(body.return_url ?? "");
        if (!/^https:\/\/[A-Za-z0-9.-]+(:\d+)?\/admin$/.test(ret) && !/^http:\/\/localhost(:\d+)?\/admin$/.test(ret)) throw new HttpError(400, "invalid_return_url");
        const state = randomHex(24);
        const { error } = await db.from("intel_drive").update({ oauth_state: state, oauth_state_at: new Date().toISOString(), oauth_return: ret, updated_at: new Date().toISOString() }).eq("id", 1);
        if (error) throw error;
        const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
        u.searchParams.set("client_id", env.id);
        u.searchParams.set("redirect_uri", selfUrl());
        u.searchParams.set("response_type", "code");
        u.searchParams.set("scope", SCOPE);
        u.searchParams.set("access_type", "offline");
        u.searchParams.set("prompt", "consent");
        u.searchParams.set("include_granted_scopes", "false");
        u.searchParams.set("state", state);
        return json({ success: true, url: u.toString() });
      }
      case "save_root": {
        const id = String(body.root_folder_id ?? "").trim();
        if (!/^[A-Za-z0-9_-]{10,100}$/.test(id)) throw new HttpError(400, "invalid_folder_id");
        const { error } = await db.from("intel_drive").update({ root_folder_id: id, updated_at: new Date().toISOString() }).eq("id", 1);
        if (error) throw error;
        await db.from("intel_audit").insert({ action: "drive_root", actor, detail: { set: true } });
        return json({ success: true });
      }
      case "disconnect": {
        const { error } = await db.rpc("intel_drive_disconnect");
        if (error) throw error;
        await db.from("intel_audit").insert({ action: "drive_disconnect", actor });
        return json({ success: true });
      }
      case "scan": return json({ success: true, ...(await scan(db)) });
      default: throw new HttpError(400, "unknown_action");
    }
  } catch (e) {
    if (e instanceof HttpError) return json({ success: false, error: e.message, details: e.details ?? null }, e.status);
    console.error(e);
    return json({ success: false, error: "internal_error" }, 500);
  }
});
