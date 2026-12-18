# Test impact analysis

Use this for a faster check during development or to review the risk of a pull
request. Start in the application's Git root. QA Agent itself can live in a
separate directory.

## Ask your assistant

> Compare my branch with origin/main and include my uncommitted changes.
> Show me which tests are affected, the dependency paths you found and
> any changes you could not map. Review the proposed test commands with me.
> After approval, run the selection and tell me which tests stayed unrun.

The assistant can use the [guided workflow](../AI_SETUP.md). A read-only
preview never executes application tests or calls a model. Review static
matches against the actual assertions. A file can import a module without
exercising the changed behavior.

## Example

A change to price conversion reaches an order test through a re-export.
A separate account test has no dependency on that code.

```text
src/math.mjs -> src/orders.mjs -> tests/orders.test.mjs
project-tests selects 1/2 files
```

The targeted run includes the order test. The account test remains
unverified for this change. For a reproducible example see the
[Git fixtures](../tests/qa/impact.test.mjs). They create a branch, introduce a
defect, check the selected test fails and verify both tests run in full mode.

## Run from automation

Run these from QA Agent with the application path substituted. The first
command gives a text preview. The second includes proposed commands as JSON.
The third executes tests only in a trusted, reviewed checkout.

```sh
node scripts/qa.mjs impact --project ../app --base origin/main
node scripts/qa.mjs impact --project ../app --base origin/main --json
node scripts/qa.mjs run --project ../app --impact --base origin/main
```

- Omit `--base` for local changes since HEAD. On `plan`, `run` and guided
  actions, `--base` implies `--impact`. Omit **both** for a full run.
- Supply the approved `--policy` and `--config` on each applicable command.
  An active policy keeps every configured check. Guided review also honors
  the operator's saved policy and `QA_AGENT_POLICY`.
- `guide.mjs review` and `guide.mjs run` accept the same impact flags.
  Keep them identical between review and execution. The review identifier
  includes the comparison and the scanned inputs. A changed plan requires
  a fresh review. Saving setup preserves the full test contract.
- A preview can succeed with a full-suite recommendation. Check `mode`,
  `reasons`, `unmapped`, `affectedTests`, `pathMatches`, `narrowed` and
  `omittedChecks` before authorizing execution. The full suite can cost
  more or require different services.
- Runs add `impact.json` to the verified evidence, show the scope in the HTML
  report and include it in the plan and result JSON. Only executed checks
  contribute to the verdict. Never treat a targeted pass as release approval.

## How selection works

1. Git compares the current working tree with the common ancestor of the
   specified revision and HEAD. This includes branch commits, staged edits,
   unstaged edits and untracked files outside Git ignore rules. The analyzer
   excludes its own untracked run directories. It never fetches a missing base.
2. A reverse dependency graph traces local JavaScript and TypeScript literal
   imports, re-exports, CommonJS requires and Python imports including
   package-relative imports. Changed tests count directly. Results show a
   shortest chain per affected test and the other changes that reach it.
3. The runner narrows supported Node test commands and simple pytest commands.
   Other frameworks can use explicit path mappings. It keeps opaque checks
   without mappings and always retains a configured browser target.
4. If scope is uncertain, the recommendation keeps the full configured
   suite. This includes missing Git history, a nested project root, no
   changes, deleted or renamed files, shared configuration, unmatched
   changes, a missing dependency graph or no safe nonempty selection.

### Supported automatic execution

| Test contract | Behavior |
|---|---|
| Direct `node --test` with simple file paths or globs, optional TAP and isolation flags | Restrict execution to matching files inside the original scope. |
| `npm run test` with a plain `node --test` script, optionally using the TAP reporter | Forward matching files through npm and retain lifecycle hooks. |
| `pytest` or `python -m pytest` with simple file arguments, optional quiet mode and JUnit output | Restrict explicit files, or use pytest deselection to keep the project's discovery settings. |
| Other commands including Playwright, Vitest, Maven and .NET | Keep the original command intact. Use path mappings to select entire checks. |

Static analysis cannot resolve every runtime dependency. Dynamic module
loading, custom aliases, code generation, implicit fixtures, network calls,
database state and browser journeys can create links the graph cannot see.
Detected unresolved relative or dynamic imports can force a full run. Use full
runs for critical changes and compare selections against regular full CI runs.

## Map entire checks for any framework

Add optional `impactPaths` to existing checks in `qa.config.json`. The following
example assumes these test entry points already exist in the application.

```json
{
  "version": 1,
  "checks": [
    {
      "id": "checkout",
      "command": ["playwright", "test", "e2e/checkout", "--reporter=json"],
      "reporter": "playwright-json",
      "impactPaths": ["src/checkout/**", "e2e/checkout/**", "src/pricing/**"]
    },
    {
      "id": "accounts",
      "command": ["playwright", "test", "e2e/accounts", "--reporter=json"],
      "reporter": "playwright-json",
      "impactPaths": ["src/accounts/**", "e2e/accounts/**"]
    }
  ]
}
```

Patterns are relative to the project root with forward slashes. Use
`*` within a segment, `?` for one character, and `**` across directories.
Add shared paths to every dependent check. Use `["**"]` to keep an entire
check on every run. A match retains the complete original command. Review
mappings like test code, since incomplete mappings can miss dependencies.
Updating a pinned configuration requires the usual policy review.

## Limits and CI

Use a checkout with sufficient history for the merge base. Git output is
bounded to 4 MiB per call. More than 300 changes, more than 6,000 scanned
files, files over 1 MiB, a combined scan over 32 MiB, unsafe links or large
dependency graphs cause a full-suite recommendation. A truncated change list
includes the original count.

This repository posts a preview in the GitHub Actions run summary for pull
requests. CI continues to execute the full quality checks. Run untrusted
changes only in isolated workers with read-only repository permissions.
