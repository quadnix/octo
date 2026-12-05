import { type Constructable, NodeType, type ResourceSchema, type UnknownResource } from '../app.type.js';
import { DecoratorInputError, DecoratorTargetError } from '../errors/index.js';
import { Container } from '../functions/container/container.js';
import { AResource } from '../resources/resource.abstract.js';
import { ResourceSerializationService } from '../services/serialization/resource/resource-serialization.service.js';
import { ValidationUtility } from '../utilities/validation/validation.utility.js';

/**
 * Every dot path through `T` that ends at a string, number or boolean, with `[]` after a key holding an
 * array. Below a key typed `unknown` any path is accepted.
 */
type NamePath<T, Depth extends unknown[] = []> = Depth['length'] extends 6
  ? never
  : {
      [K in keyof T & string]-?: unknown extends T[K]
        ? K | `${K}.${string}` | `${K}[]` | `${K}[].${string}`
        : NonNullable<T[K]> extends readonly (infer E)[]
          ?
              | (NonNullable<E> extends PlainValue ? `${K}[]` : never)
              | (NonNullable<E> extends object ? `${K}[].${NamePath<NonNullable<E>, [...Depth, unknown]>}` : never)
          : NonNullable<T[K]> extends PlainValue
            ? K
            : NonNullable<T[K]> extends object
              ? `${K}.${NamePath<NonNullable<T[K]>, [...Depth, unknown]>}`
              : never;
    }[keyof T & string];

/**
 * A value a {@link NamePath} may end at.
 */
type PlainValue = boolean | number | string;

/**
 * A `@Resource` is a class decorator and must be placed on top of a class representing a resource.
 * - A resource must also extend the {@link AResource} class.
 * - For type safety, the type of resource being decorated is passed to the decorator.
 *
 * @example
 * ```ts
 * @Resource<MyResource>('@example', 'my-name', MyResourceSchema)
 * export class MyResource extends AResource<MyResourceSchema, MyResource> { ... }
 * ```
 *
 * A resource living in the account and region two of its properties hold, of which a load balancer has
 * one per port:
 *
 * @example
 * ```ts
 * @Resource<MyListener>('@example', 'my-listener', MyListenerSchema, {
 *   provider: { accountId: 'awsAccountId', regionId: 'awsRegionId' },
 *   uniqueBy: [{ parent: 'my-load-balancer' }, 'port'],
 * })
 * export class MyListener extends AResource<MyListenerSchema, MyListener> { ... }
 * ```
 *
 * A resource whose name, and every one of its aliases, the provider keeps unique in a region:
 *
 * @example
 * ```ts
 * @Resource<MyFunction>('@example', 'my-function', MyFunctionSchema, {
 *   provider: { accountId: 'awsAccountId', regionId: 'awsRegionId' },
 *   uniqueBy: ['functionName', 'aliases[]'],
 * })
 * export class MyFunction extends AResource<MyFunctionSchema, MyFunction> { ... }
 * ```
 *
 * A resource holding data a destroy loses:
 *
 * @example
 * ```ts
 * @Resource<MyTable>('@example', 'my-table', MyTableSchema, { destroyLosesData: ['aws_dynamodb_table'] })
 * export class MyTable extends AResource<MyTableSchema, MyTable> { ... }
 * ```
 *
 * @group Decorators
 *
 * @param packageName - The name of the package under which the resource is registered.
 * Selecting a unique package name helps avoid collisions between same resource class names across different libraries.
 * You will reuse the same package name throughout your library for different Octo components you create.
 * @param resourceName - The resource's name, unique in its package.
 * @param schema - The schema of the resource.
 * @param options - Optional settings of the resource.
 * `destroyLosesData` names the Terraform types of the blocks holding data that is lost when one is
 * destroyed, such as `aws_s3_bucket` but not its policy. Validate, and apply's check for destroys, add a
 * message to each destroy of such a block, whatever the cause. Set it on a resource holding data octo
 * cannot put back, such as rows, objects or images; not on content octo rewrites every apply, nor on a
 * loss that breaks loudly. A named type the resource renders no block of is refused at generate; a block
 * holding data added to the resource later is marked only once its type is named here.
 *
 * `provider` names the properties holding the account, and the region, the resource lives in. A
 * Terraform resource is bound to the provider registered for their values; an external resource only
 * takes them into its id. Each must hold a plain value when the resource is constructed. A change of
 * one is a new resource there and a delete here, never a move.
 *
 * `uniqueBy` lists what makes one resource of this class different from every other of its class, all
 * of it together with the provider's values. Octo builds the `resourceId` from the class, the node
 * whose action made the resource, and these, so a change of one value moves the resource.
 * 1. List only what the provider's documentation says is unique for this kind.
 * 2. For each value ask whether the user could have typed it exactly as it is. A value the user chose,
 *    such as a port or a bucket name, is a dot path through the properties, with `[]` after a key
 *    holding an array. A value built by octo or another resource, such as a name containing a model's
 *    name, an ARN or an id, is the resource it came from, as `{ parent: '<resource name>' }`: the one
 *    parent of that kind. Otherwise a rename of what it was built from is refused.
 * 3. Never list the account or region: `provider` supplies them.
 *
 * Generate refuses two resources of this class sharing every value, or one resource holding the same
 * value twice in an array. A resource with no value at a listed path is not checked. A class listing
 * nothing is made once per node and provider, and a second one is refused.
 *
 * @returns The decorated class.
 *
 * @see Definition of [Resources](/docs/fundamentals/resources).
 */
export function Resource<T extends UnknownResource>(
  packageName: string,
  resourceName: string,
  schema: Constructable<ResourceSchema<T>>,
  {
    destroyLosesData = [],
    provider,
    uniqueBy = [],
  }: {
    destroyLosesData?: string[];
    provider?: {
      accountId: keyof ResourceSchema<T>['properties'] & string;
      regionId?: keyof ResourceSchema<T>['properties'] & string;
    };
    uniqueBy?: (NamePath<ResourceSchema<T>['properties']> | { parent: string })[];
  } = {},
): (constructor: Constructable<T>) => void {
  const container = Container.getInstance();

  return function (constructor: Constructable<T>) {
    if (!ValidationUtility.validatePackageName(packageName)) {
      throw new DecoratorInputError('Invalid package name!', constructor.name, packageName);
    }
    if (!ValidationUtility.validateNodeName(resourceName)) {
      throw new DecoratorInputError('Invalid resource name!', constructor.name, resourceName);
    }
    if (!(constructor.prototype instanceof AResource)) {
      throw new DecoratorTargetError('Class must extend AResource!', constructor.name);
    }

    Object.assign(constructor, {
      DESTROY_LOSES_DATA: destroyLosesData,
      NODE_NAME: resourceName,
      NODE_PACKAGE: packageName,
      NODE_SCHEMA: schema,
      NODE_TYPE: NodeType.RESOURCE,
      PROVIDER: provider && { ...provider },
      UNIQUE_BY: uniqueBy.map((entry) => (typeof entry === 'string' ? entry : { ...entry })),
    } satisfies Partial<typeof AResource>);

    const promise = container.get(ResourceSerializationService).then((resourceSerializationService) => {
      resourceSerializationService.registerClass(`${packageName}/${constructor.name}`, constructor);
    });
    container.registerStartupUnhandledPromise(promise);
  };
}
