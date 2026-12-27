import assert from 'node:assert/strict';

import { app, mock } from '@eggjs/mock/bootstrap';

import { CacheAdapter } from '../../../../app/common/adapter/CacheAdapter.ts';
import { TaskType } from '../../../../app/common/enum/Task.ts';
import { PACKAGE_UNPUBLISHED, PACKAGE_VERSION_ADDED } from '../../../../app/core/event/index.ts';
import { CacheService } from '../../../../app/core/service/CacheService.ts';
import { PackageSearchService } from '../../../../app/core/service/PackageSearchService.ts';
import { Change } from '../../../../app/repository/model/Change.ts';
import { Task } from '../../../../app/repository/model/Task.ts';
import { PackageRepository } from '../../../../app/repository/PackageRepository.ts';
import { TestUtil, type TestUser } from '../../../../test/TestUtil.ts';

describe('test/port/controller/package/RemovePackageVersionController.test.ts', () => {
  let packageRepository: PackageRepository;
  let publisher: TestUser;
  beforeEach(async () => {
    publisher = await TestUtil.createUser();
    packageRepository = await app.getEggObject(PackageRepository);
  });

  describe('[DELETE /:fullname/-/:filenameWithVersion.tgz/-rev/:rev] remove()', () => {
    it('should remove public package version success on admin action', async () => {
      mock(app.config.cnpmcore, 'allowPublishNonScopePackage', true);
      const { pkg } = await TestUtil.createPackage({
        name: 'foo',
        version: '1.0.0',
        isPrivate: false,
      });
      let res = await app.httpRequest().get(`/${pkg.name}/1.0.0`);
      assert.ok(res.status === 200);

      const adminUser = await TestUtil.createUser({ name: 'cnpmcore_admin' });
      const pkgVersion = res.body;
      const tarballUrl = new URL(pkgVersion.dist.tarball).pathname;
      res = await app
        .httpRequest()
        .delete(`${tarballUrl}/-rev/${pkgVersion._rev}`)
        .set('authorization', adminUser.authorization)
        .set('npm-command', 'unpublish')
        .set('user-agent', adminUser.ua);
      assert.ok(res.status === 200);
      assert.ok(res.body.ok === true);

      res = await app.httpRequest().get(`/${pkg.name}/1.0.0`);
      assert.ok(res.status === 404);
    });

    it('should remove public package version over 72 hours success on admin action', async () => {
      mock(app.config.cnpmcore, 'allowPublishNonScopePackage', true);
      const { pkg } = await TestUtil.createPackage({
        name: 'foo',
        version: '1.0.0',
        isPrivate: false,
      });
      let res = await app.httpRequest().get(`/${pkg.name}/1.0.0`);
      assert.ok(res.status === 200);

      const pkgEntity = await packageRepository.findPackage('', 'foo');
      assert.ok(pkgEntity);
      const pkgVersionEntity = await packageRepository.findPackageVersion(pkgEntity.packageId, '1.0.0');
      assert.ok(pkgVersionEntity);
      pkgVersionEntity.publishTime = new Date(Date.now() - 72 * 3_600_000 - 100);
      await packageRepository.savePackageVersion(pkgVersionEntity);

      const adminUser = await TestUtil.createUser({ name: 'cnpmcore_admin' });
      const pkgVersion = res.body;
      const tarballUrl = new URL(pkgVersion.dist.tarball).pathname;
      res = await app
        .httpRequest()
        .delete(`${tarballUrl}/-rev/${pkgVersion._rev}`)
        .set('authorization', adminUser.authorization)
        .set('npm-command', 'unpublish')
        .set('user-agent', adminUser.ua);
      assert.ok(res.status === 200);
      assert.ok(res.body.ok === true);

      res = await app.httpRequest().get(`/${pkg.name}/1.0.0`);
      assert.ok(res.status === 404);
    });

    it('should remove public package version fobidden on non-admin action', async () => {
      mock(app.config.cnpmcore, 'allowPublishNonScopePackage', true);
      const { pkg } = await TestUtil.createPackage({
        name: 'foo',
        version: '1.0.0',
        isPrivate: false,
      });
      let res = await app.httpRequest().get(`/${pkg.name}/1.0.0`);
      assert.ok(res.status === 200);

      const normalUser = await TestUtil.createUser();
      const pkgVersion = res.body;
      const tarballUrl = new URL(pkgVersion.dist.tarball).pathname;
      res = await app
        .httpRequest()
        .delete(`${tarballUrl}/-rev/${pkgVersion._rev}`)
        .set('authorization', normalUser.authorization)
        .set('npm-command', 'unpublish')
        .set('user-agent', normalUser.ua);
      assert.ok(res.status === 403);
      // console.log(res.body);
      assert.ok(res.body.error === '[FORBIDDEN] Can\'t modify npm public package "foo"');

      res = await app.httpRequest().get(`/${pkg.name}/1.0.0`);
      assert.ok(res.status === 200);
    });

    it('should remove the latest version', async () => {
      let pkg = await TestUtil.getFullPackage({
        name: '@cnpm/foo',
        version: '1.0.0',
      });
      await app
        .httpRequest()
        .put(`/${pkg.name}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .send(pkg)
        .expect(201);

      pkg = await TestUtil.getFullPackage({
        name: '@cnpm/foo',
        version: '2.0.0',
      });
      await app
        .httpRequest()
        .put(`/${pkg.name}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .send(pkg)
        .expect(201);

      let res = await app.httpRequest().get(`/${pkg.name}/2.0.0`).expect(200);
      let pkgVersion = res.body;
      let tarballUrl = new URL(pkgVersion.dist.tarball).pathname;
      res = await app.httpRequest().get(`${tarballUrl}`);
      assert.ok(res.status === 200 || res.status === 302);

      res = await app.httpRequest().get(`/${pkg.name}`).expect(200);
      assert.ok(res.body['dist-tags'].latest === '2.0.0');

      res = await app
        .httpRequest()
        .delete(`${tarballUrl}/-rev/${pkgVersion._rev}`)
        .set('authorization', publisher.authorization)
        .set('npm-command', 'unpublish')
        .set('user-agent', publisher.ua)
        .expect(200);
      assert.equal(res.body.ok, true);

      res = await app.httpRequest().get(`/${pkg.name}`).expect(200);
      assert.ok(res.body['dist-tags'].latest === '1.0.0');

      res = await app.httpRequest().get(`${tarballUrl}`);
      if (res.status === 404) {
        assert.equal(res.body.error, '[NOT_FOUND] @cnpm/foo@2.0.0 not found');
      } else {
        // 302
        assert.equal(res.status, 302);
        const { status } = await app.curl(res.headers.location);
        assert.equal(status, 404);
      }

      res = await app.httpRequest().get(`/${pkg.name}`).expect(200);
      assert.ok(!res.body.versions['2.0.0']);
      assert.ok(res.body.versions['1.0.0']);
      assert.equal(res.body['dist-tags'].latest, '1.0.0');

      // remove all versions
      res = await app
        .httpRequest()
        .delete(`${tarballUrl.replace('2.0.0', '1.0.0')}/-rev/${pkgVersion._rev}`)
        .set('authorization', publisher.authorization)
        .set('npm-command', 'unpublish')
        .set('user-agent', publisher.ua)
        .expect(200);
      assert.equal(res.body.ok, true);
      res = await app.httpRequest().get(`/${pkg.name}`).expect(200);
      assert.ok(!res.body.versions);
      assert.equal(res.body.name, pkg.name);
      assert.ok(res.body.time.unpublished);
      assert.deepEqual(res.body['dist-tags'], {});

      // publish again work
      pkg = await TestUtil.getFullPackage({
        name: '@cnpm/foo',
        version: '2.0.0',
      });
      await app
        .httpRequest()
        .put(`/${pkg.name}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .send(pkg)
        .expect(201);

      res = await app.httpRequest().get(`/${pkg.name}/2.0.0`).expect(200);
      pkgVersion = res.body;
      tarballUrl = new URL(pkgVersion.dist.tarball).pathname;
      res = await app.httpRequest().get(`${tarballUrl}`);
      assert.ok(res.status === 200 || res.status === 302);

      res = await app.httpRequest().get(`/${pkg.name}`).expect(200);
      assert.ok(res.body['dist-tags'].latest === '2.0.0');
    });

    async function publishPrivateVersion(name: string) {
      const targetName = `@cnpm/${name}`;
      const pkg = await TestUtil.getFullPackage({ name: targetName, version: '1.0.0' });
      const waiter = await app.getEventWaiter();
      const added = waiter.await(PACKAGE_VERSION_ADDED);
      const { body } = await app
        .httpRequest()
        .put(`/${targetName}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .send(pkg)
        .expect(201);
      await added;
      const url = `/${targetName}/-/${name}-1.0.0.tgz/-rev/${body.rev}`;
      const remove = (path = url, user = publisher) =>
        app
          .httpRequest()
          .delete(path)
          .set('authorization', user.authorization)
          .set('npm-command', 'unpublish')
          .set('user-agent', user.ua);

      mock(app.config.cnpmcore, 'hookEnable', true);
      return { targetName, waiter, url, remove };
    }

    async function assertSingleNotification(targetName: string) {
      const changes = await Change.find({ targetName, type: PACKAGE_UNPUBLISHED });
      const hooks = await Task.find({ targetName, type: TaskType.CreateHook });
      assert.equal(changes.length, 1);
      assert.equal(hooks.length, 1);
      assert.equal(hooks[0].data.hookEvent.changeId, changes[0].changeId);
    }

    it('should notify once when Redis fails to clear the ETag on the last private version', async () => {
      const { targetName, waiter, remove } = await publishPrivateVersion('unpublish-cache');
      const cache = await app.getEggObject(CacheService);
      await cache.savePackageEtagAndManifests(targetName, true, 'old', Buffer.from('{}'));
      const del = app.redis.del.bind(app.redis);
      let failOnce = true;
      mock(app.redis, 'del', async (key: string) => {
        if (failOnce && key === `${targetName}|full:etag`) {
          failOnce = false;
          throw new Error('Redis DEL failed');
        }
        return await del(key);
      });

      const unpublished = waiter.await(PACKAGE_UNPUBLISHED);
      await remove().expect(200);
      await unpublished;
      assert.equal(failOnce, false);
      assert.equal(await cache.getPackageEtag(targetName, true), null);
      await remove().expect(404);
      await assertSingleNotification(targetName);
    });

    async function getPackumentRev(targetName: string) {
      const { body } = await app.httpRequest().get(`/${targetName}`).expect(200);
      return body._rev as string;
    }

    async function interruptLastVersionRemoval(name: string, usePackumentRev = false) {
      const request = await publishPrivateVersion(name);
      if (usePackumentRev) {
        request.url = request.url.replace(/[^/]+$/, await getPackumentRev(request.targetName));
      }
      const create = Task.create.bind(Task);
      let failOnce = true;
      mock(Task, 'create', async (...args: unknown[]) => {
        if (failOnce && (args[0] as Task).type === TaskType.CreateHook) {
          failOnce = false;
          throw new Error('webhook task write failed');
        }
        return Reflect.apply(create, Task, args);
      });
      await request.remove(request.url).expect(500);
      assert.equal(failOnce, false);
      await app.httpRequest().get(`/${request.targetName}/1.0.0`).expect(404);
      return request;
    }

    it('should recover a failed webhook write only for the original authorized tarball DELETE', async () => {
      const searchRemovals: string[] = [];
      mock(app.config.cnpmcore, 'enableElasticsearch', true);
      const search = await app.getEggObject(PackageSearchService);
      mock(search, 'syncPackage', async () => {});
      mock(search, 'removePackage', async (fullname: string) => {
        searchRemovals.push(fullname);
      });
      const { targetName, waiter, url, remove } = await interruptLastVersionRemoval('unpublish-retry');
      await remove(url, await TestUtil.createUser()).expect(403);
      await remove(url.replace('1.0.0', '2.0.0')).expect(404);
      await remove(`${url}-other`).expect(404);
      const cache = await app.getEggObject(CacheAdapter);
      const locked = await cache.usingLock(`${targetName}:publish`, 60, async () => {
        await remove().expect(409);
      });
      assert.ok(locked);
      assert.equal((await Change.find({ targetName, type: PACKAGE_UNPUBLISHED })).length, 0);
      assert.equal((await Task.find({ targetName, type: TaskType.CreateHook })).length, 0);
      assert.deepEqual(searchRemovals, []);

      const unpublished = waiter.await(PACKAGE_UNPUBLISHED);
      await remove().expect(200);
      await unpublished;
      await remove().expect(404);
      await assertSingleNotification(targetName);
      assert.deepEqual(searchRemovals, [targetName]);
    });

    it('should reject the original tarball DELETE after the same version is republished', async () => {
      const name = 'unpublish-republish';
      const { targetName, url, remove } = await interruptLastVersionRemoval(name);
      const replacement = await publishPrivateVersion(name);
      assert.notEqual(replacement.url, url);
      await remove().expect(409);
      await app.httpRequest().get(`/${targetName}/1.0.0`).expect(200);
      assert.equal((await Change.find({ targetName, type: PACKAGE_UNPUBLISHED })).length, 0);
    });

    it('should remove a republished version with the packument _rev that npm sends', async () => {
      const name = 'unpublish-npm-rev';
      const { targetName, waiter, url, remove } = await interruptLastVersionRemoval(name, true);
      await publishPrivateVersion(name);
      assert.ok(url.endsWith(`/${await getPackumentRev(targetName)}`));
      const unpublished = waiter.await(PACKAGE_UNPUBLISHED);
      await remove(url).expect(200);
      await unpublished;
      await app.httpRequest().get(`/${targetName}/1.0.0`).expect(404);
      assert.equal((await Change.find({ targetName, type: PACKAGE_UNPUBLISHED })).length, 1);
    });

    for (const step of ['removePackageVersion', 'removeUnpublishedPackageMetadata'] as const) {
      it(`should finish the tarball DELETE on retry when ${step} fails`, async () => {
        const { targetName, waiter, remove } = await publishPrivateVersion('unpublish-steps');
        const run = packageRepository[step].bind(packageRepository) as (...args: unknown[]) => Promise<void>;
        let failOnce = true;
        mock(packageRepository, step, async (...args: unknown[]) => {
          if (failOnce) {
            failOnce = false;
            throw new Error(`${step} failed`);
          }
          await run(...args);
        });
        await remove().expect(500);
        assert.equal(failOnce, false);

        const unpublished = waiter.await(PACKAGE_UNPUBLISHED);
        await remove().expect(200);
        await unpublished;
        await app.httpRequest().get(`/-/package/${targetName}/dist-tags`).expect(200).expect({});
        await assertSingleNotification(targetName);
      });
    }

    it('should not remove a package while it is being published', async () => {
      const { targetName, remove } = await publishPrivateVersion('unpublish-locked');
      const packageUrl = `/${targetName}/-rev/${await getPackumentRev(targetName)}`;
      const cache = await app.getEggObject(CacheAdapter);
      const locked = await cache.usingLock(`${targetName}:publish`, 60, async () => {
        await remove(packageUrl).expect(409);
      });
      assert.ok(locked);
      await app.httpRequest().get(`/${targetName}/1.0.0`).expect(200);
      await remove(packageUrl).expect(200);
      await app.httpRequest().get(`/${targetName}/1.0.0`).expect(404);
    });

    it('should 404 when version not exists', async () => {
      const pkg = await TestUtil.getFullPackage({
        name: '@cnpm/foo',
        version: '1.0.0',
      });
      await app
        .httpRequest()
        .put(`/${pkg.name}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .send(pkg)
        .expect(201);
      let res = await app.httpRequest().get(`/${pkg.name}/1.0.0`).expect(200);
      const pkgVersion = res.body;
      const tarballUrl = new URL(pkgVersion.dist.tarball).pathname.replace('1.0.0', '2.0.0');

      res = await app
        .httpRequest()
        .delete(`${tarballUrl}/-rev/${String(pkg._rev)}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .set('npm-command', 'unpublish')
        .expect(404);
      assert.equal(res.body.error, '[NOT_FOUND] @cnpm/foo@2.0.0 not found');
    });

    it('should 404 when package not exists', async () => {
      const res = await app
        .httpRequest()
        .delete('/@cnpm/foo/-/foo-4.0.0.tgz/-rev/1-61af62d6295fcbd9f8f1c08f')
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .set('npm-command', 'unpublish');
      assert.equal(res.status, 404);
      assert.equal(res.body.error, '[NOT_FOUND] @cnpm/foo not found');
    });

    it('should 400 when npm-command header invalid', async () => {
      const res = await app
        .httpRequest()
        .delete('/@cnpm/foo/-/foo-4.0.0.tgz/-rev/1-61af62d6295fcbd9f8f1c08f')
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .expect(400);
      assert.equal(res.body.error, '[BAD_REQUEST] Only allow "unpublish" npm-command');
    });

    it('should 403 when published over 72 hours', async () => {
      const pkg = await TestUtil.getFullPackage({
        name: '@cnpm/foo',
        version: '1.0.0',
      });
      await app
        .httpRequest()
        .put(`/${pkg.name}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .send(pkg)
        .expect(201);
      let res = await app.httpRequest().get(`/${pkg.name}/1.0.0`).expect(200);
      const pkgVersion = res.body;
      const tarballUrl = new URL(pkgVersion.dist.tarball).pathname;

      const pkgEntity = await packageRepository.findPackage('@cnpm', 'foo');
      assert.ok(pkgEntity);
      const pkgVersionEntity = await packageRepository.findPackageVersion(pkgEntity.packageId, '1.0.0');
      assert.ok(pkgVersionEntity);
      pkgVersionEntity.publishTime = new Date(Date.now() - 72 * 3_600_000 - 100);
      await packageRepository.savePackageVersion(pkgVersionEntity);

      res = await app
        .httpRequest()
        .delete(`${tarballUrl}/-rev/${String(pkg._rev)}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .set('npm-command', 'unpublish')
        .expect(403);
      assert.equal(res.body.error, '[FORBIDDEN] @cnpm/foo@1.0.0 unpublish is not allowed after 72 hours of released');
    });
  });
});
