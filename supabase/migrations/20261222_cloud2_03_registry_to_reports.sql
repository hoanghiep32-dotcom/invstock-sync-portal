-- Quy ước Cloud 2 bản 2 (22/12/2026): manifest phát hành của bản xuất Metric Registry xếp vào hộp thư đi "reports" (04_SYNC_REPORTS).
-- Manifest đã xếp trước đây (folder = interface) không bị xếp lại lần hai.
create or replace function invstock.lib_registry_queue_manifest() returns trigger
language plpgsql security definer set search_path = invstock, public, extensions as $$
declare t text; fn text;
begin
  if new.manifest is null then return new; end if;
  t := new.manifest::text;
  fn := regexp_replace(coalesce(new.file_name, 'METRIC_REGISTRY_v' || lpad(new.version::text, 3, '0') || '.json'), '\.json$', '') || '_RELEASE_MANIFEST.json';
  if exists (select 1 from lib_registry_outbox where file_name = fn) then return new; end if;
  insert into lib_registry_outbox (folder, file_name, mime, body_text, sha256, bytes)
  values ('reports', fn, 'application/json', t, encode(digest(convert_to(t, 'UTF8'), 'sha256'), 'hex'), octet_length(convert_to(t, 'UTF8')))
  on conflict (folder, file_name) do nothing;
  return new;
end $$;
