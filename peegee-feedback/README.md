# PeeGee negative-feedback export

This exporter preserves each thumbs-down event separately from the existing aggregated **PeeGee Knowledge Gaps** workflow.

## What it records

- Original question and PeeGee answer
- Submission timestamp and generated feedback ID

It deliberately excludes the submitter's name and email. Basic email, Philippine mobile-number, and credential-pattern redaction runs before the event is stored and exported. Do not send customer records, credit-application data, or other sensitive personal information to PeeGee.

## One-time deployment

1. Copy the updated `Code.gs.txt` from this branch into the bound TEAM RER Apps Script project, preserving the project's existing files and functions.
2. In **Apps Script → Project Settings → Script Properties**, add:
   - `PEEGEE_GITHUB_TOKEN`: a fine-grained GitHub personal access token restricted to `hyundai-sales/HCR`, with **Contents: Read and write**.
   - `PEEGEE_GITHUB_REPO`: `hyundai-sales/HCR`.
   - `PEEGEE_GITHUB_BRANCH`: `main`.
3. Set the Apps Script project timezone to `Asia/Manila`.
4. Run `installPeeGeeNegativeFeedbackDailyExport` once and authorize the requested permissions.
5. Run `exportPeeGeeNegativeFeedbackToGitHubDaily` once manually to verify the GitHub connection and permissions.

The trigger runs daily around 1:00 AM project time and exports the previous Manila-local calendar day. Each report is written to `peegee-feedback/daily/YYYY-MM-DD.md` on `main`. Re-running a date updates the same report rather than creating duplicate files.

## Data flow

`PeeGee thumbs-down → PeeGee Negative Feedback Events sheet → daily Apps Script trigger → HCR/peegee-feedback/daily/`

The existing Knowledge Management sheet and its duplicate-question aggregation remain unchanged. This exporter does not modify application source files or automatically deploy fixes.
