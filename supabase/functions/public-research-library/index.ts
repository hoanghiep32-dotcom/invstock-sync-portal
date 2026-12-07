// public-research-library v10 (2026-12-07: chuyên đề có bài đọc công khai trả thông tin chung cho người không được xem dữ liệu). v9: chỉ đọc bản đã xuất bản. Khách và người đọc thường xem 'public'; thành viên được duyệt
// (invstock.reader_members) và admin xem thêm 'members'. v8: list trả thêm previous, icb_code, bảng icb; thêm action=search.
// GET ?action=list | ?action=research&ticker=FPT[&exchange=HOSE] | ?action=screening&lineage_key=...
//     ?action=history&ticker=FPT[&exchange=HOSE] | ?action=history&lineage_key=...   (các bản từng xuất bản của chuỗi)
//     ?action=record&id=<record_id>                                                 (đường dẫn cố định một bản)
//     ?action=criteria | ?action=glossary
//     ?action=notes&ticker=FPT[&exchange=HOSE]   (chuyên đề đã xuất bản; không ảnh hưởng con trỏ current)
//     ?action=note&id=<note_version_id>          (toàn văn một chuyên đề)
//       Chuyên đề người đọc không được xem nhưng có bài đọc đang xuất bản mà người đọc được xem: notes/note vẫn trả
//       thông tin chung (tiêu đề, chủ đề, ngày, bản nền) với restricted: true, KHÔNG trả payload (bằng chứng, nguồn…).
//     ?action=blocks&ticker=FPT[&exchange=HOSE]  (revision từng block theo manifest của các bản được phép xem; không trả hash)
//     ?action=search&q=...                       (tìm trong nội dung các bản hiện hành được phép xem; trả đoạn trích, tối đa 40 kết quả)
// Bản đã thu hồi (withdrawn) không bao giờ trả nội dung; chỉ trả ngày thu hồi cho người có quyền xem bản đó.
import { cors, json, serviceClient, callerId } from "../_shared/common.ts";

const SUMMARY = "record_id,record_type,ticker,exchange,company,sector,universe,strategy,revision,as_of,cutoff,reporting_period," +
  "decision_status,thesis_status,risk_gate,price,price_date,fair_value,mos,upside,downside,reward_risk,required_mos,max_buy," +
  "target_price,score_coverage,normalized_score,official_total,score_confidence,candidate_count,sha256,schema_version,scorecard_version";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  try {
    const svc = serviceClient();
    const db = svc.schema("invstock");
    const uid = await callerId(req, svc);
    const signedIn = Boolean(uid);
    // Đăng nhập chưa đủ: chỉ thành viên đã được duyệt hoặc admin mới xem 'members'. Bảng chưa có thì coi như không phải thành viên.
    let member = false;
    if (uid) {
      const [m, a] = await Promise.all([
        db.from("reader_members").select("user_id").eq("user_id", uid).eq("is_active", true).maybeSingle(),
        db.from("research_reviewers").select("user_id").eq("user_id", uid).eq("is_active", true).maybeSingle(),
      ]);
      member = Boolean((!m.error && m.data) || (!a.error && a.data));
    }
    const vis = member ? ["public", "members"] : ["public"];
    const cache = signedIn ? { "Cache-Control": "private, no-store" } : { "Cache-Control": "public, max-age=60, s-maxage=60" };
    const q = new URL(req.url).searchParams;
    const action = q.get("action") ?? "list";

    if (action === "criteria") {
      const { data, error } = await db.from("lib_scorecard_criteria").select("criterion_id,name,weight,grp,is_critical,rubric_version").order("criterion_id");
      if (error) throw error;
      return json({ success: true, criteria: data }, 200, cache);
    }
    if (action === "glossary") {
      const { data, error } = await db.from("lib_glossary_terms")
        .select("slug,term,full_name,vi_name,industry,aliases,short_def,body,formula,example,related,auto_link,match_case,updated_at")
        .eq("is_published", true).order("term");
      if (error) throw error;
      return json({ success: true, terms: data }, 200, { "Cache-Control": "public, max-age=300, s-maxage=300" });
    }
    if (action === "list") {
      const { data, error } = await db.from("lib_publications")
        .select(`lineage_key,published_at,visibility,record:lib_records(${SUMMARY})`).in("visibility", vis)
        .order("published_at", { ascending: false }).limit(500);
      if (error) throw error;
      const items = (data ?? []).map((p: any) => ({ lineage_key: p.lineage_key, published_at: p.published_at, visibility: p.visibility, ...p.record }));
      // Bản liền trước (bản lịch sử được phép xem) của mỗi mã, để trang chủ hiện mũi tên thay đổi. Không trả nội dung bài.
      const { data: hist, error: he } = !items.length ? { data: [], error: null } : await db.from("lib_record_publications")
        .select("lineage_key,record:lib_records!lib_record_publications_record_id_fkey(revision,decision_status,risk_gate,fair_value,mos,official_total,normalized_score)")
        .eq("role", "historical").in("visibility", vis).in("lineage_key", items.map((i: any) => i.lineage_key));
      if (he) throw he;
      for (const i of items as any[]) {
        const prev = (hist ?? []).filter((h: any) => h.lineage_key === i.lineage_key && h.record && h.record.revision < i.revision)
          .map((h: any) => h.record).sort((a: any, b: any) => b.revision - a.revision)[0];
        if (prev) i.previous = prev;
      }
      // Phân ngành ICB: chỉ đọc nếu bảng đã được tạo (migration 20261128_lib_icb_01). Lỗi thì bỏ qua, giao diện tự suy ra.
      let icb: any[] = [];
      const tickers = [...new Set(items.map((i: any) => i.ticker).filter(Boolean))];
      if (tickers.length) {
        const { data: secs, error: se } = await db.from("securities").select("ticker,exchange,icb_code").in("ticker", tickers);
        if (!se) for (const i of items as any[]) {
          const s = (secs ?? []).find((x: any) => x.ticker === i.ticker && x.exchange === (i.exchange ?? "HOSE"));
          if (s?.icb_code) i.icb_code = s.icb_code;
        }
        const { data: ic, error: ie } = await db.from("lib_icb").select("code,level,parent,name_vi,name_en,sort_order").order("sort_order");
        if (!ie) icb = ic ?? [];
      }
      return json({ success: true, research: items.filter((i) => i.record_type === "research"), screenings: items.filter((i) => i.record_type === "screening"), icb }, 200, cache);
    }
    if (action === "search") {
      const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
      const raw = (q.get("q") ?? "").trim().slice(0, 80);
      const needle = fold(raw);
      if (needle.length < 2) return json({ error: "query_too_short" }, 400);
      const { data, error } = await db.from("lib_publications")
        .select("lineage_key,visibility,record:lib_records(record_id,record_type,ticker,exchange,company,revision,payload)").in("visibility", vis).limit(500);
      if (error) throw error;
      const hits: any[] = [];
      const walk = (v: any, path: string, rec: any) => {
        if (hits.length >= 40) return;
        if (typeof v === "string") {
          const f = fold(v);
          const at = f.indexOf(needle);
          if (at >= 0 && v.length >= 12) {
            const from = Math.max(0, at - 60), to = Math.min(v.length, at + needle.length + 90);
            hits.push({ lineage_key: rec.lineage_key, record_type: rec.record_type, ticker: rec.ticker, exchange: rec.exchange, company: rec.company, revision: rec.revision,
              path, snippet: (from ? "…" : "") + v.slice(from, to) + (to < v.length ? "…" : ""), at: at - from + (from ? 1 : 0), len: needle.length });
          }
        } else if (Array.isArray(v)) v.forEach((x, k) => walk(x, `${path}[${k}]`, rec));
        else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) {
          if (/sha256|hash|_id$|^id$|source_ids|refs/.test(k)) continue;
          walk(x, path ? `${path}.${k}` : k, rec);
        }
      };
      for (const p of (data ?? []) as any[]) if (p.record) walk(p.record.payload, "", { ...p.record, lineage_key: p.lineage_key });
      return json({ success: true, q: raw, hits, truncated: hits.length >= 40 }, 200, cache);
    }
    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    if (action === "record") {
      const id = (q.get("id") ?? "").trim().toLowerCase();
      if (!UUID.test(id)) return json({ error: "id_required" }, 400);
      const { data, error } = await db.from("lib_record_publications")
        .select(`lineage_key,role,visibility,first_published_at,became_current_at,superseded_at,superseded_by,withdrawn_at,record:lib_records!lib_record_publications_record_id_fkey(${SUMMARY},payload)`)
        .eq("record_id", id).in("visibility", vis).maybeSingle();
      if (error) throw error;
      if (!data) return json({ error: "published_record_not_found" }, 404, cache);
      if (data.role === "withdrawn") return json({ error: "record_withdrawn", withdrawn_at: data.withdrawn_at }, 410, cache);
      const { data: cur } = await db.from("lib_publications").select("record_id,visibility").eq("lineage_key", data.lineage_key).maybeSingle();
      const current_record_id = cur && vis.includes(cur.visibility) ? cur.record_id : null;
      const { record, ...pub } = data as any;
      return json({ success: true, ...pub, published_at: pub.became_current_at, current_record_id, ...record }, 200, cache);
    }
    if (action === "history") {
      let lk = q.get("lineage_key");
      if (!lk) {
        const t = (q.get("ticker") ?? "").trim().toUpperCase();
        if (!/^[A-Z0-9]{2,10}$/.test(t)) return json({ error: "ticker_required" }, 400);
        lk = `research:${t}:${(q.get("exchange") ?? "HOSE").toUpperCase()}`;
      }
      const { data, error } = await db.from("lib_record_publications")
        .select(`record_id,role,visibility,first_published_at,became_current_at,superseded_at,superseded_by,withdrawn_at,` +
          `record:lib_records!lib_record_publications_record_id_fkey(${SUMMARY},change_log:payload->metadata->change_log)`)
        .eq("lineage_key", lk).in("visibility", vis).order("first_published_at", { ascending: true });
      if (error) throw error;
      // Bản đã thu hồi: chỉ giữ revision và các mốc thời gian, không trả số liệu.
      const items = (data ?? []).map((p: any) => p.role === "withdrawn"
        ? { record_id: p.record_id, role: p.role, revision: p.record?.revision, first_published_at: p.first_published_at, withdrawn_at: p.withdrawn_at }
        : { ...p.record, record_id: p.record_id, role: p.role, visibility: p.visibility, first_published_at: p.first_published_at,
            became_current_at: p.became_current_at, superseded_at: p.superseded_at, superseded_by: p.superseded_by });
      items.sort((a: any, b: any) => (a.revision ?? 0) - (b.revision ?? 0));
      return json({ success: true, lineage_key: lk, items }, 200, cache);
    }
    const tickerKey = () => {
      const t = (q.get("ticker") ?? "").trim().toUpperCase();
      if (!/^[A-Z0-9]{2,10}$/.test(t)) return null;
      return { t, ex: (q.get("exchange") ?? "HOSE").toUpperCase() };
    };
    const NOTE_COLS = "note_version_id,note_id,note_version,topic,title,outcome,base_record_id,as_of,cutoff,reviewed_at,links:lib_note_module_links(module_key,role)";
    // Chuyên đề có bài đọc đang xuất bản mà người đọc được xem (bài đọc công khai dù dữ liệu chuyên đề chỉ thành viên).
    const narratedFor = async (ids: string[]) => {
      if (!ids.length) return new Set<string>();
      const { data, error } = await db.from("lib_narratives").select("note_version_id")
        .eq("target_type", "note_version").eq("status", "published").in("visibility", vis).in("note_version_id", ids);
      if (error) throw error;
      return new Set<string>((data ?? []).map((x: any) => x.note_version_id));
    };
    if (action === "notes") {
      const k = tickerKey();
      if (!k) return json({ error: "ticker_required" }, 400);
      const { data: sec } = await db.from("securities").select("id,exchange").eq("ticker", k.t).maybeSingle();
      if (!sec || sec.exchange !== k.ex) return json({ success: true, notes: [] }, 200, cache);
      const { data, error } = await db.from("lib_note_publications")
        .select(`note_version_id,visibility,published_at,note:lib_notes!inner(${NOTE_COLS},profile_id)`)
        .eq("role", "published").eq("note.profile_id", sec.id).order("published_at", { ascending: false });
      if (error) throw error;
      const hidden = (data ?? []).filter((p: any) => !vis.includes(p.visibility)).map((p: any) => p.note_version_id);
      const open = await narratedFor(hidden);
      const notes = (data ?? []).filter((p: any) => vis.includes(p.visibility) || open.has(p.note_version_id)).map((p: any) => {
        const { profile_id: _p, ...n } = p.note;
        return { ...n, visibility: p.visibility, published_at: p.published_at, ...(vis.includes(p.visibility) ? {} : { restricted: true }) };
      });
      return json({ success: true, notes }, 200, cache);
    }
    if (action === "note") {
      const id = (q.get("id") ?? "").trim().toLowerCase();
      if (!UUID.test(id)) return json({ error: "id_required" }, 400);
      const { data, error } = await db.from("lib_note_publications")
        .select(`role,visibility,published_at,withdrawn_at,note:lib_notes!inner(${NOTE_COLS},payload)`)
        .eq("note_version_id", id).maybeSingle();
      if (error) throw error;
      const allowed = data && vis.includes(data.visibility);
      if (!data || (!allowed && (data.role !== "published" || !(await narratedFor([id])).has(id))))
        return json({ error: "published_note_not_found" }, 404, cache);
      if (data.role === "withdrawn") return json({ error: "note_withdrawn", withdrawn_at: data.withdrawn_at }, 410, cache);
      if (!allowed) {
        // Chỉ thông tin chung: bằng chứng, nguồn, rủi ro, khoảng trống dành cho thành viên.
        const { payload, ...meta } = (data as any).note;
        const b = payload?.base;
        return json({ success: true, visibility: data.visibility, published_at: data.published_at, ...meta, payload: null, restricted: true,
          base: b?.record_id ? { record_id: b.record_id, revision: b.revision ?? null } : null,
          research_question: typeof payload?.research_question === "string" ? payload.research_question : null }, 200, cache);
      }
      return json({ success: true, visibility: data.visibility, published_at: data.published_at, ...(data as any).note }, 200, cache);
    }
    if (action === "blocks") {
      const k = tickerKey();
      if (!k) return json({ error: "ticker_required" }, 400);
      const { data: pubs, error: pe } = await db.from("lib_record_publications").select("record_id,role")
        .eq("lineage_key", `research:${k.t}:${k.ex}`).in("visibility", vis).neq("role", "withdrawn");
      if (pe) throw pe;
      const ids = (pubs ?? []).map((p: any) => p.record_id);
      if (!ids.length) return json({ success: true, records: [] }, 200, cache);
      const { data, error } = await db.from("lib_manifests")
        .select("record_id,provenance_kind,record:lib_records!lib_manifests_record_id_fkey(revision),entries:lib_manifest_entries(path,disposition,change_class,version:lib_block_versions(block_revision))")
        .in("record_id", ids);
      if (error) throw error;
      const records = (data ?? []).map((m: any) => ({
        record_id: m.record_id, revision: m.record?.revision, provenance_kind: m.provenance_kind,
        role: pubs!.find((p: any) => p.record_id === m.record_id)?.role,
        blocks: (m.entries ?? []).map((e: any) => ({ path: e.path, disposition: e.disposition, change_class: e.change_class, block_revision: e.version?.block_revision })),
      })).sort((a: any, b: any) => a.revision - b.revision);
      return json({ success: true, records }, 200, cache);
    }
    let key: string | null = null;
    if (action === "research") {
      const t = (q.get("ticker") ?? "").trim().toUpperCase();
      if (!/^[A-Z0-9]{2,10}$/.test(t)) return json({ error: "ticker_required" }, 400);
      key = `research:${t}:${(q.get("exchange") ?? "HOSE").toUpperCase()}`;
    } else if (action === "screening") key = q.get("lineage_key");
    else return json({ error: "unknown_action" }, 400);
    if (!key) return json({ error: "lineage_key_required" }, 400);
    const { data, error } = await db.from("lib_publications")
      .select(`lineage_key,published_at,visibility,record:lib_records(${SUMMARY},payload)`).eq("lineage_key", key).in("visibility", vis).maybeSingle();
    if (error) throw error;
    if (!data) return json({ error: "published_record_not_found" }, 404, cache);
    return json({ success: true, lineage_key: data.lineage_key, published_at: data.published_at, visibility: data.visibility, role: "current", ...(data as any).record }, 200, cache);
  } catch (e) {
    console.error("public-library-read-error", e);
    return json({ error: "public_library_read_failed" }, 500);
  }
});
