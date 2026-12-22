-- Hoàn tác 20261222_sec_01_search_path_revoke.sql.
alter function invstock.intel_date(text) reset search_path;
alter function invstock.intel_text_array(jsonb) reset search_path;
alter function invstock.lib_observation_audit() reset search_path;
alter function invstock.lib_obs_unprefer_on_unverify() reset search_path;
alter function invstock.lib_registry_convert(numeric, text, text) reset search_path;
alter function invstock.lib_entity_verifications_append_only() reset search_path;
grant execute on function invstock.lib_registry_queue_manifest() to public;
