# Lô PNJ_FS_Q3_2026_HOSE_v002 (bổ sung bước 9, lệnh Founder 24/12/2026): 26 dòng của lô v001 giữ nguyên nội dung
# (chỉ đổi định danh lô: source_vintage, source_obs_id) + 1 dòng CORP_BORROWINGS_TOTAL tại 30/09/2026, nature CALCULATED,
# theo quy tắc line_339_reconciliation của REGISTRY_v006_PROPOSAL_PNJ_v002. Số gốc đọc từ trang PDF 5 (B01a-DN/HN, cột Số cuối kỳ).
import json, sys
src, out = sys.argv[1], sys.argv[2]
OLD, NEW = "PNJ_FS_Q3_2026_HOSE_v001", "PNJ_FS_Q3_2026_HOSE_v002"
rows = json.load(open(src))
assert len(rows) == 26
res = []
for i, r in enumerate(rows, 1):
    r = dict(r)
    assert r["source_vintage"] == OLD and r["source_obs_id"] == f"{OLD}-{i:02d}"
    if "lineage" in r:  # biên gộp: đầu vào trỏ tới dòng cùng lô, đổi sang định danh lô v002
        r["lineage"] = json.loads(json.dumps(r["lineage"], ensure_ascii=False).replace(OLD + "-", NEW + "-"))
    assert OLD not in json.dumps({k: v for k, v in r.items() if k not in ("source_vintage", "source_obs_id")}, ensure_ascii=False)
    r["source_vintage"] = NEW; r["source_obs_id"] = f"{NEW}-{i:02d}"
    res.append(r)

SHA = "a7e4de5b56f4ddf8bcc60f2e476877d5f1918d84aadd5b4f1563481b8c82143f"
l321, l330, l338, l343 = 4320567064944, 12034520333, 1745384000, 10289136333
comp_sum = l338 + l343
diff = l330 - comp_sum
assert diff == 0, "330 không khớp tổng dòng con, không được suy 339 = 0"
l339 = 0
total = l321 + l339
assert total == 4320567064944
st = next(r for r in res if r["metric_id"] == "CORP_SHORT_TERM_BORROWINGS")
assert round(st["value"] * 1e9) == l321
fmt = lambda v: f"{v:,}".replace(",", ".")
row = {
    "ticker": "PNJ", "metric_id": "CORP_BORROWINGS_TOTAL", "period_type": "POINT", "period_start": None, "period_end": "2026-09-30",
    "scope": "consolidated", "value": total / 1e9, "unit": "tỷ VND",
    "dims": {"measurement_basis": "CARRYING_AMOUNT", "maturity_class": "ALL", "debt_type": "BORROWINGS_INCL_FINANCE_LEASE"},
    "nature": "CALCULATED", "origin": "issuer", "status": "candidate", "source_vintage": NEW, "source_disclosed_on": "2026-10-30",
    "source_locator": (f"BCTC hợp nhất Q3/2026 PNJ, bản HOSE tin 2510173, SHA-256 a7e4de5b56f4ddf8…, trang PDF 5, B01a-DN/HN, cột Số cuối kỳ (30/09/2026), đơn vị VND. "
                       f"Tổng vay = 321 «Vay và nợ thuê tài chính ngắn hạn» {fmt(l321)} + 339 «Vay và nợ thuê tài chính dài hạn» = 0. "
                       f"Dòng 339 không được in; 330 «Nợ dài hạn» {fmt(l330)} = 338 «Phải trả dài hạn khác» {fmt(l338)} + 343 «Dự phòng phải trả dài hạn» {fmt(l343)}, "
                       f"chênh lệch 0 đồng, nên 339 = 0 (CALCULATED, EXACT_SUBTOTAL_RECONCILIATION). Không cộng TM16 hay cam kết thuê TM24."),
    "source_obs_id": f"{NEW}-27",
    "lineage": {
        "method": "B01.321 + B01.339, 339 xác định bằng EXACT_SUBTOTAL_RECONCILIATION (line_339_reconciliation, REGISTRY_v006_PROPOSAL_PNJ_v002)",
        "formula": "B01a-DN/HN:321 + B01a-DN/HN:339", "formula_executed_by_registry": False,
        "document_sha256": SHA, "pdf_page": 5, "form": "B01a-DN/HN", "scope": "consolidated", "column": "Số cuối kỳ",
        "period_start": None, "period_end": "2026-09-30", "raw_unit": "VND",
        "inputs": {
            "321": {"name_vi": "Vay và nợ thuê tài chính ngắn hạn", "raw_value": l321, "nature": "REPORTED", "printed": True,
                    "source_obs_id": st["source_obs_id"]},
            "339": {"name_vi": "Vay và nợ thuê tài chính dài hạn", "printed": False, "raw_value": None, "resolved_value": l339,
                    "nature": "CALCULATED", "reason": "EXACT_SUBTOTAL_RECONCILIATION"}},
        "line_339_reconciliation": {
            "subtotal": {"code": "330", "name_vi": "Nợ dài hạn", "raw_value": l330},
            "printed_direct_components": [{"code": "338", "name_vi": "Phải trả dài hạn khác", "raw_value": l338},
                                          {"code": "343", "name_vi": "Dự phòng phải trả dài hạn", "raw_value": l343}],
            "components_sum": comp_sum, "difference": diff, "tolerance": 0, "comparison": "EXACT_EQUAL", "complete": True,
            "absence_of_line_339": "Bảng B01a trang PDF 5 chỉ in 338 và 343 dưới 330; không có dòng 339 (đã đối chiếu ảnh trang).",
            "resolved_339": {"value": 0, "nature": "CALCULATED", "raw_value": None, "reason": "EXACT_SUBTOTAL_RECONCILIATION"}},
        "total_raw_vnd": total, "expected_total_vnd": 4320567064944},
}
res.append(row)
json.dump(res, open(out, "w"), ensure_ascii=False, indent=1)
print(len(res))
