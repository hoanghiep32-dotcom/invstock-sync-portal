// lib-translations v1: bản tiếng Anh của Bài viết (lib_articles) và Bài đọc (lib_narratives).
// Tiếng Việt là bản gốc có thẩm quyền. Bản dịch chỉ hiện khi: đã được admin xuất bản, bản gốc đang xuất bản,
// người đọc được xem bản gốc (phạm vi lấy theo bản gốc), và bản gốc CHƯA đổi kể từ lúc dịch (source_sha256 khớp).
// Không đọc/ghi payload, snapshot, Note, Contract hay Framework. Không tạo Library Revision / Research Operation.
//
// Công khai (GET; thành viên/admin gửi token để xem thêm 'members'):
//   ?action=get&type=article&slug=<slug>          bản dịch của một bài viết (hoặc available:false + lý do)
//   ?action=get&type=narrative&id=<narrative_id>  bản dịch của một bài đọc
//   ?action=ticker&ticker=HPG[&exchange=HOSE]     bài đọc chính (gắn bản hiện hành) + bài đọc chuyên đề của mã, kèm bản dịch nếu có
//   ?action=list[&lang=en]                        mọi bản dịch đang hiện (không trả nội dung): trang /en và sitemap
//
// Quản trị (cần admin trong invstock.research_reviewers):
//   GET  ?action=admin_list                                   nguồn (bài viết + bài đọc) và trạng thái bản dịch của từng nguồn
//   GET  ?action=admin_get&type=article|narrative&source=<slug|narrative_id>   bản gốc + bản nháp + bản đang xuất bản + thuật ngữ
//   POST { action: "save", type, source, title, excerpt?, body_md, note? }      lưu bản nháp (giữ hash bản gốc cũ của bản dịch)
//   POST { action: "rebase", type, source }                   xác nhận bản nháp đã theo bản gốc HIỆN TẠI (sau khi đối chiếu)
//   POST { action: "publish", translation_id, expected_sha256 }   xuất bản / đăng lại; bản cũ → superseded
//   POST { action: "unpublish", translation_id, reason }      gỡ xuống (giữ dữ liệu)
//   POST { action: "delete_draft", translation_id }
// Bản nháp do Claude dịch theo yêu cầu được ghi thẳng bằng SQL: invstock.lib_translation_save_draft(...) (docs/ban-tieng-anh.md).
import { cors, json, serviceClient, callerId, requireAdmin, HttpError, sha256Hex } from "../_shared/common.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SHA = /^[0-9a-f]{64}$/;
const LANG = "en";
// Danh sách cột là chuỗi ghép nên thư viện không suy ra được kiểu dòng; "*" cho kiểu tự do, chỉ ảnh hưởng lúc kiểm kiểu.
type Cols = "*";
const T_META = "translation_id,source_type,article_id,narrative_id,source_sha256,source_title,lang,version,title,excerpt,body_sha256,status," +
  "translator,note,created_at,updated_at,published_at,unpublished_at,unpublish_reason";
const A_META = "article_id,slug,title,excerpt,body_sha256,status,visibility,kind,cover_image,cover_alt,cover_focus,categories,tags,tickers,author," +
  "written_at,published_at,updated_at,noindex,words,reading_minutes";
const N_META = "narrative_id,target_type,target_id,record_id,note_version_id,ticker,exchange,version,title,subtitle,body_sha256,status,visibility," +
  "cutoff,edited_on,published_at";

async function viewerScope(db: any, uid: string | null) {
  if (!uid) return ["public"];
  const [m, a] = await Promise.all([
    db.from("reader_members").select("user_id").eq("user_id", uid).eq("is_active", true).maybeSingle(),
    db.from("research_reviewers").select("user_id").eq("user_id", uid).eq("is_active", true).maybeSingle(),
  ]);
  return (!m.error && m.data) || (!a.error && a.data) ? ["public", "members"] : ["public"];
}

// Giống lib-narratives: bài đọc chỉ hiện khi đích còn xuất bản và người đọc được xem bài đọc (đích snapshot thì cả snapshot).
async function visibleNarratives(db: any, rows: any[], vis: string[]) {
  const recIds = rows.filter((r) => r.record_id).map((r) => r.record_id);
  const noteIds = rows.filter((r) => r.note_version_id).map((r) => r.note_version_id);
  const [rp, np] = await Promise.all([
    recIds.length ? db.from("lib_record_publications").select("record_id,role,visibility").in("record_id", recIds) : { data: [] },
    noteIds.length ? db.from("lib_note_publications").select("note_version_id,role,visibility").in("note_version_id", noteIds) : { data: [] },
  ]);
  const rmap = new Map((rp.data ?? []).map((x: any) => [x.record_id, x]));
  const nmap = new Map((np.data ?? []).map((x: any) => [x.note_version_id, x]));
  return rows.filter((r) => {
    if (r.status !== "published" || !vis.includes(r.visibility)) return false;
    const pub: any = r.record_id ? rmap.get(r.record_id) : nmap.get(r.note_version_id);
    if (!pub) return false;
    // Snapshot: người đọc phải được xem snapshot. Chuyên đề: chỉ cần còn xuất bản (bài đọc công khai được dù dữ liệu chuyên đề chỉ thành viên).
    if (r.record_id && !vis.includes(pub.visibility)) return false;
    return r.record_id ? pub.role === "current" || pub.role === "historical" : pub.role === "published";
  }).map((r) => ({ ...r, target_role: ((r.record_id ? rmap.get(r.record_id) : nmap.get(r.note_version_id)) as any)?.role ?? null }));
}

// Bản dịch đang xuất bản của các nguồn; chỉ giữ bản còn khớp hash bản gốc.
async function publishedFor(db: any, type: string, sources: { id: string; sha: string }[], withBody = false) {
  if (!sources.length) return new Map<string, any>();
  const col = type === "article" ? "article_id" : "narrative_id";
  const { data, error } = await db.from("lib_translations").select((T_META + (withBody ? ",body_md" : "")) as Cols).eq("source_type", type).eq("lang", LANG)
    .eq("status", "published").in(col, sources.map((s) => s.id));
  if (error) throw error;
  const sha = new Map(sources.map((s) => [s.id, s.sha]));
  const out = new Map<string, any>();
  for (const t of data ?? []) {
    const id = t[col];
    out.set(id, { ...t, fresh: sha.get(id) === t.source_sha256 });
  }
  return out;
}

const publicT = (t: any) => ({ translation_id: t.translation_id, lang: t.lang, version: t.version, title: t.title, excerpt: t.excerpt, body_md: t.body_md,
  body_sha256: t.body_sha256, source_sha256: t.source_sha256, published_at: t.published_at, updated_at: t.updated_at });

function glossaryHits(terms: any[], vi: string, en: string) {
  const out = [];
  const has = (hay: string, s: string) => s && s.length >= 2 && new RegExp(`(^|[^\\p{L}\\p{N}])${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "iu").test(hay);
  for (const t of terms) {
    const english = t.full_name && /^[\x20-\x7E]+$/.test(t.full_name) ? t.full_name : null;
    const inVi = has(vi, t.vi_name) || has(vi, t.term) || (t.aliases ?? []).some((a: string) => has(vi, a));
    if (!inVi) continue;
    const enTerm = /^[\x20-\x7E]+$/.test(t.term) ? t.term : null;
    const inEn = en ? (enTerm && has(en, enTerm)) || (english && has(en, english)) : null;
    out.push({ slug: t.slug, term: t.term, vi_name: t.vi_name, en: english ? (enTerm && enTerm !== english ? `${english} (${enTerm})` : english) : enTerm,
      in_translation: inEn });
  }
  return out.sort((a, b) => Number(a.in_translation ?? 1) - Number(b.in_translation ?? 1) || String(a.term).localeCompare(String(b.term))).slice(0, 80);
}

async function loadSource(db: any, type: string, source: string) {
  if (type === "article") {
    const s = source.trim().toLowerCase();
    if (!SLUG.test(s) && !UUID.test(s)) throw new HttpError(400, "source_required");
    const { data, error } = await db.from("lib_articles").select((A_META + ",body_md") as Cols).eq(UUID.test(s) ? "article_id" : "slug", s).maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(404, "source_not_found");
    return { id: data.article_id, sha: data.body_sha256, row: data };
  }
  if (type === "narrative") {
    const s = source.trim().toLowerCase();
    if (!UUID.test(s)) throw new HttpError(400, "source_required");
    const { data, error } = await db.from("lib_narratives").select((N_META + ",body_md") as Cols).eq("narrative_id", s).maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(404, "source_not_found");
    return { id: data.narrative_id, sha: data.body_sha256, row: data };
  }
  throw new HttpError(400, "type_invalid");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const svc = serviceClient();
    const db = svc.schema("invstock");
    const q = new URL(req.url).searchParams;

    if (req.method === "GET") {
      const action = q.get("action") ?? "list";
      if (["get", "ticker", "list"].includes(action)) {
        const uid = await callerId(req, svc);
        const vis = await viewerScope(db, uid);
        const cache = uid ? { "Cache-Control": "private, no-store" } : { "Cache-Control": "public, max-age=60, s-maxage=120" };

        if (action === "get" && q.get("type") === "article") {
          const slug = (q.get("slug") ?? "").trim().toLowerCase();
          if (!SLUG.test(slug)) return json({ error: "slug_required" }, 400);
          const { data: a, error } = await db.from("lib_articles").select(A_META as Cols).eq("slug", slug).eq("status", "published").in("visibility", vis).maybeSingle();
          if (error) throw error;
          if (!a) return json({ error: "not_found" }, 404, cache);
          const t = (await publishedFor(db, "article", [{ id: a.article_id, sha: a.body_sha256 }], true)).get(a.article_id);
          const { body_sha256: _s, ...source } = a;
          if (!t || !t.fresh) return json({ success: true, available: false, reason: t ? "outdated" : "none", source }, 200, cache);
          return json({ success: true, available: true, source, translation: publicT(t) }, 200, cache);
        }

        if (action === "get" && q.get("type") === "narrative") {
          const id = (q.get("id") ?? "").trim().toLowerCase();
          if (!UUID.test(id)) return json({ error: "id_required" }, 400);
          const { data, error } = await db.from("lib_narratives").select(N_META as Cols).eq("narrative_id", id).maybeSingle();
          if (error) throw error;
          const [n] = data ? await visibleNarratives(db, [data], vis) : [];
          if (!n) return json({ error: "not_found" }, 404, cache);
          const t = (await publishedFor(db, "narrative", [{ id: n.narrative_id, sha: n.body_sha256 }], true)).get(n.narrative_id);
          const { body_sha256: _s, ...source } = n;
          if (!t || !t.fresh) return json({ success: true, available: false, reason: t ? "outdated" : "none", source }, 200, cache);
          return json({ success: true, available: true, source, translation: publicT(t) }, 200, cache);
        }

        if (action === "ticker") {
          const ticker = (q.get("ticker") ?? "").trim().toUpperCase();
          const exchange = (q.get("exchange") ?? "HOSE").trim().toUpperCase();
          if (!/^[A-Z0-9]{2,10}$/.test(ticker)) return json({ error: "ticker_required" }, 400);
          const { data, error } = await db.from("lib_narratives").select(N_META as Cols).eq("ticker", ticker).eq("exchange", exchange).eq("status", "published");
          if (error) throw error;
          const rows = await visibleNarratives(db, data ?? [], vis);
          const tr = await publishedFor(db, "narrative", rows.map((r) => ({ id: r.narrative_id, sha: r.body_sha256 })), true);
          const pack = (n: any) => {
            const t = tr.get(n.narrative_id);
            const { body_sha256: _s, ...source } = n;
            return { source, available: Boolean(t?.fresh), reason: t?.fresh ? null : t ? "outdated" : "none", translation: t?.fresh ? publicT(t) : null };
          };
          const main = rows.find((r) => r.target_type === "record" && r.target_role === "current") ?? null;
          const notes = rows.filter((r) => r.target_type === "note_version").sort((a, b) => String(b.published_at).localeCompare(String(a.published_at)));
          // Bài đọc chuyên đề chỉ trả tóm tắt (trang chuyên đề tự lấy toàn văn).
          return json({ success: true, ticker, exchange, main: main ? pack(main) : null,
            notes: notes.map((n) => { const p = pack(n); return { ...p, translation: p.translation ? { ...p.translation, body_md: undefined } : null }; }) }, 200, cache);
        }

        // list: mọi bản dịch đang hiện cho người đọc này.
        const { data: ts, error } = await db.from("lib_translations").select("translation_id,source_type,article_id,narrative_id,source_sha256,title,excerpt,published_at,updated_at")
          .eq("lang", LANG).eq("status", "published");
        if (error) throw error;
        const aIds = (ts ?? []).filter((t: any) => t.article_id).map((t: any) => t.article_id);
        const nIds = (ts ?? []).filter((t: any) => t.narrative_id).map((t: any) => t.narrative_id);
        const [arts, narrs] = await Promise.all([
          aIds.length ? db.from("lib_articles").select("article_id,slug,body_sha256,cover_image,cover_alt,written_at,noindex,tickers,kind")
            .in("article_id", aIds).eq("status", "published").in("visibility", vis) : { data: [] },
          nIds.length ? db.from("lib_narratives").select(N_META as Cols).in("narrative_id", nIds) : { data: [] },
        ]);
        const amap = new Map((arts.data ?? []).map((a: any) => [a.article_id, a]));
        const nmap = new Map((await visibleNarratives(db, narrs.data ?? [], vis)).map((n: any) => [n.narrative_id, n]));
        const items = [];
        for (const t of ts ?? []) {
          if (t.article_id) {
            const a: any = amap.get(t.article_id);
            if (!a || a.body_sha256 !== t.source_sha256) continue;
            items.push({ type: "article", path: `/bai-viet/${a.slug}`, slug: a.slug, title: t.title, excerpt: t.excerpt, cover_image: a.cover_image, cover_alt: a.cover_alt,
              written_at: a.written_at, published_at: t.published_at, updated_at: t.updated_at, noindex: Boolean(a.noindex), tickers: a.tickers ?? [] });
          } else {
            const n: any = nmap.get(t.narrative_id);
            if (!n || n.body_sha256 !== t.source_sha256) continue;
            const base = `/co-phieu/${encodeURIComponent(n.ticker)}`;
            const qs = n.exchange === "HOSE" ? "" : `?san=${n.exchange}`;
            // Bài đọc gắn bản lịch sử không có đường dẫn riêng trên trang tiếng Anh.
            if (n.target_type === "record" && n.target_role !== "current") continue;
            items.push({ type: "narrative", path: n.target_type === "record" ? `${base}${qs}` : `${base}/chuyen-de/${n.note_version_id}${qs}`,
              ticker: n.ticker, exchange: n.exchange, kind: n.target_type, title: t.title, excerpt: t.excerpt, published_at: t.published_at, updated_at: t.updated_at, cutoff: n.cutoff });
          }
        }
        items.sort((a: any, b: any) => String(b.published_at).localeCompare(String(a.published_at)));
        return json({ success: true, lang: LANG, items }, 200, cache);
      }

      await requireAdmin(req, svc);
      if (action === "admin_list") {
        const [arts, narrs, ts] = await Promise.all([
          db.from("lib_articles").select("article_id,slug,title,status,visibility,kind,body_sha256,updated_at,written_at,words").order("written_at", { ascending: false, nullsFirst: false }),
          db.from("lib_narratives").select("narrative_id,ticker,exchange,title,version,status,visibility,target_type,body_sha256,published_at,uploaded_at")
            .in("status", ["published", "superseded", "draft"]).order("ticker").order("version", { ascending: false }),
          db.from("lib_translations").select(T_META as Cols).eq("lang", LANG).in("status", ["draft", "published", "unpublished"]),
        ]);
        for (const r of [arts, narrs, ts]) if (r.error) throw r.error;
        const by = new Map<string, any>();
        for (const t of ts.data ?? []) {
          const key = `${t.source_type}:${t.article_id ?? t.narrative_id}`;
          const cur = by.get(key) ?? {};
          if (t.status === "draft") cur.draft = t; else if (t.status === "published" || !cur.published) cur.published = t;
          by.set(key, cur);
        }
        const state = (sha: string, x: any) => {
          const d = x?.draft, p = x?.published;
          return { draft: d ? { ...d, fresh: d.source_sha256 === sha } : null, published: p ? { ...p, fresh: p.source_sha256 === sha } : null };
        };
        // Bài đọc nháp chỉ hiện khi đã có bản dịch (thường không dịch bản nháp).
        const sources = [
          ...(arts.data ?? []).map((a: any) => ({ type: "article", source: a.slug, id: a.article_id, title: a.title, status: a.status, visibility: a.visibility, kind: a.kind,
            date: a.written_at, words: a.words, ...state(a.body_sha256, by.get(`article:${a.article_id}`)) })),
          ...(narrs.data ?? []).filter((n: any) => n.status !== "draft" || by.has(`narrative:${n.narrative_id}`)).map((n: any) => ({ type: "narrative", source: n.narrative_id,
            id: n.narrative_id, title: n.title, status: n.status, visibility: n.visibility, ticker: n.ticker, exchange: n.exchange, version: n.version,
            target_type: n.target_type, date: n.published_at ?? n.uploaded_at, ...state(n.body_sha256, by.get(`narrative:${n.narrative_id}`)) })),
        ];
        return json({ success: true, lang: LANG, sources });
      }
      if (action === "admin_get") {
        const type = q.get("type") ?? "";
        const src = await loadSource(db, type, q.get("source") ?? "");
        const col = type === "article" ? "article_id" : "narrative_id";
        const [ts, gl] = await Promise.all([
          db.from("lib_translations").select((T_META + ",body_md") as Cols).eq("source_type", type).eq(col, src.id).eq("lang", LANG).order("version", { ascending: false }),
          db.from("lib_glossary_terms").select("slug,term,full_name,vi_name,aliases").eq("is_published", true),
        ]);
        const ids = (ts.data ?? []).map((t: any) => t.translation_id);
        const revs = ids.length ? await db.from("lib_translation_revisions").select("revision_id,translation_id,title,body_sha256,source_sha256,translator,saved_at")
          .in("translation_id", ids).order("saved_at", { ascending: false }).limit(40) : { data: [] };
        if (ts.error) throw ts.error;
        const list = (ts.data ?? []).map((t: any) => ({ ...t, fresh: t.source_sha256 === src.sha }));
        const draft = list.find((t: any) => t.status === "draft") ?? null;
        const published = list.find((t: any) => t.status === "published") ?? list.find((t: any) => t.status === "unpublished") ?? null;
        const en = (draft ?? published)?.body_md ?? "";
        // Bản gốc lúc dịch (để so khi bản gốc đã đổi): bài viết có lịch sử lưu; bài đọc thì bất biến.
        let sourceAtTranslation = null;
        const ref = draft ?? published;
        if (ref && !ref.fresh && type === "article") {
          const { data: old } = await db.from("lib_article_revisions").select("title,body_md,saved_at").eq("article_id", src.id).eq("body_sha256", ref.source_sha256)
            .order("saved_at", { ascending: false }).limit(1).maybeSingle();
          sourceAtTranslation = old ?? null;
        }
        return json({ success: true, type, lang: LANG, source: src.row, draft, published, versions: list.map(({ body_md: _b, ...m }: any) => m),
          revisions: revs.data ?? [], source_at_translation: sourceAtTranslation,
          glossary: glossaryHits(gl.data ?? [], `${src.row.title}\n${src.row.body_md}`, en ? `${(draft ?? published).title}\n${en}` : "") });
      }
      return json({ error: "unknown_action" }, 400);
    }

    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const uid = await requireAdmin(req, svc);
    const body = await req.json().catch(() => ({}));
    const action = body.action;

    if (action === "save" || action === "rebase") {
      const type = String(body.type ?? "");
      const src = await loadSource(db, type, String(body.source ?? ""));
      let title = body.title, excerpt = body.excerpt, md = body.body_md;
      if (action === "rebase") {
        const col = type === "article" ? "article_id" : "narrative_id";
        const { data: d } = await db.from("lib_translations").select("title,excerpt,body_md").eq("source_type", type).eq(col, src.id).eq("lang", LANG).eq("status", "draft").maybeSingle();
        if (!d) return json({ error: "no_draft" }, 409);
        ({ title, excerpt, body_md: md } = d);
      }
      if (typeof title !== "string" || !title.trim()) return json({ error: "title_required" }, 400);
      if (typeof md !== "string" || !md.trim()) return json({ error: "body_required" }, 400);
      if (md.length > 600_000) return json({ error: "body_too_large" }, 413);
      const { data, error } = await db.rpc("lib_translation_save_draft", { p_source_type: type, p_source: src.id, p_title: title, p_excerpt: typeof excerpt === "string" ? excerpt : null,
        p_body_md: md, p_translator: action === "rebase" ? null : "admin", p_note: typeof body.note === "string" ? body.note.slice(0, 4000) : null, p_actor: uid,
        p_rebase: action === "rebase", p_lang: LANG });
      if (error) return json({ error: error.message }, 409);
      const { data: back } = await db.from("lib_translations").select("body_md").eq("translation_id", data.translation_id).single();
      const readback = await sha256Hex(new TextEncoder().encode(back?.body_md ?? ""));
      return json({ success: true, ...data, readback_ok: readback === data.body_sha256 });
    }

    if (action === "publish") {
      const id = String(body.translation_id ?? "").toLowerCase();
      const sha = String(body.expected_sha256 ?? "").toLowerCase();
      if (!UUID.test(id)) return json({ error: "translation_id_required" }, 400);
      if (!SHA.test(sha)) return json({ error: "expected_sha256_required" }, 400);
      const { data: t } = await db.from("lib_translations").select("body_md,body_sha256,source_type,article_id,narrative_id").eq("translation_id", id).maybeSingle();
      if (!t) return json({ error: "translation_not_found" }, 404);
      if (await sha256Hex(new TextEncoder().encode(t.body_md)) !== t.body_sha256) return json({ error: "stored_body_hash_mismatch" }, 409);
      // Phạm vi: bản dịch không mở rộng phạm vi bản gốc (đọc luôn theo bản gốc), nên không có lựa chọn phạm vi ở đây.
      const { data, error } = await db.rpc("lib_translation_publish", { p_translation_id: id, p_expected_sha256: sha, p_actor: uid });
      if (error) return json({ error: error.message }, 409);
      return json({ success: true, ...data });
    }

    if (action === "unpublish") {
      const id = String(body.translation_id ?? "").toLowerCase();
      const reason = String(body.reason ?? "").trim();
      if (!UUID.test(id)) return json({ error: "translation_id_required" }, 400);
      if (reason.length < 3) return json({ error: "reason_required" }, 400);
      const { data, error } = await db.from("lib_translations").update({ status: "unpublished", unpublished_at: new Date().toISOString(), unpublish_reason: reason.slice(0, 500), updated_by: uid })
        .eq("translation_id", id).eq("status", "published").select("translation_id,status").maybeSingle();
      if (error) throw error;
      if (!data) return json({ error: "not_published" }, 409);
      return json({ success: true, ...data });
    }

    if (action === "delete_draft") {
      const id = String(body.translation_id ?? "").toLowerCase();
      if (!UUID.test(id)) return json({ error: "translation_id_required" }, 400);
      const { data, error } = await db.from("lib_translations").delete().eq("translation_id", id).eq("status", "draft").select("translation_id").maybeSingle();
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
