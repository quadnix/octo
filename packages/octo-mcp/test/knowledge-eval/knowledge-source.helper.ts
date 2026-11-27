import type { KnowledgeIndexService } from '../../src/knowledge/knowledge-index/knowledge-index.service.js';
import { ModuleKnowledgeService } from '../../src/knowledge/module-knowledge/module-knowledge.service.js';
import { ProjectKnowledgeUtility } from '../../src/knowledge/project-knowledge/project-knowledge.utility.js';
import { KnowledgeQuestionUtility } from './knowledge-question.utility.js';

/**
 * The text a question's source address holds, in the docs octo-mcp ships or in the recorded project as the server
 * reads it, for proving a question is answerable from our knowledge.
 */
export class KnowledgeSourceHelper {
  /**
   * The project's code, indexed once, the way `index_modules` does it, before the first project address is read.
   */
  private readonly modules = new ModuleKnowledgeService();

  private projectIndexed = false;

  /**
   * @param docs The docs octo-mcp ships.
   */
  constructor(private readonly docs: KnowledgeIndexService) {}

  /**
   * The title, summary and content of the entry at `address`, from the docs, else from the recorded project with the
   * archive the address names; `undefined` when neither holds it.
   */
  async text(address: string): Promise<string | undefined> {
    const chunk = this.docs.read(address).chunk ?? (await this.readProject(address)).read(address).chunk;
    return chunk && [chunk.title, chunk.summary, chunk.content].join('\n');
  }

  /**
   * The project's knowledge as the server reads it, with its code indexed and the archive `address` names.
   */
  private async readProject(address: string): Promise<KnowledgeIndexService> {
    if (!this.projectIndexed) {
      await this.modules.index(KnowledgeQuestionUtility.PROJECT_DIRECTORY);
      this.projectIndexed = true;
    }
    return (await ProjectKnowledgeUtility.readIndex(KnowledgeQuestionUtility.PROJECT_DIRECTORY, this.modules, {
      address,
    }))!;
  }
}
