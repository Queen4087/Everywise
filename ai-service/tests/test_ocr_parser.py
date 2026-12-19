"""Unit tests for the Everwise receipt OCR parser & math consistency checker."""

from app.ocr.parser import parse_receipt_text


def test_parses_ethiopian_vat_receipt_and_telebirr_hint() -> None:
    sample = """
    Dire Dawa Packaging Supply
    TIN: 0045129876
    Receipt No: FS-2026-0412
    Date: 2026-12-18
    2 x Cardboard Box Pack   400.00
    Subtotal: 1,000.00
    VAT (15%): 150.00
    Grand Total: 1,150.00
    Paid via Telebirr
    """
    parsed = parse_receipt_text(sample)
    assert parsed.merchant_name == "Dire Dawa Packaging Supply"
    assert parsed.receipt_number == "FS-2026-0412"
    assert parsed.receipt_date == "2026-12-18"
    assert parsed.currency == "ETB"
    assert parsed.subtotal == "1000.0000"
    assert parsed.tax_amount == "150.0000"
    assert parsed.total_amount == "1150.0000"
    assert parsed.payment_method_hint == "TELEBIRR"
    assert parsed.math_consistent is True
    assert len(parsed.items) == 1
    assert parsed.items[0].line_total == "400.0000"


def test_flags_math_mismatch_and_lowers_total_confidence() -> None:
    sample = """
    Sabian Fuel Station
    Date: 19/12/2026
    Subtotal: 500.00
    VAT: 75.00
    Total: 600.00
    """
    parsed = parse_receipt_text(sample)
    assert parsed.receipt_date == "2026-12-19"
    assert parsed.math_consistent is False
    assert parsed.consistency_note is not None
    assert float(parsed.field_confidences["totalAmount"]) < 0.80
