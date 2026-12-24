# Bước 11 (24/12/2026): lập tệp dòng cho lô TCB_FS_Q3_2026_HOSE_SCOPE_v001 theo quy tắc
# BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001 (JSON sha 0ee107df…db38). Số gốc đọc trực tiếp trên bản HOSE (doc 6, SHA-256 fd82d64d…0199, 174 trang):
#   TM 9 và 9.1: trang PDF 47 (trang in 43)  |  TM 10: trang PDF 49 (trang in 45)  |  TM 18: trang PDF 58 (trang in 54)
# Bản Techcombank tự đăng mà quy tắc dẫn (PDF 45, 47, 56) lệch bản HOSE đúng +2 trang.
# Chạy: python3 gen_tcb_fs_q3_2026_hose_scope_v001.py <repo>
import json, sys, pathlib

root = pathlib.Path(sys.argv[1])
B = "TCB_FS_Q3_2026_HOSE_SCOPE_v001"
DOC = "BCTC hợp nhất Q3/2026 Techcombank, bản HOSE tin 2505924, SHA-256 fd82d64db310dbdb…"

# triệu đồng
g1, g2, g3, g4, g5 = 795044933, 7640722, 3235156, 2462069, 5350874
total = 813733754
margin = 54739638
assert g1 + g2 + g3 + g4 + g5 == total
assert total + margin == 868473392
gen, spec, mprov, llr = 6062872, 5763332, 5910, 11832114
assert gen + spec + mprov == llr
matched = llr - mprov
assert matched == gen + spec == 11826204
demand, term, mdep, deposits = 205336117, 446227026, 9827052, 661390195
assert demand + term + mdep == deposits
npl_amt = g3 + g4 + g5
assert npl_amt == 11048099

BOOK_DEF = "TM9.1, tổng nhóm 1–5, loại ký quỹ và ứng trước"
CLASS = "TM9.1 · Phân tích chất lượng nợ cho vay"
RULES = "BANK_MARGIN_SCOPE_RULES_TCB_MBB_v001 (JSON sha 0ee107df…db38)"
EXCL_Q = ["Cho vay ký quỹ và ứng trước tiền bán 54.739.638 triệu nằm sau dòng tổng 100% của TM9.1, không thuộc năm nhóm, không đưa vào mẫu số."]

def base(i, metric, value, unit, dims, nature, locator, lineage=None):
    r = {
        "ticker": "TCB", "metric_id": metric, "period_type": "POINT", "period_start": None,
        "period_end": "2026-09-30", "scope": "consolidated", "value": value, "unit": unit,
        "dims": dims, "nature": nature, "origin": "issuer", "status": "candidate",
        "source_vintage": B, "source_disclosed_on": "2026-10-20",
        "source_locator": f"{DOC}, {locator}",
    }
    if lineage is not None:
        r["lineage"] = lineage
    r["source_obs_id"] = f"{B}-{i:02d}"
    return r

def qdims(extra=None):
    d = {"measurement_basis": "AS_REPORTED", "consolidation_basis": "AS_REPORTED_PERIMETER",
         "loan_book_basis": "OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK", "loan_book_definition": BOOK_DEF}
    if extra:
        d.update(extra)
    return d

rows = []
rows.append(base(1, "BANK_LOANS_RESEARCH", total / 1000, "tỷ VND", qdims(), "REPORTED",
    "trang PDF 47 (trang in 43), TM 9.1 Phân tích chất lượng nợ cho vay, tổng nhóm 1–5 813.733.754 triệu; "
    "đối chiếu 795.044.933 + 7.640.722 + 3.235.156 + 2.462.069 + 5.350.874 = 813.733.754; ký quỹ và ứng trước 54.739.638 nằm sau dòng tổng"))
for i, (m, v, name) in enumerate([("BANK_GROUP2_AMT", g2, "Nợ cần chú ý"), ("BANK_GROUP3_AMT", g3, "Nợ dưới tiêu chuẩn"),
                                  ("BANK_GROUP4_AMT", g4, "Nợ nghi ngờ"), ("BANK_GROUP5_AMT", g5, "Nợ có khả năng mất vốn")], start=2):
    rows.append(base(i, m, v / 1000, "tỷ VND", qdims({"classification_basis": CLASS}), "REPORTED",
        f"trang PDF 47 (trang in 43), TM 9.1, {name} " + f"{v:,}".replace(",", ".") + " triệu"))

def calc(i, metric, value, dims, locator, method, num, num_desc, den, den_desc, excl, inputs):
    lin = {"method": method, "rules": RULES, "numerator": num, "numerator_definition": num_desc,
           "denominator": den, "denominator_definition": den_desc, "exclusions": excl,
           "inputs": inputs, "unit_inputs": "triệu VND", "rounding": "lưu số gốc, chỉ làm tròn khi hiển thị"}
    return base(i, metric, value, "%", dims, "CALCULATED", locator, lin)

cdims = {"measurement_basis": "CALCULATED_MATCHED", "consolidation_basis": "AS_REPORTED_PERIMETER",
         "loan_book_basis": "OTHER_SOURCE_DOCUMENTED_RESEARCH_BOOK", "loan_book_definition": BOOK_DEF}
rows.append(calc(6, "BANK_NPL_RESEARCH", 100 * npl_amt / total, dict(cdims),
    "trang PDF 47 (trang in 43), TM 9.1, (3.235.156 + 2.462.069 + 5.350.874) / 813.733.754",
    "100 × (nhóm 3 + nhóm 4 + nhóm 5) / tổng nhóm 1–5", npl_amt, "BANK_GROUP3_AMT + BANK_GROUP4_AMT + BANK_GROUP5_AMT, TM 9.1",
    total, "BANK_LOANS_RESEARCH, tổng nhóm 1–5 TM 9.1", EXCL_Q,
    {"group3_mn": g3, "group4_mn": g4, "group5_mn": g5, "classified_total_mn": total, "margin_and_advances_outside_mn": margin}))
rows.append(calc(7, "BANK_GROUP2_RESEARCH", 100 * g2 / total, dict(cdims),
    "trang PDF 47 (trang in 43), TM 9.1, 7.640.722 / 813.733.754",
    "100 × nhóm 2 / tổng nhóm 1–5", g2, "BANK_GROUP2_AMT, TM 9.1", total, "BANK_LOANS_RESEARCH, tổng nhóm 1–5 TM 9.1", EXCL_Q,
    {"group2_mn": g2, "classified_total_mn": total, "margin_and_advances_outside_mn": margin}))
rows.append(calc(8, "BANK_CASA", 100 * demand / deposits,
    {"measurement_basis": "CALCULATED_MATCHED", "consolidation_basis": "AS_REPORTED_PERIMETER", "deposit_basis": "NARROW_CUSTOMER_DEMAND_DEPOSITS"},
    "trang PDF 58 (trang in 54), TM 18 Tiền gửi của khách hàng, 205.336.117 / 661.390.195",
    "100 × tiền gửi không kỳ hạn của khách hàng / tổng tiền gửi khách hàng (CASA hẹp)", demand,
    "Tiền gửi không kỳ hạn TM 18 (VND 185.633.852 + ngoại tệ 19.702.265)", deposits, "BANK_DEPOSITS, tổng TM 18 gồm tiền gửi ký quỹ",
    ["Tử số không gồm tiền gửi ký quỹ 9.827.052 triệu (dòng riêng trong TM 18).",
     "TCB không tách dòng vốn chuyên dùng; không coi là 0, không điều chỉnh.",
     "Mẫu số giữ nguyên tổng công bố, không trừ ký quỹ, không dùng CASA rộng."],
    {"demand_mn": demand, "term_mn": term, "margin_deposits_mn": mdep, "customer_deposits_mn": deposits}))
rows[-1]["lineage"]["not_separated"] = "Vốn chuyên dùng: TM 18 không tách dòng riêng (không phải đầu vào, không coi là 0)."
rows.append(calc(9, "BANK_COVERAGE_RESEARCH", 100 * matched / npl_amt, dict(cdims),
    "trang PDF 49 (trang in 45) TM 10 và trang PDF 47 TM 9.1, (6.062.872 + 5.763.332) / 11.048.099",
    "100 × dự phòng chung và cụ thể cùng danh mục TM 9.1 / (nhóm 3 + 4 + 5)", matched,
    "Dự phòng chung 6.062.872 + dự phòng cụ thể 5.763.332 (TM 10), = 11.832.114 − 5.910", npl_amt,
    "Nhóm 3 + 4 + 5 TM 9.1", ["Loại 5.910 triệu dự phòng cho vay ký quỹ và ứng trước (ngoài danh mục TM 9.1), loại đúng một lần.",
     "Không dùng chi phí dự phòng trong kỳ, không gồm dự phòng chứng khoán đầu tư.",
     "BANK_LLR giữ nguyên 11.832,114 tỷ REPORTED; số 11.826.204 là số tự tính, không gắn nhãn công bố."],
    {"general_mn": gen, "specific_mn": spec, "margin_provision_excluded_mn": mprov, "reported_llr_mn": llr,
     "matched_provisions_mn": matched, "npl_amt_mn": npl_amt, "check": "6.062.872 + 5.763.332 = 11.832.114 − 5.910"}))

expect = {"BANK_NPL_RESEARCH": 1.36, "BANK_GROUP2_RESEARCH": 0.94, "BANK_CASA": 31.05, "BANK_COVERAGE_RESEARCH": 107.04}
for r in rows:
    if r["metric_id"] in expect:
        assert round(r["value"], 2) == expect[r["metric_id"]], (r["metric_id"], r["value"])
out = root / "docs/registry/2026-12-24_TCB_FS_Q3_2026_HOSE_SCOPE_ROWS_v001.json"
out.write_text(json.dumps(rows, ensure_ascii=False, indent=1), encoding="utf-8")
print(len(rows), out)
