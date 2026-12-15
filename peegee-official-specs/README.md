# PeeGee — Hyundai Motor Philippines official specifications

PeeGee now has a separate, variant-controlled lookup path for official Hyundai Motor Philippines (HMP) technical specifications. It reads approved records from the Google Sheet tab **Hyundai Official Specs** and answers in conversational language.

## 1. Initialize the sheet

After copying the updated `Code.gs.txt` into the Main TEAM RER Apps Script project, save the project and run:

```javascript
setupHyundaiOfficialSpecs_()
```

Authorize the script when Google prompts. This creates the `Hyundai Official Specs` tab and its header row. It does not overwrite existing specification data.

## 2. Required columns

| Column | Required content |
|---|---|
| Model | Exact HMP model name |
| Model Year | Exact model year / MY label stated by HMP |
| Variant | Exact HMP trim name; do not combine trims |
| Category | Engine, Transmission, Dimensions, Seating, Fuel, Safety, Features, Chassis, Warranty, or another clear grouping |
| Specification | One named technical attribute per row |
| Value | Exact value published by HMP |
| Unit | Unit where applicable (PS, Nm, mm, L, rpm, etc.) |
| Source URL | Direct HMP page or HMP-hosted brochure URL |
| Source Title | Page or brochure title |
| Verified At | Date the source was checked |
| Status | Set to `Active` only after verification; `Published` and `Approved` are also searchable |

Use one row per specification. If one value is explicitly shared across trims, use `All variants` in the Variant column. Do not infer that a feature or value is common merely because a brochure table leaves a cell blank.

## 3. Source requirements

Accepted records must use an official URL under one of these HMP paths:

- `https://www.hyundai.com/ph/en/...`
- `https://www.hyundai.com/content/dam/hyundai/ph/en/...`

Start with the official [HMP vehicle lineup](https://www.hyundai.com/ph/en/find-a-car/select-a-vehicle), the individual model's Specification page / e-Brochure, and the [HMP Price List](https://www.hyundai.com/ph/en/build-a-car/price-list) only as a variant-name cross-check.

**Important:** the current HMP Price List and older brochures may use different trim names. For example, the HMP Price List currently lists Stargazer trims such as `1.5 GL Plus`, `1.5 GLS IVT`, `1.5 GLS Plus X IVT`, and `1.5 Premium X IVT`, while an indexed Stargazer brochure lists a different set of trims. Do not transfer specifications across those names. Load only facts whose exact model year and variant are supported by the cited source.

## 4. PeeGee behavior

- Uses only active / approved records with HMP-hosted source URLs.
- Resolves model, model year, and exact variant before returning variant-dependent information.
- Asks a natural clarification when the model, variant, or model year is ambiguous.
- Returns only the specification categories relevant to the question; broad requests receive a compact overview.
- Retains conversational context for follow-up questions such as “How about its torque?”
- Includes the official source URL in its answer.
- Says when a specification is not indexed instead of inventing a value.
- Logs missing official specification coverage to the existing PeeGee Knowledge Gaps workflow.

No change was made to the PeeGee chat interface, promotions retrieval, inventory retrieval, SRP logic, or role checks. The existing Super Admin-only PeeGee authorization remains in place.

## 5. Current rollout boundary

This commit adds the database contract, initialization function, retrieval, variant disambiguation, and source validation. It does **not** automatically extract PDF tables or publish new HMP facts. Each record must first be transcribed / imported and checked against the correct official page or brochure. Weekly source monitoring is tracked separately; a detected website change must be reviewed before it changes live answers.
