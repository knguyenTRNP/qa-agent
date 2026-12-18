# QA Agent

[![Quality checks](https://github.com/knguyenTRNP/qa-agent/actions/workflows/quality.yml/badge.svg)](https://github.com/knguyenTRNP/qa-agent/actions/workflows/quality.yml)
[![Skills](https://img.shields.io/badge/Skills-50-176943)](docs/CATALOG.md)
[![License](https://img.shields.io/badge/License-MIT-blue)](LICENSE)

Start with a sentence like **“Test checkout when a discount code has expired.”**
QA Agent helps you plan tests, run your project’s checks and inspect the evidence.
It includes [50 QA skills](docs/CATALOG.md) for manual testing, automation, APIs,
accessibility, mobile, performance, releases and more.

**You don’t need to type any commands.** Choose an AI assistant that can work
with local files, or open the desktop dashboard. The sample runs without an API key.

## Start with your AI assistant

Open your application folder in an approved assistant that can read files and
run tools. Copy this message into the conversation.

> Set up QA Agent from https://github.com/knguyenTRNP/qa-agent for this project.
> Read AI_SETUP.md and handle all technical steps for me. Ask what I want to
> test and what matters most. Show me the planned checks, downloads and file
> changes before proceeding. Keep our team’s policy in place. After approval,
> save the setup, run the checks and open the verified report. Tell me what
> passed, failed or remains untested. Don’t ask me to type commands.

Next time, just ask **“Use QA Agent to test account recovery”** or **“Rerun the
failed checks and explain what changed.”** The assistant can inspect coverage,
prepare missing tests with permission and run the reviewed suite. A chat-only
model can help plan cases from a [skill](docs/CATALOG.md) or the dashboard’s
**Copy AI brief** button. Local setup and execution require a tool-enabled
assistant or the dashboard.

## Start with the desktop dashboard

1. [Download QA Agent](https://github.com/knguyenTRNP/qa-agent/archive/refs/heads/main.zip)
   and extract the entire ZIP into a writable folder.
2. Open the launcher for your system. Keep the launch window open while you work.
   The dashboard opens in your default browser on this computer.

   | System | File to open |
   |---|---|
   | Windows | `Start QA Agent.cmd` |
   | macOS | `Start QA Agent.command` |
   | Linux | `Start QA Agent.sh` using **Run as a program** |

3. Select **Try sample project**, then **Run checks**. Expect three observed
   refund tests. The results screen opens automatically. **Open full report**
   shows the detailed evidence, including any skipped or blocked work.
4. Choose **Back to setup** and **Browse** to your application. Describe a
   journey and its business risk. Expand **Local page & team policy** if needed.
5. Select **Review checks**. Inspect the project scripts, target and any
   suggested downloads. **Save setup** remembers your goal and context on this
   computer and creates a configuration when there are runnable checks and
   the project has none. Existing configurations are preserved.
6. Choose **Run checks** to approve execution. **End session** stops the
   dashboard. Reopen the launcher and choose the same folder to reuse saved settings.

The launcher uses Node.js 24 or later if available. Otherwise it downloads and
verifies a private runtime for x64 or ARM64 on supported systems. No global
installation is needed. If your organization blocks scripts or downloads, ask
your assistant or IT team to prepare an approved installation. Follow your
device’s security controls. See [setup help](docs/DESKTOP.md).

![QA Agent dashboard with a project picker, test goal, business priority and sample project](docs/images/dashboard.png)

## What can I ask for?

| Request | What happens |
|---|---|
| “Test checkout with an expired coupon.” | The dashboard selects testing guidance and shows the actual suite. A tool-enabled assistant can check whether the scenario is covered and add missing tests with permission. |
| `Check that "Review order" is visible at http://localhost:3000/checkout` | With no existing configuration or policy, the dashboard proposes a real browser check of a running local page and an accessibility scan. Review it before running. |
| “Design manual cases for partial refunds.” | Copy the AI brief into your preferred model or connect an approved endpoint in **Plan with AI**. Proposals are labelled as unexecuted. |
| “Explain this failure.” | Review the diagnosis in **Next steps** or ask your assistant to inspect the verified local report. |

A passing result covers the checks that ran. A goal alone cannot establish
coverage. The dashboard runs all listed checks. It never turns model text into
commands. If no tests exist, it offers planning and a local page check.

## Privacy and team use

- Run only trusted projects in approved test environments. Test scripts can
  execute arbitrary code with your account’s permissions. Use isolated workers for untrusted changes.
- Planning, the sample and existing local checks need no hosted model. For AI
  help, review the brief and choose where to send it. Project tests and
  dependency downloads can access the network. Keep real credentials and
  customer data out of prompts and reports.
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
