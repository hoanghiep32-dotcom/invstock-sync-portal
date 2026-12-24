-- reg_40 (24/12/2026, lệnh Founder bước 11, tin cmsg_016tfZrLx9ezjKtULUQ4yNeuPryUx3PSzu7HYq6UmLa2Uj).
-- 1) Gói quy tắc BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001 (Cloud 2/00_DATA_INTERFACE; JSON sha 0ee107df…, MANIFEST sha af41bb51…, bản đọc .md sha 7c38a91f…,
--    bản cha Registry v005 6d99f13b…) lưu vào bảng mới lib_registry_scope_rules ở trạng thái 'staged', đúng allowed_action STAGE_SCOPE_RULES_ONLY.
--    Không đổi Registry, không bật chỉ tiêu nào, không đổi quy tắc kiểm. Nội dung .md (có đường dẫn nội bộ) không đưa vào repo, chỉ lưu mã băm.
-- 2) Lô TCB_FS_Q3_2026_HOSE_SCOPE_v001: 9 dòng TCB tại 30/09/2026 từ BCTC hợp nhất Q3/2026 bản HOSE (doc 6, SHA-256 fd82d64d…):
--    BANK_LOANS_RESEARCH 813.733,754 tỷ (TM 9.1 tổng nhóm 1–5, OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK), BANK_GROUP2..5_AMT,
--    BANK_NPL_RESEARCH, BANK_GROUP2_RESEARCH, BANK_CASA (hẹp), BANK_COVERAGE_RESEARCH (CALCULATED_MATCHED, tử số 11.826.204 triệu).
--    Trang HOSE: TM 9.1 = PDF 47, TM 10 = PDF 49, TM 18 = PDF 58 (bản Techcombank tự đăng: 45, 47, 56).
--    Tệp dòng: docs/registry/2026-12-24_TCB_FS_Q3_2026_HOSE_SCOPE_ROWS_v001.json (scripts/registry/gen_tcb_fs_q3_2026_hose_scope_v001.py).
--    Chỉ stage + đăng ký lô (mã băm bản 2). Không duyệt, không áp, không ghi kho chính. BANK_LLR giữ nguyên. Không chạm MBB.
-- Tự kiểm W1 INVARIANTS 153 -> 162. Quay lại: 20261224_reg_40_tcb_scope_rules_stage_down.sql.
set search_path = invstock, public, extensions;
create table if not exists lib_registry_scope_rules (
  scope_rules_id bigserial primary key,
  package_id text not null,
  version int not null,
  status text not null default 'staged' check (status in ('staged', 'superseded')),
  allowed_action text not null check (allowed_action = 'STAGE_SCOPE_RULES_ONLY'),
  rules_sha256 text not null check (rules_sha256 ~ '^[0-9a-f]{64}$'),
  manifest_sha256 text not null check (manifest_sha256 ~ '^[0-9a-f]{64}$'),
  reader_md_sha256 text not null check (reader_md_sha256 ~ '^[0-9a-f]{64}$'),
  parent_registry_version int not null,
  parent_registry_sha256 text not null,
  metric_count int not null,
  metric_ids text[] not null,
  rules jsonb not null,
  manifest jsonb not null,
  source_note text,
  created_at timestamptz not null default now(),
  unique (package_id, rules_sha256)
);
create unique index if not exists lib_registry_scope_rules_one_live_version on lib_registry_scope_rules (package_id, version) where status <> 'superseded';
alter table lib_registry_scope_rules enable row level security;
revoke all on lib_registry_scope_rules from anon, authenticated;
grant select, insert, update on lib_registry_scope_rules to service_role;
grant usage, select on sequence lib_registry_scope_rules_scope_rules_id_seq to service_role;
do $do$
declare
  rules_text text := $rules${
  "kind": "INVSTOCK_BANK_MARGIN_SCOPE_RULES",
  "package_id": "BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001",
  "version": 1,
  "created_on_vn": "2026-12-24",
  "rules_date": "2026-12-23",
  "cloud2_convention_version": 3,
  "predecessor": {
    "file_name": "METRIC_REGISTRY_v005_2026-12-22.json",
    "bytes": 1596177,
    "sha256": "6d99f13be7360af1741d23e5741b08d6f02937667a3dbb5b70a0c5a1df6c57aa",
    "registry_version": 5,
    "path": "04_SYNC_REPORTS/METRIC_REGISTRY_v005_2026-12-22.json"
  },
  "source_rules": {
    "file_name": "BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001_20261223.md",
    "bytes": 12247,
    "sha256": "7c38a91fcb19a68e1ed4b344c81b809377e2ac8b258a5893f612aaba69789025"
  },
  "scope": "BANK_CONSOLIDATED_SCOPE_RULES_ONLY",
  "activate_on_import": false,
  "production_import_allowed": false,
  "formula_exec_allowed": false,
  "publication_allowed": false,
  "allowed_action": "STAGE_SCOPE_RULES_ONLY",
  "on_unknown_schema_or_parent_mismatch": "HOLD",
  "on_duplicate_same_hash": "NO_OP",
  "on_same_version_different_hash": "HOLD",
  "metric_count": 15,
  "observations": [],
  "registry_changes": [],
  "policy": {
    "period_type": "POINT",
    "period_start": null,
    "scope": "consolidated",
    "same_period_end_required": true,
    "scope_labels": "Nhãn TCB và MBB minh họa ngày 30/09/2026. Xác định lại từng kỳ từ bảng nguồn. Kết hợp với measurement_basis theo bản chất số liệu. Không gán nhãn theo tên ngân hàng.",
    "roles": {
      "ratio": "Tỷ lệ cần áp dụng quy tắc",
      "input": "Số dư đầu vào",
      "reference_only": "Chỉ đối chiếu, giữ nguyên trạng thái và định nghĩa."
    },
    "notation": "Với số dư, numerator chỉ dòng nguồn và denominator bằng null vì không chia. Các tên chữ thường là dòng nguồn hoặc biến tính nội bộ, không phải mã Registry mới. Công thức là mô tả nghiệp vụ.",
    "evidence": [
      "source_url",
      "disclosed_on",
      "pdf_page",
      "row",
      "raw_value",
      "raw_unit",
      "consolidation_scope",
      "report_version",
      "period_end",
      "numerator",
      "denominator",
      "exclusions",
      "calculation_lineage"
    ],
    "scale": "Đồng nhất đơn vị khi chia. Ví dụ gốc theo triệu VND, số dư tỷ VND bằng số triệu chia 1.000. Tỷ lệ theo %, tính trên số gốc và chỉ làm tròn khi hiển thị.",
    "missing": "null kèm lý do trong bước kiểm tra. Không nhập quan sát thiếu số. HOLD riêng phần lệch phạm vi, giữ nguyên nguồn và trạng thái đã duyệt.",
    "change": "Khi nguồn đổi, giữ cả hai phiên bản, đánh dấu thay đổi phạm vi. Không sửa hồi tố, không đổi ưu tiên, Registry, FV, MOS, bảng điểm hoặc trạng thái website."
  },
  "metrics": [
    {
      "metric_id": "BANK_NPL_RESEARCH",
      "scope_label": "Tổng nhóm 1–5 trước dự phòng trong bảng chất lượng nợ.",
      "allowed_nature_v005": [
        "CALCULATED"
      ],
      "name_vi": "Nợ xấu (nhóm 3–5) / dư nợ",
      "role": "ratio",
      "status_v005": "active",
      "unit": "%",
      "period_type": "POINT",
      "scope": "consolidated",
      "source_table": "quality",
      "formula": "100 * (BANK_GROUP3_AMT + BANK_GROUP4_AMT + BANK_GROUP5_AMT) / BANK_LOANS_RESEARCH",
      "numerator": "BANK_GROUP3_AMT + BANK_GROUP4_AMT + BANK_GROUP5_AMT",
      "denominator": "BANK_LOANS_RESEARCH",
      "exclusions": [
        "Không đưa phần sau tổng phân loại vào năm nhóm. Khoản trong một nhóm chỉ tính một lần. Không tự xếp vào nhóm 1.",
        "Không dùng dư nợ ròng hay tự thế BANK_CUSTOMER_LOANS."
      ],
      "scope_labels": {
        "TCB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "loan_book_basis": "OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK",
          "loan_book_definition": "TM9.1, tổng nhóm 1–5, loại ký quỹ và ứng trước"
        },
        "MBB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "loan_book_basis": "CUSTOMER_PLUS_MARGIN_ADVANCES",
          "loan_book_definition": "TM III.5, tổng nhóm 1–5 gồm ký quỹ và ứng trước MBS trong nhóm 1, tính một lần."
        }
      },
      "measurement_basis_by_nature": {
        "CALCULATED": [
          "CALCULATED_MATCHED"
        ]
      },
      "missing_policy": {
        "value": null,
        "reason_required": true,
        "impute_zero": false,
        "when": "Thiếu đầu vào hoặc mẫu số không dương.",
        "handling": "HOLD nếu năm nhóm lệch tổng hoặc khác phạm vi."
      }
    },
    {
      "metric_id": "BANK_GROUP2_RESEARCH",
      "scope_label": "Tổng nhóm 1–5 trước dự phòng trong bảng chất lượng nợ.",
      "allowed_nature_v005": [
        "CALCULATED"
      ],
      "name_vi": "Nợ nhóm 2 / dư nợ",
      "role": "ratio",
      "status_v005": "active",
      "unit": "%",
      "period_type": "POINT",
      "scope": "consolidated",
      "source_table": "quality",
      "formula": "100 * BANK_GROUP2_AMT / BANK_LOANS_RESEARCH",
      "numerator": "BANK_GROUP2_AMT",
      "denominator": "BANK_LOANS_RESEARCH",
      "exclusions": [
        "Không đưa phần sau tổng phân loại vào năm nhóm. Khoản trong một nhóm chỉ tính một lần. Không tự xếp vào nhóm 1.",
        "Không dùng dư nợ ròng hay tự thế BANK_CUSTOMER_LOANS."
      ],
      "scope_labels": {
        "TCB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "loan_book_basis": "OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK",
          "loan_book_definition": "TM9.1, tổng nhóm 1–5, loại ký quỹ và ứng trước"
        },
        "MBB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "loan_book_basis": "CUSTOMER_PLUS_MARGIN_ADVANCES",
          "loan_book_definition": "TM III.5, tổng nhóm 1–5 gồm ký quỹ và ứng trước MBS trong nhóm 1, tính một lần."
        }
      },
      "measurement_basis_by_nature": {
        "CALCULATED": [
          "CALCULATED_MATCHED"
        ]
      },
      "missing_policy": {
        "value": null,
        "reason_required": true,
        "impute_zero": false,
        "when": "Thiếu đầu vào hoặc mẫu số không dương.",
        "handling": "HOLD nếu năm nhóm lệch tổng hoặc khác phạm vi."
      }
    },
    {
      "metric_id": "BANK_COVERAGE_RESEARCH",
      "scope_label": "Dự phòng chung và cụ thể cuối kỳ cùng danh mục với nợ xấu.",
      "allowed_nature_v005": [
        "CALCULATED"
      ],
      "name_vi": "Bao phủ nợ xấu",
      "role": "ratio",
      "status_v005": "active",
      "unit": "%",
      "period_type": "POINT",
      "scope": "consolidated",
      "source_table": "provisions",
      "formula": "100 * matched_provisions / (BANK_GROUP3_AMT + BANK_GROUP4_AMT + BANK_GROUP5_AMT)",
      "numerator": "matched_provisions",
      "denominator": "BANK_GROUP3_AMT + BANK_GROUP4_AMT + BANK_GROUP5_AMT",
      "exclusions": [
        "Loại chi phí trích lập trong kỳ và dự phòng chứng khoán đầu tư. Giữ số báo cáo riêng với phần điều chỉnh phạm vi.",
        "Tử số loại dự phòng riêng ngoài danh mục đúng một lần. Mẫu số chỉ gồm nhóm 3–5, kể cả ký quỹ đã được xếp vào các nhóm này. Không cộng ký quỹ riêng."
      ],
      "scope_labels": {
        "TCB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "loan_book_basis": "OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK",
          "loan_book_definition": "TM9.1, tổng nhóm 1–5, loại ký quỹ và ứng trước"
        },
        "MBB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "loan_book_basis": "CUSTOMER_PLUS_MARGIN_ADVANCES",
          "loan_book_definition": "TM III.5, tổng nhóm 1–5 gồm ký quỹ và ứng trước MBS trong nhóm 1, tính một lần."
        }
      },
      "measurement_basis_by_nature": {
        "CALCULATED": [
          "CALCULATED_MATCHED"
        ]
      },
      "missing_policy": {
        "value": null,
        "reason_required": true,
        "impute_zero": false,
        "when": "Thiếu đầu vào hoặc mẫu số không dương.",
        "handling": "HOLD nếu năm nhóm lệch tổng hoặc khác phạm vi. Nợ xấu bằng 0 thì tỷ lệ không xác định. HOLD phép ghép mới khi chưa xác minh dự phòng cùng phạm vi. Giữ quan sát đã duyệt."
      },
      "matched_provisions": "Độ lớn dương của dự phòng chung và cụ thể cuối kỳ cùng tập nợ. Đối chiếu BANK_LLR với các thành phần và phần loại trừ. Không gán kết quả điều chỉnh là REPORTED.",
      "join_policy": {
        "TCB": "TM10. Đối chiếu 6.062.872 + 5.763.332 = 11.832.114 − 5.910. Nếu bộ kiểm đòi số công bố khớp sẵn, HOLD và báo website.",
        "MBB": "84,67% chỉ đối chiếu. HOLD ghép tự động mới đến khi có căn cứ dự phòng chung MBS hoặc xác nhận của MB về cách ghép. Không trừ hay gán 0 cho phần MBS. Giữ nguyên số, nguồn và trạng thái đã duyệt."
      }
    },
    {
      "metric_id": "BANK_CASA",
      "scope_label": "Toàn bộ tiền gửi khách hàng công bố, gồm ký quỹ thuộc tổng.",
      "allowed_nature_v005": [
        "REPORTED",
        "CALCULATED"
      ],
      "name_vi": "CASA",
      "role": "ratio",
      "status_v005": "active",
      "unit": "%",
      "period_type": "POINT",
      "scope": "consolidated",
      "source_table": "deposits",
      "formula": "100 * demand_deposits / BANK_DEPOSITS",
      "numerator": "demand_deposits",
      "denominator": "BANK_DEPOSITS",
      "exclusions": [
        "Giữ ký quỹ đã nằm trong tổng. Không cộng khoản ngoài tổng, không bù trừ cho vay ký quỹ và không mặc định mọi ký quỹ là chứng khoán.",
        "Tử số loại ký quỹ và vốn chuyên dùng nếu nguồn tách riêng. Không nối CASA rộng."
      ],
      "scope_labels": {
        "TCB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "deposit_basis": "NARROW_CUSTOMER_DEMAND_DEPOSITS"
        },
        "MBB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "deposit_basis": "NARROW_CUSTOMER_DEMAND_DEPOSITS"
        }
      },
      "measurement_basis_by_nature": {
        "REPORTED": [
          "AS_REPORTED"
        ],
        "CALCULATED": [
          "CALCULATED_MATCHED"
        ]
      },
      "missing_policy": {
        "value": null,
        "reason_required": true,
        "impute_zero": false,
        "when": "Thiếu đầu vào hoặc mẫu số không dương.",
        "handling": "Thiếu dòng không kỳ hạn hoặc không rõ phạm vi thì không thay bằng CASA rộng. Chỉ nhận số công bố khi khớp định nghĩa hẹp."
      }
    },
    {
      "metric_id": "BANK_RE_LOANS_SHARE",
      "scope_label": "Phạm vi dòng 100% trong bảng phân ngành.",
      "allowed_nature_v005": [
        "REPORTED",
        "CALCULATED"
      ],
      "name_vi": "Tỷ trọng cho vay kinh doanh BĐS",
      "role": "ratio",
      "status_v005": "active",
      "unit": "%",
      "period_type": "POINT",
      "scope": "consolidated",
      "source_table": "industry",
      "formula": "100 * BANK_RE_LOANS / industry_total_100",
      "numerator": "BANK_RE_LOANS",
      "denominator": "industry_total_100",
      "exclusions": [
        "Không cộng xây dựng, mua nhà cá nhân hay mọi khoản vay có tài sản bảo đảm là bất động sản. Không tự thay tổng ngành bằng dư nợ khác.",
        "MBB loại MBS để so sánh ngang hàng chỉ là phép phân tích bổ sung."
      ],
      "scope_labels": {
        "TCB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "industry_basis": "REAL_ESTATE_BUSINESS_AS_CLASSIFIED",
          "loan_book_definition": "TM9.3, 100% gồm khách hàng cá nhân, không gồm ký quỹ và ứng trước sau dòng 100%."
        },
        "MBB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "industry_basis": "REAL_ESTATE_BUSINESS_AS_CLASSIFIED",
          "loan_book_definition": "TM III.5, 100% gồm 98,70% trước MBS và 1,30% MBS."
        }
      },
      "measurement_basis_by_nature": {
        "REPORTED": [
          "AS_REPORTED"
        ],
        "CALCULATED": [
          "CALCULATED_MATCHED"
        ]
      },
      "missing_policy": {
        "value": null,
        "reason_required": true,
        "impute_zero": false,
        "when": "Thiếu đầu vào hoặc mẫu số không dương.",
        "handling": "HOLD nếu không rõ dòng 100% hoặc tỷ lệ in lệch sau làm tròn. Giữ tỷ lệ công bố khi khớp ở độ chính xác công bố. Nếu tự tính, lưu riêng phép tính và đầu vào."
      },
      "comparison_note": "Ghi rõ khác phạm vi khi so sánh. MBB 14,14% loại MBS không thay 13,95% và không tạo quan sát ưu tiên."
    },
    {
      "metric_id": "BANK_LOANS_RESEARCH",
      "scope_label": "Tổng nhóm 1–5 trước dự phòng trong bảng chất lượng nợ.",
      "allowed_nature_v005": [
        "REPORTED",
        "CALCULATED"
      ],
      "name_vi": "Dư nợ nghiên cứu (gồm margin/ứng trước MBS)",
      "role": "input",
      "status_v005": "active",
      "unit": "tỷ VND",
      "period_type": "POINT",
      "scope": "consolidated",
      "source_table": "quality",
      "formula": "Đọc tổng phân loại trước dự phòng. Đối chiếu group1 + BANK_GROUP2_AMT + BANK_GROUP3_AMT + BANK_GROUP4_AMT + BANK_GROUP5_AMT = classified_total. Lưu phép cộng riêng nếu tự tính.",
      "numerator": "classified_total",
      "denominator": null,
      "exclusions": [
        "Không đưa phần sau tổng phân loại vào năm nhóm. Khoản trong một nhóm chỉ tính một lần. Không tự xếp vào nhóm 1.",
        "Loại dư nợ sau dự phòng và tổng bảng kỳ hạn thay thế."
      ],
      "scope_labels": {
        "TCB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "loan_book_basis": "OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK",
          "loan_book_definition": "TM9.1, tổng nhóm 1–5, loại ký quỹ và ứng trước"
        },
        "MBB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "loan_book_basis": "CUSTOMER_PLUS_MARGIN_ADVANCES",
          "loan_book_definition": "TM III.5, tổng nhóm 1–5 gồm ký quỹ và ứng trước MBS trong nhóm 1, tính một lần."
        }
      },
      "measurement_basis_by_nature": {
        "REPORTED": [
          "AS_REPORTED"
        ],
        "CALCULATED": [
          "CALCULATED_MATCHED"
        ]
      },
      "missing_policy": {
        "value": null,
        "reason_required": true,
        "impute_zero": false,
        "when": "Thiếu đầu vào.",
        "handling": "HOLD nếu năm nhóm lệch tổng hoặc khác phạm vi. Thiếu nhóm hoặc thiếu căn cứ về tổng thì không tự bù chênh lệch."
      }
    },
    {
      "metric_id": "BANK_GROUP2_AMT",
      "scope_label": "Tổng nhóm 1–5 trước dự phòng trong bảng chất lượng nợ.",
      "allowed_nature_v005": [
        "REPORTED"
      ],
      "name_vi": "Nợ nhóm 2",
      "role": "input",
      "status_v005": "active",
      "unit": "tỷ VND",
      "period_type": "POINT",
      "scope": "consolidated",
      "source_table": "quality",
      "formula": "Lấy trực tiếp từ nguồn",
      "numerator": "group2",
      "denominator": null,
      "exclusions": [
        "Không đưa phần sau tổng phân loại vào năm nhóm. Khoản trong một nhóm chỉ tính một lần. Không tự xếp vào nhóm 1.",
        "Không dùng tỷ lệ phần trăm thay số dư."
      ],
      "scope_labels": {
        "TCB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "loan_book_basis": "OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK",
          "loan_book_definition": "TM9.1, tổng nhóm 1–5, loại ký quỹ và ứng trước",
          "classification_basis": "TM9.1 · Phân tích chất lượng nợ cho vay"
        },
        "MBB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "loan_book_basis": "CUSTOMER_PLUS_MARGIN_ADVANCES",
          "loan_book_definition": "TM III.5, tổng nhóm 1–5 gồm ký quỹ và ứng trước MBS trong nhóm 1, tính một lần.",
          "classification_basis": "TM III.5 · Phân tích chất lượng nợ cho vay"
        }
      },
      "measurement_basis_by_nature": {
        "REPORTED": [
          "AS_REPORTED"
        ]
      },
      "missing_policy": {
        "value": null,
        "reason_required": true,
        "impute_zero": false,
        "when": "Thiếu đầu vào.",
        "handling": "Không suy ngược số dư từ tỷ lệ hoặc phần dư. HOLD nếu năm nhóm lệch tổng hoặc khác phạm vi. Giữ dòng nguồn riêng."
      }
    },
    {
      "metric_id": "BANK_GROUP3_AMT",
      "scope_label": "Tổng nhóm 1–5 trước dự phòng trong bảng chất lượng nợ.",
      "allowed_nature_v005": [
        "REPORTED"
      ],
      "name_vi": "Nợ nhóm 3",
      "role": "input",
      "status_v005": "active",
      "unit": "tỷ VND",
      "period_type": "POINT",
      "scope": "consolidated",
      "source_table": "quality",
      "formula": "Lấy trực tiếp từ nguồn",
      "numerator": "group3",
      "denominator": null,
      "exclusions": [
        "Không đưa phần sau tổng phân loại vào năm nhóm. Khoản trong một nhóm chỉ tính một lần. Không tự xếp vào nhóm 1.",
        "Không dùng tỷ lệ phần trăm thay số dư."
      ],
      "scope_labels": {
        "TCB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "loan_book_basis": "OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK",
          "loan_book_definition": "TM9.1, tổng nhóm 1–5, loại ký quỹ và ứng trước",
          "classification_basis": "TM9.1 · Phân tích chất lượng nợ cho vay"
        },
        "MBB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "loan_book_basis": "CUSTOMER_PLUS_MARGIN_ADVANCES",
          "loan_book_definition": "TM III.5, tổng nhóm 1–5 gồm ký quỹ và ứng trước MBS trong nhóm 1, tính một lần.",
          "classification_basis": "TM III.5 · Phân tích chất lượng nợ cho vay"
        }
      },
      "measurement_basis_by_nature": {
        "REPORTED": [
          "AS_REPORTED"
        ]
      },
      "missing_policy": {
        "value": null,
        "reason_required": true,
        "impute_zero": false,
        "when": "Thiếu đầu vào.",
        "handling": "Không suy ngược số dư từ tỷ lệ hoặc phần dư. HOLD nếu năm nhóm lệch tổng hoặc khác phạm vi. Giữ dòng nguồn riêng."
      }
    },
    {
      "metric_id": "BANK_GROUP4_AMT",
      "scope_label": "Tổng nhóm 1–5 trước dự phòng trong bảng chất lượng nợ.",
      "allowed_nature_v005": [
        "REPORTED"
      ],
      "name_vi": "Nợ nhóm 4",
      "role": "input",
      "status_v005": "active",
      "unit": "tỷ VND",
      "period_type": "POINT",
      "scope": "consolidated",
      "source_table": "quality",
      "formula": "Lấy trực tiếp từ nguồn",
      "numerator": "group4",
      "denominator": null,
      "exclusions": [
        "Không đưa phần sau tổng phân loại vào năm nhóm. Khoản trong một nhóm chỉ tính một lần. Không tự xếp vào nhóm 1.",
        "Không dùng tỷ lệ phần trăm thay số dư."
      ],
      "scope_labels": {
        "TCB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "loan_book_basis": "OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK",
          "loan_book_definition": "TM9.1, tổng nhóm 1–5, loại ký quỹ và ứng trước",
          "classification_basis": "TM9.1 · Phân tích chất lượng nợ cho vay"
        },
        "MBB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "loan_book_basis": "CUSTOMER_PLUS_MARGIN_ADVANCES",
          "loan_book_definition": "TM III.5, tổng nhóm 1–5 gồm ký quỹ và ứng trước MBS trong nhóm 1, tính một lần.",
          "classification_basis": "TM III.5 · Phân tích chất lượng nợ cho vay"
        }
      },
      "measurement_basis_by_nature": {
        "REPORTED": [
          "AS_REPORTED"
        ]
      },
      "missing_policy": {
        "value": null,
        "reason_required": true,
        "impute_zero": false,
        "when": "Thiếu đầu vào.",
        "handling": "Không suy ngược số dư từ tỷ lệ hoặc phần dư. HOLD nếu năm nhóm lệch tổng hoặc khác phạm vi. Giữ dòng nguồn riêng."
      }
    },
    {
      "metric_id": "BANK_GROUP5_AMT",
      "scope_label": "Tổng nhóm 1–5 trước dự phòng trong bảng chất lượng nợ.",
      "allowed_nature_v005": [
        "REPORTED"
      ],
      "name_vi": "Nợ nhóm 5",
      "role": "input",
      "status_v005": "active",
      "unit": "tỷ VND",
      "period_type": "POINT",
      "scope": "consolidated",
      "source_table": "quality",
      "formula": "Lấy trực tiếp từ nguồn",
      "numerator": "group5",
      "denominator": null,
      "exclusions": [
        "Không đưa phần sau tổng phân loại vào năm nhóm. Khoản trong một nhóm chỉ tính một lần. Không tự xếp vào nhóm 1.",
        "Không dùng tỷ lệ phần trăm thay số dư."
      ],
      "scope_labels": {
        "TCB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "loan_book_basis": "OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK",
          "loan_book_definition": "TM9.1, tổng nhóm 1–5, loại ký quỹ và ứng trước",
          "classification_basis": "TM9.1 · Phân tích chất lượng nợ cho vay"
        },
        "MBB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "loan_book_basis": "CUSTOMER_PLUS_MARGIN_ADVANCES",
          "loan_book_definition": "TM III.5, tổng nhóm 1–5 gồm ký quỹ và ứng trước MBS trong nhóm 1, tính một lần.",
          "classification_basis": "TM III.5 · Phân tích chất lượng nợ cho vay"
        }
      },
      "measurement_basis_by_nature": {
        "REPORTED": [
          "AS_REPORTED"
        ]
      },
      "missing_policy": {
        "value": null,
        "reason_required": true,
        "impute_zero": false,
        "when": "Thiếu đầu vào.",
        "handling": "Không suy ngược số dư từ tỷ lệ hoặc phần dư. HOLD nếu năm nhóm lệch tổng hoặc khác phạm vi. Giữ dòng nguồn riêng."
      }
    },
    {
      "metric_id": "BANK_LLR",
      "scope_label": "Số dư dự phòng công bố theo thuyết minh, giữ nguyên phạm vi nguồn.",
      "allowed_nature_v005": [
        "REPORTED"
      ],
      "name_vi": "Dự phòng rủi ro cho vay (số dư)",
      "role": "input",
      "status_v005": "active",
      "unit": "tỷ VND",
      "period_type": "POINT",
      "scope": "consolidated",
      "source_table": "provisions",
      "formula": "abs(reported_provisions) · Giữ dấu nguồn và số dư công bố cuối kỳ.",
      "numerator": "reported_provisions",
      "denominator": null,
      "exclusions": [
        "Loại chi phí trích lập trong kỳ và dự phòng chứng khoán đầu tư. Giữ số báo cáo riêng với phần điều chỉnh phạm vi."
      ],
      "scope_labels": {
        "TCB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "loan_book_basis": "CUSTOMER_PLUS_MARGIN_ADVANCES",
          "loan_book_definition": "TM10, tổng công bố gồm dự phòng ký quỹ và ứng trước.",
          "provision_basis": "TM10, số dư cuối kỳ gồm cả 5.910 cho ký quỹ và ứng trước."
        },
        "MBB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "loan_book_basis": "OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK",
          "loan_book_definition": "TM III.6, dự phòng cho vay khách hàng. Chưa xác minh riêng phạm vi dự phòng chung MBS.",
          "provision_basis": "TM III.6, số dư chung và cụ thể cuối kỳ."
        }
      },
      "measurement_basis_by_nature": {
        "REPORTED": [
          "AS_REPORTED"
        ]
      },
      "missing_policy": {
        "value": null,
        "reason_required": true,
        "impute_zero": false,
        "when": "Thiếu đầu vào.",
        "handling": "Chỉ nhận REPORTED. Thiếu tách biệt cần thiết thì giữ số gốc đã xác minh và HOLD phép ghép bao phủ. Không điền số tự tính vào BANK_LLR."
      }
    },
    {
      "metric_id": "BANK_DEPOSITS",
      "scope_label": "Toàn bộ tiền gửi khách hàng công bố, gồm ký quỹ thuộc tổng.",
      "allowed_nature_v005": [
        "REPORTED"
      ],
      "name_vi": "Tiền gửi khách hàng",
      "role": "input",
      "status_v005": "active",
      "unit": "tỷ VND",
      "period_type": "POINT",
      "scope": "consolidated",
      "source_table": "deposits",
      "formula": "Lấy trực tiếp từ nguồn",
      "numerator": "customer_deposits",
      "denominator": null,
      "exclusions": [
        "Giữ ký quỹ đã nằm trong tổng. Không cộng khoản ngoài tổng, không bù trừ cho vay ký quỹ và không mặc định mọi ký quỹ là chứng khoán.",
        "Ngoài khoản mục tiền gửi khách hàng có vay liên ngân hàng, giấy tờ có giá và khoản ủy thác ngoài tổng."
      ],
      "scope_labels": {
        "TCB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER"
        },
        "MBB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER"
        }
      },
      "measurement_basis_by_nature": {
        "REPORTED": [
          "AS_REPORTED"
        ]
      },
      "missing_policy": {
        "value": null,
        "reason_required": true,
        "impute_zero": false,
        "when": "Thiếu đầu vào.",
        "handling": "Thiếu tổng công bố thì không suy ngược từ CASA. Thiếu tử số chỉ chặn phép tính CASA."
      }
    },
    {
      "metric_id": "BANK_RE_LOANS",
      "scope_label": "Phạm vi dòng 100% trong bảng phân ngành.",
      "allowed_nature_v005": [
        "REPORTED"
      ],
      "name_vi": "Cho vay kinh doanh bất động sản",
      "role": "input",
      "status_v005": "active",
      "unit": "tỷ VND",
      "period_type": "POINT",
      "scope": "consolidated",
      "source_table": "industry",
      "formula": "Lấy trực tiếp từ nguồn",
      "numerator": "real_estate_business",
      "denominator": null,
      "exclusions": [
        "Không cộng xây dựng, mua nhà cá nhân hay mọi khoản vay có tài sản bảo đảm là bất động sản. Không tự thay tổng ngành bằng dư nợ khác."
      ],
      "scope_labels": {
        "TCB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "industry_basis": "REAL_ESTATE_BUSINESS_AS_CLASSIFIED",
          "loan_book_definition": "TM9.3, 100% gồm khách hàng cá nhân, không gồm ký quỹ và ứng trước sau dòng 100%."
        },
        "MBB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "industry_basis": "REAL_ESTATE_BUSINESS_AS_CLASSIFIED",
          "loan_book_definition": "TM III.5, 100% gồm 98,70% trước MBS và 1,30% MBS."
        }
      },
      "measurement_basis_by_nature": {
        "REPORTED": [
          "AS_REPORTED"
        ]
      },
      "missing_policy": {
        "value": null,
        "reason_required": true,
        "impute_zero": false,
        "when": "Thiếu đầu vào.",
        "handling": "Không suy ngược từ tỷ lệ. Thiếu căn cứ về phạm vi thì HOLD phần bị ảnh hưởng."
      }
    },
    {
      "metric_id": "BANK_CUSTOMER_LOANS",
      "scope_label": "Cho vay khách hàng gộp trước dự phòng, loại ký quỹ và ứng trước.",
      "allowed_nature_v005": [
        "REPORTED"
      ],
      "name_vi": "Cho vay khách hàng",
      "role": "reference_only",
      "status_v005": "active",
      "unit": "tỷ VND",
      "period_type": "POINT",
      "scope": "consolidated",
      "source_table": "customer_loans",
      "formula": "Lấy trực tiếp từ nguồn",
      "numerator": "gross_customer_loans_ex_margin",
      "denominator": null,
      "exclusions": [
        "Loại ký quỹ và ứng trước của công ty chứng khoán. Không thế tự động vào mẫu số phân loại nợ hoặc ngành."
      ],
      "scope_labels": {
        "TCB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "loan_book_basis": "GROSS_CUSTOMER_LOANS_EX_MARGIN"
        },
        "MBB": {
          "consolidation_basis": "AS_REPORTED_PERIMETER",
          "loan_book_basis": "GROSS_CUSTOMER_LOANS_EX_MARGIN"
        }
      },
      "measurement_basis_by_nature": {
        "REPORTED": [
          "AS_REPORTED"
        ]
      },
      "missing_policy": {
        "value": null,
        "reason_required": true,
        "impute_zero": false,
        "when": "Thiếu đầu vào.",
        "handling": "Giữ riêng. Không suy số từ bảng khác."
      }
    },
    {
      "metric_id": "BANK_CASA_REPORTED",
      "scope_label": "CASA theo định nghĩa riêng của ngân hàng, giữ HOLD.",
      "allowed_nature_v005": [
        "REPORTED"
      ],
      "name_vi": "CASA theo công bố ngân hàng",
      "role": "reference_only",
      "status_v005": "hold",
      "unit": "%",
      "period_type": "POINT",
      "scope": "consolidated",
      "source_table": "published_casa",
      "formula": "Chỉ ghi theo công bố riêng khi đủ điều kiện. Giữ HOLD theo v005.",
      "numerator": "Theo định nghĩa do ngân hàng công bố",
      "denominator": "Theo định nghĩa do ngân hàng công bố",
      "exclusions": [
        "Không nối với BANK_CASA hoặc dùng để điền thiếu CASA hẹp."
      ],
      "scope_labels": {
        "TCB": {},
        "MBB": {}
      },
      "measurement_basis_by_nature": null,
      "missing_policy": {
        "value": null,
        "reason_required": true,
        "impute_zero": false,
        "when": "Thiếu đầu vào.",
        "handling": "HOLD. Chờ định nghĩa công bố có bằng chứng. Không tự mở trạng thái."
      },
      "measurement_note": "measurement_basis cần văn bản từ nguồn. Chưa gán nhãn thay thế."
    }
  ],
  "checks": {
    "purpose": "RECONCILIATION_ONLY",
    "period_end": "2026-09-30",
    "exchange": "HOSE",
    "report": "BCTC hợp nhất quý III/2026",
    "source_read_on": "2026-12-23",
    "amount_unit": "triệu VND",
    "ratio_unit": "%",
    "null_note": "TCB không tách riêng vốn chuyên dùng. MBB chưa xác minh riêng dự phòng chung MBS. Không coi null là 0.",
    "examples": {
      "TCB": {
        "disclosed_on": "2026-10-20",
        "report_url": "https://techcombank.com/content/dam/techcombank/public-site/documents/techcombank-vas-bao-cao-tai-chinh-hop-nhat-3q26-search.pdf#page=45",
        "disclosure_url": "https://staticfile.hsx.vn/Uploads/UploadDocuments/2505924/20261020%20-%20TCB%20-%20BCTC%20hop%20nhat%20Q3%20nam%202026%20%28VAS%29.pdf#page=2",
        "quality": {
          "pdf": "TM9 và 9.1 · 45",
          "group1": 795044933,
          "group2": 7640722,
          "group3": 3235156,
          "group4": 2462069,
          "group5": 5350874,
          "classified_total": 813733754,
          "margin_and_advances": 54739638,
          "included_in_group1": false,
          "gross_customer_loans_ex_margin": 813733754,
          "including_margin": 868473392
        },
        "provisions": {
          "pdf": "TM10 · 47",
          "reported_provisions": 11832114,
          "general_in_check": 6062872,
          "specific_in_check": 5763332,
          "margin_provision": 5910,
          "coverage_check_numerator": 11826204,
          "coverage_check_denominator": 11048099,
          "coverage_check_pct": 107.042886,
          "use": "CALCULATED_MATCHED_IF_GATE_ALLOWS"
        },
        "deposits": {
          "pdf": "TM18 · 56",
          "demand_deposits": 205336117,
          "term_deposits": 446227026,
          "special_purpose_separate": null,
          "margin_deposits": 9827052,
          "customer_deposits": 661390195
        },
        "industry": {
          "pdf": "TM9.3 · 46",
          "real_estate_business": 204383644,
          "industry_total_100": 813733754,
          "includes_margin": false,
          "printed_pct": 25.12
        },
        "expected_display_pct": {
          "BANK_NPL_RESEARCH": 1.36,
          "BANK_GROUP2_RESEARCH": 0.94,
          "BANK_COVERAGE_RESEARCH": 107.04,
          "BANK_CASA": 31.05,
          "BANK_RE_LOANS_SHARE": 25.12
        }
      },
      "MBB": {
        "disclosed_on": "2026-10-30",
        "report_url": "https://staticfile.hsx.vn/Uploads/UploadDocuments/2510179/20261030%20-%20MBB%20-%20Bao%20cao%20tai%20chinh%20hop%20nhat%20Q3.2026.pdf#page=31",
        "disclosure_url": "https://www.mbbank.com.vn/nha-dau-tu/thong-bao/bao-cao-tai-chinh-hop-nhat-va-rieng-le-quy-3-nam-2026",
        "quality": {
          "pdf": "TM III.5 · 31",
          "group1": 1249640585,
          "group2": 17013532,
          "group3": 7230947,
          "group4": 4778315,
          "group5": 9465064,
          "classified_total": 1288128443,
          "margin_and_advances": 16695619,
          "included_in_group1": true,
          "gross_customer_loans_ex_margin": 1271432824,
          "including_margin": 1288128443
        },
        "provisions": {
          "pdf": "TM III.6 · 34",
          "reported_provisions": 18181887,
          "general_in_check": 9605732,
          "specific_in_check": 8576155,
          "margin_provision": null,
          "coverage_check_numerator": 18181887,
          "coverage_check_denominator": 21474326,
          "coverage_check_pct": 84.668022,
          "use": "RECONCILIATION_ONLY_HOLD_NEW_JOIN",
          "investor_url": "https://webcdn.mbbank.com.vn/public/media/f8351bdb-f49a-41ee-88d7-fc627d6a6cb2.pdf#page=18",
          "consolidated_rounded_pct": 85,
          "exclude_standalone_pct": 87,
          "policy_pages": "14–16"
        },
        "deposits": {
          "pdf": "TM III.17 · 43",
          "demand_deposits": 326388841,
          "term_deposits": 653687908,
          "special_purpose_separate": 2334463,
          "margin_deposits": 11576830,
          "customer_deposits": 993988042
        },
        "industry": {
          "pdf": "TM III.5 · 33",
          "real_estate_business": 179755906,
          "industry_total_100": 1288128443,
          "includes_margin": true,
          "printed_pct": 13.95,
          "comparison_only": {
            "numerator": 179755906,
            "denominator": 1271432824,
            "pct": 14.14,
            "preferred": false
          }
        },
        "expected_display_pct": {
          "BANK_NPL_RESEARCH": 1.67,
          "BANK_GROUP2_RESEARCH": 1.32,
          "BANK_COVERAGE_RESEARCH": 84.67,
          "BANK_CASA": 32.84,
          "BANK_RE_LOANS_SHARE": 13.95
        }
      }
    }
  }
}
$rules$;
  man_text text := $man${
  "kind": "INVSTOCK_BANK_MARGIN_SCOPE_RULES_MANIFEST",
  "package_id": "BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001",
  "version": 1,
  "created_on_vn": "2026-12-24",
  "rules_date": "2026-12-23",
  "cloud2_convention_version": 3,
  "predecessor": {
    "file_name": "METRIC_REGISTRY_v005_2026-12-22.json",
    "bytes": 1596177,
    "sha256": "6d99f13be7360af1741d23e5741b08d6f02937667a3dbb5b70a0c5a1df6c57aa",
    "registry_version": 5,
    "path": "04_SYNC_REPORTS/METRIC_REGISTRY_v005_2026-12-22.json"
  },
  "source_rules": {
    "file_name": "BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001_20261223.md",
    "bytes": 12247,
    "sha256": "7c38a91fcb19a68e1ed4b344c81b809377e2ac8b258a5893f612aaba69789025"
  },
  "scope": "BANK_CONSOLIDATED_SCOPE_RULES_ONLY",
  "activate_on_import": false,
  "production_import_allowed": false,
  "formula_exec_allowed": false,
  "publication_allowed": false,
  "allowed_action": "STAGE_SCOPE_RULES_ONLY",
  "on_unknown_schema_or_parent_mismatch": "HOLD",
  "on_duplicate_same_hash": "NO_OP",
  "on_same_version_different_hash": "HOLD",
  "ready": true,
  "ready_scope": "RULES_HANDOFF_ONLY",
  "metric_count": 15,
  "metric_ids_by_role": {
    "ratio": [
      "BANK_NPL_RESEARCH",
      "BANK_GROUP2_RESEARCH",
      "BANK_COVERAGE_RESEARCH",
      "BANK_CASA",
      "BANK_RE_LOANS_SHARE"
    ],
    "input": [
      "BANK_LOANS_RESEARCH",
      "BANK_GROUP2_AMT",
      "BANK_GROUP3_AMT",
      "BANK_GROUP4_AMT",
      "BANK_GROUP5_AMT",
      "BANK_LLR",
      "BANK_DEPOSITS",
      "BANK_RE_LOANS"
    ],
    "reference_only": [
      "BANK_CUSTOMER_LOANS",
      "BANK_CASA_REPORTED"
    ]
  },
  "hash_algorithm": "SHA-256",
  "files": [
    {
      "file_name": "BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001_20261223.md",
      "bytes": 12247,
      "sha256": "7c38a91fcb19a68e1ed4b344c81b809377e2ac8b258a5893f612aaba69789025",
      "role": "READER"
    },
    {
      "file_name": "BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001_20261223.json",
      "bytes": 36089,
      "sha256": "0ee107dfbf3387f9f792b4e993f894486e92eaae4a31eb20822072c5bc7adb38",
      "role": "SCOPE_RULES"
    }
  ]
}
$man$;
  rows_text text := $rows$[{"ticker": "TCB", "metric_id": "BANK_LOANS_RESEARCH", "period_type": "POINT", "period_start": null, "period_end": "2026-09-30", "scope": "consolidated", "value": 813733.754, "unit": "tỷ VND", "dims": {"measurement_basis": "AS_REPORTED", "consolidation_basis": "AS_REPORTED_PERIMETER", "loan_book_basis": "OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK", "loan_book_definition": "TM9.1, tổng nhóm 1–5, loại ký quỹ và ứng trước"}, "nature": "REPORTED", "origin": "issuer", "status": "candidate", "source_vintage": "TCB_FS_Q3_2026_HOSE_SCOPE_v001", "source_disclosed_on": "2026-10-20", "source_locator": "BCTC hợp nhất Q3/2026 Techcombank, bản HOSE tin 2505924, SHA-256 fd82d64db310dbdb…, trang PDF 47 (trang in 43), TM 9.1 Phân tích chất lượng nợ cho vay, tổng nhóm 1–5 813.733.754 triệu; đối chiếu 795.044.933 + 7.640.722 + 3.235.156 + 2.462.069 + 5.350.874 = 813.733.754; ký quỹ và ứng trước 54.739.638 nằm sau dòng tổng", "source_obs_id": "TCB_FS_Q3_2026_HOSE_SCOPE_v001-01"}, {"ticker": "TCB", "metric_id": "BANK_GROUP2_AMT", "period_type": "POINT", "period_start": null, "period_end": "2026-09-30", "scope": "consolidated", "value": 7640.722, "unit": "tỷ VND", "dims": {"measurement_basis": "AS_REPORTED", "consolidation_basis": "AS_REPORTED_PERIMETER", "loan_book_basis": "OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK", "loan_book_definition": "TM9.1, tổng nhóm 1–5, loại ký quỹ và ứng trước", "classification_basis": "TM9.1 · Phân tích chất lượng nợ cho vay"}, "nature": "REPORTED", "origin": "issuer", "status": "candidate", "source_vintage": "TCB_FS_Q3_2026_HOSE_SCOPE_v001", "source_disclosed_on": "2026-10-20", "source_locator": "BCTC hợp nhất Q3/2026 Techcombank, bản HOSE tin 2505924, SHA-256 fd82d64db310dbdb…, trang PDF 47 (trang in 43), TM 9.1, Nợ cần chú ý 7.640.722 triệu", "source_obs_id": "TCB_FS_Q3_2026_HOSE_SCOPE_v001-02"}, {"ticker": "TCB", "metric_id": "BANK_GROUP3_AMT", "period_type": "POINT", "period_start": null, "period_end": "2026-09-30", "scope": "consolidated", "value": 3235.156, "unit": "tỷ VND", "dims": {"measurement_basis": "AS_REPORTED", "consolidation_basis": "AS_REPORTED_PERIMETER", "loan_book_basis": "OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK", "loan_book_definition": "TM9.1, tổng nhóm 1–5, loại ký quỹ và ứng trước", "classification_basis": "TM9.1 · Phân tích chất lượng nợ cho vay"}, "nature": "REPORTED", "origin": "issuer", "status": "candidate", "source_vintage": "TCB_FS_Q3_2026_HOSE_SCOPE_v001", "source_disclosed_on": "2026-10-20", "source_locator": "BCTC hợp nhất Q3/2026 Techcombank, bản HOSE tin 2505924, SHA-256 fd82d64db310dbdb…, trang PDF 47 (trang in 43), TM 9.1, Nợ dưới tiêu chuẩn 3.235.156 triệu", "source_obs_id": "TCB_FS_Q3_2026_HOSE_SCOPE_v001-03"}, {"ticker": "TCB", "metric_id": "BANK_GROUP4_AMT", "period_type": "POINT", "period_start": null, "period_end": "2026-09-30", "scope": "consolidated", "value": 2462.069, "unit": "tỷ VND", "dims": {"measurement_basis": "AS_REPORTED", "consolidation_basis": "AS_REPORTED_PERIMETER", "loan_book_basis": "OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK", "loan_book_definition": "TM9.1, tổng nhóm 1–5, loại ký quỹ và ứng trước", "classification_basis": "TM9.1 · Phân tích chất lượng nợ cho vay"}, "nature": "REPORTED", "origin": "issuer", "status": "candidate", "source_vintage": "TCB_FS_Q3_2026_HOSE_SCOPE_v001", "source_disclosed_on": "2026-10-20", "source_locator": "BCTC hợp nhất Q3/2026 Techcombank, bản HOSE tin 2505924, SHA-256 fd82d64db310dbdb…, trang PDF 47 (trang in 43), TM 9.1, Nợ nghi ngờ 2.462.069 triệu", "source_obs_id": "TCB_FS_Q3_2026_HOSE_SCOPE_v001-04"}, {"ticker": "TCB", "metric_id": "BANK_GROUP5_AMT", "period_type": "POINT", "period_start": null, "period_end": "2026-09-30", "scope": "consolidated", "value": 5350.874, "unit": "tỷ VND", "dims": {"measurement_basis": "AS_REPORTED", "consolidation_basis": "AS_REPORTED_PERIMETER", "loan_book_basis": "OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK", "loan_book_definition": "TM9.1, tổng nhóm 1–5, loại ký quỹ và ứng trước", "classification_basis": "TM9.1 · Phân tích chất lượng nợ cho vay"}, "nature": "REPORTED", "origin": "issuer", "status": "candidate", "source_vintage": "TCB_FS_Q3_2026_HOSE_SCOPE_v001", "source_disclosed_on": "2026-10-20", "source_locator": "BCTC hợp nhất Q3/2026 Techcombank, bản HOSE tin 2505924, SHA-256 fd82d64db310dbdb…, trang PDF 47 (trang in 43), TM 9.1, Nợ có khả năng mất vốn 5.350.874 triệu", "source_obs_id": "TCB_FS_Q3_2026_HOSE_SCOPE_v001-05"}, {"ticker": "TCB", "metric_id": "BANK_NPL_RESEARCH", "period_type": "POINT", "period_start": null, "period_end": "2026-09-30", "scope": "consolidated", "value": 1.3577044021698528, "unit": "%", "dims": {"measurement_basis": "CALCULATED_MATCHED", "consolidation_basis": "AS_REPORTED_PERIMETER", "loan_book_basis": "OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK", "loan_book_definition": "TM9.1, tổng nhóm 1–5, loại ký quỹ và ứng trước"}, "nature": "CALCULATED", "origin": "issuer", "status": "candidate", "source_vintage": "TCB_FS_Q3_2026_HOSE_SCOPE_v001", "source_disclosed_on": "2026-10-20", "source_locator": "BCTC hợp nhất Q3/2026 Techcombank, bản HOSE tin 2505924, SHA-256 fd82d64db310dbdb…, trang PDF 47 (trang in 43), TM 9.1, (3.235.156 + 2.462.069 + 5.350.874) / 813.733.754", "lineage": {"method": "100 × (nhóm 3 + nhóm 4 + nhóm 5) / tổng nhóm 1–5", "rules": "BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001 (JSON sha 0ee107df…db38)", "numerator": 11048099, "numerator_definition": "BANK_GROUP3_AMT + BANK_GROUP4_AMT + BANK_GROUP5_AMT, TM 9.1", "denominator": 813733754, "denominator_definition": "BANK_LOANS_RESEARCH, tổng nhóm 1–5 TM 9.1", "exclusions": ["Cho vay ký quỹ và ứng trước tiền bán 54.739.638 triệu nằm sau dòng tổng 100% của TM9.1, không thuộc năm nhóm, không đưa vào mẫu số."], "inputs": {"group3_mn": 3235156, "group4_mn": 2462069, "group5_mn": 5350874, "classified_total_mn": 813733754, "margin_and_advances_outside_mn": 54739638}, "unit_inputs": "triệu VND", "rounding": "lưu số gốc, chỉ làm tròn khi hiển thị"}, "source_obs_id": "TCB_FS_Q3_2026_HOSE_SCOPE_v001-06"}, {"ticker": "TCB", "metric_id": "BANK_GROUP2_RESEARCH", "period_type": "POINT", "period_start": null, "period_end": "2026-09-30", "scope": "consolidated", "value": 0.938970758241399, "unit": "%", "dims": {"measurement_basis": "CALCULATED_MATCHED", "consolidation_basis": "AS_REPORTED_PERIMETER", "loan_book_basis": "OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK", "loan_book_definition": "TM9.1, tổng nhóm 1–5, loại ký quỹ và ứng trước"}, "nature": "CALCULATED", "origin": "issuer", "status": "candidate", "source_vintage": "TCB_FS_Q3_2026_HOSE_SCOPE_v001", "source_disclosed_on": "2026-10-20", "source_locator": "BCTC hợp nhất Q3/2026 Techcombank, bản HOSE tin 2505924, SHA-256 fd82d64db310dbdb…, trang PDF 47 (trang in 43), TM 9.1, 7.640.722 / 813.733.754", "lineage": {"method": "100 × nhóm 2 / tổng nhóm 1–5", "rules": "BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001 (JSON sha 0ee107df…db38)", "numerator": 7640722, "numerator_definition": "BANK_GROUP2_AMT, TM 9.1", "denominator": 813733754, "denominator_definition": "BANK_LOANS_RESEARCH, tổng nhóm 1–5 TM 9.1", "exclusions": ["Cho vay ký quỹ và ứng trước tiền bán 54.739.638 triệu nằm sau dòng tổng 100% của TM9.1, không thuộc năm nhóm, không đưa vào mẫu số."], "inputs": {"group2_mn": 7640722, "classified_total_mn": 813733754, "margin_and_advances_outside_mn": 54739638}, "unit_inputs": "triệu VND", "rounding": "lưu số gốc, chỉ làm tròn khi hiển thị"}, "source_obs_id": "TCB_FS_Q3_2026_HOSE_SCOPE_v001-07"}, {"ticker": "TCB", "metric_id": "BANK_CASA", "period_type": "POINT", "period_start": null, "period_end": "2026-09-30", "scope": "consolidated", "value": 31.046138656470408, "unit": "%", "dims": {"measurement_basis": "CALCULATED_MATCHED", "consolidation_basis": "AS_REPORTED_PERIMETER", "deposit_basis": "NARROW_CUSTOMER_DEMAND_DEPOSITS"}, "nature": "CALCULATED", "origin": "issuer", "status": "candidate", "source_vintage": "TCB_FS_Q3_2026_HOSE_SCOPE_v001", "source_disclosed_on": "2026-10-20", "source_locator": "BCTC hợp nhất Q3/2026 Techcombank, bản HOSE tin 2505924, SHA-256 fd82d64db310dbdb…, trang PDF 58 (trang in 54), TM 18 Tiền gửi của khách hàng, 205.336.117 / 661.390.195", "lineage": {"method": "100 × tiền gửi không kỳ hạn của khách hàng / tổng tiền gửi khách hàng (CASA hẹp)", "rules": "BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001 (JSON sha 0ee107df…db38)", "numerator": 205336117, "numerator_definition": "Tiền gửi không kỳ hạn TM 18 (VND 185.633.852 + ngoại tệ 19.702.265)", "denominator": 661390195, "denominator_definition": "BANK_DEPOSITS, tổng TM 18 gồm tiền gửi ký quỹ", "exclusions": ["Tử số không gồm tiền gửi ký quỹ 9.827.052 triệu (dòng riêng trong TM 18).", "TCB không tách dòng vốn chuyên dùng; không coi là 0, không điều chỉnh.", "Mẫu số giữ nguyên tổng công bố, không trừ ký quỹ, không dùng CASA rộng."], "inputs": {"demand_mn": 205336117, "term_mn": 446227026, "margin_deposits_mn": 9827052, "customer_deposits_mn": 661390195}, "unit_inputs": "triệu VND", "rounding": "lưu số gốc, chỉ làm tròn khi hiển thị", "not_separated": "Vốn chuyên dùng: TM 18 không tách dòng riêng (không phải đầu vào, không coi là 0)."}, "source_obs_id": "TCB_FS_Q3_2026_HOSE_SCOPE_v001-08"}, {"ticker": "TCB", "metric_id": "BANK_COVERAGE_RESEARCH", "period_type": "POINT", "period_start": null, "period_end": "2026-09-30", "scope": "consolidated", "value": 107.04288583945528, "unit": "%", "dims": {"measurement_basis": "CALCULATED_MATCHED", "consolidation_basis": "AS_REPORTED_PERIMETER", "loan_book_basis": "OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK", "loan_book_definition": "TM9.1, tổng nhóm 1–5, loại ký quỹ và ứng trước"}, "nature": "CALCULATED", "origin": "issuer", "status": "candidate", "source_vintage": "TCB_FS_Q3_2026_HOSE_SCOPE_v001", "source_disclosed_on": "2026-10-20", "source_locator": "BCTC hợp nhất Q3/2026 Techcombank, bản HOSE tin 2505924, SHA-256 fd82d64db310dbdb…, trang PDF 49 (trang in 45) TM 10 và trang PDF 47 TM 9.1, (6.062.872 + 5.763.332) / 11.048.099", "lineage": {"method": "100 × dự phòng chung và cụ thể cùng danh mục TM 9.1 / (nhóm 3 + 4 + 5)", "rules": "BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001 (JSON sha 0ee107df…db38)", "numerator": 11826204, "numerator_definition": "Dự phòng chung 6.062.872 + dự phòng cụ thể 5.763.332 (TM 10), = 11.832.114 − 5.910", "denominator": 11048099, "denominator_definition": "Nhóm 3 + 4 + 5 TM 9.1", "exclusions": ["Loại 5.910 triệu dự phòng cho vay ký quỹ và ứng trước (ngoài danh mục TM 9.1), loại đúng một lần.", "Không dùng chi phí dự phòng trong kỳ, không gồm dự phòng chứng khoán đầu tư.", "BANK_LLR giữ nguyên 11.832,114 tỷ REPORTED; số 11.826.204 là số tự tính, không gắn nhãn công bố."], "inputs": {"general_mn": 6062872, "specific_mn": 5763332, "margin_provision_excluded_mn": 5910, "reported_llr_mn": 11832114, "matched_provisions_mn": 11826204, "npl_amt_mn": 11048099, "check": "6.062.872 + 5.763.332 = 11.832.114 − 5.910"}, "unit_inputs": "triệu VND", "rounding": "lưu số gốc, chỉ làm tròn khi hiển thị"}, "source_obs_id": "TCB_FS_Q3_2026_HOSE_SCOPE_v001-09"}]$rows$;
  rules jsonb := rules_text::jsonb; man jsonb := man_text::jsonb; rows jsonb := rows_text::jsonb;
  res jsonb; reg jsonb; d text; n_valid int; v jsonb; anchor text := $a$and action = 'stage_corp_w1_source_series')) = 153,$a$;
  importable text[];
begin
  if encode(digest(convert_to(rules_text,'UTF8'),'sha256'),'hex') <> '0ee107dfbf3387f9f792b4e993f894486e92eaae4a31eb20822072c5bc7adb38' then raise exception 'reg_40: JSON quy tắc khác mã băm, dừng'; end if;
  if encode(digest(convert_to(man_text,'UTF8'),'sha256'),'hex') <> 'af41bb51a8539c1dbaf08dee3cf98df7d5df59a52d46b245854c0e58cabb37ef' then raise exception 'reg_40: MANIFEST khác mã băm, dừng'; end if;
  if encode(digest(convert_to(rows_text,'UTF8'),'sha256'),'hex') <> '0b9897fea4234320fb64280f13ec21714fe2d742fdbd94dbc50bf49eb370b0c7' then raise exception 'reg_40: tệp dòng khác bản đã commit, dừng'; end if;
  if not exists (select 1 from lib_registry_exports where version = 5 and approval_status = 'approved' and sha256 = '6d99f13be7360af1741d23e5741b08d6f02937667a3dbb5b70a0c5a1df6c57aa') then
    raise exception 'reg_40: bản cha v005 không khớp bản đã duyệt, HOLD'; end if;
  if rules->>'allowed_action' <> 'STAGE_SCOPE_RULES_ONLY' or (rules->>'activate_on_import')::boolean or jsonb_array_length(rules->'registry_changes') <> 0 then
    raise exception 'reg_40: gói đòi hơn STAGE_SCOPE_RULES_ONLY, HOLD'; end if;
  if exists (select 1 from lib_registry_scope_rules where package_id = 'BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001' and version = 1 and rules_sha256 <> '0ee107dfbf3387f9f792b4e993f894486e92eaae4a31eb20822072c5bc7adb38' and status <> 'superseded') then
    raise exception 'reg_40: cùng phiên bản khác mã băm, HOLD'; end if;
  if (select pdf_sha256 from lib_fs_documents where doc_id = 6) <> 'fd82d64db310dbdbbbf8a60ae092025eeac42717fe9ad9ce26622103237b0199' then raise exception 'reg_40: doc 6 khác mã băm, dừng'; end if;
  select array_agg(e->>'metric_id') into importable from lib_registry_exports x, jsonb_array_elements(x.body->'import_scope'->'importable') e
   where x.version = 5 and x.approval_status = 'approved' and not coalesce((e->>'hold_only')::boolean, false);
  if exists (select 1 from jsonb_array_elements(rows) e where not (e->>'metric_id' = any (importable))) then raise exception 'reg_40: có dòng ngoài mã nhập được của v005, dừng'; end if;
  if exists (select 1 from jsonb_array_elements(rows) e where e->>'ticker' <> 'TCB') then raise exception 'reg_40: có dòng ngoài TCB, dừng'; end if;
  if exists (select 1 from jsonb_array_elements(rows) e where e->>'metric_id' = 'BANK_LLR') then raise exception 'reg_40: lô không được chứa BANK_LLR, dừng'; end if;
  for v in select lib_registry_validate_obs(e) from jsonb_array_elements(rows) e loop
    if v->>'status' <> 'valid' then raise exception 'reg_40: có dòng không hợp lệ ở bộ kiểm v005: %', v; end if;
  end loop;
  n_valid := jsonb_array_length(rows);

  insert into lib_registry_scope_rules (package_id, version, status, allowed_action, rules_sha256, manifest_sha256, reader_md_sha256,
      parent_registry_version, parent_registry_sha256, metric_count, metric_ids, rules, manifest, source_note)
  values ('BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001', 1, 'staged', 'STAGE_SCOPE_RULES_ONLY', '0ee107dfbf3387f9f792b4e993f894486e92eaae4a31eb20822072c5bc7adb38', 'af41bb51a8539c1dbaf08dee3cf98df7d5df59a52d46b245854c0e58cabb37ef', '7c38a91fcb19a68e1ed4b344c81b809377e2ac8b258a5893f612aaba69789025', 5, '6d99f13be7360af1741d23e5741b08d6f02937667a3dbb5b70a0c5a1df6c57aa',
      (rules->>'metric_count')::int, array(select m->>'metric_id' from jsonb_array_elements(rules->'metrics') m), rules, man,
      'Cloud 2/00_DATA_INTERFACE, Research 23/12/2026; lưu theo lệnh Founder bước 11 (cmsg_016tfZrLx9ezjKtULUQ4yNeuPryUx3PSzu7HYq6UmLa2Uj). Chưa có hiệu lực nào ngoài đối chiếu.')
  on conflict (package_id, rules_sha256) do nothing;

  res := lib_registry_stage_batch('TCB_FS_Q3_2026_HOSE_SCOPE_v001', rows, encode(digest(convert_to(rows::text,'UTF8'),'sha256'),'hex'), true);
  if (res->>'inserted')::int + (res->>'idempotent')::int <> 9 then raise exception 'reg_40: stage không đủ 9 dòng: %', res; end if;
  reg := lib_write_batch_register('TCB_FS_Q3_2026_HOSE_SCOPE_v001', 'HOSE tin 2505924, BCTC hợp nhất Q3/2026 TCB (doc 6), TM 9.1/10/18 theo quy tắc BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001', 6);

  d := pg_get_functiondef('invstock.lib_registry_w1_selftest()'::regprocedure);
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'reg_40: không thấy đúng một mốc W1 153, dừng'; end if;
  execute replace(d, anchor, $b$and action = 'stage_corp_w1_source_series')) = 162,$b$);

  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('scope_rules', 'BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001', 'stage_scope_rules', null, null,
    jsonb_build_object('status', 'staged', 'rules_sha256', '0ee107dfbf3387f9f792b4e993f894486e92eaae4a31eb20822072c5bc7adb38', 'manifest_sha256', 'af41bb51a8539c1dbaf08dee3cf98df7d5df59a52d46b245854c0e58cabb37ef', 'reader_md_sha256', '7c38a91fcb19a68e1ed4b344c81b809377e2ac8b258a5893f612aaba69789025',
      'parent_registry', jsonb_build_object('version', 5, 'sha256', '6d99f13be7360af1741d23e5741b08d6f02937667a3dbb5b70a0c5a1df6c57aa'), 'registry_changed', false, 'founder_ref', 'cmsg_016tfZrLx9ezjKtULUQ4yNeuPryUx3PSzu7HYq6UmLa2Uj'));
  insert into lib_registry_log (object, object_id, action, actor, before, after)
  values ('batch', 'TCB_FS_Q3_2026_HOSE_SCOPE_v001', 'stage_fs_extraction', null,
    jsonb_build_object('w1_stage_outside_registered', 153),
    jsonb_build_object('stage', (select count(*) from lib_observations_stage), 'lib_observations', (select count(*) from lib_observations),
      'w1_stage_outside_registered', 162, 'doc_id', 6, 'pdf_sha256', 'fd82d64db310dbdbbbf8a60ae092025eeac42717fe9ad9ce26622103237b0199',
      'rows_file_sha256', '0b9897fea4234320fb64280f13ec21714fe2d742fdbd94dbc50bf49eb370b0c7', 'valid_at_stage', n_valid, 'stage_result', res, 'register', reg, 'scope_rules', 'BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001', 'founder_ref', 'cmsg_016tfZrLx9ezjKtULUQ4yNeuPryUx3PSzu7HYq6UmLa2Uj'));
end $do$;
do $$ begin
  if ((invstock.lib_registry_b35_selftest())->>'passed')::int <> 11 then raise exception 'b35 not 11/11'; end if;
  if ((invstock.lib_registry_w1_selftest())->>'passed')::int <> 19 then raise exception 'w1 not 19/19'; end if;
end $$;
