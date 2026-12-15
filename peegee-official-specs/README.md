# PeeGee — Automatic Hyundai Motor Philippines Specifications Import

PeeGee retrieves technical specifications from Hyundai Motor Philippines' live Philippines JSON endpoints. It no longer uses the PDF-conversion path for the active STARGAZER pilot.

## Verified HMP data flow

The HMP STARGAZER Specification page initializes its trim selector with:

```text
GET https://www.hyundai.com/wsvc/template_en/pip/common/powertraintrim/list.html
    ?codeType=new-stargazer&loc=PH&lan=en
```

The `loc=PH&lan=en` parameters are required in the tested request. Omitting them returned HTTP 404. The endpoint returned these trims during the verified diagnostic:

| HMP trim label | HMP sequence |
|---|---:|
| 1.5 GL Plus IVT | 11792 |
| 1.5 GLS IVT | 11793 |
| X 1.5 GLS Plus IVT | 11794 |
| X 1.5 Premium IVT | 11795 |

The selected trim's technical data is retrieved from:

```text
GET https://www.hyundai.com/wsvc/template_en/pip/specification/accordian/view.html
    ?seq={trim sequence}&loc=PH&lan=en
```

The importer dynamically finds the exact source trim label in the trim-list response and uses its returned sequence. It does not hardcode the sequence.

## Pilot dataset

- Model: `STARGAZER`
- Dataset model year: `2027 MY`
- PeeGee target variant: `1.5 GL Plus`
- Exact HMP live trim label: `1.5 GL Plus IVT`

The HMP live specification API returns the source trim label `1.5 GL Plus IVT`. The user approved storing it under PeeGee's target variant label `1.5 GL Plus` and assigning it to the `2027 MY` dataset. The live specification endpoint does not itself return a model-year field. This assignment is recorded in the Mapping Note and must not be represented as model-year metadata published by HMP.

The prior PDF attempt used the older source label `1.5 GL IVT`; that mapping was incorrect for this new pilot. The live API source supersedes that attempt. The importer marks its previous importer-created records for this exact model/year/target variant as `Superseded` before activating the current API rows.

## Install and run

1. Copy the latest `Code.gs.txt` from the HCR `main` branch into the Main TEAM RER Apps Script project's `Code.gs`.
2. Save and refresh the Apps Script editor.
3. Select and run `runHyundaiOfficialSpecsImport`.
4. Approve the Apps Script external-request permissions when prompted.
5. Inspect the returned execution log and the `Hyundai Official Specs` sheet.

**Google Drive API is not required for the live API importer.** The old PDF conversion helpers remain in the code for diagnostics/legacy support but are not called by `runHyundaiOfficialSpecsImport`.

## Import behavior

1. Fetches the official HMP STARGAZER specification page to establish the page session.
2. Captures the page cookie when supplied and builds browser-like same-origin AJAX headers.
3. Requests the HMP Philippines trim list with `loc=PH&lan=en`.
4. Selects only the exact trim label `1.5 GL Plus IVT`.
5. Reads the HMP sequence from the live response.
6. Requests the selected trim's specification JSON using that sequence.
7. Recursively extracts each specification name, value, category, subcategory, and unit.
8. Requires core fields (Engine Type, Displacement, Max Power, Max Torque, Transmission Type) before any worksheet writes.
9. Upserts rows in `Hyundai Official Specs`, retaining official HMP request URL, source trim label, verification timestamp, importer version, and mapping note.

The importer does not request or copy the GLS, GLS Plus X, or Premium X specification responses. A missing field in the GL Plus API response remains missing; it is not filled from another trim or brochure.

## Worksheet columns

| Column | Purpose |
|---|---|
| Model | PeeGee model key |
| Model Year | User-approved dataset model-year assignment |
| Variant | Target variant used by PeeGee |
| Category | HMP top-level and subcategory |
| Specification | HMP specification name |
| Value | HMP specification value |
| Unit | Unit parsed from HMP's specification label, when supplied |
| Source URL | Exact official HMP specification API request |
| Source Title | HMP page / live trim source label |
| Verified At | Manila timestamp of the successful import |
| Status | `Active` or `Superseded` |
| Source Variant | Exact trim label returned by HMP |
| Import Method | Importer version / provenance |
| Mapping Note | Explicit source-to-target name and model-year assignment |

## Weekly refresh

After one successful manual import, run:

```javascript
installHyundaiOfficialSpecsWeeklyImport
```

This installs one time-driven trigger for every Monday around 12:00, Asia/Manila. It runs the same live API importer. Running the installer again does not create duplicate triggers.

## Source URLs

- HMP vehicle page: https://www.hyundai.com/ph/en/find-a-car/new-stargazer/specification
- HMP trim-list API: https://www.hyundai.com/wsvc/template_en/pip/common/powertraintrim/list.html?codeType=new-stargazer&loc=PH&lan=en
- HMP specification API pattern: https://www.hyundai.com/wsvc/template_en/pip/specification/accordian/view.html?seq=11792&loc=PH&lan=en
- HMP current price list: https://www.hyundai.com/ph/en/build-a-car/price-list

The HMP price list separately displays `1.5 GL Plus`. Pricing and promotional offers are not imported into the technical-specification worksheet.

## Scope and safety

- This first importer is scoped to the approved STARGAZER GL Plus pilot.
- It imports from official HMP Philippines JSON endpoints only.
- It does not import SRP, cash discounts, bank promotions, or inventory.
- It does not copy data from other trims.
- The HMP source trim label and user-approved target/model-year mapping remain visible for audit and later revision.
