-- Registry W1: mỗi bản xuất có manifest → tự xếp file manifest phát hành vào hộp thư đi (00_DATA_INTERFACE).
-- Nội dung = manifest::text (thứ tự khóa jsonb cố định), sha256 trên đúng chuỗi đó. Rollback: drop trigger + function.
set search_path = invstock, public, extensions;

create or replace function invstock.lib_registry_queue_manifest() returns trigger
language plpgsql security definer set search_path = invstock, public, extensions as $$
declare t text; fn text;
begin
  if new.manifest is null then return new; end if;
  t := new.manifest::text;
  fn := regexp_replace(coalesce(new.file_name, 'METRIC_REGISTRY_v' || lpad(new.version::text, 3, '0') || '.json'), '\.json$', '') || '_RELEASE_MANIFEST.json';
  insert into lib_registry_outbox (folder, file_name, mime, body_text, sha256, bytes)
  values ('interface', fn, 'application/json', t, encode(digest(convert_to(t, 'UTF8'), 'sha256'), 'hex'), octet_length(convert_to(t, 'UTF8')))
  on conflict (folder, file_name) do nothing;
  return new;
end $$;

drop trigger if exists lib_registry_exports_queue_manifest on lib_registry_exports;
create trigger lib_registry_exports_queue_manifest after insert or update of manifest on lib_registry_exports
  for each row execute function invstock.lib_registry_queue_manifest();
