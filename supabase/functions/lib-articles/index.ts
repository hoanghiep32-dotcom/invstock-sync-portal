// lib-articles v1: Bài viết dạng tạp chí (/bai-viet), chuyển từ WordPress hoặc viết mới.
// Không gắn với snapshot/chuyên đề; sửa được; mỗi lần lưu ghi lịch sử vào lib_article_revisions.
//
// Công khai (GET, không cần đăng nhập; thành viên/admin gửi token để xem thêm 'members'):
//   ?action=list[&cat=slug][&tag=slug][&ticker=FPT][&q=chữ][&limit=24][&offset=0]   bài đang xuất bản (không trả nội dung)
//   ?action=get&slug=<slug>                                                         toàn văn + bài liên quan
//   ?action=categories                                                              chuyên mục + số bài, thẻ + số bài
//
// Quản trị (cần admin trong invstock.research_reviewers):
//   GET  ?action=admin_list                         mọi bài (mọi trạng thái, không trả nội dung) + chuyên mục
//   GET  ?action=admin_get&slug=...                 toàn văn bất kỳ bài nào
//   POST { action: "upload_image", slug, name, content_base64, content_type }   ghi ảnh vào Storage lib-articles/<slug>/<name>
//   POST { action: "save", article: {...} }         tạo hoặc cập nhật theo slug (giữ trạng thái hiện tại), ghi lịch sử
//   POST { action: "publish", slug }                xuất bản (hoặc xuất bản lại)
//   POST { action: "unpublish", slug, reason }      gỡ xuống (giữ dữ liệu, người đọc không thấy)
//   POST { action: "delete", slug }                 xóa bài chưa từng xuất bản (và ảnh của nó)
//   POST { action: "categories_save", categories: [{slug,name,parent_slug?,description?,color?,sort_order?}] }
//   POST { action: "set_featured", slug, featured }
import { cors, json, serviceClient, callerId, requireAdmin, HttpError, sha256Hex } from "../_shared/common.ts";

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/;
const BUCKET = "lib-articles";
const MAX_BODY = 600_000;
const MAX_IMAGE = 10 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "image/svg+xml", "application/pdf"];
const META = "article_id,slug,title,excerpt,cover_image,cover_alt,categories,tags,tickers,author,kind,visibility,status,featured," +
  "words,reading_minutes,written_at,published_at,first_published_at,updated_at";
const ADMIN_META = META + ",body_sha256,source,images,uploaded_at,unpublished_at,unpublish_reason";

async function viewerScope(db: any, uid: string | null) {
  if (!uid) return ["public"];
  const [m, a] = await Promise.all([
    db.from("reader_members").select("user_id").eq("user_id", uid).eq("is_active", true).maybeSingle(),
    db.from("research_reviewers").select("user_id").eq("user_id", uid).eq("is_active", true).maybeSingle(),
  ]);
  return (!m.error && m.data) || (!a.error && a.data) ? ["public", "members"] : ["public"];
}

const strList = (v: unknown, max = 40, re?: RegExp) => (Array.isArray(v) ? v : [])
  .map((x) => String(x ?? "").trim()).filter((x) => x && x.length <= 120 && (!re || re.test(x))).slice(0, max);

// Đếm chữ trên phần văn bản (bỏ cú pháp ảnh, link, ký hiệu Markdown).
function wordsOf(md: string) {
  const text = md.replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[#>*_`|~-]/g, " ");
  return text.split(/\s+/).filter(Boolean).length;
}

function b64ToBytes(b64: string) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const svc = serviceClient();
    const db = svc.schema("invstock");
    const q = new URL(req.url).searchParams;

    if (req.method === "GET") {
      const action = q.get("action") ?? "list";
      if (["list", "get", "categories"].includes(action)) {
        const uid = await callerId(req, svc);
        const vis = await viewerScope(db, uid);
        const cache = uid ? { "Cache-Control": "private, no-store" } : { "Cache-Control": "public, max-age=60, s-maxage=120" };

        if (action === "categories") {
          const [cats, rows] = await Promise.all([
            db.from("lib_article_categories").select("slug,name,parent_slug,description,color,sort_order").order("sort_order").order("name"),
            db.from("lib_articles").select("categories,tags").eq("status", "published").eq("kind", "post").in("visibility", vis),
          ]);
          if (cats.error) throw cats.error;
          if (rows.error) throw rows.error;
          const cc: Record<string, number> = {}, tc: Record<string, number> = {};
          for (const r of rows.data ?? []) {
            for (const c of r.categories ?? []) cc[c] = (cc[c] ?? 0) + 1;
            for (const t of r.tags ?? []) tc[t] = (tc[t] ?? 0) + 1;
          }
          return json({ success: true, categories: (cats.data ?? []).map((c: any) => ({ ...c, count: cc[c.slug] ?? 0 })),
            tags: Object.entries(tc).map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)) }, 200, cache);
        }

        if (action === "list") {
          const limit = Math.min(Math.max(parseInt(q.get("limit") ?? "24", 10) || 24, 1), 100);
          const offset = Math.max(parseInt(q.get("offset") ?? "0", 10) || 0, 0);
          let sel = db.from("lib_articles").select(META, { count: "exact" }).eq("status", "published").in("visibility", vis)
            .eq("kind", q.get("kind") === "page" ? "page" : "post");
          const cat = (q.get("cat") ?? "").trim(), tag = (q.get("tag") ?? "").trim(), ticker = (q.get("ticker") ?? "").trim().toUpperCase();
          const text = (q.get("q") ?? "").trim().slice(0, 80);
          if (cat) sel = sel.contains("categories", [cat]);
          if (tag) sel = sel.contains("tags", [tag]);
          if (ticker && /^[A-Z0-9]{2,10}$/.test(ticker)) sel = sel.contains("tickers", [ticker]);
          if (text) { const s = text.replace(/[%_,()]/g, " "); sel = sel.or(`title.ilike.%${s}%,excerpt.ilike.%${s}%,body_md.ilike.%${s}%`); }
          const { data, error, count } = await sel.order("featured", { ascending: false, nullsFirst: false }).order("written_at", { ascending: false, nullsFirst: false })
            .range(offset, offset + limit - 1);
          if (error) throw error;
          return json({ success: true, total: count ?? 0, offset, limit, articles: data ?? [] }, 200, cache);
        }

        const slug = (q.get("slug") ?? "").trim().toLowerCase();
        if (!SLUG.test(slug)) return json({ error: "slug_required" }, 400);
        const { data, error } = await db.from("lib_articles").select(META + ",body_md,images,source").eq("slug", slug)
          .eq("status", "published").in("visibility", vis).maybeSingle();
        if (error) throw error;
        if (!data) return json({ error: "not_found" }, 404, cache);
        // Bài liên quan: cùng chuyên mục trước, rồi cùng thẻ; không trả nội dung.
        let rel: any[] = [];
        if ((data.categories ?? []).length || (data.tags ?? []).length) {
          const r = await db.from("lib_articles").select(META).eq("status", "published").eq("kind", "post").in("visibility", vis).neq("slug", slug)
            .overlaps(data.categories?.length ? "categories" : "tags", data.categories?.length ? data.categories : data.tags)
            .order("written_at", { ascending: false }).limit(6);
          rel = r.data ?? [];
        }
        const { original_url } = data.source ?? {};
        const { source: _s, ...rest } = data;
        return json({ success: true, article: { ...rest, original_url: original_url ?? null }, related: rel }, 200, cache);
      }

      const uid = await requireAdmin(req, svc);
      void uid;
      if (action === "admin_list") {
        const [a, c] = await Promise.all([
          db.from("lib_articles").select(ADMIN_META).order("written_at", { ascending: false, nullsFirst: false }),
          db.from("lib_article_categories").select("*").order("sort_order").order("name"),
        ]);
        if (a.error) throw a.error;
        if (c.error) throw c.error;
        return json({ success: true, articles: a.data ?? [], categories: c.data ?? [] }, 200, { "Cache-Control": "no-store" });
      }
      if (action === "admin_get") {
        const slug = (q.get("slug") ?? "").trim().toLowerCase();
        const { data, error } = await db.from("lib_articles").select(ADMIN_META + ",body_md").eq("slug", slug).maybeSingle();
        if (error) throw error;
        if (!data) return json({ error: "not_found" }, 404);
        const { data: revs } = await db.from("lib_article_revisions").select("revision_id,title,body_sha256,saved_at").eq("article_id", data.article_id)
          .order("saved_at", { ascending: false }).limit(20);
        return json({ success: true, article: data, revisions: revs ?? [] }, 200, { "Cache-Control": "no-store" });
      }
      return json({ error: "unknown_action" }, 400);
    }

    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const uid = await requireAdmin(req, svc);
    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? "");

    if (action === "upload_image") {
      const slug = String(body.slug ?? "").toLowerCase(), name = String(body.name ?? "");
      const type = String(body.content_type ?? "");
      if (!SLUG.test(slug)) return json({ error: "slug_invalid" }, 400);
      if (!FILE.test(name)) return json({ error: "file_name_invalid" }, 400);
      if (!IMAGE_TYPES.includes(type)) return json({ error: "content_type_not_allowed" }, 400);
      const bytes = b64ToBytes(String(body.content_base64 ?? ""));
      if (!bytes.length || bytes.length > MAX_IMAGE) return json({ error: "image_size_invalid" }, 400);
      const path = `${slug}/${name}`;
      const up = await svc.storage.from(BUCKET).upload(path, bytes, { contentType: type, upsert: true, cacheControl: "31536000" });
      if (up.error) throw new HttpError(500, `storage: ${up.error.message}`);
      const { data } = svc.storage.from(BUCKET).getPublicUrl(path);
      return json({ success: true, path, url: data.publicUrl, bytes: bytes.length, sha256: await sha256Hex(bytes) });
    }

    if (action === "save") {
      const a = body.article ?? {};
      const slug = String(a.slug ?? "").toLowerCase().trim();
      if (!SLUG.test(slug) || slug.length > 120) return json({ error: "slug_invalid" }, 400);
      const title = String(a.title ?? "").trim();
      const md = String(a.body_md ?? "");
      if (!title) return json({ error: "title_required" }, 400);
      if (!md.trim() || md.length > MAX_BODY) return json({ error: "body_size_invalid" }, 400);
      const words = wordsOf(md);
      const { data: cats } = await db.from("lib_article_categories").select("slug");
      const known = new Set((cats ?? []).map((c: any) => c.slug));
      const categories = strList(a.categories, 12, SLUG);
      const unknown = categories.filter((c) => !known.has(c));
      if (unknown.length) return json({ error: "unknown_categories", details: unknown }, 400);
      const row: Record<string, unknown> = {
        slug, title: title.slice(0, 300), excerpt: a.excerpt ? String(a.excerpt).trim().slice(0, 1000) : null, body_md: md,
        body_sha256: await sha256Hex(new TextEncoder().encode(md)),
        cover_image: a.cover_image ? String(a.cover_image).slice(0, 600) : null, cover_alt: a.cover_alt ? String(a.cover_alt).slice(0, 300) : null,
        images: Array.isArray(a.images) ? a.images.slice(0, 300) : [], categories, tags: strList(a.tags, 40),
        tickers: strList(a.tickers, 20, /^[A-Z0-9]{2,10}$/), author: a.author ? String(a.author).slice(0, 120) : null,
        kind: a.kind === "page" ? "page" : "post", visibility: a.visibility === "members" ? "members" : "public",
        words, reading_minutes: Math.max(1, Math.round(words / 220)),
        written_at: a.written_at && !isNaN(Date.parse(a.written_at)) ? new Date(a.written_at).toISOString() : null,
        source: a.source && typeof a.source === "object" ? a.source : {}, updated_by: uid,
      };
      const { data: cur } = await db.from("lib_articles").select("article_id,body_sha256,title,status").eq("slug", slug).maybeSingle();
      let saved;
      if (cur) {
        const r = await db.from("lib_articles").update(row).eq("article_id", cur.article_id).select(ADMIN_META).single();
        if (r.error) throw r.error;
        saved = r.data;
      } else {
        const r = await db.from("lib_articles").insert({ ...row, uploaded_by: uid, featured: Boolean(a.featured) }).select(ADMIN_META).single();
        if (r.error) throw new HttpError(409, r.error.message);
        saved = r.data;
      }
      const changed = !cur || cur.body_sha256 !== row.body_sha256 || cur.title !== row.title;
      if (changed) {
        const r = await db.from("lib_article_revisions").insert({ article_id: saved.article_id, title: row.title, body_md: md, body_sha256: row.body_sha256,
          meta: { categories, tags: row.tags, cover_image: row.cover_image }, saved_by: uid });
        if (r.error) throw r.error;
      }
      return json({ success: true, created: !cur, changed, article: saved });
    }

    if (action === "publish" || action === "unpublish" || action === "set_featured") {
      const slug = String(body.slug ?? "").toLowerCase();
      const { data: cur, error } = await db.from("lib_articles").select("article_id,status,first_published_at").eq("slug", slug).maybeSingle();
      if (error) throw error;
      if (!cur) return json({ error: "not_found" }, 404);
      const now = new Date().toISOString();
      let patch: Record<string, unknown>;
      if (action === "publish") patch = { status: "published", published_by: uid, published_at: now, first_published_at: cur.first_published_at ?? now, unpublished_at: null, unpublish_reason: null };
      else if (action === "unpublish") {
        const reason = String(body.reason ?? "").trim();
        if (cur.status !== "published") return json({ error: "not_published" }, 409);
        if (reason.length < 3) return json({ error: "reason_required" }, 400);
        patch = { status: "unpublished", unpublished_at: now, unpublish_reason: reason.slice(0, 500) };
      } else patch = { featured: Boolean(body.featured) };
      const r = await db.from("lib_articles").update(patch).eq("article_id", cur.article_id).select(ADMIN_META).single();
      if (r.error) throw r.error;
      return json({ success: true, article: r.data });
    }

    if (action === "delete") {
      const slug = String(body.slug ?? "").toLowerCase();
      const { data: cur } = await db.from("lib_articles").select("article_id,first_published_at").eq("slug", slug).maybeSingle();
      if (!cur) return json({ error: "not_found" }, 404);
      if (cur.first_published_at) return json({ error: "was_published_use_unpublish" }, 409);
      const r = await db.from("lib_articles").delete().eq("article_id", cur.article_id);
      if (r.error) throw r.error;
      const files = await svc.storage.from(BUCKET).list(slug, { limit: 1000 });
      if (files.data?.length) await svc.storage.from(BUCKET).remove(files.data.map((f: any) => `${slug}/${f.name}`));
      return json({ success: true, deleted: slug, images_removed: files.data?.length ?? 0 });
    }

    if (action === "categories_save") {
      const list = (Array.isArray(body.categories) ? body.categories : []).slice(0, 200);
      const rows = list.map((c: any, i: number) => ({
        slug: String(c.slug ?? "").toLowerCase().trim(), name: String(c.name ?? "").trim().slice(0, 120),
        parent_slug: c.parent_slug ? String(c.parent_slug).toLowerCase() : null, description: c.description ? String(c.description).slice(0, 1000) : null,
        color: /^#[0-9a-fA-F]{6}$/.test(String(c.color ?? "")) ? c.color : null, sort_order: Number.isFinite(c.sort_order) ? c.sort_order : (i + 1) * 10,
        updated_at: new Date().toISOString(),
      }));
      const bad = rows.filter((r: any) => !SLUG.test(r.slug) || !r.name);
      if (bad.length) return json({ error: "category_invalid", details: bad.map((r: any) => r.slug || "(trống)") }, 400);
      // Chèn cha trước con để khóa ngoại parent_slug hợp lệ.
      const parents = rows.filter((r: any) => !r.parent_slug), kids = rows.filter((r: any) => r.parent_slug);
      for (const part of [parents, kids]) {
        if (!part.length) continue;
        const r = await db.from("lib_article_categories").upsert(part, { onConflict: "slug" });
        if (r.error) throw new HttpError(400, r.error.message);
      }
      const { data } = await db.from("lib_article_categories").select("*").order("sort_order").order("name");
      return json({ success: true, categories: data ?? [] });
    }

    return json({ error: "unknown_action" }, 400);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message, details: e.details }, e.status);
    console.error(e);
    return json({ error: (e as Error)?.message ?? "internal_error" }, 500);
  }
});
