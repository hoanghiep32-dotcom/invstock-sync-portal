-- InvStock · Narrative First · 04 (2026-12-05) — Hẹn giờ xuất bản bài đọc.
-- Giống bài viết (20261202_art_03_schedule_seo.sql): pg_cron kiểm tra mỗi 5 phút, tới giờ thì xuất bản.
-- Khác bài viết: bài đọc bất biến sau khi tải lên, nên việc DUYỆT (rà soát, gõ 8 ký tự cuối mã băm, chọn phạm vi)
-- làm ngay lúc hẹn giờ và được lưu lại; tới giờ hàm chỉ kiểm tra lại rồi gọi đúng RPC xuất bản cũ.
--
-- Tới giờ, hàm kiểm tra lại (không đạt thì KHÔNG xuất bản, bỏ hẹn và ghi lý do vào schedule_error):
--   * bài vẫn là nháp;
--   * mã băm tính lại từ body_md đúng bằng body_sha256 và khớp 8 ký tự cuối trong lời duyệt (RPC kiểm tra lần nữa);
--   * đích (snapshot / chuyên đề) vẫn đúng mã băm và còn đang xuất bản;
--   * phạm vi bài đọc không rộng hơn phạm vi hiện tại của đích.
-- Chỉ THÊM cột + hàm + 1 lịch chạy; RPC lib_narrative_publish chỉ thêm việc xóa thông tin hẹn giờ khi xuất bản.

begin;

alter table invstock.lib_narratives
  add column if not exists scheduled_at           timestamptz,
  add column if not exists scheduled_by           uuid,
  add column if not exists schedule_approval_text text,
  add column if not exists schedule_checklist     jsonb,
  add column if not exists schedule_review_note   text,
  add column if not exists schedule_error         text,
  add column if not exists schedule_failed_at     timestamptz;

alter table invstock.lib_narratives drop constraint if exists lib_narratives_schedule_draft;
alter table invstock.lib_narratives add constraint lib_narratives_schedule_draft check (
  scheduled_at is null or (status = 'draft' and schedule_approval_text is not null and scheduled_by is not null));

create index if not exists lib_narratives_scheduled on invstock.lib_narratives (scheduled_at) where scheduled_at is not null;

-- Như bản 01, thêm: xuất bản (tay hay theo giờ hẹn) thì xóa thông tin hẹn giờ.
create or replace function invstock.lib_narrative_publish(
  p_narrative_id uuid, p_expected_sha256 text, p_approval_text text, p_actor uuid,
  p_checklist jsonb, p_review_note text, p_consistency jsonb)
returns jsonb language plpgsql set search_path to '' as $$
declare
  n invstock.lib_narratives;
  prev uuid;
begin
  select * into n from invstock.lib_narratives where narrative_id = p_narrative_id for update;
  if not found then raise exception 'narrative_not_found' using errcode = 'P0002'; end if;
  if n.status <> 'draft' then raise exception 'narrative_not_draft: %', n.status using errcode = 'P0001'; end if;
  if n.body_sha256 <> p_expected_sha256 then raise exception 'narrative_hash_mismatch' using errcode = 'P0001'; end if;
  if right(n.body_sha256, 8) <> right(coalesce(p_approval_text, ''), 8) then
    raise exception 'approval_must_end_with_hash8' using errcode = 'P0001';
  end if;
  if n.target_type = 'record' and not exists (select 1 from invstock.lib_records r where r.record_id = n.target_id and r.sha256 = n.target_sha256) then
    raise exception 'target_hash_mismatch' using errcode = 'P0001';
  end if;
  if n.target_type = 'note_version' and not exists (select 1 from invstock.lib_notes x where x.note_version_id = n.target_id and x.sha256 = n.target_sha256) then
    raise exception 'target_hash_mismatch' using errcode = 'P0001';
  end if;
  update invstock.lib_narratives set status = 'superseded'
    where target_type = n.target_type and target_id = n.target_id and status = 'published'
    returning narrative_id into prev;
  update invstock.lib_narratives set status = 'published', published_by = p_actor, published_at = now(),
    approval_text = p_approval_text, review_checklist = coalesce(p_checklist, '{}'::jsonb), review_note = p_review_note,
    consistency = coalesce(p_consistency, consistency),
    scheduled_at = null, scheduled_by = null, schedule_approval_text = null, schedule_checklist = null,
    schedule_review_note = null, schedule_error = null, schedule_failed_at = null
    where narrative_id = n.narrative_id;
  return jsonb_build_object('narrative_id', n.narrative_id, 'superseded', prev, 'body_sha256', n.body_sha256);
end $$;
revoke all on function invstock.lib_narrative_publish(uuid, text, text, uuid, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function invstock.lib_narrative_publish(uuid, text, text, uuid, jsonb, text, jsonb) to service_role;

-- Xuất bản các bài đọc đã tới giờ hẹn. Trả số bài vừa xuất bản.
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
      if n.visibility = 'public' and tvis <> 'public' then
        raise exception 'Đích đang chỉ dành cho thành viên nên bài đọc không thể công khai' using errcode = 'P0001';
      end if;
      perform invstock.lib_narrative_publish(n.narrative_id, n.body_sha256, n.schedule_approval_text, n.scheduled_by,
        n.schedule_checklist, n.schedule_review_note, null);
      done := done + 1;
    exception when others then
      update invstock.lib_narratives
         set scheduled_at = null, schedule_error = left(sqlerrm, 500), schedule_failed_at = now()
       where narrative_id = n.narrative_id and status = 'draft';
    end;
  end loop;
  return done;
end $$;

revoke all on function invstock.lib_narratives_publish_due() from public, anon, authenticated;
grant execute on function invstock.lib_narratives_publish_due() to service_role;

commit;

select cron.schedule('invstock-lib-narratives-publish-due', '*/5 * * * *', 'select invstock.lib_narratives_publish_due()');

-- Kiểm tra sau khi chạy:
-- select jobname, schedule, active from cron.job where jobname = 'invstock-lib-narratives-publish-due';
-- select invstock.lib_narratives_publish_due();   -- 0 khi chưa có bài hẹn giờ
