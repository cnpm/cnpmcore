import assert from 'node:assert/strict';

import { app, mock } from '@eggjs/mock/bootstrap';

import { TaskState } from '../../../../app/common/enum/Task.ts';
import { PackageSyncerService } from '../../../../app/core/service/PackageSyncerService.ts';
import { TestUtil } from '../../../../test/TestUtil.ts';

describe('test/core/service/PackageSyncerService/createTask.test.ts', () => {
  const pkgName = '@cnpmcore/foo';
  const username = 'mock_username';
  let packageSyncerService: PackageSyncerService;

  beforeEach(async () => {
    packageSyncerService = await app.getEggObject(PackageSyncerService);

    await TestUtil.createPackage(
      {
        name: pkgName,
        registryId: 'mock_registry_id',
        isPrivate: false,
      },
      {
        name: username,
      },
    );
  });

  it('should ignore if registryId not same', async () => {
    await assert.rejects(async () => {
      await packageSyncerService.createTask(pkgName, {
        registryId: 'sync_registry_id',
      });
    }, /package @cnpmcore\/foo is not in registry sync_registry_id/);
  });

  it('should work when registryId is null', async () => {
    mock(app.config.cnpmcore, 'allowPublishNonScopePackage', true);
    await TestUtil.createPackage(
      {
        name: 'binary-mirror-config',
        isPrivate: false,
      },
      {
        name: username,
      },
    );

    const task = await packageSyncerService.createTask('binary-mirror-config', {
      registryId: 'sync_registry_id',
    });
    assert.ok(task);
  });

  it('should work when pkg not exists', async () => {
    const task = await packageSyncerService.createTask('binary-mirror-config-not-exists', {
      registryId: 'sync_registry_id',
    });
    assert.ok(task);
  });

  it('should merge task when processing', async () => {
    const task = await packageSyncerService.createTask(pkgName);
    const running = await packageSyncerService.findExecuteTask();
    assert.ok(running);
    assert.equal(running.taskId, task.taskId);
    assert.equal(running.state, TaskState.Processing);

    const merged = await packageSyncerService.createTask(pkgName);
    assert.equal(merged.taskId, task.taskId);
    assert.equal(merged.state, TaskState.Processing);
  });

  it('should append specific version to waiting task.', async () => {
    const name = '@cnpmcore/test-sync-package-has-two-versions';
    await packageSyncerService.createTask(name, {
      specificVersions: ['1.0.0'],
    });
    await packageSyncerService.createTask(name, {
      specificVersions: ['2.0.0'],
    });
    const task = await packageSyncerService.findExecuteTask();
    assert.ok(task);
    assert.equal(task.targetName, name);
    assert.ok(task.data.specificVersions);
    assert.ok(task.data.specificVersions.length === 2);
  });

  it('should remove specific version, switch waiting task to sync all versions.', async () => {
    const name = '@cnpmcore/test-sync-package-has-two-versions';
    await packageSyncerService.createTask(name, {
      specificVersions: ['1.0.0'],
    });
    await packageSyncerService.createTask(name);
    const task = await packageSyncerService.findExecuteTask();
    assert.ok(task);
    assert.equal(task.targetName, name);
    assert.ok(task.data.specificVersions === undefined);
  });

  it('should not duplicate task when waiting', async () => {
    const task = await packageSyncerService.createTask(pkgName);
    const newTask = await packageSyncerService.createTask(pkgName);
    assert.ok(newTask.taskId === task.taskId);
  });
});
