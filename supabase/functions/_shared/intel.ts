// Dùng chung cho lib-intel (Admin nhập ZIP) và lib-intel-drive (bộ quét Cloud 2): đọc gói, tính SHA-256 gói, kiểm tra theo interface.
// SHA-256 của gói = sha256 của các dòng "tên:sha256(file)\n" xếp theo tên (bỏ BOM đầu file).
import { HttpError, sha256Hex } from "./common.ts";

const enc = new TextEncoder();
export const FILE_NAMES = ["update.json", "brief.md", "detail.md", "manifest.json"];
const MAX_FILE = 2_000_000;

export async function packageOf(files: unknown) {
  if (!files || typeof files !== "object") throw new HttpError(400, "files_required");
  const f = files as Record<string, unknown>;
  const list: { name: string; bytes: number; sha256: string }[] = [];
  const texts: Record<string, string> = {};
  for (const name of FILE_NAMES) {
    if (f[name] === undefined || f[name] === null) continue;
    if (typeof f[name] !== "string") throw new HttpError(400, `file_not_text_${name}`);
    const s = (f[name] as string).replace(/^\uFEFF/, "");
    const b = enc.encode(s);
    if (b.length > MAX_FILE) throw new HttpError(413, `file_too_large_${name}`);
    texts[name] = s;
    list.push({ name, bytes: b.length, sha256: await sha256Hex(b) });
  }
  if (!texts["update.json"]) throw new HttpError(400, "update_json_required");
  let payload: any;
  try { payload = JSON.parse(texts["update.json"]); } catch { throw new HttpError(400, "update_json_invalid"); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new HttpError(400, "update_json_not_object");
  list.sort((a, b) => a.name.localeCompare(b.name));
  const sha = await sha256Hex(enc.encode(list.map((x) => `${x.name}:${x.sha256}\n`).join("")));
  return { payload, texts, list, sha };
}

// Kiểm tra theo interface (lõi bắt buộc + mảng tùy chọn). Lỗi chặn nhận gói; cảnh báo chỉ hiện cho admin.
export function validate(p: any) {
  const errors: string[] = [], warnings: string[] = [];
  const t = String(p.ticker ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9]{2,10}$/.test(t)) errors.push("ticker thiếu hoặc sai dạng");
  if (!String(p.run_key ?? "").trim()) errors.push("run_key thiếu");
  const check = p.check_status == null ? null : String(p.check_status).toUpperCase();
  const prio = p.priority == null ? null : String(p.priority).toUpperCase();
  if (check && !["COMPLETE", "PARTIAL", "FAILED"].includes(check)) errors.push(`check_status không hợp lệ: ${p.check_status}`);
  if (prio && !["P0", "P1", "P2", "P3"].includes(prio)) errors.push(`priority không hợp lệ: ${p.priority}`);
  if (prio === "P3" && check !== "COMPLETE") errors.push("P3 chỉ hợp lệ khi check_status = COMPLETE (partial/failed không bao giờ là P3)");
  for (const k of ["events", "hypotheses", "watch", "observations", "evidence"]) {
    if (p[k] !== undefined && p[k] !== null && !Array.isArray(p[k])) errors.push(`${k} phải là mảng`);
  }
  (Array.isArray(p.events) ? p.events : []).forEach((e: any, i: number) => {
    if (!String(e?.local_key ?? e?.event_key ?? "").trim()) errors.push(`events[${i}] thiếu local_key`);
    if (!String(e?.title ?? "").trim()) warnings.push(`events[${i}] thiếu tiêu đề`);
  });
  const obs = Array.isArray(p.observations) ? p.observations : [];
  obs.forEach((o: any, i: number) => {
    if (o?.value === null || o?.value === undefined) { if (!String(o?.null_reason ?? "").trim()) warnings.push(`observations[${i}] (${o?.label ?? o?.metric_key}) trống mà không ghi lý do`); }
    else if (typeof o.value !== "number") errors.push(`observations[${i}] value phải là số hoặc null`);
  });
  if (!p.cutoff) warnings.push("Thiếu cutoff (ngày dữ liệu)");
  if (!check) warnings.push("Chưa có check_status: phiên hiện là \"chưa xác nhận kết quả kiểm tra\"");
  const sandbox = /SANDBOX|FIXTURE/i.test(String(p.kind ?? "")) || /SANDBOX/i.test(String(p.intended_visibility ?? "")) || p.publication_eligible === false;
  if (sandbox) warnings.push("Gói sandbox/fixture: chỉ admin xem, không bao giờ xuất bản được");
  const keys = obs.map((o: any) => String(o?.metric_key ?? ""));
  const unmapped = keys.filter((k: string) => k && !/^[A-Z][A-Z0-9_]{2,60}$/.test(k)).length;
  if (unmapped) warnings.push(`${unmapped}/${obs.length} chỉ tiêu dùng mã tạm (chưa theo Metric Registry), chỉ hiện dạng bảng`);
  return { ticker: t, errors, warnings, sandbox, check, prio };
}


// Gói THESIS / DAILY (lệnh Founder 13b, 24/12/2026): ChatGPT chấm tác động, website kiểm khung rồi lưu.
// update.json = { package_type: "THESIS" | "DAILY", interface_version?, run: {...}, events?, impacts?, hypotheses?, watch?,
//                 hypothesis_updates?, watch_updates? }
export const PACKAGE_TYPES = ["THESIS", "DAILY"];
export const packageType = (p: any, manifest?: any) => {
  const t = String(p?.package_type ?? manifest?.package_type ?? "").trim().toUpperCase();
  return PACKAGE_TYPES.includes(t) ? t : null;
};
const DIRECTIONS = ["positive", "negative", "mixed", "unclear", "neutral"];

export function validateV2(p: any) {
  const errors: string[] = [], warnings: string[] = [];
  const type = packageType(p);
  if (!type) errors.push("package_type phải là THESIS hoặc DAILY");
  const run = p?.run && typeof p.run === "object" && !Array.isArray(p.run) ? p.run : null;
  if (!run) errors.push("thiếu khối run");
  const r = run ?? {};
  const t = String(r.ticker ?? p?.ticker ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9]{2,10}$/.test(t)) errors.push("run.ticker thiếu hoặc sai dạng");
  if (!String(r.run_key ?? "").trim()) errors.push("run.run_key thiếu");
  if (!/^\d{4}-\d{2}-\d{2}/.test(String(r.cutoff ?? ""))) errors.push("run.cutoff thiếu (YYYY-MM-DD)");
  const ds = r.data_status == null ? null : String(r.data_status).toUpperCase();
  const prio = r.priority == null ? null : String(r.priority).toUpperCase();
  if (prio && !["P0", "P1", "P2", "P3"].includes(prio)) errors.push(`run.priority không hợp lệ: ${r.priority}`);
  if (prio === "P3" && ds !== "COMPLETE") errors.push("P3 chỉ hợp lệ khi run.data_status = COMPLETE");
  if (type === "DAILY" && !prio) errors.push("DAILY cần run.priority (P0–P3)");
  if (type === "DAILY" && !ds) warnings.push("DAILY thiếu run.data_status");
  if (r.material_change != null && typeof r.material_change !== "boolean") errors.push("run.material_change phải là true/false");
  const arrays = type === "THESIS" ? ["hypotheses", "watch", "events", "impacts"] : ["events", "impacts", "hypothesis_updates", "watch_updates"];
  for (const k of ["events", "impacts", "hypotheses", "watch", "hypothesis_updates", "watch_updates"]) {
    if (p?.[k] !== undefined && p[k] !== null && !Array.isArray(p[k])) errors.push(`${k} phải là mảng`);
    else if (p?.[k] != null && !arrays.includes(k)) warnings.push(`${k} không thuộc gói ${type}, vẫn lưu theo khung`);
  }
  const list = (k: string) => (Array.isArray(p?.[k]) ? p[k] : []);
  const evKeys = new Set<string>();
  list("events").forEach((e: any, i: number) => {
    const k = String(e?.event_key ?? "").trim();
    if (!k) errors.push(`events[${i}] thiếu event_key`); else evKeys.add(k);
    if (!String(e?.title ?? "").trim()) errors.push(`events[${i}] thiếu title`);
    if (e?.published_at != null && !/^\d{4}-\d{2}-\d{2}T/.test(String(e.published_at))) errors.push(`events[${i}].published_at phải là ISO 8601`);
    if (!Array.isArray(e?.source_refs) || !e.source_refs.length) warnings.push(`events[${i}] thiếu source_refs`);
  });
  list("impacts").forEach((x: any, i: number) => {
    const k = String(x?.event_key ?? "").trim();
    if (!k) errors.push(`impacts[${i}] thiếu event_key`);
    else if (!evKeys.has(k)) warnings.push(`impacts[${i}] trỏ tới sự kiện ${k} không có trong gói (phải đã có từ gói trước)`);
    if (!DIRECTIONS.includes(String(x?.direction ?? "").toLowerCase())) errors.push(`impacts[${i}].direction phải là positive/negative/mixed/unclear`);
    if (!String(x?.hyp_key ?? "").trim()) warnings.push(`impacts[${i}] thiếu hyp_key`);
  });
  list("hypotheses").forEach((h: any, i: number) => {
    if (!String(h?.hyp_key ?? "").trim()) errors.push(`hypotheses[${i}] thiếu hyp_key`);
    if (!String(h?.statement ?? "").trim()) errors.push(`hypotheses[${i}] thiếu statement`);
  });
  list("hypothesis_updates").forEach((h: any, i: number) => {
    if (!String(h?.hyp_key ?? "").trim()) errors.push(`hypothesis_updates[${i}] thiếu hyp_key`);
    if (!String(h?.status ?? "").trim()) errors.push(`hypothesis_updates[${i}] thiếu status`);
  });
  list("watch").forEach((w: any, i: number) => {
    if (!String(w?.metric_id ?? w?.metric ?? "").trim()) errors.push(`watch[${i}] thiếu metric_id`);
  });
  list("watch_updates").forEach((w: any, i: number) => {
    if (!String(w?.metric_id ?? "").trim()) errors.push(`watch_updates[${i}] thiếu metric_id`);
    const v = w?.value ?? w?.gia_tri ?? w?.["giá trị"];
    if (v !== null && v !== undefined && typeof v !== "number") errors.push(`watch_updates[${i}] giá trị phải là số hoặc null`);
    if (w?.breached != null && typeof w.breached !== "boolean") errors.push(`watch_updates[${i}].breached phải là true/false`);
  });
  if (type === "THESIS" && !list("hypotheses").length) errors.push("THESIS cần ít nhất một giả thuyết (hypotheses)");
  return { type, ticker: t, errors, warnings, prio };
}
