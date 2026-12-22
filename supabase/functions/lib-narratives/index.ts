// lib-narratives v1: Research Narrative (bài đọc Markdown) gắn với một snapshot hoặc một Note Version.
// Bài đọc nằm ngoài payload: không đọc/ghi payload, không đổi bytes hay hash của snapshot/note.
//
// Công khai (GET, không cần đăng nhập; thành viên/admin gửi token để xem thêm 'members'):
//   ?action=list&ticker=HPG[&exchange=HOSE]   bài đọc đang xuất bản của mã (không trả nội dung)
//   ?action=get&id=<narrative_id>             toàn văn một bài đọc đang xuất bản
// Mỗi lần đọc đều kiểm tra lại: đích còn xuất bản và người đọc được xem bài đọc. Đích là snapshot thì người đọc
// còn phải được xem snapshot; đích là chuyên đề thì không (từ 2026-12-07 bài đọc công khai được dù dữ liệu và bằng chứng
// của chuyên đề chỉ dành cho thành viên, migration 20261207_narr_06).
//
// Quản trị (cần admin trong invstock.research_reviewers):
//   GET  ?action=admin_list                   mọi bài đọc (mọi trạng thái, không trả nội dung) + danh sách đích
//   GET  ?action=admin_get&id=...             toàn văn bất kỳ bài nào (xem trước bản nháp)
//   POST { action: "inspect", body_md, target? }            đọc đầu bài, dò đích, đối chiếu; không ghi gì
//   POST { action: "upload", body_md, filename, target_type, target_id, target_sha256, visibility }  lưu bản nháp
//   POST { action: "publish", narrative_id, approval_text, visibility?, checklist?, review_note? }  approval_text kết thúc bằng 8 ký tự cuối body_sha256;
//        visibility ('public' | 'members') chốt phạm vi lúc xuất bản; đích là snapshot thì không được rộng hơn snapshot,
//        đích là chuyên đề thì độc lập với phạm vi chuyên đề
//   POST { action: "schedule", narrative_id, at, approval_text, visibility?, checklist?, review_note? }  duyệt ngay (cùng kiểm tra như publish)
//        rồi hẹn giờ; pg_cron (invstock.lib_narratives_publish_due, 5 phút/lần) kiểm tra lại mã băm, đích, phạm vi và xuất bản
//   POST { action: "unschedule", narrative_id }             bỏ hẹn giờ (bài vẫn là nháp)
//   POST { action: "set_visibility", narrative_id, expected_sha256, visibility, reason, cascade_note? }  đổi phạm vi bài đang xuất bản (hai chiều, ghi nhật ký)
//   cascade_note: bỏ từ 2026-12-07 (nhận nhưng bỏ qua). Phạm vi chuyên đề không còn đổi theo bài đọc.
//   POST { action: "withdraw", narrative_id, reason }
//   POST { action: "delete_draft", narrative_id }
import { cors, json, serviceClient, callerId, requireAdmin, HttpError, sha256Hex } from "../_shared/common.ts";
import { parseNarrative, normalizeMarkdown, viNumber } from "../_shared/narrative.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA = /^[0-9a-f]{64}$/;
const MAX_BYTES = 400_000;
// Danh sách cột là chuỗi ghép nên thư viện không suy ra được kiểu dòng; "*" cho kiểu tự do, chỉ ảnh hưởng lúc kiểm kiểu.
type Cols = "*";
const META = "narrative_id,target_type,target_id,target_sha256,record_id,note_version_id,ticker,exchange,version,parent_narrative_id," +
  "title,subtitle,body_sha256,source_filename,cutoff,edited_on,visibility,status,consistency,review_checklist,review_note," +
  "uploaded_at,published_at,withdrawn_at,withdraw_reason,scheduled_at,schedule_error,schedule_failed_at,schedule_cascade";
const RANK: Record<string, number> = { public: 2, members: 1 };

type Check = { key: string; level: "ok" | "warn" | "error"; message: string };

// Đích và trạng thái xuất bản hiện tại của nó.
async function loadTarget(db: any, type: string, id: string) {
  if (type === "record") {
    const { data: r, error } = await db.from("lib_records")
      .select("record_id,ticker,exchange,company,revision,cutoff,as_of,sha256,fair_value,mos,price,max_buy,decision_status").eq("record_id", id).maybeSingle();
    if (error) throw error;
    if (!r) return null;
    const { data: pub } = await db.from("lib_record_publications").select("role,visibility,withdrawn_at").eq("record_id", id).maybeSingle();
    const published = pub && pub.role !== "withdrawn" ? pub.visibility : null;
    return { type, id, sha256: r.sha256, ticker: r.ticker, exchange: r.exchange, cutoff: r.cutoff, revision: r.revision,
      label: `${r.ticker} R${r.revision}`, title: r.company, role: pub?.role ?? null, published_visibility: published, record: r, base: null as any };
  }
  const { data: n, error } = await db.from("lib_notes")
    .select("note_version_id,note_version,title,topic,cutoff,sha256,status,base_record_id,base_sha256,requested_visibility,profile:securities(ticker,exchange)")
    .eq("note_version_id", id).maybeSingle();
  if (error) throw error;
  if (!n) return null;
  const { data: pub } = await db.from("lib_note_publications").select("role,visibility").eq("note_version_id", id).maybeSingle();
  let base = null;
  if (n.base_record_id) {
    const { data: b } = await db.from("lib_records").select("record_id,revision,sha256,fair_value,mos,price,max_buy").eq("record_id", n.base_record_id).maybeSingle();
    base = b;
  }
  return { type, id, sha256: n.sha256, ticker: n.profile?.ticker, exchange: n.profile?.exchange, cutoff: n.cutoff,
    revision: base?.revision ?? null, label: `${n.profile?.ticker} · ${n.title}`, title: n.title, role: pub?.role ?? null,
    published_visibility: pub && pub.role === "published" ? pub.visibility : null, note: n, base, record: null as any };
}

function consistency(p: ReturnType<typeof parseNarrative>, t: any, chosen: { type: string; id: string; sha256: string }, visibility: string | null, bytes: number): Check[] {
  const c: Check[] = [];
  if (bytes > MAX_BYTES) c.push({ key: "size", level: "error", message: `File ${Math.round(bytes / 1000)} KB, vượt giới hạn ${MAX_BYTES / 1000} KB.` });
  if (!p.title) c.push({ key: "title", level: "error", message: "Thiếu tiêu đề: dòng đầu tiên phải là '# Tiêu đề'." });
  if (!t) { c.push({ key: "target", level: "error", message: "Không tìm thấy đích (snapshot hoặc Note Version) trong thư viện." }); return c; }
  c.push(t.sha256 === chosen.sha256
    ? { key: "target_sha", level: "ok", message: `SHA-256 của đích khớp với thư viện (…${t.sha256.slice(-8)}).` }
    : { key: "target_sha", level: "error", message: `SHA-256 ghi trong bài (…${chosen.sha256.slice(-8)}) khác thư viện (…${String(t.sha256).slice(-8)}). Bài viết cho bytes khác.` });
  if (p.target && (p.target.id !== chosen.id || p.target.sha256 !== chosen.sha256))
    c.push({ key: "target_text", level: "error", message: "Đích đã chọn khác đích ghi trong bài. Bài đọc chỉ gắn được với đúng snapshot/Note mà bài ghi; sửa phụ lục của file nếu muốn đổi." });
  if (!p.target) c.push({ key: "target_text", level: "warn", message: "Bài không ghi đích (record/note + SHA-256). Nên thêm vào phụ lục để truy vết." });
  if (!t.published_visibility) c.push({ key: "target_pub", level: "warn",
    message: t.role === "withdrawn" ? "Đích đã thu hồi: bài đọc không thể xuất bản." : "Đích chưa xuất bản: chỉ lưu nháp được, chưa xuất bản được." });
  else c.push({ key: "target_pub", level: "ok", message: `Đích đang xuất bản, phạm vi ${t.published_visibility === "public" ? "công khai" : "thành viên"}${t.role ? ` (${t.role})` : ""}.` });
  if (visibility && t.published_visibility && RANK[visibility] > RANK[t.published_visibility]) {
    if (t.type === "record")
      c.push({ key: "visibility", level: "error", message: "Phạm vi bài đọc rộng hơn snapshot. Snapshot chỉ dành cho thành viên nên bài đọc cũng phải là 'thành viên'." });
    else
      c.push({ key: "visibility", level: "ok", message: "Bài đọc công khai; dữ liệu và bằng chứng của chuyên đề vẫn chỉ dành cho thành viên." });
  }
  if (p.cutoff && t.cutoff && p.cutoff !== t.cutoff)
    c.push({ key: "cutoff", level: "warn", message: `Cutoff trong bài ${p.cutoff} khác cutoff của đích ${t.cutoff}.` });
  else if (p.cutoff) c.push({ key: "cutoff", level: "ok", message: `Cutoff ${p.cutoff} khớp đích.` });
  if (p.revision_mentioned != null && t.revision != null && p.revision_mentioned !== t.revision)
    c.push({ key: "revision", level: "warn", message: `Đầu bài nhắc R${p.revision_mentioned} nhưng đích là R${t.revision}.` });
  if (t.ticker && !new RegExp(`\\b${t.ticker}\\b`).test(p.body + p.title + p.subtitle + p.lead))
    c.push({ key: "ticker", level: "warn", message: `Không thấy mã ${t.ticker} trong bài.` });
  if (t.type === "note_version" && t.note?.base_record_id) {
    if (p.base && (p.base.record_id !== t.note.base_record_id || p.base.sha256 !== t.note.base_sha256))
      c.push({ key: "base", level: "warn", message: "Bản cơ sở ghi trong bài khác bản cơ sở của Note." });
    else if (p.base) c.push({ key: "base", level: "ok", message: `Bản cơ sở R${t.revision ?? "?"} khớp Note.` });
  }
  // Số liệu then chốt của snapshot có xuất hiện trong bài không (chỉ để người duyệt đối chiếu, không chặn).
  const r = t.record || t.base;
  if (r) {
    const hay = p.body + p.lead;
    const n = (v: unknown) => (v == null || v === "" ? NaN : Number(v));
    const nums: [string, string][] = [["Giá trị ước tính", viNumber(n(r.fair_value))], ["Giá tham chiếu", viNumber(n(r.price))],
      ["Biên an toàn", viNumber(n(r.mos) * 100, 2)], ["Giá mua tối đa", viNumber(n(r.max_buy))]];
    // Chuyên đề thường không nhắc lại toàn bộ số của bản cơ sở: chỉ dò giá trị ước tính.
    for (const [label, s] of t.type === "record" ? nums : nums.slice(0, 1)) {
      if (!s || s === "0") continue;
      c.push(hay.includes(s) ? { key: `num_${label}`, level: "ok", message: `${label} ${s} của snapshot có trong bài.` }
        : { key: `num_${label}`, level: "warn", message: `Không thấy ${label.toLowerCase()} ${s} của snapshot trong bài. Kiểm tra bài có dùng số khác không.` });
    }
  }
  if (p.has_html) c.push({ key: "html", level: "warn", message: "Bài có thẻ HTML. Thẻ HTML sẽ hiện như chữ thường, không được hiển thị." });
  if (p.has_images) c.push({ key: "images", level: "warn", message: "Bài có ảnh Markdown. Phiên bản này chưa hiển thị ảnh, chỉ hiện chú thích." });
  return c;
}

async function viewerScope(db: any, uid: string | null) {
  if (!uid) return ["public"];
  const [m, a] = await Promise.all([
    db.from("reader_members").select("user_id").eq("user_id", uid).eq("is_active", true).maybeSingle(),
    db.from("research_reviewers").select("user_id").eq("user_id", uid).eq("is_active", true).maybeSingle(),
  ]);
  return (!m.error && m.data) || (!a.error && a.data) ? ["public", "members"] : ["public"];
}

// Lọc bài đọc theo phạm vi của người đọc và trạng thái xuất bản hiện tại của đích.
async function visible(db: any, rows: any[], vis: string[]) {
  const recIds = rows.filter((r) => r.record_id).map((r) => r.record_id);
  const noteIds = rows.filter((r) => r.note_version_id).map((r) => r.note_version_id);
  const [rp, np] = await Promise.all([
    recIds.length ? db.from("lib_record_publications").select("record_id,role,visibility").in("record_id", recIds) : { data: [] },
    noteIds.length ? db.from("lib_note_publications").select("note_version_id,role,visibility").in("note_version_id", noteIds) : { data: [] },
  ]);
  const rmap = new Map((rp.data ?? []).map((x: any) => [x.record_id, x]));
  const nmap = new Map((np.data ?? []).map((x: any) => [x.note_version_id, x]));
  return rows.filter((r) => {
    if (!vis.includes(r.visibility)) return false;
    const pub: any = r.record_id ? rmap.get(r.record_id) : nmap.get(r.note_version_id);
    if (!pub) return false;
    // Snapshot: người đọc phải được xem snapshot. Chuyên đề: chỉ cần chuyên đề còn xuất bản.
    if (r.record_id && !vis.includes(pub.visibility)) return false;
    return r.record_id ? pub.role === "current" || pub.role === "historical" : pub.role === "published";
  }).map((r) => {
    const pub: any = r.record_id ? rmap.get(r.record_id) : nmap.get(r.note_version_id);
    return { ...r, target_role: pub?.role ?? null };
  });
}

function summary(r: any) {
  const p = r.body_md ? parseNarrative(r.body_md) : null;
  const { body_md: _b, consistency: _c, review_checklist: _r, review_note: _n, ...rest } = r;
  return p ? { ...rest, reading_minutes: p.reading_minutes, words: p.words, sections: p.headings.filter((h) => h.level <= 2).length } : rest;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const svc = serviceClient();
    const db = svc.schema("invstock");
    const q = new URL(req.url).searchParams;

    if (req.method === "GET") {
      const action = q.get("action") ?? "list";
      if (action === "list" || action === "get") {
        const uid = await callerId(req, svc);
        const vis = await viewerScope(db, uid);
        const cache = uid ? { "Cache-Control": "private, no-store" } : { "Cache-Control": "public, max-age=60, s-maxage=60" };
        if (action === "list") {
          const ticker = (q.get("ticker") ?? "").trim().toUpperCase();
          const exchange = (q.get("exchange") ?? "HOSE").trim().toUpperCase();
          if (!/^[A-Z0-9]{2,10}$/.test(ticker)) return json({ error: "ticker_required" }, 400);
          const { data, error } = await db.from("lib_narratives").select((META + ",body_md") as Cols)
            .eq("ticker", ticker).eq("exchange", exchange).eq("status", "published").in("visibility", vis).order("published_at", { ascending: false });
          if (error) throw error;
          const items = (await visible(db, data ?? [], vis)).map(summary);
          return json({ success: true, narratives: items }, 200, cache);
        }
        const id = (q.get("id") ?? "").trim().toLowerCase();
        if (!UUID.test(id)) return json({ error: "id_required" }, 400);
        const { data, error } = await db.from("lib_narratives").select((META + ",body_md") as Cols).eq("narrative_id", id).maybeSingle();
        if (error) throw error;
        if (!data || data.status === "draft") return json({ error: "narrative_not_found" }, 404, cache);
        if (data.status === "withdrawn") return json({ error: "narrative_withdrawn", withdrawn_at: data.withdrawn_at }, 410, cache);
        const [ok] = await visible(db, [data], vis);
        if (!ok) return json({ error: "narrative_not_found" }, 404, cache);
        const { consistency: _c, review_checklist: _r, review_note: _n, ...pub } = ok;
        return json({ success: true, ...pub }, 200, cache);
      }
      await requireAdmin(req, svc);
      if (action === "admin_list") {
        const { data, error } = await db.from("lib_narratives").select((META + ",body_md") as Cols).order("uploaded_at", { ascending: false }).limit(300);
        if (error) throw error;
        const [recs, notes] = await Promise.all([
          db.from("lib_record_publications").select("record_id,role,visibility,record:lib_records!lib_record_publications_record_id_fkey(ticker,exchange,company,revision,cutoff,sha256)")
            .in("role", ["current", "historical"]),
          db.from("lib_note_publications").select("note_version_id,role,visibility,note:lib_notes(title,topic,cutoff,sha256,note_version,profile:securities(ticker,exchange))")
            .eq("role", "published"),
        ]);
        if (recs.error) throw recs.error;
        if (notes.error) throw notes.error;
        const targets = [
          ...(recs.data ?? []).map((x: any) => ({ type: "record", id: x.record_id, sha256: x.record?.sha256, ticker: x.record?.ticker, exchange: x.record?.exchange,
            label: `${x.record?.ticker} R${x.record?.revision} · ${x.role === "current" ? "hiện hành" : "lịch sử"}`, cutoff: x.record?.cutoff, visibility: x.visibility })),
          ...(notes.data ?? []).map((x: any) => ({ type: "note_version", id: x.note_version_id, sha256: x.note?.sha256, ticker: x.note?.profile?.ticker, exchange: x.note?.profile?.exchange,
            label: `${x.note?.profile?.ticker} · ${x.note?.title}`, cutoff: x.note?.cutoff, visibility: x.visibility })),
        ].sort((a, b) => String(a.ticker).localeCompare(String(b.ticker)) || a.label.localeCompare(b.label));
        return json({ success: true, narratives: (data ?? []).map((r: any) => ({ ...summary(r), consistency: r.consistency })), targets });
      }
      if (action === "admin_get") {
        const id = (q.get("id") ?? "").trim().toLowerCase();
        if (!UUID.test(id)) return json({ error: "id_required" }, 400);
        const { data, error } = await db.from("lib_narratives").select((META + ",body_md") as Cols).eq("narrative_id", id).maybeSingle();
        if (error) throw error;
        if (!data) return json({ error: "narrative_not_found" }, 404);
        return json({ success: true, ...data });
      }
      return json({ error: "unknown_action" }, 400);
    }

    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const uid = await requireAdmin(req, svc);
    const body = await req.json().catch(() => ({}));
    const action = body.action;

    if (action === "inspect" || action === "upload") {
      const md = normalizeMarkdown(body.body_md);
      const bytes = new TextEncoder().encode(md);
      const p = parseNarrative(md);
      const chosen = action === "upload" || body.target_id
        ? { type: String(body.target_type), id: String(body.target_id ?? "").toLowerCase(), sha256: String(body.target_sha256 ?? "").toLowerCase() }
        : p.target ? { type: p.target.type, id: p.target.id, sha256: p.target.sha256 } : null;
      const visibility = ["public", "members"].includes(body.visibility) ? body.visibility : p.visibility;
      let t = null;
      if (chosen && ["record", "note_version"].includes(chosen.type) && UUID.test(chosen.id) && SHA.test(chosen.sha256)) t = await loadTarget(db, chosen.type, chosen.id);
      const checks = chosen ? consistency(p, t, chosen, visibility, bytes.length)
        : [{ key: "target", level: "error", message: "Bài không ghi đích. Chọn snapshot hoặc chuyên đề trong danh sách." } as Check];
      const body_sha256 = await sha256Hex(bytes);
      const { data: dup } = t ? await db.from("lib_narratives").select("narrative_id,version,status").eq("target_type", t.type).eq("target_id", t.id).eq("body_sha256", body_sha256).maybeSingle() : { data: null };
      if (dup) checks.unshift({ key: "duplicate", level: "error", message: `File này đã được tải lên (phiên bản ${dup.version}, ${dup.status}).` });
      const info = { body_sha256, bytes: bytes.length, title: p.title, subtitle: p.subtitle, lead: p.lead, cutoff: p.cutoff, edited_on: p.edited_on,
        detected: p.target, base: p.base, headings: p.headings, words: p.words, reading_minutes: p.reading_minutes,
        target: t && { type: t.type, id: t.id, sha256: t.sha256, ticker: t.ticker, exchange: t.exchange, label: t.label, cutoff: t.cutoff,
          revision: t.revision, published_visibility: t.published_visibility, role: t.role },
        // Mặc định: bài đọc gắn chuyên đề là Công khai; gắn snapshot thì theo phạm vi snapshot.
        visibility: visibility ?? (!t?.published_visibility ? null : t.type === "note_version" || t.published_visibility === "public" ? "public" : "members") };
      if (action === "inspect") return json({ success: true, ...info, checks });
      if (checks.some((c) => c.level === "error")) return json({ error: "consistency_failed", checks, ...info }, 422);
      if (!visibility) return json({ error: "visibility_required" }, 400);
      const { data: prev } = await db.from("lib_narratives").select("narrative_id,version,status").eq("target_type", t!.type).eq("target_id", t!.id)
        .order("version", { ascending: false });
      // Bản cha chỉ là bản đã từng xuất bản: bản nháp có thể bị xóa hẳn sau khi lưu bản sửa, nên không làm cha (tránh khóa ngoại chặn xóa).
      const parent = (prev ?? []).find((x: any) => x.status === "published") ?? (prev ?? []).find((x: any) => x.status !== "draft");
      const row = {
        target_type: t!.type, target_id: t!.id, target_sha256: t!.sha256,
        record_id: t!.type === "record" ? t!.id : null, note_version_id: t!.type === "note_version" ? t!.id : null,
        ticker: t!.ticker, exchange: t!.exchange, version: ((prev ?? [])[0]?.version ?? 0) + 1, parent_narrative_id: parent?.narrative_id ?? null,
        title: p.title, subtitle: p.subtitle || null, body_md: md, body_sha256, source_filename: typeof body.filename === "string" ? body.filename.slice(0, 200) : null,
        cutoff: p.cutoff, edited_on: p.edited_on, visibility, status: "draft", consistency: checks, uploaded_by: uid,
      };
      const { data, error } = await db.from("lib_narratives").insert(row).select(META as Cols).single();
      if (error) throw error;
      // Đọc lại để xác nhận bytes đã lưu đúng.
      const { data: back } = await db.from("lib_narratives").select("body_md").eq("narrative_id", data.narrative_id).single();
      const readback = await sha256Hex(new TextEncoder().encode(back?.body_md ?? ""));
      return json({ success: true, narrative: data, readback_ok: readback === body_sha256, checks });
    }

    if (action === "publish" || action === "schedule") {
      const id = String(body.narrative_id ?? "").toLowerCase();
      if (!UUID.test(id)) return json({ error: "narrative_id_required" }, 400);
      const { data: n, error } = await db.from("lib_narratives").select((META + ",body_md") as Cols).eq("narrative_id", id).maybeSingle();
      if (error) throw error;
      if (!n) return json({ error: "narrative_not_found" }, 404);
      const approval = String(body.approval_text ?? "").trim();
      if (approval.slice(-8).toLowerCase() !== n.body_sha256.slice(-8)) return json({ error: "approval_must_end_with_hash8", expected_suffix_len: 8 }, 400);
      const recomputed = await sha256Hex(new TextEncoder().encode(n.body_md));
      if (recomputed !== n.body_sha256) return json({ error: "stored_body_hash_mismatch" }, 409);
      if (body.visibility !== undefined && !["public", "members"].includes(body.visibility)) return json({ error: "visibility_invalid" }, 400);
      if (body.visibility && body.visibility !== n.visibility) {
        if (n.status !== "draft") return json({ error: "narrative_not_draft" }, 409);
        // Bản nháp chưa chốt nên đổi được phạm vi; RPC xuất bản ngay sau đó chốt lại.
        const { error: ve } = await db.from("lib_narratives").update({ visibility: body.visibility }).eq("narrative_id", id).eq("status", "draft");
        if (ve) throw ve;
        n.visibility = body.visibility;
      }
      const t = await loadTarget(db, n.target_type, n.target_id);
      // Từ 2026-12-07 phạm vi chuyên đề không đổi theo bài đọc (cascade_note bị bỏ qua).
      const checks = consistency(parseNarrative(n.body_md), t, { type: n.target_type, id: n.target_id, sha256: n.target_sha256 }, n.visibility, n.body_md.length);
      if (!t?.published_visibility) checks.push({ key: "target_pub", level: "error", message: "Đích chưa xuất bản hoặc đã thu hồi." });
      if (checks.some((c) => c.level === "error")) return json({ error: "consistency_failed", checks }, 422);
      const checklist = body.checklist && typeof body.checklist === "object" ? body.checklist : {};
      if (action === "schedule") {
        // Duyệt xong mới hẹn giờ: lời duyệt, mã băm, phạm vi, ghi chú lưu lại; tới giờ CSDL kiểm tra lại rồi mới xuất bản.
        if (n.status !== "draft") return json({ error: "narrative_not_draft" }, 409);
        const at = Date.parse(String(body.at ?? ""));
        if (!Number.isFinite(at)) return json({ error: "at_required" }, 400);
        if (at < Date.now() + 60_000) return json({ error: "at_in_past" }, 400);
        if (at > Date.now() + 366 * 86400e3) return json({ error: "at_too_far" }, 400);
        const { data: s, error: se } = await db.from("lib_narratives").update({
          scheduled_at: new Date(at).toISOString(), scheduled_by: uid, schedule_approval_text: approval, schedule_checklist: checklist,
          schedule_review_note: typeof body.review_note === "string" ? body.review_note.slice(0, 4000) : null,
          schedule_error: null, schedule_failed_at: null, consistency: checks, schedule_cascade: false,
        }).eq("narrative_id", id).eq("status", "draft").eq("body_sha256", n.body_sha256).select(META as Cols).maybeSingle();
        if (se) throw se;
        if (!s) return json({ error: "narrative_not_draft" }, 409);
        return json({ success: true, narrative: s, scheduled_at: s.scheduled_at, visibility: s.visibility });
      }
      const res = await db.rpc("lib_narrative_publish", { p_narrative_id: id, p_expected_sha256: n.body_sha256, p_approval_text: approval, p_actor: uid,
        p_checklist: checklist, p_review_note: typeof body.review_note === "string" ? body.review_note.slice(0, 4000) : null, p_consistency: checks });
      if (res.error) throw new HttpError(409, res.error.message);
      const { data: back } = await db.from("lib_narratives").select("status,body_md,published_at").eq("narrative_id", id).single();
      const readback = back ? await sha256Hex(new TextEncoder().encode(back.body_md)) : "";
      return json({ success: true, ...res.data, status: back?.status, visibility: n.visibility, published_at: back?.published_at, readback_ok: readback === n.body_sha256 });
    }

    if (action === "unschedule") {
      const id = String(body.narrative_id ?? "").toLowerCase();
      if (!UUID.test(id)) return json({ error: "narrative_id_required" }, 400);
      const { data, error } = await db.from("lib_narratives").update({ scheduled_at: null, scheduled_by: null, schedule_approval_text: null,
        schedule_checklist: null, schedule_review_note: null, schedule_error: null, schedule_failed_at: null, schedule_cascade: false })
        .eq("narrative_id", id).eq("status", "draft").select(META as Cols).maybeSingle();
      if (error) throw error;
      if (!data) return json({ error: "narrative_not_draft" }, 409);
      return json({ success: true, narrative: data });
    }

    if (action === "withdraw") {
      const id = String(body.narrative_id ?? "").toLowerCase();
      const reason = String(body.reason ?? "").trim();
      if (!UUID.test(id)) return json({ error: "narrative_id_required" }, 400);
      if (reason.length < 5) return json({ error: "reason_required" }, 400);
      const { data, error } = await db.from("lib_narratives").update({ status: "withdrawn", withdrawn_by: uid, withdrawn_at: new Date().toISOString(), withdraw_reason: reason })
        .eq("narrative_id", id).in("status", ["published", "superseded"]).select("narrative_id,status").maybeSingle();
      if (error) throw error;
      if (!data) return json({ error: "not_withdrawable" }, 409);
      return json({ success: true, ...data });
    }

    if (action === "set_visibility") {
      const id = String(body.narrative_id ?? "").toLowerCase();
      const sha = String(body.expected_sha256 ?? "").toLowerCase();
      const vis = String(body.visibility ?? "");
      const reason = String(body.reason ?? "").trim();
      if (!UUID.test(id)) return json({ error: "narrative_id_required" }, 400);
      if (!SHA.test(sha)) return json({ error: "expected_sha256_required" }, 400);
      if (!["public", "members"].includes(vis)) return json({ error: "visibility_invalid" }, 400);
      if (reason.length < 5) return json({ error: "reason_required" }, 400);
      const { data, error } = await db.rpc("lib_narrative_set_visibility", { p_narrative_id: id, p_expected_sha256: sha, p_visibility: vis, p_actor: uid, p_reason: reason });
      if (error) return json({ error: error.message }, 409);
      const { data: back } = await db.from("lib_narratives").select("narrative_id,status,visibility,body_md").eq("narrative_id", id).maybeSingle();
      const readback = back ? await sha256Hex(new TextEncoder().encode(back.body_md)) : "";
      return json({ success: back?.visibility === vis && readback === sha, ...data, readback_ok: readback === sha });
    }

    if (action === "delete_draft") {
      const id = String(body.narrative_id ?? "").toLowerCase();
      if (!UUID.test(id)) return json({ error: "narrative_id_required" }, 400);
      const { data, error } = await db.from("lib_narratives").delete().eq("narrative_id", id).eq("status", "draft").select("narrative_id").maybeSingle();
      if (error) throw error;
      if (!data) return json({ error: "not_a_draft" }, 409);
      return json({ success: true, deleted: id });
    }
    return json({ error: "unknown_action" }, 400);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message, details: e.details }, e.status);
    console.error(e);
    return json({ error: (e as Error)?.message ?? "internal_error" }, 500);
  }
});
