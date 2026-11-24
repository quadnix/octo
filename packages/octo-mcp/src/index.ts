#!/usr/bin/env node

/**
 * Starts the octo-mcp server on stdio, loading the docs the build wrote to `dist/docs/knowledge.json`. It is the
 * `octo-mcp` command an agent's MCP client runs.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { KnowledgeIndexService } from './knowledge/knowledge-index/knowledge-index.service.js';
import { OctoMcpServer } from './octo-mcp.server.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const knowledge = KnowledgeIndexService.fromFile(fileURLToPath(new URL('./docs/knowledge.json', import.meta.url)));
await new OctoMcpServer(version, knowledge).mcpServer.connect(new StdioServerTransport());
