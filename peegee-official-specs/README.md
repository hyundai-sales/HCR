# PeeGee — Automatic Hyundai Motor Philippines Specifications Import

PeeGee's HMP specification importer fetches the official Hyundai Motor Philippines STARGAZER page and its linked / known HMP-hosted e-Brochure, extracts the selected trim's specification-table values, and upserts them into the **Hyundai Official Specs** worksheet.

## Pilot target

- Target model: `STARGAZER`
- Target model year: `2027 MY`
- Target variant in PeeGee: `1.5 GL Plus`
- Source column in the HMP e-Brochure: `1.5 GL IVT`

The source brochure currently labels the relevant column `1.5 GL IVT`. The current HMP price list separately lists `1.5 GL Plus`. The importer maps the brochure column to the target name only because this equivalence was explicitly approved by the user. It preserves the source variant and the mapping explanation in separate columns. The brochure itself does not declare that its table is specifically for 2027 MY; the 2027 MY assignment is the user's approved data-mapping decision, not a claim printed in the PDF.

## One-time Apps Script setup

1. Copy the latest `Code.gs.txt` from the HCR `main` branch into the Main TEAM RER Apps Script project's `Code.gs`, then Save.
2. In Apps Script, open **Services** in the left sidebar and click **+**.
3. Add **Google Drive API**. The importer supports the current Drive API v3 Advanced Service and the older v2 method.
4. The first run requests permissions to fetch the HMP website and convert a PDF in Google Drive. Approve those permissions.

Google documents how to enable Advanced Google Services here: https://developers.google.com/apps-script/guides/services/advanced

## Run the first import

In the Apps Script function dropdown, select and run:

```javascript
runHyundaiOfficialSpecsImport
```

This is the public Run-menu function. It performs these operations:

1. Fetches the official HMP STARGAZER specification page.
2. Searches the page HTML for an HMP-hosted STARGAZER PDF brochure, using the current official brochure URL as a fallback.
3. Downloads the PDF from `www.hyundai.com/content/dam/hyundai/ph/en/`.
4. Converts the PDF to a temporary Google Doc through the enabled Drive Advanced Service.
5. Reads every detected specification table and extracts only the `1.5 GL IVT` column, including values shared by all variants.
6. Maps those rows to `STARGAZER / 2027 MY / 1.5 GL Plus`, retaining the source variant, PDF URL, source title, verification timestamp, import method, and mapping note.
7. Upserts the rows in `Hyundai Official Specs`. Existing importer-created values not present in the latest source are marked `Superseded`; unrelated models and manual rows are not changed.
8. Deletes the temporary converted Google Doc.

The importer only writes records after the brochure download, conversion, selected-column extraction, and completeness checks have succeeded. It requires Dimensions, Engine, Steering, Chassis, Exterior, Interior, Convenience, Safety & Security, and Hyundai SmartSense coverage. If it cannot identify the exact source-variant column or parse all of those categories, it stops without inserting the new batch.

## Worksheet columns

| Column | Purpose |
|---|---|
| Model | PeeGee model key |
| Model Year | Model year assigned to this dataset |
| Variant | Target variant used by PeeGee |
| Category | Engine, Dimensions, Safety, Interior, etc. |
| Specification | One named specification per row |
| Value | Extracted HMP value |
| Unit | Unit shown in the HMP table or derived from its label |
| Source URL | Official HMP PDF URL |
| Source Title | Official brochure title and source-column label |
| Verified At | Timestamp of the last successful import |
| Status | `Active` or `Superseded` |
| Source Variant | Exact trim label in the source brochure |
| Import Method | Importer version / provenance |
| Mapping Note | Explicit explanation of the source-to-target trim mapping |

A source-table dash (`-`) is stored as `Not equipped`. The importer does not copy values from the GLS or Premium columns.

## Weekly refresh (optional, after the first successful import)

After the manual import succeeds, run:

```javascript
installHyundaiOfficialSpecsWeeklyImport
```

This installs one time-driven trigger for every Monday around 12:00, Asia/Manila. It runs the same importer to refresh the STARGAZER GL Plus dataset. Running the installer again does not create duplicate triggers.

The separate weekly source-monitoring report does not write to the live sheet. This Apps Script trigger is the component that refreshes the worksheet automatically.

## Scope and safety

- This first importer is deliberately scoped to the approved STARGAZER GL Plus pilot.
- It imports from the official HMP page and HMP-hosted brochure only.
- It does not import SRP, cash discounts, bank promotions, or inventory.
- It does not scrape dealer websites or transfer other variant columns.
- The source variant and model-year mapping are explicit and visible so the record can be revised if HMP publishes a GL Plus / 2027 MY technical table.
- The temporary converted Google Doc is removed after processing.
