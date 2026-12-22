-- intel_02 (22/12/2026, lệnh Founder mục B6 + A2): lịch Intelligence giữ ở Supabase, chỉ Founder sửa.
-- 1) Bảng lib_founders: tài khoản Founder. RLS bật, không policy (chỉ service role đọc). Dòng Founder được thêm ngoài repo.
-- 2) Bảng lịch Research trên Cloud 2 không còn được áp dụng: hàm cũ đổi tên thành intel_apply_schedule_registry_v1_off
--    (giữ nguyên định nghĩa để hoàn tác), hàm cùng tên mới chỉ trả 'not_applied:schedules_in_supabase'.
-- 3) Tạm dừng 5 lịch revision 1 đang bật, ghi intel_audit với lý do theo quyết định Founder. Không xóa dòng nào.
create table if not exists invstock.lib_founders (
  user_id uuid primary key,
  active boolean not null default true,
  note text,
  added_at timestamptz not null default now()
);
alter table invstock.lib_founders enable row level security;
revoke all on invstock.lib_founders from anon, authenticated;

alter function invstock.intel_apply_schedule_registry(jsonb, text, text, text) rename to intel_apply_schedule_registry_v1_off;
revoke all on function invstock.intel_apply_schedule_registry_v1_off(jsonb, text, text, text) from public, anon, authenticated, service_role;

create function invstock.intel_apply_schedule_registry(p_payload jsonb, p_sha text, p_file text, p_actor text)
returns text language sql stable set search_path = '' as $$ select 'not_applied:schedules_in_supabase'::text $$;
revoke all on function invstock.intel_apply_schedule_registry(jsonb, text, text, text) from public, anon, authenticated;
grant execute on function invstock.intel_apply_schedule_registry(jsonb, text, text, text) to service_role;

with paused as (
  update invstock.intel_schedules s set active = false, updated_at = now(),
         note = coalesce(s.note, '') || ' · Tạm dừng 22/12/2026 theo quyết định Founder'
   where s.registry_revision = 1 and s.active
  returning s.*
)
insert into invstock.intel_audit (ticker, action, actor, detail)
select p.ticker, 'schedule_pause', null,
       jsonb_build_object('reason', 'theo quyết định Founder 22/12, lịch giữ ở Supabase', 'schedule_id', p.schedule_id,
                          'slot', p.slot, 'local_time', p.local_time, 'registry_revision', p.registry_revision,
                          'before', jsonb_build_object('active', true), 'after', jsonb_build_object('active', false), 'migration', 'intel_02')
  from paused p;
