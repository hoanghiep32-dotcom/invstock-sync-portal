-- reg_60 (28/12/2026, lệnh Founder 23 mục 3): CHỈ chạy sau khi Founder duyệt danh sách PREFSET:V007_SUPPLEMENT_Q3_2026_v001 (13 dòng) trong Admin.
-- Danh sách áp: 13 dòng thành ưu tiên, verified; ưu tiên 179 → 192. Giá trị không đổi.
-- B35-07: md5 kho chính 76192b79… → 5859f973… (tính bằng mô phỏng duyệt trên kho thật trong giao dịch hoàn tác, cùng cách reg_53; kiểm lại md5 thật trước khi thay).
-- Nếu Founder chỉ duyệt một phần, md5 sẽ khác và migration này dừng, không đổi gì.
-- Quay lại: 20261228_reg_60_selftest_after_v007_supplement_prefset_down.sql.
set search_path = invstock, public;
do $$
declare d text; n int; md_now text;
begin
  if (select count(*) from lib_preference_changes where set_key = 'PREFSET:V007_SUPPLEMENT_Q3_2026_v001' and status = 'applied') <> 13 then
    raise exception 'reg_60: danh sách ưu tiên V007_SUPPLEMENT chưa áp đủ 13 dòng, dừng'; end if;
  select md5(coalesce(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text || coalesce(period_start::text,'') || period_end::text, ',' order by obs_id), ''))
    into md_now from lib_observations;
  if md_now <> '5859f973717b9be590b01adc033ad266' then raise exception 'reg_60: md5 kho chính % khác số mô phỏng, dừng', md_now; end if;
  if (select count(*) from lib_observations where is_preferred) <> 192 then raise exception 'reg_60: số dòng ưu tiên khác 192, dừng'; end if;
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  n := (length(d) - length(replace(d, '76192b79da15b11ad558718cda439e18', ''))) / 32;
  if n <> 1 then raise exception 'reg_60: mốc md5 B35-07 %', n; end if;
  execute replace(d, '76192b79da15b11ad558718cda439e18', '5859f973717b9be590b01adc033ad266');
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_v007_supplement_prefset', null, jsonb_build_object('obs_md5', '76192b79da15b11ad558718cda439e18'), jsonb_build_object('obs_md5', md_now, 'preferred', 192));
end $$;
do $$ begin
  if ((invstock.lib_registry_b35_selftest())->>'passed')::int <> 11 then raise exception 'b35 not 11/11'; end if;
  if ((invstock.lib_registry_w1_selftest())->>'passed')::int <> 19 then raise exception 'w1 not 19/19'; end if;
end $$;
