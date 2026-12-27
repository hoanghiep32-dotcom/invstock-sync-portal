-- reg_51 (27/12/2026, lệnh Founder 18 mục B, tin cmsg_016tfZrLx9ezjKtULUQ4yNeuE6k6pDm1Ey1fiEQAaV2rFf): lô bổ sung EPS EPS_SUPPLEMENT_Q3_2026_v001.
-- 1 dòng: NVL CORP_EPS_BASIC 9T/2026 = 1.245 VND/cp, tái lập từ TM 29(a) trang PDF 80 của doc 8 (SHA-256 cc2dcc03…):
--   2.988.780.736.353 / 2.401.260.150 = 1.244,67 → 1.245; vốn tăng là phát hành mới (Founder xác nhận trong lệnh 18), không điều chỉnh hồi tố.
-- PNJ 2 dòng EPS (lô PNJ_FS_Q3_2026_HOSE_v002) không tái lập được nên giữ HOLD, không đưa vào lô (lý do ở báo cáo bước 18).
-- Dòng HOLD cũ NVL_FS_Q3_2026_HOSE_v001-11/-12 giữ nguyên trong stage. Doc 8 đã 'applied' nên không đổi trạng thái tài liệu.
-- Đăng ký lô (mã băm bản 2), gắn doc 8. Không duyệt, không áp. W1: 268 -> 269. B35-07 giữ nguyên.
-- Quay lại: 20261227_reg_51_eps_supplement_stage_down.sql.
set search_path = invstock, public, extensions;
do $do$
declare
  rows_text text := $rows$[{"ticker": "NVL", "metric_id": "CORP_EPS_BASIC", "period_type": "YTD", "period_start": "2026-01-01", "period_end": "2026-09-30", "scope": "consolidated", "value": 1245, "unit": "VND/cp", "dims": {"measurement_basis": "AS_REPORTED", "consolidation_basis": "AS_REPORTED_PERIMETER", "eps_basis": "BASIC_AS_REPORTED", "share_adjustment_basis": "TM 29(a) trang PDF 80 (trang in 74): lợi nhuận sau thuế phân bổ cho cổ đông phổ thông của công ty mẹ 9 tháng 2026 2.988.780.736.353 VND / số cổ phiếu phổ thông bình quân gia quyền 2.401.260.150 = 1.244,67, làm tròn 1.245 VND/cp, khớp B02. Vốn góp tăng trong kỳ là phát hành mới, không phải cổ phiếu thưởng (Founder xác nhận trong lệnh 18 ngày 27/12/2026), nên không cần điều chỉnh hồi tố mẫu số"}, "nature": "REPORTED", "origin": "issuer", "status": "candidate", "source_vintage": "EPS_SUPPLEMENT_Q3_2026_v001", "source_disclosed_on": "2026-11-02", "source_locator": "BCTC hợp nhất Q3/2026 NVL, bản HOSE tin 2510488, SHA-256 cc2dcc034e68f707…, trang PDF 13 (trang in 7), B02a-DN/HN, mã số 70 «Lãi cơ bản trên cổ phiếu», cột Kỳ kế toán kết thúc ngày 30/09/2026: 1.245 VND/cp. Tái lập từ TM 29(a) trang PDF 80: 2.988.780.736.353 / 2.401.260.150 = 1.244,67 → 1.245. Bổ sung cho dòng HOLD NVL_FS_Q3_2026_HOSE_v001-12 (dòng đó giữ nguyên trong stage); EPS quý NVL (dòng -11) vẫn HOLD vì không có mẫu số quý", "source_obs_id": "EPS_SUPPLEMENT_Q3_2026_v001-01"}]$rows$;
  rows jsonb := rows_text::jsonb;
  res jsonb; reg jsonb; v jsonb; d text; dd lib_fs_documents;
  anchor text := $a$and action = 'stage_corp_w1_source_series')) = 268,$a$;
begin
  if encode(digest(convert_to(rows_text,'UTF8'),'sha256'),'hex') <> '444591054d5112c55298875334222d5fd247b3419b8c6500ea6363c9d16522cd' then raise exception 'reg_51: tệp dòng trích khác bản đã commit, dừng'; end if;
  select * into dd from lib_fs_documents where doc_id = 8;
  if not found or dd.pdf_sha256 <> 'cc2dcc034e68f707bbe519d24736aa4ba1d43780725a8a5afb16c1628d93d2e3' or dd.ticker <> 'NVL' or dd.hose_news_id <> 2510488 then raise exception 'reg_51: doc 8 không đúng bản NVL, dừng'; end if;
  if (select verification from lib_entities where entity_id = 'ENT_NVL') <> 'source_checked' then raise exception 'reg_51: ENT_NVL chưa xác minh, dừng'; end if;
  if exists (select 1 from lib_write_batches where batch_key = 'EPS_SUPPLEMENT_Q3_2026_v001') then raise exception 'reg_51: lô EPS_SUPPLEMENT_Q3_2026_v001 đã có, dừng'; end if;
  if exists (select 1 from jsonb_array_elements(rows) e where e->>'ticker' <> 'NVL' or e->>'source_vintage' <> 'EPS_SUPPLEMENT_Q3_2026_v001' or e->>'metric_id' <> 'CORP_EPS_BASIC') then raise exception 'reg_51: dòng sai mã, lô hoặc chỉ tiêu, dừng'; end if;
  if (select count(*) from lib_observations_stage where stage_batch = 'NVL_FS_Q3_2026_HOSE_v001' and metric_id = 'CORP_EPS_BASIC') <> 2 then raise exception 'reg_51: dòng EPS NVL cũ trong stage không đủ 2, dừng'; end if;
  v := lib_registry_validate_obs(rows->0);
  if v->>'status' <> 'valid' then raise exception 'reg_51: dòng EPS NVL không hợp lệ: %', v; end if;

  res := lib_registry_stage_batch('EPS_SUPPLEMENT_Q3_2026_v001', rows, encode(digest(convert_to(rows::text,'UTF8'),'sha256'),'hex'), true);
  if (res->>'inserted')::int + (res->>'idempotent')::int <> 1 then raise exception 'reg_51: stage không đủ 1 dòng: %', res; end if;
  reg := lib_write_batch_register('EPS_SUPPLEMENT_Q3_2026_v001', 'Lô bổ sung EPS lệnh 18: NVL 9T/2026 tái lập từ TM 29(a) doc 8 (HOSE tin 2510488)', 8);

  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_51: không thấy đúng một mốc W1 268, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = 269,$b$);

  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', 'EPS_SUPPLEMENT_Q3_2026_v001', 'stage_eps_supplement', null, jsonb_build_object('w1_stage_outside_registered', 268),
    jsonb_build_object('w1_stage_outside_registered', 269, 'doc_id', 8, 'rows_file_sha256', '444591054d5112c55298875334222d5fd247b3419b8c6500ea6363c9d16522cd', 'validate', v, 'stage_result', res, 'register', reg,
      'reproduction', jsonb_build_object('numerator_vnd', 2988780736353, 'weighted_shares', 2401260150, 'eps_exact', 1244.67, 'eps_reported', 1245, 'note', 'TM 29(a) trang PDF 80'),
      'pnj_not_included', 'PNJ_FS_Q3_2026_HOSE_v002 EPS Q và YTD giữ HOLD: BCTC quý không có thuyết minh EPS, mẫu số suy ra không khớp số cổ phiếu sau thưởng hay bình quân theo thời gian',
      'founder_ref', 'cmsg_016tfZrLx9ezjKtULUQ4yNeuE6k6pDm1Ey1fiEQAaV2rFf'));
end $do$;
