# TraceGuard — audit-ready traceability for regulated teams in Jira

TraceGuard is an Atlassian Forge app with a Rovo agent for teams that build regulated products: medical-device software (IEC 62304, ISO 14971), automotive (ISO 26262) or industrial safety (IEC 61508). It reads your Jira work items as a trace chain:

```
Hazard ──mitigated by──▶ Requirement ──implemented by──▶ Story / Task
                              │
                              └──verified by──▶ Test
```

TraceGuard then finds the gaps an auditor would find:

| Gap | Severity |
|---|---|
| Hazard without a risk-control requirement | critical |
| Requirement without a test | critical |
| Failing verification | critical |
| **Suspect trace**: the requirement was reworded after its test passed, so the evidence is stale | major |
| Tests linked but not executed | major |
| Requirement without implementation | major |
| Test that verifies nothing | minor |
| Change in progress or done that traces to no requirement | minor |

It also lints the wording of every requirement against INCOSE-style rules:

- the requirement must say "shall";
- it must be singular (one requirement per item);
- no vague words ("quickly", "user-friendly");
- no escape clauses ("if possible");
- no "and/or";
- no TBD;
- a quantity must come with a number;
- there must be acceptance criteria.

The result is one **audit-readiness score** (0–100) per project.

## What's inside

| Forge module | What it does |
|---|---|
| `rovo:agent` **TraceGuard Auditor** | Answers questions such as "how audit-ready are we?" or "which hazards have no risk control?". It rewrites weak requirements and, after you confirm, fixes gaps: creates verification tests and risk-control requirements and links items. |
| 10 `action`s | Deterministic tools behind the agent (they accept Jira keys or document IDs such as SRS-04): summary, gaps, one requirement's trace, quality, audit report, create test, create risk control, link items, create baseline, compare with baseline. |
| `rovo:mcp` | Exposes the same tools to any MCP client through the Atlassian MCP server. See [docs/skill.md](docs/skill.md). |
| `jira:projectPage` | Dashboard with the score, coverage cards, gaps (with "Add test stub"), the traceability matrix, requirement quality, hazards, baselines and an "Export matrix" Markdown report. |
| `jira:issuePanel` | Shows where the current work item sits in the trace chain. |
| Forge KVS | Per-project baselines: freeze the matrix at a design freeze and later see what regressed, improved or was reworded. |

All analysis runs on Atlassian's Forge runtime. Jira is called **as the current user**, so nobody sees anything Jira would not show them. There is no external egress, no external LLM and no Forge LLM: the reasoning comes from Rovo, and the numbers come from deterministic code with unit tests.

## How TraceGuard classifies work items

| Kind | Default rule (labels win over issue types) |
|---|---|
| Hazard | label `hazard` or `risk`, or issue type Hazard / Risk |
| Requirement | label `requirement`, `req` or `srs`, or issue type Requirement |
| Test | label `test`, `test-case` or `verification`, or issue type Test / Test Case |
| Implementation | label `implementation`, or issue type Story, Task, Bug, Sub-task or Feature |

- Any issue link type counts as a trace link. Its meaning comes from the two ends: a hazard–requirement link means "mitigated by", a requirement–test link means "verified by".
- A test with the label `failed` is failing. A test in a Done status has passed. Anything else is not executed.
- The "changed after test passed" check compares the requirement's changelog (summary or description) with the time the test reached Done.

## Install for judges and testers

1. Open the installation link from the Devpost submission and install TraceGuard on your Atlassian site. Choose Jira.
2. Create a new Jira project, for example a Scrum or Kanban software project. Any key works, such as `PUMP`.
3. In the project navigation, open **TraceGuard** (a tab next to Board/List, or under **More**) and click **Load demo dataset**. This creates 32 work items (infusion-pump firmware: 6 hazards, 9 requirements, 9 implementation items, 8 tests) with deliberate gaps. It takes about 10–20 seconds.
4. Explore the dashboard. Then open **Rovo**, then **Agents**, then **TraceGuard Auditor**, and try:
   - "How audit-ready is PUMP?"
   - "Which hazards have no risk control? Propose a requirement for the worst one."
   - "Why is the rate-accuracy requirement flagged?"
   - "Rewrite SRS-02 so it is testable, then create a verification test for it."
   - "Create a baseline called Design freeze", then after a fix, "What changed since Design freeze?"
5. Optional, MCP: an org or site admin turns on TraceGuard's tools under **Atlassian Administration → Apps → Sites → your site → Connected apps**. Then connect an MCP client to `https://mcp.atlassian.com/forge/c371dd69-a53e-4a73-8fc2-f6700c2b297e`. See [docs/skill.md](docs/skill.md).

## Develop

The Forge CLI needs Node 22 or 24, so this repo pins Node 24 through `scripts/env.sh`.

```bash
source scripts/env.sh
npm install
npm test            # unit tests for the trace engine, linter, baselines and demo storyline
npm run typecheck
forge login         # once
forge register      # once: writes your app id into manifest.yml
forge deploy && forge install --site <your-site>.atlassian.net --product jira
```

## Layout

```
src/core/      pure TypeScript engine: classification, graph, gap rules, linter, scoring, baselines, reports
src/jira/      Jira REST adapters (search/jql, bulk changelog, bulk create, links), KVS store, demo seeder
src/actions.ts Rovo action / MCP tool handlers
src/resolvers.ts UI resolvers
src/frontend/  UI Kit project page and issue panel
test/          vitest unit tests
docs/skill.md  skill file for third-party agents that use the MCP tools
```

## License

MIT
