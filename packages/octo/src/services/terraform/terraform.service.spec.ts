import { join } from 'node:path';
import { TestResources } from '../../utilities/test-helpers/test-resources.js';
import { TerraformService } from './terraform.service.js';

const TestExternalResource = TestResources.createResource('test-resource').setClassName('TestResource');
const TestTerraformResource = TestResources.createTerraformResource('test-tf-resource');
const TestProviderTerraformResource = TestResources.createTerraformResource('test-tf-resource', {
  provider: { accountId: 'accountId', regionId: 'regionId' },
});

describe('TerraformService UT', () => {
  let service: TerraformService;

  beforeEach(() => {
    service = new TerraformService('octo', 2);
  });

  // ── Stage 1: Global setup ─────────────────────────────────────────────────

  describe('addImportedResource()', () => {
    it('should throw when a reference names a response the imported resource does not hold', () => {
      service.addImportedResource('function-1', { FunctionName: 'commons-billing' });

      const scope = service.scope('m1');
      const permission = new TestTerraformResource('permission-1', {});
      scope.addOctoTerraformResource(permission).addTerraformResource('aws_lambda_permission', 'permission-1', {
        function_name: scope.getRef(new TestTerraformResource('function-1', {}), 'Arn'),
      });

      expect(() => service.renderAllModules()).toThrow('Imported resource "function-1" has no response "Arn"!');
    });

    it('should render a reference to an imported resource as the value its app committed', () => {
      service.addImportedResource('function-1', { FunctionName: 'commons-billing' });

      const scope = service.scope('m1');
      const permission = new TestTerraformResource('permission-1', {});
      scope.addOctoTerraformResource(permission).addTerraformResource('aws_lambda_permission', 'permission-1', {
        function_name: scope.getRef(new TestTerraformResource('function-1', {}), 'FunctionName'),
      });

      const files = service.renderAllModules();
      expect([...files.keys()]).toEqual(['m1']);
      expect(files.get('m1')!.mainTf).toContain('function_name = "commons-billing"');
      expect(files.get('m1')!.terragruntHcl).not.toContain('dependency');
    });

    it('should pass an imported parent of an external resource its committed values as inputs', () => {
      service.addImportedResource('vpc-1', { VpcId: 'vpc-0real' });

      const internetGateway = new TestExternalResource('igw-1', {}, [new TestTerraformResource('vpc-1', {})]);
      service.scope('igw-module').addOctoTerraformExternalResource(internetGateway);

      const files = service.renderAllModules();
      expect(files.get('igw-module')!.mainTf).toContain('"vpc-0real"');
      expect(files.get('igw-module')!.terragruntHcl).not.toContain('dependency');
    });

    it('should order nothing on an imported explicit parent', () => {
      service.addImportedResource('function-1', { FunctionName: 'commons-billing' });

      const scope = service.scope('m1');
      const permission = new TestTerraformResource('permission-1', {});
      scope
        .addOctoTerraformResource(permission, { explicitParents: [new TestTerraformResource('function-1', {})] })
        .addTerraformResource('aws_lambda_permission', 'permission-1', {});

      const files = service.renderAllModules();
      expect(files.get('m1')!.mainTf).not.toContain('depends_on');
      expect(files.get('m1')!.terragruntHcl).not.toContain('dependency');
    });
  });

  describe('addTerraformConfig()', () => {
    it('should use the default required_version when addTerraformConfig is never called', () => {
      const scope = service.scope('m1');
      const bucket = new TestTerraformResource('bucket-1', {});
      scope.addOctoTerraformResource(bucket).addTerraformResource('aws_s3_bucket', 'bucket-1', {});

      expect(service.renderAllModules().get('m1')!.mainTf).toContain('required_version = ">= 1.6.0"');
    });

    it('should use a custom minimum terraform version in the config block', () => {
      service.addTerraformConfig({ minTerraformVersion: '1.9.0', providers: { aws: { source: 'hashicorp/aws' } } });
      service.addTerraformProvider('aws', '111111111', 'us-east-1');

      const scope = service.scope('m1');
      const vpc = new TestProviderTerraformResource('vpc-1', { accountId: '111111111', regionId: 'us-east-1' });
      scope.addOctoTerraformResource(vpc).addTerraformResource('aws_vpc', 'vpc-1', {});

      expect(service.renderAllModules().get('m1')!.mainTf).toContain('required_version = ">= 1.9.0"');
    });

    it('should merge required_providers from successive addTerraformConfig calls', () => {
      service.addTerraformConfig({ providers: { aws: { minVersion: '5.0', source: 'hashicorp/aws' } } });
      service.addTerraformConfig({ providers: { aws: { minVersion: '6.0', source: 'hashicorp/aws' } } });
      service.addTerraformProvider('aws', '111111111', 'us-east-1');

      const scope = service.scope('m1');
      const vpc = new TestProviderTerraformResource('vpc-1', { accountId: '111111111', regionId: 'us-east-1' });
      scope.addOctoTerraformResource(vpc).addTerraformResource('aws_vpc', 'vpc-1', {});

      const mainTf = service.renderAllModules().get('m1')!.mainTf;
      expect(mainTf).toContain('version = ">= 6.0"');
      expect(mainTf).not.toContain('>= 5.0');
    });
  });

  describe('addTerraformProvider()', () => {
    it('should register a provider block with alias and region', () => {
      service.addTerraformConfig({ providers: { aws: { source: 'hashicorp/aws' } } });
      service.addTerraformProvider('aws', '111111111', 'us-east-1');

      const scope = service.scope('m1');
      const vpc = new TestProviderTerraformResource('vpc-1', { accountId: '111111111', regionId: 'us-east-1' });
      scope.addOctoTerraformResource(vpc).addTerraformResource('aws_vpc', 'vpc-1', {});

      const mainTf = service.renderAllModules().get('m1')!.mainTf;
      expect(mainTf).toContain('provider "aws"');
      expect(mainTf).toContain('alias = "_111111111-us-east-1"');
      expect(mainTf).toContain('region = "us-east-1"');
    });

    // The rendered provider block of a module holding one resource pinned to that provider.
    const renderProviderBlock = (accountId: string, providerType: string = 'aws'): string => {
      const scope = service.scope('m1');
      const vpc = new TestProviderTerraformResource('vpc-1', { accountId, regionId: 'us-east-1' });
      scope.addOctoTerraformResource(vpc).addTerraformResource(`${providerType}_vpc`, 'vpc-1', {});

      return service.renderAllModules().get('m1')!.mainTf;
    };

    it('should bind an aws provider to the account the definition names', () => {
      service.addTerraformConfig({ providers: { aws: { source: 'hashicorp/aws' } } });
      service.addTerraformProvider('aws', '111111111', 'us-east-1');

      expect(renderProviderBlock('111111111')).toContain('allowed_account_ids = ["111111111"]');
    });

    // Only the aws provider spells the guard this way, so anything else must be left alone.
    it('should not bind a provider type that has no account guard', () => {
      service.addTerraformConfig({ providers: { google: { source: 'hashicorp/google' } } });
      service.addTerraformProvider('google', 'my-project', 'us-east-1');

      expect(renderProviderBlock('my-project', 'google')).not.toContain('allowed_account_ids');
    });

    // accountName exists to keep the account id out of committed terraform, and the guard is the id.
    it('should not bind when accountName keeps the account id out of the generated terraform', () => {
      service.addTerraformConfig({ providers: { aws: { source: 'hashicorp/aws' } } });
      service.addTerraformProvider('aws', '111111111', 'us-east-1', {}, { accountName: 'prod' });

      expect(renderProviderBlock('111111111')).not.toContain('allowed_account_ids');
    });

    // Without the account id lookup the provider never learns what it would be checking.
    it('should not bind when the spec skips requesting the account id', () => {
      service.addTerraformConfig({ providers: { aws: { source: 'hashicorp/aws' } } });
      service.addTerraformProvider('aws', '111111111', 'us-east-1', { skip_requesting_account_id: true });

      expect(renderProviderBlock('111111111')).not.toContain('allowed_account_ids = ["111111111"]');
    });

    it('should leave an allowed_account_ids the spec already carries alone', () => {
      service.addTerraformConfig({ providers: { aws: { source: 'hashicorp/aws' } } });
      service.addTerraformProvider('aws', '111111111', 'us-east-1', {
        allowed_account_ids: ['111111111', '222222222'],
      });

      const mainTf = renderProviderBlock('111111111');
      expect(mainTf).toContain('allowed_account_ids = ["111111111", "222222222"]');
      expect(mainTf).not.toContain('allowed_account_ids = ["111111111"]');
    });

    it('should throw error when two accounts share an accountName in one region', () => {
      service.addTerraformConfig({ providers: { aws: { source: 'hashicorp/aws' } } });
      service.addTerraformProvider('aws', '111111111', 'us-east-1', {}, { accountName: 'prod' });

      expect(() => service.addTerraformProvider('aws', '222222222', 'us-east-1', {}, { accountName: 'prod' })).toThrow(
        'Terraform provider alias "prod-us-east-1" is already taken by account "111111111"!',
      );
    });

    it('should name the provider alias after accountName when one is given', () => {
      service.addTerraformConfig({ providers: { aws: { source: 'hashicorp/aws' } } });
      service.addTerraformProvider('aws', '111111111', 'us-east-1', {}, { accountName: 'prod' });

      const scope = service.scope('m1');
      const vpc = new TestProviderTerraformResource('vpc-1', { accountId: '111111111', regionId: 'us-east-1' });
      scope.addOctoTerraformResource(vpc).addTerraformResource('aws_vpc', 'vpc-1', {});

      const mainTf = service.renderAllModules().get('m1')!.mainTf;
      expect(mainTf).toContain('alias = "prod-us-east-1"');
      expect(mainTf).not.toContain('111111111');
      expect(mainTf).toContain('provider = aws.prod-us-east-1');
    });

    it('should let one accountName serve every region it is registered in', () => {
      service.addTerraformConfig({ providers: { aws: { source: 'hashicorp/aws' } } });
      service.addTerraformProvider('aws', '111111111', 'us-east-1', {}, { accountName: 'prod' });
      service.addTerraformProvider('aws', '111111111', 'us-west-2', {}, { accountName: 'prod' });

      const scope = service.scope('m1');
      const vpc = new TestProviderTerraformResource('vpc-1', { accountId: '111111111', regionId: 'us-west-2' });
      scope.addOctoTerraformResource(vpc).addTerraformResource('aws_vpc', 'vpc-1', {});

      const mainTf = service.renderAllModules().get('m1')!.mainTf;
      expect(mainTf).toContain('alias = "prod-us-west-2"');
    });

    it('should skip the region attribute when setRegionAttribute is false', () => {
      service.addTerraformConfig({ providers: { azurerm: { source: 'hashicorp/azurerm' } } });
      service.addTerraformProvider('azurerm', 'sub-1', 'east-us', { features: {} }, { setRegionAttribute: false });

      const scope = service.scope('azure-module');
      const resourceGroup = new TestProviderTerraformResource('rg-1', { accountId: 'sub-1', regionId: 'east-us' });
      scope
        .addOctoTerraformResource(resourceGroup)
        .addTerraformResource('azurerm_resource_group', 'rg-1', { name: 'rg-1' });

      const mainTf = service.renderAllModules().get('azure-module')!.mainTf;
      expect(mainTf).toContain('provider "azurerm"');
      expect(mainTf).not.toContain('region');
    });

    it('should not duplicate provider blocks on repeated calls with the same key', () => {
      service.addTerraformConfig({ providers: { aws: { source: 'hashicorp/aws' } } });
      service.addTerraformProvider('aws', '111111111', 'us-east-1');
      service.addTerraformProvider('aws', '111111111', 'us-east-1');

      const scope = service.scope('m1');
      const vpc = new TestProviderTerraformResource('vpc-1', { accountId: '111111111', regionId: 'us-east-1' });
      scope.addOctoTerraformResource(vpc).addTerraformResource('aws_vpc', 'vpc-1', {});

      expect(
        service
          .renderAllModules()
          .get('m1')!
          .mainTf.match(/provider "aws"/g)?.length,
      ).toBe(1);
    });

    it('should throw when the provider type is not declared in addTerraformConfig', () => {
      expect(() => service.addTerraformProvider('aws', '111111111', 'us-east-1')).toThrow(
        'Provider type "aws" is not configured! Declare it under "terraform.requiredProviders" in the definition file, or pass it to registerTerraformConfig(), before registering providers.',
      );
    });

    it('should leave no state behind when the call fails so a correct call afterward wins', () => {
      expect(() => service.addTerraformProvider('aws', '111111111', 'us-east-1')).toThrow(
        'Provider type "aws" is not configured!',
      );

      service.addTerraformConfig({ providers: { aws: { source: 'hashicorp/aws' } } });
      service.addTerraformProvider('aws', '111111111', 'us-east-1', { profile: 'production' });

      const scope = service.scope('m1');
      const vpc = new TestProviderTerraformResource('vpc-1', { accountId: '111111111', regionId: 'us-east-1' });
      scope.addOctoTerraformResource(vpc).addTerraformResource('aws_vpc', 'vpc-1', {});

      expect(service.renderAllModules().get('m1')!.mainTf).toContain('profile = "production"');
    });

    it('should render multiple provider types in the same module', () => {
      service.addTerraformConfig({
        minTerraformVersion: '1.6.0',
        providers: {
          aws: { minVersion: '5.49', source: 'hashicorp/aws' },
          google: { minVersion: '5.0', source: 'hashicorp/google' },
        },
      });
      service.addTerraformProvider('aws', '111111111', 'us-east-1');
      service.addTerraformProvider('google', 'my-project', 'us-central1');

      const scope = service.scope('region-module');

      const vpc = new TestProviderTerraformResource('vpc-1', {
        accountId: '111111111',
        CidrBlock: '10.0.0.0/16',
        regionId: 'us-east-1',
      });
      const vpcTf = scope.addOctoTerraformResource(vpc);
      vpcTf.addTerraformResource('aws_vpc', 'vpc-1', { cidr_block: '10.0.0.0/16' });
      vpcTf.output({ VpcId: scope.raw('aws_vpc.vpc-1.id') });

      const network = new TestProviderTerraformResource('network-1', {
        accountId: 'my-project',
        regionId: 'us-central1',
      });
      scope
        .addOctoTerraformResource(network)
        .addTerraformResource('google_compute_network', 'network-1', { name: 'network-1' });

      expect(service.renderAllModules().get('region-module')!.mainTf).toMatchSnapshot();
    });
  });

  // ── Stage 2: Module creation ───────────────────────────────────────────────

  describe('scope() / getModuleIds()', () => {
    it('should return an empty array before any scope method is used', () => {
      expect(service.getModuleIds()).toEqual([]);
    });

    it('should return all registered module IDs in insertion order', () => {
      const bucket = new TestTerraformResource('bucket-1', {});
      service.scope('module-z').addOctoTerraformResource(bucket).addTerraformResource('aws_s3_bucket', 'bucket-1', {});

      const queue = new TestTerraformResource('queue-1', {});
      service.scope('module-a').addOctoTerraformResource(queue).addTerraformResource('aws_queue', 'queue-1', {});

      const table = new TestTerraformResource('table-1', {});
      service
        .scope('module-m')
        .addOctoTerraformResource(table)
        .addTerraformResource('aws_dynamodb_table', 'table-1', {});

      expect(service.getModuleIds()).toEqual(['module-z', 'module-a', 'module-m']);
    });
  });

  // ── Stage 3: Registering resources ────────────────────────────────────────

  describe('addOctoTerraformResource()', () => {
    it('should register the resource so it is addressable by other resources', () => {
      const scope = service.scope('m1');
      const vpc = new TestTerraformResource('vpc-1', {});
      const vpcTf = scope.addOctoTerraformResource(vpc);
      vpcTf.addTerraformResource('aws_vpc', 'vpc-1', {});
      vpcTf.output({ VpcId: scope.raw('aws_vpc.vpc-1.id') });

      const mappings = service.getOctoTerraformResourceMappings();
      expect(mappings).toHaveLength(1);
      expect(mappings[0].resourceId).toBe('vpc-1');
      expect(mappings[0].terraformAddresses).toEqual(['aws_vpc.vpc-1']);
    });

    it('should escape a string terraform would read as syntax', () => {
      const scope = service.scope('m1');
      const bucket = new TestTerraformResource('bucket-1', {});
      scope.addOctoTerraformResource(bucket).addTerraformResource('aws_s3_bucket', 'bucket-1', {
        description: 'say "hi" \\ ${var.x} %{if}\n',
      });

      expect(service.renderAllModules().get('m1')!.mainTf).toContain(
        'description = "say \\"hi\\" \\\\ $${var.x} %%{if}\\n"',
      );
    });

    it('should pin the resource to the provider its class names', () => {
      service.addTerraformConfig({ providers: { aws: { source: 'hashicorp/aws' } } });
      service.addTerraformProvider('aws', '111111111', 'us-east-1');

      const scope = service.scope('m1');
      const vpc = new TestProviderTerraformResource('vpc-1', { accountId: '111111111', regionId: 'us-east-1' });
      scope.addOctoTerraformResource(vpc).addTerraformResource('aws_vpc', 'vpc-1', {});

      expect(service.renderAllModules().get('m1')!.mainTf).toContain('provider = aws._111111111-us-east-1');
    });

    it('should throw when the target provider is not registered', () => {
      const vpc = new TestProviderTerraformResource('vpc-1', { accountId: '111111111', regionId: 'us-east-1' });
      expect(() => service.scope('m1').addOctoTerraformResource(vpc)).toThrow(
        'No provider registered for account "111111111" and region "us-east-1"!',
      );
    });

    it('should throw when the same resource ID is registered twice', () => {
      const scope = service.scope('m1');
      scope.addOctoTerraformResource(new TestTerraformResource('vpc-1', {}));

      expect(() => scope.addOctoTerraformResource(new TestTerraformResource('vpc-1', {}))).toThrow(
        'Resource id "vpc-1" is already registered!',
      );
    });

    it('should throw when two distinct resource IDs collide after sanitization', () => {
      const scope = service.scope('m1');
      scope.addOctoTerraformResource(new TestTerraformResource('vpc/1', {}));

      expect(() => scope.addOctoTerraformResource(new TestTerraformResource('vpc-1', {}))).toThrow(
        'Resource id "vpc-1" collides with resource id "vpc/1" after sanitization!',
      );
    });

    it('should add depends_on for explicit parents in the same module', () => {
      const scope = service.scope('m1');

      const vpc = new TestTerraformResource('vpc-1', {});
      scope.addOctoTerraformResource(vpc).addTerraformResource('aws_vpc', 'vpc-1', {});

      const internetGateway = new TestTerraformResource('igw-1', {});
      scope
        .addOctoTerraformResource(internetGateway, { explicitParents: [vpc] })
        .addTerraformResource('aws_internet_gateway', 'igw-1', {});

      expect(service.renderAllModules().get('m1')!.mainTf).toContain('depends_on = [aws_vpc.vpc-1]');
    });

    it('should add a terragrunt dependency for cross-module explicit parents without depends_on', () => {
      const vpcScope = service.scope('vpc-module');
      const vpc = new TestTerraformResource('vpc-1', {});
      vpcScope.addOctoTerraformResource(vpc).addTerraformResource('aws_vpc', 'vpc-1', {});

      const igwScope = service.scope('igw-module');
      const internetGateway = new TestTerraformResource('igw-1', {});
      igwScope
        .addOctoTerraformResource(internetGateway, { explicitParents: [vpc] })
        .addTerraformResource('aws_internet_gateway', 'igw-1', {});

      const files = service.renderAllModules();
      expect(files.get('igw-module')!.terragruntHcl).toContain('dependency "vpc-module"');
      expect(files.get('igw-module')!.terragruntHcl).not.toContain('inputs');
      expect(files.get('igw-module')!.mainTf).not.toContain('depends_on');
      expect(files.get('igw-module')!.variablesTf).toBe('');
    });

    it('should throw when an explicit parent is not registered in terraform', () => {
      const scope = service.scope('m1');
      const phantomVpc = new TestTerraformResource('phantom-vpc-1', {});

      const subnet = new TestTerraformResource('subnet-1', {});
      scope
        .addOctoTerraformResource(subnet, { explicitParents: [phantomVpc] })
        .addTerraformResource('aws_subnet', 'subnet-1', {});

      expect(() => service.renderAllModules()).toThrow(
        'Explicit parent "phantom-vpc-1" of resource "subnet-1" is not registered in Terraform!',
      );
    });
  });

  describe('addExternalPresenceCheck()', () => {
    it('should render a check named as the placeholder, reading its data source on every plan', () => {
      const scope = service.scope('igw-module');
      const internetGateway = new TestExternalResource('igw-1', {}, []);
      scope.addOctoTerraformExternalResource(internetGateway);

      scope.addExternalPresenceCheck(internetGateway, {
        condition: (dataSourceAddress) => `length(${dataSourceAddress}.ids) > 0`,
        dataSourceSpec: { filter: 'igw-1' },
        dataSourceType: 'aws_internet_gateways',
        errorMessage: 'Internet gateway igw-1 is gone!',
      });

      expect(service.renderAllModules().get('igw-module')!.mainTf).toContain(
        [
          'check "igw-1" {',
          '  data "aws_internet_gateways" "igw-1" {',
          '    filter = "igw-1"',
          '  }',
          '  assert {',
          '    condition = length(data.aws_internet_gateways.igw-1.ids) > 0',
          '    error_message = "Internet gateway igw-1 is gone!"',
          '  }',
          '}',
        ].join('\n'),
      );
    });
  });

  describe('addOctoTerraformExternalResource()', () => {
    it('should bind no provider to an external resource whose class names one', () => {
      const ProviderExternalResource = TestResources.createResource('test-provider-resource');
      Object.assign(ProviderExternalResource, { PROVIDER: { accountId: 'accountId', regionId: 'regionId' } });
      const internetGateway = new ProviderExternalResource('igw-1', { accountId: '111111111', regionId: 'us-east-1' });

      service.scope('m1').addOctoTerraformExternalResource(internetGateway);

      expect(service.renderAllModules().get('m1')!.mainTf).not.toContain('provider =');
    });

    it('should generate the null_resource and data external wrapper with cross-module inputs', () => {
      const vpcScope = service.scope('vpc-module');
      const vpc = new TestTerraformResource('vpc-1', {});
      const vpcTf = vpcScope.addOctoTerraformResource(vpc);
      vpcTf.addTerraformResource('aws_vpc', 'vpc-1', {});
      vpcTf.output({ VpcId: vpcScope.raw('aws_vpc.vpc-1.id') });

      const igwScope = service.scope('igw-module');
      const internetGateway = new TestExternalResource('igw-1', { someProperty: 'value' }, [vpc]);
      igwScope.addOctoTerraformExternalResource(internetGateway);

      const files = service.renderAllModules();
      expect(files.get('igw-module')!.mainTf).toMatchSnapshot();
      expect(files.get('igw-module')!.outputsTf).toMatchSnapshot();
      expect(files.get('igw-module')!.variablesTf).toContain('variable "vpc_1_VpcId" {}');
      expect(files.get('igw-module')!.terragruntHcl).toContain('dependency "vpc-module"');
    });

    it('should resolve a ref to an external resource by indexing its whole result map', () => {
      const scope = service.scope('m1');

      const vpc = new TestTerraformResource('vpc-1', {});
      const vpcTf = scope.addOctoTerraformResource(vpc);
      vpcTf.addTerraformResource('aws_vpc', 'vpc-1', {});
      vpcTf.output({ VpcId: scope.raw('aws_vpc.vpc-1.id') });

      const internetGateway = new TestExternalResource('igw-1', {}, [vpc]);
      scope.addOctoTerraformExternalResource(internetGateway);

      const securityGroup = new TestTerraformResource('sg-1', {});
      scope
        .addOctoTerraformResource(securityGroup)
        .addTerraformResource('aws_security_group', 'sg-1', { igw_id: scope.getRef(internetGateway, 'igwId') });

      expect(service.renderAllModules().get('m1')!.mainTf).toContain('igw_id = data.external.igw-1.result.igwId');
    });

    it('should throw when an external resource parent is never registered in terraform', () => {
      const vpc = new TestTerraformResource('vpc-1', {});
      const internetGateway = new TestExternalResource('igw-1', {}, [vpc]);

      // Parent-input wiring is deferred to the render phase, so registration succeeds; the missing
      // parent surfaces when wiring is resolved.
      service.scope('m1').addOctoTerraformExternalResource(internetGateway);

      expect(() => service.renderAllModules()).toThrow(
        'Parent resource "vpc-1" of external resource "igw-1" is not registered with Terraform!',
      );
    });

    it('should resolve parent inputs inline when parent is in the same module', () => {
      const scope = service.scope('m1');

      const vpc = new TestTerraformResource('vpc-1', {});
      const vpcTf = scope.addOctoTerraformResource(vpc);
      vpcTf.addTerraformResource('aws_vpc', 'vpc-1', {});
      vpcTf.output({ VpcId: scope.raw('aws_vpc.vpc-1.id') });

      const internetGateway = new TestExternalResource('igw-1', { someProperty: 'value' }, [vpc]);
      scope.addOctoTerraformExternalResource(internetGateway);

      const { mainTf, terragruntHcl, variablesTf } = service.renderAllModules().get('m1')!;

      expect(mainTf).toMatchSnapshot();
      expect(variablesTf).toBe('');

      // Only the backend-pinning remote_state block; no cross-folder dependency/inputs wiring.
      expect(terragruntHcl).toContain('remote_state {');
      expect(terragruntHcl).not.toContain('dependency "');
      expect(terragruntHcl).not.toContain('inputs');
    });

    it('should include null and external providers in required_providers', () => {
      const internetGateway = new TestExternalResource('igw-1', {});
      service.scope('m1').addOctoTerraformExternalResource(internetGateway);

      const mainTf = service.renderAllModules().get('m1')!.mainTf;
      expect(mainTf).toContain('hashicorp/null');
      expect(mainTf).toContain('hashicorp/external');
    });

    it("should feed an external parent's whole result into a child external resource as one input (same module)", () => {
      const scope = service.scope('m1');

      const igw = new TestExternalResource('igw-1', {});
      scope.addOctoTerraformExternalResource(igw);

      const nat = new TestExternalResource('nat-1', {}, [igw]);
      scope.addOctoTerraformExternalResource(nat);

      const mainTf = service.renderAllModules().get('m1')!.mainTf;
      // The parent's keys are unknown at generation time, so the entire result map is handed over as
      // a single jsonencode input, keyed bare by the parent id (no per-key suffix).
      expect(mainTf).toContain('--input igw-1=${jsonencode(data.external.igw-1.result)}');
      expect(mainTf).toContain('input_igw_1 = "${jsonencode(data.external.igw-1.result)}"');
    });

    it("should wire an external parent's whole result into a child external resource across modules", () => {
      const igw = new TestExternalResource('igw-1', {});
      service.scope('igw-module').addOctoTerraformExternalResource(igw);

      const nat = new TestExternalResource('nat-1', {}, [igw]);
      service.scope('nat-module').addOctoTerraformExternalResource(nat);

      const files = service.renderAllModules();
      // Cross module: one variable carries the parent's whole result map, sourced via terragrunt from
      // the parent's single output, and consumed whole (jsonencode) in the child's input.
      expect(files.get('nat-module')!.mainTf).toContain('--input igw-1=${jsonencode(var.igw_1)}');
      // External producer → the variable carries the whole result map, so it is typed `map(string)`
      // (an un-typed variable would coerce the object to a JSON string).
      expect(files.get('nat-module')!.variablesTf).toContain('variable "igw_1" {\n  type = map(string)\n}');
      expect(files.get('nat-module')!.terragruntHcl).toContain('igw_1 = dependency.igw-module.outputs["igw-1"]');
    });
  });

  describe('addTerraformData()', () => {
    it('should render a standalone data source block in main.tf', () => {
      const scope = service.scope('m1');
      scope.addTerraformData('aws_caller_identity', 'current');

      expect(service.renderAllModules().get('m1')!.mainTf).toContain('data "aws_caller_identity" "current"');
    });

    it('should allow consuming a data source attribute as a resource attribute via ref()', () => {
      const scope = service.scope('m1');
      const callerIdentity = scope.addTerraformData('aws_caller_identity', 'current');

      const policy = new TestTerraformResource('policy-1', {});
      scope
        .addOctoTerraformResource(policy)
        .addTerraformResource('aws_iam_policy', 'policy-1', { account_id: callerIdentity.ref('account_id') });

      expect(service.renderAllModules().get('m1')!.mainTf).toContain(
        'account_id = data.aws_caller_identity.current.account_id',
      );
    });
  });

  // ── Stage 4: Building specs (scope helpers) ────────────────────────────────

  describe('getRef()', () => {
    it('should resolve same-module refs to native terraform expressions', () => {
      const scope = service.scope('m1');

      const vpc = new TestTerraformResource('vpc-1', {});
      const vpcTf = scope.addOctoTerraformResource(vpc);
      vpcTf.addTerraformResource('aws_vpc', 'vpc-1', {});
      vpcTf.output({ VpcId: scope.raw('aws_vpc.vpc-1.id') });

      const subnet = new TestTerraformResource('subnet-1', {});
      scope
        .addOctoTerraformResource(subnet)
        .addTerraformResource('aws_subnet', 'subnet-1', { vpc_id: scope.getRef(vpc, 'VpcId') });

      const files = service.renderAllModules();

      expect(files.get('m1')!.mainTf).toContain('vpc_id = aws_vpc.vpc-1.id');
      expect(files.get('m1')!.variablesTf).toBe('');

      // Same-folder ref needs no cross-folder wiring; only the backend-pinning remote_state block.
      expect(files.get('m1')!.terragruntHcl).toContain('remote_state {');
      expect(files.get('m1')!.terragruntHcl).not.toContain('dependency "');
    });

    it('should resolve cross-module refs to variables with terragrunt wiring', () => {
      const vpcScope = service.scope('vpc-module');
      const vpc = new TestTerraformResource('vpc-1', {});
      const vpcTf = vpcScope.addOctoTerraformResource(vpc);
      vpcTf.addTerraformResource('aws_vpc', 'vpc-1', {});
      vpcTf.output({ VpcArn: vpcScope.raw('aws_vpc.vpc-1.arn'), VpcId: vpcScope.raw('aws_vpc.vpc-1.id') });

      const subnetScope = service.scope('subnet-module');
      const subnet = new TestTerraformResource('subnet-1', {});
      subnetScope
        .addOctoTerraformResource(subnet)
        .addTerraformResource('aws_subnet', 'subnet-1', { vpc_id: subnetScope.getRef(vpc, 'VpcId') });

      const files = service.renderAllModules();
      expect(files.get('subnet-module')!.mainTf).toContain('vpc_id = var.vpc_1_VpcId');
      expect(files.get('subnet-module')!.variablesTf).toContain('variable "vpc_1_VpcId" {}');
      expect(files.get('subnet-module')!.terragruntHcl).toMatchSnapshot();
      expect(files.get('vpc-module')!.outputsTf).toContain('output "vpc-1-VpcId"');
    });

    it('should keep a sensitive output marked in the variable that carries it to another module', () => {
      const databaseScope = service.scope('database-module');
      const database = new TestTerraformResource('database-1', {});
      const databaseTf = databaseScope.addOctoTerraformResource(database);
      databaseTf.addTerraformResource('aws_db_instance', 'database-1', {});
      databaseTf.output(
        {
          Endpoint: databaseScope.raw('aws_db_instance.database-1.endpoint'),
          Password: databaseScope.raw('aws_db_instance.database-1.password'),
        },
        { sensitiveKeys: ['Password'] },
      );

      const serverScope = service.scope('server-module');
      const server = new TestTerraformResource('server-1', {});
      serverScope.addOctoTerraformResource(server).addTerraformResource('aws_instance', 'server-1', {
        endpoint: serverScope.getRef(database, 'Endpoint'),
        password: serverScope.getRef(database, 'Password'),
      });

      const { variablesTf } = service.renderAllModules().get('server-module')!;
      expect(variablesTf).toContain('variable "database_1_Endpoint" {}');
      expect(variablesTf).toContain('variable "database_1_Password" {\n  sensitive = true\n}');
    });

    it('should throw on refs to output keys not declared via output()', () => {
      const scope = service.scope('m1');

      const vpc = new TestTerraformResource('vpc-1', {});
      scope.addOctoTerraformResource(vpc).addTerraformResource('aws_vpc', 'vpc-1', {});

      const subnet = new TestTerraformResource('subnet-1', {});
      scope
        .addOctoTerraformResource(subnet)
        .addTerraformResource('aws_subnet', 'subnet-1', { vpc_id: scope.getRef(vpc, 'VpcId') });

      expect(() => service.renderAllModules()).toThrow(
        'Ref "VpcId" not registered for resource "vpc-1" in Octo Terraform!',
      );
    });
  });

  describe('interpolate()', () => {
    it('should join text and a same-module ref into one quoted string', () => {
      const scope = service.scope('m1');

      const distribution = new TestTerraformResource('distribution-1', {});
      const distributionTf = scope.addOctoTerraformResource(distribution);
      distributionTf.addTerraformResource('aws_cloudfront_distribution', 'distribution-1', {});
      distributionTf.output({ DomainName: scope.raw('aws_cloudfront_distribution.distribution-1.domain_name') });

      const lambda = new TestTerraformResource('lambda-1', {});
      scope.addOctoTerraformResource(lambda).addTerraformResource('aws_lambda_function', 'lambda-1', {
        orders_url: scope.interpolate('https://', scope.getRef(distribution, 'DomainName'), '/api/orders'),
      });

      expect(service.renderAllModules().get('m1')!.mainTf).toContain(
        'orders_url = "https://${aws_cloudfront_distribution.distribution-1.domain_name}/api/orders"',
      );
    });

    it('should wire a cross-module ref inside the string through terragrunt', () => {
      const distributionScope = service.scope('distribution-module');
      const distribution = new TestTerraformResource('distribution-1', {});
      const distributionTf = distributionScope.addOctoTerraformResource(distribution);
      distributionTf.addTerraformResource('aws_cloudfront_distribution', 'distribution-1', {});
      distributionTf.output({
        DomainName: distributionScope.raw('aws_cloudfront_distribution.distribution-1.domain_name'),
      });

      const lambdaScope = service.scope('lambda-module');
      const lambda = new TestTerraformResource('lambda-1', {});
      lambdaScope.addOctoTerraformResource(lambda).addTerraformResource('aws_lambda_function', 'lambda-1', {
        orders_url: lambdaScope.interpolate('https://', lambdaScope.getRef(distribution, 'DomainName'), '/api/orders'),
      });

      const files = service.renderAllModules();
      expect(files.get('lambda-module')!.mainTf).toContain(
        'orders_url = "https://${var.distribution_1_DomainName}/api/orders"',
      );
      expect(files.get('lambda-module')!.variablesTf).toContain('variable "distribution_1_DomainName" {}');
      expect(files.get('lambda-module')!.terragruntHcl).toContain('dependency "');
      expect(files.get('distribution-module')!.outputsTf).toContain('output "distribution-1-DomainName"');
    });
  });

  describe('getProviderAliasRef()', () => {
    it('should register provider usage so the provider block renders in the module config', () => {
      service.addTerraformConfig({ providers: { aws: { source: 'hashicorp/aws' } } });
      service.addTerraformProvider('aws', '222222222', 'us-west-2');

      const scope = service.scope('m1');
      const vpc = new TestTerraformResource('vpc-1', {});
      scope
        .addOctoTerraformResource(vpc)
        .addTerraformResource('aws_vpc', 'vpc-1', { provider: scope.getProviderAliasRef('222222222', 'us-west-2') });

      const mainTf = service.renderAllModules().get('m1')!.mainTf;
      expect(mainTf).toContain('provider = aws._222222222-us-west-2');
      expect(mainTf).toContain('provider "aws"');
      expect(mainTf).toContain('hashicorp/aws');
    });
  });

  describe('raw()', () => {
    it('should emit the value verbatim as an unquoted terraform expression', () => {
      const scope = service.scope('m1');
      const vpc = new TestTerraformResource('vpc-1', {});
      scope
        .addOctoTerraformResource(vpc)
        .addTerraformResource('aws_vpc', 'vpc-1', { tags: scope.raw('local.common_tags') });

      expect(service.renderAllModules().get('m1')!.mainTf).toContain('tags = local.common_tags');
    });
  });

  describe('type()', () => {
    it('should render a list type expression correctly in a variable declaration', () => {
      const scope = service.scope('m1');
      scope.variable('subnet_ids', scope.type(['string']), { default: null, sensitive: false });

      expect(service.renderAllModules().get('m1')!.variablesTf).toContain('type = list(string)');
    });
  });

  describe('jsonencode()', () => {
    it('should render a plain object wrapped in jsonencode(...)', () => {
      const scope = service.scope('m1');
      const iamPolicy = new TestTerraformResource('policy-1', {});
      scope.addOctoTerraformResource(iamPolicy).addTerraformResource('aws_iam_policy', 'policy-1', {
        policy: scope.jsonencode({ Statement: [], Version: '2012-10-17' }),
      });

      expect(service.renderAllModules().get('m1')!.mainTf).toMatchSnapshot();
    });

    it('should resolve HCL refs embedded inside jsonencode arguments', () => {
      const scope = service.scope('m1');

      const vpc = new TestTerraformResource('vpc-1', {});
      const vpcTf = scope.addOctoTerraformResource(vpc);
      vpcTf.addTerraformResource('aws_vpc', 'vpc-1', {});
      vpcTf.output({ VpcId: scope.raw('aws_vpc.vpc-1.id') });

      const securityGroup = new TestTerraformResource('sg-1', {});
      scope.addOctoTerraformResource(securityGroup).addTerraformResource('aws_sg', 'sg-1', {
        policy: scope.jsonencode({ vpc_id: scope.getRef(vpc, 'VpcId') }),
      });

      expect(service.renderAllModules().get('m1')!.mainTf).toContain('vpc_id = aws_vpc.vpc-1.id');
    });

    it('should escape a string and quote a key terraform would read as syntax', () => {
      const scope = service.scope('m1');
      const iamPolicy = new TestTerraformResource('policy-1', {});
      scope.addOctoTerraformResource(iamPolicy).addTerraformResource('aws_iam_policy', 'policy-1', {
        policy: scope.jsonencode({ Condition: { 'aws:SourceArn': 'a "b" ${c}' } }),
      });

      expect(service.renderAllModules().get('m1')!.mainTf).toContain('"aws:SourceArn" = "a \\"b\\" $${c}"');
    });

    it('should separate the items of a list with commas', () => {
      const scope = service.scope('m1');
      const taskDefinition = new TestTerraformResource('task-definition-1', {});
      scope.addOctoTerraformResource(taskDefinition).addTerraformResource('aws_td', 'task-definition-1', {
        container_definitions: scope.jsonencode([{ name: 'main' }, { name: 'sidecar' }]),
      });

      expect(service.renderAllModules().get('m1')!.mainTf).toContain(
        ['  container_definitions = jsonencode([', '    {', '      name = "main"', '    },', '    {'].join('\n'),
      );
    });
  });

  describe('localPath()', () => {
    it('should render the path relative to the project root, against the project root variable', () => {
      const scope = service.scope('m1');
      const website = new TestTerraformResource('website-1', {});
      scope.addOctoTerraformResource(website).addTerraformResource('aws_s3_object', 'website-1', {
        source: scope.raw(scope.localPath(join(process.cwd(), 'website', 'index.html'))),
      });

      expect(service.renderAllModules().get('m1')!.mainTf).toContain(
        'source = "${var.OCTO_PROJECT_ROOT}/website/index.html"',
      );
    });

    it('should declare the project root variable on the folder that named a file', () => {
      const scope = service.scope('m1');
      const website = new TestTerraformResource('website-1', {});
      scope.addOctoTerraformResource(website).addTerraformResource('aws_s3_object', 'website-1', {
        source: scope.raw(scope.localPath(join(process.cwd(), 'website', 'index.html'))),
      });

      expect(service.renderAllModules().get('m1')!.variablesTf).toBe(
        'variable "OCTO_PROJECT_ROOT" {\n  type = string\n}\n',
      );
    });

    it('should declare the variable once for a folder naming several files', () => {
      const scope = service.scope('m1');
      const website = new TestTerraformResource('website-1', {});
      const websiteTf = scope.addOctoTerraformResource(website);
      for (const page of ['index.html', 'error.html']) {
        websiteTf.addTerraformResource('aws_s3_object', `website-1-${page}`, {
          source: scope.raw(scope.localPath(join(process.cwd(), 'website', page))),
        });
      }

      const variablesTf = service.renderAllModules().get('m1')!.variablesTf;
      expect(variablesTf.match(/variable "OCTO_PROJECT_ROOT"/g)).toHaveLength(1);
    });

    it('should leave a folder that names no local file without the variable', () => {
      const scope = service.scope('m1');
      const vpc = new TestTerraformResource('vpc-1', {});
      scope.addOctoTerraformResource(vpc).addTerraformResource('aws_vpc', 'vpc-1', {});

      expect(service.renderAllModules().get('m1')!.variablesTf).toBe('');
    });
  });

  describe('mapAttr()', () => {
    it('should render as a map attribute (key = { }) not a block (key { })', () => {
      const scope = service.scope('m1');
      const instance = new TestTerraformResource('instance-1', {});
      scope.addOctoTerraformResource(instance).addTerraformResource('aws_instance', 'instance-1', {
        tags: scope.mapAttr({ Env: 'prod', Name: 'my-instance' }),
      });

      const mainTf = service.renderAllModules().get('m1')!.mainTf;
      expect(mainTf).toContain('tags = {');
      expect(mainTf).not.toMatch(/tags \{[^=]/);
      expect(mainTf).toContain('Name = "my-instance"');
      expect(mainTf).toContain('Env = "prod"');
    });

    it('should quote a key that is not an identifier', () => {
      const scope = service.scope('m1');
      const instance = new TestTerraformResource('instance-1', {});
      scope.addOctoTerraformResource(instance).addTerraformResource('aws_instance', 'instance-1', {
        tags: scope.mapAttr({ 'team name': 'platform' }),
      });

      expect(service.renderAllModules().get('m1')!.mainTf).toContain('"team name" = "platform"');
    });
  });

  describe('variable()', () => {
    it('should render a string variable with default and sensitive flag', () => {
      const scope = service.scope('m1');
      scope.variable('db_password', 'string', { default: null, sensitive: true });

      expect(service.renderAllModules().get('m1')!.variablesTf).toMatchSnapshot();
    });

    it('should render an object-type variable', () => {
      const scope = service.scope('m1');
      scope.variable('config', { host: 'string', port: 'number' }, { default: null, sensitive: false });

      expect(service.renderAllModules().get('m1')!.variablesTf).toMatchSnapshot();
    });

    it('should expose the variable as a var.name ref consumable in a resource', () => {
      const scope = service.scope('m1');
      const bucketNameVar = scope.variable('bucket_name', 'string', { default: 'my-bucket', sensitive: false });

      const bucket = new TestTerraformResource('bucket-1', {});
      scope
        .addOctoTerraformResource(bucket)
        .addTerraformResource('aws_s3_bucket', 'bucket-1', { bucket: bucketNameVar.ref });

      expect(service.renderAllModules().get('m1')!.mainTf).toContain('bucket = var.bucket_name');
    });
  });

  // ── Stage 5: Output declarations ───────────────────────────────────────────

  describe('output()', () => {
    it('should register each key so it can be queried via getOctoTerraformResourceMappings', () => {
      const scope = service.scope('m1');
      const vpc = new TestTerraformResource('vpc-1', {});
      const vpcTf = scope.addOctoTerraformResource(vpc);
      vpcTf.addTerraformResource('aws_vpc', 'vpc-1', {});
      vpcTf.output({ VpcArn: scope.raw('aws_vpc.vpc-1.arn'), VpcId: scope.raw('aws_vpc.vpc-1.id') });

      expect(service.getOctoTerraformResourceMappings()[0].outputMappings).toEqual([
        { key: 'VpcArn', outputName: 'vpc-1-VpcArn' },
        { key: 'VpcId', outputName: 'vpc-1-VpcId' },
      ]);
    });

    it('should use the sanitized resourceId as the output name prefix', () => {
      const scope = service.scope('m1');
      const vpc = new TestTerraformResource('vpc/us-east-1', {});
      const vpcTf = scope.addOctoTerraformResource(vpc);
      vpcTf.addTerraformResource('aws_vpc', 'vpc-1', {});
      vpcTf.output({ VpcId: scope.raw('aws_vpc.vpc-1.id') });

      expect(service.renderAllModules().get('m1')!.outputsTf).toContain('output "vpc_us-east-1-VpcId"');
    });

    it('should render each output value correctly in outputsTf', () => {
      const scope = service.scope('m1');
      const vpc = new TestTerraformResource('vpc-1', {});
      const vpcTf = scope.addOctoTerraformResource(vpc);
      vpcTf.addTerraformResource('aws_vpc', 'vpc-1', {});
      vpcTf.output({ VpcId: scope.raw('aws_vpc.vpc-1.id') });

      expect(service.renderAllModules().get('m1')!.outputsTf).toContain('value = aws_vpc.vpc-1.id');
    });
  });

  describe('moveResource()', () => {
    it('should move each block named after the resource id from the block the deleted resource named alike', () => {
      const scope = service.scope('m1');
      const role = new TestTerraformResource('role-2', {});
      const roleTf = scope.addOctoTerraformResource(role);
      roleTf.addTerraformResource('aws_iam_role', 'role-2', {});
      roleTf.addTerraformResource('aws_iam_role_policy', 'role-2_policy-a', {});

      service.moveResource('m1', 'role-1', 'm1', 'role-2');

      const mainTf = service.renderAllModules().get('m1')!.mainTf;
      expect(mainTf).toContain('moved {\n  from = aws_iam_role.role-1\n  to = aws_iam_role.role-2\n}');
      expect(mainTf).toContain(
        'moved {\n  from = aws_iam_role_policy.role-1_policy-a\n  to = aws_iam_role_policy.role-2_policy-a\n}',
      );
    });

    it('should move by sanitized ids', () => {
      const scope = service.scope('m1');
      const role = new TestTerraformResource('role/2', {});
      scope.addOctoTerraformResource(role).addTerraformResource('aws_iam_role', 'role/2', {});

      service.moveResource('m1', 'role/1', 'm1', 'role/2');

      expect(service.renderAllModules().get('m1')!.mainTf).toContain(
        'moved {\n  from = aws_iam_role.role_1\n  to = aws_iam_role.role_2\n}',
      );
    });

    it('should not move a block whose name does not start with the resource id', () => {
      const scope = service.scope('m1');
      const role = new TestTerraformResource('role-2', {});
      scope.addOctoTerraformResource(role).addTerraformResource('aws_iam_role', 'shared-role', {});

      service.moveResource('m1', 'role-1', 'm1', 'role-2');

      expect(service.renderAllModules().get('m1')!.mainTf).not.toContain('moved {');
    });

    it('should record a move from another folder in the folder record, and render no moved block', () => {
      const scope = service.scope('m2');
      const role = new TestTerraformResource('role-1', {});
      const roleTf = scope.addOctoTerraformResource(role);
      roleTf.addTerraformResource('aws_iam_role', 'role-1', {});
      roleTf.addTerraformResource('aws_iam_role_policy', 'role-1_policy-a', {});
      roleTf.output({ Arn: scope.raw('aws_iam_role.role-1.arn') });

      service.moveResource('m1', 'role-1', 'm2', 'role-1');

      expect(service.renderAllModules().get('m2')!.mainTf).not.toContain('moved {');
      expect(service.getFolderRecords()).toEqual([
        {
          hasExternalResources: false,
          moduleId: 'm2',
          moves: [
            {
              addresses: [
                { from: 'aws_iam_role.role-1', to: 'aws_iam_role.role-1' },
                { from: 'aws_iam_role_policy.role-1_policy-a', to: 'aws_iam_role_policy.role-1_policy-a' },
              ],
              fromModuleId: 'm1',
              outputs: [{ from: 'role-1-Arn', to: 'role-1-Arn' }],
              resourceId: 'role-1',
            },
          ],
          providers: [],
        },
      ]);
    });

    it('should rename the addresses of a resource moving from another folder under a new id', () => {
      const scope = service.scope('m2');
      const role = new TestTerraformResource('role-2', {});
      const roleTf = scope.addOctoTerraformResource(role);
      roleTf.addTerraformResource('aws_iam_role', 'role-2', {});
      roleTf.output({ Arn: scope.raw('aws_iam_role.role-2.arn') });

      service.moveResource('m1', 'role-1', 'm2', 'role-2');

      expect(service.getFolderRecords()[0].moves).toEqual([
        {
          addresses: [{ from: 'aws_iam_role.role-1', to: 'aws_iam_role.role-2' }],
          fromModuleId: 'm1',
          outputs: [{ from: 'role-1-Arn', to: 'role-2-Arn' }],
          resourceId: 'role-2',
        },
      ]);
    });

    it('should move the null_resource of an external resource, and not its data source', () => {
      const scope = service.scope('m2');
      scope.addOctoTerraformExternalResource(new TestExternalResource('image-1', {}));

      service.moveResource('m1', 'image-1', 'm2', 'image-1');

      expect(service.getFolderRecords()[0].moves).toEqual([
        {
          addresses: [{ from: 'null_resource.image-1', to: 'null_resource.image-1' }],
          fromModuleId: 'm1',
          outputs: [{ from: 'image-1', to: 'image-1' }],
          resourceId: 'image-1',
        },
      ]);
    });

    it('should forget moves on reset', () => {
      const scope = service.scope('m1');
      const role = new TestTerraformResource('role-2', {});
      scope.addOctoTerraformResource(role).addTerraformResource('aws_iam_role', 'role-2', {});
      service.moveResource('m1', 'role-1', 'm1', 'role-2');

      service.resetTransactionState();
      service.scope('m1').addOctoTerraformResource(role).addTerraformResource('aws_iam_role', 'role-2', {});

      expect(service.renderAllModules().get('m1')!.mainTf).not.toContain('moved {');
    });
  });

  describe('getOctoTerraformResourceMappings()', () => {
    it('should map each octo resource to its terraform addresses and output names', () => {
      const scope = service.scope('m1');

      const vpc = new TestTerraformResource('vpc-1', {});
      const vpcTf = scope.addOctoTerraformResource(vpc);
      vpcTf.addTerraformResource('aws_vpc', 'vpc-1', {});
      vpcTf.output({ VpcId: scope.raw('aws_vpc.vpc-1.id') });

      const internetGateway = new TestExternalResource('igw-1', {}, [vpc]);
      scope.addOctoTerraformExternalResource(internetGateway);

      expect(service.getOctoTerraformResourceMappings()).toEqual([
        {
          dataAddresses: [],
          moduleId: 'm1',
          outputMappings: [{ key: 'VpcId', outputName: 'vpc-1-VpcId' }],
          resourceContext: vpc.getContext(),
          resourceId: 'vpc-1',
          terraformAddresses: ['aws_vpc.vpc-1'],
        },
        {
          dataAddresses: [],
          entireResponseOutput: 'igw-1',
          moduleId: 'm1',
          outputMappings: [],
          resourceContext: internetGateway.getContext(),
          resourceId: 'igw-1',
          terraformAddresses: ['null_resource.igw-1'],
        },
      ]);
    });
  });

  // ── Stage 6: Rendering ─────────────────────────────────────────────────────

  describe('renderAllModules()', () => {
    it('should return an empty map when no modules are registered', () => {
      expect(service.renderAllModules().size).toBe(0);
    });

    it('should declare the time provider for a folder with a time block, emptied or not', () => {
      const scope = service.scope('m1');
      const role = new TestTerraformResource('role-1', {});
      scope.addOctoTerraformResource(role).addTerraformResource('time_sleep', 'role-1_propagation', {});

      const [record] = service.getFolderRecords();

      expect(service.renderAllModules().get('m1')!.mainTf).toContain('hashicorp/time');
      expect(record.hasTimeResources).toBe(true);
      expect(service.renderEmptyModule(record).mainTf).toContain('hashicorp/time');
    });

    describe('provider isolation', () => {
      it('should keep a recorded provider the folder no longer uses, so terraform can destroy what it created', () => {
        service.addTerraformConfig({ providers: { aws: { source: 'hashicorp/aws' } } });
        service.addTerraformProvider('aws', '111111111', 'us-east-1');
        service.addTerraformProvider('aws', '222222222', 'us-east-1');

        const scope = service.scope('m1');
        scope
          .addOctoTerraformResource(
            new TestProviderTerraformResource('vpc-1', { accountId: '222222222', regionId: 'us-east-1' }),
          )
          .addTerraformResource('aws_vpc', 'vpc-1', {});

        const previousFolders = [
          {
            hasExternalResources: false,
            moduleId: 'm1',
            providers: [
              {
                accountId: '111111111',
                alias: '_111111111-us-east-1',
                blockHcl: 'provider "aws" {\n  alias = "_111111111-us-east-1"\n}',
                providerType: 'aws',
                regionId: 'us-east-1',
                requiredProvider: { source: 'hashicorp/aws' },
              },
              {
                accountId: '222222222',
                alias: 'recorded-and-still-used',
                blockHcl: 'provider "aws" {\n  alias = "recorded-and-still-used"\n}',
                providerType: 'aws',
                regionId: 'us-east-1',
                requiredProvider: { source: 'hashicorp/aws' },
              },
            ],
          },
        ];

        const mainTf = service.renderAllModules(previousFolders).get('m1')!.mainTf;
        expect(mainTf).toContain('alias = "_111111111-us-east-1"');
        expect(mainTf).toContain('alias = "_222222222-us-east-1"');
        // A provider still in use renders from its registration, not from the record.
        expect(mainTf).not.toContain('recorded-and-still-used');
      });

      it('should include only the providers used by each module in its config block', () => {
        service.addTerraformConfig({
          providers: {
            aws: { source: 'hashicorp/aws' },
            google: { source: 'hashicorp/google' },
          },
        });
        service.addTerraformProvider('aws', '111111111', 'us-east-1');
        service.addTerraformProvider('google', 'my-project', 'us-central1');

        const awsScope = service.scope('aws-module');
        const vpc = new TestProviderTerraformResource('vpc-1', { accountId: '111111111', regionId: 'us-east-1' });
        awsScope.addOctoTerraformResource(vpc).addTerraformResource('aws_vpc', 'vpc-1', {});

        const googleScope = service.scope('google-module');
        const network = new TestProviderTerraformResource('network-1', {
          accountId: 'my-project',
          regionId: 'us-central1',
        });
        googleScope.addOctoTerraformResource(network).addTerraformResource('google_compute_network', 'network-1', {});

        const files = service.renderAllModules();
        expect(files.get('aws-module')!.mainTf).toContain('hashicorp/aws');
        expect(files.get('aws-module')!.mainTf).not.toContain('hashicorp/google');
        expect(files.get('google-module')!.mainTf).toContain('hashicorp/google');
        expect(files.get('google-module')!.mainTf).not.toContain('hashicorp/aws');
      });
    });

    describe('intra-resource depends_on', () => {
      it('should not add depends_on to the first TF block of an octo resource', () => {
        const scope = service.scope('m1');
        const bucket = new TestTerraformResource('bucket-1', {});
        scope.addOctoTerraformResource(bucket).addTerraformResource('aws_s3_bucket', 'bucket-1', {});

        expect(service.renderAllModules().get('m1')!.mainTf).not.toContain('depends_on');
      });

      it('should chain multiple TF blocks of the same octo resource via depends_on', () => {
        const scope = service.scope('m1');
        const bucket = new TestTerraformResource('bucket-1', {});
        const bucketTf = scope.addOctoTerraformResource(bucket);
        bucketTf.addTerraformResource('aws_s3_bucket', 'bucket-1', {});
        bucketTf.addTerraformResource('aws_s3_bucket_policy', 'bucket-1-policy', {});

        expect(service.renderAllModules().get('m1')!.mainTf).toMatchSnapshot();
      });

      it('should keep a block emitted with chain false out of the chain', () => {
        const scope = service.scope('m1');
        const bucket = new TestTerraformResource('bucket-1', {});
        const bucketTf = scope.addOctoTerraformResource(bucket);
        bucketTf.addTerraformResource('aws_s3_bucket', 'bucket-1', {});
        bucketTf.addTerraformResource('aws_s3_object', 'bucket-1-file-1', {}, { chain: false });
        bucketTf.addTerraformResource('aws_s3_object', 'bucket-1-file-2', {}, { chain: false });
        bucketTf.addTerraformResource('aws_s3_bucket_policy', 'bucket-1-policy', {});

        const mainTf = service.renderAllModules().get('m1')!.mainTf;
        expect(mainTf).not.toContain('depends_on = [aws_s3_object');
        expect(mainTf.match(/depends_on/g)).toHaveLength(1);
        expect(mainTf).toContain('depends_on = [aws_s3_bucket.bucket-1]');
      });

      it('should merge intra-resource and explicit-parent depends_on into a single list', () => {
        const scope = service.scope('m1');

        const vpc = new TestTerraformResource('vpc-1', {});
        scope.addOctoTerraformResource(vpc).addTerraformResource('aws_vpc', 'vpc-1', {});

        const subnet = new TestTerraformResource('subnet-1', {});
        const subnetTf = scope.addOctoTerraformResource(subnet, { explicitParents: [vpc] });
        subnetTf.addTerraformResource('aws_subnet', 'subnet-1a', {});
        subnetTf.addTerraformResource('aws_subnet', 'subnet-1b', {});

        const mainTf = service.renderAllModules().get('m1')!.mainTf;
        expect(mainTf).toContain('depends_on = [aws_vpc.vpc-1]');
        expect(mainTf).toContain('depends_on = [aws_vpc.vpc-1, aws_subnet.subnet-1a]');
      });
    });

    describe('cross-module wiring', () => {
      it('should correctly wire a three-level dependency chain', () => {
        const clusterScope = service.scope('cluster-module');
        const clusterResource = new TestTerraformResource('cluster-1', {});
        const clusterTf = clusterScope.addOctoTerraformResource(clusterResource);
        clusterTf.addTerraformResource('aws_eks_cluster', 'cluster-1', {});
        clusterTf.output({ ClusterId: clusterScope.raw('aws_eks_cluster.cluster-1.id') });

        const nodeGroupScope = service.scope('node-group-module');
        const nodeGroupResource = new TestTerraformResource('node-group-1', {});
        const nodeGroupTf = nodeGroupScope.addOctoTerraformResource(nodeGroupResource);
        nodeGroupTf.addTerraformResource('aws_eks_node_group', 'node-group-1', {
          cluster_id: nodeGroupScope.getRef(clusterResource, 'ClusterId'),
        });
        nodeGroupTf.output({ NodeGroupId: nodeGroupScope.raw('aws_eks_node_group.node-group-1.id') });

        const addonScope = service.scope('addon-module');
        const addonResource = new TestTerraformResource('addon-1', {});
        addonScope.addOctoTerraformResource(addonResource).addTerraformResource('aws_eks_addon', 'addon-1', {
          node_group_id: addonScope.getRef(nodeGroupResource, 'NodeGroupId'),
        });

        const files = service.renderAllModules();
        expect(files.get('node-group-module')!.mainTf).toContain('cluster_id = var.cluster_1_ClusterId');
        expect(files.get('node-group-module')!.terragruntHcl).toContain('dependency "cluster-module"');
        expect(files.get('addon-module')!.mainTf).toContain('node_group_id = var.node_group_1_NodeGroupId');
        expect(files.get('addon-module')!.terragruntHcl).toContain('dependency "node-group-module"');
        expect(files.get('addon-module')!.terragruntHcl).not.toContain('dependency "cluster-module"');
      });

      it('should handle a diamond dependency without false cycle errors', () => {
        const vpcScope = service.scope('vpc-module');
        const vpcResource = new TestTerraformResource('vpc-1', {});
        const vpcTf = vpcScope.addOctoTerraformResource(vpcResource);
        vpcTf.addTerraformResource('aws_vpc', 'vpc-1', {});
        vpcTf.output({ VpcId: vpcScope.raw('aws_vpc.vpc-1.id') });

        const publicSubnetScope = service.scope('public-subnet-module');
        const publicSubnetResource = new TestTerraformResource('public-subnet-1', {});
        const publicSubnetTf = publicSubnetScope.addOctoTerraformResource(publicSubnetResource);
        publicSubnetTf.addTerraformResource('aws_subnet', 'public-subnet-1', {
          vpc_id: publicSubnetScope.getRef(vpcResource, 'VpcId'),
        });
        publicSubnetTf.output({ SubnetId: publicSubnetScope.raw('aws_subnet.public-subnet-1.id') });

        const privateSubnetScope = service.scope('private-subnet-module');
        const privateSubnetResource = new TestTerraformResource('private-subnet-1', {});
        const privateSubnetTf = privateSubnetScope.addOctoTerraformResource(privateSubnetResource);
        privateSubnetTf.addTerraformResource('aws_subnet', 'private-subnet-1', {
          vpc_id: privateSubnetScope.getRef(vpcResource, 'VpcId'),
        });
        privateSubnetTf.output({ SubnetId: privateSubnetScope.raw('aws_subnet.private-subnet-1.id') });

        const routeTableScope = service.scope('route-table-module');
        const routeTableResource = new TestTerraformResource('route-table-1', {});
        routeTableScope
          .addOctoTerraformResource(routeTableResource)
          .addTerraformResource('aws_route_table', 'route-table-1', {
            private_subnet_id: routeTableScope.getRef(privateSubnetResource, 'SubnetId'),
            public_subnet_id: routeTableScope.getRef(publicSubnetResource, 'SubnetId'),
          });

        const files = service.renderAllModules();
        expect(files.get('route-table-module')!.terragruntHcl).toContain('dependency "public-subnet-module"');
        expect(files.get('route-table-module')!.terragruntHcl).toContain('dependency "private-subnet-module"');
      });

      it('should include only consumed outputs as mock_outputs in terragrunt', () => {
        const clusterScope = service.scope('cluster-module');
        const clusterResource = new TestTerraformResource('cluster-1', {});
        const clusterTf = clusterScope.addOctoTerraformResource(clusterResource);
        clusterTf.addTerraformResource('aws_eks_cluster', 'cluster-1', {});
        clusterTf.output({
          Arn: clusterScope.raw('aws_eks_cluster.cluster-1.arn'),
          Id: clusterScope.raw('aws_eks_cluster.cluster-1.id'),
          Name: clusterScope.raw('aws_eks_cluster.cluster-1.name'),
        });

        const nodeGroupScope = service.scope('node-group-module');
        const nodeGroupResource = new TestTerraformResource('node-group-1', {});
        nodeGroupScope
          .addOctoTerraformResource(nodeGroupResource)
          .addTerraformResource('aws_eks_node_group', 'node-group-1', {
            cluster_id: nodeGroupScope.getRef(clusterResource, 'Id'),
          });

        const { terragruntHcl, variablesTf } = service.renderAllModules().get('node-group-module')!;
        expect(terragruntHcl).toContain('"cluster-1-Id" = "mock-cluster-1-Id"');
        expect(terragruntHcl).not.toContain('cluster-1-Arn');
        expect(terragruntHcl).not.toContain('cluster-1-Name');
        expect(variablesTf).toContain('variable "cluster_1_Id" {}');
        expect(variablesTf).not.toContain('cluster_1_Arn');
      });

      it("should mock an external producer's entire-response output as an object keyed by consumed fields", () => {
        const igw = new TestExternalResource('igw-1', {});
        service.scope('igw-module').addOctoTerraformExternalResource(igw);

        const subnetScope = service.scope('subnet-module');
        const subnetResource = new TestTerraformResource('subnet-1', {});
        subnetScope.addOctoTerraformResource(subnetResource).addTerraformResource('aws_subnet', 'subnet-1', {
          gateway_id: subnetScope.getRef(igw, 'InternetGatewayId'),
          owner_id: subnetScope.getRef(igw, 'OwnerId'),
        });

        const { mainTf, terragruntHcl, variablesTf } = service.renderAllModules().get('subnet-module')!;
        expect(mainTf).toContain('gateway_id = var.igw_1.InternetGatewayId');
        expect(mainTf).toContain('owner_id = var.igw_1.OwnerId');
        expect(terragruntHcl).toContain(
          '"igw-1" = { InternetGatewayId = "mock-igw-1-InternetGatewayId", OwnerId = "mock-igw-1-OwnerId" }',
        );
        expect(variablesTf).toContain('variable "igw_1" {\n  type = map(string)\n}');
      });

      it('should throw when a cross-module dependency cycle is detected', () => {
        const m1 = service.scope('m1');
        const resourceA = new TestTerraformResource('resource-a', {});
        const resourceATf = m1.addOctoTerraformResource(resourceA);
        resourceATf.output({ KeyA: m1.raw('resource_a.a.id') });

        const m2 = service.scope('m2');
        const resourceB = new TestTerraformResource('resource-b', {});
        const resourceBTf = m2.addOctoTerraformResource(resourceB);
        resourceBTf.output({ KeyB: m2.raw('resource_b.b.id') });
        resourceBTf.addTerraformResource('resource_b', 'b', { a_ref: m2.getRef(resourceA, 'KeyA') });

        resourceATf.addTerraformResource('resource_a', 'a', { b_ref: m1.getRef(resourceB, 'KeyB') });

        expect(() => service.renderAllModules()).toThrow(
          'Found cross-module dependency cycle: m1 -> m2 -> m1! ' +
            'Edges: "m1" -> "m2" via ref "resource-b.KeyB"; "m2" -> "m1" via ref "resource-a.KeyA".',
        );
      });
    });

    describe('resource ID sanitization', () => {
      it('should sanitize IDs with special characters across output names, variable names, and TF identifiers', () => {
        const vpcScope = service.scope('vpc-module');
        const vpc = new TestTerraformResource('vpc/us-east-1/prod', {});
        const vpcTf = vpcScope.addOctoTerraformResource(vpc);
        vpcTf.addTerraformResource('aws_vpc', 'vpc/us-east-1/prod', {});
        vpcTf.output({ VpcId: vpcScope.raw('aws_vpc.vpc_us-east-1_prod.id') });

        const subnetScope = service.scope('subnet-module');
        const subnet = new TestTerraformResource('subnet-1', {});
        subnetScope
          .addOctoTerraformResource(subnet)
          .addTerraformResource('aws_subnet', 'subnet-1', { vpc_id: subnetScope.getRef(vpc, 'VpcId') });

        const files = service.renderAllModules();
        expect(files.get('vpc-module')!.outputsTf).toContain('output "vpc_us-east-1_prod-VpcId"');
        expect(files.get('subnet-module')!.variablesTf).toContain('variable "vpc_us_east_1_prod_VpcId" {}');
        expect(files.get('subnet-module')!.mainTf).toContain('vpc_id = var.vpc_us_east_1_prod_VpcId');
      });

      it('should throw when two cross-module refs produce the same auto-variable name', () => {
        // "res" + key "a_Id" and "res_a" + key "Id" both sanitize to the same variable name "res_a_Id".
        const producerScope = service.scope('producer-module');

        const resResource = new TestTerraformResource('res', {});
        const resTf = producerScope.addOctoTerraformResource(resResource);
        resTf.addTerraformResource('aws_resource', 'res', {});
        resTf.output({ a_Id: producerScope.raw('aws_resource.res.id') });

        const resAResource = new TestTerraformResource('res_a', {});
        const resATf = producerScope.addOctoTerraformResource(resAResource);
        resATf.addTerraformResource('aws_resource', 'res_a', {});
        resATf.output({ Id: producerScope.raw('aws_resource.res_a.id') });

        const consumerScope = service.scope('consumer-module');
        const consumerResource = new TestTerraformResource('consumer-1', {});
        const consumerTf = consumerScope.addOctoTerraformResource(consumerResource);
        consumerTf.addTerraformResource('aws_resource', 'consumer-1', {
          first_ref: consumerScope.getRef(resResource, 'a_Id'),
          second_ref: consumerScope.getRef(resAResource, 'Id'),
        });

        expect(() => service.renderAllModules()).toThrow(
          'Variable "res_a_Id" maps to both outputs "res-a_Id" and "res_a-Id"! ' +
            'Rename one of the resources or response keys.',
        );
      });
    });
  });

  // ── Stage 7: Lifecycle ─────────────────────────────────────────────────────

  describe('reset()', () => {
    it('should clear all modules so getModuleIds returns empty', () => {
      const scope = service.scope('m1');
      const vpc = new TestTerraformResource('vpc-1', {});
      const vpcTf = scope.addOctoTerraformResource(vpc);
      vpcTf.addTerraformResource('aws_resource', 'vpc-1', {});
      vpcTf.output({ VpcId: scope.raw('aws_resource.vpc-1.id') });

      service.reset();

      expect(service.getModuleIds()).toEqual([]);
    });

    it('should make previously-registered resources inaccessible after reset', () => {
      const scope = service.scope('m1');
      const vpc = new TestTerraformResource('vpc-1', {});
      const vpcTf = scope.addOctoTerraformResource(vpc);
      vpcTf.output({ VpcId: scope.raw('aws_resource.vpc-1.id') });

      service.reset();

      const scope2 = service.scope('m2');
      const subnet = new TestTerraformResource('subnet-1', {});
      scope2
        .addOctoTerraformResource(subnet)
        .addTerraformResource('aws_resource', 'subnet-1', { dep: scope2.getRef(vpc, 'VpcId') });

      expect(() => service.renderAllModules()).toThrow('Resource "vpc-1" not found in Octo Terraform!');
    });

    it('should clear the sanitized-ID map so a previously-colliding ID can be re-registered', () => {
      const scope = service.scope('m1');
      scope.addOctoTerraformResource(new TestTerraformResource('vpc/1', {}));
      expect(() => scope.addOctoTerraformResource(new TestTerraformResource('vpc-1', {}))).toThrow();

      service.reset();

      const scope2 = service.scope('m2');
      expect(() => scope2.addOctoTerraformResource(new TestTerraformResource('vpc-1', {}))).not.toThrow();
    });
  });
});
