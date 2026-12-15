# Operating QA Agent in CI

## Trust boundaries

Install a reviewed revision of QA Agent separately from the application under test.
Run test code on disposable workers with an unprivileged OS identity, isolated
credentials, bounded disk and CPU, and network egress limited to approved test
services. Keep production and deployment credentials off that worker. The runner
starts real processes. A test script, npm lifecycle hook or browser can access
resources available to that identity. A timeout and an environment filter provide
no OS isolation. On Windows, use a disposable job or VM for descendant cleanup.
Run project discovery inside the same boundary because it reads Git metadata.

Use separate jobs for test execution, optional model review and release approval.
The test job needs no model key. Have CI check out the policy from a protected
source, outside the application change. Protect the job definition and QA Agent
revision as well. A pull request that can change its own gate can invalidate it.

## Set a policy

1. Run `node scripts/qa.mjs plan --project ../my-app`. Review every command,
   script, reporter, result path, timeout, browser target and readiness selector.
2. Use an explicit `checks` array in the approved config. Copy its SHA-256 from
   `project.inputs` in the reviewed plan, or hash the file separately. Keep line
   endings consistent. The digest binds the bytes, including whitespace.
3. Store a policy like [this example](../examples/refunds.policy.json) in the
   protected source. Set `requireClean` to true for immutable builds. Choose
   `minTests` from the expected inventory. Browser observations do not increase
   this count. List only permitted extra environment variable names in `allowEnv`.
4. Run the protected job. For example, from the agent checkout on a Linux runner.

```sh
node scripts/qa.mjs run --project ../my-app --policy /opt/qa/policy.json --output ../qa-evidence
```

A policy rejects config changes, implicit command discovery, disallowed environment
names and CLI browser overrides before launch. The policy digest is recorded in
the plan. A clean-tree check covers the application path at planning time. It
does not pin test implementations, build dependencies, ignored files or remote
services. Bind those to the CI build and review them separately.

The default child environment keeps OS paths, home and temp directories, locale,
toolchain and browser settings. Use `--pass-env TEST_TENANT,TEST_REGION` for
deliberate additions. A policy's allowlist permits names but does not activate
them. QA_MODEL_* variables are reserved. The browser worker does not receive
these additions. Home directories can contain credentials. Use a fresh account.

## Bring your test framework

| Stack | How to collect evidence |
|---|---|
| Node.js | Discover `scripts.test` or declare a Node test command that emits TAP. |
| Python | Discover `pytest.ini` or a pytest table in `pyproject.toml` when there is no package test script. Set `QA_PYTHON` to a specific interpreter if needed. |
| Java / Kotlin | Use a project wrapper and declare a single JUnit XML report per check. Aggregate multiple Surefire or Gradle XML files in a reviewed build step. |
| Go | Have an installed gotestsum emit JUnit XML from the selected packages. |
| .NET | Install a JUnit-compatible logger in the application or use a reviewed converter. Native TRX requires conversion. |
| Web / mobile | Use Playwright JSON on stdout or a JUnit/CTRF reporter in the project's device or browser harness. |

Java, Go, Rust and .NET project markers inform the model. Explicit configuration
controls execution for these projects. A command that produces multiple report
files needs a separate check per file or a wrapper that emits one fresh aggregate.
Use unique output locations per worker. Example for a project with gotestsum.

```json
{
  "version": 1,
  "checks": [{
    "id": "go-unit",
    "command": ["gotestsum", "--junitfile", "junit.xml", "--", "./..."],
    "reporter": "junit-xml",
    "resultFile": "junit.xml",
    "timeoutMs": 120000
  }]
}
```

Use `node scripts/qa.mjs run --project examples/pytest` to try the Python
path with pytest installed. See [the runner guide](QA-RUNNER.md) for browser
readiness, result semantics and reporting limits.

## Handle evidence and approvals

- Retain the process exit code. A model recommendation cannot override a failed,
  incomplete or blocked result. JUnit output contains **one case per check**.
  Incomplete work becomes an XML error. Use `result.json` for test-level counts.
- Always collect evidence in a restricted store, including failed runs. Use
  synthetic accounts. Review logs, traces, recordings and screenshots for secrets
  or personal data before wider sharing. Assign a retention owner and expiry.
- Run `node scripts/qa.mjs verify --run-dir "<run directory>"` after transfer.
  It checks missing, added and changed files. A manifest stored beside its contents
  can be rewritten. Sign or archive its digest independently in trusted CI for
  tamper resistance. Successful verification only confirms that the files match.
- Require human review for release decisions, test deletion, changed assertions,
  exceptions and production access. Link each waiver to an owner and expiration.
- Pilot on a known healthy build and a known broken build. Verify both outcomes,
  resource limits, artifact access, data residency and model quality before rollout.
  Document the approved version and rollback procedure. Organization-specific
  controls and compliance sign-off remain with your team.
