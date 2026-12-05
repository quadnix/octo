import { TestContainer } from '../functions/container/test-container.js';
import type { ANode } from '../functions/node/node.abstract.js';
import { App } from '../models/app/app.model.js';
import { TestModels } from '../utilities/test-helpers/test-models.js';
import { TestOverlays } from '../utilities/test-helpers/test-overlays.js';
import { AOverlay } from './overlay.abstract.js';
import type { BaseOverlaySchema } from './overlay.schema.js';

const TestAnchor = TestOverlays.createAnchor().setClassName('TestAnchor');
const TestOverlay = TestOverlays.createOverlay('test-overlay').setClassName('TestOverlay');

class GrantOverlay extends AOverlay<BaseOverlaySchema, GrantOverlay> {
  static override readonly IDENTITY = { distinguishedBy: ['prefix'] };
  static override readonly NODE_NAME: string = 'grant-overlay';
  static override readonly NODE_PACKAGE: string = '@octo';

  constructor(properties: BaseOverlaySchema['properties'], anchors: InstanceType<typeof TestAnchor>[]) {
    super(properties, anchors);
  }
}

describe('Overlay UT', () => {
  beforeEach(async () => {
    await TestContainer.create({ mocks: [] }, { factoryTimeoutInMs: 500 });
  });

  afterEach(async () => {
    await TestContainer.reset();
  });

  describe('constructor()', () => {
    it('should name an overlay by its kind and a hash of the models it is constructed with', () => {
      const {
        app: [app1, app2],
      } = TestModels.create({ app: ['test-1', 'test-2'] });
      const anchor1 = new TestAnchor('anchor-1', {}, app1);
      app1.addAnchor(anchor1);
      const anchor2 = new TestAnchor('anchor-1', {}, app2);
      app2.addAnchor(anchor2);

      const overlay1 = new GrantOverlay({ prefix: 'a' }, [anchor1]);
      const overlay2 = new GrantOverlay({ prefix: 'a' }, [anchor1]);
      const overlay3 = new GrantOverlay({ prefix: 'a' }, [anchor2]);

      expect(overlay1.overlayId).toMatch(/^grant-overlay-[0-9a-f]{8}$/);
      expect(overlay2.overlayId).toBe(overlay1.overlayId);
      expect(overlay3.overlayId).not.toBe(overlay1.overlayId);
    });

    it('should tell apart overlays joining one model by the properties they are distinguished by', () => {
      const {
        app: [app],
      } = TestModels.create({ app: ['test'] });
      const anchor1 = new TestAnchor('anchor-1', {}, app);
      app.addAnchor(anchor1);

      const overlay1 = new GrantOverlay({ prefix: 'a' }, [anchor1]);
      const overlay2 = new GrantOverlay({ prefix: 'b' }, [anchor1]);

      expect(overlay1.overlayId).not.toBe(overlay2.overlayId);
    });

    it('should keep its id when it joins another anchor later', () => {
      const {
        app: [app],
      } = TestModels.create({ app: ['test'] });
      const anchor1 = new TestAnchor('anchor-1', {}, app);
      app.addAnchor(anchor1);
      const anchor2 = new TestAnchor('anchor-2', {}, app);
      app.addAnchor(anchor2);

      const overlay1 = new GrantOverlay({ prefix: 'a' }, [anchor1]);
      const overlayId = overlay1.overlayId;
      overlay1.addAnchor(anchor2);

      expect(overlay1.overlayId).toBe(overlayId);
      expect(overlay1.identity.parents).toHaveLength(1);
    });
  });

  it('should set context', async () => {
    const {
      app: [app],
    } = TestModels.create({ app: ['test'] });
    const anchor1 = new TestAnchor('anchor-1', {}, app);
    app.addAnchor(anchor1);

    const { '@octo/test-overlay=overlay-1': overlay1 } = await TestOverlays.createTestOverlays([
      { anchors: [anchor1], context: '@octo/test-overlay=overlay-1' },
    ]);

    expect(overlay1.getContext()).toBe('@octo/test-overlay=overlay-1');
  });

  describe('addAnchor()', () => {
    it('should throw error when parent field cannot be determined', async () => {
      const {
        app: [app],
      } = TestModels.create({ app: ['test'] });
      const anchor1 = new TestAnchor('anchor-1', {}, app);
      app.addAnchor(anchor1);

      // Ensure parent field cannot be calculated.
      // @ts-expect-error static members are readonly.
      (app.constructor as typeof ANode)['NODE_NAME'] = 'unknown';

      await expect(async () => {
        await TestOverlays.createTestOverlays([{ anchors: [anchor1], context: '@octo/test-overlay=overlay-1' }]);
      }).rejects.toMatchInlineSnapshot(`[Error: Cannot derive anchor parent field!]`);

      // Reset app NODE_NAME
      // @ts-expect-error static members are readonly.
      (app.constructor as typeof ANode)['NODE_NAME'] = 'app';
    });

    it('should throw error creating duplicate anchors', async () => {
      const {
        app: [app],
      } = TestModels.create({ app: ['test'] });
      const anchor1 = new TestAnchor('anchor-1', {}, app);
      app.addAnchor(anchor1);

      const { '@octo/test-overlay=overlay-1': overlay1 } = await TestOverlays.createTestOverlays([
        { anchors: [anchor1], context: '@octo/test-overlay=overlay-1' },
      ]);
      expect(overlay1.getAnchors()).toHaveLength(1);

      expect(() => {
        overlay1.addAnchor(anchor1);
      }).toThrowErrorMatchingInlineSnapshot(`"Anchor already exists!"`);
    });

    it('should create dependency between overlay and anchor parents', async () => {
      const {
        app: [app],
      } = TestModels.create({ app: ['test'] });
      const anchor1 = new TestAnchor('anchor-1', {}, app);
      app.addAnchor(anchor1);

      const { '@octo/test-overlay=overlay-1': overlay1 } = await TestOverlays.createTestOverlays([
        { anchors: [anchor1], context: '@octo/test-overlay=overlay-1' },
      ]);

      // App to Overlay dependency.
      expect(app.getSiblings()['test-overlay'].map((d) => d.synth())).toMatchInlineSnapshot(`
       [
         {
           "behaviors": [
             {
               "forAction": "delete",
               "onAction": "delete",
               "onField": "name",
               "toField": "overlayId",
             },
           ],
           "from": "app=test",
           "relationship": undefined,
           "to": "@octo/test-overlay=overlay-1",
         },
       ]
      `);

      // Overlay to App dependency.
      expect(overlay1.getDependencies().map((d) => d.synth())).toMatchInlineSnapshot(`
       [
         {
           "behaviors": [
             {
               "forAction": "add",
               "onAction": "add",
               "onField": "overlayId",
               "toField": "name",
             },
             {
               "forAction": "update",
               "onAction": "add",
               "onField": "overlayId",
               "toField": "name",
             },
           ],
           "from": "@octo/test-overlay=overlay-1",
           "relationship": undefined,
           "to": "app=test",
         },
       ]
      `);
    });
  });

  describe('diff()', () => {
    it('should produce an add diff for an anchor', async () => {
      const {
        app: [app],
      } = TestModels.create({ app: ['test'] });
      const anchor1 = new TestAnchor('anchor-1', {}, app);
      app.addAnchor(anchor1);

      const { '@octo/test-overlay=overlay-1': overlay1 } = await TestOverlays.createTestOverlays([
        { anchors: [anchor1], context: '@octo/test-overlay=overlay-1' },
      ]);

      const diffs = await overlay1.diff();
      expect(diffs).toMatchInlineSnapshot(`
       [
         {
           "action": "add",
           "field": "anchor",
           "node": "@octo/test-overlay=overlay-1",
           "value": "anchorId=anchor-1",
         },
       ]
      `);
    });

    it('should not produce any diff for properties', async () => {
      const { '@octo/test-overlay=overlay-1': overlay1 } = await TestOverlays.createTestOverlays([
        { anchors: [], context: '@octo/test-overlay=overlay-1' },
      ]);
      overlay1.properties.key1 = 'value1';

      const diffs = await overlay1.diff();
      expect(diffs).toMatchInlineSnapshot(`[]`);
    });
  });

  describe('getAnchor()', () => {
    it('should return an anchor', async () => {
      const {
        app: [app],
      } = TestModels.create({ app: ['test'] });
      const anchor1 = new TestAnchor('anchor-1', {}, app);
      app.addAnchor(anchor1);

      const { '@octo/test-overlay=overlay-1': overlay1 } = await TestOverlays.createTestOverlays([
        { anchors: [anchor1], context: '@octo/test-overlay=overlay-1' },
      ]);
      expect(overlay1.getAnchor('anchor-1', app)).toBe(anchor1);
    });
  });

  describe('getAnchorIndex()', () => {
    it('should return the anchor index', async () => {
      const {
        app: [app],
      } = TestModels.create({ app: ['test'] });
      const anchor1 = new TestAnchor('anchor-1', {}, app);
      app.addAnchor(anchor1);

      const { '@octo/test-overlay=overlay-1': overlay1 } = await TestOverlays.createTestOverlays([
        { anchors: [anchor1], context: '@octo/test-overlay=overlay-1' },
      ]);
      expect(overlay1.getAnchorIndex('anchor-1', app)).toBeGreaterThan(-1);
    });
  });

  describe('removeAnchor()', () => {
    it('should not remove an anchor that is not in the overlay', async () => {
      const {
        app: [app],
      } = TestModels.create({ app: ['test1'] });
      const anchor1 = new TestAnchor('anchor-1', {}, app);
      app.addAnchor(anchor1);
      const anchor2 = new TestAnchor('anchor-2', {}, app);
      app.addAnchor(anchor2);

      const { '@octo/test-overlay=overlay-1': overlay1 } = await TestOverlays.createTestOverlays([
        { anchors: [anchor1], context: '@octo/test-overlay=overlay-1' },
      ]);

      expect(overlay1.getAnchors().length).toBe(1);

      overlay1.removeAnchor(anchor2);

      expect(overlay1.getAnchors().length).toBe(1);
    });

    it('should remove dependency between overlay and anchor parents', async () => {
      const {
        app: [app],
      } = TestModels.create({ app: ['test1'] });
      const anchor1 = new TestAnchor('anchor-1', {}, app);
      app.addAnchor(anchor1);

      const { '@octo/test-overlay=overlay-1': overlay1 } = await TestOverlays.createTestOverlays([
        { anchors: [anchor1], context: '@octo/test-overlay=overlay-1' },
      ]);

      expect(app.getSiblings()['test-overlay'].length).toBe(1);
      expect(overlay1.getSiblings()['app'].length).toBe(1);

      overlay1.removeAnchor(anchor1);

      expect(app.getSiblings()['test-overlay']).toBeUndefined();
      expect(overlay1.getSiblings()['app']).toBeUndefined();
    });

    it('should keep the dependency with parent while another anchor shares that parent', async () => {
      const {
        app: [app],
      } = TestModels.create({ account: ['aws,account'], app: ['test'] });
      const anchor1 = new TestAnchor('anchor-1', {}, app);
      app.addAnchor(anchor1);
      const anchor2 = new TestAnchor('anchor-2', {}, app);
      app.addAnchor(anchor2);

      const { '@octo/test-overlay=overlay-1': overlay1 } = await TestOverlays.createTestOverlays([
        { anchors: [anchor1, anchor2], context: '@octo/test-overlay=overlay-1' },
      ]);

      expect(app.getSiblings()['test-overlay'].length).toBe(1);
      expect(overlay1.getSiblings()['app'].length).toBe(1);

      overlay1.removeAnchor(anchor1);

      expect(app.getSiblings()['test-overlay'].length).toBe(1);
      expect(overlay1.getSiblings()['app'].length).toBe(1);

      overlay1.removeAnchor(anchor2);

      expect(app.getSiblings()['test-overlay']).toBeUndefined();
      expect(overlay1.getSiblings()['app']).toBeUndefined();
    });
  });

  describe('removeAllAnchors()', () => {
    it('should remove all anchors with parent dependencies', async () => {
      const {
        app: [app],
      } = TestModels.create({ account: ['aws,account'], app: ['test'] });
      const anchor1 = new TestAnchor('anchor-1', {}, app);
      app.addAnchor(anchor1);
      const anchor2 = new TestAnchor('anchor-2', {}, app);
      app.addAnchor(anchor2);

      const { '@octo/test-overlay=overlay-1': overlay1 } = await TestOverlays.createTestOverlays([
        { anchors: [anchor1, anchor2], context: '@octo/test-overlay=overlay-1' },
      ]);

      expect(app.getSiblings()['test-overlay'].length).toBe(1);
      expect(overlay1.getSiblings()['app'].length).toBe(1);

      overlay1.removeAllAnchors();

      expect(app.getSiblings()['test-overlay']).toBeUndefined();
      expect(overlay1.getSiblings()['app']).toBeUndefined();
    });
  });

  describe('synth()', () => {
    it('should be able to synth an empty overlay', async () => {
      const { '@octo/test-overlay=overlay-1': overlay1 } = await TestOverlays.createTestOverlays([
        { anchors: [], context: '@octo/test-overlay=overlay-1' },
      ]);

      expect(overlay1.synth()).toMatchInlineSnapshot(`
       {
         "anchors": [],
         "identity": {
           "kind": "@octo/test-overlay",
           "label": "overlay-1",
           "parents": [],
         },
         "overlayId": "overlay-1",
         "properties": {},
       }
      `);
    });

    it('should be able to synth with anchors', async () => {
      const {
        app: [app],
      } = TestModels.create({ account: ['aws,account'], app: ['test'] });
      const anchor1 = new TestAnchor('anchor-1', {}, app);
      app.addAnchor(anchor1);
      const anchor2 = new TestAnchor('anchor-2', {}, app);
      app.addAnchor(anchor2);

      const { '@octo/test-overlay=overlay-1': overlay1 } = await TestOverlays.createTestOverlays([
        { anchors: [anchor1, anchor2], context: '@octo/test-overlay=overlay-1' },
      ]);
      overlay1.properties['key1'] = 'value1';

      expect(overlay1.synth()).toMatchInlineSnapshot(`
       {
         "anchors": [
           {
             "anchorId": "anchor-1",
             "parent": {
               "context": "app=test",
               "type": "model",
             },
             "properties": {},
           },
           {
             "anchorId": "anchor-2",
             "parent": {
               "context": "app=test",
               "type": "model",
             },
             "properties": {},
           },
         ],
         "identity": {
           "kind": "@octo/test-overlay",
           "label": "overlay-1",
           "parents": [],
         },
         "overlayId": "overlay-1",
         "properties": {
           "key1": "value1",
         },
       }
      `);
    });
  });

  describe('unSynth', () => {
    it('should throw error while unSynth if anchor not found', async () => {
      const {
        app: [app],
      } = TestModels.create({ account: ['aws,account'], app: ['test'] });
      const anchor1 = new TestAnchor('anchor-1', {}, app);
      app.addAnchor(anchor1);
      const anchor2 = new TestAnchor('anchor-2', {}, app);
      app.addAnchor(anchor2);

      const { '@octo/test-overlay=overlay-1': overlay1 } = await TestOverlays.createTestOverlays([
        { anchors: [anchor1, anchor2], context: '@octo/test-overlay=overlay-1' },
      ]);
      overlay1.properties['key1'] = 'value1';

      const overlaySynth = overlay1.synth();

      const deReferenceContext = async (): Promise<App> => {
        const app = new App('test');
        app.addAnchor(anchor1);
        // Not adding anchor2, so overlay unSynth() can throw error.
        return app;
      };

      await expect(async () => {
        await AOverlay.unSynth(TestOverlay, overlaySynth, deReferenceContext);
      }).rejects.toThrowErrorMatchingInlineSnapshot(`"Cannot find anchor while restoring overlay!"`);
    });

    it('should be able to unSynth with anchors', async () => {
      const {
        app: [app],
      } = TestModels.create({ account: ['aws,account'], app: ['test'] });
      const anchor1 = new TestAnchor('anchor-1', {}, app);
      app.addAnchor(anchor1);
      const anchor2 = new TestAnchor('anchor-2', {}, app);
      app.addAnchor(anchor2);

      const { '@octo/test-overlay=overlay-1': overlay1 } = await TestOverlays.createTestOverlays([
        { anchors: [anchor1, anchor2], context: '@octo/test-overlay=overlay-1' },
      ]);
      overlay1.properties['key1'] = 'value1';

      const overlaySynth = overlay1.synth();

      const deReferenceContext = async (): Promise<App> => {
        const app = new App('test');
        app.addAnchor(anchor1);
        app.addAnchor(anchor2);
        return app;
      };
      const overlayUnSynth = await AOverlay.unSynth(TestOverlay, overlaySynth, deReferenceContext);

      expect(overlayUnSynth.synth()).toEqual(overlaySynth);
    });
  });
});
