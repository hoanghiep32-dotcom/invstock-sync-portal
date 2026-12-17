-- InvStock Intelligence — đợt 2 (2026-12-17): danh sách thành viên, kết nối Google Drive Cloud 2, biên nhận, chính sách tự động.
-- Chỉ THÊM. Không sửa dữ liệu cũ.
--
-- 1) reader_members / reader_prefs: bảng đã thiết kế từ 20261129_reader_01_accounts.sql nhưng chưa từng chạy. Tạo nếu chưa có.
--    Thành viên được admin duyệt sẽ xem được nội dung 'members' (Note) và, khi intel_settings.audience = 'members',
--    xem Intelligence đã xuất bản (không bao giờ thấy gói sandbox hay phiên chưa xuất bản).
-- 2) intel_drive: một dòng cấu hình kết nối Drive (thư mục gốc Cloud 2, tài khoản, khóa refresh trong Supabase Vault).
--    ID thư mục do admin nhập trong trang Admin, không ghi trong repo.
-- 3) intel_receipts: biên nhận mỗi gói bộ quét đọc được (nhận / trùng / từ chối / lỗi), kèm id file biên nhận ghi lại lên Drive.
-- 4) intel_apply_policy / intel_publish_due: chính sách tự động. MANUAL_PILOT không làm gì. AUTO_PHASE_1: P2/P3 tự xuất bản.
--    AUTO_PHASE_2: tất cả; P0 chờ p0_hold_minutes. Phiên sandbox, FAILED, chưa xếp ưu tiên, hoặc khi bật dừng khẩn: không tự xuất bản.
-- 5) Lịch: bộ quét Drive mỗi 10 phút (khóa ngẫu nhiên trong Vault, chỉ lưu băm), xuất bản P0 tới hạn mỗi 5 phút.

begin;

create table if not exists invstock.reader_members (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  is_active   boolean not null default true,
  approved_at timestamptz not null default now(),
  approved_by uuid references auth.users(id) on delete set null,
  note        text check (note is null or length(note) <= 200),
  updated_at  timestamptz not null default now()
);
alter table invstock.reader_members enable row level security;
create table if not exists invstock.reader_prefs (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  saved_filters jsonb not null default '[]'::jsonb check (jsonb_typeof(saved_filters) = 'array' and pg_column_size(saved_filters) <= 16000),
  updated_at    timestamptz not null default now()
);
alter table invstock.reader_prefs enable row level security;
revoke all on invstock.reader_members, invstock.reader_prefs from public, anon, authenticated;
grant select, insert, update, delete on invstock.reader_members, invstock.reader_prefs to service_role;

alter table invstock.intel_runs add column if not exists auto_published boolean not null default false;

create table if not exists invstock.intel_drive (
  id                 smallint primary key default 1 check (id = 1),
  root_folder_id     text check (root_folder_id is null or root_folder_id ~ '^[A-Za-z0-9_-]{10,100}$'),
  account_email      text,
  token_secret_id    uuid,                 -- vault.secrets.id của refresh token
  connected_at       timestamptz,
  oauth_state        text,
  oauth_state_at     timestamptz,
  oauth_return       text,
  last_scan_at       timestamptz,
  last_scan_status   text,
  last_scan_detail   jsonb,
  updated_at         timestamptz not null default now()
);
insert into invstock.intel_drive(id) values (1) on conflict do nothing;

create table if not exists invstock.intel_receipts (
  receipt_id       uuid primary key default gen_random_uuid(),
  ready_file_id    text not null,
  ready_md5        text not null default '',   -- md5 Drive của READY.json; đổi nội dung = gói mới
  folder_id        text,
  folder_path      text,
  ticker           text,
  run_key          text,
  status           text not null check (status in ('accepted','duplicate','rejected','error')),
  errors           jsonb not null default '[]',
  warnings         jsonb not null default '[]',
  package_sha256   text,
  run_id           uuid references invstock.intel_runs(run_id) on delete set null,
  policy_result    text,
  receipt_file_id  text,
  created_at       timestamptz not null default now()
);
create unique index if not exists intel_receipts_ready_key on invstock.intel_receipts (ready_file_id, ready_md5);
create index if not exists intel_receipts_at on invstock.intel_receipts (created_at desc);

alter table invstock.intel_drive enable row level security;
alter table invstock.intel_receipts enable row level security;
revoke all on invstock.intel_drive, invstock.intel_receipts from public, anon, authenticated;
grant select, insert, update, delete on invstock.intel_drive, invstock.intel_receipts to service_role;

-- Refresh token Google chỉ nằm trong Vault. Hai hàm dưới chỉ service_role gọi được.
create or replace function invstock.intel_drive_store_token(p_token text, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select token_secret_id into v_id from invstock.intel_drive where id = 1;
  if v_id is not null and exists (select 1 from vault.secrets where id = v_id) then
    perform vault.update_secret(v_id, p_token);
  else
    v_id := vault.create_secret(p_token, 'intel_drive_refresh_' || to_char(now(), 'YYYYMMDDHH24MISS'), 'Google Drive refresh token cho bộ quét Intelligence (Cloud 2).');
  end if;
  update invstock.intel_drive set token_secret_id = v_id, account_email = p_email, connected_at = now(),
    oauth_state = null, oauth_state_at = null, updated_at = now() where id = 1;
end $$;

create or replace function invstock.intel_drive_token() returns text
language sql security definer set search_path = '' as $$
  select s.decrypted_secret from vault.decrypted_secrets s join invstock.intel_drive d on d.token_secret_id = s.id where d.id = 1
$$;

create or replace function invstock.intel_drive_disconnect() returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select token_secret_id into v_id from invstock.intel_drive where id = 1;
  if v_id is not null then delete from vault.secrets where id = v_id; end if;
  update invstock.intel_drive set token_secret_id = null, account_email = null, connected_at = null, updated_at = now() where id = 1;
end $$;

revoke all on function invstock.intel_drive_store_token(text, text), invstock.intel_drive_token(), invstock.intel_drive_disconnect() from public, anon, authenticated;
grant execute on function invstock.intel_drive_store_token(text, text), invstock.intel_drive_token(), invstock.intel_drive_disconnect() to service_role;

-- Xuất bản một phiên đã duyệt: phiên đang xuất bản cũ của mã chuyển sang superseded.
create or replace function invstock.intel_publish_run(p_run uuid, p_actor uuid) returns void
language plpgsql security definer set search_path = invstock, public as $$
declare r record;
begin
  select * into r from intel_runs where run_id = p_run for update;
  if not found or r.state <> 'approved' or r.sandbox then return; end if;
  update intel_runs set state = 'superseded', closed_at = now(), closed_by = p_actor where ticker = r.ticker and state = 'published';
  update intel_runs set state = 'published', published_at = now(), published_by = p_actor, hold_until = null where run_id = p_run;
  insert into intel_audit(run_id, ticker, action, actor, detail) values (p_run, r.ticker, 'publish', p_actor, jsonb_build_object('auto', p_actor is null));
end $$;

-- Áp chính sách cho một phiên vừa nhận. Trả: manual | published | held | blocked_<lý do>.
create or replace function invstock.intel_apply_policy(p_run uuid) returns text
language plpgsql security definer set search_path = invstock, public as $$
declare r record; s record; v_hold int;
begin
  select * into s from intel_settings where id = 1;
  select * into r from intel_runs where run_id = p_run;
  if not found then return 'missing'; end if;
  if s.publish_policy = 'MANUAL_PILOT' then return 'manual'; end if;
  if r.state <> 'received' then return 'blocked_state'; end if;
  if r.sandbox then return 'blocked_sandbox'; end if;
  if s.kill_switch then return 'blocked_kill_switch'; end if;
  if r.priority is null or r.check_status is null then return 'blocked_unclassified'; end if;
  if r.check_status = 'FAILED' then return 'blocked_failed'; end if;
  if s.publish_policy = 'AUTO_PHASE_1' and r.priority not in ('P2','P3') then return 'manual'; end if;
  v_hold := case when r.priority = 'P0' then s.p0_hold_minutes else 0 end;
  update intel_runs set state = 'approved', approved_sha256 = package_sha256, approved_at = now(), approved_by = null,
    auto_published = true, hold_until = case when v_hold > 0 then now() + make_interval(mins => v_hold) end
  where run_id = p_run;
  insert into intel_audit(run_id, ticker, action, actor, detail)
    values (p_run, r.ticker, 'auto_approve', null, jsonb_build_object('policy', s.publish_policy, 'priority', r.priority, 'hold_minutes', v_hold));
  if v_hold > 0 then return 'held'; end if;
  perform intel_publish_run(p_run, null);
  return 'published';
end $$;

-- P0 hết thời gian giữ thì xuất bản (trừ khi dừng khẩn hoặc admin đã loại/thu hồi trong lúc chờ).
create or replace function invstock.intel_publish_due() returns int
language plpgsql security definer set search_path = invstock, public as $$
declare r record; n int := 0;
begin
  if (select kill_switch from intel_settings where id = 1) then return 0; end if;
  for r in select run_id from intel_runs where state = 'approved' and auto_published and hold_until is not null and hold_until <= now() and not sandbox order by hold_until loop
    perform intel_publish_run(r.run_id, null); n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function invstock.intel_publish_run(uuid, uuid), invstock.intel_apply_policy(uuid), invstock.intel_publish_due() from public, anon, authenticated;
grant execute on function invstock.intel_publish_run(uuid, uuid), invstock.intel_apply_policy(uuid), invstock.intel_publish_due() to service_role;

-- Khóa lịch cho bộ quét: tạo ngẫu nhiên, cất trong Vault, chỉ lưu băm.
do $$
declare k text;
begin
  if not exists (select 1 from vault.secrets where name = 'intel_scan_cron_key') then
    k := encode(extensions.gen_random_bytes(32), 'hex');
    perform vault.create_secret(k, 'intel_scan_cron_key', 'Khóa lịch bộ quét Intelligence (lib-intel-drive). Tạo tự động.');
  end if;
  select decrypted_secret into k from vault.decrypted_secrets where name = 'intel_scan_cron_key';
  insert into invstock.service_key_hashes (name, sha256) values ('intel_scan_cron', encode(extensions.digest(k, 'sha256'), 'hex'))
  on conflict (name) do update set sha256 = excluded.sha256, updated_at = now();
end $$;

create or replace function invstock.run_intel_scan() returns bigint
language plpgsql security definer set search_path = '' as $$
declare k text; rid bigint;
begin
  -- Chưa kết nối Drive thì không gọi.
  if not exists (select 1 from invstock.intel_drive where id = 1 and token_secret_id is not null and root_folder_id is not null) then return null; end if;
  select decrypted_secret into k from vault.decrypted_secrets where name = 'intel_scan_cron_key';
  select net.http_post(
    url := 'https://uupmlkgnyowlertktsbw.supabase.co/functions/v1/lib-intel-drive',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', k),
    body := jsonb_build_object('action', 'scan'),
    timeout_milliseconds := 120000) into rid;
  return rid;
end $$;
revoke all on function invstock.run_intel_scan() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname in ('invstock-intel-scan', 'invstock-intel-publish-due');
select cron.schedule('invstock-intel-scan', '*/10 * * * *', 'select invstock.run_intel_scan()');
select cron.schedule('invstock-intel-publish-due', '*/5 * * * *', 'select invstock.intel_publish_due()');

-- 6) Lịch chạy thật từ Research: INTELLIGENCE_SCHEDULE_REGISTRY_v###.json trong Cloud 2/00_DATA_INTERFACE
--    (đặc tả INTELLIGENCE_SCHEDULE_SYNC_SPEC_v001). Mỗi revision lưu nguyên bản, không ghi đè; revision cũ bị chặn,
--    cùng revision khác hash là xung đột. Lịch có hiệu lực từ/đến; trạng thái mã ACTIVE / NO_SCHEDULE / PAUSED / EXPIRED.
alter table invstock.intel_schedules add column if not exists effective_from timestamptz;
alter table invstock.intel_schedules add column if not exists effective_until timestamptz;   -- tính cả mốc này
alter table invstock.intel_schedules add column if not exists registry_revision integer;
alter table invstock.intel_schedules add column if not exists scope text;
alter table invstock.intel_profiles add column if not exists schedule_status text
  check (schedule_status is null or schedule_status in ('ACTIVE','NO_SCHEDULE','PAUSED','EXPIRED'));
alter table invstock.intel_profiles add column if not exists schedule_revision integer;

create table if not exists invstock.intel_schedule_versions (
  revision     integer primary key check (revision > 0),
  sha256       text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  verified_on  date,
  file_id      text,
  grace_minutes integer,
  payload      jsonb not null,
  imported_at  timestamptz not null default now(),
  imported_by  text not null
);
alter table invstock.intel_schedule_versions enable row level security;
revoke all on invstock.intel_schedule_versions from public, anon, authenticated;
grant select, insert, update, delete on invstock.intel_schedule_versions to service_role;

-- Trả: imported | duplicate | stale_revision | conflict | invalid:<lý do>
create or replace function invstock.intel_apply_schedule_registry(p_payload jsonb, p_sha text, p_file text, p_actor text) returns text
language plpgsql security definer set search_path = invstock, public as $$
declare v_rev int; v_cur record; v_max int; e jsonb; sl jsonb; v_grace int; v_t text; v_status text; v_days smallint[];
begin
  if p_payload->>'kind' is distinct from 'INTELLIGENCE_SCHEDULE_REGISTRY' then return 'invalid:kind'; end if;
  if coalesce(p_payload->>'full_snapshot','') <> 'true' then return 'invalid:not_full_snapshot'; end if;
  if jsonb_typeof(p_payload->'schedules') <> 'array' then return 'invalid:schedules'; end if;
  if coalesce(p_payload->>'timezone','Asia/Ho_Chi_Minh') <> 'Asia/Ho_Chi_Minh' then return 'invalid:timezone'; end if;
  v_rev := (p_payload->>'registry_revision')::int;
  if v_rev is null or v_rev < 1 then return 'invalid:revision'; end if;
  select * into v_cur from intel_schedule_versions where revision = v_rev;
  if found then
    if v_cur.sha256 is null and p_sha is not null then
      update intel_schedule_versions set sha256 = p_sha, file_id = coalesce(file_id, p_file) where revision = v_rev;
      return 'duplicate';
    end if;
    if v_cur.sha256 is distinct from p_sha and p_sha is not null then return 'conflict'; end if;
    return 'duplicate';
  end if;
  select max(revision) into v_max from intel_schedule_versions;
  if v_max is not null and v_rev < v_max then return 'stale_revision'; end if;
  -- Kiểm tra trước khi ghi.
  for e in select * from jsonb_array_elements(p_payload->'schedules') loop
    v_t := upper(coalesce(e->>'ticker',''));
    if v_t !~ '^[A-Z0-9]{2,10}$' then return 'invalid:ticker'; end if;
    if coalesce(e->>'schedule_status','') not in ('ACTIVE','NO_SCHEDULE','PAUSED','EXPIRED') then return 'invalid:status_' || v_t; end if;
    if coalesce(e->>'timezone','Asia/Ho_Chi_Minh') <> 'Asia/Ho_Chi_Minh' then return 'invalid:timezone_' || v_t; end if;
    if e->>'schedule_status' = 'ACTIVE' and jsonb_array_length(coalesce(e->'slots','[]')) = 0 then return 'invalid:no_slots_' || v_t; end if;
    for sl in select * from jsonb_array_elements(coalesce(e->'slots','[]')) loop
      if coalesce(sl->>'edition','') not in ('AM','PM','DAILY','WEEKLY') or coalesce(sl->>'time','') !~ '^\d{1,2}:\d{2}$' then return 'invalid:slot_' || v_t; end if;
    end loop;
    if (select count(*) from jsonb_array_elements(coalesce(e->'slots','[]')) x) <> (select count(distinct x->>'edition') from jsonb_array_elements(coalesce(e->'slots','[]')) x) then return 'invalid:duplicate_slot_' || v_t; end if;
  end loop;
  -- Grace: Research để null chờ Core chốt; pilot dùng mức đề xuất (120 phút), admin sửa được từng lịch.
  v_grace := coalesce((p_payload#>>'{stale_policy,grace_minutes}')::int, (p_payload#>>'{stale_policy,proposed_grace_minutes}')::int, 120);
  insert into intel_schedule_versions(revision, sha256, verified_on, file_id, grace_minutes, payload, imported_by)
    values (v_rev, p_sha, (p_payload->>'verified_on')::date, p_file, v_grace, p_payload, coalesce(p_actor, 'scanner'));
  for e in select * from jsonb_array_elements(p_payload->'schedules') loop
    v_t := upper(e->>'ticker'); v_status := e->>'schedule_status';
    insert into intel_profiles(ticker, template, sort, active) values (v_t, 'general', 900, false) on conflict (ticker) do nothing;
    update intel_profiles set schedule_status = v_status, schedule_revision = v_rev where ticker = v_t;
    delete from intel_schedules where ticker = v_t;
    select coalesce(array_agg(x::smallint), '{}') into v_days from jsonb_array_elements_text(coalesce(e->'days_iso','[]')) x;
    for sl in select * from jsonb_array_elements(coalesce(e->'slots','[]')) loop
      insert into intel_schedules(ticker, slot, local_time, weekdays, grace_minutes, active, note, effective_from, effective_until, registry_revision, scope)
      values (v_t, sl->>'edition', (sl->>'time')::time, v_days, v_grace, v_status = 'ACTIVE',
        'Từ registry lịch revision ' || v_rev,
        -- Không tính quá hạn hồi tố trước lúc website kích hoạt revision này (đặc tả mục 2). Bản gốc giữ trong intel_schedule_versions.
        greatest((e->>'effective_from')::timestamptz, now()), (e->>'effective_until_inclusive')::timestamptz, v_rev, e->>'scope');
    end loop;
  end loop;
  insert into intel_audit(action, actor, detail) values ('schedule_registry', null, jsonb_build_object('revision', v_rev, 'sha256', p_sha, 'by', p_actor));
  return 'imported';
end $$;
revoke all on function invstock.intel_apply_schedule_registry(jsonb, text, text, text) from public, anon, authenticated;
grant execute on function invstock.intel_apply_schedule_registry(jsonb, text, text, text) to service_role;

commit;
