import { AddressUtility } from './address.utility.js';

describe('AddressUtility UT', () => {
  describe('parse()', () => {
    it('should split a kind, an id and a fragment', () => {
      expect(AddressUtility.parse('run:abc#report')).toEqual({
        base: 'run:abc',
        fragment: 'report',
        id: 'abc',
        kind: 'run',
      });
    });

    it('should keep a colon of the id with the id', () => {
      expect(AddressUtility.parse('package:@acme/queue#Queue')).toEqual({
        base: 'package:@acme/queue',
        fragment: 'Queue',
        id: '@acme/queue',
        kind: 'package',
      });
    });

    it('should give a docs-site path no kind', () => {
      expect(AddressUtility.parse('/docs/anchors#order')).toEqual({
        base: '/docs/anchors',
        fragment: 'order',
        id: '/docs/anchors',
      });
    });

    it('should give an address without a fragment none', () => {
      expect(AddressUtility.parse('archive:abc')).toEqual({ base: 'archive:abc', id: 'abc', kind: 'archive' });
    });
  });
});
