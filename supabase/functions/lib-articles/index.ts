// lib-articles v2: Bài viết dạng tạp chí (/bai-viet), chuyển từ WordPress hoặc viết mới.
// Không gắn với snapshot/chuyên đề; sửa được; mỗi lần lưu ghi lịch sử vào lib_article_revisions.
//
// Công khai (GET, không cần đăng nhập; thành viên/admin gửi token để xem thêm 'members'):
//   ?action=list[&cat=slug][&tag=slug][&ticker=FPT][&q=chữ][&limit=24][&offset=0]   bài đang xuất bản (không trả nội dung)
//   ?action=get&slug=<slug>                                                         toàn văn + bài liên quan + loạt bài + bản ảnh nhỏ
//   ?action=categories                                                              chuyên mục + số bài, thẻ + số bài
//   ?action=home_series                                                             loạt bài admin chọn hiện trên trang chủ (home_featured),
//                                                                                   mỗi loạt kèm các bài theo thứ tự loạt (không trả nội dung)
//
// Quản trị (cần admin trong invstock.research_reviewers):
//   GET  ?action=admin_list                         mọi bài (mọi trạng thái, không trả nội dung) + chuyên mục
//   GET  ?action=reads[&days=30]                  lượt đọc theo ngày, theo bài và theo mã (S1)
//   GET  ?action=admin_get&slug=...                 toàn văn bất kỳ bài nào
//   GET  ?action=admin_revision&id=...              toàn văn một lần lưu (để so sánh, khôi phục)
//   GET  ?action=media_list                         thư viện ảnh: mọi ảnh gốc + bản nhỏ + bài đang dùng
//   POST { action: "upload_image", slug, name, content_base64, content_type, width?, height?, alt?, caption?, credit? }
//                                                   ghi ảnh vào Storage lib-articles/<slug>/<name> và thư viện ảnh
//   POST { action: "upload_image", ..., variant_of: "<path ảnh gốc>", variant: "800"|"1600" }   bản nhỏ WebP của ảnh gốc
//   POST { action: "media_save", path, alt?, caption?, credit?, width?, height? }   mô tả mặc định của một ảnh trong thư viện
//   POST { action: "media_delete", path }           xóa ảnh không bài nào dùng (kèm bản nhỏ)
//   POST { action: "series_save", series: {slug,title,description,items:[{slug}|{title}],sort_order,home_featured} }   loạt bài
//   POST { action: "series_delete", slug }
//   POST { action: "bulk", op: "publish"|"unpublish"|"add_category"|"remove_category"|"feature"|"unfeature", slugs, category?, reason? }
//   POST { action: "save", article: {...} }         tạo hoặc cập nhật theo slug (giữ trạng thái hiện tại), ghi lịch sử
//   POST { action: "publish", slug }                xuất bản (hoặc xuất bản lại)
//   POST { action: "unpublish", slug, reason }      gỡ xuống (giữ dữ liệu, người đọc không thấy)
//   POST { action: "delete", slug }                 xóa bài chưa từng xuất bản (và ảnh của nó)
//   POST { action: "categories_save", categories: [{slug,name,parent_slug?,description?,color?,sort_order?}] }
//   POST { action: "set_featured", slug, featured }
//   POST { action: "schedule", slug, at }           hẹn giờ xuất bản (ISO, sau hiện tại ít nhất 1 phút); at rỗng = bỏ hẹn.
//                                                   pg_cron gọi invstock.lib_articles_publish_due() mỗi 5 phút.
import { cors, json, serviceClient, callerId, requireAdmin, HttpError, sha256Hex } from "../_shared/common.ts";

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/;
const BUCKET = "lib-articles";
const MAX_BODY = 600_000;
const MAX_IMAGE = 10 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "image/svg+xml", "application/pdf"];
// Danh sách cột là chuỗi ghép nên thư viện không suy ra được kiểu dòng; "*" cho kiểu tự do, chỉ ảnh hưởng lúc kiểm kiểu.
type Cols = "*";
const META = "article_id,slug,title,excerpt,cover_image,cover_alt,cover_focus,categories,tags,tickers,author,kind,visibility,status,featured," +
  "words,reading_minutes,written_at,published_at,first_published_at,updated_at,seo_title,seo_description,share_image,noindex";
const ADMIN_META = META + ",body_sha256,source,images,uploaded_at,unpublished_at,unpublish_reason,scheduled_at";

async function viewerScope(db: any, uid: string | null) {
  if (!uid) return ["public"];
  const [m, a] = await Promise.all([
    db.from("reader_members").select("user_id").eq("user_id", uid).eq("is_active", true).maybeSingle(),
    db.from("research_reviewers").select("user_id").eq("user_id", uid).eq("is_active", true).maybeSingle(),
  ]);
  return (!m.error && m.data) || (!a.error && a.data) ? ["public", "members"] : ["public"];
}

const PUBLIC_PREFIX = `/storage/v1/object/public/${BUCKET}/`;
const VARIANT_WIDTHS = ["800", "1600"];
const FOCUS = /^\d{1,3}% \d{1,3}%$/;

// Địa chỉ công khai <-> đường dẫn trong bucket.
const pathOf = (url: string) => { const i = String(url ?? "").indexOf(PUBLIC_PREFIX); return i >= 0 ? decodeURIComponent(String(url).slice(i + PUBLIC_PREFIX.length).split(/[?#]/)[0]) : ""; };
const urlOf = (svc: any, path: string) => svc.storage.from(BUCKET).getPublicUrl(path).data.publicUrl as string;
const imageUrls = (md: string) => [...String(md ?? "").matchAll(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)/g)].map((m) => m[1]);

// Bản ảnh nhỏ (800, 1600 px WebP) cho các ảnh: { <địa chỉ ảnh gốc>: { "800": url, "1600": url, w: <rộng ảnh gốc> } }. Ảnh chưa có bản nhỏ thì không có mặt.
type Variants = Record<string, Record<string, string | number>>;
async function variantsFor(svc: any, db: any, urls: string[]): Promise<Variants> {
  const paths = [...new Set(urls.map(pathOf).filter(Boolean))].slice(0, 400);
  if (!paths.length) return {};
  const { data } = await db.from("lib_article_media").select("path,variants,width,height").in("path", paths);
  const out: Record<string, Record<string, string | number>> = {};
  for (const r of data ?? []) {
    const v = r.variants ?? {};
    const keys = VARIANT_WIDTHS.filter((w) => typeof v[w] === "string");
    if (keys.length) out[urlOf(svc, r.path)] = { ...Object.fromEntries(keys.map((w) => [w, urlOf(svc, v[w])])), ...(r.width ? { w: r.width } : {}), ...(r.width && r.height ? { h: r.height } : {}) };
  }
  return out;
}

// Loạt bài chứa bài này: tên loạt, vị trí, các bài (chỉ bài người đọc được xem có link; bài dự kiến chỉ có tên).
async function seriesFor(db: any, slug: string, vis: string[]) {
  const { data } = await db.from("lib_article_series").select("slug,title,description,items");
  const s = (data ?? []).find((x: any) => (x.items ?? []).some((i: any) => i?.slug === slug));
  if (!s) return null;
  const slugs = (s.items ?? []).map((i: any) => i?.slug).filter(Boolean);
  const { data: arts } = await db.from("lib_articles").select("slug,title,excerpt,cover_image,cover_alt,cover_focus,written_at").in("slug", slugs)
    .eq("status", "published").in("visibility", vis);
  const by = new Map((arts ?? []).map((a: any) => [a.slug, a]));
  const items = (s.items ?? []).map((i: any) => i?.slug ? (by.has(i.slug) ? { ...(by.get(i.slug) as any), current: i.slug === slug } : null)
    : i?.title ? { title: String(i.title), planned: true } : null).filter(Boolean);
  return { slug: s.slug, title: s.title, description: s.description, items };
}

// Ảnh trong bài: chỗ dùng + alt và chú thích đang ghi trong bài (để thư viện ảnh gợi ý lại).
function usageOf(md: string, url: string) {
  const lines = String(md ?? "").split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].includes(url)) continue;
    const alt = /!\[([^\]]*)\]/.exec(lines[i])?.[1] ?? "";
    const credit = /\{[^}]*nguon=(?:"([^"]*)"|(\S+))[^}]*\}\s*$/.exec(lines[i]);
    let k = i + 1;
    while (k < lines.length && !lines[k].trim() && k - i < 3) k++;
    const cap = /^\s*(?:\*([^*].*)\*|_([^_].*)_)\s*$/.exec(lines[k] ?? "");
    return { alt, caption: cap ? (cap[1] ?? cap[2]) : "", credit: credit ? (credit[1] ?? credit[2] ?? "") : "" };
  }
  return null;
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
      if (["list", "get", "categories", "home_series"].includes(action)) {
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

        // Trang chủ: các loạt bài được chọn (home_featured), theo sort_order; mỗi loạt kèm bài đang xuất bản theo thứ tự loạt.
        if (action === "home_series") {
          const { data: ss, error: se } = await db.from("lib_article_series").select("slug,title,description,items,sort_order")
            .eq("home_featured", true).order("sort_order").order("title");
          if (se) throw se;
          const slugs = [...new Set((ss ?? []).flatMap((s: any) => (s.items ?? []).map((i: any) => i?.slug).filter(Boolean)))];
          const { data: arts, error: ae } = slugs.length
            ? await db.from("lib_articles").select(META as Cols).in("slug", slugs).eq("status", "published").in("visibility", vis)
            : { data: [], error: null };
          if (ae) throw ae;
          const variants: Variants = await variantsFor(svc, db, (arts ?? []).map((a: any) => a.cover_image).filter(Boolean)).catch(() => ({}));
          const by = new Map((arts ?? []).map((a: any) => [a.slug, variants[a.cover_image] ? { ...a, cover_variants: variants[a.cover_image] } : a]));
          const series = (ss ?? []).map((s: any) => ({ slug: s.slug, title: s.title, description: s.description,
            items: (s.items ?? []).map((i: any) => i?.slug ? by.get(i.slug) ?? null : i?.title ? { title: String(i.title), planned: true } : null).filter(Boolean) }))
            .filter((s: any) => s.items.some((i: any) => !i.planned));
          return json({ success: true, series }, 200, cache);
        }

        if (action === "list") {
          const limit = Math.min(Math.max(parseInt(q.get("limit") ?? "24", 10) || 24, 1), 100);
          const offset = Math.max(parseInt(q.get("offset") ?? "0", 10) || 0, 0);
          let sel = db.from("lib_articles").select(META as Cols, { count: "exact" }).eq("status", "published").in("visibility", vis)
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
          const variants: Variants = await variantsFor(svc, db, (data ?? []).map((a: any) => a.cover_image).filter(Boolean)).catch(() => ({}));
          return json({ success: true, total: count ?? 0, offset, limit, articles: (data ?? []).map((a: any) => variants[a.cover_image] ? { ...a, cover_variants: variants[a.cover_image] } : a) }, 200, cache);
        }

        const slug = (q.get("slug") ?? "").trim().toLowerCase();
        if (!SLUG.test(slug)) return json({ error: "slug_required" }, 400);
        const { data, error } = await db.from("lib_articles").select((META + ",body_md,images,source") as Cols).eq("slug", slug)
          .eq("status", "published").in("visibility", vis).maybeSingle();
        if (error) throw error;
        if (!data) return json({ error: "not_found" }, 404, cache);
        // Bài liên quan: cùng chuyên mục trước, rồi cùng thẻ; không trả nội dung.
        let rel: any[] = [];
        if ((data.categories ?? []).length || (data.tags ?? []).length) {
          const r = await db.from("lib_articles").select(META as Cols).eq("status", "published").eq("kind", "post").in("visibility", vis).neq("slug", slug)
            .overlaps(data.categories?.length ? "categories" : "tags", data.categories?.length ? data.categories : data.tags)
            .order("written_at", { ascending: false }).limit(6);
          rel = r.data ?? [];
        }
        const { original_url } = data.source ?? {};
        const { source: _s, ...rest } = data;
        const [variants, series] = await Promise.all([
          variantsFor(svc, db, [...imageUrls(data.body_md), data.cover_image, ...rel.map((r: any) => r.cover_image)].filter(Boolean)),
          seriesFor(db, slug, vis).catch(() => null),
        ]);
        return json({ success: true, article: { ...rest, original_url: original_url ?? null, variants, series }, related: rel }, 200, cache);
      }

      const uid = await requireAdmin(req, svc);
      void uid;
      if (action === "admin_list") {
        const [a, c, s] = await Promise.all([
          db.from("lib_articles").select(ADMIN_META as Cols).order("written_at", { ascending: false, nullsFirst: false }),
          db.from("lib_article_categories").select("*").order("sort_order").order("name"),
          db.from("lib_article_series").select("*").order("sort_order").order("title"),
        ]);
        if (a.error) throw a.error;
        if (c.error) throw c.error;
        return json({ success: true, articles: a.data ?? [], categories: c.data ?? [], series: s.error ? [] : s.data ?? [] }, 200, { "Cache-Control": "no-store" });
      }
      // S1: lượt đọc tự đếm (bảng lib_read_counts, không cookie, không IP). ?action=reads[&days=30]
      if (action === "reads") {
        const days = Math.min(400, Math.max(1, Number(new URL(req.url).searchParams.get("days")) || 30));
        const since = new Date(Date.now() + 7 * 3600e3 - (days - 1) * 86400e3).toISOString().slice(0, 10);
        const r = await db.from("lib_read_counts").select("day,kind,key,n").gte("day", since).order("day").limit(20000);
        if (r.error) {
          if (/lib_read_counts|does not exist|schema cache/i.test(r.error.message)) return json({ success: true, ready: false, days, since, rows: [] }, 200, { "Cache-Control": "no-store" });
          throw r.error;
        }
        return json({ success: true, ready: true, days, since, rows: r.data ?? [] }, 200, { "Cache-Control": "no-store" });
      }
      if (action === "admin_get") {
        const slug = (q.get("slug") ?? "").trim().toLowerCase();
        const { data, error } = await db.from("lib_articles").select((ADMIN_META + ",body_md") as Cols).eq("slug", slug).maybeSingle();
        if (error) throw error;
        if (!data) return json({ error: "not_found" }, 404);
        const { data: revs } = await db.from("lib_article_revisions").select("revision_id,title,body_sha256,saved_at").eq("article_id", data.article_id)
          .order("saved_at", { ascending: false }).limit(50);
        const variants: Variants = await variantsFor(svc, db, [...imageUrls(data.body_md), data.cover_image].filter(Boolean)).catch(() => ({}));
        return json({ success: true, article: { ...data, variants }, revisions: revs ?? [] }, 200, { "Cache-Control": "no-store" });
      }
      if (action === "admin_revision") {
        const id = parseInt(q.get("id") ?? "", 10);
        if (!Number.isFinite(id)) return json({ error: "id_required" }, 400);
        const { data, error } = await db.from("lib_article_revisions").select("revision_id,article_id,title,body_md,body_sha256,meta,saved_at").eq("revision_id", id).maybeSingle();
        if (error) throw error;
        if (!data) return json({ error: "not_found" }, 404);
        return json({ success: true, revision: data }, 200, { "Cache-Control": "no-store" });
      }
      if (action === "media_list") {
        const [m, a] = await Promise.all([
          db.from("lib_article_media").select("*").order("uploaded_at", { ascending: false }).limit(5000),
          db.from("lib_articles").select("slug,title,status,cover_image,body_md"),
        ]);
        if (m.error) throw m.error;
        if (a.error) throw a.error;
        const media = (m.data ?? []).map((r: any) => {
          const url = urlOf(svc, r.path);
          const used = [];
          for (const art of a.data ?? []) {
            const inBody = (art.body_md ?? "").includes(url), cover = art.cover_image === url;
            if (inBody || cover) used.push({ slug: art.slug, title: art.title, status: art.status, cover, ...(inBody ? usageOf(art.body_md, url) : {}) });
          }
          const v = r.variants ?? {};
          return { ...r, url, variant_urls: Object.fromEntries(VARIANT_WIDTHS.filter((w) => v[w]).map((w) => [w, urlOf(svc, v[w])])), used_in: used };
        });
        return json({ success: true, media }, 200, { "Cache-Control": "no-store" });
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
      const variantOf = body.variant_of ? String(body.variant_of) : "";
      const variant = String(body.variant ?? "");
      if (variantOf && !VARIANT_WIDTHS.includes(variant)) return json({ error: "variant_invalid" }, 400);
      let orig: any = null;
      if (variantOf) {
        const r = await db.from("lib_article_media").select("media_id,path,variants").eq("path", variantOf).maybeSingle();
        if (r.error) throw r.error;
        orig = r.data;
        if (!orig) return json({ error: "variant_of_unknown" }, 404);
      }
      // Bản nhỏ nằm trong thư mục con _v của ảnh gốc.
      const path = variantOf ? `${variantOf.slice(0, variantOf.lastIndexOf("/") + 1)}_v/${name}` : `${slug}/${name}`;
      const up = await svc.storage.from(BUCKET).upload(path, bytes, { contentType: type, upsert: true, cacheControl: "31536000" });
      if (up.error) throw new HttpError(500, `storage: ${up.error.message}`);
      const url = urlOf(svc, path);
      const int = (v: unknown) => Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : null;
      const txt = (v: unknown, n: number) => v ? String(v).trim().slice(0, n) || null : null;
      if (orig) {
        const patch: Record<string, unknown> = { variants: { ...(orig.variants ?? {}), [variant]: path }, updated_at: new Date().toISOString() };
        if (int(body.width) && int(body.height)) { patch.width = int(body.width); patch.height = int(body.height); } // kích thước ảnh gốc
        const r = await db.from("lib_article_media").update(patch).eq("media_id", orig.media_id);
        if (r.error) throw r.error;
      } else {
        const row: Record<string, unknown> = { path, content_type: type, bytes: bytes.length, width: int(body.width), height: int(body.height), uploaded_by: uid, updated_at: new Date().toISOString(), variants: {} };
        for (const [k, n] of [["alt", 300], ["caption", 600], ["credit", 200]] as const) if (body[k]) row[k] = txt(body[k], n);
        const r = await db.from("lib_article_media").upsert(row, { onConflict: "path" });
        if (r.error) console.error("media upsert", r.error.message); // ảnh đã lưu; thư viện ảnh là phần phụ
      }
      return json({ success: true, path, url, bytes: bytes.length, sha256: await sha256Hex(bytes) });
    }

    if (action === "media_save") {
      const path = String(body.path ?? "");
      const txt = (v: unknown, n: number) => v ? String(v).trim().slice(0, n) || null : null;
      // Chỉ đổi các trường có gửi lên.
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      for (const [k, n] of [["alt", 300], ["caption", 600], ["credit", 200]] as const) if (k in body) patch[k] = txt(body[k], n);
      for (const k of ["width", "height"]) if (Number(body[k]) > 0) patch[k] = Math.round(Number(body[k]));
      const r = await db.from("lib_article_media").update(patch).eq("path", path).select("*").maybeSingle();
      if (r.error) throw r.error;
      if (!r.data) return json({ error: "not_found" }, 404);
      return json({ success: true, media: { ...r.data, url: urlOf(svc, path) } });
    }

    if (action === "media_delete") {
      const path = String(body.path ?? "");
      const { data: m } = await db.from("lib_article_media").select("media_id,path,variants").eq("path", path).maybeSingle();
      if (!m) return json({ error: "not_found" }, 404);
      const url = urlOf(svc, path);
      const { data: arts } = await db.from("lib_articles").select("slug,cover_image,body_md");
      const used = (arts ?? []).filter((a: any) => a.cover_image === url || (a.body_md ?? "").includes(url)).map((a: any) => a.slug);
      if (used.length) return json({ error: "media_in_use", details: used }, 409);
      const files = [path, ...Object.values(m.variants ?? {}).map(String)];
      const rm = await svc.storage.from(BUCKET).remove(files);
      if (rm.error) throw new HttpError(500, `storage: ${rm.error.message}`);
      const r = await db.from("lib_article_media").delete().eq("media_id", m.media_id);
      if (r.error) throw r.error;
      return json({ success: true, deleted: path, files: files.length });
    }

    if (action === "series_save") {
      const s = body.series ?? {};
      const slug = String(s.slug ?? "").toLowerCase().trim();
      const title = String(s.title ?? "").trim();
      if (!SLUG.test(slug) || slug.length > 120) return json({ error: "slug_invalid" }, 400);
      if (!title) return json({ error: "title_required" }, 400);
      const seen = new Set<string>();
      const items = (Array.isArray(s.items) ? s.items : []).slice(0, 100).map((i: any) => {
        if (i?.slug && SLUG.test(String(i.slug)) && !seen.has(String(i.slug))) { seen.add(String(i.slug)); return { slug: String(i.slug) }; }
        if (!i?.slug && i?.title && String(i.title).trim()) return { title: String(i.title).trim().slice(0, 300) };
        return null;
      }).filter(Boolean);
      // Một bài chỉ thuộc một loạt: bỏ bài khỏi các loạt khác.
      const { data: others } = await db.from("lib_article_series").select("slug,items").neq("slug", slug);
      for (const o of others ?? []) {
        const kept = (o.items ?? []).filter((i: any) => !(i?.slug && seen.has(i.slug)));
        if (kept.length !== (o.items ?? []).length) {
          const r = await db.from("lib_article_series").update({ items: kept, updated_at: new Date().toISOString() }).eq("slug", o.slug);
          if (r.error) throw r.error;
        }
      }
      const row = { slug, title: title.slice(0, 200), description: s.description ? String(s.description).trim().slice(0, 1000) : null, items,
        sort_order: Number.isFinite(s.sort_order) ? s.sort_order : 100, updated_at: new Date().toISOString(),
        ...(typeof s.home_featured === "boolean" ? { home_featured: s.home_featured } : {}) };
      const r = await db.from("lib_article_series").upsert(row, { onConflict: "slug" });
      if (r.error) throw new HttpError(400, r.error.message);
      const { data } = await db.from("lib_article_series").select("*").order("sort_order").order("title");
      return json({ success: true, series: data ?? [] });
    }

    if (action === "series_delete") {
      const r = await db.from("lib_article_series").delete().eq("slug", String(body.slug ?? ""));
      if (r.error) throw r.error;
      return json({ success: true });
    }

    if (action === "bulk") {
      const op = String(body.op ?? "");
      const slugs = strList(body.slugs, 200, SLUG);
      if (!slugs.length) return json({ error: "slugs_required" }, 400);
      if (!["publish", "unpublish", "add_category", "remove_category", "feature", "unfeature"].includes(op)) return json({ error: "op_invalid" }, 400);
      const category = String(body.category ?? "");
      if (op.endsWith("_category")) {
        const { data: c } = await db.from("lib_article_categories").select("slug").eq("slug", category).maybeSingle();
        if (!c) return json({ error: "unknown_categories", details: [category] }, 400);
      }
      const reason = String(body.reason ?? "").trim();
      if (op === "unpublish" && reason.length < 3) return json({ error: "reason_required" }, 400);
      const { data: rows, error } = await db.from("lib_articles").select("article_id,slug,status,categories,first_published_at").in("slug", slugs);
      if (error) throw error;
      const now = new Date().toISOString();
      const done: string[] = [], skipped: string[] = [];
      for (const a of rows ?? []) {
        let patch: Record<string, unknown> | null = null;
        if (op === "publish") patch = a.status === "published" ? null : { status: "published", published_by: uid, published_at: now, first_published_at: a.first_published_at ?? now, unpublished_at: null, unpublish_reason: null, scheduled_at: null };
        else if (op === "unpublish") patch = a.status !== "published" ? null : { status: "unpublished", unpublished_at: now, unpublish_reason: reason.slice(0, 500) };
        else if (op === "add_category") patch = (a.categories ?? []).includes(category) ? null : { categories: [...(a.categories ?? []), category] };
        else if (op === "remove_category") patch = !(a.categories ?? []).includes(category) ? null : { categories: (a.categories ?? []).filter((c: string) => c !== category) };
        else patch = { featured: op === "feature" };
        if (!patch) { skipped.push(a.slug); continue; }
        const r = await db.from("lib_articles").update(patch).eq("article_id", a.article_id);
        if (r.error) throw r.error;
        done.push(a.slug);
      }
      return json({ success: true, done, skipped });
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
        cover_focus: FOCUS.test(String(a.cover_focus ?? "")) ? a.cover_focus : null,
        seo_title: a.seo_title ? String(a.seo_title).trim().slice(0, 200) || null : null,
        seo_description: a.seo_description ? String(a.seo_description).trim().slice(0, 400) || null : null,
        share_image: /^https?:\/\//.test(String(a.share_image ?? "")) ? String(a.share_image).slice(0, 600) : null,
        noindex: Boolean(a.noindex),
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
        const r = await db.from("lib_articles").update(row).eq("article_id", cur.article_id).select(ADMIN_META as Cols).single();
        if (r.error) throw r.error;
        saved = r.data;
      } else {
        const r = await db.from("lib_articles").insert({ ...row, uploaded_by: uid, featured: Boolean(a.featured) }).select(ADMIN_META as Cols).single();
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
      if (action === "publish") patch = { status: "published", published_by: uid, published_at: now, first_published_at: cur.first_published_at ?? now, unpublished_at: null, unpublish_reason: null, scheduled_at: null };
      else if (action === "unpublish") {
        const reason = String(body.reason ?? "").trim();
        if (cur.status !== "published") return json({ error: "not_published" }, 409);
        if (reason.length < 3) return json({ error: "reason_required" }, 400);
        patch = { status: "unpublished", unpublished_at: now, unpublish_reason: reason.slice(0, 500), scheduled_at: null };
      } else patch = { featured: Boolean(body.featured) };
      const r = await db.from("lib_articles").update(patch).eq("article_id", cur.article_id).select(ADMIN_META as Cols).single();
      if (r.error) throw r.error;
      return json({ success: true, article: r.data });
    }

    if (action === "schedule") {
      const slug = String(body.slug ?? "").toLowerCase();
      const { data: cur, error } = await db.from("lib_articles").select("article_id,status").eq("slug", slug).maybeSingle();
      if (error) throw error;
      if (!cur) return json({ error: "not_found" }, 404);
      let at: string | null = null;
      if (body.at) {
        const t = Date.parse(String(body.at));
        if (isNaN(t)) return json({ error: "time_invalid" }, 400);
        if (t < Date.now() + 60_000) return json({ error: "time_in_past" }, 400);
        if (t > Date.now() + 366 * 86400_000) return json({ error: "time_too_far" }, 400);
        if (cur.status === "published") return json({ error: "already_published" }, 409);
        at = new Date(t).toISOString();
      }
      const r = await db.from("lib_articles").update({ scheduled_at: at }).eq("article_id", cur.article_id).select(ADMIN_META as Cols).single();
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
