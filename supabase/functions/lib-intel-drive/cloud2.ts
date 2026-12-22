// Bảo trì Cloud 2 theo quy ước bản 1 (22/12/2026): kiểm kê thư mục và chuyển file theo nhóm đã lên kế hoạch.
// Không xóa, không ghi đè, không đổi tên, không đổi quyền. Kế hoạch nằm trong invstock.lib_cloud2_moves.

const FOLDER = "application/vnd.google-apps.folder";
export const RECEIVED = "_DA_NHAN";
const q = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

type Drive = {
  list(query: string, fields?: string): Promise<any[]>;
  meta(id: string, fields: string): Promise<any>;
  move(id: string, from: string, to: string): Promise<any>;
  createFolder(parent: string, name: string): Promise<string>;
};

const kids = (drive: Drive, id: string) =>
  drive.list(`'${q(id)}' in parents and trashed = false`, "id,name,mimeType,size,createdTime,parents,owners(emailAddress),capabilities(canMoveItemWithinDrive)");

/** Chỉ đọc: file trực tiếp trong từng thư mục gốc và trong 00_DATA_INTERFACE/_DA_NHAN. */
export async function inventory(drive: Drive, root: string) {
  const top = await kids(drive, root);
  const folders: Record<string, any> = {};
  for (const f of top.filter((x) => x.mimeType === FOLDER)) {
    const items = await kids(drive, f.id);
    folders[f.name] = { id: f.id, items };
    const sub = f.name === "00_DATA_INTERFACE" ? items.find((x) => x.mimeType === FOLDER && x.name === RECEIVED) : null;
    if (sub) folders[`${f.name}/${RECEIVED}`] = { id: sub.id, items: await kids(drive, sub.id) };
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
    if (name !== `00_DATA_INTERFACE/${RECEIVED}`) return folderId(name);
    const sub = await drive.list(`'${q(iface)}' in parents and trashed = false and mimeType = '${FOLDER}' and name = '${RECEIVED}'`, "id,name");
    if (sub.length > 1) throw new Error(`folder_not_unique:${name}:${sub.length}`);
    return sub[0]?.id ?? await drive.createFolder(iface, RECEIVED);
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
