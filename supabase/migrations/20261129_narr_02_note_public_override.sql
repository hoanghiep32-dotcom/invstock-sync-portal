-- InvStock · Narrative First · 02
-- Admin được nâng một Note đã duyệt lên "Công khai" dù Note tự ghi requested_visibility = members.
-- Không sửa Note: bytes, SHA-256, payload và requested_visibility giữ nguyên.
-- Chỉ đổi phạm vi xuất bản (lib_note_publications) và ghi nhật ký (lib_sync_events) kèm lý do bắt buộc.
-- lib_note_publish giữ nguyên quy tắc cũ; quyền nâng phạm vi là một RPC riêng để dễ kiểm toán.

create function invstock.lib_note_publish_public_override(p_note_version_id uuid, p_expected_sha256 text, p_actor uuid, p_reason text)
returns jsonb language plpgsql set search_path to '' as $$
declare r invstock.lib_notes; p invstock.lib_note_publications; v_prev text;
begin
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if p_actor is null then raise exception 'actor_required' using errcode = 'P0001'; end if;
  select * into r from invstock.lib_notes where note_version_id = p_note_version_id for share;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  if r.sha256 <> p_expected_sha256 then raise exception 'APPROVAL_HASH_MISMATCH' using errcode = 'P0001'; end if;
  if r.status <> 'approved' then raise exception 'not_approved' using errcode = 'P0001'; end if;
  select * into p from invstock.lib_note_publications where note_version_id = p_note_version_id for update;
  if found and p.role = 'published' and p.visibility = 'public' then
    return jsonb_build_object('status', 'unchanged', 'note_version_id', p_note_version_id);
  end if;
  v_prev := case when found then p.role || ':' || p.visibility else null end;
  insert into invstock.lib_note_publications (note_version_id, role, visibility, approved_sha256, published_by)
  values (p_note_version_id, 'published', 'public', r.sha256, p_actor)
  on conflict (note_version_id) do update set role = 'published', visibility = 'public', published_at = now(),
    published_by = excluded.published_by, withdrawn_at = null, withdrawn_by = null, withdraw_reason = null, updated_at = now();
  insert into invstock.lib_sync_events (record_id, sha256, event_type, actor, details)
  values (r.base_record_id, r.sha256, 'note_published', p_actor, jsonb_build_object(
    'note_version_id', r.note_version_id, 'visibility', 'public', 'override', true,
    'requested_visibility', r.requested_visibility, 'previous', v_prev, 'reason', btrim(p_reason)));
  return jsonb_build_object('status', 'published', 'note_version_id', r.note_version_id, 'visibility', 'public', 'override', true);
end $$;

revoke all on function invstock.lib_note_publish_public_override(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function invstock.lib_note_publish_public_override(uuid, text, uuid, text) to service_role;
