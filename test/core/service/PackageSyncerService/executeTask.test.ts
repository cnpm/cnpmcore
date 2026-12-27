import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';

import { app, mock } from '@eggjs/mock/bootstrap';

import { NFSAdapter } from '../../../../app/common/adapter/NFSAdapter.ts';
import { NPMRegistry } from '../../../../app/common/adapter/NPMRegistry.ts';
import { SyncMode } from '../../../../app/common/constants.ts';
import { RegistryType } from '../../../../app/common/enum/Registry.ts';
import { TaskState, TaskType } from '../../../../app/common/enum/Task.ts';
import { getScopeAndName } from '../../../../app/common/PackageUtil.ts';
import { PackageTag } from '../../../../app/core/entity/PackageTag.ts';
import { PackageVersionManifest } from '../../../../app/core/entity/PackageVersionManifest.ts';
import type { Registry } from '../../../../app/core/entity/Registry.ts';
import {
  type CreateHookTask,
  type SyncPackageTaskOptions,
  Task as TaskEntity,
} from '../../../../app/core/entity/Task.ts';
import { PACKAGE_UNPUBLISHED, PACKAGE_VERSION_ADDED } from '../../../../app/core/event/index.ts';
import { CacheService } from '../../../../app/core/service/CacheService.ts';
import { ChangesStreamService } from '../../../../app/core/service/ChangesStreamService.ts';
import { PackageManagerService } from '../../../../app/core/service/PackageManagerService.ts';
import { PackageSyncerService } from '../../../../app/core/service/PackageSyncerService.ts';
import { PackageVersionFileService } from '../../../../app/core/service/PackageVersionFileService.ts';
import { RegistryManagerService } from '../../../../app/core/service/RegistryManagerService.ts';
import { ScopeManagerService } from '../../../../app/core/service/ScopeManagerService.ts';
import { TaskService } from '../../../../app/core/service/TaskService.ts';
import { UserService } from '../../../../app/core/service/UserService.ts';
import { ChangeRepository } from '../../../../app/repository/ChangeRepository.ts';
import { Change } from '../../../../app/repository/model/Change.ts';
import { HistoryTask as HistoryTaskModel } from '../../../../app/repository/model/HistoryTask.ts';
import { Package as PackageModel } from '../../../../app/repository/model/Package.ts';
import { PackageVersion } from '../../../../app/repository/model/PackageVersion.ts';
import { Task as TaskModel } from '../../../../app/repository/model/Task.ts';
import { PackageRepository } from '../../../../app/repository/PackageRepository.ts';
import { TestUtil } from '../../../../test/TestUtil.ts';

function rev(generation: number) {
  return `${generation}-be3a014aab8e379ba28a28adb8e10142`;
}

describe('test/core/service/PackageSyncerService/executeTask.test.ts', () => {
  let packageSyncerService: PackageSyncerService;
  let packageManagerService: PackageManagerService;
  let packageRepository: PackageRepository;
  let npmRegistry: NPMRegistry;
  let registryManagerService: RegistryManagerService;
  let taskService: TaskService;
  let scopeManagerService: ScopeManagerService;
  let userService: UserService;
  let changeRepository: ChangeRepository;

  beforeEach(async () => {
    packageSyncerService = await app.getEggObject(PackageSyncerService);
    packageManagerService = await app.getEggObject(PackageManagerService);
    packageRepository = await app.getEggObject(PackageRepository);
    npmRegistry = await app.getEggObject(NPMRegistry);
    taskService = await app.getEggObject(TaskService);
    registryManagerService = await app.getEggObject(RegistryManagerService);
    scopeManagerService = await app.getEggObject(ScopeManagerService);
    userService = await app.getEggObject(UserService);
    changeRepository = await app.getEggObject(ChangeRepository);
  });

  describe('executeTask()', () => {
    for (const usePackument of [false, true]) {
      it(`should not announce a forceSyncHistory replacement as unpublished (packument: ${usePackument})`, async () => {
        mock(app.config.cnpmcore.experimental, 'syncPackageWithPackument', usePackument);
        const data = await TestUtil.readFixturesJSONFile('registry.npmjs.org/foobar.json');
        delete data.versions['1.0.0'];
        const tarball = data.versions['1.1.0'].dist.tarball;
        app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', { data });
        app.mockHttpclient(tarball, 'GET', {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.1.0.tgz'),
        });

        const waiter = await app.getEventWaiter();
        async function sync(forceSyncHistory: boolean) {
          await packageSyncerService.createTask('foobar', { skipDependencies: true, forceSyncHistory });
          const task = await packageSyncerService.findExecuteTask();
          assert.ok(task);
          const added = waiter.await(PACKAGE_VERSION_ADDED);
          await packageSyncerService.executeTask(task);
          const manifests = await packageManagerService.listPackageFullManifests('', 'foobar');
          assert.equal(manifests.data?.['dist-tags'].latest, '1.1.0');
          assert.deepEqual(Object.keys(manifests.data?.versions ?? {}), ['1.1.0']);
          await added;
        }

        async function versionChanges() {
          const { body } = await app.httpRequest().get('/_changes').expect(200);
          const changes: { id: string; type: string }[] = body.results;
          return changes
            .filter(({ id }) => id === 'foobar')
            .map(({ type }) => type)
            .filter((type) => type === PACKAGE_VERSION_ADDED || type === PACKAGE_UNPUBLISHED);
        }

        await sync(false);
        const cachedVersions = async () => {
          const { body } = await app.httpRequest().get('/foobar').expect(200);
          await app.backgroundTasksFinished();
          return Object.keys(body.versions ?? {});
        };
        assert.deepEqual(await cachedVersions(), ['1.1.0']);
        // Keep the replacement download on hold until clients have read the feed and the manifest.
        let duringDownload: string[] = [];
        let installable: string[] = [];
        const client = packageSyncerService['httpClient'];
        const request = client.request.bind(client);
        mock(client, 'request', async (...args: Parameters<typeof request>) => {
          if (args[0] === tarball) {
            duringDownload = await versionChanges();
            installable = await cachedVersions();
          }
          return request(...args);
        });
        await sync(true);
        assert.deepEqual(installable, ['1.1.0']);
        assert.deepEqual(await cachedVersions(), ['1.1.0']);
        assert.deepEqual(duringDownload, [PACKAGE_VERSION_ADDED]);
        assert.deepEqual(await versionChanges(), [PACKAGE_VERSION_ADDED, PACKAGE_VERSION_ADDED]);
      });

      it(`should announce the removal if forceSyncHistory could not replace the versions (packument: ${usePackument})`, async () => {
        mock(app.config.cnpmcore.experimental, 'syncPackageWithPackument', usePackument);
        const data = await TestUtil.readFixturesJSONFile('registry.npmjs.org/foobar.json');
        delete data.versions['1.0.0'];
        const tarball = data.versions['1.1.0'].dist.tarball;
        async function sync(forceSyncHistory = false) {
          await packageSyncerService.createTask('foobar', { skipDependencies: true, forceSyncHistory });
          const task = await packageSyncerService.findExecuteTask();
          assert.ok(task);
          await packageSyncerService.executeTask(task);
        }
        const countUnpublished = async () =>
          (await Change.find({ targetName: 'foobar', type: PACKAGE_UNPUBLISHED })).length;

        app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', { data, persist: false, repeats: 2 });
        app.mockHttpclient(tarball, 'GET', {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.1.0.tgz'),
          persist: false,
        });
        await sync();
        // Fill the cache. It must not outlive the failed replacement.
        assert.ok((await app.httpRequest().get('/foobar').expect(200)).body.versions['1.1.0']);
        await app.backgroundTasksFinished();
        app.mockHttpclient(tarball, 'GET', { status: 500, data: 'mock error', persist: false, repeats: 10 });
        await sync(true);
        await app.backgroundTasksFinished();
        // A downstream registry removes a package that has an unpublish time.
        const { body } = await app.httpRequest().get('/foobar').expect(200);
        assert.equal(body.versions, undefined);
        assert.equal(body.time.unpublished, undefined);
        assert.equal(await countUnpublished(), 0);

        app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', { status: 404, data: '{}', persist: false });
        const unpublished = (await app.getEventWaiter()).await(PACKAGE_UNPUBLISHED);
        await sync();
        await unpublished;
        assert.equal(await countUnpublished(), 1);
      });

      it(`should keep the latest tag when forceSyncHistory cannot sync the upstream latest (packument: ${usePackument})`, async () => {
        mock(app.config.cnpmcore.experimental, 'syncPackageWithPackument', usePackument);
        const upstream = await TestUtil.readFixturesJSONFile('registry.npmjs.org/foobar.json');
        const local = structuredClone(upstream);
        delete local.versions['1.1.0'];
        local['dist-tags'].latest = '1.0.0';
        app.mockHttpclient(upstream.versions['1.0.0'].dist.tarball, 'GET', {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        });
        app.mockHttpclient(upstream.versions['1.1.0'].dist.tarball, 'GET', { status: 500, data: 'mock error' });
        for (const [data, forceSyncHistory] of [
          [local, false],
          [upstream, true],
        ]) {
          app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', { data, persist: false });
          await packageSyncerService.createTask('foobar', { skipDependencies: true, forceSyncHistory });
          const task = await packageSyncerService.findExecuteTask();
          assert.ok(task);
          await packageSyncerService.executeTask(task);
          const { body } = await app.httpRequest().get('/foobar').expect(200);
          assert.deepEqual(Object.keys(body.versions), ['1.0.0']);
          assert.deepEqual(body['dist-tags'], { latest: '1.0.0' });
          await app.httpRequest().get('/foobar/latest').expect(200);
        }
      });

      it(`should skip malformed upstream versions (packument: ${usePackument})`, async () => {
        mock(app.config.cnpmcore.experimental, 'syncPackageWithPackument', usePackument);
        const data = JSON.parse((await TestUtil.readFixturesFile('registry.npmjs.org/foobar.json')).toString());
        const valid = data.versions['1.0.0'];
        const malformedTarball = 'https://registry.npmjs.org/foobar/-/malformed.tgz';
        data.versions = {
          '1.0.0': valid,
          '9.9.9': { ...valid, version: { path: '../outside' }, dist: { tarball: malformedTarball } },
          '../outside': { ...valid, version: '../outside', dist: { tarball: malformedTarball } },
        };
        data['dist-tags'] = { latest: '1.0.0' };
        app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', { data: JSON.stringify(data) });
        app.mockHttpclient(valid.dist.tarball, 'GET', {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        });
        app.mockHttpclient(malformedTarball, 'GET', { status: 404, data: '' });
        await packageSyncerService.createTask('foobar', { skipDependencies: true });
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        await packageSyncerService.executeTask(task);
        const manifests = await packageManagerService.listPackageFullManifests('', 'foobar');
        assert.deepEqual(Object.keys(manifests.data?.versions ?? {}), ['1.0.0']);
        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        const log = await TestUtil.readStreamToLog(stream);
        assert.equal(log.match(/Skip invalid upstream version/g)?.length, 2);
        assert.ok(!log.includes(malformedTarball));
      });
    }

    it('should execute "foobar" task', async () => {
      app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar.json'),
        persist: false,
        repeats: 2,
      });
      app.mockHttpclient('https://registry.npmjs.org/foobar/-/foobar-1.0.0.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
      });
      app.mockHttpclient('https://registry.npmjs.org/foobar/-/foobar-1.1.0.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.1.0.tgz'),
        persist: false,
      });
      await packageSyncerService.createTask('foobar', {
        skipDependencies: true,
      });
      let task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      assert.ok(!(await TaskModel.findOne({ taskId: task.taskId })));
      assert.ok(await HistoryTaskModel.findOne({ taskId: task.taskId }));
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      const model = await PackageModel.findOne({ scope: '', name: 'foobar' });
      assert.ok(model);
      assert.equal(model.isPrivate, false);
      assert.ok(log.includes(', skipDependencies: true'));

      // sync again
      await packageSyncerService.createTask('foobar');
      task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      const manifests = await packageManagerService.listPackageFullManifests('', 'foobar');
      // console.log(JSON.stringify(manifests, null, 2));
      // should have 2 maintainers
      assert.ok(manifests.data?.maintainers);
      assert.ok(manifests.data.maintainers.length > 0);
      const abbreviatedManifests = await packageManagerService.listPackageAbbreviatedManifests('', 'foobar');
      // console.log(JSON.stringify(abbreviatedManifests, null, 2));
      assert.ok(abbreviatedManifests.data);
      assert.equal(abbreviatedManifests.data.name, manifests.data.name);
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should resync history version if forceSyncHistory is true', async () => {
      app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar.json'),
        persist: false,
        repeats: 2,
      });
      app.mockHttpclient('https://registry.npmjs.org/foobar/-/foobar-1.0.0.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
        repeats: 2,
      });
      app.mockHttpclient('https://registry.npmjs.org/foobar/-/foobar-1.1.0.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.1.0.tgz'),
        persist: false,
        repeats: 2,
      });
      await packageSyncerService.createTask('foobar', {
        skipDependencies: true,
      });
      let task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);

      await packageSyncerService.createTask('foobar', {
        forceSyncHistory: true,
        skipDependencies: true,
      });
      task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      const stream2 = await packageSyncerService.findTaskLog(task);
      assert.ok(stream2);
      const log2 = await TestUtil.readStreamToLog(stream2);
      // console.log(log2);
      assert.ok(/Remove version 1\.0\.0 for force sync history/.test(log2));
      assert.ok(/Syncing version 1\.0\.0/.test(log2));
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should not sync dependencies where task queue length too high', async () => {
      app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar.json'),
        persist: false,
      });
      app.mockHttpclient('https://registry.npmjs.org/foobar/-/foobar-1.0.0.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
      });
      app.mockHttpclient('https://registry.npmjs.org/foobar/-/foobar-1.1.0.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.1.0.tgz'),
        persist: false,
      });
      mock(app.config.cnpmcore, 'taskQueueHighWaterSize', 2);
      await packageSyncerService.createTask('foobar', {
        skipDependencies: false,
      });
      await packageSyncerService.createTask('foo', { skipDependencies: false });
      await packageSyncerService.createTask('bar', { skipDependencies: false });
      await packageSyncerService.createTask('foobarfoo', {
        skipDependencies: false,
      });
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, 'foobar');
      await packageSyncerService.executeTask(task);
      assert.ok(!(await TaskModel.findOne({ taskId: task.taskId })));
      assert.ok(await HistoryTaskModel.findOne({ taskId: task.taskId }));
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      const model = await PackageModel.findOne({ scope: '', name: 'foobar' });
      assert.ok(model);
      assert.equal(model.isPrivate, false);
      assert.ok(log.includes(', taskQueue: 3/2'));
      assert.ok(log.includes(', skipDependencies: true'));
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should execute @node-rs/xxhash task, contains optionalDependencies', async () => {
      app.mockHttpclient('https://registry.npmjs.org/%40node-rs%2Fxxhash', 'GET', {
        data: '{"_id":"@node-rs/xxhash","_rev":"12-c16041461d207648f8785b03ff497026","name":"@node-rs/xxhash","dist-tags":{"latest":"1.2.1","depracated":"1.1.2"},"versions":{"1.0.0":{"name":"@node-rs/xxhash","version":"1.0.0","description":"Fastest xxhash implementation in Node.js","keywords":["hash","xxhash","xxhashjs","Rust","node-rs","napi","napi-rs","N-API","Node-API"],"author":{"name":"LongYinan","email":"lynweklm@gmail.com"},"homepage":"https://github.com/napi-rs/node-rs","license":"MIT","main":"index.js","typings":"index.d.ts","napi":{"name":"xxhash","triples":{"defaults":true,"additional":["i686-pc-windows-msvc","x86_64-unknown-linux-musl","aarch64-unknown-linux-gnu","armv7-unknown-linux-gnueabihf","aarch64-apple-darwin","aarch64-linux-android","x86_64-unknown-freebsd","aarch64-unknown-linux-musl","aarch64-pc-windows-msvc"]}},"engines":{"node":">= 12"},"publishConfig":{"registry":"https://registry.npmjs.org/","access":"public"},"repository":{"type":"git","url":"git+https://github.com/napi-rs/node-rs.git"},"scripts":{"artifacts":"napi artifacts -d ../../artifacts","bench":"cross-env NODE_ENV=production node benchmark/xxhash.js","build":"napi build --platform --release","build:debug":"napi build --platform","prepublishOnly":"napi prepublish","version":"napi version"},"dependencies":{"@node-rs/helper":"^1.2.1","@node-rs/xxhash-win32-x64-msvc":"1.0.0","@node-rs/xxhash-darwin-x64":"1.0.0","@node-rs/xxhash-linux-x64-gnu":"1.0.0","@node-rs/xxhash-win32-ia32-msvc":"1.0.0","@node-rs/xxhash-linux-x64-musl":"1.0.0","@node-rs/xxhash-linux-arm64-gnu":"1.0.0","@node-rs/xxhash-linux-arm-gnueabihf":"1.0.0","@node-rs/xxhash-darwin-arm64":"1.0.0","@node-rs/xxhash-android-arm64":"1.0.0","@node-rs/xxhash-freebsd-x64":"1.0.0","@node-rs/xxhash-linux-arm64-musl":"1.0.0","@node-rs/xxhash-win32-arm64-msvc":"1.0.0"},"devDependencies":{"@types/xxhashjs":"^0.2.2","webpack":"^5.59.1","xxhash":"^0.3.0","xxhashjs":"^0.2.2"},"funding":{"type":"github","url":"https://github.com/sponsors/Brooooooklyn"},"gitHead":"dd157413b2c918c5d29c0d47071606bfabbddb64","optionalDependencies":{"@node-rs/xxhash-win32-x64-msvc":"1.0.0","@node-rs/xxhash-darwin-x64":"1.0.0","@node-rs/xxhash-linux-x64-gnu":"1.0.0","@node-rs/xxhash-win32-ia32-msvc":"1.0.0","@node-rs/xxhash-linux-x64-musl":"1.0.0","@node-rs/xxhash-linux-arm64-gnu":"1.0.0","@node-rs/xxhash-linux-arm-gnueabihf":"1.0.0","@node-rs/xxhash-darwin-arm64":"1.0.0","@node-rs/xxhash-android-arm64":"1.0.0","@node-rs/xxhash-freebsd-x64":"1.0.0","@node-rs/xxhash-linux-arm64-musl":"1.0.0","@node-rs/xxhash-win32-arm64-msvc":"1.0.0"},"_id":"@node-rs/xxhash@1.0.0","_nodeVersion":"14.18.1","_npmVersion":"lerna/4.0.0/node@v14.18.1+x64 (linux)","dist":{"integrity":"sha512-wVhbJT3QumfE7zlMLAZoAllaUufN5r3ia8vatKaqcG/Bau9SdFmcZpo8IuWDfSX+Jqyh9dViSRpUYChrVUvyFw==","shasum":"8c9a8c3be47b82de1a5cb42b2d38f652520bf73c","tarball":"https://registry.npmjs.org/@node-rs/xxhash/-/xxhash-1.0.0.tgz","fileCount":5,"unpackedSize":10143,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEUCIQD+Dksaw6q6YpTDITfpfAwI15qCuQT84NvQKOpMqq4ZdQIgHvVlZ7+kJk4gzGM7hD10eILXlpOfqQa6Z6NZtcOvX+M="}]},"_npmUser":{"name":"broooooklyn","email":"lynweklm@gmail.com"},"directories":{},"maintainers":[{"name":"broooooklyn","email":"lynweklm@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/xxhash_1.0.0_1634889276349_0.690262990489863"},"_hasShrinkwrap":false}},"time":{"created":"2021-10-22T07:54:36.303Z","1.0.0":"2021-10-22T07:54:36.493Z","modified":"2022-05-14T10:40:20.461Z"},"maintainers":[{"name":"dxd_sjtu","email":"dxd_sjtu@outlook.com"},{"name":"broooooklyn","email":"lynweklm@gmail.com"}],"description":"Fastest xxhash implementation in Node.js","homepage":"https://github.com/napi-rs/node-rs","keywords":["hash","xxhash","xxhashjs","Rust","node-rs","napi","napi-rs","N-API","Node-API"],"repository":{"type":"git","url":"git+https://github.com/napi-rs/node-rs.git"},"author":{"name":"LongYinan","email":"lynweklm@gmail.com"},"bugs":{"url":"https://github.com/napi-rs/node-rs/issues"},"license":"MIT","readme":"mock readme","readmeFilename":"README.md"}',
        persist: false,
      });
      app.mockHttpclient('https://registry.npmjs.org/@node-rs/xxhash/-/xxhash-1.0.0.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
      });
      await packageSyncerService.createTask('@node-rs/xxhash');
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      assert.ok(!(await TaskModel.findOne({ taskId: task.taskId })));
      assert.ok(await HistoryTaskModel.findOne({ taskId: task.taskId }));

      const manifests = await packageManagerService.listPackageFullManifests('@node-rs', 'xxhash');
      // console.log(JSON.stringify(manifests, null, 2));
      // assert.equal(manifests.data.maintainers.length, 2);
      const abbreviatedManifests = await packageManagerService.listPackageAbbreviatedManifests('@node-rs', 'xxhash');
      // console.log(JSON.stringify(abbreviatedManifests, null, 2));
      assert.ok(abbreviatedManifests.data);
      assert.ok(manifests.data);
      assert.equal(abbreviatedManifests.data.name, manifests.data.name);
      assert.ok(abbreviatedManifests.data.versions['1.0.0']);
      assert.ok(abbreviatedManifests.data.versions['1.0.0'].optionalDependencies);
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should sync cnpmcore-test-sync-deprecated and mock 451', async () => {
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/cnpmcore-test-sync-deprecated.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      let task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      let manifests = await packageManagerService.listPackageFullManifests('', name);
      assert.ok(manifests.data);
      assert.ok(manifests.data.versions['0.0.0']);

      assert.equal(manifests.data.versions['0.0.0'].deprecated, 'only test for cnpmcore');
      assert.equal(manifests.data.versions['0.0.0']._hasShrinkwrap, false);
      let abbreviatedManifests = await packageManagerService.listPackageAbbreviatedManifests('', name);
      assert.ok(abbreviatedManifests.data);
      assert.ok(abbreviatedManifests.data.versions['0.0.0']);
      assert.equal(abbreviatedManifests.data.versions['0.0.0'].deprecated, 'only test for cnpmcore');
      assert.equal(abbreviatedManifests.data.versions['0.0.0']._hasShrinkwrap, false);
      app.mockAgent().assertNoPendingInterceptors();

      // mock 451 and unpublished
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        status: 451,
        data: '{"error":"Not found"}',
        persist: false,
      });
      await packageSyncerService.createTask(name);
      task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      let stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      let log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes(`] 🟢 Package "${name}" was removed in remote registry`));

      manifests = await packageManagerService.listPackageFullManifests('', name);
      assert.ok(manifests.data);
      assert.ok(manifests.data.time.unpublished);
      abbreviatedManifests = await packageManagerService.listPackageAbbreviatedManifests('', name);
      assert.ok(abbreviatedManifests.data);
      assert.ok(abbreviatedManifests.data.time?.unpublished);
      app.mockAgent().assertNoPendingInterceptors();

      // sync again
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/cnpmcore-test-sync-deprecated.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      await packageSyncerService.createTask(name);
      task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      manifests = await packageManagerService.listPackageFullManifests('', name);
      assert.ok(manifests.data);
      assert.ok(!manifests.data.time.unpublished);
      assert.ok(manifests.data.versions['0.0.0']);
      assert.equal(manifests.data.versions['0.0.0'].deprecated, 'only test for cnpmcore');
      assert.equal(manifests.data.versions['0.0.0']._hasShrinkwrap, false);
      abbreviatedManifests = await packageManagerService.listPackageAbbreviatedManifests('', name);
      assert.ok(abbreviatedManifests.data);
      assert.ok(!abbreviatedManifests.data.time?.unpublished);
      assert.ok(abbreviatedManifests.data.versions['0.0.0']);
      assert.equal(abbreviatedManifests.data.versions['0.0.0'].deprecated, 'only test for cnpmcore');
      assert.equal(abbreviatedManifests.data.versions['0.0.0']._hasShrinkwrap, false);
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should sync cnpmcore-test-sync-deprecated and ignore 404 in removed', async () => {
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/cnpmcore-test-sync-deprecated.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      let task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      const manifests = await packageManagerService.listPackageFullManifests('', name);
      assert.ok(manifests.data);
      assert.ok(manifests.data.versions['0.0.0']);

      assert.equal(manifests.data.versions['0.0.0'].deprecated, 'only test for cnpmcore');
      assert.equal(manifests.data.versions['0.0.0']._hasShrinkwrap, false);
      const abbreviatedManifests = await packageManagerService.listPackageAbbreviatedManifests('', name);
      assert.ok(abbreviatedManifests.data?.versions['0.0.0']);
      assert.equal(abbreviatedManifests.data.versions['0.0.0'].deprecated, 'only test for cnpmcore');
      assert.equal(abbreviatedManifests.data.versions['0.0.0']._hasShrinkwrap, false);
      app.mockAgent().assertNoPendingInterceptors();

      // mock 404 and no unpublished
      mock(app.config.cnpmcore, 'syncDeleteOnNotFound', false);
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        status: 404,
        data: '{"error":"Not found"}',
        persist: false,
      });
      await packageSyncerService.createTask(name);
      task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(!log.includes(`] 🟢 Package "${name}" was removed in remote registry`));
      assert.ok(log.includes('Package not found, status 404'));
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should sync fail when package not exists', async () => {
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-package-not-exists', 'GET', {
        status: 404,
        data: '{"error":"Not found"}',
        persist: false,
      });
      const name = 'cnpmcore-test-sync-package-not-exists';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes(`] 🟢 Package "${name}" was removed in remote registry`));
      assert.ok(log.includes('Package not exists, response data:'));
      app.mockAgent().assertNoPendingInterceptors();
    });

    describe('retryStalePackages()', () => {
      const name = 'cnpmcore-test-sync-deprecated';
      const minute = 60_000;
      const day = 24 * 60 * minute;

      let changesStreamService: ChangesStreamService;
      let registryId: string;
      let registryHost: string;

      beforeEach(async () => {
        changesStreamService = await app.getEggObject(ChangesStreamService);
        ({ registryId, host: registryHost } = await registryManagerService.ensureDefaultRegistry());
      });

      async function changeRegistryHost() {
        registryHost = 'https://registry.example.com';
        const { name, type, changeStream } = await registryManagerService.ensureDefaultRegistry();
        await registryManagerService.updateRegistry(registryId, { name, type, changeStream, host: registryHost });
      }

      const tarball = `https://registry.npmjs.org/${name}/-/${name}-0.0.0.tgz`;

      async function mockTarball() {
        app.mockHttpclient(tarball, 'GET', {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        });
      }

      // sync the manifest with the given rev, or 404
      async function syncManifest(_rev?: string, changes?: object) {
        if (_rev) {
          const manifest = await TestUtil.readFixturesJSONFile(`registry.npmjs.org/${name}.json`);
          manifest.time['0.0.0'] = new Date().toISOString();
          app.mockHttpclient(`${registryHost}/${name}`, 'GET', {
            data: { ...manifest, _rev, ...changes },
            persist: false,
          });
        } else {
          app.mockHttpclient(`${registryHost}/${name}`, 'GET', {
            status: 404,
            data: '{"error":"Not found"}',
            persist: false,
          });
        }
        return await executeTask();
      }

      async function syncStatus(status: number) {
        app.mockHttpclient(`${registryHost}/${name}`, 'GET', { status, data: '{}', persist: false });
        return await executeTask();
      }

      async function executeTask() {
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        await packageSyncerService.executeTask(task);
        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        return { task, log: await TestUtil.readStreamToLog(stream) };
      }

      async function getVersions() {
        const { data } = await packageManagerService.listPackageFullManifests('', name);
        return data ? Object.keys(data.versions ?? {}) : undefined;
      }

      // run the retries that are due after the given time
      async function retryAfter(ms: number) {
        const dateNow = Date.now;
        const now = dateNow() + ms;
        Date.now = () => now;
        try {
          return await changesStreamService.retryStalePackages();
        } finally {
          Date.now = dateNow;
        }
      }

      let startTime: number;
      beforeEach(() => {
        startTime = Date.now();
      });

      // move the clock to the given time
      function setTime(ms: number) {
        mock(Date, 'now', () => startTime + ms);
      }

      for (const usePackument of [false, true]) {
        for (const syncDeleteOnNotFound of [false, true]) {
          it(`should sync a new package again until it is found (packument: ${usePackument}, syncDeleteOnNotFound: ${syncDeleteOnNotFound})`, async () => {
            mock(app.config.cnpmcore.experimental, 'syncPackageWithPackument', usePackument);
            mock(app.config.cnpmcore, 'syncDeleteOnNotFound', syncDeleteOnNotFound);
            await mockTarball();
            await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(2) });
            let { task, log } = await syncManifest();
            assert.equal(task.state, TaskState.Fail);
            assert.ok(log.includes(`Upstream has not reached rev ${rev(2)}, will sync again in 1 minutes`));
            assert.equal(await retryAfter(0.9 * minute), 0);
            assert.equal(await retryAfter(1.1 * minute), 1);

            ({ log } = await syncManifest());
            assert.match(log, /will sync again in 5 minutes/);
            assert.equal(await retryAfter(4 * minute), 0);
            assert.equal(await retryAfter(6 * minute), 1);

            ({ task, log } = await syncManifest(rev(2)));
            assert.equal(task.state, TaskState.Success);
            assert.doesNotMatch(log, /will sync again/);
            assert.deepEqual(await getVersions(), ['0.0.0']);
            assert.equal(await retryAfter(60 * minute), 0);
          });
        }

        it(`should not use a manifest that is older than the change before the last retry (packument: ${usePackument})`, async () => {
          mock(app.config.cnpmcore.experimental, 'syncPackageWithPackument', usePackument);
          await mockTarball();
          await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(10) });
          for (const delay of [1, 5, 30]) {
            const { task, log } = await syncManifest(rev(9));
            assert.equal(task.state, TaskState.Fail);
            assert.equal(task.error, `Upstream has not reached rev ${rev(10)}`);
            assert.ok(log.includes(`Upstream has not reached rev ${rev(10)}, will sync again in ${delay} minutes`));
            assert.equal(await getVersions(), undefined);
            assert.equal(await retryAfter((delay + 1) * minute), 1);
          }
          const { task, log } = await syncManifest(rev(9));
          assert.equal(task.state, TaskState.Success);
          assert.doesNotMatch(log, /will sync again/);
          assert.deepEqual(await getVersions(), ['0.0.0']);
          assert.equal(await retryAfter(60 * minute), 0);
        });

        it(`should remove a deleted package without waiting (packument: ${usePackument})`, async () => {
          mock(app.config.cnpmcore.experimental, 'syncPackageWithPackument', usePackument);
          await mockTarball();
          await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(2) });
          await syncManifest(rev(2));
          assert.deepEqual(await getVersions(), ['0.0.0']);

          // the old manifest is still served
          await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(3), upstreamDeleted: true });
          let { task } = await syncManifest(rev(2));
          assert.equal(task.error, `Upstream has not reached rev ${rev(3)}`);
          assert.equal(await retryAfter(2 * minute), 1);

          let log: string;
          ({ task, log } = await syncManifest());
          assert.equal(task.state, TaskState.Success);
          assert.match(log, /was removed in remote registry/);
          assert.deepEqual(await getVersions(), []);
          assert.equal(await retryAfter(2 * day), 0);
        });

        // sync the package and stop the clock
        async function syncPackage() {
          mock(app.config.cnpmcore.experimental, 'syncPackageWithPackument', usePackument);
          await mockTarball();
          setTime(0);
          await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(2) });
          await syncManifest(rev(2));
          assert.deepEqual(await getVersions(), ['0.0.0']);
        }

        async function assertKeptOn404(nextCheck: number) {
          const { task, log } = await syncManifest();
          assert.equal(task.state, TaskState.Fail);
          assert.match(task.error, /Package not found, status 404/);
          assert.ok(
            log.includes(`Keep the package until it is missing for 24 hours, will check again in ${nextCheck} minutes`),
          );
          assert.deepEqual(await getVersions(), ['0.0.0']);
        }

        async function assertRemovedOn404() {
          const { task, log } = await syncManifest();
          assert.equal(task.state, TaskState.Success);
          assert.match(log, /was removed in remote registry/);
          assert.deepEqual(await getVersions(), []);
          assert.equal(await retryAfter(2 * day), 0);
        }

        // run all checks except the last one, they are due at these minutes after the first 404
        async function assertKeptUntilLastCheck(checks = [1, 6, 36, 3 * 60, 12 * 60, 24 * 60]) {
          for (const [index, check] of checks.slice(0, -1).entries()) {
            setTime((check - 0.1) * minute);
            assert.equal(await retryAfter(0), 0);
            setTime(check * minute);
            assert.equal(await retryAfter(0), 1);
            await assertKeptOn404(checks[index + 1] - check);
          }
          setTime(day - 0.1 * minute);
          assert.equal(await retryAfter(0), 0);
          setTime(day);
          assert.equal(await retryAfter(0), 1);
        }

        for (const upstreamRev of [undefined, rev(3)]) {
          it(`should keep a package on 404 for 24 hours (packument: ${usePackument}, rev: ${upstreamRev})`, async () => {
            await syncPackage();
            await packageSyncerService.createTask(name, { upstreamRev });
            await assertKeptOn404(1);
            await assertKeptUntilLastCheck();
            await assertRemovedOn404();
          });
        }

        it(`should not keep a package on 404 for longer when it is synced again (packument: ${usePackument})`, async () => {
          await syncPackage();
          await packageSyncerService.createTask(name, { skipDependencies: true });
          await assertKeptOn404(1);
          setTime(0.5 * minute);
          await packageSyncerService.createTask(name, { skipDependencies: true });
          await assertKeptOn404(1);
          await assertKeptUntilLastCheck();
          await assertRemovedOn404();
        });

        it(`should not remove a package before all checks got 404 (packument: ${usePackument})`, async () => {
          await syncPackage();
          await packageSyncerService.createTask(name);
          await assertKeptOn404(1);
          // the queue was not handled for two days
          setTime(2 * day);
          assert.equal(await retryAfter(0), 1);
          await assertKeptOn404(5);
          await packageSyncerService.createTask(name);
          await assertKeptOn404(5);
        });

        it(`should check again from the start when a check got no answer (packument: ${usePackument})`, async () => {
          await syncPackage();
          await packageSyncerService.createTask(name);
          await assertKeptOn404(1);
          await assertKeptUntilLastCheck();
          const { task } = await syncStatus(429);
          assert.equal(task.state, TaskState.Fail);

          setTime(3 * day);
          assert.equal(await retryAfter(0), 0);
          await packageSyncerService.createTask(name);
          await assertKeptOn404(1);
          assert.equal(await retryAfter(0), 0);
        });

        it(`should check from the start when the host of the registry was changed (packument: ${usePackument})`, async () => {
          await syncPackage();
          await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(9), upstreamHost: registryHost });
          await assertKeptOn404(1);
          await assertKeptUntilLastCheck();
          await changeRegistryHost();
          await assertKeptOn404(1);
          setTime(day + minute);
          assert.equal(await retryAfter(0), 1);
          await assertKeptOn404(5);
          setTime(day + 6 * minute);
          assert.equal(await retryAfter(0), 1);
          const { task } = await syncManifest(rev(1));
          assert.equal(task.state, TaskState.Success);
        });

        it(`should not use a change of the old host of the registry (packument: ${usePackument})`, async () => {
          const change = { registryId, upstreamRev: rev(9), upstreamDeleted: true, upstreamHost: registryHost };
          await syncPackage();
          await packageSyncerService.createTask(name, change);
          const { log } = await syncManifest(rev(2));
          assert.match(log, /will sync again in 1 minutes/);
          await changeRegistryHost();
          setTime(minute);
          assert.equal(await retryAfter(0), 1);
          await assertKeptOn404(1);

          await packageSyncerService.createTask(name, change);
          let { task } = await syncManifest(rev(1));
          assert.equal(task.state, TaskState.Success);
          await packageSyncerService.createTask(name, { ...change, upstreamHost: registryHost });
          ({ task } = await syncManifest(rev(1)));
          assert.equal(task.error, `Upstream has not reached rev ${rev(9)}`);
        });

        it(`should not bring a blocked package back with an older change (packument: ${usePackument})`, async () => {
          await syncPackage();
          const retry = { registryId, upstreamRev: rev(1), upstreamRevRetries: 1, upstreamHost: registryHost };
          for (const options of [retry, { registryId, upstreamNotFoundCheck: 1 }]) {
            await packageSyncerService.createTask(name);
            await syncStatus(451);
            assert.deepEqual(await getVersions(), []);
            // the old manifest is still served
            await packageSyncerService.createTask(name, options);
            const { task } = await syncManifest(rev(2));
            assert.equal(task.state, TaskState.Fail);
            assert.equal(task.error, 'Upstream has blocked rev 2');
            assert.deepEqual(await getVersions(), []);
          }

          // a sync that is not a retry ends the block
          for (const options of [{ registryId }, retry]) {
            await packageSyncerService.createTask(name, options);
            const { task } = await syncManifest(rev(2));
            assert.equal(task.state, TaskState.Success);
            assert.deepEqual(await getVersions(), ['0.0.0']);
          }

          // and a newer manifest does too
          await packageSyncerService.createTask(name);
          await syncStatus(451);
          assert.deepEqual(await getVersions(), []);
          await packageSyncerService.createTask(name, { ...retry, upstreamRev: rev(3) });
          const { task } = await syncManifest(rev(3));
          assert.equal(task.state, TaskState.Success);
          assert.deepEqual(await getVersions(), ['0.0.0']);
        });

        it(`should sync a change again soon when the next check is hours away (packument: ${usePackument})`, async () => {
          await syncPackage();
          await packageSyncerService.createTask(name);
          await assertKeptOn404(1);
          for (const [check, nextCheck] of [
            [1, 5],
            [6, 30],
            [36, 144],
          ]) {
            setTime(check * minute);
            assert.equal(await retryAfter(0), 1);
            await assertKeptOn404(nextCheck);
          }

          setTime(40 * minute);
          await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(3) });
          await assertKeptOn404(140);
          setTime(41 * minute);
          assert.equal(await retryAfter(0), 1);
          await assertKeptOn404(139);
          setTime(46 * minute);
          assert.equal(await retryAfter(0), 1);
          const { task } = await syncManifest(rev(3));
          assert.equal((task.data as SyncPackageTaskOptions).upstreamRev, rev(3));
          assert.equal(task.state, TaskState.Success);
        });

        it(`should remove a missing package when the queue is slow (packument: ${usePackument})`, async () => {
          await syncPackage();
          await packageSyncerService.createTask(name);
          await assertKeptOn404(1);
          await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(3) });
          await assertKeptOn404(1);

          // every task waits for 70 minutes
          let time = 0;
          while ((await getVersions())?.length) {
            assert.ok(time < 2 * day);
            setTime(time);
            const items = await changesStreamService.retryStalePackages();
            time += 70 * minute;
            setTime(time);
            if (items > 0) await syncManifest();
          }
          assert.ok(time >= day);
        });

        it(`should keep a package on 404 for 24 hours after it was back (packument: ${usePackument})`, async () => {
          await syncPackage();
          await packageSyncerService.createTask(name);
          await assertKeptOn404(1);
          for (const [check, nextCheck] of [
            [1, 5],
            [6, 30],
            [36, 144],
            [180, 540],
          ]) {
            setTime(check * minute);
            assert.equal(await retryAfter(0), 1);
            await assertKeptOn404(nextCheck);
          }

          setTime(181 * minute);
          await packageSyncerService.createTask(name);
          let { task } = await syncManifest(rev(2));
          assert.equal(task.state, TaskState.Success);

          setTime(200 * minute);
          await packageSyncerService.createTask(name, { skipDependencies: true });
          await assertKeptOn404(1);
          for (const [check, nextCheck] of [
            [201, 5],
            [206, 30],
            [236, 144],
            [380, 540],
          ]) {
            setTime(check * minute);
            assert.equal(await retryAfter(0), 1);
            await assertKeptOn404(nextCheck);
          }

          // the 12 hours check of the first outage is not the one of the second outage
          setTime(720 * minute);
          assert.equal(await retryAfter(0), 1);
          await assertKeptOn404(200);
          await packageSyncerService.createTask(name);
          ({ task } = await syncManifest(rev(2)));
          assert.equal(task.state, TaskState.Success);
          assert.deepEqual(await getVersions(), ['0.0.0']);
        });

        it(`should not count other retries as 404 (packument: ${usePackument})`, async () => {
          await syncPackage();
          await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(3) });
          let time = 0;
          for (const delay of [1, 5, 30]) {
            const { task } = await syncManifest(rev(2));
            assert.equal(task.error, `Upstream has not reached rev ${rev(3)}`);
            time += delay;
            setTime(time * minute);
            assert.equal(await retryAfter(0), 1);
          }
          await assertKeptOn404(1);

          // the last retry was used already
          assert.equal(await retryAfter(1.1 * minute), 1);
          const { task } = await syncManifest(rev(2));
          assert.equal(task.state, TaskState.Success);
          assert.equal(await retryAfter(2 * day), 0);
        });

        it(`should not remove a package that was published again after the removal (packument: ${usePackument})`, async () => {
          await syncPackage();
          // the old manifest is still served
          await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(3), upstreamDeleted: true });
          await syncManifest(rev(2));
          await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(4) });
          await syncManifest(rev(4));

          setTime(minute);
          assert.equal(await retryAfter(0), 1);
          await assertKeptOn404(1);
        });

        it(`should only sync the specific versions after 404 (packument: ${usePackument})`, async () => {
          await syncPackage();
          await packageSyncerService.createTask(name, { specificVersions: ['0.0.0'] });
          await assertKeptOn404(1);
          setTime(minute);
          assert.equal(await retryAfter(0), 1);
          const { task } = await syncManifest(rev(2));
          const { specificVersions, upstreamNotFoundCheck } = task.data as SyncPackageTaskOptions;
          assert.deepEqual(specificVersions, ['0.0.0']);
          assert.equal(upstreamNotFoundCheck, 1);
        });

        for (const skipDependencies of [undefined, true]) {
          it(`should keep skipDependencies after 404 (packument: ${usePackument}, skipDependencies: ${skipDependencies})`, async () => {
            await syncPackage();
            await packageSyncerService.createTask(name, { skipDependencies });
            await assertKeptOn404(1);
            setTime(minute);
            assert.equal(await retryAfter(0), 1);
            const { task } = await syncManifest(rev(2));
            assert.equal((task.data as SyncPackageTaskOptions).skipDependencies, !!skipDependencies);
          });
        }

        it(`should not use an older manifest than the last one without a change (packument: ${usePackument})`, async () => {
          await syncPackage();
          await packageSyncerService.createTask(name);
          const { task } = await syncManifest(rev(1), { versions: {} });
          assert.equal(task.state, TaskState.Fail);
          assert.equal(task.error, 'Upstream has not reached rev 2');
          assert.deepEqual(await getVersions(), ['0.0.0']);
        });

        it(`should not go back to an older manifest than the one with the missing tarball (packument: ${usePackument})`, async () => {
          mock(app.config.cnpmcore.experimental, 'syncPackageWithPackument', usePackument);
          app.mockHttpclient(tarball, 'GET', { status: 404, data: '', persist: false });
          await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(2) });
          // the manifest contains a later change already
          await syncManifest(rev(3));
          assert.equal(await retryAfter(2 * minute), 1);
          const { task } = await syncManifest(rev(2));
          assert.equal(task.error, 'Upstream has not reached rev 3');
        });

        it(`should use an older manifest after the last retry when the package was 404 before (packument: ${usePackument})`, async () => {
          mock(app.config.cnpmcore.experimental, 'syncPackageWithPackument', usePackument);
          await mockTarball();
          await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(3) });
          await syncManifest();
          for (const delay of [1, 5]) {
            assert.equal(await retryAfter((delay + 0.1) * minute), 1);
            await syncManifest(rev(2));
          }
          assert.equal(await retryAfter(31 * minute), 1);
          const { task } = await syncManifest(rev(2));
          assert.equal(task.state, TaskState.Success);
          assert.deepEqual(await getVersions(), ['0.0.0']);
        });

        for (const [registry, oldRev, newRev] of [
          ['cnpmcore', '800-61bf33b897e6fc8ce29c16f6', '700-61bf33b897e6fc8ce29c16f6'],
          ['cnpmjs.org', '800', '700'],
          ['verdaccio', '8-0f1e2d3c4b5a6978', '1-0f1e2d3c4b5a6978'],
        ]) {
          it(`should not compare the _rev of ${registry} (packument: ${usePackument})`, async () => {
            mock(app.config.cnpmcore.experimental, 'syncPackageWithPackument', usePackument);
            await mockTarball();
            await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(1050) });
            let { task } = await syncManifest(oldRev);
            assert.equal(task.state, TaskState.Success);
            assert.deepEqual(await getVersions(), ['0.0.0']);

            await packageSyncerService.createTask(name, { registryId });
            ({ task } = await syncManifest(newRev));
            assert.equal(task.state, TaskState.Success);
          });
        }

        for (const status of [200, 429, 451]) {
          it(`should not forget the last manifest when an older change is retried (packument: ${usePackument}, status: ${status})`, async () => {
            await syncPackage();
            app.mockHttpclient(tarball, 'GET', { status: 404, data: '', persist: false });
            await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(3) });
            await syncManifest(rev(2));
            await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(4) });
            await syncManifest(rev(4));

            setTime(minute);
            assert.equal(await retryAfter(0), 1);
            const { task: retryTask } =
              status === 200
                ? await syncManifest(rev(3), {
                    _rev: undefined,
                    time: { unpublished: { time: new Date().toISOString() } },
                    versions: undefined,
                  })
                : await syncStatus(status);
            assert.equal((retryTask.data as SyncPackageTaskOptions).upstreamRev, rev(3));
            if (status === 200) {
              assert.equal(retryTask.error, 'Upstream has not reached rev 4');
              assert.deepEqual(await getVersions(), ['0.0.0']);
            }

            await packageSyncerService.createTask(name, { registryId });
            const { task } = await syncManifest(rev(3));
            assert.equal(task.state, TaskState.Fail);
            assert.equal(task.error, 'Upstream has not reached rev 4');
          });
        }

        it(`should not go back to an older manifest than the last one (packument: ${usePackument})`, async () => {
          mock(app.config.cnpmcore.experimental, 'syncPackageWithPackument', usePackument);
          app.mockHttpclient(tarball, 'GET', { status: 404, data: '', persist: false });
          await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(2) });
          const { log } = await syncManifest(rev(2));
          assert.match(log, /Tarball of version 0.0.0 is not available, will sync again in 1 minutes/);

          await mockTarball();
          await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(3) });
          let { task } = await syncManifest(rev(3));
          assert.equal(task.state, TaskState.Success);

          // the manifest matches the change of the retry, but a newer one was used already
          for (const delay of [1, 5, 30]) {
            assert.equal(await retryAfter((delay + 0.1) * minute), 1);
            ({ task } = await syncManifest(rev(2)));
            assert.equal((task.data as SyncPackageTaskOptions).upstreamRev, rev(2));
            assert.equal(task.state, TaskState.Fail);
            assert.equal(task.error, 'Upstream has not reached rev 3');
          }
          assert.equal(await retryAfter(2 * day), 0);
          assert.deepEqual(await getVersions(), ['0.0.0']);
        });

        it(`should sync a missing version with the retry of an older change (packument: ${usePackument})`, async () => {
          mock(app.config.cnpmcore.experimental, 'syncPackageWithPackument', usePackument);
          app.mockHttpclient(tarball, 'GET', { status: 404, data: '', persist: false });
          await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(2) });
          await syncManifest(rev(2));

          await mockTarball();
          mock.errorOnce(packageManagerService, 'publish', 'mock publish error');
          await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(3) });
          let { task } = await syncManifest(rev(3));
          assert.match(task.error, /mock publish error/);
          assert.equal(await getVersions(), undefined);

          assert.equal(await retryAfter(2 * minute), 1);
          ({ task } = await syncManifest(rev(3)));
          assert.equal((task.data as SyncPackageTaskOptions).upstreamRev, rev(2));
          assert.equal(task.state, TaskState.Success);
          assert.deepEqual(await getVersions(), ['0.0.0']);
        });

        for (const unpublished of [true, false]) {
          it(`should not bring back a removed package with the retry of an older change (packument: ${usePackument}, unpublished: ${unpublished})`, async () => {
            mock(app.config.cnpmcore.experimental, 'syncPackageWithPackument', usePackument);
            await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(1) });
            await syncManifest();

            await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(2), upstreamDeleted: true });
            const time = { unpublished: { time: new Date().toISOString() } };
            // old unpublished documents have no _rev
            let { task } = await syncManifest(unpublished ? rev(2) : undefined, {
              _rev: undefined,
              time,
              versions: undefined,
            });
            assert.match(task.error, /Package not exists/);

            assert.equal(await retryAfter(2 * minute), 1);
            ({ task } = await syncManifest(rev(1)));
            assert.equal((task.data as SyncPackageTaskOptions).upstreamRev, rev(1));
            assert.equal(task.error, 'Upstream has not reached rev 2');
            assert.equal(await getVersions(), undefined);
          });
        }

        it(`should sync again when the tarball of a new version is not available (packument: ${usePackument})`, async () => {
          mock(app.config.cnpmcore.experimental, 'syncPackageWithPackument', usePackument);
          app.mockHttpclient(tarball, 'GET', { status: 404, data: '', persist: false });
          await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(2) });
          let { task, log } = await syncManifest(rev(2), {
            time: { '0.0.0': new Date(Date.now() - 59 * minute).toISOString() },
          });
          assert.equal(task.state, TaskState.Fail);
          assert.match(log, /Tarball of version 0\.0\.0 is not available, will sync again in 1 minutes/);
          assert.equal(await retryAfter(2 * minute), 1);

          await mockTarball();
          ({ task, log } = await syncManifest(rev(2)));
          assert.equal(task.state, TaskState.Success);
          assert.doesNotMatch(log, /will sync again/);
          assert.deepEqual(await getVersions(), ['0.0.0']);
          assert.equal(await retryAfter(60 * minute), 0);
        });

        it(`should not sync again when the tarball of an old version is not available (packument: ${usePackument})`, async () => {
          mock(app.config.cnpmcore.experimental, 'syncPackageWithPackument', usePackument);
          app.mockHttpclient(tarball, 'GET', { status: 404, data: '', persist: false });
          await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(2) });
          const { log } = await syncManifest(rev(2), {
            time: { '0.0.0': new Date(Date.now() - 61 * minute).toISOString() },
          });
          assert.match(log, /download tarball error/);
          assert.doesNotMatch(log, /will sync again/);
          assert.equal(await retryAfter(60 * minute), 0);
        });
      }

      it('should stop after the last retry', async () => {
        await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(2) });
        for (const delay of [1, 5, 30]) {
          const { log } = await syncManifest();
          assert.ok(log.includes(`will sync again in ${delay} minutes`));
          assert.equal(await retryAfter((delay + 1) * minute), 1);
        }
        const { log } = await syncManifest();
        assert.doesNotMatch(log, /will sync again/);
        assert.equal(await retryAfter(60 * minute), 0);
      });

      it('should not sync again without the rev of a change', async () => {
        await packageSyncerService.createTask(name);
        const { log } = await syncManifest();
        assert.doesNotMatch(log, /will sync again/);
        assert.equal(await retryAfter(60 * minute), 0);
      });

      it('should ignore an invalid manifest', async () => {
        await packageSyncerService.createTask(name, { registryId, upstreamRev: rev(2) });
        app.mockHttpclient(`https://registry.npmjs.org/${name}`, 'GET', { data: '<html>', persist: false });
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        await packageSyncerService.executeTask(task);
        assert.match(task.error, /parse manifest error/);
        assert.equal(await retryAfter(60 * minute), 0);

        // the announced manifest was not used
        await mockTarball();
        await packageSyncerService.createTask(name);
        assert.equal((await syncManifest(rev(1))).task.state, TaskState.Success);
      });
    });

    describe('upstream response 404, https://github.com/cnpm/cnpmcore/issues/1115', () => {
      // sync foobar success first
      beforeEach(async () => {
        app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar.json'),
          persist: false,
          repeats: 1,
        });
        app.mockHttpclient('https://registry.npmjs.org/foobar/-/foobar-1.0.0.tgz', 'GET', {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        });
        app.mockHttpclient('https://registry.npmjs.org/foobar/-/foobar-1.1.0.tgz', 'GET', {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.1.0.tgz'),
          persist: false,
        });
        await packageSyncerService.createTask('foobar', {
          skipDependencies: true,
        });
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        await packageSyncerService.executeTask(task);
        const model = await PackageModel.findOne({ scope: '', name: 'foobar' });
        assert.ok(model);
        const versions = await PackageVersion.find({ packageId: model.packageId });
        assert.equal(versions.length, 2);
      });

      it('should remove all versions on 404 when the changes stream announced the removal', async () => {
        app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', {
          status: 404,
          data: '{"error":"Not found"}',
          persist: false,
        });
        await packageSyncerService.createTask('foobar', {
          skipDependencies: true,
          upstreamRev: rev(2),
          upstreamDeleted: true,
        });
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        await packageSyncerService.executeTask(task);
        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        const log = await TestUtil.readStreamToLog(stream);
        // console.log(log);
        assert.ok(log.includes('] 🟢 Package "foobar" was removed in remote registry'));
        assert.ok(log.includes('] 🟢 Delete the package since config.syncDeleteMode = delete'));
        const model = await PackageModel.findOne({ scope: '', name: 'foobar' });
        assert.ok(model);
        const versions = await PackageVersion.find({ packageId: model.packageId });
        assert.equal(versions.length, 0);
        const { data } = await packageManagerService.listPackageFullManifests('', 'foobar');
        assert.ok(data?.time.unpublished);
        app.mockAgent().assertNoPendingInterceptors();
      });

      it('should block the package on 404 when the removal was announced and syncDeleteMode = block', async () => {
        mock(app.config.cnpmcore, 'syncDeleteMode', 'block');
        app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', {
          status: 404,
          data: '{"error":"Not found"}',
          persist: false,
        });
        await packageSyncerService.createTask('foobar', {
          skipDependencies: true,
          upstreamRev: rev(2),
          upstreamDeleted: true,
        });
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        await packageSyncerService.executeTask(task);
        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        const log = await TestUtil.readStreamToLog(stream);
        assert.ok(log.includes('] 🟢 Package "foobar" was removed in remote registry'));
        assert.ok(log.includes('] 🟢 Block the package since config.syncDeleteMode = block'));
        const manifests = await packageManagerService.listPackageFullManifests('', 'foobar');
        assert.equal(manifests.blockReason, 'Removed in remote registry');
        const model = await PackageModel.findOne({ scope: '', name: 'foobar' });
        assert.ok(model);
        const versions = await PackageVersion.find({ packageId: model.packageId });
        assert.equal(versions.length, 2);
        app.mockAgent().assertNoPendingInterceptors();
      });

      it('should ignore 404 when syncDeleteOnNotFound is disabled', async () => {
        mock(app.config.cnpmcore, 'syncDeleteOnNotFound', false);
        app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', {
          status: 404,
          data: '{"error":"Not found"}',
          persist: false,
        });
        await packageSyncerService.createTask('foobar', {
          skipDependencies: true,
        });
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        await packageSyncerService.executeTask(task);
        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        const log = await TestUtil.readStreamToLog(stream);
        assert.ok(log.includes('Package not found, status 404'));
        assert.ok(!log.includes('was removed in remote registry'));
        const model = await PackageModel.findOne({ scope: '', name: 'foobar' });
        assert.ok(model);
        const versions = await PackageVersion.find({ packageId: model.packageId });
        assert.equal(versions.length, 2);
        app.mockAgent().assertNoPendingInterceptors();
      });
    });

    it('should ignore PositionNotEqualToLength error', async () => {
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/cnpmcore-test-sync-deprecated.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org//foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      const err = {
        name: 'PositionNotEqualToLengthError',
        message: 'Position is not equal to file length',
        code: 'PositionNotEqualToLength',
        status: '409',
      };
      mock.error(NFSAdapter.prototype, 'appendBytes', err);
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('] 🔗'));
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should ignore ObjectNotAppendable error', async () => {
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/cnpmcore-test-sync-deprecated.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      const err = {
        name: 'ObjectNotAppendableError',
        message: 'The object is not appendable',
        code: 'ObjectNotAppendable',
        status: '409',
      };
      mock.error(NFSAdapter.prototype, 'appendBytes', err);
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('] 🔗'));
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should sync cnpmcore-test-sync-dependencies => cnpmcore-test-sync-deprecated', async () => {
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-dependencies', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/cnpmcore-test-sync-dependencies.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/cnpmcore-test-sync-dependencies/-/cnpmcore-test-sync-dependencies-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      let name = 'cnpmcore-test-sync-dependencies';
      await packageSyncerService.createTask(name);
      let task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      let stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      let log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('] 📦 Add dependency "cnpmcore-test-sync-deprecated" sync task: '));

      // will sync cnpmcore-test-sync-deprecated
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/cnpmcore-test-sync-deprecated.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('Sync cause by "cnpmcore-test-sync-dependencies" dependencies, parent task: '));
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should sync cnpmcore-test-sync-dependencies => cnpmcore-test-sync-deprecated and not add dependencies', async () => {
      let name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);

      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-dependencies', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/cnpmcore-test-sync-dependencies.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/cnpmcore-test-sync-dependencies/-/cnpmcore-test-sync-dependencies-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      name = 'cnpmcore-test-sync-dependencies';
      const task = await packageSyncerService.createTask(name);
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(!log.includes('] 📦 Add dependency "cnpmcore-test-sync-deprecated" sync task: '));
      assert.ok(log.includes('] 📖 Has dependency "cnpmcore-test-sync-deprecated" sync task: '));
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should sync package optionalDependencies', async () => {
      const name = 'resvg-js';
      const task = await packageSyncerService.createTask(name);
      app.mockHttpclient('https://registry.npmjs.org/resvg-js', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/resvg-js.json'),
        persist: false,
      });
      app.mockHttpclient('https://registry.npmjs.org/resvg-js/-/resvg-js-2.4.0.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
      });
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      app.mockAgent().assertNoPendingInterceptors();
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('] 📦 Add dependency "@resvg/resvg-js-win32-x64-msvc" sync task: '));
    });

    it('should bring auth token which in registry database.', async () => {
      const testToken = 'test-auth-token';
      const registry = await registryManagerService.ensureDefaultRegistry();
      await registryManagerService.updateRegistry(registry.registryId, {
        name: registry.name,
        changeStream: registry.changeStream,
        host: registry.host,
        type: registry.type,
        authToken: testToken,
      });
      const fullManifests = await TestUtil.readFixturesFile('registry.npmjs.org/foobar.json');
      const tgzBuffer1_0_0 = await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz');
      const tgzBuffer1_1_0 = await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.1.0.tgz');

      let fullManifestsHeader: Record<string, string> = {};
      let tgzBuffer1_0_0Header: Record<string, string> = {};
      let tgzBuffer1_1_0Header: Record<string, string> = {};
      app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', (_, opts) => {
        fullManifestsHeader = opts.headers as Record<string, string>;
        return {
          data: fullManifests,
          persist: false,
          repeats: 2,
        };
      });
      app.mockHttpclient('https://registry.npmjs.org/foobar/-/foobar-1.0.0.tgz', 'GET', (_, opts) => {
        tgzBuffer1_0_0Header = opts.headers as Record<string, string>;
        return {
          data: tgzBuffer1_0_0,
          persist: false,
        };
      });
      app.mockHttpclient('https://registry.npmjs.org/foobar/-/foobar-1.1.0.tgz', 'GET', (_, opts) => {
        tgzBuffer1_1_0Header = opts.headers as Record<string, string>;
        return {
          data: tgzBuffer1_1_0,
          persist: false,
        };
      });
      await packageSyncerService.createTask('foobar', {
        skipDependencies: true,
      });
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      assert.equal(fullManifestsHeader?.authorization, `Bearer ${testToken}`);
      assert.equal(tgzBuffer1_0_0Header?.authorization, `Bearer ${testToken}`);
      assert.equal(tgzBuffer1_1_0Header?.authorization, `Bearer ${testToken}`);
    });

    it('should ignore publish error on sync task', async () => {
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/cnpmcore-test-sync-deprecated.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      const name = 'cnpmcore-test-sync-deprecated';
      mock.error(packageManagerService.constructor.prototype, 'publish');
      const task = await packageSyncerService.createTask(name);
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('❌ [1] Synced version 0.0.0 error, publish error: MockError: mm mock error'));
      assert.ok(log.includes('❌ All versions sync fail, package not exists'));

      const res = await app.httpRequest().get(`/-/package/${name}/syncs/${task.taskId}`).expect(200);
      assert.equal(res.body.state, 'fail');
      assert.equal(res.body.error, 'publish error: MockError: mm mock error');
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should ignore when all version publish ForbiddenError', async () => {
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/cnpmcore-test-sync-deprecated.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      const name = 'cnpmcore-test-sync-deprecated';
      const err = new Error('mock ForbiddenError');
      err.name = 'ForbiddenError';
      mock.error(packageManagerService.constructor.prototype, 'publish', err);
      const task = await packageSyncerService.createTask(name);
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      assert.ok(log.includes('🐛 [1] Synced version 0.0.0 already exists, skip publish, try to set in local manifest'));
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should ignore download error error on sync task', async () => {
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/cnpmcore-test-sync-deprecated.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          status: 500,
          data: 'mock request error',
          persist: false,
          repeats: 3,
        },
      );
      const name = 'cnpmcore-test-sync-deprecated';
      const task = await packageSyncerService.createTask(name);
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      app.mockAgent().assertNoPendingInterceptors();
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(
        log.includes(
          '❌ [1] Synced version 0.0.0 fail, download tarball error: DownloadStatusInvalidError: Download https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz status(500) invalid',
        ),
      );
      assert.ok(log.includes('❌ All versions sync fail, package not exists'));
    });

    describe('sync version idempotence', async () => {
      beforeEach(async () => {
        app.mockHttpclient('https://registry.npmjs.org/%40cnpmcore%2Ftest-sync-package-has-two-versions', 'GET', {
          data: '{"_id":"@cnpmcore/test-sync-package-has-two-versions","_rev":"4-541287ae0a14039fea89ac08fa5ec53d","name":"@cnpmcore/test-sync-package-has-two-versions","dist-tags":{"latest":"2.0.0","next":"2.0.0"},"versions":{"1.0.0":{"name":"@cnpmcore/test-sync-package-has-two-versions","version":"1.0.0","description":"cnpmcore local test package","main":"index.js","scripts":{"test":"echo \\"hello\\""},"author":"","license":"MIT","gitHead":"60cfb1cf401f87a60a1b0dfd7ee739f98ffd7847","_id":"@cnpmcore/test-sync-package-has-two-versions@1.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-WR0T96H8t7ss1FK8GWPPblx+usbjU4bNGRjMHS9t/oVA5DgJDxitydPSFPeIUtXciyekI7R47do9Lc3GgC4P5A==","shasum":"2ddc6ee93b92be6d64139fb1a631d2610f43e946","tarball":"https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-1.0.0.tgz","fileCount":2,"unpackedSize":238,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEYCIQDj5Ui2GU8nVmHFk0hCt/i3gPW9eQdOCZgKzpAlkvERwQIhAPZ0NCefLoEfOpnbdKAUr7Ng9Sy6FMnTsDxDaM2dQHNw"}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/test-sync-package-has-two-versions_1.0.0_1639442699824_0.6948988437963031"},"_hasShrinkwrap":false},"2.0.0":{"name":"@cnpmcore/test-sync-package-has-two-versions","version":"2.0.0","description":"cnpmcore local test package","main":"index.js","scripts":{"test":"echo \\"hello\\""},"author":"","license":"MIT","gitHead":"60cfb1cf401f87a60a1b0dfd7ee739f98ffd7847","_id":"@cnpmcore/test-sync-package-has-two-versions@2.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-qgHLQzXq+VN7q0JWibeBYrqb3Iajl4lpVuxlQstclRz4ejujfDFswBGSXmCv9FyIIdmSAe5bZo0oHQLsod3pAA==","shasum":"891eb8e08ceadbd86e75b6d66f31f7e5a28a8d68","tarball":"https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-2.0.0.tgz","fileCount":2,"unpackedSize":238,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEQCIAWVz7mIHF23Gq4a+Swsj2ZSdn87991HcE1+fQm8shNCAiByOIuhaZAbo9hct24qYf7FWqx6Lyluo+Rpnrn91//Ibg=="}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/test-sync-package-has-two-versions_2.0.0_1639442732240_0.33204392278137207"},"_hasShrinkwrap":false}},"time":{"created":"2021-12-14T00:44:59.775Z","1.0.0":"2021-12-14T00:44:59.940Z","modified":"2022-05-23T02:33:52.613Z","2.0.0":"2021-12-14T00:45:32.457Z"},"maintainers":[{"email":"killa07071201@gmail.com","name":"killagu"},{"email":"fengmk2@gmail.com","name":"fengmk2"}],"description":"cnpmcore local test package","license":"MIT","readme":"ERROR: No README data found!","readmeFilename":""}',
          persist: false,
          repeats: 2,
        });
        app.mockHttpclient(
          'https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-1.0.0.tgz',
          'GET',
          {
            data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
            persist: false,
          },
        );
        app.mockHttpclient(
          'https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-2.0.0.tgz',
          'GET',
          {
            data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
            persist: false,
          },
        );
      });

      it('should sync 2 versions package: @cnpmcore/test-sync-package-has-two-versions', async () => {
        // https://www.npmjs.com/package/@cnpmcore/test-sync-package-has-two-versions
        const name = '@cnpmcore/test-sync-package-has-two-versions';
        await packageSyncerService.createTask(name);
        let task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        assert.equal(task.targetName, name);
        await packageSyncerService.executeTask(task);
        let stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        let log = await TestUtil.readStreamToLog(stream);
        // console.log(log);
        assert.ok(log.includes('] 🟢 Synced updated 2 versions, removed 0 versions'));
        assert.ok(log.includes('] 🚧 Syncing versions 0 => 2'));

        // mock listPackageFullManifests return only one version
        // 如果 version publish 同步中断了，没有刷新 manifests，会导致下一次同步重新 version publish，然后报错
        // Avoid: Can't modify pre-existing version: 1.0.0
        const scopedAndName = getScopeAndName(name);
        const manifests = await packageManagerService.listPackageFullManifests(scopedAndName[0], scopedAndName[1]);
        assert.ok(manifests.data);
        delete manifests.data.versions['1.0.0'];
        mock.data(PackageManagerService.prototype, 'listPackageFullManifests', manifests);

        await packageSyncerService.createTask(name);
        task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        assert.equal(task.targetName, name);
        await packageSyncerService.executeTask(task);
        stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        log = await TestUtil.readStreamToLog(stream);
        // console.log(log);
        assert.ok(log.includes('Synced version 1.0.0 already exists, skip publish, try to set in local manifest'));
        assert.ok(log.includes('] 🟢 Synced updated'));
        assert.ok(log.includes('] 🚧 Syncing versions 1 => 2'));
        app.mockAgent().assertNoPendingInterceptors();
        await mock.restore();

        app.mockHttpclient('https://registry.npmjs.org/%40cnpmcore%2Ftest-sync-package-has-two-versions', 'GET', {
          data: '{"_id":"@cnpmcore/test-sync-package-has-two-versions","_rev":"4-541287ae0a14039fea89ac08fa5ec53d","name":"@cnpmcore/test-sync-package-has-two-versions","dist-tags":{"latest":"2.0.0","next":"2.0.0"},"versions":{"1.0.0":{"name":"@cnpmcore/test-sync-package-has-two-versions","version":"1.0.0","description":"cnpmcore local test package","main":"index.js","scripts":{"test":"echo \\"hello\\""},"author":"","license":"MIT","gitHead":"60cfb1cf401f87a60a1b0dfd7ee739f98ffd7847","_id":"@cnpmcore/test-sync-package-has-two-versions@1.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-WR0T96H8t7ss1FK8GWPPblx+usbjU4bNGRjMHS9t/oVA5DgJDxitydPSFPeIUtXciyekI7R47do9Lc3GgC4P5A==","shasum":"2ddc6ee93b92be6d64139fb1a631d2610f43e946","tarball":"https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-1.0.0.tgz","fileCount":2,"unpackedSize":238,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEYCIQDj5Ui2GU8nVmHFk0hCt/i3gPW9eQdOCZgKzpAlkvERwQIhAPZ0NCefLoEfOpnbdKAUr7Ng9Sy6FMnTsDxDaM2dQHNw"}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/test-sync-package-has-two-versions_1.0.0_1639442699824_0.6948988437963031"},"_hasShrinkwrap":false},"2.0.0":{"name":"@cnpmcore/test-sync-package-has-two-versions","version":"2.0.0","description":"cnpmcore local test package","main":"index.js","scripts":{"test":"echo \\"hello\\""},"author":"","license":"MIT","gitHead":"60cfb1cf401f87a60a1b0dfd7ee739f98ffd7847","_id":"@cnpmcore/test-sync-package-has-two-versions@2.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-qgHLQzXq+VN7q0JWibeBYrqb3Iajl4lpVuxlQstclRz4ejujfDFswBGSXmCv9FyIIdmSAe5bZo0oHQLsod3pAA==","shasum":"891eb8e08ceadbd86e75b6d66f31f7e5a28a8d68","tarball":"https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-2.0.0.tgz","fileCount":2,"unpackedSize":238,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEQCIAWVz7mIHF23Gq4a+Swsj2ZSdn87991HcE1+fQm8shNCAiByOIuhaZAbo9hct24qYf7FWqx6Lyluo+Rpnrn91//Ibg=="}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/test-sync-package-has-two-versions_2.0.0_1639442732240_0.33204392278137207"},"_hasShrinkwrap":false}},"time":{"created":"2021-12-14T00:44:59.775Z","1.0.0":"2021-12-14T00:44:59.940Z","modified":"2022-05-23T02:33:52.613Z","2.0.0":"2021-12-14T00:45:32.457Z"},"maintainers":[{"email":"killa07071201@gmail.com","name":"killagu"},{"email":"fengmk2@gmail.com","name":"fengmk2"}],"description":"cnpmcore local test package","license":"MIT","readme":"ERROR: No README data found!","readmeFilename":""}',
          persist: false,
        });
        const abbrs = await packageManagerService.listPackageAbbreviatedManifests(scopedAndName[0], scopedAndName[1]);
        assert.ok(abbrs.data);
        delete abbrs.data.versions['1.0.0'];
        mock.data(PackageManagerService.prototype, 'listPackageAbbreviatedManifests', abbrs);

        await packageSyncerService.createTask(name);
        task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        assert.equal(task.targetName, name);
        await packageSyncerService.executeTask(task);
        stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        log = await TestUtil.readStreamToLog(stream);
        // console.log(log);
        assert.ok(log.includes('] 🐛 Remote version 1.0.0 not exists on local abbreviated manifests, need to refresh'));
        assert.ok(log.includes('] 🟢 Synced updated'));
        assert.ok(log.includes('] 🚧 Syncing versions 2 => 2'));
        app.mockAgent().assertNoPendingInterceptors();
        await mock.restore();

        // mock tag on database but not on manifest dist
        // https://github.com/cnpm/cnpmcore/issues/97
        app.mockHttpclient('https://registry.npmjs.org/%40cnpmcore%2Ftest-sync-package-has-two-versions', 'GET', {
          data: '{"_id":"@cnpmcore/test-sync-package-has-two-versions","_rev":"4-541287ae0a14039fea89ac08fa5ec53d","name":"@cnpmcore/test-sync-package-has-two-versions","dist-tags":{"latest":"2.0.0","next":"2.0.0"},"versions":{"1.0.0":{"name":"@cnpmcore/test-sync-package-has-two-versions","version":"1.0.0","description":"cnpmcore local test package","main":"index.js","scripts":{"test":"echo \\"hello\\""},"author":"","license":"MIT","gitHead":"60cfb1cf401f87a60a1b0dfd7ee739f98ffd7847","_id":"@cnpmcore/test-sync-package-has-two-versions@1.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-WR0T96H8t7ss1FK8GWPPblx+usbjU4bNGRjMHS9t/oVA5DgJDxitydPSFPeIUtXciyekI7R47do9Lc3GgC4P5A==","shasum":"2ddc6ee93b92be6d64139fb1a631d2610f43e946","tarball":"https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-1.0.0.tgz","fileCount":2,"unpackedSize":238,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEYCIQDj5Ui2GU8nVmHFk0hCt/i3gPW9eQdOCZgKzpAlkvERwQIhAPZ0NCefLoEfOpnbdKAUr7Ng9Sy6FMnTsDxDaM2dQHNw"}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/test-sync-package-has-two-versions_1.0.0_1639442699824_0.6948988437963031"},"_hasShrinkwrap":false},"2.0.0":{"name":"@cnpmcore/test-sync-package-has-two-versions","version":"2.0.0","description":"cnpmcore local test package","main":"index.js","scripts":{"test":"echo \\"hello\\""},"author":"","license":"MIT","gitHead":"60cfb1cf401f87a60a1b0dfd7ee739f98ffd7847","_id":"@cnpmcore/test-sync-package-has-two-versions@2.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-qgHLQzXq+VN7q0JWibeBYrqb3Iajl4lpVuxlQstclRz4ejujfDFswBGSXmCv9FyIIdmSAe5bZo0oHQLsod3pAA==","shasum":"891eb8e08ceadbd86e75b6d66f31f7e5a28a8d68","tarball":"https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-2.0.0.tgz","fileCount":2,"unpackedSize":238,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEQCIAWVz7mIHF23Gq4a+Swsj2ZSdn87991HcE1+fQm8shNCAiByOIuhaZAbo9hct24qYf7FWqx6Lyluo+Rpnrn91//Ibg=="}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/test-sync-package-has-two-versions_2.0.0_1639442732240_0.33204392278137207"},"_hasShrinkwrap":false}},"time":{"created":"2021-12-14T00:44:59.775Z","1.0.0":"2021-12-14T00:44:59.940Z","modified":"2022-05-23T02:33:52.613Z","2.0.0":"2021-12-14T00:45:32.457Z"},"maintainers":[{"email":"killa07071201@gmail.com","name":"killagu"},{"email":"fengmk2@gmail.com","name":"fengmk2"}],"description":"cnpmcore local test package","license":"MIT","readme":"ERROR: No README data found!","readmeFilename":""}',
          persist: false,
        });
        const result = await npmRegistry.getFullManifests(name);
        const latestVersion = result.data['dist-tags'].latest;
        result.data['dist-tags'].foo = '2.0.0';
        mock.data(NPMRegistry.prototype, 'getFullManifestsBuffer', {
          ...result,
          data: Buffer.from(JSON.stringify(result.data)),
        });
        mock.data(PackageManagerService.prototype, 'savePackageTag', null);
        await packageSyncerService.createTask(name);
        task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        await packageSyncerService.executeTask(task);
        stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        log = await TestUtil.readStreamToLog(stream);
        // console.log(log);
        assert.ok(log.includes('] 🚧 Remote tag(foo: 2.0.0) not exists in local dist-tags'));
        assert.ok(!log.includes('] 🚧 Refreshing manifests to dists ......'));
        assert.ok(log.includes('] 🚧 Syncing versions 2 => 2'));
        assert.ok(
          log.includes(
            `] 📖 @cnpmcore/test-sync-package-has-two-versions latest version: ${latestVersion}, published time:`,
          ),
        );
        app.mockAgent().assertNoPendingInterceptors();
      });

      it('should updated package manifests when version already published', async () => {
        // https://www.npmjs.com/package/@cnpmcore/test-sync-package-has-two-versions
        const name = '@cnpmcore/test-sync-package-has-two-versions';
        await packageSyncerService.createTask(name);
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        assert.equal(task.targetName, name);

        const { user } = await userService.create({
          name: 'test-user',
          password: 'this-is-password',
          email: 'hello@example.com',
          ip: '127.0.0.1',
        });

        const publishCmd = {
          scope: '@cnpmcore',
          name: 'test-sync-package-has-two-versions',
          version: '1.0.0',
          description: '1.0.0',
          readme: '',
          registryId: undefined,
          packageJson: { name, test: 'test', version: '1.0.0' },
          dist: {
            content: Buffer.alloc(0),
          },
          isPrivate: false,
          publishTime: new Date(),
          skipRefreshPackageManifests: false,
        };
        const pkgVersion = await packageManagerService.publish(publishCmd, user);
        assert.ok(pkgVersion.version === '1.0.0');

        const publishCmd2 = {
          scope: '@cnpmcore',
          name: 'test-sync-package-has-two-versions',
          version: '2.0.0',
          description: '2.0.0',
          readme: '',
          registryId: undefined,
          packageJson: { name, test: 'test', version: '2.0.0' },
          dist: {
            content: Buffer.alloc(0),
          },
          isPrivate: false,
          publishTime: new Date(),
          skipRefreshPackageManifests: true,
        };
        const pkgVersion2 = await packageManagerService.publish(publishCmd2, user);
        assert.ok(pkgVersion2.version === '2.0.0');

        await packageSyncerService.executeTask(task);

        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        const log = await TestUtil.readStreamToLog(stream);
        // console.log(log);
        assert.ok(log.includes('Synced version 2.0.0 already exists, skip publish, try to set in local manifest'));
        assert.ok(log.includes('] 🚧 Syncing versions 1 => 2'));

        const fullManifests = await packageManagerService.listPackageFullManifests(
          '@cnpmcore',
          'test-sync-package-has-two-versions',
        );
        assert.ok(fullManifests.data);
        assert.ok(fullManifests.data.versions['2.0.0']);
      });

      it('should skip self registry', async () => {
        const name = '@cnpmcore/test-self-sync';
        const { user } = await userService.create({
          name: 'test-user',
          password: 'this-is-password',
          email: 'hello@example.com',
          ip: '127.0.0.1',
        });

        const registry = await registryManagerService.ensureSelfRegistry();

        const publishCmd = {
          scope: '@cnpmcore',
          name: 'test-self-sync',
          version: '1.0.0',
          description: '1.0.0',
          readme: '',
          registryId: registry.registryId,
          packageJson: { name, test: 'test', version: '1.0.0' },
          dist: {
            content: Buffer.alloc(0),
          },
          isPrivate: false,
          publishTime: new Date(),
          skipRefreshPackageManifests: false,
        };
        const pkgVersion = await packageManagerService.publish(publishCmd, user);
        assert.ok(pkgVersion.version === '1.0.0');

        await packageSyncerService.createTask(name);
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        await packageSyncerService.executeTask(task);

        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        const log = await TestUtil.readStreamToLog(stream);
        // console.log(log);
        assert.ok(log.includes(`${name} has been published to the self registry, skip sync ❌❌❌❌❌`));
      });

      it('should skip a private package without registryId', async () => {
        const name = 'cnpmcore-test-sync-deprecated';
        mock(app.config.cnpmcore, 'allowPublishNonScopePackage', true);
        await TestUtil.createPackage({ name, version: '9.9.9' });
        await PackageModel.update({ scope: '', name }, { registryId: null });
        const { registryId } = await registryManagerService.ensureDefaultRegistry();
        app.mockHttpclient(`https://registry.npmjs.org/${name}`, 'GET', {
          data: await TestUtil.readFixturesFile(`registry.npmjs.org/${name}.json`),
        });
        app.mockHttpclient(`https://registry.npmjs.org/${name}/-/${name}-0.0.0.tgz`, 'GET', {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        });

        async function sync(options?: SyncPackageTaskOptions) {
          await packageSyncerService.createTask(name, options);
          const task = await packageSyncerService.findExecuteTask();
          assert.ok(task);
          await packageSyncerService.executeTask(task);
          const { data } = await packageManagerService.listPackageFullManifests('', name);
          const pkg = await PackageModel.findOne({ scope: '', name });
          return { task, versions: Object.keys(data?.versions ?? {}), registryId: pkg?.registryId };
        }

        let { task, ...result } = await sync();
        assert.equal(task.state, TaskState.Fail);
        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        assert.match(await TestUtil.readStreamToLog(stream), /has been published to the self registry, skip sync/);
        assert.deepEqual(result, { versions: ['9.9.9'], registryId: null });

        // the registry was given explicitly
        ({ task, ...result } = await sync({ registryId }));
        assert.equal(task.state, TaskState.Success);
        assert.deepEqual(result, { versions: ['0.0.0'], registryId });
      });

      it('should updated package manifests when version insert duplicated', async () => {
        // https://www.npmjs.com/package/@cnpmcore/test-sync-package-has-two-versions
        const name = '@cnpmcore/test-sync-package-has-two-versions';
        await packageSyncerService.createTask(name);
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        assert.equal(task.targetName, name);

        const { user } = await userService.create({
          name: 'test-user',
          password: 'this-is-password',
          email: 'hello@example.com',
          ip: '127.0.0.1',
        });

        const publishCmd = {
          scope: '@cnpmcore',
          name: 'test-sync-package-has-two-versions',
          version: '1.0.0',
          description: '1.0.0',
          readme: '',
          registryId: undefined,
          packageJson: { name, test: 'test', version: '1.0.0' },
          dist: {
            content: Buffer.alloc(0),
          },
          isPrivate: false,
          publishTime: new Date(),
          skipRefreshPackageManifests: false,
        };
        const pkgVersion = await packageManagerService.publish(publishCmd, user);
        assert.ok(pkgVersion.version === '1.0.0');

        const publishCmd2 = {
          scope: '@cnpmcore',
          name: 'test-sync-package-has-two-versions',
          version: '2.0.0',
          description: '2.0.0',
          readme: '',
          registryId: undefined,
          packageJson: { name, test: 'test', version: '2.0.0' },
          dist: {
            content: Buffer.alloc(0),
          },
          isPrivate: false,
          publishTime: new Date(),
          skipRefreshPackageManifests: true,
        };
        const pkgVersion2 = await packageManagerService.publish(publishCmd2, user);
        assert.ok(pkgVersion2.version === '2.0.0');

        // 模拟查询未发现版本重复，写入时异常
        mock(packageRepository, 'findPackageVersion', async () => null);
        await packageSyncerService.executeTask(task);

        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        const log = await TestUtil.readStreamToLog(stream);
        // console.log(log);
        assert.ok(log.includes('Synced version 2.0.0 already exists, skip publish, try to set in local manifest'));
        assert.ok(log.includes('] 🚧 Syncing versions 1 => 2'));
      });

      it('should skip version when insert error', async () => {
        // https://www.npmjs.com/package/@cnpmcore/test-sync-package-has-two-versions
        const name = '@cnpmcore/test-sync-package-has-two-versions';
        await packageSyncerService.createTask(name);
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        assert.equal(task.targetName, name);
        const { user } = await userService.create({
          name: 'test-user',
          password: 'this-is-password',
          email: 'hello@example.com',
          ip: '127.0.0.1',
        });

        const publishCmd = {
          scope: '@cnpmcore',
          name: 'test-sync-package-has-two-versions',
          version: '1.0.0',
          description: '1.0.0',
          readme: '',
          registryId: undefined,
          packageJson: { name, test: 'test', version: '1.0.0' },
          dist: {
            content: Buffer.alloc(0),
          },
          isPrivate: false,
          publishTime: new Date(),
          skipRefreshPackageManifests: false,
        };
        const pkgVersion = await packageManagerService.publish(publishCmd, user);
        assert.ok(pkgVersion.version === '1.0.0');

        // 模拟查询未发现版本重复，写入时异常
        mock(packageRepository, 'findPackageVersion', async () => null);

        mock(packageRepository, 'createPackageVersion', async () => {
          throw new Error('mock error');
        });
        await packageSyncerService.executeTask(task);

        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        const log = await TestUtil.readStreamToLog(stream);
        assert.ok(log.includes(' Synced updated 0 versions, removed 0 versions'));
      });

      // FIXME: flaky test
      it.skip('event cork should work', async () => {
        // https://www.npmjs.com/package/@cnpmcore/test-sync-package-has-two-versions
        const name = '@cnpmcore/test-sync-package-has-two-versions';
        await packageSyncerService.createTask(name);
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        assert.equal(task.targetName, name);

        await packageSyncerService.executeTask(task);
        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);

        const finishedTask = (await taskService.findTask(task.taskId)) as TaskEntity;

        const changes = await changeRepository.query(0, 100);
        const [firstChange] = changes;
        const firstChangeDate = new Date(firstChange.createdAt);
        const taskFinishedDate = new Date(finishedTask.updatedAt);

        // 任务结束后一起触发
        assert.ok(firstChangeDate.getTime() - taskFinishedDate.getTime() > 0);
      });

      it('should bulk update maintainer dist', async () => {
        // https://www.npmjs.com/package/@cnpmcore/test-sync-package-has-two-versions
        const name = '@cnpmcore/test-sync-package-has-two-versions';
        await packageSyncerService.createTask(name);
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        assert.equal(task.targetName, name);
        let called = 0;

        mock(packageManagerService, 'refreshPackageMaintainersToDists', async () => {
          called++;
        });
        await packageSyncerService.executeTask(task);
        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);

        const finishedTask = (await taskService.findTask(task.taskId)) as TaskEntity;

        assert.equal(finishedTask.state, TaskState.Success);
        assert.equal(called, 1);
      });
    });

    it.skip('should sync missing versions in database', async () => {
      // https://www.npmjs.com/package/@cnpmcore/test-sync-package-has-two-versions
      const name = '@cnpmcore/test-sync-package-has-two-versions';
      await packageSyncerService.createTask(name);
      let task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      let stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      let log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('] 🟢 Synced updated 2 versions, removed 0 versions'));
      assert.ok(log.includes('] 🚧 Syncing versions 0 => 2'));

      const pkg = await packageRepository.findPackage('@cnpmcore', 'test-sync-package-has-two-versions');
      assert.ok(pkg);
      await packageRepository.removePackageVersions(pkg.packageId);

      await packageSyncerService.createTask(name);
      task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(!log.includes('] 🟢 Synced updated 0 versions, removed 0 versions'));
      assert.ok(log.includes('] 🐛 Remote version 1.0.0 not exists on database'));
      assert.ok(log.includes('] 🐛 Remote version 2.0.0 not exists on database'));
      assert.ok(log.includes('] 🚧 Syncing versions 2 => 2'));
    });

    it('should sync a removed latest version', async () => {
      app.mockHttpclient('https://registry.npmjs.org/%40cnpmcore%2Ftest-sync-package-has-two-versions', 'GET', {
        data: '{"_id":"@cnpmcore/test-sync-package-has-two-versions","_rev":"4-541287ae0a14039fea89ac08fa5ec53d","name":"@cnpmcore/test-sync-package-has-two-versions","dist-tags":{"latest":"2.0.0","next":"2.0.0"},"versions":{"1.0.0":{"name":"@cnpmcore/test-sync-package-has-two-versions","version":"1.0.0","description":"cnpmcore local test package","main":"index.js","scripts":{"test":"echo \\"hello\\""},"author":"","license":"MIT","gitHead":"60cfb1cf401f87a60a1b0dfd7ee739f98ffd7847","_id":"@cnpmcore/test-sync-package-has-two-versions@1.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-WR0T96H8t7ss1FK8GWPPblx+usbjU4bNGRjMHS9t/oVA5DgJDxitydPSFPeIUtXciyekI7R47do9Lc3GgC4P5A==","shasum":"2ddc6ee93b92be6d64139fb1a631d2610f43e946","tarball":"https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-1.0.0.tgz","fileCount":2,"unpackedSize":238,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEYCIQDj5Ui2GU8nVmHFk0hCt/i3gPW9eQdOCZgKzpAlkvERwQIhAPZ0NCefLoEfOpnbdKAUr7Ng9Sy6FMnTsDxDaM2dQHNw"}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/test-sync-package-has-two-versions_1.0.0_1639442699824_0.6948988437963031"},"_hasShrinkwrap":false},"2.0.0":{"name":"@cnpmcore/test-sync-package-has-two-versions","version":"2.0.0","description":"cnpmcore local test package","main":"index.js","scripts":{"test":"echo \\"hello\\""},"author":"","license":"MIT","gitHead":"60cfb1cf401f87a60a1b0dfd7ee739f98ffd7847","_id":"@cnpmcore/test-sync-package-has-two-versions@2.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-qgHLQzXq+VN7q0JWibeBYrqb3Iajl4lpVuxlQstclRz4ejujfDFswBGSXmCv9FyIIdmSAe5bZo0oHQLsod3pAA==","shasum":"891eb8e08ceadbd86e75b6d66f31f7e5a28a8d68","tarball":"https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-2.0.0.tgz","fileCount":2,"unpackedSize":238,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEQCIAWVz7mIHF23Gq4a+Swsj2ZSdn87991HcE1+fQm8shNCAiByOIuhaZAbo9hct24qYf7FWqx6Lyluo+Rpnrn91//Ibg=="}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/test-sync-package-has-two-versions_2.0.0_1639442732240_0.33204392278137207"},"_hasShrinkwrap":false}},"time":{"created":"2021-12-14T00:44:59.775Z","1.0.0":"2021-12-14T00:44:59.940Z","modified":"2022-05-23T02:33:52.613Z","2.0.0":"2021-12-14T00:45:32.457Z"},"maintainers":[{"email":"killa07071201@gmail.com","name":"killagu"},{"email":"fengmk2@gmail.com","name":"fengmk2"}],"description":"cnpmcore local test package","license":"MIT","readme":"ERROR: No README data found!","readmeFilename":""}',
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-1.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      app.mockHttpclient(
        'https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-2.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      const name = '@cnpmcore/test-sync-package-has-two-versions';
      await packageSyncerService.createTask(name);
      let task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      let stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      let log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('] 🟢 Synced updated 2 versions'));
      app.mockAgent().assertNoPendingInterceptors();

      const pkg = await packageRepository.findPackage('@cnpmcore', 'test-sync-package-has-two-versions');
      assert.ok(pkg);
      await packageManagerService.savePackageTag(pkg, 'latest', '1.0.0', true);
      mock(app.config.cnpmcore, 'hookEnable', true);

      app.mockHttpclient('https://registry.npmjs.org/%40cnpmcore%2Ftest-sync-package-has-two-versions', 'GET', {
        data: '{"_id":"@cnpmcore/test-sync-package-has-two-versions","_rev":"4-541287ae0a14039fea89ac08fa5ec53d","name":"@cnpmcore/test-sync-package-has-two-versions","dist-tags":{"latest":"2.0.0","next":"2.0.0"},"versions":{"2.0.0":{"name":"@cnpmcore/test-sync-package-has-two-versions","version":"2.0.0","description":"cnpmcore local test package","main":"index.js","scripts":{"test":"echo \\"hello\\""},"author":"","license":"MIT","gitHead":"60cfb1cf401f87a60a1b0dfd7ee739f98ffd7847","_id":"@cnpmcore/test-sync-package-has-two-versions@2.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-qgHLQzXq+VN7q0JWibeBYrqb3Iajl4lpVuxlQstclRz4ejujfDFswBGSXmCv9FyIIdmSAe5bZo0oHQLsod3pAA==","shasum":"891eb8e08ceadbd86e75b6d66f31f7e5a28a8d68","tarball":"https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-2.0.0.tgz","fileCount":2,"unpackedSize":238,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEQCIAWVz7mIHF23Gq4a+Swsj2ZSdn87991HcE1+fQm8shNCAiByOIuhaZAbo9hct24qYf7FWqx6Lyluo+Rpnrn91//Ibg=="}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/test-sync-package-has-two-versions_2.0.0_1639442732240_0.33204392278137207"},"_hasShrinkwrap":false}},"time":{"created":"2021-12-14T00:44:59.775Z","1.0.0":"2021-12-14T00:44:59.940Z","modified":"2022-05-23T02:33:52.613Z","2.0.0":"2021-12-14T00:45:32.457Z"},"maintainers":[{"email":"killa07071201@gmail.com","name":"killagu"},{"email":"fengmk2@gmail.com","name":"fengmk2"}],"description":"cnpmcore local test package","license":"MIT","readme":"ERROR: No README data found!","readmeFilename":""}',
        persist: false,
        repeats: 2,
      });
      await packageSyncerService.createTask(name);
      task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('removed 1 versions'));
      assert.ok(log.includes('] 🟢 Removed version 1.0.0 success'));
      const r = await packageManagerService.listPackageFullManifests('@cnpmcore', 'test-sync-package-has-two-versions');
      assert.ok(r.data);
      assert.equal(Object.keys(r.data.versions).length, 1);
      assert.ok(!r.data.versions['1.0.0'], '1.0.0 should not exists');
      assert.equal(r.data['dist-tags'].latest, '2.0.0');
      // The PACKAGE_VERSION_REMOVED change and CreateHook task are created by an async
      // event handler after executeTask returns, poll to avoid flaky assertions
      let foundChange = false;
      let hookTask: CreateHookTask | null = null;
      for (let i = 0; i < 10 && !(foundChange && hookTask); i++) {
        if (!foundChange) {
          const changes = await changeRepository.query(0, 100);
          foundChange = changes.some(
            (change) =>
              change.type === 'PACKAGE_VERSION_REMOVED' &&
              change.targetName === name &&
              change.data.version === '1.0.0',
          );
        }
        if (!hookTask) {
          hookTask = (await taskService.findExecuteTask(TaskType.CreateHook)) as CreateHookTask | null;
        }
        if (!foundChange || !hookTask) {
          await setTimeout(100);
        }
      }
      assert.ok(foundChange, 'PACKAGE_VERSION_REMOVED change should exist');
      assert.ok(hookTask);
      assert.deepEqual(hookTask.data.hookEvent.change, {
        'dist-tag': 'latest',
        version: '1.0.0',
      });
    });

    it('should work on unpublished package', async () => {
      app.mockHttpclient('https://registry.npmjs.org/rollup-config-mbp', 'GET', {
        data: '{"_id":"rollup-config-mbp","name":"rollup-config-mbp","time":{"created":"2020-09-25T09:18:36.405Z","0.0.1-alpha.1":"2020-09-25T09:18:36.552Z","modified":"2022-01-14T12:34:32.620Z","unpublished":{"time":"2022-01-14T12:34:32.620Z","versions":["0.0.1-alpha.1"]}}}',
        persist: false,
      });
      let name = 'rollup-config-mbp';
      // ignore unpublished when local package not exists
      await packageSyncerService.createTask(name);
      let task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      let stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      let log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes(`] 🟢 Package "${name}" was removed in remote registry`));
      let data = await packageManagerService.listPackageFullManifests('', name);
      assert.ok(data.data === null);

      // sync unpublished
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/cnpmcore-test-sync-deprecated.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('] 🟢 Synced '));
      data = await packageManagerService.listPackageFullManifests('', name);
      // console.log(data.data);
      assert.ok(data.data);
      assert.ok(!data.data.time.unpublished);
      assert.ok(data.data.maintainers);
      app.mockAgent().assertNoPendingInterceptors();

      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: '{"_id":"cnpmcore-test-sync-deprecated","name":"cnpmcore-test-sync-deprecated","time":{"created":"2020-09-25T09:18:36.405Z","0.0.1-alpha.1":"2020-09-25T09:18:36.552Z","modified":"2022-01-14T12:34:32.620Z","unpublished":{"time":"2022-01-14T12:34:32.620Z","versions":["0.0.1-alpha.1"]}}}',
        persist: false,
      });
      await packageSyncerService.createTask(name);
      task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes(`] 🟢 Package "${name}" was removed in remote registry`));
      data = await packageManagerService.listPackageFullManifests('', name);
      // console.log(data.data);
      assert.ok(data.data?.time.unpublished);
      assert.ok(!data.data?.maintainers);
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should remove an unpublished package that still has maintainers', async () => {
      const name = 'cnpmcore-test-sync-deprecated';
      const syncPackage = async (data: Buffer | string) => {
        app.mockHttpclient(`https://registry.npmjs.org/${name}`, 'GET', { data, persist: false });
        await packageSyncerService.createTask(name);
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        await packageSyncerService.executeTask(task);
        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        return await TestUtil.readStreamToLog(stream);
      };
      app.mockHttpclient(`https://registry.npmjs.org/${name}/-/${name}-0.0.0.tgz`, 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
      });
      await syncPackage(await TestUtil.readFixturesFile(`registry.npmjs.org/${name}.json`));
      let { data } = await packageManagerService.listPackageFullManifests('', name);
      assert.deepEqual(Object.keys(data?.versions ?? {}), ['0.0.0']);

      const log = await syncPackage(
        JSON.stringify({
          _id: name,
          name,
          time: {
            created: '2021-12-11T18:09:24.624Z',
            modified: '2022-01-14T12:34:32.620Z',
            unpublished: { time: '2022-01-14T12:34:32.620Z', versions: ['0.0.0'] },
          },
          maintainers: [{ name: 'fengmk2', email: 'fengmk2@gmail.com' }],
        }),
      );
      assert.ok(log.includes(`] 🟢 Package "${name}" was removed in remote registry`));
      ({ data } = await packageManagerService.listPackageFullManifests('', name));
      assert.ok(data?.time.unpublished);
      assert.ok(!data.versions);
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should clear the error of a failed attempt when the package is removed', async () => {
      const name = 'cnpmcore-test-sync-deprecated';
      const executeTask = async () => {
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        await packageSyncerService.executeTask(task);
        return await taskService.findTask(task.taskId);
      };
      app.mockHttpclient(`https://registry.npmjs.org/${name}/-/${name}-0.0.0.tgz`, 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
      });
      app.mockHttpclient(`https://registry.npmjs.org/${name}`, 'GET', {
        data: await TestUtil.readFixturesFile(`registry.npmjs.org/${name}.json`),
        persist: false,
      });
      await packageSyncerService.createTask(name);
      await executeTask();

      await packageSyncerService.createTask(name, { upstreamRev: rev(9), upstreamDeleted: true });
      mock.errorOnce(NPMRegistry.prototype, 'getFullManifestsBuffer', 'mock error');
      let task = await executeTask();
      assert.equal(task?.state, TaskState.Waiting);
      assert.match(task.error, /request manifests error: .*mock error/);

      app.mockHttpclient(`https://registry.npmjs.org/${name}`, 'GET', { status: 404, data: '', persist: false });
      task = await executeTask();
      assert.equal(task?.state, TaskState.Success);
      assert.equal(task.error, '');
    });

    it('should not add maintainers when a sync removes all versions', async () => {
      const name = 'cnpmcore-test-sync-deprecated';
      const manifest = await TestUtil.readJSONFile(TestUtil.getFixtures(`registry.npmjs.org/${name}.json`));
      const syncPackage = async (data: object) => {
        app.mockHttpclient(`https://registry.npmjs.org/${name}`, 'GET', { data: JSON.stringify(data), persist: false });
        await packageSyncerService.createTask(name);
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        await packageSyncerService.executeTask(task);
      };
      app.mockHttpclient(`https://registry.npmjs.org/${name}/-/${name}-0.0.0.tgz`, 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
      });
      await syncPackage(manifest);

      // npm replaced all versions with a placeholder, and its tarball is not available
      const npmUser = { name: 'npm', email: 'npm@npmjs.com' };
      const version = '0.0.1-security';
      const tarball = `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`;
      app.mockHttpclient(tarball, 'GET', { status: 404, data: '', persist: false });
      await syncPackage({
        ...manifest,
        'dist-tags': { latest: version },
        versions: {
          [version]: { ...manifest.versions['0.0.0'], version, _npmUser: npmUser, dist: { tarball } },
        },
        maintainers: [npmUser],
      });
      const { data } = await packageManagerService.listPackageFullManifests('', name);
      assert.ok(data?.time.unpublished);
      assert.ok(!data.versions);
      assert.ok(!data.maintainers);
    });

    it('should work on mock package.readme is undefined', async () => {
      const pkg = await TestUtil.readJSONFile(
        TestUtil.getFixtures('registry.npmjs.org/cnpmcore-test-sync-dependencies.json'),
      );
      delete pkg.readme;
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-dependencies', 'GET', {
        data: JSON.stringify(pkg),
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/cnpmcore-test-sync-dependencies/-/cnpmcore-test-sync-dependencies-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      const name = 'cnpmcore-test-sync-dependencies';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('] 📦 Add dependency "cnpmcore-test-sync-deprecated" sync task: '));
      const { data } = await packageManagerService.listPackageFullManifests('', name);
      assert.ok(data);
      assert.equal(data.readme, '');
    });

    it('should auto sync _npmUser property when it different', async () => {
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: '{"_id":"cnpmcore-test-sync-deprecated","_rev":"2-bc8b9a2f6532d1bb3f94eaa4e82dbfe0","name":"cnpmcore-test-sync-deprecated","dist-tags":{"latest":"0.0.0"},"versions":{"0.0.0":{"name":"cnpmcore-test-sync-deprecated","version":"0.0.0","description":"","main":"index.js","scripts":{},"author":"","license":"ISC","dependencies":{},"_id":"cnpmcore-test-sync-deprecated@0.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-ptVWDP7Z39wOBk5EBwi2x8/SKZblEsVcdL0jjIsaI2KdLwVpRRRnezJSKpUsXr982nGf0j7nh6RcHSg4Wlu3AA==","shasum":"c73398ff6db39d138a56c04c7a90f35b70d7b78f","tarball":"https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz","fileCount":1,"unpackedSize":250,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEQCIFqvSEQ9eD3eZ09kfQOKO1j6LnjPeqAfbyYLWlEpxmJHAiAzD+2a4RHF8Vu5N+2wT4kagARnRb47FqpgD08elWVBgA=="}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/cnpmcore-test-sync-deprecated_0.0.0_1639246164624_0.5739637441745657"},"_hasShrinkwrap":false,"deprecated":"only test for cnpmcore"}},"time":{"created":"2021-12-11T18:09:24.624Z","0.0.0":"2021-12-11T18:09:24.768Z","modified":"2022-04-12T06:56:55.617Z"},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"license":"ISC","readme":"ERROR: No README data found!","readmeFilename":""}',
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      // https://github.com/cnpm/cnpmcore/issues/910
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      let task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      let stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      let log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('🚧 Syncing versions 0 => 1'));
      let res = await packageManagerService.listPackageFullManifests('', name);
      assert.ok(res.data);
      assert.ok(res.data.versions);
      assert.deepEqual(res.data.versions[res.data['dist-tags'].latest]?._npmUser, {
        name: 'fengmk2',
        email: 'fengmk2@gmail.com',
      });
      app.mockAgent().assertNoPendingInterceptors();

      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: '{"_id":"cnpmcore-test-sync-deprecated","_rev":"2-bc8b9a2f6532d1bb3f94eaa4e82dbfe0","name":"cnpmcore-test-sync-deprecated","dist-tags":{"latest":"0.0.0"},"versions":{"0.0.0":{"name":"cnpmcore-test-sync-deprecated","version":"0.0.0","description":"","main":"index.js","scripts":{},"author":"","license":"ISC","dependencies":{},"_id":"cnpmcore-test-sync-deprecated@0.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-ptVWDP7Z39wOBk5EBwi2x8/SKZblEsVcdL0jjIsaI2KdLwVpRRRnezJSKpUsXr982nGf0j7nh6RcHSg4Wlu3AA==","shasum":"c73398ff6db39d138a56c04c7a90f35b70d7b78f","tarball":"https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz","fileCount":1,"unpackedSize":250,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEQCIFqvSEQ9eD3eZ09kfQOKO1j6LnjPeqAfbyYLWlEpxmJHAiAzD+2a4RHF8Vu5N+2wT4kagARnRb47FqpgD08elWVBgA=="}]},"_npmUser":{"name":"fengmk2-changed","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/cnpmcore-test-sync-deprecated_0.0.0_1639246164624_0.5739637441745657"},"_hasShrinkwrap":false,"deprecated":"only test for cnpmcore"}},"time":{"created":"2021-12-11T18:09:24.624Z","0.0.0":"2021-12-11T18:09:24.768Z","modified":"2022-04-12T06:56:55.617Z"},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"license":"ISC","readme":"ERROR: No README data found!","readmeFilename":""}',
        persist: false,
      });
      await packageSyncerService.createTask(name);
      task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('🚧 Syncing versions 1 => 1'));
      assert.match(log, /different meta: {"_npmUser"/);
      res = await packageManagerService.listPackageFullManifests('', name);
      assert.ok(res.data?.versions);
      assert.deepEqual(res.data.versions[res.data['dist-tags'].latest]?._npmUser, {
        name: 'fengmk2-changed',
        email: 'fengmk2@gmail.com',
      });
      const abbrRes = await packageManagerService.listPackageAbbreviatedManifests('', name);
      assert.ok(abbrRes.data);
      assert.deepEqual((abbrRes.data as any).versions[abbrRes.data['dist-tags'].latest]?._npmUser, {
        name: 'fengmk2-changed',
        email: 'fengmk2@gmail.com',
      });
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should auto sync missing hasInstallScript property', async () => {
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: '{"_id":"cnpmcore-test-sync-deprecated","_rev":"2-bc8b9a2f6532d1bb3f94eaa4e82dbfe0","name":"cnpmcore-test-sync-deprecated","dist-tags":{"latest":"0.0.0"},"versions":{"0.0.0":{"name":"cnpmcore-test-sync-deprecated","version":"0.0.0","description":"","main":"index.js","scripts":{},"author":"","license":"ISC","dependencies":{},"_id":"cnpmcore-test-sync-deprecated@0.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-ptVWDP7Z39wOBk5EBwi2x8/SKZblEsVcdL0jjIsaI2KdLwVpRRRnezJSKpUsXr982nGf0j7nh6RcHSg4Wlu3AA==","shasum":"c73398ff6db39d138a56c04c7a90f35b70d7b78f","tarball":"https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz","fileCount":1,"unpackedSize":250,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEQCIFqvSEQ9eD3eZ09kfQOKO1j6LnjPeqAfbyYLWlEpxmJHAiAzD+2a4RHF8Vu5N+2wT4kagARnRb47FqpgD08elWVBgA=="}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/cnpmcore-test-sync-deprecated_0.0.0_1639246164624_0.5739637441745657"},"_hasShrinkwrap":false,"deprecated":"only test for cnpmcore"}},"time":{"created":"2021-12-11T18:09:24.624Z","0.0.0":"2021-12-11T18:09:24.768Z","modified":"2022-04-12T06:56:55.617Z"},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"license":"ISC","readme":"ERROR: No README data found!","readmeFilename":""}',
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      // https://github.com/cnpm/cnpm/issues/374
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      let task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      let stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      let log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('🚧 Syncing versions 0 => 1'));
      let res = await packageManagerService.listPackageFullManifests('', name);
      assert.ok(res.data);
      assert.ok(res.data.versions);
      assert.equal(res.data.versions[res.data['dist-tags'].latest]?.hasInstallScript, undefined);
      app.mockAgent().assertNoPendingInterceptors();

      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: '{"_id":"cnpmcore-test-sync-deprecated","_rev":"2-bc8b9a2f6532d1bb3f94eaa4e82dbfe0","name":"cnpmcore-test-sync-deprecated","dist-tags":{"latest":"0.0.0"},"versions":{"0.0.0":{"name":"cnpmcore-test-sync-deprecated","version":"0.0.0","description":"","main":"index.js","scripts":{"install":"echo 1"},"author":"","license":"ISC","dependencies":{},"_id":"cnpmcore-test-sync-deprecated@0.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-ptVWDP7Z39wOBk5EBwi2x8/SKZblEsVcdL0jjIsaI2KdLwVpRRRnezJSKpUsXr982nGf0j7nh6RcHSg4Wlu3AA==","shasum":"c73398ff6db39d138a56c04c7a90f35b70d7b78f","tarball":"https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz","fileCount":1,"unpackedSize":250,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEQCIFqvSEQ9eD3eZ09kfQOKO1j6LnjPeqAfbyYLWlEpxmJHAiAzD+2a4RHF8Vu5N+2wT4kagARnRb47FqpgD08elWVBgA=="}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/cnpmcore-test-sync-deprecated_0.0.0_1639246164624_0.5739637441745657"},"_hasShrinkwrap":false,"deprecated":"only test for cnpmcore"}},"time":{"created":"2021-12-11T18:09:24.624Z","0.0.0":"2021-12-11T18:09:24.768Z","modified":"2022-04-12T06:56:55.617Z"},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"license":"ISC","readme":"ERROR: No README data found!","readmeFilename":""}',
        persist: false,
      });
      await packageSyncerService.createTask(name);
      task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('🚧 Syncing versions 1 => 1'));
      assert.ok(res.data);
      res = await packageManagerService.listPackageFullManifests('', name);
      assert.ok(res.data?.versions);
      assert.ok(res.data.versions[res.data['dist-tags'].latest]?.hasInstallScript === true);
      const abbrRes = await packageManagerService.listPackageAbbreviatedManifests('', name);
      assert.ok(abbrRes.data);
      assert.ok(abbrRes.data.versions[abbrRes.data['dist-tags'].latest]?.hasInstallScript === true);
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should ignore package.version.readme exists', async () => {
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: '{"_id":"cnpmcore-test-sync-deprecated","_rev":"2-bc8b9a2f6532d1bb3f94eaa4e82dbfe0","name":"cnpmcore-test-sync-deprecated","dist-tags":{"latest":"0.0.0"},"versions":{"0.0.0":{"name":"cnpmcore-test-sync-deprecated","readme":"foo readme","version":"0.0.0","description":"","main":"index.js","scripts":{},"author":"","license":"ISC","dependencies":{},"_id":"cnpmcore-test-sync-deprecated@0.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-ptVWDP7Z39wOBk5EBwi2x8/SKZblEsVcdL0jjIsaI2KdLwVpRRRnezJSKpUsXr982nGf0j7nh6RcHSg4Wlu3AA==","shasum":"c73398ff6db39d138a56c04c7a90f35b70d7b78f","tarball":"https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz","fileCount":1,"unpackedSize":250,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEQCIFqvSEQ9eD3eZ09kfQOKO1j6LnjPeqAfbyYLWlEpxmJHAiAzD+2a4RHF8Vu5N+2wT4kagARnRb47FqpgD08elWVBgA=="}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/cnpmcore-test-sync-deprecated_0.0.0_1639246164624_0.5739637441745657"},"_hasShrinkwrap":false,"deprecated":"only test for cnpmcore"}},"time":{"created":"2021-12-11T18:09:24.624Z","0.0.0":"2021-12-11T18:09:24.768Z","modified":"2022-04-12T06:56:55.617Z"},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"license":"ISC","readme":"mock readme content","readmeFilename":""}',
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('] 🔗 https://registry.npmjs.org/cnpmcore-test-sync-deprecated'));
      const { data } = await packageManagerService.listPackageFullManifests('', name);
      assert.ok(data);
      assert.equal(data.readme, 'mock readme content');
      assert.equal(data.versions['0.0.0']?.readme, undefined);
    });

    it('should work on mock package.readme is object', async () => {
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: '{"_id":"cnpmcore-test-sync-deprecated","_rev":"2-bc8b9a2f6532d1bb3f94eaa4e82dbfe0","name":"cnpmcore-test-sync-deprecated","dist-tags":{"latest":"0.0.0"},"versions":{"0.0.0":{"name":"cnpmcore-test-sync-deprecated","readme":"foo readme","version":"0.0.0","description":"","main":"index.js","scripts":{},"author":"","license":"ISC","dependencies":{},"_id":"cnpmcore-test-sync-deprecated@0.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-ptVWDP7Z39wOBk5EBwi2x8/SKZblEsVcdL0jjIsaI2KdLwVpRRRnezJSKpUsXr982nGf0j7nh6RcHSg4Wlu3AA==","shasum":"c73398ff6db39d138a56c04c7a90f35b70d7b78f","tarball":"https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz","fileCount":1,"unpackedSize":250,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEQCIFqvSEQ9eD3eZ09kfQOKO1j6LnjPeqAfbyYLWlEpxmJHAiAzD+2a4RHF8Vu5N+2wT4kagARnRb47FqpgD08elWVBgA=="}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/cnpmcore-test-sync-deprecated_0.0.0_1639246164624_0.5739637441745657"},"_hasShrinkwrap":false,"deprecated":"only test for cnpmcore"}},"time":{"created":"2021-12-11T18:09:24.624Z","0.0.0":"2021-12-11T18:09:24.768Z","modified":"2022-04-12T06:56:55.617Z"},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"license":"ISC","readme":{"foo":"mock readme is object"},"readmeFilename":""}',
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const data = await packageManagerService.listPackageFullManifests('', name);
      assert.equal(data.data?.readme, '{"foo":"mock readme is object"}');
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should sync dist-tags change', async () => {
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: '{"_id":"cnpmcore-test-sync-deprecated","_rev":"2-bc8b9a2f6532d1bb3f94eaa4e82dbfe0","name":"cnpmcore-test-sync-deprecated","dist-tags":{"latest":"0.0.0"},"versions":{"0.0.0":{"name":"cnpmcore-test-sync-deprecated","readme":"foo readme","version":"0.0.0","description":"","main":"index.js","scripts":{},"author":"","license":"ISC","dependencies":{},"_id":"cnpmcore-test-sync-deprecated@0.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-ptVWDP7Z39wOBk5EBwi2x8/SKZblEsVcdL0jjIsaI2KdLwVpRRRnezJSKpUsXr982nGf0j7nh6RcHSg4Wlu3AA==","shasum":"c73398ff6db39d138a56c04c7a90f35b70d7b78f","tarball":"https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz","fileCount":1,"unpackedSize":250,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEQCIFqvSEQ9eD3eZ09kfQOKO1j6LnjPeqAfbyYLWlEpxmJHAiAzD+2a4RHF8Vu5N+2wT4kagARnRb47FqpgD08elWVBgA=="}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/cnpmcore-test-sync-deprecated_0.0.0_1639246164624_0.5739637441745657"},"_hasShrinkwrap":false,"deprecated":"only test for cnpmcore"}},"time":{"created":"2021-12-11T18:09:24.624Z","0.0.0":"2021-12-11T18:09:24.768Z","modified":"2022-04-12T06:56:55.617Z"},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"license":"ISC","readme":{"foo":"mock readme is object"},"readmeFilename":""}',
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      let task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      let stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      let log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('[1] Synced version 0.0.0 success'));
      assert.ok(log.includes('🟢 Synced 1 tags: [{"action":"change","tag":"latest","version":"0.0.0"}]'));
      let data = await packageManagerService.listPackageFullManifests('', name);
      assert.deepEqual(data.data?.['dist-tags'], { latest: '0.0.0' });

      // update tags, add beta tag
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: '{"_id":"cnpmcore-test-sync-deprecated","_rev":"2-bc8b9a2f6532d1bb3f94eaa4e82dbfe0","name":"cnpmcore-test-sync-deprecated","dist-tags":{"latest":"0.0.0","beta":"0.0.0"},"versions":{"0.0.0":{"name":"cnpmcore-test-sync-deprecated","readme":"foo readme","version":"0.0.0","description":"","main":"index.js","scripts":{},"author":"","license":"ISC","dependencies":{},"_id":"cnpmcore-test-sync-deprecated@0.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-ptVWDP7Z39wOBk5EBwi2x8/SKZblEsVcdL0jjIsaI2KdLwVpRRRnezJSKpUsXr982nGf0j7nh6RcHSg4Wlu3AA==","shasum":"c73398ff6db39d138a56c04c7a90f35b70d7b78f","tarball":"https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz","fileCount":1,"unpackedSize":250,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEQCIFqvSEQ9eD3eZ09kfQOKO1j6LnjPeqAfbyYLWlEpxmJHAiAzD+2a4RHF8Vu5N+2wT4kagARnRb47FqpgD08elWVBgA=="}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/cnpmcore-test-sync-deprecated_0.0.0_1639246164624_0.5739637441745657"},"_hasShrinkwrap":false,"deprecated":"only test for cnpmcore"}},"time":{"created":"2021-12-11T18:09:24.624Z","0.0.0":"2021-12-11T18:09:24.768Z","modified":"2022-04-12T06:56:55.617Z"},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"license":"ISC","readme":{"foo":"mock readme is object"},"readmeFilename":""}',
        persist: false,
      });

      await packageSyncerService.createTask(name);
      task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(!log.includes('[1] Synced version 0.0.0 success'));
      assert.ok(log.includes('🟢 Synced 1 tags: [{"action":"change","tag":"beta","version":"0.0.0"}]'));
      data = await packageManagerService.listPackageFullManifests('', name);
      assert.ok(data.data);
      assert.deepEqual(data.data['dist-tags'], {
        latest: '0.0.0',
        beta: '0.0.0',
      });

      // all tags exists
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: '{"_id":"cnpmcore-test-sync-deprecated","_rev":"2-bc8b9a2f6532d1bb3f94eaa4e82dbfe0","name":"cnpmcore-test-sync-deprecated","dist-tags":{"latest":"0.0.0","beta":"0.0.0"},"versions":{"0.0.0":{"name":"cnpmcore-test-sync-deprecated","readme":"foo readme","version":"0.0.0","description":"","main":"index.js","scripts":{},"author":"","license":"ISC","dependencies":{},"_id":"cnpmcore-test-sync-deprecated@0.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-ptVWDP7Z39wOBk5EBwi2x8/SKZblEsVcdL0jjIsaI2KdLwVpRRRnezJSKpUsXr982nGf0j7nh6RcHSg4Wlu3AA==","shasum":"c73398ff6db39d138a56c04c7a90f35b70d7b78f","tarball":"https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz","fileCount":1,"unpackedSize":250,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEQCIFqvSEQ9eD3eZ09kfQOKO1j6LnjPeqAfbyYLWlEpxmJHAiAzD+2a4RHF8Vu5N+2wT4kagARnRb47FqpgD08elWVBgA=="}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/cnpmcore-test-sync-deprecated_0.0.0_1639246164624_0.5739637441745657"},"_hasShrinkwrap":false,"deprecated":"only test for cnpmcore"}},"time":{"created":"2021-12-11T18:09:24.624Z","0.0.0":"2021-12-11T18:09:24.768Z","modified":"2022-04-12T06:56:55.617Z"},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"license":"ISC","readme":{"foo":"mock readme is object"},"readmeFilename":""}',
        persist: false,
      });
      await packageSyncerService.createTask(name);
      task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(!log.includes('[1] Synced version 0.0.0 success'));
      assert.ok(!log.includes('🟢 Synced 1 tags: '));
      data = await packageManagerService.listPackageFullManifests('', name);
      assert.ok(data.data);
      assert.deepEqual(data.data['dist-tags'], {
        latest: '0.0.0',
        beta: '0.0.0',
      });

      // sync remove beta tags
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: '{"_id":"cnpmcore-test-sync-deprecated","_rev":"2-bc8b9a2f6532d1bb3f94eaa4e82dbfe0","name":"cnpmcore-test-sync-deprecated","dist-tags":{"latest":"0.0.0"},"versions":{"0.0.0":{"name":"cnpmcore-test-sync-deprecated","readme":"foo readme","version":"0.0.0","description":"","main":"index.js","scripts":{},"author":"","license":"ISC","dependencies":{},"_id":"cnpmcore-test-sync-deprecated@0.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-ptVWDP7Z39wOBk5EBwi2x8/SKZblEsVcdL0jjIsaI2KdLwVpRRRnezJSKpUsXr982nGf0j7nh6RcHSg4Wlu3AA==","shasum":"c73398ff6db39d138a56c04c7a90f35b70d7b78f","tarball":"https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz","fileCount":1,"unpackedSize":250,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEQCIFqvSEQ9eD3eZ09kfQOKO1j6LnjPeqAfbyYLWlEpxmJHAiAzD+2a4RHF8Vu5N+2wT4kagARnRb47FqpgD08elWVBgA=="}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/cnpmcore-test-sync-deprecated_0.0.0_1639246164624_0.5739637441745657"},"_hasShrinkwrap":false,"deprecated":"only test for cnpmcore"}},"time":{"created":"2021-12-11T18:09:24.624Z","0.0.0":"2021-12-11T18:09:24.768Z","modified":"2022-04-12T06:56:55.617Z"},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"license":"ISC","readme":{"foo":"mock readme is object"},"readmeFilename":""}',
        persist: false,
      });
      await packageSyncerService.createTask(name);
      task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(!log.includes('[1] Synced version 0.0.0 success'));
      assert.ok(log.includes('Synced 1 tags: [{"action":"remove","tag":"beta"}]'));
      data = await packageManagerService.listPackageFullManifests('', name);
      assert.ok(data.data);
      assert.deepEqual(data.data['dist-tags'], { latest: '0.0.0' });
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should only sync specific version when strictSyncSpecivicVersion is true.', async () => {
      mock(app.config.cnpmcore, 'strictSyncSpecivicVersion', true);
      app.mockHttpclient('https://registry.npmjs.org/%40cnpmcore%2Ftest-sync-package-has-two-versions', 'GET', {
        data: '{"_id":"@cnpmcore/test-sync-package-has-two-versions","_rev":"4-541287ae0a14039fea89ac08fa5ec53d","name":"@cnpmcore/test-sync-package-has-two-versions","dist-tags":{"latest":"2.0.0","next":"2.0.0"},"versions":{"1.0.0":{"name":"@cnpmcore/test-sync-package-has-two-versions","version":"1.0.0","description":"cnpmcore local test package","main":"index.js","scripts":{"test":"echo \\"hello\\""},"author":"","license":"MIT","gitHead":"60cfb1cf401f87a60a1b0dfd7ee739f98ffd7847","_id":"@cnpmcore/test-sync-package-has-two-versions@1.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-WR0T96H8t7ss1FK8GWPPblx+usbjU4bNGRjMHS9t/oVA5DgJDxitydPSFPeIUtXciyekI7R47do9Lc3GgC4P5A==","shasum":"2ddc6ee93b92be6d64139fb1a631d2610f43e946","tarball":"https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-1.0.0.tgz","fileCount":2,"unpackedSize":238,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEYCIQDj5Ui2GU8nVmHFk0hCt/i3gPW9eQdOCZgKzpAlkvERwQIhAPZ0NCefLoEfOpnbdKAUr7Ng9Sy6FMnTsDxDaM2dQHNw"}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/test-sync-package-has-two-versions_1.0.0_1639442699824_0.6948988437963031"},"_hasShrinkwrap":false},"2.0.0":{"name":"@cnpmcore/test-sync-package-has-two-versions","version":"2.0.0","description":"cnpmcore local test package","main":"index.js","scripts":{"test":"echo \\"hello\\""},"author":"","license":"MIT","gitHead":"60cfb1cf401f87a60a1b0dfd7ee739f98ffd7847","_id":"@cnpmcore/test-sync-package-has-two-versions@2.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-qgHLQzXq+VN7q0JWibeBYrqb3Iajl4lpVuxlQstclRz4ejujfDFswBGSXmCv9FyIIdmSAe5bZo0oHQLsod3pAA==","shasum":"891eb8e08ceadbd86e75b6d66f31f7e5a28a8d68","tarball":"https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-2.0.0.tgz","fileCount":2,"unpackedSize":238,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEQCIAWVz7mIHF23Gq4a+Swsj2ZSdn87991HcE1+fQm8shNCAiByOIuhaZAbo9hct24qYf7FWqx6Lyluo+Rpnrn91//Ibg=="}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/test-sync-package-has-two-versions_2.0.0_1639442732240_0.33204392278137207"},"_hasShrinkwrap":false}},"time":{"created":"2021-12-14T00:44:59.775Z","1.0.0":"2021-12-14T00:44:59.940Z","modified":"2022-05-23T02:33:52.613Z","2.0.0":"2021-12-14T00:45:32.457Z"},"maintainers":[{"email":"killa07071201@gmail.com","name":"killagu"},{"email":"fengmk2@gmail.com","name":"fengmk2"}],"description":"cnpmcore local test package","license":"MIT","readme":"ERROR: No README data found!","readmeFilename":""}',
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-1.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      app.mockHttpclient(
        'https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-2.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      const name = '@cnpmcore/test-sync-package-has-two-versions';
      await packageSyncerService.createTask(name, {
        specificVersions: ['1.0.0'],
      });
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      assert.ok(log.includes('] 🟢 Synced updated 1 versions'));
      assert.ok(app.mockAgent().pendingInterceptors().length === 1);
    });

    it('should sync specific versions and latest version.', async () => {
      app.mockHttpclient('https://registry.npmjs.org/%40cnpmcore%2Ftest-sync-package-has-two-versions', 'GET', {
        data: '{"_id":"@cnpmcore/test-sync-package-has-two-versions","_rev":"4-541287ae0a14039fea89ac08fa5ec53d","name":"@cnpmcore/test-sync-package-has-two-versions","dist-tags":{"latest":"2.0.0","next":"2.0.0"},"versions":{"1.0.0":{"name":"@cnpmcore/test-sync-package-has-two-versions","version":"1.0.0","description":"cnpmcore local test package","main":"index.js","scripts":{"test":"echo \\"hello\\""},"author":"","license":"MIT","gitHead":"60cfb1cf401f87a60a1b0dfd7ee739f98ffd7847","_id":"@cnpmcore/test-sync-package-has-two-versions@1.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-WR0T96H8t7ss1FK8GWPPblx+usbjU4bNGRjMHS9t/oVA5DgJDxitydPSFPeIUtXciyekI7R47do9Lc3GgC4P5A==","shasum":"2ddc6ee93b92be6d64139fb1a631d2610f43e946","tarball":"https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-1.0.0.tgz","fileCount":2,"unpackedSize":238,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEYCIQDj5Ui2GU8nVmHFk0hCt/i3gPW9eQdOCZgKzpAlkvERwQIhAPZ0NCefLoEfOpnbdKAUr7Ng9Sy6FMnTsDxDaM2dQHNw"}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/test-sync-package-has-two-versions_1.0.0_1639442699824_0.6948988437963031"},"_hasShrinkwrap":false},"2.0.0":{"name":"@cnpmcore/test-sync-package-has-two-versions","version":"2.0.0","description":"cnpmcore local test package","main":"index.js","scripts":{"test":"echo \\"hello\\""},"author":"","license":"MIT","gitHead":"60cfb1cf401f87a60a1b0dfd7ee739f98ffd7847","_id":"@cnpmcore/test-sync-package-has-two-versions@2.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-qgHLQzXq+VN7q0JWibeBYrqb3Iajl4lpVuxlQstclRz4ejujfDFswBGSXmCv9FyIIdmSAe5bZo0oHQLsod3pAA==","shasum":"891eb8e08ceadbd86e75b6d66f31f7e5a28a8d68","tarball":"https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-2.0.0.tgz","fileCount":2,"unpackedSize":238,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEQCIAWVz7mIHF23Gq4a+Swsj2ZSdn87991HcE1+fQm8shNCAiByOIuhaZAbo9hct24qYf7FWqx6Lyluo+Rpnrn91//Ibg=="}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/test-sync-package-has-two-versions_2.0.0_1639442732240_0.33204392278137207"},"_hasShrinkwrap":false}},"time":{"created":"2021-12-14T00:44:59.775Z","1.0.0":"2021-12-14T00:44:59.940Z","modified":"2022-05-23T02:33:52.613Z","2.0.0":"2021-12-14T00:45:32.457Z"},"maintainers":[{"email":"killa07071201@gmail.com","name":"killagu"},{"email":"fengmk2@gmail.com","name":"fengmk2"}],"description":"cnpmcore local test package","license":"MIT","readme":"ERROR: No README data found!","readmeFilename":""}',
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-1.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      app.mockHttpclient(
        'https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-2.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      const name = '@cnpmcore/test-sync-package-has-two-versions';
      await packageSyncerService.createTask(name, {
        specificVersions: ['1.0.0'],
      });
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      assert.ok(log.includes('] 🟢 Synced updated 2 versions'));
      assert.ok(app.mockAgent().pendingInterceptors().length === 0);
    });

    it('should sync specific versions and latest version.', async () => {
      app.mockHttpclient('https://registry.npmjs.org/%40cnpmcore%2Ftest-sync-package-has-two-versions', 'GET', {
        data: '{"_id":"@cnpmcore/test-sync-package-has-two-versions","_rev":"4-541287ae0a14039fea89ac08fa5ec53d","name":"@cnpmcore/test-sync-package-has-two-versions","dist-tags":{"latest":"2.0.0","next":"2.0.0"},"versions":{"1.0.0":{"name":"@cnpmcore/test-sync-package-has-two-versions","version":"1.0.0","description":"cnpmcore local test package","main":"index.js","scripts":{"test":"echo \\"hello\\""},"author":"","license":"MIT","gitHead":"60cfb1cf401f87a60a1b0dfd7ee739f98ffd7847","_id":"@cnpmcore/test-sync-package-has-two-versions@1.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-WR0T96H8t7ss1FK8GWPPblx+usbjU4bNGRjMHS9t/oVA5DgJDxitydPSFPeIUtXciyekI7R47do9Lc3GgC4P5A==","shasum":"2ddc6ee93b92be6d64139fb1a631d2610f43e946","tarball":"https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-1.0.0.tgz","fileCount":2,"unpackedSize":238,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEYCIQDj5Ui2GU8nVmHFk0hCt/i3gPW9eQdOCZgKzpAlkvERwQIhAPZ0NCefLoEfOpnbdKAUr7Ng9Sy6FMnTsDxDaM2dQHNw"}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/test-sync-package-has-two-versions_1.0.0_1639442699824_0.6948988437963031"},"_hasShrinkwrap":false},"2.0.0":{"name":"@cnpmcore/test-sync-package-has-two-versions","version":"2.0.0","description":"cnpmcore local test package","main":"index.js","scripts":{"test":"echo \\"hello\\""},"author":"","license":"MIT","gitHead":"60cfb1cf401f87a60a1b0dfd7ee739f98ffd7847","_id":"@cnpmcore/test-sync-package-has-two-versions@2.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-qgHLQzXq+VN7q0JWibeBYrqb3Iajl4lpVuxlQstclRz4ejujfDFswBGSXmCv9FyIIdmSAe5bZo0oHQLsod3pAA==","shasum":"891eb8e08ceadbd86e75b6d66f31f7e5a28a8d68","tarball":"https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-2.0.0.tgz","fileCount":2,"unpackedSize":238,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEQCIAWVz7mIHF23Gq4a+Swsj2ZSdn87991HcE1+fQm8shNCAiByOIuhaZAbo9hct24qYf7FWqx6Lyluo+Rpnrn91//Ibg=="}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/test-sync-package-has-two-versions_2.0.0_1639442732240_0.33204392278137207"},"_hasShrinkwrap":false}},"time":{"created":"2021-12-14T00:44:59.775Z","1.0.0":"2021-12-14T00:44:59.940Z","modified":"2022-05-23T02:33:52.613Z","2.0.0":"2021-12-14T00:45:32.457Z"},"maintainers":[{"email":"killa07071201@gmail.com","name":"killagu"},{"email":"fengmk2@gmail.com","name":"fengmk2"}],"description":"cnpmcore local test package","license":"MIT","readme":"ERROR: No README data found!","readmeFilename":""}',
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-1.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      const name = '@cnpmcore/test-sync-package-has-two-versions';
      await packageSyncerService.createTask(name, {
        specificVersions: ['1.0.0', '9.99.9'],
      });
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      assert.ok(log.includes('🚧 Some specific versions are not available: 👉 9.99.9'));
    });

    it('should not sync nonexistent specific versions in strict mode.', async () => {
      mock(app.config.cnpmcore, 'strictSyncSpecivicVersion', true);
      app.mockHttpclient('https://registry.npmjs.org/%40cnpmcore%2Ftest-sync-package-has-two-versions', 'GET', {
        data: '{"_id":"@cnpmcore/test-sync-package-has-two-versions","_rev":"4-541287ae0a14039fea89ac08fa5ec53d","name":"@cnpmcore/test-sync-package-has-two-versions","dist-tags":{"latest":"2.0.0","next":"2.0.0"},"versions":{"1.0.0":{"name":"@cnpmcore/test-sync-package-has-two-versions","version":"1.0.0","description":"cnpmcore local test package","main":"index.js","scripts":{"test":"echo \\"hello\\""},"author":"","license":"MIT","gitHead":"60cfb1cf401f87a60a1b0dfd7ee739f98ffd7847","_id":"@cnpmcore/test-sync-package-has-two-versions@1.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-WR0T96H8t7ss1FK8GWPPblx+usbjU4bNGRjMHS9t/oVA5DgJDxitydPSFPeIUtXciyekI7R47do9Lc3GgC4P5A==","shasum":"2ddc6ee93b92be6d64139fb1a631d2610f43e946","tarball":"https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-1.0.0.tgz","fileCount":2,"unpackedSize":238,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEYCIQDj5Ui2GU8nVmHFk0hCt/i3gPW9eQdOCZgKzpAlkvERwQIhAPZ0NCefLoEfOpnbdKAUr7Ng9Sy6FMnTsDxDaM2dQHNw"}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/test-sync-package-has-two-versions_1.0.0_1639442699824_0.6948988437963031"},"_hasShrinkwrap":false},"2.0.0":{"name":"@cnpmcore/test-sync-package-has-two-versions","version":"2.0.0","description":"cnpmcore local test package","main":"index.js","scripts":{"test":"echo \\"hello\\""},"author":"","license":"MIT","gitHead":"60cfb1cf401f87a60a1b0dfd7ee739f98ffd7847","_id":"@cnpmcore/test-sync-package-has-two-versions@2.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-qgHLQzXq+VN7q0JWibeBYrqb3Iajl4lpVuxlQstclRz4ejujfDFswBGSXmCv9FyIIdmSAe5bZo0oHQLsod3pAA==","shasum":"891eb8e08ceadbd86e75b6d66f31f7e5a28a8d68","tarball":"https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-2.0.0.tgz","fileCount":2,"unpackedSize":238,"signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEQCIAWVz7mIHF23Gq4a+Swsj2ZSdn87991HcE1+fQm8shNCAiByOIuhaZAbo9hct24qYf7FWqx6Lyluo+Rpnrn91//Ibg=="}]},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/test-sync-package-has-two-versions_2.0.0_1639442732240_0.33204392278137207"},"_hasShrinkwrap":false}},"time":{"created":"2021-12-14T00:44:59.775Z","1.0.0":"2021-12-14T00:44:59.940Z","modified":"2022-05-23T02:33:52.613Z","2.0.0":"2021-12-14T00:45:32.457Z"},"maintainers":[{"email":"killa07071201@gmail.com","name":"killagu"},{"email":"fengmk2@gmail.com","name":"fengmk2"}],"description":"cnpmcore local test package","license":"MIT","readme":"ERROR: No README data found!","readmeFilename":""}',
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/@cnpmcore/test-sync-package-has-two-versions/-/test-sync-package-has-two-versions-1.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      const name = '@cnpmcore/test-sync-package-has-two-versions';
      await packageSyncerService.createTask(name, {
        specificVersions: ['1.0.0', '9.99.9'],
      });
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      assert.ok(log.includes('🚧 Some specific versions are not available: 👉 9.99.9'));
      const manifest = await packageManagerService.listPackageAbbreviatedManifests(
        '@cnpmcore',
        'test-sync-package-has-two-versions',
      );
      assert.ok(manifest.data?.['dist-tags']);
      assert.equal(manifest.data?.['dist-tags'].latest, '1.0.0');
    });

    // 有任务积压，不一定能够同步完
    it.skip('should sync sourceRegistryIsCNpm = true && syncUpstreamFirst = true', async () => {
      app.mockHttpclient('https://r.cnpmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: await TestUtil.readFixturesFile('r.cnpmjs.org/cnpmcore-test-sync-deprecated.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://r.cnpmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      mock(app.config.cnpmcore, 'sourceRegistry', 'https://r.cnpmjs.org');
      mock(app.config.cnpmcore, 'sourceRegistryIsCNpm', true);
      mock(app.config.cnpmcore, 'syncUpstreamFirst', true);
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes(', syncUpstream: true'));
      assert.ok(
        log.includes('][UP] 🚧🚧🚧🚧🚧 Waiting sync "cnpmcore-test-sync-deprecated" task on https://r.cnpmjs.org 🚧'),
      );
      assert.ok(log.includes('][UP] 🟢🟢🟢🟢🟢 https://r.cnpmjs.org/cnpmcore-test-sync-deprecated 🟢'));
    });

    it('should not sync upstream when task queue too high', async () => {
      app.mockHttpclient('https://r.cnpmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: await TestUtil.readFixturesFile('r.cnpmjs.org/cnpmcore-test-sync-deprecated.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://r.cnpmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      mock(app.config.cnpmcore, 'sourceRegistry', 'https://r.cnpmjs.org');
      mock(app.config.cnpmcore, 'sourceRegistryIsCNpm', true);
      mock(app.config.cnpmcore, 'syncUpstreamFirst', true);
      mock(app.config.cnpmcore, 'taskQueueHighWaterSize', 1);
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      await packageSyncerService.createTask(`${name}-foo`);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes(', syncUpstream: false'));
      assert.ok(log.includes(', taskQueue: 1/1'));
      assert.ok(
        !log.includes('][UP] 🚧🚧🚧🚧🚧 Waiting sync "cnpmcore-test-sync-deprecated" task on https://r.cnpmjs.org 🚧'),
      );
    });

    it('should sync sourceRegistryIsCNpm = true && syncUpstreamFirst = false', async () => {
      app.mockHttpclient('https://r.cnpmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: await TestUtil.readFixturesFile('r.cnpmjs.org/cnpmcore-test-sync-deprecated.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://r.cnpmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      mock(app.config.cnpmcore, 'sourceRegistry', 'https://r.cnpmjs.org');
      mock(app.config.cnpmcore, 'sourceRegistryIsCNpm', true);
      mock(app.config.cnpmcore, 'syncUpstreamFirst', false);
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(!log.includes('][UP] 🟢🟢🟢🟢🟢 https://r.cnpmjs.org/cnpmcore-test-sync-deprecated 🟢'));
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should sync sourceRegistryIsCNpm = true and mock createSyncTask error', async () => {
      app.mockHttpclient('https://r.cnpmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: await TestUtil.readFixturesFile('r.cnpmjs.org/cnpmcore-test-sync-deprecated.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://r.cnpmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      mock(app.config.cnpmcore, 'sourceRegistry', 'https://r.cnpmjs.org');
      mock(app.config.cnpmcore, 'sourceRegistryIsCNpm', true);
      mock(app.config.cnpmcore, 'syncUpstreamFirst', true);
      mock.error(NPMRegistry.prototype, 'createSyncTask');
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('🚮 give up 🚮 ❌❌❌❌❌'));
      assert.ok(log.includes(`][UP] ❌ Sync ${name} fail, create sync task error:`));
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should sync sourceRegistryIsCNpm = true and mock createSyncTask return missing logId', async () => {
      app.mockHttpclient('https://r.cnpmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: await TestUtil.readFixturesFile('r.cnpmjs.org/cnpmcore-test-sync-deprecated.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://r.cnpmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      mock(app.config.cnpmcore, 'sourceRegistry', 'https://r.cnpmjs.org');
      mock(app.config.cnpmcore, 'sourceRegistryIsCNpm', true);
      mock(app.config.cnpmcore, 'syncUpstreamFirst', true);
      mock.data(NPMRegistry.prototype, 'createSyncTask', {
        data: { ok: true },
        res: {},
      });
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('🚮 give up 🚮 ❌❌❌❌❌'));
      assert.ok(log.includes(`][UP] ❌ Sync ${name} fail, missing logId`));
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should sync sourceRegistryIsCNpm = true and mock getSyncTask syncDone = false', async () => {
      app.mockHttpclient('https://r.cnpmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: await TestUtil.readFixturesFile('r.cnpmjs.org/cnpmcore-test-sync-deprecated.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://r.cnpmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      app.mockHttpclient('https://r.cnpmjs.org/cnpmcore-test-sync-deprecated/sync', 'PUT', {
        data: {
          ok: true,
          logId: '633eea1359147b6066fae99f',
        },
        persist: false,
      });
      mock(app.config.cnpmcore, 'sourceRegistry', 'https://r.cnpmjs.org');
      mock(app.config.cnpmcore, 'sourceRegistryIsCNpm', true);
      mock(app.config.cnpmcore, 'syncUpstreamFirst', true);
      mock(app.config.cnpmcore, 'sourceRegistrySyncTimeout', 300);
      let first = true;
      mock(NPMRegistry.prototype, 'getSyncTask', async () => {
        if (!first) {
          throw new Error('mock error');
        }
        first = false;
        return { data: { syncDone: false }, res: {}, status: 200 };
      });
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('🚮 give up 🚮 ❌❌❌❌❌'));
      assert.ok(log.includes('][UP] 🚧 HTTP [200]'));
      assert.match(log, /\]\[UP\] 🚧 HTTP \[unknown\] \[\d+ms\] error: /);
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should sync sourceRegistryIsCNpm = true and mock sync upstream timeout', async () => {
      app.mockHttpclient('https://r.cnpmjs.org/cnpmcore-test-sync-deprecated/sync', 'PUT', {
        data: {
          ok: true,
          logId: '633eea1359147b6066fae99f',
        },
        persist: false,
      });
      app.mockHttpclient(
        'https://r.cnpmjs.org/cnpmcore-test-sync-deprecated/sync/log/633eea1359147b6066fae99f',
        'GET',
        {
          data: {
            ok: false,
            syncDone: false,
            log: '',
          },
          persist: true,
        },
      );
      app.mockHttpclient('https://r.cnpmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: await TestUtil.readFixturesFile('r.cnpmjs.org/cnpmcore-test-sync-deprecated.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://r.cnpmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      mock(app.config.cnpmcore, 'sourceRegistry', 'https://r.cnpmjs.org');
      mock(app.config.cnpmcore, 'sourceRegistryIsCNpm', true);
      mock(app.config.cnpmcore, 'syncUpstreamFirst', true);
      mock(app.config.cnpmcore, 'sourceRegistrySyncTimeout', 300);
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('🚮 give up 🚮 ❌❌❌❌❌'));
      assert.ok(log.includes(`][UP] ❌ Sync ${name} fail, timeout`));
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should sync sourceRegistryIsCNpm = true and mock sync upstream error', async () => {
      app.mockHttpclient('https://r.cnpmjs.org/cnpmcore-test-sync-deprecated/sync', 'PUT', {
        data: {
          ok: true,
          logId: '633eea1359147b6066fae99f',
        },
        persist: false,
      });
      app.mockHttpclient(
        'https://r.cnpmjs.org/cnpmcore-test-sync-deprecated/sync/log/633eea1359147b6066fae99f',
        'GET',
        {
          data: {
            ok: false,
            syncDone: true,
            log: '',
            error: 'mock error',
          },
          persist: true,
        },
      );
      app.mockHttpclient('https://r.cnpmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: await TestUtil.readFixturesFile('r.cnpmjs.org/cnpmcore-test-sync-deprecated.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://r.cnpmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      mock(app.config.cnpmcore, 'sourceRegistry', 'https://r.cnpmjs.org');
      mock(app.config.cnpmcore, 'sourceRegistryIsCNpm', true);
      mock(app.config.cnpmcore, 'syncUpstreamFirst', true);
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.match(log, /\]\[UP\] ❌ Sync cnpmcore-test-sync-deprecated fail \[.*ms\], log/);
      assert.match(log, /\]\[UP\] ❌ upstream error: mock error/);
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should mock getFullManifestsBuffer error', async () => {
      mock.error(NPMRegistry.prototype, 'getFullManifestsBuffer');
      const name = 'cnpmcore-test-sync-dependencies';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes(`❌❌❌❌❌ ${name} ❌❌❌❌❌`));
      assert.ok(log.includes(`❌ Synced ${name} fail, request manifests error`));
      // retry task
      const task2 = await packageSyncerService.findExecuteTask();
      assert.ok(task2);
      assert.ok(task2.id === task.id);
    });

    it('should mock getFullManifestsBuffer invalid maintainers error', async () => {
      mock.data(NPMRegistry.prototype, 'getFullManifestsBuffer', {
        data: Buffer.from(
          JSON.stringify({
            maintainers: [{ name: 'foo' }],
          }),
        ),
        res: {},
        headers: {},
      });
      const name = 'cnpmcore-test-sync-dependencies';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes(`❌❌❌❌❌ ${name} ❌❌❌❌❌`));
      assert.ok(log.includes('❌ invalid maintainers: '));
    });

    it('should try to use latest tag version maintainers instead', async () => {
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-deprecated', 'GET', {
        data: '{"_id":"cnpmcore-test-sync-deprecated","_rev":"2-bc8b9a2f6532d1bb3f94eaa4e82dbfe0","name":"cnpmcore-test-sync-deprecated","dist-tags":{"latest":"0.0.0"},"versions":{"0.0.0":{"name":"cnpmcore-test-sync-deprecated","readme":"foo readme","version":"0.0.0","description":"","main":"index.js","scripts":{},"author":"","license":"ISC","dependencies":{},"_id":"cnpmcore-test-sync-deprecated@0.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-ptVWDP7Z39wOBk5EBwi2x8/SKZblEsVcdL0jjIsaI2KdLwVpRRRnezJSKpUsXr982nGf0j7nh6RcHSg4Wlu3AA==","shasum":"c73398ff6db39d138a56c04c7a90f35b70d7b78f","tarball":"https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz","fileCount":1,"unpackedSize":250},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_hasShrinkwrap":false,"deprecated":"only test for cnpmcore"}},"time":{"created":"2021-12-11T18:09:24.624Z","0.0.0":"2021-12-11T18:09:24.768Z","modified":"2022-04-12T06:56:55.617Z"},"maintainers":[],"license":"ISC","readme":{"foo":"mock readme is object"},"readmeFilename":""}',
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/cnpmcore-test-sync-deprecated/-/cnpmcore-test-sync-deprecated-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      // https://registry.npmjs.org/postman-jsdoc-theme
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('📖 Use the latest version(0.0.0) maintainers instead'));
      assert.ok(log.includes('] 🔗'));
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should use _npmUser as maintainer for OIDC-published packages with empty maintainers', async () => {
      // Simulates packages published via GitHub Actions OIDC which have empty maintainers but include _npmUser
      // https://github.com/cnpm/cnpm/pull/489
      const name = 'cnpmcore-test-oidc-package';
      app.mockHttpclient(`https://registry.npmjs.org/${name}`, 'GET', {
        data: JSON.stringify({
          _id: name,
          _rev: '1-abc123',
          name,
          'dist-tags': { latest: '1.0.0' },
          versions: {
            '1.0.0': {
              name,
              version: '1.0.0',
              description: 'Test OIDC package',
              main: 'index.js',
              scripts: {},
              author: '',
              license: 'MIT',
              dependencies: {},
              _id: `${name}@1.0.0`,
              _nodeVersion: '20.0.0',
              _npmVersion: '10.0.0',
              dist: {
                integrity:
                  'sha512-ptVWDP7Z39wOBk5EBwi2x8/SKZblEsVcdL0jjIsaI2KdLwVpRRRnezJSKpUsXr982nGf0j7nh6RcHSg4Wlu3AA==',
                shasum: 'c73398ff6db39d138a56c04c7a90f35b70d7b78f',
                tarball: `https://registry.npmjs.org/${name}/-/${name}-1.0.0.tgz`,
                fileCount: 1,
                unpackedSize: 250,
              },
              // OIDC packages have _npmUser but empty maintainers
              _npmUser: {
                name: 'GitHub Actions',
                email: 'npm-oidc-no-reply@github.com',
                trustedPublisher: {
                  id: 'github',
                  oidcConfigId: 'oidc:6bbec7b0-c7d4-4ecb-a63b-d9bddccd5a24',
                },
              },
              maintainers: [],
            },
          },
          time: {
            created: '2024-01-01T00:00:00.000Z',
            '1.0.0': '2024-01-01T00:00:00.000Z',
            modified: '2024-01-01T00:00:00.000Z',
          },
          maintainers: [],
          license: 'MIT',
          readme: 'Test readme',
          readmeFilename: 'README.md',
        }),
        persist: false,
      });
      app.mockHttpclient(`https://registry.npmjs.org/${name}/-/${name}-1.0.0.tgz`, 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
      });

      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);

      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // Verify the _npmUser fallback was used
      assert.ok(log.includes('📖 Use _npmUser from version 1.0.0 as maintainer (GitHub Actions)'));
      assert.ok(
        log.includes('🚧 Syncing maintainers: [{"name":"GitHub Actions","email":"npm-oidc-no-reply@github.com"}]'),
      );
      assert.ok(log.includes('] 🔗'));
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should stop sync when upstream blocked', async () => {
      // sync first
      const name = 'cnpmcore-test-block-from-upstream';
      app.mockHttpclient(`https://registry.npmjs.org/${name}`, 'GET', {
        data: '{"_id":"cnpmcore-test-block-from-upstream","_rev":"2-bc8b9a2f6532d1bb3f94eaa4e82dbfe0","name":"cnpmcore-test-block-from-upstream","dist-tags":{"latest":"0.0.0"},"versions":{"0.0.0":{"name":"cnpmcore-test-block-from-upstream","readme":"foo readme","version":"0.0.0","description":"","main":"index.js","scripts":{},"author":"","license":"ISC","dependencies":{},"_id":"cnpmcore-test-block-from-upstream@0.0.0","_nodeVersion":"16.13.1","_npmVersion":"8.1.2","dist":{"integrity":"sha512-ptVWDP7Z39wOBk5EBwi2x8/SKZblEsVcdL0jjIsaI2KdLwVpRRRnezJSKpUsXr982nGf0j7nh6RcHSg4Wlu3AA==","shasum":"c73398ff6db39d138a56c04c7a90f35b70d7b78f","tarball":"https://registry.npmjs.org/cnpmcore-test-block-from-upstream/-/cnpmcore-test-block-from-upstream-0.0.0.tgz","fileCount":1,"unpackedSize":250},"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"directories":{},"maintainers":[{"name":"fengmk2","email":"fengmk2@gmail.com"}],"_hasShrinkwrap":false,"deprecated":"only test for cnpmcore"}},"time":{"created":"2021-12-11T18:09:24.624Z","0.0.0":"2021-12-11T18:09:24.768Z","modified":"2022-04-12T06:56:55.617Z"},"maintainers":[],"license":"ISC","readme":{"foo":"mock readme is object"},"readmeFilename":""}',
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/cnpmcore-test-block-from-upstream/-/cnpmcore-test-block-from-upstream-0.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      await packageSyncerService.createTask(name);
      let task = await packageSyncerService.findExecuteTask();
      await packageSyncerService.executeTask(task);

      const pkg = await packageRepository.findPackage('', name);
      assert.ok(pkg);
      const pkgVersion = await packageRepository.findPackageVersion(pkg.packageId, '0.0.0');
      assert.equal(pkg.name, name);
      assert.ok(pkgVersion);

      // mock unpublish
      app.mockHttpclient(`https://registry.npmjs.org/${name}`, 'GET', {
        data: `{"error":"[UNAVAILABLE_FOR_LEGAL_REASONS] ${name} was blocked, reason: foo (operator: cnpmcore_admin/61f154594ce7cf8f5827edf8)"}`,
        persist: false,
        status: 451,
      });

      await packageSyncerService.createTask(name);
      task = await packageSyncerService.findExecuteTask();
      await packageSyncerService.executeTask(task);

      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);

      assert.ok(log.includes(`] 🟢 Package "${name}" was removed in remote registry`));
    });

    it('should stop sync by block list', async () => {
      const name = 'cnpmcore-test-sync-blocklist';
      mock(app.config.cnpmcore, 'syncPackageBlockList', [name, 'foo']);
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes(`❌❌❌❌❌ ${name} ❌❌❌❌❌`));
      assert.ok(log.includes('❌ stop sync by block list: ["cnpmcore-test-sync-blocklist","foo"]'));
    });

    it('should stop sync by block list, see https://github.com/cnpm/unpkg-white-list', async () => {
      const name = 'cnpmcore-test-sync-blocklist';
      mock(app.config.cnpmcore, 'enableSyncUnpkgFilesWhiteList', true);
      mock(PackageVersionFileService.prototype, 'isPackageBlockedToSync', async () => true);
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes(`❌❌❌❌❌ ${name} ❌❌❌❌❌`));
      assert.ok(log.includes('❌ stop sync by block list, see https://github.com/cnpm/unpkg-white-list'));
    });

    it('should sync upper case "D" success', async () => {
      app.mockHttpclient('https://registry.npmjs.org/D', 'GET', {
        data: '{"_id":"D","_rev":"9-83b2794fe968ab4d4dc5c72475afe1ed","name":"D","dist-tags":{"latest":"1.0.0"},"versions":{"0.0.1":{"name":"D","version":"0.0.1","description":"","main":"index.js","scripts":{"test":"echo \\"Error: no test specified\\" && exit 1"},"author":{"name":"zhengzk"},"license":"MIT","_id":"D@0.0.1","_shasum":"292f54dbd43f36e4853f6a09e77617c23c46228b","_from":".","_npmVersion":"2.15.1","_nodeVersion":"4.4.3","_npmUser":{"name":"zhengzk","email":"studyc@163.com"},"dist":{"shasum":"292f54dbd43f36e4853f6a09e77617c23c46228b","tarball":"https://registry.npmjs.org/D/-/D-0.0.1.tgz","integrity":"sha512-8LsXYQFO1mko5MQ7qh72xjbCtB6PiNFC+q97eEZ85vrGL5HwMb27CuhWJKbcN6LrL8/zEwQYolHSV/jMyZ4zYg==","signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEUCICqSbDSXvMFKDfikUr0uttJJGWnrYFHfbOab67m0qOtZAiEAimvItLP13BkE5ex448H7eRtfAzOfQ1lCqNd1ygihn7A="}]},"maintainers":[{"name":"zhengzk","email":"studyc@163.com"}],"_npmOperationalInternal":{"host":"packages-16-east.internal.npmjs.com","tmp":"tmp/D-0.0.1.tgz_1464672428722_0.6098439614288509"},"deprecated":"Package no longer supported. Contact support@npmjs.com for more info.","directories":{}},"1.0.0":{"name":"D","version":"1.0.0","description":"This package is no longer supported and has been deprecated. To avoid malicious use, npm is hanging on to the package name.","main":"index.js","scripts":{"test":"echo \\"Error: no test specified\\" && exit 1"},"repository":{"type":"git","url":"git+https://github.com/npm/deprecate-holder.git"},"author":"","license":"ISC","bugs":{"url":"https://github.com/npm/deprecate-holder/issues"},"homepage":"https://github.com/npm/deprecate-holder#readme","_id":"D@1.0.0","_npmVersion":"5.3.0","_nodeVersion":"8.2.1","_npmUser":{"name":"lisayu","email":"lisa@npmjs.com"},"dist":{"integrity":"sha512-nQvrCBu7K2pSSEtIM0EEF03FVjcczCXInMt3moLNFbjlWx6bZrX72uT6/1uAXDbnzGUAx9gTyDiQ+vrFi663oA==","shasum":"c348a4e034f72847be51206fc530fc089e9cc2a9","tarball":"https://registry.npmjs.org/D/-/D-1.0.0.tgz","signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEQCICZ8ljQHo15g72enGrhsxRggI5u1HmTzqaSwDdKK7pWMAiBophHVaH8mkvZjw45S2C65XmgOEqaKxKqv59mniAjosw=="}]},"maintainers":[{"email":"lisa@npmjs.com","name":"lisayu"}],"_npmOperationalInternal":{"host":"s3://npm-registry-packages","tmp":"tmp/D-1.0.0.tgz_1502418423486_0.45665086852386594"},"deprecated":"Package no longer supported. Contact support@npmjs.com for more info.","directories":{}}},"readme":"# Deprecated Package\\n\\nThis package is no longer supported and has been deprecated. To avoid malicious use, npm is hanging on to the package name.\\n\\nPlease contact support@npmjs.com if you have questions about this package. \\n","maintainers":[{"email":"npm@npmjs.com","name":"npm"}],"time":{"modified":"2022-06-13T02:13:35.883Z","created":"2016-05-31T05:27:12.203Z","0.0.1":"2016-05-31T05:27:12.203Z","1.0.0":"2017-08-11T02:27:03.593Z"},"license":"ISC","readmeFilename":"README.md","description":"This package is no longer supported and has been deprecated. To avoid malicious use, npm is hanging on to the package name.","homepage":"https://github.com/npm/deprecate-holder#readme","repository":{"type":"git","url":"git+https://github.com/npm/deprecate-holder.git"},"bugs":{"url":"https://github.com/npm/deprecate-holder/issues"},"users":{"subbarao":true}}',
        persist: false,
      });
      app.mockHttpclient('https://registry.npmjs.org/D/-/D-0.0.1.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
      });
      app.mockHttpclient('https://registry.npmjs.org/D/-/D-1.0.0.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
      });
      const name = 'D';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('🚧🚧🚧🚧🚧 Syncing from https://registry.npmjs.org/D, '));
      assert.ok(log.includes('🔗'));
      const res = await app
        .httpRequest()
        .get(`/${name}`)
        .expect(200)
        .expect('content-type', 'application/json; charset=utf-8');
      const data = res.body;
      assert.ok(data.name === name);
      // assert(data.dist === name);
      assert.ok(data.versions[data['dist-tags'].latest].dist.tarball.includes('/D/-/D-'));
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should sync upper case "Buffer" success', async () => {
      app.mockHttpclient('https://registry.npmjs.org/Buffer', 'GET', {
        data: '{"_id":"Buffer","_rev":"5-b918bb11193c501a415c51047d6d68c7","name":"Buffer","description":"API-compatible Node.JS Buffer for Ender.js (browser)","dist-tags":{"latest":"0.0.0"},"versions":{"0.0.0":{"author":{"name":"AJ ONeal","email":"coolaj86@gmail.com","url":"http://coolaj86.info"},"name":"Buffer","description":"API-compatible Node.JS Buffer for Ender.js (browser)","version":"0.0.0","repository":{"type":"git","url":"git://github.com/coolaj86/browser-buffer.git"},"main":"index.js","engines":{"node":">= 0.2.0"},"dependencies":{},"devDependencies":{},"_npmJsonOpts":{"file":"/Users/coolaj86/.npm/Buffer/0.0.0/package/package.json","wscript":false,"contributors":false,"serverjs":false},"_id":"Buffer@0.0.0","_engineSupported":true,"_npmVersion":"1.0.15","_nodeVersion":"v0.4.8","_defaultsLoaded":true,"dist":{"shasum":"82cf8e986a2109ff6d1d6f1c436e47d07127aea4","tarball":"https://registry.npmjs.org/Buffer/-/Buffer-0.0.0.tgz","integrity":"sha512-+zdncl8lI5TCkARStn9F1BwcuJYofYmD0oEHe5FNfCvGfeDJwf6+dSikCdQN6BMXXmHMhNNUagBN367WST1AIQ==","signatures":[{"keyid":"SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA","sig":"MEUCIQDbPvXxxdsc/1aMyduDYXMbRVTFU71ajZ5BztZ3S07ofQIgBy/kpAuBDMIhlfOQW2l2XIq8eMs6BNqjEPXo3CJ5WrE="}]},"scripts":{},"maintainers":[{"name":"coolaj86","email":"coolaj86@gmail.com"}]}},"maintainers":[{"name":"coolaj86","email":"coolaj86@gmail.com"}],"time":{"modified":"2022-06-13T02:13:16.055Z","created":"2011-08-01T20:40:41.355Z","0.0.0":"2011-08-01T20:40:41.710Z"},"author":{"name":"AJ ONeal","email":"coolaj86@gmail.com","url":"http://coolaj86.info"},"repository":{"type":"git","url":"git://github.com/coolaj86/browser-buffer.git"}}',
        persist: false,
      });
      app.mockHttpclient('https://registry.npmjs.org/Buffer/-/Buffer-0.0.0.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
      });
      const name = 'Buffer';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('🚧🚧🚧🚧🚧 Syncing from https://registry.npmjs.org/Buffer, '));
      assert.ok(log.includes('🔗'));
      const res = await app
        .httpRequest()
        .get(`/${name}`)
        .expect(200)
        .expect('content-type', 'application/json; charset=utf-8');
      const data = res.body;
      assert.ok(data.name === name);
      assert.ok(data.versions[data['dist-tags'].latest].dist.tarball.includes('/Buffer/-/Buffer-'));
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should mock security holding package', async () => {
      app.mockHttpclient('https://registry.npmjs.org/cnpmcore-test-sync-security-holding-package', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/security-holding-package.json'),
        persist: false,
      });
      app.mockHttpclient('https://registry.npmjs.org/webpack.js.org/-/webpack.js.org-0.0.1-security.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
      });
      const name = 'cnpmcore-test-sync-security-holding-package';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes(`] 🟢 Package "${name}" was removed in remote registry`));
    });

    it('should mock getFullManifestsBuffer missing tarball error and downloadTarball error', async () => {
      app.mockHttpclient('http://foo.com/a.tgz', 'GET', {
        status: 500,
        persist: false,
        repeats: 3,
        data: 'server error',
      });
      mock.error(NPMRegistry.prototype, 'downloadTarball');
      mock.data(NPMRegistry.prototype, 'getFullManifestsBuffer', {
        data: Buffer.from(
          JSON.stringify({
            maintainers: [{ name: 'fengmk2', email: 'fengmk2@gmai.com' }],
            versions: {
              '1.0.0': {
                version: '1.0.0',
                dist: { tarball: '' },
              },
              '2.0.0': {
                version: '2.0.0',
                dist: { tarball: 'http://foo.com/a.tgz' },
              },
            },
          }),
        ),
        res: {},
        headers: {},
      });
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes(`❌❌❌❌❌ ${name} ❌❌❌❌❌`));
      assert.ok(log.includes('Synced version 1.0.0 fail, missing tarball, dist: '));
      assert.ok(log.includes('❌ All versions sync fail, package not exists'));
      assert.ok(log.includes('Synced version 2.0.0 fail, download tarball error'));
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should mock large package version size skip when under threshold', async () => {
      mock.error(NPMRegistry.prototype, 'downloadTarball');
      mock.data(NPMRegistry.prototype, 'getFullManifestsBuffer', {
        data: Buffer.from(
          JSON.stringify({
            maintainers: [{ name: 'fengmk2', email: 'fengmk2@gmai.com' }],
            versions: {
              '2.0.0': {
                version: '2.0.0',
                dist: { tarball: 'http://foo.com/a.tgz', size: 100 * 1024 * 1024 + 1 },
              },
            },
          }),
        ),
        res: {},
        headers: {},
      });
      mock(app.config.cnpmcore, 'enableSyncUnpkgFilesWhiteList', true);
      mock(app.config.cnpmcore, 'largePackageVersionSize', 100 * 1024 * 1024);
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.match(
        log,
        /Synced version 2.0.0 skipped, large package version tgz size: 104857601, maximum tgz size: 104857600, see https:\/\/github\.com\/cnpm\/unpkg-white-list/,
      );
    });

    it('should sync package when unpacked size is below its limit', async () => {
      app.mockHttpclient('https://registry.npmjs.org/Buffer/-/Buffer-0.0.0.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
      });
      mock.data(NPMRegistry.prototype, 'getFullManifestsBuffer', {
        data: Buffer.from(
          JSON.stringify({
            maintainers: [{ name: 'fengmk2', email: 'fengmk2@gmai.com' }],
            versions: {
              '2.0.0': {
                version: '2.0.0',
                dist: {
                  tarball: 'https://registry.npmjs.org/Buffer/-/Buffer-0.0.0.tgz',
                  unpackedSize: 100 * 1024 * 1024 + 1,
                },
              },
            },
          }),
        ),
        res: {},
        headers: {},
      });
      mock(app.config.cnpmcore, 'largePackageVersionSize', 80 * 1024 * 1024);
      mock(app.config.cnpmcore, 'largePackageVersionUnpackedSize', 256 * 1024 * 1024);
      mock.error(PackageVersionFileService.prototype, 'isLargePackageVersionAllowed');
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      assert.match(log, /🟢 Synced updated 1 versions, removed 0 versions/);
      assert.doesNotMatch(log, /Synced version 2.0.0 skipped/);
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should skip package when unpacked size exceeds its limit', async () => {
      mock.error(NPMRegistry.prototype, 'downloadTarball');
      mock.data(NPMRegistry.prototype, 'getFullManifestsBuffer', {
        data: Buffer.from(
          JSON.stringify({
            maintainers: [{ name: 'fengmk2', email: 'fengmk2@gmai.com' }],
            versions: {
              '2.0.0': {
                version: '2.0.0',
                dist: { tarball: 'http://foo.com/a.tgz', unpackedSize: 100 * 1024 * 1024 + 1 },
              },
            },
          }),
        ),
        res: {},
        headers: {},
      });
      mock(app.config.cnpmcore, 'enableSyncUnpkgFilesWhiteList', true);
      mock(app.config.cnpmcore, 'largePackageVersionSize', 80 * 1024 * 1024);
      mock(app.config.cnpmcore, 'largePackageVersionUnpackedSize', 100 * 1024 * 1024);
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.match(
        log,
        /Synced version 2.0.0 skipped, large package version unpacked size: 104857601, maximum unpacked size: 104857600, see https:\/\/github\.com\/cnpm\/unpkg-white-list/,
      );
    });

    it('should mock large package version size block when exceeding threshold', async () => {
      mock.error(NPMRegistry.prototype, 'downloadTarball');
      mock.data(NPMRegistry.prototype, 'getFullManifestsBuffer', {
        data: Buffer.from(
          JSON.stringify({
            maintainers: [{ name: 'fengmk2', email: 'fengmk2@gmai.com' }],
            versions: {
              '1.0.0': {
                version: '1.0.0',
                dist: { tarball: 'http://foo.com/a.tgz', size: 100 * 1024 * 1024 + 1 },
              },
              '2.0.0': {
                version: '2.0.0',
                dist: { tarball: 'http://foo.com/b.tgz', size: 100 * 1024 * 1024 + 2 },
              },
              '3.0.0': {
                version: '3.0.0',
                dist: { tarball: 'http://foo.com/c.tgz', size: 100 * 1024 * 1024 + 3 },
              },
              '4.0.0': {
                version: '4.0.0',
                dist: { tarball: 'http://foo.com/d.tgz', size: 100 * 1024 * 1024 + 4 },
              },
            },
          }),
        ),
        res: {},
        headers: {},
      });
      mock(app.config.cnpmcore, 'enableSyncUnpkgFilesWhiteList', true);
      mock(app.config.cnpmcore, 'largePackageVersionSize', 100 * 1024 * 1024);
      mock(app.config.cnpmcore, 'largePackageVersionBlockThreshold', 3);
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.match(log, /❌❌❌❌❌ cnpmcore-test-sync-deprecated ❌❌❌❌❌/);
      assert.match(log, /too many large versions/);
    });

    it('should mock large package version size allow', async () => {
      app.mockHttpclient('https://registry.npmjs.org/Buffer/-/Buffer-0.0.0.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
      });
      mock.data(NPMRegistry.prototype, 'getFullManifestsBuffer', {
        data: Buffer.from(
          JSON.stringify({
            maintainers: [{ name: 'fengmk2', email: 'fengmk2@gmai.com' }],
            versions: {
              '2.0.0': {
                version: '2.0.0',
                dist: { tarball: 'https://registry.npmjs.org/Buffer/-/Buffer-0.0.0.tgz', size: 100 * 1024 * 1024 + 1 },
              },
            },
          }),
        ),
        res: {},
        headers: {},
      });
      mock(app.config.cnpmcore, 'enableSyncUnpkgFilesWhiteList', true);
      mock(app.config.cnpmcore, 'largePackageVersionSize', 100 * 1024 * 1024);
      mock(PackageVersionFileService.prototype, 'isLargePackageVersionAllowed', async () => true);
      const name = 'cnpmcore-test-sync-deprecated';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.match(log, /🟢 Synced updated 1 versions, removed 0 versions/);
      assert.match(
        log,
        /Synced version 2.0.0 tgz size: 104857601 too large, it is allowed to sync by unpkg white list/,
      );
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should mock downloadTarball status !== 200', async () => {
      app.mockHttpclient('http://foo.com/a.tgz', 'GET', {
        status: 500,
        persist: false,
        repeats: 3,
        data: 'server error',
      });
      mock.data(NPMRegistry.prototype, 'getFullManifestsBuffer', {
        data: Buffer.from(
          JSON.stringify({
            maintainers: [{ name: 'fengmk2', email: 'fengmk2@gmai.com' }],
            versions: {
              '2.0.0': {
                version: '2.0.0',
                dist: { tarball: 'http://foo.com/a.tgz' },
              },
            },
          }),
        ),
        res: {},
        headers: {},
      });
      const name = 'cnpmcore-test-sync-dependencies';
      await packageSyncerService.createTask(name);
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes(`❌❌❌❌❌ ${name} ❌❌❌❌❌`));
      assert.ok(log.includes('❌ All versions sync fail, package not exists'));
      assert.ok(
        log.includes(
          'Synced version 2.0.0 fail, download tarball error: DownloadStatusInvalidError: Download http://foo.com/a.tgz status(500) invalid',
        ),
      );
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should sync mk2test-module-cnpmsync with different metas', async () => {
      app.mockHttpclient('https://registry.npmjs.org/mk2test-module-cnpmsync', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/mk2test-module-cnpmsync.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/mk2test-module-cnpmsync/-/mk2test-module-cnpmsync-1.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      app.mockHttpclient(
        'https://registry.npmjs.org/mk2test-module-cnpmsync/-/mk2test-module-cnpmsync-3.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );

      const name = 'mk2test-module-cnpmsync';
      mock(app.config.cnpmcore, 'allowPublishNonScopePackage', true);
      await TestUtil.createPackage({
        name,
        version: '2.0.0',
        isPrivate: false,
      });
      await packageSyncerService.createTask(name, {
        tips: 'sync test tips here',
      });
      let task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      let stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      let log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(
        log.includes(
          'Synced version 2.0.0 success, different meta: {"peerDependenciesMeta":{"bufferutil":{"optional":true},"utf-8-validate":{"optional":true}},"os":["linux"],"cpu":["x64"],"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"}}',
        ),
      );
      assert.ok(log.includes('Z] 👉👉👉👉👉 Tips: sync test tips here 👈👈👈👈👈'));
      assert.ok(log.includes(', skipDependencies: false'));
      let manifests = await packageManagerService.listPackageFullManifests('', name);
      assert.ok(manifests.data?.versions['2.0.0']);
      assert.equal(manifests.data.versions['2.0.0'].peerDependenciesMeta?.bufferutil.optional, true);
      assert.equal(manifests.data.versions['2.0.0'].os?.[0], 'linux');
      assert.equal(manifests.data.versions['2.0.0'].cpu?.[0], 'x64');
      // publishTime
      assert.equal(manifests.data.time['1.0.0'], '2021-09-27T08:10:48.747Z');
      let abbreviatedManifests = await packageManagerService.listPackageAbbreviatedManifests('', name);
      // console.log(JSON.stringify(abbreviatedManifests.data, null, 2));
      assert.ok(abbreviatedManifests.data?.versions['2.0.0']);
      assert.equal(abbreviatedManifests.data.versions['2.0.0'].peerDependenciesMeta?.bufferutil.optional, true);
      assert.equal(abbreviatedManifests.data.versions['2.0.0'].os?.[0], 'linux');
      assert.equal(abbreviatedManifests.data.versions['2.0.0'].cpu?.[0], 'x64');
      app.mockAgent().assertNoPendingInterceptors();

      // again should skip sync different metas
      app.mockHttpclient('https://registry.npmjs.org/mk2test-module-cnpmsync', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/mk2test-module-cnpmsync.json'),
        persist: false,
      });
      await packageSyncerService.createTask(name);
      task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(!log.includes('🟢 Synced version 2.0.0 success, different meta:'));
      app.mockAgent().assertNoPendingInterceptors();

      // should delete readme
      app.mockHttpclient('https://registry.npmjs.org/mk2test-module-cnpmsync', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/mk2test-module-cnpmsync.json'),
        persist: false,
      });
      manifests.data.versions['2.0.0'].readme = 'mock version readme content';
      mock.data(PackageManagerService.prototype, 'listPackageFullManifests', manifests);
      await packageSyncerService.createTask(name);
      task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('🟢 Synced version 2.0.0 success, different meta: {}, delete exists readme'));
      app.mockAgent().assertNoPendingInterceptors();
      await mock.restore();
      manifests = await packageManagerService.listPackageFullManifests('', name);
      assert.ok(manifests.data?.versions['2.0.0']);
      assert.equal(manifests.data.versions['2.0.0'].readme, undefined);

      // should sync missing cpu on abbreviated manifests
      const pkg = await packageRepository.findPackage('', name);
      assert.ok(pkg);
      const pkgVersion = await packageRepository.findPackageVersion(pkg.packageId, '2.0.0');
      assert.ok(pkgVersion);
      await packageManagerService.savePackageVersionManifest(pkgVersion, {}, { cpu: undefined, libc: ['glibc'] });
      assert.ok(pkg);
      await packageManagerService.refreshPackageChangeVersionsToDists(pkg, ['2.0.0']);
      abbreviatedManifests = await packageManagerService.listPackageAbbreviatedManifests('', name);
      assert.ok(abbreviatedManifests.data?.versions);
      assert.ok(!abbreviatedManifests.data.versions['2.0.0']?.cpu);
      assert.deepStrictEqual(abbreviatedManifests.data.versions['2.0.0']?.libc, ['glibc']);

      app.mockHttpclient('https://registry.npmjs.org/mk2test-module-cnpmsync', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/mk2test-module-cnpmsync.json'),
        persist: false,
      });
      await packageSyncerService.createTask(name);
      task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('🟢 Synced version 2.0.0 success, different meta: {"cpu":["x64"]}'));
      app.mockAgent().assertNoPendingInterceptors();
      await mock.restore();
      abbreviatedManifests = await packageManagerService.listPackageAbbreviatedManifests('', name);
      assert.ok(abbreviatedManifests.data);
      assert.ok(abbreviatedManifests.data.versions['2.0.0']);
      assert.equal(abbreviatedManifests.data.versions['2.0.0'].cpu?.[0], 'x64');
      assert.ok(!abbreviatedManifests.data.versions['2.0.0'].libc);
    });

    it('should sync missing acceptDependencies with different metas', async () => {
      app.mockHttpclient('https://registry.npmjs.org/accept-dependencies-module-cnpmsync', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/accept-dependencies-module-cnpmsync.json'),
        persist: false,
      });
      app.mockHttpclient(
        'https://registry.npmjs.org/accept-dependencies-module-cnpmsync/-/accept-dependencies-module-cnpmsync-1.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );
      app.mockHttpclient(
        'https://registry.npmjs.org/accept-dependencies-module-cnpmsync/-/accept-dependencies-module-cnpmsync-3.0.0.tgz',
        'GET',
        {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        },
      );

      const name = 'accept-dependencies-module-cnpmsync';
      mock(app.config.cnpmcore, 'allowPublishNonScopePackage', true);
      await TestUtil.createPackage({
        name,
        version: '2.0.0',
        isPrivate: false,
      });
      await packageSyncerService.createTask(name, {
        tips: 'sync test tips here',
      });
      let task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      let stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      let log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(
        log.includes(
          'Synced version 2.0.0 success, different meta: {"peerDependenciesMeta":{"bufferutil":{"optional":true},"utf-8-validate":{"optional":true}},"os":["linux"],"cpu":["x64"],"_npmUser":{"name":"fengmk2","email":"fengmk2@gmail.com"},"acceptDependencies":{"webpack":"^4.46.x"}}',
        ),
      );
      assert.ok(log.includes('Z] 👉👉👉👉👉 Tips: sync test tips here 👈👈👈👈👈'));
      assert.ok(log.includes(', skipDependencies: false'));
      const manifests = await packageManagerService.listPackageFullManifests('', name);
      assert.ok(manifests.data);
      assert.ok(manifests.data.versions['2.0.0']);
      assert.equal(manifests.data.versions['2.0.0'].peerDependenciesMeta?.bufferutil.optional, true);
      assert.equal(manifests.data.versions['2.0.0'].os?.[0], 'linux');
      assert.equal(manifests.data.versions['2.0.0'].cpu?.[0], 'x64');
      // publishTime
      assert.equal(manifests.data.time['1.0.0'], '2021-09-27T08:10:48.747Z');
      const abbreviatedManifests = await packageManagerService.listPackageAbbreviatedManifests('', name);
      // console.log(JSON.stringify(abbreviatedManifests.data, null, 2));
      assert.ok(abbreviatedManifests.data);
      assert.ok(abbreviatedManifests.data.versions['2.0.0']);
      assert.equal(abbreviatedManifests.data.versions['2.0.0'].peerDependenciesMeta?.bufferutil.optional, true);
      assert.equal(abbreviatedManifests.data.versions['2.0.0'].os?.[0], 'linux');
      assert.equal(abbreviatedManifests.data.versions['2.0.0'].cpu?.[0], 'x64');
      assert.equal(abbreviatedManifests.data.versions['2.0.0'].acceptDependencies?.webpack, '^4.46.x');
      app.mockAgent().assertNoPendingInterceptors();

      // again should skip sync different metas
      app.mockHttpclient('https://registry.npmjs.org/accept-dependencies-module-cnpmsync', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/accept-dependencies-module-cnpmsync.json'),
        persist: false,
      });
      await packageSyncerService.createTask(name);
      task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      await packageSyncerService.executeTask(task);
      stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(!log.includes('🟢 Synced version 2.0.0 success, different meta:'));
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should sync download data work on enableSyncDownloadData = true', async () => {
      mock(app.config.cnpmcore, 'syncDownloadDataSourceRegistry', 'https://rold.cnpmjs.org');
      mock(app.config.cnpmcore, 'enableSyncDownloadData', true);
      mock(app.config.cnpmcore, 'syncDownloadDataMaxDate', '2021-12-28');
      app.mockHttpclient('https://registry.npmjs.org/pedding', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/pedding.json'),
        persist: false,
      });
      app.mockHttpclient('https://registry.npmjs.org/pedding/-/pedding-1.0.0.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
      });
      app.mockHttpclient('https://registry.npmjs.org/pedding/-/pedding-1.1.0.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
      });
      const response = await TestUtil.readJSONFile(TestUtil.getFixtures('downloads.json'));
      app.mockHttpclient('https://rold.cnpmjs.org/downloads/range/2011-01-01:2021-12-28/pedding', 'GET', {
        data: response,
        status: 200,
      });

      const name = 'pedding';
      await packageSyncerService.createTask(name, { syncDownloadData: true });
      let task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      let stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      let log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('][DownloadData] 🟢 202101: 31 days'));
      assert.ok(log.includes('][DownloadData] 🟢🟢🟢🟢🟢'));
      assert.ok(log.includes('] 🟢🟢🟢🟢🟢'));

      let res = await app
        .httpRequest()
        .get(`/downloads/range/2020-12-28:2021-12-28/${name}`)
        .expect(200)
        .expect('content-type', 'application/json; charset=utf-8');
      let data = res.body;
      assert.ok(data.downloads.length > 0);
      assert.ok(Object.keys(data.versions).length === 0);
      // console.log('%j', data);

      // again should sync download data only
      await packageSyncerService.createTask(name, { syncDownloadData: true });
      task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('][DownloadData] 🟢 202110: 31 days'));
      assert.ok(log.includes('][DownloadData] 🟢🟢🟢🟢🟢'));
      assert.ok(log.includes(`] 🟢🟢🟢🟢🟢 Sync "${name}" download data success 🟢🟢🟢🟢🟢`));

      res = await app
        .httpRequest()
        .get(`/downloads/range/2020-12-28:2021-12-28/${name}`)
        .expect(200)
        .expect('content-type', 'application/json; charset=utf-8');
      data = res.body;
      assert.ok(data.downloads.length > 0);
      assert.ok(Object.keys(data.versions).length === 0);
      // console.log('%j', data);
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should ignore sync download data work on enableSyncDownloadData = false', async () => {
      app.mockHttpclient('https://registry.npmjs.org/pedding', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/pedding.json'),
        persist: false,
      });
      app.mockHttpclient('https://registry.npmjs.org/pedding/-/pedding-1.0.0.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
      });
      app.mockHttpclient('https://registry.npmjs.org/pedding/-/pedding-1.1.0.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
      });
      mock(app.config.cnpmcore, 'enableSyncDownloadData', false);
      const name = 'pedding';
      await packageSyncerService.createTask(name, { syncDownloadData: true });
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(!log.includes('][DownloadData] 🟢 202111: 10 days'));
      assert.ok(!log.includes('][DownloadData] 🟢🟢🟢🟢🟢'));

      const res = await app
        .httpRequest()
        .get(`/downloads/range/2020-12-28:2021-12-28/${name}`)
        .expect(200)
        .expect('content-type', 'application/json; charset=utf-8');
      const data = res.body;
      assert.ok(data.downloads.length === 0);
      app.mockAgent().assertNoPendingInterceptors();
    });

    it('should sync download data and mock getDownloadRanges error', async () => {
      app.mockHttpclient('https://registry.npmjs.org/pedding', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/pedding.json'),
        persist: false,
      });
      app.mockHttpclient('https://registry.npmjs.org/pedding/-/pedding-1.0.0.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
      });
      app.mockHttpclient('https://registry.npmjs.org/pedding/-/pedding-1.1.0.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        persist: false,
      });
      mock(app.config.cnpmcore, 'syncDownloadDataSourceRegistry', 'https://rold.cnpmjs.org');
      mock(app.config.cnpmcore, 'enableSyncDownloadData', true);
      mock(app.config.cnpmcore, 'syncDownloadDataMaxDate', '2021-12-28');
      mock.error(NPMRegistry.prototype, 'getDownloadRanges');

      const name = 'pedding';
      await packageSyncerService.createTask(name, { syncDownloadData: true });
      const task = await packageSyncerService.findExecuteTask();
      assert.ok(task);
      assert.equal(task.targetName, name);
      await packageSyncerService.executeTask(task);
      const stream = await packageSyncerService.findTaskLog(task);
      assert.ok(stream);
      const log = await TestUtil.readStreamToLog(stream);
      // console.log(log);
      assert.ok(log.includes('][DownloadData] ❌ Get download data error: '));
      assert.ok(log.includes('][DownloadData] ❌❌❌❌❌ 🚮 give up 🚮 ❌❌❌❌❌'));
      app.mockAgent().assertNoPendingInterceptors();
    });

    describe('should sync from spec registry', async () => {
      let registry: Registry;
      beforeEach(async () => {
        registry = await registryManagerService.createRegistry({
          name: 'cnpm',
          changeStream: 'https://replicate.npmjs.com/_changes',
          host: 'https://custom.npmjs.com',
          userPrefix: 'cnpm:',
          type: RegistryType.Npm,
        });
      });

      it('should ignore syncUpstreamFirst', async () => {
        await scopeManagerService.createScope({
          name: '@dnpm',
          registryId: registry.registryId,
        });
        app.mockHttpclient('https://custom.npmjs.com/@dnpm/banana', 'GET', {
          data: await TestUtil.readFixturesFile('r.cnpmjs.org/cnpmcore-test-sync-deprecated.json'),
          persist: false,
        });
        app.mockHttpclient('https://custom.npmjs.com/@dnpm/banana/-/banana-0.0.0.tgz', 'GET', {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        });
        mock(app.config.cnpmcore, 'sourceRegistry', 'https://r.cnpmjs.org');
        mock(app.config.cnpmcore, 'sourceRegistryIsCNpm', true);
        mock(app.config.cnpmcore, 'syncUpstreamFirst', true);

        const name = '@dnpm/banana';
        await packageSyncerService.createTask(name);
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        assert.equal(task.targetName, name);
        await packageSyncerService.executeTask(task);
        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        const log = await TestUtil.readStreamToLog(stream);
        // console.log(log);
        assert.ok(log.includes('syncUpstream: false'));
      });

      it('should sync from target registry & default registry', async () => {
        await packageSyncerService.createTask('cnpm-pkg', {
          registryId: registry.registryId,
        });
        await packageSyncerService.createTask('npm-pkg');

        // custom registry
        app.mockHttpclient('https://custom.npmjs.com/cnpm-pkg', 'GET', {
          status: 500,
          data: 'mock custom.npmjs.com error',
          persist: false,
          repeats: 3,
        });
        let task = await packageSyncerService.findExecuteTask();
        await packageSyncerService.executeTask(task);
        let stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        let log = await TestUtil.readStreamToLog(stream);
        assert.ok(log.includes('Syncing from https://custom.npmjs.com/cnpm-pkg'));

        // default registry
        app.mockHttpclient('https://default.npmjs.org/npm-pkg', 'GET', {
          status: 500,
          data: 'mock default.npmjs.org error',
          persist: false,
          repeats: 3,
        });
        task = await packageSyncerService.findExecuteTask();
        mock(app.config.cnpmcore, 'sourceRegistry', 'https://default.npmjs.org');
        await packageSyncerService.executeTask(task);
        stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        log = await TestUtil.readStreamToLog(stream);
        assert.ok(log.includes('Syncing from https://default.npmjs.org/npm-pkg'));
        app.mockAgent().assertNoPendingInterceptors();
      });

      it('should sync from default registry when pkg.registryId is undefined', async () => {
        const pkgName = '@cnpmcore/sync_not_match_registry_name';
        await TestUtil.createPackage(
          {
            name: pkgName,
            registryId: undefined,
            isPrivate: false,
          },
          {
            name: 'mock_username',
          },
        );

        // default registry
        app.mockHttpclient('https://registry.npmjs.org/@cnpmcore/sync_not_match_registry_name', 'GET', {
          status: 500,
          data: 'mock default.npmjs.org error',
          persist: false,
          repeats: 3,
        });

        await taskService.createTask(TaskEntity.createSyncPackage(pkgName, {}), true);
        const task = await packageSyncerService.findExecuteTask();
        await packageSyncerService.executeTask(task);
        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        const log = await TestUtil.readStreamToLog(stream);
        assert.ok(log.includes('Syncing from https://registry.npmjs.org/@cnpmcore/sync_not_match_registry_name'));
      });

      it('should sync from target registry when pkg.registryId is undefined', async () => {
        const pkgName = '@cnpm/banana';
        await TestUtil.createPackage(
          {
            name: pkgName,
            isPrivate: false,
          },
          {
            name: 'mock_username',
          },
        );
        await packageSyncerService.createTask(pkgName);
        const task = await packageSyncerService.findExecuteTask();

        // create custom scope
        await scopeManagerService.createScope({
          name: '@cnpm',
          registryId: registry.registryId,
        });

        app.mockHttpclient('https://custom.npmjs.com/@cnpm/banana', 'GET', {
          status: 500,
          data: 'mock error',
          persist: false,
          repeats: 3,
        });
        await packageSyncerService.executeTask(task);
        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        const log = await TestUtil.readStreamToLog(stream);
        assert.ok(log.includes('Syncing from https://custom.npmjs.com/@cnpm/banana'));

        const pkg = await packageRepository.findPackage('@cnpm', 'banana');
        assert.equal(pkg?.registryId, registry.registryId);
      });

      it('should sync from target registry when pkg not exists', async () => {
        const pkgName = '@cnpm/banana';
        await packageSyncerService.createTask(pkgName);
        const task = await packageSyncerService.findExecuteTask();

        // create custom scope
        await scopeManagerService.createScope({
          name: '@cnpm',
          registryId: registry.registryId,
        });

        app.mockHttpclient('https://custom.npmjs.com/@cnpm/banana', 'GET', {
          status: 500,
          data: 'mock error',
          persist: false,
          repeats: 3,
        });
        await packageSyncerService.executeTask(task);
        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        const log = await TestUtil.readStreamToLog(stream);
        assert.ok(log.includes('Syncing from https://custom.npmjs.com/@cnpm/banana'));
      });

      it('should not sync from target registry if not match', async () => {
        const pkgName = '@cnpmcore/sync_not_match_registry_name';
        await TestUtil.createPackage(
          {
            name: pkgName,
            registryId: 'mock_registry_id',
            isPrivate: false,
          },
          {
            name: 'mock_username',
          },
        );
        await taskService.createTask(
          TaskEntity.createSyncPackage(pkgName, {
            registryId: registry.registryId,
          }),
          true,
        );
        const task = await packageSyncerService.findExecuteTask();
        await packageSyncerService.executeTask(task);
        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        const log = await TestUtil.readStreamToLog(stream);
        assert.ok(log.includes('skip sync'));
      });
    });

    describe('syncDeleteMode', async () => {
      async function assertRemoved(path: string) {
        const nfs = await app.getEggObject(NFSAdapter);
        const bytes = await nfs.getBytes(path).catch((err) => {
          // OSS reports missing objects as HTTP 404.
          assert.equal(err.status, 404);
        });
        assert.equal(bytes, undefined, path);
      }

      // already synced pkg
      beforeEach(async () => {
        app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar.json'),
          persist: false,
          repeats: 1,
        });
        app.mockHttpclient('https://registry.npmjs.org/foobar/-/foobar-1.0.0.tgz', 'GET', {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        });
        app.mockHttpclient('https://registry.npmjs.org/foobar/-/foobar-1.1.0.tgz', 'GET', {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.1.0.tgz'),
          persist: false,
        });
        await packageSyncerService.createTask('foobar', {
          skipDependencies: true,
        });
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        await packageSyncerService.executeTask(task);
        assert.ok(!(await TaskModel.findOne({ taskId: task.taskId })));
        assert.ok(await HistoryTaskModel.findOne({ taskId: task.taskId }));
      });

      it('should ignore when upstream is removed', async () => {
        // removed in remote
        mock(app.config.cnpmcore, 'syncDeleteMode', 'ignore');
        app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/security-holding-package.json'),
        });
        await packageSyncerService.createTask('foobar', {
          skipDependencies: true,
        });
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        await packageSyncerService.executeTask(task);
        assert.ok(!(await TaskModel.findOne({ taskId: task.taskId })));
        assert.ok(await HistoryTaskModel.findOne({ taskId: task.taskId }));
        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        const log = await TestUtil.readStreamToLog(stream);
        assert.ok(log);
        // console.log(log);
        const model = await PackageModel.findOne({ scope: '', name: 'foobar' });
        assert.ok(model);
        const versions = await PackageVersion.find({
          packageId: model.packageId,
        });
        assert.equal(model.isPrivate, false);
        assert.ok(versions.length === 2);
      });

      it('should block when upstream is removed', async () => {
        // removed in remote
        mock(app.config.cnpmcore, 'syncDeleteMode', 'block');
        app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/security-holding-package.json'),
        });
        await packageSyncerService.createTask('foobar', {
          skipDependencies: true,
        });
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        await packageSyncerService.executeTask(task);
        assert.ok(!(await TaskModel.findOne({ taskId: task.taskId })));
        assert.ok(await HistoryTaskModel.findOne({ taskId: task.taskId }));
        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        const log = await TestUtil.readStreamToLog(stream);
        assert.ok(log);
        // console.log(log);
        const model = await PackageModel.findOne({ scope: '', name: 'foobar' });
        assert.ok(model);
        const versions = await PackageVersion.find({
          packageId: model.packageId,
        });
        assert.equal(model.isPrivate, false);
        assert.ok(versions.length === 2);

        const manifests = await packageManagerService.listPackageFullManifests('', 'foobar');
        assert.ok(manifests.blockReason === 'Removed in remote registry');
        assert.ok(manifests.data);
        assert.ok(manifests.data.block === 'Removed in remote registry');
        const pkg = await packageRepository.findPackage('', 'foobar');
        assert.ok(pkg);

        await app.httpRequest().get(`/${pkg.name}`).expect(451);

        // could restore
        await packageManagerService.unblockPackage(pkg);

        await app.httpRequest().get(`/${pkg.name}`).expect(200);
      });

      for (const usePackument of [false, true]) {
        it(`should restore the package description after unpublish and forceSyncHistory (packument: ${usePackument})`, async () => {
          mock(app.config.cnpmcore.experimental, 'syncPackageWithPackument', usePackument);
          async function sync(forceSyncHistory = false) {
            await packageSyncerService.createTask('foobar', { skipDependencies: true, forceSyncHistory });
            const task = await packageSyncerService.findExecuteTask();
            assert.ok(task);
            await packageSyncerService.executeTask(task);
          }

          app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', { status: 451, data: '', persist: false });
          await sync();
          assert.equal((await PackageModel.findOne({ scope: '', name: 'foobar' }))?.description, '');

          // Keep one version so forceSyncHistory removes the last version before publishing it again.
          const data = JSON.parse((await TestUtil.readFixturesFile('registry.npmjs.org/foobar.json')).toString());
          delete data.versions['1.0.0'];
          for (const forceSyncHistory of [false, true]) {
            app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', {
              data: JSON.stringify(data),
              persist: false,
            });
            app.mockHttpclient(data.versions['1.1.0'].dist.tarball, 'GET', {
              data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.1.0.tgz'),
              persist: false,
            });
            await sync(forceSyncHistory);
            app.mockAgent().assertNoPendingInterceptors();
            const pkg = await PackageModel.findOne({ scope: '', name: 'foobar' });
            assert.equal(pkg?.description, 'A test module');
            const manifests = await packageManagerService.listPackageFullManifests('', 'foobar');
            assert.equal(manifests.data?.['dist-tags'].latest, '1.1.0');
            assert.equal(manifests.data?.description, pkg.description);
          }
        });

        it(`should clean up unpublished versions on repeated sync (packument: ${usePackument})`, async () => {
          mock(app.config.cnpmcore.experimental, 'syncPackageWithPackument', usePackument);
          mock(app.config.cnpmcore, 'syncMode', SyncMode.all);
          const nfs = await app.getEggObject(NFSAdapter);
          mock(nfs, 'getDownloadUrl', async (key: string) =>
            key.endsWith('.tgz') ? `https://cdn.mock.com${key}` : undefined,
          );
          const pkg = await packageRepository.findPackage('', 'foobar');
          assert.ok(pkg);
          const versions = await packageRepository.listPackageVersions(pkg.packageId);
          assert.equal(versions.length, 2);
          const { packageId, packageVersionId } = versions[0];
          await packageRepository.savePackageVersionManifest(
            PackageVersionManifest.create({ packageId, packageVersionId, manifest: { readme: 'old content' } }),
          );
          await app.httpRequest().get('/foobar/1.1.0').expect(200);
          await app.httpRequest().get('/foobar/-/foobar-1.1.0.tgz').expect(302);

          // A cnpmcore upstream sends a timestamp and no versions after unpublish.
          app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', {
            data: JSON.stringify({
              name: 'foobar',
              time: { unpublished: '2026-01-01T00:00:00.000Z' },
              'dist-tags': {},
            }),
          });
          const cache = await app.getEggObject(CacheService);
          for (const count of [2, 0]) {
            await cache.savePackageEtagAndManifests('foobar', true, 'old', Buffer.from('{"readme":"old"}'));
            await packageSyncerService.createTask('foobar', { skipDependencies: true });
            const task = await packageSyncerService.findExecuteTask();
            assert.ok(task);
            await packageSyncerService.executeTask(task);
            const stream = await packageSyncerService.findTaskLog(task);
            assert.ok(stream);
            assert.ok((await TestUtil.readStreamToLog(stream)).includes(`removed ${count} versions`));
            assert.equal(await cache.getPackageManifests('foobar', true), null);
            await app.httpRequest().get('/foobar/1.1.0').expect(404);
            await app.httpRequest().get('/foobar/-/foobar-1.1.0.tgz').expect(404);
            await app.httpRequest().get('/foobar/download/foobar-1.0.0.tgz').expect(404);
            await app.httpRequest().get('/-/package/foobar/dist-tags').expect(200).expect({});
          }
          assert.equal(await packageRepository.findPackageVersionManifest(packageVersionId), null);
          assert.equal((await packageRepository.findPackage('', 'foobar'))?.description, '');
          for (const v of versions) {
            for (const dist of [v.tarDist, v.manifestDist, v.abbreviatedDist, v.readmeDist]) {
              await assertRemoved(dist.path);
            }
          }
        });
      }

      it('should finish an interrupted unpublish after version rows are gone', async () => {
        const pkg = await packageRepository.findPackage('', 'foobar');
        assert.ok(pkg);
        const versions = await packageRepository.listPackageVersions(pkg.packageId);
        await packageRepository.removePackageVersions(pkg.packageId);
        await packageManagerService.unpublishPackage(pkg);
        const full = await packageManagerService.listPackageFullManifests('', 'foobar');
        const abbreviated = await packageManagerService.listPackageAbbreviatedManifests('', 'foobar');
        assert.ok(full.data?.time.unpublished);
        assert.equal(full.data.versions, undefined);
        assert.ok(abbreviated.data?.time?.unpublished);
        assert.equal(abbreviated.data.versions, undefined);
        for (const v of versions) {
          await assertRemoved(v.tarDist.path);
          await assertRemoved(v.manifestDist.path);
        }
      });

      it('should clean up a version referenced only by an old dist-tag', async () => {
        const pkg = await packageRepository.findPackage('', 'foobar');
        assert.ok(pkg);
        const version = await packageRepository.findPackageVersion(pkg.packageId, '1.1.0');
        assert.ok(version);
        await packageManagerService.unpublishPackage(pkg);

        // Older unpublishes left the tag in the database even though both manifests had empty tags.
        await packageRepository.savePackageTag(
          PackageTag.create({ packageId: pkg.packageId, tag: 'latest', version: version.version }),
        );
        const nfs = await app.getEggObject(NFSAdapter);
        await nfs.uploadBytes(version.tarDist.path, Buffer.from('leftover'));
        await app.httpRequest().get('/-/package/foobar/dist-tags').expect(200).expect({ latest: '1.1.0' });

        await packageManagerService.unpublishPackage(pkg);
        await app.httpRequest().get('/-/package/foobar/dist-tags').expect(200).expect({});
        await assertRemoved(version.tarDist.path);
      });

      it('should unpublish when a package manifest object or database record is missing', async () => {
        const pkg = await packageRepository.findPackage('', 'foobar');
        assert.ok(pkg?.manifestsDist);
        const nfs = await app.getEggObject(NFSAdapter);
        await nfs.remove(pkg.manifestsDist.path);
        await packageRepository.removePackageDist(pkg, false);
        const incomplete = await packageRepository.findPackage('', 'foobar');
        assert.ok(incomplete);
        await packageManagerService.unpublishPackage(incomplete);
        assert.equal((await packageRepository.listPackageVersionNames(pkg.packageId)).length, 0);
        for (const enableJSONBuilder of [false, true]) {
          mock(app.config.cnpmcore.experimental, 'enableJSONBuilder', enableJSONBuilder);
          await packageManagerService.savePackageReadme(incomplete, TestUtil.getFixtures('exampleFullPackage.json'));
          const full = await packageManagerService.listPackageFullManifests('', 'foobar');
          assert.ok(full.data?.time.unpublished);
          assert.equal(full.data.readme, undefined);
        }
        const abbreviated = await packageManagerService.listPackageAbbreviatedManifests('', 'foobar');
        assert.ok(abbreviated.data?.time?.unpublished);
      });

      it('unpublish package idempotent', async () => {
        app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/security-holding-package.json'),
        });
        await packageSyncerService.createTask('foobar', {
          skipDependencies: true,
        });
        let task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        await packageSyncerService.executeTask(task);
        assert.ok(!(await TaskModel.findOne({ taskId: task.taskId })));
        assert.ok(await HistoryTaskModel.findOne({ taskId: task.taskId }));
        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        const log = await TestUtil.readStreamToLog(stream);
        assert.ok(log);
        // console.log(log);
        const model = await PackageModel.findOne({ scope: '', name: 'foobar' });
        assert.ok(model);
        const versions = await PackageVersion.find({
          packageId: model.packageId,
        });
        assert.ok(versions.length === 0);

        // resync
        app.mockLog();
        await packageSyncerService.createTask('foobar', {
          skipDependencies: true,
        });
        task = await packageSyncerService.findExecuteTask();
        await packageSyncerService.executeTask(task);
        assert.ok(task);
        const pkg = await packageRepository.findPackage('', 'foobar');
        app.expectLog(`[packageManagerService.unpublishPackage:skip] ${pkg?.packageId} already unpublished`);
      });

      it('should resync history version if forceSyncHistory is true', async () => {
        const manifest = await TestUtil.readFixturesJSONFile('registry.npmjs.org/foobar.json');
        manifest.versions['1.0.0']._npmUser = {
          name: 'apple',
          email: 'apple@cnpmjs.org',
        };
        manifest.maintainers = [...manifest.maintainers, { name: 'apple', email: 'apple@cnpmjs.org' }];
        app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', {
          data: manifest,
          persist: false,
          repeats: 1,
        });
        app.mockHttpclient('https://registry.npmjs.org/foobar/-/foobar-1.0.0.tgz', 'GET', {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
          repeats: 2,
        });
        app.mockHttpclient('https://registry.npmjs.org/foobar/-/foobar-1.1.0.tgz', 'GET', {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.1.0.tgz'),
          persist: false,
          repeats: 2,
        });
        await packageSyncerService.createTask('foobar', {
          skipDependencies: true,
        });
        let task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        await packageSyncerService.executeTask(task);

        // should sync publisher
        const syncInfo = await packageManagerService.listPackageFullManifests('', 'foobar');
        assert.equal(syncInfo.data?.versions['1.0.0']?._npmUser?.name, 'apple');

        // resync
        manifest.versions['1.0.0']._npmUser = {
          name: 'banana',
          email: 'banana@cnpmjs.org',
        };
        app.mockHttpclient('https://registry.npmjs.org/foobar', 'GET', {
          data: manifest,
          persist: false,
          repeats: 1,
        });
        await packageSyncerService.createTask('foobar', {
          skipDependencies: true,
        });
        task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        await packageSyncerService.executeTask(task);
        const stream2 = await packageSyncerService.findTaskLog(task);
        assert.ok(stream2);
        const log2 = await TestUtil.readStreamToLog(stream2);
        // console.log(log2);
        assert.ok(/different meta: {"_npmUser":{"name":"banana","email":"banana@cnpmjs.org"}}/.test(log2));
      });
    });

    describe('strictValidatePackageDeps = true', async () => {
      // already synced pkg
      beforeEach(async () => {
        app.mockHttpclient(/^https:\/\/registry\.npmjs\.org\/invalid-deps/, 'GET', {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/invalid-deps.json'),
          persist: false,
        });

        app.mockHttpclient('https://registry.npmjs.org/invalid-deps/-/invalid-deps-1.0.0.tgz', 'GET', {
          data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
          persist: false,
        });
      });

      it('should not create pkg when invalid deps', async () => {
        // removed in remote
        mock(app.config.cnpmcore, 'strictValidatePackageDeps', true);
        await packageSyncerService.createTask('invalid-deps', {
          skipDependencies: true,
        });
        const task = await packageSyncerService.findExecuteTask();
        assert.ok(task);
        await packageSyncerService.executeTask(task);
        // assert(!await TaskModel.findOne({ taskId: task.taskId }));
        // assert(await HistoryTaskModel.findOne({ taskId: task.taskId }));
        const stream = await packageSyncerService.findTaskLog(task);
        assert.ok(stream);
        const log = await TestUtil.readStreamToLog(stream);
        assert.ok(log);
        // console.log(log);
        const model = await PackageModel.findOne({
          scope: '',
          name: 'invalid-deps',
        });
        assert.ok(!model);

        // shoud requeue
        const reTask = await packageSyncerService.findExecuteTask();
        assert.ok(reTask.attempts === 2);
      });
    });
  });
});
