#!/usr/bin/env python3
"""Local, no-cloud-billing Hyundai Motor Philippines brochure importer.

Downloads only official HMP-hosted e-Brochures, extracts table cells locally,
reconstructs merged cells from PDF geometry, and writes a validated JSON file
for the existing TEAM RER Apps Script importer.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlparse

import requests
import pdfplumber

try:
    import camelot
except Exception:  # Camelot is a secondary parser, never a hard requirement.
    camelot = None

BASE = "https://www.hyundai.com/ph/en/find-a-car/"
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "Chrome/120.0.0.0 Safari/537.36"
)
PDF_PREFIX = re.compile(
    r"^https://www\.hyundai\.com/content/dam/hyundai/(?:ph/en|template_en/en)/"
    r"data/marketing/brochure/product/",
    re.I,
)

# Exact HMP brochure labels already used by the TEAM RER Apps Script retry.
# These are match constraints, not generated/fallback trim names.
MODELS: dict[str, dict[str, Any]] = {
    "IONIQ5N": {
        "slug": "ioniq5N",
        "pdf": re.compile(r"/product/N/IONIQ-5-N-FLYER\.pdf(?:[?#]|$)", re.I),
        "variants": ["EV AWD"],
    },
    "IONIQ9": {
        "slug": "ioniq9",
        "pdf": re.compile(r"/product/ioniq9/HYUNDAI-IONIQ9-FLYER\.pdf(?:[?#]|$)", re.I),
        "variants": ["EV Calligraphy AWD Long Range"],
    },
    "KONA": {
        "slug": "all-new-kona",
        "pdf": re.compile(r"/product/kona/(?:HYUNDAI-KONA|ALL-NEW-KONA-FLYER)\.pdf(?:[?#]|$)", re.I),
        "variants": ["1.6 HEV Premium 6DCT", "1.6 HEV GLS 6DCT"],
    },
    "CRETA": {
        "slug": "new-creta",
        "pdf": re.compile(r"/product/creta/new-creta-2025/HYUNDAI-CRETA\.pdf(?:[?#]|$)", re.I),
        "variants": ["1.5T N Line 7DCT", "1.5 Premium IVT", "1.5 GLS IVT", "1.5 GL IVT"],
    },
    "TUCSON": {
        "slug": "tucson",
        "pdf": re.compile(r"/product/tucson/HYUNDAI-TUCSON\.pdf(?:[?#]|$)", re.I),
        "variants": ["1.6T HEV GLS 6AT", "2.0 Diesel GLS+ 8AT", "2.0 Gas GLS 6AT"],
    },
    "VENUE": {
        "slug": "venue",
        "pdf": re.compile(r"/product/venue/HYUNDAI-VENUE\.pdf(?:[?#]|$)", re.I),
        "variants": ["1.6 GLS 6AT", "1.6 GL 6AT", "1.6 GL 6MT"],
    },
}

UNIT_RE = re.compile(
    r"^(?:mm|cm|m|cc|ps(?:\s*/\s*rpm)?|nm(?:\s*/\s*rpm)?|kg(?:-m)?|"
    r"l|kw|kwh|v|km|rpm|front\s*/\s*rear|front rear|front|rear|"
    r"driver|passenger|material|type|unit|n/?a)$",
    re.I,
)

CATEGORY_RULES = [
    (re.compile(r"^dimensions?(?:\s+(?:and\s+)?weight)?$", re.I), "Dimensions"),
    (re.compile(r"^(?:engine|motor|powertrain)(?:\s*(?:&|and)?\s*transmission)?$", re.I), "Engine"),
    (re.compile(r"^electric\s+motor$", re.I), "Engine"),
    (re.compile(r"^transmission$", re.I), "Transmission"),
    (re.compile(r"^steering$", re.I), "Steering"),
    (re.compile(r"^chassis$", re.I), "Chassis"),
    (re.compile(r"^exterior$", re.I), "Exterior"),
    (re.compile(r"^interior(?:\s+(?:&|and)\s+convenience)?$", re.I), "Interior"),
    (re.compile(r"^convenience$", re.I), "Convenience"),
    (re.compile(r"^safety\s+(?:&|and)\s+security$", re.I), "Safety & Security"),
    (re.compile(r"^hyundai\s+smartsense$", re.I), "Hyundai SmartSense"),
]
REQUIRED_CATEGORIES = {"Dimensions", "Engine", "Steering", "Chassis"}


def clean(value: Any) -> str:
    if value is None:
        return ""
    return re.sub(r"\s+", " ", str(value).replace("\u00a0", " ")).strip()


def norm(value: Any) -> str:
    return re.sub(r"[^a-z0-9]+", "", clean(value).lower())


def map_category(value: str) -> str:
    text = clean(value).strip(":-–— ")
    for pattern, category in CATEGORY_RULES:
        if pattern.fullmatch(text):
            return category
    return ""


def normalize_value(value: str) -> str:
    value = clean(value)
    if value in {"-", "–", "—", "N/A", "n/a"}:
        return "Not equipped"
    return value


class PdfLinkParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.hrefs: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() != "a":
            return
        for key, value in attrs:
            if key.lower() == "href" and value:
                self.hrefs.append(value.strip())


def discover_pdf_url(session: requests.Session, model: str) -> tuple[str, str]:
    cfg = MODELS[model]
    slug = cfg["slug"]
    page_urls = [BASE + slug + suffix for suffix in ("/specification", "/highlights", "")]
    matched: dict[str, str] = {}
    last_error = ""

    for page_url in page_urls:
        try:
            response = session.get(page_url, timeout=(15, 40))
            response.raise_for_status()
            parser = PdfLinkParser()
            parser.feed(response.text)
            for href in parser.hrefs:
                absolute = urljoin(page_url, href).replace("&amp;", "&").split("#", 1)[0]
                if not PDF_PREFIX.match(absolute):
                    continue
                if cfg["pdf"].search(urlparse(absolute).path):
                    matched.setdefault(absolute, page_url)
        except requests.RequestException as exc:
            last_error = str(exc)

    if len(matched) != 1:
        if not matched:
            raise RuntimeError(
                f"{model}: no matching official HMP PDF link found on its model pages. "
                f"{last_error or 'The brochure URL may have changed.'}"
            )
        raise RuntimeError(f"{model}: {len(matched)} matching HMP brochure URLs found; refusing ambiguous source.")

    pdf_url, page_url = next(iter(matched.items()))
    return pdf_url, page_url


def download_pdf(session: requests.Session, url: str, path: Path) -> None:
    response = session.get(url, timeout=(20, 90))
    response.raise_for_status()
    content = response.content
    if len(content) < 1000 or not content.startswith(b"%PDF"):
        raise RuntimeError(f"Official HMP URL did not return a valid PDF: HTTP {response.status_code}.")
    path.write_bytes(content)


def fill_merged_cells(table: Any) -> list[list[str]]:
    """Expand pdfplumber merged cells from the actual cell bounding boxes."""
    raw = table.extract() or []
    if not raw:
        return []
    matrix = [[clean(value) if value is not None else None for value in row] for row in raw]
    tops = sorted({round(cell[1], 1) for cell in table.cells if cell is not None})
    lefts = sorted({round(cell[0], 1) for cell in table.cells if cell is not None})

    for row_index, row in enumerate(table.rows):
        if row_index >= len(matrix):
            break
        for col_index, cell in enumerate(row.cells):
            if cell is None or col_index >= len(matrix[row_index]):
                continue
            x0, top, x1, bottom = (round(value, 1) for value in cell)
            value = matrix[row_index][col_index]
            if not value:
                continue
            for rr, y in enumerate(tops):
                if top <= y < bottom and rr < len(matrix):
                    for cc, x in enumerate(lefts):
                        if x0 <= x < x1 and cc < len(matrix[rr]):
                            matrix[rr][cc] = value

    width = max((len(row) for row in matrix), default=0)
    return [[clean(value) for value in row] + [""] * (width - len(row)) for row in matrix]


def find_variant_header(rows: list[list[str]], variants: list[str]) -> tuple[int, dict[str, int], bool] | None:
    variant_by_norm = {norm(item): item for item in variants}
    best: tuple[int, dict[str, int], bool] | None = None
    for row_index, row in enumerate(rows[:15]):
        found: dict[str, int] = {}
        for col_index, cell in enumerate(row):
            key = norm(cell)
            if key in variant_by_norm:
                found[variant_by_norm[key]] = col_index
        if not found:
            continue
        first = norm(row[0] if row else "")
        structured = (
            len(row) >= 4
            and first == "category"
            and norm(row[1]) == "specification"
            and norm(row[2]) in {"unit", "unitsubcategory", "subcategory"}
        )
        variant_lead = first in {"variant", "trim", "specification"} or first.startswith("hyundai")
        if not (structured or variant_lead):
            continue
        score = len(found) * 10 + (5 if structured else 0)
        if best is None or score > len(best[1]) * 10 + (5 if best[2] else 0):
            best = (row_index, found, structured)
    return best


def derive_unit(label: str, category: str, column_unit: str) -> str:
    unit = clean(column_unit)
    if unit and UNIT_RE.fullmatch(unit):
        return unit
    match = re.search(r"\(([^)]+)\)", label)
    if match:
        return clean(match.group(1))
    key = norm(label)
    if category == "Dimensions":
        return "mm"
    if key == "displacement":
        return "cc"
    if "maximumpower" in key or "maximumoutput" in key:
        return "PS/rpm"
    if "maximumtorque" in key:
        return "Nm/rpm"
    if "fueltankcapacity" in key:
        return "L"
    return ""


def parse_pdfplumber_tables(pdf_path: Path, model: str) -> tuple[dict[str, list[dict[str, str]]], list[str], int]:
    expected_variants = MODELS[model]["variants"]
    found_rows: dict[str, dict[tuple[str, str], dict[str, str]]] = {v: {} for v in expected_variants}
    diagnostics: list[str] = []
    total_text = 0

    with pdfplumber.open(str(pdf_path)) as pdf:
        for page_number, page in enumerate(pdf.pages, start=1):
            page_text = page.extract_text() or ""
            total_text += len(page_text)
            if not page_text.strip():
                continue
            tables = page.find_tables(table_settings={
                "vertical_strategy": "lines",
                "horizontal_strategy": "lines",
                "snap_tolerance": 4,
                "join_tolerance": 4,
                "intersection_tolerance": 5,
                "edge_min_length": 12,
            })
            if not tables:
                # A non-ruled fallback is useful for brochures whose text columns
                # align but whose vertical rules are faint or absent.
                tables = page.find_tables(table_settings={
                    "vertical_strategy": "text",
                    "horizontal_strategy": "lines",
                    "text_x_tolerance": 3,
                    "text_y_tolerance": 3,
                    "snap_tolerance": 4,
                    "join_tolerance": 4,
                })
            for table_index, table in enumerate(tables, start=1):
                rows = fill_merged_cells(table)
                header = find_variant_header(rows, expected_variants)
                if not header:
                    continue
                header_row, variant_cols, structured = header
                diagnostics.append(
                    f"pdfplumber page {page_number} table {table_index}: "
                    f"matched {len(variant_cols)}/{len(expected_variants)} variant headers"
                )
                if len(variant_cols) != len(expected_variants):
                    # Partial header sets are not imported; a later table may carry
                    # the complete column set. The final model validation fails closed.
                    continue

                current_category = "General"
                for row in rows[header_row + 1:]:
                    if not row:
                        continue
                    if structured:
                        category_raw = clean(row[0]) if len(row) > 0 else ""
                        label = clean(row[1]) if len(row) > 1 else ""
                        unit_text = clean(row[2]) if len(row) > 2 else ""
                        mapped = map_category(category_raw)
                        section_band = mapped and all(
                            not clean(cell) or norm(cell) == norm(category_raw)
                            for cell in row[1:]
                        )
                        if section_band:
                            current_category = mapped
                            continue
                        category = mapped or current_category
                    else:
                        label = clean(row[0]) if len(row) > 0 else ""
                        second = clean(row[1]) if len(row) > 1 else ""
                        mapped = map_category(label)
                        # Section band: the category cell is merged across the row.
                        section_band = mapped and all(
                            not clean(cell) or norm(cell) == norm(label)
                            for cell in row[1:]
                        )
                        if section_band:
                            current_category = mapped
                            continue
                        category = mapped if norm(label) == "transmission" else current_category
                        if norm(label) == "seats" and norm(second) in {"material", "front", "rear"}:
                            label = f"{label} - {second}"
                            unit_text = ""
                        else:
                            unit_text = second if UNIT_RE.fullmatch(second) else ""
                        if second and not unit_text and norm(label) in {"safety", "airbags"}:
                            label = f"{label} - {second}"

                    if not label or norm(label) in {
                        "variant", "trim", "category", "specification", "unit",
                        "unitsubcategory", "item", "model",
                    }:
                        continue
                    # Category labels with a specification value (e.g. Transmission)
                    # are legitimate data rows, not section headers.
                    if map_category(label) and not (norm(label) == "transmission"):
                        continue

                    for variant, col_index in variant_cols.items():
                        value = normalize_value(row[col_index] if col_index < len(row) else "")
                        if not value:
                            continue
                        spec = re.sub(r"\s*\([^)]*\)\s*", " ", label)
                        spec = clean(spec)
                        unit = derive_unit(label, category, unit_text)
                        key = (category, norm(spec))
                        candidate = {
                            "category": category,
                            "specification": spec,
                            "value": value,
                            "unit": unit,
                        }
                        previous = found_rows[variant].get(key)
                        if previous and previous["value"] != value:
                            raise RuntimeError(
                                f"{model} {variant}: conflicting PDF values for "
                                f"{category} / {spec}: '{previous['value']}' vs '{value}'."
                            )
                        found_rows[variant][key] = candidate

        if total_text < 80:
            raise RuntimeError(
                f"{model}: PDF has no usable text layer. The local text-table parser will not invent OCR values."
            )

        full_text = "\n".join(page.extract_text() or "" for page in pdf.pages)
        warranty = re.search(r"(\d+\s*YEAR\s*/\s*[\d,]+\s*km\s+Warranty(?:\s+Coverage)?)", full_text, re.I)
        if warranty:
            for variant in expected_variants:
                found_rows[variant][("Warranty", "manufacturerwarranty")] = {
                    "category": "Warranty",
                    "specification": "Manufacturer Warranty",
                    "value": clean(warranty.group(1)),
                    "unit": "",
                }

    return {variant: list(rows.values()) for variant, rows in found_rows.items()}, diagnostics, total_text


def parse_camelot_fallback(pdf_path: Path, model: str) -> tuple[dict[str, list[dict[str, str]]], list[str]]:
    """Secondary parser; imports only clear cell-aligned output, never inferred merges."""
    variants = MODELS[model]["variants"]
    results: dict[str, dict[tuple[str, str], dict[str, str]]] = {v: {} for v in variants}
    diagnostics: list[str] = []
    if camelot is None:
        return {v: [] for v in variants}, ["Camelot unavailable; secondary parser skipped."]

    for flavor in ("lattice", "stream", "network"):
        try:
            tables = camelot.read_pdf(str(pdf_path), pages="all", flavor=flavor)
        except Exception as exc:
            diagnostics.append(f"Camelot {flavor}: {type(exc).__name__}: {exc}")
            continue
        for table_number, table in enumerate(tables, start=1):
            matrix = [[clean(v) for v in row] for row in table.df.values.tolist()]
            header = find_variant_header(matrix, variants)
            if not header:
                continue
            header_row, variant_cols, structured = header
            if len(variant_cols) != len(variants):
                continue
            diagnostics.append(f"Camelot {flavor} table {table_number}: full variant header matched")
            category = "General"
            for row in matrix[header_row + 1:]:
                if not row:
                    continue
                if structured:
                    category_raw = row[0] if len(row) else ""
                    label = row[1] if len(row) > 1 else ""
                    unit_text = row[2] if len(row) > 2 else ""
                    mapped = map_category(category_raw)
                    if mapped and not label:
                        category = mapped
                        continue
                    category = mapped or category
                else:
                    label = row[0] if row else ""
                    second = row[1] if len(row) > 1 else ""
                    mapped = map_category(label)
                    if mapped and not second:
                        category = mapped
                        continue
                    if norm(label) == "transmission":
                        category = "Transmission"
                    unit_text = second if UNIT_RE.fullmatch(second) else ""
                if not label or map_category(label) and norm(label) != "transmission":
                    continue
                for variant, col_index in variant_cols.items():
                    value = normalize_value(row[col_index] if col_index < len(row) else "")
                    if not value:
                        continue
                    spec = clean(re.sub(r"\s*\([^)]*\)\s*", " ", label))
                    candidate = {
                        "category": category,
                        "specification": spec,
                        "value": value,
                        "unit": derive_unit(label, category, unit_text),
                    }
                    results[variant][(category, norm(spec))] = candidate
        if all(results[v] for v in variants):
            break

    return {v: list(rows.values()) for v, rows in results.items()}, diagnostics


def validate_variant(model: str, variant: str, rows: list[dict[str, str]]) -> None:
    if len(rows) < 10:
        raise RuntimeError(f"{model} / {variant}: only {len(rows)} specification rows extracted (minimum 10).")
    categories = {row["category"] for row in rows if row.get("category")}
    missing = sorted(REQUIRED_CATEGORIES - categories)
    if missing:
        raise RuntimeError(f"{model} / {variant}: required categories missing: {', '.join(missing)}.")
    seen: set[tuple[str, str]] = set()
    for row in rows:
        category = clean(row.get("category"))
        specification = clean(row.get("specification"))
        value = clean(row.get("value"))
        key = (norm(category), norm(specification))
        if not category or not specification or not value:
            raise RuntimeError(f"{model} / {variant}: blank category, specification, or value detected.")
        if key in seen:
            raise RuntimeError(f"{model} / {variant}: duplicate specification label '{category} / {specification}'.")
        seen.add(key)


def process_model(session: requests.Session, model: str, work_dir: Path) -> dict[str, Any]:
    cfg = MODELS[model]
    pdf_url, page_url = discover_pdf_url(session, model)
    safe_slug = cfg["slug"].replace("/", "_")
    pdf_path = work_dir / f"HMP-{safe_slug}.pdf"
    download_pdf(session, pdf_url, pdf_path)

    parsed, diagnostics, text_chars = parse_pdfplumber_tables(pdf_path, model)
    failures: list[str] = []
    validated: list[dict[str, Any]] = []
    for variant in cfg["variants"]:
        rows = parsed.get(variant, [])
        try:
            validate_variant(model, variant, rows)
            validated.append({"sourceVariant": variant, "rows": rows})
        except RuntimeError as exc:
            failures.append(str(exc))

    # Camelot only runs when pdfplumber failed to provide every complete trim.
    if failures:
        fallback, camelot_diagnostics = parse_camelot_fallback(pdf_path, model)
        diagnostics.extend(camelot_diagnostics)
        if fallback:
            fallback_errors: list[str] = []
            validated_by_variant = {item["sourceVariant"]: item for item in validated}
            for variant in cfg["variants"]:
                if variant in validated_by_variant:
                    continue
                try:
                    validate_variant(model, variant, fallback.get(variant, []))
                    validated_by_variant[variant] = {
                        "sourceVariant": variant,
                        "rows": fallback[variant],
                    }
                except RuntimeError as exc:
                    fallback_errors.append(str(exc))
            validated = [validated_by_variant[v] for v in cfg["variants"] if v in validated_by_variant]
            failures = fallback_errors

    if failures:
        raise RuntimeError("; ".join(failures))

    return {
        "model": model,
        "slug": cfg["slug"],
        "sourcePageUrl": page_url,
        "sourcePdfUrl": pdf_url,
        "sourceTitle": f"Hyundai Motor Philippines official e-Brochure — {model}",
        "textCharacters": text_chars,
        "parser": "pdfplumber geometry with Camelot fallback",
        "diagnostics": diagnostics,
        "trims": validated,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract six pending Hyundai Philippines brochure models locally.")
    parser.add_argument("--models", nargs="+", choices=sorted(MODELS), default=sorted(MODELS),
                        help="Models to process (default: all six pending models).")
    parser.add_argument("--output-dir", default="hmp_local_output", help="Output folder for PDFs and JSON.")
    args = parser.parse_args()

    output_dir = Path(args.output_dir).expanduser().resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    session = requests.Session()
    session.headers.update({
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/pdf,application/xhtml+xml,*/*;q=0.8",
        "Accept-Language": "en-PH,en;q=0.9",
    })

    report: dict[str, Any] = {
        "schemaVersion": 1,
        "source": "HMP official Philippines e-Brochures; local open-source extraction",
        "generatedAt": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        "parser": {
            "pdfplumber": getattr(pdfplumber, "__version__", "unknown"),
            "camelot": getattr(camelot, "__version__", "not installed") if camelot else "not installed",
        },
        "models": [],
        "errors": [],
        "summary": {"modelsAttempted": len(args.models), "modelsParsed": 0, "trimsParsed": 0, "rowsParsed": 0},
    }

    for model in args.models:
        print(f"[{model}] locating the official HMP brochure...", flush=True)
        try:
            result = process_model(session, model, output_dir)
            report["models"].append(result)
            report["summary"]["modelsParsed"] += 1
            report["summary"]["trimsParsed"] += len(result["trims"])
            report["summary"]["rowsParsed"] += sum(len(trim["rows"]) for trim in result["trims"])
            print(f"[{model}] validated {len(result['trims'])} trims / "
                  f"{sum(len(t['rows']) for t in result['trims'])} rows", flush=True)
        except Exception as exc:
            message = f"{model}: {type(exc).__name__}: {exc}"
            report["errors"].append(message)
            print(f"[{model}] NOT IMPORTED — {message}", file=sys.stderr, flush=True)
        time.sleep(0.25)

    report["summary"]["modelsFailed"] = len(report["errors"])
    file_name = "hmp_specs_import_" + datetime.now().strftime("%Y%m%d_%H%M%S") + ".json"
    output_path = output_dir / file_name
    output_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    print("\nRESULT")
    print(json.dumps(report["summary"], indent=2))
    print(f"JSON: {output_path}")
    if report["errors"]:
        print("\nModels rejected (no partial data exported for those models):")
        for error in report["errors"]:
            print(" - " + error)
    return 0 if report["summary"]["modelsParsed"] else 2


if __name__ == "__main__":
    raise SystemExit(main())
