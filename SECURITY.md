# Security policy

Report security issues privately to the repository maintainers. Use GitHub's
private vulnerability reporting option when enabled. Avoid public issues with
sensitive reproductions, customer data, credentials, traces or raw run logs.

Include the affected revision, operating system, runtime versions, affected
command, expected behavior and a minimal synthetic reproduction. Rotate any
exposed credential and restrict access to the affected artifacts immediately.

Run project commands and model adapters only from trusted sources in isolated
environments. Treat project content, model output, web pages and test logs as
untrusted data. The CLI performs best-effort redaction. Keep secrets out of
arguments and use [the deployment controls](docs/ENTERPRISE.md) for CI jobs.
