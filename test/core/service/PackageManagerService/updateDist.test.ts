import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { JSONBuilder } from '@cnpmjs/packument';
import { app } from '@eggjs/mock/bootstrap';

import { calculateIntegrity } from '../../../../app/common/PackageUtil.ts';
import type { PackageVersion } from '../../../../app/core/entity/PackageVersion.ts';
import { PackageManagerService } from '../../../../app/core/service/PackageManagerService.ts';
import { DistRepository } from '../../../../app/repository/DistRepository.ts';
import { PackageRepository } from '../../../../app/repository/PackageRepository.ts';
import { TestUtil } from '../../../../test/TestUtil.ts';

type DistName = 'manifestDist' | 'abbreviatedDist' | 'readmeDist' | 'tarDist';

describe('test/core/service/PackageManagerService/updateDist.test.ts', () => {
  let packageManagerService: PackageManagerService;
  let packageRepository: PackageRepository;
  let distRepository: DistRepository;
  let before: PackageVersion;

  async function findPackageVersion() {
    const pkg = await packageRepository.findPackage('@cnpm', 'update-dist');
    assert.ok(pkg);
    const pkgVersion = await packageRepository.findPackageVersion(pkg.packageId, '1.0.0');
    assert.ok(pkgVersion);
    return { pkg, pkgVersion };
  }

  // every row must describe the stored file, and only the changed dists may differ from before
  async function assertDists(changed: DistName[]) {
    const { pkgVersion } = await findPackageVersion();
    for (const name of ['manifestDist', 'abbreviatedDist', 'readmeDist', 'tarDist'] as const) {
      const { size, shasum, integrity } = pkgVersion[name];
      const bytes = await distRepository.readDistBytes(pkgVersion[name]);
      assert.ok(bytes, name);
      assert.deepEqual({ size, shasum, integrity }, { size: bytes.length, ...(await calculateIntegrity(bytes)) }, name);
      assert.equal(integrity !== before[name].integrity, changed.includes(name), name);
      assert.equal(pkgVersion[name].path, before[name].path, name);
    }
    return pkgVersion;
  }

  beforeEach(async () => {
    packageManagerService = await app.getEggObject(PackageManagerService);
    packageRepository = await app.getEggObject(PackageRepository);
    distRepository = await app.getEggObject(DistRepository);
    await TestUtil.createPackage({ name: '@cnpm/update-dist', version: '1.0.0' });
    before = (await findPackageVersion()).pkgVersion;
    await assertDists([]);
  });

  afterEach(async () => {
    await TestUtil.truncateDatabase();
  });

  it('should save the new size and integrity on savePackageVersionManifest()', async () => {
    const { pkgVersion } = await findPackageVersion();
    await packageManagerService.savePackageVersionManifest(pkgVersion, { foo: '中文' }, { libc: ['glibc'] });

    const after = await assertDists(['manifestDist', 'abbreviatedDist']);
    const manifest = await distRepository.readDistBytesToJSON<{ foo?: string }>(after.manifestDist);
    assert.equal(manifest?.foo, '中文');
    const abbreviated = await distRepository.readDistBytesToJSON<{ libc?: string[] }>(after.abbreviatedDist);
    assert.deepEqual(abbreviated?.libc, ['glibc']);
  });

  it('should save the new size and integrity on savePackageVersionManifestWithBuilder()', async () => {
    const { pkgVersion } = await findPackageVersion();
    const manifest = new JSONBuilder(Buffer.from('{"name":"@cnpm/update-dist","foo":"中文"}'));
    await packageManagerService.savePackageVersionManifestWithBuilder(pkgVersion, manifest);
    await assertDists(['manifestDist']);

    const abbreviated = new JSONBuilder(Buffer.from('{"name":"@cnpm/update-dist"}'));
    await packageManagerService.savePackageVersionManifestWithBuilder(pkgVersion, manifest, abbreviated);
    await assertDists(['manifestDist', 'abbreviatedDist']);
  });

  it('should save the new size and integrity on saveDeprecatedVersions()', async () => {
    const { pkg } = await findPackageVersion();
    await packageManagerService.saveDeprecatedVersions(pkg, [{ version: '1.0.0', deprecated: 'use 2.0.0' }]);
    await assertDists(['manifestDist', 'abbreviatedDist']);
  });

  it('should save the new size and integrity on savePackageVersionReadme()', async () => {
    const { pkgVersion } = await findPackageVersion();
    const dir = await mkdtemp(join(tmpdir(), 'cnpmcore-update-dist-'));
    try {
      const readmeFile = join(dir, 'README.md');
      await writeFile(readmeFile, '# 你好 update-dist\n');
      await packageManagerService.savePackageVersionReadme(pkgVersion, readmeFile);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }

    const after = await assertDists(['readmeDist']);
    assert.equal(await distRepository.readDistBytesToString(after.readmeDist), '# 你好 update-dist\n');
  });
});
