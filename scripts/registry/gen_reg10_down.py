#!/usr/bin/env python3
"""Sinh 20261217_reg_10_down.sql: gỡ reg_10 (+ reg_11), khôi phục validator reg_08, bản xuất reg_04, khóa chuỗi cũ."""
import os
H = os.path.dirname(os.path.abspath(__file__)); M = os.path.join(H, '..', '..', 'supabase', 'migrations')
def cut(fname, start, end_marker):
    s = open(os.path.join(M, fname), encoding='utf-8').read(); i = s.index(start); j = s.index(end_marker, i) + len(end_marker); return s[i:j]
validator = cut('20261217_reg_08_v002_followup.sql', 'create or replace function invstock.lib_registry_validate_obs', 'end $$;')
w1 = open(os.path.join(M, '20261217_reg_09_selftest_v2.sql'), encoding='utf-8').read(); w1 = w1[w1.index('create or replace function invstock.lib_registry_w1_selftest()'):]
export = cut('20261217_reg_04_w1_gate_rules.sql', 'create or replace function invstock.lib_registry_build_export',
             'grant execute on function invstock.lib_registry_build_export(timestamptz, uuid) to service_role;')
print(f"""-- Rollback reg_10 (+ reg_11): xóa dữ liệu staging/rà soát/fixture/alias đề xuất/quy tắc BANK35 do reg_10 tạo; khôi phục validator reg_08,
-- bản xuất reg_04, khóa chuỗi không có period_start. KHÔNG đụng lib_observations, DB17 gốc, bản xuất đã phát hành (bất biến).
-- SINH TỰ ĐỘNG bởi scripts/registry/gen_reg10_down.py.
set search_path = invstock, public, extensions;
drop function if exists invstock.lib_registry_b35_selftest();
delete from lib_observations_stage where stage_batch = 'CORP_W1_SOURCE_RECHECK_v001';
drop table if exists lib_registry_projections;
drop table if exists lib_registry_row_reviews;
drop table if exists lib_registry_reference_fixtures;
drop function if exists invstock.lib_registry_run_reference_suite(text);
drop function if exists invstock.lib_registry_fixture_obs(jsonb, text);
drop function if exists invstock.lib_registry_project_stage_row(text, integer, jsonb, uuid, text, text, text, text);
delete from lib_metric_aliases where source_system = 'research_package' and ticker = 'MBB' and legacy_key = 'CORP_SHARES_OUTSTANDING' and batch_key = 'BANK35_v001'
  and not exists (select 1 from lib_observations o where o.alias_id = lib_metric_aliases.alias_id);
delete from lib_metric_rules where source_file = 'BANK35_RESEARCH_TYPED_RULES_v001.json';
delete from lib_registry_log where (object = 'rule' and action = 'bank35_rule_v1_staged')
  or (object = 'batch' and action in ('stage_projection', 'stage_corp_w1_source_series'))
  or (object = 'test' and object_id like 'B35%');
delete from lib_registry_receipts where batch_key = 'BANK35_HANDOFF_v001';
{validator}
{export}
{w1}
drop index if exists invstock.lib_observations_source_key;
drop index if exists invstock.lib_observations_preferred_key;
create unique index lib_observations_source_key on invstock.lib_observations (ticker, metric_id, period_type, period_end, scope, definition_version, dims_key, source_vintage) where status <> 'rejected';
create unique index lib_observations_preferred_key on invstock.lib_observations (ticker, metric_id, period_type, period_end, scope, definition_version, dims_key) where status <> 'rejected' and is_preferred;
drop index if exists invstock.lib_observations_stage_source_key;
drop index if exists invstock.lib_observations_stage_preferred_key;
create unique index lib_observations_stage_ticker_metric_id_period_type_period__idx on invstock.lib_observations_stage (ticker, metric_id, period_type, period_end, scope, definition_version, dims_key, source_vintage) where status <> 'rejected';
create unique index lib_observations_stage_ticker_metric_id_period_type_period_idx1 on invstock.lib_observations_stage (ticker, metric_id, period_type, period_end, scope, definition_version, dims_key) where status <> 'rejected' and is_preferred;
alter table lib_metric_rules drop column if exists hold_only, drop column if exists limits, drop column if exists disposition, drop column if exists formula_reference_only;""")
