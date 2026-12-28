# Lệnh Founder 24 (28/12/2026): lô SSI_FS_Q3_2026_HOSE_v001 và VIX_FS_Q3_2026_HOSE_v001 cho 25 mã BROKER_ của Registry v007.
# Nguồn: SSI BCTC hợp nhất Q3/2026 bản HOSE tin 2510039 (76 trang, SHA-256 ee59d475…, ảnh trang không có lớp chữ);
#        VIX BCTC Q3/2026 của Công ty bản HOSE tin 2506211 (42 trang, SHA-256 e272123d…, bản scan, kèm công văn giải trình).
# Mỗi số đọc trực tiếp từ ảnh trang PDF tải thẳng từ HOSE (SHA khớp sổ), đọc lần hai bằng OCR (tesseract vie) và đối chiếu
# với bảng phép thử Research (đề xuất v007 mục 6). Mọi phép cộng kiểm bằng assert; lệch bảng phép thử thì dừng (HOLD).
# Mã dòng, trang, phạm vi theo đề xuất v007: SSI consolidated (B01/B02-CTCK/HN), VIX issuer (B01/B02-CTCK).
# Chạy: python3 gen_ssi_vix_fs_q3_2026_hose.py <repo>
import json, sys, pathlib
from decimal import Decimal

root = pathlib.Path(sys.argv[1])
AR = {"measurement_basis": "AS_REPORTED", "consolidation_basis": "AS_REPORTED_PERIMETER"}
vn = lambda n: (f"({abs(n):,})" if n < 0 else f"{n:,}").replace(",", ".")
ty = lambda v: float(Decimal(v) / Decimal(1_000_000_000))

# (metric, kỳ, mã dòng, nhãn in, khóa trang) theo thứ tự đề xuất v007 mục 6.
METRICS = [
    ("BROKER_FVTPL_FAIR_VALUE", "POINT", "112", "Các tài sản tài chính ghi nhận thông qua lãi/lỗ (FVTPL)", "B01a"),
    ("BROKER_HTM_CURRENT", "POINT", "113", "Các khoản đầu tư nắm giữ đến ngày đáo hạn (HTM)", "B01a"),
    ("BROKER_LOANS_GROSS", "POINT", "114", "Các khoản cho vay", "B01a"),
    ("BROKER_MARGIN_LOANS_GROSS", "POINT", "NOTE_MARGIN", "Cho vay hoạt động ký quỹ, cột giá trị ghi sổ", "NOTE"),
    ("BROKER_CASH_ADVANCES", "POINT", "NOTE_ADV", "Cho vay hoạt động ứng trước tiền bán của khách hàng, cột giá trị ghi sổ", "NOTE"),
    ("BROKER_ASSETS", "POINT", "270", "Tổng cộng tài sản", "B01b"),
    ("BROKER_EQUITY", "POINT", "400", "Vốn chủ sở hữu", "B01c"),
    ("BROKER_SHORT_TERM_BORROWINGS", "POINT", "311", "Vay và nợ thuê tài sản tài chính ngắn hạn", "B01c"),
    ("BROKER_FVTPL_GAIN", "Q", "01", "Lãi từ các tài sản tài chính ghi nhận thông qua lãi/lỗ (FVTPL)", "B02a"),
    ("BROKER_FVTPL_SALE_GAIN", "Q", "01.1", "Lãi bán các tài sản tài chính FVTPL", "B02a"),
    ("BROKER_FVTPL_REVALUATION_GAIN", "Q", "01.2", "Chênh lệch tăng về đánh giá lại các tài sản tài chính FVTPL", "B02a"),
    ("BROKER_FVTPL_DIVIDEND_INTEREST", "Q", "01.3", "Cổ tức, tiền lãi phát sinh từ tài sản tài chính FVTPL", "B02a"),
    ("BROKER_HTM_INCOME", "Q", "02", "Lãi từ các khoản đầu tư nắm giữ đến ngày đáo hạn (HTM)", "B02a"),
    ("BROKER_LOAN_RECEIVABLE_INTEREST", "Q", "03", "Lãi từ các khoản cho vay và phải thu", "B02a"),
    ("BROKER_BROKERAGE_REVENUE", "Q", "06", "Doanh thu nghiệp vụ môi giới chứng khoán", "B02a"),
    ("BROKER_OPERATING_REVENUE", "Q", "20", "Cộng doanh thu hoạt động", "B02a"),
    ("BROKER_FVTPL_LOSS", "Q", "21", "Lỗ từ các tài sản tài chính FVTPL", "B02b"),
    ("BROKER_FVTPL_SALE_LOSS", "Q", "21.1", "Lỗ bán các tài sản tài chính FVTPL", "B02c"),
    ("BROKER_FVTPL_REVALUATION_LOSS", "Q", "21.2", "Chênh lệch giảm đánh giá lại các tài sản tài chính FVTPL", "B02c"),
    ("BROKER_FVTPL_TRANSACTION_COST", "Q", "21.3", "Chi phí giao dịch mua các tài sản tài chính FVTPL", "B02c"),
    ("BROKER_BROKERAGE_EXPENSE", "Q", "27", "Chi phí nghiệp vụ môi giới chứng khoán", "B02c"),
    ("BROKER_OPERATING_EXPENSE", "Q", "40", "Cộng chi phí hoạt động", "B02c"),
    ("BROKER_INTEREST_EXPENSE", "Q", "52", "Chi phí lãi vay", "B02d"),
    ("BROKER_PBT", "Q", "90", "Tổng lợi nhuận kế toán trước thuế", "B02e"),
    ("BROKER_NPAT", "Q", "200", "Lợi nhuận kế toán sau thuế TNDN", "B02e"),
]

# Bảng phép thử Research (đề xuất v007 mục 6, VND): SSI, VIX.
RESEARCH = {
    "BROKER_FVTPL_FAIR_VALUE": (44310762189903, 23099132771226), "BROKER_HTM_CURRENT": (3658850138825, 1196000000000),
    "BROKER_LOANS_GROSS": (38293908776767, 12442224000356), "BROKER_MARGIN_LOANS_GROSS": (38122126256234, 12415461105213),
    "BROKER_CASH_ADVANCES": (171782520533, 26762895143), "BROKER_ASSETS": (93827114618661, 39860148439643),
    "BROKER_EQUITY": (39352489782405, 32865667571237), "BROKER_SHORT_TERM_BORROWINGS": (51904401433435, 5650000000000),
    "BROKER_FVTPL_GAIN": (1378024703909, 1630219395412), "BROKER_FVTPL_SALE_GAIN": (803485301755, 89019933986),
    "BROKER_FVTPL_REVALUATION_GAIN": (47813709811, 1413421583983), "BROKER_FVTPL_DIVIDEND_INTEREST": (519732670550, 127777877443),
    "BROKER_HTM_INCOME": (140056391467, 27955778641), "BROKER_LOAN_RECEIVABLE_INTEREST": (1115199256167, 337355185124),
    "BROKER_BROKERAGE_REVENUE": (348933594669, 37271368555), "BROKER_OPERATING_REVENUE": (3167957997455, 2047598563765),
    "BROKER_FVTPL_LOSS": (512872300855, 1717765007321), "BROKER_FVTPL_SALE_LOSS": (336947614259, 352271772427),
    "BROKER_FVTPL_REVALUATION_LOSS": (109513537122, 1362785379159), "BROKER_FVTPL_TRANSACTION_COST": (4228786017, 2707855735),
    "BROKER_BROKERAGE_EXPENSE": (284094954273, 16069676702), "BROKER_OPERATING_EXPENSE": (855325969718, 1744418184187),
    "BROKER_INTEREST_EXPENSE": (849687392269, 81154473972), "BROKER_PBT": (1388580831356, 192087476051),
    "BROKER_NPAT": (1124990953724, 173835663136),
}

# Số đọc từ ảnh trang bản HOSE (Core đọc, 28/12/2026). B01 cột Số cuối kỳ 30/09/2026; B02 cột Quý 3 Năm nay.
SSI = {
    "T": "SSI", "B": "SSI_FS_Q3_2026_HOSE_v001", "NEWS": 2510039, "PAGES": 76, "DISC": "2026-10-30", "OFF": 3, "SCOPE": "consolidated",
    "SHA": "ee59d475e409a78d2733c637ec918be5ce1404f49a61c731c6212795b9724e7a",
    "DOC": "BCTC hợp nhất Q3/2026 SSI (kèm công văn 2082/2026/CV-SSI.CTHĐQT)", "FORM": "B01-CTCK/HN", "FORM2": "B02-CTCK/HN", "FORMN": "B05-CTCK/HN TM7.4",
    "READ": "ảnh trang (PDF không có lớp chữ), đọc lần hai bằng OCR",
    "PAGE": {"B01a": 4, "B01b": 5, "B01c": 6, "NOTE": 44, "B02a": 10, "B02b": 11, "B02c": 11, "B02d": 12, "B02e": 13},
    "V": {"112": 44310762189903, "113": 3658850138825, "114": 38293908776767, "NOTE_MARGIN": 38122126256234, "NOTE_ADV": 171782520533,
          "270": 93827114618661, "400": 39352489782405, "311": 51904401433435,
          "01": 1378024703909, "01.1": 803485301755, "01.2": 47813709811, "01.3": 519732670550, "02": 140056391467, "03": 1115199256167,
          "06": 348933594669, "20": 3167957997455, "21": 512872300855, "21.1": 336947614259, "21.2": 109513537122, "21.3": 4228786017,
          "27": 284094954273, "40": 855325969718, "52": 849687392269, "90": 1388580831356, "200": 1124990953724},
    # Dòng phụ dùng để kiểm (không nhập kho).
    "X": {"01.4": 6993021793, "21.4": 62182363457, "04": 75664224426, "07": 0, "08": 8443519623, "09": 17210951055, "10": 1280345019, "11": 83145011120,
          "24": -41430209228, "26": 26801665356, "28": 0, "29": 3788080284, "30": 18245881520, "31": 6479686990, "32": 44473609668, "23": 0,
          "300": 54474624836256, "100": 88646396007449, "200b": 5180718611212, "440": 93827114618661, "418": 230696002989,
          "50": 36873624531, "60": 901614349835, "62": 73403667901, "70": 1374487634532, "80": 14093196824, "100t": 263589877632,
          "201": 1124923539033, "203": 67414691, "312": 51904401433435},
}
VIX = {
    "T": "VIX", "B": "VIX_FS_Q3_2026_HOSE_v001", "NEWS": 2506211, "PAGES": 42, "DISC": "2026-10-20", "OFF": 4, "SCOPE": "issuer",
    "SHA": "e272123d9ef2639381b6437436fc8808e0dba47108677299e903581bfcbed28a",
    "DOC": "BCTC Q3/2026 VIX của Công ty (kèm công văn 721/2026/VIX-KT), bản scan", "FORM": "B01-CTCK", "FORM2": "B02-CTCK", "FORMN": "B09-CTCK TM7.3",
    "READ": "ảnh trang bản scan, đọc lần hai bằng OCR; mọi chữ số đọc rõ, không có số đoán",
    "PAGE": {"B01a": 7, "B01b": 8, "B01c": 9, "NOTE": 32, "B02a": 12, "B02b": 12, "B02c": 13, "B02d": 13, "B02e": 14},
    "V": {"112": 23099132771226, "113": 1196000000000, "114": 12442224000356, "NOTE_MARGIN": 12415461105213, "NOTE_ADV": 26762895143,
          "270": 39860148439643, "400": 32865667571237, "311": 5650000000000,
          "01": 1630219395412, "01.1": 89019933986, "01.2": 1413421583983, "01.3": 127777877443, "02": 27955778641, "03": 337355185124,
          "06": 37271368555, "20": 2047598563765, "21": 1717765007321, "21.1": 352271772427, "21.2": 1362785379159, "21.3": 2707855735,
          "27": 16069676702, "40": 1744418184187, "52": 81154473972, "90": 192087476051, "200": 173835663136},
    "X": {"07": 11681818182, "09": 2015017851, "10": 1100000000, "26": 7047690829, "30": 2802931605, "31": 499876481, "32": 233001249,
          "300": 6994480868406, "100": 39661827742356, "200b": 198320697287, "440": 39860148439643,
          "50": 2423050490, "60": 81154473972, "62": 31379158618, "70": 193069797478, "80": -982321427, "100t": 18251812915,
          "312": 5650000000000, "FV_BOOK": 19433037618366},
}


def checks(c):
    V, X, out = c["V"], c["X"], []
    g = lambda k: V[k] if k in V else X[k]
    assert V["NOTE_MARGIN"] + V["NOTE_ADV"] == V["114"]; out.append(f"114 = ký quỹ + ứng trước: {vn(V['NOTE_MARGIN'])} + {vn(V['NOTE_ADV'])} = {vn(V['114'])}")
    assert X["300"] + V["400"] == V["270"] == X["440"]; out.append(f"270 = 300 + 400 = 440: {vn(X['300'])} + {vn(V['400'])} = {vn(V['270'])}")
    assert X["100"] + X["200b"] == V["270"]; out.append("270 = 100 + 200")
    if c["T"] == "SSI":
        assert g("01.1") + g("01.2") + g("01.3") + g("01.4") == g("01"); out.append("01 = 01.1 + 01.2 + 01.3 + 01.4 (01.4 chứng quyền 6.993.021.793)")
        assert g("21.1") + g("21.2") + g("21.3") + g("21.4") == g("21"); out.append("21 = 21.1 + 21.2 + 21.3 + 21.4 (21.4 chứng quyền 62.182.363.457)")
        assert sum(g(k) for k in ("01", "02", "03", "04", "06", "07", "08", "09", "10", "11")) == g("20"); out.append("20 = 01 → 11")
        assert sum(g(k) for k in ("21", "23", "24", "26", "27", "28", "29", "30", "31", "32")) == g("40"); out.append("40 = 21 → 32")
        assert g("201") + g("203") == g("200"); out.append("200 = 201 + 203")
    else:
        assert g("01.1") + g("01.2") + g("01.3") == g("01"); out.append("01 = 01.1 + 01.2 + 01.3")
        assert g("21.1") + g("21.2") + g("21.3") == g("21"); out.append("21 = 21.1 + 21.2 + 21.3")
        assert sum(g(k) for k in ("01", "02", "03", "06", "07", "09", "10")) == g("20"); out.append("20 = 01 → 10")
        assert sum(g(k) for k in ("21", "26", "27", "30", "31", "32")) == g("40"); out.append("40 = 21 → 32")
    assert g("20") + g("50") - g("40") - g("60") - g("62") == g("70"); out.append("70 = 20 + 50 − 40 − 60 − 62")
    assert g("70") + g("80") == g("90"); out.append("90 = 70 + 80")
    assert g("90") - g("100t") == g("200"); out.append("200 = 90 − 100")
    assert X["312"] == V["311"]; out.append("311 = 312 vay ngắn hạn, không có nợ thuê tài chính")
    return out


def build(c):
    for m, *_ in METRICS:
        exp = RESEARCH[m][0 if c["T"] == "SSI" else 1]
        line = [x for x in METRICS if x[0] == m][0][2]
        assert c["V"][line] == exp, f"{c['T']} {m}: đọc {c['V'][line]} khác phép thử {exp}"
    ck = checks(c)
    src = f"{c['DOC']}, bản HOSE tin {c['NEWS']}, SHA-256 {c['SHA'][:16]}…"
    rows = []
    for i, (m, pt, line, label, pk) in enumerate(METRICS, 1):
        v, page = c["V"][line], c["PAGE"][pk]
        if pk == "NOTE":
            where = f"{c['FORMN']} «Các khoản cho vay», dòng «{label}»"
            col = "Số cuối kỳ 30/09/2026, giá trị ghi sổ"
        elif pt == "POINT":
            where = f"{c['FORM']}, mã số {line} «{label}»"; col = "Số cuối kỳ 30/09/2026"
        else:
            where = f"{c['FORM2']}, mã số {line} «{label}»"; col = "Quý 3, Năm nay (01/07/2026–30/09/2026)"
        note = []
        if line in ("114", "NOTE_MARGIN", "NOTE_ADV"): note.append(ck[0])
        if line in ("270", "400"): note.append(ck[1])
        if line in ("01", "01.1", "01.2", "01.3"): note.append([x for x in ck if x.startswith("01 =")][0])
        if line in ("21", "21.1", "21.2", "21.3"): note.append([x for x in ck if x.startswith("21 =")][0])
        if line == "20": note.append([x for x in ck if x.startswith("20 =")][0])
        if line == "40": note.append([x for x in ck if x.startswith("40 =")][0])
        if line == "90": note.append("90 = 70 + 80; 70 = 20 + 50 − 40 − 60 − 62")
        if line == "200": note.append("200 = 90 − 100" + ("; 200 = 201 + 203 (gồm lợi ích cổ đông không kiểm soát)" if c["T"] == "SSI" else ""))
        if line == "311": note.append(ck[-1])
        if line == "112" and c["T"] == "VIX": note.append(f"Dòng 112 theo giá trị hợp lý; TM7.1 cột giá trị ghi sổ {vn(c['X']['FV_BOOK'])} không dùng")
        if line == "400" and c["T"] == "SSI": note.append(f"đã gồm 418 lợi ích cổ đông không kiểm soát {vn(c['X']['418'])}")
        loc = (f"{src}, trang PDF {page} (trang in {page - c['OFF']}), {where}, cột {col}: {vn(v)} VND. Đọc {c['READ']}; "
               f"khớp bảng phép thử Research (đề xuất v007 mục 6). Phạm vi {c['SCOPE']}")
        if note: loc += ". Kiểm " + "; ".join(note)
        rows.append({"ticker": c["T"], "metric_id": m, "period_type": pt, "period_start": None if pt == "POINT" else "2026-07-01",
                     "period_end": "2026-09-30", "scope": c["SCOPE"], "value": ty(v), "unit": "tỷ VND", "dims": dict(AR), "nature": "REPORTED",
                     "origin": "issuer", "status": "candidate", "source_vintage": c["B"], "source_disclosed_on": c["DISC"],
                     "source_locator": loc, "source_obs_id": f"{c['B']}-{i:02d}"})
    assert len(rows) == 25 and len({r["metric_id"] for r in rows}) == 25
    return rows, ck


out = {}
for c in (SSI, VIX):
    rows, ck = build(c)
    p = root / "docs" / "registry" / f"2026-12-28_{c['T']}_FS_Q3_2026_HOSE_ROWS_v001.json"
    p.write_text(json.dumps(rows, ensure_ascii=False) + "\n", encoding="utf-8")
    out[c["T"]] = {"rows": len(rows), "checks": ck, "file": str(p.relative_to(root))}
print(json.dumps(out, ensure_ascii=False, indent=1))
