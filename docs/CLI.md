# Command reference for maintainers

## Try it in two minutes

Use Node.js 24 or later. These examples use the built-in Node test runner.
You can try them immediately after cloning.

```sh
git clone https://github.com/knguyenTRNP/qa-agent.git
cd qa-agent
node scripts/qa.mjs plan --project examples/refunds
node scripts/qa.mjs run --project examples/refunds --policy examples/refunds.policy.json
```

The sample checks a full refund, a second refund that exceeds the remaining balance,
and invalid amounts. Expect **3 observed tests** and exit code **0**. Open the printed
`report.html` path. Its directory also contains the test logs, JSON, JUnit XML and a
SHA-256 manifest. Run `node scripts/qa.mjs verify --run-dir "<report directory>"`
to compare the files to that manifest.

## Use it with your preferred model

```sh
node scripts/qa.mjs list
node scripts/qa.mjs prompt --skill test-case-management --goal "Design manual cases for partial refunds and duplicate submissions"
```

Paste the output into any text model with enough context. Add `--max-chars 6000`
for smaller contexts. Use `--json` for a system and user message pair. You can
also open a [skill](CATALOG.md) directly in a chat without installing Node.

For automated analysis, configure [a model endpoint or a command adapter](MODELS.md)
and replace `prompt` with `ask`. A proposal has no authority to run tools, change
files, pass tests or approve a release. Only `ask` calls a model in the QA CLI.

## Check your own project

Start with a project you trust. Read the proposed commands, including package lifecycle
scripts, before running them. Use an isolated worker for pull requests.

```sh
node scripts/qa.mjs plan --project ../my-app --goal "Check account recovery and email delivery"
node scripts/qa.mjs run --project ../my-app --goal "Check account recovery and email delivery"
```

The runner discovers a package test script or a configured pytest project. An explicit
`qa.config.json` takes priority. Other stacks can provide Node TAP, Playwright JSON,
JUnit XML or CTRF JSON. See [stack examples](ENTERPRISE.md#bring-your-test-framework).
For a native browser check, first run `npm ci --ignore-scripts` and
`npx --no-install playwright install chromium` in this checkout.

| Exit | What the evidence supports |
|---|---|
| 0 | Every configured check passed and any configured minimum was met. |
| 1 | A test or command failed. Inspect the evidence for the cause. |
| 2 | Execution was blocked or incomplete. Missing observations, skips, retries and unreadable output cannot pass. |

Use `init --project ../my-app` to save discovered checks. Add `--wire-agent` only
when you want to update the application's `AGENTS.md`. A host must read that file
for this integration to work.
