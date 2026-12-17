// lib-intel: InvStock Intelligence (Handoff v1.2, 2026-12-16) — Hub, tab Intelligence từng mã, Admin › Intelligence.
// Pilot: mọi hành động cần admin (intel_settings.audience = 'admin'). Khi mở cho thành viên, chỉ đọc bản đã xuất bản.
//
// POST { action: "hub" }                          tổng quan các mã đang theo dõi + sự kiện gần đây
//      { action: "ticker", ticker }               phiên mới nhất của một mã: brief, sự kiện + tác động, giả thuyết, theo dõi, chỉ tiêu, nguồn
//      { action: "runs", ticker? }                (admin) danh sách phiên, không kèm payload
//      { action: "run", run_id }                  (admin) một phiên đầy đủ, kèm payload gốc
//      { action: "preview", files }               (admin) kiểm tra gói, trả SHA-256 của gói; không ghi gì
//      { action: "commit", files, approved_sha256 } (admin) nhận gói nếu đúng hash đã xem trước
//      { action: "approve", run_id, sha256 }      (admin) duyệt đúng hash
//      { action: "publish", run_id }              (admin) xuất bản (chặn: sandbox, dừng khẩn, chưa duyệt)
//      { action: "withdraw" | "reject", run_id, reason }
//      { action: "settings_save", ... } | { action: "schedule_save", ... } | { action: "schedule_delete", schedule_id }
//      { action: "audit", run_id? }
// files = { "update.json": "<text>", "brief.md"?: "<text>", "detail.md"?: "<text>", "manifest.json"?: "<text>" }
// SHA-256 của gói = sha256 của các dòng "tên:sha256(file)\n" xếp theo tên. Không bao giờ trả link nội bộ (Google Drive…) ra trang đọc.
import { cors, json, serviceClient, requireAdmin, HttpError, sha256Hex } from "../_shared/common.ts";

const enc = new TextEncoder();
const FILE_NAMES = ["update.json", "brief.md", "detail.md", "manifest.json"];
const MAX_FILE = 2_000_000;
const RUN_LIST = "run_id,ticker,run_key,source,package_kind,interface_version,sandbox,template,cutoff,packaged_on,finished_at,data_status,check_status,priority,material_change,summary,package_sha256,files,counts,state,approved_sha256,approved_at,hold_until,published_at,closed_at,close_reason,created_at";
const tickerOf = (v: unknown) => {
  const t = String(v ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9]{2,10}$/.test(t)) throw new HttpError(400, "invalid_ticker");
  return t;
};
const uuidOf = (v: unknown, name = "run_id") => {
  if (typeof v !== "string" || !/^[0-9a-f-]{36}$/i.test(v)) throw new HttpError(400, `${name}_required`);
  return v;
};
const text = (v: unknown, max: number) => {
  const s = String(v ?? "").trim();
  if (s.length > max) throw new HttpError(400, `field_too_long_${max}`);
  return s || null;
};
// Link nội bộ (Drive/Docs/OneDrive, đường dẫn máy) không được lộ ra trang đọc.
const INTERNAL = /(drive\.google\.com|docs\.google\.com|1drv\.ms|onedrive\.live\.com|sharepoint\.com|^[a-z]:\\|^\/Users\/)/i;
function publicLocator(loc: string | null) {
  if (!loc) return { locator: null, internal: false };
  const parts = loc.split("|").map((x) => x.trim());
  const kept = parts.filter((p) => !INTERNAL.test(p));
  return { locator: kept.join(" | ") || null, internal: kept.length !== parts.length };
}
const stripInternalLinks = (md: string | null) =>
  md ? md.replace(/\[([^\]]*)\]\((https?:\/\/[^)]+)\)/g, (m, t, u) => INTERNAL.test(u) ? t : m)
    .replace(/https?:\/\/\S+/g, (u) => INTERNAL.test(u) ? "[link nội bộ]" : u) : md;

async function settings(db: any) {
  const { data, error } = await db.from("intel_settings").select("*").eq("id", 1).single();
  if (error) throw error;
  return data;
}
async function audit(db: any, action: string, actor: string, run: { run_id?: string; ticker?: string } | null, detail: unknown = null) {
  await db.from("intel_audit").insert({ action, actor, run_id: run?.run_id ?? null, ticker: run?.ticker ?? null, detail });
}

/* ---------- Kiểm tra gói ---------- */

async function packageOf(files: unknown) {
  if (!files || typeof files !== "object") throw new HttpError(400, "files_required");
  const f = files as Record<string, unknown>;
  const list: { name: string; bytes: number; sha256: string }[] = [];
  const texts: Record<string, string> = {};
  for (const name of FILE_NAMES) {
    if (f[name] === undefined || f[name] === null) continue;
    if (typeof f[name] !== "string") throw new HttpError(400, `file_not_text_${name}`);
    const s = (f[name] as string).replace(/^﻿/, "");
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
function validate(p: any) {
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

/* ---------- Đọc ---------- */

function scheduleState(rows: any[], lastRunAt: string | null) {
  const act = rows.filter((r) => r.active);
  if (!act.length) return { state: "no_schedule" };
  // Giờ Việt Nam = UTC+7. Tìm lượt dự kiến gần nhất đã qua (kể cả thời gian ân hạn) trong 8 ngày.
  const now = Date.now();
  let lastDue: number | null = null, next: number | null = null;
  for (let d = -8; d <= 8; d++) {
    for (const r of act) {
      const vn = new Date(now + 7 * 3600e3 + d * 86400e3);
      const wd = ((vn.getUTCDay() + 6) % 7) + 1;
      if (!(r.weekdays ?? []).includes(wd)) continue;
      const [hh, mm] = String(r.local_time).split(":").map(Number);
      const at = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate(), hh, mm) - 7 * 3600e3;
      const due = at + (r.grace_minutes ?? 90) * 60e3;
      if (due <= now && (lastDue === null || at > lastDue)) lastDue = at;
      if (at > now && (next === null || at < next)) next = at;
    }
  }
  const stale = lastDue !== null && (!lastRunAt || Date.parse(lastRunAt) < lastDue);
  return { state: stale ? "stale" : "on_time", last_due: lastDue ? new Date(lastDue).toISOString() : null, next: next ? new Date(next).toISOString() : null };
}

async function visibleRuns(db: any, admin: boolean, tickers?: string[]) {
  let q = db.from("intel_runs").select(RUN_LIST).neq("state", "rejected").order("created_at", { ascending: false }).limit(500);
  if (!admin) q = q.eq("state", "published");
  if (tickers) q = q.in("ticker", tickers);
  const { data, error } = await q;
  if (error) throw error;
  return data ?? [];
}

async function hub(db: any, admin: boolean, s: any) {
  const [p, sch] = await Promise.all([
    db.from("intel_profiles").select("*").eq("active", true).order("sort"),
    db.from("intel_schedules").select("*"),
  ]);
  if (p.error || sch.error) throw p.error || sch.error;
  const runs = await visibleRuns(db, admin);
  const rows = (p.data ?? []).map((pr: any) => {
    const mine = runs.filter((r: any) => r.ticker === pr.ticker);
    const latest = mine[0] ?? null;
    const lastReal = mine.find((r: any) => !r.sandbox) ?? null;
    return {
      ticker: pr.ticker, template: pr.template, note: pr.note,
      latest, runs: mine.length,
      published: mine.find((r: any) => r.state === "published") ?? null,
      schedule: scheduleState((sch.data ?? []).filter((x: any) => x.ticker === pr.ticker), lastReal?.created_at ?? null),
    };
  });
  // Sự kiện gần đây: theo phiên đang hiện của từng mã.
  const runIds = rows.map((r: any) => r.latest?.run_id).filter(Boolean);
  let events: any[] = [];
  if (runIds.length) {
    const { data, error } = await db.from("intel_event_impacts")
      .select("ticker,impact,next_check,hypothesis_keys,run_id,intel_events(event_key,title,event_date,event_window,published_on,theme,status,reference_value,unit)")
      .in("run_id", runIds);
    if (error) throw error;
    events = (data ?? []).map((x: any) => ({ ...x.intel_events, ticker: x.ticker, impact: x.impact, next_check: x.next_check, hypothesis_keys: x.hypothesis_keys }));
  }
  return { settings: publicSettings(s, admin), rows, events };
}

const publicSettings = (s: any, admin: boolean) => admin ? s : { audience: s.audience };

async function tickerView(db: any, ticker: string, admin: boolean) {
  const runs = await visibleRuns(db, admin, [ticker]);
  const latest = runs[0];
  const [prof, sch] = await Promise.all([
    db.from("intel_profiles").select("*").eq("ticker", ticker).maybeSingle(),
    db.from("intel_schedules").select("*").eq("ticker", ticker),
  ]);
  if (prof.error || sch.error) throw prof.error || sch.error;
  if (!latest) return { ticker, profile: prof.data, run: null, runs: [], schedule: scheduleState(sch.data ?? [], null) };
  const [full, imp, hyp, wat, evd] = await Promise.all([
    db.from("intel_runs").select("brief_md,detail_md,coverage,research_impact,payload").eq("run_id", latest.run_id).single(),
    db.from("intel_event_impacts").select("impact,direction,hypothesis_keys,next_check,counterevidence,metric_id,dimension,intel_events(event_key,title,event_date,event_window,published_on,theme,status,reference_value,unit,source_refs)").eq("run_id", latest.run_id),
    db.from("intel_hypotheses").select("hyp_key,statement,status,invalidation,evidence_refs").eq("run_id", latest.run_id).order("sort"),
    db.from("intel_watch").select("metric,threshold,required_evidence,action,review_date,status,metric_id,dimension,threshold_value,threshold_op").eq("run_id", latest.run_id).order("sort"),
    db.from("intel_evidence").select("source_key,label,locator,published_on,tier,status").eq("run_id", latest.run_id).order("source_key"),
  ]);
  for (const r of [full, imp, hyp, wat, evd]) if (r.error) throw r.error;
  const pl = full.data.payload ?? {};
  const observations = (Array.isArray(pl.observations) ? pl.observations : []).map((o: any) => ({
    key: o.observation_key ?? null, metric_key: o.metric_key ?? null, label: o.label ?? o.metric_key ?? "", period: o.period ?? null,
    scope: o.scope ?? null, unit: o.unit ?? null, value: typeof o.value === "number" ? o.value : null, null_reason: o.null_reason ?? null,
    nature: o.nature ?? null, verification: o.verification_now ?? o.inherited_verification ?? null,
    source_refs: Array.isArray(o.source_refs) ? o.source_refs : [], hypothesis: o.hypothesis ?? null, next_update: o.next_update ?? null,
    method: typeof o.method === "string" ? o.method : null,
  }));
  const events = (imp.data ?? []).map((x: any) => ({ ...x.intel_events, impact: x.impact, direction: x.direction, hypothesis_keys: x.hypothesis_keys, next_check: x.next_check, counterevidence: x.counterevidence, metric_id: x.metric_id, dimension: x.dimension }))
    .sort((a: any, b: any) => String(b.event_date ?? b.event_window ?? "").localeCompare(String(a.event_date ?? a.event_window ?? "")));
  const evidence = (evd.data ?? []).map((e: any) => ({ ...e, ...publicLocator(e.locator) }));
  return {
    ticker, profile: prof.data,
    run: { ...latest, brief_md: stripInternalLinks(full.data.brief_md), detail_md: stripInternalLinks(full.data.detail_md), coverage: full.data.coverage,
      research_impact: full.data.research_impact, historical_checks: Array.isArray(pl.historical_checks) ? pl.historical_checks : [],
      signals: Array.isArray(pl.signals) ? pl.signals : [], trends: Array.isArray(pl.trends) ? pl.trends : [], active_alerts: Array.isArray(pl.active_alerts) ? pl.active_alerts : [] },
    events, hypotheses: hyp.data ?? [], watch: wat.data ?? [], observations, evidence,
    runs: admin ? runs.map((r: any) => ({ run_id: r.run_id, run_key: r.run_key, state: r.state, sandbox: r.sandbox, cutoff: r.cutoff, check_status: r.check_status, priority: r.priority, created_at: r.created_at, published_at: r.published_at })) : [],
    schedule: scheduleState(sch.data ?? [], runs.find((r: any) => !r.sandbox)?.created_at ?? null),
  };
}

async function loadRun(db: any, id: string) {
  const { data, error } = await db.from("intel_runs").select(RUN_LIST).eq("run_id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, "run_not_found");
  return data;
}

/* ---------- Máy chủ ---------- */

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ success: false, error: "method_not_allowed" }, 405);
  const svc = serviceClient();
  const db = svc.schema("invstock");
  try {
    const body = await req.json().catch(() => ({}));
    const s = await settings(db);
    // Pilot: chỉ admin. Khi audience = 'members', người đọc khác chỉ thấy bản đã xuất bản (danh sách thành viên làm ở PR sau).
    const actor = await requireAdmin(req, svc);
    const admin = true;
    switch (body.action) {
      case "hub": return json({ success: true, ...(await hub(db, admin, s)) }, 200, { "Cache-Control": "no-store" });
      case "ticker": return json({ success: true, ...(await tickerView(db, tickerOf(body.ticker), admin)) }, 200, { "Cache-Control": "no-store" });
      case "runs": {
        let q = db.from("intel_runs").select(RUN_LIST).order("created_at", { ascending: false }).limit(300);
        if (body.ticker) q = q.eq("ticker", tickerOf(body.ticker));
        const [r, p, sch] = await Promise.all([q, db.from("intel_profiles").select("*").order("sort"), db.from("intel_schedules").select("*").order("ticker")]);
        if (r.error || p.error || sch.error) throw r.error || p.error || sch.error;
        return json({ success: true, runs: r.data, profiles: p.data, schedules: sch.data, settings: s });
      }
      case "run": {
        const id = uuidOf(body.run_id);
        const { data, error } = await db.from("intel_runs").select("*").eq("run_id", id).maybeSingle();
        if (error) throw error;
        if (!data) throw new HttpError(404, "run_not_found");
        return json({ success: true, run: data });
      }
      case "preview": {
        const pk = await packageOf(body.files);
        const v = validate(pk.payload);
        const { data: dup } = await db.from("intel_runs").select("run_id,package_sha256,state").eq("run_key", String(pk.payload.run_key ?? "")).maybeSingle();
        return json({ success: true, sha256: pk.sha, files: pk.list, ...v, run_key: pk.payload.run_key ?? null, cutoff: pk.payload.cutoff ?? null,
          template: pk.payload.template ?? null, summary: pk.payload.summary ?? null,
          counts: Object.fromEntries(["events", "hypotheses", "watch", "observations", "evidence"].map((k) => [k, Array.isArray(pk.payload[k]) ? pk.payload[k].length : 0])),
          existing: dup ? { run_id: dup.run_id, same_hash: dup.package_sha256 === pk.sha, state: dup.state } : null });
      }
      case "commit": {
        const pk = await packageOf(body.files);
        if (body.approved_sha256 !== pk.sha) throw new HttpError(409, "hash_mismatch", { expected: pk.sha });
        const v = validate(pk.payload);
        if (v.errors.length) throw new HttpError(422, "package_invalid", v.errors);
        const { data, error } = await db.rpc("intel_ingest", { p_payload: pk.payload, p_brief: pk.texts["brief.md"] ?? null, p_detail: pk.texts["detail.md"] ?? null,
          p_sha: pk.sha, p_files: pk.list, p_source: "upload", p_actor: actor });
        if (error) throw new HttpError(422, String(error.message || error).replace(/^intel: /, ""));
        return json({ success: true, run_id: data, sha256: pk.sha, sandbox: v.sandbox });
      }
      case "approve": {
        const r = await loadRun(db, uuidOf(body.run_id));
        if (r.sandbox) throw new HttpError(409, "sandbox_not_publishable");
        if (r.state !== "received") throw new HttpError(409, `cannot_approve_from_${r.state}`);
        if (body.sha256 !== r.package_sha256) throw new HttpError(409, "hash_mismatch");
        const { error } = await db.from("intel_runs").update({ state: "approved", approved_sha256: r.package_sha256, approved_by: actor, approved_at: new Date().toISOString() }).eq("run_id", r.run_id).eq("state", "received");
        if (error) throw error;
        await audit(db, "approve", actor, r, { sha256: r.package_sha256 });
        return json({ success: true });
      }
      case "publish": {
        const r = await loadRun(db, uuidOf(body.run_id));
        if (s.kill_switch) throw new HttpError(423, "kill_switch_on");
        if (r.sandbox) throw new HttpError(409, "sandbox_not_publishable");
        if (r.state !== "approved" || r.approved_sha256 !== r.package_sha256) throw new HttpError(409, "approve_first");
        const now = new Date().toISOString();
        const prev = await db.from("intel_runs").update({ state: "superseded", closed_at: now, closed_by: actor }).eq("ticker", r.ticker).eq("state", "published").select("run_id");
        if (prev.error) throw prev.error;
        const { error } = await db.from("intel_runs").update({ state: "published", published_by: actor, published_at: now }).eq("run_id", r.run_id).eq("state", "approved");
        if (error) throw error;
        await audit(db, "publish", actor, r, { superseded: (prev.data ?? []).map((x: any) => x.run_id) });
        return json({ success: true });
      }
      case "withdraw":
      case "reject": {
        const r = await loadRun(db, uuidOf(body.run_id));
        const reason = text(body.reason, 1000);
        if (!reason) throw new HttpError(400, "reason_required");
        const allowed = body.action === "withdraw" ? ["published", "approved"] : ["received", "approved"];
        if (!allowed.includes(r.state)) throw new HttpError(409, `cannot_${body.action}_from_${r.state}`);
        const state = body.action === "withdraw" ? "withdrawn" : "rejected";
        const { error } = await db.from("intel_runs").update({ state, close_reason: reason, closed_by: actor, closed_at: new Date().toISOString() }).eq("run_id", r.run_id).eq("state", r.state);
        if (error) throw error;
        await audit(db, body.action, actor, r, { reason });
        return json({ success: true });
      }
      case "settings_save": {
        const patch: Record<string, unknown> = { updated_at: new Date().toISOString(), updated_by: actor };
        if (body.publish_policy !== undefined) {
          if (!["MANUAL_PILOT", "AUTO_PHASE_1", "AUTO_PHASE_2"].includes(body.publish_policy)) throw new HttpError(400, "invalid_policy");
          patch.publish_policy = body.publish_policy;
        }
        if (body.p0_hold_minutes !== undefined) {
          const n = Number(body.p0_hold_minutes);
          if (!Number.isInteger(n) || n < 0 || n > 2880) throw new HttpError(400, "invalid_hold");
          patch.p0_hold_minutes = n;
        }
        if (body.kill_switch !== undefined) patch.kill_switch = Boolean(body.kill_switch);
        if (body.audience !== undefined) {
          if (!["admin", "members"].includes(body.audience)) throw new HttpError(400, "invalid_audience");
          patch.audience = body.audience;
        }
        const { data, error } = await db.from("intel_settings").update(patch).eq("id", 1).select("*").single();
        if (error) throw error;
        await audit(db, "settings", actor, null, { before: s, after: data });
        return json({ success: true, settings: data });
      }
      case "schedule_save": {
        const ticker = tickerOf(body.ticker);
        if (!["AM", "PM", "DAILY", "WEEKLY"].includes(body.slot)) throw new HttpError(400, "invalid_slot");
        if (!/^\d{1,2}:\d{2}$/.test(String(body.local_time ?? ""))) throw new HttpError(400, "invalid_time");
        const weekdays = Array.isArray(body.weekdays) ? body.weekdays.map(Number).filter((n: number) => n >= 1 && n <= 7) : [1, 2, 3, 4, 5];
        const row = { ticker, slot: body.slot, local_time: body.local_time, weekdays, grace_minutes: Math.max(0, Math.min(1440, Number(body.grace_minutes ?? 90) || 0)),
          active: body.active !== false, note: text(body.note, 300), updated_at: new Date().toISOString() };
        const { data, error } = await db.from("intel_schedules").upsert(row, { onConflict: "ticker,slot" }).select("*").single();
        if (error) throw error;
        await audit(db, "schedule_save", actor, { ticker }, row);
        return json({ success: true, schedule: data });
      }
      case "schedule_delete": {
        const id = uuidOf(body.schedule_id, "schedule_id");
        const { data, error } = await db.from("intel_schedules").delete().eq("schedule_id", id).select("ticker,slot").maybeSingle();
        if (error) throw error;
        await audit(db, "schedule_delete", actor, { ticker: data?.ticker }, data);
        return json({ success: true });
      }
      case "audit": {
        let q = db.from("intel_audit").select("audit_id,run_id,ticker,action,actor,at,detail").order("at", { ascending: false }).limit(200);
        if (body.run_id) q = q.eq("run_id", uuidOf(body.run_id));
        const { data, error } = await q;
        if (error) throw error;
        return json({ success: true, items: data });
      }
      default: throw new HttpError(400, "unknown_action");
    }
  } catch (e) {
    if (e instanceof HttpError) return json({ success: false, error: e.message, details: e.details ?? null }, e.status);
    console.error(e);
    return json({ success: false, error: "internal_error" }, 500);
  }
});
