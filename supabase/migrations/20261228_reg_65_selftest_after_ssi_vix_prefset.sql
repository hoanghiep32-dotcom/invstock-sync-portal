-- reg_65 (28/12/2026, lệnh Founder 25 mục 3): CHỈ chạy sau khi Founder duyệt và áp CẢ HAI danh sách PREFSET:SSI_FS_Q3_2026_HOSE_v001 và
-- PREFSET:VIX_FS_Q3_2026_HOSE_v001 (25 + 25 dòng) trong Admin. Danh sách áp: 50 dòng thành ưu tiên, verified; ưu tiên 192 → 242. Giá trị không đổi.
-- B35-07: số dòng 333 → 383; md5 kho chính 5859f973… → 280ef513… (tính trên kho thật: 50 dòng của hai danh sách chuyển verified + ưu tiên,
-- đúng như lib_pref_set_apply làm; kiểm lại md5 thật trước khi thay). Nếu Founder chỉ áp một phần, migration này dừng, không đổi gì.
-- Không chạy trong khung 18h30–21h00 giờ VN. Quay lại: 20261228_reg_65_selftest_after_ssi_vix_prefset_down.sql.
set search_path = invstock, public;
do $$
declare d text; n int; md_now text; pref_by text;
begin
  if (select count(*) from lib_preference_changes where set_key = 'PREFSET:SSI_FS_Q3_2026_HOSE_v001' and status = 'applied') <> 25
     or (select count(*) from lib_preference_changes where set_key = 'PREFSET:VIX_FS_Q3_2026_HOSE_v001' and status = 'applied') <> 25 then
    raise exception 'reg_65: hai danh sách ưu tiên SSI/VIX chưa áp đủ 25 + 25 dòng, dừng'; end if;
  if (select count(*) from lib_observations) <> 383 then raise exception 'reg_65: kho chính không phải 383 dòng, dừng'; end if;
  select md5(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text || coalesce(period_start::text,'') || period_end::text, ',' order by obs_id))
    into md_now from lib_observations;
  if md_now <> '280ef513723d69bd5355ae2d7ca689fe' then raise exception 'reg_65: md5 kho chính % khác số tính trước, dừng', md_now; end if;
  select string_agg(ticker || ':' || c, ',' order by ticker) into pref_by from (select ticker, count(*) c from lib_observations where is_preferred group by 1) x;
  if pref_by <> 'FPT:27,HPG:23,MBB:23,MSN:27,NVL:27,PNJ:25,SSI:25,TCB:40,VIX:25' then raise exception 'reg_65: dòng ưu tiên khác 242 như dự kiến: %', pref_by; end if;
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  n := (length(d) - length(replace(d, '(select count(*) from lib_observations) = 333', ''))) / length('(select count(*) from lib_observations) = 333');
  if n <> 1 then raise exception 'reg_65: mốc số dòng B35-07 %', n; end if;
  n := (length(d) - length(replace(d, '5859f973717b9be590b01adc033ad266', ''))) / 32;
  if n <> 1 then raise exception 'reg_65: mốc md5 B35-07 %', n; end if;
  d := replace(d, '(select count(*) from lib_observations) = 333', '(select count(*) from lib_observations) = 383');
  execute replace(d, '5859f973717b9be590b01adc033ad266', '280ef513723d69bd5355ae2d7ca689fe');
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_ssi_vix_prefset', null,
    jsonb_build_object('obs', 333, 'obs_md5', '5859f973717b9be590b01adc033ad266', 'preferred', 192),
    jsonb_build_object('obs', 383, 'obs_md5', md_now, 'preferred', 242, 'order', 'Founder lệnh 25, 28/12/2026'));
end $$;
do $$ begin
  if ((invstock.lib_registry_b35_selftest())->>'passed')::int <> 11 then raise exception 'b35 not 11/11'; end if;
  if ((invstock.lib_registry_w1_selftest())->>'passed')::int <> 19 then raise exception 'w1 not 19/19'; end if;
  if ((invstock.lib_registry_v007_selftest())->>'passed')::int <> 10 then raise exception 'v007 not 10/10'; end if;
end $$;
