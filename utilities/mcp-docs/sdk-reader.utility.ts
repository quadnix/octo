import { join } from 'node:path';
import {
  Application,
  type Comment,
  type CommentDisplayPart,
  Converter,
  type DeclarationReflection,
  OptionDefaults,
  ReflectionKind,
  type SignatureReflection,
} from 'typedoc';
import ts from 'typescript';
import type { KnowledgeChunk } from '../../packages/octo-mcp/src/knowledge/knowledge-index.js';
import { MarkdownUtility } from './markdown.utility.js';

/**
 * Reads the SDK reference the `/sdk` site renders from JSDoc, cut into its declarations and members.
 */
export class SdkReaderUtility {
  /**
   * The tags a module states its facts in, with the heading each is written under.
   */
  static readonly FACT_TAGS = {
    '@cost': 'Cost',
    '@downtime': 'Downtime',
    '@limit': 'Limit',
    '@losesData': 'Loses data',
    '@replaces': 'Replaces',
  };

  /**
   * The tags a comment is rendered with under a heading of their own: a module's facts, and the kinds of failure an
   * error class is thrown for.
   */
  static readonly HEADING_TAGS = { ...this.FACT_TAGS, '@throws': 'Throws' };

  /**
   * The entry points the `/sdk` site documents, as `apps/octo-docs/docusaurus.config.ts` lists them, with the
   * path each is served under.
   */
  static readonly SDK_ENTRY_POINTS = [
    { path: 'packages/octo/src/index.ts', slug: 'octo' },
    { path: 'packages/octo/src/index.type.ts', slug: 'octo-types' },
    { path: 'packages/octo-aws-cdk/src/index.ts', slug: 'octo-aws-cdk' },
    { path: 'packages/octo-event-listeners/src/index.ts', slug: 'octo-event-listeners' },
    { path: 'packages/octo-event-listeners/src/index.type.ts', slug: 'octo-event-listeners-types' },
    {
      path: 'packages/octo-event-listeners/src/utilities/wording/event-wording.utility.ts',
      slug: 'octo-event-listeners-wording',
    },
  ];

  /**
   * The `/sdk` path segment of each kind of declaration that gets a page of its own; the rest are a fragment of
   * their entry point's page.
   */
  static readonly SDK_KIND_SLUGS = new Map<ReflectionKind, string>([
    [ReflectionKind.Class, 'class'],
    [ReflectionKind.Enum, 'enum'],
    [ReflectionKind.Function, 'function'],
    [ReflectionKind.Interface, 'interface'],
    [ReflectionKind.Namespace, 'namespace'],
  ]);

  /**
   * One chunk per documented declaration, and one per documented member, or per input of a schema.
   */
  static async read(rootDirectory: string): Promise<KnowledgeChunk[]> {
    // Read the packages as the `/sdk` site does, with each property's initializer and each declaration's group.
    const app = await Application.bootstrapWithPlugins({
      blockTags: [
        ...OptionDefaults.blockTags,
        ...Object.keys(this.FACT_TAGS),
        '@overrideProperty',
        '@reference',
      ] as `@${string}`[],
      entryPoints: this.SDK_ENTRY_POINTS.map(({ path }) => join(rootDirectory, path)),
      entryPointStrategy: 'expand',
      excludeExternals: true,
      excludeInternal: true,
      excludePrivate: true,
      excludeProtected: true,
      logLevel: 'Error',
      skipErrorChecking: true,
      tsconfig: join(rootDirectory, 'tsconfig.json'),
    });
    const defaults = new Map<DeclarationReflection, string>();
    const groups = new Map<DeclarationReflection, string>();
    app.converter.on(Converter.EVENT_CREATE_DECLARATION, (context, reflection) => {
      const declaration = context.getSymbolFromReflection(reflection)?.valueDeclaration;
      if (declaration && ts.isPropertyDeclaration(declaration) && declaration.initializer) {
        const initializer = declaration.initializer.getText();
        const schemaCall = initializer.match(/^Schema<[\s\S]+>\(([\s\S]*)\)$/);
        const value = schemaCall ? schemaCall[1].trim() : initializer;
        if (value) {
          defaults.set(reflection, value.replace(/\s+/g, ' '));
        }
      }
      const group = reflection.comment?.getTag('@group');
      if (group) {
        groups.set(reflection, this.renderParts(group.content));
      }
    });
    const project = await app.convert();
    if (!project) {
      throw new Error('TypeDoc could not read the packages!');
    }

    const chunks: KnowledgeChunk[] = [];
    for (const entry of project.children ?? []) {
      const slug = this.SDK_ENTRY_POINTS.find(
        ({ path }) => path.replace(/^packages\//, '').replace(/(\/index)?\.ts$/, '') === entry.name,
      )?.slug;
      if (!slug) {
        throw new Error(`Entry point "${entry.name}" has no /sdk path!`);
      }

      for (const declaration of entry.children ?? []) {
        const kindSlug = this.SDK_KIND_SLUGS.get(declaration.kind);
        const address = kindSlug ? `/sdk/${slug}/${kindSlug}/${declaration.name}` : `/sdk/${slug}#${declaration.name}`;
        const group = groups.get(declaration);
        const comment = this.commentOf(declaration);
        const isSchema = declaration.kind === ReflectionKind.Class && declaration.name.endsWith('Schema');
        const members = (declaration.children ?? []).filter((member) => !member.inheritedFrom);

        // Name it, with how it is declared.
        const kind = ReflectionKind.singularString(declaration.kind).toLowerCase();
        const extended = declaration.extendedTypes?.map((type) => type.toString()).join(', ');
        const header =
          declaration.kind === ReflectionKind.TypeAlias || declaration.kind === ReflectionKind.Variable
            ? [`${kind} ${declaration.name}: ${declaration.type?.toString() ?? 'unknown'}`]
            : declaration.signatures
              ? declaration.signatures.map(
                  (signature) => `${kind} ${this.renderSignature(declaration.name, signature)}`,
                )
              : [`${kind} ${declaration.name}${extended ? ` extends ${extended}` : ''}`];

        // List its members, one line each.
        const memberLines = members.flatMap((member) => {
          const summary = this.summarize(this.commentOf(member));
          return this.renderMember(member, defaults).map((line) => `- \`${line}\`${summary ? ` — ${summary}` : ''}`);
        });

        const description = this.renderComment(comment);
        const content = [
          `\`\`\`ts\n${header.join('\n')}\n\`\`\``,
          description,
          memberLines.length > 0 ? `${isSchema ? 'Inputs' : 'Members'}:\n\n${memberLines.join('\n')}` : '',
        ]
          .filter(Boolean)
          .join('\n\n');
        const title = [group ?? slug, declaration.name].join(' › ');
        chunks.push({
          address,
          content,
          keywords: [],
          names: [
            ...new Set([
              declaration.name,
              ...members.map(({ name }) => name),
              ...this.collectTypeNames(header),
              ...MarkdownUtility.collectNames(description),
            ]),
          ],
          source: group?.startsWith('Modules/') ? 'module' : 'sdk',
          summary: this.summarize(comment),
          title,
        });

        // Give each documented member, and every input of a schema, a chunk of its own; an override is its base's.
        for (const member of members) {
          const memberDescription = this.renderComment(this.commentOf(member));
          if ((!memberDescription && !isSchema) || member.overwrites) {
            continue;
          }
          const lines = this.renderMember(member, defaults);
          chunks.push({
            address: `${address}#${member.name}`,
            content: [`\`\`\`ts\n${lines.join('\n')}\n\`\`\``, memberDescription].filter(Boolean).join('\n\n'),
            keywords: [],
            names: [
              ...new Set([
                member.name,
                declaration.name,
                ...this.collectTypeNames(lines),
                ...MarkdownUtility.collectNames(memberDescription),
              ]),
            ],
            source: 'sdk',
            summary: this.summarize(this.commentOf(member)) || lines[0],
            title: `${title} › ${member.name}`,
          });
        }
      }
    }
    return chunks;
  }

  /**
   * Every type name a line of TypeScript names.
   */
  private static collectTypeNames(lines: string[]): string[] {
    return lines.flatMap((line) => line.match(/\b[A-Z][A-Za-z0-9]{2,}\b/g) ?? []);
  }

  /**
   * A member's comment, which a method keeps on its signature.
   */
  private static commentOf(member: DeclarationReflection): Comment | undefined {
    return member.comment ?? member.signatures?.[0]?.comment ?? member.getSignature?.comment;
  }

  /**
   * A comment as markdown: its summary, its facts and failures under their headings, then each other block tag but `@group`, an
   * `@example` as written.
   */
  private static renderComment(comment: Comment | undefined): string {
    if (!comment) {
      return '';
    }
    const blocks = [this.renderParts(comment.summary)];
    for (const [tagName, heading] of Object.entries(this.HEADING_TAGS)) {
      for (const tag of comment.blockTags.filter(({ tag }) => tag === tagName)) {
        blocks.push(`**${heading}:** ${this.renderParts(tag.content)}`);
      }
    }
    for (const tag of comment.blockTags) {
      if (tag.tag === '@group' || tag.tag in this.HEADING_TAGS) {
        continue;
      }
      const text = this.renderParts(tag.content);
      blocks.push(tag.tag === '@example' ? text : `**${tag.tag.slice(1)}** ${text}`);
    }
    return blocks.filter(Boolean).join('\n\n');
  }

  /**
   * A member's declaration as one line of TypeScript, with the default its initializer gives.
   */
  private static renderMember(member: DeclarationReflection, defaults: Map<DeclarationReflection, string>): string[] {
    const prefix = member.flags.isStatic ? 'static ' : '';
    if (member.signatures) {
      return member.signatures.map((signature) => `${prefix}${this.renderSignature(member.name, signature)}`);
    }
    if (member.getSignature) {
      return [`${prefix}get ${member.name}: ${member.getSignature.type?.toString() ?? 'unknown'}`];
    }
    const optional = member.flags.isOptional ? '?' : '';
    const value = defaults.get(member);
    return [`${prefix}${member.name}${optional}: ${member.type?.toString() ?? 'unknown'}${value ? ` = ${value}` : ''}`];
  }

  /**
   * Display parts as markdown, a `{@link X}` as `` `X` ``.
   */
  private static renderParts(parts: readonly CommentDisplayPart[] | undefined): string {
    return (parts ?? [])
      .map((part) => (part.kind === 'inline-tag' && part.tag.startsWith('@link') ? `\`${part.text}\`` : part.text))
      .join('')
      .trim();
  }

  /**
   * A signature as one line of TypeScript: `name(parameter: Type, …): Type`.
   */
  private static renderSignature(name: string, signature: SignatureReflection): string {
    const parameters = (signature.parameters ?? []).map(
      (parameter) =>
        `${parameter.flags.isRest ? '...' : ''}${parameter.name}${parameter.flags.isOptional ? '?' : ''}: ` +
        `${parameter.type?.toString() ?? 'unknown'}`,
    );
    return `${name}(${parameters.join(', ')}): ${signature.type?.toString() ?? 'void'}`;
  }

  /**
   * What TypeDoc shows of a comment where it lists it: its `@summary`, else its first paragraph, on one line.
   */
  private static summarize(comment: Comment | undefined): string {
    return comment ? this.renderParts(comment.getShortSummary(true)).replace(/\s+/g, ' ') : '';
  }
}
