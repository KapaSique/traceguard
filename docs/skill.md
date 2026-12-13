---
name: traceguard
description: Check and fix design-controls traceability (hazards, requirements, implementation, tests) in a Jira project through the TraceGuard MCP tools. Use when the user asks about audit readiness, IEC 62304 / ISO 14971 / ISO 26262 traceability, untested requirements, uncontrolled hazards, stale test evidence or requirement quality.
---

# TraceGuard skill

TraceGuard is a Forge app. Its tools are exposed by the Atlassian MCP server at
`https://mcp.atlassian.com/forge/c371dd69-a53e-4a73-8fc2-f6700c2b297e`. They run as the signed-in Atlassian user, so they
can see only what that user can see.

## Setup

1. A site admin installs TraceGuard and enables its tools for external clients under
   **Administration → Apps → Connected apps → TraceGuard**.
2. Add the server to your agent. For example, in Claude Code:
   `claude mcp add --transport http traceguard https://mcp.atlassian.com/forge/c371dd69-a53e-4a73-8fc2-f6700c2b297e`.
3. Sign in when the OAuth window opens.

## Tools

| Tool | Use it for |
|---|---|
| `get-trace-summary(projectKey)` | Readiness score 0–100, coverage, top gaps. Start here. |
| `list-trace-gaps(projectKey, severity?, rule?, limit?)` | All gaps, filtered by severity or by rule. |
| `get-requirement-trace(issueKey)` | One requirement or hazard: hazards it mitigates, implementation, tests with results and staleness, quality findings. |
| `check-requirement-quality(issueKey? \| projectKey?)` | Wording findings in INCOSE style. |
| `get-audit-report(projectKey)` | Markdown traceability matrix and gap list. |
| `create-verification-test(requirementKey, testSummary, testSteps, expectedResult)` | Creates and links a test case. |
| `create-risk-control(hazardKey, requirementSummary, requirementStatement, acceptanceCriteria)` | Creates and links a risk-control requirement. |
| `link-trace-items(fromKey, toKey)` | Links two existing work items. |
| `create-audit-baseline(projectKey, name)` | Freezes the current matrix. |
| `compare-with-baseline(projectKey, baselineName?)` | Shows what regressed, improved or was reworded since a baseline. |

The rules returned in gaps are:

- `UNCONTROLLED_HAZARD`
- `UNVERIFIED_REQUIREMENT`
- `FAILING_VERIFICATION`
- `UNEXECUTED_VERIFICATION`
- `SUSPECT_TRACE`
- `UNIMPLEMENTED_REQUIREMENT`
- `ORPHAN_TEST`
- `UNTRACED_CHANGE`

## How to behave

- Never estimate coverage yourself. Call a tool and quote what it returns.
- Show the user the exact content before calling any `create-*` or `link-*` tool, and wait
  for a yes.
- When rewriting a requirement, use "The <system> shall <action> <measurable condition>" and add
  "Acceptance criteria: …". Mark any value you had to assume as `[value to confirm]`.
- After a fix, call `get-trace-summary` again and report how the readiness score moved.
- TraceGuard reports evidence gaps. It does not certify compliance.

## Example from a coding agent

> "Before I merge this change to the occlusion detector, check whether SRS-02 in PUMP is
> verified, and if the requirement changed since the last test run, list the tests I must re-run."

1. Call `get-requirement-trace("PUMP-8")`.
2. If `verification` is `suspect`, list the stale `verifiedBy` tests.
3. Offer to call `create-verification-test` for anything missing.
