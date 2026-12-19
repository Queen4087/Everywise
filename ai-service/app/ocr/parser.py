"""Deterministic receipt & invoice text parser using Decimal arithmetic (zero floats)."""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import re


def _to_dec(raw: str) -> Decimal | None:
    cleaned = raw.replace(",", "").replace(" ", "").strip()
    if not cleaned:
        return None
    try:
        return Decimal(cleaned).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)
    except InvalidOperation:
        return None


AMOUNT_PATTERN = re.compile(r"(?:ETB|Br\.?|Birr)?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,4})?|\d+(?:\.\d{1,4})?)", re.IGNORECASE)
DATE_ISO_PATTERN = re.compile(r"\b(20\d{2}-\d{2}-\d{2})\b")
DATE_DMY_PATTERN = re.compile(r"\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b")
RECEIPT_NO_PATTERN = re.compile(
    r"(?:receipt|invoice|fs|ref|bill|no)\s*[#:\.]?\s*([A-Z0-9][A-Z0-9\-/]{2,32})",
    re.IGNORECASE,
)


@dataclass
class ParsedReceiptLine:
    line_no: int
    description: str
    quantity: str
    unit_price: str | None
    line_total: str
    confidence: str


@dataclass
class ParsedReceipt:
    merchant_name: str | None = None
    receipt_number: str | None = None
    receipt_date: str | None = None
    currency: str = "ETB"
    subtotal: str | None = None
    tax_amount: str | None = None
    total_amount: str | None = None
    payment_method_hint: str | None = None
    math_consistent: bool = True
    consistency_note: str | None = None
    overall_confidence: str = "0.0000"
    field_confidences: dict[str, str] = field(default_factory=dict)
    items: list[ParsedReceiptLine] = field(default_factory=list)


def _extract_amount_from_line(line: str) -> Decimal | None:
    matches = AMOUNT_PATTERN.findall(line)
    if not matches:
        return None
    # Pick last numeric match on the line (typical receipt layout: "Total   1,150.00")
    return _to_dec(matches[-1])


def _extract_date(text: str) -> tuple[str | None, Decimal]:
    iso_match = DATE_ISO_PATTERN.search(text)
    if iso_match:
        return iso_match.group(1), Decimal("0.9400")
    dmy_match = DATE_DMY_PATTERN.search(text)
    if dmy_match:
        day, month, year = int(dmy_match.group(1)), int(dmy_match.group(2)), int(dmy_match.group(3))
        if 1 <= month <= 12 and 1 <= day <= 31:
            return f"{year:04d}-{month:02d}-{day:02d}", Decimal("0.8400")
    return None, Decimal("0.0000")


def _detect_payment_hint(text_lower: str) -> str | None:
    if "telebirr" in text_lower:
        return "TELEBIRR"
    if "cbe birr" in text_lower or "cbebirr" in text_lower:
        return "CBE_BIRR"
    if "bank transfer" in text_lower or "cbe" in text_lower or "awash" in text_lower:
        return "BANK_TRANSFER"
    if "cash" in text_lower:
        return "CASH"
    return None


def parse_receipt_text(raw_text: str) -> ParsedReceipt:
    """Parse raw OCR text from Ethiopian/international thermal receipts into structured JSON."""
    result = ParsedReceipt()
    lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
    if not lines:
        result.math_consistent = False
        result.consistency_note = "No readable text detected on document. Enter values manually."
        return result

    text_lower = raw_text.lower()

    # Merchant name heuristic: first non-numeric, non-label line
    for ln in lines[:4]:
        if len(ln) >= 3 and not re.match(r"^(tel|tin|date|receipt|invoice|tax|vat|cash)", ln, re.IGNORECASE):
            result.merchant_name = ln[:140]
            result.field_confidences["merchantName"] = "0.8600"
            break
    else:
        result.field_confidences["merchantName"] = "0.4000"

    # Receipt number
    rn_match = RECEIPT_NO_PATTERN.search(raw_text)
    if rn_match:
        result.receipt_number = rn_match.group(1).strip()
        result.field_confidences["receiptNumber"] = "0.8800"
    else:
        result.field_confidences["receiptNumber"] = "0.0000"

    # Date
    parsed_date, date_conf = _extract_date(raw_text)
    result.receipt_date = parsed_date
    result.field_confidences["receiptDate"] = str(date_conf)

    # Currency
    if "usd" in text_lower or "$" in raw_text:
        result.currency = "USD"
    else:
        result.currency = "ETB"

    # Payment hint
    result.payment_method_hint = _detect_payment_hint(text_lower)

    # Monetary totals
    subtotal: Decimal | None = None
    tax: Decimal | None = None
    total: Decimal | None = None

    for ln in lines:
        low = ln.lower()
        amt = _extract_amount_from_line(ln)
        if amt is None:
            continue
        if "subtotal" in low or "sub total" in low or "sub-total" in low or "net amount" in low:
            subtotal = amt
        elif re.search(r"\b(vat|tax|tot)\b", low):
            # Avoid grabbing "VAT REG NO: 123456"
            if "reg" not in low and "tin" not in low and not re.search(r"\bno\b", low):
                tax = amt
        elif re.search(r"\b(grand total|total due|total)\b", low):
            total = amt

    if subtotal is not None:
        result.subtotal = str(subtotal)
        result.field_confidences["subtotal"] = "0.8900"
    if tax is not None:
        result.tax_amount = str(tax)
        result.field_confidences["taxAmount"] = "0.8700"
    if total is not None:
        result.total_amount = str(total)
        result.field_confidences["totalAmount"] = "0.9200"
    else:
        result.field_confidences["totalAmount"] = "0.0000"

    # Extract simple line items matching "2 x Coffee  150.00" or "Flour 50kg   1,200.00"
    item_line_no = 1
    for ln in lines:
        low = ln.lower()
        if any(k in low for k in ("total", "vat", "tax", "tin", "date", "receipt", "invoice", "tel", "thank", "cash", "telebirr", "change")):
            continue
        m_qty = re.match(r"^(\d+(?:\.\d+)?)\s*[xX*]\s+(.+?)\s{2,}(\d{1,3}(?:,\d{3})*(?:\.\d{1,4})?)$", ln)
        if m_qty:
            qty = Decimal(m_qty.group(1)).quantize(Decimal("0.000001"))
            desc = m_qty.group(2).strip()[:200]
            line_tot = _to_dec(m_qty.group(3))
            if line_tot is not None:
                unit_p = (line_tot / qty).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP) if qty > 0 else None
                result.items.append(
                    ParsedReceiptLine(
                        line_no=item_line_no,
                        description=desc,
                        quantity=str(qty),
                        unit_price=str(unit_p) if unit_p is not None else None,
                        line_total=str(line_tot),
                        confidence="0.8100",
                    )
                )
                item_line_no += 1

    # Mathematical consistency check (exact Decimal)
    if subtotal is not None and total is not None:
        effective_tax = tax if tax is not None else Decimal("0.0000")
        expected = subtotal + effective_tax
        diff = abs(expected - total)
        if diff > Decimal("0.0500"):
            result.math_consistent = False
            result.consistency_note = (
                f"Subtotal ({subtotal}) + Tax ({effective_tax}) = {expected}, "
                f"which differs from Total ({total}) by {diff}. Please review."
            )
            result.field_confidences["totalAmount"] = "0.6200"
        else:
            result.math_consistent = True
    elif total is None:
        result.math_consistent = False
        result.consistency_note = "Could not detect total amount; manual review required."

    # Overall confidence average across core fields
    core_keys = ["merchantName", "receiptNumber", "receiptDate", "totalAmount"]
    scores = [Decimal(result.field_confidences.get(k, "0.0000")) for k in core_keys]
    avg = (sum(scores) / Decimal(len(scores))).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)
    result.overall_confidence = str(avg)

    return result
