// lib-intel: InvStock Intelligence (Handoff v1.2, 2026-12-16) — Hub, tab Intelligence từng mã, Admin › Intelligence.
// Pilot: mọi hành động cần admin. Khi intel_settings.audience = 'members', thành viên đã duyệt (reader_members) gọi được
// access / hub / ticker và chỉ thấy phiên đã xuất bản (không bao giờ thấy sandbox, hash, danh sách phiên hay link nội bộ).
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
//      { action: "settings_save", ... } | { action: "schedule_save", ..., reason } | { action: "schedule_toggle", schedule_id, active, reason }
//      | { action: "schedule_delete", schedule_id, reason }
//      Từ 22/12/2026 lịch giữ ở Supabase: 3 hành động lịch chỉ tài khoản Founder bấm được, bắt buộc lý do, ghi intel_audit (trước/sau).
//      { action: "audit", run_id? }
//      { action: "access" }                        ai cũng gọi được: { admin, member, audience, can_view }
//      { action: "confirm", run_id }              (admin) người duyệt xác nhận một phiên đã tự xuất bản
//      { action: "members" } | { action: "member_set", user_id, active, note? }  (admin) danh sách thành viên được xem
// files = { "update.json": "<text>", "brief.md"?: "<text>", "detail.md"?: "<text>", "manifest.json"?: "<text>" }
// SHA-256 của gói = sha256 của các dòng "tên:sha256(file)\n" xếp theo tên. Không bao giờ trả link nội bộ (Google Drive…) ra trang đọc.
import { cors, json, serviceClient, requireAdmin, requireFounder, callerId, HttpError } from "../_shared/common.ts";
import { packageOf, validate } from "../_shared/intel.ts";

const RUN_LIST = "run_id,ticker,run_key,source,package_kind,interface_version,sandbox,template,cutoff,packaged_on,finished_at,data_status,check_status,priority,material_change,summary,package_sha256,files,counts,state,approved_sha256,approved_by,approved_at,auto_published,hold_until,published_at,closed_at,close_reason,created_at";
// Người đọc không phải admin chỉ nhận các trường này của một phiên.
const MEMBER_FIELDS = ["run_id", "ticker", "template", "cutoff", "packaged_on", "finished_at", "data_status", "check_status", "priority", "material_change", "summary", "counts", "state", "published_at", "created_at"];
const forMember = (r: any) => ({ ...Object.fromEntries(MEMBER_FIELDS.map((k) => [k, r[k] ?? null])), auto_unconfirmed: Boolean(r.auto_published && !r.approved_by), sandbox: false });
const withFlags = (r: any) => ({ ...r, auto_unconfirmed: Boolean(r.auto_published && !r.approved_by) });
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
async function audit(db: any, action: string, actor: string | null, run: { run_id?: string; ticker?: string } | null, detail: unknown = null) {
  await db.from("intel_audit").insert({ action, actor, run_id: run?.run_id ?? null, ticker: run?.ticker ?? null, detail });
}

/* ---------- Đọc ---------- */

// Trạng thái lịch theo đặc tả INTELLIGENCE_SCHEDULE_SYNC_SPEC_v001: tách khỏi trạng thái kiểm tra/ưu tiên/xuất bản.
// NO_SCHEDULE → "Chưa có lịch" (không bao giờ quá hạn); PAUSED/EXPIRED không sinh quá hạn mới; chỉ tính các lượt nằm trong
// khoảng hiệu lực; sau giờ dự kiến mà còn trong thời gian ân hạn → "Chờ dữ liệu phiên"; quá ân hạn chưa có gói → STALE.
// Gói sandbox không tính là đã giao; gói đã nhận nhưng chưa duyệt vẫn tính là đã giao.
function scheduleState(rows: any[], lastRunAt: string | null, status?: string | null) {
  if (status === "NO_SCHEDULE") return { state: "no_schedule" };
  if (status === "PAUSED") return { state: "paused" };
  const now = Date.now();
  const inWindow = (r: any, at: number) => (!r.effective_from || at >= Date.parse(r.effective_from)) && (!r.effective_until || at <= Date.parse(r.effective_until));
  const act = rows.filter((r) => r.active);
  if (status === "EXPIRED" || (act.length && act.every((r) => r.effective_until && Date.parse(r.effective_until) < now))) {
    const until = act.map((r) => r.effective_until).filter(Boolean).sort().pop() ?? null;
    return { state: "expired", until };
  }
  if (!act.length) return { state: "no_schedule" };
  // Giờ Việt Nam = UTC+7. Tìm lượt dự kiến gần nhất đã qua và lượt kế tiếp trong ±8 ngày.
  let lastAt: number | null = null, lastGrace = 0, next: number | null = null;
  for (let d = -8; d <= 8; d++) {
    for (const r of act) {
      const vn = new Date(now + 7 * 3600e3 + d * 86400e3);
      const wd = ((vn.getUTCDay() + 6) % 7) + 1;
      if (!(r.weekdays ?? []).includes(wd)) continue;
      const [hh, mm] = String(r.local_time).split(":").map(Number);
      const at = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate(), hh, mm) - 7 * 3600e3;
      if (!inWindow(r, at)) continue;
      if (at <= now && (lastAt === null || at > lastAt)) { lastAt = at; lastGrace = r.grace_minutes ?? 120; }
      if (at > now && (next === null || at < next)) next = at;
    }
  }
  const out = { last_due: lastAt ? new Date(lastAt).toISOString() : null, next: next ? new Date(next).toISOString() : null };
  if (lastAt === null) return { state: "upcoming", ...out };
  const delivered = lastRunAt && Date.parse(lastRunAt) >= lastAt;
  if (delivered) return { state: "on_time", ...out };
  return { state: now <= lastAt + lastGrace * 60e3 ? "waiting" : "stale", ...out };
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
  // Lịch tính theo mọi gói thật đã nhận (kể cả đang chờ duyệt), không theo những gì người đọc được thấy.
  const delivered = admin ? runs : await visibleRuns(db, true);
  const rows = (p.data ?? []).map((pr: any) => {
    const mine = runs.filter((r: any) => r.ticker === pr.ticker).map(admin ? withFlags : forMember);
    const latest = mine[0] ?? null;
    const lastReal = delivered.find((r: any) => r.ticker === pr.ticker && !r.sandbox) ?? null;
    return {
      ticker: pr.ticker, template: pr.template, note: admin ? pr.note : null,
      latest, runs: mine.length,
      published: mine.find((r: any) => r.state === "published") ?? null,
      schedule: scheduleState((sch.data ?? []).filter((x: any) => x.ticker === pr.ticker), lastReal?.created_at ?? null, pr.schedule_status),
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
  const sstat = prof.data?.schedule_status ?? null;
  const lastDelivered = (admin ? runs : await visibleRuns(db, true, [ticker])).find((r: any) => !r.sandbox)?.created_at ?? null;
  const profile = prof.data ? (admin ? prof.data : { ticker: prof.data.ticker, template: prof.data.template, schedule_status: sstat }) : null;
  if (!latest) return { ticker, profile, run: null, runs: [], schedule: scheduleState(sch.data ?? [], lastDelivered, sstat) };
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
    ticker, profile,
    run: { ...(admin ? withFlags(latest) : forMember(latest)), brief_md: stripInternalLinks(full.data.brief_md), detail_md: stripInternalLinks(full.data.detail_md), coverage: full.data.coverage,
      research_impact: full.data.research_impact, historical_checks: Array.isArray(pl.historical_checks) ? pl.historical_checks : [],
      signals: Array.isArray(pl.signals) ? pl.signals : [], trends: Array.isArray(pl.trends) ? pl.trends : [], active_alerts: Array.isArray(pl.active_alerts) ? pl.active_alerts : [] },
    events, hypotheses: hyp.data ?? [], watch: wat.data ?? [], observations, evidence,
    runs: admin ? runs.map((r: any) => ({ run_id: r.run_id, run_key: r.run_key, state: r.state, sandbox: r.sandbox, cutoff: r.cutoff, check_status: r.check_status, priority: r.priority, created_at: r.created_at, published_at: r.published_at })) : [],
    schedule: scheduleState(sch.data ?? [], lastDelivered, sstat),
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
    // Admin: mọi hành động. Thành viên đã duyệt (khi audience = 'members'): chỉ access / hub / ticker, chỉ bản đã xuất bản.
    let actor: string | null = null, member = false;
    try { actor = await requireAdmin(req, svc); }
    catch (e) {
      if (!(e instanceof HttpError) || !["not_admin", "not_signed_in"].includes(e.message)) throw e;
      const uid = e.message === "not_admin" ? await callerId(req, svc) : null;
      if (uid) {
        const { data } = await db.from("reader_members").select("user_id").eq("user_id", uid).eq("is_active", true).maybeSingle();
        member = Boolean(data);
      }
      if (body.action === "access") return json({ success: true, admin: false, member, audience: s.audience, can_view: member && s.audience === "members" }, 200, { "Cache-Control": "no-store" });
      if (!["hub", "ticker"].includes(body.action) || !member || s.audience !== "members") throw e.message === "not_signed_in" ? e : new HttpError(403, member ? "intel_not_open_to_members" : "not_member");
    }
    const admin = Boolean(actor);
    switch (body.action) {
      case "access": return json({ success: true, admin: true, member: true, audience: s.audience, can_view: true }, 200, { "Cache-Control": "no-store" });
      case "hub": return json({ success: true, ...(await hub(db, admin, s)) }, 200, { "Cache-Control": "no-store" });
      case "ticker": return json({ success: true, ...(await tickerView(db, tickerOf(body.ticker), admin)) }, 200, { "Cache-Control": "no-store" });
      case "runs": {
        let q = db.from("intel_runs").select(RUN_LIST).order("created_at", { ascending: false }).limit(300);
        if (body.ticker) q = q.eq("ticker", tickerOf(body.ticker));
        const [r, p, sch] = await Promise.all([q, db.from("intel_profiles").select("*").order("sort"), db.from("intel_schedules").select("*").order("ticker")]);
        if (r.error || p.error || sch.error) throw r.error || p.error || sch.error;
        return json({ success: true, runs: r.data, profiles: p.data, schedules: sch.data, settings: s });
      }
      case "thesis_baselines": {
        // Lệnh 13c: nền luận điểm (gói THESIS thật) theo mã: staged / active / superseded, nhãn tạm thời. Chỉ admin.
        const { data, error } = await db.from("intel_runs").select("run_id,ticker,package_id,review_status,provisional,baseline_state,cutoff,created_at,activated_at,activation_reason,counts,intel_watch(needs_review)")
          .eq("package_type", "THESIS").eq("sandbox", false).not("package_id", "is", null).order("ticker").order("created_at", { ascending: false }).limit(100);
        if (error) throw error;
        const rows = (data ?? []).map(({ intel_watch, ...r }: any) => ({ ...r, watch_needs_review: (intel_watch ?? []).filter((w: any) => w.needs_review).length }));
        return json({ success: true, baselines: rows }, 200, { "Cache-Control": "no-store" });
      }
      case "thesis_activate": {
        const founder = await requireFounder(req, svc);
        const reason = text(body.reason, 300);
        if (!reason) throw new HttpError(400, "reason_required");
        const { data, error } = await db.rpc("intel_thesis_activate", { p_run: uuidOf(body.run_id), p_actor: founder, p_reason: reason });
        if (error) throw new HttpError(String(error.message).includes("not_founder") ? 403 : 400, String(error.message));
        return json({ success: true, ...data });
      }
      case "daily_board": {
        // Lệnh 13b: bản đọc nhanh phiên DAILY theo ngày (cutoff), lọc mã và P0–P3, tác động theo giả thuyết. Chỉ admin.
        const day = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date ?? "")) ? String(body.date) : null;
        let q = db.from("intel_runs").select("run_id,ticker,run_key,package_type,sandbox,cutoff,data_status,check_status,priority,material_change,summary,brief_md,detail_md,coverage,research_impact,state,created_at,package_sha256")
          .eq("package_type", "DAILY").order("cutoff", { ascending: false }).order("created_at", { ascending: false }).limit(200);
        if (day) q = q.eq("cutoff", day);
        if (body.ticker) q = q.eq("ticker", tickerOf(body.ticker));
        if (["P0", "P1", "P2", "P3"].includes(String(body.priority ?? ""))) q = q.eq("priority", body.priority);
        if (body.include_sandbox === false) q = q.eq("sandbox", false);
        const { data: runs, error } = await q;
        if (error) throw error;
        const ids = (runs ?? []).map((r: any) => r.run_id);
        const tickers = [...new Set((runs ?? []).map((r: any) => r.ticker))];
        const [imp, hyp, wat, thesis, days] = await Promise.all([
          ids.length ? db.from("intel_event_impacts").select("run_id,ticker,hyp_key,direction,impact,mechanism,confidence,counterevidence,next_check,metric_id,intel_events(event_key,title,event_date,published_at,theme,source_tier,source_refs,status)").in("run_id", ids) : { data: [] },
          ids.length ? db.from("intel_hypotheses").select("run_id,hyp_key,statement,status,reason,update_kind").in("run_id", ids) : { data: [] },
          ids.length ? db.from("intel_watch").select("run_id,watch_key,hyp_key,metric,metric_id,observed_value,period,breached,breached_basis,status,registry_status,needs_review,review_reasons").in("run_id", ids) : { data: [] },
          tickers.length ? db.from("intel_runs").select("run_id,ticker,sandbox,cutoff,created_at,package_id,baseline_state,provisional,intel_hypotheses(hyp_key,statement,status,update_kind,mechanism,invalidation,evidence_needed,evidence_note),intel_watch(watch_key,hyp_key,origin,metric,metric_id,metric_ids,input_metric_ids,comparison,period,review_date,review_date_origin,required_evidence,action,needs_review,review_reasons,registry_status,full_path)").eq("package_type", "THESIS").in("ticker", tickers).or("sandbox.eq.true,baseline_state.eq.active").order("created_at", { ascending: false }).limit(50) : { data: [] },
          db.from("intel_runs").select("cutoff").eq("package_type", "DAILY").order("cutoff", { ascending: false }).limit(500),
        ]);
        for (const x of [imp, hyp, wat, thesis, days] as any[]) if (x.error) throw x.error;
        const latestThesis: Record<string, any> = {};
        for (const t of (thesis.data ?? []) as any[]) { const k = `${t.ticker}|${t.sandbox}`; if (!latestThesis[k]) latestThesis[k] = t; }
        const out = (runs ?? []).map((r: any) => {
          const th = latestThesis[`${r.ticker}|${r.sandbox}`];
          const impacts = ((imp.data ?? []) as any[]).filter((x) => x.run_id === r.run_id);
          const keys = [...new Set([...(th?.intel_hypotheses ?? []).map((h: any) => h.hyp_key), ...impacts.map((x) => x.hyp_key ?? "(không gắn giả thuyết)")])];
          const updates = ((hyp.data ?? []) as any[]).filter((x) => x.run_id === r.run_id);
          return { ...r,
            by_hypothesis: keys.map((k) => ({ hyp_key: k, statement: (th?.intel_hypotheses ?? []).find((h: any) => h.hyp_key === k)?.statement ?? updates.find((u) => u.hyp_key === k)?.statement ?? null,
              update: updates.find((u) => u.hyp_key === k) ?? null, impacts: impacts.filter((x) => (x.hyp_key ?? "(không gắn giả thuyết)") === k) })),
            watch_updates: ((wat.data ?? []) as any[]).filter((x) => x.run_id === r.run_id),
            thesis_run: th ? { run_id: th.run_id, cutoff: th.cutoff, package_id: th.package_id ?? null, provisional: th.provisional === true, watchlist: th.intel_watch ?? [] } : null };
        });
        const dates = [...new Set(((days.data ?? []) as any[]).map((x) => x.cutoff).filter(Boolean))].slice(0, 60);
        return json({ success: true, date: day, runs: out, dates }, 200, { "Cache-Control": "no-store" });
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
      case "confirm": {
        const r = await loadRun(db, uuidOf(body.run_id));
        if (!r.auto_published || r.approved_by) throw new HttpError(409, "not_auto_or_already_confirmed");
        if (!["approved", "published"].includes(r.state)) throw new HttpError(409, `cannot_confirm_from_${r.state}`);
        const { error } = await db.from("intel_runs").update({ approved_by: actor }).eq("run_id", r.run_id).is("approved_by", null);
        if (error) throw error;
        await audit(db, "confirm", actor, r, { sha256: r.package_sha256 });
        return json({ success: true });
      }
      case "members": {
        const { data: list, error } = await svc.auth.admin.listUsers({ page: 1, perPage: 500 });
        if (error) throw error;
        const [{ data: mem, error: me }, { data: adm, error: ae }] = await Promise.all([
          db.from("reader_members").select("user_id,is_active,approved_at,note"),
          db.from("research_reviewers").select("user_id").eq("is_active", true).eq("reviewer_role", "admin"),
        ]);
        if (me || ae) throw me || ae;
        const users = (list?.users ?? []).map((u: any) => {
          const m = (mem ?? []).find((x: any) => x.user_id === u.id);
          return { user_id: u.id, email: u.email, created_at: u.created_at, last_sign_in_at: u.last_sign_in_at ?? null,
            admin: (adm ?? []).some((x: any) => x.user_id === u.id), member: Boolean(m?.is_active), approved_at: m?.is_active ? m.approved_at : null, note: m?.note ?? null };
        }).sort((a: any, b: any) => Number(b.member) - Number(a.member) || String(a.email).localeCompare(String(b.email)));
        return json({ success: true, users, audience: s.audience }, 200, { "Cache-Control": "no-store" });
      }
      case "member_set": {
        const uid = uuidOf(body.user_id, "user_id");
        const row = { user_id: uid, is_active: Boolean(body.active), approved_by: actor, approved_at: new Date().toISOString(), updated_at: new Date().toISOString(), note: text(body.note, 200) };
        const { error } = await db.from("reader_members").upsert(row);
        if (error) throw error;
        await audit(db, "member_set", actor, null, { user_id: uid, active: row.is_active });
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
        const founder = await requireFounder(req, svc);
        const reason = text(body.reason, 300);
        if (!reason) throw new HttpError(400, "reason_required");
        const ticker = tickerOf(body.ticker);
        if (!["AM", "PM", "DAILY", "WEEKLY"].includes(body.slot)) throw new HttpError(400, "invalid_slot");
        if (!/^\d{1,2}:\d{2}$/.test(String(body.local_time ?? ""))) throw new HttpError(400, "invalid_time");
        const weekdays = Array.isArray(body.weekdays) ? body.weekdays.map(Number).filter((n: number) => n >= 1 && n <= 7) : [1, 2, 3, 4, 5];
        const { data: before } = await db.from("intel_schedules").select("*").eq("ticker", ticker).eq("slot", body.slot).maybeSingle();
        const row = { ticker, slot: body.slot, local_time: body.local_time, weekdays, grace_minutes: Math.max(0, Math.min(1440, Number(body.grace_minutes ?? 90) || 0)),
          active: body.active === true, note: text(body.note, 300), updated_at: new Date().toISOString() };
        const { data, error } = await db.from("intel_schedules").upsert(row, { onConflict: "ticker,slot" }).select("*").single();
        if (error) throw error;
        await audit(db, "schedule_save", founder, { ticker }, { reason, before: before ?? null, after: data });
        return json({ success: true, schedule: data });
      }
      case "schedule_toggle": {
        const founder = await requireFounder(req, svc);
        const reason = text(body.reason, 300);
        if (!reason) throw new HttpError(400, "reason_required");
        const id = uuidOf(body.schedule_id, "schedule_id");
        const { data: before, error: be } = await db.from("intel_schedules").select("*").eq("schedule_id", id).maybeSingle();
        if (be) throw be;
        if (!before) throw new HttpError(404, "schedule_not_found");
        const { data, error } = await db.from("intel_schedules").update({ active: body.active === true, updated_at: new Date().toISOString() }).eq("schedule_id", id).select("*").single();
        if (error) throw error;
        await audit(db, body.active === true ? "schedule_resume" : "schedule_pause", founder, { ticker: before.ticker }, { reason, schedule_id: id, before: { active: before.active }, after: { active: data.active } });
        return json({ success: true, schedule: data });
      }
      case "schedule_delete": {
        const founder = await requireFounder(req, svc);
        const reason = text(body.reason, 300);
        if (!reason) throw new HttpError(400, "reason_required");
        const id = uuidOf(body.schedule_id, "schedule_id");
        const { data, error } = await db.from("intel_schedules").delete().eq("schedule_id", id).select("*").maybeSingle();
        if (error) throw error;
        await audit(db, "schedule_delete", founder, { ticker: data?.ticker }, { reason, before: data });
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
