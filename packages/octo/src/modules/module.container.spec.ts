import { jest } from '@jest/globals';
import { Schema } from '../functions/schema/schema.js';
import { App } from '../models/app/app.model.js';
import type { OverlayDataRepository } from '../overlays/overlay-data.repository.js';
import type { EventService } from '../services/event/event.service.js';
import type { InputService } from '../services/input/input.service.js';
import { AModule } from './module.abstract.js';
import { ModuleContainer } from './module.container.js';

class TestModuleSchema {
  name = Schema<string>();

  transform? = Schema<((filePath: string) => string) | null>(null);
}

class TestAppModule extends AModule<TestModuleSchema, App> {
  static override readonly MODULE_PACKAGE = '@octo';
  static override readonly MODULE_SCHEMA = TestModuleSchema;

  async onInit(): Promise<App> {
    return new App('test');
  }
}

class OtherTestAppModule extends TestAppModule {}

describe('ModuleContainer UT', () => {
  let inputService: InputService;
  let moduleContainer: ModuleContainer;

  beforeEach(() => {
    inputService = { registerInput: jest.fn() } as unknown as InputService;
    moduleContainer = new ModuleContainer({} as EventService, inputService, {} as OverlayDataRepository);
    moduleContainer.register(TestAppModule, { packageName: '@octo' });
    moduleContainer.register(OtherTestAppModule, { packageName: '@octo' });
  });

  describe('getModuleInstances()', () => {
    it('should leave out a module that has not run', () => {
      moduleContainer.load(TestAppModule, 'app-module', { name: 'app' } as never);

      expect(moduleContainer.getModuleInstances()).toEqual({});
    });

    it('should record the intent a module was loaded with, and none when it was given none', () => {
      moduleContainer.load(TestAppModule, 'app-module', { name: 'app' } as never, 'The shop, for customers in the EU.');
      moduleContainer.load(OtherTestAppModule, 'other-app-module', { name: 'other-app' } as never);
      for (const module of [TestAppModule, OtherTestAppModule]) {
        moduleContainer.getMetadata(module)!.instances[0].applied = true;
      }

      expect(moduleContainer.getModuleInstances()).toEqual({
        'app-module': {
          className: '@octo/TestAppModule',
          inputs: { name: 'app' },
          intent: 'The shop, for customers in the EU.',
        },
        'other-app-module': { className: '@octo/OtherTestAppModule', inputs: { name: 'other-app' } },
      });
    });
  });

  describe('load()', () => {
    it('should load a module again under its id, with the same inputs, as a no-op', () => {
      moduleContainer.load(TestAppModule, 'app-module', { name: 'app' } as never);
      moduleContainer.load(TestAppModule, 'app-module', { name: 'app' } as never);

      expect(moduleContainer.getMetadata(TestAppModule)!.instances).toHaveLength(1);
    });

    it('should throw when a module id is loaded again with other inputs', () => {
      moduleContainer.load(TestAppModule, 'app-module', { name: 'app' } as never);

      expect(() =>
        moduleContainer.load(TestAppModule, 'app-module', { name: 'other-app' } as never),
      ).toThrowErrorMatchingInlineSnapshot(`"Module id "app-module" is already in use!"`);
    });

    it('should throw when a module id is loaded again by another module', () => {
      moduleContainer.load(TestAppModule, 'app-module', { name: 'app' } as never);

      expect(() =>
        moduleContainer.load(OtherTestAppModule, 'app-module', { name: 'app' } as never),
      ).toThrowErrorMatchingInlineSnapshot(`"Module id "app-module" is already in use!"`);
    });

    it('should throw when an input is not one the module declares', () => {
      expect(() =>
        moduleContainer.load(TestAppModule, 'app-module', { invokerAccountIds: [], name: 'app' } as never),
      ).toThrowErrorMatchingInlineSnapshot(`"Module "app-module" has no input "invokerAccountIds"!"`);
    });

    it('should register a function input as the function, not drop it', () => {
      const transform = (filePath: string): string => `app/${filePath}`;
      moduleContainer.load(TestAppModule, 'app-module', { name: 'app', transform } as never);

      expect(inputService.registerInput).toHaveBeenCalledWith('app-module', 'transform', transform);
    });

    it('should throw when a module id contains a dot', () => {
      expect(() =>
        moduleContainer.load(TestAppModule, 'image-tag-0.0.1', { name: 'app' } as never),
      ).toThrowErrorMatchingInlineSnapshot(`"Module id "image-tag-0.0.1" cannot contain "."!"`);
    });
  });
});
