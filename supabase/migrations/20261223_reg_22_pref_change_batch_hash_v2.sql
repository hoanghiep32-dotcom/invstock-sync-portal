-- reg_22 (23/12/2026, lệnh Founder bước 4 mục 1, 2 và một phần mục 3).
-- 1) Đổi dòng ưu tiên qua luồng Founder duyệt: bảng lib_preference_changes (đề xuất kèm lý do → Founder duyệt kèm lý do → áp;
--    hoàn tác được). Mỗi lần chỉ chuyển cờ giữa đúng hai dòng cùng khóa kinh tế; không xóa dòng nào, không đụng dòng khác.
-- 2) Mã băm lô bản 2: tính lại từ chính nội dung từng dòng stage (mã, chỉ tiêu, kỳ, phạm vi, giá trị, đơn vị, nguồn, ...) mỗi lần
--    xem, duyệt và áp; không dựa vào cột content_sha256 ghi sẵn. Chỉ cho lô đăng ký từ nay (hash_version 2). Lô đã có giữ bản 1
--    (MBB_FS_Q3_2026_HOSE_v001 đã áp, mã băm 20fd16e0… không đổi) và vẫn hoàn tác được.
-- 3) Truy vết (phần không cần cột mới): khi áp, chép content_sha256 của dòng stage sang dòng kho chính; bổ sung content_sha256
--    cho 36 dòng đã áp của lô MBB (chỉ điền cột đang trống, không đổi gì khác).
--    Cột mới fs_doc_id (khóa ngoại tới sổ tài liệu lib_fs_documents): Founder đồng ý thêm (thẻ quyết định 23/12/2026 11:29 VN).
--    Khi áp, chép mã tài liệu của lô; bổ sung cho 36 dòng đã áp (doc 3, BCTC hợp nhất quý III/2026 MBB bản HOSE).

alter table invstock.lib_observations add column if not exists fs_doc_id bigint references invstock.lib_fs_documents(doc_id);
create index if not exists lib_observations_fs_doc_id on invstock.lib_observations (fs_doc_id) where fs_doc_id is not null;

-- ---------- Chốt chặn dòng BATCH: cho phép đúng hai loại cập nhật có ngữ cảnh ----------
create or replace function invstock.lib_obs_batch_guard() returns trigger language plpgsql set search_path to 'invstock', 'public' as $f$
declare ctx text := coalesce(current_setting('invstock.batch_ctx', true), '');
  pctx text := coalesce(current_setting('invstock.pref_ctx', true), '');
  tctx text := coalesce(current_setting('invstock.trace_ctx', true), '');
  keep jsonb;
begin
  if tg_op = 'DELETE' then
    if old.source_vintage like 'BATCH:%' and ctx = '' then raise exception 'batch_guard: batch rows are removed only by lib_write_batch_rollback' using errcode = 'P0001'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' and new.source_vintage like 'BATCH:%' and ctx = '' then raise exception 'batch_guard: batch rows are written only by lib_write_batch_apply' using errcode = 'P0001'; end if;
  if tg_op = 'UPDATE' and (old.source_vintage like 'BATCH:%' or new.source_vintage like 'BATCH:%') then
    -- Đổi ưu tiên đã được Founder duyệt (lib_pref_change_apply/revert): chỉ trạng thái duyệt và cờ ưu tiên.
    if pctx <> '' and pctx = old.obs_id::text then
      -- dims_key là cột sinh từ dims (trong trigger BEFORE nó chưa được tính lại), đã so qua dims nên bỏ khỏi phép so.
      keep := '["status","reviewed_by","reviewed_at","review_note","is_preferred","preferred_reason","dims_key"]'::jsonb;
      if (to_jsonb(new) - array(select jsonb_array_elements_text(keep))) = (to_jsonb(old) - array(select jsonb_array_elements_text(keep))) then return new; end if;
    end if;
    -- Truy vết: chỉ điền cột truy vết đang trống.
    if tctx = 'on' and old.content_sha256 is null and old.fs_doc_id is null
       and (to_jsonb(new) - 'content_sha256' - 'fs_doc_id' - 'dims_key') = (to_jsonb(old) - 'content_sha256' - 'fs_doc_id' - 'dims_key') then return new; end if;
    raise exception 'batch_guard: batch rows are immutable (needs a separately approved decision)' using errcode = 'P0001';
  end if;
  return new;
end $f$;

-- ---------- 1) Đổi dòng ưu tiên qua Founder ----------
create table if not exists invstock.lib_preference_changes (
  change_id bigserial primary key,
  ticker text not null, metric_id text not null, period_type text not null, period_start date, period_end date not null,
  -- Không đặt khóa ngoại: lô vẫn phải hoàn tác được; ảnh chụp hai dòng giữ lại trong from_snapshot/to_snapshot.
  from_obs uuid not null,
  to_obs uuid not null,
  from_snapshot jsonb not null, to_snapshot jsonb not null,
  reason text not null check (length(btrim(reason)) > 0),
  proposed_by text not null, proposed_at timestamptz not null default now(),
  status text not null default 'proposed' check (status in ('proposed', 'applied', 'reverted', 'withdrawn')),
  approved_by uuid, approved_at timestamptz, approval_reason text,
  reverted_by uuid, reverted_at timestamptz, revert_reason text,
  check (from_obs <> to_obs),
  check (status <> 'applied' or (approved_by is not null and approval_reason is not null))
);
create unique index if not exists lib_preference_changes_open on invstock.lib_preference_changes (to_obs) where status in ('proposed', 'applied');
alter table invstock.lib_preference_changes enable row level security;
revoke all on invstock.lib_preference_changes from anon, authenticated;
grant select, insert, update on invstock.lib_preference_changes to service_role;
grant usage, select on sequence invstock.lib_preference_changes_change_id_seq to service_role;

create or replace function invstock.lib_pref_change_snapshot(p_obs uuid) returns jsonb language sql stable set search_path to 'invstock', 'public' as $f$
  select jsonb_build_object('obs_id', obs_id, 'value', value, 'unit', unit, 'scope', scope, 'status', status, 'is_preferred', is_preferred,
    'source_vintage', source_vintage, 'source_locator', source_locator, 'reviewed_by', reviewed_by, 'reviewed_at', reviewed_at,
    'review_note', review_note, 'preferred_reason', preferred_reason, 'definition_version', definition_version, 'dims_key', dims_key)
  from lib_observations where obs_id = p_obs;
$f$;

create or replace function invstock.lib_pref_change_propose(p_from uuid, p_to uuid, p_reason text, p_proposed_by text) returns jsonb
language plpgsql set search_path to 'invstock', 'public' as $f$
declare f lib_observations; t lib_observations; id bigint;
begin
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required' using errcode = 'P0001'; end if;
  select * into f from lib_observations where obs_id = p_from;
  select * into t from lib_observations where obs_id = p_to;
  if f.obs_id is null or t.obs_id is null then raise exception 'obs_not_found' using errcode = 'P0001'; end if;
  if not f.is_preferred then raise exception 'from_not_preferred' using errcode = 'P0001'; end if;
  if t.is_preferred or t.status = 'rejected' then raise exception 'to_not_eligible' using errcode = 'P0001'; end if;
  if t.source_vintage like 'NORM:%' then raise exception 'to_is_normalized_row' using errcode = 'P0001'; end if;
  if (f.ticker, f.metric_id, f.period_type, coalesce(f.period_start, '0001-01-01'), f.period_end, f.scope, f.definition_version, f.unit)
     is distinct from (t.ticker, t.metric_id, t.period_type, coalesce(t.period_start, '0001-01-01'), t.period_end, t.scope, t.definition_version, t.unit) then
    raise exception 'different_economic_key' using errcode = 'P0001'; end if;
  insert into lib_preference_changes (ticker, metric_id, period_type, period_start, period_end, from_obs, to_obs, from_snapshot, to_snapshot, reason, proposed_by)
  values (f.ticker, f.metric_id, f.period_type, f.period_start, f.period_end, p_from, p_to, lib_pref_change_snapshot(p_from), lib_pref_change_snapshot(p_to), p_reason, p_proposed_by)
  returning change_id into id;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('observation', 'PREF_CHANGE_' || id, 'pref_change_propose', null, lib_pref_change_snapshot(p_from), jsonb_build_object('to', lib_pref_change_snapshot(p_to), 'reason', p_reason, 'by', p_proposed_by));
  return jsonb_build_object('change_id', id, 'status', 'proposed');
end $f$;

create or replace function invstock.lib_pref_change_apply(p_change bigint, p_actor uuid, p_reason text) returns jsonb
language plpgsql set search_path to 'invstock', 'public' as $f$
declare c lib_preference_changes; n_before int; n_after int;
begin
  perform lib_write_batch_founder(p_actor);
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required' using errcode = 'P0001'; end if;
  select * into c from lib_preference_changes where change_id = p_change for update;
  if not found then raise exception 'change_not_found' using errcode = 'P0001'; end if;
  if c.status <> 'proposed' then raise exception 'change_not_proposed' using errcode = 'P0001'; end if;
  -- Hai dòng phải còn đúng như lúc đề xuất (giá trị, trạng thái, cờ).
  if (lib_pref_change_snapshot(c.from_obs) - 'reviewed_at') is distinct from (c.from_snapshot - 'reviewed_at')
     or (lib_pref_change_snapshot(c.to_obs) - 'reviewed_at') is distinct from (c.to_snapshot - 'reviewed_at') then
    raise exception 'rows_changed_since_proposal' using errcode = 'P0001'; end if;
  select count(*) into n_before from lib_observations where is_preferred;
  perform set_config('invstock.pref_ctx', c.from_obs::text, true);
  update lib_observations set is_preferred = false where obs_id = c.from_obs;
  perform set_config('invstock.pref_ctx', c.to_obs::text, true);
  update lib_observations set status = 'verified', reviewed_by = p_actor, reviewed_at = now(), is_preferred = true,
    review_note = 'Founder duyệt đổi ưu tiên #' || p_change || ': ' || p_reason, preferred_reason = p_reason
   where obs_id = c.to_obs;
  perform set_config('invstock.pref_ctx', '', true);
  select count(*) into n_after from lib_observations where is_preferred;
  if n_after <> n_before then raise exception 'preferred_count_changed' using errcode = 'P0001'; end if;
  update lib_preference_changes set status = 'applied', approved_by = p_actor, approved_at = now(), approval_reason = p_reason where change_id = p_change;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('observation', 'PREF_CHANGE_' || p_change, 'pref_change_apply', p_actor,
    jsonb_build_object('from', c.from_snapshot, 'to', c.to_snapshot),
    jsonb_build_object('from', lib_pref_change_snapshot(c.from_obs), 'to', lib_pref_change_snapshot(c.to_obs), 'reason', p_reason, 'preferred_count', n_after));
  return jsonb_build_object('status', 'applied', 'change_id', p_change, 'preferred_count', n_after);
end $f$;

-- Hoàn tác: trả hai dòng về đúng trạng thái lúc đề xuất.
create or replace function invstock.lib_pref_change_revert(p_change bigint, p_actor uuid, p_reason text) returns jsonb
language plpgsql set search_path to 'invstock', 'public' as $f$
declare c lib_preference_changes; t jsonb;
begin
  perform lib_write_batch_founder(p_actor);
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required' using errcode = 'P0001'; end if;
  select * into c from lib_preference_changes where change_id = p_change for update;
  if not found then raise exception 'change_not_found' using errcode = 'P0001'; end if;
  if c.status <> 'applied' then raise exception 'change_not_applied' using errcode = 'P0001'; end if;
  t := c.to_snapshot;
  perform set_config('invstock.pref_ctx', c.to_obs::text, true);
  update lib_observations set is_preferred = false, status = t->>'status', reviewed_by = (t->>'reviewed_by')::uuid, reviewed_at = (t->>'reviewed_at')::timestamptz,
    review_note = t->>'review_note', preferred_reason = t->>'preferred_reason' where obs_id = c.to_obs;
  perform set_config('invstock.pref_ctx', c.from_obs::text, true);
  update lib_observations set is_preferred = true where obs_id = c.from_obs;
  perform set_config('invstock.pref_ctx', '', true);
  update lib_preference_changes set status = 'reverted', reverted_by = p_actor, reverted_at = now(), revert_reason = p_reason where change_id = p_change;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('observation', 'PREF_CHANGE_' || p_change, 'pref_change_revert', p_actor, null,
    jsonb_build_object('from', lib_pref_change_snapshot(c.from_obs), 'to', lib_pref_change_snapshot(c.to_obs), 'reason', p_reason));
  return jsonb_build_object('status', 'reverted', 'change_id', p_change);
end $f$;

create or replace function invstock.lib_pref_change_list() returns jsonb language sql stable set search_path to 'invstock', 'public' as $f$
  select coalesce(jsonb_agg(jsonb_build_object('change_id', c.change_id, 'ticker', c.ticker, 'metric_id', c.metric_id, 'period_type', c.period_type,
    'period_start', c.period_start, 'period_end', c.period_end, 'reason', c.reason, 'proposed_by', c.proposed_by, 'proposed_at', c.proposed_at,
    'status', c.status, 'approved_at', c.approved_at, 'approval_reason', c.approval_reason, 'reverted_at', c.reverted_at, 'revert_reason', c.revert_reason,
    'from', lib_pref_change_snapshot(c.from_obs), 'to', lib_pref_change_snapshot(c.to_obs)) order by c.change_id desc), '[]'::jsonb)
  from lib_preference_changes c;
$f$;

-- Hoàn tác lô: nếu một dòng của lô đang là dòng ưu tiên nhờ lần đổi ưu tiên đã áp, phải hoàn tác lần đổi đó trước.
create or replace function invstock.lib_write_batch_rollback(p_batch text, p_reason text, p_actor uuid) returns jsonb
language plpgsql set search_path to 'invstock', 'public', 'extensions' as $f$
declare b lib_write_batches; n int;
begin
  perform lib_write_batch_founder(p_actor);
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required' using errcode = 'P0001'; end if;
  select * into b from lib_write_batches where batch_key = p_batch for update;
  if not found then raise exception 'batch_not_registered' using errcode = 'P0001'; end if;
  if b.status <> 'applied' then raise exception 'batch_not_applied' using errcode = 'P0001'; end if;
  if exists (select 1 from lib_preference_changes c join lib_write_batch_rows w on w.obs_id in (c.to_obs, c.from_obs)
              where w.batch_key = p_batch and c.status = 'applied') then
    raise exception 'revert_preference_change_first' using errcode = 'P0001'; end if;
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

-- ---------- 2) Mã băm lô bản 2 ----------
alter table invstock.lib_write_batches add column if not exists hash_version int not null default 1;
alter table invstock.lib_write_batches alter column hash_version set default 2;
do $$ begin
  if exists (select 1 from invstock.lib_write_batches where hash_version <> 1) then raise exception 'unexpected hash_version'; end if;
end $$;

-- Mã băm một dòng tính trên nội dung (không dùng content_sha256 ghi sẵn).
create or replace function invstock.lib_write_batch_row_hash(s invstock.lib_observations_stage) returns text language sql immutable set search_path to 'invstock', 'public', 'extensions' as $f$
  select encode(digest(convert_to(jsonb_build_object(
    'ticker', s.ticker, 'metric_id', s.metric_id, 'period_type', s.period_type, 'period_start', s.period_start, 'period_end', s.period_end,
    'scope', s.scope, 'definition_version', s.definition_version, 'value', s.value, 'unit', s.unit, 'missing_reason', s.missing_reason,
    'dims', s.dims, 'nature', s.nature, 'origin', s.origin, 'source_locator', s.source_locator, 'source_ids', to_jsonb(s.source_ids),
    'source_disclosed_on', s.source_disclosed_on, 'source_obs_id', s.source_obs_id, 'lineage', s.lineage)::text, 'UTF8'), 'sha256'), 'hex');
$f$;

drop function if exists invstock.lib_write_batch_sha(text);
create or replace function invstock.lib_write_batch_sha(p_batch text, p_version int default null) returns jsonb language plpgsql stable set search_path to 'invstock', 'public', 'extensions' as $f$
declare v int := coalesce(p_version, (select hash_version from lib_write_batches where batch_key = p_batch), 2); r jsonb;
begin
  if v = 1 then
    select jsonb_build_object('rows', count(*), 'hash_version', 1, 'sha256', encode(digest(convert_to(coalesce(string_agg(content_sha256, '' order by source_obs_id), ''), 'UTF8'), 'sha256'), 'hex'))
      into r from lib_observations_stage where stage_batch = p_batch;
  else
    select jsonb_build_object('rows', count(*), 'hash_version', 2, 'sha256', encode(digest(convert_to(coalesce(string_agg(lib_write_batch_row_hash(st), '' order by st.source_obs_id), ''), 'UTF8'), 'sha256'), 'hex'))
      into r from lib_observations_stage st where st.stage_batch = p_batch;
  end if;
  return r;
end $f$;

create or replace function invstock.lib_write_batch_register(p_batch text, p_source text, p_fs_doc_id bigint default null) returns jsonb
language plpgsql set search_path to 'invstock', 'public', 'extensions' as $f$
declare h jsonb := lib_write_batch_sha(p_batch, 2); t text;
begin
  if (h->>'rows')::int = 0 then raise exception 'batch_empty' using errcode = 'P0001'; end if;
  select min(ticker) into t from lib_observations_stage where stage_batch = p_batch having count(distinct ticker) = 1;
  insert into lib_write_batches (batch_key, source, ticker, fs_doc_id, registered_rows_sha256, registered_row_count, hash_version)
  values (p_batch, p_source, t, p_fs_doc_id, h->>'sha256', (h->>'rows')::int, 2);
  insert into lib_registry_log (object, object_id, action, actor, before, after) values ('batch', p_batch, 'write_batch_register', null, null, h);
  return h;
end $f$;

-- Áp: như reg_20, thêm chép content_sha256 của dòng stage. Mã băm vẫn kiểm qua preview (bản 2 tính lại từ nội dung).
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
      dims, source_vintage, is_preferred, origin, nature, status, source_locator, source_obs_id, source_disclosed_on, created_by, method, lineage, content_sha256, fs_doc_id)
    values (r.ticker, coalesce(r.exchange, 'HOSE'), r.metric_id, r.period_type, r.period_start, r.period_end, r.scope, r.definition_version, r.value, r.unit, r.missing_reason,
      r.dims, 'BATCH:' || p_batch, false, r.origin, r.nature, 'candidate', r.source_locator, r.source_obs_id, r.source_disclosed_on, 'batch:' || p_batch, 'write_batch', r.lineage, r.content_sha256, b.fs_doc_id)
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
    jsonb_build_object('lib_observations', after_n, 'inserted', n, 'registry_version', reg->'version', 'hash_version', b.hash_version, 'obs_md5_for_selftest_pr', md,
      'note', 'Cập nhật hằng số tự kiểm B35-07 (số dòng, mã băm kho chính) trong PR đi cùng lần áp này.'));
  return jsonb_build_object('status', 'applied', 'inserted', n, 'lib_observations', after_n);
end $f$;

revoke all on function invstock.lib_write_batch_sha(text, int), invstock.lib_write_batch_row_hash(invstock.lib_observations_stage),
  invstock.lib_pref_change_snapshot(uuid), invstock.lib_pref_change_propose(uuid, uuid, text, text), invstock.lib_pref_change_apply(bigint, uuid, text),
  invstock.lib_pref_change_revert(bigint, uuid, text), invstock.lib_pref_change_list() from public, anon, authenticated;
grant execute on function invstock.lib_write_batch_sha(text, int), invstock.lib_write_batch_row_hash(invstock.lib_observations_stage),
  invstock.lib_pref_change_snapshot(uuid), invstock.lib_pref_change_propose(uuid, uuid, text, text), invstock.lib_pref_change_apply(bigint, uuid, text),
  invstock.lib_pref_change_revert(bigint, uuid, text), invstock.lib_pref_change_list() to service_role;

-- Lô đã có vẫn khớp mã băm bản 1 lúc đăng ký.
do $$ declare b record; begin
  for b in select * from invstock.lib_write_batches loop
    if b.status <> 'rolled_back' and invstock.lib_write_batch_sha(b.batch_key)->>'sha256' <> b.registered_rows_sha256 then raise exception 'v1 sha drift %', b.batch_key; end if;
  end loop;
end $$;

-- ---------- 3) Truy vết: bổ sung content_sha256 cho 36 dòng đã áp (chỉ điền ô trống) ----------
do $$ declare n int; begin
  perform set_config('invstock.trace_ctx', 'on', true);
  update invstock.lib_observations o set content_sha256 = st.content_sha256, fs_doc_id = b.fs_doc_id
    from invstock.lib_write_batch_rows w join invstock.lib_write_batches b using (batch_key)
      join invstock.lib_observations_stage st on st.stage_batch = w.batch_key and st.source_obs_id = w.source_obs_id
   where w.obs_id = o.obs_id and b.status = 'applied' and o.content_sha256 is null and o.fs_doc_id is null
     and st.content_sha256 is not null and b.fs_doc_id is not null;
  get diagnostics n = row_count;
  perform set_config('invstock.trace_ctx', '', true);
  if n <> (select count(*) from invstock.lib_write_batch_rows w join invstock.lib_write_batches b using (batch_key) where b.status = 'applied') then
    raise exception 'trace backfill count %', n; end if;
  insert into invstock.lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', 'MBB_FS_Q3_2026_HOSE_v001', 'trace_backfill', null, null, jsonb_build_object('rows', n, 'columns', '["content_sha256","fs_doc_id"]'::jsonb, 'note', 'Lệnh Founder 23/12 bước 4 mục 3; chỉ điền hai cột truy vết đang trống.'));
end $$;
