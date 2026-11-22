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

/**
 * Reads the SDK reference the `/sdk` site renders from JSDoc, one chunk per declaration.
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
   * One chunk per declaration the `/sdk` site serves, at its permalink, with its members inside it, in the collection
   * its `@group` area names and the division the rest of the group names, in address order. A re-export is its
   * declaration's, so it has none of its own. It refuses a declaration without an address or a `@group`, and a module
   * without a description.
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
      for (const declaration of (entry.children ?? []).filter(({ kind }) => kind !== ReflectionKind.Reference)) {
        const address = permalinks.get(`${entry.name}/${declaration.name}`);
        if (!address) {
          throw new Error(`"${declaration.name}" has no address on the /sdk site!`);
        }
        const comment = this.commentOf(declaration);
        const groupTag = comment?.getTag('@group');
        if (!groupTag) {
          throw new Error(`"${declaration.name}" has no @group!`);
        }
        const [collection, ...division] = this.renderParts(groupTag.content).split('/');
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

        const content = [
          `\`\`\`ts\n${header.join('\n')}\n\`\`\``,
          this.renderComment(comment),
          memberLines.length > 0 ? `${isSchema ? 'Inputs' : 'Members'}:\n\n${memberLines.join('\n')}` : '',
        ]
          .filter(Boolean)
          .join('\n\n');
        const summary = this.summarize(comment);
        if (collection === 'Modules' && declaration.name.endsWith('Module') && !summary) {
          throw new Error(`Module "${declaration.name}" has no description!`);
        }
        chunks.push({
          address,
          collection,
          content,
          ...(division.length > 0 ? { division: division.join('/') } : {}),
          names: [...new Set([declaration.name, ...members.map(({ name }) => name)])],
          summary,
          title: declaration.name,
        });
      }
    }
    return chunks.sort((a, b) => a.collection.localeCompare(b.collection) || a.address.localeCompare(b.address));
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
