-- InvStock — Metric Registry giai đoạn 1 (2026-12-16): một registry chung kế thừa Factbook.
-- Căn cứ: MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json (Research) + MBB_METRIC_MAPPING_CORE_CONFIRMATION_v002.json (Core), Cloud 2/00_DATA_INTERFACE.
-- Chỉ THÊM cột/bảng; 35 mã BANK_* giữ nguyên mã và định nghĩa. Không sửa gói gốc của Research, không đổi trạng thái xác minh.
--
--   * lib_metric_defs: thêm version, trạng thái (draft|active|hold|deprecated), loại (observation|derived|event|scenario),
--     kỳ cho phép, công thức (chỉ tham chiếu; chưa thực thi), thang đơn vị, schema chiều, mã cha dùng chung (BANK_* → CORP_*).
--   * lib_entities: đối tượng có mã cố định (cổ đông, công ty con, nhóm). Nhãn chỉ để hiển thị.
--   * lib_metric_aliases: mã cũ trong gói Research → mã chuẩn + chiều + phạm vi; có version, không ghi đè.
--   * lib_observations: thêm ngày đầu kỳ, chiều (dims), phiên bản nguồn (source_vintage), cờ nguồn ưu tiên, nguồn gốc, bản chất số.
--     Khóa mới: nhiều nguồn cùng kỳ được cùng tồn tại; mỗi chuỗi chỉ một dòng ưu tiên.
-- Quyền: chỉ service_role (Edge Function lib-registry / lib-observations).

begin;

-- 1. Danh mục chỉ tiêu
alter table invstock.lib_metric_defs drop constraint if exists lib_metric_defs_grp_check;
alter table invstock.lib_metric_defs add constraint lib_metric_defs_grp_check
  check (grp in ('scale','results','credit','efficiency','liquidity','per_share','ownership','capital','corporate_action'));
alter table invstock.lib_metric_defs
  add column if not exists definition_version integer not null default 1,
  add column if not exists status text not null default 'active' check (status in ('draft','active','hold','deprecated')),
  add column if not exists kind text not null default 'observation' check (kind in ('observation','derived','event','scenario')),
  add column if not exists time_basis text[] not null default '{}',
  add column if not exists formula_expr text,
  add column if not exists formula_exec_allowed boolean not null default false,
  add column if not exists unit_scale numeric,
  add column if not exists currency text,
  add column if not exists dimension_schema jsonb not null default '{}'::jsonb,
  add column if not exists parent_metric_id text references invstock.lib_metric_defs(metric_id),
  add column if not exists review_status text,
  add column if not exists review_note text,
  add column if not exists valid_from date,
  add column if not exists updated_at timestamptz not null default now();
alter table invstock.lib_metric_defs add constraint lib_metric_defs_time_basis_check
  check (time_basis <@ array['POINT','Q','FY','YTD','TTM','EVENT']::text[]);
alter table invstock.lib_metric_defs add constraint lib_metric_defs_sector_check
  check (sector in ('bank','cross','real_estate','retail_jewelry','technology'));

-- Kỳ cho phép, công thức tham chiếu và ghi chú rà soát của Research cho 35 mã hiện hành (chi tiết: file review, sha256 aa1d4ff41737…).
update invstock.lib_metric_defs m set time_basis=v.tb, formula_expr=v.fx, review_status='RESEARCH_REVIEWED', review_note=v.note, valid_from=date '2026-12-07'
from (values
  ('BANK_ASSETS',array['POINT']::text[],null,null),
  ('BANK_GROUP2_RESEARCH',array['POINT']::text[],'BANK_GROUP2_AMT/BANK_LOANS_RESEARCH*100','Phạm vi research/proxy, không trộn tỷ lệ pháp lý.'),
  ('BANK_NII',array['Q','YTD','FY']::text[],null,null),
  ('BANK_ROE',array['FY']::text[],null,'Tách reported/TTM; phương pháp ngân hàng và average equity phải ghi.'),
  ('BANK_ROE_TTM',array['TTM']::text[],null,'Kỳ kết thúc, nguồn/phương pháp third-party riêng; không nối ROE công bố.'),
  ('BANK_CUSTOMER_LOANS',array['POINT']::text[],null,null),
  ('BANK_NIM',array['Q','YTD','FY','TTM']::text[],null,'NII/tài sản sinh lãi bình quân, quy năm theo phương pháp; không tự tính khi thiếu mẫu số.'),
  ('BANK_NONII',array['Q','YTD','FY']::text[],'TOI-BANK_NII',null),
  ('BANK_NPL_RESEARCH',array['POINT']::text[],'(BANK_GROUP3_AMT+BANK_GROUP4_AMT+BANK_GROUP5_AMT)/BANK_LOANS_RESEARCH*100','Phạm vi research/proxy, không trộn tỷ lệ pháp lý.'),
  ('BANK_FEE_INCOME',array['Q','YTD','FY']::text[],null,null),
  ('BANK_LOANS_RESEARCH',array['POINT']::text[],null,'Phạm vi research/proxy, không trộn tỷ lệ pháp lý.'),
  ('BANK_CASA',array['POINT']::text[],'NONTERM_CUSTOMER_DEPOSITS/BANK_DEPOSITS*100','Giữ nghĩa hẹp; audit observations cũ có lẫn reported/broad; công thức cần numerator được đăng ký và cùng kỳ.'),
  ('BANK_DEPOSITS',array['POINT']::text[],null,null),
  ('BANK_LLR',array['POINT']::text[],null,'Dấu dương độ lớn; raw sign giữ riêng.'),
  ('BANK_OPEX',array['Q','YTD','FY']::text[],null,'Dấu dương độ lớn; raw sign giữ riêng.'),
  ('BANK_PPOP',array['Q','YTD','FY']::text[],'TOI-BANK_OPEX',null),
  ('BANK_CAR_CONSOL',array['POINT']::text[],null,null),
  ('BANK_COVERAGE_RESEARCH',array['POINT']::text[],'BANK_LLR/(BANK_GROUP3_AMT+BANK_GROUP4_AMT+BANK_GROUP5_AMT)*100','Phạm vi research/proxy, không trộn tỷ lệ pháp lý.'),
  ('BANK_EQUITY',array['POINT']::text[],null,null),
  ('BANK_PROVISION_EXP',array['Q','YTD','FY']::text[],null,'Dấu dương độ lớn; raw sign giữ riêng.'),
  ('BANK_CAR_CURRENT',array['POINT']::text[],null,'Legacy lookup/gap, đề nghị latest pointer trên cùng định nghĩa/phạm vi CAR; không xóa ID hoặc tự backfill.'),
  ('BANK_NCI',array['POINT']::text[],null,null),
  ('BANK_EPS',array['Q','YTD','FY']::text[],null,'EPS cơ bản theo bình quân gia quyền, không dùng số cp cuối kỳ; ghi hồi tố/quyền.'),
  ('BANK_GROUP2_AMT',array['POINT']::text[],null,null),
  ('BANK_PBT',array['Q','YTD','FY']::text[],null,null),
  ('BANK_SECURITIES',array['POINT']::text[],null,'Phát hành giấy tờ có giá bên nợ; III.20; không phải chứng khoán nắm giữ.'),
  ('BANK_GROUP3_AMT',array['POINT']::text[],null,null),
  ('BANK_INTERBANK',array['POINT']::text[],null,'Bổ sung định nghĩa tiền gửi và vay của TCTD khác bên nợ hợp nhất; III.16, không nhầm tài sản.'),
  ('BANK_LDR_PROXY',array['POINT']::text[],'BANK_LOANS_RESEARCH/BANK_DEPOSITS*100','Phạm vi research/proxy, không trộn tỷ lệ pháp lý.'),
  ('BANK_NPAT_PARENT',array['Q','YTD','FY']::text[],null,null),
  ('BANK_CHARTER_CAPITAL',array['POINT']::text[],null,'Không suy số cp lưu hành từ vốn điều lệ.'),
  ('BANK_GROUP4_AMT',array['POINT']::text[],null,null),
  ('BANK_GROUP5_AMT',array['POINT']::text[],null,null),
  ('BANK_RE_LOANS',array['POINT']::text[],null,null),
  ('BANK_RE_LOANS_SHARE',array['POINT']::text[],null,'Mẫu số bảng phân ngành gốc và basis phải lưu; số MBB p33 gồm margin/ứng trước MBS.')
) as v(id, tb, fx, note) where m.metric_id=v.id;
update invstock.lib_metric_defs set unit_scale=1e9, currency='VND' where unit='tỷ VND';
update invstock.lib_metric_defs set currency='VND', unit_scale=1 where unit in ('VND','VND/cp');

-- Mã mới (draft/hold): chỉ kích hoạt khi Admin duyệt trên Admin › Registry.
insert into invstock.lib_metric_defs(metric_id, sector, grp, sort, is_core, name_vi, unit, flow, definition, scope_note, chart_ok,
  status, kind, time_basis, formula_expr, unit_scale, currency, dimension_schema, review_status) values
  ('BANK_CASA_REPORTED','bank','efficiency',31,false,'CASA theo công bố ngân hàng','%',false,'CASA do ngân hàng công bố theo phương pháp riêng. Chỉ nối chuỗi khi cùng basis/version; không nối với BANK_CASA (nghĩa hẹp).','Theo công bố',false,'hold','observation',array['POINT']::text[],null,null,null,'{}'::jsonb,'HOLD_DEFINITION'),
  ('BANK_CIR','bank','efficiency',35,false,'Tỷ lệ chi phí / thu nhập (CIR)','%',true,'Chi phí hoạt động (độ lớn dương) chia tổng thu nhập hoạt động ×100, cùng kỳ và phạm vi; mẫu số > 0.','Hợp nhất',true,'draft','observation',array['Q','YTD','FY']::text[],'BANK_OPEX/(BANK_OPEX+BANK_PPOP)*100',null,null,'{}'::jsonb,'PROPOSED'),
  ('BANK_BVPS_PARENT','bank','per_share',10,false,'Giá trị sổ sách / CP thuộc cổ đông mẹ','VND/cp',false,'(Vốn chủ sở hữu − lợi ích CĐ không kiểm soát) × 1e9 / số cổ phiếu phổ thông đang lưu hành cuối kỳ. Không suy số cổ phiếu từ vốn điều lệ.','Hợp nhất',true,'draft','observation',array['POINT']::text[],'(BANK_EQUITY-BANK_NCI)*1e9/CORP_SHARES_OUTSTANDING',1,'VND','{}'::jsonb,'PROPOSED'),
  ('BANK_PROVISION_USED','bank','credit',45,false,'Sử dụng dự phòng để xử lý nợ','tỷ VND',true,'Số dự phòng đã dùng để xử lý nợ trong kỳ, ghi độ lớn dương (dấu gốc giữ ở value_raw). Không phải chi phí dự phòng của kỳ.','Hợp nhất; chiều địa lý',true,'draft','observation',array['YTD','FY']::text[],null,1000000000.0,'VND','{"geography": ["VN", "FOREIGN", "ALL"]}'::jsonb,'PROPOSED'),
  ('BANK_PROV_GAP_COV100','bank','credit',46,false,'Dự phòng còn thiếu để bao phủ 100%','tỷ VND',false,'max(0, nhóm 3+4+5 − dự phòng). Số phân tích dẫn xuất, không phải chi phí phải trích hay dự báo.','Phạm vi nghiên cứu',false,'draft','derived',array['POINT']::text[],'max(0,BANK_GROUP3_AMT+BANK_GROUP4_AMT+BANK_GROUP5_AMT-BANK_LLR)',1000000000.0,'VND','{}'::jsonb,'DERIVED_ONLY'),
  ('BANK_LIQUIDITY_GAP','bank','liquidity',10,false,'Chênh lệch tài sản − nợ theo kỳ hạn','tỷ VND',false,'Tài sản trừ nợ phải trả trong một khoảng kỳ hạn theo bảng kỳ hạn công bố. Không cộng dồn, không phải thiếu hụt tiền thực tế.','Hợp nhất; chiều kỳ hạn',false,'draft','observation',array['POINT']::text[],null,1000000000.0,'VND','{"maturity_bucket": ["OVERDUE", "UP_TO_1_MONTH", "1_3_MONTHS", "3_12_MONTHS", "1_5_YEARS", "OVER_5_YEARS"], "maturity_basis": ["AS_REPORTED_TABLE"]}'::jsonb,'PROPOSED'),
  ('CORP_SHARES_OUTSTANDING','cross','capital',10,false,'Số cổ phiếu phổ thông đang lưu hành','cp',false,'Số cổ phiếu phổ thông đang lưu hành cuối kỳ theo nguồn. Không bình quân gia quyền, không suy từ vốn điều lệ.','Công ty mẹ',false,'draft','observation',array['POINT']::text[],null,1,null,'{}'::jsonb,'PROPOSED_DEPENDENCY'),
  ('CORP_ISSUE_PLAN_SHARES','cross','corporate_action',10,false,'Số cổ phiếu phát hành theo phương án','triệu cp',false,'Số cổ phiếu theo phương án phát hành; gắn plan_id và trạng thái phương án. Không phải số thực tế.','Phương án',false,'draft','event',array['EVENT']::text[],null,1000000.0,null,'{"plan_id": "text"}'::jsonb,'EVENT_ONLY'),
  ('CORP_ISSUE_PLAN_PRICE','cross','corporate_action',20,false,'Giá phát hành theo phương án','VND/cp',false,'Giá theo phương án phát hành; cùng plan_id với số cổ phiếu. Không phải giá thị trường hay số thực thu.','Phương án',false,'draft','event',array['EVENT']::text[],null,1,'VND','{"plan_id": "text"}'::jsonb,'EVENT_ONLY'),
  ('CORP_OWN_STAKE','cross','ownership',10,false,'Tỷ lệ sở hữu của cổ đông','%',false,'Tỷ lệ vốn cổ phần do một cổ đông (holder_id) hoặc nhóm (holder_group_id) nắm giữ. Không suy quyền biểu quyết; nhóm không cộng trùng với thành viên.','Công ty mẹ',false,'draft','observation',array['POINT']::text[],null,null,null,'{"holder_id": "entity", "holder_group_id": "entity"}'::jsonb,'PROPOSED'),
  ('CORP_SUB_STAKE','cross','ownership',20,false,'Tỷ lệ sở hữu tại công ty con / liên kết','%',false,'Tỷ lệ sở hữu tại đơn vị (entity_id) với stake_basis direct | effective | unknown và loại vốn/quyền biểu quyết. Chưa xác minh basis thì không công bố chuỗi so sánh.','Hợp nhất',false,'hold','observation',array['POINT']::text[],null,null,null,'{"entity_id": "entity", "stake_basis": ["direct", "effective", "unknown"], "stake_type": ["capital", "voting", "unknown"]}'::jsonb,'HOLD_STAKE_BASIS');

-- Mã cha dùng chung (để so sánh liên ngành sau giai đoạn 2). Chỉ liên kết những mã cùng nghĩa với mã chung sẽ có.


-- 2. Đối tượng
create table invstock.lib_entities (
  entity_id        text primary key check (entity_id ~ '^ENT_[A-Z0-9_]{2,60}$'),
  name             text not null,
  kind             text not null check (kind in ('company','state_holder','group','fund','other')),
  ticker           text,
  parent_entity_id text references invstock.lib_entities(entity_id),
  members          text[] not null default '{}',
  note             text,
  created_at       timestamptz not null default now()
);
insert into invstock.lib_entities(entity_id, name, kind, ticker, parent_entity_id, members, note) values
  ('ENT_MBB',             'Ngân hàng TMCP Quân đội', 'company', 'MBB', null, '{}', null),
  ('ENT_VIETTEL',         'Viettel', 'state_holder', null, null, '{}', 'Cổ đông MBB'),
  ('ENT_SCIC',            'SCIC', 'state_holder', null, null, '{}', 'Cổ đông MBB'),
  ('ENT_VN_HELICOPTER',   'Trực thăng Việt Nam (gồm chi nhánh)', 'state_holder', null, null, '{}', 'Nhãn gốc: Trực thăng Việt Nam và chi nhánh'),
  ('ENT_SAIGON_NEWPORT',  'Tân Cảng Sài Gòn', 'state_holder', null, null, '{}', 'Cổ đông MBB'),
  ('ENT_MBB_TOP4_HOLDERS','Nhóm 4 cổ đông lớn MBB', 'group', null, null, array['ENT_VIETTEL','ENT_SCIC','ENT_VN_HELICOPTER','ENT_SAIGON_NEWPORT'], 'Không phải một cổ đông pháp lý; không cộng trùng với thành viên'),
  ('ENT_MBS',             'MBS (Chứng khoán MB)', 'company', 'MBS', 'ENT_MBB', '{}', null),
  ('ENT_MB_CAPITAL',      'MB Capital', 'company', null, 'ENT_MBB', '{}', null),
  ('ENT_MIC',             'MIC (Bảo hiểm Quân đội)', 'company', 'MIG', 'ENT_MBB', '{}', null),
  ('ENT_MB_AGEAS',        'MB Ageas Life', 'company', null, 'ENT_MBB', '{}', null),
  ('ENT_MCREDIT',         'Mcredit', 'company', null, 'ENT_MBB', '{}', null),
  ('ENT_MB_AMC',          'MB AMC', 'company', null, 'ENT_MBB', '{}', null),
  ('ENT_MB_CAMBODIA',     'MB Cambodia', 'company', null, 'ENT_MBB', '{}', null),
  ('ENT_MBV',             'MBV', 'company', null, 'ENT_MBB', '{}', null);

-- 3. Ánh xạ mã cũ
create table invstock.lib_metric_aliases (
  alias_id             uuid primary key default gen_random_uuid(),
  source_system        text not null default 'research_package',
  ticker               text not null check (ticker ~ '^[A-Z0-9]{2,10}$'),
  legacy_key           text not null,
  label_raw            text,
  unit_raw             text,
  action               text not null check (action in ('REUSE_EXISTING','NEW_DEFINITION','HOLD_DEFINITION','HOLD_PERIOD_SCOPE','HOLD_STAKE_BASIS','DERIVED_ONLY','GAP_ONLY','EVENT_ONLY','SCENARIO_ONLY','UNKNOWN')),
  target_metric_id     text references invstock.lib_metric_defs(metric_id),
  dims                 jsonb not null default '{}'::jsonb,
  scope                text,
  period_type_rule     text,
  alias_version        integer not null default 1,
  status               text not null default 'proposed' check (status in ('proposed','accepted','retired')),
  import_allowed       boolean generated always as (action in ('REUSE_EXISTING','NEW_DEFINITION') and status = 'accepted') stored,
  source_review_file   text,
  source_review_sha256 text,
  note                 text,
  decided_by           uuid,
  decided_at           timestamptz,
  created_at           timestamptz not null default now(),
  unique (source_system, ticker, legacy_key, alias_version),
  constraint alias_target_needed check (action in ('SCENARIO_ONLY','UNKNOWN') or target_metric_id is not null)
);
create index lib_metric_aliases_lookup on invstock.lib_metric_aliases (ticker, legacy_key) where status <> 'retired';

insert into invstock.lib_metric_aliases(ticker, legacy_key, label_raw, unit_raw, action, target_metric_id, dims, scope, period_type_rule, status, source_review_file, source_review_sha256, note, decided_at) values
  ('MBB','MBB-52032ae2faa9','CASA công bố',null,'HOLD_DEFINITION','BANK_CASA_REPORTED','{}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','BCTN 37.8% FY2025; DD02 tái dựng nghĩa rộng 37.76% bằng không kỳ hạn + vốn chuyên dùng + ký quỹ, chưa xác nhận phương pháp chính thức. Không map BANK_CASA, giữ source/basis; code mới chỉ proposal.',now()),
  ('MBB','MBB-e000461d6075','CASA hẹp',null,'REUSE_EXISTING','BANK_CASA','{}'::jsonb,'consolidated','POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','III.17, PDF p43/in 35: 326388841/993988042 và 339352789/921368132 *100. Đúng định nghĩa hiện có. Audit series Factbook cũ có trộn CASA công bố không trước backfill.',now()),
  ('MBB','MBB-f5c8da553712','CIR',null,'NEW_DEFINITION','BANK_CIR','{}'::jsonb,'consolidated','Q','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','PDF p6: OPEX tuyệt đối / TOI = 5520.053/21091.443. Công thức OPEX/(OPEX+PPOP)*100 nếu cùng scope/kỳ, dấu chi phí dương, mẫu số >0.',now()),
  ('MBB','MBB-15b676b360a5','LNTT',null,'REUSE_EXISTING','BANK_PBT','{}'::jsonb,null,'FY | Q','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. Chuỗi trộn năm và quý → tách period_type. 2021 = null, giữ null_reason, không thành 0. Kiểm: PPOP Q3/26 − dự phòng = 10.330…',now()),
  ('MBB','MBB-7a72f77a00fa','LNST cổ đông mẹ',null,'REUSE_EXISTING','BANK_NPAT_PARENT','{}'::jsonb,null,'Q','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','LNST phân bổ cổ đông mẹ, không phải BCTC riêng; TCBS số làm tròn, giữ source tier/vintage. PDF p6 xác nhận Q3/2026 8039.497, Q3/2025 5571.024; không thay số gốc.',now()),
  ('MBB','MBB-a13af14fd2ee','Tài sản',null,'REUSE_EXISTING','BANK_ASSETS','{}'::jsonb,'consolidated','POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. ',now()),
  ('MBB','MBB-4aa6c556affe','VCSH',null,'REUSE_EXISTING','BANK_EQUITY','{}'::jsonb,'consolidated','POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. Đã kiểm: số này GỒM lợi ích CĐ không kiểm soát (BVPS mẹ tính từ VCSH − NCI khớp).',now()),
  ('MBB','MBB-7cc71793f8ec','NCI',null,'REUSE_EXISTING','BANK_NCI','{}'::jsonb,'consolidated','POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. ',now()),
  ('MBB','MBB-9b50413216b3','Tiền gửi khách hàng',null,'REUSE_EXISTING','BANK_DEPOSITS','{}'::jsonb,'consolidated','POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. ',now()),
  ('MBB','MBB-ef85941045f1','NII',null,'REUSE_EXISTING','BANK_NII','{}'::jsonb,'consolidated','Q','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. ',now()),
  ('MBB','MBB-b7bcda33c2b2','Lãi dịch vụ',null,'REUSE_EXISTING','BANK_FEE_INCOME','{}'::jsonb,'consolidated','Q','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. Lãi thuần dịch vụ, không phải toàn bộ thu nhập ngoài lãi.',now()),
  ('MBB','MBB-f891b6ce261b','PPOP',null,'REUSE_EXISTING','BANK_PPOP','{}'::jsonb,'consolidated','Q','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. ',now()),
  ('MBB','MBB-9041ef6eb839','Chi phí hoạt động',null,'REUSE_EXISTING','BANK_OPEX','{}'::jsonb,'consolidated','Q','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. ',now()),
  ('MBB','MBB-00c27d0ec51f','Dự phòng',null,'REUSE_EXISTING','BANK_PROVISION_EXP','{}'::jsonb,'consolidated','Q','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','PDF p6: chi phí dự phòng trong kỳ 5241.290 và 3801.508 tỷ, biểu diễn dương; không map số dư.',now()),
  ('MBB','MBB-31a5ae1c33e1','LNST mẹ',null,'REUSE_EXISTING','BANK_NPAT_PARENT','{}'::jsonb,'consolidated','YTD','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','PDF p6,45: 23784.072 tỷ 9T2026; 3 quý TCBS 23784 tỷ sai khác 0.072 do độ làm tròn có thể giải thích. Không merge quý và YTD.',now()),
  ('MBB','MBB-53b144a5d452','ROE công bố',null,'REUSE_EXISTING','BANK_ROE','{}'::jsonb,null,'FY','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. Không nối với ROE TTM bên thứ ba.',now()),
  ('MBB','MBB-d6b632e33a9f','ROE TTM theo TCBS',null,'REUSE_EXISTING','BANK_ROE_TTM','{}'::jsonb,null,'TTM','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Kỳ cuối TTM 30/09/2026; nguồn TCBS, nature gốc REPORTED giữ nguyên provenance; source_class third_party, không coi ROE Q3 hay ROE công bố.',now()),
  ('MBB','MBB-f75a48f8d1ca','BVPS thuộc mẹ',null,'NEW_DEFINITION','BANK_BVPS_PARENT','{}'::jsonb,'consolidated','POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','PDF p45/in37, III.22.3 xác nhận 10,068,749,885 cổ phiếu đang lưu hành 30/09/2026, không cổ phiếu mua lại; p4 vốn chủ 164141.608, NCI 7124.845 tỷ. Tính theo cổ phiếu thực tế, không suy từ mệnh giá. Giá trị gốc giữ bất…',now()),
  ('MBB','MBB-5e5d241be3a0','Xử lý nợ bằng dự phòng',null,'HOLD_PERIOD_SCOPE','BANK_PROVISION_USED','{}'::jsonb,null,'YTD','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','9T2025 12185 tỷ theo VISC chưa tái mở. PDF p34/in26 xác nhận FY2025 12185.137 tỷ (toàn hợp nhất). Gần trùng số không chứng minh cùng kỳ. Quarantine 9T2025; đề xuất FY2025 riêng nguồn BCTC, không sửa hồi tố.',now()),
  ('MBB','MBB-1262561ca47e','Dư nợ gồm margin/ứng trước MBS',null,'REUSE_EXISTING','BANK_LOANS_RESEARCH','{}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','PDF p33/in25: 1271432.824 tỷ cho vay +16695.619 margin/ứng trước MBS =1288128.443 tỷ. Giữ research denominator riêng.',now()),
  ('MBB','MBB-cb4a5759d656','Dự phòng cho vay',null,'REUSE_EXISTING','BANK_LLR','{}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. ',now()),
  ('MBB','MBB-1e56742cd79c','Nợ nhóm 2',null,'REUSE_EXISTING','BANK_GROUP2_AMT','{}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. Cùng nhãn "Nợ nhóm 2" với mã tỷ lệ % → phân biệt bằng đơn vị.',now()),
  ('MBB','MBB-310c67c56295','Nợ nhóm 3',null,'REUSE_EXISTING','BANK_GROUP3_AMT','{}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. ',now()),
  ('MBB','MBB-092d161d963a','Nợ nhóm 4',null,'REUSE_EXISTING','BANK_GROUP4_AMT','{}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. ',now()),
  ('MBB','MBB-c6accf3ff251','Nợ nhóm 5',null,'REUSE_EXISTING','BANK_GROUP5_AMT','{}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. ',now()),
  ('MBB','MBB-dc6da190b28c','NPL',null,'REUSE_EXISTING','BANK_NPL_RESEARCH','{}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. Đã kiểm: (N3+N4+N5)/dư nợ nghiên cứu = 1,667%. Không phải tỷ lệ nợ xấu pháp lý.',now()),
  ('MBB','MBB-429e1dda7621','Nợ nhóm 2',null,'REUSE_EXISTING','BANK_GROUP2_RESEARCH','{}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. Đã kiểm: 17.014/1.288.128 = 1,32%.',now()),
  ('MBB','MBB-fad61b4a5460','Bao phủ',null,'REUSE_EXISTING','BANK_COVERAGE_RESEARCH','{}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. Đã kiểm: 18.182/21.474 = 84,67%.',now()),
  ('MBB','MBB-310c43ea0150','Cho vay kinh doanh BĐS',null,'REUSE_EXISTING','BANK_RE_LOANS','{}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. ',now()),
  ('MBB','MBB-10ba3565f87d','Tỷ trọng cho vay kinh doanh BĐS',null,'REUSE_EXISTING','BANK_RE_LOANS_SHARE','{}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','PDF p33/in25: 13.95%, 11.18% công bố. Trong MBB bảng phân ngành mẫu số cuối bảng gồm margin/ứng trước MBS; không khẳng định mọi ngân hàng dùng dư nợ nghiên cứu. Giữ denominator/basis nguồn.',now()),
  ('MBB','MBB-a0dbdc6cc3bf','Sử dụng dự phòng trong nước',null,'NEW_DEFINITION','BANK_PROVISION_USED','{"geography": "VN"}'::jsonb,'consolidated','YTD','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','PDF p34/in26: 7863.135 tỷ tại Việt Nam, thuộc bảng hợp nhất; geography=VN, KHÔNG bank_only. Lưu độ lớn dương và dấu raw âm.',now()),
  ('MBB','MBB-ba0e553b9381','Sử dụng dự phòng toàn hợp nhất',null,'NEW_DEFINITION','BANK_PROVISION_USED','{"geography": "ALL"}'::jsonb,'consolidated','YTD','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','PDF p34/in26: 7877.179 tỷ toàn hợp nhất (VN + nước ngoài); geography=ALL. Không cộng tổng với thành phần.',now()),
  ('MBB','MBB-5f983e96a043','Dự phòng bổ sung tĩnh coverage100%',null,'DERIVED_ONLY','BANK_PROV_GAP_COV100','{}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Khoảng thiếu tĩnh để coverage 100%, max(0,N3+N4+N5-LLR) =3292.439 tỷ. Không phải chi phí dự phòng phải trích hoặc forecast. Lưu formula/view hoặc derived observation có input refs, không nhập actual.',now()),
  ('MBB','MBB-e9aeac1b5eea','Loan/deposit proxy',null,'REUSE_EXISTING','BANK_LDR_PROXY','{}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. Đã kiểm: dư nợ nghiên cứu / tiền gửi KH = 129,6%. Không phải LDR pháp lý.',now()),
  ('MBB','MBB-e2519952ffeb','Giấy tờ có giá',null,'REUSE_EXISTING','BANK_SECURITIES','{}'::jsonb,'consolidated','POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','PDF p4,44,60: nợ phát hành GTCG 302399.200 tỷ, thuyết minh III.20; không phải tài sản chứng khoán.',now()),
  ('MBB','MBB-63943a60f4bf','Tiền gửi và vay TCTD khác',null,'REUSE_EXISTING','BANK_INTERBANK','{}'::jsonb,'consolidated','POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','PDF p4,42,60: nợ tiền gửi và vay các TCTD khác 265848.000 tỷ, III.16; không phải tiền gửi/cho vay TCTD khác bên tài sản.',now()),
  ('MBB','MBB-324c424ee848','CAR hợp nhất',null,'REUSE_EXISTING','BANK_CAR_CONSOL','{}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. ',now()),
  ('MBB','MBB-26973b4970c4','CAR hiện hành',null,'GAP_ONLY','BANK_CAR_CURRENT','{}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','CAR hiện hành null; giữ gap với kỳ cần xác minh, không tạo actual; dài hạn CURRENT là truy vấn/latest cùng scope từ CAR đã có, không chuỗi định nghĩa trùng.',now()),
  ('MBB','MBB-b6e1e8b8dc2c','Gap kỳ hạn (bucket đầu tiên âm)',null,'NEW_DEFINITION','BANK_LIQUIDITY_GAP','{"maturity_bucket": "UP_TO_1_MONTH", "maturity_basis": "AS_REPORTED_TABLE"}'::jsonb,'consolidated','POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','PDF p60/in52: kỳ trong hạn đến 1 tháng, 371626.954 - 428739.478 = -57112.524 tỷ. Dùng metric gap theo bucket, không code first negative, không cumulative; basis bảng kỳ hạn gốc, một số tài sản không trừ dự phòng.',now()),
  ('MBB','MBB-3272c477716b','Vốn điều lệ',null,'REUSE_EXISTING','BANK_CHARTER_CAPITAL','{}'::jsonb,'separate','POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Đồng ý về khái niệm/mã theo định nghĩa export và hồ sơ gốc, giữ điều kiện xác minh quan sát. ',now()),
  ('MBB','MBB-fe65c14cdfb8','Phát hành riêng lẻ dự kiến',null,'EVENT_ONLY','CORP_ISSUE_PLAN_SHARES','{"plan_id": "MBB_PP_2026_200M"}'::jsonb,null,'EVENT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Kế hoạch 200 triệu cp, chưa xác nhận thực hiện; event/plan_id, trạng thái phương án, ngày công bố/hiệu lực riêng, không actual Q4.',now()),
  ('MBB','MBB-cec43f34cfb1','Giá phát hành dự kiến',null,'EVENT_ONLY','CORP_ISSUE_PLAN_PRICE','{"plan_id": "MBB_PP_2026_200M"}'::jsonb,null,'EVENT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Giá phương án 15090 VND/cp; chung plan_id với 41, không giá thị trường hay thực thu.',now()),
  ('MBB','MBB-2c68da06c595','Pha loãng EPS tĩnh',null,'SCENARIO_ONLY',null,'{}'::jsonb,null,'SCENARIO','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','0.0194765674 fraction =1.94765674%; kịch bản giữ lợi nhuận, n/(S+n), không EPS thực tế. Lưu scenario/assumptions, không quan sát Factbook.',now()),
  ('MBB','MBB-daf0617bbdb4','Sở hữu Viettel',null,'NEW_DEFINITION','CORP_OWN_STAKE','{"holder_id": "ENT_VIETTEL"}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Tỷ lệ vốn cổ phần tại 30/06/2026; holder identity ổn định, không dùng nhãn làm PK; nguồn S3 kế thừa chưa tái mở; không suy biểu quyết/acting-in-concert.',now()),
  ('MBB','MBB-75a53cccc87e','Sở hữu SCIC',null,'NEW_DEFINITION','CORP_OWN_STAKE','{"holder_id": "ENT_SCIC"}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Tỷ lệ vốn cổ phần tại 30/06/2026; holder identity ổn định, không dùng nhãn làm PK; nguồn S3 kế thừa chưa tái mở; không suy biểu quyết/acting-in-concert.',now()),
  ('MBB','MBB-7b877bcbfa3f','Sở hữu Trực thăng Việt Nam và chi nhánh',null,'NEW_DEFINITION','CORP_OWN_STAKE','{"holder_id": "ENT_VN_HELICOPTER"}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Tỷ lệ vốn cổ phần tại 30/06/2026; holder identity ổn định, không dùng nhãn làm PK; nguồn S3 kế thừa chưa tái mở; không suy biểu quyết/acting-in-concert.',now()),
  ('MBB','MBB-2248a8f48ad1','Sở hữu Tân Cảng Sài Gòn',null,'NEW_DEFINITION','CORP_OWN_STAKE','{"holder_id": "ENT_SAIGON_NEWPORT"}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Tỷ lệ vốn cổ phần tại 30/06/2026; holder identity ổn định, không dùng nhãn làm PK; nguồn S3 kế thừa chưa tái mở; không suy biểu quyết/acting-in-concert.',now()),
  ('MBB','MBB-2bbcdb7f934d','Sở hữu Tổng 4 nhóm',null,'NEW_DEFINITION','CORP_OWN_STAKE','{"holder_group_id": "ENT_MBB_TOP4_HOLDERS"}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Tổng 4 nhóm, không phải một cổ đông pháp lý. dimension holder_group và members; sum raw 40.043 vs 40.044 công bố, chênh 0.001pp làm tròn có thể giải thích; không cộng tổng với 4 thành phần.',now()),
  ('MBB','MBB-3459c6624290','MBS',null,'HOLD_STAKE_BASIS','CORP_SUB_STAKE','{"entity_id": "ENT_MBS", "stake_basis": "unknown", "stake_type": "unknown"}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Bản cáo bạch mục 5.2 tỷ lệ sở hữu, chưa tái xác minh trực tiếp/hữu hiệu và loại tỷ lệ. Giữ stake_basis unknown, không ép direct/effective, không công bố chuỗi so sánh.',now()),
  ('MBB','MBB-039ee16594b3','MB Capital',null,'HOLD_STAKE_BASIS','CORP_SUB_STAKE','{"entity_id": "ENT_MB_CAPITAL", "stake_basis": "unknown", "stake_type": "unknown"}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Bản cáo bạch mục 5.2 tỷ lệ sở hữu, chưa tái xác minh trực tiếp/hữu hiệu và loại tỷ lệ. Giữ stake_basis unknown, không ép direct/effective, không công bố chuỗi so sánh.',now()),
  ('MBB','MBB-af9fb9d6c9a4','MIC',null,'HOLD_STAKE_BASIS','CORP_SUB_STAKE','{"entity_id": "ENT_MIC", "stake_basis": "unknown", "stake_type": "unknown"}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Bản cáo bạch mục 5.2 tỷ lệ sở hữu, chưa tái xác minh trực tiếp/hữu hiệu và loại tỷ lệ. Giữ stake_basis unknown, không ép direct/effective, không công bố chuỗi so sánh.',now()),
  ('MBB','MBB-31514fdf8fc2','MB Ageas',null,'HOLD_STAKE_BASIS','CORP_SUB_STAKE','{"entity_id": "ENT_MB_AGEAS", "stake_basis": "unknown", "stake_type": "unknown"}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Bản cáo bạch mục 5.2 tỷ lệ sở hữu, chưa tái xác minh trực tiếp/hữu hiệu và loại tỷ lệ. Giữ stake_basis unknown, không ép direct/effective, không công bố chuỗi so sánh.',now()),
  ('MBB','MBB-9159397d1737','Mcredit',null,'HOLD_STAKE_BASIS','CORP_SUB_STAKE','{"entity_id": "ENT_MCREDIT", "stake_basis": "unknown", "stake_type": "unknown"}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Bản cáo bạch mục 5.2 tỷ lệ sở hữu, chưa tái xác minh trực tiếp/hữu hiệu và loại tỷ lệ. Giữ stake_basis unknown, không ép direct/effective, không công bố chuỗi so sánh.',now()),
  ('MBB','MBB-d9660d9a5cfa','MB AMC',null,'HOLD_STAKE_BASIS','CORP_SUB_STAKE','{"entity_id": "ENT_MB_AMC", "stake_basis": "unknown", "stake_type": "unknown"}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Bản cáo bạch mục 5.2 tỷ lệ sở hữu, chưa tái xác minh trực tiếp/hữu hiệu và loại tỷ lệ. Giữ stake_basis unknown, không ép direct/effective, không công bố chuỗi so sánh.',now()),
  ('MBB','MBB-addb5455d906','MB Cambodia',null,'HOLD_STAKE_BASIS','CORP_SUB_STAKE','{"entity_id": "ENT_MB_CAMBODIA", "stake_basis": "unknown", "stake_type": "unknown"}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Bản cáo bạch mục 5.2 tỷ lệ sở hữu, chưa tái xác minh trực tiếp/hữu hiệu và loại tỷ lệ. Giữ stake_basis unknown, không ép direct/effective, không công bố chuỗi so sánh.',now()),
  ('MBB','MBB-4ea906131814','MBV',null,'HOLD_STAKE_BASIS','CORP_SUB_STAKE','{"entity_id": "ENT_MBV", "stake_basis": "unknown", "stake_type": "unknown"}'::jsonb,null,'POINT','accepted','MBB_METRIC_MAPPING_RESEARCH_REVIEW_v001.json','aa1d4ff41737c7f4b0d09fe208bd489977eed232dfa9f85c189ec9e9f20a955a','Bản cáo bạch mục 5.2 tỷ lệ sở hữu, chưa tái xác minh trực tiếp/hữu hiệu và loại tỷ lệ. Giữ stake_basis unknown, không ép direct/effective, không công bố chuỗi so sánh.',now());

-- 4. Quan sát: chiều, nguồn, khóa chuỗi
alter table invstock.lib_observations
  add column if not exists period_start   date,
  add column if not exists dims           jsonb not null default '{}'::jsonb,
  add column if not exists dims_key       text generated always as (dims::text) stored,
  add column if not exists source_vintage text not null default 'v1',
  add column if not exists is_preferred   boolean not null default true,
  add column if not exists origin         text check (origin in ('issuer','third_party','research')),
  add column if not exists nature         text check (nature in ('REPORTED','CALCULATED','ESTIMATE','FORECAST','ASSUMPTION','UNAVAILABLE')),
  add column if not exists alias_id       uuid references invstock.lib_metric_aliases(alias_id);
-- Dòng cũ: nguồn gốc theo Factbook (ROE TTM là bên thứ ba).
update invstock.lib_observations set origin = case when metric_id = 'BANK_ROE_TTM' then 'third_party' else 'issuer' end where origin is null;
-- Kỳ cộng dồn/TTM phải có ngày đầu kỳ (NOT VALID: dòng cũ chưa có period_start; mọi dòng ghi mới hoặc sửa phải có).
alter table invstock.lib_observations add constraint obs_period_start_for_ytd_ttm
  check (period_type not in ('YTD','TTM') or period_start is not null) not valid;
alter table invstock.lib_observations add constraint obs_period_order
  check (period_start is null or period_start <= period_end);
drop index if exists invstock.lib_observations_logical_key;
create unique index lib_observations_source_key on invstock.lib_observations
  (ticker, metric_id, period_type, period_end, scope, definition_version, dims_key, source_vintage) where status <> 'rejected';
create unique index lib_observations_preferred_key on invstock.lib_observations
  (ticker, metric_id, period_type, period_end, scope, definition_version, dims_key) where status <> 'rejected' and is_preferred;

-- 5. Nhật ký registry
create table invstock.lib_registry_log (
  log_id     bigserial primary key,
  object     text not null check (object in ('metric','alias','entity','export')),
  object_id  text not null,
  action     text not null,
  actor      uuid,
  at         timestamptz not null default now(),
  before     jsonb,
  after      jsonb
);
create table invstock.lib_registry_exports (
  export_id   bigserial primary key,
  version     integer not null unique,
  sha256      text not null,
  bytes       integer not null,
  body        jsonb not null,
  created_by  uuid,
  created_at  timestamptz not null default now()
);

alter table invstock.lib_entities enable row level security;
alter table invstock.lib_metric_aliases enable row level security;
alter table invstock.lib_registry_log enable row level security;
alter table invstock.lib_registry_exports enable row level security;
revoke all on invstock.lib_entities, invstock.lib_metric_aliases, invstock.lib_registry_log, invstock.lib_registry_exports from public, anon, authenticated;
grant select, insert, update on invstock.lib_entities, invstock.lib_metric_aliases, invstock.lib_registry_log, invstock.lib_registry_exports to service_role;
grant usage on sequence invstock.lib_registry_log_log_id_seq, invstock.lib_registry_exports_export_id_seq to service_role;

commit;
