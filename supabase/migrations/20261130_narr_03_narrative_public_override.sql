-- InvStock · Narrative First · 03
-- Admin được nâng một bài đọc ĐÃ XUẤT BẢN từ 'members' lên 'public' khi đích (snapshot hoặc chuyên đề) đã công khai.
-- Không sửa nội dung: body_md, body_sha256, đích gắn, phê duyệt và thời điểm xuất bản giữ nguyên.
-- Bắt buộc lý do (>= 5 ký tự); ghi nhật ký vào lib_sync_events (event 'published', override = true, record_id để trống).
-- Chạy trong SQL Editor của Supabase. Một transaction.
begin;

create or replace function invstock_private.lib_narratives_guard() returns trigger language plpgsql set search_path to '' as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'IMMUTABLE: chỉ xóa được bài đọc nháp (status=%)', old.status using errcode = 'P0001';
    end if;
    return old;
  end if;
  if new.narrative_id is distinct from old.narrative_id or new.target_type is distinct from old.target_type
     or new.target_id is distinct from old.target_id or new.target_sha256 is distinct from old.target_sha256
     or new.record_id is distinct from old.record_id or new.note_version_id is distinct from old.note_version_id
     or new.ticker is distinct from old.ticker or new.exchange is distinct from old.exchange
     or new.version is distinct from old.version or new.parent_narrative_id is distinct from old.parent_narrative_id
     or new.title is distinct from old.title or new.subtitle is distinct from old.subtitle
     or new.body_md is distinct from old.body_md or new.body_sha256 is distinct from old.body_sha256
     or new.uploaded_by is distinct from old.uploaded_by or new.uploaded_at is distinct from old.uploaded_at then
    raise exception 'IMMUTABLE: nội dung bài đọc không sửa được; hãy tải phiên bản mới' using errcode = 'P0001';
  end if;
  if not ((old.status = new.status)
       or (old.status = 'draft' and new.status = 'published')
       or (old.status = 'published' and new.status in ('superseded','withdrawn'))
       or (old.status = 'superseded' and new.status = 'withdrawn')) then
    raise exception 'Chuyển trạng thái không hợp lệ: % → %', old.status, new.status using errcode = 'P0001';
  end if;
  -- Ngoại lệ duy nhất: admin nâng bài đã xuất bản từ 'members' lên 'public' qua lib_narrative_public_override (có lý do, có nhật ký).
  if old.status <> 'draft' and new.visibility is distinct from old.visibility
     and not (old.visibility = 'members' and new.visibility = 'public'
              and coalesce(current_setting('invstock.narrative_visibility_override', true), '') = 'on') then
    raise exception 'IMMUTABLE: thông tin xuất bản đã chốt' using errcode = 'P0001';
  end if;
  if old.status <> 'draft' and (new.approval_text is distinct from old.approval_text
     or new.published_at is distinct from old.published_at or new.published_by is distinct from old.published_by) then
    raise exception 'IMMUTABLE: thông tin xuất bản đã chốt' using errcode = 'P0001';
  end if;
  new.updated_at := now();
  return new;
end $$;

create function invstock.lib_narrative_public_override(p_narrative_id uuid, p_expected_sha256 text, p_actor uuid, p_reason text)
returns jsonb language plpgsql set search_path to '' as $$
declare n invstock.lib_narratives; ok boolean;
begin
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if p_actor is null then raise exception 'actor_required' using errcode = 'P0001'; end if;
  select * into n from invstock.lib_narratives where narrative_id = p_narrative_id for update;
  if not found then raise exception 'narrative_not_found' using errcode = 'P0002'; end if;
  if n.body_sha256 <> p_expected_sha256 then raise exception 'narrative_hash_mismatch' using errcode = 'P0001'; end if;
  if n.status <> 'published' then raise exception 'narrative_not_published: %', n.status using errcode = 'P0001'; end if;
  if n.visibility = 'public' then return jsonb_build_object('status', 'unchanged', 'narrative_id', n.narrative_id); end if;
  if n.target_type = 'record' then
    select exists (select 1 from invstock.lib_record_publications p where p.record_id = n.target_id
                   and p.role in ('current', 'historical') and p.visibility = 'public') into ok;
  else
    select exists (select 1 from invstock.lib_note_publications p where p.note_version_id = n.target_id
                   and p.role = 'published' and p.visibility = 'public') into ok;
  end if;
  if not ok then raise exception 'target_not_public: đích chưa công khai' using errcode = 'P0001'; end if;
  perform set_config('invstock.narrative_visibility_override', 'on', true);
  update invstock.lib_narratives set visibility = 'public' where narrative_id = n.narrative_id;
  perform set_config('invstock.narrative_visibility_override', '', true);
  insert into invstock.lib_sync_events (record_id, sha256, event_type, actor, details)
  values (null, n.body_sha256, 'published', p_actor, jsonb_build_object(
    'kind', 'narrative', 'narrative_id', n.narrative_id, 'target_type', n.target_type, 'target_id', n.target_id,
    'visibility', 'public', 'previous', n.visibility, 'override', true, 'reason', btrim(p_reason)));
  return jsonb_build_object('status', 'public', 'narrative_id', n.narrative_id, 'override', true);
end $$;
revoke all on function invstock.lib_narrative_public_override(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function invstock.lib_narrative_public_override(uuid, text, uuid, text) to service_role;

commit;

-- Kiểm tra sau khi chạy (chỉ đọc):
-- select to_regprocedure('invstock.lib_narrative_public_override(uuid,text,uuid,text)');  -- không null
