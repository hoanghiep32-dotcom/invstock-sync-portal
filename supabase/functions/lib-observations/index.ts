// lib-observations: Factbook (quan sát tài chính theo kỳ) cho Fundamental Monitor, spec v2 (2026-12-07).
// GET  ?action=monitor&ticker=MBB[&mode=preview]
//        Production (mặc định, chỉ admin từ 23/12/2026): chỉ quan sát đã xác minh (verified) và được phép hiện.
//        Preview nội bộ (mode=preview): chỉ admin; thêm quan sát ứng viên, gắn nhãn chưa xác minh.
//        Trả: defs (danh mục chỉ số), obs, sources (S1… của bản nghiên cứu chứa số gốc), gaps (chỉ số chưa có số / bị loại khỏi hiển thị).
// POST (admin) { action: "list", ticker }                         mọi quan sát kể cả đã loại, kèm nguồn
//            | { action: "verify", obs_id, source_locator, note? } đã đối chiếu tài liệu gốc → verified
//            | { action: "reject", obs_id, note }                 loại (sai số/sai phạm vi), bắt buộc ghi lý do
//            | { action: "reopen", obs_id, note? }                trở lại ứng viên
//            | { action: "log", obs_id }                          nhật ký thay đổi
// Không ghi vào lib_records/payload. Không tự nâng trạng thái.
// Từ Metric Registry (2026-12-16): Monitor chỉ dùng mã status=active; mã draft/hold không hiện.
// reg_14 (2026-12-18): dòng chuẩn hóa (source_vintage 'NORM:…') bị ẩn khỏi monitor, danh sách và bộ đếm cho tới khi Founder
// quyết định ưu tiên riêng; không duyệt/loại/mở lại được qua hàm này (đọc lại qua lib_registry_norm_readback).
// Bước 4b (23/12/2026): production hiện đúng một số cho mỗi chuỗi kỳ, lấy dòng ưu tiên nếu có.
import { cors, json, serviceClient, requireAdmin, HttpError } from "../_shared/common.ts";

const OBS = "obs_id,ticker,exchange,metric_id,period_type,period_end,scope,definition_version,value,unit,value_raw,unit_raw,name_raw,period_raw,classification,verification_raw,source_ids,method,missing_reason,preview_ok,record_id,note_version_id,json_pointer,status,source_locator,review_note,reviewed_at,created_at,is_preferred,period_start,nature,lineage";
const DEFS = "metric_id,sector,grp,sort,is_core,name_vi,unit,flow,definition,scope_note,chart_ok";
const NORM = "NORM:*"; // mẫu PostgREST cho source_vintage của dòng chuẩn hóa
const tickerOf = (v: unknown) => {
  const t = String(v ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9]{2,10}$/.test(t)) throw new HttpError(400, "invalid_ticker");
  return t;
};
const text = (v: unknown, max: number) => {
  const s = String(v ?? "").trim();
  if (s.length > max) throw new HttpError(400, `field_too_long_${max}`);
  return s || null;
};

async function sourcesFor(db: any, obs: any[]) {
  const ids = [...new Set(obs.map((o) => o.record_id).filter(Boolean))];
  if (!ids.length) return {};
  const { data, error } = await db.from("lib_records").select("record_id,payload->sources").in("record_id", ids);
  if (error) throw error;
  const out: Record<string, unknown[]> = {};
  for (const r of data ?? []) {
    out[r.record_id] = (Array.isArray(r.sources) ? r.sources : []).map((s: any) => ({
      id: s.id, title: s.title ?? null, locator: s.locator ?? null, published_on: s.published_on ?? null, tier: s.tier ?? null,
    }));
  }
  return out;
}

async function monitor(db: any, ticker: string, preview: boolean) {
  const [d, o] = await Promise.all([
    db.from("lib_metric_defs").select(DEFS).eq("status", "active").order("grp").order("sort"),
    db.from("lib_observations").select(OBS).eq("ticker", ticker).neq("status", "rejected").not("source_vintage", "like", NORM).order("period_end"),
  ]);
  if (d.error || o.error) throw d.error || o.error;
  const all = o.data ?? [];
  if (!all.length) return { ticker, mode: preview ? "preview" : "production", defs: [], obs: [], sources: {}, gaps: [], counts: { total: 0, verified: 0 } };
  const sectors = new Set(all.map((x: any) => (d.data ?? []).find((m: any) => m.metric_id === x.metric_id)?.sector));
  const defs = (d.data ?? []).filter((m: any) => sectors.has(m.sector));
  // Bước 4b (23/12/2026): mỗi mã, chỉ tiêu, loại kỳ, kỳ, phạm vi chỉ hiện một số. Có dòng ưu tiên (is_preferred) thì production
  // chỉ hiện dòng đó; preview vẫn hiện mọi dòng nhưng dòng ưu tiên đứng trước để bảng và biểu đồ lấy đúng số ưu tiên.
  const seriesKey = (x: any) => [x.metric_id, x.period_type, x.period_start ?? "", x.period_end, x.scope].join("|");
  const preferredKeys = new Set(all.filter((x: any) => x.is_preferred && x.status === "verified").map(seriesKey));
  const shown = all
    .filter((x: any) => x.preview_ok && (preview || x.status === "verified"))
    .filter((x: any) => preview || !preferredKeys.has(seriesKey(x)) || x.is_preferred)
    .sort((a: any, b: any) => a.period_end.localeCompare(b.period_end) || Number(Boolean(b.is_preferred)) - Number(Boolean(a.is_preferred)));
  const hiddenGaps = all.filter((x: any) => !x.preview_ok).map((x: any) => ({ metric_id: x.metric_id, period_type: x.period_type, period_end: x.period_end, reason: x.missing_reason || "Không dùng để hiển thị (khác định nghĩa hoặc là proxy)", value: x.value, unit: x.unit }));
  const has = new Set(shown.map((x: any) => x.metric_id));
  const missing = defs.filter((m: any) => m.is_core && !has.has(m.metric_id) && !hiddenGaps.some((g: any) => g.metric_id === m.metric_id))
    .map((m: any) => ({ metric_id: m.metric_id, reason: preview ? "Chưa có quan sát trong Factbook" : (all.some((x: any) => x.metric_id === m.metric_id) ? "Có số ứng viên, chưa xác minh" : "Chưa có quan sát trong Factbook") }));
  return {
    ticker, mode: preview ? "preview" : "production", defs, obs: shown, sources: await sourcesFor(db, shown),
    gaps: [...missing, ...hiddenGaps],
    counts: { total: all.length, verified: all.filter((x: any) => x.status === "verified").length },
  };
}

async function one(db: any, id: unknown) {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, "obs_id_required");
  const { data, error } = await db.from("lib_observations").select(OBS + ",source_vintage").eq("obs_id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, "obs_not_found");
  if (String(data.source_vintage ?? "").startsWith("NORM:")) throw new HttpError(409, "normalized_row_locked");
  const { source_vintage: _sv, ...obs } = data;
  return obs;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const svc = serviceClient();
  const db = svc.schema("invstock");
  try {
    if (req.method === "GET") {
      const u = new URL(req.url);
      if (u.searchParams.get("action") !== "monitor") throw new HttpError(400, "unknown_action");
      const ticker = tickerOf(u.searchParams.get("ticker"));
      // 23/12/2026 (Founder): Số liệu chỉ dành cho Admin, kể cả bản production; người chưa đăng nhập hay thành viên thường nhận 401/403.
      await requireAdmin(req, svc);
      const preview = u.searchParams.get("mode") === "preview";
      return json({ success: true, ...(await monitor(db, ticker, preview)) }, 200, { "Cache-Control": "no-store" });
    }
    if (req.method !== "POST") return json({ success: false, error: "method_not_allowed" }, 405);
    const actor = await requireAdmin(req, svc);
    const body = await req.json().catch(() => ({}));
    if (body.action === "list") {
      const ticker = tickerOf(body.ticker);
      const [d, o] = await Promise.all([
        db.from("lib_metric_defs").select(DEFS).order("grp").order("sort"),
        db.from("lib_observations").select(OBS).eq("ticker", ticker).not("source_vintage", "like", NORM).order("metric_id").order("period_end"),
      ]);
      if (d.error || o.error) throw d.error || o.error;
      return json({ success: true, defs: d.data, obs: o.data, sources: await sourcesFor(db, o.data ?? []) });
    }
    if (body.action === "tickers") {
      const { data, error } = await db.from("lib_observations").select("ticker,status").not("source_vintage", "like", NORM);
      if (error) throw error;
      const by: Record<string, { ticker: string; total: number; verified: number; candidate: number; rejected: number }> = {};
      for (const r of data ?? []) {
        const x = by[r.ticker] ??= { ticker: r.ticker, total: 0, verified: 0, candidate: 0, rejected: 0 };
        x.total++; (x as any)[r.status]++;
      }
      return json({ success: true, tickers: Object.values(by) });
    }
    if (body.action === "verify" || body.action === "reject" || body.action === "reopen") {
      const cur = await one(db, body.obs_id);
      const note = text(body.note, 1000);
      const now = new Date().toISOString();
      let patch: Record<string, unknown>;
      if (body.action === "verify") {
        const loc = text(body.source_locator, 300);
        if (!loc) throw new HttpError(400, "source_locator_required");
        if (cur.value === null) throw new HttpError(400, "cannot_verify_missing_value");
        if (cur.status === "rejected") throw new HttpError(409, "reopen_first");
        patch = { status: "verified", source_locator: loc, review_note: note ?? cur.review_note, reviewed_by: actor, reviewed_at: now };
      } else if (body.action === "reject") {
        if (!note) throw new HttpError(400, "note_required");
        patch = { status: "rejected", review_note: note, reviewed_by: actor, reviewed_at: now };
      } else {
        if (cur.status === "candidate") return json({ success: true, obs: cur });
        // Mở lại một quan sát đã loại: không được trùng khóa với quan sát khác đang hiệu lực.
        patch = { status: "candidate", review_note: note ?? cur.review_note, reviewed_by: actor, reviewed_at: now };
      }
      const { data, error } = await db.from("lib_observations").update(patch).eq("obs_id", cur.obs_id).eq("status", cur.status).select(OBS).maybeSingle();
      if (error) {
        if ((error as any).code === "23505") throw new HttpError(409, "duplicate_active_observation");
        throw error;
      }
      if (!data) throw new HttpError(409, "changed_by_someone_else");
      return json({ success: true, obs: data });
    }
    if (body.action === "log") {
      const cur = await one(db, body.obs_id);
      const { data, error } = await db.from("lib_observation_log").select("log_id,action,actor,at,before,after").eq("obs_id", cur.obs_id).order("at", { ascending: false }).limit(50);
      if (error) throw error;
      return json({ success: true, log: data });
    }
    throw new HttpError(400, "unknown_action");
  } catch (e) {
    if (e instanceof HttpError) return json({ success: false, error: e.message }, e.status);
    console.error("lib-observations-error", e);
    return json({ success: false, error: (e as any)?.message ?? "lib_observations_failed" }, 500);
  }
});
