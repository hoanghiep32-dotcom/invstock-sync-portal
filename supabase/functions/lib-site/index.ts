// lib-site: cài đặt chung của website.
//   GET  ?action=home_theme                         (công khai) giao diện trang chủ: mặc định, ghim, lịch từng dịp lễ
//   POST { action: "home_theme_save", value }       (admin) lưu cài đặt giao diện
// Trang công khai tự tính giao diện theo ngày (src/seasonal/catalog.js), hàm này chỉ giữ cài đặt.
import { cors, json, serviceClient, requireAdmin, HttpError } from "../_shared/common.ts";

const ID = /^[a-z0-9-]{2,40}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const int = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;

function clean(v: any) {
  if (!v || typeof v !== "object") throw new HttpError(400, "value_required");
  if (!ID.test(v.default ?? "")) throw new HttpError(400, "bad_default");
  let pin = null;
  if (v.pin) {
    if (!ID.test(v.pin.design ?? "")) throw new HttpError(400, "bad_pin");
    if (v.pin.until != null && !DAY.test(v.pin.until)) throw new HttpError(400, "bad_pin_until");
    pin = { design: v.pin.design, until: v.pin.until ?? null };
  }
  const occasions: Record<string, unknown> = {};
  for (const [k, o] of Object.entries(v.occasions ?? {})) {
    if (!ID.test(k) || !o || typeof o !== "object") throw new HttpError(400, "bad_occasion");
    const x = o as any;
    if (x.design != null && !ID.test(x.design)) throw new HttpError(400, "bad_occasion_design");
    if (x.before != null && !int(x.before, 0, 30)) throw new HttpError(400, "bad_before");
    if (x.after != null && !int(x.after, 0, 30)) throw new HttpError(400, "bad_after");
    occasions[k] = { enabled: x.enabled !== false, design: x.design ?? null, before: x.before ?? null, after: x.after ?? null };
  }
  return { version: 1, default: v.default, pin, occasions };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const svc = serviceClient();
  const db = svc.schema("invstock");
  try {
    if (req.method === "GET") {
      const action = new URL(req.url).searchParams.get("action");
      if (action !== "home_theme") throw new HttpError(400, "unknown_action");
      const { data, error } = await db.from("site_settings").select("value,updated_at").eq("key", "home_theme").maybeSingle();
      if (error) throw error;
      return json({ success: true, value: data?.value ?? null, updated_at: data?.updated_at ?? null }, 200, { "Cache-Control": "public, max-age=60, s-maxage=60" });
    }
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const actor = await requireAdmin(req, svc);
    const body = await req.json().catch(() => ({}));
    if (body.action === "home_theme_save") {
      const value = clean(body.value);
      const { data, error } = await db.from("site_settings")
        .upsert({ key: "home_theme", value, updated_at: new Date().toISOString(), updated_by: actor })
        .select("value,updated_at").single();
      if (error) throw error;
      return json({ success: true, value: data.value, updated_at: data.updated_at });
    }
    if (body.action === "home_theme_get") {
      const { data, error } = await db.from("site_settings").select("value,updated_at").eq("key", "home_theme").maybeSingle();
      if (error) throw error;
      return json({ success: true, value: data?.value ?? null, updated_at: data?.updated_at ?? null });
    }
    throw new HttpError(400, "unknown_action");
  } catch (e) {
    if (e instanceof HttpError) return json({ success: false, error: e.message }, e.status);
    console.error("lib-site-error", e);
    return json({ success: false, error: "lib_site_failed" }, 500);
  }
});
