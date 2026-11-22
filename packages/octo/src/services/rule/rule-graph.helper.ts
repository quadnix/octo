import { type UnknownModel, type UnknownNode, type UnknownOverlay, type UnknownResource } from '../../app.type.js';
import { Container } from '../../functions/container/container.js';
import type { Dependency } from '../../functions/dependency/dependency.js';
import type { ANode } from '../../functions/node/node.abstract.js';
import { ModuleContainer } from '../../modules/module.container.js';
import { ImportService } from '../import/import.service.js';
import { InputService } from '../input/input.service.js';
import { type RuleCategory, RuleVocabularyHelper } from './rule-vocabulary.helper.js';

/**
 * What a rule result names a selected thing by: a module by its id, a node by its context, each with
 * the module that built it.
 */
type RuleSubject = { moduleId: string; node: string };

/**
 * The graph as octo loaded it, as the CEL values of a {@link RuleVocabularyHelper}. Each value is made once,
 * when a rule first reaches it, and reads the node it stands for: its schema fields from the node's
 * own description, its relationships from the node's own dependencies.
 *
 * @internal
 */
export class RuleGraphHelper {
  /**
   * Each node's value as its category's type, such as `Resource`, once made.
   */
  private readonly genericValues = new Map<UnknownNode, object>();

  /**
   * Each node's value as its kind's type, such as `resource.ecs-service`, once made.
   */
  private readonly kindValues = new Map<UnknownNode, object>();

  /**
   * Each module's value, by its id, once made.
   */
  private readonly moduleValues = new Map<string, object>();

  /**
   * What each value made stands for, so a result can name the node or module a `select` chose.
   */
  private readonly subjects = new Map<object, RuleSubject>();

  /**
   * @internal
   */
  private constructor(
    private readonly vocabulary: RuleVocabularyHelper,
    private readonly importService: ImportService,
    private readonly inputService: InputService,
    private readonly moduleContainer: ModuleContainer,
  ) {}

  /**
   * A graph over what this process composed.
   */
  static async create(vocabulary: RuleVocabularyHelper): Promise<RuleGraphHelper> {
    const container = Container.getInstance();
    const [importService, inputService, moduleContainer] = await Promise.all([
      container.get(ImportService),
      container.get(InputService),
      container.get(ModuleContainer),
    ]);
    return new RuleGraphHelper(vocabulary, importService, inputService, moduleContainer);
  }

  /**
   * The thing a value from {@link RuleGraphHelper.getVariables} stands for, or `undefined` for any other value.
   */
  getSubject(value: unknown): RuleSubject | undefined {
    return typeof value === 'object' && value !== null ? this.subjects.get(value) : undefined;
  }

  /**
   * The variables a rule starts from: every module, and every node registered under a module, this
   * app's own and those of the states it extends and the stores it reads alike.
   */
  getVariables(): { [name: string]: unknown } {
    const moduleIds = this.inputService.getModuleIds();
    const models = [...new Set(moduleIds.flatMap((id) => this.inputService.getModuleModels(id)))];
    const overlays = [...new Set(moduleIds.flatMap((id) => this.inputService.getModuleOverlays(id)))];
    const resources = [...new Set(moduleIds.flatMap((id) => this.inputService.getModuleResources(id)))];

    return {
      model: this.toKindRecord('Models', ['model'], models),
      models: models.map((m) => this.toGenericValue(m)),
      modules: Object.keys(this.getModules()).map((id) => this.toModuleValue(id)),
      overlay: this.toKindRecord('Overlays', ['overlay'], overlays),
      overlays: overlays.map((o) => this.toGenericValue(o)),
      resource: this.toKindRecord('Resources', ['resource'], resources),
      resources: resources.map((r) => this.toGenericValue(r)),
    };
  }

  /**
   * Fills a node's value with its schema fields, and its relationships read when a rule reaches them.
   */
  private fillNodeValue(value: object, typeName: string, node: UnknownNode): object {
    const description = node.synth() as { [field: string]: unknown };
    for (const field of this.vocabulary.getNodeFields(typeName)) {
      if (description[field] !== undefined) {
        value[field] = description[field];
      }
    }

    const graphTypeName = this.getCategory(node) === 'resource' ? 'ResourceGraph' : 'ModelGraph';
    const categories: RuleCategory[] = graphTypeName === 'ResourceGraph' ? ['resource'] : ['model', 'overlay'];
    const toNodes = (dependencies: { [name: string]: Dependency[] }): UnknownNode[] =>
      Object.values(dependencies).flatMap((list) => list.map((d) => d.to));
    Object.defineProperties(value, {
      children: { get: () => this.toKindRecord(graphTypeName, categories, toNodes(node.getChildren())) },
      module: { get: () => this.toModuleValue(this.getModuleId(node)) },
      parents: { get: () => this.toKindRecord(graphTypeName, categories, toNodes(node.getParents())) },
    });

    this.subjects.set(value, { moduleId: this.getModuleId(node), node: node.getContext() });
    return value;
  }

  /**
   * The node's category, as octo types it.
   */
  private getCategory(node: UnknownNode): RuleCategory {
    return RuleVocabularyHelper.getCategory(node.constructor as typeof ANode)!;
  }

  /**
   * The module that built a node.
   */
  private getModuleId(node: UnknownNode): string {
    const category = this.getCategory(node);
    const moduleId =
      category === 'overlay'
        ? this.inputService.getModuleIdFromOverlay(node as UnknownOverlay)
        : category === 'resource'
          ? this.inputService.getModuleIdFromResource(node as UnknownResource)
          : this.inputService.getModuleIdFromModel(node as UnknownModel);
    return moduleId!;
  }

  /**
   * Every module, by its id: those of the states this app extends and the stores it reads, and its own.
   */
  private getModules(): ReturnType<ImportService['getExtendedModules']> {
    return {
      ...this.importService.getExtendedModules(),
      ...this.importService.getStoreModules(),
      ...this.moduleContainer.getModuleInstances(),
    };
  }

  /**
   * A node's value as its category's type, such as `Resource`, naming its kind.
   */
  private toGenericValue(node: UnknownNode): object {
    if (!this.genericValues.has(node)) {
      const typeName = { model: 'Model', overlay: 'Overlay', resource: 'Resource' }[this.getCategory(node)];
      const value = Object.assign(this.vocabulary.createValue(typeName), {
        kind: (node.constructor as typeof ANode).NODE_NAME,
      });
      this.genericValues.set(node, this.fillNodeValue(value, typeName, node));
    }
    return this.genericValues.get(node)!;
  }

  /**
   * A record of every kind of the categories, each holding the nodes of that kind. A node of a class
   * no rule can name is left out.
   */
  private toKindRecord(typeName: string, categories: RuleCategory[], nodes: UnknownNode[]): object {
    const record = this.vocabulary.createValue(typeName);
    for (const category of categories) {
      for (const kind of this.vocabulary.getKinds(category)) {
        record[kind] = [];
      }
    }

    for (const node of nodes) {
      const value = this.toKindValue(node);
      if (value !== undefined) {
        record[(node.constructor as typeof ANode).NODE_NAME].push(value);
      }
    }
    return record;
  }

  /**
   * A node's value as its kind's type, or `undefined` for a class no rule can name.
   */
  private toKindValue(node: UnknownNode): object | undefined {
    const typeName = this.vocabulary.getKindTypeName(
      this.getCategory(node),
      (node.constructor as typeof ANode).NODE_NAME,
    );
    if (typeName === undefined) {
      return undefined;
    }

    if (!this.kindValues.has(node)) {
      this.kindValues.set(node, this.fillNodeValue(this.vocabulary.createValue(typeName), typeName, node));
    }
    return this.kindValues.get(node)!;
  }

  /**
   * A module's value, with the inputs it was given before references resolved.
   */
  private toModuleValue(moduleId: string): object {
    if (!this.moduleValues.has(moduleId)) {
      const modules = this.getModules();
      const value = Object.assign(this.vocabulary.createValue('Module'), {
        class: modules[moduleId]?.className ?? '',
        inputs: modules[moduleId]?.inputs ?? {},
        moduleId,
      });
      this.moduleValues.set(moduleId, value);
      this.subjects.set(value, { moduleId, node: moduleId });
    }
    return this.moduleValues.get(moduleId)!;
  }
}
