import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

import { app, mock } from '@eggjs/mock/bootstrap';

import { RegistryType } from '../../../app/common/enum/Registry.ts';
import { TaskState, TaskType } from '../../../app/common/enum/Task.ts';
import type { Registry } from '../../../app/core/entity/Registry.ts';
import { Task, type ChangesStreamTask, type SyncPackageTaskOptions } from '../../../app/core/entity/Task.ts';
import { ChangesStreamService } from '../../../app/core/service/ChangesStreamService.ts';
import { PackageSyncerService } from '../../../app/core/service/PackageSyncerService.ts';
import { RegistryManagerService } from '../../../app/core/service/RegistryManagerService.ts';
import { ScopeManagerService } from '../../../app/core/service/ScopeManagerService.ts';
import { TaskService } from '../../../app/core/service/TaskService.ts';
import { RedisQueueAdapter } from '../../../app/infra/QueueAdapter.ts';
import { Package as PackageModel } from '../../../app/repository/model/Package.ts';
import { TaskRepository } from '../../../app/repository/TaskRepository.ts';
import { TestUtil } from '../../../test/TestUtil.ts';

describe('test/core/service/ChangesStreamService.test.ts', () => {
  let changesStreamService: ChangesStreamService;
  let scopeManagerService: ScopeManagerService;
  let registryManagerService: RegistryManagerService;
  let taskService: TaskService;
  let task: ChangesStreamTask;
  let npmRegistry: Registry;
  let cnpmRegistry: Registry;
  let queueAdapter: RedisQueueAdapter;
  let taskRepository: TaskRepository;
  beforeEach(async () => {
    changesStreamService = await app.getEggObject(ChangesStreamService);
    taskService = await app.getEggObject(TaskService);
    registryManagerService = await app.getEggObject(RegistryManagerService);
    scopeManagerService = await app.getEggObject(ScopeManagerService);
    queueAdapter = await app.getEggObject(RedisQueueAdapter);
    taskRepository = await app.getEggObject(TaskRepository);
    assert.ok(changesStreamService);
    task = Task.createChangesStream('GLOBAL_WORKER', '', '9527');
    await taskService.createTask(task, false);

    // create default registry
    await registryManagerService.createRegistry({
      name: 'npm',
      changeStream: 'https://replicate.npmjs.com/_changes',
      host: 'https://regsitry.npmjs.org',
      userPrefix: 'npm:',
      type: RegistryType.Npm,
    });

    // create custom registry
    await registryManagerService.createRegistry({
      name: 'cnpm',
      changeStream: 'https://r.cnpmjs.org',
      host: 'https://r.npmjs.org',
      userPrefix: 'cnpm:',
      type: RegistryType.Cnpmcore,
    });

    const queryRes = await registryManagerService.listRegistries({});
    npmRegistry = queryRes.data[0];
    cnpmRegistry = queryRes.data[1];

    // create custom scope
    await scopeManagerService.createScope({
      name: '@cnpm',
      registryId: cnpmRegistry.registryId,
    });
  });

  describe('prepareRegistry()', () => {
    it('should init since', async () => {
      assert.ok(task.data.since === '9527');
    });
    it('should create default registry by config', async () => {
      await changesStreamService.prepareRegistry(task);
      let registries = await registryManagerService.listRegistries({});
      assert.ok(registries.count === 3);

      // only create once
      await changesStreamService.prepareRegistry(task);
      registries = await registryManagerService.listRegistries({});
      assert.ok(registries.count === 3);
    });

    it('should throw error when invalid registryId', async () => {
      await changesStreamService.prepareRegistry(task);
      const registries = await registryManagerService.listRegistries({});
      assert.ok(registries.count === 3);

      // remove the registry
      const registryId = task.data.registryId;
      assert.ok(registryId);
      await registryManagerService.remove({ registryId });

      await assert.rejects(changesStreamService.prepareRegistry(task), /invalid change stream registry/);
    });
  });

  describe('needSync()', () => {
    it('follow ', async () => {
      await TestUtil.createPackage({
        name: '@cnpm/test',
        isPrivate: false,
        registryId: npmRegistry.registryId,
      });
      const res = await changesStreamService.needSync(npmRegistry, '@cnpm/test');
      assert.ok(res);
    });

    it('unscoped package should sync default registry', async () => {
      const res = await changesStreamService.needSync(npmRegistry, 'banana');
      assert.ok(res);
    });

    it('scoped package should sync default registry', async () => {
      const res = await changesStreamService.needSync(npmRegistry, '@gogogo/banana');
      assert.ok(res);
    });

    it('scoped package should sync custom registry', async () => {
      let res = await changesStreamService.needSync(cnpmRegistry, '@cnpm/banana');
      assert.ok(res);
      res = await changesStreamService.needSync(cnpmRegistry, '@dnpmjs/banana');
      assert.ok(!res);
    });

    it('unscoped package should not sync custom registry', async () => {
      const res = await changesStreamService.needSync(cnpmRegistry, 'banana');
      assert.ok(!res);
    });

    it('should not sync a private package without registryId', async () => {
      const name = '@cnpm/banana';
      assert.equal(await changesStreamService.needSync(cnpmRegistry, name), true);
      await TestUtil.createPackage({ name });
      assert.equal(await changesStreamService.needSync(cnpmRegistry, name), false);

      const where = { scope: '@cnpm', name: 'banana' };
      await PackageModel.update(where, { registryId: null });
      assert.equal(await changesStreamService.needSync(cnpmRegistry, name), false);
      await PackageModel.update(where, { registryId: cnpmRegistry.registryId });
      assert.equal(await changesStreamService.needSync(cnpmRegistry, name), true);
    });

    it('the package does not exist should not sync with any registry', async () => {
      mock(app.config.cnpmcore, 'syncMode', 'exist');
      await TestUtil.createPackage({
        name: '@cnpm/test',
        isPrivate: false,
        registryId: npmRegistry.registryId,
      });
      let res = await changesStreamService.needSync(npmRegistry, 'banana');
      assert.ok(!res);
      res = await changesStreamService.needSync(npmRegistry, '@cnpm/test');
      assert.ok(res);
    });
  });

  describe('getInitialSince()', () => {
    it('should work', async () => {
      app.mockHttpclient(/https:\/\/replicate\.npmjs\.com/, {
        status: 200,
        data: {
          update_seq: 9527,
        },
      });
      const since = await changesStreamService.getInitialSince(task);
      assert.ok(since === '9517');
    });
  });

  describe('getInitialSince()', () => {
    it('should work', async () => {
      app.mockHttpclient(/https:\/\/replicate\.npmjs\.com/, {
        status: 200,
        data: {
          update_seq: 9527,
        },
      });
      const since = await changesStreamService.getInitialSince(task);
      assert.ok(since === '9517');
    });
  });

  describe('fetchChanges()', () => {
    it('should work', async () => {
      app.mockHttpclient(/https:\/\/replicate\.npmjs\.com/, {
        status: 200,
        data: {
          results: [
            {
              seq: 2,
              id: 'create-react-component-helper',
              changes: [{ rev: '5-18d3f1e936474bec418e087d082af5eb' }],
            },
            {
              seq: 3,
              id: 'yj-binaryxml',
              changes: [{ rev: '89-288fe33f74d9ab42ccdcfbea2a4b16eb' }],
            },
          ],
        },
      });
      const changes = await changesStreamService.executeSync('1', task);
      assert.equal(changes.taskCount, 2, JSON.stringify(changes));
      assert.equal(changes.lastSince, '3');
    });

    it('should create tasks with the rev of the change', async () => {
      const retries: unknown[] = [];
      mock(PackageSyncerService.prototype, 'retryStalePackageLater', async (...args: unknown[]) => {
        retries.push(args);
      });
      app.mockHttpclient(/https:\/\/replicate\.npmjs\.com/, {
        data: {
          results: [
            { seq: 2, id: 'foo', changes: [{ rev: '1-a' }] },
            { seq: 3, id: 'bar', changes: [{ rev: '7-b' }], deleted: true },
            // merged into the waiting task of the first change
            { seq: 4, id: 'foo', changes: [{ rev: '2-c' }], deleted: true },
          ],
        },
      });
      await changesStreamService.executeSync('1', task);
      for (const [name, rev, deleted] of [
        ['foo', '1-a', undefined],
        ['bar', '7-b', true],
      ] as const) {
        const syncTask = await taskRepository.findTaskByTargetName(name, TaskType.SyncPackage);
        const data = syncTask?.data as SyncPackageTaskOptions | undefined;
        assert.equal(data?.upstreamRev, rev);
        assert.equal(data?.upstreamDeleted, deleted);
        assert.equal(data?.upstreamHost, 'https://registry.npmjs.org');
      }
      assert.deepEqual(retries, [
        [
          'foo',
          {
            registryId: task.data.registryId,
            upstreamRev: '2-c',
            upstreamDeleted: true,
            upstreamHost: 'https://registry.npmjs.org',
          },
        ],
      ]);
    });

    it('should sync a change again when it was merged into a task of the old host of the registry', async () => {
      const retries: unknown[] = [];
      mock(PackageSyncerService.prototype, 'retryStalePackageLater', async (...args: unknown[]) => {
        retries.push(args);
      });
      const packageSyncerService = await app.getEggObject(PackageSyncerService);
      const upstreamRev = '1-a';
      for (const [name, upstreamHost] of [
        ['foo', 'https://registry.example.com'],
        ['bar', 'https://registry.npmjs.org'],
      ]) {
        await packageSyncerService.createTask(name, { upstreamRev, upstreamHost });
      }
      app.mockHttpclient(/https:\/\/replicate\.npmjs\.com/, {
        data: {
          results: [
            { seq: 2, id: 'foo', changes: [{ rev: upstreamRev }] },
            { seq: 3, id: 'bar', changes: [{ rev: upstreamRev }] },
          ],
        },
      });
      await changesStreamService.executeSync('1', task);
      assert.deepEqual(retries, [
        [
          'foo',
          {
            registryId: task.data.registryId,
            upstreamRev,
            upstreamDeleted: undefined,
            upstreamHost: 'https://registry.npmjs.org',
          },
        ],
      ]);
    });

    it('should read a change again when its retry can not be scheduled', async () => {
      app.mockHttpclient(/https:\/\/replicate\.npmjs\.com/, {
        data: {
          results: [
            { seq: 2, id: 'foo', changes: [{ rev: '1-a' }] },
            // merged into the waiting task of the first change
            { seq: 3, id: 'foo', changes: [{ rev: '2-b' }] },
            { seq: 4, id: 'bar', changes: [{ rev: '1-c' }] },
          ],
        },
      });
      mock.errorOnce(PackageSyncerService.prototype, 'retryStalePackageLater', 'mock redis error');
      await assert.rejects(changesStreamService.executeSync('1', task), /mock redis error/);
      assert.equal(task.data.since, '2');
      assert.equal(await taskRepository.findTaskByTargetName('bar', TaskType.SyncPackage), null);
    });

    it('should update since even not taskCount', async () => {
      mock(ChangesStreamService.prototype, 'needSync', async () => {
        return false;
      });
      app.mockHttpclient(/https:\/\/replicate\.npmjs\.com/, {
        status: 200,
        data: {
          results: [
            {
              seq: 2,
              id: 'create-react-component-helper',
              changes: [{ rev: '5-18d3f1e936474bec418e087d082af5eb' }],
            },
            {
              seq: 3,
              id: 'yj-binaryxml',
              changes: [{ rev: '89-288fe33f74d9ab42ccdcfbea2a4b16eb' }],
            },
          ],
        },
      });
      const changes = await changesStreamService.executeSync('1', task);
      assert.equal(changes.taskCount, 0);
      assert.equal(changes.lastSince, '3');
      assert.equal(task.data.since, '3');
    });

    it('should advance since by cnpmcore last_seq without creating a task for it', async () => {
      // a registry without scopes syncs every package
      const registry = await registryManagerService.createRegistry({
        name: 'cnpm-without-scopes',
        changeStream: 'https://r.cnpmjs.org/_changes',
        host: 'https://r.cnpmjs.org',
        userPrefix: 'cnpm:',
        type: RegistryType.Cnpmcore,
      });
      app.mockHttpclient(/https:\/\/r\.cnpmjs\.org/, {
        status: 200,
        data: {
          results: [{ seq: 2, id: 'last-seq-foo', changes: [] }],
          last_seq: 10,
        },
      });
      const packageSyncerService = await app.getEggObject(PackageSyncerService);
      const createTask = packageSyncerService.createTask.bind(packageSyncerService);
      const fullnames: string[] = [];
      mock(PackageSyncerService.prototype, 'createTask', async (...args: Parameters<typeof createTask>) => {
        fullnames.push(args[0]);
        return await createTask(...args);
      });
      task.data = { ...task.data, registryId: registry.registryId };
      const changes = await changesStreamService.executeSync('1', task);
      assert.deepEqual(fullnames, ['last-seq-foo']);
      assert.equal(changes.taskCount, 1);
      assert.equal(changes.lastSince, '10');
      assert.equal(task.data.since, '10');
      assert.equal(task.data.last_package, 'last-seq-foo');
    });
  });

  describe('retryStalePackages()', () => {
    const minute = 60_000;
    let packageSyncerService: PackageSyncerService;

    beforeEach(async () => {
      packageSyncerService = await app.getEggObject(PackageSyncerService);
    });

    async function retryLater(fullname: string, registryId = npmRegistry.registryId) {
      await packageSyncerService.retryStalePackageLater(fullname, { registryId, upstreamRev: '2-abc' });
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

    it('should create a sync task when a package is due', async () => {
      await retryLater('banana');
      assert.equal(await retryAfter(0.9 * minute), 0);
      assert.equal(await retryAfter(1.1 * minute), 1);
      const syncTask = await packageSyncerService.findExecuteTask();
      assert.equal(syncTask?.targetName, 'banana');
      const data = syncTask.data as SyncPackageTaskOptions;
      assert.equal(data.registryId, npmRegistry.registryId);
      assert.equal(data.upstreamRev, '2-abc');
      assert.equal(data.upstreamRevRetries, 1);
      assert.equal(data.skipDependencies, true);
      assert.equal(await retryAfter(60 * minute), 0);
    });

    it('should keep a package in the queue when its task can not be created', async () => {
      await retryLater('banana');
      await retryLater('cherry');
      mock.errorOnce(TaskService.prototype, 'createTask', 'mock create task error');
      app.mockLog();
      assert.equal(await retryAfter(2 * minute), 2);
      app.expectLog('[ChangesStreamService.retryStalePackages:error]');
      assert.ok(await packageSyncerService.findExecuteTask());
      assert.equal(await packageSyncerService.findExecuteTask(), null);

      assert.equal(await retryAfter(2 * minute), 1);
      assert.ok(await packageSyncerService.findExecuteTask());
      assert.equal(await retryAfter(60 * minute), 0);
    });

    it('should drop a package that no longer belongs to the registry', async () => {
      await retryLater('@fruit/banana');
      await retryLater('cherry', 'removed');
      await scopeManagerService.createScope({ name: '@fruit', registryId: cnpmRegistry.registryId });
      app.mockLog();
      assert.equal(await retryAfter(2 * minute), 2);
      app.expectLog('[ChangesStreamService.retryStalePackages:skip] fullname: @fruit/banana');
      app.expectLog('[ChangesStreamService.retryStalePackages:skip] fullname: cherry');
      assert.equal(await packageSyncerService.findExecuteTask(), null);
      assert.equal(await retryAfter(60 * minute), 0);
    });

    it('should wait once more when an earlier task is not finished', async () => {
      await packageSyncerService.createTask('banana', { registryId: npmRegistry.registryId, upstreamRev: '1-abc' });
      await retryLater('banana');
      // waiting task for another rev
      assert.equal(await retryAfter(2 * minute), 1);
      assert.equal(await retryAfter(2 * minute), 0);
      // processing task, it may have read the old document already
      const earlierTask = await packageSyncerService.findExecuteTask();
      assert.ok(earlierTask);
      assert.equal(await retryAfter(4 * minute), 1);
      await taskService.finishTask(earlierTask, TaskState.Success, '');
      assert.equal(await packageSyncerService.findExecuteTask(), null);

      assert.equal(await retryAfter(6 * minute), 1);
      const syncTask = await packageSyncerService.findExecuteTask();
      assert.ok(syncTask);
      assert.notEqual(syncTask.taskId, earlierTask.taskId);
      const data = syncTask.data as SyncPackageTaskOptions;
      assert.equal(data.upstreamRev, '2-abc');
      assert.equal(data.upstreamRevRetries, 1);
      assert.equal(await retryAfter(60 * minute), 0);
    });

    it('should not move a waiting task to the end of the queue', async () => {
      await packageSyncerService.createTask('banana', { registryId: npmRegistry.registryId, upstreamRev: '1-abc' });
      await packageSyncerService.createTask('cherry');
      await retryLater('banana');
      assert.equal(await retryAfter(2 * minute), 1);
      assert.equal((await packageSyncerService.findExecuteTask())?.targetName, 'banana');
      assert.equal((await packageSyncerService.findExecuteTask())?.targetName, 'cherry');
      assert.equal(await retryAfter(4 * minute), 1);
    });

    it('should create one task after another for the items of a package', async () => {
      const item = { fullname: 'banana', registryId: npmRegistry.registryId, upstreamNotFoundCheck: 1 };
      await packageSyncerService.postponeStalePackage({ ...item, specificVersions: ['1.0.0'], skipDependencies: true });
      await packageSyncerService.postponeStalePackage({
        ...item,
        specificVersions: ['1.0.0'],
        skipDependencies: false,
      });
      await packageSyncerService.postponeStalePackage({ ...item, specificVersions: ['2.0.0'], skipDependencies: true });
      const tasks: string[] = [];
      for (const [index, count] of [3, 2, 1].entries()) {
        assert.equal(await retryAfter(2 * (index + 1) * minute), count);
        const syncTask = await packageSyncerService.findExecuteTask();
        assert.ok(syncTask);
        const { specificVersions, skipDependencies } = syncTask.data as SyncPackageTaskOptions;
        tasks.push(`${specificVersions?.join()} ${skipDependencies}`);
        await taskService.finishTask(syncTask, TaskState.Success, '');
      }
      assert.deepEqual(tasks.sort(), ['1.0.0 false', '1.0.0 true', '2.0.0 true']);
      assert.equal(await retryAfter(60 * minute), 0);
    });

    for (const options of [
      {},
      { upstreamRev: '2-abc', upstreamRevRetries: 1, upstreamHost: 'https://registry.example.com' },
    ]) {
      it(`should wait once more when another process creates a task at the same time (${JSON.stringify(options)})`, async () => {
        await packageSyncerService.createTask('banana', options);
        await retryLater('banana');
        const waitingTask = await taskRepository.findTaskByTargetName('banana', TaskType.SyncPackage);
        let calls = 0;
        mock(TaskRepository.prototype, 'findTaskByTargetName', async () => {
          calls++;
          return calls === 1 ? null : waitingTask;
        });
        assert.equal(await retryAfter(2 * minute), 1);
        await mock.restore();
        const earlierTask = await packageSyncerService.findExecuteTask();
        assert.ok(earlierTask);
        assert.equal((earlierTask.data as SyncPackageTaskOptions).upstreamHost, options.upstreamHost);
        await taskService.finishTask(earlierTask, TaskState.Success, '');

        assert.equal(await retryAfter(4 * minute), 1);
        const syncTask = await packageSyncerService.findExecuteTask();
        assert.ok(syncTask);
        assert.equal((syncTask.data as SyncPackageTaskOptions).upstreamRev, '2-abc');
        assert.equal((syncTask.data as SyncPackageTaskOptions).upstreamHost, undefined);
      });
    }
  });

  describe('suspendSync()', () => {
    beforeEach(async () => {
      app.mockLog();
      mock(app.config.cnpmcore, 'enableChangesStream', true);
      app.mockHttpclient('https://replicate.npmjs.com/registry/_changes?since=9527', 'GET', () => {
        return {
          data: {
            res: Readable.from(''),
          },
        };
      });
    });
    it('should work', async () => {
      const task = await changesStreamService.findExecuteTask();
      assert.ok(task);
      await changesStreamService.executeTask(task);
      assert.ok(task.state === 'processing');

      let len = await queueAdapter.length('changes_stream');
      assert.ok(len === 0);
      await changesStreamService.suspendSync(true);
      const newTask = await taskService.findTask(task.taskId);
      assert.ok(newTask);
      assert.ok(newTask.taskId === task.taskId);
      assert.ok(newTask.state === 'waiting');
      len = await queueAdapter.length('changes_stream');
      assert.ok(len === 1);

      app.expectLog('[ChangesStreamService.suspendSync:suspend] taskId');
    });

    it('should suspendSync when error', async () => {
      mock(app.config.cnpmcore, 'enableChangesStream', true);

      const task = await changesStreamService.findExecuteTask();
      assert.ok(task);
      mock(changesStreamService, 'executeSync', async () => {
        throw new Error('mock error');
      });
      await changesStreamService.executeTask(task);

      const newTask = await taskService.findTask(task.taskId);
      assert.ok(newTask);
      assert.ok(newTask.state === 'waiting');
      // still sync nexttick;
      assert.ok(app.config.cnpmcore.enableChangesStream === true);
      const len = await queueAdapter.length('changes_stream');
      assert.ok(len === 1);
      app.expectLog('[ChangesStreamService.suspendSync:start]');
      app.expectLog('[ChangesStreamService.suspendSync:suspend] taskId');
    });

    it('should ignore when changesStream disable', async () => {
      mock(app.config.cnpmcore, 'enableChangesStream', false);
      await changesStreamService.suspendSync(true);
      app.expectLog('[ChangesStreamService.suspendSync:finish]');
    });
  });
});
