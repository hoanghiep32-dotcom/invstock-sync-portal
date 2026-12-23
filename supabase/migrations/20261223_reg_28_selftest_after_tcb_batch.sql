-- reg_28 (23/12/2026, sau khi Founder duyệt và áp lô TCB_FS_Q3_2026_HOSE_v001 lúc 16:50 VN): cập nhật hằng số tự kiểm của PR 109 theo kho chính mới.
-- Kho chính sau khi áp: 189 dòng (thêm 29 dòng TCB), ưu tiên giữ 20.
-- B35-07: số dòng 160 → 189; md5 kho chính 25765bb5… → 7758b8c8… (lấy từ log áp lô). W1 INVARIANTS giữ 100 (stage không đổi).
do $$
declare d text; n int;
begin
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  n := (length(d) - length(replace(d, '(select count(*) from lib_observations) = 160', ''))) / length('(select count(*) from lib_observations) = 160');
  if n <> 1 then raise exception 'b35_07 count anchor %', n; end if;
  n := (length(d) - length(replace(d, '25765bb5bfc78a63525f13b8b14ce1c5', ''))) / 32;
  if n <> 1 then raise exception 'b35_07 md5 anchor %', n; end if;
  d := replace(d, '(select count(*) from lib_observations) = 160', '(select count(*) from lib_observations) = 189');
  d := replace(d, '25765bb5bfc78a63525f13b8b14ce1c5', '7758b8c88eaf1e79ea9d06f7e56fdd20');
  execute d;
end $$;
do $$ begin
  if ((to_jsonb(invstock.lib_registry_b35_selftest()))->>'passed')::int <> 11 then raise exception 'b35 not 11/11'; end if;
  if ((to_jsonb(invstock.lib_registry_w1_selftest()))->>'passed')::int <> 19 then raise exception 'w1 not 19/19'; end if;
end $$;
