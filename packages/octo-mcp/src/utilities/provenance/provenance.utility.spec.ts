import { ProvenanceUtility } from './provenance.utility.js';

describe('ProvenanceUtility UT', () => {
  describe('of()', () => {
    it('should say nothing of octo own docs', () => {
      expect(ProvenanceUtility.of('/docs/techniques/schema')).toBeUndefined();
    });

    it('should name the project for its own code', () => {
      expect(ProvenanceUtility.of('project:src/index.ts#ShopModule')).toBe('from this project');
    });

    it('should name the package for a library', () => {
      expect(ProvenanceUtility.of('package:@acme/octo-queue#QueueModule')).toBe('from package @acme/octo-queue');
    });

    it("should name the project's state for runs, graphs, archives and rules", () => {
      for (const address of ['run:1-a', 'graph:a#b', 'archive:a', 'rule:no-delete']) {
        expect(ProvenanceUtility.of(address)).toBe("from this project's state");
      }
    });
  });
});
