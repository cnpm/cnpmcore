import { rm } from 'node:fs/promises';
import os from 'node:os';
import { setTimeout } from 'node:timers/promises';
import util from 'node:util';

import { getIn, Package as Packument } from '@cnpmjs/packument';
import { AccessLevel, Inject, SingletonProto, HttpClient } from 'egg';
import { Pointcut } from 'egg/aop';
import { BadRequestError } from 'egg/errors';
import { isEmpty, isEqual } from 'lodash-es';
import semver from 'semver';

import { AbstractService } from '../../common/AbstractService.ts';
import type { CacheAdapter } from '../../common/adapter/CacheAdapter.ts';
import type { DelayQueueAdapter } from '../../common/adapter/DelayQueueAdapter.ts';
import type { NPMRegistry, RegistryResponse } from '../../common/adapter/NPMRegistry.ts';
import { PresetRegistryName, SyncDeleteMode } from '../../common/constants.ts';
import { TaskState, TaskType } from '../../common/enum/Task.ts';
import { downloadToTempfile } from '../../common/FileUtil.ts';
import { detectInstallScript, getScopeAndName } from '../../common/PackageUtil.ts';
import { DistRepository } from '../../repository/DistRepository.ts';
import type {
  AuthorType,
  PackageJSONType,
  PackageManifestType,
  PackageRepository,
} from '../../repository/PackageRepository.ts';
import type { PackageVersionBlockRepository } from '../../repository/PackageVersionBlockRepository.ts';
import type { PackageVersionDownloadRepository } from '../../repository/PackageVersionDownloadRepository.ts';
import type { PackageVersionRepository } from '../../repository/PackageVersionRepository.ts';
import type { TaskRepository } from '../../repository/TaskRepository.ts';
import type { UserRepository } from '../../repository/UserRepository.ts';
import type { Package } from '../entity/Package.ts';
import type { Registry } from '../entity/Registry.ts';
import { type CreateSyncPackageTask, type SyncPackageTaskOptions, Task } from '../entity/Task.ts';
import type { User } from '../entity/User.ts';
import type { CacheService } from './CacheService.ts';
import { EventCorkAdvice } from './EventCorkerAdvice.ts';
import type { PackageManagerService, PublishPackageCmd } from './PackageManagerService.ts';
import { PackageVersionFileService, UNPKG_WHITE_LIST_URL } from './PackageVersionFileService.ts';
import type { RegistryManagerService } from './RegistryManagerService.ts';
import type { ScopeManagerService } from './ScopeManagerService.ts';
import type { TaskService } from './TaskService.ts';
import type { UserService } from './UserService.ts';

// npm announces a change before every reader can see it. For some minutes a new package or the tarball of
// a new version can be 404, or the manifest can be an older one.
export const STALE_PACKAGE_QUEUE = 'sync_stale_package';
const STALE_PACKAGE_RETRY_DELAYS = [60_000, 5 * 60_000, 30 * 60_000];
// waiting time before each check of a package that became 404. The package is removed when all checks got a 404,
// so together they must be longer than an outage of the registry.
// That is 1, 6 and 36 minutes and 3, 12 and 24 hours after the first 404.
const NOT_FOUND_CHECK_DELAYS = [1, 5, 30, 144, 9 * 60, 12 * 60].map((minutes) => minutes * 60_000);
// start with the first check again when the pending one is later than this, it may never come
const NOT_FOUND_CHECK_MAX_LATE = 60 * 60_000;
// in seconds
const NOT_FOUND_CHECK_MAX_AGE = 7 * 24 * 60 * 60;
// don't sync again for an old version, its tarball will stay missing
const STALE_TARBALL_MAX_AGE = 60 * 60_000;
// in seconds, the registry only returns an older manifest for some minutes after a change
const MANIFEST_REV_MAX_AGE = 60 * 60;

type StalePackageOptions = Pick<
  SyncPackageTaskOptions,
  | 'registryId'
  | 'skipDependencies'
  | 'specificVersions'
  | 'upstreamRev'
  | 'upstreamRevRetries'
  | 'upstreamDeleted'
  | 'upstreamHost'
  | 'upstreamNotFoundCheck'
>;
export type StalePackageItem = StalePackageOptions & { fullname: string };

const UTF8MB3_RE = /[\u0020-\uD7FF\uE000-\uFFFD]/;

interface syncDeletePkgOptions {
  task: Task;
  pkg: Package | null;
  logUrl: string;
  url: string;
  logs: string[];
  data: Buffer;
}

interface PackageVersionSizeLimitExceeded {
  name: 'tgz size' | 'unpacked size';
  value: number;
  limit: number;
}

function getPackageVersionSizeLimitsExceeded(
  dist: NonNullable<PackageJSONType['dist']>,
  sizeLimit: number,
  unpackedSizeLimit: number,
) {
  const effectiveUnpackedSizeLimit = Math.max(sizeLimit, unpackedSizeLimit);
  const sizes: PackageVersionSizeLimitExceeded[] = [
    { name: 'tgz size', value: dist.size ?? 0, limit: sizeLimit },
    { name: 'unpacked size', value: dist.unpackedSize ?? 0, limit: effectiveUnpackedSizeLimit },
  ];
  return sizes.filter(({ value, limit }) => value > limit);
}

function formatPackageVersionSizeLimitsExceeded(exceededLimits: PackageVersionSizeLimitExceeded[]) {
  return exceededLimits.map(({ name, value, limit }) => `${name}: ${value}, maximum ${name}: ${limit}`).join(', ');
}

function formatPackageVersionSizesExceeded(exceededLimits: PackageVersionSizeLimitExceeded[]) {
  return exceededLimits.map(({ name, value }) => `${name}: ${value}`).join(', ');
}

// Only npm returns a revision that grows with each change. The _rev of cnpmcore is `{id}-{packageId}`,
// the one of cnpmjs.org is the id of the latest version.
const NPM_REV_RE = /^(\d+)-[\da-f]{32}$/;

// 3-be3a014aab8e379ba28a28adb8e10142 => 3
function getRevNumber(rev: unknown) {
  const match = typeof rev === 'string' && NPM_REV_RE.exec(rev);
  return match ? Number(match[1]) : Number.NaN;
}

function getManifestValue(data: Buffer, path: string[]): unknown {
  try {
    const position = getIn(data, path);
    return position && JSON.parse(data.subarray(position.start, position.end).toString());
  } catch {
    // executeTask reports the invalid manifest
    return;
  }
}

function isoNow() {
  return new Date().toISOString();
}

export class RegistryNotMatchError extends BadRequestError {}

@SingletonProto({
  accessLevel: AccessLevel.PUBLIC,
})
export class PackageSyncerService extends AbstractService {
  @Inject()
  private readonly taskRepository: TaskRepository;
  @Inject()
  private readonly packageRepository: PackageRepository;
  @Inject()
  private readonly packageVersionDownloadRepository: PackageVersionDownloadRepository;
  @Inject()
  private readonly packageVersionBlockRepository: PackageVersionBlockRepository;
  @Inject()
  private readonly packageVersionRepository: PackageVersionRepository;
  @Inject()
  private readonly userRepository: UserRepository;
  @Inject()
  private readonly npmRegistry: NPMRegistry;
  @Inject()
  private readonly userService: UserService;
  @Inject()
  private readonly taskService: TaskService;
  @Inject()
  private readonly packageManagerService: PackageManagerService;
  @Inject()
  private readonly cacheService: CacheService;
  @Inject()
  private readonly httpClient: HttpClient;
  @Inject()
  private readonly registryManagerService: RegistryManagerService;
  @Inject()
  private readonly packageVersionFileService: PackageVersionFileService;
  @Inject()
  private readonly scopeManagerService: ScopeManagerService;
  @Inject()
  private readonly distRepository: DistRepository;
  @Inject()
  private readonly delayQueueAdapter: DelayQueueAdapter;
  @Inject()
  private readonly cacheAdapter: CacheAdapter;

  public async createTask(fullname: string, options?: SyncPackageTaskOptions) {
    const [scope, name] = getScopeAndName(fullname);
    const pkg = await this.packageRepository.findPackage(scope, name);
    // sync task request registry is not same as package registry
    if (pkg && pkg.registryId && options?.registryId && pkg.registryId !== options.registryId) {
      throw new RegistryNotMatchError(`package ${fullname} is not in registry ${options.registryId}`);
    }
    return await this.taskService.createTask(Task.createSyncPackage(fullname, options), true);
  }

  // ChangesStreamService.retryStalePackages() creates the task when the delay is over
  // returns the delay, or undefined when there were enough retries
  public async retryStalePackageLater(fullname: string, options: StalePackageOptions) {
    const { registryId, upstreamRev, upstreamRevRetries = 0, upstreamDeleted, upstreamHost } = options;
    const delay = STALE_PACKAGE_RETRY_DELAYS[upstreamRevRetries];
    if (!delay) return;
    const item: StalePackageItem = {
      fullname,
      registryId,
      upstreamRev,
      upstreamRevRetries: upstreamRevRetries + 1,
      upstreamDeleted,
      upstreamHost,
    };
    await this.delayQueueAdapter.push(STALE_PACKAGE_QUEUE, item, delay);
    return delay;
  }

  public async postponeStalePackage(item: StalePackageItem) {
    await this.delayQueueAdapter.push(STALE_PACKAGE_QUEUE, item, STALE_PACKAGE_RETRY_DELAYS[0]);
  }

  // only for tasks that a change of the upstream registry caused
  // returns the delay, or undefined when it will not sync again
  private async _retryStaleTaskLater(task: Task, reason: string, logs: string[]) {
    const options = task.data as SyncPackageTaskOptions;
    if (!options.upstreamRev) return;
    const delay = await this.retryStalePackageLater(task.targetName, options);
    if (!delay) return;
    logs.push(`[${isoNow()}] ⏳ ${reason}, will sync again in ${delay / 60_000} minutes`);
    return delay;
  }

  // the registry returned 404 for a package that we have, that can also be a delay or an outage of the registry
  // returns the next check, or undefined when all checks got a 404 and the package can be removed
  private async checkMissingPackageLater(fullname: string, registry: Registry, options: SyncPackageTaskOptions) {
    const { skipDependencies, specificVersions, upstreamRev, upstreamRevRetries, upstreamNotFoundCheck } = options;
    const key = this.getNotFoundCheckKey(fullname, registry);
    const value = await this.cacheAdapter.get(key);
    let { check, dueAt }: { check: number; dueAt: number } = value ? JSON.parse(value) : { check: 0, dueAt: 0 };
    const now = Date.now();
    // any other sync, or a check that an earlier outage left behind, does not change the pending check
    const isPendingCheck = upstreamNotFoundCheck === check && now >= dueAt;
    const isPendingCheckLost = !upstreamNotFoundCheck && now > dueAt + NOT_FOUND_CHECK_MAX_LATE;
    if (isPendingCheck && check === NOT_FOUND_CHECK_DELAYS.length) return;
    if (!check || isPendingCheck || isPendingCheckLost) {
      check = isPendingCheck ? check + 1 : 1;
      dueAt = now + NOT_FOUND_CHECK_DELAYS[check - 1];
      await this.cacheAdapter.set(key, JSON.stringify({ check, dueAt }), NOT_FOUND_CHECK_MAX_AGE);
    }
    const item: StalePackageItem = {
      fullname,
      registryId: registry.registryId,
      skipDependencies: !!skipDependencies,
      specificVersions,
      upstreamRev,
      upstreamRevRetries,
      upstreamHost: registry.host,
      upstreamNotFoundCheck: check,
    };
    await this.delayQueueAdapter.push(STALE_PACKAGE_QUEUE, item, dueAt - now);
    return { check, dueAt };
  }

  // the host of a registry can change, the responses of the old host say nothing about the new one
  private getNotFoundCheckKey(fullname: string, { registryId, host }: Registry) {
    return `CNPMCORE_NOT_FOUND_CHECK_${registryId}_${host}_${fullname}`;
  }

  private getManifestRevKey(fullname: string, { registryId, host }: Registry) {
    return `CNPMCORE_MANIFEST_REV_${registryId}_${host}_${fullname}`;
  }

  // rev of the manifest that was used last, or 0 when that was not lately
  // blocked: the registry returned 451 since
  private async getLastManifest(fullname: string, registry: Registry): Promise<{ rev: number; blocked: boolean }> {
    const value = await this.cacheAdapter.get(this.getManifestRevKey(fullname, registry));
    return value ? JSON.parse(value) : { rev: 0, blocked: false };
  }

  private async saveManifestRev(fullname: string, registry: Registry, rev: number, blocked = false) {
    // the retry of an older change can come after a newer change
    if (!(rev >= (await this.getLastManifest(fullname, registry)).rev)) return;
    const value = JSON.stringify({ rev, blocked });
    await this.cacheAdapter.set(this.getManifestRevKey(fullname, registry), value, MANIFEST_REV_MAX_AGE);
  }

  public async findTask(taskId: string) {
    return await this.taskService.findTask(taskId);
  }

  public async findTaskLog(task: Task) {
    return await this.taskService.findTaskLog(task);
  }

  public async findExecuteTask() {
    return (await this.taskService.findExecuteTask(TaskType.SyncPackage)) as CreateSyncPackageTask;
  }

  public get allowSyncDownloadData() {
    const config = this.config.cnpmcore;
    if (config.enableSyncDownloadData && config.syncDownloadDataSourceRegistry && config.syncDownloadDataMaxDate) {
      return true;
    }
    return false;
  }

  private async syncDownloadData(task: Task, pkg: Package) {
    if (!this.allowSyncDownloadData) {
      return;
    }

    const fullname = pkg.fullname;
    const start = '2011-01-01';
    const end = this.config.cnpmcore.syncDownloadDataMaxDate;
    const registry = this.config.cnpmcore.syncDownloadDataSourceRegistry;
    const remoteAuthToken = await this.registryManagerService.getAuthTokenByRegistryHost(registry);
    const logs: string[] = [];
    let downloads: { day: string; downloads: number }[];

    logs.push(
      `[${isoNow()}][DownloadData] 🚧🚧🚧🚧🚧 Syncing "${fullname}" download data "${start}:${end}" on ${registry} 🚧🚧🚧🚧🚧`,
    );
    const failEnd = '❌❌❌❌❌ 🚮 give up 🚮 ❌❌❌❌❌';
    try {
      const { data, status, res } = await this.npmRegistry.getDownloadRanges(registry, fullname, start, end, {
        remoteAuthToken,
      });
      downloads = data.downloads || [];
      logs.push(
        `[${isoNow()}][DownloadData] 🚧 HTTP [${status}] timing: ${JSON.stringify(res.timing)}, downloads: ${downloads.length}`,
      );
    } catch (err) {
      const status = err.status || 'unknown';
      logs.push(`[${isoNow()}][DownloadData] ❌ Get download data error: ${err}, status: ${status}`);
      logs.push(`[${isoNow()}][DownloadData] ${failEnd}`);
      await this.taskService.appendTaskLog(task, logs.join('\n'));
      return;
    }
    const datas = new Map<number, [string, number][]>();
    for (const item of downloads) {
      // {
      //   "day": "2021-09-21",
      //   "downloads": 45
      // },
      const day = item.day;
      const [year, month, date] = day.split('-');
      const yearMonth = Number.parseInt(`${year}${month}`);
      if (!datas.has(yearMonth)) {
        datas.set(yearMonth, []);
      }
      const counters = datas.get(yearMonth);
      // oxlint-disable-next-line typescript-eslint/no-non-null-assertion
      counters!.push([date, item.downloads]);
    }
    for (const [yearMonth, counters] of datas.entries()) {
      await this.packageVersionDownloadRepository.saveSyncDataByMonth(pkg.packageId, yearMonth, counters);
      logs.push(`[${isoNow()}][DownloadData] 🟢 ${yearMonth}: ${counters.length} days`);
    }
    logs.push(`[${isoNow()}][DownloadData] 🟢🟢🟢🟢🟢 ${registry}/${fullname} 🟢🟢🟢🟢🟢`);
    await this.taskService.appendTaskLog(task, logs.join('\n'));
  }

  private async syncUpstream(task: Task) {
    const registry = this.npmRegistry.registry;
    const fullname = task.targetName;
    const remoteAuthToken = await this.registryManagerService.getAuthTokenByRegistryHost(registry);
    let logs: string[] = [];
    let logId: string | undefined = '';
    logs.push(`[${isoNow()}][UP] 🚧🚧🚧🚧🚧 Waiting sync "${fullname}" task on ${registry} 🚧🚧🚧🚧🚧`);
    const failEnd = `❌❌❌❌❌ Sync ${registry}/${fullname} 🚮 give up 🚮 ❌❌❌❌❌`;
    try {
      const { specificVersions } = task.data as SyncPackageTaskOptions;
      const { data, status, res } = await this.npmRegistry.createSyncTask(fullname, {
        remoteAuthToken,
        specificVersions,
      });
      logs.push(
        `[${isoNow()}][UP] 🚧 HTTP [${status}] timing: ${JSON.stringify(res.timing)}, data: ${JSON.stringify(data)}`,
      );
      logId = data.logId;
    } catch (err) {
      const status = err.status || 'unknown';
      // 可能会抛出 AggregateError 异常
      // https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/AggregateError
      logs.push(
        `[${isoNow()}][UP] ❌ Sync ${fullname} fail, create sync task error: ${err}, status: ${status} ${err instanceof AggregateError ? util.inspect(err.errors) : ''}`,
      );
      logs.push(`[${isoNow()}][UP] ${failEnd}`);
      await this.taskService.appendTaskLog(task, logs.join('\n'));
      return;
    }
    if (!logId) {
      logs.push(`[${isoNow()}][UP] ❌ Sync ${fullname} fail, missing logId`);
      logs.push(`[${isoNow()}][UP] ${failEnd}`);
      await this.taskService.appendTaskLog(task, logs.join('\n'));
      return;
    }
    const startTime = Date.now();
    const maxTimeout = this.config.cnpmcore.sourceRegistrySyncTimeout;
    let logUrl = '';
    let syncError = '';
    let offset = 0;
    let useTime = Date.now() - startTime;
    while (useTime < maxTimeout) {
      // sleep 1s ~ 6s in random
      const delay = process.env.NODE_ENV === 'test' ? 100 : 1000 + Math.random() * 5000;
      await setTimeout(delay);
      try {
        const { data, status, url } = await this.npmRegistry.getSyncTask(fullname, logId, offset, { remoteAuthToken });
        useTime = Date.now() - startTime;
        logUrl = data?.logUrl ?? url;
        syncError = data?.error ?? '';
        const log = data?.log ?? '';
        offset += log.length;
        if (data?.syncDone) {
          // error
          if (syncError) {
            logs.push(`[${isoNow()}][UP] ❌ Sync ${fullname} fail [${useTime}ms], log: ${logUrl}, offset: ${offset}`);
            logs.push(`[${isoNow()}][UP] ❌ upstream error: ${syncError}`);
            logs.push(`[${isoNow()}][UP] ${failEnd}`);
          } else {
            logs.push(
              `[${isoNow()}][UP] 🎉 Sync ${fullname} success [${useTime}ms], log: ${logUrl}, offset: ${offset}`,
            );
            logs.push(`[${isoNow()}][UP] 🔗 ${registry}/${fullname}`);
          }
          await this.taskService.appendTaskLog(task, logs.join('\n'));
          return;
        }
        logs.push(`[${isoNow()}][UP] 🚧 HTTP [${status}] [${useTime}ms], offset: ${offset}`);
        await this.taskService.appendTaskLog(task, logs.join('\n'));
        logs = [];
      } catch (err) {
        useTime = Date.now() - startTime;
        const status = err.status || 'unknown';
        logs.push(`[${isoNow()}][UP] 🚧 HTTP [${status}] [${useTime}ms] error: ${err}`);
      }
    }
    // timeout
    logs.push(`[${isoNow()}][UP] ❌ Sync ${fullname} fail, timeout [${useTime}ms], log: ${logUrl}, offset: ${offset}`);
    if (syncError) {
      logs.push(`[${isoNow()}][UP] ❌ upstream error: ${syncError}`);
    }
    logs.push(`[${isoNow()}][UP] ${failEnd}`);
    await this.taskService.appendTaskLog(task, logs.join('\n'));
  }

  /**
   * Ask the upstream for all versions without waiting for them. It lacks some that are stored here, and a later
   * full sync would remove those if they were still missing there.
   */
  private async requestFullUpstreamSync(fullname: string) {
    const registry = this.npmRegistry.registry;
    const remoteAuthToken = await this.registryManagerService.getAuthTokenByRegistryHost(registry);
    const message = `Local versions of ${fullname} are missing on ${registry}, request a full sync there`;
    try {
      const { data, status } = await this.npmRegistry.createSyncTaskWithToken(fullname, { remoteAuthToken });
      return `[${isoNow()}][UP] ${data.logId ? '🚧' : '❌'} ${message}, HTTP [${status}], data: ${JSON.stringify(data)}`;
    } catch (err) {
      return `[${isoNow()}][UP] ❌ ${message}, error: ${err}`;
    }
  }

  private isRemovedInRemote(
    maintainers?: AuthorType[],
    time?: Record<string, string>,
    versions?: PackageManifestType['versions'],
  ) {
    // an unpublished package can still have maintainers, e.g. https://registry.npmjs.org/godxxx
    const hasVersions = !!versions && Object.keys(versions).length > 0;
    if (time?.unpublished && !hasVersions) {
      return true;
    }

    if (maintainers && maintainers.length > 0) {
      return false;
    }

    // unpublished
    // https://registry.npmjs.com/babel-plugin-autocss
    // {
    //   "_id": "babel-plugin-autocss",
    //   "name": "babel-plugin-autocss",
    //   "time": {
    //     "created": "2021-10-29T08:21:56.032Z",
    //     "0.0.1": "2021-10-29T08:21:56.206Z",
    //     "modified": "2022-01-14T12:34:23.941Z",
    //     "unpublished": {
    //       "time": "2022-01-14T12:34:23.941Z",
    //       "versions": [
    //         "0.0.1"
    //       ]
    //     }
    //   }
    // }
    if (time?.unpublished) {
      return true;
    }

    if (!versions) {
      return false;
    }

    // security holder
    // test/fixtures/registry.npmjs.org/security-holding-package.json
    // {
    //   "_id": "xxx",
    //   "_rev": "9-a740a77bcd978abeec47d2d027bf688c",
    //   "name": "xxx",
    //   "time": {
    //     "modified": "2017-11-28T00:45:24.162Z",
    //     "created": "2013-09-20T23:25:18.122Z",
    //     "0.0.0": "2013-09-20T23:25:20.242Z",
    //     "1.0.0": "2016-06-22T00:07:41.958Z",
    //     "0.0.1-security": "2016-12-15T01:03:58.663Z",
    //     "unpublished": {
    //       "time": "2017-11-28T00:45:24.163Z",
    //       "versions": []
    //     }
    //   },
    //   "_attachments": {}
    // }
    let isSecurityHolder = true;
    for (const versionInfo of Object.entries(versions)) {
      const [v, info] = versionInfo;
      // >=0.0.1-security <0.0.2-0
      const isSecurityVersion = semver.satisfies(v, '^0.0.1-security');
      const isNpmUser = info?._npmUser?.name === 'npm';
      if (!isSecurityVersion || !isNpmUser) {
        isSecurityHolder = false;
        break;
      }
    }

    return isSecurityHolder;
  }

  // sync deleted package, deps on the syncDeleteMode
  // - ignore: do nothing, just finish the task
  // - delete: remove the package from local registry
  // - block: block the package, update the manifest.block, instead of delete versions
  // 根据 syncDeleteMode 配置，处理删包场景
  // - ignore: 不做任何处理，直接结束任务
  // - delete: 删除包数据，包括 manifest 存储
  // - block: 软删除 将包标记为 block，用户无法直接使用
  private async syncDeletePkg({ task, pkg, logUrl, url, logs, data }: syncDeletePkgOptions) {
    const fullname = task.targetName;
    const failEnd = `❌❌❌❌❌ ${url || fullname} ❌❌❌❌❌`;
    const syncDeleteMode: SyncDeleteMode = this.config.cnpmcore.syncDeleteMode;
    const dataString = data.toString().substring(0, 1024);
    logs.push(
      `[${isoNow()}] 🟢 Package "${fullname}" was removed in remote registry, response data: ${dataString}, config.syncDeleteMode = ${syncDeleteMode}`,
    );

    // pkg not exists in local registry
    if (!pkg) {
      task.error = `Package not exists, response data: ${dataString}`;
      logs.push(`[${isoNow()}] ❌ ${task.error}, log: ${logUrl}`);
      logs.push(`[${isoNow()}] ${failEnd}`);
      await this.taskService.finishTask(task, TaskState.Fail, logs.join('\n'));
      this.logger.info(
        '[PackageSyncerService.executeTask:fail-404] taskId: %s, targetName: %s, %s',
        task.taskId,
        task.targetName,
        task.error,
      );
      return;
    }

    if (syncDeleteMode === SyncDeleteMode.ignore) {
      // ignore deleted package
      logs.push(`[${isoNow()}] 🟢 Skip remove since config.syncDeleteMode = ignore`);
    } else if (syncDeleteMode === SyncDeleteMode.block) {
      // block deleted package
      await this.packageManagerService.blockPackage(pkg, 'Removed in remote registry');
      logs.push(`[${isoNow()}] 🟢 Block the package since config.syncDeleteMode = block`);
    } else if (syncDeleteMode === SyncDeleteMode.delete) {
      // delete package
      const removed = await this.packageManagerService.unpublishPackage(pkg);
      logs.push(
        `[${isoNow()}] 🟢 Delete the package since config.syncDeleteMode = delete, removed ${removed} versions`,
      );
    }

    // clear the error of an earlier attempt
    task.error = '';
    // update log
    logs.push(`[${isoNow()}] 📝 Log URL: ${logUrl}`);
    logs.push(`[${isoNow()}] 🔗 ${url}`);
    await this.taskService.finishTask(task, TaskState.Success, logs.join('\n'));
    this.logger.info(
      '[PackageSyncerService.executeTask:remove-package] taskId: %s, targetName: %s',
      task.taskId,
      task.targetName,
    );
  }

  // 初始化对应的 Registry
  // 1. 优先从 pkg.registryId 获取 (registryId 一经设置 不应改变)
  // 1. 其次从 task.data.registryId (创建单包同步任务时传入)
  // 2. 接着根据 scope 进行计算 (作为子包依赖同步时候，无 registryId)
  // 3. 最后返回 default registryId (可能 default registry 也不存在)
  public async initSpecRegistry(task: Task, pkg: Package | null = null, scope?: string): Promise<Registry> {
    const registryId = pkg?.registryId || (task.data as SyncPackageTaskOptions).registryId;
    let targetHost: string = this.config.cnpmcore.sourceRegistry;
    let registry: Registry | null = null;

    // 当前任务作为 deps 引入时，不会配置 registryId
    // 历史 Task 可能没有配置 registryId
    if (registryId) {
      registry = await this.registryManagerService.findByRegistryId(registryId);
    } else if (scope) {
      const scopeModel = await this.scopeManagerService.findByName(scope);
      if (scopeModel?.registryId) {
        registry = await this.registryManagerService.findByRegistryId(scopeModel?.registryId);
      }
    }

    // 采用默认的 registry
    if (!registry) {
      registry = await this.registryManagerService.ensureDefaultRegistry();
    }

    // 更新 targetHost 地址
    // defaultRegistry 可能还未创建
    if (registry.host) {
      targetHost = registry.host;
    }
    this.npmRegistry.setRegistryHost(targetHost);
    return registry;
  }

  // 由于 cnpmcore 将 version 和 tag 作为两个独立的 changes 事件分发
  // 普通版本发布时，短时间内会有两条相同 task 进行同步
  // 尽量保证读取和写入都需保证任务幂等，需要确保 changes 在同步任务完成后再触发
  // 通过 DB 唯一索引来保证任务幂等，插入失败不影响 pkg.manifests 更新
  // 通过 eventBus.cork/uncork 来暂缓事件触发
  @Pointcut(EventCorkAdvice)
  public async executeTask(task: Task) {
    const fullname = task.targetName;
    const [scope, name] = getScopeAndName(fullname);
    const {
      tips,
      skipDependencies: originSkipDependencies,
      syncDownloadData,
      forceSyncHistory,
      specificVersions,
    } = task.data as SyncPackageTaskOptions;
    let pkg = await this.packageRepository.findPackage(scope, name);
    const registry = await this.initSpecRegistry(task, pkg, scope);
    const { upstreamHost } = task.data as SyncPackageTaskOptions;
    if (upstreamHost && upstreamHost !== registry.host) {
      // the host of the registry was changed since, so this is a normal sync of the new host
      Object.assign(task.data as SyncPackageTaskOptions, {
        upstreamRev: undefined,
        upstreamRevRetries: undefined,
        upstreamDeleted: undefined,
        upstreamHost: undefined,
        upstreamNotFoundCheck: undefined,
      });
    }
    const registryHost = this.npmRegistry.registry;
    const remoteAuthToken = registry.authToken;
    let logs: string[] = [];
    if (tips) {
      logs.push(`[${isoNow()}] 👉👉👉👉👉 Tips: ${tips} 👈👈👈👈👈`);
    }

    const taskQueueLength = await this.taskService.getTaskQueueLength(task.type);
    const taskQueueHighWaterSize = this.config.cnpmcore.taskQueueHighWaterSize;
    const taskQueueInHighWaterState = taskQueueLength >= taskQueueHighWaterSize;
    const skipDependencies = taskQueueInHighWaterState ? true : !!originSkipDependencies;
    const upstreamFirst =
      this.config.cnpmcore.sourceRegistryIsCNpm &&
      this.config.cnpmcore.syncUpstreamFirst &&
      registry.name === PresetRegistryName.default;
    const syncUpstream = upstreamFirst && !taskQueueInHighWaterState;
    // This upstream is asked for selected versions only, so it can lack others that still exist in its source.
    // A task for selected versions removes nothing just because it is missing there. A full sync does that.
    const keepMissingVersions = upstreamFirst && !!specificVersions;
    const logUrl = `${this.config.cnpmcore.registry}/-/package/${fullname}/syncs/${task.taskId}/log`;
    this.logger.info(
      '[PackageSyncerService.executeTask:start] taskId: %s, targetName: %s, attempts: %s, taskQueue: %s/%s, syncUpstream: %s, log: %s',
      task.taskId,
      task.targetName,
      task.attempts,
      taskQueueLength,
      taskQueueHighWaterSize,
      syncUpstream,
      logUrl,
    );
    logs.push(
      `[${isoNow()}] 🚧🚧🚧🚧🚧 Syncing from ${registryHost}/${fullname}, \
skipDependencies: ${skipDependencies}, syncUpstream: ${syncUpstream}, syncDownloadData: ${!!syncDownloadData}, \
forceSyncHistory: ${!!forceSyncHistory}, attempts: ${task.attempts}, worker: "${os.hostname()}/${process.pid}", \
taskQueue: ${taskQueueLength}/${taskQueueHighWaterSize} 🚧🚧🚧🚧🚧`,
    );
    if (specificVersions) {
      logs.push(`[${isoNow()}] 👉 syncing specific versions: ${specificVersions.join(' | ')} 👈`);
    }
    logs.push(`[${isoNow()}] 🚧 log: ${logUrl}`);

    // a private package without registryId was published before registries existed, only an admin can set its registry
    const isPrivateWithoutRegistry =
      pkg?.isPrivate && !pkg.registryId && !(task.data as SyncPackageTaskOptions).registryId;
    if (registry.name === PresetRegistryName.self || isPrivateWithoutRegistry) {
      logs.push(`[${isoNow()}] ❌❌❌❌❌ ${fullname} has been published to the self registry, skip sync ❌❌❌❌❌`);
      await this.taskService.finishTask(task, TaskState.Fail, logs.join('\n'));
      this.logger.info(
        '[PackageSyncerService.executeTask:fail] taskId: %s, targetName: %s, invalid registryId',
        task.taskId,
        task.targetName,
      );
      return;
    }

    if (pkg && pkg.registryId !== registry.registryId) {
      if (pkg.registryId) {
        logs.push(
          `[${isoNow()}] ❌❌❌❌❌ ${fullname} registry is ${pkg.registryId} not belong to ${registry.registryId}, skip sync ❌❌❌❌❌`,
        );
        await this.taskService.finishTask(task, TaskState.Fail, logs.join('\n'));
        this.logger.info(
          '[PackageSyncerService.executeTask:fail] taskId: %s, targetName: %s, invalid registryId',
          task.taskId,
          task.targetName,
        );
        return;
      }
      // 多同步源之前没有 registryId
      // publish() 版本不变时，不会更新 registryId
      // 在同步前，进行更新操作
      pkg.registryId = registry.registryId;
      await this.packageRepository.savePackage(pkg);
    }

    if (syncDownloadData && pkg) {
      await this.syncDownloadData(task, pkg);
      logs.push(`[${isoNow()}] 🟢 log: ${logUrl}`);
      logs.push(`[${isoNow()}] 🟢🟢🟢🟢🟢 Sync "${fullname}" download data success 🟢🟢🟢🟢🟢`);
      await this.taskService.finishTask(task, TaskState.Success, logs.join('\n'));
      this.logger.info(
        '[PackageSyncerService.executeTask:success] taskId: %s, targetName: %s',
        task.taskId,
        task.targetName,
      );
      return;
    }

    if (syncUpstream) {
      await this.taskService.appendTaskLog(task, logs.join('\n'));
      logs = [];
      // create sync task on sourceRegistry and skipDependencies = true
      await this.syncUpstream(task);
    }

    if (this.config.cnpmcore.syncPackageBlockList.includes(fullname)) {
      task.error = `stop sync by block list: ${JSON.stringify(this.config.cnpmcore.syncPackageBlockList)}`;
      logs.push(`[${isoNow()}] ❌ ${task.error}, log: ${logUrl}`);
      logs.push(`[${isoNow()}] ❌❌❌❌❌ ${fullname} ❌❌❌❌❌`);
      await this.taskService.finishTask(task, TaskState.Fail, logs.join('\n'));
      this.logger.info(
        '[PackageSyncerService.executeTask:fail-block-list] taskId: %s, targetName: %s, %s',
        task.taskId,
        task.targetName,
        task.error,
      );
      return;
    }

    if (await this.packageVersionFileService.isPackageBlockedToSync(scope, name)) {
      task.error = `stop sync by block list, see ${UNPKG_WHITE_LIST_URL}`;
      logs.push(`[${isoNow()}] ❌ ${task.error}, log: ${logUrl}`);
      logs.push(`[${isoNow()}] ❌❌❌❌❌ ${fullname} ❌❌❌❌❌`);
      await this.taskService.finishTask(task, TaskState.Fail, logs.join('\n'));
      this.logger.info(
        '[PackageSyncerService.executeTask:fail-package-blocked-to-sync] taskId: %s, targetName: %s, %s',
        task.taskId,
        task.targetName,
        task.error,
      );
      return;
    }

    let registryFetchResult: RegistryResponse<Buffer>;
    try {
      registryFetchResult = await this.npmRegistry.getFullManifestsBuffer(fullname, {
        remoteAuthToken,
      });
    } catch (err) {
      const status = err.status || 'unknown';
      task.error = `request manifests error: ${err}, status: ${status}`;
      logs.push(`[${isoNow()}] ❌ Synced ${fullname} fail, ${task.error}, log: ${logUrl}`);
      logs.push(`[${isoNow()}] ❌❌❌❌❌ ${fullname} ❌❌❌❌❌`);
      this.logger.info(
        '[PackageSyncerService.executeTask:fail-request-error] taskId: %s, targetName: %s, %s',
        task.taskId,
        task.targetName,
        task.error,
      );
      await this.taskService.retryTask(task, logs.join('\n'));
      return;
    }

    const { url: remoteUrl, data: remoteData, headers, res, status } = registryFetchResult;
    if (status >= 500) {
      // GET https://registry.npmjs.org/%40modern-js%2Fstyle-compiler?t=1683348626499&cache=0, status: 522
      // registry will response status 522 and data will be null
      // > TypeError: Cannot read properties of null (reading 'readme')
      task.error = `request manifests response error, status: ${status}, data size: ${remoteData.length}, \
data sample: ${remoteData.subarray(0, 200).toString()}`;
      logs.push(`[${isoNow()}] ❌ response headers: ${JSON.stringify(headers)}`);
      logs.push(`[${isoNow()}] ❌ Synced ${fullname} fail, ${task.error}, log: ${logUrl}`);
      logs.push(`[${isoNow()}] ❌❌❌❌❌ ${fullname} ❌❌❌❌❌`);
      this.logger.info(
        '[PackageSyncerService.executeTask:fail-request-error] taskId: %s, targetName: %s, %s',
        task.taskId,
        task.targetName,
        task.error,
      );
      await this.taskService.retryTask(task, logs.join('\n'));
      return;
    }

    if (status === 200) {
      await this.cacheAdapter.delete(this.getNotFoundCheckKey(fullname, registry));
    }

    // the registry has not caught up with its changes stream yet, sync again later
    const { upstreamRev, upstreamRevRetries, upstreamDeleted, upstreamNotFoundCheck } =
      task.data as SyncPackageTaskOptions;
    let manifestRev = getRevNumber(getManifestValue(remoteData, ['_rev']));
    if (!manifestRev && upstreamRev && getManifestValue(remoteData, ['time', 'unpublished'])) {
      // the document of an unpublished package can be without _rev
      manifestRev = getRevNumber(upstreamRev);
    }
    // another task may have read a newer manifest already
    const { rev: lastManifestRev, blocked } = await this.getLastManifest(fullname, registry);
    // the retry of an older change must not bring back a package that the registry blocked since
    const isBlocked = blocked && manifestRev === lastManifestRev && !!(upstreamRevRetries || upstreamNotFoundCheck);
    const isOlderThanLast = isBlocked || manifestRev < lastManifestRev;
    if (isOlderThanLast || manifestRev < getRevNumber(upstreamRev)) {
      const reason = isBlocked
        ? `Upstream has blocked rev ${lastManifestRev}`
        : `Upstream has not reached rev ${isOlderThanLast ? lastManifestRev : upstreamRev}`;
      const delay = await this._retryStaleTaskLater(task, reason, logs);
      if (delay || isOlderThanLast) {
        // an old manifest can remove a new version or bring back a removed one, so only use it after the last retry,
        // and never when a newer one was used already
        task.error = reason;
        logs.push(`[${isoNow()}] ❌ Synced ${fullname} fail, ${task.error}, log: ${logUrl}`);
        logs.push(`[${isoNow()}] ❌❌❌❌❌ ${fullname} ❌❌❌❌❌`);
        this.logger.info(
          '[PackageSyncerService.executeTask:fail-old-manifest] taskId: %s, targetName: %s, %s',
          task.taskId,
          task.targetName,
          task.error,
        );
        await this.taskService.finishTask(task, TaskState.Fail, logs.join('\n'));
        return;
      }
    }

    if (status === 404) {
      const { syncDeleteMode } = this.config.cnpmcore;
      const syncDeleteOnNotFound = this.config.cnpmcore.syncDeleteOnNotFound && !keepMissingVersions;
      let nextCheck: { check: number; dueAt: number } | undefined;
      // the package was published again when a newer manifest was used since
      if (upstreamDeleted && !(lastManifestRev > getRevNumber(upstreamRev))) {
        await this.saveManifestRev(fullname, registry, getRevNumber(upstreamRev));
      } else {
        const canRemove =
          syncDeleteOnNotFound &&
          syncDeleteMode !== SyncDeleteMode.ignore &&
          (await this.packageVersionRepository.findAllVersions(scope, name)).length > 0;
        if (canRemove) {
          nextCheck = await this.checkMissingPackageLater(fullname, registry, task.data as SyncPackageTaskOptions);
        }
        // the next check can be hours away, then a change needs its own retries
        const isLateCheck = !upstreamNotFoundCheck && !!nextCheck && nextCheck.check > 1;
        if (!canRemove || isLateCheck) {
          await this._retryStaleTaskLater(task, `Upstream has not reached rev ${upstreamRev}`, logs);
        }
      }
      // treat 404 as removed in remote registry, process by syncDeleteMode
      // https://github.com/cnpm/cnpmcore/issues/1115
      if (syncDeleteOnNotFound && !nextCheck) {
        await this.syncDeletePkg({ task, pkg, logs, logUrl, url: remoteUrl, data: remoteData });
        return;
      }
      if (keepMissingVersions && syncUpstream && pkg) {
        logs.push(await this.requestFullUpstreamSync(fullname));
      }
      // ignore 404 status
      // https://github.com/cnpm/cnpmcore/issues/739
      task.error = `Package not found, status 404, data size: ${remoteData.length}, data sample: ${remoteData.subarray(0, 200).toString()}`;
      logs.push(`[${isoNow()}] ❌ ${task.error}, log: ${logUrl}`);
      if (nextCheck) {
        const minutes = Math.max(1, Math.ceil((nextCheck.dueAt - Date.now()) / 60_000));
        logs.push(
          `[${isoNow()}] ⏳ Keep the package until it is missing for 24 hours, will check again in ${minutes} minutes`,
        );
      }
      logs.push(`[${isoNow()}] ❌ Synced ${fullname} fail, ${task.error}, log: ${logUrl}`);
      logs.push(`[${isoNow()}] ❌❌❌❌❌ ${fullname} ❌❌❌❌❌`);
      this.logger.info(
        '[PackageSyncerService.executeTask:fail-request-error] taskId: %s, targetName: %s, %s',
        task.taskId,
        task.targetName,
        task.error,
      );
      await this.taskService.finishTask(task, TaskState.Fail, logs.join('\n'));
      return;
    }
    // deleted or blocked
    if (status === 451) {
      const blockedRev = Math.max(getRevNumber(upstreamRev) || 0, lastManifestRev);
      await this.saveManifestRev(fullname, registry, blockedRev, true);
      await this.syncDeletePkg({ task, pkg, logs, logUrl, url: remoteUrl, data: remoteData });
      return;
    }
    if (status === 200) {
      await this.saveManifestRev(fullname, registry, manifestRev);
    }

    logs.push(`[${isoNow()}] HTTP [${status}] body size: ${remoteData.length}, timing: ${JSON.stringify(res.timing)}`);

    // The packument path does not support version selection yet. Keep selected
    // tasks on the JSON path so unrelated history cannot block their sync.
    const packumentEnabled =
      this.config.cnpmcore.experimental.syncPackageWithPackument && !this.config.cnpmcore.strictSyncSpecivicVersion;
    if (packumentEnabled && !specificVersions) {
      await this.syncPackageWithPackument({ task, remoteData, pkg, registry, logUrl, remoteUrl, logs });
      return;
    }

    const startTime = Date.now();
    let data: PackageManifestType;
    try {
      // @ts-expect-error JSON.parse accepts Buffer in Node.js, though TypeScript types don't reflect this
      data = JSON.parse(remoteData);
    } catch (err) {
      task.error = `parse manifest error: ${err}, data: ${remoteData.toString().substring(0, 1024)}`;
      logs.push(`[${isoNow()}] ❌ ${task.error}, log: ${logUrl}`);
      logs.push(`[${isoNow()}] ❌❌❌❌❌ ${fullname} ❌❌❌❌❌`);
      this.logger.info(
        '[PackageSyncerService.executeTask:fail-parse-manifest] taskId: %s, targetName: %s, %s',
        task.taskId,
        task.targetName,
        task.error,
      );
      await this.taskService.finishTask(task, TaskState.Fail, logs.join('\n'));
      return;
    }
    const useTime = Date.now() - startTime;
    logs.push(`[${isoNow()}] 📖 Manifest parse use ${useTime}ms`);
    let readme = data.readme || '';
    if (typeof readme !== 'string') {
      readme = JSON.stringify(readme);
    }
    // "time": {
    //   "created": "2021-03-27T12:30:23.891Z",
    //   "0.0.2": "2021-03-27T12:30:24.349Z",
    //   "modified": "2021-12-08T14:59:57.264Z",
    const timeMap = (data.time ?? {}) as unknown as Record<string, string>;
    const failEnd = `❌❌❌❌❌ ${remoteUrl || fullname} ❌❌❌❌❌`;

    if (this.isRemovedInRemote(data.maintainers, timeMap, data.versions)) {
      await this.syncDeletePkg({ task, pkg, logs, logUrl, url: remoteUrl, data: remoteData });
      return;
    }

    const versionMap = (data.versions || {}) as Record<string, PackageJSONType>;
    const distTags = data['dist-tags'] || {};

    // show latest information
    if (distTags.latest) {
      logs.push(
        `[${isoNow()}] 📖 ${fullname} latest version: ${distTags.latest}, published time: ${timeMap[distTags.latest]}`,
      );
    }

    // 1. save maintainers
    // maintainers: [
    //   { name: 'foo', email: 'foo@gmail.com' },
    //   { name: 'bar', email: 'bar.laster.11@gmail.com' }
    // ],
    let maintainers = data.maintainers;
    const maintainersMap: Record<string, AuthorType> = {};
    const users: User[] = [];
    let changedUserCount = 0;
    if (!Array.isArray(maintainers) || maintainers.length === 0) {
      // https://r.cnpmjs.org/webpack.js.org/sync/log/61dbc7c8ff747911a5701068
      // https://registry.npmjs.org/webpack.js.org
      // security holding package will not contains maintainers, auto set npm and npm@npmjs.com to maintainer
      // "description": "security holding package",
      // "repository": "npm/security-holder"
      if (data.description === 'security holding package' || data.repository === 'npm/security-holder') {
        data.maintainers = [{ name: 'npm', email: 'npm@npmjs.com' }];
        maintainers = data.maintainers;
      } else {
        // try to use latest tag version's maintainers instead
        const latestPackageVersion = distTags.latest ? versionMap[distTags.latest] : undefined;
        if (
          latestPackageVersion &&
          Array.isArray(latestPackageVersion.maintainers) &&
          latestPackageVersion.maintainers.length > 0
        ) {
          maintainers = latestPackageVersion.maintainers as AuthorType[];
          logs.push(`[${isoNow()}] 📖 Use the latest version(${latestPackageVersion.version}) maintainers instead`);
        } else if (latestPackageVersion?._npmUser?.name && latestPackageVersion._npmUser.email) {
          // Fallback to _npmUser for OIDC-published packages (e.g., via GitHub Actions)
          // These packages have empty maintainers but include _npmUser with publisher info
          // https://github.com/cnpm/cnpm/pull/489
          maintainers = [{ name: latestPackageVersion._npmUser.name, email: latestPackageVersion._npmUser.email }];
          logs.push(
            `[${isoNow()}] 📖 Use _npmUser from version ${latestPackageVersion.version} as maintainer (${latestPackageVersion._npmUser.name})`,
          );
        }
      }
    }

    if (Array.isArray(maintainers) && maintainers.length > 0) {
      logs.push(`[${isoNow()}] 🚧 Syncing maintainers: ${JSON.stringify(maintainers)}`);
      for (const maintainer of maintainers) {
        if (maintainer.name && maintainer.email) {
          maintainersMap[maintainer.name] = maintainer;
          const { changed, user } = await this.userService.saveUser(
            maintainer.name,
            maintainer.email,
            registry.userPrefix,
          );
          users.push(user);
          if (changed) {
            changedUserCount++;
            logs.push(
              `[${isoNow()}] 🟢 [${changedUserCount}] Synced ${maintainer.name} => ${user.name}(${user.userId})`,
            );
          }
        }
      }
    }

    if (users.length === 0) {
      // check unpublished
      // https://r.cnpmjs.org/-/package/babel-plugin-autocss/syncs/61e4be46c7cbfac94d2ec597/log
      // {
      //   "name": "babel-plugin-autocss",
      //   "time": {
      //     "created": "2021-10-29T08:21:56.032Z",
      //     "0.0.1": "2021-10-29T08:21:56.206Z",
      //     "modified": "2022-01-14T12:34:23.941Z",
      //     "unpublished": {
      //       "time": "2022-01-14T12:34:23.941Z",
      //       "versions": [
      //         "0.0.1"
      //       ]
      //     }
      //   }
      // }

      // invalid maintainers, sync fail
      task.error = `invalid maintainers: ${JSON.stringify(maintainers)}`;
      logs.push(`[${isoNow()}] ❌ ${task.error}, log: ${logUrl}`);
      logs.push(`[${isoNow()}] ${failEnd}`);
      this.logger.info(
        '[PackageSyncerService.executeTask:fail-invalid-maintainers] taskId: %s, targetName: %s, %s',
        task.taskId,
        task.targetName,
        task.error,
      );
      await this.taskService.finishTask(task, TaskState.Fail, logs.join('\n'));
      return;
    }

    let lastErrorMessage = '';
    const dependenciesSet = new Set<string>();
    const { data: existsData } = await this.packageManagerService.listPackageFullManifests(scope, name);
    const { data: abbreviatedManifests } = await this.packageManagerService.listPackageAbbreviatedManifests(
      scope,
      name,
    );
    const existsVersionMap = existsData?.versions ?? {};
    const existsVersionCount = Object.keys(existsVersionMap).length;
    const abbreviatedVersionMap = abbreviatedManifests?.versions ?? {};
    // Like a packument sync, compare with the stored versions: a blocked one is not in the manifests.
    const existsVersions = packumentEnabled
      ? await this.packageVersionRepository.findAllVersions(scope, name)
      : Object.keys(existsVersionMap);
    const missingVersions = existsVersions.filter((version) => !(version in versionMap));
    if (keepMissingVersions && syncUpstream && missingVersions.length > 0) {
      logs.push(await this.requestFullUpstreamSync(fullname));
    }
    // 2. save versions
    if (
      specificVersions &&
      distTags.latest &&
      !this.config.cnpmcore.strictSyncSpecivicVersion &&
      !specificVersions.includes(distTags.latest)
    ) {
      logs.push(`[${isoNow()}] 📦 Add latest tag version "${fullname}: ${distTags.latest}"`);
      specificVersions.push(distTags.latest);
    }
    // Get the list of versions to sync this time
    const versions = Object.values<PackageJSONType>(versionMap).filter((item) => {
      if (typeof item?.version !== 'string' || !semver.valid(item.version)) {
        logs.push(`[${isoNow()}] 🚧 Skip invalid upstream version`);
        return false;
      }
      return !specificVersions || specificVersions.includes(item.version);
    });
    // 全量同步时跳过排序
    const sortedAvailableVersions = specificVersions ? versions.map((item) => item.version).sort(semver.rcompare) : [];
    // 在strictSyncSpecivicVersion模式下（不同步latest）且所有传入的version均不可用
    if (specificVersions && sortedAvailableVersions.length === 0) {
      logs.push(`[${isoNow()}] ❌ `);
      task.error = 'There is no available specific versions, stop task.';
      logs.push(`[${isoNow()}]  ${task.error}, log: ${logUrl}`);
      logs.push(`[${isoNow()}] ❌❌❌❌❌ ${fullname} ❌❌❌❌❌`);
      this.logger.info(
        '[PackageSyncerService.executeTask:fail-empty-list] taskId: %s, targetName: %s, %s',
        task.taskId,
        task.targetName,
        task.error,
      );
      await this.taskService.finishTask(task, TaskState.Fail, logs.join('\n'));
      return;
    }
    if (specificVersions) {
      // specific versions may not in manifest.
      const notAvailableVersionList = specificVersions.filter((i) => !sortedAvailableVersions.includes(i));
      logs.push(`[${isoNow()}] 🚧 Syncing specific versions: ${sortedAvailableVersions.join(' | ')}`);
      if (notAvailableVersionList.length > 0) {
        logs.push(`🚧 Some specific versions are not available: 👉 ${notAvailableVersionList.join(' | ')} 👈`);
      }
    } else {
      logs.push(`[${isoNow()}] 🚧 Syncing versions ${existsVersionCount} => ${versions.length}`);
    }

    const updateVersions: string[] = [];
    const differentMetas: [PackageJSONType, Partial<PackageJSONType>][] = [];
    let syncIndex = 0;
    let largeVersionCount = 0;
    for (const item of versions) {
      const version = item.version;

      // version block (incl. dependency-isolation buffer): skip re-syncing a blocked version so a
      // re-sync can't resurrect it into the manifest. removing the block (or buffer release) brings
      // it back via the normal refresh path.
      if (pkg && this.config.cnpmcore.enableBlockPackageVersion) {
        const versionBlock = await this.packageVersionBlockRepository.findPackageVersionBlockExact(
          pkg.packageId,
          version,
        );
        if (versionBlock) {
          logs.push(`[${isoNow()}] ⚠️ Skip blocked version ${version}: ${versionBlock.reason}`);
          continue;
        }
      }

      let existsItem: (typeof existsVersionMap)[string] | undefined = existsVersionMap[version];
      let existsAbbreviatedItem: (typeof abbreviatedVersionMap)[string] | undefined = abbreviatedVersionMap[version];
      const shouldDeleteReadme = !!(existsItem && 'readme' in existsItem);
      if (pkg) {
        if (existsItem && !existsAbbreviatedItem) {
          // check item on AbbreviatedManifests
          updateVersions.push(version);
          logs.push(
            `[${isoNow()}] 🐛 Remote version ${version} not exists on local abbreviated manifests, need to refresh`,
          );
        }

        if (existsItem && forceSyncHistory === true) {
          const pkgVer = await this.packageRepository.findPackageVersion(pkg.packageId, version);
          if (pkgVer) {
            logs.push(`[${isoNow()}] 🚧 [${syncIndex}] Remove version ${version} for force sync history`);
            await this.packageManagerService.removePackageVersion(pkg, pkgVer, true, true);
            existsItem = undefined;
            existsAbbreviatedItem = undefined;
            existsVersionMap[version] = undefined;
            abbreviatedVersionMap[version] = undefined;
          }
        }
      }

      if (existsItem) {
        // check metaDataKeys, if different value, override exists one
        // https://github.com/cnpm/cnpmjs.org/issues/1667
        // need libc field https://github.com/cnpm/cnpmcore/issues/187
        // fix _npmUser field since https://github.com/cnpm/cnpmcore/issues/553
        const metaDataKeys = [
          'peerDependenciesMeta',
          'os',
          'cpu',
          'libc',
          'workspaces',
          'hasInstallScript',
          'deprecated',
          '_npmUser',
          'funding',
          // https://github.com/cnpm/cnpmcore/issues/689
          'acceptDependencies',
        ];
        const ignoreInAbbreviated = new Set(['_npmUser']);
        const diffMeta: Partial<PackageJSONType> = {};
        for (const key of metaDataKeys) {
          let remoteItemValue = item[key];
          // make sure hasInstallScript exists
          if (key === 'hasInstallScript' && remoteItemValue === undefined && detectInstallScript(item)) {
            remoteItemValue = true;
          }
          if (!isEqual(remoteItemValue, existsItem[key])) {
            diffMeta[key] = remoteItemValue;
          } else if (
            !ignoreInAbbreviated.has(key) &&
            existsAbbreviatedItem &&
            !isEqual(remoteItemValue, (existsAbbreviatedItem as Record<string, unknown>)[key])
          ) {
            // should diff exists abbreviated item too
            diffMeta[key] = remoteItemValue;
          }
        }
        // should delete readme
        if (shouldDeleteReadme) {
          diffMeta.readme = undefined;
        }
        if (!isEmpty(diffMeta)) {
          // Differences found, need to sync the changed metadata
          differentMetas.push([existsItem, diffMeta]);
        }

        // Skip versions that have already been synced
        // Avoid duplicate syncing
        continue;
      }

      // New version found, start syncing
      syncIndex++;
      const description = item.description;
      // "dist": {
      //   "shasum": "943e0ec03df00ebeb6273a5b94b916ba54b47581",
      //   "tarball": "https://registry.npmjs.org/foo/-/foo-1.0.0.tgz"
      // },
      const dist = item.dist;
      const tarball = dist?.tarball;
      if (!tarball) {
        lastErrorMessage = `missing tarball, dist: ${JSON.stringify(dist)}`;
        logs.push(`[${isoNow()}] ❌ [${syncIndex}] Synced version ${version} fail, ${lastErrorMessage}`);
        await this.taskService.appendTaskLog(task, logs.join('\n'));
        logs = [];
        continue;
      }
      const size = dist.size;
      const unpackedSize = dist.unpackedSize;
      const exceededSizeLimits = getPackageVersionSizeLimitsExceeded(
        dist,
        this.config.cnpmcore.largePackageVersionSize,
        this.config.cnpmcore.largePackageVersionUnpackedSize,
      );
      if (exceededSizeLimits.length > 0) {
        const exceededSizeLimitsMessage = formatPackageVersionSizeLimitsExceeded(exceededSizeLimits);
        const allowed = await this.packageVersionFileService.isLargePackageVersionAllowed(scope, name, version);
        const whiteListVersion = this.packageVersionFileService.unpkgWhiteListVersion;
        if (!allowed) {
          largeVersionCount++;
          if (largeVersionCount > this.config.cnpmcore.largePackageVersionBlockThreshold) {
            task.error = `Synced version ${version} fail, too many large versions (${largeVersionCount}), large package version ${exceededSizeLimitsMessage}, see ${UNPKG_WHITE_LIST_URL}, white list version: ${whiteListVersion}`;
            logs.push(`[${isoNow()}] ❌ ${task.error}, log: ${logUrl}`);
            logs.push(`[${isoNow()}] ❌❌❌❌❌ ${fullname} ❌❌❌❌❌`);
            await this.taskService.finishTask(task, TaskState.Fail, logs.join('\n'));
            this.logger.info(
              '[PackageSyncerService.executeTask:fail-large-package-version-size] taskId: %s, targetName: %s, %s',
              task.taskId,
              task.targetName,
              task.error,
            );
            return;
          }
          lastErrorMessage = `large package version ${exceededSizeLimitsMessage}, see ${UNPKG_WHITE_LIST_URL}, white list version: ${whiteListVersion}`;
          logs.push(`[${isoNow()}] ⚠️ [${syncIndex}] Synced version ${version} skipped, ${lastErrorMessage}`);
          await this.taskService.appendTaskLog(task, logs.join('\n'));
          logs = [];
          continue;
        }
        logs.push(
          `[${isoNow()}] 🚧 [${syncIndex}] Synced version ${version} ${formatPackageVersionSizesExceeded(exceededSizeLimits)} too large, it is allowed to sync by unpkg white list, white list version: ${whiteListVersion}`,
        );
      }
      const publishTimeISO = timeMap[version];
      const publishTime = publishTimeISO ? new Date(publishTimeISO) : new Date();
      const delay = Date.now() - publishTime.getTime();
      logs.push(
        `[${isoNow()}] 🚧 [${syncIndex}] Syncing version ${version}, delay: ${delay}ms [${publishTimeISO}], tarball: ${tarball}, size: ${size}, unpacked size: ${unpackedSize}`,
      );
      let localFile: string;
      try {
        const { tmpfile, headers, timing } = await downloadToTempfile(this.httpClient, this.config.dataDir, tarball, {
          remoteAuthToken,
        });
        localFile = tmpfile;
        logs.push(
          `[${isoNow()}] 🚧 [${syncIndex}] HTTP content-length: ${headers['content-length']}, timing: ${JSON.stringify(timing)} => ${localFile}`,
        );
      } catch (err) {
        if (err.name === 'DownloadNotFoundError' || err.name === 'DownloadStatusInvalidError') {
          this.logger.warn('Download tarball %s error: %s', tarball, err);
        } else {
          this.logger.error('Download tarball %s error: %s', tarball, err);
        }
        lastErrorMessage = `download tarball error: ${err}`;
        logs.push(`[${isoNow()}] ❌ [${syncIndex}] Synced version ${version} fail, ${lastErrorMessage}`);
        if (delay < STALE_TARBALL_MAX_AGE) {
          await this._retryStaleTaskLater(task, `Tarball of version ${version} is not available`, logs);
        }
        await this.taskService.appendTaskLog(task, logs.join('\n'));
        logs = [];
        continue;
      }
      if (!pkg) {
        pkg = await this.packageRepository.findPackage(scope, name);
      }

      const publishCmd = {
        scope,
        name,
        version,
        description,
        packageJson: item,
        readme,
        registryId: registry.registryId,
        dist: {
          localFile,
        },
        isPrivate: false,
        publishTime,
        // With `syncPackageWithPackument` on, the next full sync never adds a version that is stored but missing
        // from the manifests. Refresh after each publish, so that a selected task that stops early leaves none behind.
        skipRefreshPackageManifests: !packumentEnabled,
      };
      try {
        // 当 version 记录已经存在时，还需要校验一下 pkg.manifests 是否存在
        const publisher = users.find((user) => user.displayName === item._npmUser?.name) || users[0];
        const pkgVersion = await this.packageManagerService.publish(publishCmd, publisher);
        updateVersions.push(pkgVersion.version);
        logs.push(
          `[${isoNow()}] 🎉 [${syncIndex}] Synced version ${version} success, packageVersionId: ${pkgVersion.packageVersionId}, db id: ${pkgVersion.id}`,
        );
      } catch (err) {
        if (err.name === 'ForbiddenError') {
          logs.push(
            `[${isoNow()}] 🐛 [${syncIndex}] Synced version ${version} already exists, skip publish, try to set in local manifest`,
          );
          // 如果 pkg.manifests 不存在，需要补充一下
          updateVersions.push(version);
        } else {
          err.taskId = task.taskId;
          this.logger.error(err);
          lastErrorMessage = `publish error: ${err}`;
          logs.push(`[${isoNow()}] ❌ [${syncIndex}] Synced version ${version} error, ${lastErrorMessage}`);
          if (err.name === 'BadRequestError') {
            // 由于当前版本的依赖不满足，尝试重试
            // 默认会在当前队列最后重试
            this.logger.info(
              '[PackageSyncerService.executeTask:fail-validate-deps] taskId: %s, targetName: %s, %s',
              task.taskId,
              task.targetName,
              task.error,
            );
            await this.taskService.retryTask(task, logs.join('\n'));
            return;
          }
        }
      }
      await this.taskService.appendTaskLog(task, logs.join('\n'));
      logs = [];
      await rm(localFile, { force: true });
      if (!skipDependencies) {
        const dependencies: Record<string, string> = item.dependencies || {};
        for (const dependencyName in dependencies) {
          dependenciesSet.add(dependencyName);
        }
        const optionalDependencies: Record<string, string> = item.optionalDependencies || {};
        for (const dependencyName in optionalDependencies) {
          dependenciesSet.add(dependencyName);
        }
      }
    }
    // publish() saves a separate package entity. Reload it before the manifest refresh saves it again.
    if (!pkg || updateVersions.length > 0) {
      pkg = await this.packageRepository.findPackage(scope, name);
    }
    if (!pkg || !pkg.id) {
      // sync all versions fail in the first time
      logs.push(`[${isoNow()}] ❌ All versions sync fail, package not exists, log: ${logUrl}`);
      logs.push(`[${isoNow()}] ${failEnd}`);
      task.error = lastErrorMessage;
      this.logger.info(
        '[PackageSyncerService.executeTask:fail] taskId: %s, targetName: %s, package not exists',
        task.taskId,
        task.targetName,
      );
      await this.taskService.finishTask(task, TaskState.Fail, logs.join('\n'));
      return;
    }

    // 2.1 save differentMetas
    for (const [existsItem, diffMeta] of differentMetas) {
      const pkgVersion = await this.packageRepository.findPackageVersion(pkg.packageId, existsItem.version);
      if (pkgVersion) {
        await this.packageManagerService.savePackageVersionManifest(pkgVersion, diffMeta, diffMeta);
        updateVersions.push(pkgVersion.version);
        let diffMetaInfo = JSON.stringify(diffMeta);
        if ('readme' in diffMeta) {
          diffMetaInfo += ', delete exists readme';
        }
        logs.push(`[${isoNow()}] 🟢 Synced version ${existsItem.version} success, different meta: ${diffMetaInfo}`);
      }
    }

    const removeVersions: string[] = [];
    // 2.3 find out remove versions
    for (const version of keepMissingVersions ? [] : missingVersions) {
      const pkgVersion = await this.packageRepository.findPackageVersion(pkg.packageId, version);
      if (pkgVersion) {
        await this.packageManagerService.removePackageVersion(pkg, pkgVersion, true);
        logs.push(`[${isoNow()}] 🟢 Removed version ${version} success`);
      }
      removeVersions.push(version);
    }

    logs.push(
      `[${isoNow()}] 🟢 Synced updated ${updateVersions.length} versions, removed ${removeVersions.length} versions`,
    );
    if (updateVersions.length > 0 || removeVersions.length > 0) {
      logs.push(`[${isoNow()}] 🚧 Refreshing manifests to dists ......`);
      const start = Date.now();
      await this.taskService.appendTaskLog(task, logs.join('\n'));
      logs = [];
      await this.packageManagerService.refreshPackageChangeVersionsToDists(pkg, updateVersions, removeVersions);
      logs.push(`[${isoNow()}] 🟢 Refresh use ${Date.now() - start}ms`);
    }

    // 3. update tags
    // "dist-tags": {
    //   "latest": "0.0.7"
    // },
    const changedTags: { tag: string; version?: string; action: string }[] = [];
    // Like a packument sync, read the tags after the refresh. It can bring back one whose version was hidden.
    const existsDistTags =
      (packumentEnabled ? await this.packageManagerService.distTags(pkg) : existsData?.['dist-tags']) ?? {};
    let shouldRefreshDistTags = false;
    for (const tag in distTags) {
      const version = distTags[tag];
      if (!UTF8MB3_RE.test(tag)) {
        logs.push(`[${isoNow()}] 🚧 invalid tag(${tag}: ${version}), tag name is out of utf8mb3, skip`);
        continue;
      }
      // 新 tag 指向的版本既不在存量数据里，也不在本次同步版本列表里
      // 例如 latest 对应的 version 写入失败跳过
      if (!existsVersionMap[version] && !updateVersions.includes(version)) {
        logs.push(`[${isoNow()}] 🚧 invalid tag(${tag}: ${version}), version is not exists, skip`);
        continue;
      }
      // An upstream without the current version can have moved the tag to the best one it has.
      // Read the stored tag: its version can be hidden, or stored while this task was running.
      const current = keepMissingVersions && (await this.packageRepository.findPackageTag(pkg.packageId, tag))?.version;
      if (current && !(current in versionMap) && semver.lt(version, current, true)) {
        logs.push(`[${isoNow()}] 🚧 Keep tag(${tag}: ${current}), its version is missing on the upstream`);
        continue;
      }
      const changed = await this.packageManagerService.savePackageTag(pkg, tag, version);
      if (changed) {
        changedTags.push({ action: 'change', tag, version });
        shouldRefreshDistTags = false;
      } else if (version !== existsDistTags[tag]) {
        shouldRefreshDistTags = true;
        logs.push(`[${isoNow()}] 🚧 Remote tag(${tag}: ${version}) not exists in local dist-tags`);
      }
    }
    // 3.1 find out remove tags
    for (const tag in existsDistTags) {
      if (!keepMissingVersions && !(tag in distTags)) {
        const changed = await this.packageManagerService.removePackageTag(pkg, tag);
        if (changed) {
          changedTags.push({ action: 'remove', tag });
          shouldRefreshDistTags = false;
        }
      }
    }
    // 3.2 should add latest tag
    // 在同步 specific version 时如果没有同步 latestTag 的版本会出现 latestTag 丢失或指向版本不正确的情况
    if (specificVersions && this.config.cnpmcore.strictSyncSpecivicVersion) {
      // 不允许自动同步 latest 版本，从已同步版本中选出 latest
      let latestStableVersion = semver.maxSatisfying(sortedAvailableVersions, '*');
      // 所有版本都不是稳定版本则指向非稳定版本保证 latest 存在
      if (!latestStableVersion) {
        latestStableVersion = sortedAvailableVersions[0];
      }
      if (!existsDistTags.latest || semver.rcompare(existsDistTags.latest, latestStableVersion) === 1) {
        logs.push(`[${isoNow()}] 🚧 patch latest tag from specific versions 🚧`);
        changedTags.push({
          action: 'change',
          tag: 'latest',
          version: latestStableVersion,
        });
        await this.packageManagerService.savePackageTag(pkg, 'latest', latestStableVersion);
      }
    }

    if (changedTags.length > 0) {
      logs.push(`[${isoNow()}] 🟢 Synced ${changedTags.length} tags: ${JSON.stringify(changedTags)}`);
    }
    if (shouldRefreshDistTags) {
      await this.packageManagerService.refreshPackageDistTagsToDists(pkg);
      logs.push(`[${isoNow()}] 🟢 Refresh dist-tags`);
    }

    // 4. add package maintainers
    await this.packageManagerService.savePackageMaintainers(pkg, users);
    // 4.1 find out remove maintainers
    const removedMaintainers: unknown[] = [];
    const existsMaintainers = (existsData && existsData.maintainers) || [];
    for (const maintainer of existsMaintainers) {
      const { name } = maintainer;
      if (!(name in maintainersMap)) {
        const user = await this.userRepository.findUserByName(`${registry.userPrefix || 'npm:'}${name}`);
        if (user) {
          await this.packageManagerService.removePackageMaintainer(pkg, user);
          removedMaintainers.push(maintainer);
        }
      }
    }
    if (removedMaintainers.length > 0) {
      logs.push(
        `[${isoNow()}] 🟢 Removed ${removedMaintainers.length} maintainers: ${JSON.stringify(removedMaintainers)}`,
      );
    }

    // 4.2 update package maintainers in dist
    // The event is initialized in the repository and distributed after uncork.
    // maintainers' information is updated in bulk to ensure consistency.
    if (!isEqual(maintainers, existsMaintainers)) {
      logs.push(
        `[${isoNow()}] 🚧 Syncing maintainers to package manifest, from: ${JSON.stringify(maintainers)} to: ${JSON.stringify(existsMaintainers)}`,
      );
      await this.packageManagerService.refreshPackageMaintainersToDists(pkg);
      logs.push(`[${isoNow()}] 🟢 Syncing maintainers to package manifest done`);
    }

    // 5. add deps sync task
    for (const dependencyName of dependenciesSet) {
      const existsTask = await this.taskRepository.findTaskByTargetName(
        dependencyName,
        TaskType.SyncPackage,
        TaskState.Waiting,
      );
      if (existsTask) {
        logs.push(
          `[${isoNow()}] 📖 Has dependency "${dependencyName}" sync task: ${existsTask.taskId}, db id: ${existsTask.id}`,
        );
        continue;
      }
      const tips = `Sync cause by "${fullname}" dependencies, parent task: ${task.taskId}`;
      const dependencyTask = await this.createTask(dependencyName, {
        authorId: task.authorId,
        authorIp: task.authorIp,
        tips,
      });
      logs.push(
        `[${isoNow()}] 📦 Add dependency "${dependencyName}" sync task: ${dependencyTask.taskId}, db id: ${dependencyTask.id}`,
      );
    }

    if (syncDownloadData) {
      await this.syncDownloadData(task, pkg);
    }

    // clean cache
    await this.cacheService.removeCache(fullname);
    logs.push(`[${isoNow()}] 🗑️ Clean cache`);
    logs.push(`[${isoNow()}] 📝 Log URL: ${logUrl}`);
    logs.push(`[${isoNow()}] 🔗 ${remoteUrl}`);
    task.error = lastErrorMessage;
    this.logger.info(
      '[PackageSyncerService.executeTask:success] taskId: %s, targetName: %s',
      task.taskId,
      task.targetName,
    );
    await this.taskService.finishTask(task, TaskState.Success, logs.join('\n'));
  }

  /**
   * sync package with packument
   * TODO:
   *  - [ ] support specificVersions
   */
  private async syncPackageWithPackument(options: {
    task: Task;
    remoteData: Buffer;
    pkg: Package | null;
    registry: Registry;
    logUrl: string;
    remoteUrl: string;
    logs: string[];
  }) {
    let { task, remoteData, pkg, registry, logUrl, remoteUrl, logs } = options;
    const fullname = task.targetName;
    const { syncDownloadData, skipDependencies, forceSyncHistory, force } = task.data as SyncPackageTaskOptions;
    const [scope, name] = getScopeAndName(fullname);

    let packument: Packument;
    try {
      packument = new Packument(remoteData);
    } catch (err) {
      task.error = `parse packument error: ${err}, data: ${remoteData.toString().substring(0, 1024)}`;
      logs.push(`[${isoNow()}] ❌ ${task.error}, log: ${logUrl}`);
      logs.push(`[${isoNow()}] ❌❌❌❌❌ ${fullname} ❌❌❌❌❌`);
      this.logger.info(
        '[PackageSyncerService.executeTask:fail-parse-packument] taskId: %s, targetName: %s, %s',
        task.taskId,
        task.targetName,
        task.error,
      );
      await this.taskService.finishTask(task, TaskState.Fail, logs.join('\n'));
      return;
    }
    let readme = packument.readme ?? '';
    // "time": {
    //   "created": "2021-03-27T12:30:23.891Z",
    //   "0.0.2": "2021-03-27T12:30:24.349Z",
    //   "modified": "2021-12-08T14:59:57.264Z",
    const timeMap = packument.time ?? {};
    // maintainers: [
    //   { name: 'foo', email: 'foo@gmail.com' },
    //   { name: 'bar', email: 'bar.laster.11@gmail.com' }
    // ],
    let maintainers = (packument.maintainers ?? []) as AuthorType[];
    // delete the package when it is unpublished and has no maintainers or no versions
    // an unpublished package can still have maintainers, e.g. https://registry.npmjs.org/godxxx
    if (packument.isUnpublished && (maintainers.length === 0 || packument.diff([]).addedVersions.length === 0)) {
      await this.syncDeletePkg({ task, pkg, logs, logUrl, url: remoteUrl, data: remoteData });
      return;
    }

    const failEnd = `❌❌❌❌❌ ${remoteUrl || fullname} ❌❌❌❌❌`;
    const distTags = packument.distTags ?? {};
    // show latest information
    if (distTags.latest) {
      logs.push(
        `[${isoNow()}] 📖 ${fullname} latest version: ${distTags.latest}, published time: ${timeMap[distTags.latest]}`,
      );
    }

    // #region save maintainers
    const maintainersMap: Record<string, AuthorType> = {};
    const users: User[] = [];
    let changedUserCount = 0;
    if (maintainers.length === 0) {
      const description = packument.description;
      const repository = packument.repository;
      // https://r.cnpmjs.org/webpack.js.org/sync/log/61dbc7c8ff747911a5701068
      // https://registry.npmjs.org/webpack.js.org
      // security holding package will not contains maintainers, auto set npm and npm@npmjs.com to maintainer
      // "description": "security holding package",
      // "repository": "npm/security-holder"
      if (description === 'security holding package' || repository === 'npm/security-holder') {
        maintainers = [{ name: 'npm', email: 'npm@npmjs.com' }];
      } else {
        // try to use latest tag version's maintainers instead
        const latestPackageVersion = packument.getLatestVersion();
        if (
          latestPackageVersion &&
          Array.isArray(latestPackageVersion.maintainers) &&
          latestPackageVersion.maintainers.length > 0
        ) {
          maintainers = latestPackageVersion.maintainers as AuthorType[];
          logs.push(`[${isoNow()}] 📖 Use the latest version(${latestPackageVersion.version}) maintainers instead`);
        } else if (latestPackageVersion?.npmUser?.name && latestPackageVersion.npmUser.email) {
          // Fallback to npmUser for OIDC-published packages (e.g., via GitHub Actions)
          // These packages have empty maintainers but include npmUser with publisher info
          // https://github.com/cnpm/cnpm/pull/489
          maintainers = [{ name: latestPackageVersion.npmUser.name, email: latestPackageVersion.npmUser.email }];
          logs.push(
            `[${isoNow()}] 📖 Use _npmUser from version ${latestPackageVersion.version} as maintainer (${latestPackageVersion.npmUser.name})`,
          );
        }
      }
    }

    if (maintainers.length > 0) {
      logs.push(`[${isoNow()}] 🚧 Syncing maintainers: ${JSON.stringify(maintainers)}`);
      for (const maintainer of maintainers) {
        if (maintainer.name && maintainer.email) {
          maintainersMap[maintainer.name] = maintainer as AuthorType;
          const { changed, user } = await this.userService.saveUser(
            maintainer.name,
            maintainer.email,
            registry.userPrefix,
          );
          users.push(user);
          if (changed) {
            changedUserCount++;
            logs.push(
              `[${isoNow()}] 🟢 [${changedUserCount}] Synced ${maintainer.name} => ${user.name}(${user.userId})`,
            );
          }
        }
      }
    }
    // #endregion

    const firstUser = users[0];
    if (users.length === 0) {
      // check unpublished
      // https://r.cnpmjs.org/-/package/babel-plugin-autocss/syncs/61e4be46c7cbfac94d2ec597/log
      // {
      //   "name": "babel-plugin-autocss",
      //   "time": {
      //     "created": "2021-10-29T08:21:56.032Z",
      //     "0.0.1": "2021-10-29T08:21:56.206Z",
      //     "modified": "2022-01-14T12:34:23.941Z",
      //     "unpublished": {
      //       "time": "2022-01-14T12:34:23.941Z",
      //       "versions": [
      //         "0.0.1"
      //       ]
      //     }
      //   }
      // }

      // invalid maintainers, sync fail, should be a bug here
      task.error = `invalid maintainers: ${JSON.stringify(maintainers)}`;
      logs.push(`[${isoNow()}] ❌ ${task.error}, log: ${logUrl}`);
      logs.push(`[${isoNow()}] ${failEnd}`);
      this.logger.info(
        '[PackageSyncerService.executeTask:fail-invalid-maintainers] taskId: %s, targetName: %s, %s',
        task.taskId,
        task.targetName,
        task.error,
      );
      await this.taskService.finishTask(task, TaskState.Fail, logs.join('\n'));
      return;
    }

    let lastErrorMessage = '';
    const dependenciesSet = new Set<string>();
    let existsVersions = await this.packageVersionRepository.findAllVersions(scope, name);
    // remove all versions for force sync history, only allow by admin
    if (forceSyncHistory === true && pkg) {
      for (const version of existsVersions) {
        const pkgVer = await this.packageRepository.findPackageVersion(pkg.packageId, version);
        if (pkgVer) {
          logs.push(`[${isoNow()}] 🚧 Remove version ${version} for force sync history`);
          await this.packageManagerService.removePackageVersion(pkg, pkgVer, true, true);
        }
      }
      existsVersions = [];
    }
    const existsVersionsSet = new Set(existsVersions);

    const startTime = Date.now();
    const diff = packument.diff(existsVersions);
    const useTime = Date.now() - startTime;
    const totalVersionCount = existsVersions.length + diff.addedVersions.length - diff.removedVersions.length;
    logs.push(
      `[${isoNow()}] 🚧 Syncing versions ${existsVersions.length} => ${totalVersionCount}, \
${diff.addedVersions.length} added, ${diff.removedVersions.length} removed, calculate diff use ${useTime}ms`,
    );

    const updateVersions: string[] = [];
    let syncIndex = 0;
    let largeVersionCount = 0;
    // #region sync added versions
    for (const [version, [offsetStart, offsetEnd]] of diff.addedVersions) {
      // @ts-expect-error JSON.parse accepts Buffer in Node.js, though TypeScript types don't reflect this
      const item: PackageJSONType = JSON.parse(remoteData.subarray(offsetStart, offsetEnd));
      if (item?.version !== version || !semver.valid(version)) {
        logs.push(`[${isoNow()}] 🚧 Skip invalid upstream version`);
        continue;
      }
      // New version found, start syncing
      syncIndex++;
      const description = item.description;
      // "dist": {
      //   "shasum": "943e0ec03df00ebeb6273a5b94b916ba54b47581",
      //   "tarball": "https://registry.npmjs.org/foo/-/foo-1.0.0.tgz"
      // },
      const dist = item.dist;
      const tarball = dist?.tarball;
      if (!tarball) {
        lastErrorMessage = `missing tarball, dist: ${JSON.stringify(dist)}`;
        logs.push(`[${isoNow()}] ❌ [${syncIndex}] Synced version ${version} fail, ${lastErrorMessage}`);
        await this.taskService.appendTaskLog(task, logs.join('\n'));
        logs = [];
        continue;
      }

      const size = dist.size;
      const unpackedSize = dist.unpackedSize;
      const exceededSizeLimits = getPackageVersionSizeLimitsExceeded(
        dist,
        this.config.cnpmcore.largePackageVersionSize,
        this.config.cnpmcore.largePackageVersionUnpackedSize,
      );
      if (exceededSizeLimits.length > 0) {
        const exceededSizeLimitsMessage = formatPackageVersionSizeLimitsExceeded(exceededSizeLimits);
        const allowed = await this.packageVersionFileService.isLargePackageVersionAllowed(scope, name, version);
        const whiteListVersion = this.packageVersionFileService.unpkgWhiteListVersion;
        if (!allowed) {
          largeVersionCount++;
          if (largeVersionCount > this.config.cnpmcore.largePackageVersionBlockThreshold) {
            task.error = `Synced version ${version} fail, too many large versions (${largeVersionCount}), large package version ${exceededSizeLimitsMessage}, see ${UNPKG_WHITE_LIST_URL}, white list version: ${whiteListVersion}`;
            logs.push(`[${isoNow()}] ❌ ${task.error}, log: ${logUrl}`);
            logs.push(`[${isoNow()}] ❌❌❌❌❌ ${fullname} ❌❌❌❌❌`);
            await this.taskService.finishTask(task, TaskState.Fail, logs.join('\n'));
            this.logger.info(
              '[PackageSyncerService.executeTask:fail-large-package-version-size] taskId: %s, targetName: %s, %s',
              task.taskId,
              task.targetName,
              task.error,
            );
            return;
          }
          lastErrorMessage = `large package version ${exceededSizeLimitsMessage}, see ${UNPKG_WHITE_LIST_URL}, white list version: ${whiteListVersion}`;
          logs.push(`[${isoNow()}] ⚠️ [${syncIndex}] Synced version ${version} skipped, ${lastErrorMessage}`);
          await this.taskService.appendTaskLog(task, logs.join('\n'));
          logs = [];
          continue;
        }
        logs.push(
          `[${isoNow()}] 🚧 [${syncIndex}] Synced version ${version} ${formatPackageVersionSizesExceeded(exceededSizeLimits)} too large, it is allowed to sync by unpkg white list, white list version: ${whiteListVersion}`,
        );
      }

      const publishTimeISO = timeMap[version];
      const publishTime = publishTimeISO ? new Date(publishTimeISO) : new Date();
      const delay = Date.now() - publishTime.getTime();
      logs.push(
        `[${isoNow()}] 🚧 [${syncIndex}] Syncing version ${version}, delay: ${delay}ms [${publishTimeISO}], tarball: ${tarball}, size: ${size}, unpacked size: ${unpackedSize}`,
      );
      let localFile: string;
      try {
        const { tmpfile, headers, timing } = await downloadToTempfile(this.httpClient, this.config.dataDir, tarball, {
          remoteAuthToken: registry.authToken,
        });
        localFile = tmpfile;
        logs.push(
          `[${isoNow()}] 🚧 [${syncIndex}] HTTP content-length: ${headers['content-length']}, timing: ${JSON.stringify(timing)} => ${localFile}`,
        );
      } catch (err) {
        if (err.name === 'DownloadNotFoundError' || err.name === 'DownloadStatusInvalidError') {
          this.logger.warn('Download tarball %s error: %s', tarball, err);
        } else {
          this.logger.error('Download tarball %s error: %s', tarball, err);
        }
        lastErrorMessage = `download tarball error: ${err}`;
        logs.push(`[${isoNow()}] ❌ [${syncIndex}] Synced version ${version} fail, ${lastErrorMessage}`);
        if (delay < STALE_TARBALL_MAX_AGE) {
          await this._retryStaleTaskLater(task, `Tarball of version ${version} is not available`, logs);
        }
        await this.taskService.appendTaskLog(task, logs.join('\n'));
        logs = [];
        continue;
      }
      if (!pkg) {
        // try to read package entity again after first sync
        pkg = await this.packageRepository.findPackage(scope, name);
      }

      const publishCmd: PublishPackageCmd = {
        scope,
        name,
        version,
        description,
        packageJson: item,
        readme,
        registryId: registry.registryId,
        dist: {
          localFile,
        },
        isPrivate: false,
        publishTime,
        // should refresh package manifests to dists to avoid missing versions
        skipRefreshPackageManifests: false,
      };
      try {
        // if version record already exists, need to check if pkg.manifests exists
        const npmUserName = item._npmUser?.name;
        const publisher = (npmUserName && users.find((user) => user.displayName === npmUserName)) || firstUser;
        const pkgVersion = await this.packageManagerService.publish(publishCmd, publisher);
        updateVersions.push(pkgVersion.version);
        logs.push(
          `[${isoNow()}] 🎉 [${syncIndex}] Synced version ${version} success, packageVersionId: ${pkgVersion.packageVersionId}, db id: ${pkgVersion.id}`,
        );
      } catch (err) {
        if (err.name === 'ForbiddenError') {
          logs.push(
            `[${isoNow()}] 🐛 [${syncIndex}] Synced version ${version} already exists, skip publish, try to set in local manifest`,
          );
          // if pkg.maintainers not exists, need to supplement it
          updateVersions.push(version);
        } else {
          err.taskId = task.taskId;
          this.logger.error(err);
          lastErrorMessage = `publish error: ${err}`;
          logs.push(`[${isoNow()}] ❌ [${syncIndex}] Synced version ${version} error, ${lastErrorMessage}`);
          if (err.name === 'BadRequestError') {
            // if current version's dependencies not satisfied, try to retry
            // will retry at the end of the current queue
            this.logger.info(
              '[PackageSyncerService.executeTask:fail-validate-deps] taskId: %s, targetName: %s, %s',
              task.taskId,
              task.targetName,
              task.error,
            );
            await this.taskService.retryTask(task, logs.join('\n'));
            return;
          }
        }
      }

      await this.taskService.appendTaskLog(task, logs.join('\n'));
      logs = [];
      await rm(localFile, { force: true });
      if (!skipDependencies) {
        const dependencies: Record<string, string> = item.dependencies || {};
        for (const dependencyName in dependencies) {
          dependenciesSet.add(dependencyName);
        }
        const optionalDependencies: Record<string, string> = item.optionalDependencies || {};
        for (const dependencyName in optionalDependencies) {
          dependenciesSet.add(dependencyName);
        }
      }
    }
    // #endregion

    // publish() saves a separate package entity. Reload it before the manifest refresh saves it again.
    if (!pkg || updateVersions.length > 0) {
      pkg = await this.packageRepository.findPackage(scope, name);
    }
    if (!pkg?.id) {
      // sync all versions fail in the first time
      logs.push(`[${isoNow()}] ❌ All versions sync fail, package not exists, log: ${logUrl}`);
      logs.push(`[${isoNow()}] ${failEnd}`);
      task.error = lastErrorMessage;
      this.logger.info(
        '[PackageSyncerService.executeTask:fail] taskId: %s, targetName: %s, package not exists',
        task.taskId,
        task.targetName,
      );
      await this.taskService.finishTask(task, TaskState.Fail, logs.join('\n'));
      return;
    }

    // #region sync removed versions
    for (const version of diff.removedVersions) {
      const pkgVersion = await this.packageRepository.findPackageVersion(pkg.packageId, version);
      if (pkgVersion) {
        await this.packageManagerService.removePackageVersion(pkg, pkgVersion, true);
        logs.push(`[${isoNow()}] 🟢 Removed version ${version} success`);
      }
    }
    // #endregion

    // #region check different meta data
    // these fields will be changed after publish, so we need to check if they are different
    const fieldsToCheck = [
      'deprecated',
      'funding',
      // this field won't change, but this is a bug(#910) on cnpmcore, so we need to check if it is different
      '_npmUser',
    ];
    // check all existing versions for metadata changes like deprecated only when force sync is enabled
    // otherwise only check dist-tag versions for performance
    // https://github.com/cnpm/cnpmcore/issues/994
    const versionsToCheck = force ? existsVersions : Object.values(distTags);
    for (const version of versionsToCheck) {
      // ignore already synced versions
      if (updateVersions.includes(version) || diff.removedVersions.includes(version)) {
        continue;
      }
      const pkgVersion = await this.packageRepository.findPackageVersion(pkg.packageId, version);
      if (!pkgVersion) {
        logs.push(`[${isoNow()}] 🚧 version ${version} not exists in database, skip check different meta data`);
        continue;
      }
      const manifestBuilder = await this.distRepository.findPackageVersionManifestJSONBuilder(pkg.packageId, version);
      if (!manifestBuilder) {
        logs.push(`[${isoNow()}] 🚧 version ${version} manifest not exists, skip check different meta data`);
        continue;
      }
      const abbreviatedManifestBuilder = await this.distRepository.findPackageAbbreviatedManifestJSONBuilder(
        pkg.packageId,
        version,
      );
      if (!abbreviatedManifestBuilder) {
        logs.push(`[${isoNow()}] 🚧 version ${version} abbreviated manifest not exists, may be a bug here`);
      }
      let hasDifferent = false;
      const diffMeta: Record<string, unknown> = {};
      for (const field of fieldsToCheck) {
        const remoteValue = packument.getBufferIn(['versions', version, field])?.toString();
        const localValue = manifestBuilder.getBufferIn([field])?.toString();
        if (remoteValue !== localValue) {
          const newValue = remoteValue ? JSON.parse(remoteValue) : undefined;
          if (newValue === undefined) {
            // delete
            manifestBuilder.deleteIn([field]);
            abbreviatedManifestBuilder?.deleteIn([field]);
            diffMeta[field] = '$$delete$$';
          } else {
            // update
            manifestBuilder.setIn([field], newValue);
            abbreviatedManifestBuilder?.setIn([field], newValue);
            diffMeta[field] = newValue;
          }
          hasDifferent = true;
        }
      }
      if (hasDifferent) {
        await this.packageManagerService.savePackageVersionManifestWithBuilder(
          pkgVersion,
          manifestBuilder,
          abbreviatedManifestBuilder,
        );
        updateVersions.push(version);
        logs.push(`[${isoNow()}] 🟢 Synced version ${version} success, different meta: ${JSON.stringify(diffMeta)}`);
      }
    }
    // #endregion

    logs.push(
      `[${isoNow()}] 🟢 Synced updated ${updateVersions.length} versions, removed ${diff.removedVersions.length} versions`,
    );
    if (updateVersions.length > 0 || diff.removedVersions.length > 0) {
      logs.push(`[${isoNow()}] 🚧 Refreshing manifests to dists ......`);
      const start = Date.now();
      await this.taskService.appendTaskLog(task, logs.join('\n'));
      logs = [];
      await this.packageManagerService.refreshPackageChangeVersionsToDists(pkg, updateVersions, diff.removedVersions);
      logs.push(`[${isoNow()}] 🟢 Refresh use ${Date.now() - start}ms`);
    }

    // #region update tags
    // "dist-tags": {
    //   "latest": "0.0.7"
    // },
    const changedTags: { tag: string; version?: string; action: string }[] = [];
    const existsDistTags = await this.packageManagerService.distTags(pkg);
    let shouldRefreshDistTags = false;
    for (const tag in distTags) {
      const version = distTags[tag];
      if (!UTF8MB3_RE.test(tag)) {
        logs.push(`[${isoNow()}] 🚧 invalid tag(${tag}: ${version}), tag name is out of utf8mb3, skip`);
        continue;
      }
      // new tag's version is not exists in exists versions and update versions
      // e.g: if latest version's version write failed, skip it
      if (!existsVersionsSet.has(version) && !updateVersions.includes(version)) {
        logs.push(`[${isoNow()}] 🚧 invalid tag(${tag}: ${version}), version is not exists, skip`);
        continue;
      }
      const changed = await this.packageManagerService.savePackageTag(pkg, tag, version);
      if (changed) {
        changedTags.push({ action: 'change', tag, version });
        shouldRefreshDistTags = false;
      } else if (version !== existsDistTags[tag]) {
        shouldRefreshDistTags = true;
        logs.push(`[${isoNow()}] 🚧 Remote tag(${tag}: ${version}) not exists in local dist-tags`);
      }
    }
    // find out remove tags
    for (const tag in existsDistTags) {
      if (!(tag in distTags)) {
        const changed = await this.packageManagerService.removePackageTag(pkg, tag);
        if (changed) {
          changedTags.push({ action: 'remove', tag });
          shouldRefreshDistTags = false;
        }
      }
    }

    if (changedTags.length > 0) {
      logs.push(`[${isoNow()}] 🟢 Synced ${changedTags.length} tags: ${JSON.stringify(changedTags)}`);
    }
    if (shouldRefreshDistTags) {
      await this.packageManagerService.refreshPackageDistTagsToDists(pkg);
      logs.push(`[${isoNow()}] 🟢 Refresh dist-tags`);
    }
    // #endregion

    // #region update package maintainers
    const hasNewMaintainers = await this.packageManagerService.savePackageMaintainers(pkg, users);
    // find out remove maintainers
    const removedMaintainers: unknown[] = [];
    const existsMaintainers = await this.packageManagerService.maintainers(pkg);
    for (const maintainer of existsMaintainers) {
      const { name } = maintainer;
      if (!(name in maintainersMap)) {
        const user = await this.userRepository.findUserByName(`${registry.userPrefix || 'npm:'}${name}`);
        if (user) {
          await this.packageManagerService.removePackageMaintainer(pkg, user);
          removedMaintainers.push(maintainer);
        }
      }
    }
    if (removedMaintainers.length > 0) {
      logs.push(
        `[${isoNow()}] 🟢 Removed ${removedMaintainers.length} maintainers: ${JSON.stringify(removedMaintainers)}`,
      );
    }

    // update package maintainers in dist
    // The event is initialized in the repository and distributed after uncork.
    // maintainers' information is updated in bulk to ensure consistency.
    if (hasNewMaintainers || removedMaintainers.length > 0) {
      logs.push(
        `[${isoNow()}] 🚧 Syncing maintainers to package manifest, from: ${JSON.stringify(maintainers)} to: ${JSON.stringify(existsMaintainers)}`,
      );
      await this.packageManagerService.refreshPackageMaintainersToDists(pkg);
      logs.push(`[${isoNow()}] 🟢 Syncing maintainers to package manifest done`);
    }
    // #endregion

    // #region add deps sync task
    for (const dependencyName of dependenciesSet) {
      const existsTask = await this.taskRepository.findTaskByTargetName(
        dependencyName,
        TaskType.SyncPackage,
        TaskState.Waiting,
      );
      if (existsTask) {
        logs.push(
          `[${isoNow()}] 📖 Has dependency "${dependencyName}" sync task: ${existsTask.taskId}, db id: ${existsTask.id}`,
        );
        continue;
      }
      const tips = `Sync cause by "${fullname}" dependencies, parent task: ${task.taskId}`;
      const dependencyTask = await this.createTask(dependencyName, {
        authorId: task.authorId,
        authorIp: task.authorIp,
        tips,
      });
      logs.push(
        `[${isoNow()}] 📦 Add dependency "${dependencyName}" sync task: ${dependencyTask.taskId}, db id: ${dependencyTask.id}`,
      );
    }
    // #endregion

    if (syncDownloadData) {
      await this.syncDownloadData(task, pkg);
    }

    // clean cache
    await this.cacheService.removeCache(fullname);
    logs.push(`[${isoNow()}] 🗑️ Clean cache`);
    logs.push(`[${isoNow()}] 📝 Log URL: ${logUrl}`);
    logs.push(`[${isoNow()}] 🔗 ${remoteUrl}`);
    task.error = lastErrorMessage;
    this.logger.info(
      '[PackageSyncerService.executeTask:success] taskId: %s, targetName: %s',
      task.taskId,
      task.targetName,
    );
    await this.taskService.finishTask(task, TaskState.Success, logs.join('\n'));
  }
}
