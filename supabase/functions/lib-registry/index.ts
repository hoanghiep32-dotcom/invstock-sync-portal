// lib-registry: InvStock Metric Registry (giai đoạn 1, 2026-12-16). Một registry chung kế thừa Factbook (lib_metric_defs).
// Mọi action đều cần admin (POST JSON { action, ... }):
//   catalog                                   danh mục chỉ tiêu (mọi trạng thái), ánh xạ alias còn hiệu lực, đối tượng, các bản xuất
//   validate { ticker, observations[] }       kiểm mã cũ trong một gói: mapped / held (có ánh xạ nhưng không nhập) / unmapped (Chờ ánh xạ)
//   queue                                     mã cũ trong các phiên Intelligence đã nhận (intel_runs.payload) chưa có ánh xạ
//   alias_save { ticker, legacy_key, action, target_metric_id?, dims?, scope?, period_type_rule?, label_raw?, note? }
//                                             thêm ánh xạ mới hoặc đổi ánh xạ → tạo version mới, version cũ chuyển retired (không ghi đè)
//   alias_retire { alias_id, note }
//   metric_status { metric_id, status, note } đổi trạng thái mã (draft | active | hold | deprecated)
//   entity_save { entity_id, name, kind, ticker?, parent_entity_id?, members?, note? }
//   export { effective_at? }                  tạo bản Registry vN trong database (invstock.lib_registry_build_export_scoped, từ 22/12/2026
//                                             kèm khối import_scope: chỉ mã active nhập được; nội dung = body::text,
//                                             sha256 trên đúng chuỗi đó). Bộ quét lib-intel-drive tự đẩy file lên Cloud 2 / 04_SYNC_REPORTS.
//   export_get { version }                    tải lại đúng từng byte, kiểm sha256
//   export_approve_preview { version }        (chỉ Founder) số chỉ tiêu nhập được/chưa nhập được, sha256, khác biệt so với bản trước;
//                                             (reg_33) khối proposal: mã sẽ bật khi duyệt, mã giữ nháp và lý do
//   export_approve { version, sha256, shown } (chỉ Founder) duyệt đúng sha256 vừa xem; ghi nhật ký kèm thông tin đã hiện.
//                                             Website không bao giờ tự gọi; không tự đổi trạng thái mã.
// (2026-12-22, reg_20) Luồng ghi theo lô: stage → Founder duyệt → áp vào kho chính → hoàn tác theo lô.
//   batch_list                                các lô đã đăng ký và trạng thái
//   batch_preview { batch_key }               số dòng, mã băm lô, bộ kiểm, phạm vi Registry đã duyệt, bảng khớp / lệch / mới
//   batch_approve { batch_key, sha256, shown } (chỉ Founder) duyệt đúng mã băm vừa xem
//   batch_apply { batch_key, sha256 }         (chỉ Founder) áp lô đã duyệt: chỉ thêm dòng mới candidate, không đổi cờ ưu tiên
//   batch_rollback { batch_key, reason }      (chỉ Founder) xóa đúng các dòng lô đã thêm
//   pref_list                                 các đề xuất đổi dòng ưu tiên (reg_22) và trạng thái
//   pref_apply { change_id, reason }          (chỉ Founder) chuyển cờ ưu tiên đúng như đề xuất, ghi lý do
//   pref_revert { change_id, reason }         (chỉ Founder) trả hai dòng về như lúc đề xuất
//   pref_set_apply { set_key, reason }        (chỉ Founder, reg_29) đặt dòng ưu tiên đầu tiên cho cả danh sách PREFSET:<lô>
//   pref_set_revert { set_key, reason }       (chỉ Founder, reg_29) hoàn tác cả danh sách
// (2026-12-28, reg_54, lệnh 20) Đề xuất Registry duyệt từng mã:
//   proposal_list                             các đề xuất đã nhận kèm từng mã (quy tắc hiện có / đề xuất / khác biệt, mô phỏng vùng thử); không trả thân gói
//   proposal_item_decide { proposal_id, metric_id, decision: approved|rejected|pending, reason? }
//                                             (chỉ Founder) chỉ ghi nhận quyết định và nhật ký; không đổi quy tắc, trạng thái mã, không xuất Registry
// (2026-12-17) catalog trả thêm quan hệ mã, quan hệ đối tượng, biên nhận lô Research.
// Ngoài batch_apply/batch_rollback (qua hàm database lib_write_batch_*): không ghi lib_observations, không sửa gói gốc, không đổi trạng thái xác minh của quan sát.
import { cors, json, serviceClient, requireAdmin, requireFounder, HttpError, sha256Hex } from "../_shared/common.ts";

const DEFS = "metric_id,sector,grp,sort,is_core,name_vi,unit,flow,definition,scope_note,chart_ok,definition_version,status,kind,time_basis,formula_expr,formula_exec_allowed,unit_scale,currency,dimension_schema,parent_metric_id,review_status,review_note,valid_from,proposal_source,updated_at";
const ALIAS = "alias_id,source_system,ticker,legacy_key,label_raw,unit_raw,action,target_metric_id,dims,scope,period_type_rule,alias_version,status,import_allowed,source_review_file,source_review_sha256,note,decided_at,created_at,route_raw,batch_key";
const ENT = "entity_id,name,legal_name,kind,ticker,exchange,fiscal_year_end,valid_from,valid_to,status,aliases,parent_entity_id,members,note,source";
const EXP = "export_id,version,sha256,bytes,created_at,effective_at,approval_status,approved_at,file_name,drive_file_id,uploaded_at";
const NULL_TARGET_OK = ["SCENARIO_ONLY", "UNKNOWN", "MODEL_ONLY", "GAP_ONLY", "EVENT_ONLY"];
const ACTIONS = ["REUSE_EXISTING", "NEW_DEFINITION", "HOLD_DEFINITION", "HOLD_PERIOD_SCOPE", "HOLD_STAKE_BASIS", "DERIVED_ONLY", "GAP_ONLY", "EVENT_ONLY", "SCENARIO_ONLY", "MODEL_ONLY", "UNKNOWN"];
const SCOPES = ["consolidated", "separate", "research_loan_book", "regulatory_consolidated_tbc", "proxy", "unknown"];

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
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
// JSON có thứ tự khóa cố định để hash ổn định.
const canon = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canon((v as any)[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
};

async function log(db: any, object: string, object_id: string, action: string, actor: string, before: unknown, after: unknown) {
  const { error } = await db.from("lib_registry_log").insert({ object, object_id, action, actor, before, after });
  if (error) throw error;
}

async function activeAliases(db: any, ticker?: string) {
  let q = db.from("lib_metric_aliases").select(ALIAS).neq("status", "retired").order("ticker").order("legacy_key");
  if (ticker) q = q.eq("ticker", ticker);
  const { data, error } = await q;
  if (error) throw error;
  return data ?? [];
}

async function defsMap(db: any) {
  const { data, error } = await db.from("lib_metric_defs").select(DEFS).order("sector").order("grp").order("sort");
  if (error) throw error;
  return { list: data ?? [], by: new Map<string, any>((data ?? []).map((d: any) => [d.metric_id, d])) };
}

/** Kiểm một danh sách quan sát theo ánh xạ hiện hành. Mã lạ vào hàng Chờ ánh xạ, không chặn trạng thái chạy hằng ngày. */
function classify(obs: any[], aliases: any[], defs: Map<string, any>) {
  const byKey = new Map(aliases.map((a) => [a.legacy_key, a]));
  const seen = new Map<string, any>();
  for (const o of obs) {
    const key = String(o?.metric_key ?? "").trim();
    if (!key) continue;
    const x = seen.get(key) ?? { legacy_key: key, label_raw: o?.label ?? null, unit_raw: o?.unit ?? null, obs_count: 0, periods: [] as string[] };
    x.obs_count++; if (o?.period != null && x.periods.length < 12) x.periods.push(String(o.period));
    seen.set(key, x);
  }
  const mapped: any[] = [], held: any[] = [], unmapped: any[] = [];
  for (const x of seen.values()) {
    const a = byKey.get(x.legacy_key);
    if (!a) { unmapped.push(x); continue; }
    const def = a.target_metric_id ? defs.get(a.target_metric_id) : null;
    const row = { ...x, alias_id: a.alias_id, alias_version: a.alias_version, action: a.action, target_metric_id: a.target_metric_id, dims: a.dims, scope: a.scope, metric_status: def?.status ?? null };
    // Chỉ nhập khi ánh xạ đã duyệt và mã đích đang active.
    if (a.import_allowed && def?.status === "active") mapped.push(row);
    else held.push({ ...row, reason: !a.import_allowed ? `Ánh xạ ${a.action}${a.status !== "accepted" ? ` (${a.status})` : ""}` : `Mã ${a.target_metric_id} đang ${def?.status ?? "không tồn tại"}` });
  }
  return { mapped, held, unmapped, counts: { keys: seen.size, mapped: mapped.length, held: held.length, unmapped: unmapped.length } };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const svc = serviceClient();
  const db = svc.schema("invstock");
  try {
    if (req.method !== "POST") return json({ success: false, error: "method_not_allowed" }, 405);
    const actor = await requireAdmin(req, svc);
    const body = await req.json().catch(() => ({}));
    const a = String(body.action ?? "");

    if (a === "catalog") {
      const [{ list }, aliases, ents, exps] = await Promise.all([
        defsMap(db), activeAliases(db),
        db.from("lib_entities").select(ENT).order("entity_id"),
        db.from("lib_registry_exports").select(EXP).order("version", { ascending: false }).limit(20),
      ]);
      if (ents.error || exps.error) throw ents.error || exps.error;
      const [rel, erel, rc] = await Promise.all([
        db.from("lib_metric_relations").select("rel_id,child_metric_id,parent_metric_id,relation,compare_allowed,condition,status,source_file").neq("status", "retired").order("rel_id"),
        db.from("lib_entity_relations").select("rel_id,parent_entity_id,child_entity_id,basis,pct,as_of,valid_from,valid_to,status,source,note").neq("status", "retired").order("rel_id"),
        db.from("lib_registry_receipts").select("receipt_key,batch_key,source_file_name,source_sha256,status,registry_version,counts,drive_file_id,uploaded_at,created_at").order("receipt_id", { ascending: false }).limit(50),
      ]);
      if (rel.error || erel.error || rc.error) throw rel.error || erel.error || rc.error;
      return json({ success: true, defs: list, aliases, entities: ents.data, exports: exps.data, relations: rel.data, entity_relations: erel.data, receipts: rc.data });
    }

    if (a === "validate") {
      const ticker = tickerOf(body.ticker);
      const obs = Array.isArray(body.observations) ? body.observations.slice(0, 5000) : [];
      const [{ by }, aliases] = await Promise.all([defsMap(db), activeAliases(db, ticker)]);
      return json({ success: true, ticker, ...classify(obs, aliases, by) });
    }

    if (a === "queue") {
      const [{ by }, aliases, runs] = await Promise.all([
        defsMap(db), activeAliases(db),
        db.from("intel_runs").select("run_id,ticker,run_key,state,created_at,payload->observations").neq("state", "rejected").order("created_at", { ascending: false }).limit(200),
      ]);
      if (runs.error) throw runs.error;
      const out: Record<string, any> = {};
      for (const r of runs.data ?? []) {
        const c = classify(Array.isArray(r.observations) ? r.observations : [], aliases.filter((x: any) => x.ticker === r.ticker), by);
        const t = out[r.ticker] ??= { ticker: r.ticker, runs: 0, unmapped: new Map(), held: new Map(), mapped: new Set() };
        t.runs++;
        for (const u of c.unmapped) if (!t.unmapped.has(u.legacy_key)) t.unmapped.set(u.legacy_key, { ...u, run_key: r.run_key });
        for (const h of c.held) t.held.set(h.legacy_key, h);
        for (const m of c.mapped) t.mapped.add(m.legacy_key);
      }
      return json({ success: true, tickers: Object.values(out).map((t: any) => ({ ticker: t.ticker, runs: t.runs, mapped: t.mapped.size, held: [...t.held.values()], unmapped: [...t.unmapped.values()] })) });
    }

    if (a === "alias_save") {
      const ticker = tickerOf(body.ticker);
      const legacy_key = text(body.legacy_key, 120);
      if (!legacy_key) throw new HttpError(400, "legacy_key_required");
      const action = String(body.action_code ?? "");
      if (!ACTIONS.includes(action)) throw new HttpError(400, "invalid_action_code");
      const target = text(body.target_metric_id, 64);
      if (!NULL_TARGET_OK.includes(action) && !target) throw new HttpError(400, "target_metric_required");
      const { by } = await defsMap(db);
      if (target && !by.has(target)) throw new HttpError(400, "target_metric_not_found");
      const scope = text(body.scope, 40);
      if (scope && !SCOPES.includes(scope)) throw new HttpError(400, "invalid_scope");
      const dims = obj(body.dims);
      const ss = body.source_system === "record_path" ? "record_path" : "research_package";
      const { data: cur, error: ce } = await db.from("lib_metric_aliases").select(ALIAS).eq("ticker", ticker).eq("legacy_key", legacy_key).eq("source_system", ss).neq("status", "retired").order("alias_version", { ascending: false }).limit(1).maybeSingle();
      if (ce) throw ce;
      const same = cur && cur.action === action && cur.target_metric_id === target && canon(cur.dims) === canon(dims) && (cur.scope ?? null) === scope;
      if (same) {
        if (cur.status === "accepted") return json({ success: true, alias: cur, unchanged: true });
        const { data, error } = await db.from("lib_metric_aliases").update({ status: "accepted", decided_by: actor, decided_at: new Date().toISOString() }).eq("alias_id", cur.alias_id).select(ALIAS).single();
        if (error) throw error;
        await log(db, "alias", cur.alias_id, "accept", actor, { status: cur.status }, { status: "accepted" });
        return json({ success: true, alias: data });
      }
      const row = {
        source_system: ss, ticker, legacy_key, batch_key: cur?.batch_key ?? null,
        label_raw: text(body.label_raw, 200) ?? cur?.label_raw ?? null, unit_raw: text(body.unit_raw, 40) ?? cur?.unit_raw ?? null,
        action, target_metric_id: target, dims, scope, period_type_rule: text(body.period_type_rule, 40),
        alias_version: (cur?.alias_version ?? 0) + 1, status: "accepted", note: text(body.note, 1000),
        source_review_file: cur?.source_review_file ?? null, source_review_sha256: cur?.source_review_sha256 ?? null,
        decided_by: actor, decided_at: new Date().toISOString(),
      };
      if (cur) {
        const { error } = await db.from("lib_metric_aliases").update({ status: "retired" }).eq("alias_id", cur.alias_id).eq("status", cur.status);
        if (error) throw error;
      }
      const { data, error } = await db.from("lib_metric_aliases").insert(row).select(ALIAS).single();
      if (error) throw error;
      await log(db, "alias", data.alias_id, cur ? "new_version" : "create", actor, cur ?? null, data);
      return json({ success: true, alias: data });
    }

    if (a === "alias_retire") {
      const id = String(body.alias_id ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, "alias_id_required");
      const note = text(body.note, 1000);
      if (!note) throw new HttpError(400, "note_required");
      const { data, error } = await db.from("lib_metric_aliases").update({ status: "retired", note, decided_by: actor, decided_at: new Date().toISOString() }).eq("alias_id", id).neq("status", "retired").select(ALIAS).maybeSingle();
      if (error) throw error;
      if (!data) throw new HttpError(404, "alias_not_found");
      await log(db, "alias", id, "retire", actor, null, { note });
      return json({ success: true, alias: data });
    }

    if (a === "metric_status") {
      const id = text(body.metric_id, 64);
      const status = String(body.status ?? "");
      if (!["draft", "active", "hold", "deprecated"].includes(status)) throw new HttpError(400, "invalid_status");
      const note = text(body.note, 1000);
      const { data: cur, error: ce } = await db.from("lib_metric_defs").select(DEFS).eq("metric_id", id).maybeSingle();
      if (ce) throw ce;
      if (!cur) throw new HttpError(404, "metric_not_found");
      if (status === "deprecated" && !note) throw new HttpError(400, "note_required");
      if (cur.status === status) return json({ success: true, metric: cur, unchanged: true });
      const patch: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
      if (note) patch.review_note = note;
      if (status === "active" && !cur.valid_from) patch.valid_from = new Date().toISOString().slice(0, 10);
      const { data, error } = await db.from("lib_metric_defs").update(patch).eq("metric_id", id).select(DEFS).single();
      if (error) throw error;
      await log(db, "metric", id!, `status_${status}`, actor, { status: cur.status }, { status, note });
      return json({ success: true, metric: data });
    }

    if (a === "entity_save") {
      const id = String(body.entity_id ?? "").trim().toUpperCase();
      if (!/^ENT_[A-Z0-9_]{2,60}$/.test(id)) throw new HttpError(400, "invalid_entity_id");
      const kind = String(body.kind ?? "");
      if (!["company", "state_holder", "group", "fund", "other"].includes(kind)) throw new HttpError(400, "invalid_kind");
      const name = text(body.name, 200);
      if (!name) throw new HttpError(400, "name_required");
      const members = Array.isArray(body.members) ? body.members.map((m: unknown) => String(m).trim().toUpperCase()).filter(Boolean) : [];
      const row = { entity_id: id, name, kind, ticker: text(body.ticker, 10), parent_entity_id: text(body.parent_entity_id, 64), members, note: text(body.note, 500) };
      const { data: cur } = await db.from("lib_entities").select(ENT).eq("entity_id", id).maybeSingle();
      const { data, error } = await db.from("lib_entities").upsert(row).select(ENT).single();
      if (error) throw error;
      await log(db, "entity", id, cur ? "update" : "create", actor, cur ?? null, data);
      return json({ success: true, entity: data });
    }

    if (a === "export") {
      const eff = body.effective_at ? new Date(String(body.effective_at)) : new Date();
      if (Number.isNaN(eff.getTime())) throw new HttpError(400, "invalid_effective_at");
      const { data, error } = await db.rpc("lib_registry_build_export_scoped", { p_effective_at: eff.toISOString(), p_actor: actor });
      if (error) throw error;
      const ex = Array.isArray(data) ? data[0] : data;
      return json({ success: true, version: ex.version, sha256: ex.sha256, bytes: ex.bytes, file_name: ex.file_name });
    }

    if (a === "export_get") {
      // (reg_36) cùng số phiên bản có thể có một bản đã thay (superseded): tải theo export_id nếu có, nếu không lấy bản chưa bị thay.
      const id = Number(body.export_id);
      const v = Number(body.version);
      if (!(Number.isInteger(id) && id > 0) && !(Number.isInteger(v) && v >= 1)) throw new HttpError(400, "invalid_version");
      const q = db.from("lib_registry_exports").select(`${EXP},body_text`);
      const { data, error } = await (Number.isInteger(id) && id > 0 ? q.eq("export_id", id) : q.eq("version", v).neq("approval_status", "superseded")).maybeSingle();
      if (error) throw error;
      if (!data) throw new HttpError(404, "export_not_found");
      if (!data.body_text) throw new HttpError(409, "export_has_no_text");
      const { body_text, ...meta } = data;
      return json({ success: true, ...meta, text: body_text, sha_ok: (await sha256Hex(new TextEncoder().encode(body_text))) === data.sha256 });
    }

    if (a === "export_approve_preview") {
      await requireFounder(req, svc);
      const v = Number(body.version);
      if (!Number.isInteger(v) || v < 1) throw new HttpError(400, "invalid_version");
      const { data, error } = await db.from("lib_registry_exports").select(`${EXP},manifest`).eq("version", v).neq("approval_status", "superseded").maybeSingle();
      if (error) throw error;
      if (!data) throw new HttpError(404, "export_not_found");
      const { data: sc } = await db.from("lib_registry_exports").select("scope:body->import_scope").eq("version", v).neq("approval_status", "superseded").maybeSingle();
      const scope = (sc as any)?.scope ?? null;
      const { data: top } = await db.from("lib_registry_exports").select("version").neq("approval_status", "superseded").order("version", { ascending: false }).limit(1).maybeSingle();
      if (top && top.version !== v) throw new HttpError(409, "not_latest");
      return json({ success: true, version: v, file_name: data.file_name, sha256: data.sha256, bytes: data.bytes, approval_status: data.approval_status,
        counts: data.manifest?.counts ?? null, import_scope: scope ? { counts: scope.counts, importable: (scope.importable ?? []).map((x: any) => x.metric_id), hold_only: (scope.importable ?? []).filter((x: any) => x.hold_only).map((x: any) => x.metric_id) } : null,
        diff: data.manifest?.diff ?? null, predecessor: data.manifest?.predecessor ?? null, activation: data.manifest?.activation ?? null, proposal: data.manifest?.proposal ?? null }, 200, { "Cache-Control": "no-store" });
    }

    if (a === "export_approve") {
      const founder = await requireFounder(req, svc);
      const v = Number(body.version);
      if (!Number.isInteger(v) || v < 1) throw new HttpError(400, "invalid_version");
      const sha = String(body.sha256 ?? "");
      if (!/^[0-9a-f]{64}$/.test(sha)) throw new HttpError(400, "sha256_required");
      const shown = body.shown && typeof body.shown === "object" ? body.shown : {};
      const { data, error } = await db.rpc("lib_registry_approve_export", { p_version: v, p_sha256: sha, p_actor: founder, p_shown: shown });
      if (error) {
        const m = String(error.message ?? "");
        const known = ["not_founder", "not_latest", "export_not_found", "export_not_pending", "sha256_mismatch", "stored_text_sha_mismatch"].find((k) => m.includes(k));
        if (known) throw new HttpError(known === "not_founder" ? 403 : 409, known);
        throw error;
      }
      return json({ success: true, export: data });
    }

    if (a === "proposal_list") {
      const { data, error } = await db.rpc("lib_registry_proposal_list");
      if (error) throw error;
      return json({ success: true, proposals: data ?? [] }, 200, { "Cache-Control": "no-store" });
    }
    if (a === "proposal_item_decide") {
      const founder = await requireFounder(req, svc);
      const pid = String(body.proposal_id ?? ""), mid = String(body.metric_id ?? ""), dec = String(body.decision ?? "");
      if (!/^REGISTRY_v\d{3}_PROPOSAL_[A-Z0-9_]+_v\d{3}$/.test(pid)) throw new HttpError(400, "invalid_proposal_id");
      if (!/^[A-Z][A-Z0-9_]{2,60}$/.test(mid)) throw new HttpError(400, "invalid_metric_id");
      if (!["approved", "rejected", "pending"].includes(dec)) throw new HttpError(400, "invalid_decision");
      const { data, error } = await db.rpc("lib_registry_proposal_item_decide", { p_proposal: pid, p_metric: mid, p_decision: dec, p_actor: founder, p_reason: text(body.reason, 500) });
      if (error) {
        const m = String(error.message ?? "");
        const k = ["not_founder", "proposal_not_found", "item_not_found", "proposal_not_open", "reason_required", "invalid_decision"].find((x) => m.includes(x));
        if (k) throw new HttpError(k === "not_founder" ? 403 : k.endsWith("not_found") ? 404 : 409, k);
        throw error;
      }
      return json({ success: true, result: data });
    }

    if (a === "batch_list") {
      const { data, error } = await db.from("lib_write_batches")
        .select("batch_key,source,ticker,fs_doc_id,status,registered_rows_sha256,registered_row_count,approved_at,applied_at,applied_rows,rolled_back_at,created_at,superseded_by,superseded_at")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return json({ success: true, batches: data ?? [] }, 200, { "Cache-Control": "no-store" });
    }

    // Đổi dòng ưu tiên (reg_22, 23/12/2026): đề xuất kèm lý do nằm trong lib_preference_changes; chỉ Founder duyệt (kèm lý do) hoặc hoàn tác.
    if (a === "pref_list") return json({ success: true, changes: (await db.rpc("lib_pref_change_list")).data ?? [] }, 200, { "Cache-Control": "no-store" });
    if (a === "pref_apply" || a === "pref_revert") {
      const founder = await requireFounder(req, svc);
      const id = Number(body.change_id);
      if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "invalid_change_id");
      const reason = text(body.reason, 500);
      if (!reason) throw new HttpError(400, "reason_required");
      const { data, error } = await db.rpc(a === "pref_apply" ? "lib_pref_change_apply" : "lib_pref_change_revert", { p_change: id, p_actor: founder, p_reason: reason });
      if (error) {
        const m = String(error.message ?? "");
        const k = ["not_founder", "change_not_found", "change_not_proposed", "change_not_applied", "rows_changed_since_proposal", "preferred_count_changed", "reason_required", "use_set_functions"].find((x) => m.includes(x));
        if (k) throw new HttpError(k === "not_founder" ? 403 : k === "change_not_found" ? 404 : 409, k);
        throw error;
      }
      return json({ success: true, result: data });
    }

    if (a === "pref_set_apply" || a === "pref_set_revert") {
      const founder = await requireFounder(req, svc);
      const key = String(body.set_key ?? "");
      if (!/^PREFSET:[A-Za-z0-9_.-]{1,120}$/.test(key)) throw new HttpError(400, "invalid_set_key");
      const reason = text(body.reason, 500);
      if (!reason) throw new HttpError(400, "reason_required");
      const { data, error } = await db.rpc(a === "pref_set_apply" ? "lib_pref_set_apply" : "lib_pref_set_revert", { p_set: key, p_actor: founder, p_reason: reason });
      if (error) {
        const m = String(error.message ?? "");
        const k = ["not_founder", "set_not_proposed", "set_not_applied", "rows_changed_since_proposal", "series_already_preferred", "preferred_count_changed", "reason_required"].find((x) => m.includes(x));
        if (k) throw new HttpError(k === "not_founder" ? 403 : 409, k);
        throw error;
      }
      return json({ success: true, result: data });
    }

    if (a.startsWith("batch_")) {
      const key = String(body.batch_key ?? "");
      if (!/^[A-Za-z0-9_.:-]{3,120}$/.test(key)) throw new HttpError(400, "invalid_batch_key");
      const known = ["not_founder", "batch_not_registered", "batch_not_staged", "batch_not_approved", "batch_not_applied", "batch_changed_since_register",
        "batch_changed_since_approval", "sha256_mismatch", "no_approved_registry", "nothing_to_apply", "reason_required", "apply_count_mismatch", "rollback_count_mismatch", "revert_preference_change_first"];
      const rpc = async (fn: string, args: Record<string, unknown>) => {
        const { data, error } = await db.rpc(fn, args);
        if (error) {
          const m = String(error.message ?? "");
          const k = known.find((x) => m.includes(x));
          if (k) throw new HttpError(k === "not_founder" ? 403 : k === "batch_not_registered" ? 404 : 409, k);
          throw error;
        }
        return data;
      };
      if (a === "batch_preview") return json({ success: true, preview: await rpc("lib_write_batch_preview", { p_batch: key }) }, 200, { "Cache-Control": "no-store" });
      if (a === "batch_approve") {
        const founder = await requireFounder(req, svc);
        const sha = String(body.sha256 ?? "");
        if (!/^[0-9a-f]{64}$/.test(sha)) throw new HttpError(400, "sha256_required");
        const shown = body.shown && typeof body.shown === "object" ? body.shown : {};
        return json({ success: true, result: await rpc("lib_write_batch_approve", { p_batch: key, p_sha256: sha, p_actor: founder, p_shown: shown }) });
      }
      if (a === "batch_apply") {
        const founder = await requireFounder(req, svc);
        const pv: any = await rpc("lib_write_batch_preview", { p_batch: key });
        if (String(body.sha256 ?? "") !== pv.sha256) throw new HttpError(409, "sha256_mismatch");
        return json({ success: true, result: await rpc("lib_write_batch_apply", { p_batch: key, p_actor: founder }) });
      }
      if (a === "batch_rollback") {
        const founder = await requireFounder(req, svc);
        const reason = text(body.reason, 500);
        if (!reason) throw new HttpError(400, "reason_required");
        return json({ success: true, result: await rpc("lib_write_batch_rollback", { p_batch: key, p_reason: reason, p_actor: founder }) });
      }
    }

    throw new HttpError(400, "unknown_action");
  } catch (e) {
    if (e instanceof HttpError) return json({ success: false, error: e.message }, e.status);
    console.error("lib-registry-error", e);
    return json({ success: false, error: (e as any)?.message ?? "lib_registry_failed" }, 500);
  }
});
