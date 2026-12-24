-- reg_42 (24/12/2026, lệnh Founder sau bước 11, tin cmsg_016tfZrLx9ezjKtULUQ4yNeuHWN1D3zXEH69kZu8GYXBFU), sau khi Founder áp lô
-- TCB_FS_Q3_2026_HOSE_SCOPE_v001 (09:1x VN, 9 dòng, kho chính 214 → 223) và reg_41 đã tạo đề xuất đổi ưu tiên #169 (BANK_LOANS_RESEARCH).
-- Đề xuất danh sách ưu tiên PREFSET:TCB_FS_Q3_2026_HOSE_SCOPE_v001 qua lib_pref_set_propose (bước 8): mỗi dòng đã áp của lô mà chuỗi chưa
-- có dòng ưu tiên. Dự kiến 8 dòng TCB (BANK_GROUP2..5_AMT, BANK_NPL_RESEARCH, BANK_GROUP2_RESEARCH, BANK_CASA, BANK_COVERAGE_RESEARCH);
-- BANK_LOANS_RESEARCH bị bỏ qua vì chuỗi đã có dòng ưu tiên (đổi riêng qua đề xuất #169). Tách riêng, Founder duyệt từng cái trong Admin.
-- Chưa đổi cờ nào. Không đổi giá trị, Registry, BANK_LLR, MBB. Quay lại: 20261224_reg_42_tcb_scope_prefset_down.sql.
set search_path = invstock, public;
do $do$
declare r jsonb;
begin
  if (select status from lib_write_batches where batch_key = 'TCB_FS_Q3_2026_HOSE_SCOPE_v001') <> 'applied' then raise exception 'reg_42: lô chưa áp, dừng'; end if;
  if exists (select 1 from lib_preference_changes where set_key = 'PREFSET:TCB_FS_Q3_2026_HOSE_SCOPE_v001') then raise exception 'reg_42: danh sách đã có, dừng'; end if;
  r := lib_pref_set_propose('TCB_FS_Q3_2026_HOSE_SCOPE_v001',
    'Lệnh Founder 24/12/2026 (sau bước 11): đặt dòng ưu tiên đầu tiên cho 8 chuỗi TCB mới từ BCTC hợp nhất Q3/2026 (HOSE tin 2505924, doc 6, lô TCB_FS_Q3_2026_HOSE_SCOPE_v001) theo quy tắc BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001: nợ nhóm 2–5, nợ xấu, nợ nhóm 2 %, CASA hẹp, bao phủ. Chỉ chuỗi chưa có dòng ưu tiên.',
    'claude_session');
  if (r->>'proposed')::int <> 8 then raise exception 'reg_42: danh sách không đúng 8 dòng: %', r; end if;
  if exists (select 1 from lib_preference_changes c join lib_observations o on o.obs_id = c.to_obs
              where c.set_key = 'PREFSET:TCB_FS_Q3_2026_HOSE_SCOPE_v001'
                and (o.ticker <> 'TCB' or o.metric_id not in ('BANK_GROUP2_AMT','BANK_GROUP3_AMT','BANK_GROUP4_AMT','BANK_GROUP5_AMT','BANK_NPL_RESEARCH','BANK_GROUP2_RESEARCH','BANK_CASA','BANK_COVERAGE_RESEARCH'))) then
    raise exception 'reg_42: danh sách có dòng ngoài 8 chuỗi, dừng'; end if;
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', 'TCB_FS_Q3_2026_HOSE_SCOPE_v001', 'pref_set_proposed', null, null,
    jsonb_build_object('set_key', 'PREFSET:TCB_FS_Q3_2026_HOSE_SCOPE_v001', 'result', r, 'separate_change', 169, 'founder_ref', 'cmsg_016tfZrLx9ezjKtULUQ4yNeuHWN1D3zXEH69kZu8GYXBFU'));
end $do$;
do $$ begin
  if ((invstock.lib_registry_b35_selftest())->>'passed')::int <> 11 then raise exception 'b35 not 11/11'; end if;
  if ((invstock.lib_registry_w1_selftest())->>'passed')::int <> 19 then raise exception 'w1 not 19/19'; end if;
end $$;
