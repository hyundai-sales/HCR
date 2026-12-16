# TEAM RER — Browser-only HMP brochure importer

This importer replaces the local Python/Camelot workflow with Mozilla PDF.js 6.5.438 running in the TEAM RER browser session.

## What it does

- Appears inside PeeGee Knowledge Management (Super Admin only).
- Retrieves current official brochure URLs from HMP model pages through the authenticated Apps Script backend.
- Uses the browser's PDF file picker; no Python, Java, Node.js, extension, or desktop application is required. Accepts PDF files from 1 KB through 200 MiB.
- Loads the pinned PDF.js ESM build from jsDelivr only when the importer is opened and analysis starts.
- Extracts selectable PDF text and positional coordinates locally in the browser through a file-backed PDF.js range transport. It reads requested slices from the selected File/Blob instead of allocating one full-file ArrayBuffer.
- Reconstructs row and trim-column assignments. Uncertain merged-cell alignments fail closed.
- Validates all six pending models, expected trim labels (where specified), minimum rows, duplicate specifications, and the four required categories.
- Computes each selected PDF's SHA-256 in the browser. Before any spreadsheet write, Apps Script independently downloads the current PDF linked from HMP, verifies the official URL, file size, and SHA-256, then stages the complete six-model batch.
- Writes the validated rows to the existing Hyundai Official Specs sheet in one setValues range operation.
- Preserves any existing approved Model Year / Variant mapping; otherwise stores Not stated by HMP rather than guessing a model year.

## Use

1. Update Code.gs.txt and index.html in the TEAM RER Apps Script deployment from this branch.
2. Keep hmp-pdfjs-import.js in the HCR repository. The updated Index.html loads that exact file from a commit-pinned jsDelivr URL, so no separate hosting or Apps Script HTML file is required.
3. Sign in as a TEAM RER SUPER ADMIN.
4. Open PeeGee Knowledge Management, then HMP Brochure Import.
5. Open each official HMP brochure link, save the PDF, and select all six PDFs together.
6. Confirm the model assignment for each file, then choose Analyze six brochures.
7. Review the detected trims and row counts. The import button is enabled only when all six pass browser checks.
8. Choose Import validated specifications. The server verifies the six file fingerprints against HMP before writing.

## No billing / no installation

- No paid AI, hosted OCR, Document AI, search API, or per-page extraction service.
- No Python, Java, or Node.js installation for the actual app workflow.
- The parser module is loaded on demand from a commit-pinned jsDelivr URL, and PDF.js is loaded from its pinned 6.5.438 jsDelivr package. Internet access is required for those downloads.
- PDF files are not sent to a third-party processing API. The browser sends only normalized rows, file metadata, and SHA-256 fingerprints to TEAM RER.
- Apps Script's existing Google Sheets / Drive permissions are used; this change does not introduce a paid Google Cloud API.

## Safety limits

- Exactly six model PDFs per import.
- Each PDF: 1 KB–200 MiB, maximum 40 pages. Browser extraction uses 2 MiB PDF.js range reads and 20 MiB fingerprint blocks.
- Only the six pending model families are accepted.
- 10–250 rows per trim, required Dimensions / Engine / Steering / Chassis categories.
- Server verifies official HMP PDF URL and SHA-256 for each selected file before writing.
- A single ambiguous PDF, missing trim, conflicting value, unsupported HTTP Range response, byte-range fingerprint mismatch, or source mismatch aborts the full batch. No partial write is permitted.
- Existing ten live-API imports are not reprocessed by this tool.

## Validation

The tests in tests/hmp-pdfjs-import.test.mjs cover three-trim VENUE-style tables, preserved Seats / Material / Driver / Passenger / Rear subcategory rows, single-trim IONIQ 9 tables and its MOTOR & TRANSMISSION section, dynamic KONA variant detection, image-only / incomplete PDF rejection, and fail-closed handling when a short central value could belong to either one trim or a merged cell. A GitHub Actions workflow runs these tests on branch pushes and PR changes.

Synthetic tests are not a substitute for a live check against the six real HMP PDFs. Keep the PR in draft until those actual brochures have all passed.

## Large brochure handling

- Files are processed sequentially, one model at a time. Each PDF.js loading task is destroyed before the next brochure begins, and the frontend drops the processed File reference.
- PDF.js uses a local Blob-backed `PDFDataRangeTransport`; extraction requests byte slices instead of creating a full 180+ MiB ArrayBuffer on the phone.
- The browser computes a SHA-256 digest for each 20 MiB file segment. Apps Script re-fetches the currently linked official HMP PDF with matching HTTP `Range` requests and verifies every segment independently.
- Apps Script documents a 50 MB URL Fetch response limit. The importer therefore uses 20 MiB verification ranges. If HMP's CDN does not honor HTTP byte-range requests, import fails closed and no spreadsheet rows are written.
- The 200 MiB file ceiling is a guardrail, not a claim that every mobile device can parse every brochure. Actual KONA extraction must be tested on the target phone before spreadsheet import.
