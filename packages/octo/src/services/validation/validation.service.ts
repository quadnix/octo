import { type Constructable, ValidationType } from '../../app.type.js';
import { ValidationUtility } from '../../utilities/validation/validation.utility.js';

/**
 * @internal
 */
export class ValidationService {
  private readonly subjects: {
    constraint: any;
    destruct?: (value: any) => any[];
    propertyKey: string;
    target: any;
    type: ValidationType;
    value: any;
  }[] = [];

  /**
   * @internal
   */
  addSubject<T>(
    type: ValidationType,
    constraint: any,
    target: Constructable<T>,
    propertyKey: string,
    value: any,
    destruct?: (value: any) => any[],
  ): void {
    this.subjects.push({ constraint, destruct, propertyKey, target, type, value });
  }

  /**
   * @internal
   */
  validate(): { errors: { constraint: unknown; type: ValidationType; value: unknown }[]; pass: boolean } {
    const result: ReturnType<typeof this.validate> = { errors: [], pass: true };

    for (const subject of this.subjects) {
      let values: any[] = subject.destruct ? subject.destruct(subject.value) : [subject.value];
      if (!values) {
        values = [undefined];
      }

      for (const value of values) {
        let pass: boolean = true;

        switch (subject.type) {
          case ValidationType.CUSTOM:
            pass = ValidationUtility.validateCustom(value, subject.constraint);
            break;
          case ValidationType.IS_MODEL:
            pass = ValidationUtility.validateIsModel(value, subject.constraint);
            break;
          case ValidationType.IS_OVERLAY:
            pass = ValidationUtility.validateIsOverlay(value, subject.constraint);
            break;
          case ValidationType.IS_RESOURCE:
            pass = ValidationUtility.validateIsResource(value, subject.constraint);
            break;
          case ValidationType.IS_SCHEMA:
            pass = ValidationUtility.validateIsSchema(value, subject.constraint);
            break;
          case ValidationType.MAX_LENGTH:
            pass = ValidationUtility.validateMaxLength(value, subject.constraint);
            break;
          case ValidationType.MIN_LENGTH:
            pass = ValidationUtility.validateMinLength(value, subject.constraint);
            break;
          case ValidationType.REGEX:
            pass = ValidationUtility.validateRegex(value, subject.constraint);
            break;
        }

        if (!pass) {
          result.errors.push({ constraint: subject.constraint, type: subject.type, value });
        }
      }
    }

    result.pass = result.errors.length === 0;
    return result;
  }
}
