"""Keeps the reviewed exception for CVE-2026-92786 (ai-ml/audit-exceptions.json) true: that LightGBM flaw needs
SHAP contributions on a crafted model. If the code ever asks LightGBM for them, the exception no longer holds."""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CODE = [p for p in ROOT.rglob("*.py") if ".venv" not in p.parts and "tests" not in p.parts]


def test_no_shap_contributions_are_computed():
    pattern = re.compile(r"pred_contrib|predict_contrib|\bshap\b", re.IGNORECASE)
    found = [str(p.relative_to(ROOT)) for p in CODE if pattern.search(p.read_text("utf-8"))]
    assert CODE and found == []


def test_models_are_loaded_only_after_their_checksum():
    source = (ROOT / "prediction" / "eta_model.py").read_text("utf-8")
    assert source.index('meta["modelSha256"]') < source.index("lgb.Booster(model_file=")
