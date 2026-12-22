-- reg_18 (22/12/2026, lệnh Founder bước 2 mục 2): chỉ duyệt được bản Registry mới nhất.
-- lib_registry_approve_export từ chối mọi bản có version nhỏ hơn bản lớn nhất ('not_latest'). Không đổi nội dung v001–v004.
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
