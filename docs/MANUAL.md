# Manual QA workflow

Choose [test planning](../skills/test-planning/SKILL.md) for release scope,
[test case management](../skills/test-case-management/SKILL.md) for repeatable
cases, or [exploratory testing](../skills/exploratory-testing/SKILL.md) for a charter.
Paste the selected instructions and the following brief into your approved chat tool.

> A support agent can issue partial refunds. Amounts are integer cents. The sum of
> successful refunds may never exceed the original payment. Design positive,
> negative and boundary tests. Return case IDs, requirement links, priority,
> test data, steps and observable outcomes. Separate assumptions from requirements.
> Mark every proposed case NOT RUN. Ask about unresolved business rules.

## Example test record

**REF-02 · High priority · Requirement R-1**

Use a synthetic payment of 1,000 cents with a successful refund of 750 cents.
Confirm the remaining balance is 250 cents. Submit a second refund for 251 cents.
Expect a rejection, no new ledger entry and an unchanged balance. Repeat on a fresh
fixture with 250 cents and confirm exactly one entry and a final balance of zero.

| Case | Requirement | Risk | Build and environment | Result | Evidence | Owner |
|---|---|---|---|---|---|---|
| REF-02 | R-1 | Over-refund | Unassigned | NOT RUN | Pending | QA |
| REF-04 | Decision pending | Duplicate submission | Unassigned | BLOCKED | Clarify idempotency contract | Product |

When you execute a case, retain the actual result, timestamp and a restricted
evidence link. Record failed attempts even if a retest passes. Keep skipped,
blocked and unrun cases separate. Hand off unresolved risks to the release owner.
The automated refund example covers amount arithmetic only. Ledger persistence,
concurrent requests and authorization require separate checks.
