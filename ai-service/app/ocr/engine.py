"""Pluggable OCR engine adapter with graceful fallback when native OCR binaries are absent."""

from __future__ import annotations

import base64
import io
import time
from typing import Any

from app.ocr.parser import parse_receipt_text


def _try_extract_text(file_bytes: bytes, mime_type: str, engine_name: str) -> tuple[str, str]:
    """Attempt OCR extraction using configured engine, falling back cleanly if unavailable."""
    if mime_type == "text/plain":
        return file_bytes.decode("utf-8", errors="ignore"), "plain_text"

    # Try PaddleOCR if configured and installed
    if engine_name == "paddleocr":
        try:
            from paddleocr import PaddleOCR  # type: ignore
            import numpy as np  # type: ignore
            from PIL import Image  # type: ignore

            img = Image.open(io.BytesIO(file_bytes)).convert("RGB")
            ocr = PaddleOCR(use_angle_cls=True, lang="en", show_log=False)
            result = ocr.ocr(np.array(img), cls=True)
            lines = [line[1][0] for page in (result or []) for line in (page or []) if line and len(line) > 1]
            return "\n".join(lines), "paddleocr"
        except Exception:
            pass

    # Try Tesseract via pytesseract if installed
    try:
        import pytesseract  # type: ignore
        from PIL import Image  # type: ignore

        img = Image.open(io.BytesIO(file_bytes))
        return pytesseract.image_to_string(img), "tesseract"
    except Exception:
        pass

    # Minimal PDF text fallback (extracts uncompressed ASCII text runs if present)
    if mime_type == "application/pdf":
        ascii_text = file_bytes.decode("latin-1", errors="ignore")
        if "BT" in ascii_text and "ET" in ascii_text:
            return ascii_text[:4000], "pdf_text_fallback"

    return "", "unavailable_manual_review"


def run_ocr_extraction(
    *,
    content_base64: str | None,
    mime_type: str,
    engine_name: str,
    raw_text_override: str | None = None,
) -> dict[str, Any]:
    """Execute OCR + structured receipt parsing and return confidence-annotated JSON."""
    started = time.perf_counter()

    if raw_text_override is not None:
        raw_text = raw_text_override
        model_version = "parser-direct-v1"
    elif content_base64:
        file_bytes = base64.b64decode(content_base64)
        raw_text, model_version = _try_extract_text(file_bytes, mime_type, engine_name)
    else:
        raw_text = ""
        model_version = "empty-input"

    parsed = parse_receipt_text(raw_text)
    duration_ms = int((time.perf_counter() - started) * 1000)

    return {
        "modelVersion": model_version,
        "durationMs": duration_ms,
        "merchantName": parsed.merchant_name,
        "receiptNumber": parsed.receipt_number,
        "receiptDate": parsed.receipt_date,
        "currency": parsed.currency,
        "subtotal": parsed.subtotal,
        "taxAmount": parsed.tax_amount,
        "totalAmount": parsed.total_amount,
        "paymentMethodHint": parsed.payment_method_hint,
        "mathConsistent": parsed.math_consistent,
        "consistencyNote": parsed.consistency_note,
        "overallConfidence": parsed.overall_confidence,
        "fieldConfidences": parsed.field_confidences,
        "rawOcrText": raw_text[:10000],
        "items": [
            {
                "lineNo": it.line_no,
                "description": it.description,
                "quantity": it.quantity,
                "unitPrice": it.unit_price,
                "lineTotal": it.line_total,
                "confidence": it.confidence,
            }
            for it in parsed.items
        ],
    }
