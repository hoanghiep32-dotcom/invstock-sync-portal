# Lệnh 18 (27/12/2026): lô HPG_FS_Q3_2026_HOSE_v001 và MSN_FS_Q3_2026_HOSE_v001 từ BCTC hợp nhất Q3/2026 bản HOSE
# (kho fs-documents doc 10 HPG, 36 trang; doc 11 MSN, 75 trang, bản quét). Đọc trực tiếp ảnh trang, mọi phép cộng kiểm bằng assert.
# 20 mã CORP active của v006. Quy tắc lệnh 18: EPS chỉ hợp lệ khi tái lập được từ mẫu số bình quân trong thuyết minh;
# nợ vay gồm trái phiếu hoặc phạm vi không rõ thì HOLD (để trống debt_type), không xếp vào BORROWINGS_INCL_FINANCE_LEASE.
# Chạy: python3 gen_hpg_msn_fs_q3_2026_hose.py <repo>
import json, sys, pathlib
from decimal import Decimal
root = pathlib.Path(sys.argv[1])
AR = {"measurement_basis": "AS_REPORTED", "consolidation_basis": "AS_REPORTED_PERIMETER"}
vn = lambda n: (f"({abs(n):,})" if n < 0 else f"{n:,}").replace(",", ".")

def build(cfg):
    B, SHA, DISC, OFF, UNIT, DIV = cfg["B"], cfg["SHA"], cfg["DISC"], cfg["OFF"], cfg["UNIT"], cfg["DIV"]
    src = f"BCTC hợp nhất Q3/2026 {cfg['T']}, bản HOSE tin {cfg['NEWS']}, SHA-256 {SHA[:16]}…"
    ty = lambda v: float(Decimal(v) / Decimal(DIV))
    rows = []
    def add(m, pt, v, unit, dims, page, form, code, label, col, raw, nature="REPORTED", lineage=None, note=""):
        ps = {"POINT": None, "Q": "2026-07-01", "YTD": "2026-01-01"}[pt]
        loc = f"{src}, trang PDF {page} (trang in {page - OFF}), {form}, mã số {code} «{label}», cột {col}: {raw}"
        if note: loc += f". {note}"
        r = {"ticker": cfg["T"], "metric_id": m, "period_type": pt, "period_start": ps, "period_end": "2026-09-30", "scope": "consolidated",
             "value": v, "unit": unit, "dims": dims, "nature": nature, "origin": "issuer", "status": "candidate", "source_vintage": B,
             "source_disclosed_on": DISC, "source_locator": loc}
        if lineage: r["lineage"] = lineage
        rows.append(r)
    P = cfg["PERIM"]
    B02, L, pg, COL = cfg["B02"], cfg["B02L"], cfg["B02P"], cfg["B02C"]
    for k in (0, 1):
        g = lambda c: B02[c][k]
        assert g("01") - g("02") == g("10") and g("10") - g("11") == g("20")
        assert g("20") + g("21") + g("22") - g("23") + g("27") - g("25") - g("26") == g("30")
        assert g("31") - g("32") == g("40") and g("30") + g("40") == g("50")
        assert g("50") - g("51") - g("52") == g("60") and g("61") + g("62") == g("60")
    NOTE = {"10": "Kiểm 01 − 02 = 10", "20": "Kiểm 10 − 11 = 20", "50": "Kiểm 30 + 40 = 50 và 20 + 21 + 22 − 23 + 27 − 25 − 26 = 30", "60": "Kiểm 50 − 51 − 52 = 60", "61": "Kiểm 61 + 62 = 60"}
    for m, c in [("CORP_REVENUE_NET", "10"), ("CORP_GROSS_PROFIT", "20"), ("CORP_PBT", "50"), ("CORP_NPAT_TOTAL", "60"), ("CORP_NPAT_PARENT", "61")]:
        for k, pt in ((0, "Q"), (1, "YTD")):
            v = B02[c][k]
            add(m, pt, ty(v), "tỷ VND", AR, pg[c], "B02a-DN/HN", c, L[c], COL[k], f"{vn(v)} {UNIT}", note=NOTE[c] + ". " + P)
    for e in cfg.get("EPS", []):
        add("CORP_EPS_BASIC", e["pt"], e["v"], "VND/cp", {**AR, "eps_basis": "BASIC_AS_REPORTED", **({"share_adjustment_basis": e["basis"]} if e.get("basis") else {})},
            e["page"], "B02a-DN/HN", "70", "Lãi cơ bản trên cổ phiếu", COL[0 if e["pt"] == "Q" else 1], f"{vn(e['v'])} VND/cp", note=e["note"])
    for k, pt in ((0, "Q"), (1, "YTD")):
        gp, rv = B02["20"][k], B02["10"][k]
        add("CORP_GROSS_MARGIN", pt, float(Decimal(100) * Decimal(gp) / Decimal(rv)), "%", {"measurement_basis": "CALCULATED", "consolidation_basis": "AS_REPORTED_PERIMETER"},
            pg["20"], "B02a-DN/HN", "20 và 10", "Lợi nhuận gộp / Doanh thu thuần", COL[k], f"100 × {vn(gp)} / {vn(rv)} {UNIT}", nature="CALCULATED",
            lineage={"method": f"100 * CORP_GROSS_PROFIT / CORP_REVENUE_NET, cùng kỳ, cùng bản, cùng đơn vị ({UNIT} gốc); công thức không chạy trong Registry",
                     "formula": "100 * CORP_GROSS_PROFIT / CORP_REVENUE_NET",
                     "inputs": {"CORP_GROSS_PROFIT": {"value": gp, "unit": UNIT, "line": "B02a-DN/HN:20", "pdf_page": pg["20"], "source_obs_id": f"{B}-{'03' if k == 0 else '04'}"},
                                "CORP_REVENUE_NET": {"value": rv, "unit": UNIT, "line": "B02a-DN/HN:10", "pdf_page": pg["10"], "source_obs_id": f"{B}-{'01' if k == 0 else '02'}"}},
                     "denominator": rv})
    A, AP, AL = cfg["A"], cfg["AP"], cfg["AL"]
    assert sum(cfg["L100"]) == A["100"] and sum(cfg["L310"]) == A["310"] and sum(cfg["L330"]) == A["330"]
    assert A["310"] + A["330"] == A["300"] and A["100"] + A["200"] == A["280"] == A["300"] + A["400"]
    assert A["111"] + A["112"] == A["110"] and A["141"] + A["142"] == A["140"]
    C = "30/09/2026"
    add("CORP_ASSETS", "POINT", ty(A["280"]), "tỷ VND", AR, AP["280"], "B01a-DN/HN", "280", AL["280"], C, f"{vn(A['280'])} {UNIT}", note="Kiểm 100 + 200 = 280 = 300 + 400. " + P)
    add("CORP_EQUITY_TOTAL", "POINT", ty(A["400"]), "tỷ VND", AR, AP["400"], "B01a-DN/HN", "400", AL["400"], C, f"{vn(A['400'])} {UNIT}", note=f"Kiểm 300 + 400 = 440; đã gồm 429 lợi ích cổ đông không kiểm soát {vn(A['429'])} {UNIT}")
    add("CORP_CASH_EQUIVALENTS", "POINT", ty(A["110"]), "tỷ VND", AR, AP["110"], "B01a-DN/HN", "110", "Tiền và các khoản tương đương tiền", C, f"{vn(A['110'])} {UNIT}", note=f"Kiểm 111 + 112 = 110, khớp B03 mã số 70 trang PDF {cfg['CF70P']}")
    add("CORP_INVENTORY_GROSS", "POINT", ty(A["141"]), "tỷ VND", {"measurement_basis": "GROSS_COST"}, AP["110"], "B01a-DN/HN", "141", "Hàng tồn kho", C, f"{vn(A['141'])} {UNIT}", note="Kiểm 141 + 142 = 140")
    add("CORP_INVENTORY_ALLOWANCE", "POINT", ty(-A["142"]), "tỷ VND", {"measurement_basis": "ALLOWANCE_MAGNITUDE"}, AP["110"], "B01a-DN/HN", "142", "Dự phòng giảm giá hàng tồn kho", C,
        f"{vn(A['142'])} {UNIT}, lưu độ lớn dương", note="Số gốc âm in trong ngoặc, đã đối chiếu ảnh trang")
    add("CORP_INVENTORY_NET", "POINT", ty(A["140"]), "tỷ VND", AR, AP["110"], "B01a-DN/HN", "140", "Hàng tồn kho", C, f"{vn(A['140'])} {UNIT}", note="Kiểm 141 + 142 = 140")
    # Nợ vay: HOLD theo lệnh 18 mục 3 (để trống debt_type)
    add("CORP_SHORT_TERM_BORROWINGS", "POINT", ty(A["321"]), "tỷ VND", {"measurement_basis": "CARRYING_AMOUNT", "maturity_class": "current"},
        AP["321"], "B01a-DN/HN", "321", AL["321"], C, f"{vn(A['321'])} {UNIT}", note=cfg["BORR_HOLD"] + "; kiểm tổng 311…323 = 310")
    tot = A["321"] + A["339"]
    add("CORP_BORROWINGS_TOTAL", "POINT", ty(tot), "tỷ VND", {"measurement_basis": "CARRYING_AMOUNT", "maturity_class": "ALL"},
        AP["321"], "B01a-DN/HN", "321 + 339", f"{AL['321']} + {AL['339']}", C, f"{vn(A['321'])} + {vn(A['339'])} = {vn(tot)} {UNIT}", nature="CALCULATED",
        note=cfg["BORR_HOLD"] + "; dòng 339 được in; kiểm tổng 331…343 = 330",
        lineage={"method": "B01.321 + B01.339, cả hai dòng được in", "formula": "B01a-DN/HN:321 + B01a-DN/HN:339", "formula_executed_by_registry": False,
                 "document_sha256": SHA, "pdf_page": AP["321"], "form": "B01a-DN/HN", "scope": "consolidated", "column": C, "raw_unit": UNIT,
                 "inputs": {"321": {"name_vi": AL["321"], "raw_value": A["321"], "nature": "REPORTED", "printed": True, "source_obs_id": "PLACEHOLDER_321"},
                            "339": {"name_vi": AL["339"], "raw_value": A["339"], "nature": "REPORTED", "printed": True}},
                 "scope_status": "HOLD", **cfg["BORR_LINEAGE"], "total_raw": tot})
    CF, CFL, CFP, CC = cfg["CF"], cfg["CFL"], cfg["CFP"], cfg["CFC"]
    assert CF["20"] + CF["30"] + CF["40"] == CF["50"] and CF["50"] + CF["60"] + CF["61"] == CF["70"] == A["110"]
    for m, c in [("CORP_CFO", "20"), ("CORP_CFI", "30"), ("CORP_CFF", "40")]:
        add(m, "YTD", ty(CF[c]), "tỷ VND", AR, CFP[c], "B03a-DN/HN", c, CFL[c], CC, f"{vn(CF[c])} {UNIT}",
            note=("Số âm in trong ngoặc, đã đối chiếu ảnh trang; " if CF[c] < 0 else "") + "kiểm 20 + 30 + 40 = 50; 50 + 60 + 61 = 70" + cfg.get("CF_NOTE", {}).get(c, ""))
    add("CORP_CAPEX_CASH", "YTD", ty(-CF["21"]), "tỷ VND", {"asset_class": "PPE_AND_INTANGIBLES", "measurement_basis": "CASH_PAID"}, CFP["21"], "B03a-DN/HN", "21", CFL["21"], CC,
        f"{vn(CF['21'])} {UNIT}, lưu độ lớn dương", note="Số chi âm in trong ngoặc, đã đối chiếu ảnh trang. Nhãn in là nhãn chuẩn B03 mã số 21 (gồm «tài sản dài hạn khác»), không tách được phần khác")
    add("CORP_DIVIDENDS_PAID_CASH", "YTD", ty(-CF["36"]), "tỷ VND", {"measurement_basis": "CASH_PAID", "cash_rights_basis": "CONSOLIDATED_DIVIDENDS"}, CFP["36"], "B03a-DN/HN", "36", CFL["36"], CC,
        f"{vn(CF['36'])} {UNIT}, lưu độ lớn dương", note="Số chi âm in trong ngoặc, đã đối chiếu ảnh trang" + cfg.get("DIV_NOTE", ""))
    for i, r in enumerate(rows, 1): r["source_obs_id"] = f"{B}-{i:02d}"
    ids = {(r["metric_id"], r["period_type"]): r["source_obs_id"] for r in rows}
    for r in rows:
        if r["metric_id"] == "CORP_GROSS_MARGIN":
            for k, inp in r["lineage"]["inputs"].items(): assert inp["source_obs_id"] == ids[(k, r["period_type"])], (k, inp)
        if r["metric_id"] == "CORP_BORROWINGS_TOTAL":
            r["lineage"]["inputs"]["321"]["source_obs_id"] = ids[("CORP_SHORT_TERM_BORROWINGS", "POINT")]
    out = root / f"docs/registry/2026-12-27_{cfg['T']}_FS_Q3_2026_HOSE_ROWS_v001.json"
    json.dump(rows, open(out, "w"), ensure_ascii=False, indent=1)
    print(cfg["T"], len(rows))

# ---------------- HPG: doc 10, HOSE tin 2509615, 36 trang, trang in = PDF − 1, đơn vị VND
HPG = dict(T="HPG", B="HPG_FS_Q3_2026_HOSE_v001", SHA="2ad37ccd3812a3bc021b61da1ef50df8d63dc065b08e2a8e0c32cb4bc9a6675e", NEWS=2509615, DISC="2026-10-30",
  OFF=1, UNIT="VND", DIV=10**9,
  PERIM="Phạm vi hợp nhất thay đổi trong năm: 30/09/2026 Tập đoàn hợp nhất 4 công ty con, Công ty CP Phát triển Bất động sản Hòa Phát là công ty liên kết 26,547% (TM I.4 trang PDF 10); biến động vốn chủ có dòng «Thanh lý công ty con» (trang PDF 28); lợi thế thương mại 01/01/2026 51.513.185.419 về 0, bất động sản đầu tư về 0 (trang PDF 3-4)",
  B02P={c: 6 for c in ("10", "20", "50", "60", "61")}, B02C=("Quý III năm 2026", "9 tháng năm 2026"),
  B02L={"10": "Doanh thu thuần về bán hàng và cung cấp dịch vụ", "20": "Lợi nhuận gộp", "50": "Tổng lợi nhuận kế toán trước thuế", "60": "Lợi nhuận sau thuế TNDN", "61": "Lợi nhuận sau thuế của cổ đông của công ty mẹ"},
  B02={"01": (62669083327239, 171539239621771), "02": (454896090263, 1265302783241), "10": (62214187236976, 170273936838530),
       "11": (50291718592341, 139498612392469), "20": (11922468644635, 30775324446061), "21": (0, 0), "22": (1187964192001, 7742438328747),
       "23": (2134779639341, 5928788715417), "27": (0, 1987970143), "25": (1692092188248, 4754664411932), "26": (461399322972, 1155098069549),
       "30": (8822161686075, 26681199548053), "31": (485616166573, 668281386548), "32": (199028548558, 293863583540), "40": (286587618015, 374417803008),
       "50": (9108749304090, 27055617351061), "51": (822816533926, 3409198027423), "52": (20472307198, -99433606445), "60": (8265460462966, 23745852930083),
       "61": (8217339610974, 23582361859679), "62": (48120851992, 163491070404)},
  A={"100": 114130245788457, "110": 6852876731299, "111": 2099322069470, "112": 4753554661829, "140": 46949170967714, "141": 47021643392102, "142": -72472424388,
     "200": 169319524676146, "280": 283449770464603, "300": 133881417845277, "310": 102807599304288, "321": 78615048528530, "330": 31073818540989,
     "339": 27121712703040, "400": 149568352619326, "429": 772935036121},
  L100=[6852876731299, 39273855125563, 16896454116193, 46949170967714, 1063361653900, 3094527193788],
  L310=[16773046559276, 1737312610072, 3760154301, 2344229088400, 374930675450, 1889016063091, 77474638099, 253765641173, 78615048528530, 17222708186, 721792637710],
  L330=[3828872840002, 0, 35860959588, 27121712703040, 0, 87372038359],
  AP={"280": 4, "400": 5, "110": 2, "321": 4}, AL={"280": "Tổng cộng tài sản", "400": "Vốn chủ sở hữu", "321": "Vay và nợ thuê tài chính ngắn hạn", "339": "Vay và nợ thuê tài chính dài hạn"},
  BORR_HOLD="HOLD: dòng 321 và 339 không dẫn chiếu thuyết minh và BCTC quý không có thuyết minh chi tiết vay (thuyết minh VI chỉ đến VI.17), nên không xác định được dòng vay có gồm trái phiếu hay khoản không phải vay hay không; phạm vi không rõ, để trống debt_type theo lệnh 18 mục 3",
  BORR_LINEAGE={"breakdown_note": None, "includes_bonds": "unknown", "includes_finance_lease": "label_only"},
  CF={"20": 20936329304403, "21": -14607166041086, "30": -33418928080693, "36": -3937400151846, "40": 11011867893075, "50": -1470730883215, "60": 8325103342897, "61": -1495728383, "70": 6852876731299},
  CFP={"20": 7, "21": 7, "30": 7, "36": 8, "40": 8}, CF70P=8, CFC="9 tháng năm 2026 (01/01/2026–30/09/2026)",
  CFL={"20": "Lưu chuyển tiền thuần từ các hoạt động kinh doanh", "30": "Lưu chuyển tiền thuần từ các hoạt động đầu tư", "40": "Lưu chuyển tiền thuần từ các hoạt động tài chính",
       "21": "Tiền chi mua sắm, xây dựng tài sản cố định và tài sản dài hạn khác", "36": "Cổ tức, lợi nhuận đã trả cho chủ sở hữu"},
  DIV_NOTE="; khớp dòng «Trả cổ tức bằng tiền» trong biến động vốn chủ (trang PDF 28: 3.837.732.927.500 phần công ty mẹ + 99.667.224.346 cổ đông không kiểm soát)")
assert 3837732927500 + 99667224346 == 3937400151846

# ---------------- MSN: doc 11, HOSE tin 2506950, 75 trang, trang in = PDF − 4, đơn vị triệu VND
EPSY = ("TM 31 trang PDF 69: lợi nhuận thuộc cổ đông phổ thông 8.041.863 triệu VND / số cổ phiếu phổ thông bình quân gia quyền 1.524.517.186 "
        "(1.520.491.927 + 4.025.259 ảnh hưởng phát hành cổ phiếu thu tiền, TM 24) = 5.275 VND; trong kỳ chỉ có phát hành thu tiền, không có cổ phiếu thưởng")
assert round(Decimal(8041863) * 10**6 / Decimal(1524517186)) == 5275 and 1520491927 + 4025259 == 1524517186
MSN = dict(T="MSN", B="MSN_FS_Q3_2026_HOSE_v001", SHA="9b12cf1a94d3c39aeab5dbe7238ed868a4442994fe858bd4c22729603743ef2a", NEWS=2506950, DISC="2026-10-22",
  OFF=4, UNIT="triệu VND", DIV=10**3,
  PERIM="Phạm vi hợp nhất có thay đổi trong năm: B03 mã số 25 «Hợp nhất kinh doanh, đã trừ đi số dư tiền của công ty con được hợp nhất…» (232.918) triệu VND và mã số 26 thu từ thanh lý một phần lợi ích trong công ty con (trang PDF 14); số đầu năm B01 «phân loại lại»",
  B02P={"10": 11, "20": 11, "50": 11, "60": 11, "61": 12}, B02C=("Từ 1/7/2026 đến 30/9/2026", "Từ 1/1/2026 đến 30/9/2026"),
  B02L={"10": "Doanh thu thuần", "20": "Lợi nhuận gộp", "50": "Lợi nhuận trước thuế", "60": "Lợi nhuận thuần sau thuế", "61": "Phân bổ cho chủ sở hữu của Công ty"},
  B02={"01": (37079071, 89350481), "02": (98031, 232009), "10": (36981040, 89118472), "11": (26560710, 61881265), "20": (10420330, 27237207), "21": (0, 0),
       "22": (623016, 1545504), "23": (1696079, 5414116), "27": (1435290, 4251902), "25": (4611518, 13004088), "26": (1048791, 2981896), "30": (5122248, 11634513),
       "31": (44423, 92462), "32": (145420, 222777), "40": (-100997, -130315), "50": (5021251, 11504198), "51": (486499, 1251027), "52": (-17219, -72280),
       "60": (4551971, 10325451), "61": (3670901, 8041863), "62": (881070, 2283588)},
  EPS=[dict(pt="Q", v=2400, page=12, note="HOLD: TM 31 trang PDF 69 chỉ trình bày mẫu số lũy kế 9 tháng (1.524.517.186 cp), không có mẫu số quý; 3.670.901 triệu VND / 1.524.517.186 cp = 2.408, khác 2.400 in; không tái lập được, để trống share_adjustment_basis theo lệnh 18 mục 3"),
       dict(pt="YTD", v=5275, page=12, basis=EPSY, note="Tái lập đúng theo TM 31 trang PDF 69")],
  A={"100": 47814030, "110": 8626292, "111": 1440300, "112": 7185992, "140": 17467924, "141": 17610451, "142": -142527, "200": 102409148, "280": 150223178,
     "300": 96592321, "310": 59105477, "321": 35919634, "330": 37486844, "339": 33736807, "400": 53630857, "429": 9903825},
  L100=[8626292, 12641757, 5721855, 17467924, 589035, 2767167],
  L310=[14921132, 269973, 50682, 1572576, 488032, 5369615, 40584, 350390, 35919634, 91734, 31125],
  L330=[5556, 0, 12954, 67861, 33736807, 2274075, 1389591],
  AP={"280": 7, "400": 9, "110": 6, "321": 8}, AL={"280": "Tổng tài sản", "400": "Vốn chủ sở hữu", "321": "Vay, trái phiếu phát hành và nợ thuê tài chính ngắn hạn", "339": "Vay, trái phiếu phát hành và nợ thuê tài chính dài hạn"},
  BORR_HOLD="HOLD: dòng vay GỒM trái phiếu: TM 21 trang PDF 62 trái phiếu không có đảm bảo 5.778.905 và có đảm bảo 4.096.850 triệu VND trong tổng 49.127.242 (phần đến hạn 15.390.435 nằm ở dòng 321 theo TM 20), cùng nợ thuê tài chính 225.040; theo lệnh 18 mục 3 không xếp vào BORROWINGS_INCL_FINANCE_LEASE, để trống debt_type",
  BORR_LINEAGE={"breakdown_note": "TM 20-21, trang PDF 62", "includes_bonds": True, "includes_finance_lease": True,
                "tm20_current": {"Vay ngắn hạn không có đảm bảo": 12094246, "Vay ngắn hạn có đảm bảo": 8434953, "Dài hạn đến hạn trả": 15390435},
                "tm21": {"Vay dài hạn ngân hàng có đảm bảo": 33760821, "Vay dài hạn ngân hàng không có đảm bảo": 5265626, "Trái phiếu không có đảm bảo": 5778905, "Trái phiếu có đảm bảo": 4096850, "Thuê tài chính": 225040, "Hoàn trả trong vòng 12 tháng": -15390435}},
  CF={"20": 2427728, "21": -1794730, "30": -8803236, "36": -2678948, "40": 2870609, "50": -3504899, "60": 12128845, "61": 2346, "70": 8626292},
  CFP={"20": 14, "21": 14, "30": 14, "36": 15, "40": 15}, CF70P=15, CFC="Từ 1/1/2026 đến 30/9/2026",
  CFL={"20": "Lưu chuyển tiền thuần từ các hoạt động kinh doanh", "30": "Lưu chuyển tiền thuần từ các hoạt động đầu tư", "40": "Lưu chuyển tiền thuần từ các hoạt động tài chính",
       "21": "Tiền chi mua tài sản cố định và tài sản dài hạn khác", "36": "Tiền chi trả cổ tức"},
  CF_NOTE={"30": "; gồm mã số 25 hợp nhất kinh doanh (232.918) và 26 thanh lý một phần lợi ích trong công ty con 854.307"})
assert 12094246 + 8434953 + 15390435 == 35919634 and 33760821 + 5265626 + 5778905 + 4096850 + 225040 - 15390435 == 33736807
build(HPG); build(MSN)
