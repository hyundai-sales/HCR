# TEAM RER — Local Hyundai brochure importer (no paid API)

This utility downloads the six pending e-Brochures directly from **hyundai.com** and extracts them on the Windows computer using open-source Python libraries. It does not call a hosted AI service, OCR API, Document AI, or any paid search service.

## 1. Install once (Windows)

Install Python 3.11 or later. Open Command Prompt in this folder and run:

\`\`\`bat
py -m venv .venv
.venv\\Scripts\\activate
py -m pip install --upgrade pip
py -m pip install -r requirements-hmp-import.txt
\`\`\`

## 2. Run the six pending models

\`\`\`bat
.venv\\Scripts\\python tools\\hmp_pdf_import.py
\`\`\`

The script discovers official HMP PDF URLs from each HMP model page, downloads the PDFs into \`hmp_local_output\`, reconstructs merged table cells using PDF coordinates, and uses Camelot as a secondary parser. It writes a timestamped \`hmp_specs_import_*.json\` file.

A model is exported only when every configured variant has at least 10 non-empty specification rows and all four categories used by the current TEAM RER validation (\`Dimensions\`, \`Engine\`, \`Steering\`, \`Chassis\`). Ambiguous brochure URLs, missing variants, duplicate labels, conflicting values, or incomplete tables are rejected. There is no guessed-trim fallback and no partial export for a rejected model.

Optional single-model run:

\`\`\`bat
.venv\\Scripts\\python tools\\hmp_pdf_import.py --models VENUE
\`\`\`

## 3. Import the validated JSON into Google Sheets

1. In the TEAM RER Apps Script project, run \`runHyundaiOfficialSpecsLocalJsonImport\` once. It creates the \`TEAM_RER_HMP_LOCAL_IMPORTS\` Drive folder and logs its link; no sheet rows are changed on this first run.
2. Upload the generated \`hmp_specs_import_*.json\` file into that Drive folder.
3. Run \`runHyundaiOfficialSpecsLocalJsonImport\` again.
4. Check the execution log for models, trims, and row counts written to \`Hyundai Official Specs\`.

The Apps Script importer validates the entire JSON before writing. It preserves any existing approved variant/model-year mapping, otherwise stores \`Not stated by HMP\`; it never infers a model year. Successful file IDs are recorded so the same file cannot accidentally be imported twice.

## Notes

- The 10 already-successful API imports are not downloaded or reprocessed by this script.
- This is a local extraction step. The Google Sheets write still uses the existing TEAM RER Apps Script project and its configured spreadsheet.
- Scanned/image-only PDFs are rejected rather than silently imported with guessed OCR. The current HMP brochures should expose a text layer; if a future brochure becomes scan-only, add a local OCR dependency deliberately and validate it separately.
