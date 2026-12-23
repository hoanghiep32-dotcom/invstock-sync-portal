-- reg_23 (23/12/2026, lệnh Founder bước 4 mục 4): cập nhật hằng số tự kiểm của PR 109 theo kho chính mới.
-- Kho chính sau khi Founder áp lô MBB_FS_Q3_2026_HOSE_v001 (09:13 VN) và duyệt đổi ưu tiên #1 (11:56 VN): 160 dòng, 20 ưu tiên.
-- B35-07: số dòng 124 → 160; md5 kho chính 7e7d20ea… → 25765bb5…. W1 INVARIANTS: dòng stage ngoài lô đã đăng ký vẫn 68 (không đổi).
do $$
declare d text; n int;
begin
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  n := (length(d) - length(replace(d, '(select count(*) from lib_observations) = 124', ''))) / length('(select count(*) from lib_observations) = 124');
  if n <> 1 then raise exception 'b35_07 count anchor %', n; end if;
  n := (length(d) - length(replace(d, '7e7d20eabfd6a5ea80cfda95fc7efceb', ''))) / 32;
  if n <> 1 then raise exception 'b35_07 md5 anchor %', n; end if;
  d := replace(d, '(select count(*) from lib_observations) = 124', '(select count(*) from lib_observations) = 160');
  d := replace(d, '7e7d20eabfd6a5ea80cfda95fc7efceb', '25765bb5bfc78a63525f13b8b14ce1c5');
  execute d;
end $$;
do $$ begin
  if ((to_jsonb(invstock.lib_registry_b35_selftest()))->>'passed')::int <> 11 then raise exception 'b35 not 11/11'; end if;
  if ((to_jsonb(invstock.lib_registry_w1_selftest()))->>'passed')::int <> 19 then raise exception 'w1 not 19/19'; end if;
end $$;
