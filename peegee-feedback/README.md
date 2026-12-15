# PeeGee negative-feedback pipeline

## Data flow

1. PeeGee's thumbs-down action calls the existing `peeGeeAnswerFeedback` Apps Script action.
2. The Apps Script backend records the question and PeeGee answer in the `PeeGee Knowledge Gaps` sheet.
3. A daily Apps Script trigger exports a sanitized Markdown report to `peegee-feedback/daily/YYYY-MM-DD.md` on `main`.
4. The daily ChatGPT review checks the report, compares recurring themes, and returns prioritized engineering findings. It does not deploy code automatically.

## One-time Apps Script setup

The exporter is included in `Code.gs.txt`. It must also be present in the **deployed Apps Script project**; committing this text snapshot to GitHub does not deploy it.

In Apps Script > Project Settings > Script Properties, add:

| Property | Value |
|---|---|
| `PEEGEE_GITHUB_TOKEN` | Fine-grained GitHub token with **Contents: Read and write** access to `hyundai-sales/HCR` |
| `PEEGEE_GITHUB_REPO` | `hyundai-sales/HCR` |
| `PEEGEE_GITHUB_BRANCH` | `main` |

Keep the token private. Never place it in `index.html`, `Code.gs.txt`, a sheet, or a committed file.

Then select and run `setupPeeGeeFeedbackDailyExport` once in Apps Script and authorize the requested permissions. It validates GitHub access and installs a daily trigger for approximately 11:30 PM in the Apps Script project's timezone. Confirm that timezone is `Asia/Manila`.

To test immediately, run `exportPeeGeeNegativeFeedbackDaily_` manually. Confirm that a dated report appears under `peegee-feedback/daily/`.

## Report behavior and privacy

- Reports contain the original question, PeeGee answer, reason, occurrence count, status, first-reported time, and latest-reported time.
- Repeated negative feedback increments the occurrence count and updates the latest-reported timestamp, so repeats on later days appear in that day's report too.
- Names and email addresses are excluded. Common email addresses, Philippine mobile numbers, and long numeric identifiers are redacted.
- Review report contents before sharing them outside the project. Do not include customer or credit-application data.
- Daily export is a reporting mechanism, not permission to auto-change production code. Fixes should be reviewed and committed separately.

## Daily review

Review the newest dated report and recent prior reports. Group repeated symptoms, distinguish knowledge gaps from code defects, identify the likely source area, and propose a minimal, testable fix. If a repository edit is appropriate, inspect current `main`, preserve unrelated working behavior, and use a branch/PR or an explicitly requested commit. Report missing reports or inaccessible repository data as blockers; never infer that no feedback occurred.
