// reader-account v1: tài khoản người đọc của thư viện. Mọi thao tác cần phiên đăng nhập (Bearer token).
// GET                       → { email, member, admin, watch: ["FPT:HOSE", ...], saved_filters: [...] }
// PUT  { watch?, saved_filters? }  → ghi đè danh sách theo dõi mặc định và/hoặc bộ lọc đã lưu, trả lại như GET
// GET  ?action=readers      (admin) → danh sách tài khoản và trạng thái thành viên
// POST { action: "set_member", user_id, active, note? } (admin) → duyệt hoặc gỡ quyền xem nội dung 'members'
// Danh sách theo dõi dùng bảng có sẵn user_watchlists / user_watchlist_items; mã phải có trong securities.
import { cors, json, serviceClient, callerId, requireAdmin, HttpError } from "../_shared/common.ts";

const ID = /^[A-Z0-9]{2,10}:[A-Z]{2,10}$/;
const FILTER_KEYS = ["q", "decision", "gate", "sector", "watch", "minScore", "minMos"];

function cleanFilters(v: unknown) {
  if (!Array.isArray(v)) throw new HttpError(400, "saved_filters_must_be_array");
  return v.slice(0, 30).map((s: any) => {
    const name = String(s?.name ?? "").trim().slice(0, 40);
    if (!name || typeof s?.filter !== "object" || !s.filter) throw new HttpError(400, "bad_saved_filter");
    const filter: Record<string, unknown> = {};
    for (const k of FILTER_KEYS) {
      const x = s.filter[k];
      if (k === "watch") filter[k] = Boolean(x);
      else filter[k] = typeof x === "string" || typeof x === "number" ? String(x).slice(0, 60) : "";
    }
    return { name, filter };
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: { ...cors, "Access-Control-Allow-Methods": "GET, PUT, POST, OPTIONS" } });
  const noStore = { "Cache-Control": "private, no-store" };
  try {
    const svc = serviceClient();
    const db = svc.schema("invstock");
    const q = new URL(req.url).searchParams;

    if (req.method === "GET" && q.get("action") === "readers") {
      await requireAdmin(req, svc);
      const { data: list, error } = await svc.auth.admin.listUsers({ page: 1, perPage: 500 });
      if (error) throw error;
      const [{ data: mem }, { data: adm }] = await Promise.all([
        db.from("reader_members").select("user_id,is_active,approved_at,note"),
        db.from("research_reviewers").select("user_id").eq("is_active", true),
      ]);
      const readers = (list?.users ?? []).map((u) => {
        const m = (mem ?? []).find((x: any) => x.user_id === u.id);
        return { user_id: u.id, email: u.email, created_at: u.created_at, last_sign_in_at: u.last_sign_in_at ?? null,
          admin: (adm ?? []).some((x: any) => x.user_id === u.id), member: Boolean(m?.is_active), approved_at: m?.is_active ? m.approved_at : null, note: m?.note ?? null };
      }).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      return json({ success: true, readers }, 200, noStore);
    }
    if (req.method === "POST") {
      const adminId = await requireAdmin(req, svc);
      const body = await req.json().catch(() => ({}));
      if (body.action !== "set_member") throw new HttpError(400, "unknown_action");
      const uid = String(body.user_id ?? "");
      if (!/^[0-9a-f-]{36}$/.test(uid)) throw new HttpError(400, "user_id_required");
      const { error } = await db.from("reader_members").upsert({ user_id: uid, is_active: Boolean(body.active), approved_by: adminId,
        approved_at: new Date().toISOString(), updated_at: new Date().toISOString(), note: body.note ? String(body.note).slice(0, 200) : null });
      if (error) throw error;
      return json({ success: true }, 200, noStore);
    }

    const uid = await callerId(req, svc);
    if (!uid) throw new HttpError(401, "not_signed_in");

    // Danh sách theo dõi mặc định của người đọc (tạo khi cần).
    const defaultList = async (create: boolean) => {
      const { data, error } = await db.from("user_watchlists").select("id").eq("owner_id", uid).eq("is_default", true).maybeSingle();
      if (error) throw error;
      if (data || !create) return data?.id ?? null;
      const { data: made, error: me } = await db.from("user_watchlists").insert({ owner_id: uid, name: "Theo dõi", is_default: true }).select("id").single();
      if (me) throw me;
      return made.id;
    };

    if (req.method === "PUT") {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") throw new HttpError(400, "json_body_required");
      if (body.watch !== undefined) {
        if (!Array.isArray(body.watch)) throw new HttpError(400, "watch_must_be_array");
        const ids = [...new Set(body.watch.map((x: unknown) => String(x).toUpperCase()).filter((x: string) => ID.test(x)))].slice(0, 200) as string[];
        const tickers = ids.map((x) => x.split(":")[0]);
        const { data: secs, error: se } = tickers.length ? await db.from("securities").select("ticker").in("ticker", tickers) : { data: [], error: null };
        if (se) throw se;
        const known = new Set((secs ?? []).map((s: any) => s.ticker));
        const keep = tickers.filter((t) => known.has(t));
        const listId = await defaultList(true);
        const { data: cur, error: ce } = await db.from("user_watchlist_items").select("ticker").eq("watchlist_id", listId);
        if (ce) throw ce;
        const have = new Set((cur ?? []).map((c: any) => c.ticker));
        const drop = [...have].filter((t) => !keep.includes(t as string));
        const add = keep.filter((t) => !have.has(t));
        if (drop.length) { const { error } = await db.from("user_watchlist_items").delete().eq("watchlist_id", listId).in("ticker", drop); if (error) throw error; }
        if (add.length) {
          const { error } = await db.from("user_watchlist_items").insert(add.map((t) => ({ watchlist_id: listId, owner_id: uid, ticker: t, tracking_status: "watching" })));
          if (error) throw error;
        }
      }
      if (body.saved_filters !== undefined) {
        const { error } = await db.from("reader_prefs").upsert({ user_id: uid, saved_filters: cleanFilters(body.saved_filters), updated_at: new Date().toISOString() });
        if (error) throw error;
      }
    } else if (req.method !== "GET") throw new HttpError(405, "method_not_allowed");

    const listId = await defaultList(false);
    const [{ data: items }, { data: prefs }, { data: mem }, { data: adm }, { data: user }] = await Promise.all([
      listId ? db.from("user_watchlist_items").select("ticker,added_at,security:securities!user_watchlist_items_ticker_fkey(exchange)").eq("watchlist_id", listId).neq("tracking_status", "removed").order("added_at")
        : Promise.resolve({ data: [] }),
      db.from("reader_prefs").select("saved_filters").eq("user_id", uid).maybeSingle(),
      db.from("reader_members").select("is_active").eq("user_id", uid).maybeSingle(),
      db.from("research_reviewers").select("user_id").eq("user_id", uid).eq("is_active", true).maybeSingle(),
      svc.auth.admin.getUserById(uid),
    ]);
    const admin = Boolean(adm);
    return json({ success: true, email: user?.user?.email ?? null, admin, member: admin || Boolean(mem?.is_active),
      watch: (items ?? []).map((i: any) => `${i.ticker}:${i.security?.exchange ?? "HOSE"}`), saved_filters: prefs?.saved_filters ?? [] }, 200, noStore);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error("reader-account-error", e);
    return json({ error: "reader_account_failed" }, 500);
  }
});
