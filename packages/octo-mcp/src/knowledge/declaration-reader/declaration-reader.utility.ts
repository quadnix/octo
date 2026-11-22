import {
  type Comment,
  type CommentDisplayPart,
  type DeclarationReflection,
  type ProjectReflection,
  ReflectionKind,
  type SignatureReflection,
  type SomeType,
} from 'typedoc';
import type { KnowledgeChunk } from '../knowledge-index/knowledge-index.type.js';

/**
 * Turns the declarations of a TypeDoc project into chunks, one per declaration with its members: the one reader of
 * TypeDoc for the SDK reference at our build and for a project's own modules and libraries at run time.
 */
export class DeclarationReaderUtility {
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
   * One declaration as a chunk at `address`, with its members inside it, in the collection its `@group` area names
   * and the division the rest of the group names. A declaration without a `@group` goes into `ungroupedCollection`,
   * and is refused when none is given.
   *
   * @throws When the declaration has no `@group` and no `ungroupedCollection` is given.
   */
  static chunk(declaration: DeclarationReflection, address: string, ungroupedCollection?: string): KnowledgeChunk {
    const comment = this.commentOf(declaration);
    const groupTag = comment?.getTag('@group');
    if (!groupTag && ungroupedCollection === undefined) {
      throw new Error(`"${declaration.name}" has no @group!`);
    }

    // Place it by its group.
    const [collection, ...division] = groupTag ? this.renderParts(groupTag.content).split('/') : [ungroupedCollection!];
    const isSchema = declaration.kind === ReflectionKind.Class && declaration.name.endsWith('Schema');
    const members = (declaration.children ?? []).filter((member) => !member.inheritedFrom);

    // Name it, with how it is declared; an object literal of members alone by its name.
    const kind = ReflectionKind.singularString(declaration.kind).toLowerCase();
    const extended = declaration.extendedTypes?.map((type) => type.toString()).join(', ');
    const declaredType = this.isObjectOfMembers(declaration.type) ? '' : `: ${declaration.type!.toString()}`;
    const header =
      declaration.kind === ReflectionKind.TypeAlias || declaration.kind === ReflectionKind.Variable
        ? [`${kind} ${declaration.name}${declaredType}`]
        : declaration.signatures
          ? declaration.signatures.map((signature) => `${kind} ${this.renderSignature(declaration.name, signature)}`)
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
    return {
      address,
      collection,
      content,
      ...(division.length > 0 ? { division: division.join('/') } : {}),
      names: [...new Set([declaration.name, ...members.map(({ name }) => name)])],
      summary: this.summarize(comment),
      title: declaration.name,
    };
  }

  /**
   * The declarations an entry point of a project exports, each once: a re-export is its declaration's, so it has none
   * of its own.
   */
  static declarationsOf(entry: DeclarationReflection | ProjectReflection): DeclarationReflection[] {
    return (entry.children ?? []).filter(({ kind }) => kind !== ReflectionKind.Reference);
  }

  /**
   * A member's comment, which a method keeps on its signature.
   */
  private static commentOf(member: DeclarationReflection): Comment | undefined {
    return member.comment ?? member.signatures?.[0]?.comment ?? member.getSignature?.comment;
  }

  /**
   * Whether a declared type is an object literal of members alone, with no call or index signature, or no type at
   * all, as TypeDoc gives a type alias of one, its members moved onto the alias.
   */
  private static isObjectOfMembers(type: SomeType | undefined): boolean {
    if (!type) {
      return true;
    }
    return type.type === 'reflection' && !type.declaration.signatures && !type.declaration.indexSignatures;
  }

  /**
   * A comment as markdown: its summary, its facts and failures under their headings, then each other block tag but
   * `@group`, an `@example` as written.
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
