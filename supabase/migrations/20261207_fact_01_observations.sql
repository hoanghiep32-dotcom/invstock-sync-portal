-- InvStock — Factbook (2026-12-07, spec "MBB Fundamental Monitor v2"): quan sát tài chính theo kỳ, tách khỏi payload nghiên cứu.
-- Chỉ THÊM: 3 bảng (danh mục chỉ số, quan sát, nhật ký duyệt). Không đụng lib_records/payload, schema 02, rubric 03,
-- Contract 0.1.0 hay publication hiện hành. Snapshot nghiên cứu giữ nguyên; quan sát chỉ trỏ về (record_id, json_pointer).
--
-- Nguyên tắc:
--   * Mỗi quan sát = một số của một chỉ số, một kỳ, một phạm vi, một định nghĩa. Giữ số gốc (value_raw/unit_raw/name_raw/period_raw)
--     cạnh số đã chuẩn hóa (value/unit); không ghi đè.
--   * Trạng thái: candidate (ứng viên, chỉ Preview nội bộ) → verified (admin đã đối chiếu tài liệu gốc, ghi vị trí) | rejected.
--     Chỉ quan sát verified được hiện ở Production. Không tự nâng trạng thái.
--   * NA ≠ 0: value null phải có missing_reason. Không forward-fill.
--   * Khóa logic không trùng: ticker + metric + loại kỳ + ngày cuối kỳ + phạm vi + phiên bản định nghĩa (trừ bản đã loại).
--   * Quyền mặc định: chặn. Chỉ service_role (Edge Function lib-observations) đọc/ghi.

begin;

create table invstock.lib_metric_defs (
  metric_id      text primary key check (metric_id ~ '^[A-Z][A-Z0-9_]{2,60}$'),
  sector         text not null default 'bank',
  grp            text not null check (grp in ('scale','results','credit','efficiency')),
  sort           integer not null default 100,
  is_core        boolean not null default false,          -- thuộc 20 chỉ số cốt lõi
  name_vi        text not null,
  unit           text not null,                           -- đơn vị chuẩn: 'tỷ VND', '%' (thang 0–100), 'VND'
  flow           boolean not null,                        -- true: số phát sinh trong kỳ; false: số dư tại thời điểm
  definition     text not null,
  scope_note     text,
  chart_ok       boolean not null default true            -- false: chỉ hiện bảng (proxy, số làm tròn, khác định nghĩa)
);

create table invstock.lib_observations (
  obs_id              uuid primary key default gen_random_uuid(),
  ticker              text not null check (ticker ~ '^[A-Z0-9]{2,10}$'),
  exchange            text not null default 'HOSE',
  metric_id           text not null references invstock.lib_metric_defs(metric_id),
  period_type         text not null check (period_type in ('POINT','Q','FY','YTD','TTM')),
  period_end          date not null,
  scope               text not null check (scope in ('consolidated','separate','research_loan_book','regulatory_consolidated_tbc','proxy','unknown')),
  definition_version  text not null default '1',
  value               numeric,
  unit                text not null,
  value_raw           numeric,
  unit_raw            text,
  name_raw            text,
  period_raw          text,
  classification      text,
  verification_raw    text,                               -- trạng thái xác minh ghi trong payload nguồn (thường UNVERIFIED)
  source_ids          text[] not null default '{}',
  method              text,
  missing_reason      text,
  preview_ok          boolean not null default true,      -- false: không vẽ/không hiện cả ở Preview, chỉ liệt kê ở Điểm mù
  record_id           uuid,                               -- bản nghiên cứu chứa số gốc
  note_version_id     uuid,
  json_pointer        text,
  status              text not null default 'candidate' check (status in ('candidate','verified','rejected')),
  source_locator      text,                               -- vị trí trong tài liệu gốc khi xác minh, ví dụ "S1 tr.5, bảng cân đối"
  review_note         text,
  reviewed_by         uuid,
  reviewed_at         timestamptz,
  supersedes          uuid references invstock.lib_observations(obs_id),
  created_at          timestamptz not null default now(),
  created_by          text not null default 'migration',
  constraint obs_value_or_reason check (value is not null or coalesce(btrim(missing_reason),'') <> ''),
  constraint obs_verified_needs_locator check (status <> 'verified' or (coalesce(btrim(source_locator),'') <> '' and reviewed_by is not null and reviewed_at is not null and value is not null)),
  constraint obs_rejected_needs_note check (status <> 'rejected' or coalesce(btrim(review_note),'') <> '')
);
create unique index lib_observations_logical_key on invstock.lib_observations
  (ticker, metric_id, period_type, period_end, scope, definition_version) where status <> 'rejected';
create index lib_observations_ticker on invstock.lib_observations (ticker, metric_id, period_end);

create table invstock.lib_observation_log (
  log_id      bigserial primary key,
  obs_id      uuid not null references invstock.lib_observations(obs_id) on delete cascade,
  action      text not null,
  actor       uuid,
  at          timestamptz not null default now(),
  before      jsonb,
  after       jsonb
);

-- Ghi nhật ký mọi thay đổi trạng thái/giá trị.
create or replace function invstock.lib_observation_audit() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    insert into invstock.lib_observation_log(obs_id, action, actor, after) values (new.obs_id, 'insert', null, to_jsonb(new));
  elsif (old.status, old.value, old.source_locator, old.review_note) is distinct from (new.status, new.value, new.source_locator, new.review_note) then
    insert into invstock.lib_observation_log(obs_id, action, actor, before, after)
      values (new.obs_id, case when new.status <> old.status then new.status else 'update' end, new.reviewed_by,
        jsonb_build_object('status', old.status, 'value', old.value, 'source_locator', old.source_locator, 'review_note', old.review_note),
        jsonb_build_object('status', new.status, 'value', new.value, 'source_locator', new.source_locator, 'review_note', new.review_note));
  end if;
  return new;
end $$;
create trigger lib_observation_audit after insert or update on invstock.lib_observations
  for each row execute function invstock.lib_observation_audit();

insert into invstock.lib_metric_defs(metric_id, grp, sort, is_core, name_vi, unit, flow, definition, scope_note, chart_ok) values
  ('BANK_ASSETS',            'scale', 10, true,  'Tổng tài sản', 'tỷ VND', false, 'Tổng tài sản trên bảng cân đối, số dư cuối kỳ.', 'Hợp nhất', true),
  ('BANK_CUSTOMER_LOANS',    'scale', 20, true,  'Cho vay khách hàng', 'tỷ VND', false, 'Cho vay khách hàng gộp theo bảng cân đối, không gồm margin/ứng trước của công ty chứng khoán.', 'Hợp nhất; tách margin', true),
  ('BANK_LOANS_RESEARCH',    'scale', 25, false, 'Dư nợ nghiên cứu (gồm margin/ứng trước MBS)', 'tỷ VND', false, 'Tổng dư nợ dùng làm mẫu số chất lượng tín dụng trong bản nghiên cứu. Không phải cho vay khách hàng thuần, không gọi là tăng trưởng tín dụng.', 'Phạm vi nghiên cứu', true),
  ('BANK_DEPOSITS',          'scale', 30, true,  'Tiền gửi khách hàng', 'tỷ VND', false, 'Tiền gửi của khách hàng, số dư cuối kỳ.', 'Hợp nhất', true),
  ('BANK_EQUITY',            'scale', 40, true,  'Vốn chủ sở hữu', 'tỷ VND', false, 'Tổng vốn chủ sở hữu, gồm lợi ích cổ đông không kiểm soát.', 'Hợp nhất', true),
  ('BANK_NCI',               'scale', 45, false, 'Lợi ích cổ đông không kiểm soát', 'tỷ VND', false, 'Phần vốn của cổ đông không kiểm soát.', 'Hợp nhất', true),
  ('BANK_SECURITIES',        'scale', 50, true,  'Giấy tờ có giá phát hành', 'tỷ VND', false, 'Giấy tờ có giá ngân hàng phát hành. Lấy từ bảng kỳ hạn, phải khớp tổng với bảng cân đối.', 'Hợp nhất', true),
  ('BANK_INTERBANK',         'scale', 60, false, 'Tiền gửi và vay các TCTD khác', 'tỷ VND', false, 'Lấy từ bảng kỳ hạn, phải khớp tổng với bảng cân đối.', 'Hợp nhất', true),
  ('BANK_CHARTER_CAPITAL',   'scale', 70, false, 'Vốn điều lệ', 'tỷ VND', false, 'Vốn điều lệ. Không dùng để suy số cổ phiếu thực tế.', 'Công ty mẹ', false),
  ('BANK_NII',               'results', 10, true,  'Thu nhập lãi thuần (NII)', 'tỷ VND', true, 'Thu nhập lãi và tương tự trừ chi phí lãi.', 'Hợp nhất', true),
  ('BANK_NONII',             'results', 20, true,  'Thu nhập ngoài lãi', 'tỷ VND', true, 'Tổng thu nhập hoạt động trừ NII. Lãi dịch vụ chỉ là một phần.', 'Hợp nhất', true),
  ('BANK_FEE_INCOME',        'results', 25, false, 'Lãi thuần từ dịch vụ', 'tỷ VND', true, 'Lãi thuần từ hoạt động dịch vụ. Không phải toàn bộ thu nhập ngoài lãi.', 'Hợp nhất', true),
  ('BANK_OPEX',              'results', 30, true,  'Chi phí hoạt động', 'tỷ VND', true, 'Chi phí hoạt động trong kỳ.', 'Hợp nhất', true),
  ('BANK_PPOP',              'results', 35, false, 'Lợi nhuận trước dự phòng (PPOP)', 'tỷ VND', true, 'Lợi nhuận thuần từ HĐKD trước chi phí dự phòng rủi ro tín dụng.', 'Hợp nhất', true),
  ('BANK_PROVISION_EXP',     'results', 40, true,  'Chi phí dự phòng rủi ro tín dụng', 'tỷ VND', true, 'Chi phí dự phòng ghi nhận trong kỳ (PPOP − chi phí dự phòng = LNTT).', 'Hợp nhất', true),
  ('BANK_PBT',               'results', 50, true,  'Lợi nhuận trước thuế', 'tỷ VND', true, 'Tổng lợi nhuận trước thuế.', 'Hợp nhất', true),
  ('BANK_NPAT_PARENT',       'results', 60, true,  'LNST thuộc cổ đông công ty mẹ', 'tỷ VND', true, 'Lợi nhuận sau thuế phân bổ cho cổ đông công ty mẹ.', 'Hợp nhất', true),
  ('BANK_GROUP2_RESEARCH',   'credit', 10, true,  'Nợ nhóm 2 / dư nợ', '%', false, 'Nợ nhóm 2 chia dư nợ nghiên cứu ×100. Không mặc định là tỷ lệ pháp lý.', 'Phạm vi nghiên cứu', true),
  ('BANK_NPL_RESEARCH',      'credit', 20, true,  'Nợ xấu (nhóm 3–5) / dư nợ', '%', false, '(Nhóm 3+4+5) chia dư nợ nghiên cứu ×100. Không mặc định là tỷ lệ nợ xấu pháp lý.', 'Phạm vi nghiên cứu', true),
  ('BANK_LLR',               'credit', 30, true,  'Dự phòng rủi ro cho vay (số dư)', 'tỷ VND', false, 'Số dư dự phòng rủi ro cho vay cuối kỳ.', 'Phạm vi nghiên cứu', true),
  ('BANK_COVERAGE_RESEARCH', 'credit', 40, true,  'Bao phủ nợ xấu', '%', false, 'Dự phòng chia (nhóm 3+4+5) ×100.', 'Phạm vi nghiên cứu', true),
  ('BANK_GROUP2_AMT',        'credit', 50, false, 'Nợ nhóm 2', 'tỷ VND', false, 'Số dư nợ cần chú ý.', 'Phạm vi nghiên cứu', true),
  ('BANK_GROUP3_AMT',        'credit', 60, false, 'Nợ nhóm 3', 'tỷ VND', false, 'Số dư nợ dưới tiêu chuẩn.', 'Phạm vi nghiên cứu', true),
  ('BANK_GROUP4_AMT',        'credit', 70, false, 'Nợ nhóm 4', 'tỷ VND', false, 'Số dư nợ nghi ngờ.', 'Phạm vi nghiên cứu', true),
  ('BANK_GROUP5_AMT',        'credit', 80, false, 'Nợ nhóm 5', 'tỷ VND', false, 'Số dư nợ có khả năng mất vốn.', 'Phạm vi nghiên cứu', true),
  ('BANK_RE_LOANS',          'credit', 90, false, 'Cho vay kinh doanh bất động sản', 'tỷ VND', false, 'Dư nợ ngành kinh doanh bất động sản theo thuyết minh phân ngành.', 'Hợp nhất', true),
  ('BANK_RE_LOANS_SHARE',    'credit', 95, false, 'Tỷ trọng cho vay kinh doanh BĐS', '%', false, 'Theo thuyết minh phân ngành.', 'Hợp nhất', true),
  ('BANK_ROE',               'efficiency', 10, true,  'ROE công bố', '%', true, 'ROE năm do ngân hàng công bố. Không nối với ROE TTM của bên thứ ba.', 'Hợp nhất', false),
  ('BANK_ROE_TTM',           'efficiency', 15, false, 'ROE 4 quý gần nhất (bên thứ ba)', '%', true, 'ROE TTM theo công ty chứng khoán; khác định nghĩa với ROE công bố.', 'Bên thứ ba', false),
  ('BANK_NIM',               'efficiency', 20, true,  'NIM', '%', true, 'Biên lãi thuần. Chỉ ghi khi có số công bố hoặc đủ mẫu số và định nghĩa.', 'Hợp nhất', true),
  ('BANK_CASA',              'efficiency', 30, true,  'CASA', '%', false, 'Tỷ lệ tiền gửi không kỳ hạn trên tổng tiền gửi khách hàng.', 'Hợp nhất', true),
  ('BANK_CAR_CONSOL',        'efficiency', 40, true,  'CAR hợp nhất', '%', false, 'Hệ số an toàn vốn hợp nhất theo quy định. Phạm vi pháp lý cần xác minh.', 'Theo quy định an toàn vốn', false),
  ('BANK_CAR_CURRENT',       'efficiency', 45, false, 'CAR kỳ hiện hành', '%', false, 'CAR tại kỳ gần nhất.', 'Theo quy định an toàn vốn', false),
  ('BANK_EPS',               'efficiency', 50, true,  'EPS cơ bản', 'VND', true, 'Lãi cơ bản trên cổ phiếu theo BCTC.', 'Hợp nhất', true),
  ('BANK_LDR_PROXY',         'efficiency', 60, false, 'Dư nợ / tiền gửi (proxy)', '%', false, 'Dư nợ nghiên cứu chia tiền gửi khách hàng. Không phải LDR pháp lý.', 'Proxy', false);

alter table invstock.lib_metric_defs enable row level security;
alter table invstock.lib_observations enable row level security;
alter table invstock.lib_observation_log enable row level security;
revoke all on invstock.lib_metric_defs, invstock.lib_observations, invstock.lib_observation_log from public, anon, authenticated;
grant select, insert, update on invstock.lib_metric_defs, invstock.lib_observations, invstock.lib_observation_log to service_role;
grant usage on sequence invstock.lib_observation_log_log_id_seq to service_role;
revoke all on function invstock.lib_observation_audit() from public, anon, authenticated;

commit;
