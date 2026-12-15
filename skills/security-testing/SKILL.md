---
name: security-testing
description: Plan defensive controls and regression checks for authorized fixtures. Use for role permissions, session lifecycle, shared-browser privacy, secure logging and dependency review.
license: MIT
metadata:
  author: QA Agent maintainers
  version: "1.0"
  category: specialized
---

<objective>
Turn a documented control into a repeatable check on a synthetic fixture. Record
which build, role, resource, state transition and audit log support each conclusion.
</objective>

## Discovery Questions

- Which isolated test tenant and synthetic accounts are approved? If authorization
  or cleanup ownership is missing, mark execution blocked and draft the plan only.
- Which role matrix, session policy, retention period and control owner apply?
- Which observable server-side state and audit events establish success?

## Core Principles

1. Assign an ID to each control. Pair a permitted operation with a denied one
   using team-provided test accounts. For a read-only role, verify the documented
   denial and that server-side state remains unchanged. A hidden button proves
   only what appeared in that interface.
2. Use a fresh synthetic marker for each account. Sign out, confirm the session
   ends in the approved test harness, then review the signed-out view and switch
   users in the same browser profile. Check both online and offline views.
   See [the sentinel recipe](references/account-switch.md) for the Playwright helper.
3. Verify the audit log identifies the operation, time, outcome and synthetic
   actor without storing credentials. Run a redaction check with harmless canary
   strings. Review every artifact type, including traces and screenshots, before
   applying the approved access and retention settings.
4. Review the lockfile and dependency inventory for this build against existing
   advisory reports. Record severity, remediation owner, due date and exception
   expiry. A missing report leaves this control blocked.
5. Compare observed outcomes with the team's approved controls. Refer questions
   about exceptions and residual risk to the designated owner.

## Anti-Patterns

- Do not use live customer records, production credentials or shared test identities.
- Do not infer server-side enforcement from UI state or assume that deleting a
  browser cookie proves session invalidation.
- Do not turn an unavailable check into a pass or treat a sample as certification.

## Done When

Keep one row per control with a build ID, scope, expected and observed outcomes,
evidence location, status, reviewer, residual risk and next action. Mark unrun
work explicitly. Confirm fixture cleanup with the owner.

## Related Skills

- `compliance-testing` maps control evidence to organizational requirements.
- `ci-cd-integration` defines pipeline gates and artifact handling.
- `test-data-management` creates isolated synthetic records.
