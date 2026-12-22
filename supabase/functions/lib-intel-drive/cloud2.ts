// Bảo trì Cloud 2 theo quy ước bản 3 (22/12/2026): kiểm kê thư mục, chuyển file theo nhóm đã lên kế hoạch,
// và tự chuyển gói đã có đủ biên nhận ACCEPTED từ 00_DATA_INTERFACE sang _DA_NHAN.
// Không xóa, không ghi đè, không đổi tên, không đổi quyền. Kế hoạch nằm trong invstock.lib_cloud2_moves.

const FOLDER = "application/vnd.google-apps.folder";
export const RECEIVED = "_DA_NHAN";
export const PRE_CONVENTION = "_TRUOC_QUY_UOC";
const IFACE = "00_DATA_INTERFACE";
const q = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

type Drive = {
  list(query: string, fields?: string): Promise<any[]>;
  meta(id: string, fields: string): Promise<any>;
  move(id: string, from: string, to: string): Promise<any>;
  createFolder(parent: string, name: string): Promise<string>;
  bytes(id: string): Promise<Uint8Array>;
};

const kids = (drive: Drive, id: string) =>
  drive.list(`'${q(id)}' in parents and trashed = false`, "id,name,mimeType,size,createdTime,parents,owners(emailAddress),capabilities(canMoveItemWithinDrive)");

/** Chỉ đọc: file trực tiếp trong từng thư mục gốc và trong hai thư mục lưu trữ của 00_DATA_INTERFACE. */
export async function inventory(drive: Drive, root: string) {
  const top = await kids(drive, root);
  const folders: Record<string, any> = {};
  for (const f of top.filter((x) => x.mimeType === FOLDER)) {
    const items = await kids(drive, f.id);
    folders[f.name] = { id: f.id, items };
    if (f.name !== IFACE) continue;
    for (const sub of items.filter((x) => x.mimeType === FOLDER && [RECEIVED, PRE_CONVENTION].includes(x.name))) {
      folders[`${f.name}/${sub.name}`] = { id: sub.id, items: await kids(drive, sub.id) };
    }
  }
  return { root_files: top.filter((x) => x.mimeType !== FOLDER), folders };
}

/** Chuyển một nhóm: kiểm tên và thư mục cha trước, chuyển, đọc lại cha. Lỗi thì trả cả nhóm về chỗ cũ và dừng. */
export async function runMoves(db: any, drive: Drive, root: string, batch: string, grp: string) {
  const { data: plan, error } = await db.from("lib_cloud2_moves").select("*").eq("batch", batch).eq("grp", grp).eq("status", "planned").order("seq");
  if (error) throw error;
  if (!plan?.length) return { moved: 0, note: "nothing_planned" };

  const top = await drive.list(`'${q(root)}' in parents and trashed = false and mimeType = '${FOLDER}'`, "id,name");
  const folderId = (name: string) => {
    const hit = top.filter((f) => f.name === name);
    if (hit.length !== 1) throw new Error(`folder_not_unique:${name}:${hit.length}`);
    return hit[0].id as string;
  };
  const iface = folderId("00_DATA_INTERFACE");
  const target = async (name: string) => {
    const child = [RECEIVED, PRE_CONVENTION].find((c) => name === `${IFACE}/${c}`);
    if (!child) return folderId(name);
    const sub = await drive.list(`'${q(iface)}' in parents and trashed = false and mimeType = '${FOLDER}' and name = '${child}'`, "id,name");
    if (sub.length > 1) throw new Error(`folder_not_unique:${name}:${sub.length}`);
    return sub[0]?.id ?? await drive.createFolder(iface, child);
  };
  const ids: Record<string, string> = {};
  for (const m of plan) ids[m.to_folder] ??= await target(m.to_folder);

  const mark = async (id: number, patch: Record<string, unknown>) => {
    const { error: e } = await db.from("lib_cloud2_moves").update(patch).eq("move_id", id);
    if (e) throw e;
  };
  const parentsOf = async (id: string) => ((await drive.meta(id, "id,name,parents,trashed,capabilities(canMoveItemWithinDrive)")));

  // Kiểm cả nhóm trước khi chuyển file nào.
  for (const m of plan) {
    const f = await parentsOf(m.file_id);
    const bad = f.trashed ? "trashed" : f.name !== m.file_name ? "name_changed" : (f.parents ?? []).join() !== iface ? "not_in_source_folder"
      : f.capabilities?.canMoveItemWithinDrive === false ? "no_move_permission" : null;
    if (bad) { await mark(m.move_id, { error: bad }); return { moved: 0, stopped: true, file: m.file_name, error: bad }; }
  }

  const touched: any[] = [];
  try {
    for (const m of plan) {
      touched.push(m);
      await drive.move(m.file_id, iface, ids[m.to_folder]);
      const after = await parentsOf(m.file_id);
      if (after.id !== m.file_id || (after.parents ?? []).join() !== ids[m.to_folder]) throw new Error(`verify_failed:${m.file_name}`);
      await mark(m.move_id, { status: "moved", from_folder_id: iface, to_folder_id: ids[m.to_folder], verified_parents: after.parents, moved_at: new Date().toISOString(), error: null });
    }
    return { moved: touched.length, stopped: false };
  } catch (e) {
    const message = (e as Error).message;
    const reverted: string[] = [], stuck: string[] = [];
    for (const m of touched.reverse()) {
      try {
        const now = await parentsOf(m.file_id);
        if ((now.parents ?? []).join() !== iface) await drive.move(m.file_id, ids[m.to_folder], iface);
        const back = await parentsOf(m.file_id);
        if ((back.parents ?? []).join() !== iface) throw new Error("revert_verify_failed");
        await mark(m.move_id, { status: "reverted", verified_parents: back.parents, error: message });
        reverted.push(m.file_name);
      } catch (e2) {
        await mark(m.move_id, { status: "error", error: `${message} | revert: ${(e2 as Error).message}` }).catch(() => {});
        stuck.push(m.file_name);
      }
    }
    return { moved: 0, stopped: true, error: message, reverted, stuck };
  }
}

/* ---------- Tự chuyển gói đã nhận (quy ước bản 3) ---------- */

export type PackageState = {
  manifest: string; manifest_id: string; state: "moved" | "kept"; files_total: number; files_accepted: number;
  reason: string | null; files_without_accepted: string[];
};

const MANIFEST_NAME = /MANIFEST.*\.json$/i;
const SCHEDULE_NAME = /^INTELLIGENCE_SCHEDULE_REGISTRY/i;
const sha256 = async (b: Uint8Array) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(b)))].map((x) => x.toString(16).padStart(2, "0")).join("");

type Listed = { name: string; sha: string };

/** Mọi file manifest liệt kê: files[] và file báo cáo đi kèm (report). */
export function listedFiles(manifest: any): Listed[] {
  const rows = [...(Array.isArray(manifest?.files) ? manifest.files : []), ...(manifest?.report ? [manifest.report] : [])];
  return rows.map((x: any) => ({ name: String(x?.name ?? x?.file ?? x?.relative_path ?? ""), sha: String(x?.sha256 ?? "").toLowerCase() }));
}

/** Trạng thái biên nhận mới nhất của một file: khớp theo file ID, hoặc theo tên kèm SHA-256. */
export function receiptStatus(receipts: any[], id: string, f: Listed): string | null {
  let status: string | null = null;
  for (const r of receipts) {
    const rows = [{ id: r.source_file_id, name: r.source_file_name, sha: r.source_sha256 },
      ...(Array.isArray(r.body?.files) ? r.body.files : []).map((x: any) => ({ id: x.drive_file_id, name: x.name ?? x.relative_path, sha: x.sha256 }))];
    const hit = rows.some((x) => String(x.sha ?? "").toLowerCase() === f.sha && (x.id ? x.id === id : x.name === f.name));
    if (hit) status = r.status;
  }
  return status;
}

/**
 * Với mỗi manifest nằm trực tiếp trong 00_DATA_INTERFACE: chỉ khi MỌI file nó liệt kê có biên nhận ACCEPTED (đã lên 02_RECEIPTS)
 * và SHA-256 của file trên Drive khớp manifest thì chuyển cả gói vào _DA_NHAN qua runMoves. Còn lại để nguyên và trả lý do.
 * Mỗi lượt quét chuyển tối đa một gói. Lần chuyển lỗi không tự thử lại.
 */
export async function archiveAccepted(db: any, drive: Drive, root: string, ifaceId: string): Promise<PackageState[]> {
  const items = (await drive.list(`'${q(ifaceId)}' in parents and trashed = false and mimeType != '${FOLDER}'`, "id,name"))
    .sort((a: any, b: any) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const manifests = items.filter((f: any) => MANIFEST_NAME.test(f.name) && !SCHEDULE_NAME.test(f.name));
  if (!manifests.length) return [];
  const { data: receipts, error } = await db.from("lib_registry_receipts")
    .select("receipt_id,source_file_id,source_file_name,source_sha256,status,body,drive_file_id").order("receipt_id");
  if (error) throw error;

  const out: PackageState[] = [];
  let movedOne = false;
  for (const m of manifests) {
    const st: PackageState = { manifest: m.name, manifest_id: m.id, state: "kept", files_total: 0, files_accepted: 0, reason: null, files_without_accepted: [] };
    out.push(st);
    try {
      const listed = listedFiles(JSON.parse(new TextDecoder().decode(await drive.bytes(m.id)).replace(/^\uFEFF/, "")));
      st.files_total = listed.length;
      if (!listed.length || listed.some((f) => !f.name || !/^[0-9a-f]{64}$/.test(f.sha))) { st.reason = "manifest không liệt kê đủ tên và SHA-256 của file"; continue; }
      if (listed.some((f) => SCHEDULE_NAME.test(f.name))) { st.reason = "gói chứa file lịch Intelligence, bộ quét còn đọc ở 00_DATA_INTERFACE"; continue; }

      const files: { id: string; name: string; sha: string }[] = [];
      const statuses = new Set<string>(), absent: string[] = [];
      for (const f of listed) {
        const hit = items.filter((x: any) => x.name === f.name);
        if (hit.length !== 1) { absent.push(f.name); continue; }
        const status = receiptStatus((receipts ?? []).filter((r: any) => r.drive_file_id), hit[0].id, f);
        if (status === "accepted") { st.files_accepted++; files.push({ id: hit[0].id, ...f }); }
        else { st.files_without_accepted.push(f.name); if (status) statuses.add(status.toUpperCase()); }
      }
      if (absent.length) { st.reason = `không tìm thấy đúng một file trong 00_DATA_INTERFACE: ${absent.join(", ")}`; continue; }
      if (st.files_without_accepted.length) {
        st.reason = statuses.size ? `có file bị ${[...statuses].sort().join(", ")}`
          : st.files_accepted ? `biên nhận ACCEPTED mới phủ ${st.files_accepted}/${st.files_total} file` : "chưa có biên nhận ACCEPTED";
        continue;
      }

      const batch = `AUTO_${m.id}`;
      const { data: old, error: oe } = await db.from("lib_cloud2_moves").select("status").eq("batch", batch);
      if (oe) throw oe;
      if (old?.length) { st.reason = "lần tự chuyển trước không trọn vẹn, cần xử lý tay (xem lib_cloud2_moves)"; continue; }
      if (movedOne) { st.reason = "đủ điều kiện, chờ lượt quét sau"; continue; }
      const wrong: string[] = [];
      for (const f of files) if (await sha256(await drive.bytes(f.id)) !== f.sha) wrong.push(f.name);
      if (wrong.length) { st.reason = `SHA-256 trên Drive khác manifest: ${wrong.join(", ")}`; continue; }

      const plan = [...files, { id: m.id, name: m.name }].map((f, i) => ({
        batch, grp: "auto", seq: i + 1, file_id: f.id, file_name: f.name, from_folder: IFACE, to_folder: `${IFACE}/${RECEIVED}`,
        reason: `Tự động: ${st.files_total}/${st.files_total} file của ${m.name} có biên nhận ACCEPTED`,
      }));
      const { error: ie } = await db.from("lib_cloud2_moves").insert(plan);
      if (ie) throw ie;
      movedOne = true;
      const res: any = await runMoves(db, drive, root, batch, "auto");
      if (res.moved === plan.length) st.state = "moved";
      else st.reason = `chuyển lỗi: ${res.error ?? "không rõ"}`;
    } catch (e) {
      st.reason = `lỗi khi kiểm gói: ${(e as Error).message}`;
    }
  }
  return out;
}
