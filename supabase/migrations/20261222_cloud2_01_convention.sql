-- Quy ước Cloud 2 bản 1 (22/12/2026): tách chiều ra khỏi 00_DATA_INTERFACE và nhật ký chuyển file.
-- Chỉ thêm: không sửa dòng dữ liệu nào đang có.
set search_path = invstock, public, extensions;

-- 1) Hộp thư đi: thêm hai thư mục đích. reports = 04_SYNC_REPORTS (báo cáo thử, đối chiếu), feedback = 03_ADMIN_FEEDBACK (phản hồi, câu hỏi, yêu cầu sửa).
--    'interface' chỉ còn dùng cho manifest phát hành của bản xuất Metric Registry (METRIC_REGISTRY_*).
alter table lib_registry_outbox drop constraint if exists lib_registry_outbox_folder_check;
alter table lib_registry_outbox add constraint lib_registry_outbox_folder_check
  check (folder in ('interface', 'receipts', 'reports', 'feedback'));

-- 2) Kế hoạch và nhật ký chuyển file trên Cloud 2. Bộ quét định kỳ không đọc bảng này; chỉ action "moves" của lib-intel-drive.
create table if not exists lib_cloud2_moves (
  move_id     bigserial primary key,
  batch       text not null,
  grp         text not null,
  seq         integer not null,
  file_id     text not null,
  file_name   text not null,
  from_folder text not null check (from_folder in ('00_DATA_INTERFACE')),
  to_folder   text not null check (to_folder in ('00_DATA_INTERFACE/_DA_NHAN', '03_ADMIN_FEEDBACK', '04_SYNC_REPORTS')),
  reason      text not null,
  status      text not null default 'planned' check (status in ('planned', 'moved', 'reverted', 'error')),
  from_folder_id text,
  to_folder_id   text,
  verified_parents text[],
  error       text,
  moved_at    timestamptz,
  created_at  timestamptz not null default now(),
  unique (batch, file_id)
);
alter table lib_cloud2_moves enable row level security;
revoke all on lib_cloud2_moves from public, anon, authenticated;
grant select, insert, update on lib_cloud2_moves to service_role;
grant usage, select on sequence lib_cloud2_moves_move_id_seq to service_role;

-- 3) Gọi hai action bảo trì của lib-intel-drive bằng khóa lịch sẵn có: inventory (chỉ đọc) và moves (chuyển một nhóm đã lên kế hoạch).
create or replace function invstock.run_cloud2_action(p_action text, p_batch text default null, p_grp text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare k text; rid bigint;
begin
  if p_action not in ('inventory', 'moves') then raise exception 'cloud2: unknown_action'; end if;
  if p_action = 'moves' and (p_batch is null or p_grp is null) then raise exception 'cloud2: batch_and_group_required'; end if;
  select decrypted_secret into k from vault.decrypted_secrets where name = 'intel_scan_cron_key';
  select net.http_post(
    url := 'https://uupmlkgnyowlertktsbw.supabase.co/functions/v1/lib-intel-drive',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', k),
    body := jsonb_build_object('action', p_action, 'batch', p_batch, 'group', p_grp),
    timeout_milliseconds := 120000) into rid;
  return rid;
end $$;
revoke all on function invstock.run_cloud2_action(text, text, text) from public, anon, authenticated;
