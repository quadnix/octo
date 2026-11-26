import { UnloadedNodeUtility } from './unloaded-node.utility.js';

describe('UnloadedNodeUtility UT', () => {
  describe('modelClass()', () => {
    it('should expose each saved property as its own', async () => {
      const standIn = await UnloadedNodeUtility.modelClass('@octo/test/AccountModel', 'account').unSynth({
        accountId: '123456789012',
      });

      expect(standIn.accountId).toBe('123456789012');
    });

    it('should synthesize exactly what was saved', async () => {
      const saved = { accountId: '123456789012', context: 'saved-context', nested: { saved: 1 }, saved: 'value' };
      const standIn = await UnloadedNodeUtility.modelClass('@octo/test/AccountModel', 'account').unSynth(saved);

      expect(standIn.synth()).toEqual(saved);
      expect(JSON.parse(JSON.stringify(standIn))).toEqual(saved);
    });

    it('should name the class it holds the place of', async () => {
      const standIn = await UnloadedNodeUtility.modelClass('@octo/test/AccountModel', 'account').unSynth({});

      expect(UnloadedNodeUtility.getUnloadedClassName(standIn)).toBe('@octo/test/AccountModel');
    });
  });
});
