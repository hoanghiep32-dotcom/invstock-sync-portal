// Gói Intelligence dạng tệp phẳng (lệnh Founder 13c, 24/12/2026). Đặc tả cho ChatGPT: docs/intelligence/INTEL_PACKAGE_INTERFACE_v001.md
//   01_INTELLIGENCE/<MÃ>/<MÃ>_<THESIS|DAILY>_<YYYYMMDD>_vNNN.json   nội dung
//   01_INTELLIGENCE/<MÃ>/<MÃ>_<THESIS|DAILY>_<YYYYMMDD>_vNNN.md     bản đọc
//   01_INTELLIGENCE/<MÃ>/<MÃ>_<THESIS|DAILY>_<YYYYMMDD>_vNNN_MANIFEST.json  cờ ready + SHA-256 từng tệp + điều khoản giao nhận
// Kết quả kiểm: rejected (manifest / tệp / hash sai: sửa rồi đặt manifest mới), hold (theo điều khoản manifest: khung lạ, lệch gói cha,
// cùng phiên bản khác hash, DAILY chưa có nền kích hoạt), no_op (trùng hash), accepted.

export const FLAT_MANIFEST = /^([A-Z0-9]{2,10})_(THESIS|DAILY)_(\d{8})_v(\d{3})_MANIFEST\.json$/;

export const FLAT_RULES = {
  THESIS: { kind: "INVSTOCK_INTELLIGENCE_THESIS_MANIFEST", allowed_action: "STAGE_THESIS_BASELINE_ONLY" },
  DAILY: { kind: "INVSTOCK_INTELLIGENCE_DAILY_MANIFEST", allowed_action: "STAGE_DAILY_SESSION_ONLY" },
} as const;

export const FLAT_TERMS: Record<string, unknown> = {
  activate_on_import: false,
  publication_allowed: false,
  on_unknown_schema_or_parent_mismatch: "HOLD",
  on_duplicate_same_hash: "NO_OP",
  on_same_version_different_hash: "HOLD",
};

export type FlatName = { ticker: string; type: "THESIS" | "DAILY"; ymd: string; version: number; packageId: string };

export function parseFlatName(name: string): FlatName | null {
  const m = FLAT_MANIFEST.exec(name);
  if (!m) return null;
  return { ticker: m[1], type: m[2] as "THESIS" | "DAILY", ymd: m[3], version: Number(m[4]), packageId: `${m[1]}_${m[2]}_${m[3]}_v${m[4]}` };
}

/** Kiểm manifest (không đọc tệp). Lỗi ở đây là rejected. */
export function checkFlatManifest(m: any, n: FlatName, folderTicker: string) {
  const errors: string[] = [];
  const rule = FLAT_RULES[n.type];
  if (n.ticker !== folderTicker) errors.push(`Mã trong tên tệp (${n.ticker}) khác thư mục ${folderTicker}`);
  if (m?.kind !== rule.kind) errors.push(`manifest.kind phải là ${rule.kind}`);
  if (m?.package_id !== n.packageId) errors.push(`manifest.package_id phải là ${n.packageId}`);
  if (String(m?.ticker ?? "").toUpperCase() !== n.ticker) errors.push(`manifest.ticker phải là ${n.ticker}`);
  if (m?.version !== n.version) errors.push(`manifest.version phải là ${n.version} (theo tên tệp v${String(n.version).padStart(3, "0")})`);
  if (String(m?.hash_algorithm ?? "").toUpperCase() !== "SHA-256") errors.push("manifest.hash_algorithm phải là SHA-256");
  if (m?.allowed_action !== rule.allowed_action) errors.push(`manifest.allowed_action phải là ${rule.allowed_action}`);
  for (const [k, v] of Object.entries(FLAT_TERMS)) if (m?.[k] !== v) errors.push(`manifest.${k} phải là ${JSON.stringify(v)}`);
  const files = Array.isArray(m?.files) ? m.files : [];
  const want = [`${n.packageId}.json`, `${n.packageId}.md`];
  for (const w of want) {
    const hits = files.filter((f: any) => f?.file_name === w);
    if (hits.length !== 1) { errors.push(`manifest.files phải có đúng một dòng ${w}`); continue; }
    if (!/^[0-9a-f]{64}$/.test(String(hits[0].sha256 ?? ""))) errors.push(`${w}: sha256 phải là 64 ký tự hex thường`);
    if (!Number.isInteger(hits[0].bytes)) errors.push(`${w}: bytes phải là số nguyên`);
  }
  const extra = files.filter((f: any) => !want.includes(f?.file_name)).map((f: any) => String(f?.file_name ?? "(trống)"));
  if (extra.length) errors.push(`manifest.files có tệp ngoài khung: ${extra.join(", ")}`);
  if (n.type === "DAILY" && !String(m?.thesis_package_id ?? "").trim()) errors.push("DAILY: manifest.thesis_package_id thiếu (package_id của nền THESIS đã kích hoạt)");
  return errors;
}

/** Khung chuẩn cho intel_ingest_v2 từ JSON gốc; JSON gốc được lưu nguyên ở intel_runs.payload. */
export function synthFlat(doc: any, n: FlatName) {
  const errors: string[] = [], warnings: string[] = [];
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return { errors: ["JSON không phải object"], warnings, synth: null as any };
  if (n.type === "THESIS") {
    if (String(doc.ticker ?? "").toUpperCase() !== n.ticker) errors.push(`ticker trong JSON (${doc.ticker ?? "(trống)"}) khác ${n.ticker}`);
    const ver = String(doc.version ?? "");
    if (ver && ver !== `v${String(n.version).padStart(3, "0")}` && ver !== String(n.version)) errors.push(`version trong JSON (${ver}) khác tên tệp`);
    if (doc.run != null || doc.package_type != null) warnings.push("THESIS dạng tệp phẳng không cần khối run / package_type; giữ trong payload");
    const cutoff = /^\d{4}-\d{2}-\d{2}$/.test(String(doc.as_of_vn ?? "")) ? doc.as_of_vn : `${n.ymd.slice(0, 4)}-${n.ymd.slice(4, 6)}-${n.ymd.slice(6, 8)}`;
    return { errors, warnings, synth: {
      package_type: "THESIS", interface_version: "13c-flat",
      run: { ticker: n.ticker, run_key: n.packageId, cutoff, summary: typeof doc.question === "string" ? doc.question : null },
      hypotheses: doc.hypotheses, watchlist: doc.watchlist,
    } };
  }
  const run = doc.run && typeof doc.run === "object" ? doc.run : null;
  if (!run) errors.push("DAILY thiếu khối run");
  else {
    if (String(run.ticker ?? "").toUpperCase() !== n.ticker) errors.push(`run.ticker (${run.ticker ?? "(trống)"}) khác ${n.ticker}`);
    if (run.run_key && run.run_key !== n.packageId) warnings.push(`run.run_key (${run.run_key}) khác package_id; website dùng package_id ${n.packageId} làm khóa`);
  }
  for (const k of Object.keys(doc)) if (!["run", "events", "impacts", "hypothesis_updates", "watch_updates", "package_type", "version"].includes(k))
    warnings.push(`Khối ${k} không thuộc khung DAILY, giữ trong payload`);
  const synth = { package_type: "DAILY", interface_version: "13c-flat", run: { ...(run ?? {}), run_key: n.packageId },
    events: doc.events ?? [], impacts: doc.impacts ?? [], hypothesis_updates: doc.hypothesis_updates ?? [], watch_updates: doc.watch_updates ?? [] };
  return { errors, warnings, synth };
}

/** Nền "tạm thời": manifest.review_status TEMPORARY / PROVISIONAL, hoặc review_status trong JSON bắt đầu bằng "Tạm thời". */
export const isProvisional = (m: any, doc: any) =>
  ["TEMPORARY", "PROVISIONAL"].includes(String(m?.review_status ?? "").toUpperCase()) || /^tạm thời/i.test(String(doc?.review_status ?? "").trim());
