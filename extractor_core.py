"""
Core PDF extraction and Excel export logic — no GUI dependencies.
"""

import re
import os
from pathlib import Path
import pdfplumber
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter


COLUMNS = ["EMP#/LOCK#", "MATERIAL", "DESCRIPTION", "FREQ", "EXCH", "QTY", "UNIT PRICE", "LINE TOTAL", "TAX"]

# ─── Helpers ──────────────────────────────────────────────────────────────────

def _is_subtotal_row(cells):
    text = " ".join(str(c) for c in cells if c)
    return "SUBTOTAL" in text.upper()


def _extract_subtotal_amount(text):
    m = re.search(r"SUBTOTAL\s*[-–]\s*([\d,]+\.?\d*)", text, re.IGNORECASE)
    return m.group(1) if m else ""


def _looks_like_material(val):
    return bool(re.match(r"^[A-Z]\d{3,}$", val.strip()))


def _looks_like_number(val):
    try:
        float(str(val).replace(",", ""))
        return True
    except (ValueError, AttributeError):
        return False


def _looks_like_emp(val):
    return bool(re.match(r"^\d{4}$", val.strip()))


# ─── Row classifier ───────────────────────────────────────────────────────────

def _classify_row(row):
    """Map a variable-length list of cell strings onto the 9-column schema."""
    row = [str(c).strip().replace("\n", " ") for c in row]
    while row and row[-1] == "":
        row.pop()
    if not row:
        return None

    has_material = any(_looks_like_material(c) for c in row)
    if not has_material and len(row) < 3:
        return None

    record = {c: "" for c in COLUMNS}
    record["_is_subtotal"] = False

    idx = 0
    if idx < len(row) and _looks_like_emp(row[idx]):
        record["EMP#/LOCK#"] = row[idx]
        idx += 1

    # Material code
    if idx < len(row) and _looks_like_material(row[idx]):
        record["MATERIAL"] = row[idx]
        idx += 1
    elif idx < len(row) and row[idx] == "" and idx + 1 < len(row) and _looks_like_material(row[idx + 1]):
        idx += 1
        record["MATERIAL"] = row[idx]
        idx += 1

    if not record["MATERIAL"]:
        return None

    # Description: longest non-numeric, non-flag text after material
    desc_candidates = [
        row[i] for i in range(idx, len(row))
        if not _looks_like_number(row[i]) and row[i] not in ("Y", "N", "F", "L", "")
        and len(row[i]) > 3
    ]
    if desc_candidates:
        record["DESCRIPTION"] = max(desc_candidates, key=len)

    # TAX flag (last cell)
    if row and row[-1] in ("Y", "N"):
        record["TAX"] = row[-1]

    # Numeric tail: LINE TOTAL, UNIT PRICE, QTY (right-to-left)
    tail_nums = []
    for c in reversed(row):
        if _looks_like_number(c):
            tail_nums.insert(0, c)
        elif c in ("Y", "N"):
            continue
        else:
            break

    if len(tail_nums) >= 1:
        record["LINE TOTAL"] = tail_nums[-1]
    if len(tail_nums) >= 2:
        record["UNIT PRICE"] = tail_nums[-2]
    if len(tail_nums) >= 3:
        record["QTY"] = tail_nums[-3]

    # FREQ / EXCH: small tokens between description and numerics
    middle = [
        row[i] for i in range(idx, len(row))
        if row[i] not in ("Y", "N", "", record["DESCRIPTION"])
        and row[i] not in tail_nums
    ]
    exch_candidates = [m for m in middle if re.match(r"^[A-Z]$", m)]
    freq_candidates = [m for m in middle if re.match(r"^\d{1,2}$", m)]
    if exch_candidates:
        record["EXCH"] = exch_candidates[0]
    if freq_candidates:
        record["FREQ"] = freq_candidates[0]

    return record


# ─── PDF extraction ───────────────────────────────────────────────────────────

def _parse_table_rows(raw_rows):
    items = []
    for row in raw_rows:
        if not row:
            continue
        cells = [str(c).strip() if c else "" for c in row]
        if all(c == "" for c in cells):
            continue
        text = " ".join(cells)
        if re.search(r"EMP.*MATERIAL.*DESCRIPTION", text, re.IGNORECASE):
            continue
        if _is_subtotal_row(cells):
            items.append({
                "EMP#/LOCK#": cells[0], "MATERIAL": "** SUBTOTAL **",
                "DESCRIPTION": text, "FREQ": "", "EXCH": "", "QTY": "",
                "UNIT PRICE": "", "LINE TOTAL": _extract_subtotal_amount(text),
                "TAX": "", "_is_subtotal": True,
            })
            continue
        rec = _classify_row(cells)
        if rec:
            items.append(rec)
    return items


def _text_fallback_parse(page):
    words = page.extract_words(x_tolerance=3, y_tolerance=3)
    if not words:
        return []
    lines = {}
    for w in words:
        y = round(w["top"] / 5) * 5
        lines.setdefault(y, []).append(w)
    items = []
    for y in sorted(lines):
        texts = [w["text"] for w in sorted(lines[y], key=lambda w: w["x0"])]
        text_str = " ".join(texts)
        if re.search(r"EMP.*MATERIAL", text_str, re.IGNORECASE):
            continue
        if _is_subtotal_row(texts):
            items.append({
                "EMP#/LOCK#": texts[0] if texts else "", "MATERIAL": "** SUBTOTAL **",
                "DESCRIPTION": text_str, "FREQ": "", "EXCH": "", "QTY": "",
                "UNIT PRICE": "", "LINE TOTAL": _extract_subtotal_amount(text_str),
                "TAX": "", "_is_subtotal": True,
            })
            continue
        rec = _classify_row(texts)
        if rec:
            items.append(rec)
    return items


def extract_line_items(pdf_path: str) -> list[dict]:
    """Open a PDF and return a list of line-item dicts."""
    all_items = []
    with pdfplumber.open(pdf_path) as pdf:
        for page in pdf.pages:
            tables = page.extract_tables()
            if tables:
                for table in tables:
                    all_items.extend(_parse_table_rows(table))
            else:
                all_items.extend(_text_fallback_parse(page))
    return all_items


# ─── Excel export ─────────────────────────────────────────────────────────────

_HEADER_FILL = PatternFill("solid", fgColor="1F4E79")
_HEADER_FONT = Font(bold=True, color="FFFFFF", size=11)
_SUBTOTAL_FILL = PatternFill("solid", fgColor="D6E4F0")
_SUBTOTAL_FONT = Font(bold=True, size=10)
_NORMAL_FONT = Font(size=10)
_ALT_FILL = PatternFill("solid", fgColor="EBF4FB")
_thin = Side(style="thin", color="AAAAAA")
_BORDER = Border(left=_thin, right=_thin, top=_thin, bottom=_thin)

_COL_WIDTHS = {
    "EMP#/LOCK#": 12, "MATERIAL": 12, "DESCRIPTION": 38,
    "FREQ": 6, "EXCH": 6, "QTY": 8,
    "UNIT PRICE": 12, "LINE TOTAL": 12, "TAX": 5,
}


def export_to_excel(items: list[dict], output_path: str, source_name: str = ""):
    wb = Workbook()
    ws = wb.active
    ws.title = "Line Items"

    # Title
    ws.merge_cells(f"A1:{get_column_letter(len(COLUMNS))}1")
    c = ws["A1"]
    c.value = f"Invoice Line Items — {source_name}"
    c.font = Font(bold=True, size=13, color="1F4E79")
    c.alignment = Alignment(horizontal="center")
    ws.row_dimensions[1].height = 22

    # Header
    for ci, col in enumerate(COLUMNS, 1):
        cell = ws.cell(row=2, column=ci, value=col)
        cell.font = _HEADER_FONT
        cell.fill = _HEADER_FILL
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = _BORDER
    ws.row_dimensions[2].height = 18

    # Data
    for ri, item in enumerate(items, 3):
        is_sub = item.get("_is_subtotal", False)
        for ci, col in enumerate(COLUMNS, 1):
            val = item.get(col, "")
            if col in ("QTY", "UNIT PRICE", "LINE TOTAL", "FREQ") and val:
                try:
                    val = float(str(val).replace(",", ""))
                except ValueError:
                    pass
            cell = ws.cell(row=ri, column=ci, value=val)
            cell.border = _BORDER
            if is_sub:
                cell.fill = _SUBTOTAL_FILL
                cell.font = _SUBTOTAL_FONT
            else:
                cell.font = _NORMAL_FONT
                if (ri - 3) % 2 == 1:
                    cell.fill = _ALT_FILL
            if col in ("QTY", "UNIT PRICE", "LINE TOTAL", "FREQ"):
                cell.alignment = Alignment(horizontal="right")
                if col in ("UNIT PRICE", "LINE TOTAL") and isinstance(val, float):
                    cell.number_format = "#,##0.000"
                elif col == "QTY" and isinstance(val, float):
                    cell.number_format = "#,##0"
            elif col in ("EMP#/LOCK#", "MATERIAL", "EXCH", "TAX"):
                cell.alignment = Alignment(horizontal="center")
            else:
                cell.alignment = Alignment(horizontal="left")

    for ci, col in enumerate(COLUMNS, 1):
        ws.column_dimensions[get_column_letter(ci)].width = _COL_WIDTHS[col]

    ws.freeze_panes = "A3"
    ws.auto_filter.ref = f"A2:{get_column_letter(len(COLUMNS))}2"
    wb.save(output_path)
