// lib-calendar v1: Lịch admin (tháng/tuần) + nguồn lịch iCal cho Google Calendar / Apple Calendar.
//
// Nguồn sự kiện (đọc thẳng từ bảng gốc, không chép):
//   - Bài đọc: hẹn đăng (draft + scheduled_at), hẹn giờ lỗi (schedule_failed_at), đã đăng (published_at)
//   - Bài viết: hẹn đăng (scheduled_at, chưa đăng), đã đăng (published_at)
//   - Sự kiện quyền (market_corporate_actions): ngày GDKHQ, ngày thanh toán
//   - Nhắc nhở admin tự thêm (lib_calendar_reminders), có lặp lại tuần/tháng/quý/năm
//
// Công khai (không đăng nhập, xác thực bằng token bí mật trong link):
//   GET ?feed=<token>[&origin=https://...]     file .ics (text/calendar). Token sai: 404.
//
// Quản trị (admin trong invstock.research_reviewers):
//   POST { action: "events", from, to }        sự kiện nội dung trong khoảng [from, to) + mọi nhắc nhở của admin
//   POST { action: "reminder_save", reminder } tạo (không có reminder_id) hoặc sửa nhắc nhở của chính mình
//   POST { action: "reminder_delete", reminder_id }
//   POST { action: "reminder_done", reminder_id, done }   đánh dấu đã xong / chưa xong
//   POST { action: "feed_get" }                link lịch của admin (tạo nếu chưa có) + lần cuối ứng dụng lịch đọc
//   POST { action: "feed_rotate" }             tạo token mới, link cũ hết hiệu lực ngay
import { cors, json, serviceClient, requireAdmin, HttpError } from "../_shared/common.ts";

const DAY = 86400000;
const VN = 7 * 3600000;
const REPEATS = ["none", "weekly", "monthly", "quarterly", "yearly"];
const TICKER = /^[A-Z0-9]{2,10}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{32,64}$/;
const R_COLS = "reminder_id,title,note,ticker,starts_at,all_day,duration_min,repeat,repeat_until,alert_min,done_at,created_at,updated_at";
const CA_NAME: Record<string, string> = {
  cash_dividend: "Cổ tức tiền", stock_dividend: "Cổ tức cổ phiếu", bonus_issue: "Cổ phiếu thưởng", rights_issue: "Phát hành quyền mua",
  split: "Chia tách", reverse_split: "Gộp cổ phiếu", agm: "Đại hội cổ đông",
};

// Tiêu đề bài đọc thường đã mở đầu bằng mã ("MBB — …"): chỉ thêm mã khi chưa có.
const withTicker = (t: string, title: string) => String(title ?? "").toUpperCase().startsWith(String(t ?? "").toUpperCase()) ? title : `${t} · ${title}`;

type Ev = { id: string; kind: string; status: string; title: string; at: string; all_day: boolean; ticker?: string | null; go: string; detail?: string };

const newToken = () => {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

// Sự kiện nội dung trong [from, to): bài đọc, bài viết, sự kiện quyền.
async function contentEvents(db: any, from: string, to: string): Promise<Ev[]> {
  const fromDay = from.slice(0, 10), toDay = to.slice(0, 10);
  const NCOLS = "narrative_id,ticker,version,title,status,scheduled_at,schedule_error,schedule_failed_at,published_at";
  const ACOLS = "slug,title,status,scheduled_at,published_at,tickers";
  const [ns, np, nf, as, ap, ca] = await Promise.all([
    db.from("lib_narratives").select(NCOLS).eq("status", "draft").gte("scheduled_at", from).lt("scheduled_at", to),
    db.from("lib_narratives").select(NCOLS).neq("status", "draft").gte("published_at", from).lt("published_at", to),
    db.from("lib_narratives").select(NCOLS).eq("status", "draft").is("scheduled_at", null).gte("schedule_failed_at", from).lt("schedule_failed_at", to),
    db.from("lib_articles").select(ACOLS).neq("status", "published").gte("scheduled_at", from).lt("scheduled_at", to),
    db.from("lib_articles").select(ACOLS).eq("status", "published").gte("published_at", from).lt("published_at", to),
    db.from("market_corporate_actions").select("id,ticker,action_type,ex_date,payment_date,ratio,cash_amount,status")
      .or(`and(ex_date.gte.${fromDay},ex_date.lt.${toDay}),and(payment_date.gte.${fromDay},payment_date.lt.${toDay})`),
  ]);
  for (const r of [ns, np, nf, as, ap, ca]) if (r.error) throw r.error;
  const out: Ev[] = [];
  for (const n of ns.data ?? []) out.push({ id: `n-${n.narrative_id}`, kind: "narrative", status: "scheduled", title: withTicker(n.ticker, n.title), at: n.scheduled_at, all_day: false, ticker: n.ticker, go: "bai-doc", detail: `Bài đọc v${n.version} hẹn tự xuất bản` });
  for (const n of nf.data ?? []) out.push({ id: `nf-${n.narrative_id}`, kind: "narrative", status: "failed", title: withTicker(n.ticker, n.title), at: n.schedule_failed_at, all_day: false, ticker: n.ticker, go: "bai-doc", detail: `Hẹn giờ không đăng được: ${n.schedule_error ?? ""}` });
  for (const n of np.data ?? []) out.push({ id: `np-${n.narrative_id}`, kind: "narrative", status: "published", title: withTicker(n.ticker, n.title), at: n.published_at, all_day: false, ticker: n.ticker, go: "bai-doc", detail: `Bài đọc v${n.version} đã xuất bản` });
  for (const a of as.data ?? []) out.push({ id: `a-${a.slug}`, kind: "article", status: "scheduled", title: a.title, at: a.scheduled_at, all_day: false, ticker: a.tickers?.[0] ?? null, go: `viet-bai/${a.slug}`, detail: a.status === "unpublished" ? "Bài viết hẹn đăng lại" : "Bài viết hẹn tự xuất bản" });
  for (const a of ap.data ?? []) out.push({ id: `ap-${a.slug}`, kind: "article", status: "published", title: a.title, at: a.published_at, all_day: false, ticker: a.tickers?.[0] ?? null, go: `viet-bai/${a.slug}`, detail: "Bài viết đã xuất bản" });
  for (const c of ca.data ?? []) {
    const name = CA_NAME[c.action_type] ?? c.action_type;
    const extra = c.cash_amount ? ` ${Number(c.cash_amount).toLocaleString("vi-VN")} đ/cp` : c.ratio ? ` tỷ lệ ${c.ratio}` : "";
    if (c.ex_date && c.ex_date >= fromDay && c.ex_date < toDay) out.push({ id: `cx-${c.id}`, kind: "corporate", status: "info", title: `${c.ticker} · GDKHQ ${name}${extra}`, at: `${c.ex_date}T00:00:00+07:00`, all_day: true, ticker: c.ticker, go: `ma/${c.ticker}` });
    if (c.payment_date && c.payment_date >= fromDay && c.payment_date < toDay) out.push({ id: `cp-${c.id}`, kind: "corporate", status: "info", title: `${c.ticker} · Thanh toán ${name}${extra}`, at: `${c.payment_date}T00:00:00+07:00`, all_day: true, ticker: c.ticker, go: `ma/${c.ticker}` });
  }
  return out.map((e) => ({ ...e, at: new Date(e.at).toISOString() }));
}

// ---------- iCal ----------
const esc = (s: string) => String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const utc = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const vnDay = (iso: string, plus = 0) => new Date(new Date(iso).getTime() + VN + plus * DAY).toISOString().slice(0, 10).replace(/-/g, "");
// Gập dòng 75 byte (RFC 5545), không cắt giữa ký tự UTF-8.
function fold(line: string) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let cur = "", n = 0, limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (n + b > limit) { parts.push(cur); cur = ""; n = 0; limit = 74; }
    cur += ch; n += b;
  }
  parts.push(cur);
  return parts.join("\r\n ");
}
const RRULE: Record<string, string> = { weekly: "FREQ=WEEKLY", monthly: "FREQ=MONTHLY", quarterly: "FREQ=MONTHLY;INTERVAL=3", yearly: "FREQ=YEARLY" };

function ics(events: Ev[], reminders: any[], origin: string | null) {
  const now = utc(new Date());
  const L: string[] = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//InvStock//Lich bien tap//VI", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:InvStock", "X-WR-CALDESC:Lịch đăng bài và nhắc nhở của trang biên tập InvStock", "X-WR-TIMEZONE:Asia/Ho_Chi_Minh",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H"];
  const link = (go: string) => origin ? `${origin}/admin#${go}` : "";
  const PREFIX: Record<string, string> = { scheduled: "⏰ ", failed: "⚠ ", published: "✓ ", info: "" };
  const KIND: Record<string, string> = { narrative: "Bài đọc", article: "Bài viết", corporate: "Sự kiện quyền" };
  for (const e of events) {
    const url = link(e.go);
    L.push("BEGIN:VEVENT", `UID:${e.id}@invstock`, `DTSTAMP:${now}`);
    if (e.all_day) L.push(`DTSTART;VALUE=DATE:${vnDay(e.at)}`, `DTEND;VALUE=DATE:${vnDay(e.at, 1)}`, "TRANSP:TRANSPARENT");
    else L.push(`DTSTART:${utc(new Date(e.at))}`, `DTEND:${utc(new Date(new Date(e.at).getTime() + 15 * 60000))}`, "TRANSP:TRANSPARENT");
    L.push(`SUMMARY:${esc(`${PREFIX[e.status] ?? ""}${KIND[e.kind] ?? ""}: ${e.title}`)}`);
    L.push(`DESCRIPTION:${esc([e.detail, url].filter(Boolean).join("\n"))}`);
    if (url) L.push(`URL:${url}`);
    L.push(`CATEGORIES:${esc(KIND[e.kind] ?? "InvStock")}`, "END:VEVENT");
  }
  for (const r of reminders) {
    const url = link(`lich/${r.reminder_id}`);
    L.push("BEGIN:VEVENT", `UID:rem-${r.reminder_id}@invstock`, `DTSTAMP:${now}`, `LAST-MODIFIED:${utc(new Date(r.updated_at))}`);
    if (r.all_day) L.push(`DTSTART;VALUE=DATE:${vnDay(r.starts_at)}`, `DTEND;VALUE=DATE:${vnDay(r.starts_at, 1)}`);
    else L.push(`DTSTART:${utc(new Date(r.starts_at))}`, `DTEND:${utc(new Date(new Date(r.starts_at).getTime() + Math.max(r.duration_min, 0) * 60000))}`);
    if (r.repeat !== "none" && RRULE[r.repeat]) {
      // UNTIL tính hết ngày theo giờ Việt Nam.
      const until = r.repeat_until ? (r.all_day ? `;UNTIL=${r.repeat_until.replace(/-/g, "")}` : `;UNTIL=${utc(new Date(`${r.repeat_until}T23:59:59+07:00`))}`) : "";
      L.push(`RRULE:${RRULE[r.repeat]}${until}`);
    }
    L.push(`SUMMARY:${esc(`${r.done_at ? "✓ " : ""}${r.ticker ? `${r.ticker} · ` : ""}${r.title}`)}`);
    const desc = [r.note, url].filter(Boolean).join("\n");
    if (desc) L.push(`DESCRIPTION:${esc(desc)}`);
    if (url) L.push(`URL:${url}`);
    L.push("CATEGORIES:Nhắc nhở");
    if (r.alert_min != null && !r.done_at) L.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(r.title)}`, r.alert_min >= 0 ? `TRIGGER:-PT${r.alert_min}M` : `TRIGGER:PT${-r.alert_min}M`, "END:VALARM");
    L.push("END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return L.map(fold).join("\r\n") + "\r\n";
}

function cleanReminder(r: any) {
  if (!r || typeof r !== "object") throw new HttpError(400, "reminder_required");
  const title = String(r.title ?? "").trim();
  if (!title || title.length > 200) throw new HttpError(400, "title_invalid");
  const at = new Date(r.starts_at);
  if (isNaN(at.getTime())) throw new HttpError(400, "starts_at_invalid");
  const ticker = r.ticker ? String(r.ticker).trim().toUpperCase() : null;
  if (ticker && !TICKER.test(ticker)) throw new HttpError(400, "ticker_invalid");
  const repeat = REPEATS.includes(r.repeat) ? r.repeat : "none";
  const until = r.repeat_until ? String(r.repeat_until).slice(0, 10) : null;
  if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) throw new HttpError(400, "repeat_until_invalid");
  const dur = Math.round(Number(r.duration_min ?? 30));
  const alert = r.alert_min === null || r.alert_min === "" || r.alert_min === undefined ? null : Math.round(Number(r.alert_min));
  if (!(dur >= 0 && dur <= 1440)) throw new HttpError(400, "duration_invalid");
  if (alert !== null && !(alert >= -1440 && alert <= 20160)) throw new HttpError(400, "alert_invalid");
  const note = r.note ? String(r.note).slice(0, 4000) : null;
  return { title, note, ticker, starts_at: at.toISOString(), all_day: !!r.all_day, duration_min: dur, repeat, repeat_until: repeat === "none" ? null : until, alert_min: alert };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const svc = serviceClient();
    const db = svc.schema("invstock");

    if (req.method === "GET") {
      const q = new URL(req.url).searchParams;
      const token = q.get("feed") ?? "";
      if (!TOKEN.test(token)) return new Response("Not found", { status: 404, headers: cors });
      const { data: feed, error } = await db.from("lib_calendar_feeds").select("owner_id,fetch_count").eq("token", token).maybeSingle();
      if (error) throw error;
      if (!feed) return new Response("Not found", { status: 404, headers: cors });
      // Người giữ link phải vẫn là admin đang hoạt động.
      const { data: adm } = await db.from("research_reviewers").select("user_id").eq("user_id", feed.owner_id).eq("is_active", true).eq("reviewer_role", "admin").maybeSingle();
      if (!adm) return new Response("Not found", { status: 404, headers: cors });
      const now = Date.now();
      const [events, rem] = await Promise.all([
        contentEvents(db, new Date(now - 90 * DAY).toISOString(), new Date(now + 400 * DAY).toISOString()),
        db.from("lib_calendar_reminders").select(R_COLS).eq("owner_id", feed.owner_id).order("starts_at"),
      ]);
      if (rem.error) throw rem.error;
      const o = q.get("origin");
      const origin = o && /^https:\/\/[a-z0-9.-]+$/i.test(o) ? o : null;
      await db.from("lib_calendar_feeds").update({ last_fetched_at: new Date().toISOString(), fetch_count: (feed.fetch_count ?? 0) + 1, last_agent: (req.headers.get("x-calendar-agent") ?? req.headers.get("user-agent") ?? "").slice(0, 200) }).eq("token", token);
      return new Response(ics(events, rem.data ?? [], origin), {
        headers: { ...cors, "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="invstock.ics"', "Cache-Control": "private, max-age=300" },
      });
    }

    if (req.method !== "POST") throw new HttpError(405, "method_not_allowed");
    const uid = await requireAdmin(req, svc);
    const body = await req.json().catch(() => ({}));
    const action = body.action;

    if (action === "events") {
      const from = new Date(body.from), to = new Date(body.to);
      if (isNaN(from.getTime()) || isNaN(to.getTime()) || to <= from || to.getTime() - from.getTime() > 120 * DAY) throw new HttpError(400, "range_invalid");
      const [events, rem] = await Promise.all([
        contentEvents(db, from.toISOString(), to.toISOString()),
        db.from("lib_calendar_reminders").select(R_COLS).eq("owner_id", uid).order("starts_at"),
      ]);
      if (rem.error) throw rem.error;
      return json({ success: true, events, reminders: rem.data ?? [] });
    }

    if (action === "reminder_save") {
      const row = cleanReminder(body.reminder);
      const id = body.reminder?.reminder_id;
      if (id) {
        if (!UUID.test(id)) throw new HttpError(400, "reminder_id_invalid");
        const { data, error } = await db.from("lib_calendar_reminders").update({ ...row, updated_at: new Date().toISOString() }).eq("reminder_id", id).eq("owner_id", uid).select(R_COLS).maybeSingle();
        if (error) throw error;
        if (!data) throw new HttpError(404, "reminder_not_found");
        return json({ success: true, reminder: data });
      }
      const { data, error } = await db.from("lib_calendar_reminders").insert({ ...row, owner_id: uid }).select(R_COLS).single();
      if (error) throw error;
      return json({ success: true, reminder: data });
    }

    if (action === "reminder_delete" || action === "reminder_done") {
      const id = body.reminder_id;
      if (!UUID.test(String(id ?? ""))) throw new HttpError(400, "reminder_id_invalid");
      const q = action === "reminder_delete"
        ? db.from("lib_calendar_reminders").delete().eq("reminder_id", id).eq("owner_id", uid).select("reminder_id")
        : db.from("lib_calendar_reminders").update({ done_at: body.done ? new Date().toISOString() : null, updated_at: new Date().toISOString() }).eq("reminder_id", id).eq("owner_id", uid).select(R_COLS);
      const { data, error } = await q;
      if (error) throw error;
      if (!data?.length) throw new HttpError(404, "reminder_not_found");
      return json({ success: true, reminder: data[0] });
    }

    if (action === "feed_get" || action === "feed_rotate") {
      const { data: cur, error } = await db.from("lib_calendar_feeds").select("token,created_at,last_fetched_at,fetch_count,last_agent").eq("owner_id", uid).maybeSingle();
      if (error) throw error;
      if (cur && action === "feed_get") return json({ success: true, feed: cur });
      const row = { owner_id: uid, token: newToken(), created_at: new Date().toISOString(), last_fetched_at: null, fetch_count: 0, last_agent: null };
      const { data, error: e2 } = await db.from("lib_calendar_feeds").upsert(row, { onConflict: "owner_id" }).select("token,created_at,last_fetched_at,fetch_count,last_agent").single();
      if (e2) throw e2;
      return json({ success: true, feed: data, rotated: !!cur });
    }

    throw new HttpError(400, "unknown_action");
  } catch (e) {
    if (e instanceof HttpError) return json({ success: false, error: e.message, details: e.details }, e.status);
    console.error(e);
    return json({ success: false, error: (e as Error).message ?? "server_error" }, 500);
  }
});
