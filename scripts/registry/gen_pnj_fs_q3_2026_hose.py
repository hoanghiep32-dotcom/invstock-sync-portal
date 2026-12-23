# Bước 9 (23/12/2026): lô PNJ_FS_Q3_2026_HOSE_v001 từ BCTC hợp nhất Q3/2026 PNJ, bản HOSE tin 2510173
# (kho fs-documents doc_id 7, 34 trang, bản quét, SHA-256 a7e4de5b…). Đọc trực tiếp ảnh trang; số trang theo trang PDF.
# Số âm trong ngoặc đều đối chiếu lại ảnh trang ở độ phân giải cao. 19 mã bật trong v006 (CORP_BORROWINGS_TOTAL giữ nháp, không trích).
import json, sys
from decimal import Decimal
B = "PNJ_FS_Q3_2026_HOSE_v001"
SHA = "a7e4de5b56f4ddf8bcc60f2e476877d5f1918d84aadd5b4f1563481b8c82143f"
SRC = f"BCTC hợp nhất Q3/2026 PNJ, bản HOSE tin 2510173, SHA-256 {SHA[:16]}…"
AR = {"measurement_basis": "AS_REPORTED", "consolidation_basis": "AS_REPORTED_PERIMETER"}
vn = lambda n: (f"({abs(n):,})" if n < 0 else f"{n:,}").replace(",", ".")
ty = lambda v: float(Decimal(v) / Decimal(10**9))
rows = []
def add(m, pt, v, unit, dims, page, form, code, label, col, raw, nature="REPORTED", lineage=None, note=""):
    ps = {"POINT": None, "Q": "2026-07-01", "YTD": "2026-01-01"}[pt]
    loc = f"{SRC}, trang PDF {page}, {form}, mã dòng {code} «{label}», cột {col}: {raw}"
    if note: loc += f". {note}"
    r = {"ticker": "PNJ", "metric_id": m, "period_type": pt, "period_start": ps, "period_end": "2026-09-30", "scope": "consolidated",
         "value": v, "unit": unit, "dims": dims, "nature": nature, "origin": "issuer", "status": "candidate", "source_vintage": B,
         "source_disclosed_on": "2026-10-30", "source_locator": loc}
    if lineage: r["lineage"] = lineage
    rows.append(r)
NEG = "Số âm in trong ngoặc trên bản quét, đã đối chiếu ảnh trang"
# --- B02a-DN/HN, trang PDF 6 (cột Quý 3 năm 2026 và Lũy kế từ đầu năm 2026), đơn vị VND
B02 = {"01": (7076757299999, 33007897972453), "02": (82066862516, 304010688569), "10": (6994690437483, 32703887283884),
       "11": (6385640210697, 29320762707031), "20": (609050226786, 3383124576853), "30": (-336687344611, 506000767999),
       "40": (9140535357, 28707526984), "50": (-327546809254, 534708294983), "51": (-220493894601, 509965381488),
       "52": (150808028796, -445782152110), "60": (-257860943449, 470525065605), "61": (-256865431344, 471664357528),
       "62": (-995512105, -1139291923), "70": (-569, 1011)}
for k in (0, 1):
    g = lambda c: B02[c][k]
    assert g("01") - g("02") == g("10") and g("10") - g("11") == g("20") and g("30") + g("40") == g("50")
    assert g("50") - g("51") - g("52") == g("60") and g("61") + g("62") == g("60")
LBL = {"10": "Doanh thu thuần về bán hàng và cung cấp dịch vụ", "20": "Lợi nhuận gộp về bán hàng và cung cấp dịch vụ",
       "50": "Tổng (lỗ)/lợi nhuận kế toán trước thuế", "60": "(Lỗ)/lợi nhuận sau thuế TNDN", "61": "(Lỗ)/lợi nhuận sau thuế của công ty mẹ",
       "70": "(Lỗ)/lãi cơ bản trên cổ phiếu"}
COL = ("Quý 3 năm 2026", "Lũy kế từ đầu năm 2026")
for m, c in [("CORP_REVENUE_NET", "10"), ("CORP_GROSS_PROFIT", "20"), ("CORP_PBT", "50"), ("CORP_NPAT_TOTAL", "60"), ("CORP_NPAT_PARENT", "61")]:
    for k, pt in ((0, "Q"), (1, "YTD")):
        v = B02[c][k]
        add(m, pt, ty(v), "tỷ VND", AR, 6, "B02a-DN/HN", c, LBL[c], COL[k], f"{vn(v)} VND", note=NEG if v < 0 else "")
for k, pt in ((0, "Q"), (1, "YTD")):
    v = B02["70"][k]
    add("CORP_EPS_BASIC", pt, v, "VND/cp", {**AR, "eps_basis": "BASIC_AS_REPORTED"}, 6, "B02a-DN/HN", "70", LBL["70"], COL[k], f"{vn(v)} VND/cp",
        note=("Số âm trong ngoặc, đã đối chiếu ảnh trang. " if v < 0 else "Ô số bị dấu mộc che một phần, đọc ở 400 dpi. ")
        + "Bản quý III không có thuyết minh căn cứ điều chỉnh mẫu số (PNJ phát hành cổ phiếu tỷ lệ 2:1 ngày 20/5/2026, TM 18 trang PDF 29): để trống share_adjustment_basis, giữ HOLD theo đề xuất")
for k, pt in ((0, "Q"), (1, "YTD")):
    gp, rv = B02["20"][k], B02["10"][k]
    assert rv > 0
    add("CORP_GROSS_MARGIN", pt, float(Decimal(100) * Decimal(gp) / Decimal(rv)), "%", {"measurement_basis": "CALCULATED", "consolidation_basis": "AS_REPORTED_PERIMETER"},
        6, "B02a-DN/HN", "20 và 10", "Lợi nhuận gộp / Doanh thu thuần", COL[k], f"100 × {vn(gp)} / {vn(rv)} VND", nature="CALCULATED",
        lineage={"method": "100 * CORP_GROSS_PROFIT / CORP_REVENUE_NET, cùng kỳ, cùng bản, cùng đơn vị (VND gốc); công thức không chạy trong Registry",
                 "formula": "100 * CORP_GROSS_PROFIT / CORP_REVENUE_NET",
                 "inputs": {"CORP_GROSS_PROFIT": {"value": gp, "unit": "VND", "line": "B02a-DN/HN:20", "pdf_page": 6, "source_obs_id": f"{B}-{'03' if k == 0 else '04'}"},
                            "CORP_REVENUE_NET": {"value": rv, "unit": "VND", "line": "B02a-DN/HN:10", "pdf_page": 6, "source_obs_id": f"{B}-{'01' if k == 0 else '02'}"}},
                 "denominator": rv})
# --- B01a-DN/HN, trang PDF 4-5, cột Số cuối kỳ (30/9/2026)
A = {"100": 18167504452995, "110": 1242214083800, "111": 988291602350, "112": 253922481450, "140": 16626187900889, "141": 18855159314530,
     "142": -2228971413641, "200": 1958384803501, "280": 20125889256496, "300": 6927218838479, "321": 4320567064944, "400": 13198670418017, "440": 20125889256496}
assert A["100"] + A["200"] == A["280"] == A["440"] == A["300"] + A["400"]
assert A["111"] + A["112"] == A["110"] and A["141"] + A["142"] == A["140"]
COLB = "Số cuối kỳ (30/9/2026)"
add("CORP_ASSETS", "POINT", ty(A["280"]), "tỷ VND", AR, 4, "B01a-DN/HN", "280", "Tổng cộng tài sản", COLB, f"{vn(A['280'])} VND", note="Kiểm 100 + 200 = 280 = 440")
add("CORP_EQUITY_TOTAL", "POINT", ty(A["400"]), "tỷ VND", AR, 5, "B01a-DN/HN", "400", "Vốn chủ sở hữu", COLB, f"{vn(A['400'])} VND", note="Kiểm 300 + 400 = 440; đã gồm 421 lợi ích cổ đông không kiểm soát 16.360.708.077")
add("CORP_CASH_EQUIVALENTS", "POINT", ty(A["110"]), "tỷ VND", AR, 4, "B01a-DN/HN", "110", "Tiền và các khoản tương đương tiền", COLB, f"{vn(A['110'])} VND", note="Kiểm 111 + 112 = 110, khớp B03a dòng 70 trang PDF 7")
add("CORP_INVENTORY_GROSS", "POINT", ty(A["141"]), "tỷ VND", {"measurement_basis": "GROSS_COST"}, 4, "B01a-DN/HN", "141", "Hàng tồn kho", COLB, f"{vn(A['141'])} VND", note="Khớp cột Giá gốc dòng Tổng cộng TM 7 trang PDF 21")
add("CORP_INVENTORY_ALLOWANCE", "POINT", ty(-A["142"]), "tỷ VND", {"measurement_basis": "ALLOWANCE_MAGNITUDE"}, 4, "B01a-DN/HN", "142", "Dự phòng giảm giá hàng tồn kho", COLB,
    f"{vn(A['142'])} VND, lưu độ lớn dương", note="Số gốc âm in trong ngoặc, đã đối chiếu ảnh trang và cột Dự phòng TM 7 trang PDF 21; tách khỏi dự phòng phải trả 322 (TM 17)")
add("CORP_INVENTORY_NET", "POINT", ty(A["140"]), "tỷ VND", AR, 4, "B01a-DN/HN", "140", "Hàng tồn kho", COLB, f"{vn(A['140'])} VND", note="Kiểm 141 + 142 = 140")
add("CORP_SHORT_TERM_BORROWINGS", "POINT", ty(A["321"]), "tỷ VND", {"measurement_basis": "CARRYING_AMOUNT", "maturity_class": "current", "debt_type": "BORROWINGS_INCL_FINANCE_LEASE"},
    5, "B01a-DN/HN", "321", "Vay và nợ thuê tài chính ngắn hạn", COLB, f"{vn(A['321'])} VND", note="Khớp số dư cuối kỳ TM 16 trang PDF 27, gồm vay ngoài ngân hàng 703.700.000.000")
# --- B03a-DN/HN, trang PDF 7, cột Lũy kế từ đầu năm 2026 (B03 quý III chỉ trình bày lũy kế)
C = {"20": -883015862398, "21": -57353901519, "30": 1828013803822, "36": -340027272520, "40": -225345843229, "50": 719652098195, "60": 522302784849, "61": 259200756, "70": 1242214083800}
assert C["20"] + C["30"] + C["40"] == C["50"] and C["60"] + C["50"] + C["61"] == C["70"] == A["110"]
CF = {"20": "Lưu chuyển tiền thuần từ hoạt động kinh doanh", "30": "Lưu chuyển tiền thuần từ hoạt động đầu tư", "40": "Lưu chuyển tiền thuần từ hoạt động tài chính",
      "21": "Tiền chi để mua sắm, xây dựng TSCĐ", "36": "Cổ tức, lợi nhuận đã trả cho chủ sở hữu"}
for m, c in [("CORP_CFO", "20"), ("CORP_CFI", "30"), ("CORP_CFF", "40")]:
    add(m, "YTD", ty(C[c]), "tỷ VND", AR, 7, "B03a-DN/HN", c, CF[c], COL[1], f"{vn(C[c])} VND", note=(NEG + "; " if C[c] < 0 else "") + "kiểm 20 + 30 + 40 = 50; 60 + 50 + 61 = 70")
add("CORP_CAPEX_CASH", "YTD", ty(-C["21"]), "tỷ VND", {"asset_class": "PPE_AND_INTANGIBLES", "measurement_basis": "CASH_PAID"}, 7, "B03a-DN/HN", "21", CF["21"], COL[1],
    f"{vn(C['21'])} VND, lưu độ lớn dương", note="Số chi âm in trong ngoặc, đã đối chiếu ảnh trang. Nhãn quý III chỉ ghi TSCĐ (hữu hình và vô hình), không gồm tài sản dài hạn khác như bản bán niên")
add("CORP_DIVIDENDS_PAID_CASH", "YTD", ty(-C["36"]), "tỷ VND", {"measurement_basis": "CASH_PAID", "cash_rights_basis": "CONSOLIDATED_DIVIDENDS"}, 7, "B03a-DN/HN", "36", CF["36"], COL[1],
    f"{vn(C['36'])} VND, lưu độ lớn dương", note="Số chi âm in trong ngoặc, đã đối chiếu ảnh trang. Khớp dòng Chi trả cổ tức bằng tiền (340.027.272.520) TM 12 trang PDF 24")
for i, r in enumerate(rows, 1): r["source_obs_id"] = f"{B}-{i:02d}"
# kiểm thứ tự đầu vào biên gộp
ids = {(r["metric_id"], r["period_type"]): r["source_obs_id"] for r in rows}
for r in rows:
    if r["metric_id"] == "CORP_GROSS_MARGIN":
        for k, inp in r["lineage"]["inputs"].items(): assert inp["source_obs_id"] == ids[(k, r["period_type"])], (k, inp)
json.dump(rows, open(sys.argv[1] if len(sys.argv) > 1 else "rows.json", "w"), ensure_ascii=False, indent=1)
print(len(rows))
