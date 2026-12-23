-- reg_31 (23/12/2026, bước 8): cập nhật tự kiểm B35 sau khi Founder duyệt danh sách ưu tiên PREFSET:TCB_FS_Q3_2026_HOSE_v001.
-- Chỉ chạy khi danh sách đã áp (29 dòng TCB thành ưu tiên, verified): ưu tiên 20 → 49.
-- B35-07: md5 kho chính 7758b8c8… → d800775b… (giá trị không đổi; đổi cờ ưu tiên và trạng thái verified của 29 dòng).
-- B35-07/B35-08: số dòng ưu tiên kỳ vọng = mốc B35_BASELINE + số dòng đã áp qua danh sách ưu tiên (đổi lẻ không làm đổi số đếm).
-- Quay lại: 20261223_reg_31_selftest_after_tcb_prefset_down.sql.
do $$
declare d text; n int;
  old_p constant text := $a$(base->>'preferred')::int$a$;
  new_p constant text := $b$((base->>'preferred')::int + (select count(*) from lib_preference_changes where set_key is not null and status = 'applied'))$b$;
begin
  if (select count(*) from invstock.lib_preference_changes where set_key = 'PREFSET:TCB_FS_Q3_2026_HOSE_v001' and status = 'applied') <> 29 then
    raise exception 'reg_31: danh sách ưu tiên TCB chưa áp đủ 29 dòng, dừng'; end if;
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  n := (length(d) - length(replace(d, '7758b8c88eaf1e79ea9d06f7e56fdd20', ''))) / 32;
  if n <> 1 then raise exception 'b35_07 md5 anchor %', n; end if;
  n := (length(d) - length(replace(d, old_p, ''))) / length(old_p);
  if n <> 2 then raise exception 'b35 preferred anchor %', n; end if;
  d := replace(d, '7758b8c88eaf1e79ea9d06f7e56fdd20', 'd800775b69729f297af107b6b73ee9b1');
  d := replace(d, old_p, new_p);
  execute d;
end $$;
do $$ begin
  if ((to_jsonb(invstock.lib_registry_b35_selftest()))->>'passed')::int <> 11 then raise exception 'b35 not 11/11'; end if;
  if ((to_jsonb(invstock.lib_registry_w1_selftest()))->>'passed')::int <> 19 then raise exception 'w1 not 19/19'; end if;
end $$;
