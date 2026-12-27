import { Config, Inject, Logger } from 'egg';
import { Schedule, ScheduleType, type IntervalParams } from 'egg/schedule';

import type { CacheAdapter } from '../../common/adapter/CacheAdapter.ts';
import { SyncMode } from '../../common/constants.ts';
import type { ChangesStreamService } from '../../core/service/ChangesStreamService.ts';

@Schedule<IntervalParams>({
  type: ScheduleType.WORKER,
  scheduleData: {
    interval: 60_000,
  },
})
export class RetryStalePackages {
  @Inject()
  private readonly changesStreamService: ChangesStreamService;

  @Inject()
  private readonly cacheAdapter: CacheAdapter;

  @Inject()
  private readonly config: Config;

  @Inject()
  private readonly logger: Logger;

  async subscribe() {
    if (this.config.cnpmcore.syncMode === SyncMode.none || !this.config.cnpmcore.enableChangesStream) return;
    await this.cacheAdapter.usingLock('RetryStalePackages', 60, async () => {
      const count = await this.changesStreamService.retryStalePackages();
      this.logger.info('[RetryStalePackages:subscribe] retry %d packages', count);
    });
  }
}
