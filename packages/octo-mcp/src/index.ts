#!/usr/bin/env node
import { readFileSync } from 'node:fs';
// eslint-disable-next-line import/no-unresolved
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { OctoMcpServer } from './octo-mcp.server.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

await new OctoMcpServer(version).mcpServer.connect(new StdioServerTransport());
