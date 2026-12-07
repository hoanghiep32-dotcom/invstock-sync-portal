-- InvStock — Factbook: nạp 64 quan sát ứng viên của MBB từ Full Research R1 (record 9f813ecf…), theo file đối chiếu
-- MBB_Factbook_Reconciliation.csv (spec v2). Giá trị, đơn vị, kỳ, phân loại, nguồn lấy THẲNG từ payload theo JSON Pointer
-- (không chép số từ CSV); tên gốc ở pointer phải khớp tên trong CSV, lệch là dừng cả migration.
-- Tất cả ở trạng thái candidate (chỉ Preview nội bộ). Không đổi payload/snapshot.

begin;

do $$
declare
  rec uuid := '9f813ecf-5dd8-484d-b0e2-9406627a00be';
  p jsonb;
  r record;
  m jsonb;
  n int := 0;
begin
  select payload into p from invstock.lib_records where record_id = rec;
  if p is null then raise exception 'record_not_found %', rec; end if;
  for r in select * from (values
  ('/modules/financial_performance/metrics/14', 'Tài sản', 'BANK_ASSETS', 'POINT', date '2025-12-31', 'consolidated', true),
  ('/modules/financial_performance/metrics/13', 'Tài sản', 'BANK_ASSETS', 'POINT', date '2026-09-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/16', 'VCSH', 'BANK_EQUITY', 'POINT', date '2025-12-31', 'consolidated', true),
  ('/modules/financial_performance/metrics/15', 'VCSH', 'BANK_EQUITY', 'POINT', date '2026-09-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/18', 'NCI', 'BANK_NCI', 'POINT', date '2025-12-31', 'consolidated', true),
  ('/modules/financial_performance/metrics/17', 'NCI', 'BANK_NCI', 'POINT', date '2026-09-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/20', 'Tiền gửi khách hàng', 'BANK_DEPOSITS', 'POINT', date '2025-12-31', 'consolidated', true),
  ('/modules/financial_performance/metrics/19', 'Tiền gửi khách hàng', 'BANK_DEPOSITS', 'POINT', date '2026-09-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/22', 'NII', 'BANK_NII', 'Q', date '2025-09-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/21', 'NII', 'BANK_NII', 'Q', date '2026-09-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/24', 'Lãi dịch vụ', 'BANK_FEE_INCOME', 'Q', date '2025-09-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/23', 'Lãi dịch vụ', 'BANK_FEE_INCOME', 'Q', date '2026-09-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/26', 'PPOP', 'BANK_PPOP', 'Q', date '2025-09-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/25', 'PPOP', 'BANK_PPOP', 'Q', date '2026-09-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/28', 'Chi phí hoạt động', 'BANK_OPEX', 'Q', date '2025-09-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/27', 'Chi phí hoạt động', 'BANK_OPEX', 'Q', date '2026-09-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/30', 'Dự phòng', 'BANK_PROVISION_EXP', 'Q', date '2025-09-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/29', 'Dự phòng', 'BANK_PROVISION_EXP', 'Q', date '2026-09-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/32', 'LNTT', 'BANK_PBT', 'Q', date '2025-09-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/31', 'LNTT', 'BANK_PBT', 'Q', date '2026-09-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/0', 'LNTT', 'BANK_PBT', 'FY', date '2022-12-31', 'consolidated', true),
  ('/modules/financial_performance/metrics/1', 'LNTT', 'BANK_PBT', 'FY', date '2023-12-31', 'consolidated', true),
  ('/modules/financial_performance/metrics/2', 'LNTT', 'BANK_PBT', 'FY', date '2024-12-31', 'consolidated', true),
  ('/modules/financial_performance/metrics/3', 'LNTT', 'BANK_PBT', 'FY', date '2025-12-31', 'consolidated', true),
  ('/modules/financial_performance/metrics/5', 'LNST cổ đông mẹ', 'BANK_NPAT_PARENT', 'Q', date '2024-12-31', 'consolidated', true),
  ('/modules/financial_performance/metrics/6', 'LNST cổ đông mẹ', 'BANK_NPAT_PARENT', 'Q', date '2025-03-31', 'consolidated', true),
  ('/modules/financial_performance/metrics/7', 'LNST cổ đông mẹ', 'BANK_NPAT_PARENT', 'Q', date '2025-06-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/8', 'LNST cổ đông mẹ', 'BANK_NPAT_PARENT', 'Q', date '2025-09-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/9', 'LNST cổ đông mẹ', 'BANK_NPAT_PARENT', 'Q', date '2025-12-31', 'consolidated', true),
  ('/modules/financial_performance/metrics/10', 'LNST cổ đông mẹ', 'BANK_NPAT_PARENT', 'Q', date '2026-03-31', 'consolidated', true),
  ('/modules/financial_performance/metrics/11', 'LNST cổ đông mẹ', 'BANK_NPAT_PARENT', 'Q', date '2026-06-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/12', 'LNST cổ đông mẹ', 'BANK_NPAT_PARENT', 'Q', date '2026-09-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/33', 'LNST mẹ', 'BANK_NPAT_PARENT', 'YTD', date '2026-09-30', 'consolidated', true),
  ('/modules/financial_performance/metrics/34', 'ROE công bố', 'BANK_ROE', 'FY', date '2025-12-31', 'consolidated', true),
  ('/modules/financial_performance/metrics/35', 'ROE TTM theo TCBS', 'BANK_ROE_TTM', 'TTM', date '2026-09-30', 'consolidated', false),
  ('/modules/financial_forensics/metrics/12', 'Dư nợ gồm margin/ứng trước MBS', 'BANK_LOANS_RESEARCH', 'POINT', date '2025-12-31', 'research_loan_book', true),
  ('/modules/financial_forensics/metrics/1', 'Dư nợ gồm margin/ứng trước MBS', 'BANK_LOANS_RESEARCH', 'POINT', date '2026-09-30', 'research_loan_book', true),
  ('/modules/financial_forensics/metrics/13', 'Dự phòng cho vay', 'BANK_LLR', 'POINT', date '2025-12-31', 'research_loan_book', true),
  ('/modules/financial_forensics/metrics/2', 'Dự phòng cho vay', 'BANK_LLR', 'POINT', date '2026-09-30', 'research_loan_book', true),
  ('/modules/financial_forensics/metrics/14', 'Nợ nhóm 2', 'BANK_GROUP2_AMT', 'POINT', date '2025-12-31', 'research_loan_book', true),
  ('/modules/financial_forensics/metrics/3', 'Nợ nhóm 2', 'BANK_GROUP2_AMT', 'POINT', date '2026-09-30', 'research_loan_book', true),
  ('/modules/financial_forensics/metrics/15', 'Nợ nhóm 3', 'BANK_GROUP3_AMT', 'POINT', date '2025-12-31', 'research_loan_book', true),
  ('/modules/financial_forensics/metrics/4', 'Nợ nhóm 3', 'BANK_GROUP3_AMT', 'POINT', date '2026-09-30', 'research_loan_book', true),
  ('/modules/financial_forensics/metrics/16', 'Nợ nhóm 4', 'BANK_GROUP4_AMT', 'POINT', date '2025-12-31', 'research_loan_book', true),
  ('/modules/financial_forensics/metrics/5', 'Nợ nhóm 4', 'BANK_GROUP4_AMT', 'POINT', date '2026-09-30', 'research_loan_book', true),
  ('/modules/financial_forensics/metrics/17', 'Nợ nhóm 5', 'BANK_GROUP5_AMT', 'POINT', date '2025-12-31', 'research_loan_book', true),
  ('/modules/financial_forensics/metrics/6', 'Nợ nhóm 5', 'BANK_GROUP5_AMT', 'POINT', date '2026-09-30', 'research_loan_book', true),
  ('/modules/financial_forensics/metrics/18', 'NPL', 'BANK_NPL_RESEARCH', 'POINT', date '2025-12-31', 'research_loan_book', true),
  ('/modules/financial_forensics/metrics/7', 'NPL', 'BANK_NPL_RESEARCH', 'POINT', date '2026-09-30', 'research_loan_book', true),
  ('/modules/financial_forensics/metrics/19', 'Nợ nhóm 2', 'BANK_GROUP2_RESEARCH', 'POINT', date '2025-12-31', 'research_loan_book', true),
  ('/modules/financial_forensics/metrics/8', 'Nợ nhóm 2', 'BANK_GROUP2_RESEARCH', 'POINT', date '2026-09-30', 'research_loan_book', true),
  ('/modules/financial_forensics/metrics/20', 'Bao phủ', 'BANK_COVERAGE_RESEARCH', 'POINT', date '2025-12-31', 'research_loan_book', true),
  ('/modules/financial_forensics/metrics/9', 'Bao phủ', 'BANK_COVERAGE_RESEARCH', 'POINT', date '2026-09-30', 'research_loan_book', true),
  ('/modules/financial_forensics/metrics/21', 'Cho vay kinh doanh BĐS', 'BANK_RE_LOANS', 'POINT', date '2025-12-31', 'consolidated', true),
  ('/modules/financial_forensics/metrics/10', 'Cho vay kinh doanh BĐS', 'BANK_RE_LOANS', 'POINT', date '2026-09-30', 'consolidated', true),
  ('/modules/financial_forensics/metrics/22', 'Tỷ trọng cho vay kinh doanh BĐS', 'BANK_RE_LOANS_SHARE', 'POINT', date '2025-12-31', 'consolidated', true),
  ('/modules/financial_forensics/metrics/11', 'Tỷ trọng cho vay kinh doanh BĐS', 'BANK_RE_LOANS_SHARE', 'POINT', date '2026-09-30', 'consolidated', true),
  ('/modules/debt_liquidity/metrics/2', 'Giấy tờ có giá', 'BANK_SECURITIES', 'POINT', date '2026-09-30', 'consolidated', true),
  ('/modules/debt_liquidity/metrics/3', 'Tiền gửi và vay TCTD khác', 'BANK_INTERBANK', 'POINT', date '2026-09-30', 'consolidated', true),
  ('/modules/debt_liquidity/metrics/4', 'CAR hợp nhất', 'BANK_CAR_CONSOL', 'POINT', date '2025-12-31', 'regulatory_consolidated_tbc', true),
  ('/modules/debt_liquidity/metrics/5', 'CAR hiện hành', 'BANK_CAR_CURRENT', 'Q', date '2026-09-30', 'unknown', false),
  ('/modules/debt_liquidity/metrics/1', 'Loan/deposit proxy', 'BANK_LDR_PROXY', 'POINT', date '2025-12-31', 'proxy', false),
  ('/modules/debt_liquidity/metrics/0', 'Loan/deposit proxy', 'BANK_LDR_PROXY', 'POINT', date '2026-09-30', 'proxy', false),
  ('/modules/ownership_governance/metrics/0', 'Vốn điều lệ', 'BANK_CHARTER_CAPITAL', 'POINT', date '2026-09-30', 'consolidated', true)
  ) as v(ptr, name, metric_id, period_type, period_end, scope, preview_ok) loop
    m := p #> string_to_array(ltrim(r.ptr, '/'), '/');
    if m is null then raise exception 'pointer_missing %', r.ptr; end if;
    if m->>'name' is distinct from r.name then raise exception 'name_mismatch % : % vs %', r.ptr, m->>'name', r.name; end if;
    insert into invstock.lib_observations(ticker, exchange, metric_id, period_type, period_end, scope, value, unit, value_raw, unit_raw,
      name_raw, period_raw, classification, verification_raw, source_ids, method, missing_reason, preview_ok, record_id, json_pointer, created_by)
    values ('MBB', 'HOSE', r.metric_id, r.period_type, r.period_end, r.scope,
      (m->>'value')::numeric, m->>'unit', (m->>'value')::numeric, m->>'unit', m->>'name', m->>'period', m->>'classification', m->>'verification',
      coalesce(array(select jsonb_array_elements_text(coalesce(m->'source_ids','[]'::jsonb))), '{}'), m->>'method',
      coalesce(m->>'missing_reason', case when m->>'value' is null then 'Bản nghiên cứu ghi ' || coalesce(m->>'classification','N/A') || ': ' || coalesce(m->>'method','') end),
      r.preview_ok, rec, r.ptr, 'seed:MBB_Factbook_Reconciliation.csv');
    n := n + 1;
  end loop;
  if n <> 64 then raise exception 'expected 64 rows, got %', n; end if;
end $$;

commit;
