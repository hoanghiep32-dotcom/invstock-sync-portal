# Lệnh 16 (27/12/2026): lô NVL_FS_Q3_2026_HOSE_v001 từ BCTC hợp nhất Q3/2026 NVL, bản HOSE tin 2510488
# (kho fs-documents doc_id 8, 94 trang, bản quét, SHA-256 cc2dcc03…). Đọc trực tiếp ảnh trang; số trang theo trang PDF
# (trang in = trang PDF − 6; trang PDF 1-4 là công văn CBTT và giải trình LNST).
# 20 mã CORP active của v006. Dòng HOLD: EPS (2) và vay ngắn hạn, tổng vay (phạm vi TM 24 khác debt_type duy nhất của v006).
import json, sys
from decimal import Decimal
B = "NVL_FS_Q3_2026_HOSE_v001"
SHA = "cc2dcc034e68f707bbe519d24736aa4ba1d43780725a8a5afb16c1628d93d2e3"
SRC = f"BCTC hợp nhất Q3/2026 NVL, bản HOSE tin 2510488, SHA-256 {SHA[:16]}…"
DISC = "2026-11-02"
AR = {"measurement_basis": "AS_REPORTED", "consolidation_basis": "AS_REPORTED_PERIMETER"}
vn = lambda n: (f"({abs(n):,})" if n < 0 else f"{n:,}").replace(",", ".")
ty = lambda v: float(Decimal(v) / Decimal(10**9))
rows = []
def add(m, pt, v, unit, dims, page, form, code, label, col, raw, nature="REPORTED", lineage=None, note=""):
    ps = {"POINT": None, "Q": "2026-07-01", "YTD": "2026-01-01"}[pt]
    loc = f"{SRC}, trang PDF {page} (trang in {page - 6}), {form}, mã số {code} «{label}», cột {col}: {raw}"
    if note: loc += f". {note}"
    r = {"ticker": "NVL", "metric_id": m, "period_type": pt, "period_start": ps, "period_end": "2026-09-30", "scope": "consolidated",
         "value": v, "unit": unit, "dims": dims, "nature": nature, "origin": "issuer", "status": "candidate", "source_vintage": B,
         "source_disclosed_on": DISC, "source_locator": loc}
    if lineage: r["lineage"] = lineage
    rows.append(r)
NEG = "Số âm in trong ngoặc, đã đối chiếu ảnh trang"
# --- B02a-DN/HN, trang PDF 12-13, cột Quý 3/2026 và Kỳ kế toán kết thúc ngày 30/09/2026 (lũy kế 9 tháng), đơn vị VND
B02 = {"01": (5209188121622, 10306740617317), "02": (-89075291040, -90825216694), "10": (5120112830582, 10215915400623),
       "11": (-3359678971130, -6174913953369), "20": (1760433859452, 4041001447254), "30": (1426115020643, 4122487163839),
       "40": (175861831776, 50257307370), "50": (1601976852419, 4172744471209), "51": (-443387730278, -831875423739),
       "52": (-56316846358, -467038215968), "60": (1102272275783, 2873830831502), "61": (1118731451578, 2988780736353),
       "62": (-16459175795, -114949904851), "70": (466, 1245)}
for k in (0, 1):
    g = lambda c: B02[c][k]
    assert g("01") + g("02") == g("10") and g("10") + g("11") == g("20") and g("30") + g("40") == g("50")
    assert g("50") + g("51") + g("52") == g("60") and g("61") + g("62") == g("60")
LBL = {"10": "Doanh thu thuần về bán hàng và cung cấp dịch vụ", "20": "Lợi nhuận gộp về bán hàng và cung cấp dịch vụ",
       "50": "Tổng lợi nhuận kế toán trước thuế", "60": "Lợi nhuận sau thuế TNDN", "61": "Lợi nhuận sau thuế của Công ty mẹ", "70": "Lãi cơ bản trên cổ phiếu"}
COL = ("Quý 3/2026", "Kỳ kế toán kết thúc ngày 30/09/2026")
PG = {"10": 12, "20": 12, "50": 12, "60": 12, "61": 13, "70": 13}
for m, c in [("CORP_REVENUE_NET", "10"), ("CORP_GROSS_PROFIT", "20"), ("CORP_PBT", "50"), ("CORP_NPAT_TOTAL", "60"), ("CORP_NPAT_PARENT", "61")]:
    for k, pt in ((0, "Q"), (1, "YTD")):
        v = B02[c][k]
        note = {"10": "Kiểm 01 + 02 = 10", "20": "Kiểm 10 + 11 = 20", "50": "Kiểm 30 + 40 = 50", "60": "Kiểm 50 + 51 + 52 = 60; khớp thư giải trình LNST trang PDF 3",
                "61": "Kiểm 61 + 62 = 60"}[c] if not (c == "60" and k == 1) else "Kiểm 50 + 51 + 52 = 60"
        add(m, pt, ty(v), "tỷ VND", AR, PG[c], "B02a-DN/HN", c, LBL[c], COL[k], f"{vn(v)} VND", note=note)
EPS_HOLD = ("HOLD: số cổ phần thay đổi trong kỳ: vốn góp (411) tăng từ 20.476.097.640.000 (31/12/2025) lên 24.020.679.720.000 VND (30/09/2026), "
            "thặng dư vốn (412) giảm 1.617.300.095.600 và vốn khác (414) 1.844.087.850.000 về 0 (trang PDF 11). TM 29(a) trang PDF 80 chỉ nêu "
            "bình quân 2.401.260.150 cổ phiếu cho 9 tháng 2026 (2.166.428.649 cho 9 tháng 2025), không nói mẫu số đã điều chỉnh hồi tố cho cổ phiếu "
            "phát hành từ nguồn vốn chủ sở hữu hay chưa, và không trình bày mẫu số quý. Để trống share_adjustment_basis theo lệnh 16 mục 4")
for k, pt in ((0, "Q"), (1, "YTD")):
    v = B02["70"][k]
    add("CORP_EPS_BASIC", pt, v, "VND/cp", {**AR, "eps_basis": "BASIC_AS_REPORTED"}, 13, "B02a-DN/HN", "70", LBL["70"], COL[k], f"{vn(v)} VND/cp", note=EPS_HOLD)
for k, pt in ((0, "Q"), (1, "YTD")):
    gp, rv = B02["20"][k], B02["10"][k]
    add("CORP_GROSS_MARGIN", pt, float(Decimal(100) * Decimal(gp) / Decimal(rv)), "%", {"measurement_basis": "CALCULATED", "consolidation_basis": "AS_REPORTED_PERIMETER"},
        12, "B02a-DN/HN", "20 và 10", "Lợi nhuận gộp / Doanh thu thuần", COL[k], f"100 × {vn(gp)} / {vn(rv)} VND", nature="CALCULATED",
        lineage={"method": "100 * CORP_GROSS_PROFIT / CORP_REVENUE_NET, cùng kỳ, cùng bản, cùng đơn vị (VND gốc); công thức không chạy trong Registry",
                 "formula": "100 * CORP_GROSS_PROFIT / CORP_REVENUE_NET",
                 "inputs": {"CORP_GROSS_PROFIT": {"value": gp, "unit": "VND", "line": "B02a-DN/HN:20", "pdf_page": 12, "source_obs_id": f"{B}-{'03' if k == 0 else '04'}"},
                            "CORP_REVENUE_NET": {"value": rv, "unit": "VND", "line": "B02a-DN/HN:10", "pdf_page": 12, "source_obs_id": f"{B}-{'01' if k == 0 else '02'}"}},
                 "denominator": rv})
# --- B01a-DN/HN, trang PDF 9-11, cột 30/09/2026
A = {"100": 213930995394217, "110": 3751982824164, "111": 1592304472875, "112": 2159678351289, "140": 157246259332793, "141": 157666968308884,
     "142": -420708976091, "200": 44883774063058, "280": 258814769457275, "300": 192485735737604, "310": 99849825362842, "321": 29749596297894,
     "330": 92635910374762, "339": 42663232815899, "400": 66329033719671, "440": 258814769457275}
L310 = [7637938315435, 23446374569448, 215190178, 2884555883645, 50388911505, 20883953962139, 1592042654, 15157752274209, 29749596297894, 32623208386, 4834707349]
L330 = [733470483831, 219306309539, 32295892711776, 42663232815899, 16321825569565, 402182484152]
T24A = [7958480828662, 12503413285455, 9259346191168, -24732127645, -9098821758, 62186942012]
T24B = [24930442710825, 9565123642300, 2895130000000, 5317290185569, -13972602740, -30781120055]
assert sum(T24A) == A["321"] and sum(T24B) == A["339"]
assert sum(L310) == A["310"] and sum(L330) == A["330"] and A["310"] + A["330"] == A["300"]
assert A["100"] + A["200"] == A["280"] == A["440"] == A["300"] + A["400"]
assert A["111"] + A["112"] == A["110"] and A["141"] + A["142"] == A["140"]
COLB = "30/09/2026"
add("CORP_ASSETS", "POINT", ty(A["280"]), "tỷ VND", AR, 10, "B01a-DN/HN", "280", "Tổng tài sản", COLB, f"{vn(A['280'])} VND", note="Kiểm 100 + 200 = 280 = 440")
add("CORP_EQUITY_TOTAL", "POINT", ty(A["400"]), "tỷ VND", AR, 11, "B01a-DN/HN", "400", "Vốn chủ sở hữu", COLB, f"{vn(A['400'])} VND", note="Kiểm 300 + 400 = 440; đã gồm 429 lợi ích cổ đông không kiểm soát")
add("CORP_CASH_EQUIVALENTS", "POINT", ty(A["110"]), "tỷ VND", AR, 9, "B01a-DN/HN", "110", "Tiền và các khoản tương đương tiền", COLB, f"{vn(A['110'])} VND", note="Kiểm 111 + 112 = 110, khớp B03a mã số 70 trang PDF 15")
add("CORP_INVENTORY_GROSS", "POINT", ty(A["141"]), "tỷ VND", {"measurement_basis": "GROSS_COST"}, 9, "B01a-DN/HN", "141", "Hàng tồn kho", COLB, f"{vn(A['141'])} VND", note="Kiểm 141 + 142 = 140; chủ yếu bất động sản dở dang và để bán (TM 10(a))")
add("CORP_INVENTORY_ALLOWANCE", "POINT", ty(-A["142"]), "tỷ VND", {"measurement_basis": "ALLOWANCE_MAGNITUDE"}, 9, "B01a-DN/HN", "142", "Dự phòng giảm giá hàng tồn kho", COLB,
    f"{vn(A['142'])} VND, lưu độ lớn dương", note="Số gốc âm in trong ngoặc, đã đối chiếu ảnh trang")
add("CORP_INVENTORY_NET", "POINT", ty(A["140"]), "tỷ VND", AR, 9, "B01a-DN/HN", "140", "Hàng tồn kho", COLB, f"{vn(A['140'])} VND", note="Kiểm 141 + 142 = 140")
BORROW_HOLD = ("HOLD: TM 24 trang PDF 55 cho thấy dòng vay GỒM trái phiếu (ngắn hạn 12.503.413.285.455, dài hạn 9.565.123.642.300), vay bên thứ ba, "
               "vay bên liên quan và (dài hạn) «hợp tác đầu tư» 5.317.290.185.569, trừ chi phí phát hành trái phiếu, chi phí liên quan khoản vay và lãi vay trả trước; "
               "KHÔNG có khoản nợ thuê tài chính nào trong TM 24, nhãn dòng in là «Vay» chứ không phải «Vay và nợ thuê tài chính». "
               "v006 chỉ có debt_type BORROWINGS_INCL_FINANCE_LEASE nên phạm vi không khớp; để trống debt_type theo lệnh 16 mục 4, chờ Research quyết định")
add("CORP_SHORT_TERM_BORROWINGS", "POINT", ty(A["321"]), "tỷ VND", {"measurement_basis": "CARRYING_AMOUNT", "maturity_class": "current"},
    11, "B01a-DN/HN", "321", "Vay ngắn hạn", COLB, f"{vn(A['321'])} VND", note=BORROW_HOLD + ". Kiểm tổng 311…323 = 310 và tổng các dòng TM 24(a) = 321")
tot = A["321"] + A["339"]
add("CORP_BORROWINGS_TOTAL", "POINT", ty(tot), "tỷ VND", {"measurement_basis": "CARRYING_AMOUNT", "maturity_class": "ALL"},
    11, "B01a-DN/HN", "321 + 339", "Vay ngắn hạn + Vay dài hạn", COLB, f"{vn(A['321'])} + {vn(A['339'])} = {vn(tot)} VND", nature="CALCULATED",
    note=BORROW_HOLD + ". Dòng 339 được in (không cần đối chiếu 330); kiểm tổng 334…343 = 330 và tổng các dòng TM 24(b) = 339",
    lineage={"method": "B01.321 + B01.339, cả hai dòng được in", "formula": "B01a-DN/HN:321 + B01a-DN/HN:339", "formula_executed_by_registry": False,
             "document_sha256": SHA, "pdf_page": 11, "form": "B01a-DN/HN", "scope": "consolidated", "column": COLB, "raw_unit": "VND",
             "inputs": {"321": {"name_vi": "Vay ngắn hạn", "raw_value": A["321"], "nature": "REPORTED", "printed": True, "source_obs_id": "PLACEHOLDER_321"},
                        "339": {"name_vi": "Vay dài hạn", "raw_value": A["339"], "nature": "REPORTED", "printed": True}},
             "total_raw_vnd": tot})
# --- B03a-DN/HN, trang PDF 14-15, cột Kỳ kế toán kết thúc ngày 30/09/2026 (B03 chỉ trình bày lũy kế)
C = {"20": -5363848694847, "21": -448064575298, "30": 5015889389831, "36": -10450000000, "40": -252087784224, "50": -600047089240, "60": 4352030381743, "61": -468339, "70": 3751982824164}
assert C["20"] + C["30"] + C["40"] == C["50"] and C["60"] + C["50"] + C["61"] == C["70"] == A["110"]
CF = {"20": "Lưu chuyển tiền thuần từ hoạt động kinh doanh", "30": "Lưu chuyển tiền thuần từ hoạt động đầu tư", "40": "Lưu chuyển thuần từ hoạt động tài chính",
      "21": "Tiền chi để mua sắm, xây dựng TSCĐ và các tài sản dài hạn khác", "36": "Tiền chi trả cổ tức, lợi nhuận đã trả cho chủ sở hữu"}
CPG = {"20": 14, "30": 14, "21": 14, "40": 15, "36": 15}
for m, c in [("CORP_CFO", "20"), ("CORP_CFI", "30"), ("CORP_CFF", "40")]:
    add(m, "YTD", ty(C[c]), "tỷ VND", AR, CPG[c], "B03a-DN/HN", c, CF[c], COL[1], f"{vn(C[c])} VND", note=(NEG + "; " if C[c] < 0 else "") + "kiểm 20 + 30 + 40 = 50; 60 + 50 + 61 = 70")
add("CORP_CAPEX_CASH", "YTD", ty(-C["21"]), "tỷ VND", {"asset_class": "PPE_AND_INTANGIBLES", "measurement_basis": "CASH_PAID"}, 14, "B03a-DN/HN", "21", CF["21"], COL[1],
    f"{vn(C['21'])} VND, lưu độ lớn dương", note="Số chi âm in trong ngoặc, đã đối chiếu ảnh trang. Nhãn in là nhãn chuẩn B03 mã số 21 (gồm «các tài sản dài hạn khác»), không tách được phần khác")
add("CORP_DIVIDENDS_PAID_CASH", "YTD", ty(-C["36"]), "tỷ VND", {"measurement_basis": "CASH_PAID", "cash_rights_basis": "CONSOLIDATED_DIVIDENDS"}, 15, "B03a-DN/HN", "36", CF["36"], COL[1],
    f"{vn(C['36'])} VND, lưu độ lớn dương", note="Số chi âm in trong ngoặc, đã đối chiếu ảnh trang. Công ty mẹ không chia cổ tức trong kỳ; khoản chi thuộc báo cáo hợp nhất (TM 19 phải trả cổ tức 215.190.178)")
for i, r in enumerate(rows, 1): r["source_obs_id"] = f"{B}-{i:02d}"
ids = {(r["metric_id"], r["period_type"]): r["source_obs_id"] for r in rows}
for r in rows:
    if r["metric_id"] == "CORP_GROSS_MARGIN":
        for k, inp in r["lineage"]["inputs"].items(): assert inp["source_obs_id"] == ids[(k, r["period_type"])], (k, inp)
    if r["metric_id"] == "CORP_BORROWINGS_TOTAL":
        r["lineage"]["inputs"]["321"]["source_obs_id"] = ids[("CORP_SHORT_TERM_BORROWINGS", "POINT")]
json.dump(rows, open(sys.argv[1], "w"), ensure_ascii=False, indent=1)
print(len(rows))
