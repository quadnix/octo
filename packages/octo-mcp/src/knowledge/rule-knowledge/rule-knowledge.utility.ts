import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { ProjectUtility } from '../../utilities/project/project.utility.js';
import type { KnowledgeChunk } from '../knowledge-index/knowledge-index.type.js';

/**
 * A project's rules, read from its rules file as the CLI reads it: one chunk per rule in the collection
 * `Project Rules`, at `rule:<name>`, titled by its name, summarized by its reason, and holding the rule as written;
 * and the map's lines on them. A rule carries no result: octo's journal records none.
 */
export class RuleKnowledgeUtility {
  /**
   * The chunks of the project's rules, and the map's section on them, which names the guide to the rules format. A
   * rules file the CLI cannot read is stated in the map with the CLI's own message, and gives no chunk.
   */
  static read(projectDirectory: string): { chunks: KnowledgeChunk[]; map: string[] } {
    const map = [
      '## Rules',
      "Rules are written in octo's rules format, with `select` and `assert` in CEL; its guide is Writing Rules, " +
        '`/docs/using-octo/writing-rules`.',
    ];

    // Read the rules, stating a rules file the CLI refuses.
    let rules: ReturnType<typeof ProjectUtility.readRules>;
    try {
      rules = ProjectUtility.readRules(projectDirectory);
    } catch (error) {
      const failures: string[] = error.failures ?? [];
      map.push(`The rules file cannot be read: ${error.message}`, ...failures);
      return { chunks: [], map };
    }
    if (!rules) {
      map.push('The project has no rules file.');
      return { chunks: [], map };
    }

    // Chunk each rule as written.
    const chunks = rules.map(
      (rule): KnowledgeChunk => ({
        address: `rule:${rule.name}`,
        collection: 'Project Rules',
        content: JSON.stringify(rule, null, 2),
        names: [rule.name, ...(rule.exceptions ?? []).map(({ node }) => node)],
        summary: rule.reason,
        title: rule.name,
      }),
    );
    map.push(
      `The rules file holds ${AnswerUtility.count(chunks.length, 'rule', 'rules')}: \`search\` the collection ` +
        'Project Rules.',
    );
    return { chunks, map };
  }
}
