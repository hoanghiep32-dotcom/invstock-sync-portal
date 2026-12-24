-- Hoàn tác reg_36: chỉ khi v006 mới (đề xuất v002) chưa được duyệt. Chạy sau reg_37_down, trước reg_35_down.
-- Xóa bản v006 mới (tệp đã đẩy lên Cloud 2, nếu có, giữ nguyên ở đó), quy tắc CORP_BORROWINGS_TOTAL v1, biên nhận và đề xuất v002;
-- trả bản v006 cũ (c8a0d1a8…bd0a) về for_acceptance và đề xuất v001 về built; trả thân các hàm đúng md5 trước reg_36; khôi phục khóa version.
set search_path = invstock, public, extensions;
do $do$
declare nx lib_registry_exports; n int;
begin
  if exists (select 1 from lib_write_batches where batch_key = 'PNJ_FS_Q3_2026_HOSE_v002') then raise exception 'reg_36_down: chạy reg_37_down trước'; end if;
  select * into nx from lib_registry_exports where version = 6 and approval_status <> 'superseded';
  if found then
    if nx.approval_status <> 'for_acceptance' or nx.body->'proposal'->>'proposal_id' <> 'REGISTRY_v006_PROPOSAL_PNJ_v002' then
      raise exception 'reg_36_down: v006 mới đã duyệt hoặc không phải bản từ v002, dừng'; end if;
    delete from lib_registry_outbox where file_name = regexp_replace(nx.file_name, '\.json$', '') || '_RELEASE_MANIFEST.json' and uploaded_at is null;
    delete from lib_registry_exports where export_id = nx.export_id;
  end if;
  if exists (select 1 from lib_metric_defs where metric_id = 'CORP_BORROWINGS_TOTAL' and status <> 'draft') then raise exception 'reg_36_down: CORP_BORROWINGS_TOTAL không còn draft'; end if;
  delete from lib_metric_rules where metric_id = 'CORP_BORROWINGS_TOTAL' and cohort = 'PNJ_V006_PROPOSAL';
  delete from lib_registry_receipts where receipt_key = 'RECEIPT_REG_V006_PROPOSAL_PNJ_v002_20261224_ACCEPTED';
  delete from lib_registry_proposals where proposal_id = 'REGISTRY_v006_PROPOSAL_PNJ_v002';
  update lib_registry_proposals set status = 'built', superseded_by = null, superseded_at = null where proposal_id = 'REGISTRY_v006_PROPOSAL_PNJ_v001';
  update lib_registry_exports set approval_status = 'for_acceptance', superseded_at = null, superseded_reason = null, superseded_by_proposal = null
   where version = 6 and sha256 = 'c8a0d1a8d15190d5477fbfc122383b4d2335a5817aee50453c998af5f0b8bd0a' and approval_status = 'superseded';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'reg_36_down: không trả được bản v006 cũ'; end if;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('export', '6', 'export_supersede_rollback', null, jsonb_build_object('removed_export', nx.sha256), jsonb_build_object('restored', 'c8a0d1a8d15190d5477fbfc122383b4d2335a5817aee50453c998af5f0b8bd0a'));
end $do$;

do $p$
declare fx record; d text; k int;
begin
  for fx in select * from (values
    ('invstock.lib_registry_build_export(timestamptz,uuid)', '248c39439f5af2b8122e823ab855fea2', array[
      $a$select coalesce(max(e.version), 0) + 1 into v from lib_registry_exports e where e.approval_status <> 'superseded';$a$,
      $a$select coalesce(max(e.version), 0) + 1 into v from lib_registry_exports e;$a$,
      $a$select * into prev from lib_registry_exports e where e.version = v - 1 and e.approval_status <> 'superseded';$a$,
      $a$select * into prev from lib_registry_exports e where e.version = v - 1;$a$]),
    ('invstock.lib_registry_build_export_scoped(timestamptz,uuid)', '02b5e8cf082b7da567d43a84eac2fa40', array[
      $a$where e.version = r.version - 1 and e.approval_status <> 'superseded';$a$,
      $a$where e.version = r.version - 1;$a$,
      $a$where l.object = 'export' and l.object_id = r.version::text and l.action = 'export' and l.after->>'file_name' = r.file_name;$a$,
      $a$where l.object = 'export' and l.object_id = r.version::text and l.action = 'export';$a$]),
    ('invstock.lib_registry_build_export_proposal(text,timestamptz,uuid)', '958642104cad5e1d5258a9fd100578b1', array[
      $a$(select max(e.version) from lib_registry_exports e where e.approval_status <> 'superseded')$a$,
      $a$(select max(e.version) from lib_registry_exports e)$a$,
      $a$where l.object = 'export' and l.object_id = r.version::text and l.action = 'export' and l.after->>'file_name' = r.file_name;$a$,
      $a$where l.object = 'export' and l.object_id = r.version::text and l.action = 'export';$a$,
      $a$coalesce((select string_agg(x->>'metric_id', ', ') from jsonb_array_elements(pr.held) x), 'không mã nào'), coalesce((select string_agg(x->>'reason', '; ') from jsonb_array_elements(pr.held) x), 'bật đủ mã của đề xuất'),$a$,
      $a$(select string_agg(x->>'metric_id', ', ') from jsonb_array_elements(pr.held) x), (select string_agg(x->>'reason', '; ') from jsonb_array_elements(pr.held) x),$a$]),
    ('invstock.lib_registry_approve_export(integer,text,uuid,jsonb)', 'f2fe74b466ae855af02999b3afb38e12', array[
      $a$select max(x.version) into latest from invstock.lib_registry_exports x where x.approval_status <> 'superseded';$a$,
      $a$select max(x.version) into latest from invstock.lib_registry_exports x;$a$,
      $a$where x.version = p_version and x.approval_status <> 'superseded' for update;$a$,
      $a$where x.version = p_version for update;$a$]),
    ('invstock.lib_registry_stage_package(jsonb,jsonb,boolean)', 'cd03cba296cf36fb3f4009e606e8f74f', array[
      $a$(select max(version) from lib_registry_exports where approval_status <> 'superseded')$a$,
      $a$(select max(version) from lib_registry_exports)$a$])
  ) t(fn, md, pairs) loop
    d := pg_get_functiondef(fx.fn::regprocedure);
    for k in 1 .. array_length(fx.pairs, 1) / 2 loop
      if (length(d) - length(replace(d, fx.pairs[2*k-1], ''))) / length(fx.pairs[2*k-1]) <> 1 then
        raise exception 'reg_36_down: mốc % của % không đúng 1 chỗ', k, fx.fn; end if;
      d := replace(d, fx.pairs[2*k-1], fx.pairs[2*k]);
    end loop;
    if md5(d) <> fx.md then raise exception 'reg_36_down: % không về đúng bản cũ', fx.fn; end if;
    execute d;
  end loop;
end $p$;

drop index if exists lib_registry_exports_version_live_key;
alter table lib_registry_exports add constraint lib_registry_exports_version_key unique (version);
alter table lib_registry_exports drop column if exists superseded_at, drop column if exists superseded_reason, drop column if exists superseded_by_proposal;
alter table lib_registry_proposals drop constraint if exists lib_registry_proposals_status_check;
alter table lib_registry_proposals add constraint lib_registry_proposals_status_check check (status in ('received', 'built', 'approved', 'dropped'));
alter table lib_registry_proposals drop column if exists superseded_by, drop column if exists superseded_at;
