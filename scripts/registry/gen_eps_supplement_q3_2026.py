# Lệnh 18 mục B (27/12/2026): lô EPS_SUPPLEMENT_Q3_2026_v001.
# Chỉ NVL CORP_EPS_BASIC 9T/2026 tái lập được: TM 29(a) trang PDF 80 (trang in 74) của doc 8 (SHA-256 cc2dcc03…).
# PNJ 2 dòng EPS (lô PNJ_FS_Q3_2026_HOSE_v002) không tái lập được nên không đưa vào lô (lý do ở báo cáo bước 18).
# Chạy: python3 gen_eps_supplement_q3_2026.py <repo>
import json, sys, pathlib
from decimal import Decimal, ROUND_HALF_UP
root = pathlib.Path(sys.argv[1])
B = "EPS_SUPPLEMENT_Q3_2026_v001"
NUM, DEN = 2988780736353, 2401260150
eps = (Decimal(NUM) / Decimal(DEN)).quantize(Decimal(1), ROUND_HALF_UP)
assert eps == 1245
basis = ("TM 29(a) trang PDF 80 (trang in 74): lợi nhuận sau thuế phân bổ cho cổ đông phổ thông của công ty mẹ 9 tháng 2026 2.988.780.736.353 VND / "
         "số cổ phiếu phổ thông bình quân gia quyền 2.401.260.150 = 1.244,67, làm tròn 1.245 VND/cp, khớp B02. Vốn góp tăng trong kỳ là phát hành mới, "
         "không phải cổ phiếu thưởng (Founder xác nhận trong lệnh 18 ngày 27/12/2026), nên không cần điều chỉnh hồi tố mẫu số")
rows = [{
 "ticker": "NVL", "metric_id": "CORP_EPS_BASIC", "period_type": "YTD", "period_start": "2026-01-01", "period_end": "2026-09-30", "scope": "consolidated",
 "value": 1245, "unit": "VND/cp",
 "dims": {"measurement_basis": "AS_REPORTED", "consolidation_basis": "AS_REPORTED_PERIMETER", "eps_basis": "BASIC_AS_REPORTED", "share_adjustment_basis": basis},
 "nature": "REPORTED", "origin": "issuer", "status": "candidate", "source_vintage": B, "source_disclosed_on": "2026-11-02",
 "source_locator": ("BCTC hợp nhất Q3/2026 NVL, bản HOSE tin 2510488, SHA-256 cc2dcc034e68f707…, trang PDF 13 (trang in 7), B02a-DN/HN, mã số 70 "
                    "«Lãi cơ bản trên cổ phiếu», cột Kỳ kế toán kết thúc ngày 30/09/2026: 1.245 VND/cp. Tái lập từ TM 29(a) trang PDF 80: "
                    "2.988.780.736.353 / 2.401.260.150 = 1.244,67 → 1.245. Bổ sung cho dòng HOLD NVL_FS_Q3_2026_HOSE_v001-12 (dòng đó giữ nguyên trong stage); "
                    "EPS quý NVL (dòng -11) vẫn HOLD vì không có mẫu số quý"),
 "source_obs_id": f"{B}-01"}]
out = root / "docs/registry/2026-12-27_EPS_SUPPLEMENT_Q3_2026_ROWS_v001.json"
json.dump(rows, open(out, "w"), ensure_ascii=False, indent=1)
print(len(rows), eps)
