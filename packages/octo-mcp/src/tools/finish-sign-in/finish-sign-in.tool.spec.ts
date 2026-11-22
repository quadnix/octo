import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { KnowledgeIndex } from '../../knowledge/knowledge-index.js';
import { ModuleKnowledge } from '../../knowledge/module-knowledge.js';
import { FinishSignInTool } from './finish-sign-in.tool.js';

describe('FinishSignInTool UT', () => {
  describe('handle()', () => {
    it('should refuse when no sign-in is waiting', async () => {
      const tool = new FinishSignInTool({
        knowledge: new KnowledgeIndex([]),
        modules: new ModuleKnowledge(),
        server: new McpServer({ name: 'octo', version: '0.2.2' }),
        version: '0.2.2',
      });

      const result = await tool.handle();

      expect(result.isError).toBe(true);
    });
  });
});
