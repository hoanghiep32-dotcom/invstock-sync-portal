-- InvStock · Narrative First · 05 (2026-12-05) — Đổi phạm vi bài đọc thì chuyên đề (Note) đích đổi theo.
-- Trước đây: bài đọc không được rộng hơn đích, nên muốn bài đọc Công khai phải công khai chuyên đề trước ở mục Tác vụ nghiên cứu.
-- Bây giờ (khi admin chọn "đổi theo"): chọn phạm vi cho bài đọc gắn với chuyên đề thì phạm vi xuất bản của chuyên đề đổi cùng,
-- trong cùng một transaction, cả hai chiều (Công khai ↔ Chỉ thành viên), áp cho:
--   * xuất bản ngay (lib_narrative_publish_cascade),
--   * hẹn giờ (cột schedule_cascade; tới giờ lib_narratives_publish_due gọi bản cascade),
--   * đổi phạm vi bài đang xuất bản (lib_narrative_set_visibility_cascade).
-- Operation không có phạm vi riêng (không hiện cho người đọc) nên không có gì để đổi.
-- Bài đọc gắn với snapshot (record) giữ quy tắc cũ: phạm vi snapshot không tự đổi theo.
-- Không sửa nội dung Note: bytes, SHA-256, payload, requested_visibility giữ nguyên; chỉ đổi lib_note_publications.visibility
-- và ghi nhật ký (lib_sync_events, kèm narrative_id và lý do). Nâng Note tự ghi 'members' lên công khai được đánh dấu override.
-- Các RPC cũ giữ nguyên chữ ký và hành vi. Một transaction.

begin;

alter table invstock.lib_narratives add column if not exists schedule_cascade boolean not null default false;

-- Đổi phạm vi xuất bản của chuyên đề theo bài đọc. Nội bộ: chỉ gọi từ các RPC cascade bên dưới.
create or replace function invstock_private.lib_note_follow_narrative(
  p_note_version_id uuid, p_visibility text, p_actor uuid, p_narrative_id uuid, p_reason text)
returns jsonb language plpgsql set search_path to '' as $$
declare r invstock.lib_notes; p invstock.lib_note_publications;
begin
  if p_visibility not in ('public', 'members') then raise exception 'visibility_invalid' using errcode = 'P0001'; end if;
  select * into r from invstock.lib_notes where note_version_id = p_note_version_id for share;
  if not found then raise exception 'note_not_found' using errcode = 'P0001'; end if;
  if r.status <> 'approved' then raise exception 'note_not_approved' using errcode = 'P0001'; end if;
  select * into p from invstock.lib_note_publications where note_version_id = p_note_version_id for update;
  if not found or p.role <> 'published' then
    raise exception 'target_not_published: chuyên đề chưa xuất bản hoặc đã thu hồi' using errcode = 'P0001';
  end if;
  if p.visibility = p_visibility then
    return jsonb_build_object('status', 'unchanged', 'note_version_id', p_note_version_id, 'visibility', p.visibility);
  end if;
  -- Thu hẹp chuyên đề: không để bài đọc công khai nào khác (đang xuất bản) rộng hơn chuyên đề.
  if p_visibility = 'members' and exists (select 1 from invstock.lib_narratives x
       where x.target_type = 'note_version' and x.target_id = p_note_version_id and x.status = 'published'
         and x.visibility = 'public' and x.narrative_id <> p_narrative_id) then
    raise exception 'other_public_narrative: còn bài đọc công khai khác gắn với chuyên đề này' using errcode = 'P0001';
  end if;
  update invstock.lib_note_publications set visibility = p_visibility, updated_at = now() where note_version_id = p_note_version_id;
  insert into invstock.lib_sync_events (record_id, sha256, event_type, actor, details)
  values (r.base_record_id, r.sha256, 'note_published', p_actor, jsonb_build_object(
    'kind', 'note_visibility_follow_narrative', 'note_version_id', r.note_version_id, 'narrative_id', p_narrative_id,
    'from', p.visibility, 'visibility', p_visibility,
    'override', (p_visibility = 'public' and r.requested_visibility <> 'public'),
    'requested_visibility', r.requested_visibility, 'reason', btrim(coalesce(p_reason, ''))));
  return jsonb_build_object('status', 'changed', 'note_version_id', p_note_version_id, 'from', p.visibility, 'visibility', p_visibility);
end $$;
revoke all on function invstock_private.lib_note_follow_narrative(uuid, text, uuid, uuid, text) from public, anon, authenticated;

-- Xuất bản bài đọc và đưa chuyên đề đích về cùng phạm vi (một transaction).
-- Nâng phạm vi: đổi chuyên đề trước rồi xuất bản. Thu hẹp: xuất bản trước (bản cũ chuyển "đã thay") rồi thu hẹp chuyên đề.
create or replace function invstock.lib_narrative_publish_cascade(
  p_narrative_id uuid, p_expected_sha256 text, p_approval_text text, p_actor uuid,
  p_checklist jsonb, p_review_note text, p_consistency jsonb)
returns jsonb language plpgsql set search_path to '' as $$
declare n invstock.lib_narratives; res jsonb; nres jsonb; why text;
begin
  select * into n from invstock.lib_narratives where narrative_id = p_narrative_id for update;
  if not found then raise exception 'narrative_not_found' using errcode = 'P0002'; end if;
  if n.target_type <> 'note_version' then raise exception 'cascade_note_only' using errcode = 'P0001'; end if;
  if n.status <> 'draft' then raise exception 'narrative_not_draft: %', n.status using errcode = 'P0001'; end if;
  if n.body_sha256 <> p_expected_sha256 then raise exception 'narrative_hash_mismatch' using errcode = 'P0001'; end if;
  why := format('Theo bài đọc %s v%s (%s) xuất bản', n.ticker, n.version, case when n.visibility = 'public' then 'Công khai' else 'Chỉ thành viên' end);
  if n.visibility = 'public' then
    nres := invstock_private.lib_note_follow_narrative(n.target_id, 'public', p_actor, n.narrative_id, why);
    res := invstock.lib_narrative_publish(p_narrative_id, p_expected_sha256, p_approval_text, p_actor, p_checklist, p_review_note, p_consistency);
  else
    res := invstock.lib_narrative_publish(p_narrative_id, p_expected_sha256, p_approval_text, p_actor, p_checklist, p_review_note, p_consistency);
    nres := invstock_private.lib_note_follow_narrative(n.target_id, 'members', p_actor, n.narrative_id, why);
  end if;
  update invstock.lib_narratives set schedule_cascade = false where narrative_id = p_narrative_id;
  return res || jsonb_build_object('note', nres);
end $$;
revoke all on function invstock.lib_narrative_publish_cascade(uuid, text, text, uuid, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function invstock.lib_narrative_publish_cascade(uuid, text, text, uuid, jsonb, text, jsonb) to service_role;

-- Đổi phạm vi bài đang xuất bản và chuyên đề đích cùng lúc (lý do bắt buộc, ghi nhật ký cả hai).
create or replace function invstock.lib_narrative_set_visibility_cascade(
  p_narrative_id uuid, p_expected_sha256 text, p_visibility text, p_actor uuid, p_reason text)
returns jsonb language plpgsql set search_path to '' as $$
declare n invstock.lib_narratives; res jsonb; nres jsonb;
begin
  if p_visibility not in ('public', 'members') then raise exception 'visibility_invalid' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  select * into n from invstock.lib_narratives where narrative_id = p_narrative_id for update;
  if not found then raise exception 'narrative_not_found' using errcode = 'P0002'; end if;
  if n.target_type <> 'note_version' then raise exception 'cascade_note_only' using errcode = 'P0001'; end if;
  if n.status <> 'published' then raise exception 'narrative_not_published: %', n.status using errcode = 'P0001'; end if;
  if p_visibility = 'public' then
    nres := invstock_private.lib_note_follow_narrative(n.target_id, 'public', p_actor, n.narrative_id, p_reason);
    res := invstock.lib_narrative_set_visibility(p_narrative_id, p_expected_sha256, 'public', p_actor, p_reason);
  else
    res := invstock.lib_narrative_set_visibility(p_narrative_id, p_expected_sha256, 'members', p_actor, p_reason);
    nres := invstock_private.lib_note_follow_narrative(n.target_id, 'members', p_actor, n.narrative_id, p_reason);
  end if;
  return res || jsonb_build_object('note', nres);
end $$;
revoke all on function invstock.lib_narrative_set_visibility_cascade(uuid, text, text, uuid, text) from public, anon, authenticated;
grant execute on function invstock.lib_narrative_set_visibility_cascade(uuid, text, text, uuid, text) to service_role;

-- Như bản 04, thêm: bài hẹn giờ có schedule_cascade (đích là chuyên đề) thì không chặn vì phạm vi, mà xuất bản bằng bản cascade.
create or replace function invstock.lib_narratives_publish_due()
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  n invstock.lib_narratives;
  tvis text;
  done integer := 0;
begin
  for n in select * from invstock.lib_narratives
            where scheduled_at is not null and scheduled_at <= now() and status = 'draft'
            order by scheduled_at for update skip locked loop
    begin
      if encode(sha256(convert_to(n.body_md, 'UTF8')), 'hex') <> n.body_sha256 then
        raise exception 'Mã băm nội dung không khớp bản đã duyệt' using errcode = 'P0001';
      end if;
      if n.target_type = 'record' then
        select p.visibility into tvis from invstock.lib_record_publications p
         where p.record_id = n.target_id and p.role in ('current', 'historical');
      else
        select p.visibility into tvis from invstock.lib_note_publications p
         where p.note_version_id = n.target_id and p.role = 'published';
      end if;
      if tvis is null then
        raise exception 'Đích (snapshot/chuyên đề) không còn xuất bản' using errcode = 'P0001';
      end if;
      if n.schedule_cascade and n.target_type = 'note_version' then
        perform invstock.lib_narrative_publish_cascade(n.narrative_id, n.body_sha256, n.schedule_approval_text, n.scheduled_by,
          n.schedule_checklist, n.schedule_review_note, null);
      else
        if n.visibility = 'public' and tvis <> 'public' then
          raise exception 'Đích đang chỉ dành cho thành viên nên bài đọc không thể công khai' using errcode = 'P0001';
        end if;
        perform invstock.lib_narrative_publish(n.narrative_id, n.body_sha256, n.schedule_approval_text, n.scheduled_by,
          n.schedule_checklist, n.schedule_review_note, null);
      end if;
      done := done + 1;
    exception when others then
      update invstock.lib_narratives
         set scheduled_at = null, schedule_cascade = false, schedule_error = left(sqlerrm, 500), schedule_failed_at = now()
       where narrative_id = n.narrative_id and status = 'draft';
    end;
  end loop;
  return done;
end $$;

revoke all on function invstock.lib_narratives_publish_due() from public, anon, authenticated;
grant execute on function invstock.lib_narratives_publish_due() to service_role;

commit;

-- Kiểm tra sau khi chạy (chỉ đọc):
-- select proname from pg_proc where proname in ('lib_narrative_publish_cascade','lib_narrative_set_visibility_cascade','lib_note_follow_narrative'); -- 3 dòng
-- select invstock.lib_narratives_publish_due();   -- 0 khi chưa có bài tới giờ
