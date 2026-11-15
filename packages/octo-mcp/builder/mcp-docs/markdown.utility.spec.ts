import { MarkdownUtility } from './markdown.utility.js';

describe('MarkdownUtility UT', () => {
  describe('collectNames()', () => {
    it('should keep an inline-code span that reads as a name', () => {
      expect(
        MarkdownUtility.collectNames('Use `AwsS3StorageServiceModule` with `bucketName` from `@quadnix/octo-aws-cdk`.'),
      ).toEqual(['AwsS3StorageServiceModule', 'bucketName', '@quadnix/octo-aws-cdk']);
    });

    it('should keep a CLI flag', () => {
      expect(MarkdownUtility.collectNames('Pass `--lockId` or `-o`.')).toEqual(['--lockId']);
    });

    it('should drop an inline-code span that is code or prose', () => {
      expect(MarkdownUtility.collectNames('Run `octo generate --lockId x` or `a = b`.')).toEqual([]);
    });
  });

  describe('summarize()', () => {
    it('should answer the first sentence of the first paragraph of prose', () => {
      expect(MarkdownUtility.summarize('## Heading\n\nA bucket holds files. It is private.\n\nMore.')).toBe(
        'A bucket holds files.',
      );
    });

    it('should skip code, tables and admonitions before the prose', () => {
      expect(
        MarkdownUtility.summarize('```ts\nconst a = 1.\n```\n\n| a | b |\n\n:::tip\n\nThe lock is held by a run.'),
      ).toBe('The lock is held by a run.');
    });

    it('should answer the whole paragraph when it has no sentence end', () => {
      expect(MarkdownUtility.summarize('A list of inputs')).toBe('A list of inputs');
    });
  });
});
