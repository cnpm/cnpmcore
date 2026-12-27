import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { app, mock } from '@eggjs/mock/bootstrap';

import { CacheAdapter } from '../../app/common/adapter/CacheAdapter.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const RetryStalePackagesPath = path.join(__dirname, '../../app/port/schedule/RetryStalePackages.ts');

describe('test/schedule/RetryStalePackages.test.ts', () => {
  it('should only work when the changes stream is enabled', async () => {
    app.mockLog();
    await app.runSchedule(RetryStalePackagesPath);
    app.notExpectLog('[RetryStalePackages:subscribe]');

    mock(app.config.cnpmcore, 'syncMode', 'all');
    await app.runSchedule(RetryStalePackagesPath);
    app.notExpectLog('[RetryStalePackages:subscribe]');

    mock(app.config.cnpmcore, 'enableChangesStream', true);
    await app.runSchedule(RetryStalePackagesPath);
    app.expectLog('[RetryStalePackages:subscribe] retry 0 packages');
  });

  it('should not run when another process is running it', async () => {
    mock(app.config.cnpmcore, 'syncMode', 'all');
    mock(app.config.cnpmcore, 'enableChangesStream', true);
    const cacheAdapter = await app.getEggObject(CacheAdapter);
    app.mockLog();
    await cacheAdapter.usingLock('RetryStalePackages', 60, async () => {
      await app.runSchedule(RetryStalePackagesPath);
    });
    app.notExpectLog('[RetryStalePackages:subscribe]');
  });
});
