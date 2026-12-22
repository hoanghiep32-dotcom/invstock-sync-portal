-- Hoàn tác intel_02: trả lại hàm áp lịch cũ; bật lại các lịch đã tạm dừng trong intel_02 (theo intel_audit); bỏ bảng lib_founders.
drop function if exists invstock.intel_apply_schedule_registry(jsonb, text, text, text);
alter function invstock.intel_apply_schedule_registry_v1_off(jsonb, text, text, text) rename to intel_apply_schedule_registry;
grant execute on function invstock.intel_apply_schedule_registry(jsonb, text, text, text) to service_role;
update invstock.intel_schedules s set active = true, updated_at = now(),
       note = replace(s.note, ' · Tạm dừng 22/12/2026 theo quyết định Founder', '')
 where s.schedule_id in (select (detail->>'schedule_id')::uuid from invstock.intel_audit where action = 'schedule_pause' and detail->>'migration' = 'intel_02');
insert into invstock.intel_audit (action, detail) values ('schedule_unpause', jsonb_build_object('migration', 'intel_02_down'));
drop table if exists invstock.lib_founders;
