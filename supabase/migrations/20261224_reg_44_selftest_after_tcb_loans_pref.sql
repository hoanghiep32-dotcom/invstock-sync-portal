-- reg_44 (24/12/2026). SOẠN SẴN, CHỈ CHẠY SAU KHI Founder duyệt đề xuất đổi ưu tiên #169 (BANK_LOANS_RESEARCH TCB: 868.473,392 → 813.733,754 tỷ),
-- sau reg_43. Tự kiểm B35-07: md5 6fc02f39… → f5e4df7c… (số chạy thử mô phỏng duyệt cả hai; kiểm md5 thật trước khi thay). Số dòng ưu tiên giữ 82.
-- Quay lại: _down.
set search_path = invstock, public;
do $do$
declare d text; n int; md_now text;
begin
  if (select status from lib_preference_changes where change_id = 169) <> 'applied' then raise exception 'reg_44: đề xuất #169 chưa duyệt, dừng'; end if;
  if (select count(*) from lib_preference_changes where set_key = 'PREFSET:TCB_FS_Q3_2026_HOSE_SCOPE_v001' and status = 'applied') <> 8 then raise exception 'reg_44: danh sách 8 dòng chưa duyệt đủ, dừng'; end if;
  select md5(coalesce(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text || coalesce(period_start::text,'') || period_end::text, ',' order by obs_id), ''))
    into md_now from lib_observations;
  if md_now <> 'f5e4df7c5b616b4af3bd7afb069019cf' then raise exception 'reg_44: md5 kho chính % khác số chạy thử, dừng', md_now; end if;
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  n := (length(d) - length(replace(d, '6fc02f39a4d5a6553fb6b34d67761b31', ''))) / 32;
  if n <> 1 then raise exception 'reg_44: mốc md5 B35-07 %', n; end if;
  execute replace(d, '6fc02f39a4d5a6553fb6b34d67761b31', md_now);
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_tcb_loans_pref_change', null,
    jsonb_build_object('obs_md5', '6fc02f39a4d5a6553fb6b34d67761b31'), jsonb_build_object('obs_md5', md_now, 'preferred', (select count(*) from lib_observations where is_preferred)));
end $do$;
do $$ begin
  if ((invstock.lib_registry_b35_selftest())->>'passed')::int <> 11 then raise exception 'b35 not 11/11'; end if;
  if ((invstock.lib_registry_w1_selftest())->>'passed')::int <> 19 then raise exception 'w1 not 19/19'; end if;
end $$;
