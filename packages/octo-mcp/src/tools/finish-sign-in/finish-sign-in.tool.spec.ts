// eslint-disable-next-line import/no-unresolved
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { FinishSignInTool } from './finish-sign-in.tool.js';

describe('FinishSignInTool UT', () => {
  describe('handle()', () => {
    it('should refuse when no sign-in is waiting', async () => {
      const tool = new FinishSignInTool({
        docsDirectory: '',
        server: new McpServer({ name: 'octo', version: '0.2.2' }),
        version: '0.2.2',
      });

      const result = await tool.handle();

      expect(result.isError).toBe(true);
    });
  });
});
