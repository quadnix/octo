/**
 * Reads the parts of markdown the docs builder keeps: a section's first sentence, and the names in inline code.
 */
export class MarkdownUtility {
  static readonly NAME_PATTERN = /^(-{1,2}|@)?\w[\w@./:-]{1,79}$/;

  /**
   * Every inline-code span in `markdown` that reads as a name, such as `AwsS3StorageServiceModule` or `--lockId`.
   */
  static collectNames(markdown: string): string[] {
    return [...markdown.matchAll(/`([^`\n]+)`/g)]
      .map(([, span]) => span.trim())
      .filter((span) => this.NAME_PATTERN.test(span));
  }

  /**
   * The first sentence of the first paragraph of prose in `markdown`.
   */
  static summarize(markdown: string): string {
    let inFence = false;
    const prose: string[] = [];
    for (const line of markdown.split('\n')) {
      if (/^\s*(```|~~~)/.test(line)) {
        inFence = !inFence;
        continue;
      }
      if (inFence || /^\s*(#|<|import |\||!\[|:::|\{\/\*)/.test(line)) {
        if (prose.length > 0) {
          break;
        }
        continue;
      }
      if (line.trim() === '') {
        if (prose.length > 0) {
          break;
        }
        continue;
      }
      prose.push(line.trim());
    }
    return prose.join(' ').match(/^.*?[.!?:](?=\s|$)/)?.[0] ?? prose.join(' ');
  }
}
