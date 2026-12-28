-- reg_57 (28/12/2026, lệnh Founder 22, tin cmsg_016tfZrLx9ezjKtULUQ4yNeu138iHMPCT3UtC6supDfyJS). Hai việc chuẩn bị cho lô V007_SUPPLEMENT_Q3_2026_v001.
-- A) Tự kiểm W1 DB09 sau khi Founder duyệt v007 (28/12 03:29 UTC): v007 là bản đã duyệt đầu tiên ghi CORP_ASSETS ở trạng thái active (CORP_ASSETS bật khi duyệt v006,
--    nhưng thân v006 dựng trước lúc bật nên ghi draft). Ca 'no_release' của DB09 giả định chưa bản duyệt nào có CORP_ASSETS active nên nay hỏng (W1 18/19, B35 10/11).
--    Sửa: ca đó so với thực tế (cổng mở đúng khi và chỉ khi có bản duyệt ghi mã active), và thêm kiểm 10 ánh xạ bị chặn vẫn nhận lý do
--    no_approved_release_with_metric_active khi không mô phỏng, để vẫn thử nhánh "chưa có bản phát hành". Ba trong 10 ánh xạ bị chặn trỏ tới BANK_CIR,
--    BANK_PROVISION_USED (active từ v007): vẫn phải bị chặn, chấp nhận lý do khác metric_status:draft cho mã bật qua đề xuất đã duyệt.
-- B) fs_doc_id theo từng dòng stage (lô bổ sung gồm dòng của 5 tài liệu): cột lib_observations_stage.fs_doc_id; lib_registry_stage_batch đọc fs_doc_id;
--    lib_write_batch_row_hash chỉ thêm fs_doc_id khi có (mã băm mọi dòng cũ không đổi); lib_write_batch_apply dùng coalesce(dòng, lô).
-- Quay lại: 20261228_reg_57_selftest_after_v007_and_row_doc_down.sql.
set search_path = invstock, public, extensions;

do $pre$
begin
  if (select approval_status from lib_registry_exports where version = 7 and approval_status <> 'superseded') <> 'approved' then raise exception 'reg_57: v007 chưa duyệt, dừng'; end if;
  if md5(pg_get_functiondef('lib_registry_w1_selftest()'::regprocedure)) <> 'd5d0ae66802f31bd2fcd928167c79443'
     or md5(pg_get_functiondef('lib_registry_stage_batch(text,jsonb,text,boolean)'::regprocedure)) <> 'bea0e9d08a4ad28c321fb19d66083300'
     or md5(pg_get_functiondef('lib_write_batch_row_hash(lib_observations_stage)'::regprocedure)) <> '7ee116c955879a70a31dc3f98dd8f815'
     or md5(pg_get_functiondef('lib_write_batch_apply(text,uuid)'::regprocedure)) <> '48924d43a1dff7eecf14c0a8172a4b62'
  then raise exception 'reg_57: thân hàm khác bản đã kiểm, dừng'; end if;
end $pre$;

create temp table reg57_hash_before on commit drop as select batch_key, (lib_write_batch_sha(batch_key, 2))->>'sha256' sha from lib_write_batches;

insert into lib_registry_fn_backup (backup_key, fn, def)
select 'reg_57', f, pg_get_functiondef(f::regprocedure) from unnest(array['lib_registry_w1_selftest()', 'lib_registry_stage_batch(text,jsonb,text,boolean)',
  'lib_write_batch_apply(text,uuid)']) f
on conflict do nothing;

-- A) DB09
do $a$
declare d text; d2 text;
  old1 text := $o$and (y->'all_true_simulated'->>'allowed')::boolean and not (y->'no_release'->>'allowed')::boolean and not (y->'obs_invalid'->>'allowed')::boolean$o$;
  new1 text := $n$and (y->'all_true_simulated'->>'allowed')::boolean
          and (y->'no_release'->>'allowed')::boolean = exists (select 1 from lib_registry_exports e, jsonb_array_elements(e.body->'metrics') m
                where e.approval_status = 'approved' and m->>'metric_id' = 'CORP_ASSETS' and m->>'status' = 'active')
          and not exists (select 1 from lib_metric_aliases a2 where a2.ticker = 'MBB' and a2.status <> 'retired'
                and a2.legacy_key in ('MBB-2248a8f48ad1','MBB-2bbcdb7f934d','MBB-75a53cccc87e','MBB-7b877bcbfa3f','MBB-a0dbdc6cc3bf','MBB-b6e1e8b8dc2c','MBB-ba0e553b9381','MBB-daf0617bbdb4','MBB-f5c8da553712','MBB-f75a48f8d1ca')
                and not (lib_registry_import_gate(a2.alias_id, null, false)->'reasons' ? 'no_approved_release_with_metric_active'))
          and not (y->'obs_invalid'->>'allowed')::boolean$n$;
  -- 3 trong 10 ánh xạ (MBB-a0dbdc6cc3bf, MBB-ba0e553b9381 → BANK_PROVISION_USED; MBB-f5c8da553712 → BANK_CIR) nay trỏ tới mã active do duyệt v007:
  -- vẫn phải bị chặn, nhưng lý do không còn là metric_status:draft.
  old2 text := $o$where (e->'gate'->>'allowed')::boolean or not (e->'gate'->'reasons' ? 'metric_status:draft'))$o$;
  new2 text := $n$where (e->'gate'->>'allowed')::boolean or not (e->'gate'->'reasons' ? 'metric_status:draft'
                or e->>'target' in (select unnest(p.activate_ids) from lib_registry_proposals p where p.status = 'approved')))$n$;
begin
  d := pg_get_functiondef('lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, old1, ''))) / length(old1) <> 1 then raise exception 'reg_57: không thấy đúng một cụm DB09, dừng'; end if;
  d2 := replace(d, old1, new1);
  if (length(d2) - length(replace(d2, old2, ''))) / length(old2) <> 1 then raise exception 'reg_57: không thấy đúng một cụm DB09 (10 ánh xạ), dừng'; end if;
  d2 := replace(d2, old2, new2);
  execute d2;
end $a$;

-- B) fs_doc_id theo dòng
alter table lib_observations_stage add column if not exists fs_doc_id bigint references lib_fs_documents (doc_id);

do $b$
declare d text; d2 text;
begin
  d := pg_get_functiondef('lib_registry_stage_batch(text,jsonb,text,boolean)'::regprocedure);
  d2 := replace(replace(d,
    $o$source_obs_id, content_sha256, source_disclosed_on, stage_batch, created_by, lineage)$o$,
    $n$source_obs_id, content_sha256, source_disclosed_on, stage_batch, created_by, lineage, fs_doc_id)$n$),
    $o$case when jsonb_typeof(o->'lineage') = 'object' then o->'lineage' end);$o$,
    $n$case when jsonb_typeof(o->'lineage') = 'object' then o->'lineage' end, nullif(o->>'fs_doc_id','')::bigint);$n$);
  if d2 = d or (length(d2) - length(d)) <> length(', fs_doc_id') + length(', nullif(o->>''fs_doc_id'','''')::bigint') then raise exception 'reg_57: sửa stage_batch không đúng, dừng'; end if;
  execute d2;

  d := pg_get_functiondef('lib_write_batch_apply(text,uuid)'::regprocedure);
  d2 := replace(d, $o$r.lineage, r.content_sha256, b.fs_doc_id)$o$, $n$r.lineage, r.content_sha256, coalesce(r.fs_doc_id, b.fs_doc_id))$n$);
  if d2 = d then raise exception 'reg_57: sửa apply không đúng, dừng'; end if;
  execute d2;
end $b$;

create or replace function lib_write_batch_row_hash(s lib_observations_stage)
 returns text language sql immutable set search_path to 'invstock', 'public', 'extensions'
as $function$
  select encode(digest(convert_to((jsonb_build_object(
    'ticker', s.ticker, 'metric_id', s.metric_id, 'period_type', s.period_type, 'period_start', s.period_start, 'period_end', s.period_end,
    'scope', s.scope, 'definition_version', s.definition_version, 'value', s.value, 'unit', s.unit, 'missing_reason', s.missing_reason,
    'dims', s.dims, 'nature', s.nature, 'origin', s.origin, 'source_locator', s.source_locator, 'source_ids', to_jsonb(s.source_ids),
    'source_disclosed_on', s.source_disclosed_on, 'source_obs_id', s.source_obs_id, 'lineage', s.lineage)
    || case when s.fs_doc_id is not null then jsonb_build_object('fs_doc_id', s.fs_doc_id) else '{}'::jsonb end)::text, 'UTF8'), 'sha256'), 'hex');
$function$;

do $chk$
begin
  if exists (select 1 from reg57_hash_before h where h.sha is distinct from (lib_write_batch_sha(h.batch_key, 2))->>'sha256') then raise exception 'reg_57: mã băm lô cũ bị đổi, dừng'; end if;
  if (lib_registry_w1_selftest()->>'passed')::int <> 19 or (lib_registry_b35_selftest()->>'passed')::int <> 11 then
    raise exception 'reg_57: W1 % / B35 %', lib_registry_w1_selftest()->>'passed', lib_registry_b35_selftest()->>'passed'; end if;
  if (select count(*) from lib_observations) <> 320 or (select count(*) from lib_observations where is_preferred) <> 179
     or (select md5(string_agg(obs_id::text||coalesce(value::text,'')||status||is_preferred::text||coalesce(period_start::text,'')||period_end::text, ',' order by obs_id)) from lib_observations) <> 'a1b2128e0fdfee92b006238aadc340ad'
     or (select count(*) from lib_metric_defs where status = 'active') <> 57 then raise exception 'reg_57: bất biến không giữ'; end if;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'W1_DB09', 'selftest_update_after_v007_approval', null, jsonb_build_object('w1', 18, 'b35', 10),
    jsonb_build_object('w1', 19, 'b35', 11, 'reason', 'v007 là bản duyệt đầu tiên ghi CORP_ASSETS active; ca no_release so với thực tế, thêm kiểm 10 ánh xạ chặn khi không mô phỏng; 3 ánh xạ tới BANK_CIR/BANK_PROVISION_USED (active từ v007) vẫn bị chặn nhưng không còn lý do draft',
      'row_level_fs_doc_id', true, 'founder_ref', 'cmsg_016tfZrLx9ezjKtULUQ4yNeu138iHMPCT3UtC6supDfyJS'));
end $chk$;
