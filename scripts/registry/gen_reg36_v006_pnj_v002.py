# Bổ sung bước 9 (24/12/2026): sinh migration reg_36 dựng lại v006 theo REGISTRY_v006_PROPOSAL_PNJ_v002. Chạy: python3 gen_reg36_v006_pnj_v002.py <repo>
import hashlib, json, sys, pathlib
root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".")
inbox = root / "docs/registry/inbox"
P = (inbox / "REGISTRY_v006_PROPOSAL_PNJ_v002_2026-12-23.json").read_bytes()
M = (inbox / "REGISTRY_v006_PROPOSAL_PNJ_v002_2026-12-23_MANIFEST.json").read_bytes()
assert hashlib.sha256(P).hexdigest() == "099d5a41f7691dba936ee6ae13410cc4ed28c91e24f0a7fdb85d591c9254a2e0"
assert hashlib.sha256(M).hexdigest() == "868b1e7dfdd68c21d08b2aa3201ff665a3d36d3835637834ab01ca8263d4a894"
for tag in (b"$prop$", b"$man$"):
    assert tag not in P and tag not in M
tpl = (root / "scripts/registry/sql/reg_36_core.sql").read_text(encoding="utf-8")
out = tpl.replace("@@PROPOSAL@@", P.decode("utf-8")).replace("@@MANIFEST@@", M.decode("utf-8"))
(root / "supabase/migrations/20261223_reg_36_registry_v006_pnj_proposal.sql").write_text(out, encoding="utf-8")
print(len(out.encode()))
