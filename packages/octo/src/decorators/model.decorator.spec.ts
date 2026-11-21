import { jest } from '@jest/globals';
import { NodeType } from '../app.type.js';
import type { Container } from '../functions/container/container.js';
import { TestContainer } from '../functions/container/test-container.js';
import { ModelSerializationService } from '../services/serialization/model/model-serialization.service.js';
import { TestModelWithoutUnsynth, TestResource } from '../utilities/test-helpers/test-classes.js';
import { TestOverlays } from '../utilities/test-helpers/test-overlays.js';
import { Model } from './model.decorator.js';

const TestOverlay = TestOverlays.createOverlay('test-overlay').setClassName('TestOverlay');

class TestModelSchema {}

describe('Model UT', () => {
  let container: Container;

  beforeEach(async () => {
    container = await TestContainer.create(
      {
        mocks: [
          {
            type: ModelSerializationService,
            value: {
              registerClass: jest.fn(),
            },
          },
          {
            type: TestModelWithoutUnsynth,
            value: new TestModelWithoutUnsynth(),
          },
        ],
      },
      {
        factoryTimeoutInMs: 500,
      },
    );
  });

  afterEach(async () => {
    // @ts-expect-error static members are readonly.
    TestModelWithoutUnsynth['NODE_NAME'] = undefined;
    // @ts-expect-error static members are readonly.
    TestModelWithoutUnsynth['NODE_PACKAGE'] = undefined;
    // @ts-expect-error static members are readonly.
    TestModelWithoutUnsynth['NODE_SCHEMA'] = undefined;
    // @ts-expect-error static members are readonly.
    TestModelWithoutUnsynth['NODE_TYPE'] = undefined;

    await TestContainer.reset();
  });

  it('should throw error when packageName is invalid', () => {
    expect(() => {
      Model('$$', 'app', TestModelSchema)(TestModelWithoutUnsynth);
    }).toThrowErrorMatchingInlineSnapshot(`"Invalid package name!"`);
  });

  it('should throw error when model class does not extend AModel', () => {
    expect(() => {
      // @ts-expect-error a resource is not a model.
      Model('@octo', 'app', TestModelSchema)(TestResource);
    }).toThrowErrorMatchingInlineSnapshot(`"Class must extend AModel!"`);
  });

  it('should throw error when model class is an overlay', () => {
    expect(() => {
      Model('@octo', 'app', TestModelSchema)(TestOverlay);
    }).toThrowErrorMatchingInlineSnapshot(`"An overlay takes @Overlay, not @Model!"`);
  });

  it('should throw error when registration fails', async () => {
    const modelSerializationService = await container.get(ModelSerializationService);
    jest.spyOn(modelSerializationService, 'registerClass').mockImplementation(() => {
      throw new Error('error');
    });

    Model('@octo', 'app', class MySchema {})(TestModelWithoutUnsynth);

    await expect(async () => {
      await container.waitToResolveAllFactories();
    }).rejects.toThrowErrorMatchingInlineSnapshot(`"error"`);
  });

  it('should set static members', async () => {
    expect(TestModelWithoutUnsynth.NODE_NAME).toBeUndefined();
    expect(TestModelWithoutUnsynth.NODE_PACKAGE).toBeUndefined();
    expect(TestModelWithoutUnsynth.NODE_SCHEMA).toBeUndefined();
    expect(TestModelWithoutUnsynth.NODE_TYPE).toBeUndefined();

    Model('@octo', 'app', TestModelSchema)(TestModelWithoutUnsynth);

    expect(TestModelWithoutUnsynth.NODE_NAME).toEqual('app');
    expect(TestModelWithoutUnsynth.NODE_PACKAGE).toEqual('@octo');
    expect(TestModelWithoutUnsynth.NODE_SCHEMA).toEqual(TestModelSchema);
    expect(TestModelWithoutUnsynth.NODE_TYPE).toEqual(NodeType.MODEL);
  });

  it('should register a model', async () => {
    Model('@octo', 'app', class MySchema {})(TestModelWithoutUnsynth);

    await container.waitToResolveAllFactories();

    const modelSerializationService = await container.get(ModelSerializationService);
    expect(modelSerializationService.registerClass).toHaveBeenCalledTimes(1);
  });
});
