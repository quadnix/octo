import { BaseResourceSchema, Schema, Validate } from '@quadnix/octo';

/**
 * `InternetGatewaySchema` is the schema of the `InternetGateway` resource: an internet gateway,
 * which connects a VPC to the internet.
 * Terraform provisions it as
 * [`aws_internet_gateway`](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/internet_gateway).
 *
 * @group Resources/InternetGateway
 *
 * @hideconstructor
 *
 * @overrideProperty parents - This resource has parents.
 * ```mermaid
 * graph TD;
 *   vpc((Vpc)) --> igw((Internet<br>Gateway))
 * ```
 * @overrideProperty resourceId - The resource id is of format `igw-<region-id>`
 */
export class InternetGatewaySchema extends BaseResourceSchema {
  /**
   * Input properties.
   * * `properties.awsAccountId` - The AWS account id.
   * * `properties.awsRegionId` - The AWS region id.
   * * `properties.internetGatewayName` - The name of the internet gateway.
   */
  @Validate({
    destruct: (value: InternetGatewaySchema['properties']): string[] => [
      value.awsAccountId,
      value.awsRegionId,
      value.internetGatewayName,
    ],
    options: { minLength: 1 },
  })
  override properties = Schema<{
    awsAccountId: string;
    awsRegionId: string;
    internetGatewayName: string;
  }>();

  /**
   * Saved response.
   * * `response.InternetGatewayArn` - The ARN of the internet gateway.
   * * `response.InternetGatewayId` - The ID of the internet gateway.
   */
  @Validate({
    destruct: (value: InternetGatewaySchema['response']): string[] => {
      const subjects: string[] = [];
      if (value.InternetGatewayArn) {
        subjects.push(value.InternetGatewayArn);
      }
      if (value.InternetGatewayId) {
        subjects.push(value.InternetGatewayId);
      }
      return subjects;
    },
    options: { minLength: 1 },
  })
  override response = Schema<{
    InternetGatewayArn?: string;
    InternetGatewayId?: string;
  }>({
    InternetGatewayArn: 'arn:aws:ec2:us-east-1:000000000000:internet-gateway/igw-0123456789abcdef0',
    InternetGatewayId: 'igw-0123456789abcdef0',
  });
}
