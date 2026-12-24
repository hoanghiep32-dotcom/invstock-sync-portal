-- reg_39 (24/12/2026, bước 10): CHỈ chạy sau khi Founder duyệt danh sách PREFSET:PNJ_FS_Q3_2026_HOSE_v002 trong Admin.
-- Danh sách áp: 25 dòng PNJ thành ưu tiên, verified; ưu tiên 49 → 74. Giá trị không đổi.
-- B35-07: md5 kho chính 874d13b7… → ebc61102… (tính trong chạy thử có mô phỏng duyệt; kiểm lại md5 thật trước khi thay).
-- Số dòng ưu tiên kỳ vọng đã tự cộng theo danh sách đã áp (reg_31), không cần đổi.
-- Quay lại: 20261224_reg_39_selftest_after_pnj_prefset_down.sql.
set search_path = invstock, public;
do $$
declare d text; n int; md_now text;
begin
  if (select count(*) from lib_preference_changes where set_key = 'PREFSET:PNJ_FS_Q3_2026_HOSE_v002' and status = 'applied') <> 25 then
    raise exception 'reg_39: danh sách ưu tiên PNJ chưa áp đủ 25 dòng, dừng'; end if;
  select md5(coalesce(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text || coalesce(period_start::text,'') || period_end::text, ',' order by obs_id), ''))
    into md_now from lib_observations;
  if md_now <> 'ebc611029b51c4c61860881b3f7c8019' then raise exception 'reg_39: md5 kho chính % khác số chạy thử, dừng', md_now; end if;
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  n := (length(d) - length(replace(d, '874d13b777aab8ce4e15a20533caed50', ''))) / 32;
  if n <> 1 then raise exception 'reg_39: mốc md5 B35-07 %', n; end if;
  execute replace(d, '874d13b777aab8ce4e15a20533caed50', 'ebc611029b51c4c61860881b3f7c8019');
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_pnj_prefset', null, jsonb_build_object('obs_md5', '874d13b777aab8ce4e15a20533caed50'), jsonb_build_object('obs_md5', md_now));
end $$;
do $$ begin
  if ((invstock.lib_registry_b35_selftest())->>'passed')::int <> 11 then raise exception 'b35 not 11/11'; end if;
  if ((invstock.lib_registry_w1_selftest())->>'passed')::int <> 19 then raise exception 'w1 not 19/19'; end if;
end $$;
