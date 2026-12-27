# Lệnh 16 (27/12/2026): lô FPT_FS_Q3_2026_HOSE_v001 từ BCTC hợp nhất Q3/2026 FPT, bản HOSE tin 2508914
# (kho fs-documents doc_id 9, 54 trang, bản quét, SHA-256 e32a7edb…). Đọc trực tiếp ảnh trang; số trang theo trang PDF (trang in = PDF − 1).
# Lưu ý phạm vi: từ 01/01/2026 FPT thôi hợp nhất Công ty Cổ phần Viễn thông FPT (FTEL), chuyển sang phương pháp vốn chủ sở hữu (TM 1, trang PDF 14);
# số liệu 2026 theo phạm vi hợp nhất như báo cáo (AS_REPORTED_PERIMETER), không so sánh trực tiếp với 2025.
# 20 mã CORP active của v006. Dòng HOLD: EPS quý (TM 27 chỉ trình bày lũy kế, EPS quý không tái lập được).
import json, sys
from decimal import Decimal
B = "FPT_FS_Q3_2026_HOSE_v001"
SHA = "e32a7edba4e40fd08af58587abaf8b95c9c7b70cd120c14e5f33b6153b1c9e14"
SRC = f"BCTC hợp nhất Q3/2026 FPT, bản HOSE tin 2508914, SHA-256 {SHA[:16]}…"
DISC = "2026-10-28"
AR = {"measurement_basis": "AS_REPORTED", "consolidation_basis": "AS_REPORTED_PERIMETER"}
PERIM = "Phạm vi hợp nhất 2026 không gồm FTEL (hạch toán vốn chủ sở hữu từ 01/01/2026, TM 1 trang PDF 14)"
vn = lambda n: (f"({abs(n):,})" if n < 0 else f"{n:,}").replace(",", ".")
ty = lambda v: float(Decimal(v) / Decimal(10**9))
rows = []
def add(m, pt, v, unit, dims, page, form, code, label, col, raw, nature="REPORTED", lineage=None, note=""):
    ps = {"POINT": None, "Q": "2026-07-01", "YTD": "2026-01-01"}[pt]
    loc = f"{SRC}, trang PDF {page} (trang in {page - 1}), {form}, mã số {code} «{label}», cột {col}: {raw}"
    if note: loc += f". {note}"
    r = {"ticker": "FPT", "metric_id": m, "period_type": pt, "period_start": ps, "period_end": "2026-09-30", "scope": "consolidated",
         "value": v, "unit": unit, "dims": dims, "nature": nature, "origin": "issuer", "status": "candidate", "source_vintage": B,
         "source_disclosed_on": DISC, "source_locator": loc}
    if lineage: r["lineage"] = lineage
    rows.append(r)
NEG = "Số âm in trong ngoặc, đã đối chiếu ảnh trang"
# --- B02a-DN/HN, trang PDF 7 (khổ ngang), cột Quý III năm 2026 và Lũy kế năm 2026, đơn vị VND.
# Mẫu FPT in chi phí (02, 11, 23, 25, 26, 32, 51, 52) là số dương mang nghĩa trừ; số trong ngoặc ở 32, 52 là số giảm chi phí.
B02 = {"01": (13823172315922, 40119350007425), "02": (69013312527, 96690336056), "10": (13754159003395, 40022659671369),
       "11": (9489817308109, 27233683805181), "20": (4264341695286, 12788975866188), "22": (529985435649, 1528551393772),
       "23": (319471181265, 988249944400), "25": (1057876637211, 3209266638509), "26": (1186917791116, 3679874559932),
       "27": (796904312086, 2220302808436), "30": (3026965833429, 8660438925555), "31": (22603664815, 112480376693),
       "32": (-6354925029, 2758562815), "40": (28958589844, 109721813878), "50": (3055924423273, 8770160739433),
       "51": (360533794568, 1083828799171), "52": (-33922908544, -90110530089), "60": (2729313537249, 7776442470351),
       "61": (2723122579228, 7778081180761), "62": (6190958021, -1638710410), "70": (1174, 4142)}
for k in (0, 1):
    g = lambda c: B02[c][k]
    assert g("01") - g("02") == g("10") and g("10") - g("11") == g("20")
    assert g("20") + g("22") - g("23") - g("25") - g("26") + g("27") == g("30")
    assert g("31") - g("32") == g("40") and g("30") + g("40") == g("50")
    assert g("50") - g("51") - g("52") == g("60") and g("61") + g("62") == g("60")
LBL = {"10": "Doanh thu thuần về bán hàng và cung cấp dịch vụ", "20": "Lợi nhuận gộp về bán hàng và cung cấp dịch vụ",
       "50": "Tổng lợi nhuận kế toán trước thuế", "60": "Lợi nhuận sau thuế thu nhập doanh nghiệp", "61": "Lợi nhuận sau thuế của Cổ đông Công ty mẹ", "70": "Lãi cơ bản trên cổ phiếu"}
COL = ("Quý III năm 2026", "Lũy kế năm 2026")
NOTE = {"10": "Kiểm 01 − 02 = 10", "20": "Kiểm 10 − 11 = 20", "50": "Kiểm 30 + 40 = 50 và 20 + 22 − 23 − 25 − 26 + 27 = 30", "60": "Kiểm 50 − 51 − 52 = 60", "61": "Kiểm 61 + 62 = 60"}
for m, c in [("CORP_REVENUE_NET", "10"), ("CORP_GROSS_PROFIT", "20"), ("CORP_PBT", "50"), ("CORP_NPAT_TOTAL", "60"), ("CORP_NPAT_PARENT", "61")]:
    for k, pt in ((0, "Q"), (1, "YTD")):
        v = B02[c][k]
        add(m, pt, ty(v), "tỷ VND", AR, 7, "B02a-DN/HN", c, LBL[c], COL[k], f"{vn(v)} VND", note=NOTE[c] + ". " + PERIM)
EPS_Q_HOLD = ("HOLD: TM 27 trang PDF 46 chỉ trình bày mẫu số lũy kế (bình quân 1.877.959.945 cổ phiếu), không có mẫu số quý; EPS quý in 1.174 không tái lập được "
              "từ LNST cổ đông công ty mẹ quý 2.723.122.579.228 VND với số cổ phiếu lưu hành khoảng 1,878–1,886 tỷ cp (2.723.122.579.228 / 1.174 ≈ 2,32 tỷ cp). "
              "Có trả cổ tức bằng cổ phiếu ngày 21/9/2026 nên không xác định được căn cứ điều chỉnh của EPS quý. Để trống share_adjustment_basis theo lệnh 16 mục 4")
EPS_Y_BASIS = ("TM 27 trang PDF 46: lãi cơ bản = LNST phân bổ cổ đông công ty mẹ / số bình quân gia quyền cổ phiếu phổ thông lưu hành, điều chỉnh cho cổ phiếu thưởng phát hành "
               "trong kỳ; 7.778.081.180.761 VND / 1.877.959.945 cp = 4.142; cổ tức bằng cổ phiếu ngày 21/9/2026 đã điều chỉnh hồi tố mẫu số kỳ so sánh (1.698.470.616 → 1.869.871.842 cp)")
add("CORP_EPS_BASIC", "Q", B02["70"][0], "VND/cp", {**AR, "eps_basis": "BASIC_AS_REPORTED"}, 7, "B02a-DN/HN", "70", LBL["70"], COL[0], f"{vn(B02['70'][0])} VND/cp", note=EPS_Q_HOLD)
assert round(Decimal(7778081180761) / Decimal(1877959945)) == 4142
add("CORP_EPS_BASIC", "YTD", B02["70"][1], "VND/cp", {**AR, "eps_basis": "BASIC_AS_REPORTED", "share_adjustment_basis": EPS_Y_BASIS}, 7, "B02a-DN/HN", "70", LBL["70"], COL[1],
    f"{vn(B02['70'][1])} VND/cp", note="Khớp TM 27 trang PDF 46")
for k, pt in ((0, "Q"), (1, "YTD")):
    gp, rv = B02["20"][k], B02["10"][k]
    add("CORP_GROSS_MARGIN", pt, float(Decimal(100) * Decimal(gp) / Decimal(rv)), "%", {"measurement_basis": "CALCULATED", "consolidation_basis": "AS_REPORTED_PERIMETER"},
        7, "B02a-DN/HN", "20 và 10", "Lợi nhuận gộp / Doanh thu thuần", COL[k], f"100 × {vn(gp)} / {vn(rv)} VND", nature="CALCULATED",
        lineage={"method": "100 * CORP_GROSS_PROFIT / CORP_REVENUE_NET, cùng kỳ, cùng bản, cùng đơn vị (VND gốc); công thức không chạy trong Registry",
                 "formula": "100 * CORP_GROSS_PROFIT / CORP_REVENUE_NET",
                 "inputs": {"CORP_GROSS_PROFIT": {"value": gp, "unit": "VND", "line": "B02a-DN/HN:20", "pdf_page": 7, "source_obs_id": f"{B}-{'03' if k == 0 else '04'}"},
                            "CORP_REVENUE_NET": {"value": rv, "unit": "VND", "line": "B02a-DN/HN:10", "pdf_page": 7, "source_obs_id": f"{B}-{'01' if k == 0 else '02'}"}},
                 "denominator": rv})
# --- B01a-DN/HN, trang PDF 3-6, cột 30/09/2026
A = {"100": 45976740865120, "110": 7377342139505, "111": 5219553844688, "112": 2157788294817, "120": 21449651162976, "130": 13064323809543,
     "140": 1965416717174, "141": 2034816696475, "142": -69399979301, "160": 2120007035922, "200": 29352751853183, "280": 75329492718303,
     "300": 31290111378462, "310": 27787111795138, "321": 14316470885927, "330": 3502999583324, "339": 2279969178159, "400": 44039381339841, "440": 75329492718303}
L310 = [1907083050630, 761185251149, 20499533335, 1545131912654, 3633275734501, 969039203819, 156498540977, 2164614328538, 546789521169, 14316470885927, 289577357611, 1476946474828]
L330 = [273478506120, 143261843969, 2279969178159, 302319366052, 503778592741, 192096283]
assert sum(L310) == A["310"] and sum(L330) == A["330"] and A["310"] + A["330"] == A["300"]
assert A["110"] + A["120"] + A["130"] + A["140"] + A["160"] == A["100"]
assert A["100"] + A["200"] == A["280"] == A["440"] == A["300"] + A["400"]
assert A["111"] + A["112"] == A["110"] and A["141"] + A["142"] == A["140"]
T21S = {"Vay ngắn hạn các ngân hàng": 13824257149723, "Vay dài hạn đến hạn trả": 491980478973, "Nợ thuê tài chính dài hạn đến hạn trả": 233257231}
T21L = {"Vay ngân hàng": 2279199828661, "Nợ thuê tài chính": 769349498}
assert sum(T21S.values()) == A["321"] and sum(T21L.values()) == A["339"]
COLB = "30/09/2026"
add("CORP_ASSETS", "POINT", ty(A["280"]), "tỷ VND", AR, 4, "B01a-DN/HN", "280", "Tổng cộng tài sản", COLB, f"{vn(A['280'])} VND", note="Kiểm 100 + 200 = 280 = 440. " + PERIM)
add("CORP_EQUITY_TOTAL", "POINT", ty(A["400"]), "tỷ VND", AR, 6, "B01a-DN/HN", "400", "Vốn chủ sở hữu", COLB, f"{vn(A['400'])} VND", note="Kiểm 300 + 400 = 440; đã gồm 429 lợi ích cổ đông không kiểm soát 1.165.791.218.519")
add("CORP_CASH_EQUIVALENTS", "POINT", ty(A["110"]), "tỷ VND", AR, 3, "B01a-DN/HN", "110", "Tiền và các khoản tương đương tiền", COLB, f"{vn(A['110'])} VND", note="Kiểm 111 + 112 = 110, khớp B03a mã số 70 trang PDF 11")
add("CORP_INVENTORY_GROSS", "POINT", ty(A["141"]), "tỷ VND", {"measurement_basis": "GROSS_COST"}, 3, "B01a-DN/HN", "141", "Hàng tồn kho", COLB, f"{vn(A['141'])} VND", note="Kiểm 141 + 142 = 140")
add("CORP_INVENTORY_ALLOWANCE", "POINT", ty(-A["142"]), "tỷ VND", {"measurement_basis": "ALLOWANCE_MAGNITUDE"}, 3, "B01a-DN/HN", "142", "Dự phòng giảm giá hàng tồn kho", COLB,
    f"{vn(A['142'])} VND, lưu độ lớn dương", note="Số gốc âm in trong ngoặc, đã đối chiếu ảnh trang")
add("CORP_INVENTORY_NET", "POINT", ty(A["140"]), "tỷ VND", AR, 3, "B01a-DN/HN", "140", "Hàng tồn kho", COLB, f"{vn(A['140'])} VND", note="Kiểm 141 + 142 = 140")
SCOPE = "Phạm vi theo TM 21 trang PDF 40: gồm vay ngân hàng và nợ thuê tài chính; KHÔNG có trái phiếu (TM 21 không có dòng trái phiếu)"
add("CORP_SHORT_TERM_BORROWINGS", "POINT", ty(A["321"]), "tỷ VND", {"measurement_basis": "CARRYING_AMOUNT", "maturity_class": "current", "debt_type": "BORROWINGS_INCL_FINANCE_LEASE"},
    5, "B01a-DN/HN", "321", "Vay và nợ thuê tài chính ngắn hạn", COLB, f"{vn(A['321'])} VND",
    note=SCOPE + f": vay ngắn hạn ngân hàng {vn(T21S['Vay ngắn hạn các ngân hàng'])} + vay dài hạn đến hạn trả {vn(T21S['Vay dài hạn đến hạn trả'])} + nợ thuê tài chính đến hạn trả {vn(T21S['Nợ thuê tài chính dài hạn đến hạn trả'])} = 321; kiểm tổng 311…323 = 310")
tot = A["321"] + A["339"]
add("CORP_BORROWINGS_TOTAL", "POINT", ty(tot), "tỷ VND", {"measurement_basis": "CARRYING_AMOUNT", "maturity_class": "ALL", "debt_type": "BORROWINGS_INCL_FINANCE_LEASE"},
    5, "B01a-DN/HN", "321 + 339", "Vay và nợ thuê tài chính ngắn hạn + dài hạn", COLB, f"{vn(A['321'])} + {vn(A['339'])} = {vn(tot)} VND", nature="CALCULATED",
    note=SCOPE + f"; dài hạn = vay ngân hàng {vn(T21L['Vay ngân hàng'])} + nợ thuê tài chính {vn(T21L['Nợ thuê tài chính'])} = 339. Dòng 339 được in (không cần đối chiếu 330); kiểm tổng 337…344 = 330",
    lineage={"method": "B01.321 + B01.339, cả hai dòng được in", "formula": "B01a-DN/HN:321 + B01a-DN/HN:339", "formula_executed_by_registry": False,
             "document_sha256": SHA, "pdf_page": 5, "form": "B01a-DN/HN", "scope": "consolidated", "column": COLB, "raw_unit": "VND",
             "inputs": {"321": {"name_vi": "Vay và nợ thuê tài chính ngắn hạn", "raw_value": A["321"], "nature": "REPORTED", "printed": True, "source_obs_id": "PLACEHOLDER_321"},
                        "339": {"name_vi": "Vay và nợ thuê tài chính dài hạn", "raw_value": A["339"], "nature": "REPORTED", "printed": True}},
             "tm21_breakdown_page": 40, "tm21_current": T21S, "tm21_noncurrent": T21L, "includes_bonds": False, "includes_finance_lease": True,
             "total_raw_vnd": tot})
# --- B03a-DN/HN, trang PDF 10-11, cột Từ ngày 01/01/2026 đến ngày 30/09/2026 (B03 chỉ trình bày lũy kế)
C = {"20": 951977889614, "21": -2028801162827, "30": -5543350707262, "36": -1716369021583, "40": 1474947550802, "50": -3116425266846, "60": 10522105729992, "61": -28338323641, "70": 7377342139505}
assert C["20"] + C["30"] + C["40"] == C["50"] and C["60"] + C["50"] + C["61"] == C["70"] == A["110"]
CF = {"20": "Lưu chuyển tiền thuần từ/(sử dụng vào) hoạt động kinh doanh", "30": "Lưu chuyển tiền thuần từ/(sử dụng vào) hoạt động đầu tư", "40": "Lưu chuyển tiền thuần từ/(sử dụng vào) hoạt động tài chính",
      "21": "Tiền chi mua sắm, xây dựng tài sản cố định và các tài sản dài hạn khác", "36": "Cổ tức, lợi nhuận đã trả cho chủ sở hữu"}
CPG = {"20": 10, "30": 10, "21": 10, "40": 11, "36": 11}
CCOL = "Từ ngày 01/01/2026 đến ngày 30/09/2026"
for m, c in [("CORP_CFO", "20"), ("CORP_CFI", "30"), ("CORP_CFF", "40")]:
    extra = "; gồm mã số 26b tiền tại công ty con lúc mất quyền kiểm soát (713.425.316.747)" if c == "30" else ""
    add(m, "YTD", ty(C[c]), "tỷ VND", AR, CPG[c], "B03a-DN/HN", c, CF[c], CCOL, f"{vn(C[c])} VND", note=(NEG + "; " if C[c] < 0 else "") + "kiểm 20 + 30 + 40 = 50; 60 + 50 + 61 = 70" + extra)
add("CORP_CAPEX_CASH", "YTD", ty(-C["21"]), "tỷ VND", {"asset_class": "PPE_AND_INTANGIBLES", "measurement_basis": "CASH_PAID"}, 10, "B03a-DN/HN", "21", CF["21"], CCOL,
    f"{vn(C['21'])} VND, lưu độ lớn dương", note="Số chi âm in trong ngoặc, đã đối chiếu ảnh trang. Nhãn in là nhãn chuẩn B03 mã số 21 (gồm «các tài sản dài hạn khác»), không tách được phần khác")
add("CORP_DIVIDENDS_PAID_CASH", "YTD", ty(-C["36"]), "tỷ VND", {"measurement_basis": "CASH_PAID", "cash_rights_basis": "CONSOLIDATED_DIVIDENDS"}, 11, "B03a-DN/HN", "36", CF["36"], CCOL,
    f"{vn(C['36'])} VND, lưu độ lớn dương", note="Số chi âm in trong ngoặc, đã đối chiếu ảnh trang")
for i, r in enumerate(rows, 1): r["source_obs_id"] = f"{B}-{i:02d}"
ids = {(r["metric_id"], r["period_type"]): r["source_obs_id"] for r in rows}
for r in rows:
    if r["metric_id"] == "CORP_GROSS_MARGIN":
        for k, inp in r["lineage"]["inputs"].items(): assert inp["source_obs_id"] == ids[(k, r["period_type"])], (k, inp)
    if r["metric_id"] == "CORP_BORROWINGS_TOTAL":
        r["lineage"]["inputs"]["321"]["source_obs_id"] = ids[("CORP_SHORT_TERM_BORROWINGS", "POINT")]
json.dump(rows, open(sys.argv[1], "w"), ensure_ascii=False, indent=1)
print(len(rows))
