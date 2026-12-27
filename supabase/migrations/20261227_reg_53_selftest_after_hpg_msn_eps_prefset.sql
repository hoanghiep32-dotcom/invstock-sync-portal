-- reg_53 (27/12/2026, lệnh 19): CHỈ chạy sau khi Founder duyệt CẢ BA danh sách PREFSET:HPG_FS_Q3_2026_HOSE_v001 (23),
-- PREFSET:MSN_FS_Q3_2026_HOSE_v001 (24) và PREFSET:EPS_SUPPLEMENT_Q3_2026_v001 (1) trong Admin. Danh sách áp: 48 dòng thành ưu tiên, verified;
-- ưu tiên 131 → 179. Giá trị không đổi.
-- B35-07: md5 kho chính 7fbac007… → a1b2128e… (tính bằng mô phỏng duyệt trên kho thật, cùng cách reg_48 đã khớp; kiểm lại md5 thật trước khi thay).
-- Nếu Founder chỉ duyệt một phần, md5 sẽ khác và migration này dừng, không đổi gì.
-- Quay lại: 20261227_reg_53_selftest_after_hpg_msn_eps_prefset_down.sql.
set search_path = invstock, public;
do $$
declare d text; n int; md_now text;
begin
  if (select count(*) from lib_preference_changes where set_key = 'PREFSET:HPG_FS_Q3_2026_HOSE_v001' and status = 'applied') <> 23
     or (select count(*) from lib_preference_changes where set_key = 'PREFSET:MSN_FS_Q3_2026_HOSE_v001' and status = 'applied') <> 24
     or (select count(*) from lib_preference_changes where set_key = 'PREFSET:EPS_SUPPLEMENT_Q3_2026_v001' and status = 'applied') <> 1 then
    raise exception 'reg_53: ba danh sách ưu tiên HPG/MSN/EPS chưa áp đủ 23/24/1 dòng, dừng'; end if;
  select md5(coalesce(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text || coalesce(period_start::text,'') || period_end::text, ',' order by obs_id), ''))
    into md_now from lib_observations;
  if md_now <> 'a1b2128e0fdfee92b006238aadc340ad' then raise exception 'reg_53: md5 kho chính % khác số mô phỏng, dừng', md_now; end if;
  if (select count(*) from lib_observations where is_preferred) <> 179 then raise exception 'reg_53: số dòng ưu tiên khác 179, dừng'; end if;
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  n := (length(d) - length(replace(d, '7fbac00786226f3f21ae50b8325eebef', ''))) / 32;
  if n <> 1 then raise exception 'reg_53: mốc md5 B35-07 %', n; end if;
  execute replace(d, '7fbac00786226f3f21ae50b8325eebef', 'a1b2128e0fdfee92b006238aadc340ad');
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_hpg_msn_eps_prefset', null, jsonb_build_object('obs_md5', '7fbac00786226f3f21ae50b8325eebef'), jsonb_build_object('obs_md5', md_now, 'preferred', 179));
end $$;
do $$ begin
  if ((invstock.lib_registry_b35_selftest())->>'passed')::int <> 11 then raise exception 'b35 not 11/11'; end if;
  if ((invstock.lib_registry_w1_selftest())->>'passed')::int <> 19 then raise exception 'w1 not 19/19'; end if;
end $$;
