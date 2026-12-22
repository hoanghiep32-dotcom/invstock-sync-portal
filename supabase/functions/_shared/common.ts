import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.86.0";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
export const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", ...extra } });

export function serviceClient(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
    (JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default as string | undefined);
  if (!url || !key) throw new Error("server_configuration_missing");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Returns the caller's user id when the bearer token is a valid user session, else null. */
export async function callerId(req: Request, svc: SupabaseClient): Promise<string | null> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await svc.auth.getUser(token);
  return error || !data?.user ? null : data.user.id;
}

/** Mức xác thực ghi trong JWT (aal1 = mật khẩu, aal2 = đã qua mã 6 số). */
export function tokenAal(token: string): string {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part + "===".slice((part.length + 3) % 4))).aal ?? "aal1";
  } catch { return "aal1"; }
}

export async function requireAdmin(req: Request, svc: SupabaseClient): Promise<string> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: u, error: ue } = token ? await svc.auth.getUser(token) : { data: null, error: null };
  const uid = ue || !u?.user ? null : u.user.id;
  if (!uid) throw new HttpError(401, "not_signed_in");
  // Tài khoản đã bật xác thực 2 lớp: phiên chỉ qua mật khẩu (aal1) không được dùng hàm admin.
  if ((u!.user!.factors ?? []).some((f: { status?: string }) => f.status === "verified") && tokenAal(token) !== "aal2") throw new HttpError(401, "mfa_required");
  const { data, error } = await svc.schema("invstock").from("research_reviewers")
    .select("user_id").eq("user_id", uid).eq("is_active", true).eq("reviewer_role", "admin").maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(403, "not_admin");
  return uid;
}

// Chỉ tài khoản Founder (bảng invstock.lib_founders, RLS bật, không policy; dòng được thêm ngoài repo) mới qua được.
// Dùng cho các nút chỉ Founder bấm: duyệt bản phát hành Registry, sửa lịch Intelligence, bật thu tin hằng ngày.
export async function requireFounder(req: Request, svc: SupabaseClient): Promise<string> {
  const uid = await requireAdmin(req, svc);
  const { data, error } = await svc.schema("invstock").from("lib_founders").select("user_id").eq("user_id", uid).eq("active", true).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(403, "not_founder");
  return uid;
}

export class HttpError extends Error {
  constructor(public status: number, message: string, public details?: unknown) { super(message); }
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export const toHex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
export function fromPgBytea(v: string): Uint8Array {
  const h = v.startsWith("\\x") ? v.slice(2) : v;
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}
