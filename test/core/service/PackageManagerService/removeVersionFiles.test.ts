import assert from 'node:assert/strict';

import { app, mock } from '@eggjs/mock/bootstrap';

import { calculateIntegrity } from '../../../../app/common/PackageUtil.ts';
import { PackageManagerService } from '../../../../app/core/service/PackageManagerService.ts';
import { PackageVersionFileService } from '../../../../app/core/service/PackageVersionFileService.ts';
import { NFSClientAdapter } from '../../../../app/infra/NFSClientAdapter.ts';
import { Dist } from '../../../../app/repository/model/Dist.ts';
import { PackageRepository } from '../../../../app/repository/PackageRepository.ts';
import { PackageVersionFileRepository } from '../../../../app/repository/PackageVersionFileRepository.ts';
import { TestUtil } from '../../../../test/TestUtil.ts';

describe('test/core/service/PackageManagerService/removeVersionFiles.test.ts', () => {
  async function createVersionWithFiles() {
    const tarball = await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz');
    await TestUtil.createPackage({
      name: '@cnpm/remove-files',
      version: '1.0.0',
      attachment: { data: tarball.toString('base64'), length: tarball.length },
      dist: await calculateIntegrity(tarball),
    });
    const packageRepository = await app.getEggObject(PackageRepository);
    const pkg = await packageRepository.findPackage('@cnpm', 'remove-files');
    assert.ok(pkg);
    const version = await packageRepository.findPackageVersion(pkg.packageId, '1.0.0');
    assert.ok(version);
    const service = await app.getEggObject(PackageVersionFileService);
    const files = await service.syncPackageVersionFiles(version);
    assert.deepEqual(files.map((file) => file.path).sort(), ['/lib/index.js', '/package.json']);
    return { pkg, version, files };
  }

  it('removes extracted files from storage and the database even after unpkg is disabled', async () => {
    const { pkg, version, files } = await createVersionWithFiles();
    const manager = await app.getEggObject(PackageManagerService);
    const fileRepository = await app.getEggObject(PackageVersionFileRepository);
    const nfs = await app.getEggObject(NFSClientAdapter);
    mock(app.config.cnpmcore, 'enableUnpkg', false);

    await manager.unpublishPackage(pkg);

    assert.equal(await fileRepository.hasPackageVersionFiles(version.packageVersionId), false);
    for (const { dist } of files) {
      assert.ok(!(await Dist.findOne({ distId: dist.distId })));
      const bytes = await nfs.readBytes(dist.path).catch((err) => {
        // OSS reports a missing object as an error.
        assert.equal(err.status, 404);
      });
      assert.equal(bytes, undefined);
    }
  });

  for (const [client, missing] of [
    ['OSS', { status: 404 }],
    ['S3', { $metadata: { httpStatusCode: 404 } }],
  ] as const) {
    it(`keeps file records for retry if storage removal fails (${client})`, async () => {
      const { pkg, version, files } = await createVersionWithFiles();
      const manager = await app.getEggObject(PackageManagerService);
      const fileRepository = await app.getEggObject(PackageVersionFileRepository);
      const nfs = await app.getEggObject(NFSClientAdapter);
      const remove = nfs.remove.bind(nfs);
      let failRemoval = true;
      mock(nfs, 'remove', async (path: string) => {
        if (failRemoval && path.includes('/files/')) throw new Error('file removal failed');
        if (!failRemoval && path === version.tarDist.path) {
          // Some storage adapters report a missing object on the second delete.
          throw Object.assign(new Error('already removed'), missing);
        }
        await remove(path);
      });

      await assert.rejects(manager.unpublishPackage(pkg), /file removal failed/);

      assert.ok(await fileRepository.hasPackageVersionFiles(version.packageVersionId));
      for (const { dist } of files) {
        assert.ok(await Dist.findOne({ distId: dist.distId }));
      }

      failRemoval = false;
      await manager.unpublishPackage(pkg);
      assert.equal(await fileRepository.hasPackageVersionFiles(version.packageVersionId), false);
    });
  }
});
