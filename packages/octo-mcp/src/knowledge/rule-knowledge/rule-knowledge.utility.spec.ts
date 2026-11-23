import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TestDefinitionUtility } from '../../utilities/test-helpers/test-definition.utility.js';
import { RuleKnowledgeUtility } from './rule-knowledge.utility.js';

const FORMAT =
  "Rules are written in octo's rules format, with `select` and `assert` in CEL; its guide is Writing Rules, " +
  '`/docs/using-octo/writing-rules`.';

const RULES = `rules:
  - name: buckets-are-versioned
    reason: A deleted object must be recoverable.
    select: nodes.filter(n, n.kind == "storage")
    assert: self.versioned
    exceptions:
      - node: storage=scratch
        reason: Holds only build caches.
`;

describe('RuleKnowledgeUtility UT', () => {
  let projectDirectory: string;

  beforeEach(async () => {
    projectDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-rule-knowledge-'));
    await TestDefinitionUtility.write(projectDirectory, { statePath: '.octo', type: 'LocalStateProvider' });
  });

  afterEach(async () => {
    await rm(projectDirectory, { force: true, recursive: true });
  });

  describe('read()', () => {
    it("should state a rules file the CLI refuses, with the CLI's failures", async () => {
      await writeFile(join(projectDirectory, 'rules.yaml'), 'rules:\n  - name: no-reason\n');

      const { chunks, map } = RuleKnowledgeUtility.read(projectDirectory);

      expect(chunks).toEqual([]);
      expect(map.slice(0, 2)).toEqual(['## Rules', FORMAT]);
      expect(map[2]).toMatch(/^The rules file cannot be read: Rules file ".*rules\.yaml" failed validation/);
      expect(map.slice(3)).toContain("  [/rules/0] must have required property 'assert'");
    });

    it('should state a project with no rules file', () => {
      expect(RuleKnowledgeUtility.read(projectDirectory)).toEqual({
        chunks: [],
        map: ['## Rules', FORMAT, 'The project has no rules file.'],
      });
    });

    it('should give each rule a chunk at its name, summarized by its reason, holding it as written', async () => {
      await writeFile(join(projectDirectory, 'rules.yaml'), RULES);

      const { chunks, map } = RuleKnowledgeUtility.read(projectDirectory);

      expect(chunks).toEqual([
        {
          address: 'rule:buckets-are-versioned',
          collection: 'Project Rules',
          content: expect.any(String),
          names: ['buckets-are-versioned', 'storage=scratch'],
          summary: 'A deleted object must be recoverable.',
          title: 'buckets-are-versioned',
        },
      ]);
      expect(JSON.parse(chunks[0].content)).toEqual({
        assert: 'self.versioned',
        exceptions: [{ node: 'storage=scratch', reason: 'Holds only build caches.' }],
        name: 'buckets-are-versioned',
        reason: 'A deleted object must be recoverable.',
        select: 'nodes.filter(n, n.kind == "storage")',
      });
      expect(map).toEqual(['## Rules', FORMAT, 'The rules file holds 1 rule: `search` the collection Project Rules.']);
    });
  });
});
