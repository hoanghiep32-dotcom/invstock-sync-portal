-- Hoàn tác reg_33: chỉ khi v006 chưa được Founder duyệt và chưa đẩy lên Cloud 2. Xóa bản v006 (và manifest chưa đẩy trong outbox),
-- đề xuất, biên nhận, 5 quy tắc mới; trả lib_registry_approve_export về bản reg_18; bỏ hàm dựng theo đề xuất và bảng đề xuất.
-- Nếu v006 đã đẩy lên Cloud 2 thì dừng (không xóa bản đã phát hành ra ngoài).
set search_path = invstock, public, extensions;
do $do$
declare e lib_registry_exports;
begin
  select * into e from lib_registry_exports where version = 6;
  if found then
    if e.approval_status <> 'for_acceptance' then raise exception 'reg_33_down: v006 đã duyệt, dừng'; end if;
    if e.uploaded_at is not null or exists (select 1 from lib_registry_outbox where file_name like 'METRIC_REGISTRY_v006_%' and uploaded_at is not null) then
      raise exception 'reg_33_down: v006 đã đẩy lên Cloud 2, dừng'; end if;
    delete from lib_registry_outbox where file_name like 'METRIC_REGISTRY_v006_%' and uploaded_at is null;
    delete from lib_registry_exports where version = 6;
  end if;
  if exists (select 1 from lib_metric_defs where metric_id in (select unnest(activate_ids) from lib_registry_proposals) and status <> 'draft') then
    raise exception 'reg_33_down: mã đã bật, dừng'; end if;
  delete from lib_metric_rules where cohort = 'PNJ_V006_PROPOSAL' and rule_version = 1
    and metric_id in ('CORP_GROSS_MARGIN', 'CORP_INVENTORY_GROSS', 'CORP_INVENTORY_ALLOWANCE', 'CORP_SHORT_TERM_BORROWINGS', 'CORP_DIVIDENDS_PAID_CASH');
  delete from lib_registry_receipts where receipt_key = 'RECEIPT_REG_V006_PROPOSAL_PNJ_v001_20261223_ACCEPTED';
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('receipt', 'REGISTRY_v006_PROPOSAL_PNJ_v001', 'proposal_intake_rollback', null, null, jsonb_build_object('v006_deleted', e.version is not null));
end $do$;
drop table if exists lib_registry_proposals cascade;
drop function if exists lib_registry_build_export_proposal(text, timestamptz, uuid);
create or replace function invstock.lib_registry_approve_export(p_version int, p_sha256 text, p_actor uuid, p_shown jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e record; latest int;
begin
  if p_actor is null or not exists (select 1 from invstock.lib_founders f where f.user_id = p_actor and f.active) then raise exception 'not_founder'; end if;
  select max(x.version) into latest from invstock.lib_registry_exports x;
  if p_version is distinct from latest then raise exception 'not_latest'; end if;
  select * into e from invstock.lib_registry_exports x where x.version = p_version for update;
  if not found then raise exception 'export_not_found'; end if;
  if e.approval_status <> 'for_acceptance' then raise exception 'export_not_pending'; end if;
  if p_sha256 is distinct from e.sha256 then raise exception 'sha256_mismatch'; end if;
  if e.body_text is null or encode(extensions.digest(convert_to(e.body_text, 'UTF8'), 'sha256'), 'hex') <> e.sha256 then raise exception 'stored_text_sha_mismatch'; end if;
  update invstock.lib_registry_exports x set approval_status = 'approved', approved_by = p_actor, approved_at = now() where x.export_id = e.export_id;
  insert into invstock.lib_registry_log (object, object_id, action, actor, before, after)
  values ('export', p_version::text, 'approve', p_actor, jsonb_build_object('approval_status', 'for_acceptance'),
          jsonb_build_object('approval_status', 'approved', 'sha256', e.sha256, 'file_name', e.file_name, 'shown_to_founder', p_shown));
  return jsonb_build_object('version', p_version, 'sha256', e.sha256, 'approval_status', 'approved');
end $$;
revoke all on function invstock.lib_registry_approve_export(int, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function invstock.lib_registry_approve_export(int, text, uuid, jsonb) to service_role;
