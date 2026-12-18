# QA Agent

[![Quality checks](https://github.com/knguyenTRNP/qa-agent/actions/workflows/quality.yml/badge.svg)](https://github.com/knguyenTRNP/qa-agent/actions/workflows/quality.yml)
[![Skills](https://img.shields.io/badge/Skills-50-176943)](docs/CATALOG.md)
[![License](https://img.shields.io/badge/License-MIT-blue)](LICENSE)

Start with a sentence like **“Test checkout when a discount code has expired.”**
QA Agent helps you plan tests, run your project’s checks and inspect the evidence.
It includes [50 QA skills](docs/CATALOG.md) for manual testing, automation, APIs,
accessibility, mobile, performance, releases and more.

**You don’t need to type any commands.** An AI assistant with access to your
project files and local tools can handle setup, test runs and reports.

## Start with your AI assistant

Open your application folder in an approved assistant that can read files and
run tools. Copy this message into the conversation.

> Set up QA Agent from https://github.com/knguyenTRNP/qa-agent for this project.
> Read AI_SETUP.md and handle all technical steps for me. Ask what I want to
> test and what matters most. Show me the planned checks, downloads and file
> changes before proceeding. Keep our team’s policy in place. After approval,
> save the setup, run the checks and open the verified report. Tell me what
> passed, failed or remains untested. Don’t ask me to type commands.

To try it first, ask your assistant to run the [refund sample](examples/refunds)
with its [sample policy](examples/refunds.policy.json). It uses synthetic data
and needs no model API key. Expect three observed tests and a verified HTML report.

On later visits, ask **“Use QA Agent to test account recovery”** or
**“Rerun the failed checks and explain what changed.”** Your assistant can
reuse your saved goal, business context and team policy for the same folder.

If your model only supports chat, give it a [skill](docs/CATALOG.md) and a
sanitized description of the behavior to plan cases. Local setup and execution
require a tool-enabled assistant.

## Find the tests affected by a change

> Use QA Agent to compare my branch with origin/main. Show me the affected
> tests, why they were selected and which changes have no matching tests.
> Review the plan with me before running it.

[Impact analysis](docs/IMPACT.md) follows imports and project-defined path
rules. For example, a change to price conversion can select an order test
through its dependency on the pricing module. The report explains the
selection and flags a partial run. When the evidence is insufficient or
a team policy applies, QA Agent keeps the full suite. Normal runs stay full.

## What can I ask for?

| Request | What your assistant can do |
|---|---|
| “Test checkout with an expired coupon.” | Check the existing suite for coverage, propose missing tests and run approved checks. |
| `Check that "Review order" is visible at http://localhost:3000/checkout` | Propose a browser check and accessibility scan for a running local page when no configuration or policy is already in place. |
| “Design manual cases for partial refunds.” | Draft steps and expected outcomes or prepare a portable brief for another approved model. |
| “Explain this failure.” | Inspect the verified report, reproduce the failure and suggest a repair. |

A passing result covers the checks that ran. If there are no runnable tests,
your assistant can help you design the first one.

## Privacy and team use

- Run only trusted projects in approved test environments. Test scripts can
  execute arbitrary code with your account’s permissions. Use isolated workers for untrusted changes.
- Planning, the sample and existing local checks need no hosted model. For AI
  help, review the brief and choose where to send it. Project tests and
  dependency downloads can access the network. Keep real credentials and
  customer data out of prompts and reports.
- Saved setup preferences live in `~/.qa-agent/projects` on your computer.
  Ask your assistant to forget a project’s preferences to remove them.
  The project configuration and reports stay in place.
- Reports live under `qa-results` in the project. Check the evidence before
  sharing it. The manifest checks file consistency. Use signed CI evidence for provenance.

## Guides

| What you need | Where to start |
|---|---|
| Turn a user story into reviewable cases | [Manual testing](docs/MANUAL.md) |
| Find guidance for API, mobile, accessibility, performance or release testing | [Browse all 50 skills](docs/CATALOG.md) |
| Connect a hosted model, local model or internal gateway | [Model configuration](docs/MODELS.md) |
| Run checks and interpret evidence | [Runner guide](docs/QA-RUNNER.md) |
| Protect CI settings, data and reports | [Enterprise rollout](docs/ENTERPRISE.md) |
| Set up with an assistant | [Assistant workflow](AI_SETUP.md) |
| Automate from a terminal or CI | [Command reference](docs/CLI.md) |

## Development

See [Contributing](CONTRIBUTING.md) for tests and the optional application lab.
Read the [security policy](SECURITY.md) before sharing evidence. This project uses
the [MIT license](LICENSE).
