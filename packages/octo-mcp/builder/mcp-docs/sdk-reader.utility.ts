import {
  Application,
  type Comment,
  type CommentDisplayPart,
  type DeclarationReflection,
  FileRegistry,
  type JSONOutput,
  ReflectionKind,
  type SignatureReflection,
} from 'typedoc';
import type { KnowledgeChunk } from '../../src/knowledge/knowledge-index.js';
import type { McpSourceFile } from '../mcp-source.type.js';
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
   * One chunk per documented declaration, and one per documented member, or per input of a schema, each at the
   * address the `/sdk` site serves it at: the declaration's permalink, and a member under it by its name, the anchor
   * the site gives it.
   */
  static async read(sdk: McpSourceFile['sdk']): Promise<KnowledgeChunk[]> {
    // Revive the project the site's TypeDoc run wrote, keeping each declaration's permalink by its entry point and
    // name, since reviving gives every reflection a new id.
    const app = await Application.bootstrap({ logLevel: 'Error' });
    const projectJson = sdk.project as JSONOutput.ProjectReflection;
    const permalinks = new Map<string, string>();
    for (const entry of projectJson.children ?? []) {
      for (const declaration of entry.children ?? []) {
        const permalink = sdk.permalinks[declaration.id];
        if (permalink) {
          permalinks.set(`${entry.name}/${declaration.name}`, permalink);
        }
      }
    }
    const project = app.deserializer.reviveProject('octo', projectJson, {
      projectRoot: '/',
      registry: new FileRegistry(),
    });

    const chunks: KnowledgeChunk[] = [];
    for (const entry of project.children ?? []) {
      for (const declaration of entry.children ?? []) {
        const address = permalinks.get(`${entry.name}/${declaration.name}`);
        if (!address) {
          throw new Error(`"${declaration.name}" has no address on the /sdk site!`);
        }
        const slug = address.replace(/^\/sdk\//, '').split(/[/#]/)[0];
        const groupTag = declaration.comment?.getTag('@group');
        const group = groupTag ? this.renderParts(groupTag.content) : undefined;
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
          return this.renderMember(member).map((line) => `- \`${line}\`${summary ? ` — ${summary}` : ''}`);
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
          keywords: [declaration.name],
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
          const lines = this.renderMember(member);
          chunks.push({
            address: `${address}#${member.name}`,
            content: [`\`\`\`ts\n${lines.join('\n')}\n\`\`\``, memberDescription].filter(Boolean).join('\n\n'),
            keywords: [member.name],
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
  private static renderMember(member: DeclarationReflection): string[] {
    const prefix = member.flags.isStatic ? 'static ' : '';
    if (member.signatures) {
      return member.signatures.map((signature) => `${prefix}${this.renderSignature(member.name, signature)}`);
    }
    if (member.getSignature) {
      return [`${prefix}get ${member.name}: ${member.getSignature.type?.toString() ?? 'unknown'}`];
    }
    const optional = member.flags.isOptional ? '?' : '';
    const value = member.defaultValue;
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
