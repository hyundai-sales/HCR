# PeeGee feedback export

PeeGee's existing thumbs-down action is already persisted in the **PeeGee Knowledge Gaps** sheet by the Apps Script backend. The daily exporter added to `Code.gs.txt` publishes that day's records to:

`peegee-feedback/daily/YYYY-MM-DD.md`

## One-time setup

1. Open the Apps Script project connected to TEAM RER.
2. Open **Project Settings → Script Properties** and add:
   - `PEEGEE_GITHUB_TOKEN`: a fine-grained GitHub personal access token for `hyundai-sales/HCR`, with **Contents: Read and write**.
   - `PEEGEE_GITHUB_REPO`: `hyundai-sales/HCR`
   - `PEEGEE_GITHUB_BRANCH`: `main`
3. Set the Apps Script project timezone to `Asia/Manila`.
4. Copy the updated `Code.gs.txt` contents into the deployed Apps Script project and save.
5. Run `setupPeeGeeFeedbackDailyExport()` once from the Apps Script editor and approve the requested permissions.

The setup function validates that the repository is accessible, replaces any duplicate exporter trigger, and installs a daily trigger for approximately 11:30 PM in the Apps Script project timezone.

## Test

Run `exportPeeGeeNegativeFeedbackDaily_` manually from the Apps Script editor. It creates or updates today's Markdown report. Check the execution result for the GitHub URL and commit SHA.

## Report contents and privacy

Reports include the feedback ID, timestamp, original question, PeeGee answer, reason, occurrence count, and status. User names and email addresses are not exported. Common email addresses, Philippine mobile numbers, and long numeric identifiers appearing in question/answer text are redacted. Review reports before sharing them outside the repository because automated pattern redaction cannot guarantee detection of every personal detail.

The exporter reads the existing **PeeGee Knowledge Gaps** sheet; it does not change the feedback UI, answer flow, deduplication rules, or production PeeGee behavior. Existing records are exported on their original creation date. Each daily report is regenerated on each run for that date, so same-day status/occurrence updates are reflected.

## Operational notes

- Keep the token only in Apps Script Script Properties. Never commit it to this repository or place it in frontend JavaScript.
- If the token expires or repository permissions change, the trigger will fail and the Apps Script execution log will contain the error.
- The trigger runs in the Apps Script project's timezone. Confirm it is set to `Asia/Manila`.
