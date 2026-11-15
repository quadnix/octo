import type { UnknownModel } from '../src/app.type.js';
import { TestModels } from '../src/utilities/test-helpers/test-models.js';

describe('App E2E Test', () => {
  it('should generate app diff', async () => {
    // Create an initial state of the app.
    const {
      app: [app],
      environment: [environment],
    } = TestModels.create({
      account: ['aws,account'],
      app: ['test-app'],
      deployment: ['v1'],
      environment: ['qa'],
      execution: [':0:0:0'],
      filesystem: ['filesystem'],
      image: ['image'],
      pipeline: ['pipeline'],
      region: ['region'],
      server: ['backend'],
      subnet: ['public'],
    });
    environment.environmentVariables.set('env', 'QA');
    await TestModels.attributeToModule(app.getBoundaryMembers() as UnknownModel[]);

    await TestModels.commit(app);

    const diffs = await app.diff();
    expect(diffs).toMatchSnapshot();
  });
});
