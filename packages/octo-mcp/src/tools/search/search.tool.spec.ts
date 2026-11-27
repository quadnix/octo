import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { jest } from '@jest/globals';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { KnowledgeIndexService } from '../../knowledge/knowledge-index/knowledge-index.service.js';
import { ModuleKnowledgeService } from '../../knowledge/module-knowledge/module-knowledge.service.js';
import { CredentialUtility } from '../../utilities/credential/credential.utility.js';
import { TestDefinitionUtility } from '../../utilities/test-helpers/test-definition.utility.js';
import { SearchTool } from './search.tool.js';

const textOf = (result: CallToolResult): string => (result.content as { text: string }[])[0].text;

describe('SearchTool UT', () => {
  const tool = new SearchTool({
    knowledge: new KnowledgeIndexService([
      {
        address: '/docs/reference/cli',
        collection: 'Guides',
        content: 'Takes the app lock.',
        division: 'Reference',
        names: [],
        summary: 'Every command Octo has.',
        title: 'CLI',
      },
      {
        address: '/sdk/octo/class/AppLockError',
        collection: 'Errors',
        content: '',
        division: 'Transaction',
        names: ['AppLockError'],
        summary: '',
        title: 'AppLockError',
      },
    ]),
    modules: new ModuleKnowledgeService(),
    server: new McpServer({ name: 'octo', version: '0.2.2' }),
    version: '0.2.2',
  });

  describe('handle()', () => {
    it('should refuse a collection the docs do not have, naming those they have', async () => {
      const result = await tool.handle({ collection: 'Kubernetes' });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe('No collection "Kubernetes"! The collections are: "Guides", "Errors".');
    });

    it("should say the project's code is not read yet, for a collection a project does not have", async () => {
      const projectDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-search-'));
      await TestDefinitionUtility.write(projectDirectory, { statePath: '.octo', type: 'LocalStateProvider' });
      await mkdir(join(projectDirectory, '.octo'));

      const result = await tool.handle({ collection: 'Project Modules', projectDirectory });
      await rm(projectDirectory, { force: true, recursive: true });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe(
        'No collection "Project Modules"! The collections are: none. ' +
          "The project's code is not read yet; `index_modules` reads it, and changes nothing.",
      );
    });

    it("should refuse a collection a project does not have without that sentence, once the project's code is read", async () => {
      const projectDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-search-'));
      await TestDefinitionUtility.write(projectDirectory, { statePath: '.octo', type: 'LocalStateProvider' });
      await mkdir(join(projectDirectory, '.octo'));
      const modules = new ModuleKnowledgeService();
      await modules.index(projectDirectory);
      const projectTool = new SearchTool({
        knowledge: new KnowledgeIndexService([]),
        modules,
        server: new McpServer({ name: 'octo', version: '0.2.2' }),
        version: '0.2.2',
      });

      const result = await projectTool.handle({ collection: 'Project Modules', projectDirectory });
      await rm(projectDirectory, { force: true, recursive: true });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe('No collection "Project Modules"! The collections are: none.');
    }, 30_000);

    it("should refuse to list a remote project's Archives when the server is not signed in", async () => {
      const projectDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-search-'));
      await TestDefinitionUtility.write(projectDirectory, {
        appId: 'shop',
        environment: 'local',
        organizationId: 'an-organization',
        sessionId: 'a-session',
        statePath: '.octo',
        type: 'RemoteStateProvider',
      });
      jest.spyOn(CredentialUtility, 'read').mockResolvedValue(undefined);

      const result = await tool.handle({ collection: 'Archives', projectDirectory });
      jest.restoreAllMocks();
      await rm(projectDirectory, { force: true, recursive: true });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe('Not signed in to Octo (local)! Call `sign_in` first.');
    });

    it('should say when nothing in the collection matches', async () => {
      const result = await tool.handle({ collection: 'Guides', words: 'kubernetes' });

      expect(textOf(result)).toBe('None in "Guides" matches "kubernetes".');
      expect(result._meta).toEqual({ addresses: [] });
    });

    it('should answer each entry as its address, title and summary', async () => {
      const result = await tool.handle({ collection: 'Guides' });

      expect(textOf(result)).toBe('### Reference\n- /docs/reference/cli — CLI: Every command Octo has.');
      expect(result._meta).toEqual({ addresses: ['/docs/reference/cli'] });
    });

    it('should list entries of a division together under its heading, and undivided entries without one', async () => {
      const grouped = new SearchTool({
        knowledge: new KnowledgeIndexService(
          [
            ['/sdk/x/class/AModule', 'Service/A', 'AModule'],
            ['/sdk/x/class/BModule', 'Service/B', 'BModule'],
            ['/sdk/x/class/ASchema', 'Service/A', 'ASchema'],
            ['/sdk/x/class/Loose', undefined, 'Loose'],
          ].map(([address, division, title]) => ({
            address: address!,
            collection: 'Modules',
            content: '',
            ...(division ? { division } : {}),
            names: [],
            summary: '',
            title: title!,
          })),
        ),
        modules: new ModuleKnowledgeService(),
        server: new McpServer({ name: 'octo', version: '0.2.2' }),
        version: '0.2.2',
      });

      const result = await grouped.handle({ collection: 'Modules' });

      expect(textOf(result)).toBe(
        [
          '### Service/A',
          '- /sdk/x/class/AModule — AModule',
          '- /sdk/x/class/ASchema — ASchema',
          '',
          '### Service/B',
          '- /sdk/x/class/BModule — BModule',
          '',
          '- /sdk/x/class/Loose — Loose',
        ].join('\n'),
      );
      expect(result._meta).toEqual({
        addresses: ['/sdk/x/class/AModule', '/sdk/x/class/ASchema', '/sdk/x/class/BModule', '/sdk/x/class/Loose'],
      });
    });

    it('should answer an entry with no summary by its address and title', async () => {
      const result = await tool.handle({ collection: 'Errors', words: 'AppLockError' });

      expect(textOf(result)).toBe('### Transaction\n- /sdk/octo/class/AppLockError — AppLockError');
      expect(result._meta).toEqual({ addresses: ['/sdk/octo/class/AppLockError'] });
    });
  });
});
