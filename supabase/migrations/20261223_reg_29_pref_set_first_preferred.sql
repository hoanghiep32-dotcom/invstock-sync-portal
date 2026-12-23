-- reg_29 (23/12/2026, lệnh Founder bước 8 mục 1): đặt dòng ưu tiên ĐẦU TIÊN cho chuỗi chưa có dòng ưu tiên, theo danh sách
-- Founder duyệt một lần (lô TCB_FS_Q3_2026_HOSE_v001 vừa áp, 29 dòng).
-- 1) lib_preference_changes: from_obs/from_snapshot được để trống (= chuỗi chưa có dòng ưu tiên); thêm set_key để gom danh sách.
-- 2) lib_pref_set_propose(batch, lý do, người đề xuất): mỗi dòng của lô đã áp mà chuỗi (mã, chỉ tiêu, kỳ, phạm vi, phiên bản
--    định nghĩa, không tính dims, như khóa reg_24) chưa có dòng ưu tiên → một đề xuất trong danh sách PREFSET:<lô>.
--    Chuỗi đã có dòng ưu tiên (vd. mọi chuỗi MBB) bị bỏ qua, không đổi.
-- 3) lib_pref_set_apply / lib_pref_set_revert (chỉ Founder, bắt buộc lý do): duyệt/hoàn tác cả danh sách trong một giao dịch.
--    Áp: dòng phải còn đúng như lúc đề xuất và chuỗi vẫn chưa có dòng ưu tiên; số dòng ưu tiên tăng đúng bằng số đề xuất.
--    Hoàn tác: trả từng dòng về đúng ảnh chụp lúc đề xuất (không ưu tiên); số dòng ưu tiên giảm đúng bằng số đó.
-- 4) Đề xuất lẻ (lib_pref_change_apply/revert) từ chối dòng thuộc danh sách (dùng hàm danh sách).
-- Không đổi giá trị, không đổi dòng ưu tiên đang có, không đổi Registry. Quay lại: 20261223_reg_29_pref_set_first_preferred_down.sql.
set search_path = invstock, public;

alter table lib_preference_changes alter column from_obs drop not null, alter column from_snapshot drop not null,
  add column if not exists set_key text;
create index if not exists lib_preference_changes_set on lib_preference_changes (set_key) where set_key is not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lib_preference_changes_from_or_set') then
    alter table lib_preference_changes add constraint lib_preference_changes_from_or_set check (from_obs is not null or set_key is not null);
  end if;
end $$;

create or replace function invstock.lib_pref_series_has_preferred(o lib_observations) returns boolean language sql stable set search_path to 'invstock', 'public' as $f$
  select exists (select 1 from lib_observations p where p.is_preferred and p.status <> 'rejected' and p.obs_id <> o.obs_id
    and p.ticker = o.ticker and p.metric_id = o.metric_id and p.period_type = o.period_type
    and coalesce(p.period_start, '0001-01-01') = coalesce(o.period_start, '0001-01-01') and p.period_end = o.period_end
    and p.scope = o.scope and p.definition_version = o.definition_version);
$f$;

create or replace function invstock.lib_pref_set_propose(p_batch text, p_reason text, p_proposed_by text) returns jsonb
language plpgsql set search_path to 'invstock', 'public' as $f$
declare b lib_write_batches; o lib_observations; sk text := 'PREFSET:' || p_batch; n int := 0; skipped jsonb := '[]'::jsonb; id bigint;
begin
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required' using errcode = 'P0001'; end if;
  select * into b from lib_write_batches where batch_key = p_batch;
  if not found or b.status <> 'applied' then raise exception 'batch_not_applied' using errcode = 'P0001'; end if;
  if exists (select 1 from lib_preference_changes where set_key = sk and status in ('proposed', 'applied')) then
    raise exception 'set_already_open' using errcode = 'P0001'; end if;
  for o in select ob.* from lib_observations ob join lib_write_batch_rows w on w.obs_id = ob.obs_id and w.batch_key = p_batch
            where ob.source_vintage = 'BATCH:' || p_batch order by ob.metric_id, ob.period_type loop
    if o.is_preferred or o.status = 'rejected' or lib_pref_series_has_preferred(o) then
      skipped := skipped || jsonb_build_object('obs_id', o.obs_id, 'metric_id', o.metric_id, 'period_type', o.period_type); continue; end if;
    insert into lib_preference_changes (ticker, metric_id, period_type, period_start, period_end, from_obs, to_obs, from_snapshot, to_snapshot, reason, proposed_by, set_key)
    values (o.ticker, o.metric_id, o.period_type, o.period_start, o.period_end, null, o.obs_id, null, lib_pref_change_snapshot(o.obs_id), p_reason, p_proposed_by, sk)
    returning change_id into id;
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'nothing_to_propose' using errcode = 'P0001'; end if;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('observation', sk, 'pref_set_propose', null, null, jsonb_build_object('proposed', n, 'skipped', skipped, 'reason', p_reason, 'by', p_proposed_by));
  return jsonb_build_object('set_key', sk, 'proposed', n, 'skipped', jsonb_array_length(skipped));
end $f$;

create or replace function invstock.lib_pref_set_apply(p_set text, p_actor uuid, p_reason text) returns jsonb
language plpgsql set search_path to 'invstock', 'public' as $f$
declare c lib_preference_changes; o lib_observations; n int := 0; n_before int; n_after int;
begin
  perform lib_write_batch_founder(p_actor);
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if not exists (select 1 from lib_preference_changes where set_key = p_set and status = 'proposed') then raise exception 'set_not_proposed' using errcode = 'P0001'; end if;
  select count(*) into n_before from lib_observations where is_preferred;
  for c in select * from lib_preference_changes where set_key = p_set and status = 'proposed' order by change_id for update loop
    if (lib_pref_change_snapshot(c.to_obs) - 'reviewed_at') is distinct from (c.to_snapshot - 'reviewed_at') then
      raise exception 'rows_changed_since_proposal:%', c.change_id using errcode = 'P0001'; end if;
    select * into o from lib_observations where obs_id = c.to_obs;
    if lib_pref_series_has_preferred(o) then raise exception 'series_already_preferred:%', c.change_id using errcode = 'P0001'; end if;
    perform set_config('invstock.pref_ctx', c.to_obs::text, true);
    update lib_observations set status = 'verified', reviewed_by = p_actor, reviewed_at = now(), is_preferred = true,
      review_note = 'Founder duyệt danh sách ưu tiên ' || p_set || ' (#' || c.change_id || '): ' || p_reason, preferred_reason = p_reason
     where obs_id = c.to_obs;
    perform set_config('invstock.pref_ctx', '', true);
    update lib_preference_changes set status = 'applied', approved_by = p_actor, approved_at = now(), approval_reason = p_reason where change_id = c.change_id;
    n := n + 1;
  end loop;
  select count(*) into n_after from lib_observations where is_preferred;
  if n_after <> n_before + n then raise exception 'preferred_count_changed' using errcode = 'P0001'; end if;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('observation', p_set, 'pref_set_apply', p_actor, jsonb_build_object('preferred_count', n_before),
    jsonb_build_object('preferred_count', n_after, 'applied', n, 'reason', p_reason));
  return jsonb_build_object('status', 'applied', 'set_key', p_set, 'applied', n, 'preferred_before', n_before, 'preferred_after', n_after);
end $f$;

create or replace function invstock.lib_pref_set_revert(p_set text, p_actor uuid, p_reason text) returns jsonb
language plpgsql set search_path to 'invstock', 'public' as $f$
declare c lib_preference_changes; t jsonb; n int := 0; n_before int; n_after int;
begin
  perform lib_write_batch_founder(p_actor);
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if not exists (select 1 from lib_preference_changes where set_key = p_set and status = 'applied') then raise exception 'set_not_applied' using errcode = 'P0001'; end if;
  select count(*) into n_before from lib_observations where is_preferred;
  for c in select * from lib_preference_changes where set_key = p_set and status = 'applied' order by change_id for update loop
    t := c.to_snapshot;
    perform set_config('invstock.pref_ctx', c.to_obs::text, true);
    update lib_observations set is_preferred = false, status = t->>'status', reviewed_by = (t->>'reviewed_by')::uuid, reviewed_at = (t->>'reviewed_at')::timestamptz,
      review_note = t->>'review_note', preferred_reason = t->>'preferred_reason' where obs_id = c.to_obs;
    perform set_config('invstock.pref_ctx', '', true);
    update lib_preference_changes set status = 'reverted', reverted_by = p_actor, reverted_at = now(), revert_reason = p_reason where change_id = c.change_id;
    n := n + 1;
  end loop;
  select count(*) into n_after from lib_observations where is_preferred;
  if n_after <> n_before - n then raise exception 'preferred_count_changed' using errcode = 'P0001'; end if;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('observation', p_set, 'pref_set_revert', p_actor, jsonb_build_object('preferred_count', n_before),
    jsonb_build_object('preferred_count', n_after, 'reverted', n, 'reason', p_reason));
  return jsonb_build_object('status', 'reverted', 'set_key', p_set, 'reverted', n, 'preferred_before', n_before, 'preferred_after', n_after);
end $f$;

-- Đề xuất lẻ: từ chối dòng thuộc danh sách.
do $$
declare d text;
begin
  foreach d in array array['lib_pref_change_apply', 'lib_pref_change_revert'] loop
    d := pg_get_functiondef(('invstock.' || d || '(bigint,uuid,text)')::regprocedure);
    if position('use_set_functions' in d) > 0 then continue; end if;
    if position($a$if not found then raise exception 'change_not_found' using errcode = 'P0001'; end if;$a$ in d) = 0 then raise exception 'reg_29: anchor missing'; end if;
    d := replace(d, $a$if not found then raise exception 'change_not_found' using errcode = 'P0001'; end if;$a$,
      $b$if not found then raise exception 'change_not_found' using errcode = 'P0001'; end if;
  if c.set_key is not null then raise exception 'use_set_functions' using errcode = 'P0001'; end if;$b$);
    execute d;
  end loop;
end $$;

create or replace function invstock.lib_pref_change_list() returns jsonb language sql stable set search_path to 'invstock', 'public' as $f$
  select coalesce(jsonb_agg(jsonb_build_object('change_id', c.change_id, 'set_key', c.set_key, 'ticker', c.ticker, 'metric_id', c.metric_id, 'period_type', c.period_type,
    'period_start', c.period_start, 'period_end', c.period_end, 'reason', c.reason, 'proposed_by', c.proposed_by, 'proposed_at', c.proposed_at,
    'status', c.status, 'approved_at', c.approved_at, 'approval_reason', c.approval_reason, 'reverted_at', c.reverted_at, 'revert_reason', c.revert_reason,
    'from', case when c.from_obs is null then null else lib_pref_change_snapshot(c.from_obs) end, 'to', lib_pref_change_snapshot(c.to_obs)) order by c.change_id desc), '[]'::jsonb)
  from lib_preference_changes c;
$f$;

revoke all on function invstock.lib_pref_set_propose(text,text,text), invstock.lib_pref_set_apply(text,uuid,text), invstock.lib_pref_set_revert(text,uuid,text),
  invstock.lib_pref_series_has_preferred(invstock.lib_observations) from public, anon, authenticated;
grant execute on function invstock.lib_pref_set_propose(text,text,text), invstock.lib_pref_set_apply(text,uuid,text), invstock.lib_pref_set_revert(text,uuid,text),
  invstock.lib_pref_series_has_preferred(invstock.lib_observations) to service_role;

-- Đề xuất danh sách cho lô TCB vừa áp (chưa duyệt, chưa đổi cờ nào).
select invstock.lib_pref_set_propose('TCB_FS_Q3_2026_HOSE_v001',
  'Lệnh Founder bước 8 (23/12/2026): đặt dòng ưu tiên đầu tiên cho các chuỗi TCB từ BCTC hợp nhất Q3/2026 (HOSE tin 2505924, doc 6), chuỗi chưa có dòng ưu tiên nào.',
  'claude_session');
