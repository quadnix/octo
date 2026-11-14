#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { KnowledgeIndex } from './knowledge/knowledge-index.js';
import { OctoMcpServer } from './octo-mcp.server.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const knowledge = KnowledgeIndex.fromFile(fileURLToPath(new URL('./docs/knowledge.json', import.meta.url)));
await new OctoMcpServer(version, knowledge).mcpServer.connect(new StdioServerTransport());
