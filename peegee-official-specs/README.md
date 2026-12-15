# PeeGee — Hyundai Motor Philippines Live Specifications

PeeGee reads approved technical-specification records from the **Hyundai Official Specs** worksheet. The primary importer uses HMP's live Philippines JSON endpoints; a strict official e-Brochure PDF fallback covers models whose current pages no longer expose the legacy specification API selector.

## Verified HMP data flow

HMP's model Specification pages initialize trim selectors using:

```text
GET https://www.hyundai.com/wsvc/template_en/pip/common/powertraintrim/list.html
    ?codeType={model codeType}&loc=PH&lan=en
```

The selected trim's technical data is retrieved from:

```text
GET https://www.hyundai.com/wsvc/template_en/pip/specification/accordian/view.html
    ?seq={trim sequence}&loc=PH&lan=en
```

The `loc=PH&lan=en` parameters are required in the tested Stargazer request. Omitting them returned HTTP 404. HMP returns trim names and sequence values dynamically; the importer does not hardcode trim sequence IDs.

## Current STARGAZER mapping

- Model: `STARGAZER`
- Dataset model year: `2027 MY`
- PeeGee target variant: `1.5 GL Plus`
- Exact HMP live trim label: `1.5 GL Plus IVT`
- HMP sequence observed during diagnostic: `11792`

The HMP live specification API does not return a model-year field. The `2027 MY` assignment for this Stargazer trim is the user-approved dataset mapping. That distinction is retained in the Mapping Note; it is not represented as model-year metadata published by HMP.

## Generalized lineup importer

The public Apps Script Run-menu function is:

```javascript
runHyundaiOfficialSpecsFullImport
```

It performs the following:

1. Fetches HMP's official [All Vehicles page](https://www.hyundai.com/ph/en/find-a-car/select-a-vehicle).
2. Discovers unique model page links from that page.
3. Tries each model's `/specification`, `/highlights`, then base detail page until it finds a successful HMP page containing that model's `codeType`.
4. If the model page has no legacy `codeType`, the importer uses a strict, model-specific official HMP e-Brochure PDF fallback for TUCSON, CRETA, KONA Hybrid, VENUE, IONIQ 9, and IONIQ 5 N. It locates the linked PDF on the official HMP page, converts it temporarily through Google Drive without OCR (the brochures contain selectable text), extracts each exact brochure variant, and deletes the temporary converted document. Variant discovery first checks converted table cells, then falls back to exact trim names published in the matching HMP brochure when Drive exposes the PDF as plain text. The Drive conversion may flatten specification tables into an unstructured text stream rather than DocumentApp table cells; in that case the importer logs a focused table-text diagnostic and does not write partial rows until that layout is parsed safely. Only complete tables with Dimensions, Engine/Motor, Steering, and Chassis data are written. The text fallback preserves blank tab/pipe-delimited cells, supports the IONIQ 9 `Category | Specification | Unit / Subcategory | Variant` layout, and keeps unit-column offsets aligned with the selected trim.
5. For models with a live `codeType`, requests the HMP Philippines trim list with `loc=PH&lan=en`.
6. For each live-API trim, takes the sequence ID returned by HMP and requests that trim's specification JSON.
7. Recursively extracts specification name, value, category, subcategory, and unit.
8. Writes each validated trim's rows to `Hyundai Official Specs`, retaining the source URL, exact HMP trim label, verification timestamp, import method, and mapping note.
9. Reports unavailable pages, unsupported models, API errors, and incomplete brochure tables in the execution log instead of guessing missing values.

A trim/model that already has an active approved source-variant mapping keeps its existing target variant and model-year assignment. This preserves the user-approved STARGAZER `1.5 GL Plus IVT` → `1.5 GL Plus` / `2027 MY` mapping. Other newly discovered trims are stored under the exact HMP trim label.

### Model-year handling

HMP's live specification JSON response does not provide model-year metadata. The importer therefore uses the existing approved model-year mapping where one exists. For other newly imported model/trim combinations, it stores `HMP current` and explicitly documents that no model year was supplied by HMP. PeeGee does not display `HMP current` as if it were a model year, and an explicit question such as “2027 MY” will not match those rows.

### Safety behavior

- Only model pages and API endpoints on the official Hyundai Motor Philippines domain are accepted.
- The importer reads only the trim sequence returned for each trim by HMP.
- It does not borrow values from another trim.
- It does not import SRP, cash discounts, bank promotions, or inventory.
- Live-API rows are written only after a valid JSON response yields specification records. Brochure rows are written only after the exact variant table is extracted with Dimensions, Engine/Motor, Steering, and Chassis categories.
- Existing imported rows for the same model/year/target trim are superseded and refreshed; unrelated manual rows are retained.
- A per-run limit of 100 trims prevents an unexpectedly large HMP lineup response from exceeding the importer safety boundary. Any trims beyond the limit are reported.

## Install and run

1. Open the latest [Code.gs.txt](https://github.com/hyundai-sales/HCR/blob/main/Code.gs.txt) from HCR `main`.
2. Replace the contents of the Main TEAM RER Apps Script `Code.gs`, then Save.
3. Refresh the Apps Script editor.
4. Select `runHyundaiOfficialSpecsFullImport` from the function dropdown and click Run.
5. Approve Apps Script external-request permissions if prompted.
6. Review the execution log summary and the `Hyundai Official Specs` worksheet.

When only the six brochure-based models need another attempt, select `runHyundaiOfficialSpecsBrochureRetry` instead of the full importer. It avoids re-importing the 10 models already served by the live JSON endpoint.

**Google Drive API Advanced Service is required for the brochure fallback only.** Enable it under Apps Script Services (+) before importing the six newer page-layout models. For Drive API v2, the PDF blob remains an `application/pdf` upload and the request uses `convert=true` without OCR. The HMP brochure PDFs contain selectable text, so OCR is unnecessary and can consume the user's Drive OCR quota. Drive creates the converted Google Docs file as the result. The original live JSON importer for models with a valid `codeType` still does not require Drive API. The KONA Hybrid brochure is linked from the official page as `/product/kona/ALL-NEW-KONA-FLYER.pdf`. If an official linked brochure cannot be fetched or its exact trim table cannot be extracted completely, that model/trim is reported as skipped rather than populated from another variant.

## Weekly refresh

After the first successful full-lineup import, run:

```javascript
installHyundaiOfficialSpecsWeeklyImport
```

This installs one Monday refresh around 12:00 noon, Asia/Manila, and replaces legacy single-model importer triggers so the generalized full-lineup importer is the scheduled handler. Re-running the installer replaces its own trigger rather than creating duplicates.

## PeeGee answer sources

PeeGee's backend returns an official source as a compact Markdown link, for example:

```text
[View official HMP specifications](https://www.hyundai.com/wsvc/template_en/pip/specification/accordian/view.html?seq=11792&loc=PH&lan=en)
```

The TEAM RER chat renderer turns this into a clickable **View official HMP specifications** link on its own line below the answer. It never displays the full API URL to the consultant.

## Workbook columns

| Column | Purpose |
|---|---|
| Model | HMP model name used by PeeGee |
| Model Year | Existing approved mapping or `HMP current` when HMP provides no year |
| Variant | PeeGee target variant; exact HMP label for new mappings |
| Category | HMP type and subcategory |
| Specification | HMP specification name |
| Value | HMP specification value |
| Unit | Unit parsed from the HMP specification label, when supplied |
| Source URL | Exact official HMP live specification request or official e-Brochure PDF |
| Source Title | HMP model, trim, and API sequence or brochure provenance |
| Verified At | Successful-import timestamp in Asia/Manila |
| Status | `Active` or `Superseded` |
| Source Variant | Exact trim label returned by HMP |
| Import Method | Importer version / provenance |
| Mapping Note | Explicit source-to-target or model-year mapping explanation |

## Official HMP sources

- [All Vehicles](https://www.hyundai.com/ph/en/find-a-car/select-a-vehicle)
- [STARGAZER Specification](https://www.hyundai.com/ph/en/find-a-car/new-stargazer/specification)
- [HMP Price List](https://www.hyundai.com/ph/en/build-a-car/price-list)

The Price List may be used to cross-check current retail variant naming. It is not the source for technical specifications and its SRP values are not imported into this worksheet.
