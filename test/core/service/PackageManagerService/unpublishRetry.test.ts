import assert from 'node:assert/strict';

import { app, mock } from '@eggjs/mock/bootstrap';

import { NFSAdapter } from '../../../../app/common/adapter/NFSAdapter.ts';
import { TaskType } from '../../../../app/common/enum/Task.ts';
import { calculateIntegrity } from '../../../../app/common/PackageUtil.ts';
import type { Package } from '../../../../app/core/entity/Package.ts';
import { PACKAGE_UNPUBLISHED, PACKAGE_VERSION_ADDED } from '../../../../app/core/event/index.ts';
import { CacheService } from '../../../../app/core/service/CacheService.ts';
import { PackageManagerService } from '../../../../app/core/service/PackageManagerService.ts';
import { PackageSearchService } from '../../../../app/core/service/PackageSearchService.ts';
import { TaskService } from '../../../../app/core/service/TaskService.ts';
import { ChangeRepository } from '../../../../app/repository/ChangeRepository.ts';
import { DistRepository } from '../../../../app/repository/DistRepository.ts';
import { Change } from '../../../../app/repository/model/Change.ts';
import { Task } from '../../../../app/repository/model/Task.ts';
import { PackageRepository } from '../../../../app/repository/PackageRepository.ts';
import { type TestUser, TestUtil } from '../../../../test/TestUtil.ts';

describe('test/core/service/PackageManagerService/unpublishRetry.test.ts', () => {
  const targetName = '@cnpm/unpublish-retry';
  let packages: PackageRepository;
  let dists: DistRepository;
  let manager: PackageManagerService;
  let tasks: TaskService;
  let publisher: TestUser;
  let events: Promise<unknown>[];
  let searchRemovals: string[];

  async function reload() {
    const pkg = await packages.findPackage('@cnpm', 'unpublish-retry');
    assert.ok(pkg?.manifestsDist && pkg.abbreviatedsDist);
    return pkg;
  }

  beforeEach(async () => {
    packages = await app.getEggObject(PackageRepository);
    dists = await app.getEggObject(DistRepository);
    manager = await app.getEggObject(PackageManagerService);
    tasks = await app.getEggObject(TaskService);
    const waiter = await app.getEventWaiter();
    const added = waiter.await(PACKAGE_VERSION_ADDED);
    ({ user: publisher } = await TestUtil.createPackage({
      name: targetName,
      version: '1.1.0',
      description: 'A test module',
    }));
    await added;

    // Wait for each actual event to finish before counting changes and webhook tasks.
    mock(app.config.cnpmcore, 'hookEnable', true);
    mock(app.config.cnpmcore, 'enableElasticsearch', true);
    searchRemovals = [];
    mock(await app.getEggObject(PackageSearchService), 'removePackage', async (fullname: string) => {
      searchRemovals.push(fullname);
    });
    events = [];
    const bus = manager['eventBus'];
    const emit = bus.emit;
    mock(bus, 'emit', (event: string, ...args: unknown[]) => {
      if (event === PACKAGE_UNPUBLISHED) events.push(waiter.await(event));
      return Reflect.apply(emit, bus, [event, ...args]);
    });
  });

  // The search index and cache listeners can run again on a retry, the change and its webhook can't.
  async function assertNotifications(count: number, eventCount = count) {
    await Promise.all(events);
    assert.equal(events.length, eventCount);
    assert.equal((await Change.find({ targetName, type: PACKAGE_UNPUBLISHED })).length, count);
    assert.equal((await Task.find({ targetName, type: TaskType.CreateHook })).length, count);
    assert.equal(await tasks.getTaskQueueLength(TaskType.CreateHook), count);
    assert.deepEqual(searchRemovals, Array(eventCount).fill(targetName));
  }

  async function assertManifests(originalTime?: string) {
    const pkg = await reload();
    let unpublished = originalTime;
    for (const dist of [pkg.manifestsDist, pkg.abbreviatedsDist]) {
      assert.ok(dist);
      const bytes = await dists.readDistBytesToBuffer(dist);
      assert.ok(bytes);
      const time = JSON.parse(bytes.toString()).time.unpublished as string;
      assert.ok(time);
      unpublished ??= time;
      assert.equal(time, unpublished);
      const { shasum, integrity } = await calculateIntegrity(bytes);
      assert.equal(dist.size, bytes.length);
      assert.equal(dist.shasum, shasum);
      assert.equal(dist.integrity, integrity);
    }
    assert.ok(unpublished);
    return unpublished;
  }

  it('cleans up a legacy unpublish without changing its time or notifying subscribers again', async () => {
    const pkg = await reload();
    const unpublished = '2026-01-01T00:00:00.000Z';
    // Earlier versions replaced both manifests but kept the old checksums, tags and description.
    await packages.removePackageVersions(pkg.packageId);
    const bytes = Buffer.from(
      JSON.stringify({
        _id: targetName,
        name: targetName,
        time: { created: pkg.createdAt, modified: pkg.updatedAt, unpublished },
        'dist-tags': {},
      }),
    );
    for (const dist of [pkg.manifestsDist, pkg.abbreviatedsDist]) {
      assert.ok(dist);
      await dists.saveDist(dist, bytes);
    }
    manager['eventBus'].emit(PACKAGE_UNPUBLISHED, targetName);
    await assertNotifications(1);
    assert.deepEqual(await manager.distTags(pkg), { latest: '1.1.0' });
    assert.equal(pkg.description, 'A test module');

    const cache = await app.getEggObject(CacheService);
    await cache.savePackageEtagAndManifests(targetName, true, 'old', Buffer.from('{}'));
    await manager.unpublishPackage(await reload());

    await assertNotifications(1);
    assert.equal(await cache.getPackageManifests(targetName, true), null);
    assert.deepEqual(await manager.distTags(pkg), {});
    assert.equal((await reload()).description, '');
    await assertManifests(unpublished);
  });

  for (const missing of ['full', 'abbreviated']) {
    it(`repairs a missing ${missing} manifest without changing the unpublish time or notifying again`, async () => {
      await manager.unpublishPackage(await reload());
      await assertNotifications(1);
      const unpublished = await assertManifests();
      const pkg = await reload();
      const dist = missing === 'full' ? pkg.manifestsDist : pkg.abbreviatedsDist;
      assert.ok(dist);
      await dists.destroyDist(dist);

      await manager.unpublishPackage(await reload());
      await assertNotifications(1);
      await assertManifests(unpublished);
    });
  }

  it('recreates a missing manifest record after an earlier unpublish', async () => {
    await manager.unpublishPackage(await reload());
    await assertNotifications(1);
    const unpublished = await assertManifests();
    await packages.removePackageDist(await reload(), false);

    const pkg = await packages.findPackage('@cnpm', 'unpublish-retry');
    assert.ok(pkg && !pkg.abbreviatedsDist?.path);
    await manager.unpublishPackage(pkg);
    await assertNotifications(1);
    await assertManifests(unpublished);
  });

  for (const when of ['before', 'after']) {
    it(`notifies once when storage times out ${when} deleting the pending marker`, async () => {
      const pkg = await reload();
      const marker = `/pending-unpublishes/${pkg.packageId}.json`;
      const nfs = await app.getEggObject(NFSAdapter);
      const remove = nfs.remove.bind(nfs);
      let timedOut = false;
      mock(nfs, 'remove', async (key: string) => {
        if (key !== marker || timedOut) return await remove(key);
        timedOut = true;
        if (when === 'after') await remove(key);
        throw Object.assign(new Error('marker deletion timed out'), { code: 'ETIMEDOUT' });
      });

      await manager.unpublishPackage(pkg);
      await assertNotifications(1);
      assert.ok(timedOut);
      const unpublished = await assertManifests();

      await manager.unpublishPackage(await reload());
      await assertNotifications(1, when === 'before' ? 2 : 1);
      await assertManifests(unpublished);
      const bytes = await nfs.getBytes(marker).catch((err) => assert.equal(err.status, 404));
      assert.equal(bytes, undefined);
    });
  }

  it('removes the package from search when the first attempt stopped after recording the change', async () => {
    const changes = await app.getEggObject(ChangeRepository);
    const addChangeOnce = changes.addChangeOnce.bind(changes);
    let failOnce = true;
    mock(changes, 'addChangeOnce', async (...args: Parameters<typeof addChangeOnce>) => {
      const added = await addChangeOnce(...args);
      if (failOnce) {
        failOnce = false;
        throw new Error('worker stopped');
      }
      return added;
    });
    await assert.rejects(manager.unpublishPackage(await reload()), /worker stopped/);
    assert.deepEqual(searchRemovals, []);

    await manager.unpublishPackage(await reload());
    await Promise.all(events);
    assert.deepEqual(searchRemovals, [targetName]);
    assert.equal((await Change.find({ targetName, type: PACKAGE_UNPUBLISHED })).length, 1);
    assert.equal((await Task.find({ targetName, type: TaskType.CreateHook })).length, 1);
  });

  it('notifies again after an old marker and a replacement that never arrived', async () => {
    const nfs = await app.getEggObject(NFSAdapter);
    const remove = nfs.remove.bind(nfs);
    let failOnce = true;
    mock(nfs, 'remove', async (key: string) => {
      if (failOnce && key.startsWith('/pending-unpublishes/')) {
        failOnce = false;
        throw new Error('marker deletion failed');
      }
      await remove(key);
    });
    await manager.unpublishPackage(await reload());
    await assertNotifications(1);
    assert.equal(failOnce, false);

    mock(app.config.cnpmcore, 'hookEnable', false);
    const added = (await app.getEventWaiter()).await(PACKAGE_VERSION_ADDED);
    await app
      .httpRequest()
      .put(`/${targetName}`)
      .set('authorization', publisher.authorization)
      .set('user-agent', publisher.ua)
      .send(await TestUtil.getFullPackage({ name: targetName, version: '1.1.0' }))
      .expect(201);
    await added;
    mock(app.config.cnpmcore, 'hookEnable', true);
    const pkg = await reload();
    const version = await packages.findPackageVersion(pkg.packageId, '1.1.0');
    assert.ok(version);
    // forceSyncHistory removes the version, but cannot publish it again.
    await manager.removePackageVersion(pkg, version, true, true);
    await assertNotifications(1);
    await manager.unpublishPackage(await reload());
    await assertNotifications(2);
  });

  it('rolls back the change if the webhook task cannot be saved', async () => {
    const create = Task.create.bind(Task);
    let failOnce = true;
    mock(Task, 'create', async (...args: unknown[]) => {
      if (failOnce) {
        failOnce = false;
        throw new Error('webhook task write failed');
      }
      return Reflect.apply(create, Task, args);
    });
    await assert.rejects(manager.unpublishPackage(await reload()), /webhook task write failed/);
    await assertNotifications(0);
    await manager.unpublishPackage(await reload());
    await assertNotifications(1);
  });

  it('finishes the last database write and notifies once on retry', async () => {
    const save = packages.savePackageDist.bind(packages);
    let failOnce = true;
    mock(packages, 'savePackageDist', async (pkg: Package, full: boolean) => {
      if (!full && failOnce) {
        failOnce = false;
        throw new Error('abbreviated manifest write failed');
      }
      await save(pkg, full);
    });

    await assert.rejects(manager.unpublishPackage(await reload()), /abbreviated manifest write failed/);
    await assertNotifications(0);
    const interrupted = await reload();
    assert.ok(interrupted.abbreviatedsDist);
    const stored = await dists.readDistBytesToJSON<{ time: { unpublished: string } }>(interrupted.abbreviatedsDist);
    assert.ok(stored?.time.unpublished);

    await manager.unpublishPackage(interrupted);
    await assertNotifications(1);
    await assertManifests(stored.time.unpublished);
    await manager.unpublishPackage(await reload());
    await assertNotifications(1);
  });
});
