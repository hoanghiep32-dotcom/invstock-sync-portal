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

