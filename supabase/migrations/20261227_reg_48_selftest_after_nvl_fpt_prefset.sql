-- reg_48 (27/12/2026, lệnh 17): CHỈ chạy sau khi Founder duyệt CẢ HAI danh sách PREFSET:NVL_FS_Q3_2026_HOSE_v001 (23) và
-- PREFSET:FPT_FS_Q3_2026_HOSE_v001 (26) trong Admin. Danh sách áp: 49 dòng thành ưu tiên, verified; ưu tiên 82 → 131. Giá trị không đổi.
-- B35-07: md5 kho chính 3fd398f9… → 15b35171… (tính bằng mô phỏng duyệt trên kho thật; kiểm lại md5 thật trước khi thay).
-- Nếu Founder chỉ duyệt một danh sách, md5 sẽ khác (NVL riêng 3f0beddb…, FPT riêng 4221afd2…) và migration này dừng, không đổi gì.
-- Số dòng ưu tiên kỳ vọng đã tự cộng theo danh sách đã áp (reg_31), không cần đổi.
-- Quay lại: 20261227_reg_48_selftest_after_nvl_fpt_prefset_down.sql.
set search_path = invstock, public;
do $$
declare d text; n int; md_now text;
begin
  if (select count(*) from lib_preference_changes where set_key = 'PREFSET:NVL_FS_Q3_2026_HOSE_v001' and status = 'applied') <> 23
     or (select count(*) from lib_preference_changes where set_key = 'PREFSET:FPT_FS_Q3_2026_HOSE_v001' and status = 'applied') <> 26 then
    raise exception 'reg_48: hai danh sách ưu tiên NVL/FPT chưa áp đủ 23/26 dòng, dừng'; end if;
  select md5(coalesce(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text || coalesce(period_start::text,'') || period_end::text, ',' order by obs_id), ''))
    into md_now from lib_observations;
  if md_now <> '15b351719f0682403a8bc3e0c1a9b3c2' then raise exception 'reg_48: md5 kho chính % khác số mô phỏng, dừng', md_now; end if;
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  n := (length(d) - length(replace(d, '3fd398f943f1ad26a4b30b71f67d71c8', ''))) / 32;
  if n <> 1 then raise exception 'reg_48: mốc md5 B35-07 %', n; end if;
  execute replace(d, '3fd398f943f1ad26a4b30b71f67d71c8', '15b351719f0682403a8bc3e0c1a9b3c2');
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_nvl_fpt_prefset', null, jsonb_build_object('obs_md5', '3fd398f943f1ad26a4b30b71f67d71c8'), jsonb_build_object('obs_md5', md_now));
end $$;
do $$ begin
  if ((invstock.lib_registry_b35_selftest())->>'passed')::int <> 11 then raise exception 'b35 not 11/11'; end if;
  if ((invstock.lib_registry_w1_selftest())->>'passed')::int <> 19 then raise exception 'w1 not 19/19'; end if;
end $$;
