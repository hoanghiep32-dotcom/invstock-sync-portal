# Bước 9 (23/12/2026): sinh migration reg_33 nhập đề xuất REGISTRY_v006_PROPOSAL_PNJ_v001 thành bản Registry v006 chờ Founder duyệt.
# Nhúng nguyên văn JSON đề xuất và manifest (đúng từng byte, kiểm SHA-256 trong SQL). Chạy: python3 gen_reg33_v006_pnj.py <repo>
import hashlib, json, sys, pathlib
root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".")
inbox = root / "docs/registry/inbox"
P = (inbox / "REGISTRY_v006_PROPOSAL_PNJ_v001_2026-12-23.json").read_bytes()
M = (inbox / "REGISTRY_v006_PROPOSAL_PNJ_v001_2026-12-23_MANIFEST.json").read_bytes()
assert hashlib.sha256(P).hexdigest() == "f1b9696244d0db09dd128297172b152886954512f793eb51aa5e1a16b082d103"
assert hashlib.sha256(M).hexdigest() == "6f876b74b4181e8a23b9567cda60e2c8a1902b32bc6e3ecaebdf798b33841bb4"
for tag in (b"$prop$", b"$man$"):
    assert tag not in P and tag not in M
tpl = (root / "scripts/registry/sql/reg_33_core.sql").read_text(encoding="utf-8")
out = tpl.replace("@@PROPOSAL@@", P.decode("utf-8")).replace("@@MANIFEST@@", M.decode("utf-8"))
(root / "supabase/migrations/20261223_reg_33_registry_v006_pnj_proposal.sql").write_text(out, encoding="utf-8")
print(len(out.encode()))
