import { HTTPContext, Context, HTTPController, HTTPMethod, HTTPMethodEnum, HTTPParam, Inject } from 'egg';

import { ABBREVIATED_META_TYPE, SyncMode } from '../../../common/constants.ts';
import { FULLNAME_REG_STRING, getScopeAndName, calculateShasum } from '../../../common/PackageUtil.ts';
import { isSyncWorkerRequest } from '../../../common/SyncUtil.ts';
import { DIST_NAMES } from '../../../core/entity/Package.ts';
import { BugVersionService } from '../../../core/service/BugVersionService.ts';
import type { CacheService } from '../../../core/service/CacheService.ts';
import type { PackageManagerService } from '../../../core/service/PackageManagerService.ts';
import type { ProxyCacheService } from '../../../core/service/ProxyCacheService.ts';
import { AbstractController } from '../AbstractController.ts';

@HTTPController()
export class ShowPackageController extends AbstractController {
  @Inject()
  private packageManagerService: PackageManagerService;
  @Inject()
  private cacheService: CacheService;
  @Inject()
  private proxyCacheService: ProxyCacheService;
  @Inject()
  private bugVersionService: BugVersionService;

  private setCacheHeaders(ctx: Context, isTeamBound: boolean) {
    if (isTeamBound) {
      ctx.set('cache-control', 'private, no-store');
    } else {
      this.setCDNHeaders(ctx);
    }
  }

  @HTTPMethod({
    // GET /:fullname
    // https://www.npmjs.com/package/path-to-regexp#custom-matching-parameters
    path: `/:fullname(${FULLNAME_REG_STRING})`,
    method: HTTPMethodEnum.GET,
  })
  async show(@HTTPContext() ctx: Context, @HTTPParam() fullname: string) {
    const [scope, name] = getScopeAndName(fullname);
    const isTeamBound = await this.userRoleManager.checkReadAccess(ctx, scope, name);
    const isSync = isSyncWorkerRequest(ctx);
    const isFullManifests = ctx.accepts(['json', ABBREVIATED_META_TYPE]) !== ABBREVIATED_META_TYPE;

    // handle cache
    // fallback to db when cache error
    try {
      const cacheEtag = await this.cacheService.getPackageEtag(fullname, isFullManifests);
      if (!isSync && cacheEtag) {
        let requestEtag = ctx.request.get<string>('if-none-match');
        if (requestEtag.startsWith('W/')) {
          requestEtag = requestEtag.slice(2);
        }
        if (requestEtag === cacheEtag) {
          // make sure CDN cache header set here
          this.setCacheHeaders(ctx, isTeamBound);
          // match etag, set status 304
          ctx.status = 304;
          return;
        }
        // get cache pkg data
        const cacheBytes = await this.cacheService.getPackageManifests(fullname, isFullManifests);
        if (cacheBytes && cacheBytes.length > 0) {
          ctx.set('etag', `W/${cacheEtag}`);
          ctx.type = 'json';
          this.setCacheHeaders(ctx, isTeamBound);
          return cacheBytes;
        }
      }
    } catch (e) {
      this.logger.error(e);
      this.logger.error('[ShowPackageController.show:error] get cache error, ignore');
    }

    // handle cache miss
    const {
      blockReason,
      etag,
      data: cacheBytes,
    } = await this.getFullManifestsBytes(ctx, fullname, isFullManifests, isSync);
    // 404, no data
    if (!etag || !cacheBytes) {
      const allowSync = this.getAllowSync(ctx);
      // don't set cdn header, no cdn cache for new package to sync as soon as possible
      throw this.createPackageNotFoundErrorWithRedirect(fullname, undefined, allowSync);
    }
    if (blockReason) {
      this.setCacheHeaders(ctx, isTeamBound);
      throw this.createPackageBlockError(blockReason, fullname);
    }

    // only set cache with normal request
    // sync request response with no bug version fixed
    if (!isSync) {
      ctx.runInBackground(async () => {
        await this.cacheService.savePackageEtagAndManifests(fullname, isFullManifests, etag, cacheBytes);
      });
    }

    // set etag
    // https://forum.nginx.org/read.php?2,240120,240120#msg-240120
    // should set weak etag avoid nginx remove it
    ctx.set('etag', `W/${etag}`);
    ctx.type = 'json';
    this.setCacheHeaders(ctx, isTeamBound);
    return cacheBytes;
  }

  private async getFullManifestsBytes(ctx: Context, fullname: string, isFullManifests: boolean, isSync: boolean) {
    // TODO: need to support proxy mode with JSONBuilder
    if (this.config.cnpmcore.experimental.enableJSONBuilder && this.config.cnpmcore.syncMode !== SyncMode.proxy) {
      const hasBugVersions = await this.bugVersionService.hasBugVersions(fullname);
      if (!hasBugVersions) {
        // no bug versions, use JSONBuilder
        return await this.getFullManifestsBytesWithJSONBuilder(fullname, isFullManifests);
      }
    }

    if (this.config.cnpmcore.syncMode === SyncMode.proxy) {
      const fileType = isFullManifests ? DIST_NAMES.FULL_MANIFESTS : DIST_NAMES.ABBREVIATED_MANIFESTS;
      const { data: sourceManifest } = await this.proxyCacheService.getProxyResponse(ctx, {
        dataType: 'json',
      });
      const pkgManifest = this.proxyCacheService.replaceTarballUrl(sourceManifest, fileType);

      const data = Buffer.from(JSON.stringify(pkgManifest));
      return { data, etag: calculateShasum(data), blockReason: '' };
    }

    const [scope, name] = getScopeAndName(fullname);
    const {
      etag,
      data: manifest,
      bytes,
      blockReason,
    } = isFullManifests
      ? await this.packageManagerService.listPackageFullManifests(scope, name, isSync)
      : await this.packageManagerService.listPackageAbbreviatedManifests(scope, name, isSync);
    if (bytes) return { etag, blockReason, data: bytes };

    const data = manifest ? Buffer.from(JSON.stringify(manifest)) : null;
    return { etag, blockReason, data };
  }

  private async getFullManifestsBytesWithJSONBuilder(fullname: string, isFullManifests: boolean) {
    const [scope, name] = getScopeAndName(fullname);
    if (isFullManifests) {
      return await this.packageManagerService.listPackageFullManifestsBuffer(scope, name);
    }
    return await this.packageManagerService.listPackageAbbreviatedManifestsBuffer(scope, name);
  }
}
