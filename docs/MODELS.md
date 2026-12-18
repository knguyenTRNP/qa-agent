# Using language models

## Use a model without a terminal

Open the [dashboard](../README.md#start-with-the-desktop-dashboard), choose a
project and review checks. Under **Plan with AI**, preview or copy the brief.
To send it directly, select **Connect an approved model**, choose an API format
and enter its full endpoint, model and optional key. Review the destination
and brief before sending. See [data handling](DESKTOP.md#where-information-goes).

## Start with a preview

```sh
node scripts/qa.mjs prompt --goal "Plan a refund regression" --skill test-planning --json
```

The packet contains the supplied goal after best-effort redaction, detected framework
names and the selected skill instructions. Project files, raw test logs, command lines,
environment values and absolute checkout paths are excluded. Repository metadata may
influence skill selection. Supply `--skill` with up to three comma-separated names
to choose explicitly. The default budget is 48,000 characters, shared across the selected
entry points. Truncation is marked. Characters and tokens have different limits.
Only entry points are included. Supply reviewed reference material separately if needed.

For chat-only tools, omit `--json` and paste the output as text. For API integrations,
use the JSON fields `system` and `prompt`. A host that already understands SKILL.md
can load a selected directory directly, including its references and license notice.

## Configure an optional connection

Set these values in the operator environment. Keep keys in a secret manager.
The agent never reads a project .env file to choose the provider. Use a complete endpoint,
including its path. There is no automatic provider selection or fallback.

| QA_MODEL_PROVIDER | QA_MODEL_URL example | Response format |
|---|---|---|
| `openai` | `https://gateway.example.org/v1/chat/completions` | Chat Completions, including compatible servers |
| `anthropic` | `https://api.anthropic.com/v1/messages` | Messages text blocks |
| `gemini` | `https://generativelanguage.googleapis.com/v1beta/models/MODEL_ID:generateContent` | generateContent text parts |
| `ollama` | `http://127.0.0.1:11434/api/chat` | Non-streaming chat |
| `command` | Omit the URL and set `QA_MODEL_COMMAND` | Local JSON adapter |

Set `QA_MODEL_NAME` to the model you have access to. With Gemini, replace
`MODEL_ID` in the URL with that same identifier. The URL selects the actual model.
`QA_MODEL_KEY` supplies a Bearer token, Anthropic x-api-key or Google x-goog-api-key
header as appropriate. Omit it for unauthenticated local servers. The client rejects
redirects, URL credentials, query strings, fragments and remote plain HTTP.
`QA_MODEL_TIMEOUT_MS` defaults to 60000 and accepts 100 through 150000. Inputs and
responses have a 2 MiB limit. Requests use a single response without tool calling.

Example for a running local server in PowerShell, using a model already installed there.

```powershell
$env:QA_MODEL_PROVIDER = "ollama"
$env:QA_MODEL_URL = "http://127.0.0.1:11434/api/chat"
$env:QA_MODEL_NAME = "your-installed-model"
node scripts/qa.mjs ask --goal "Plan a refund regression" --skill test-planning
```

On Bash, use `export QA_MODEL_PROVIDER=ollama` and set the other values the same way.
Review the preview and your organization's data handling rules before using a hosted
endpoint. Never place sensitive data in `--goal`, which can appear in shell history.

## Connect another model

Configure `QA_MODEL_PROVIDER=command` and set `QA_MODEL_COMMAND` to a JSON array,
for example `["/usr/bin/python3","/opt/qa/adapter.py"]`. The executable must be an
absolute path. The command runs in a temporary directory with a reduced environment
and an optional QA_MODEL_KEY. It runs as your OS user. Only use trusted adapters.

The adapter reads one UTF-8 JSON request on stdin.

```json
{"version":1,"model":"internal-model","system":"QA instructions","prompt":"Task data"}
```

It writes one UTF-8 JSON object to stdout and exits 0 on success.

```json
{"text":"Proposed test cases go here."}
```

Map these three fields to your SDK or internal gateway. Keep diagnostics on stderr
and return a nonzero status for refusals, incomplete answers or errors. The CLI treats
output as text. Never pipe responses to a shell. `ask --json` returns the proposal in
`result` with configured model, provider and elapsed milliseconds. Its exit code describes
the transport only. A tool-enabled adapter is trusted code and can have side effects.

## Evaluate a model

```sh
python scripts/run_evals.py --baseline --skill test-planning --workers 1 --json baseline.json
python scripts/run_evals.py --live --skill test-planning --workers 1 --json live-evals.json
python scripts/judge_evals.py --from-results live-evals.json --json judged-evals.json
```

Baseline sends prompts alone. Live adds the skill and its references. Judging sends
answers and grading criteria to the currently configured model. These modes can incur
charges. Judge cost is unknown unless supplied. The separate `run_evals.py --static`
mode checks text offline. **`judge_evals.py --static` sends skill text to a model.**
Keep evaluation results private. Review semantic decisions with a human and compare
them with a fixed set of known outcomes before adopting a new model.

The automated tests exercise protocol fixtures on loopback and a local adapter.
Provider-specific features, context capacity and answer quality require verification
with the model and gateway your team deploys.
