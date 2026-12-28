-- InvStock · Narrative First · 08 (2026-12-28) — Khôi phục một bài đọc đã bị thay ('superseded').
-- Lý do: đăng nhầm bài vào chỗ của chuyên đề khác. Bản đúng bị chuyển 'superseded' và không quay lại được:
-- lib_narratives_body_unique chặn tải lại cùng nội dung vào cùng đích, còn guard chỉ cho trạng thái đi một chiều.
-- RPC này, trong MỘT transaction: thu hồi bản đang xuất bản của cùng đích (có lý do) rồi đưa bản cũ về 'published'.
-- Nội dung, mã băm, phiên bản, ngày xuất bản và lời duyệt gốc giữ nguyên; lần khôi phục ghi vào lib_sync_events.
-- Bản đã thu hồi ('withdrawn') vẫn không khôi phục được. Không đổi bảng hay ràng buộc.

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
       or (old.status = 'superseded' and new.status = 'withdrawn')
       -- Khôi phục bản đã bị thay: chỉ qua lib_narrative_restore (có lý do, có lời duyệt, có nhật ký).
       or (old.status = 'superseded' and new.status = 'published'
           and coalesce(current_setting('invstock.narrative_restore', true), '') = 'on')) then
    raise exception 'Chuyển trạng thái không hợp lệ: % → %', old.status, new.status using errcode = 'P0001';
  end if;
  -- Ngoại lệ duy nhất: đổi phạm vi bài đang xuất bản qua lib_narrative_set_visibility (có lý do, có nhật ký).
  if old.status <> 'draft' and new.visibility is distinct from old.visibility
     and not (old.status = 'published' and new.status = 'published'
              and coalesce(current_setting('invstock.narrative_visibility_change', true), '') = 'on') then
    raise exception 'IMMUTABLE: thông tin xuất bản đã chốt' using errcode = 'P0001';
  end if;
  if old.status <> 'draft' and (new.approval_text is distinct from old.approval_text
     or new.published_at is distinct from old.published_at or new.published_by is distinct from old.published_by) then
    raise exception 'IMMUTABLE: thông tin xuất bản đã chốt' using errcode = 'P0001';
  end if;
  new.updated_at := now();
  return new;
end $$;

create function invstock.lib_narrative_restore(
  p_narrative_id uuid, p_expected_sha256 text, p_approval_text text, p_actor uuid, p_reason text)
returns jsonb language plpgsql set search_path to '' as $$
declare n invstock.lib_narratives; prev uuid;
begin
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if p_actor is null then raise exception 'actor_required' using errcode = 'P0001'; end if;
  select * into n from invstock.lib_narratives where narrative_id = p_narrative_id for update;
  if not found then raise exception 'narrative_not_found' using errcode = 'P0002'; end if;
  if n.status <> 'superseded' then raise exception 'narrative_not_superseded: %', n.status using errcode = 'P0001'; end if;
  if n.body_sha256 is distinct from p_expected_sha256
     or encode(sha256(convert_to(n.body_md, 'UTF8')), 'hex') <> n.body_sha256 then
    raise exception 'narrative_hash_mismatch' using errcode = 'P0001';
  end if;
  if right(n.body_sha256, 8) <> right(coalesce(p_approval_text, ''), 8) then
    raise exception 'approval_must_end_with_hash8' using errcode = 'P0001';
  end if;
  if n.target_type = 'record' then
    if not exists (select 1 from invstock.lib_records r join invstock.lib_record_publications p using (record_id)
                   where r.record_id = n.target_id and r.sha256 = n.target_sha256 and p.role in ('current', 'historical')
                     and (n.visibility = 'members' or p.visibility = 'public')) then
      raise exception 'target_not_published' using errcode = 'P0001';
    end if;
  elsif not exists (select 1 from invstock.lib_notes x join invstock.lib_note_publications p using (note_version_id)
                    where x.note_version_id = n.target_id and x.sha256 = n.target_sha256 and p.role = 'published') then
    raise exception 'target_not_published' using errcode = 'P0001';
  end if;
  update invstock.lib_narratives set status = 'withdrawn', withdrawn_by = p_actor, withdrawn_at = now(), withdraw_reason = btrim(p_reason)
    where target_type = n.target_type and target_id = n.target_id and status = 'published'
    returning narrative_id into prev;
  perform set_config('invstock.narrative_restore', 'on', true);
  update invstock.lib_narratives set status = 'published' where narrative_id = n.narrative_id;
  perform set_config('invstock.narrative_restore', '', true);
  insert into invstock.lib_sync_events (record_id, sha256, event_type, actor, details)
  values (null, n.body_sha256, 'restored', p_actor, jsonb_build_object(
    'kind', 'narrative_restored', 'narrative_id', n.narrative_id, 'withdrawn', prev, 'target_type', n.target_type,
    'target_id', n.target_id, 'ticker', n.ticker, 'approval_text', p_approval_text, 'reason', btrim(p_reason)));
  return jsonb_build_object('narrative_id', n.narrative_id, 'withdrawn', prev, 'body_sha256', n.body_sha256);
end $$;
revoke all on function invstock.lib_narrative_restore(uuid, text, text, uuid, text) from public, anon, authenticated;
grant execute on function invstock.lib_narrative_restore(uuid, text, text, uuid, text) to service_role;

commit;
