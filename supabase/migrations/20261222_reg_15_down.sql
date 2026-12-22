-- Hoàn tác 20261222_reg_15_selftest_baselines.sql: trả hai hàm tự kiểm về đúng nguyên văn trước đó.
set search_path = invstock, public, extensions;
do $do$
declare d text;
begin
  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if md5(d) <> 'f5deef1874a16a132f377c3a6b25eb3c' then raise exception 'reg_15: w1 khác bản dự kiến, dừng'; end if;
  d := replace(d, $a$and stage_batch not in (select object_id from lib_registry_log where object = 'batch' and action = 'stage_corp_w1_source_series')) = 29,$a$,
    $b$and stage_batch not in (select object_id from lib_registry_log where object = 'batch' and action = 'stage_corp_w1_source_series')) = 0,$b$);
  if md5(d) <> '48744286d21f9b717b71004383bc39ed' then raise exception 'reg_15: w1 sau khi thay không đúng bản dự kiến, dừng'; end if;
  execute d;
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest()'::regprocedure);
  if md5(d) <> 'c4716a6bbe02fa938f8c73bcaf1849ee' then raise exception 'reg_15: b35 khác bản dự kiến, dừng'; end if;
  d := replace(d, $a$(select count(*) from lib_observations) = 124$a$,
    $b$(select count(*) from lib_observations) = (base->>'lib_observations')::int$b$);
  d := replace(d, $a$order by obs_id), '')) from lib_observations) = '7e7d20eabfd6a5ea80cfda95fc7efceb'$a$,
    $b$order by obs_id), '')) from lib_observations) = base->>'obs_md5'$b$);
  if md5(d) <> 'cf42ad56ea21b8a1685c80d5c5632425' then raise exception 'reg_15: b35 sau khi thay không đúng bản dự kiến, dừng'; end if;
  execute d;
end $do$;
