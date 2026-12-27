import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';

import { app } from '@eggjs/mock/bootstrap';

import { getScopeAndName } from '../../app/common/PackageUtil.ts';
import { Package } from '../../app/core/entity/Package.ts';
import { PackageManagerService } from '../../app/core/service/PackageManagerService.ts';
import { UserService } from '../../app/core/service/UserService.ts';
import { PackageRepository } from '../../app/repository/PackageRepository.ts';
import { TestUtil } from '../../test/TestUtil.ts';

describe('test/repository/PackageRepository.test.ts', () => {
  let packageRepository: PackageRepository;
  let packageManagerService: PackageManagerService;
  let userService: UserService;

  describe('listPackageIdsByFullnames', () => {
    it('should find packages of several scopes and leave out missing ones', async () => {
      packageRepository = await app.getEggObject(PackageRepository);
      const fullnames = ['changes-foo', '@cnpm/foo', '@cnpm/bar', '@other/foo'];
      const packageIds = new Map<string, string>();
      for (const fullname of fullnames) {
        const [scope, name] = getScopeAndName(fullname);
        const pkg = Package.create({ scope, name, isPrivate: true, description: '', registryId: '' });
        await packageRepository.savePackage(pkg);
        packageIds.set(fullname, pkg.packageId);
      }

      assert.deepEqual(await packageRepository.listPackageIdsByFullnames([]), []);
      assert.deepEqual(await packageRepository.listPackageIdsByFullnames(['@cnpm/none']), []);
      // @other/bar doesn't exist: scopes and names are not mixed
      const pkgs = await packageRepository.listPackageIdsByFullnames([...fullnames, '@other/bar', '@cnpm/none']);
      assert.deepEqual(new Map(pkgs.map((pkg) => [pkg.fullname, pkg.packageId])), packageIds);
      assert.equal(pkgs.length, fullnames.length);
    });
  });

  describe('queryTotal', () => {
    beforeEach(async () => {
      packageRepository = await app.getEggObject(PackageRepository);
      packageManagerService = await app.getEggObject(PackageManagerService);
      userService = await app.getEggObject(UserService);
    });
    it('should work', async () => {
      const { packageCount, packageVersionCount } = await packageRepository.queryTotal();
      const { user } = await userService.create({
        name: 'test-user',
        password: 'this-is-password',
        email: 'hello@example.com',
        ip: '127.0.0.1',
      });
      await packageManagerService.publish(
        {
          dist: {
            content: Buffer.alloc(0),
          },
          tags: [''],
          scope: '',
          name: 'foo',
          description: 'foo description',
          packageJson: await TestUtil.getFullPackage({ name: 'foo' }),
          readme: '',
          version: '1.0.0',
          isPrivate: true,
        },
        user,
      );
      await setTimeout(1000);
      const res = await packageRepository.queryTotal();
      assert.ok(res.packageCount >= packageCount);
      assert.ok(res.packageVersionCount > packageVersionCount);
    });
  });
});
