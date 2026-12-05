import { Model, Subnet } from '@quadnix/octo';
import { AwsServerlessSubnetSchema } from './aws-serverless-subnet.schema.js';

/**
 * @internal
 */
@Model<AwsServerlessSubnet>('@octo', 'subnet', AwsServerlessSubnetSchema, { createsNothing: true })
export class AwsServerlessSubnet extends Subnet {
  /**
   * @internal
   */
  static override async unSynth(subnet: AwsServerlessSubnetSchema): Promise<AwsServerlessSubnet> {
    return new AwsServerlessSubnet(subnet.subnetName);
  }
}
