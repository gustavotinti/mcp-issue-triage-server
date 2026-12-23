// stdio entry point. Claude Code / Claude Desktop config:
// { "mcpServers": { "issue-triage": { "command": "node", "args": ["/abs/path/src/main.ts"] } } }

import { readFileSync } from 'node:fs';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer, memoryStore } from './server.ts';

const file = process.env.ISSUES_FILE ?? new URL('../data/issues.json', import.meta.url);
const store = memoryStore(JSON.parse(readFileSync(file, 'utf8')));
await createServer(store).connect(new StdioServerTransport());
// Nothing else on stdout: it is the protocol channel.
console.error('issue-triage MCP server ready on stdio');
