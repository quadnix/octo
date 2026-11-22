import { BaseResourceSchema, Schema, Validate } from '@quadnix/octo';

/**
 * `NatGatewaySchema` is the schema of the `NatGateway` resource: a NAT gateway, through which a
 * private subnet reaches the internet without being reachable from it.
 * Terraform provisions it as
 * [`aws_nat_gateway`](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/nat_gateway) and
 * [`aws_eip`](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/eip).
 *
 * @group Resources/NatGateway
 *
 * @hideconstructor
 *
 * @overrideProperty parents - This resource has parents.
 * ```mermaid
 * graph TD;
 *   vpc((Vpc)) --> nat_gateway((Nat<br>Gateway))
 *   internet_gateway((Internet<br>Gateway)) --> nat_gateway
 *   subnet((Subnet)) --> nat_gateway
 * ```
 * @overrideProperty resourceId - The resource id is of format `nat-gateway-<subnet-id>`
 */
export class NatGatewaySchema extends BaseResourceSchema {
  /**
   * Input properties.
   * * `properties.awsAccountId` - The AWS account id.
   * * `properties.awsRegionId` - The AWS region id.
   * * `properties.ConnectivityType` - The connectivity type. Possible values are `public`.
   */
  @Validate({
    destruct: (value: NatGatewaySchema['properties']): string[] => [
      value.awsAccountId,
      value.awsRegionId,
      value.ConnectivityType,
    ],
    options: { minLength: 1 },
  })
  override properties = Schema<{
    awsAccountId: string;
    awsRegionId: string;
    ConnectivityType: 'public';
  }>();

  /**
   * Saved response.
   * * `response.AllocationId` - The allocation id representing relationship between nat gateway and subnet.
   * * `response.NatGatewayId` - The nat gateway id.
   */
  @Validate({
    destruct: (value: NatGatewaySchema['response']): string[] => {
      const subjects: string[] = [];
      if (value.AllocationId) {
        subjects.push(value.AllocationId);
      }
      if (value.NatGatewayId) {
        subjects.push(value.NatGatewayId);
      }
      return subjects;
    },
    options: { minLength: 1 },
  })
  override response = Schema<{
    AllocationId?: string;
    NatGatewayId?: string;
  }>({
    AllocationId: 'eipalloc-0123456789abcdef0',
    NatGatewayId: 'nat-0123456789abcdef0',
  });
}
