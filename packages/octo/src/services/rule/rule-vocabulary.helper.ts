import { Environment } from '@marcbachmann/cel-js';
import { type Constructable, NodeType } from '../../app.type.js';
import { NodeError } from '../../errors/index.js';
import type { ANode } from '../../functions/node/node.abstract.js';
import { getSchemaKeys } from '../../functions/schema/schema.js';
import { BaseOverlaySchema } from '../../overlays/overlay.schema.js';
import { BaseResourceSchema } from '../../resources/resource.schema.js';

/**
 * A node's category, as octo types its nodes.
 *
 * @internal
 */
export type RuleCategory = 'model' | 'overlay' | 'resource';

/**
 * CEL's type for a value of any type, which every schema field is, as a schema types it only to TypeScript.
 *
 * @internal
 */
// eslint-disable-next-line spellcheck/spell-checker
export const ANY_TYPE = 'dyn';

/**
 * The relationships every node has, by the names a rule reads them. A schema field of the same name
 * is the same relationship recorded as references, and the relationship replaces it.
 */
const RULE_RELATIONSHIPS = ['children', 'module', 'parents'] as const;

/**
 * The name of the type a module is in the vocabulary.
 */
const MODULE_TYPE = 'Module';

/**
 * What a rule may name, as CEL types built from every node class octo has registered, and the
 * variables a rule starts from:
 *
 * - `modules`: every module of this app, of type `Module`, with `moduleId`, `class` and `inputs`.
 * - `models`, `overlays`, `resources`: every node of the category, of type `Model`, `Overlay` or
 *   `Resource`, with its `kind` and only the fields every node of the category has.
 * - `model`, `overlay`, `resource`: the nodes of the category by kind, as `model.subnet` or
 *   `resource['ecs-service']`, each of its kind's type, such as `resource.ecs-service`, with its kind's
 *   schema fields.
 * - `self`, in an `assert` only: one thing the `select` chose.
 *
 * Every node also has its `parents` and `children`, by kind, and its `module`. A resource's
 * relationships hold resources; a model's or an overlay's hold models and overlays together.
 *
 * A kind's fields are the union of the schema fields of every class registered under its name. A
 * field's value is not typed further, as a schema declares it only to TypeScript.
 *
 * @internal
 */
export class RuleVocabularyHelper {
  /**
   * The CEL environment rules are type checked against and run in: every type, and every variable.
   */
  readonly environment: Environment = new Environment();

  /**
   * Each category's kinds, each with the schema fields of every class registered under its name.
   */
  private readonly kinds: { [C in RuleCategory]: Map<string, Set<string>> } = {
    model: new Map(),
    overlay: new Map(),
    resource: new Map(),
  };

  /**
   * Each CEL type: the class its values are made from, as CEL tells types apart by a value's class;
   * the schema fields a node type copies from its node; and whether it is a subject, which a `select`
   * may return a list of.
   */
  private readonly types = new Map<string, { fields: string[]; subject: boolean; valueClass: new () => object }>();

  /**
   * @param classes Every node class registered, as the serialization services hold them.
   */
  constructor(classes: unknown[]) {
    // Collect each kind's schema fields, over every class registered under its name.
    for (const nodeClass of classes as (typeof ANode & Constructable<ANode<unknown, unknown>>)[]) {
      const category = RuleVocabularyHelper.getCategory(nodeClass);
      if (category === undefined || typeof nodeClass.NODE_SCHEMA !== 'function') {
        continue;
      }

      // Refuse a kind both a model and an overlay, as their relationships hold both under one kind name.
      const rival = ({ model: 'overlay', overlay: 'model' } as const)[category as 'model' | 'overlay'];
      if (rival !== undefined && this.kinds[rival].has(nodeClass.NODE_NAME)) {
        throw new NodeError(`Kind "${nodeClass.NODE_NAME}" is both a model and an overlay!`, nodeClass);
      }

      const fields = this.kinds[category].get(nodeClass.NODE_NAME) ?? new Set<string>();
      for (const key of getSchemaKeys(nodeClass.NODE_SCHEMA as Constructable<unknown>)) {
        fields.add(key);
      }
      this.kinds[category].set(nodeClass.NODE_NAME, fields);
    }

    // A module, each category's type, and each kind's type.
    this.registerType(MODULE_TYPE, { class: 'string', inputs: `map<string, ${ANY_TYPE}>`, moduleId: 'string' }, true);
    this.registerNodeType('Model', 'ModelGraph', [], { kind: 'string' });
    this.registerNodeType('Overlay', 'ModelGraph', getSchemaKeys(BaseOverlaySchema), { kind: 'string' });
    this.registerNodeType('Resource', 'ResourceGraph', getSchemaKeys(BaseResourceSchema), { kind: 'string' });
    for (const category of ['model', 'overlay', 'resource'] as const) {
      for (const [kind, fields] of this.kinds[category]) {
        this.registerNodeType(
          this.getKindTypeName(category, kind)!,
          category === 'resource' ? 'ResourceGraph' : 'ModelGraph',
          [...fields],
        );
      }
    }

    // The records of nodes by kind: one per category, and one per relationship's side of the graph.
    this.registerKindRecordType('ModelGraph', ['model', 'overlay']);
    this.registerKindRecordType('ResourceGraph', ['resource']);
    this.registerKindRecordType('Models', ['model']);
    this.registerKindRecordType('Overlays', ['overlay']);
    this.registerKindRecordType('Resources', ['resource']);

    // The variables a rule starts from.
    this.environment
      .registerVariable('model', 'Models')
      .registerVariable('models', 'list<Model>')
      .registerVariable('modules', 'list<Module>')
      .registerVariable('overlay', 'Overlays')
      .registerVariable('overlays', 'list<Overlay>')
      .registerVariable('resource', 'Resources')
      .registerVariable('resources', 'list<Resource>');
  }

  /**
   * A node class's category, or `undefined` for a class that is not a model, an overlay or a resource.
   */
  static getCategory(nodeClass: typeof ANode): RuleCategory | undefined {
    const categories: { [T in NodeType]?: RuleCategory } = {
      [NodeType.MODEL]: 'model',
      [NodeType.OVERLAY]: 'overlay',
      [NodeType.RESOURCE]: 'resource',
    };
    return categories[nodeClass.NODE_TYPE];
  }

  /**
   * A new, empty value of a type, to be filled with its fields.
   */
  createValue(typeName: string): object {
    return new (this.types.get(typeName)!.valueClass)();
  }

  /**
   * Every kind of a category.
   */
  getKinds(category: RuleCategory): string[] {
    return [...this.kinds[category].keys()];
  }

  /**
   * The type of a kind, or `undefined` for a kind no registered class has.
   */
  getKindTypeName(category: RuleCategory, kind: string): string | undefined {
    return this.kinds[category].has(kind) ? `${category}.${kind}` : undefined;
  }

  /**
   * The schema fields a node type's value copies from its node, without its relationships.
   */
  getNodeFields(typeName: string): string[] {
    return this.types.get(typeName)!.fields;
  }

  /**
   * Whether a type is the module type, as opposed to a node type.
   */
  isModuleType(typeName: string): boolean {
    return typeName === MODULE_TYPE;
  }

  /**
   * Whether a type is a subject, which a `select` may return a list of: a module or a node, which a
   * result can name.
   */
  isSubjectType(typeName: string): boolean {
    return this.types.get(typeName)?.subject ?? false;
  }

  /**
   * A record holding, for every kind of the categories, a list of that kind's type.
   */
  private registerKindRecordType(typeName: string, categories: RuleCategory[]): void {
    const fields = categories.flatMap((category) =>
      this.getKinds(category).map((kind) => [kind, `list<${this.getKindTypeName(category, kind)}>`]),
    );
    this.registerType(typeName, Object.fromEntries(fields), false);
  }

  /**
   * A node type: its schema fields, of any value, its relationships, and any field the graph sets
   * itself, such as a category type's `kind`.
   */
  private registerNodeType(
    typeName: string,
    graphTypeName: string,
    fields: string[],
    ownFieldTypes: { [field: string]: string } = {},
  ): void {
    const schemaFields = fields.filter((f) => !(RULE_RELATIONSHIPS as readonly string[]).includes(f));
    this.registerType(
      typeName,
      {
        ...Object.fromEntries(schemaFields.map((f) => [f, ANY_TYPE])),
        ...ownFieldTypes,
        children: graphTypeName,
        module: MODULE_TYPE,
        parents: graphTypeName,
      },
      true,
      schemaFields,
    );
  }

  /**
   * A type, with a class of its own that tells its values apart.
   */
  private registerType(
    typeName: string,
    fieldTypes: { [field: string]: string },
    subject: boolean,
    fields: string[] = [],
  ): void {
    const valueClass = { [typeName]: class {} }[typeName];
    this.types.set(typeName, { fields, subject, valueClass });
    // eslint-disable-next-line spellcheck/spell-checker
    this.environment.registerType(typeName, { ctor: valueClass, fields: fieldTypes });
  }
}
