-- Metric Registry giai đoạn 1 (bổ sung theo tiêu chí nghiệm thu Research 17/12/2026). Chỉ thêm cột/bảng/ràng buộc,
-- không xóa dữ liệu. Một thay đổi dữ liệu duy nhất: điền period_start cho các quan sát Q/FY/YTD/TTM hiện có (28 dòng MBB),
-- tính từ ngày kết thúc năm tài chính khai trong lib_entities (MBB 31/12), mỗi dòng ghi before/after vào lib_registry_log.
-- Hoàn tác: xem cuối file.

set search_path = invstock, public;

-- 1) Danh mục chỉ tiêu: nhóm/ngành mới + đề xuất gốc của Research
alter table lib_metric_defs drop constraint if exists lib_metric_defs_grp_check;
alter table lib_metric_defs add constraint lib_metric_defs_grp_check check (grp = any (array[
  'scale','results','credit','efficiency','liquidity','per_share','ownership','capital','corporate_action',
  'cash_flow','operations','market','valuation']));
alter table lib_metric_defs drop constraint if exists lib_metric_defs_sector_check;
alter table lib_metric_defs add constraint lib_metric_defs_sector_check check (sector = any (array[
  'bank','cross','market','real_estate','retail_jewelry','technology']));
alter table lib_metric_defs
  add column if not exists proposal jsonb not null default '{}'::jsonb,
  add column if not exists proposal_source text;
comment on column lib_metric_defs.proposal is 'Đề xuất gốc của Research (variants, period/scope/unit rule, dimension candidates…), giữ nguyên để nghiệm thu.';

-- 2) Quan hệ giữa các mã (BANK_* → CORP_* …). Thay cho việc gán parent_metric_id khi quan hệ còn điều kiện.
create table if not exists lib_metric_relations (
  rel_id bigserial primary key,
  child_metric_id text not null references lib_metric_defs(metric_id),
  parent_metric_id text not null references lib_metric_defs(metric_id),
  relation text not null check (relation in ('CONDITIONAL_EQUIVALENCE','COMPONENT_OF','DERIVED_FROM','VARIANT_OF')),
  compare_allowed boolean not null default false,
  condition text,
  extra jsonb,
  status text not null default 'proposed' check (status in ('proposed','accepted','retired')),
  source_file text, source_sha256 text,
  decided_by uuid, decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (child_metric_id, parent_metric_id, relation),
  check (child_metric_id <> parent_metric_id)
);

-- 3) Entity Registry: thông tin pháp lý, hiệu lực, năm tài chính; quan hệ sở hữu theo thời gian
alter table lib_entities
  add column if not exists legal_name text,
  add column if not exists aliases text[] not null default '{}',
  add column if not exists exchange text,
  add column if not exists fiscal_year_end text check (fiscal_year_end ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'),
  add column if not exists valid_from date,
  add column if not exists valid_to date,
  add column if not exists status text not null default 'active' check (status in ('draft','active','retired')),
  add column if not exists source text,
  add column if not exists updated_at timestamptz not null default now();
alter table lib_entities drop constraint if exists lib_entities_valid_order;
alter table lib_entities add constraint lib_entities_valid_order check (valid_to is null or valid_from is null or valid_from <= valid_to);

create table if not exists lib_entity_relations (
  rel_id bigserial primary key,
  parent_entity_id text not null references lib_entities(entity_id),
  child_entity_id text not null references lib_entities(entity_id),
  basis text not null check (basis in ('direct','effective','voting')),
  pct numeric check (pct is null or (pct >= 0 and pct <= 100)),
  as_of date,
  valid_from date, valid_to date,
  status text not null default 'proposed' check (status in ('proposed','accepted','retired')),
  source text, note text,
  created_at timestamptz not null default now(),
  check (parent_entity_id <> child_entity_id),
  check (valid_to is null or valid_from is null or valid_from <= valid_to)
);
create unique index if not exists lib_entity_relations_key on lib_entity_relations (parent_entity_id, child_entity_id, basis, coalesce(as_of, '0001-01-01'::date)) where status <> 'retired';

update lib_entities set legal_name = 'Ngân hàng Thương mại Cổ phần Quân đội', exchange = 'HOSE', fiscal_year_end = '12-31',
  source = coalesce(source, 'core_seed_2026-12-17'), updated_at = now()
where entity_id = 'ENT_MBB' and fiscal_year_end is null;

insert into lib_entities (entity_id, name, legal_name, kind, ticker, exchange, fiscal_year_end, status, source, note) values
  ('ENT_NVL', 'Novaland', 'Công ty Cổ phần Tập đoàn Đầu tư Địa ốc No Va', 'company', 'NVL', 'HOSE', '12-31', 'active', 'core_seed_2026-12-17', 'Pilot Intelligence; năm tài chính theo năm dương lịch.'),
  ('ENT_PNJ', 'PNJ', 'Công ty Cổ phần Vàng bạc Đá quý Phú Nhuận', 'company', 'PNJ', 'HOSE', '12-31', 'active', 'core_seed_2026-12-17', 'Pilot Intelligence; năm tài chính theo năm dương lịch.'),
  ('ENT_FPT', 'FPT', 'Công ty Cổ phần FPT', 'company', 'FPT', 'HOSE', '12-31', 'active', 'core_seed_2026-12-17', 'Pilot Intelligence; năm tài chính theo năm dương lịch.')
on conflict (entity_id) do nothing;

-- 4) Quan sát: quy tắc kỳ + nguồn ưu tiên không mặc định
alter table lib_registry_log drop constraint if exists lib_registry_log_object_check;
alter table lib_registry_log add constraint lib_registry_log_object_check check (object = any (array[
  'metric','alias','entity','export','observation','relation','entity_relation','receipt','batch']));
alter table lib_observations add column if not exists preferred_reason text;
alter table lib_observations alter column is_preferred set default false;

with fye as (
  select o.obs_id, o.period_type, o.period_end, o.period_start,
         case o.period_type
           when 'Q'   then (date_trunc('quarter', o.period_end))::date
           when 'FY'  then (o.period_end - interval '1 year' + interval '1 day')::date
           when 'YTD' then (date_trunc('year', o.period_end))::date
           when 'TTM' then (o.period_end - interval '1 year' + interval '1 day')::date
         end as new_start
  from lib_observations o
  join lib_entities e on e.ticker = o.ticker and e.kind = 'company' and e.fiscal_year_end = '12-31'
  where o.period_type <> 'POINT' and o.period_start is null
), upd as (
  update lib_observations o set period_start = f.new_start
  from fye f where o.obs_id = f.obs_id
  returning o.obs_id, o.ticker, o.metric_id, o.period_type, o.period_end, o.period_raw, o.period_start
)
insert into lib_registry_log (object, object_id, action, actor, before, after)
select 'observation', u.obs_id::text, 'backfill_period_start', null,
       jsonb_build_object('period_start', null),
       jsonb_build_object('period_start', u.period_start, 'period_type', u.period_type, 'period_end', u.period_end, 'period_raw', u.period_raw,
                          'basis', 'lib_entities.fiscal_year_end=12-31', 'ticker', u.ticker, 'metric_id', u.metric_id)
from upd u;

alter table lib_observations drop constraint if exists obs_period_start_for_ytd_ttm;
alter table lib_observations drop constraint if exists obs_period_start_rule;
alter table lib_observations add constraint obs_period_start_rule check (
  (period_type = 'POINT' and period_start is null) or (period_type <> 'POINT' and period_start is not null)) not valid;
alter table lib_observations validate constraint obs_period_start_rule;

-- 5) Ánh xạ: giữ route gốc của Research, thêm loại MODEL_ONLY (dự phóng / mô hình / canonical, không phải quan sát)
alter table lib_metric_aliases
  add column if not exists route_raw text,
  add column if not exists meta jsonb not null default '{}'::jsonb,
  add column if not exists batch_key text;
alter table lib_metric_aliases drop constraint if exists lib_metric_aliases_action_check;
alter table lib_metric_aliases add constraint lib_metric_aliases_action_check check (action = any (array[
  'REUSE_EXISTING','NEW_DEFINITION','HOLD_DEFINITION','HOLD_PERIOD_SCOPE','HOLD_STAKE_BASIS','DERIVED_ONLY',
  'GAP_ONLY','EVENT_ONLY','SCENARIO_ONLY','MODEL_ONLY','UNKNOWN']));
alter table lib_metric_aliases drop constraint if exists alias_target_needed;
alter table lib_metric_aliases add constraint alias_target_needed check (
  action = any (array['SCENARIO_ONLY','UNKNOWN','MODEL_ONLY','GAP_ONLY','EVENT_ONLY']) or target_metric_id is not null);
create index if not exists lib_metric_aliases_batch on lib_metric_aliases (batch_key);

-- 6) Biên nhận cho mỗi lô Research giao (accepted / held / rejected)
create table if not exists lib_registry_receipts (
  receipt_id bigserial primary key,
  receipt_key text not null unique,
  batch_key text not null,
  source_file_name text not null,
  source_file_id text,
  source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),
  status text not null check (status in ('accepted','held','rejected')),
  registry_version integer,
  counts jsonb not null default '{}'::jsonb,
  reasons jsonb not null default '[]'::jsonb,
  body jsonb not null,
  drive_file_id text,
  uploaded_at timestamptz,
  created_at timestamptz not null default now()
);

-- 7) Bản xuất: thời điểm hiệu lực, trạng thái duyệt, nội dung chính xác từng byte, file trên Cloud 2
alter table lib_registry_exports
  add column if not exists effective_at timestamptz,
  add column if not exists approval_status text not null default 'for_acceptance' check (approval_status in ('for_acceptance','approved','superseded')),
  add column if not exists approved_by uuid,
  add column if not exists approved_at timestamptz,
  add column if not exists file_name text,
  add column if not exists body_text text,
  add column if not exists drive_file_id text,
  add column if not exists uploaded_at timestamptz;

alter table lib_metric_relations enable row level security;
alter table lib_entity_relations enable row level security;
alter table lib_registry_receipts enable row level security;
revoke all on lib_metric_relations, lib_entity_relations, lib_registry_receipts from anon, authenticated;
grant all on lib_metric_relations, lib_entity_relations, lib_registry_receipts to service_role;
grant usage, select on sequence lib_metric_relations_rel_id_seq, lib_entity_relations_rel_id_seq, lib_registry_receipts_receipt_id_seq to service_role;

-- 8) Bản xuất dựng hoàn toàn trong database: nội dung = body::text (thứ tự khóa jsonb cố định), sha256 trên đúng chuỗi đó.
create or replace function invstock.lib_registry_build_export(p_effective_at timestamptz default now(), p_actor uuid default null)
returns table (export_id bigint, version integer, sha256 text, bytes integer, file_name text)
language plpgsql security definer set search_path = invstock, public, extensions as $$
#variable_conflict use_column
declare v integer; b jsonb; t text; h text; fn text; eid bigint;
begin
  perform pg_advisory_xact_lock(hashtext('lib_registry_export'));
  select coalesce(max(e.version), 0) + 1 into v from lib_registry_exports e;
  b := jsonb_build_object(
    'kind', 'INVSTOCK_METRIC_REGISTRY',
    'registry_version', v,
    'effective_at', p_effective_at,
    'approval_status', 'for_acceptance',
    'issued_by', 'Core',
    'rules', jsonb_build_array(
      'Chỉ mã status=active được nhập vào bảng quan sát; draft/hold chỉ để nghiệm thu và góp ý. Chuyển active do Founder quyết.',
      'Ánh xạ có version; đổi ánh xạ = version mới, không ghi đè. Gói gốc và hash không bị sửa.',
      'Kỳ Q/FY/YTD/TTM có period_start và period_end; POINT chỉ có ngày as-of (period_start null). Không suy năm tài chính: lấy từ lib_entities.fiscal_year_end.',
      'Nhiều nguồn cùng kỳ được giữ song song; mỗi định danh kỳ có tối đa một nguồn ưu tiên đủ điều kiện, có thể không có.',
      'null ≠ 0; null phải có lý do. Ánh xạ không nâng trạng thái xác minh. Quan hệ BANK→CORP chỉ có điều kiện, compare_allowed=false cho tới khi duyệt.'),
    'counts', jsonb_build_object(
      'metrics', (select count(*) from lib_metric_defs),
      'metrics_by_status', (select jsonb_object_agg(s, n) from (select status s, count(*) n from lib_metric_defs group by 1) x),
      'relations', (select count(*) from lib_metric_relations where status <> 'retired'),
      'entities', (select count(*) from lib_entities),
      'entity_relations', (select count(*) from lib_entity_relations where status <> 'retired'),
      'aliases', (select count(*) from lib_metric_aliases where status <> 'retired'),
      'aliases_import_allowed', (select count(*) from lib_metric_aliases where status <> 'retired' and import_allowed)),
    'metrics', (select coalesce(jsonb_agg(to_jsonb(d) - 'updated_at' order by d.metric_id), '[]'::jsonb) from lib_metric_defs d),
    'relations', (select coalesce(jsonb_agg(to_jsonb(r) - 'created_at' - 'decided_by' order by r.rel_id), '[]'::jsonb) from lib_metric_relations r where r.status <> 'retired'),
    'entities', (select coalesce(jsonb_agg(to_jsonb(e) - 'created_at' - 'updated_at' order by e.entity_id), '[]'::jsonb) from lib_entities e),
    'entity_relations', (select coalesce(jsonb_agg(to_jsonb(r) - 'created_at' order by r.rel_id), '[]'::jsonb) from lib_entity_relations r where r.status <> 'retired'),
    'aliases', (select coalesce(jsonb_agg(to_jsonb(a) - 'created_at' - 'decided_by' - 'decided_at' order by a.ticker, a.source_system, a.legacy_key, a.alias_version), '[]'::jsonb)
                from lib_metric_aliases a where a.status <> 'retired'),
    'receipts', (select coalesce(jsonb_agg(jsonb_build_object('receipt_key', r.receipt_key, 'batch_key', r.batch_key, 'source_file_name', r.source_file_name,
                  'source_sha256', r.source_sha256, 'status', r.status) order by r.receipt_id), '[]'::jsonb) from lib_registry_receipts r)
  );
  t := b::text;
  h := encode(digest(convert_to(t, 'UTF8'), 'sha256'), 'hex');
  fn := format('METRIC_REGISTRY_v%s_%s.json', lpad(v::text, 3, '0'), to_char(p_effective_at at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD'));
  insert into lib_registry_exports (version, sha256, bytes, body, body_text, created_by, effective_at, approval_status, file_name)
  values (v, h, octet_length(convert_to(t, 'UTF8')), b, t, p_actor, p_effective_at, 'for_acceptance', fn)
  returning lib_registry_exports.export_id into eid;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('export', v::text, 'export', p_actor, null, jsonb_build_object('sha256', h, 'file_name', fn, 'effective_at', p_effective_at));
  return query select eid, v, h, octet_length(convert_to(t, 'UTF8')), fn;
end $$;
revoke all on function invstock.lib_registry_build_export(timestamptz, uuid) from public, anon, authenticated;
grant execute on function invstock.lib_registry_build_export(timestamptz, uuid) to service_role;

-- Hoàn tác (chỉ khi cần):
--   alter table lib_observations drop constraint obs_period_start_rule;
--   update lib_observations o set period_start = null from lib_registry_log l
--     where l.object = 'observation' and l.action = 'backfill_period_start' and l.object_id = o.obs_id::text;
--   alter table lib_observations alter column is_preferred set default true;
--   drop function invstock.lib_registry_build_export(timestamptz, uuid);
--   drop table lib_registry_receipts, lib_entity_relations, lib_metric_relations;
--   (các cột thêm mới có thể để lại vô hại)
