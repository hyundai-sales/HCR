import importlib.util
from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.platypus import SimpleDocTemplate, Table, TableStyle

SCRIPT = Path(__file__).parents[1] / "tools" / "hmp_pdf_import.py"
spec = importlib.util.spec_from_file_location("hmp_pdf_import", SCRIPT)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


def make_fixture(path: Path):
    variants = mod.MODELS["VENUE"]["variants"]
    rows = [
        ["Variant", "", *variants],
        ["DIMENSION", "", "", "", ""],
        ["Overall (LxWxH)", "mm", "4040 x 1770 x 1565", "", ""],
        ["Wheelbase", "mm", "2520", "2520", "2520"],
        ["ENGINE & TRANSMISSION", "", "", "", ""],
        ["Type", "", "1.6 Gasoline Engine", "1.6 Gasoline Engine", "1.6 Gasoline Engine"],
        ["Displacement", "cc", "1591", "1591", "1591"],
        ["Maximum Output", "PS/rpm", "123 / 6300", "123 / 6300", "123 / 6300"],
        ["Maximum Torque", "Nm/rpm", "150.7 / 4850", "150.7 / 4850", "150.7 / 4850"],
        ["Transmission", "", "6-Speed AT", "6-Speed AT", "6-Speed MT"],
        ["CHASSIS", "", "", "", ""],
        ["Suspension (Front/Rear)", "Front/Rear", "MacPherson / Torsion", "MacPherson / Torsion", "MacPherson / Torsion"],
        ["Brakes (Front/Rear)", "Front/Rear", "Disc / Disc", "Disc / Disc", "Disc / Drum"],
        ["Wheels (Tires)", "", "17 Alloy / 205/55R17", "15 Alloy / 185/65R15", "15 Steel / 185/65R15"],
        ["STEERING", "", "", "", ""],
        ["Steering Type", "", "MDPS", "MDPS", "MDPS"],
        ["Adjustment", "", "Tilt & Telescopic", "Tilt & Telescopic", "Tilt"],
        ["Material", "", "Leather", "Polyurethane", "Polyurethane"],
    ]
    doc = SimpleDocTemplate(str(path), pagesize=landscape(A4))
    table = Table(rows, colWidths=[170, 70, 150, 150, 150], repeatRows=1)
    style = [
        ("GRID", (0, 0), (-1, -1), 0.5, colors.black),
        ("BACKGROUND", (0, 0), (-1, 0), colors.lightblue),
        ("SPAN", (0, 0), (1, 0)),
    ]
    for ridx in [1, 4, 10, 14]:
        style.append(("SPAN", (0, ridx), (-1, ridx)))
        style.append(("BACKGROUND", (0, ridx), (-1, ridx), colors.lightgrey))
    style.append(("SPAN", (2, 2), (4, 2)))
    table.setStyle(TableStyle(style))
    doc.build([table])


def test_merged_cell_reconstruction_and_variant_alignment(tmp_path):
    pdf = tmp_path / "venue_fixture.pdf"
    make_fixture(pdf)
    parsed, diagnostics, text_chars = mod.parse_pdfplumber_tables(pdf, "VENUE")
    assert text_chars > 80
    assert len(diagnostics) >= 1
    for variant in mod.MODELS["VENUE"]["variants"]:
        mod.validate_variant("VENUE", variant, parsed[variant])
    rows = {r["specification"]: r["value"] for r in parsed["1.6 GL 6MT"]}
    assert rows["Transmission"] == "6-Speed MT"
    assert rows["Overall"] == "4040 x 1770 x 1565"


def test_rejects_incomplete_trim():
    try:
        mod.validate_variant("VENUE", "1.6 GL 6MT", [{"category": "Dimensions", "specification": "Length", "value": "1", "unit": "mm"}])
    except RuntimeError as exc:
        assert "only 1 specification rows" in str(exc)
    else:
        raise AssertionError("Incomplete trim must be rejected")


def test_structured_category_spec_unit_variant_layout(tmp_path):
    variant = mod.MODELS["IONIQ9"]["variants"][0]
    data = [
        ["Category", "Specification", "Unit / Subcategory", variant],
        ["Dimensions", "Overall (LxWxH)", "mm", "5060 x 1980 x 1790"],
        ["Dimensions", "Wheelbase", "mm", "3130"],
        ["Engine", "Motor Type", "", "Electric"],
        ["Engine", "Maximum Power", "kW", "160"],
        ["Engine", "Maximum Torque", "Nm", "350"],
        ["Steering", "Steering Type", "", "MDPS"],
        ["Steering", "Adjustment", "", "Tilt & Telescopic"],
        ["Chassis", "Suspension Front", "", "Multi-link"],
        ["Chassis", "Suspension Rear", "", "Multi-link"],
        ["Chassis", "Brakes Front", "", "Disc"],
        ["Chassis", "Brakes Rear", "", "Disc"],
    ]
    pdf = tmp_path / "ioniq9_structured_fixture.pdf"
    doc = SimpleDocTemplate(str(pdf), pagesize=landscape(A4))
    table = Table(data, colWidths=[130, 210, 110, 280], repeatRows=1)
    table.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.5, colors.black),
        ("BACKGROUND", (0, 0), (-1, 0), colors.lightblue),
    ]))
    doc.build([table])
    parsed, diagnostics, _ = mod.parse_pdfplumber_tables(pdf, "IONIQ9")
    assert diagnostics
    mod.validate_variant("IONIQ9", variant, parsed[variant])
    assert next(r["value"] for r in parsed[variant] if r["specification"] == "Maximum Power") == "160"
