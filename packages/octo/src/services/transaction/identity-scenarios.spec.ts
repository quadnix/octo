import { jest } from '@jest/globals';
import type { UnknownModel, UnknownResource } from '../../app.type.js';
import { Resource } from '../../decorators/resource.decorator.js';
import { Container } from '../../functions/container/container.js';
import { Account } from '../../models/account/account.model.js';
import { AccountType } from '../../models/account/account.schema.js';
import { App } from '../../models/app/app.model.js';
import { Deployment } from '../../models/deployment/deployment.model.js';
import { Environment } from '../../models/environment/environment.model.js';
import { Execution } from '../../models/execution/execution.model.js';
import { Region } from '../../models/region/region.model.js';
import { Server } from '../../models/server/server.model.js';
import { Subnet } from '../../models/subnet/subnet.model.js';
import { AResource } from '../../resources/resource.abstract.js';
import { BaseResourceSchema } from '../../resources/resource.schema.js';
import { ATerraformResource } from '../../resources/terraform-resource.abstract.js';
import { IdentityUtility } from '../../utilities/identity/identity.utility.js';
import { TestModes } from '../../utilities/test-helpers/test-modes.js';
import { type TerraformModuleScope, TerraformService } from '../terraform/terraform.service.js';

/**
 * A terraform resource each scenario builds, named in `what` for the assertions. `what` is no part of
 * its identity.
 */
abstract class AScenarioResource extends ATerraformResource<BaseResourceSchema, AScenarioResource> {
  constructor(properties: BaseResourceSchema['properties'], parents: UnknownResource[] = []) {
    super(properties, parents);
  }

  override async toHCL(terraform: TerraformModuleScope): Promise<void> {
    terraform
      .addOctoTerraformResource(this as AScenarioResource)
      .addTerraformResource('test_scenario', this.resourceId);
  }
}
const provider = { accountId: 'accountId', regionId: 'regionId' };
class VpcResource extends AScenarioResource {}
Resource<VpcResource>('@octo', 'scenario-vpc', BaseResourceSchema, { provider })(VpcResource);
class SubnetResource extends AScenarioResource {}
Resource<SubnetResource>('@octo', 'scenario-subnet', BaseResourceSchema, { provider })(SubnetResource);
class ListenerResource extends AScenarioResource {}
Resource<ListenerResource>('@octo', 'scenario-listener', BaseResourceSchema, { provider, uniqueBy: ['port'] })(
  ListenerResource,
);
class CertificateResource extends AScenarioResource {}
Resource<CertificateResource>('@octo', 'scenario-certificate', BaseResourceSchema, {
  provider,
  uniqueBy: ['aliases[]'],
})(CertificateResource);
class LogGroupResource extends AScenarioResource {}
Resource<LogGroupResource>('@octo', 'scenario-log-group', BaseResourceSchema, { provider, uniqueBy: ['name'] })(
  LogGroupResource,
);
class TaskResource extends AScenarioResource {}
Resource<TaskResource>('@octo', 'scenario-task', BaseResourceSchema)(TaskResource);
class TargetGroupResource extends AScenarioResource {}
Resource<TargetGroupResource>('@octo', 'scenario-target-group', BaseResourceSchema, {
  uniqueBy: [{ parent: 'scenario-task' }],
})(TargetGroupResource);

/**
 * What the user declares: an app in an account, with regions, each in an AWS region and holding subnets.
 */
type Declaration = {
  accountId?: string;
  aliases?: string[];
  app?: string;
  executions?: boolean;
  listenerPorts?: number[];
  logGroupName?: string;
  regions: { [regionName: string]: { awsRegionId: string; subnets: string[] } };
};

describe('Identity Scenarios UT', () => {
  let testModes: TestModes;

  beforeEach(async () => {
    testModes = await TestModes.create();
    testModes.registerTerraformConfig({ providers: { aws: { source: 'hashicorp/aws' } } });
    for (const accountId of ['123456789012', '999999999999']) {
      for (const regionId of ['eu-west-1', 'us-east-1', 'us-west-2']) {
        testModes.registerTerraformProvider('aws', accountId, regionId);
      }
    }
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await testModes.teardown();
  });

  /**
   * Builds the models of a declaration, and the resources the model actions of each would create.
   */
  async function build(declaration: Declaration): Promise<UnknownResource[]> {
    const {
      accountId = '123456789012',
      aliases,
      app: appName = 'shop',
      executions = false,
      listenerPorts = [],
      logGroupName,
    } = declaration;
    const app = new App(appName);
    const account = new Account(AccountType.AWS, accountId);
    app.addAccount(account);
    const server = new Server('backend');
    app.addServer(server);
    const deployment = new Deployment('v1');
    server.addDeployment(deployment);

    const inScope = (node: UnknownModel, construct: () => UnknownResource): Promise<UnknownResource> =>
      AResource.runInScope(IdentityUtility.ofNode(node), async () => construct());

    const resources: UnknownResource[] = [];
    for (const [regionName, { awsRegionId, subnets }] of Object.entries(declaration.regions)) {
      const region = new Region(regionName);
      account.addRegion(region);
      const location = { accountId, regionId: awsRegionId };
      resources.push(await inScope(region, () => new VpcResource({ ...location, what: `vpc of ${regionName}` })));
      for (const port of listenerPorts) {
        resources.push(
          await inScope(region, () => new ListenerResource({ ...location, port, what: `listener ${port}` })),
        );
      }
      if (aliases) {
        resources.push(
          await inScope(region, () => new CertificateResource({ ...location, aliases, what: 'certificate' })),
        );
      }

      const environment = new Environment('qa');
      region.addEnvironment(environment);
      const tasks: UnknownResource[] = [];
      for (const subnetName of subnets) {
        const subnet = new Subnet(subnetName);
        region.addSubnet(subnet);
        resources.push(await inScope(subnet, () => new SubnetResource({ ...location, what: `subnet ${subnetName}` })));
        if (logGroupName) {
          resources.push(
            await inScope(
              subnet,
              () => new LogGroupResource({ ...location, name: logGroupName, what: `log group of ${subnetName}` }),
            ),
          );
        }
        if (executions) {
          const execution = new Execution(deployment, environment, subnet);
          tasks.push(await inScope(execution, () => new TaskResource({ what: `task in ${subnetName}` })));
        }
      }
      resources.push(...tasks);
      for (const task of tasks) {
        resources.push(
          await inScope(
            region,
            () => new TargetGroupResource({ what: `target group of ${task.properties['what']}` }, [task]),
          ),
        );
      }
    }
    return resources;
  }

  /**
   * Commits the first declaration, generates the second, and returns each move by the `what` of either
   * side, sorted.
   */
  async function moves(before: Declaration, after: Declaration): Promise<string[]> {
    const {
      app: [app],
    } = await testModes['testModuleContainer'].createTestModels('app-module', { app: ['test-app'] });
    const oldResources = await build(before);
    for (const resource of oldResources) {
      await testModes.addResource('module-1', resource);
    }
    testModes.writeTfState('module-1', {});
    await testModes.generate(app as App, { outputDir: testModes.outputDir });
    await testModes.commit(app as App, { outputs: testModes.outputs });

    const newResources = await build(after);
    for (const resource of newResources) {
      await testModes.addResource('module-1', resource);
    }
    await testModes.generate(app as App, { outputDir: testModes.outputDir });

    const terraformService = await Container.getInstance().get(TerraformService);
    const what = (resources: UnknownResource[], resourceId: string): unknown =>
      resources.find((r) => r.resourceId === resourceId)!.properties['what'];
    return terraformService
      .getMoves()
      .map(({ fromResourceId, toResourceId }) => {
        const from = what(oldResources, fromResourceId);
        const to = what(newResources, toResourceId);
        return from === to ? `${from}` : `${from} -> ${to}`;
      })
      .sort();
  }

  const oneRegion: Declaration = { regions: { prod: { awsRegionId: 'us-east-1', subnets: ['private', 'public'] } } };
  const everythingInOneRegion = ['subnet private', 'subnet public', 'vpc of prod'];

  it('should move every resource when the app is renamed', async () => {
    expect(await moves(oneRegion, { ...oneRegion, app: 'store' })).toEqual(everythingInOneRegion);
  });

  it('should move everything under a renamed region', async () => {
    expect(
      await moves(oneRegion, { regions: { production: { awsRegionId: 'us-east-1', subnets: ['private', 'public'] } } }),
    ).toEqual(['subnet private', 'subnet public', 'vpc of prod -> vpc of production']);
  });

  it('should move everything when the app and a region are renamed together', async () => {
    expect(
      await moves(oneRegion, {
        app: 'store',
        regions: { production: { awsRegionId: 'us-east-1', subnets: ['private', 'public'] } },
      }),
    ).toEqual(['subnet private', 'subnet public', 'vpc of prod -> vpc of production']);
  });

  it('should move the resources of one renamed subnet', async () => {
    expect(
      await moves(oneRegion, { regions: { prod: { awsRegionId: 'us-east-1', subnets: ['private', 'internal'] } } }),
    ).toEqual(['subnet public -> subnet internal']);
  });

  it('should move the rest and delete a deleted subnet when its region is renamed', async () => {
    expect(
      await moves(oneRegion, { regions: { production: { awsRegionId: 'us-east-1', subnets: ['private'] } } }),
    ).toEqual(['subnet private', 'vpc of prod -> vpc of production']);
  });

  it('should delete and add a subnet moved to another existing region', async () => {
    const twoRegions: Declaration = {
      regions: {
        prod: { awsRegionId: 'us-east-1', subnets: ['private', 'public'] },
        staging: { awsRegionId: 'us-east-1', subnets: [] },
      },
    };

    expect(
      await moves(twoRegions, {
        regions: {
          prod: { awsRegionId: 'us-east-1', subnets: ['private'] },
          staging: { awsRegionId: 'us-east-1', subnets: ['public'] },
        },
      }),
    ).toEqual([]);
  });

  it('should refuse two subnets of one region renamed together, naming both', async () => {
    await expect(
      moves(oneRegion, { regions: { prod: { awsRegionId: 'us-east-1', subnets: ['inner', 'outer'] } } }),
    ).rejects.toThrow(
      'Rename one node of a kind at a time: "subnet=private,region=prod,account=123456789012,app=shop", ' +
        '"subnet=public,region=prod,account=123456789012,app=shop" became ' +
        '"subnet=inner,region=prod,account=123456789012,app=shop", ' +
        '"subnet=outer,region=prod,account=123456789012,app=shop"!',
    );
  });

  it('should refuse a region renamed while another is added', async () => {
    await expect(
      moves(oneRegion, {
        regions: {
          production: { awsRegionId: 'us-east-1', subnets: ['private', 'public'] },
          staging: { awsRegionId: 'us-east-1', subnets: [] },
        },
      }),
    ).rejects.toThrow('Rename one node of a kind at a time');
  });

  it('should delete and add when a region moves to another AWS region', async () => {
    expect(
      await moves(oneRegion, { regions: { prod: { awsRegionId: 'eu-west-1', subnets: ['private', 'public'] } } }),
    ).toEqual([]);
  });

  it('should delete and add when the account changes', async () => {
    expect(await moves(oneRegion, { ...oneRegion, accountId: '999999999999' })).toEqual([]);
  });

  it('should delete and add when two regions in different AWS regions swap names', async () => {
    expect(
      await moves(
        {
          regions: {
            east: { awsRegionId: 'us-east-1', subnets: ['private'] },
            west: { awsRegionId: 'us-west-2', subnets: ['private'] },
          },
        },
        {
          regions: {
            east: { awsRegionId: 'us-west-2', subnets: ['private'] },
            west: { awsRegionId: 'us-east-1', subnets: ['private'] },
          },
        },
      ),
    ).toEqual([]);
  });

  it('should keep every id when nothing octo names changes, such as a provider alias', async () => {
    expect(await moves(oneRegion, oneRegion)).toEqual([]);
  });

  it('should move the one listener whose port changed', async () => {
    expect(
      await moves({ ...oneRegion, listenerPorts: [80, 443] }, { ...oneRegion, listenerPorts: [8080, 443] }),
    ).toEqual(['listener 80 -> listener 8080']);
  });

  it('should move every target group made per execution when their region is renamed', async () => {
    expect(
      await moves(
        { ...oneRegion, executions: true },
        { executions: true, regions: { production: { awsRegionId: 'us-east-1', subnets: ['private', 'public'] } } },
      ),
    ).toEqual([
      'subnet private',
      'subnet public',
      'target group of task in private',
      'target group of task in public',
      'task in private',
      'task in public',
      'vpc of prod -> vpc of production',
    ]);
  });

  it('should move a resource deleted while another of its kind is added in its place', async () => {
    expect(
      await moves(
        { regions: { prod: { awsRegionId: 'us-east-1', subnets: ['private'] } } },
        { regions: { prod: { awsRegionId: 'us-east-1', subnets: ['public'] } } },
      ),
    ).toEqual(['subnet private -> subnet public']);
  });
  it('should refuse two log groups of one name in one region, naming both', async () => {
    await expect(moves(oneRegion, { ...oneRegion, logGroupName: 'app' })).rejects.toThrow(
      /\["123456789012","us-east-1","app"\] of accountId, regionId, name is not unique: resource "@octo\/scenario-log-group=scenario-log-group-\w+" of module "module-1" and resource "@octo\/scenario-log-group=scenario-log-group-\w+" of module "module-1" both use it!/,
    );
  });

  it('should move a certificate whose aliases gained one', async () => {
    expect(
      await moves(
        { ...oneRegion, aliases: ['shop.example.com'] },
        { ...oneRegion, aliases: ['shop.example.com', 'www.shop.example.com'] },
      ),
    ).toEqual(['certificate']);
  });

  it('should refuse a second task of one execution, its class being unique by nothing', async () => {
    const app = new App('shop');
    const account = new Account(AccountType.AWS, '123456789012');
    app.addAccount(account);
    const server = new Server('backend');
    app.addServer(server);
    const deployment = new Deployment('v1');
    server.addDeployment(deployment);
    const region = new Region('prod');
    account.addRegion(region);
    const environment = new Environment('qa');
    region.addEnvironment(environment);
    const subnet = new Subnet('private');
    region.addSubnet(subnet);
    const execution = new Execution(deployment, environment, subnet);
    const [first, second] = await AResource.runInScope(IdentityUtility.ofNode(execution), async () => [
      new TaskResource({ what: 'first task' }),
      new TaskResource({ what: 'second task' }),
    ]);

    expect(second.resourceId).toBe(first.resourceId);
    await testModes.addResource('module-1', first);
    await expect(testModes.addResource('module-1', second)).rejects.toThrow('Resource in new already exists!');
  });
});
