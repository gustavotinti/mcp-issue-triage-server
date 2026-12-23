# mcp-issue-triage-server

[![ci](https://github.com/gustavotinti/mcp-issue-triage-server/actions/workflows/ci.yml/badge.svg)](https://github.com/gustavotinti/mcp-issue-triage-server/actions/workflows/ci.yml) ![Node 24](https://img.shields.io/badge/node-24-5FA04E?logo=nodedotjs&logoColor=white) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white) ![License: MIT](https://img.shields.io/badge/license-MIT-blue)

A **Model Context Protocol (MCP) server** that gives AI agents safe, tested tools to search, triage and label issues.

Agents are only as reliable as the tools you hand them. This repo shows how to design those tools: small, typed, explainable, read-only by default, and impossible to make worse by retrying.

**Stack:** TypeScript on Node 24 · official `@modelcontextprotocol/sdk` · `zod` input schemas · `node:test` with an in-memory MCP client · GitHub Actions.

## Tools

| Tool | What it does | Safety |
|---|---|---|
| `search_issues` | Full-text search over open issues | read-only |
| `get_issue` | Full issue by number | read-only |
| `triage_issue` | Type, severity p0 to p3, area, owner, likely duplicates, and the **rationale** for each decision | read-only, changes nothing |
| `apply_labels` | Adds labels to an issue | only adds, never removes; idempotent, so a retried call is harmless |

Example `triage_issue` output for issue 101:

```json
{
  "id": 101,
  "type": "bug",
  "severity": "p0",
  "area": "billing",
  "owner": "@payments-team",
  "duplicates": [{ "id": 102, "similarity": 0.36 }],
  "suggestedLabels": ["bug", "p0", "area:billing", "possible-duplicate"],
  "rationale": ["failure keywords", "data loss, money or outage", "similar to #102 (0.36)"]
}
```

## Design choices

- **Logic is pure and separate from the protocol.** `src/triage.ts` has no MCP code, so it is unit tested directly; `src/server.ts` only exposes it.
- **Every decision is explained.** The agent (and the human reviewing it) sees why something is p0, not just that it is.
- **Tool annotations are set honestly** (`readOnlyHint`, `idempotentHint`, `destructiveHint`) so clients can auto-approve safe calls and ask before writes.
- **Errors are tool results, not crashes.** An unknown issue or a label that fails validation comes back with `isError: true`, which the model can read and recover from.
- **Strict input schemas.** Labels must match `^[a-z0-9:_-]{1,40}$`; arbitrary strings never reach the store.
- **stdout is the protocol channel.** Logs go to stderr.

## Run it

```bash
npm install
npm test                      # unit tests + an end-to-end agent flow over an in-memory MCP transport
npm start                     # stdio server with the sample issues in data/issues.json
```

Use it from Claude Code:

```bash
claude mcp add issue-triage -- node /absolute/path/to/src/main.ts
```

Point `ISSUES_FILE` at your own JSON export to triage real issues.

## Layout

```
src/triage.ts     classification, severity, area, owner, duplicate detection
src/server.ts     MCP tools, schemas, annotations, store interface
src/main.ts       stdio entry point
data/issues.json  8 sample issues
```

## Next steps

- GitHub and Linear stores behind the same `IssueStore` interface.
- An eval set of labeled issues to measure triage accuracy before changing the rules.
- Optional LLM classifier behind the rules, compared on the same eval set.

## License

MIT
