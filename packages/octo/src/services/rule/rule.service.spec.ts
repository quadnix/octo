import { jest } from '@jest/globals';
import { Resource } from '../../decorators/resource.decorator.js';
import { RuleViolationError } from '../../errors/index.js';
import { RulesEvaluatedEvent } from '../../events/index.js';
import type { Container } from '../../functions/container/container.js';
import { TestContainer } from '../../functions/container/test-container.js';
import { Schema } from '../../functions/schema/schema.js';
import type { Server } from '../../models/server/server.model.js';
import type { Service } from '../../models/service/service.model.js';
import { SubnetType } from '../../models/subnet/subnet.schema.js';
import { TestModuleContainer } from '../../modules/test-module.container.js';
import { AResource } from '../../resources/resource.abstract.js';
import { BaseResourceSchema } from '../../resources/resource.schema.js';
import { ATerraformResource } from '../../resources/terraform-resource.abstract.js';
import { EventService } from '../event/event.service.js';
import type { TerraformModuleScope } from '../terraform/terraform.service.js';
import { type RuleDefinition, RuleService } from './rule.service.js';

// A resource a rule can name by kind, as only a registered class is in the vocabulary.
class CacheSchema extends BaseResourceSchema {
  override properties = Schema<{ engineVersion: number }>();
}
@Resource<CacheResource>('@test', 'cache', CacheSchema)
class CacheResource extends ATerraformResource<CacheSchema, CacheResource> {
  constructor(resourceId: string, properties: CacheSchema['properties']) {
    AResource.withIdentity(resourceId);
    super(properties, []);
  }

  override async toHCL(terraform: TerraformModuleScope): Promise<void> {
    terraform.addOctoTerraformResource(this as CacheResource).addTerraformResource('test_cache', this.resourceId, {});
  }
}

const databasesInPrivateSubnets: RuleDefinition = {
  assert: "self.parents.subnet.all(s, s.options.subnetType == 'private')",
  name: 'databases-in-private-subnets',
  reason: 'Databases are reached only from inside the VPC.',
  select: "model.service.filter(s, s.serviceId.endsWith('-db'))",
};

describe('RuleService UT', () => {
  let billingDb: Service;
  let catalogCache: CacheResource;
  let container: Container;
  let ordersDb: Service;
  let ruleService: RuleService;
  let sessionsCache: CacheResource;
  let testModuleContainer: TestModuleContainer;
  let worker: Server;

  beforeEach(async () => {
    container = await TestContainer.create({ mocks: [] }, { factoryTimeoutInMs: 500 });
    testModuleContainer = new TestModuleContainer(container);
    await testModuleContainer.initialize();
    ruleService = await container.get(RuleService);

    // A shop: a private and a public subnet, a database in each, two caches and a queue, and two
    // servers, the worker running in staging only.
    const {
      account: [account],
      app: [app],
      region: [region],
    } = await testModuleContainer.createTestModels('app-module', {
      account: ['aws,123456789012'],
      app: ['shop'],
      region: ['us-east-1'],
    });
    const base = { account: [account], app: [app], region: [region] };
    const {
      subnet: [privateSubnet],
    } = await testModuleContainer.createTestModels('private-subnet-module', { ...base, subnet: ['private'] });
    const {
      subnet: [publicSubnet],
    } = await testModuleContainer.createTestModels('public-subnet-module', { ...base, subnet: ['public'] });
    publicSubnet.subnetType = SubnetType.PUBLIC;
    ({
      service: [ordersDb],
    } = await testModuleContainer.createTestModels('orders-db-module', {
      ...base,
      service: [['orders-db', {}, [privateSubnet]]],
    }));
    ({
      service: [billingDb],
    } = await testModuleContainer.createTestModels('billing-db-module', {
      ...base,
      service: [['billing-db', {}, [publicSubnet]]],
    }));

    const {
      environment: [staging],
    } = await testModuleContainer.createTestModels('staging-module', { ...base, environment: ['staging'] });
    const {
      environment: [qa],
    } = await testModuleContainer.createTestModels('qa-module', { ...base, environment: ['qa'] });
    const {
      deployment: [apiDeployment],
    } = await testModuleContainer.createTestModels('api-module', { ...base, deployment: ['v1'], server: ['api'] });
    const workerModels = await testModuleContainer.createTestModels('worker-module', {
      ...base,
      deployment: ['v1'],
      server: ['worker'],
    });
    worker = workerModels.server[0];
    for (const [moduleId, deployment, environment] of [
      ['api-staging-module', apiDeployment, staging],
      ['api-qa-module', apiDeployment, qa],
      ['worker-staging-module', workerModels.deployment[0], staging],
    ] as const) {
      await testModuleContainer.createTestModels(moduleId, {
        deployment: [deployment],
        environment: [environment],
        execution: [':0:0:0'],
        subnet: [privateSubnet],
      });
    }

    sessionsCache = new CacheResource('cache-sessions', { engineVersion: 6 });
    sessionsCache.tags['team'] = 'shop';
    catalogCache = new CacheResource('cache-catalog', { engineVersion: 7 });
    await testModuleContainer.createResources('sessions-cache-module', [sessionsCache]);
    await testModuleContainer.createResources('catalog-cache-module', [catalogCache]);
    await testModuleContainer.createTestResources('queue-module', [
      { resourceContext: '@octo/test-queue=queue-orders', tags: { team: 'shop' } },
    ]);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await testModuleContainer.reset();
    await TestContainer.reset();
  });

  describe('assertResults()', () => {
    it('should throw error naming each node no exception covers', async () => {
      ruleService.register([databasesInPrivateSubnets]);
      const results = await ruleService.evaluate();

      let error: unknown;
      try {
        ruleService.assertResults(results);
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(RuleViolationError);
      expect((error as RuleViolationError).violations).toEqual([
        {
          moduleId: 'billing-db-module',
          node: billingDb.getContext(),
          reason: 'Databases are reached only from inside the VPC.',
          rule: 'databases-in-private-subnets',
        },
      ]);
    });

    it('should refuse nothing when every violation is let through by exception', async () => {
      ruleService.register([
        { ...databasesInPrivateSubnets, exceptions: [{ node: billingDb.getContext(), reason: 'Moves in Q3.' }] },
      ]);
      const results = await ruleService.evaluate();

      expect(() => ruleService.assertResults(results)).not.toThrow();
    });
  });

  describe('evaluate()', () => {
    it('should throw error when an assert cannot be evaluated on a selected node', async () => {
      ruleService.register([
        {
          assert: 'self.properties.engineVersin >= 7',
          name: 'cache-engine-7',
          reason: 'Engine 6 is out of support.',
          select: 'resource.cache',
        },
      ]);

      await expect(ruleService.evaluate()).rejects.toThrow(
        `Rule "cache-engine-7" assert cannot be evaluated on "${sessionsCache.getContext()}"! No such key: engineVersin`,
      );
    });

    it('should throw error when an assert returns no bool on a selected node', async () => {
      ruleService.register([
        {
          assert: 'self.properties.engineVersion',
          name: 'cache-engine-7',
          reason: 'Engine 6 is out of support.',
          select: 'resource.cache',
        },
      ]);

      await expect(ruleService.evaluate()).rejects.toThrow(
        `Rule "cache-engine-7" assert must return a bool on "${sessionsCache.getContext()}", not "number"!`,
      );
    });

    it('should emit nothing for an app with no rules', async () => {
      const emit = jest.spyOn(await container.get(EventService), 'emit');

      expect(await ruleService.evaluate()).toEqual([]);
      expect(emit).not.toHaveBeenCalled();
    });

    it('should emit what each rule found', async () => {
      const emit = jest.spyOn(await container.get(EventService), 'emit');
      ruleService.register([databasesInPrivateSubnets]);

      const results = await ruleService.evaluate();

      expect(emit).toHaveBeenCalledTimes(1);
      expect((emit.mock.calls[0][0] as RulesEvaluatedEvent).payload).toEqual({ results });
    });

    it('should hold a database service only in private subnets', async () => {
      ruleService.register([databasesInPrivateSubnets]);

      expect(await ruleService.evaluate()).toEqual([
        {
          name: 'databases-in-private-subnets',
          reason: 'Databases are reached only from inside the VPC.',
          selected: 2,
          staleExceptions: [],
          subject: 'node',
          unmatchedExceptions: [],
          violations: [{ moduleId: 'billing-db-module', node: billingDb.getContext() }],
        },
      ]);
    });

    it("should hold a cache's engine version at 7 or above", async () => {
      ruleService.register([
        {
          assert: 'self.properties.engineVersion >= 7',
          name: 'cache-engine-7',
          reason: 'Engine 6 is out of support.',
          select: 'resource.cache',
        },
      ]);

      expect(await ruleService.evaluate()).toEqual([
        {
          name: 'cache-engine-7',
          reason: 'Engine 6 is out of support.',
          selected: 2,
          staleExceptions: [],
          subject: 'node',
          unmatchedExceptions: [],
          violations: [{ moduleId: 'sessions-cache-module', node: sessionsCache.getContext() }],
        },
      ]);
    });

    it('should report a module for a rule selecting modules', async () => {
      ruleService.register([
        {
          assert: "self.moduleId.endsWith('-module')",
          name: 'module-ids-end-in-module',
          reason: 'A module id says what it is.',
          select: 'modules',
        },
      ]);

      const results = await ruleService.evaluate();

      expect(results.map((r) => r.subject)).toEqual(['module']);
    });

    it('should hold a team tag on every resource, of a kind a rule can name or not', async () => {
      ruleService.register([
        {
          assert: "'team' in self.tags",
          name: 'team-tag',
          reason: 'Every bill names a team.',
          select: 'resources',
        },
      ]);

      expect(await ruleService.evaluate()).toEqual([
        {
          name: 'team-tag',
          reason: 'Every bill names a team.',
          selected: 3,
          staleExceptions: [],
          subject: 'node',
          unmatchedExceptions: [],
          violations: [{ moduleId: 'catalog-cache-module', node: catalogCache.getContext() }],
        },
      ]);
    });

    it('should hold a team tag on every resource of a kind a filter chooses', async () => {
      ruleService.register([
        {
          assert: "'team' in self.tags",
          name: 'cache-team-tag',
          reason: 'Every cache bill names a team.',
          select: "resources.filter(r, r.kind == 'cache')",
        },
      ]);

      expect(await ruleService.evaluate()).toEqual([
        {
          name: 'cache-team-tag',
          reason: 'Every cache bill names a team.',
          selected: 2,
          staleExceptions: [],
          subject: 'node',
          unmatchedExceptions: [],
          violations: [{ moduleId: 'catalog-cache-module', node: catalogCache.getContext() }],
        },
      ]);
    });

    it('should hold every server running in staging also running in qa', async () => {
      const runsIn = (environmentName: string): string =>
        `d.children.execution.exists(e, e.parents.environment.exists(n, n.environmentName == '${environmentName}'))`;
      ruleService.register([
        {
          assert: `self.children.deployment.exists(d, ${runsIn('qa')})`,
          name: 'staging-means-qa',
          reason: 'Nothing reaches staging without QA.',
          select: `model.server.filter(s, s.children.deployment.exists(d, ${runsIn('staging')}))`,
        },
      ]);

      expect(await ruleService.evaluate()).toEqual([
        {
          name: 'staging-means-qa',
          reason: 'Nothing reaches staging without QA.',
          selected: 2,
          staleExceptions: [],
          subject: 'node',
          unmatchedExceptions: [],
          violations: [{ moduleId: 'worker-module', node: worker.getContext() }],
        },
      ]);
    });

    it('should let a violation through by exception, and report an exception on a complying node stale', async () => {
      ruleService.register([
        {
          ...databasesInPrivateSubnets,
          exceptions: [
            { node: billingDb.getContext(), reason: 'Billing moves to the private subnet in Q3.' },
            { node: ordersDb.getContext(), reason: 'Orders was public once.' },
          ],
        },
      ]);

      expect(await ruleService.evaluate()).toEqual([
        {
          name: 'databases-in-private-subnets',
          reason: 'Databases are reached only from inside the VPC.',
          selected: 2,
          staleExceptions: [{ node: ordersDb.getContext(), reason: 'Orders was public once.' }],
          subject: 'node',
          unmatchedExceptions: [],
          violations: [
            { exception: billingDb.getContext(), moduleId: 'billing-db-module', node: billingDb.getContext() },
          ],
        },
      ]);
    });

    it('should let nothing through by an exception naming the module of a selected node, and report it unmatched', async () => {
      ruleService.register([
        { ...databasesInPrivateSubnets, exceptions: [{ node: 'billing-db-module', reason: 'Moves in Q3.' }] },
      ]);

      expect(await ruleService.evaluate()).toEqual([
        {
          name: 'databases-in-private-subnets',
          reason: 'Databases are reached only from inside the VPC.',
          selected: 2,
          staleExceptions: [],
          subject: 'node',
          unmatchedExceptions: [{ node: 'billing-db-module', reason: 'Moves in Q3.' }],
          violations: [{ moduleId: 'billing-db-module', node: billingDb.getContext() }],
        },
      ]);
    });

    it('should report a rule selecting nothing', async () => {
      ruleService.register([
        {
          assert: "self.label == 'cloudfront'",
          name: 'gateways-are-cdns',
          reason: 'A gateway is a CDN here.',
          select: "model.service.filter(s, s.type == 'gateway')",
        },
      ]);

      expect(await ruleService.evaluate()).toEqual([
        {
          name: 'gateways-are-cdns',
          reason: 'A gateway is a CDN here.',
          selected: 0,
          staleExceptions: [],
          subject: 'node',
          unmatchedExceptions: [],
          violations: [],
        },
      ]);
    });
  });

  describe('register()', () => {
    it('should throw error when a field is misspelled', () => {
      expect(() =>
        ruleService.register([
          { ...databasesInPrivateSubnets, select: "model.service.filter(s, s.serviceI.endsWith('-db'))" },
        ]),
      ).toThrow('Rule "databases-in-private-subnets" select is invalid! No such key: serviceI');
    });

    it('should throw error when a kind is unknown', () => {
      expect(() => ruleService.register([{ ...databasesInPrivateSubnets, select: 'model.servce' }])).toThrow(
        'Rule "databases-in-private-subnets" select is invalid! No such key: servce',
      );
    });

    it('should throw error when a relationship is unknown', () => {
      expect(() =>
        ruleService.register([
          { ...databasesInPrivateSubnets, assert: "self.parent.subnet.all(s, s.options.subnetType == 'private')" },
        ]),
      ).toThrow('Rule "databases-in-private-subnets" assert is invalid! No such key: parent');
    });

    it('should throw error when a select returns no list of nodes', () => {
      expect(() =>
        ruleService.register([{ ...databasesInPrivateSubnets, select: 'model.service.map(s, s.label)' }]),
      ).toThrow('Rule "databases-in-private-subnets" select must return a list of modules or nodes, not "list"!');
    });

    it('should throw error when a rule has an unknown key', () => {
      expect(() => ruleService.register([{ ...databasesInPrivateSubnets, exception: [] } as RuleDefinition])).toThrow(
        'Rule "databases-in-private-subnets" has an unknown key "exception"!',
      );
    });

    it('should throw error when an exception has no reason', () => {
      expect(() =>
        ruleService.register([
          { ...databasesInPrivateSubnets, exceptions: [{ node: 'billing-db-module' }] } as RuleDefinition,
        ]),
      ).toThrow('Rule "databases-in-private-subnets" exceptions must each be a "node" and its "reason"!');
    });

    it('should throw error when a rule runs at a stage octo does not run rules at', () => {
      expect(() =>
        ruleService.register([{ ...databasesInPrivateSubnets, stage: 'deployed' } as unknown as RuleDefinition]),
      ).toThrow('Rule "databases-in-private-subnets" stage "deployed" is not supported!');
    });

    it('should throw error when two rules share a name', () => {
      expect(() => ruleService.register([databasesInPrivateSubnets, databasesInPrivateSubnets])).toThrow(
        'Rule "databases-in-private-subnets" is defined twice!',
      );
    });

    it('should register a rule running at generate', () => {
      expect(() => ruleService.register([{ ...databasesInPrivateSubnets, stage: 'generate' }])).not.toThrow();
    });
  });
});
