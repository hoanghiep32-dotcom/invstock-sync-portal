-- reg_43 (24/12/2026, tin Founder cmsg_016tfZrLx9ezjKtULUQ4yNeuCKgBRK45fQ7hdMJDUVK9wv): Founder đã duyệt danh sách
-- PREFSET:TCB_FS_Q3_2026_HOSE_SCOPE_v001 (8 dòng); đề xuất đổi ưu tiên #169 (BANK_LOANS_RESEARCH TCB) còn chờ duyệt.
-- Tự kiểm B35-07: md5 828e3562… → 6fc02f39… (kiểm md5 thật trước khi thay). Số dòng giữ 223; số dòng ưu tiên 74 → 82 do bộ kiểm tự cộng
-- dòng của danh sách đã duyệt. Khi #169 được duyệt, chạy reg_44 (6fc02f39… → f5e4df7c…). Quay lại: _down.
set search_path = invstock, public;
do $do$
declare d text; n int; md_now text;
begin
  if (select status from lib_preference_changes where change_id = 169) <> 'proposed' then raise exception 'reg_43: đề xuất #169 không còn chờ, dùng reg_44, dừng'; end if;
  if (select count(*) from lib_preference_changes where set_key = 'PREFSET:TCB_FS_Q3_2026_HOSE_SCOPE_v001' and status = 'applied') <> 8 then raise exception 'reg_43: danh sách 8 dòng chưa duyệt đủ, dừng'; end if;
  select md5(coalesce(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text || coalesce(period_start::text,'') || period_end::text, ',' order by obs_id), ''))
    into md_now from lib_observations;
  if md_now <> '6fc02f39a4d5a6553fb6b34d67761b31' then raise exception 'reg_43: md5 kho chính % khác số đọc sau khi duyệt danh sách, dừng', md_now; end if;
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  n := (length(d) - length(replace(d, '828e35623092843bd66de8344463c147', ''))) / 32;
  if n <> 1 then raise exception 'reg_43: mốc md5 B35-07 %', n; end if;
  execute replace(d, '828e35623092843bd66de8344463c147', md_now);
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_tcb_scope_pref', null,
    jsonb_build_object('obs_md5', '828e35623092843bd66de8344463c147'), jsonb_build_object('obs_md5', md_now, 'preferred', (select count(*) from lib_observations where is_preferred)));
end $do$;
do $$ begin
  if ((invstock.lib_registry_b35_selftest())->>'passed')::int <> 11 then raise exception 'b35 not 11/11'; end if;
  if ((invstock.lib_registry_w1_selftest())->>'passed')::int <> 19 then raise exception 'w1 not 19/19'; end if;
end $$;
