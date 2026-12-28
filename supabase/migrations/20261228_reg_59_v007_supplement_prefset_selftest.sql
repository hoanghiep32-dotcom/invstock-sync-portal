-- reg_59 (28/12/2026, lệnh Founder 23, tin cmsg_016tfZrLx9ezjKtULUQ4yNeuWc2ZWrhgDgutDXJG7c36kM), sau khi Founder duyệt (04:01:01 UTC) và áp (04:01:12 UTC)
-- lô V007_SUPPLEMENT_Q3_2026_v001 (sha bản 2 2419bf2e…0768524bb, 13 dòng); kho chính 320 → 333.
-- 0) Kiểm kho: 13 dòng BATCH khớp stage từng trường (giá trị, đơn vị, kỳ, phạm vi, dims, locator, chỉ tiêu, nature, lineage, ngày công bố) và fs_doc_id theo dòng
--    (NVL 8, MSN 11, FPT 9, MBB 3, TCB 6); không dòng HOLD nào (HPG-19/20, PNJ v002-11/12, NVL-12) trong kho.
-- 1) B35-07 theo kho mới: 320 → 333 dòng; md5 a1b2128e… → 76192b79… (đúng số log áp lô ghi lại; kiểm lại trước khi thay).
-- 2) Đề xuất PREFSET:V007_SUPPLEMENT_Q3_2026_v001 qua lib_pref_set_propose: 13 dòng, mỗi chuỗi một dòng, không thay dòng ưu tiên cũ. Chưa đổi cờ nào.
-- Không đổi giá trị, Registry, tài liệu. Quay lại: 20261228_reg_59_v007_supplement_prefset_selftest_down.sql.
set search_path = invstock, public;
do $do$
declare d text; n int; r1 jsonb; md_now text; pref_other text;
  bv constant text := 'BATCH:V007_SUPPLEMENT_Q3_2026_v001';
begin
  if (select status || '/' || approved_sha256 from lib_write_batches where batch_key = 'V007_SUPPLEMENT_Q3_2026_v001')
     <> 'applied/2419bf2e2445410f1ff2775ddc41ea71fbe6741044bfbfcd005966d0768524bb' then raise exception 'reg_59: lô chưa được duyệt và áp đúng sha, dừng'; end if;
  if (select count(*) from lib_observations) <> 333 then raise exception 'reg_59: kho chính không phải 333 dòng, dừng'; end if;
  if (select count(*) from lib_observations where source_vintage = bv) <> 13 then raise exception 'reg_59: không đủ 13 dòng của lô, dừng'; end if;
  if exists (select 1 from lib_observations o left join lib_observations_stage s on s.source_obs_id = o.source_obs_id and s.stage_batch = 'V007_SUPPLEMENT_Q3_2026_v001'
             where o.source_vintage = bv
               and (s.source_obs_id is null or o.ticker is distinct from s.ticker or o.value is distinct from s.value or o.unit is distinct from s.unit
                    or o.period_type is distinct from s.period_type or o.period_start is distinct from s.period_start or o.period_end is distinct from s.period_end
                    or o.scope is distinct from s.scope or o.dims is distinct from s.dims or o.source_locator is distinct from s.source_locator
                    or o.metric_id is distinct from s.metric_id or o.nature is distinct from s.nature or o.lineage is distinct from s.lineage
                    or o.source_disclosed_on is distinct from s.source_disclosed_on or o.content_sha256 is distinct from s.content_sha256
                    or o.fs_doc_id is distinct from s.fs_doc_id or o.is_preferred)) then
    raise exception 'reg_59: có dòng kho chính khác stage, dừng'; end if;
  if exists (select 1 from lib_observations where source_obs_id in ('HPG_FS_Q3_2026_HOSE_v001-19','HPG_FS_Q3_2026_HOSE_v001-20',
             'PNJ_FS_Q3_2026_HOSE_v002-11','PNJ_FS_Q3_2026_HOSE_v002-12','NVL_FS_Q3_2026_HOSE_v001-12')) then
    raise exception 'reg_59: dòng HOLD lọt vào kho chính, dừng'; end if;
  select md5(coalesce(string_agg(obs_id::text || coalesce(value::text,'') || status || is_preferred::text || coalesce(period_start::text,'') || period_end::text, ',' order by obs_id), ''))
    into md_now from lib_observations;
  if md_now <> '76192b79da15b11ad558718cda439e18' then raise exception 'reg_59: md5 kho chính % khác số log áp lô, dừng', md_now; end if;
  select string_agg(ticker || ':' || c, ',' order by ticker) into pref_other from (select ticker, count(*) c from lib_observations where is_preferred group by 1) x;
  if pref_other <> 'FPT:26,HPG:23,MBB:20,MSN:24,NVL:24,PNJ:25,TCB:37' then raise exception 'reg_59: dòng ưu tiên trước khác 179: %', pref_other; end if;
  -- 1) B35-07
  d := pg_get_functiondef('invstock.lib_registry_b35_selftest'::regproc);
  n := (length(d) - length(replace(d, '(select count(*) from lib_observations) = 320', ''))) / length('(select count(*) from lib_observations) = 320');
  if n <> 1 then raise exception 'reg_59: mốc số dòng B35-07 %', n; end if;
  n := (length(d) - length(replace(d, 'a1b2128e0fdfee92b006238aadc340ad', ''))) / 32;
  if n <> 1 then raise exception 'reg_59: mốc md5 B35-07 %', n; end if;
  d := replace(d, '(select count(*) from lib_observations) = 320', '(select count(*) from lib_observations) = 333');
  d := replace(d, 'a1b2128e0fdfee92b006238aadc340ad', '76192b79da15b11ad558718cda439e18');
  execute d;
  -- 2) danh sách ưu tiên (chỉ đề xuất)
  r1 := lib_pref_set_propose('V007_SUPPLEMENT_Q3_2026_v001',
    'Lệnh Founder 23 (28/12/2026): dòng ưu tiên đầu tiên cho 13 chuỗi của lô V007_SUPPLEMENT_Q3_2026_v001 (Registry v007: NVL/MSN vay ngắn hạn và tổng nợ vay có debt_type, EPS quý NVL/FPT/MSN có share_adjustment_basis, BANK_CIR quý và lũy kế, BANK_PROVISION_USED lũy kế của MBB và TCB); không thay dòng ưu tiên nào.',
    'claude_session');
  if (r1->>'proposed')::int <> 13 or (r1->>'skipped')::int <> 0 then raise exception 'reg_59: danh sách không đúng 13 dòng: %', r1; end if;
  if exists (select 1 from lib_preference_changes c join lib_observations o on o.obs_id = c.to_obs
             where c.set_key = 'PREFSET:V007_SUPPLEMENT_Q3_2026_v001' and (c.from_obs is not null or o.source_vintage <> bv)) then
    raise exception 'reg_59: danh sách thay dòng ưu tiên cũ hoặc có dòng ngoài lô, dừng'; end if;
  if exists (select 1 from lib_preference_changes c where c.set_key = 'PREFSET:V007_SUPPLEMENT_Q3_2026_v001'
             group by c.ticker, c.metric_id, c.period_type, c.period_start, c.period_end having count(*) > 1) then
    raise exception 'reg_59: hai dòng cho cùng chuỗi, dừng'; end if;
  if exists (select 1 from lib_preference_changes c join lib_observations p on p.is_preferred and p.ticker = c.ticker and p.metric_id = c.metric_id
               and p.period_type = c.period_type and p.period_start is not distinct from c.period_start and p.period_end = c.period_end
             where c.set_key = 'PREFSET:V007_SUPPLEMENT_Q3_2026_v001') then
    raise exception 'reg_59: có chuỗi đã có dòng ưu tiên, dừng'; end if;
  if (select count(*) from lib_observations where is_preferred) <> 179 then raise exception 'reg_59: cờ ưu tiên bị đổi, dừng'; end if;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('test', 'B35_SELFTEST', 'selftest_after_v007_supplement_batch', null,
    jsonb_build_object('obs', 320, 'obs_md5', 'a1b2128e0fdfee92b006238aadc340ad', 'preferred', 179),
    jsonb_build_object('obs', 333, 'obs_md5', md_now, 'prefset', r1, 'preferred', 179, 'order', 'Founder lệnh 23, 28/12/2026'));
end $do$;
do $$ begin
  if ((invstock.lib_registry_b35_selftest())->>'passed')::int <> 11 then raise exception 'b35 not 11/11'; end if;
  if ((invstock.lib_registry_w1_selftest())->>'passed')::int <> 19 then raise exception 'w1 not 19/19'; end if;
end $$;
