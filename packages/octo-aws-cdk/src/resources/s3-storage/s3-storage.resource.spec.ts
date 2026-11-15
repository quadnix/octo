import { DependencyRelationship, DiffAction, MatchingResource } from '@quadnix/octo';
import { IamRole } from '../iam-role/iam-role.resource.js';
import type { PrincipalResourceSchema, S3StorageSchema } from './index.schema.js';
import { S3Storage } from './s3-storage.resource.js';

function createS3Storage(): S3Storage {
  return new S3Storage('bucket-receipts', {
    awsAccountId: '123456789012',
    awsRegionId: 'us-east-1',
    Bucket: 'receipts',
    permissions: [],
  } as unknown as S3StorageSchema['properties']);
}

function createIamRole(): IamRole {
  return new IamRole('iam-role-ServerRole-backend', {
    awsAccountId: '123456789012',
    policies: [{ policy: 'ecs-tasks.amazonaws.com', policyId: 'assume-role', policyType: 'assume-role-policy' }],
    rolename: 'ServerRole-backend',
  });
}

describe('S3Storage UT', () => {
  describe('addPermission()', () => {
    it('should throw when a CloudFront distribution is given write access', () => {
      const s3Storage = createS3Storage();

      expect(() =>
        s3Storage.addPermission(
          new MatchingResource(createIamRole()) as unknown as MatchingResource<PrincipalResourceSchema>,
          'uploads',
          { allowRead: true, allowWrite: true, principalType: 'cloudfront' },
        ),
      ).toThrow('A CloudFront distribution cannot write to a bucket!');
    });

    it('should order itself against the principal it admits', () => {
      const s3Storage = createS3Storage();
      const iamRole = createIamRole();

      s3Storage.addPermission(
        new MatchingResource(iamRole) as unknown as MatchingResource<PrincipalResourceSchema>,
        'uploads',
        { allowRead: true, allowWrite: false, principalType: 'aws' },
      );

      const storageToPrincipal = s3Storage.getDependency(iamRole, DependencyRelationship.CHILD)!;
      const principalToStorage = iamRole.getDependency(s3Storage, DependencyRelationship.PARENT)!;

      // The principal exists before the bucket policy names it, and leaves the policy before it goes.
      expect(
        storageToPrincipal.hasMatchingBehavior('update-permissions', DiffAction.UPDATE, 'resourceId', DiffAction.ADD),
      ).toBe(true);
      expect(
        principalToStorage.hasMatchingBehavior(
          'resourceId',
          DiffAction.DELETE,
          'update-permissions',
          DiffAction.UPDATE,
        ),
      ).toBe(true);
    });
  });
});
