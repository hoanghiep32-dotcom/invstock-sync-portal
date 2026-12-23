-- reg_30 (23/12/2026, lệnh Founder bước 8 mục 3): dọn sổ tài liệu BCTC theo lô đã áp.
-- 1) Trạng thái mới 'applied': tài liệu có lô (stage_batch_key) đã được Founder áp vào kho chính.
--    Doc 3 (MBB, lô MBB_FS_Q3_2026_HOSE_v001 áp 23/12 09:13 VN) và doc 6 (TCB, lô TCB_FS_Q3_2026_HOSE_v001 áp 23/12 16:50 VN): staged → applied.
-- 2) Cột superseded_by / superseded_at: doc 1 (MBB, 'missing' vì trang MB chặn) đánh dấu đã thay bằng doc 3.
--    Doc 1 giữ nguyên trạng thái 'missing' và lý do (ràng buộc missing ⇔ có lý do), không xóa.
-- Không đổi cột nào khác. Quay lại: 20261223_reg_30_fs_docs_applied_superseded_down.sql.
set search_path = invstock, public;
alter table lib_fs_documents drop constraint if exists lib_fs_documents_status_check;
alter table lib_fs_documents add constraint lib_fs_documents_status_check check (status = any (array['fetched', 'missing', 'extracted', 'staged', 'applied']));
alter table lib_fs_documents
  add column if not exists superseded_by bigint references lib_fs_documents(doc_id),
  add column if not exists superseded_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lib_fs_documents_not_self_superseded') then
    alter table lib_fs_documents add constraint lib_fs_documents_not_self_superseded check (superseded_by is null or superseded_by <> doc_id);
  end if;
end $$;

do $do$
declare n int;
begin
  update lib_fs_documents d set status = 'applied'
   where d.doc_id in (3, 6) and d.status = 'staged'
     and exists (select 1 from lib_write_batches b where b.batch_key = d.stage_batch_key and b.status = 'applied' and b.fs_doc_id = d.doc_id);
  get diagnostics n = row_count;
  if n <> 2 then raise exception 'reg_30: doc 3/6 chưa đúng điều kiện (đổi % dòng)', n; end if;
  update lib_fs_documents set superseded_by = 3, superseded_at = now()
   where doc_id = 1 and status = 'missing' and superseded_by is null and ticker = 'MBB' and period_label = 'Q3/2026';
  if not found then raise exception 'reg_30: doc 1 không đúng điều kiện'; end if;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'FS_DOCS', 'fs_docs_cleanup', null,
    jsonb_build_object('doc3', 'staged', 'doc6', 'staged', 'doc1_superseded_by', null),
    jsonb_build_object('doc3', 'applied', 'doc6', 'applied', 'doc1_superseded_by', 3, 'order', 'Founder bước 8 mục 3, 23/12/2026'));
end $do$;
