-- reg_47 (27/12/2026, lệnh Founder 17, tin cmsg_016tfZrLx9ezjKtULUQ4yNeuAJdRVwBYwvQF94WeviAybN), sau khi Founder duyệt và áp
-- lô NVL_FS_Q3_2026_HOSE_v001 (16:59 VN, 23 dòng) và FPT_FS_Q3_2026_HOSE_v001 (16:59 VN, 26 dòng); kho chính 223 → 272.
-- 0) Kiểm kho chính: 23 + 26 dòng BATCH khớp từng trường với stage (giá trị, kỳ, đơn vị, phạm vi, dims, locator), fs_doc 8 và 9,
--    không có dòng HOLD nào (EPS NVL ×2, nợ vay NVL ×2, EPS quý FPT) trong kho, không trùng chuỗi.
-- 1) Tự kiểm B35-07 theo kho chính mới: số dòng 223 → 272; md5 f5e4df7c… → 3fd398f9… (đúng số log áp lô FPT ghi lại; kiểm lại trước khi thay).
-- 2) Sổ tài liệu: doc 8 (NVL), doc 9 (FPT) staged → applied vì lô đã áp.
-- 3) Đề xuất PREFSET:NVL_FS_Q3_2026_HOSE_v001 (23) và PREFSET:FPT_FS_Q3_2026_HOSE_v001 (26) qua lib_pref_set_propose: mỗi dòng đã áp
--    mà chuỗi chưa có dòng ưu tiên. Chưa đổi cờ nào; chỉ Founder duyệt trong Admin.
-- Không đổi giá trị, Registry, MBB, TCB, PNJ. Quay lại: 20261227_reg_47_nvl_fpt_prefset_docs_selftest_down.sql.
set search_path = invstock, public;
do $do$
declare d text; n int; r1 jsonb; r2 jsonb; md_now text; pref_before int; pref_other text;
begin
  if (select count(*) from lib_write_batches where batch_key in ('NVL_FS_Q3_2026_HOSE_v001','FPT_FS_Q3_2026_HOSE_v001') and status = 'applied') <> 2 then
    raise exception 'reg_47: hai lô chưa cùng ở trạng thái applied, dừng'; end if;
  if (select count(*) from lib_observations) <> 272 then raise exception 'reg_47: kho chính không phải 272 dòng, dừng'; end if;
  -- 0) kiểm kho chính khớp stage
  if (select count(*) from lib_observations where source_vintage = 'BATCH:NVL_FS_Q3_2026_HOSE_v001' and fs_doc_id = 8 and ticker = 'NVL') <> 23
     or (select count(*) from lib_observations where source_vintage = 'BATCH:FPT_FS_Q3_2026_HOSE_v001' and fs_doc_id = 9 and ticker = 'FPT') <> 26 then
    raise exception 'reg_47: số dòng áp không khớp 23/26 hoặc sai fs_doc, dừng'; end if;
  if exists (select 1 from lib_observations o left join lib_observations_stage s on s.source_obs_id = o.source_obs_id and s.stage_batch = substr(o.source_vintage, 7)
             where o.source_vintage in ('BATCH:NVL_FS_Q3_2026_HOSE_v001','BATCH:FPT_FS_Q3_2026_HOSE_v001')
               and (s.source_obs_id is null or o.value is distinct from s.value or o.unit is distinct from s.unit or o.period_type is distinct from s.period_type
                    or o.period_start is distinct from s.period_start or o.period_end is distinct from s.period_end or o.scope is distinct from s.scope
                    or o.dims is distinct from s.dims or o.source_locator is distinct from s.source_locator or o.metric_id is distinct from s.metric_id or o.nature is distinct from s.nature)) then
    raise exception 'reg_47: có dòng kho chính khác stage, dừng'; end if;
  if exists (select 1 from lib_observations where source_obs_id in ('NVL_FS_Q3_2026_HOSE_v001-11','NVL_FS_Q3_2026_HOSE_v001-12','NVL_FS_Q3_2026_HOSE_v001-21','NVL_FS_Q3_2026_HOSE_v001-22','FPT_FS_Q3_2026_HOSE_v001-11')) then
    raise exception 'reg_47: dòng HOLD lọt vào kho chính, dừng'; end if;
  select md5(coalesce(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text || coalesce(period_start::text,'') || period_end::text, ',' order by obs_id), ''))
    into md_now from lib_observations;
  if md_now <> '3fd398f943f1ad26a4b30b71f67d71c8' then raise exception 'reg_47: md5 kho chính % khác số log áp lô, dừng', md_now; end if;
  select count(*) into pref_before from lib_observations where is_preferred;
  select string_agg(ticker || ':' || c, ',' order by ticker) into pref_other from (select ticker, count(*) c from lib_observations where is_preferred group by 1) x;
  if pref_before <> 82 or pref_other <> 'MBB:20,PNJ:25,TCB:37' then raise exception 'reg_47: dòng ưu tiên trước khác 82 (MBB 20, PNJ 25, TCB 37): %', pref_other; end if;
  -- 1) B35-07
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  n := (length(d) - length(replace(d, '(select count(*) from lib_observations) = 223', ''))) / length('(select count(*) from lib_observations) = 223');
  if n <> 1 then raise exception 'reg_47: mốc số dòng B35-07 %', n; end if;
  n := (length(d) - length(replace(d, 'f5e4df7c5b616b4af3bd7afb069019cf', ''))) / 32;
  if n <> 1 then raise exception 'reg_47: mốc md5 B35-07 %', n; end if;
  d := replace(d, '(select count(*) from lib_observations) = 223', '(select count(*) from lib_observations) = 272');
  d := replace(d, 'f5e4df7c5b616b4af3bd7afb069019cf', '3fd398f943f1ad26a4b30b71f67d71c8');
  execute d;
  -- 2) sổ tài liệu
  update lib_fs_documents f set status = 'applied'
   where f.doc_id in (8, 9) and f.status = 'staged' and f.stage_batch_key in ('NVL_FS_Q3_2026_HOSE_v001','FPT_FS_Q3_2026_HOSE_v001')
     and exists (select 1 from lib_write_batches b where b.batch_key = f.stage_batch_key and b.status = 'applied' and b.fs_doc_id = f.doc_id);
  get diagnostics n = row_count;
  if n <> 2 then raise exception 'reg_47: doc 8/9 không đúng điều kiện (%)', n; end if;
  -- 3) danh sách ưu tiên (chỉ đề xuất)
  r1 := lib_pref_set_propose('NVL_FS_Q3_2026_HOSE_v001',
    'Lệnh Founder 17 (27/12/2026): đặt dòng ưu tiên đầu tiên cho các chuỗi NVL từ BCTC hợp nhất Q3/2026 (HOSE tin 2510488, doc 8, lô NVL_FS_Q3_2026_HOSE_v001), chỉ chuỗi chưa có dòng ưu tiên; 4 dòng HOLD (EPS quý, EPS 9T, vay ngắn hạn, tổng nợ vay) không thuộc lô đã áp.',
    'claude_session');
  if (r1->>'proposed')::int <> 23 or (r1->>'skipped')::int <> 0 then raise exception 'reg_47: danh sách NVL không đúng 23 dòng: %', r1; end if;
  r2 := lib_pref_set_propose('FPT_FS_Q3_2026_HOSE_v001',
    'Lệnh Founder 17 (27/12/2026): đặt dòng ưu tiên đầu tiên cho các chuỗi FPT từ BCTC hợp nhất Q3/2026 (HOSE tin 2508914, doc 9, lô FPT_FS_Q3_2026_HOSE_v001), chỉ chuỗi chưa có dòng ưu tiên; dòng HOLD EPS quý không thuộc lô đã áp.',
    'claude_session');
  if (r2->>'proposed')::int <> 26 or (r2->>'skipped')::int <> 0 then raise exception 'reg_47: danh sách FPT không đúng 26 dòng: %', r2; end if;
  if exists (select 1 from lib_preference_changes c join lib_observations o on o.obs_id = c.to_obs
             where c.set_key in ('PREFSET:NVL_FS_Q3_2026_HOSE_v001','PREFSET:FPT_FS_Q3_2026_HOSE_v001')
               and (o.ticker not in ('NVL','FPT') or c.from_obs is not null or o.source_vintage <> 'BATCH:' || substr(c.set_key, 9))) then
    raise exception 'reg_47: danh sách có dòng ngoài NVL/FPT hoặc thay dòng ưu tiên cũ, dừng'; end if;
  if exists (select 1 from lib_preference_changes c where c.set_key in ('PREFSET:NVL_FS_Q3_2026_HOSE_v001','PREFSET:FPT_FS_Q3_2026_HOSE_v001')
             group by c.ticker, c.metric_id, c.period_type, c.period_start, c.period_end having count(*) > 1) then
    raise exception 'reg_47: danh sách có hai dòng cho cùng chuỗi, dừng'; end if;
  if (select count(*) from lib_observations where is_preferred) <> 82 then raise exception 'reg_47: cờ ưu tiên bị đổi, dừng'; end if;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_nvl_fpt_batches', null,
    jsonb_build_object('obs', 223, 'obs_md5', 'f5e4df7c5b616b4af3bd7afb069019cf', 'doc8', 'staged', 'doc9', 'staged', 'preferred', pref_before),
    jsonb_build_object('obs', 272, 'obs_md5', md_now, 'doc8', 'applied', 'doc9', 'applied', 'prefset_nvl', r1, 'prefset_fpt', r2, 'preferred', pref_before, 'order', 'Founder lệnh 17, 27/12/2026'));
end $do$;
do $$ begin
  if ((invstock.lib_registry_b35_selftest())->>'passed')::int <> 11 then raise exception 'b35 not 11/11'; end if;
  if ((invstock.lib_registry_w1_selftest())->>'passed')::int <> 19 then raise exception 'w1 not 19/19'; end if;
end $$;
