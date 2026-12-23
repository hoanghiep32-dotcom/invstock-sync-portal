-- Hoàn tác reg_29: chỉ khi không còn danh sách nào đang áp. Rút các đề xuất danh sách còn mở, bỏ hàm danh sách,
-- trả lib_pref_change_apply/revert và lib_pref_change_list về bản reg_22. Không đổi dòng quan sát nào.
set search_path = invstock, public;
do $$
declare d text;
begin
  if exists (select 1 from lib_preference_changes where set_key is not null and status = 'applied') then
    raise exception 'reg_29_down: còn danh sách ưu tiên đang áp, hoàn tác bằng lib_pref_set_revert trước'; end if;
  update lib_preference_changes set status = 'withdrawn' where set_key is not null and status = 'proposed';
  foreach d in array array['lib_pref_change_apply', 'lib_pref_change_revert'] loop
    d := pg_get_functiondef(('invstock.' || d || '(bigint,uuid,text)')::regprocedure);
    d := replace(d, $a$
  if c.set_key is not null then raise exception 'use_set_functions' using errcode = 'P0001'; end if;$a$, '');
    execute d;
  end loop;
end $$;
drop function if exists invstock.lib_pref_set_propose(text,text,text);
drop function if exists invstock.lib_pref_set_apply(text,uuid,text);
drop function if exists invstock.lib_pref_set_revert(text,uuid,text);
drop function if exists invstock.lib_pref_series_has_preferred(invstock.lib_observations);
create or replace function invstock.lib_pref_change_list() returns jsonb language sql stable set search_path to 'invstock', 'public' as $f$
  select coalesce(jsonb_agg(jsonb_build_object('change_id', c.change_id, 'ticker', c.ticker, 'metric_id', c.metric_id, 'period_type', c.period_type,
    'period_start', c.period_start, 'period_end', c.period_end, 'reason', c.reason, 'proposed_by', c.proposed_by, 'proposed_at', c.proposed_at,
    'status', c.status, 'approved_at', c.approved_at, 'approval_reason', c.approval_reason, 'reverted_at', c.reverted_at, 'revert_reason', c.revert_reason,
    'from', lib_pref_change_snapshot(c.from_obs), 'to', lib_pref_change_snapshot(c.to_obs)) order by c.change_id desc), '[]'::jsonb)
  from lib_preference_changes c;
$f$;
-- Các dòng đề xuất danh sách (đã rút) giữ lại làm lịch sử nên cột set_key và from_obs cho phép trống vẫn giữ.
