-- Hậu kiểm DB17 (18/12): xác minh pháp nhân có phiên bản, chặn TTM tự khai, kiểm tra lại chỉ đọc.
-- KHÔNG ghi lib_observations, KHÔNG đổi is_preferred, KHÔNG sửa vùng thử / biên nhận cũ, KHÔNG đổi cổng nhập, KHÔNG duyệt Registry.
-- Bằng chứng (link nguồn) chỉ nạp vào DB bằng lệnh riêng; repo công khai chỉ có cấu trúc.
-- Rollback: 20261218_reg_13_down.sql (khôi phục nguyên văn validator cũ từ bản lưu, đưa pháp nhân về unverified).
set search_path = invstock, public, extensions;

-- 0) Lưu nguyên văn định nghĩa validator hiện hành để hoàn tác chính xác
create table if not exists lib_registry_fn_backups (
  backup_key text primary key,
  fn_signature text not null,
  definition text not null,
  definition_sha256 text not null,
  created_at timestamptz not null default now()
);
alter table lib_registry_fn_backups enable row level security;
revoke all on lib_registry_fn_backups from anon, authenticated;
grant all on lib_registry_fn_backups to service_role;
insert into lib_registry_fn_backups (backup_key, fn_signature, definition, definition_sha256)
select 'reg_13_validate_obs_before', 'invstock.lib_registry_validate_obs(jsonb)', d, encode(digest(convert_to(d,'UTF8'),'sha256'),'hex')
from (select pg_get_functiondef('invstock.lib_registry_validate_obs(jsonb)'::regprocedure) d) x
on conflict (backup_key) do nothing;

-- 1) Hồ sơ xác minh pháp nhân: chỉ thêm, không sửa/xoá; mỗi lần xác minh hoặc thu hồi là một phiên bản mới
create table if not exists lib_entity_verifications (
  verification_id bigserial primary key,
  entity_id text not null references lib_entities(entity_id),
  version integer not null,
  decision text not null check (decision in ('source_checked','revoked')),
  checked_fields jsonb not null,
  evidence jsonb not null,
  evidence_sha256 text not null,
  research_source_file text,
  research_source_sha256 text,
  core_check jsonb not null,
  authorized_by jsonb not null,
  reason text,
  created_at timestamptz not null default now(),
  unique (entity_id, version)
);
alter table lib_entity_verifications enable row level security;
revoke all on lib_entity_verifications from anon, authenticated;
grant all on lib_entity_verifications to service_role;

create or replace function invstock.lib_entity_verifications_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'entity_verification: append-only (thu hồi bằng phiên bản mới)' using errcode = 'P0001';
end $$;
drop trigger if exists lib_entity_verifications_append_only on lib_entity_verifications;
create trigger lib_entity_verifications_append_only before update or delete on lib_entity_verifications
  for each row execute function invstock.lib_entity_verifications_append_only();

-- 2) Xác minh một pháp nhân: kiểm đủ danh tính, mã, sàn, niên độ khớp DB; một pháp nhân mỗi lần; ghi nhật ký
create or replace function invstock.lib_entity_verify(p_entity_id text, p_expected jsonb, p_evidence jsonb,
  p_research_file text, p_research_sha256 text, p_core_check jsonb, p_authorized_by jsonb)
returns jsonb language plpgsql security definer set search_path = invstock, public, extensions as $$
declare e lib_entities; n_same int; v int; rr text[] := '{}'; ev_sha text;
begin
  select * into e from lib_entities where entity_id = p_entity_id for update;
  if not found then raise exception 'entity_verify_reject: ["entity_not_found"]' using errcode = 'P0001'; end if;
  if e.kind <> 'company' then rr := array_append(rr, 'kind_not_company'); end if;
  if coalesce(e.status,'') <> 'active' then rr := array_append(rr, 'entity_not_active'); end if;
  if e.verification = 'source_checked' then rr := array_append(rr, 'already_source_checked'); end if;
  if e.legal_name is distinct from p_expected->>'legal_name' then rr := array_append(rr, 'legal_name_mismatch'); end if;
  if e.ticker is distinct from p_expected->>'ticker' then rr := array_append(rr, 'ticker_mismatch'); end if;
  if e.exchange is distinct from p_expected->>'exchange' then rr := array_append(rr, 'exchange_mismatch'); end if;
  if e.fiscal_year_end is distinct from p_expected->>'fiscal_year_end' then rr := array_append(rr, 'fiscal_year_end_mismatch'); end if;
  if p_expected->'fiscal_period' is distinct from jsonb_build_array('01-01', e.fiscal_year_end) then rr := array_append(rr, 'fiscal_period_mismatch'); end if;
  select count(*) into n_same from lib_entities where ticker = e.ticker and kind = 'company';
  if n_same <> 1 then rr := array_append(rr, format('ticker_not_unique:%s', n_same)); end if;
  if coalesce(p_evidence#>>'{annual_period,url}','') = '' or coalesce(p_evidence#>>'{annual_period,locator}','') = '' then rr := array_append(rr, 'annual_period_evidence_missing'); end if;
  if coalesce(p_evidence#>>'{identity,locator}','') = '' then rr := array_append(rr, 'identity_evidence_missing'); end if;
  if coalesce(p_evidence#>>'{exchange,locator}','') = '' then rr := array_append(rr, 'exchange_evidence_missing'); end if;
  if coalesce(p_core_check->>'checked_by','') = '' or coalesce(p_core_check->>'method','') = '' then rr := array_append(rr, 'core_check_missing'); end if;
  if coalesce(p_authorized_by->>'by','') = '' or coalesce(p_authorized_by->>'message_ref','') = '' then rr := array_append(rr, 'authorization_missing'); end if;
  if cardinality(rr) > 0 then raise exception 'entity_verify_reject: %', to_jsonb(rr) using errcode = 'P0001'; end if;

  select coalesce(max(version),0) + 1 into v from lib_entity_verifications where entity_id = p_entity_id;
  ev_sha := encode(digest(convert_to(p_evidence::text,'UTF8'),'sha256'),'hex');
  insert into lib_entity_verifications (entity_id, version, decision, checked_fields, evidence, evidence_sha256, research_source_file, research_source_sha256, core_check, authorized_by)
  values (p_entity_id, v, 'source_checked',
          jsonb_build_object('legal_name', e.legal_name, 'ticker', e.ticker, 'exchange', e.exchange, 'fiscal_year_end', e.fiscal_year_end, 'fiscal_period', p_expected->'fiscal_period'),
          p_evidence, ev_sha, p_research_file, p_research_sha256, p_core_check, p_authorized_by);
  update lib_entities set verification = 'source_checked', evidence = format('lib_entity_verifications:%s:v%s', p_entity_id, v), updated_at = now() where entity_id = p_entity_id;
  insert into lib_registry_log (object, object_id, action, before, after)
  values ('entity', p_entity_id, 'verify_source_checked', jsonb_build_object('verification', e.verification, 'evidence', e.evidence),
          jsonb_build_object('verification', 'source_checked', 'version', v, 'evidence_sha256', ev_sha, 'authorized_by', p_authorized_by));
  return jsonb_build_object('status','source_checked','entity_id',p_entity_id,'version',v,'evidence_sha256',ev_sha);
end $$;

create or replace function invstock.lib_entity_verification_revoke(p_entity_id text, p_reason text, p_authorized_by jsonb)
returns jsonb language plpgsql security definer set search_path = invstock, public, extensions as $$
declare e lib_entities; v int;
begin
  select * into e from lib_entities where entity_id = p_entity_id for update;
  if not found or e.verification <> 'source_checked' then raise exception 'entity_revoke_reject: not_source_checked' using errcode = 'P0001'; end if;
  if coalesce(btrim(p_reason),'') = '' then raise exception 'entity_revoke_reject: reason_missing' using errcode = 'P0001'; end if;
  select coalesce(max(version),0) + 1 into v from lib_entity_verifications where entity_id = p_entity_id;
  insert into lib_entity_verifications (entity_id, version, decision, checked_fields, evidence, evidence_sha256, core_check, authorized_by, reason)
  values (p_entity_id, v, 'revoked', '{}'::jsonb, '{}'::jsonb, encode(digest(convert_to('{}','UTF8'),'sha256'),'hex'), '{}'::jsonb, coalesce(p_authorized_by,'{}'::jsonb), p_reason);
  update lib_entities set verification = 'unverified', evidence = null, updated_at = now() where entity_id = p_entity_id;
  insert into lib_registry_log (object, object_id, action, before, after)
  values ('entity', p_entity_id, 'verify_revoked', jsonb_build_object('verification', e.verification, 'evidence', e.evidence), jsonb_build_object('verification','unverified','version',v,'reason',p_reason));
  return jsonb_build_object('status','revoked','entity_id',p_entity_id,'version',v);
end $$;

-- 3) Validator: TTM của pháp nhân chưa kiểm nguồn luôn bị giữ; trường calendar_checked tự khai không còn tác dụng
do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('invstock.lib_registry_validate_obs(jsonb)'::regprocedure);
  n := replace(d,
    $a$if pt = 'TTM' and coalesce((p_obs->>'calendar_checked')::boolean, false) is not true then holds := array_append(holds, 'ttm_needs_source_checked_fiscal_calendar');$a$,
    $b$if pt = 'TTM' then holds := array_append(holds, 'ttm_needs_source_checked_fiscal_calendar');$b$);
  if n = d then raise exception 'reg_13: validator TTM pattern not found' using errcode = 'P0001'; end if;
  execute n;
end $do$;

-- 4) Kiểm tra lại chỉ đọc cho vùng thử (không ghi gì; trả từng dòng: kết quả gốc vs kết quả mới)
create or replace function invstock.lib_registry_trial_revalidate(p_scope_key text)
returns jsonb language plpgsql stable security definer set search_path = invstock, public, extensions as $$
declare sc lib_registry_trial_scopes; rows jsonb; ent jsonb;
begin
  select * into sc from lib_registry_trial_scopes where scope_key = p_scope_key;
  if not found then raise exception 'trial_revalidate: scope_not_found' using errcode = 'P0001'; end if;
  select to_jsonb(x) into ent from (
    select e.entity_id, e.verification, e.evidence, e.fiscal_year_end, e.exchange, e.legal_name,
           (select jsonb_build_object('version', v.version, 'decision', v.decision, 'evidence_sha256', v.evidence_sha256, 'created_at', v.created_at)
              from lib_entity_verifications v where v.entity_id = e.entity_id order by v.version desc limit 1) as latest_verification
    from lib_entities e where e.entity_id = (sc.scope_text::jsonb)->>'issuer') x;
  select coalesce(jsonb_agg(jsonb_build_object(
      'source_obs_id', t.source_obs_id, 'projection_id', t.projection_id, 'metric_id', t.metric_id, 'period_type', t.period_type,
      'original_validation', t.validation,
      'current_validation', lib_registry_validate_obs(p.projected_obs),
      'projected_obs_has_calendar_checked', p.projected_obs ? 'calendar_checked',
      'projection_hash_match', p.raw_row_sha256_canonical = t.raw_row_sha256_canonical,
      'stage_hash_match', s.content_sha256 = t.raw_content_sha256,
      'is_preferred', t.is_preferred) order by t.source_obs_id), '[]'::jsonb)
    into rows
  from lib_observations_trial t
  join lib_registry_projections p on p.projection_id = t.projection_id
  join lib_observations_stage s on s.obs_id = t.stage_obs_id
  where t.trial_scope_key = p_scope_key;
  return jsonb_build_object('kind','INVSTOCK_TRIAL_READONLY_REVALIDATION','mode','read_only_no_write','checked_at', now(),
    'scope_key', p_scope_key, 'scope_sha256', sc.scope_sha256, 'registry_version', sc.registry_version, 'registry_sha256', sc.registry_sha256,
    'scope_status', sc.status || '/' || sc.executions, 'entity', ent, 'rows', rows,
    'summary', jsonb_build_object(
      'rows', jsonb_array_length(rows),
      'current_valid', (select count(*) from jsonb_array_elements(rows) r where r#>>'{current_validation,status}' = 'valid'),
      'current_calendar_warnings', (select count(*) from jsonb_array_elements(rows) r where r->'current_validation'->'warnings' ? 'issuer_fiscal_calendar_not_source_checked'),
      'original_calendar_warnings', (select count(*) from jsonb_array_elements(rows) r where r->'original_validation'->'warnings' ? 'issuer_fiscal_calendar_not_source_checked'),
      'hash_mismatches', (select count(*) from jsonb_array_elements(rows) r where not ((r->>'projection_hash_match')::boolean and (r->>'stage_hash_match')::boolean)),
      'preferred', (select count(*) from jsonb_array_elements(rows) r where (r->>'is_preferred')::boolean)));
end $$;

-- 5) Tự kiểm TTM / lịch tự khai (mọi thay đổi trạng thái chạy trong khối huỷ)
create or replace function invstock.lib_registry_ttm_selftest()
returns jsonb language plpgsql security definer set search_path = invstock, public, extensions as $$
declare cases jsonb := '[]'::jsonb; base jsonb; res jsonb; msg text; unv text; mbb_state text;
begin
  base := jsonb_build_object('metric_id','BANK_ROE_TTM','period_type','TTM','period_start','2025-10-01','period_end','2026-09-30','scope','consolidated',
    'value',10,'unit','%','nature','REPORTED','source_locator','synthetic selftest',
    'dims', jsonb_build_object('roe_method','x','provider_id','x','equity_basis','x','profit_basis','x','measurement_basis','THIRD_PARTY_AS_REPORTED','consolidation_basis','AS_REPORTED_PERIMETER'));
  select ticker into unv from lib_entities where kind='company' and verification='unverified' and fiscal_year_end='12-31' and ticker is not null order by entity_id limit 1;
  select verification into mbb_state from lib_entities where entity_id='ENT_MBB';

  -- T1: pháp nhân chưa kiểm + TTM + calendar_checked=true → hold
  res := lib_registry_validate_obs(base || jsonb_build_object('ticker', unv, 'calendar_checked', true));
  cases := cases || jsonb_build_object('case','unverified + TTM + calendar_checked=true → hold','ticker',unv,'actual',res,'pass', res->>'status'='hold' and res->'holds' ? 'ttm_needs_source_checked_fiscal_calendar');
  -- T2: pháp nhân chưa kiểm + TTM không cờ → hold
  res := lib_registry_validate_obs(base || jsonb_build_object('ticker', unv));
  cases := cases || jsonb_build_object('case','unverified + TTM → hold','ticker',unv,'actual',res,'pass', res->>'status'='hold' and res->'holds' ? 'ttm_needs_source_checked_fiscal_calendar');
  -- T3: pháp nhân chưa kiểm + Q → valid kèm cảnh báo lịch (không đổi hành vi cũ)
  res := lib_registry_validate_obs(jsonb_build_object('ticker',unv,'metric_id','BANK_PBT','period_type','Q','period_start','2026-07-01','period_end','2026-09-30','scope','consolidated',
     'value',1,'unit','tỷ VND','nature','REPORTED','source_locator','synthetic selftest','dims',jsonb_build_object('measurement_basis','AS_REPORTED','consolidation_basis','AS_REPORTED_PERIMETER'),'calendar_checked',true));
  cases := cases || jsonb_build_object('case','unverified + Q + calendar_checked → valid, vẫn cảnh báo lịch','ticker',unv,'actual',res,'pass', res->>'status'='valid' and res->'warnings' ? 'issuer_fiscal_calendar_not_source_checked');
  -- T4: MBB bị thu hồi tạm (khối huỷ) → TTM MBB hold dù calendar_checked
  begin
    if mbb_state = 'source_checked' then
      perform lib_entity_verification_revoke('ENT_MBB','selftest (huỷ ngay)', '{"by":"selftest"}'::jsonb);
    end if;
    res := lib_registry_validate_obs(base || jsonb_build_object('ticker','MBB','calendar_checked',true));
    raise exception using errcode='P0099', message=res::text;
  exception when sqlstate 'P0099' then msg := sqlerrm;
  end;
  res := msg::jsonb;
  cases := cases || jsonb_build_object('case','MBB unverified (tạm) + TTM + calendar_checked → hold','actual',res,'pass', res->>'status'='hold');
  -- T5: trạng thái MBB không đổi sau khối huỷ
  cases := cases || jsonb_build_object('case','MBB verification không đổi sau tự kiểm','actual',(select verification from lib_entities where entity_id='ENT_MBB'),
     'pass', (select verification from lib_entities where entity_id='ENT_MBB') = mbb_state);
  -- T6: hồ sơ xác minh chỉ thêm (sửa bị chặn)
  begin
    if exists (select 1 from lib_entity_verifications) then
      update lib_entity_verifications set reason = 'tamper' where verification_id = (select min(verification_id) from lib_entity_verifications);
      raise exception using errcode='P0099', message='not_blocked';
    else msg := 'no_rows_skip'; end if;
  exception when sqlstate 'P0099' then msg := sqlerrm;
            when others then msg := 'blocked: ' || sqlerrm;
  end;
  cases := cases || jsonb_build_object('case','lib_entity_verifications append-only','actual',msg,'pass', msg like 'blocked:%' or msg = 'no_rows_skip');
  -- T7: xác minh sai trường bị từ chối
  begin
    perform lib_entity_verify('ENT_MBB', '{"legal_name":"Sai tên","ticker":"MBB","exchange":"HOSE","fiscal_year_end":"12-31","fiscal_period":["01-01","12-31"]}'::jsonb,
      '{}'::jsonb, null, null, '{}'::jsonb, '{}'::jsonb);
    msg := 'accepted';
  exception when others then msg := sqlerrm;
  end;
  cases := cases || jsonb_build_object('case','xác minh sai tên/thiếu bằng chứng → từ chối','actual',msg,'pass', msg like 'entity_verify_reject%');

  return jsonb_build_object('kind','INVSTOCK_TTM_CALENDAR_SELFTEST','run_at',now(),'cases',cases,
    'total', jsonb_array_length(cases), 'passed', (select count(*) from jsonb_array_elements(cases) c where (c->>'pass')::boolean));
end $$;

revoke all on function invstock.lib_entity_verify(text, jsonb, jsonb, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function invstock.lib_entity_verification_revoke(text, text, jsonb) from public, anon, authenticated;
revoke all on function invstock.lib_registry_trial_revalidate(text) from public, anon, authenticated;
revoke all on function invstock.lib_registry_ttm_selftest() from public, anon, authenticated;
grant execute on function invstock.lib_entity_verify(text, jsonb, jsonb, text, text, jsonb, jsonb) to service_role;
grant execute on function invstock.lib_entity_verification_revoke(text, text, jsonb) to service_role;
grant execute on function invstock.lib_registry_trial_revalidate(text) to service_role;
grant execute on function invstock.lib_registry_ttm_selftest() to service_role;

insert into lib_registry_log (object, object_id, action, after)
values ('test', 'REG13_APPLY', 'migration', jsonb_build_object('validator_backup_sha256', (select definition_sha256 from lib_registry_fn_backups where backup_key = 'reg_13_validate_obs_before')));
