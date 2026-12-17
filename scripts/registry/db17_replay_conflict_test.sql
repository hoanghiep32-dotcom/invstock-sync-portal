do $$
declare p invstock.lib_registry_stage_packages; meta jsonb; dk text; n0 int; n1 int; nprod0 bigint; r1 jsonb; res jsonb := '{}'::jsonb;
  upd jsonb; man jsonb; rdy jsonb; ut text; mt text; rt text; files jsonb;
begin
  select * into p from invstock.lib_registry_stage_packages order by package_id desc limit 1;
  dk := p.delivery_key;
  meta := jsonb_build_object('folder','_SANDBOX','zip_name',p.zip_name,'zip_sha256',p.zip_sha256,'drive_file_id',p.drive_file_id,'drive_md5',p.drive_md5);
  select count(*) into n0 from invstock.lib_observations_stage where stage_batch = dk;
  select count(*) into nprod0 from invstock.lib_observations;
  -- 1) nạp lặp đúng bytes
  r1 := invstock.lib_registry_stage_package(meta, p.raw_files, true);
  select count(*) into n1 from invstock.lib_observations_stage where stage_batch = dk;
  res := res || jsonb_build_object('replay', jsonb_build_object('status', r1->>'status', 'stage', r1->'stage', 'stage_rows_before', n0, 'stage_rows_after', n1));
  -- 2) cùng khóa, khác bytes (đổi 1 giá trị, băm lại manifest + READY cho hợp lệ) → xung đột
  upd := jsonb_set((p.raw_files->>'update.json')::jsonb, '{observations,0,value}', '8039.5'); ut := upd::text;
  man := (p.raw_files->>'manifest.json')::jsonb;
  man := jsonb_set(man, '{files}', (select jsonb_agg(case when x->>'relative_path' = 'update.json'
           then x || jsonb_build_object('sha256', encode(extensions.digest(convert_to(ut,'UTF8'),'sha256'),'hex'), 'bytes', octet_length(convert_to(ut,'UTF8'))) else x end) from jsonb_array_elements(man->'files') x));
  mt := man::text;
  rdy := jsonb_set((p.raw_files->>'READY.json')::jsonb, '{manifest_sha256}', to_jsonb(encode(extensions.digest(convert_to(mt,'UTF8'),'sha256'),'hex'))); rt := rdy::text;
  files := p.raw_files || jsonb_build_object('update.json', ut, 'manifest.json', mt, 'READY.json', rt);
  begin perform invstock.lib_registry_stage_package(meta, files, true); res := res || '{"same_key_changed_bytes":"accepted"}';
  exception when sqlstate 'P0001' then res := res || jsonb_build_object('same_key_changed_bytes', sqlerrm); end;
  -- 3) khóa mới nhưng cùng source_obs_id, nội dung khác → xung đột cấp dòng
  ut := (jsonb_set(upd, '{delivery_key}', to_jsonb(dk || '-X')))::text;
  man := jsonb_set(jsonb_set(man, '{delivery_key}', to_jsonb(dk || '-X')), '{files}', (select jsonb_agg(case when x->>'relative_path' = 'update.json'
           then x || jsonb_build_object('sha256', encode(extensions.digest(convert_to(ut,'UTF8'),'sha256'),'hex'), 'bytes', octet_length(convert_to(ut,'UTF8'))) else x end) from jsonb_array_elements(man->'files') x));
  mt := man::text;
  rt := (jsonb_set(jsonb_set(rdy, '{delivery_key}', to_jsonb(dk || '-X')), '{manifest_sha256}', to_jsonb(encode(extensions.digest(convert_to(mt,'UTF8'),'sha256'),'hex'))))::text;
  begin perform invstock.lib_registry_stage_package(meta, p.raw_files || jsonb_build_object('update.json', ut, 'manifest.json', mt, 'READY.json', rt), true); res := res || '{"new_key_same_obs_ids_changed":"accepted"}';
  exception when sqlstate 'P0001' then res := res || jsonb_build_object('new_key_same_obs_ids_changed', sqlerrm); end;
  -- 4) sửa file nhưng không băm lại manifest → từ chối
  begin perform invstock.lib_registry_stage_package(meta, p.raw_files || jsonb_build_object('update.json', (upd)::text), true); res := res || '{"tampered_file":"accepted"}';
  exception when sqlstate 'P0001' then res := res || jsonb_build_object('tampered_file', sqlerrm); end;
  -- 5) đổi kind để vượt rào → từ chối; 6) ngoài thư mục allowlist → từ chối
  begin perform invstock.lib_registry_stage_package(meta, p.raw_files || jsonb_build_object('READY.json', (jsonb_set((p.raw_files->>'READY.json')::jsonb, '{kind}', '"INTELLIGENCE_UPDATE"'))::text), true); res := res || '{"kind_changed":"accepted"}';
  exception when sqlstate 'P0001' then res := res || jsonb_build_object('kind_changed', sqlerrm); end;
  begin perform invstock.lib_registry_stage_package(meta || '{"folder":"01_INTELLIGENCE"}', p.raw_files, true); res := res || '{"outside_allowlist":"accepted"}';
  exception when sqlstate 'P0001' then res := res || jsonb_build_object('outside_allowlist', sqlerrm); end;
  res := res || jsonb_build_object('lib_observations_unchanged', (select count(*) from invstock.lib_observations) = nprod0,
    'pass', r1->>'status' = 'replay_idempotent' and n1 = n0 and (r1->'stage'->>'inserted')::int = 0
            and res->>'same_key_changed_bytes' like 'stage_reject: delivery_key_conflict%' and res->>'new_key_same_obs_ids_changed' like 'stage_reject: replay_conflict%'
            and res->>'tampered_file' like 'stage_reject: file_hash_mismatch%' and res->>'kind_changed' like 'stage_reject: %' and res->>'outside_allowlist' = 'stage_reject: acl'
            and (select count(*) from invstock.lib_observations) = nprod0);
  raise exception using errcode = 'P0099', message = res::text;
end $$;
