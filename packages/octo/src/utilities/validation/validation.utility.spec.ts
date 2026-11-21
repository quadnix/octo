import { ValidationType } from '../../app.type.js';
import { ValidationUtility } from './validation.utility.js';

describe('ValidationUtility UT', () => {
  describe('validate()', () => {
    it('should report each value that fails a constraint', () => {
      const pairs = [
        { key1: '1', key2: '2' },
        { key1: '3', key2: '4' },
      ];

      const result = ValidationUtility.validate([
        { constraint: 2, type: ValidationType.MIN_LENGTH, value: 'a' },
        {
          constraint: 2,
          destruct: (value: typeof pairs): string[] => value.map((v) => v.key1),
          type: ValidationType.MIN_LENGTH,
          value: pairs,
        },
        {
          constraint: 2,
          destruct: (value: typeof pairs): string[] => value.map((v) => v.key2),
          type: ValidationType.MIN_LENGTH,
          value: pairs,
        },
        {
          constraint: /^[a-z]+$/,
          destruct: (value: typeof pairs): string[] => value.map((v) => v.key1),
          type: ValidationType.REGEX,
          value: pairs,
        },
      ]);

      expect(result.pass).toBe(false);
      expect(result.errors).toMatchInlineSnapshot(`
       [
         {
           "constraint": 2,
           "type": "minLength",
           "value": "a",
         },
         {
           "constraint": 2,
           "type": "minLength",
           "value": "1",
         },
         {
           "constraint": 2,
           "type": "minLength",
           "value": "3",
         },
         {
           "constraint": 2,
           "type": "minLength",
           "value": "2",
         },
         {
           "constraint": 2,
           "type": "minLength",
           "value": "4",
         },
         {
           "constraint": /\\^\\[a-z\\]\\+\\$/,
           "type": "regex",
           "value": "1",
         },
         {
           "constraint": /\\^\\[a-z\\]\\+\\$/,
           "type": "regex",
           "value": "3",
         },
       ]
      `);
    });
  });
});
