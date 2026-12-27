import { PassThrough } from 'node:stream';

import { HTTPContext, Context, HTTPController, HTTPMethod, HTTPMethodEnum, HTTPParam, Inject } from 'egg';
import { NotFoundError } from 'egg/errors';

import type { NFSAdapter } from '../../../common/adapter/NFSAdapter.ts';
import { PRIVATE_CACHE_CONTROL, SyncMode } from '../../../common/constants.ts';
import { FULLNAME_REG_STRING, getScopeAndName } from '../../../common/PackageUtil.ts';
import type { PackageManagerService } from '../../../core/service/PackageManagerService.ts';
import type { PackageSyncerService } from '../../../core/service/PackageSyncerService.ts';
import type { ProxyCacheService } from '../../../core/service/ProxyCacheService.ts';
import type { RegistryManagerService } from '../../../core/service/RegistryManagerService.ts';
import { AbstractController } from '../AbstractController.ts';

@HTTPController()
export class DownloadPackageVersionTarController extends AbstractController {
  @Inject()
  private packageManagerService: PackageManagerService;
  @Inject()
  registryManagerService: RegistryManagerService;
  @Inject()
  private proxyCacheService: ProxyCacheService;
  @Inject()
  private packageSyncerService: PackageSyncerService;
  @Inject()
  private nfsAdapter: NFSAdapter;

  // Support OPTIONS Request on tgz download
  @HTTPMethod({
    // GET /:fullname/-/:filenameWithVersion.tgz
    path: `/:fullname(${FULLNAME_REG_STRING})/-/:filenameWithVersion.tgz`,
    method: HTTPMethodEnum.OPTIONS,
  })
  async downloadForOptions(@HTTPContext() ctx: Context) {
    ctx.set('access-control-allow-origin', '*');
    ctx.set('access-control-allow-methods', 'GET,HEAD');
    ctx.status = 204;
  }

  @HTTPMethod({
    // GET /:fullname/-/:filenameWithVersion.tgz
    path: `/:fullname(${FULLNAME_REG_STRING})/-/:filenameWithVersion.tgz`,
    method: HTTPMethodEnum.GET,
  })
  async download(@HTTPContext() ctx: Context, @HTTPParam() fullname: string, @HTTPParam() filenameWithVersion: string) {
    const [scope, name] = getScopeAndName(fullname);
    const isTeamBound = await this.userRoleManager.checkReadAccess(ctx, scope, name);
    if (isTeamBound) {
      ctx.set('cache-control', PRIVATE_CACHE_CONTROL);
    }
    const version = this.getAndCheckVersionFromFilename(ctx, fullname, filenameWithVersion);
    if (this.config.cnpmcore.syncMode === SyncMode.all) {
      const downloadUrl = await this.getLiveVersionUrl(scope, name, version);
      if (downloadUrl) {
        this.packageManagerService.plusPackageVersionCounter(fullname, version, isTeamBound);
        ctx.redirect(downloadUrl);
        return;
      }
    }

    // check package version in database
    const allowSync = this.getAllowSync(ctx);
    let pkg;
    let packageVersion;
    try {
      pkg = await this.getPackageEntityByFullname(fullname, allowSync);
      packageVersion = await this.getPackageVersionEntity(pkg, version, allowSync);
    } catch (error) {
      if (this.config.cnpmcore.syncMode === SyncMode.proxy) {
        // proxy mode package version not found.
        const tgzStream = await this.getTgzProxyStream(ctx, fullname, version);
        if (isTeamBound) {
          // the upstream response headers were just copied, including its cache-control
          ctx.set('cache-control', PRIVATE_CACHE_CONTROL);
        }
        this.packageManagerService.plusPackageVersionCounter(fullname, version, isTeamBound);
        const passThroughRemoteStream = new PassThrough();
        tgzStream.pipe(passThroughRemoteStream);
        ctx.attachment(`${filenameWithVersion}.tgz`);
        return passThroughRemoteStream;
      }
      throw error;
    }

    ctx.logger.info(
      '[PackageController:downloadVersionTar] %s@%s, packageVersionId: %s',
      pkg.fullname,
      version,
      packageVersion.packageVersionId,
    );
    // Some storage clients resolve a missing path to the bucket root.
    const urlOrStream =
      packageVersion.tarDist?.path && (await this.packageManagerService.downloadPackageVersionTar(packageVersion));
    if (!urlOrStream) {
      throw new NotFoundError(`"${filenameWithVersion}.tgz" not found`);
    }
    this.packageManagerService.plusPackageVersionCounter(fullname, version, isTeamBound);
    if (typeof urlOrStream === 'string') {
      ctx.redirect(urlOrStream);
      return;
    }
    ctx.attachment(`${filenameWithVersion}.tgz`);
    return urlOrStream;
  }

  @HTTPMethod({
    // GET /:fullname/download/:fullnameWithVersion.tgz
    path: `/:fullname(${FULLNAME_REG_STRING})/download/:fullnameWithVersion+.tgz`,
    method: HTTPMethodEnum.GET,
  })
  async deprecatedDownload(
    @HTTPContext() ctx: Context,
    @HTTPParam() fullname: string,
    @HTTPParam() fullnameWithVersion: string,
  ) {
    // /@emotion/utils/download/@emotion/utils-0.11.3.tgz
    // => /@emotion/utils/-/utils-0.11.3.tgz
    const filenameWithVersion = getScopeAndName(fullnameWithVersion)[1];
    return await this.download(ctx, fullname, filenameWithVersion);
  }

  // Storage can generate a URL even after unpublish. Only redirect to a live version that is not blocked.
  private async getLiveVersionUrl(scope: string, name: string, version: string) {
    const tar = await this.packageRepository.findPackageVersionTar(scope, name, version);
    if (!tar?.path) return;
    if (this.config.cnpmcore.enableBlockPackageVersion) {
      const { blocked } = await this.packageVersionBlockRepository.isVersionBlocked(tar.packageId, version);
      if (blocked) return;
    }
    return await this.nfsAdapter.getDownloadUrl(tar.path);
  }

  private async getTgzProxyStream(ctx: Context, fullname: string, version: string) {
    const { headers, status, res } = await this.proxyCacheService.getPackageVersionTarResponse(fullname, ctx);
    ctx.status = status;
    ctx.set(headers as Record<string, string>);
    ctx.runInBackground(async () => {
      const task = await this.packageSyncerService.createTask(fullname, {
        authorIp: ctx.ip,
        authorId: `pid_${process.pid}`,
        tips: `Sync specific version in proxy mode cause by "${ctx.href}"`,
        skipDependencies: true,
        specificVersions: [version],
      });
      ctx.logger.info(
        '[DownloadPackageVersionTarController.createSyncTask:success] taskId: %s, fullname: %s',
        task.taskId,
        fullname,
      );
    });
    return res;
  }

  // Compatible Verdaccio path style

  @HTTPMethod({
    // GET /:fullname/-/:scope/:filenameWithVersion.tgz
    path: `/:fullname(${FULLNAME_REG_STRING})/-/:scope/:filenameWithVersion.tgz`,
    method: HTTPMethodEnum.OPTIONS,
  })
  async downloadVerdaccioPathStyleorOptions(@HTTPContext() ctx: Context) {
    return this.downloadForOptions(ctx);
  }

  @HTTPMethod({
    // GET /:fullname/-/:scope/:filenameWithVersion.tgz
    path: `/:fullname(${FULLNAME_REG_STRING})/-/:scope/:filenameWithVersion.tgz`,
    method: HTTPMethodEnum.GET,
  })
  async downloadVerdaccioPathStyle(
    @HTTPContext() ctx: Context,
    @HTTPParam() fullname: string,
    @HTTPParam() filenameWithVersion: string,
  ) {
    return this.download(ctx, fullname, filenameWithVersion);
  }
}
