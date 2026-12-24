-- Hoàn tác reg_40: chỉ khi lô TCB_FS_Q3_2026_HOSE_SCOPE_v001 chưa duyệt/áp. Xóa bản đăng ký và đúng 9 dòng stage của lô, xóa bản ghi quy tắc phạm vi đang chờ,
-- W1 về 153. Kho chính, Registry, MBB không bị chạm. Bảng lib_registry_scope_rules được bỏ nếu không còn dòng.
set search_path = invstock, public, extensions;
do $do$
declare d text; n int; anchor text := $a$and action = 'stage_corp_w1_source_series')) = 162,$a$;
begin
  if exists (select 1 from lib_write_batches where batch_key = 'TCB_FS_Q3_2026_HOSE_SCOPE_v001' and (approved_at is not null or applied_at is not null)) then raise exception 'reg_40_down: lô đã duyệt hoặc đã áp, dừng'; end if;
  delete from lib_write_batches where batch_key = 'TCB_FS_Q3_2026_HOSE_SCOPE_v001';
  delete from lib_observations_stage where stage_batch = 'TCB_FS_Q3_2026_HOSE_SCOPE_v001' and created_by = 'stage:TCB_FS_Q3_2026_HOSE_SCOPE_v001';
  get diagnostics n = row_count;
  if n <> 9 then raise exception 'reg_40_down: xóa % dòng, dự kiến 9, dừng', n; end if;
  delete from lib_registry_scope_rules where package_id = 'BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001' and rules_sha256 = '0ee107dfbf3387f9f792b4e993f894486e92eaae4a31eb20822072c5bc7adb38' and status = 'staged';
  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_40_down: không thấy mốc W1 162, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = 153,$b$);
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', 'TCB_FS_Q3_2026_HOSE_SCOPE_v001', 'stage_fs_extraction_rollback', null, jsonb_build_object('deleted', n), jsonb_build_object('w1_stage_outside_registered', 153, 'scope_rules_removed', 'BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001'));
  if not exists (select 1 from lib_registry_scope_rules) then drop table lib_registry_scope_rules; end if;
end $do$;
