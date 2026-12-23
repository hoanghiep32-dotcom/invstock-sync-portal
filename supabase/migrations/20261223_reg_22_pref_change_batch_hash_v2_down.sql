-- reg_22 down: trả chốt chặn, hàm mã băm, đăng ký, áp, hoàn tác về bản reg_20; gỡ luồng đổi ưu tiên.
-- Từ chối nếu còn lần đổi ưu tiên đang áp (phải hoàn tác bằng lib_pref_change_revert trước) hoặc đã có lô mã băm bản 2.
-- Giữ: bảng lib_preference_changes (lịch sử), cột hash_version, content_sha256 và cột fs_doc_id đã bổ sung cho 36 dòng (chỉ là cột truy vết; bỏ cột cần quyết định riêng).
do $$ begin
  if exists (select 1 from invstock.lib_preference_changes where status = 'applied') then raise exception 'preference change still applied'; end if;
  if exists (select 1 from invstock.lib_write_batches where hash_version = 2) then raise exception 'v2 batches exist'; end if;
end $$;
drop function if exists invstock.lib_pref_change_list();
drop function if exists invstock.lib_pref_change_revert(bigint, uuid, text);
drop function if exists invstock.lib_pref_change_apply(bigint, uuid, text);
drop function if exists invstock.lib_pref_change_propose(uuid, uuid, text, text);
drop function if exists invstock.lib_pref_change_snapshot(uuid);
drop function if exists invstock.lib_write_batch_sha(text, int);
drop function if exists invstock.lib_write_batch_row_hash(invstock.lib_observations_stage);
alter table invstock.lib_write_batches alter column hash_version set default 1;
create or replace function invstock.lib_obs_batch_guard() returns trigger language plpgsql set search_path to 'invstock', 'public' as $f$
declare ctx text := coalesce(current_setting('invstock.batch_ctx', true), '');
begin
  if tg_op = 'DELETE' then
    if old.source_vintage like 'BATCH:%' and ctx = '' then raise exception 'batch_guard: batch rows are removed only by lib_write_batch_rollback' using errcode = 'P0001'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' and new.source_vintage like 'BATCH:%' and ctx = '' then raise exception 'batch_guard: batch rows are written only by lib_write_batch_apply' using errcode = 'P0001'; end if;
  if tg_op = 'UPDATE' and (old.source_vintage like 'BATCH:%' or new.source_vintage like 'BATCH:%') then
    raise exception 'batch_guard: batch rows are immutable (needs a separately approved decision)' using errcode = 'P0001'; end if;
  return new;
end $f$;
drop trigger if exists lib_obs_batch_guard on invstock.lib_observations;
create or replace function invstock.lib_write_batch_sha(p_batch text) returns jsonb language sql stable set search_path to 'invstock', 'public', 'extensions' as $f$
  select jsonb_build_object('rows', count(*), 'sha256', encode(digest(convert_to(coalesce(string_agg(content_sha256, '' order by source_obs_id), ''), 'UTF8'), 'sha256'), 'hex'))
  from lib_observations_stage where stage_batch = p_batch;
$f$;
create or replace function invstock.lib_write_batch_register(p_batch text, p_source text, p_fs_doc_id bigint default null) returns jsonb
language plpgsql set search_path to 'invstock', 'public', 'extensions' as $f$
declare h jsonb := lib_write_batch_sha(p_batch); t text;
begin
  if (h->>'rows')::int = 0 then raise exception 'batch_empty' using errcode = 'P0001'; end if;
  select min(ticker) into t from lib_observations_stage where stage_batch = p_batch having count(distinct ticker) = 1;
  insert into lib_write_batches (batch_key, source, ticker, fs_doc_id, registered_rows_sha256, registered_row_count)
  values (p_batch, p_source, t, p_fs_doc_id, h->>'sha256', (h->>'rows')::int);
  insert into lib_registry_log (object, object_id, action, actor, before, after) values ('batch', p_batch, 'write_batch_register', null, null, h);
  return h;
end $f$;
create or replace function invstock.lib_write_batch_apply(p_batch text, p_actor uuid) returns jsonb
language plpgsql set search_path to 'invstock', 'public', 'extensions' as $f$
declare b lib_write_batches; pv jsonb; reg jsonb := lib_write_batch_registry(); n int := 0; r record; new_id uuid; before_n int; after_n int; md text;
begin
  perform lib_write_batch_founder(p_actor);
  select * into b from lib_write_batches where batch_key = p_batch for update;
  if not found then raise exception 'batch_not_registered' using errcode = 'P0001'; end if;
  if b.status <> 'approved' then raise exception 'batch_not_approved' using errcode = 'P0001'; end if;
  pv := lib_write_batch_preview(p_batch);
  if pv->>'sha256' <> b.approved_sha256 then raise exception 'batch_changed_since_approval' using errcode = 'P0001'; end if;
  select count(*) into before_n from lib_observations;
  perform set_config('invstock.batch_ctx', p_batch, true);
  for r in select st.* from lib_observations_stage st
            join jsonb_array_elements(pv->'row_detail') d on d->>'source_obs_id' = st.source_obs_id and (d->>'will_apply')::boolean
           where st.stage_batch = p_batch order by st.source_obs_id loop
    insert into lib_observations (ticker, exchange, metric_id, period_type, period_start, period_end, scope, definition_version, value, unit, missing_reason,
      dims, source_vintage, is_preferred, origin, nature, status, source_locator, source_obs_id, source_disclosed_on, created_by, method, lineage)
    values (r.ticker, coalesce(r.exchange, 'HOSE'), r.metric_id, r.period_type, r.period_start, r.period_end, r.scope, r.definition_version, r.value, r.unit, r.missing_reason,
      r.dims, 'BATCH:' || p_batch, false, r.origin, r.nature, 'candidate', r.source_locator, r.source_obs_id, r.source_disclosed_on, 'batch:' || p_batch, 'write_batch', r.lineage)
    returning obs_id into new_id;
    insert into lib_write_batch_rows (batch_key, obs_id, source_obs_id) values (p_batch, new_id, r.source_obs_id);
    n := n + 1;
  end loop;
  perform set_config('invstock.batch_ctx', '', true);
  if n <> (pv->'counts'->>'will_apply')::int then raise exception 'apply_count_mismatch' using errcode = 'P0001'; end if;
  select count(*), md5(coalesce(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text || coalesce(period_start::text,'') || period_end::text, ',' order by obs_id), '')) into after_n, md from lib_observations;
  update lib_write_batches set status = 'applied', applied_by = p_actor, applied_at = now(), applied_rows = n, registry_version = (reg->>'version')::int where batch_key = p_batch;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', p_batch, 'write_batch_apply', p_actor, jsonb_build_object('lib_observations', before_n),
    jsonb_build_object('lib_observations', after_n, 'inserted', n, 'registry_version', reg->'version', 'obs_md5_for_selftest_pr', md,
      'note', 'Cập nhật hằng số tự kiểm B35-07 (số dòng, mã băm kho chính) trong PR đi cùng lần áp này.'));
  return jsonb_build_object('status', 'applied', 'inserted', n, 'lib_observations', after_n);
end $f$;
create or replace function invstock.lib_write_batch_rollback(p_batch text, p_reason text, p_actor uuid) returns jsonb
language plpgsql set search_path to 'invstock', 'public', 'extensions' as $f$
declare b lib_write_batches; n int;
begin
  perform lib_write_batch_founder(p_actor);
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required' using errcode = 'P0001'; end if;
  select * into b from lib_write_batches where batch_key = p_batch for update;
  if not found then raise exception 'batch_not_registered' using errcode = 'P0001'; end if;
  if b.status <> 'applied' then raise exception 'batch_not_applied' using errcode = 'P0001'; end if;
  perform set_config('invstock.batch_ctx', p_batch, true);
  delete from lib_observations o using lib_write_batch_rows w
   where w.batch_key = p_batch and o.obs_id = w.obs_id and o.source_vintage = 'BATCH:' || p_batch;
  get diagnostics n = row_count;
  perform set_config('invstock.batch_ctx', '', true);
  if n <> b.applied_rows then raise exception 'rollback_count_mismatch' using errcode = 'P0001'; end if;
  update lib_write_batches set status = 'rolled_back', rolled_back_by = p_actor, rolled_back_at = now(), rollback_reason = p_reason where batch_key = p_batch;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', p_batch, 'write_batch_rollback', p_actor, jsonb_build_object('status', 'applied', 'rows', b.applied_rows), jsonb_build_object('status', 'rolled_back', 'deleted', n, 'reason', p_reason));
  return jsonb_build_object('status', 'rolled_back', 'deleted', n);
end $f$;
revoke all on function invstock.lib_write_batch_sha(text) from public, anon, authenticated;
grant execute on function invstock.lib_write_batch_sha(text) to service_role;
