#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
// eslint-disable-next-line import/no-unresolved
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { OctoMcpServer } from './octo-mcp.server.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

await new OctoMcpServer(version, fileURLToPath(new URL('./docs', import.meta.url))).mcpServer.connect(
  new StdioServerTransport(),
);
