import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { KnowledgeIndexService } from '../../knowledge/knowledge-index/knowledge-index.service.js';
import { ModuleKnowledgeService } from '../../knowledge/module-knowledge/module-knowledge.service.js';
import { FinishSignInTool } from './finish-sign-in.tool.js';

describe('FinishSignInTool UT', () => {
  describe('handle()', () => {
    it('should refuse when no sign-in is waiting', async () => {
      const tool = new FinishSignInTool({
        knowledge: new KnowledgeIndexService([]),
        modules: new ModuleKnowledgeService(),
        server: new McpServer({ name: 'octo', version: '0.2.2' }),
        version: '0.2.2',
      });

      const result = await tool.handle();

      expect(result.isError).toBe(true);
    });
  });
});
