import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TestDefinitionUtility } from '../../utilities/test-helpers/test-definition.utility.js';
import { ShowGraphTool } from './show-graph.tool.js';

describe('ShowGraphTool UT', () => {
  let projectDirectory: string;

  beforeEach(async () => {
    projectDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-show-graph-'));
    await TestDefinitionUtility.write(projectDirectory, { statePath: '.octo', type: 'LocalStateProvider' });
  });

  afterEach(async () => {
    await rm(projectDirectory, { force: true, recursive: true });
  });

  describe('handle()', () => {
    it('should refuse local state, which the web app cannot read', async () => {
      const result = await new ShowGraphTool().handle({ projectDirectory });

      expect(result.isError).toBe(true);
    });
  });
});
