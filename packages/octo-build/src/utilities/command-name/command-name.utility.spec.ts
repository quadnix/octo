import * as commands from '../../commands/index.js';
import { CommandNameUtility } from './command-name.utility.js';

describe('CommandNameUtility UT', () => {
  describe('NAMES', () => {
    it('should name every command the package exports, as the command names itself', () => {
      const named = Object.fromEntries(Object.entries(commands).map(([key, { command }]) => [key, command]));

      expect(CommandNameUtility.NAMES).toEqual(named);
    });
  });
});
