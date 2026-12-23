// MCP server exposing issue triage as tools an agent can call.
// Read tools are marked readOnly; the one write tool is idempotent and only
// adds labels, so an agent retrying a call cannot do damage.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { triage, search, type Issue } from './triage.ts';

export interface IssueStore {
  all(): Issue[];
  get(id: number): Issue | undefined;
  addLabels(id: number, labels: string[]): Issue;
}

export function memoryStore(seed: Issue[]): IssueStore {
  const issues = new Map(seed.map((i) => [i.id, structuredClone(i)]));
  return {
    all: () => [...issues.values()],
    get: (id) => issues.get(id),
    addLabels(id, labels) {
      const issue = issues.get(id);
      if (!issue) throw new Error(`issue #${id} not found`);
      issue.labels = [...new Set([...issue.labels, ...labels])];
      return issue;
    },
  };
}

const json = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }], structuredContent: value as Record<string, unknown> });
const fail = (message: string) => ({ isError: true, content: [{ type: 'text' as const, text: message }] });

export function createServer(store: IssueStore): McpServer {
  const server = new McpServer({ name: 'issue-triage', version: '1.0.0' });

  server.registerTool('search_issues', {
    title: 'Search issues',
    description: 'Full-text search over open issues. Use before triage to find related reports.',
    inputSchema: { query: z.string().min(2), limit: z.number().int().min(1).max(20).default(5) },
    annotations: { readOnlyHint: true },
  }, async ({ query, limit }) => json({ results: search(store.all(), query, limit).map(({ id, title, labels }) => ({ id, title, labels })) }));

  server.registerTool('get_issue', {
    title: 'Get issue',
    description: 'Full issue by number.',
    inputSchema: { id: z.number().int().positive() },
    annotations: { readOnlyHint: true },
  }, async ({ id }) => {
    const issue = store.get(id);
    return issue ? json({ issue }) : fail(`issue #${id} not found`);
  });

  server.registerTool('triage_issue', {
    title: 'Triage issue',
    description: 'Classifies an issue (type, severity p0-p3, area, owner), finds likely duplicates and explains why. Does not change anything.',
    inputSchema: { id: z.number().int().positive() },
    annotations: { readOnlyHint: true },
  }, async ({ id }) => {
    const issue = store.get(id);
    return issue ? json({ triage: triage(issue, store.all()) }) : fail(`issue #${id} not found`);
  });

  server.registerTool('apply_labels', {
    title: 'Apply labels',
    description: 'Adds labels to an issue. Only adds, never removes; calling it twice has the same effect as once.',
    inputSchema: { id: z.number().int().positive(), labels: z.array(z.string().regex(/^[a-z0-9:_-]{1,40}$/)).min(1).max(10) },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  }, async ({ id, labels }) => {
    try {
      const issue = store.addLabels(id, labels);
      return json({ id, labels: issue.labels });
    } catch (e) {
      return fail(String((e as Error).message));
    }
  });

  return server;
}
