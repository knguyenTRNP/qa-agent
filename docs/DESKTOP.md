# Desktop setup and troubleshooting

[Start from the README](../README.md#start-with-the-desktop-dashboard) or
[ask an assistant to handle setup](../AI_SETUP.md). No terminal input required.

## First run

Open the launcher from the extracted folder. It uses a compatible installed
Node.js or downloads a pinned Node.js 24 archive from nodejs.org over HTTPS.
It compares the SHA-256 digest to a value in the launcher before extraction.
The private runtime goes under `%LOCALAPPDATA%\QA Agent\runtime` on Windows
or `~/.qa-agent/runtime` on macOS and Linux. It does not modify the system PATH.
The download requires standard archive, TLS and checksum tools. The Linux
archive targets glibc distributions. Organizations can preinstall an approved
runtime and browser to avoid first-run downloads.

| What you see | What to do |
|---|---|
| A download warning, failed checksum or device restriction | Stop and ask your administrator for an approved runtime or distribution. Keep security controls enabled. |
| Launcher opens as text | Check that the archive was extracted. On Linux use the file manager’s **Run as a program** option. If unavailable, use your approved assistant. |
| No browser opens | Use the private address printed in the launch window if offered. Reopen the launcher after the session ends. |
| Folder picker unavailable | Paste the full folder path. Linux uses Zenity when installed. |
| No available tests | Select an application folder with a package test script, configured pytest suite or QA configuration. An assistant can add tests. You can also supply a running local page and visible text. |
| Missing browser or packages | Review the proposed installation. Select the matching button and wait for a refreshed review. Browser tools and Chromium may require separate downloads. If a dependency folder already exists, ask the assistant to repair it. |
| Policy or configuration mismatch | Ask the policy owner to confirm the approved file and checkout. Avoid editing the policy or bypassing required checks. |
| Project changed since review | Go back to setup and review the current commands, scripts and targets again. |
| Failed or incomplete result | Read **Next steps** and **Open full report**. Have the assistant inspect the failing evidence and rerun after authorized repairs. |

## Where information goes

The dashboard listens on a random port on this computer. It checks the host,
origin and a private session token, and shuts down after 30 minutes without
an action or when you choose **End session**. Closing a tab alone leaves the
session running until timeout. Anyone with access to the session or to your
account may be able to run tests. Keep the private address and launch window
out of screen shares.

**Save setup** writes a local file under `~/.qa-agent/projects` keyed by the
resolved project path. It contains the folder, goal, business context and
optional policy path and digest in plain text. **Forget preferences** removes
that entry. The project configuration, reports and runtime stay in place.
The optional `QA_AGENT_HOME` setting relocates preferences. Administrators
can supply `QA_AGENT_POLICY` to enforce a policy for guided actions. Local
preferences are a convenience. Enforce mandatory controls independently in
[trusted CI](ENTERPRISE.md).

The dashboard never sends a model request in the background. To use a model,
open **Plan with AI**, inspect **Preview the exact brief**, then copy it or
enter an approved HTTP endpoint, API format and model. Keys entered there
are used for that request and cleared from the form. The destination receives
the selected guidance, framework names, goal and business context. Avoid secrets.
Only loopback HTTP and HTTPS endpoints without embedded credentials, queries or
fragments are accepted. For other providers, use the portable brief or an
administrator-managed [adapter](MODELS.md). Model proposals have no execution authority.

Project tests run with your local permissions. A reviewed command may run
other programs, contact external services or change files. A review compares
detected configuration, scripts, project state and setup options. It cannot
detect every possible change to application code. Review source in a trusted
checkout. Run untrusted pull requests in isolated environments.
