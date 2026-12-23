import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { triage, type Issue } from '../src/triage.ts';
import { createServer, memoryStore } from '../src/server.ts';

const issues: Issue[] = JSON.parse(readFileSync(new URL('../data/issues.json', import.meta.url), 'utf8'));
const byId = (id: number) => issues.find((i) => i.id === id)!;

test('double charge is a p0 billing bug owned by payments, with its duplicate found', () => {
  const t = triage(byId(101), issues);
  assert.equal(t.type, 'bug');
  assert.equal(t.severity, 'p0');
  assert.equal(t.area, 'billing');
  assert.equal(t.owner, '@payments-team');
  assert.equal(t.duplicates[0].id, 102);
  assert.ok(t.suggestedLabels.includes('possible-duplicate'));
});

test('security report is always p0', () => {
  const t = triage(byId(106), issues);
  assert.equal(t.type, 'security');
  assert.equal(t.severity, 'p0');
  assert.equal(t.area, 'auth');
});

test('crash that blocks users is p1 in mobile', () => {
  const t = triage(byId(103), issues);
  assert.deepEqual([t.type, t.severity, t.area], ['bug', 'p1', 'mobile']);
});

test('feature request and question are low priority', () => {
  assert.equal(triage(byId(104), issues).type, 'feature');
  assert.equal(triage(byId(107), issues).severity, 'p3');
});

async function connect() {
  const store = memoryStore(issues);
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  await createServer(store).connect(serverT);
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(clientT);
  return { client, store };
}

test('MCP: tools are listed with read-only and idempotent hints', async () => {
  const { client } = await connect();
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name).sort();
  assert.deepEqual(names, ['apply_labels', 'get_issue', 'search_issues', 'triage_issue']);
  assert.equal(tools.find((t) => t.name === 'triage_issue')!.annotations?.readOnlyHint, true);
  assert.equal(tools.find((t) => t.name === 'apply_labels')!.annotations?.idempotentHint, true);
});

test('MCP: an agent flow of search, triage, apply labels works end to end', async () => {
  const { client, store } = await connect();
  const found = await client.callTool({ name: 'search_issues', arguments: { query: 'charged twice' } });
  const firstId = (found.structuredContent as any).results[0].id;
  assert.equal(firstId, 101);
  const t = await client.callTool({ name: 'triage_issue', arguments: { id: firstId } });
  const labels = (t.structuredContent as any).triage.suggestedLabels;
  await client.callTool({ name: 'apply_labels', arguments: { id: firstId, labels } });
  await client.callTool({ name: 'apply_labels', arguments: { id: firstId, labels } }); // retry is harmless
  assert.deepEqual(store.get(101)!.labels, ['bug', 'p0', 'area:billing', 'possible-duplicate']);
});

test('MCP: bad input and unknown issues come back as tool errors, not crashes', async () => {
  const { client } = await connect();
  const missing = await client.callTool({ name: 'get_issue', arguments: { id: 9999 } });
  assert.equal(missing.isError, true);
  const bad = await client.callTool({ name: 'apply_labels', arguments: { id: 101, labels: ['DROP TABLE'] } });
  assert.equal(bad.isError, true);
});
