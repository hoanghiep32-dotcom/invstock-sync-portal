-- InvStock · Narrative First · 06 (2026-12-07) — Bài đọc công khai được, dữ liệu và bằng chứng của chuyên đề chỉ thành viên.
-- Trước đây: bài đọc không được rộng hơn đích. Bài đọc Công khai thì chuyên đề (Note) phải Công khai, và bản 05
-- còn tự nâng chuyên đề lên Công khai theo bài đọc.
-- Bây giờ, với bài đọc gắn vào CHUYÊN ĐỀ: phạm vi bài đọc độc lập với phạm vi chuyên đề. Chỉ cần chuyên đề đang xuất bản
-- (chưa thu hồi). Người đọc công khai thấy bài đọc và thông tin chung của chuyên đề (tiêu đề, chủ đề, ngày), còn
-- payload Note (bằng chứng, nguồn, rủi ro, khoảng trống) chỉ trả cho người được xem phạm vi của chuyên đề.
-- Bài đọc gắn vào SNAPSHOT (record) giữ nguyên quy tắc cũ: không rộng hơn snapshot.
-- Các RPC "cascade" của bản 05 giữ chữ ký nhưng không còn đổi phạm vi chuyên đề (để giao diện cũ không vô tình công khai Note).
-- Không đổi bảng, bytes, SHA-256, payload, Contract hay validator. Một transaction.

begin;

-- Đổi phạm vi bài đang xuất bản. Đích là chuyên đề: chỉ cần chuyên đề đang xuất bản.
create or replace function invstock.lib_narrative_set_visibility(
  p_narrative_id uuid, p_expected_sha256 text, p_visibility text, p_actor uuid, p_reason text)
returns jsonb language plpgsql set search_path to '' as $$
declare n invstock.lib_narratives; ok boolean;
begin
  if p_visibility not in ('public', 'members') then raise exception 'visibility_invalid' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if p_actor is null then raise exception 'actor_required' using errcode = 'P0001'; end if;
  select * into n from invstock.lib_narratives where narrative_id = p_narrative_id for update;
  if not found then raise exception 'narrative_not_found' using errcode = 'P0002'; end if;
  if n.body_sha256 <> p_expected_sha256 then raise exception 'narrative_hash_mismatch' using errcode = 'P0001'; end if;
  if n.status <> 'published' then raise exception 'narrative_not_published: %', n.status using errcode = 'P0001'; end if;
  if n.visibility = p_visibility then return jsonb_build_object('status', 'unchanged', 'narrative_id', n.narrative_id, 'visibility', n.visibility); end if;
  if p_visibility = 'public' then
    if n.target_type = 'record' then
      select exists (select 1 from invstock.lib_record_publications p where p.record_id = n.target_id
                     and p.role in ('current', 'historical') and p.visibility = 'public') into ok;
      if not ok then raise exception 'target_not_public: đích chưa công khai' using errcode = 'P0001'; end if;
    else
      select exists (select 1 from invstock.lib_note_publications p where p.note_version_id = n.target_id
                     and p.role = 'published') into ok;
      if not ok then raise exception 'target_not_published: chuyên đề chưa xuất bản hoặc đã thu hồi' using errcode = 'P0001'; end if;
    end if;
  end if;
  perform set_config('invstock.narrative_visibility_change', 'on', true);
  update invstock.lib_narratives set visibility = p_visibility where narrative_id = n.narrative_id;
  perform set_config('invstock.narrative_visibility_change', '', true);
  insert into invstock.lib_sync_events (record_id, sha256, event_type, actor, details)
  values (null, n.body_sha256, case when p_visibility = 'public' then 'published' else 'unpublished' end, p_actor, jsonb_build_object(
    'kind', 'narrative_visibility', 'narrative_id', n.narrative_id, 'target_type', n.target_type, 'target_id', n.target_id,
    'ticker', n.ticker, 'from', n.visibility, 'to', p_visibility, 'reason', btrim(p_reason)));
  return jsonb_build_object('status', 'changed', 'narrative_id', n.narrative_id, 'from', n.visibility, 'visibility', p_visibility);
end $$;
revoke all on function invstock.lib_narrative_set_visibility(uuid, text, text, uuid, text) from public, anon, authenticated;
grant execute on function invstock.lib_narrative_set_visibility(uuid, text, text, uuid, text) to service_role;

-- Bản 05 giữ chữ ký, nay không đổi phạm vi chuyên đề nữa.
create or replace function invstock.lib_narrative_publish_cascade(
  p_narrative_id uuid, p_expected_sha256 text, p_approval_text text, p_actor uuid,
  p_checklist jsonb, p_review_note text, p_consistency jsonb)
returns jsonb language plpgsql set search_path to '' as $$
declare res jsonb;
begin
  res := invstock.lib_narrative_publish(p_narrative_id, p_expected_sha256, p_approval_text, p_actor, p_checklist, p_review_note, p_consistency);
  update invstock.lib_narratives set schedule_cascade = false where narrative_id = p_narrative_id;
  return res || jsonb_build_object('note', jsonb_build_object('status', 'unchanged'));
end $$;
revoke all on function invstock.lib_narrative_publish_cascade(uuid, text, text, uuid, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function invstock.lib_narrative_publish_cascade(uuid, text, text, uuid, jsonb, text, jsonb) to service_role;

create or replace function invstock.lib_narrative_set_visibility_cascade(
  p_narrative_id uuid, p_expected_sha256 text, p_visibility text, p_actor uuid, p_reason text)
returns jsonb language plpgsql set search_path to '' as $$
begin
  return invstock.lib_narrative_set_visibility(p_narrative_id, p_expected_sha256, p_visibility, p_actor, p_reason)
    || jsonb_build_object('note', jsonb_build_object('status', 'unchanged'));
end $$;
revoke all on function invstock.lib_narrative_set_visibility_cascade(uuid, text, text, uuid, text) from public, anon, authenticated;
grant execute on function invstock.lib_narrative_set_visibility_cascade(uuid, text, text, uuid, text) to service_role;

-- Hẹn giờ: đích là chuyên đề thì chỉ cần chuyên đề còn xuất bản; đích là snapshot giữ kiểm tra phạm vi.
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
      if n.target_type = 'record' and n.visibility = 'public' and tvis <> 'public' then
        raise exception 'Snapshot đích đang chỉ dành cho thành viên nên bài đọc không thể công khai' using errcode = 'P0001';
      end if;
      perform invstock.lib_narrative_publish(n.narrative_id, n.body_sha256, n.schedule_approval_text, n.scheduled_by,
        n.schedule_checklist, n.schedule_review_note, null);
      update invstock.lib_narratives set schedule_cascade = false where narrative_id = n.narrative_id;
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
-- select invstock.lib_narratives_publish_due();   -- 0 khi chưa có bài tới giờ
