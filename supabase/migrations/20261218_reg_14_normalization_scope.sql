-- reg_14 (18/12): chuẩn hóa quan sát cũ theo phạm vi khóa hash + đợt stage có phạm vi.
-- Founder duyệt 18/12 17:05 VN: xây migration, hoàn thiện hàm Số liệu, kiểm thử tách biệt. CHƯA duyệt bước ghi chính thức.
-- Migration này chỉ tạo bảng/hàm/trigger. KHÔNG thêm quan sát, KHÔNG đổi ưu tiên, KHÔNG đụng 64 quan sát cũ, 5 quan sát DB17, Registry v004.
-- Nội dung phạm vi (scope_text) chỉ nạp vào DB bằng lệnh riêng, không lưu trong repo công khai. Phạm vi mới nạp ở trạng thái draft;
-- chỉ ghi được sau khi gắn phê duyệt của Founder (approval có message id + đúng scope_sha256).
-- Rollback: 20261218_reg_14_down.sql.
set search_path = invstock, public, extensions;

-- 1) Phạm vi (chuẩn hóa hoặc stage): bytes nguyên văn + SHA-256, bất biến; vòng đời draft → approved → executed → rolled_back.
create table if not exists lib_registry_norm_scopes (
  scope_key text primary key,
  kind text not null check (kind in ('NORMALIZE','STAGE')),
  scope_sha256 text not null check (scope_sha256 ~ '^[0-9a-f]{64}$'),
  scope_text text not null,
  registry_version integer not null,
  registry_sha256 text not null,
  approval jsonb not null default '{}'::jsonb,
  status text not null default 'draft' check (status in ('draft','approved','executed','rolled_back','revoked')),
  max_executions integer not null default 1 check (max_executions = 1),
  executions integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table lib_registry_norm_scopes enable row level security;
revoke all on lib_registry_norm_scopes from anon, authenticated;
grant all on lib_registry_norm_scopes to service_role;

create or replace function invstock.lib_registry_norm_scope_guard() returns trigger language plpgsql set search_path = invstock, public, extensions as $$
begin
  if tg_op = 'DELETE' then
    if old.status in ('approved','executed','rolled_back') then raise exception 'norm_scope: cannot delete % scope', old.status using errcode = 'P0001'; end if;
    return old;
  end if;
  if encode(digest(convert_to(new.scope_text,'UTF8'),'sha256'),'hex') <> new.scope_sha256 then raise exception 'norm_scope: sha256 mismatch' using errcode = 'P0001'; end if;
  if (new.scope_text::jsonb)->>'scope_key' is distinct from new.scope_key or (new.scope_text::jsonb)->>'kind' is distinct from new.kind then
    raise exception 'norm_scope: scope_key/kind must match scope_text' using errcode = 'P0001'; end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' or new.approval <> '{}'::jsonb or new.executions <> 0 then raise exception 'norm_scope: new scope must be draft, unapproved' using errcode = 'P0001'; end if;
  else
    if new.scope_text <> old.scope_text or new.scope_sha256 <> old.scope_sha256 or new.registry_sha256 <> old.registry_sha256
       or new.registry_version <> old.registry_version or new.kind <> old.kind or new.max_executions <> old.max_executions then
      raise exception 'norm_scope: immutable fields' using errcode = 'P0001'; end if;
    if new.status <> old.status and not ((old.status, new.status) in (('draft','approved'),('draft','revoked'),('approved','revoked'),('approved','executed'),('executed','rolled_back'))) then
      raise exception 'norm_scope: transition %→% not allowed', old.status, new.status using errcode = 'P0001'; end if;
    if new.approval <> old.approval then
      if old.approval <> '{}'::jsonb or not (old.status = 'draft' and new.status = 'approved') then raise exception 'norm_scope: approval set once, together with draft→approved' using errcode = 'P0001'; end if;
    end if;
    if new.status = 'approved' and old.status = 'draft' then
      if coalesce(new.approval->>'founder_message_id','') !~ '^cmsg_[A-Za-z0-9]+$' or new.approval->>'scope_sha256' is distinct from new.scope_sha256
         or coalesce(btrim(new.approval->>'approved_text'),'') = '' then
        raise exception 'norm_scope: approval needs founder_message_id, approved_text and the exact scope_sha256' using errcode = 'P0001'; end if;
    end if;
    if new.executions <> old.executions and not (new.executions = old.executions + 1 and old.status = 'approved' and new.status = 'executed') then
      raise exception 'norm_scope: executions only via execute' using errcode = 'P0001'; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists lib_registry_norm_scope_guard on lib_registry_norm_scopes;
create trigger lib_registry_norm_scope_guard before insert or update or delete on lib_registry_norm_scopes for each row execute function invstock.lib_registry_norm_scope_guard();

-- 2) Quan hệ dòng chuẩn hóa ↔ dòng cũ, kèm điều kiện sử dụng. Chỉ thêm; xóa chỉ trong hàm hoàn tác.
create table if not exists lib_observation_relations (
  relation_id bigserial primary key,
  scope_key text not null references lib_registry_norm_scopes(scope_key),
  new_obs_id uuid not null references lib_observations(obs_id) on delete cascade,
  legacy_obs_id uuid not null references lib_observations(obs_id),
  relation text not null check (relation in ('NORMALIZED_REPRESENTATION_OF','PRECISION_OF','RECALCULATED_FROM_SAME_INPUTS','EXTERNAL_SOURCE')),
  usage_restriction text not null check (usage_restriction in ('NONE','STANDALONE_ONLY','EXTERNAL_TTM_ONLY')),
  source_key text not null,
  row_digest text not null,
  created_at timestamptz not null default now(),
  unique (scope_key, legacy_obs_id),
  unique (new_obs_id)
);
alter table lib_observation_relations enable row level security;
revoke all on lib_observation_relations from anon, authenticated;
grant all on lib_observation_relations to service_role;

create or replace function invstock.lib_observation_relations_guard() returns trigger language plpgsql set search_path = invstock, public as $$
begin
  if tg_op = 'UPDATE' then raise exception 'observation_relation: append-only' using errcode = 'P0001'; end if;
  if coalesce(current_setting('invstock.norm_ctx', true), '') = '' then raise exception 'observation_relation: write only via lib_registry_norm_execute/rollback' using errcode = 'P0001'; end if;
  return coalesce(new, old);
end $$;
drop trigger if exists lib_observation_relations_guard on lib_observation_relations;
create trigger lib_observation_relations_guard before insert or update or delete on lib_observation_relations for each row execute function invstock.lib_observation_relations_guard();

-- 3) Canh lib_observations:
--    a) dòng chuẩn hóa (source_vintage 'NORM:%') chỉ tạo/xóa trong hàm; không sửa giá trị, trạng thái, ưu tiên, dims, nguồn.
--    b) quy tắc ưu tiên theo bản chất kinh tế: mỗi (mã, chỉ tiêu, loại kỳ, ngày bắt đầu, ngày kết thúc, phiên bản định nghĩa)
--       có tối đa 1 dòng ưu tiên, bất kể scope, dims, vintage hay nguồn. Dòng có điều kiện sử dụng hạn chế hoặc dòng chuẩn hóa
--       chưa có quyết định ưu tiên riêng thì không được ưu tiên.
create or replace function invstock.lib_obs_norm_guard() returns trigger language plpgsql set search_path = invstock, public as $$
declare ctx text := coalesce(current_setting('invstock.norm_ctx', true), ''); k text; n int;
begin
  if tg_op = 'DELETE' then
    if old.source_vintage like 'NORM:%' and ctx = '' then raise exception 'norm_guard: normalized rows are removed only by lib_registry_norm_rollback' using errcode = 'P0001'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' and new.source_vintage like 'NORM:%' and ctx = '' then raise exception 'norm_guard: normalized rows are written only by lib_registry_norm_execute' using errcode = 'P0001'; end if;
  if tg_op = 'UPDATE' and (old.source_vintage like 'NORM:%' or new.source_vintage like 'NORM:%')
     and (new.source_vintage, new.value, new.status, new.is_preferred, new.dims, new.scope, new.unit, new.source_locator, new.metric_id, new.period_type, new.period_start, new.period_end, new.ticker)
         is distinct from (old.source_vintage, old.value, old.status, old.is_preferred, old.dims, old.scope, old.unit, old.source_locator, old.metric_id, old.period_type, old.period_start, old.period_end, old.ticker) then
    raise exception 'norm_guard: normalized rows are immutable (needs a separately approved decision)' using errcode = 'P0001';
  end if;
  if new.is_preferred and new.status <> 'rejected' then
    if new.source_vintage like 'NORM:%' then raise exception 'norm_guard: normalized row cannot be preferred without a separate preference decision' using errcode = 'P0001'; end if;
    if exists (select 1 from lib_observation_relations r where r.new_obs_id = new.obs_id and r.usage_restriction <> 'NONE') then
      raise exception 'norm_guard: restricted-use row cannot be preferred' using errcode = 'P0001'; end if;
    k := concat_ws('|', new.ticker, new.metric_id, new.period_type, coalesce(new.period_start::text, '-'), new.period_end::text, new.definition_version);
    perform pg_advisory_xact_lock(hashtext('lib_obs_pref:' || k));
    select count(*) into n from lib_observations o
     where o.ticker = new.ticker and o.metric_id = new.metric_id and o.period_type = new.period_type
       and coalesce(o.period_start, '0001-01-01') = coalesce(new.period_start, '0001-01-01') and o.period_end = new.period_end
       and o.definition_version = new.definition_version and o.is_preferred and o.status <> 'rejected' and o.obs_id <> new.obs_id;
    if n > 0 then raise exception 'norm_guard: preferred_economic_key_conflict %', k using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;
drop trigger if exists lib_obs_norm_guard on lib_observations;
create trigger lib_obs_norm_guard before insert or update or delete on lib_observations for each row execute function invstock.lib_obs_norm_guard();

-- 4) Ảnh chụp canh: dòng cũ (không phải NORM), vùng thử DB17, stage, ưu tiên, alias, quy tắc, Registry.
create or replace function invstock.lib_registry_norm_snapshot() returns jsonb language sql stable set search_path = invstock, public as $$
  select jsonb_build_object(
    'legacy_rows', (select count(*) from lib_observations where source_vintage not like 'NORM:%'),
    'legacy_md5', (select md5(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text || scope || dims::text || source_vintage || coalesce(source_locator,''), ',' order by obs_id))
                   from lib_observations where source_vintage not like 'NORM:%'),
    'preferred', (select count(*) from lib_observations where is_preferred),
    'preferred_md5', (select md5(string_agg(obs_id::text, ',' order by obs_id)) from lib_observations where is_preferred),
    'trial_rows', (select count(*) from lib_observations_trial),
    'trial_md5', (select md5(string_agg(trial_obs_id::text || value::text || row_digest, ',' order by trial_obs_id)) from lib_observations_trial),
    'stage_rows', (select count(*) from lib_observations_stage),
    'stage_md5', (select md5(string_agg(obs_id::text || coalesce(value::text,'') || coalesce(content_sha256,''), ',' order by obs_id)) from lib_observations_stage),
    'aliases_md5', (select md5(string_agg(alias_id::text || status || coalesce(import_allowed::text,''), ',' order by alias_id)) from lib_metric_aliases),
    'rules_md5', (select md5(string_agg(metric_id || rule_version || status, ',' order by metric_id, rule_version)) from lib_metric_rules),
    'exports', (select jsonb_agg(jsonb_build_object('v', version, 'sha', sha256, 'status', approval_status) order by version) from lib_registry_exports),
    'entities_md5', (select md5(string_agg(entity_id || coalesce(verification,''), ',' order by entity_id)) from lib_entities));
$$;

-- 5) Kiểm phạm vi chuẩn hóa (chỉ đọc): bytes đã lưu, cờ, Registry, pháp nhân, nguồn chứng từ, quan hệ, điều kiện sử dụng, validator, trùng khóa.
create or replace function invstock.lib_registry_norm_check(p_scope_key text, p_scope_text text)
returns jsonb language plpgsql stable set search_path = invstock, public, extensions as $$
declare
  sc lib_registry_norm_scopes; sj jsonb; reasons text[] := '{}'; per jsonb := '[]'::jsonb; r jsonb; o jsonb; src jsonb; rr text[];
  l lib_observations; v jsonb; ex lib_registry_exports; ev lib_entity_verifications; e lib_entities; vin text; lv numeric; nv numeric; sc_legacy int;
  overlap jsonb := '[]'::jsonb; k text; h jsonb; prior int; prior_same int; dp int;
begin
  select * into sc from lib_registry_norm_scopes where scope_key = p_scope_key;
  if not found then return jsonb_build_object('ok', false, 'reasons', jsonb_build_array('scope_not_found')); end if;
  if encode(digest(convert_to(p_scope_text,'UTF8'),'sha256'),'hex') <> sc.scope_sha256 then
    return jsonb_build_object('ok', false, 'reasons', jsonb_build_array('presented_scope_sha256_differs_from_stored'),
      'presented_sha256', encode(digest(convert_to(p_scope_text,'UTF8'),'sha256'),'hex'), 'stored_sha256', sc.scope_sha256);
  end if;
  if sc.kind <> 'NORMALIZE' then reasons := array_append(reasons, 'kind_not_normalize'); end if;
  if sc.status not in ('draft','approved','executed') then reasons := array_append(reasons, 'scope_status:' || sc.status); end if;
  sj := p_scope_text::jsonb;
  vin := sj->>'source_vintage';
  if vin is distinct from 'NORM:' || p_scope_key then reasons := array_append(reasons, 'source_vintage_must_be_NORM:scope_key'); end if;
  if sj->>'mode' is distinct from 'NORMALIZE_LEGACY_ADD_ONLY' then reasons := array_append(reasons, 'scope_mode'); end if;
  if exists (select 1 from jsonb_each(coalesce(sj->'flags','{}'::jsonb)) f where f.value <> 'false'::jsonb)
     or not (sj->'flags' ?& array['production_import_allowed','publication_allowed','preferred_change_allowed','overwrite_allowed','db17_replay_allowed']) then
    reasons := array_append(reasons, 'scope_flags_not_all_false'); end if;
  select * into ex from lib_registry_exports where version = sc.registry_version;
  if not found or ex.sha256 <> sc.registry_sha256 or sj->>'registry_sha256' is distinct from sc.registry_sha256 or (sj->>'registry_version')::int is distinct from sc.registry_version then
    reasons := array_append(reasons, 'registry_version_or_sha_mismatch'); end if;
  if ex.approval_status is distinct from 'for_acceptance' then reasons := array_append(reasons, 'registry_approval_status_changed:' || coalesce(ex.approval_status,'null')); end if;
  select * into e from lib_entities where entity_id = sj->'entity'->>'entity_id';
  select * into ev from lib_entity_verifications where entity_id = e.entity_id and version = (sj->'entity'->>'verification_version')::int;
  if e.entity_id is null or e.ticker is distinct from sj->>'ticker' or e.verification is distinct from 'source_checked'
     or ev.verification_id is null or ev.decision <> 'source_checked' or ev.evidence_sha256 is distinct from sj->'entity'->>'evidence_sha256'
     or exists (select 1 from lib_entity_verifications x where x.entity_id = e.entity_id and x.version > ev.version) then
    reasons := array_append(reasons, 'entity_not_source_checked_at_declared_version'); end if;

  -- nguồn chứng từ khai trong phạm vi: phải có loại, tên tài liệu, ngày công bố (hoặc lý do null), sha256 đúng dạng nếu có; không chứa đường dẫn
  for k, src in select * from jsonb_each(coalesce(sj->'sources','{}'::jsonb)) loop
    if coalesce(src->>'kind','') not in ('ISSUER_PRIMARY','ISSUER_REGULATORY','ISSUER_ANNUAL_REPORT','THIRD_PARTY') or coalesce(btrim(src->>'document'),'') = ''
       or (src ? 'sha256' and src->>'sha256' !~ '^[0-9a-f]{64}$') or (src->>'disclosed_on' is null and coalesce(btrim(src->>'disclosed_on_null_reason'),'') = '')
       or src::text ~* 'https?://|drive\.google|docs\.google' or (src->>'kind' = 'THIRD_PARTY' and coalesce(src->>'provider','') = '') then
      reasons := array_append(reasons, 'source_entry_invalid:' || k); end if;
  end loop;

  -- tập dòng: không trùng, không giao với dòng giữ, dòng giữ phải còn nguyên
  if (select count(distinct x->>'legacy_obs_id') from jsonb_array_elements(sj->'rows') x) <> jsonb_array_length(sj->'rows') then reasons := array_append(reasons, 'duplicate_legacy_obs_id'); end if;
  if jsonb_array_length(sj->'rows') <> (sj->>'expected_rows')::int then reasons := array_append(reasons, 'row_count_differs_from_expected_rows'); end if;
  if exists (select 1 from jsonb_array_elements(sj->'rows') x join jsonb_array_elements(coalesce(sj->'held','[]'::jsonb)) y on y->>'obs_id' = x->>'legacy_obs_id') then
    reasons := array_append(reasons, 'held_row_in_scope'); end if;
  for h in select * from jsonb_array_elements(coalesce(sj->'held','[]'::jsonb)) loop
    select * into l from lib_observations where obs_id = (h->>'obs_id')::uuid;
    if not found or l.value is distinct from nullif(h->>'value','')::numeric or l.is_preferred is distinct from (h->>'is_preferred')::boolean or l.status is distinct from h->>'status' then
      reasons := array_append(reasons, 'held_row_changed:' || (h->>'obs_id')); end if;
  end loop;

  for r in select * from jsonb_array_elements(sj->'rows') loop
    rr := '{}'; o := r->'obs'; src := sj->'sources'->(r->>'source_key');
    select * into l from lib_observations where obs_id = (r->>'legacy_obs_id')::uuid;
    if not found then rr := array_append(rr, 'legacy_missing');
    else
      if l.source_vintage like 'NORM:%' then rr := array_append(rr, 'legacy_is_normalized_row'); end if;
      if l.ticker <> o->>'ticker' or l.metric_id <> o->>'metric_id' or l.period_type <> o->>'period_type' or l.period_end <> (o->>'period_end')::date
         or coalesce(l.period_start,'0001-01-01') <> coalesce((o->>'period_start')::date,'0001-01-01') or l.definition_version <> coalesce(o->>'definition_version','1') then
        rr := array_append(rr, 'legacy_key_mismatch'); end if;
      if l.value is distinct from (r->>'legacy_value')::numeric or l.is_preferred is distinct from (r->>'legacy_is_preferred')::boolean
         or l.status is distinct from r->>'legacy_status' or l.scope is distinct from r->>'legacy_scope' then
        rr := array_append(rr, 'legacy_drift_since_scope'); end if;
    end if;
    if o->>'ticker' is distinct from sj->>'ticker' then rr := array_append(rr, 'ticker_not_in_scope'); end if;
    if o ? 'calendar_checked' or o ? 'is_preferred' or o ? 'status' then rr := array_append(rr, 'forbidden_obs_field'); end if;
    -- nguồn chứng từ
    if src is null then rr := array_append(rr, 'source_key_not_declared');
    else
      if (o->>'source_disclosed_on')::date is distinct from (src->>'disclosed_on')::date then rr := array_append(rr, 'disclosed_on_differs_from_source'); end if;
      if (o->>'source_disclosed_on')::date > current_date or (o->>'source_disclosed_on')::date < (o->>'period_end')::date then rr := array_append(rr, 'disclosed_on_outside_period_window'); end if;
      if position(r->>'source_key' in coalesce(o->>'source_locator','')) = 0 then rr := array_append(rr, 'locator_does_not_cite_source_key'); end if;
      if (src->>'kind' = 'THIRD_PARTY') <> (r->>'relation' = 'EXTERNAL_SOURCE') then rr := array_append(rr, 'third_party_source_needs_EXTERNAL_SOURCE_relation'); end if;
      if src->>'kind' = 'THIRD_PARTY' and (o->'dims'->>'measurement_basis' is distinct from 'THIRD_PARTY_AS_REPORTED' or o->'dims'->>'provider_id' is distinct from src->>'provider') then
        rr := array_append(rr, 'third_party_dims_mismatch'); end if;
      if src->>'kind' <> 'THIRD_PARTY' and o->'dims'->>'measurement_basis' = 'THIRD_PARTY_AS_REPORTED' then rr := array_append(rr, 'issuer_source_with_third_party_basis'); end if;
    end if;
    -- quan hệ với dòng cũ
    lv := (r->>'legacy_value')::numeric; nv := (o->>'value')::numeric;
    case r->>'relation'
      when 'NORMALIZED_REPRESENTATION_OF' then if nv is distinct from lv then rr := array_append(rr, 'normalized_value_must_equal_legacy'); end if;
      when 'PRECISION_OF' then
        dp := greatest(scale(lv), 0);
        if nv = lv or round(nv, dp) <> lv then rr := array_append(rr, 'precision_of_needs_legacy_equal_rounding_of_new'); end if;
      when 'RECALCULATED_FROM_SAME_INPUTS' then
        if o->>'nature' <> 'CALCULATED' or o->'lineage' is null or nv = lv or abs(nv - lv) > abs(lv) * 0.000001 then rr := array_append(rr, 'recalc_needs_calculated_lineage_and_tiny_delta'); end if;
      when 'EXTERNAL_SOURCE' then if nv is distinct from lv then rr := array_append(rr, 'external_value_must_equal_legacy'); end if;
      else rr := array_append(rr, 'relation_invalid');
    end case;
    -- điều kiện sử dụng
    if coalesce(r->>'usage_restriction','') not in ('NONE','STANDALONE_ONLY','EXTERNAL_TTM_ONLY') then rr := array_append(rr, 'usage_restriction_invalid'); end if;
    if r->>'usage_restriction' = 'EXTERNAL_TTM_ONLY' and (o->>'period_type' <> 'TTM' or r->>'relation' <> 'EXTERNAL_SOURCE') then rr := array_append(rr, 'external_ttm_only_needs_TTM_external'); end if;
    if o->>'period_type' = 'TTM' and r->>'usage_restriction' <> 'EXTERNAL_TTM_ONLY' then rr := array_append(rr, 'ttm_row_needs_EXTERNAL_TTM_ONLY'); end if;
    -- validator (không chấp nhận giữ, lỗi hay cảnh báo)
    v := lib_registry_validate_obs(o - 'definition_version');
    if v->>'status' <> 'valid' or jsonb_array_length(coalesce(v->'warnings','[]')) > 0 then rr := array_append(rr, 'validation_' || coalesce(v->>'status','null')); end if;
    -- trùng khóa: không được có dòng nào khác cùng khóa nguồn đầy đủ; ghi nhận trùng khóa kinh tế với dòng cũ và vùng thử
    if exists (select 1 from lib_observations x where x.ticker = o->>'ticker' and x.metric_id = o->>'metric_id' and x.period_type = o->>'period_type'
               and coalesce(x.period_start,'0001-01-01') = coalesce((o->>'period_start')::date,'0001-01-01') and x.period_end = (o->>'period_end')::date
               and x.scope = o->>'scope' and x.dims_key = (o->'dims')::text and x.source_vintage = vin and x.status <> 'rejected'
               and not exists (select 1 from lib_observation_relations rel where rel.new_obs_id = x.obs_id and rel.scope_key = p_scope_key and rel.legacy_obs_id = l.obs_id)) then
      rr := array_append(rr, 'source_key_collision'); end if;
    select count(*) into sc_legacy from lib_observations x where x.ticker = o->>'ticker' and x.metric_id = o->>'metric_id' and x.period_type = o->>'period_type'
      and coalesce(x.period_start,'0001-01-01') = coalesce((o->>'period_start')::date,'0001-01-01') and x.period_end = (o->>'period_end')::date and x.status <> 'rejected'
      and x.source_vintage not like 'NORM:%';
    overlap := overlap || coalesce((select jsonb_agg(jsonb_build_object('legacy_obs_id', r->>'legacy_obs_id', 'trial_obs_id', t.trial_obs_id, 'trial_value', t.value))
      from lib_observations_trial t where t.ticker = o->>'ticker' and t.metric_id = o->>'metric_id' and t.period_type = o->>'period_type'
        and coalesce(t.period_start,'0001-01-01') = coalesce((o->>'period_start')::date,'0001-01-01') and t.period_end = (o->>'period_end')::date), '[]'::jsonb);
    per := per || jsonb_build_object('index', r->'index', 'legacy_obs_id', r->>'legacy_obs_id', 'metric_id', o->>'metric_id', 'period_type', o->>'period_type',
      'period_end', o->>'period_end', 'relation', r->>'relation', 'usage_restriction', r->>'usage_restriction', 'source_key', r->>'source_key',
      'legacy_value', lv, 'new_value', nv, 'legacy_rows_same_economic_key', sc_legacy, 'ok', cardinality(rr) = 0, 'reasons', to_jsonb(rr), 'validation', v);
    if cardinality(rr) > 0 then reasons := array_append(reasons, coalesce(r->>'index','?') || ':' || array_to_string(rr, '|')); end if;
  end loop;

  select count(*), count(*) filter (where rel.row_digest = encode(digest(convert_to(x::text,'UTF8'),'sha256'),'hex'))
    into prior, prior_same
    from lib_observation_relations rel left join jsonb_array_elements(sj->'rows') x on x->>'legacy_obs_id' = rel.legacy_obs_id::text where rel.scope_key = p_scope_key;
  return jsonb_build_object('ok', cardinality(reasons) = 0, 'reasons', to_jsonb(reasons), 'scope_key', p_scope_key, 'scope_sha256', sc.scope_sha256, 'status', sc.status,
    'rows', per, 'db17_trial_overlap', overlap, 'already_executed_rows', prior,
    'already_executed_identical', prior > 0 and prior = prior_same and prior = jsonb_array_length(sj->'rows'));
end $$;

create or replace function invstock.lib_registry_norm_preview(p_scope_key text, p_scope_text text)
returns jsonb language sql stable set search_path = invstock, public as $$
  select lib_registry_norm_check(p_scope_key, p_scope_text) || jsonb_build_object('mode', 'preview_no_write', 'snapshot', lib_registry_norm_snapshot());
$$;

-- 6) Ghi một lần (sau khi Founder duyệt): thêm dòng NORM ứng viên, không ưu tiên, kèm quan hệ; mọi thứ khác phải đứng yên.
create or replace function invstock.lib_registry_norm_execute(p_scope_key text, p_scope_text text)
returns jsonb language plpgsql security definer set search_path = invstock, public, extensions as $$
declare sc lib_registry_norm_scopes; chk jsonb; sj jsonb; r jsonb; o jsonb; before jsonb; after jsonb; nid uuid; n int := 0; rk text; vin text; src jsonb;
begin
  select * into sc from lib_registry_norm_scopes where scope_key = p_scope_key for update;
  if not found then raise exception 'norm_reject: scope_not_found' using errcode = 'P0001'; end if;
  chk := lib_registry_norm_check(p_scope_key, p_scope_text);
  if sc.status = 'executed' and coalesce((chk->>'already_executed_identical')::boolean, false) then
    return jsonb_build_object('status', 'idempotent_noop', 'scope_key', p_scope_key, 'writes', 0);
  end if;
  if sc.status <> 'approved' or sc.executions >= sc.max_executions then raise exception 'norm_reject: scope_not_approved_or_used:%/%', sc.status, sc.executions using errcode = 'P0001'; end if;
  if not coalesce((chk->>'ok')::boolean, false) then raise exception 'norm_reject: %', chk->'reasons' using errcode = 'P0001'; end if;
  sj := p_scope_text::jsonb; vin := sj->>'source_vintage';
  before := lib_registry_norm_snapshot();
  perform set_config('invstock.norm_ctx', p_scope_key, true);
  for r in select * from jsonb_array_elements(sj->'rows') loop
    o := r->'obs'; src := sj->'sources'->(r->>'source_key');
    insert into lib_observations (ticker, exchange, metric_id, period_type, period_start, period_end, scope, definition_version, value, unit, missing_reason,
      dims, source_vintage, is_preferred, origin, nature, status, source_locator, method, source_disclosed_on, preview_ok, created_by, content_sha256, review_note)
    values (o->>'ticker', coalesce(sj->>'exchange','HOSE'), o->>'metric_id', o->>'period_type', (o->>'period_start')::date, (o->>'period_end')::date, o->>'scope',
      coalesce(o->>'definition_version','1'), (o->>'value')::numeric, o->>'unit', o->>'missing_reason', o->'dims', vin, false,
      case when src->>'kind' = 'THIRD_PARTY' then 'third_party' else 'issuer' end, o->>'nature', 'candidate', o->>'source_locator',
      o->'lineage'->>'method', (o->>'source_disclosed_on')::date, true, 'norm:' || p_scope_key, encode(digest(convert_to(o::text,'UTF8'),'sha256'),'hex'),
      format('Chuẩn hóa %s từ %s (%s; %s)', p_scope_key, r->>'legacy_obs_id', r->>'relation', r->>'usage_restriction'))
    returning obs_id into nid;
    insert into lib_observation_relations (scope_key, new_obs_id, legacy_obs_id, relation, usage_restriction, source_key, row_digest)
    values (p_scope_key, nid, (r->>'legacy_obs_id')::uuid, r->>'relation', r->>'usage_restriction', r->>'source_key', encode(digest(convert_to(r::text,'UTF8'),'sha256'),'hex'));
    n := n + 1;
  end loop;
  perform set_config('invstock.norm_ctx', '', true);  -- ngữ cảnh chỉ sống trong hàm, không kéo dài tới hết giao dịch
  after := lib_registry_norm_snapshot();
  if after is distinct from before then raise exception 'norm_reject: guard_violation % → %', before, after using errcode = 'P0001'; end if;
  update lib_registry_norm_scopes set status = 'executed', executions = executions + 1 where scope_key = p_scope_key;
  rk := 'RECEIPT_NORM_' || p_scope_key || '_' || to_char(now() at time zone 'UTC', 'YYYYMMDD"T"HH24MI"Z"') || '_ACCEPTED';
  insert into lib_registry_receipts (receipt_key, batch_key, source_file_name, source_file_id, source_sha256, status, registry_version, counts, reasons, body)
  values (rk, p_scope_key, p_scope_key || '.json', null, sc.scope_sha256, 'accepted', sc.registry_version,
    jsonb_build_object('normalized_rows_written', n, 'relations_written', n, 'legacy_rows_changed', 0, 'preferred_changes', 0, 'registry_approved', 0, 'member_release', 0),
    jsonb_build_array('Chỉ thêm dòng chuẩn hóa ứng viên, không ưu tiên; dòng cũ, ưu tiên, vùng thử DB17 và Registry v' || sc.registry_version || ' giữ nguyên.'),
    jsonb_build_object('kind', 'INVSTOCK_NORMALIZATION_RECEIPT', 'receipt_key', rk, 'scope_key', p_scope_key, 'scope_sha256', sc.scope_sha256, 'approval', sc.approval,
      'rows', chk->'rows', 'db17_trial_overlap', chk->'db17_trial_overlap', 'before', before, 'after', after,
      'policy', jsonb_build_array('Không ghi đè dòng cũ; không đổi ưu tiên; không duyệt Registry; không phát hành thành viên.',
                                  'Gửi lại giống hệt không có tác dụng; phạm vi chỉ dùng một lần.', 'Hoàn tác: lib_registry_norm_rollback.')));
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', p_scope_key, 'norm_execute', null, before, jsonb_build_object('after', after, 'rows', n, 'receipt_key', rk));
  return jsonb_build_object('status', 'executed', 'scope_key', p_scope_key, 'writes', n, 'receipt_key', rk, 'before', before, 'after', after);
end $$;

create or replace function invstock.lib_registry_norm_readback(p_scope_key text)
returns jsonb language sql stable set search_path = invstock, public as $$
  select jsonb_build_object('scope_key', p_scope_key, 'status', (select status from lib_registry_norm_scopes where scope_key = p_scope_key),
    'rows', coalesce(jsonb_agg(jsonb_build_object('obs_id', o.obs_id, 'legacy_obs_id', r.legacy_obs_id, 'relation', r.relation, 'usage_restriction', r.usage_restriction,
      'source_key', r.source_key, 'metric_id', o.metric_id, 'period_type', o.period_type, 'period_start', o.period_start, 'period_end', o.period_end,
      'scope', o.scope, 'value', o.value, 'unit', o.unit, 'dims', o.dims, 'nature', o.nature, 'status', o.status, 'is_preferred', o.is_preferred,
      'source_disclosed_on', o.source_disclosed_on, 'row_digest', r.row_digest) order by o.metric_id, o.period_end), '[]'::jsonb))
  from lib_observation_relations r join lib_observations o on o.obs_id = r.new_obs_id where r.scope_key = p_scope_key;
$$;

create or replace function invstock.lib_registry_norm_rollback(p_scope_key text, p_reason text)
returns jsonb language plpgsql security definer set search_path = invstock, public as $$
declare sc lib_registry_norm_scopes; n_rel int; n_obs int; before jsonb := lib_registry_norm_snapshot(); after jsonb;
begin
  if coalesce(btrim(p_reason),'') = '' then raise exception 'norm_rollback: reason required' using errcode = 'P0001'; end if;
  select * into sc from lib_registry_norm_scopes where scope_key = p_scope_key for update;
  if not found or sc.kind <> 'NORMALIZE' or sc.status <> 'executed' then raise exception 'norm_rollback: scope not executed' using errcode = 'P0001'; end if;
  perform set_config('invstock.norm_ctx', p_scope_key, true);
  delete from lib_observation_relations where scope_key = p_scope_key; get diagnostics n_rel = row_count;
  delete from lib_observations where source_vintage = 'NORM:' || p_scope_key; get diagnostics n_obs = row_count;
  perform set_config('invstock.norm_ctx', '', true);
  after := lib_registry_norm_snapshot();
  if after is distinct from before then raise exception 'norm_rollback: guard_violation' using errcode = 'P0001'; end if;
  update lib_registry_norm_scopes set status = 'rolled_back' where scope_key = p_scope_key;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', p_scope_key, 'norm_rollback', null, before, jsonb_build_object('relations_deleted', n_rel, 'rows_deleted', n_obs, 'reason', p_reason, 'after', after));
  return jsonb_build_object('status', 'rolled_back', 'relations_deleted', n_rel, 'rows_deleted', n_obs, 'after', after);
end $$;

-- 7) Đợt stage có phạm vi (NVL, PNJ): kiểm + ghi một lần qua lib_registry_stage_batch + hoàn tác theo batch.
create or replace function invstock.lib_registry_stage_scope_check(p_scope_key text, p_scope_text text)
returns jsonb language plpgsql stable set search_path = invstock, public, extensions as $$
declare sc lib_registry_norm_scopes; sj jsonb; reasons text[] := '{}'; per jsonb := '[]'::jsonb; r jsonb; o jsonb; src jsonb; rr text[]; v jsonb; a lib_metric_aliases; k text; e lib_entities;
begin
  select * into sc from lib_registry_norm_scopes where scope_key = p_scope_key;
  if not found then return jsonb_build_object('ok', false, 'reasons', jsonb_build_array('scope_not_found')); end if;
  if encode(digest(convert_to(p_scope_text,'UTF8'),'sha256'),'hex') <> sc.scope_sha256 then
    return jsonb_build_object('ok', false, 'reasons', jsonb_build_array('presented_scope_sha256_differs_from_stored')); end if;
  sj := p_scope_text::jsonb;
  if sc.kind <> 'STAGE' then reasons := array_append(reasons, 'kind_not_stage'); end if;
  if sj->>'mode' is distinct from 'STAGE_CANDIDATE_GATE_CLOSED' then reasons := array_append(reasons, 'scope_mode'); end if;
  if exists (select 1 from jsonb_each(coalesce(sj->'flags','{}'::jsonb)) f where f.value <> 'false'::jsonb)
     or not (sj->'flags' ?& array['production_import_allowed','publication_allowed','preferred_change_allowed','overwrite_allowed']) then reasons := array_append(reasons, 'scope_flags_not_all_false'); end if;
  if coalesce(sj->>'stage_batch','') = '' or exists (select 1 from lib_observations_stage s where s.stage_batch = sj->>'stage_batch') and sc.status <> 'executed' then
    reasons := array_append(reasons, 'stage_batch_missing_or_already_used'); end if;
  select * into e from lib_entities where ticker = sj->>'ticker';
  if e.entity_id is null then reasons := array_append(reasons, 'entity_missing'); end if;
  if jsonb_array_length(sj->'rows') <> (sj->>'expected_rows')::int or jsonb_array_length(sj->'rows') > coalesce((sj->>'max_rows')::int, 1000) then reasons := array_append(reasons, 'row_count'); end if;
  if (select count(distinct x->'obs'->>'source_obs_id') from jsonb_array_elements(sj->'rows') x) <> jsonb_array_length(sj->'rows') then reasons := array_append(reasons, 'duplicate_source_obs_id'); end if;
  for k, src in select * from jsonb_each(coalesce(sj->'sources','{}'::jsonb)) loop
    if coalesce(src->>'kind','') not in ('ISSUER_PRIMARY','ISSUER_REGULATORY','ISSUER_ANNUAL_REPORT') or coalesce(btrim(src->>'document'),'') = ''
       or coalesce(src->>'sha256','') !~ '^[0-9a-f]{64}$' or (src->>'disclosed_on' is null and coalesce(btrim(src->>'disclosed_on_null_reason'),'') = '')
       or src::text ~* 'https?://|drive\.google|docs\.google' then reasons := array_append(reasons, 'source_entry_invalid:' || k); end if;
  end loop;
  for r in select * from jsonb_array_elements(sj->'rows') loop
    rr := '{}'; o := r->'obs'; src := sj->'sources'->(r->>'source_key');
    if src is null then rr := array_append(rr, 'source_key_not_declared');
    else
      if position(src->>'sha256' in coalesce(o->>'source_locator','')) = 0 and position(left(src->>'sha256',16) in coalesce(o->>'source_locator','')) = 0 then rr := array_append(rr, 'locator_missing_source_sha'); end if;
      if (o->>'source_disclosed_on')::date is distinct from (src->>'disclosed_on')::date then rr := array_append(rr, 'disclosed_on_differs_from_source'); end if;
      if o->>'source_vintage' is distinct from src->>'vintage' and o->>'source_vintage' is distinct from r->>'vintage_override' then rr := array_append(rr, 'vintage_not_from_source'); end if;
    end if;
    if o->>'ticker' is distinct from sj->>'ticker' or coalesce(o->>'is_preferred','false') <> 'false' or coalesce(o->>'status','candidate') <> 'candidate' then rr := array_append(rr, 'ticker_or_flags'); end if;
    if r ? 'alias_id' then
      select * into a from lib_metric_aliases where alias_id = (r->>'alias_id')::uuid;
      if not found or a.ticker <> sj->>'ticker' or a.target_metric_id <> o->>'metric_id' or coalesce(a.import_allowed, false) then rr := array_append(rr, 'alias_mismatch'); end if;
    end if;
    if exists (select 1 from lib_observations_stage s where s.source_obs_id = o->>'source_obs_id' and s.stage_batch is distinct from sj->>'stage_batch') then rr := array_append(rr, 'source_obs_id_used_elsewhere'); end if;
    v := lib_registry_validate_obs(o - 'source_obs_id' - 'source_vintage' - 'origin');
    if v->>'status' not in ('valid') and not (v->>'status' = 'hold' and coalesce((r->>'expected_hold')::boolean, false)) then rr := array_append(rr, 'validation_' || coalesce(v->>'status','null')); end if;
    per := per || jsonb_build_object('index', r->'index', 'source_obs_id', o->>'source_obs_id', 'metric_id', o->>'metric_id', 'period_type', o->>'period_type', 'period_end', o->>'period_end',
      'value', o->'value', 'source_vintage', o->>'source_vintage', 'ok', cardinality(rr) = 0, 'reasons', to_jsonb(rr), 'validation', v);
    if cardinality(rr) > 0 then reasons := array_append(reasons, coalesce(r->>'index','?') || ':' || array_to_string(rr, '|')); end if;
  end loop;
  return jsonb_build_object('ok', cardinality(reasons) = 0, 'reasons', to_jsonb(reasons), 'scope_key', p_scope_key, 'scope_sha256', sc.scope_sha256, 'status', sc.status, 'rows', per);
end $$;

create or replace function invstock.lib_registry_stage_scope_execute(p_scope_key text, p_scope_text text)
returns jsonb language plpgsql security definer set search_path = invstock, public, extensions as $$
declare sc lib_registry_norm_scopes; chk jsonb; sj jsonb; rows jsonb; res jsonb; before jsonb; after jsonb;
begin
  select * into sc from lib_registry_norm_scopes where scope_key = p_scope_key for update;
  if not found then raise exception 'stage_scope_reject: scope_not_found' using errcode = 'P0001'; end if;
  if sc.status <> 'approved' then raise exception 'stage_scope_reject: scope_not_approved:%', sc.status using errcode = 'P0001'; end if;
  chk := lib_registry_stage_scope_check(p_scope_key, p_scope_text);
  if not coalesce((chk->>'ok')::boolean, false) then raise exception 'stage_scope_reject: %', chk->'reasons' using errcode = 'P0001'; end if;
  sj := p_scope_text::jsonb;
  select jsonb_agg(x->'obs' order by (x->>'index')::int) into rows from jsonb_array_elements(sj->'rows') x;
  before := lib_registry_norm_snapshot();
  res := lib_registry_stage_batch(sj->>'stage_batch', rows, encode(digest(convert_to(rows::text,'UTF8'),'sha256'),'hex'), true);
  after := lib_registry_norm_snapshot();
  if (before - 'stage_rows' - 'stage_md5') <> (after - 'stage_rows' - 'stage_md5') or (after->>'stage_rows')::int <> (before->>'stage_rows')::int + (res->>'inserted')::int then
    raise exception 'stage_scope_reject: guard_violation' using errcode = 'P0001'; end if;
  update lib_registry_norm_scopes set status = 'executed', executions = executions + 1 where scope_key = p_scope_key;
  insert into lib_registry_log (object, object_id, action, actor, before, after) values ('batch', p_scope_key, 'stage_scope_execute', null, before, jsonb_build_object('after', after, 'result', res));
  return jsonb_build_object('status', 'executed', 'scope_key', p_scope_key, 'stage_batch', sj->>'stage_batch', 'result', res, 'before', before, 'after', after);
end $$;

create or replace function invstock.lib_registry_stage_scope_rollback(p_scope_key text, p_reason text)
returns jsonb language plpgsql security definer set search_path = invstock, public as $$
declare sc lib_registry_norm_scopes; n int; before jsonb := lib_registry_norm_snapshot(); after jsonb; b text;
begin
  if coalesce(btrim(p_reason),'') = '' then raise exception 'stage_scope_rollback: reason required' using errcode = 'P0001'; end if;
  select * into sc from lib_registry_norm_scopes where scope_key = p_scope_key for update;
  if not found or sc.kind <> 'STAGE' or sc.status <> 'executed' then raise exception 'stage_scope_rollback: scope not executed' using errcode = 'P0001'; end if;
  b := (sc.scope_text::jsonb)->>'stage_batch';
  if exists (select 1 from lib_observations_trial t join lib_observations_stage s on s.obs_id = t.stage_obs_id where s.stage_batch = b)
     or exists (select 1 from lib_registry_projections p join lib_observations_stage s on s.obs_id = p.stage_obs_id where s.stage_batch = b) then
    raise exception 'stage_scope_rollback: batch rows are referenced downstream' using errcode = 'P0001'; end if;
  delete from lib_observations_stage where stage_batch = b; get diagnostics n = row_count;
  after := lib_registry_norm_snapshot();
  if (before - 'stage_rows' - 'stage_md5') <> (after - 'stage_rows' - 'stage_md5') then raise exception 'stage_scope_rollback: guard_violation' using errcode = 'P0001'; end if;
  update lib_registry_norm_scopes set status = 'rolled_back' where scope_key = p_scope_key;
  insert into lib_registry_log (object, object_id, action, actor, before, after) values ('batch', p_scope_key, 'stage_scope_rollback', null, before, jsonb_build_object('rows_deleted', n, 'reason', p_reason, 'after', after));
  return jsonb_build_object('status', 'rolled_back', 'rows_deleted', n, 'after', after);
end $$;

-- 7b) Tự kiểm toàn tuyến (mọi thay đổi nằm trong khối con và được hoàn tác bằng P0099; không để lại dữ liệu).
create or replace function invstock.lib_registry_norm_selftest(p_scope_key text)
returns jsonb language plpgsql set search_path = invstock, public, extensions as $fn$
declare sc lib_registry_norm_scopes; sj jsonb; out jsonb := '[]'::jsonb; c record; got jsonb; t text; k text; x jsonb; snap0 jsonb; idx_t int; idx_s int; idx_p int; idx_n int; idx_h jsonb; i int;
  function_ok boolean;
begin
  select * into sc from lib_registry_norm_scopes where scope_key = p_scope_key;
  if not found or sc.kind <> 'NORMALIZE' then raise exception 'norm_selftest: scope not found'; end if;
  sj := sc.scope_text::jsonb;
  snap0 := lib_registry_norm_snapshot();
  select (ord - 1)::int into idx_t from jsonb_array_elements(sj->'rows') with ordinality q(v, ord) where v->>'relation' = 'EXTERNAL_SOURCE' limit 1;
  select (ord - 1)::int into idx_p from jsonb_array_elements(sj->'rows') with ordinality q(v, ord) where v->>'relation' = 'PRECISION_OF' limit 1;
  select (ord - 1)::int into idx_n from jsonb_array_elements(sj->'rows') with ordinality q(v, ord) where v->>'relation' = 'NORMALIZED_REPRESENTATION_OF' limit 1;
  select (ord - 1)::int into idx_s from jsonb_array_elements(sj->'rows') with ordinality q(v, ord) where v->>'usage_restriction' = 'STANDALONE_ONLY' limit 1;
  idx_h := sj->'held'->0;

  -- (a) ca cấp phạm vi: mỗi biến thể nạp dưới khóa SELFTEST riêng (draft), kiểm, rồi hoàn tác
  out := out || jsonb_build_object('case', 'exact stored scope', 'expect', 'ok', 'pass', (lib_registry_norm_check(p_scope_key, sc.scope_text)->>'ok')::boolean);
  got := lib_registry_norm_check(p_scope_key, sc.scope_text || ' ');
  out := out || jsonb_build_object('case', 'presented bytes differ (1 space)', 'expect', 'presented_scope_sha256_differs_from_stored', 'pass', got->'reasons' ? 'presented_scope_sha256_differs_from_stored');
  for c in select * from (values
    ('flag publication_allowed=true', jsonb_set(sj, '{flags,publication_allowed}', 'true'), 'scope_flags_not_all_false'),
    ('registry sha changed', jsonb_set(sj, '{registry_sha256}', to_jsonb(repeat('0',64))), 'registry_version_or_sha_mismatch'),
    ('entity evidence sha changed', jsonb_set(sj, '{entity,evidence_sha256}', to_jsonb(repeat('0',64))), 'entity_not_source_checked_at_declared_version'),
    ('source with URL', jsonb_set(sj, '{sources,Q3,document}', '"https://example.com/x.pdf"'), 'source_entry_invalid:Q3'),
    ('source without disclosed_on', sj #- '{sources,Q3,disclosed_on}', 'source_entry_invalid:Q3'),
    ('duplicate row', jsonb_set(sj, '{rows}', (sj->'rows') || jsonb_build_array(sj->'rows'->0)), 'duplicate_legacy_obs_id'),
    ('expected_rows differs', jsonb_set(sj, '{expected_rows}', '59'), 'row_count_differs_from_expected_rows'),
    ('held row added to rows', jsonb_set(sj, '{rows}', (sj->'rows') || jsonb_build_array(jsonb_set(sj->'rows'->0, '{legacy_obs_id}', idx_h->'obs_id'))), 'held_row_in_scope'),
    ('mode changed', jsonb_set(sj, '{mode}', '"OVERWRITE"'), 'scope_mode')
  ) v(name, sjx, want) loop
    got := null; t := 'SELFTEST_' || md5(c.name);
    begin
      x := jsonb_set(jsonb_set(c.sjx, '{scope_key}', to_jsonb(t)), '{source_vintage}', to_jsonb('NORM:' || t));
      insert into lib_registry_norm_scopes (scope_key, kind, scope_sha256, scope_text, registry_version, registry_sha256)
      values (t, 'NORMALIZE', encode(digest(convert_to(x::text,'UTF8'),'sha256'),'hex'), x::text, sc.registry_version, sc.registry_sha256);
      got := lib_registry_norm_check(t, x::text);
      raise exception using errcode = 'P0099', message = got::text;
    exception when sqlstate 'P0099' then got := sqlerrm::jsonb; end;
    out := out || jsonb_build_object('case', c.name, 'expect', c.want, 'pass', not (got->>'ok')::boolean and exists (select 1 from jsonb_array_elements_text(got->'reasons') e where e like c.want || '%'));
  end loop;
  for c in select * from (values
    ('normalized value changed', idx_n, '{obs,value}', '123.456', 'normalized_value_must_equal_legacy'),
    ('precision value not rounding to legacy', idx_p, '{obs,value}', to_jsonb(((sj->'rows'->idx_p->>'legacy_value')::numeric + 0.9)::text)::text, 'precision_of_needs_legacy_equal_rounding_of_new'),
    ('relation PRECISION_OF → NORMALIZED', idx_p, '{relation}', '"NORMALIZED_REPRESENTATION_OF"', 'normalized_value_must_equal_legacy'),
    ('undeclared source_key', idx_n, '{source_key}', '"ZZ"', 'source_key_not_declared'),
    ('disclosed_on changed', idx_n, '{obs,source_disclosed_on}', '"2026-12-01"', 'disclosed_on_differs_from_source'),
    ('locator does not cite source', idx_n, '{obs,source_locator}', '"trang 4"', 'locator_does_not_cite_source_key'),
    ('third-party row as NORMALIZED', idx_t, '{relation}', '"NORMALIZED_REPRESENTATION_OF"', 'third_party_source_needs_EXTERNAL_SOURCE_relation'),
    ('TTM without EXTERNAL_TTM_ONLY', idx_t, '{usage_restriction}', '"NONE"', 'ttm_row_needs_EXTERNAL_TTM_ONLY'),
    ('usage_restriction unknown', idx_s, '{usage_restriction}', '"ANY"', 'usage_restriction_invalid'),
    ('self-declared calendar', idx_n, '{obs,calendar_checked}', 'true', 'forbidden_obs_field'),
    ('is_preferred in obs', idx_n, '{obs,is_preferred}', 'true', 'forbidden_obs_field'),
    ('legacy value recorded wrong', idx_n, '{legacy_value}', '"1"', 'legacy_drift_since_scope'),
    ('dims emptied', idx_n, '{obs,dims}', '{}', 'validation_')
  ) v(name, ri, path, val, want) loop
    got := null; t := 'SELFTEST_' || md5(c.name);
    begin
      x := jsonb_set(sj, ('{rows,' || c.ri || ',' || substr(c.path, 2))::text[], c.val::jsonb);
      x := jsonb_set(jsonb_set(x, '{scope_key}', to_jsonb(t)), '{source_vintage}', to_jsonb('NORM:' || t));
      insert into lib_registry_norm_scopes (scope_key, kind, scope_sha256, scope_text, registry_version, registry_sha256)
      values (t, 'NORMALIZE', encode(digest(convert_to(x::text,'UTF8'),'sha256'),'hex'), x::text, sc.registry_version, sc.registry_sha256);
      got := lib_registry_norm_check(t, x::text);
      raise exception using errcode = 'P0099', message = got::text;
    exception when sqlstate 'P0099' then got := sqlerrm::jsonb; end;
    out := out || jsonb_build_object('case', c.name, 'expect', c.want, 'pass', not (got->>'ok')::boolean and exists (select 1 from jsonb_array_elements_text(got->'reasons') e where e like '%' || c.want || '%'));
  end loop;
  -- (b) trạng thái DB thay đổi sau khi lập phạm vi
  for c in select * from (values
    ('legacy row value drift', 'update lib_observations set value = value + 1 where obs_id = ' || quote_literal(sj->'rows'->idx_n->>'legacy_obs_id'), 'legacy_drift_since_scope'),
    ('held row changed', 'update lib_observations set status = ''rejected'', review_note = ''selftest'' where obs_id = ' || quote_literal(idx_h->>'obs_id'), 'held_row_changed'),
    ('entity revoked', 'update lib_entities set verification = ''unverified'' where entity_id = ' || quote_literal(sj->'entity'->>'entity_id'), 'entity_not_source_checked_at_declared_version'),
    ('registry approval status changed', 'update lib_registry_exports set approval_status = ''approved'' where version = ' || sc.registry_version, 'registry_approval_status_changed')
  ) v(name, stmt, want) loop
    got := null;
    begin
      execute c.stmt;
      got := lib_registry_norm_check(p_scope_key, sc.scope_text);
      raise exception using errcode = 'P0099', message = got::text;
    exception when sqlstate 'P0099' then got := sqlerrm::jsonb; end;
    out := out || jsonb_build_object('case', c.name, 'expect', c.want, 'pass', not (got->>'ok')::boolean and exists (select 1 from jsonb_array_elements_text(got->'reasons') e where e like '%' || c.want || '%'));
  end loop;

  -- (c) toàn tuyến: duyệt sai → duyệt đúng → ghi → gửi lại → canh dòng NORM → canh ưu tiên kinh tế → đọc lại → hoàn tác → ghi lại bị chặn
  if sc.status = 'draft' then
    begin
      x := '{}'::jsonb;
      begin perform lib_registry_norm_execute(p_scope_key, sc.scope_text); x := x || '{"execute_while_draft":"accepted"}';
      exception when sqlstate 'P0001' then x := x || jsonb_build_object('execute_while_draft', 'rejected'); end;
      begin update lib_registry_norm_scopes set status = 'approved', approval = jsonb_build_object('founder_message_id','cmsg_SELFTEST','approved_text','selftest','scope_sha256', repeat('0',64)) where scope_key = p_scope_key;
            x := x || '{"approve_wrong_sha":"accepted"}';
      exception when sqlstate 'P0001' then x := x || jsonb_build_object('approve_wrong_sha', 'rejected'); end;
      update lib_registry_norm_scopes set status = 'approved', approval = jsonb_build_object('founder_message_id','cmsg_SELFTEST','approved_text','selftest only, undone','scope_sha256', sc.scope_sha256) where scope_key = p_scope_key;
      begin perform lib_registry_norm_execute(p_scope_key, sc.scope_text || ' '); x := x || '{"execute_modified_bytes":"accepted"}';
      exception when sqlstate 'P0001' then x := x || jsonb_build_object('execute_modified_bytes', 'rejected'); end;
      got := lib_registry_norm_execute(p_scope_key, sc.scope_text);
      x := x || jsonb_build_object('execute', got->>'status', 'writes', got->'writes', 'guard_equal', got->'before' = got->'after');
      x := x || jsonb_build_object('replay', lib_registry_norm_execute(p_scope_key, sc.scope_text)->>'status');
      x := x || jsonb_build_object('norm_rows', (select count(*) from lib_observations where source_vintage = 'NORM:' || p_scope_key),
        'norm_preferred', (select count(*) from lib_observations where source_vintage = 'NORM:' || p_scope_key and is_preferred),
        'norm_candidate', (select count(*) from lib_observations where source_vintage = 'NORM:' || p_scope_key and status = 'candidate'),
        'relations', (select count(*) from lib_observation_relations where scope_key = p_scope_key),
        'usage', (select jsonb_object_agg(usage_restriction, n) from (select usage_restriction, count(*) n from lib_observation_relations where scope_key = p_scope_key group by 1) u),
        'relation_types', (select jsonb_object_agg(relation, n) from (select relation, count(*) n from lib_observation_relations where scope_key = p_scope_key group by 1) u));
      begin update lib_observations set value = value + 1 where source_vintage = 'NORM:' || p_scope_key; x := x || '{"edit_norm_value":"accepted"}';
      exception when sqlstate 'P0001' then x := x || jsonb_build_object('edit_norm_value', 'rejected'); end;
      begin update lib_observations set status = 'verified', source_locator = 'x', reviewed_by = gen_random_uuid(), reviewed_at = now() where source_vintage = 'NORM:' || p_scope_key; x := x || '{"verify_norm_row":"accepted"}';
      exception when sqlstate 'P0001' then x := x || jsonb_build_object('verify_norm_row', 'rejected'); end;
      begin delete from lib_observations where source_vintage = 'NORM:' || p_scope_key; x := x || '{"delete_norm_row":"accepted"}';
      exception when sqlstate 'P0001' then x := x || jsonb_build_object('delete_norm_row', 'rejected'); end;
      begin delete from lib_observation_relations where scope_key = p_scope_key; x := x || '{"delete_relation":"accepted"}';
      exception when sqlstate 'P0001' then x := x || jsonb_build_object('delete_relation', 'rejected'); end;
      begin
        insert into lib_observations (ticker, metric_id, period_type, period_start, period_end, scope, value, unit, status, is_preferred, source_locator, reviewed_by, reviewed_at, dims, source_vintage)
        select l.ticker, l.metric_id, l.period_type, l.period_start, l.period_end, 'separate', l.value, l.unit, 'verified', true, 'selftest', gen_random_uuid(), now(), '{"selftest":1}'::jsonb, 'selftest'
          from lib_observations l where l.is_preferred and l.source_vintage not like 'NORM:%' limit 1;
        x := x || '{"second_preferred_same_economic_key":"accepted"}';
      exception when sqlstate 'P0001' then x := x || jsonb_build_object('second_preferred_same_economic_key', 'rejected'); end;
      x := x || jsonb_build_object('legacy_unchanged_after_execute', lib_registry_norm_snapshot() = snap0);
      x := x || jsonb_build_object('readback_rows', jsonb_array_length(lib_registry_norm_readback(p_scope_key)->'rows'));
      got := lib_registry_norm_rollback(p_scope_key, 'selftest');
      x := x || jsonb_build_object('rollback', got->>'status', 'rows_deleted', got->'rows_deleted', 'relations_deleted', got->'relations_deleted',
        'snapshot_equal_after_rollback', lib_registry_norm_snapshot() = snap0,
        'norm_rows_after_rollback', (select count(*) from lib_observations where source_vintage = 'NORM:' || p_scope_key),
        'obs_log_rows_after_rollback', (select count(*) from lib_observation_log g where not exists (select 1 from lib_observations o where o.obs_id = g.obs_id)));
      begin perform lib_registry_norm_execute(p_scope_key, sc.scope_text); x := x || '{"execute_after_rollback":"accepted"}';
      exception when sqlstate 'P0001' then x := x || jsonb_build_object('execute_after_rollback', 'rejected'); end;
      raise exception using errcode = 'P0099', message = x::text;
    exception when sqlstate 'P0099' then x := sqlerrm::jsonb; end;
    i := jsonb_array_length(sj->'rows');
    out := out || jsonb_build_object('case', 'end-to-end execute/replay/guards/readback/rollback (undone)', 'actual', x,
      'pass', x->>'execute_while_draft' = 'rejected' and x->>'approve_wrong_sha' = 'rejected' and x->>'execute_modified_bytes' = 'rejected'
        and x->>'execute' = 'executed' and (x->>'writes')::int = i and (x->>'guard_equal')::boolean and x->>'replay' = 'idempotent_noop'
        and (x->>'norm_rows')::int = i and (x->>'norm_preferred')::int = 0 and (x->>'norm_candidate')::int = i and (x->>'relations')::int = i
        and x->>'edit_norm_value' = 'rejected' and x->>'verify_norm_row' = 'rejected' and x->>'delete_norm_row' = 'rejected' and x->>'delete_relation' = 'rejected'
        and x->>'second_preferred_same_economic_key' = 'rejected' and (x->>'legacy_unchanged_after_execute')::boolean and (x->>'readback_rows')::int = i
        and x->>'rollback' = 'rolled_back' and (x->>'rows_deleted')::int = i and (x->>'relations_deleted')::int = i and (x->>'snapshot_equal_after_rollback')::boolean
        and (x->>'norm_rows_after_rollback')::int = 0 and (x->>'obs_log_rows_after_rollback')::int = 0 and x->>'execute_after_rollback' = 'rejected');
  end if;
  function_ok := lib_registry_norm_snapshot() = snap0;
  return jsonb_build_object('kind', 'INVSTOCK_NORMALIZATION_SELFTEST', 'scope_key', p_scope_key, 'scope_sha256', sc.scope_sha256, 'run_at', now(),
    'snapshot_unchanged_after_selftest', function_ok,
    'passed', (select count(*) from jsonb_array_elements(out) e where (e->>'pass')::boolean), 'total', jsonb_array_length(out), 'cases', out);
end $fn$;

create or replace function invstock.lib_registry_stage_scope_selftest(p_scope_key text)
returns jsonb language plpgsql set search_path = invstock, public, extensions as $fn$
declare sc lib_registry_norm_scopes; sj jsonb; x jsonb := '{}'::jsonb; snap0 jsonb := lib_registry_norm_snapshot(); got jsonb; n int; b text;
begin
  select * into sc from lib_registry_norm_scopes where scope_key = p_scope_key;
  if not found or sc.kind <> 'STAGE' then raise exception 'stage_selftest: scope not found'; end if;
  sj := sc.scope_text::jsonb; n := jsonb_array_length(sj->'rows'); b := sj->>'stage_batch';
  x := jsonb_build_object('check_ok', (lib_registry_stage_scope_check(p_scope_key, sc.scope_text)->>'ok')::boolean,
                          'check_modified_bytes', lib_registry_stage_scope_check(p_scope_key, sc.scope_text || ' ')->'reasons');
  if sc.status = 'draft' then
    begin
      begin perform lib_registry_stage_scope_execute(p_scope_key, sc.scope_text); x := x || '{"execute_while_draft":"accepted"}';
      exception when sqlstate 'P0001' then x := x || jsonb_build_object('execute_while_draft', 'rejected'); end;
      update lib_registry_norm_scopes set status = 'approved', approval = jsonb_build_object('founder_message_id','cmsg_SELFTEST','approved_text','selftest only, undone','scope_sha256', sc.scope_sha256) where scope_key = p_scope_key;
      got := lib_registry_stage_scope_execute(p_scope_key, sc.scope_text);
      x := x || jsonb_build_object('execute', got->>'status', 'inserted', got->'result'->'inserted',
        'stage_rows_in_batch', (select count(*) from lib_observations_stage where stage_batch = b),
        'preferred_in_batch', (select count(*) from lib_observations_stage where stage_batch = b and is_preferred),
        'non_stage_unchanged', (lib_registry_norm_snapshot() - 'stage_rows' - 'stage_md5') = (snap0 - 'stage_rows' - 'stage_md5'));
      begin perform lib_registry_stage_scope_execute(p_scope_key, sc.scope_text); x := x || '{"replay":"accepted"}';
      exception when sqlstate 'P0001' then x := x || jsonb_build_object('replay', 'rejected'); end;
      got := lib_registry_stage_scope_rollback(p_scope_key, 'selftest');
      x := x || jsonb_build_object('rollback', got->>'status', 'rows_deleted', got->'rows_deleted', 'snapshot_equal_after_rollback', lib_registry_norm_snapshot() = snap0);
      raise exception using errcode = 'P0099', message = x::text;
    exception when sqlstate 'P0099' then x := sqlerrm::jsonb; end;
  end if;
  return jsonb_build_object('kind', 'INVSTOCK_STAGE_SCOPE_SELFTEST', 'scope_key', p_scope_key, 'scope_sha256', sc.scope_sha256, 'run_at', now(), 'actual', x,
    'snapshot_unchanged_after_selftest', lib_registry_norm_snapshot() = snap0,
    'pass', (x->>'check_ok')::boolean and x->'check_modified_bytes' ? 'presented_scope_sha256_differs_from_stored' and x->>'execute_while_draft' = 'rejected'
      and x->>'execute' = 'executed' and (x->>'inserted')::int = n and (x->>'stage_rows_in_batch')::int = n and (x->>'preferred_in_batch')::int = 0
      and (x->>'non_stage_unchanged')::boolean and x->>'replay' = 'rejected' and x->>'rollback' = 'rolled_back' and (x->>'rows_deleted')::int = n
      and (x->>'snapshot_equal_after_rollback')::boolean);
end $fn$;

-- 8) Quyền: chỉ service_role.
do $$ declare f text; begin
  foreach f in array array['lib_registry_norm_snapshot()','lib_registry_norm_check(text,text)','lib_registry_norm_preview(text,text)','lib_registry_norm_execute(text,text)',
    'lib_registry_norm_readback(text)','lib_registry_norm_rollback(text,text)','lib_registry_stage_scope_check(text,text)','lib_registry_stage_scope_execute(text,text)',
    'lib_registry_stage_scope_rollback(text,text)','lib_registry_norm_selftest(text)','lib_registry_stage_scope_selftest(text)'] loop
    execute format('revoke all on function invstock.%s from public, anon, authenticated', f);
    execute format('grant execute on function invstock.%s to service_role', f);
  end loop;
end $$;

insert into lib_registry_log (object, object_id, action, actor, before, after)
values ('test', 'REG14_APPLY', 'migration_apply', null, null, jsonb_build_object('migration', '20261218_reg_14_normalization_scope', 'writes_to_observations', 0));
