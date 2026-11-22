import { BaseResourceSchema, Schema, Validate } from '@quadnix/octo';

/**
 * `AlbSchema` is the schema of the `Alb` resource: an Application Load Balancer, which spreads HTTP
 * requests across its targets.
 * Terraform provisions it as
 * [`aws_lb`](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/lb).
 *
 * @group Resources/Alb
 *
 * @hideconstructor
 *
 * @overrideProperty parents - This resource has parents.
 * ```mermaid
 * graph TD;
 *   sg((Security<br>Group)) --> alb((Alb))
 *   subnet((Subnet)) --> alb
 * ```
 * @overrideProperty resourceId - The resource id is of format `alb-<region-id>-<alb-name>`
 */
export class AlbSchema extends BaseResourceSchema {
  /**
   * Input properties.
   * * `properties.awsAccountId` - The AWS account id.
   * * `properties.awsRegionId` - The AWS region id.
   * * `properties.IpAddressType` - The IP address type. Possible values are `ipv4`.
   * * `properties.Name` - The name of the ALB.
   * * `properties.Scheme` - The scheme of the ALB. Possible values are `internet-facing`.
   * * `properties.Type` - The type of the ALB. Possible values are `application`.
   */
  @Validate({
    destruct: (value: AlbSchema['properties']): string[] => [
      value.awsAccountId,
      value.awsRegionId,
      value.IpAddressType,
      value.Name,
      value.Scheme,
      value.Type,
    ],
    options: { minLength: 1 },
  })
  override properties = Schema<{
    awsAccountId: string;
    awsRegionId: string;
    IpAddressType: 'ipv4';
    Name: string;
    Scheme: 'internet-facing';
    Type: 'application';
  }>();

  /**
   * Saved response.
   * * `response.DNSName` - The DNS name of the ALB.
   * * `response.LoadBalancerArn` - The ARN of the ALB.
   */
  @Validate({
    destruct: (value: AlbSchema['response']): string[] => {
      const subjects: string[] = [];
      if (value.DNSName) {
        subjects.push(value.DNSName);
      }
      if (value.LoadBalancerArn) {
        subjects.push(value.LoadBalancerArn);
      }
      return subjects;
    },
    options: { minLength: 1 },
  })
  override response = Schema<{
    DNSName?: string;
    LoadBalancerArn?: string;
  }>({
    DNSName: 'mock-alb-0000000000.us-east-1.elb.amazonaws.com',
    LoadBalancerArn: 'arn:aws:elasticloadbalancing:us-east-1:000000000000:loadbalancer/app/mock-alb/0123456789abcdef',
  });
}
