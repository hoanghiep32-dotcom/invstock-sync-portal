-- reg_64 (28/12/2026, lệnh Founder 25, tin cmsg_016tfZrLx9ezjKtULUQ4yNeuMRV7svwFBRKcecinYEPjDq), sau khi Founder duyệt METRIC_REGISTRY_v008 (mã 0a9bf40f)
-- và duyệt, áp hai lô SSI_FS_Q3_2026_HOSE_v001 (sha bản 2 7db0c781…), VIX_FS_Q3_2026_HOSE_v001 (sha bản 2 f49d7ad9…); kho chính 333 → 383.
-- 1) Kiểm kho: đúng 383 dòng; không trùng khóa (mã, chỉ tiêu, kỳ, phạm vi, dims, vintage) và không trùng source_obs_id; 50 dòng BATCH khớp stage từng trường
--    (giá trị, đơn vị, kỳ, phạm vi, dims, locator, chỉ tiêu, nature, ngày công bố, content_sha256), fs_doc_id 12 (SSI) / 13 (VIX), chưa ưu tiên;
--    333 dòng cũ không đổi (md5 5859f973… như trước khi áp). Sai bất kỳ điều nào thì dừng, không sửa.
-- 2) Đề xuất PREFSET:SSI_FS_Q3_2026_HOSE_v001 và PREFSET:VIX_FS_Q3_2026_HOSE_v001 qua lib_pref_set_propose: 25 + 25 dòng, mỗi chuỗi một dòng,
--    không thay dòng ưu tiên của 7 mã cũ. Chưa đổi cờ nào (ưu tiên vẫn 192). Founder duyệt trong Admin.
-- B35-07 (383 dòng, md5 sau khi áp danh sách) nâng ở reg_65 sau khi Founder áp hai danh sách (lệnh 25 mục 3). Từ lúc áp lô đến reg_65, B35 báo 10/11 (chỉ B35-07).
-- Không đổi giá trị, Registry, quy tắc, tài liệu. Quay lại: 20261228_reg_64_ssi_vix_check_prefset_down.sql.
set search_path = invstock, public;
do $do$
declare r1 jsonb; r2 jsonb; md_old text; md_all text; pref_before text;
begin
  if (select string_agg(batch_key || ':' || status || ':' || approved_sha256 || ':' || applied_rows, ',' order by batch_key) from lib_write_batches
      where batch_key in ('SSI_FS_Q3_2026_HOSE_v001', 'VIX_FS_Q3_2026_HOSE_v001'))
     <> 'SSI_FS_Q3_2026_HOSE_v001:applied:7db0c78184c142f6530398db189711aa020ff34845b60e882e3190d25b481a63:25,VIX_FS_Q3_2026_HOSE_v001:applied:f49d7ad9887867f44e135eb19626cad5ca07d9855767f022f6ce1bd167140ecf:25' then
    raise exception 'reg_64: hai lô chưa được duyệt và áp đúng sha, dừng'; end if;
  if (select approval_status from lib_registry_exports where export_id = 333) <> 'approved' or (select count(*) from lib_metric_defs where status = 'active') <> 82 then
    raise exception 'reg_64: v008 chưa duyệt hoặc số mã active khác 82, dừng'; end if;
  if (select count(*) from lib_observations) <> 383 then raise exception 'reg_64: kho chính không phải 383 dòng, dừng'; end if;
  if exists (select 1 from lib_observations group by ticker, metric_id, period_type, coalesce(period_start, '0001-01-01'), period_end, scope, dims, source_vintage having count(*) > 1)
     or exists (select 1 from lib_observations where source_obs_id is not null group by source_obs_id having count(*) > 1) then
    raise exception 'reg_64: kho chính có dòng trùng khóa, dừng'; end if;
  if (select count(*) from lib_observations where ticker in ('SSI', 'VIX')) <> 50
     or (select count(*) from lib_observations where source_vintage = 'BATCH:SSI_FS_Q3_2026_HOSE_v001' and ticker = 'SSI' and fs_doc_id = 12) <> 25
     or (select count(*) from lib_observations where source_vintage = 'BATCH:VIX_FS_Q3_2026_HOSE_v001' and ticker = 'VIX' and fs_doc_id = 13) <> 25 then
    raise exception 'reg_64: 50 dòng SSI/VIX không đúng lô hoặc fs_doc_id, dừng'; end if;
  if exists (select 1 from lib_observations o
               left join lib_observations_stage s on s.source_obs_id = o.source_obs_id and s.stage_batch = replace(o.source_vintage, 'BATCH:', '')
               left join lib_write_batches b on b.batch_key = s.stage_batch
             where o.ticker in ('SSI', 'VIX')
               and (s.source_obs_id is null or o.ticker is distinct from s.ticker or o.value is distinct from s.value or o.unit is distinct from s.unit
                    or o.period_type is distinct from s.period_type or o.period_start is distinct from s.period_start or o.period_end is distinct from s.period_end
                    or o.scope is distinct from s.scope or o.dims is distinct from s.dims or o.source_locator is distinct from s.source_locator
                    or o.metric_id is distinct from s.metric_id or o.nature is distinct from s.nature or o.source_disclosed_on is distinct from s.source_disclosed_on
                    or o.content_sha256 is distinct from s.content_sha256 or o.fs_doc_id is distinct from coalesce(s.fs_doc_id, b.fs_doc_id) or o.is_preferred)) then
    raise exception 'reg_64: có dòng kho chính khác stage của lô, dừng'; end if;
  select md5(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text || coalesce(period_start::text,'') || period_end::text, ',' order by obs_id))
    into md_old from lib_observations where ticker not in ('SSI', 'VIX');
  if md_old <> '5859f973717b9be590b01adc033ad266' then raise exception 'reg_64: 333 dòng cũ đã đổi (md5 %), dừng', md_old; end if;
  select md5(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text || coalesce(period_start::text,'') || period_end::text, ',' order by obs_id))
    into md_all from lib_observations;
  if md_all <> '7aafe91047a3ba72ab8dfd8f38669715' then raise exception 'reg_64: md5 kho chính % khác số log áp lô, dừng', md_all; end if;
  select string_agg(ticker || ':' || c, ',' order by ticker) into pref_before from (select ticker, count(*) c from lib_observations where is_preferred group by 1) x;
  if pref_before <> 'FPT:27,HPG:23,MBB:23,MSN:27,NVL:27,PNJ:25,TCB:40' then raise exception 'reg_64: dòng ưu tiên trước khác 192: %', pref_before; end if;

  -- 2) danh sách ưu tiên (chỉ đề xuất)
  r1 := lib_pref_set_propose('SSI_FS_Q3_2026_HOSE_v001',
    'Lệnh Founder 25 (28/12/2026): dòng ưu tiên đầu tiên cho 25 chuỗi BROKER_ của SSI (BCTC hợp nhất Q3/2026, HOSE tin 2510039, doc 12), Registry v008; không thay dòng ưu tiên nào.', 'claude_session');
  r2 := lib_pref_set_propose('VIX_FS_Q3_2026_HOSE_v001',
    'Lệnh Founder 25 (28/12/2026): dòng ưu tiên đầu tiên cho 25 chuỗi BROKER_ của VIX (BCTC Q3/2026 của Công ty, HOSE tin 2506211, doc 13), Registry v008; không thay dòng ưu tiên nào.', 'claude_session');
  if (r1->>'proposed')::int <> 25 or (r1->>'skipped')::int <> 0 or (r2->>'proposed')::int <> 25 or (r2->>'skipped')::int <> 0 then
    raise exception 'reg_64: danh sách không đúng 25 + 25 dòng: % %', r1, r2; end if;
  if exists (select 1 from lib_preference_changes c join lib_observations o on o.obs_id = c.to_obs
             where c.set_key in ('PREFSET:SSI_FS_Q3_2026_HOSE_v001', 'PREFSET:VIX_FS_Q3_2026_HOSE_v001')
               and (c.from_obs is not null or o.source_vintage <> 'BATCH:' || substr(c.set_key, 9) or o.ticker not in ('SSI', 'VIX'))) then
    raise exception 'reg_64: danh sách thay dòng ưu tiên cũ hoặc có dòng ngoài lô, dừng'; end if;
  if exists (select 1 from lib_preference_changes c where c.set_key in ('PREFSET:SSI_FS_Q3_2026_HOSE_v001', 'PREFSET:VIX_FS_Q3_2026_HOSE_v001')
             group by c.ticker, c.metric_id, c.period_type, c.period_start, c.period_end having count(*) > 1) then
    raise exception 'reg_64: hai dòng cho cùng chuỗi, dừng'; end if;
  if (select count(*) from lib_observations where is_preferred) <> 192 then raise exception 'reg_64: cờ ưu tiên bị đổi, dừng'; end if;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'OBS_CHECK_ORDER25', 'check_after_ssi_vix_batches', null,
    jsonb_build_object('obs', 333, 'obs_md5', '5859f973717b9be590b01adc033ad266', 'preferred', 192),
    jsonb_build_object('obs', 383, 'obs_md5', md_all, 'old_333_md5', md_old, 'new_rows', 50, 'duplicates', 0, 'prefset_ssi', r1, 'prefset_vix', r2,
      'preferred', 192, 'expected_preferred_after_apply', 242, 'order', 'Founder lệnh 25, 28/12/2026'));
end $do$;
do $$ begin
  if ((invstock.lib_registry_w1_selftest())->>'passed')::int <> 19 then raise exception 'w1 not 19/19'; end if;
  if ((invstock.lib_registry_v007_selftest())->>'passed')::int <> 10 then raise exception 'v007 not 10/10'; end if;
end $$;
