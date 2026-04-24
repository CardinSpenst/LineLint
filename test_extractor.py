"""
Smoke tests for the extractor logic (no PDF file needed).
"""
import pytest
from extractor_core import (
    _classify_row,
    _looks_like_material,
    _looks_like_number,
    _looks_like_emp,
    _extract_subtotal_amount,
    _is_subtotal_row,
    export_to_excel,
)
import tempfile, os


def test_material_detection():
    assert _looks_like_material("X2700")
    assert _looks_like_material("X64449")
    assert not _looks_like_material("0006")
    assert not _looks_like_material("DESCRIPTION")


def test_number_detection():
    assert _looks_like_number("0.105")
    assert _looks_like_number("94.50")
    assert _looks_like_number("4000")
    assert not _looks_like_number("F")
    assert not _looks_like_number("TERRY")


def test_emp_detection():
    assert _looks_like_emp("0006")
    assert _looks_like_emp("0010")
    assert not _looks_like_emp("X2700")
    assert not _looks_like_emp("01")


def test_subtotal_detection():
    assert _is_subtotal_row(["0006", "SMALL-4 SMALL-4", "SUBTOTAL - 2.77"])
    assert not _is_subtotal_row(["0006", "X64449", "CHEF COAT", "01", "F", "5", "0.282", "1.41", "Y"])


def test_subtotal_amount():
    assert _extract_subtotal_amount("SMALL-4 SUBTOTAL - 2.77") == "2.77"
    assert _extract_subtotal_amount("MED -4 SUBTOTAL - 13.85") == "13.85"


def test_classify_typical_line_item():
    row = ["0006", "X64449", "CHEF COAT/CW/VENTED/BLACK/SS-RG00S", "01", "F", "5", "0.282", "1.41", "Y"]
    rec = _classify_row(row)
    assert rec is not None
    assert rec["EMP#/LOCK#"] == "0006"
    assert rec["MATERIAL"] == "X64449"
    assert "CHEF COAT" in rec["DESCRIPTION"]
    assert rec["TAX"] == "Y"
    assert rec["LINE TOTAL"] == "1.41"
    assert rec["UNIT PRICE"] == "0.282"


def test_classify_row_no_emp():
    row = ["X2700", "TERRY TOWEL - WHITE-", "01", "F", "900", "0.105", "94.50", "Y"]
    rec = _classify_row(row)
    assert rec is not None
    assert rec["MATERIAL"] == "X2700"
    assert rec["EMP#/LOCK#"] == ""


def test_export_to_excel():
    items = [
        {"EMP#/LOCK#": "0006", "MATERIAL": "X64449",
         "DESCRIPTION": "CHEF COAT/CW/VENTED/BLACK/SS-RG00S",
         "FREQ": "01", "EXCH": "F", "QTY": "5",
         "UNIT PRICE": "0.282", "LINE TOTAL": "1.41", "TAX": "Y",
         "_is_subtotal": False},
        {"EMP#/LOCK#": "0006", "MATERIAL": "** SUBTOTAL **",
         "DESCRIPTION": "SMALL-4 SMALL-4 SUBTOTAL - 2.77",
         "FREQ": "", "EXCH": "", "QTY": "",
         "UNIT PRICE": "", "LINE TOTAL": "2.77", "TAX": "",
         "_is_subtotal": True},
    ]
    with tempfile.NamedTemporaryFile(suffix=".xlsx", delete=False) as f:
        path = f.name
    try:
        export_to_excel(items, path, "test_invoice")
        assert os.path.exists(path)
        assert os.path.getsize(path) > 1000
    finally:
        os.unlink(path)


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
