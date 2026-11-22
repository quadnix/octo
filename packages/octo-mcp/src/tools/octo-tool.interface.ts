import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import type { Environment } from '@quadnix/octo-backend-state-management-service-sdk';
import { z } from 'zod';
import type { KnowledgeIndexService } from '../knowledge/knowledge-index/knowledge-index.service.js';
import type { ModuleKnowledgeService } from '../knowledge/module-knowledge/module-knowledge.service.js';

/**
 * A bot session request this process asked for and has not claimed yet.
 */
export type PendingSignIn = { claimSecret: string; environment: Environment; expiresAt: number; requestCode: string };

/**
 * What every tool of one server shares: the server, the docs it ships, the projects' code it indexed, its version,
 * and the sign-in `sign_in` started for `finish_sign_in` to claim.
 */
export type OctoToolContext = {
  knowledge: KnowledgeIndexService;
  modules: ModuleKnowledgeService;
  pendingSignIn?: PendingSignIn;
  server: McpServer;
  version: string;
};

/**
 * The arguments a tool's `handle` receives, parsed from its input schema.
 */
export type ToolInput<Shape extends z.ZodRawShape> = z.output<z.ZodObject<Shape>>;

/**
 * The `structuredContent` a tool answers with, as its output schema declares it.
 */
export type ToolOutput<Shape extends z.ZodRawShape> = z.output<z.ZodObject<Shape>>;

/**
 * The inputs several tools take.
 */
export const TOOL_INPUTS = {
  environment: z.enum(['local', 'production']).optional(),
  projectDirectory: z.string().describe("The directory holding the project's octo.yaml."),
};

/**
 * One tool of the server: what the agent sees of it, and the work it does.
 */
export interface IOctoTool<Input extends z.ZodRawShape = z.ZodRawShape, Output extends z.ZodRawShape = z.ZodRawShape> {
  /**
   * What the tool does to the world, for the host to decide what to ask the user: whether it only reads, can
   * destroy, gives the same result when repeated, and reaches beyond this machine.
   */
  readonly annotations: Required<
    Pick<ToolAnnotations, 'destructiveHint' | 'idempotentHint' | 'openWorldHint' | 'readOnlyHint'>
  >;
  readonly description: string;

  /**
   * Does the tool's work, and answers the agent with text and the structured content its output schema declares.
   */
  handle(input: ToolInput<Input>): Promise<CallToolResult>;
  readonly inputSchema: Input;
  readonly name: string;
  readonly outputSchema: Output;
}
