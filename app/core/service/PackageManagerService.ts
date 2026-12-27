import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';

import { JSONBuilder } from '@cnpmjs/packument';
import { AccessLevel, Inject, SingletonProto, type EventBus } from 'egg';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from 'egg/errors';
import npa from 'npm-package-arg';
import pMap from 'p-map';
import semver from 'semver';
import type { RequireAtLeastOne } from 'type-fest';

import { AbstractService } from '../../common/AbstractService.ts';
import {
  calculateIntegrity,
  calculateShasum,
  type Integrity,
  detectInstallScript,
  formatTarball,
  getFullname,
  getScopeAndName,
  hasShrinkWrapInTgz,
} from '../../common/PackageUtil.ts';
import type { ChangeRepository } from '../../repository/ChangeRepository.ts';
import type { DistRepository } from '../../repository/DistRepository.ts';
import type {
  AbbreviatedPackageJSONType,
  AbbreviatedPackageManifestType,
  AuthorType,
  PackageJSONType,
  PackageManifestType,
  PackageRepository,
} from '../../repository/PackageRepository.ts';
import type { PackageVersionBlockRepository } from '../../repository/PackageVersionBlockRepository.ts';
import type { PackageVersionDownloadRepository } from '../../repository/PackageVersionDownloadRepository.ts';
import type { PackageVersionFileRepository } from '../../repository/PackageVersionFileRepository.ts';
import { isDuplicateKeyError } from '../../repository/util/ErrorUtil.ts';
import { Change } from '../entity/Change.ts';
import type { Dist } from '../entity/Dist.ts';
import { HookEvent } from '../entity/HookEvent.ts';
import { Package } from '../entity/Package.ts';
import { PackageTag } from '../entity/PackageTag.ts';
import { PackageVersion } from '../entity/PackageVersion.ts';
import { PackageVersionBlock, PACKAGE_VERSION_BLOCK_TYPE_BUFFER } from '../entity/PackageVersionBlock.ts';
import type { Registry } from '../entity/Registry.ts';
import { Task } from '../entity/Task.ts';
import type { User } from '../entity/User.ts';
import {
  PACKAGE_ADDED,
  PACKAGE_BLOCKED,
  PACKAGE_MAINTAINER_CHANGED,
  PACKAGE_MAINTAINER_REMOVED,
  PACKAGE_MANIFESTS_RESET,
  PACKAGE_META_CHANGED,
  PACKAGE_TAG_ADDED,
  PACKAGE_TAG_CHANGED,
  PACKAGE_TAG_REMOVED,
  PACKAGE_UNBLOCKED,
  PACKAGE_UNPUBLISHED,
  PACKAGE_VERSION_ADDED,
  PACKAGE_VERSION_REMOVED,
} from '../event/index.ts';
import type { BugVersionService } from './BugVersionService.ts';
import type { CacheService } from './CacheService.ts';
import type { PackageVersionService } from './PackageVersionService.ts';
import type { RegistryManagerService } from './RegistryManagerService.ts';

const TOTAL = '@@TOTAL@@';
const SCOPE_TOTAL_PREFIX = '@@SCOPE@@:';
const DESCRIPTION_LIMIT = 1024 * 10;

interface TarballDelete {
  version: string;
  rev: string;
  packageVersionId: string;
}

// npm sends the packument _rev with every unpublish. A republish does not change it.
function packumentRev(pkg: Package) {
  return `${pkg.id}-${pkg.packageId}`;
}

function pendingUnpublish(pkg: Package) {
  return { path: `/pending-unpublishes/${pkg.packageId}.json` };
}

interface ManifestResult<T> {
  etag: string;
  data: T;
  bytes?: Buffer;
  blockReason: string;
}

function serializeManifest<T>(data: T, blockReason: string): ManifestResult<T> {
  const bytes = Buffer.from(JSON.stringify(data));
  return { etag: `"${calculateShasum(bytes)}"`, data, bytes, blockReason };
}

export interface PublishPackageCmd {
  // maintainer: Maintainer;
  scope: string;
  // name don't include scope
  name: string;
  version: string;
  description?: string;
  packageJson: PackageJSONType;
  registryId?: string;
  readme: string;
  // require content or localFile field
  dist: RequireAtLeastOne<
    {
      // package controller will use content field
      content?: Uint8Array;
      // sync worker will use localFile field
      localFile?: string;
    },
    'content' | 'localFile'
  >;
  tags?: string[];
  /**
   * private package or not
   */
  isPrivate: boolean;
  // only use on sync package
  publishTime?: Date;
  // only use on sync package for speed up https://github.com/cnpm/cnpmcore/issues/28
  skipRefreshPackageManifests?: boolean;
}

@SingletonProto({
  accessLevel: AccessLevel.PUBLIC,
})
export class PackageManagerService extends AbstractService {
  @Inject()
  private readonly eventBus: EventBus;
  @Inject()
  private readonly packageRepository: PackageRepository;
  @Inject()
  private readonly packageVersionBlockRepository: PackageVersionBlockRepository;
  @Inject()
  private readonly packageVersionDownloadRepository: PackageVersionDownloadRepository;
  @Inject()
  private readonly packageVersionFileRepository: PackageVersionFileRepository;
  @Inject()
  private readonly bugVersionService: BugVersionService;
  @Inject()
  private readonly cacheService: CacheService;
  @Inject()
  private readonly changeRepository: ChangeRepository;
  @Inject()
  private readonly distRepository: DistRepository;
  @Inject()
  private readonly registryManagerService: RegistryManagerService;
  @Inject()
  private readonly packageVersionService: PackageVersionService;

  private static downloadCounters = {};

  // Reset in-memory counters, used by test teardown to prevent cross-test pollution
  static resetDownloadCounters() {
    PackageManagerService.downloadCounters = {};
  }

  // support user publish private package and sync worker publish public package
  async publish(cmd: PublishPackageCmd, publisher: User) {
    if (this.config.cnpmcore.strictValidatePackageDeps) {
      await this._checkPackageDepsVersion(cmd.packageJson);
    }
    let pkg = await this.packageRepository.findPackage(cmd.scope, cmd.name);
    let isNewPackage = !pkg;
    if (pkg) {
      const existingVersion = await this.packageRepository.findPackageVersion(pkg.packageId, cmd.version);
      if (existingVersion) {
        throw new ForbiddenError(`Can't modify pre-existing version: ${pkg.fullname}@${existingVersion.version}`);
      }
      // update description
      // will read database twice to update description by model to entity and entity to model
      if (pkg.description !== cmd.description) {
        pkg.description = cmd.description || '';
      }

      /* c8 ignore next 3 */
      // package can be migrated into another registry
      if (cmd.registryId) {
        pkg.registryId = cmd.registryId;
      }
    } else {
      pkg = Package.create({
        scope: cmd.scope,
        name: cmd.name,
        isPrivate: cmd.isPrivate,
        description: cmd.description || '',
        registryId: cmd.registryId,
      });
    }

    // 防止 description 长度超过 db 限制
    if (pkg.description?.length > DESCRIPTION_LIMIT) {
      pkg.description = pkg.description.slice(0, DESCRIPTION_LIMIT);
    }
    await this.packageRepository.savePackage(pkg);
    // make sure cmd.packageJson.readme is deleted
    if ('readme' in cmd.packageJson) {
      delete cmd.packageJson.readme;
    }

    const publishTime = cmd.publishTime || new Date();

    // add _cnpmcore_publish_time field to cmd.packageJson
    if (!cmd.packageJson._cnpmcore_publish_time) {
      cmd.packageJson._cnpmcore_publish_time = publishTime;
    }
    if (!cmd.packageJson.publish_time) {
      cmd.packageJson.publish_time = publishTime.getTime();
    }
    if (cmd.packageJson._hasShrinkwrap === undefined) {
      const contentOrFile = cmd.dist.content || cmd.dist.localFile;
      if (contentOrFile) {
        cmd.packageJson._hasShrinkwrap = await hasShrinkWrapInTgz(contentOrFile);
      }
    }

    // override _npmUser field if is private package or _npmUser field not exists
    // otherwise avoid overriding _npmUser field from sync package, e.g.: oidc publish package
    // "_npmUser": {
    //   "name": "GitHub Actions",
    //   "email": "npm-oidc-no-reply@github.com",
    //   "trustedPublisher": {
    //     "id": "github",
    //     "oidcConfigId": "oidc:d0f693c3-ada3-4197-b34c-b7aaeb524f11"
    //   }
    // }
    if (cmd.isPrivate || !cmd.packageJson._npmUser) {
      // set _npmUser field to cmd.packageJson
      cmd.packageJson._npmUser = {
        // clean user scope prefix
        name: publisher.displayName,
        email: publisher.email,
      };
    }

    // add _registry_name field to cmd.packageJson
    const registry = await this.getSourceRegistry(pkg);
    if (registry) {
      cmd.packageJson._source_registry_name = registry.name;
    }

    // https://github.com/npm/registry/blob/master/docs/responses/package-metadata.md#abbreviated-version-object
    const hasInstallScript = detectInstallScript(cmd.packageJson) ? true : undefined;
    let tarDistIntegrity: Integrity;
    let tarDistSize = 0;
    if (cmd.dist.content) {
      const tarDistBytes = cmd.dist.content;
      tarDistIntegrity = await calculateIntegrity(tarDistBytes);
      tarDistSize = tarDistBytes.length;
    } else {
      // should has localFile
      const localFile = cmd.dist.localFile as string;
      const fileStat = await stat(localFile);
      tarDistIntegrity = await calculateIntegrity(localFile);
      tarDistSize = fileStat.size;
    }
    const tarDist = pkg.createTar(cmd.version, {
      size: tarDistSize,
      shasum: tarDistIntegrity.shasum,
      integrity: tarDistIntegrity.integrity,
    });
    if (cmd.dist.content) {
      await this.distRepository.saveDist(tarDist, cmd.dist.content);
    } else if (cmd.dist.localFile) {
      await this.distRepository.saveDist(tarDist, cmd.dist.localFile);
    }

    cmd.packageJson.dist = {
      ...cmd.packageJson.dist,
      tarball: formatTarball(this.config.cnpmcore.registry, pkg.scope, pkg.name, cmd.version),
      size: tarDistSize,
      shasum: tarDistIntegrity.shasum,
      integrity: tarDistIntegrity.integrity,
    };

    // https://github.com/npm/registry/blob/main/docs/responses/package-metadata.md#abbreviated-version-object
    // Abbreviated version object
    const abbreviated = JSON.stringify({
      name: cmd.packageJson.name,
      version: cmd.packageJson.version,
      deprecated: cmd.packageJson.deprecated,
      dependencies: cmd.packageJson.dependencies,
      acceptDependencies: cmd.packageJson.acceptDependencies,
      optionalDependencies: cmd.packageJson.optionalDependencies,
      devDependencies: cmd.packageJson.devDependencies,
      bundleDependencies: cmd.packageJson.bundleDependencies,
      peerDependencies: cmd.packageJson.peerDependencies,
      peerDependenciesMeta: cmd.packageJson.peerDependenciesMeta,
      bin: cmd.packageJson.bin,
      directories: cmd.packageJson.directories,
      os: cmd.packageJson.os,
      cpu: cmd.packageJson.cpu,
      libc: cmd.packageJson.libc,
      workspaces: cmd.packageJson.workspaces,
      dist: cmd.packageJson.dist,
      engines: cmd.packageJson.engines,
      _hasShrinkwrap: cmd.packageJson._hasShrinkwrap,
      hasInstallScript,
      funding: cmd.packageJson.funding,
      // https://github.com/cnpm/npminstall/blob/13efc7eec21a61e509226e3772bfb75cd5605612/lib/install_package.js#L176
      // npminstall require publish time to show the recently update versions
      publish_time: cmd.packageJson.publish_time,
      _source_registry_name: cmd.packageJson._source_registry_name,
      _npmUser: cmd.packageJson._npmUser,
    } as AbbreviatedPackageJSONType);
    const abbreviatedDistBytes = Buffer.from(abbreviated);
    const abbreviatedDistIntegrity = await calculateIntegrity(abbreviatedDistBytes);
    const readmeDistBytes = Buffer.from(cmd.readme);
    const readmeDistIntegrity = await calculateIntegrity(readmeDistBytes);
    const manifestDistBytes = Buffer.from(JSON.stringify(cmd.packageJson));
    const manifestDistIntegrity = await calculateIntegrity(manifestDistBytes);

    const pkgVersion = PackageVersion.create({
      packageId: pkg.packageId,
      version: cmd.version,
      publishTime,
      manifestDist: pkg.createManifest(cmd.version, {
        size: manifestDistBytes.length,
        shasum: manifestDistIntegrity.shasum,
        integrity: manifestDistIntegrity.integrity,
      }),
      readmeDist: pkg.createReadme(cmd.version, {
        size: readmeDistBytes.length,
        shasum: readmeDistIntegrity.shasum,
        integrity: readmeDistIntegrity.integrity,
      }),
      abbreviatedDist: pkg.createAbbreviated(cmd.version, {
        size: abbreviatedDistBytes.length,
        shasum: abbreviatedDistIntegrity.shasum,
        integrity: abbreviatedDistIntegrity.integrity,
      }),
      tarDist,
    });
    await Promise.all([
      this.distRepository.saveDist(pkgVersion.abbreviatedDist, abbreviatedDistBytes),
      this.distRepository.saveDist(pkgVersion.manifestDist, manifestDistBytes),
      this.distRepository.saveDist(pkgVersion.readmeDist, readmeDistBytes),
    ]);
    try {
      await this.packageRepository.createPackageVersion(pkgVersion);
    } catch (e) {
      if (isDuplicateKeyError(e)) {
        throw new ForbiddenError(`Can't modify pre-existing version: ${pkg.fullname}@${cmd.version}`);
      }
      throw e;
    }
    await this.packageRepository.savePackageMaintainer(pkg.packageId, publisher.userId);
    // dependency isolation (buffer) zone: hold a newly synced version invisible for a while
    // before it is auto-released. Decide first (pure), so PACKAGE_VERSION_ADDED is suppressed
    // — the event (and thus search index / changes stream / file sync) fires only when the
    // version is released. see RFC: https://github.com/cnpm/cnpmcore/issues/1057
    const shouldIsolate = this._shouldIsolateNewVersion(pkg, cmd);

    if (cmd.skipRefreshPackageManifests !== true) {
      await this.refreshPackageChangeVersionsToDists(pkg, [pkgVersion.version]);
    }
    if (cmd.tags) {
      for (const tag of cmd.tags) {
        await this.savePackageTag(pkg, tag, cmd.version, true);
        if (!shouldIsolate) {
          this.eventBus.emit(PACKAGE_VERSION_ADDED, pkg.fullname, pkgVersion.version, tag);
        }
      }
    } else if (!shouldIsolate) {
      this.eventBus.emit(PACKAGE_VERSION_ADDED, pkg.fullname, pkgVersion.version, undefined);
    }

    // isolate AFTER the normal publish flow has built manifestsDist + tags (identical to a
    // non-isolated publish up to here), then hide the version. Doing it here — rather than
    // before the refresh — avoids the new-package case where the only version is isolated and
    // manifestsDist is never created (which crashes savePackageTag).
    if (shouldIsolate) {
      await this._isolateNewVersion(pkg, cmd, pkgVersion.version);
    }

    if (isNewPackage) {
      this.eventBus.emit(PACKAGE_ADDED, pkg.fullname);
    }

    return pkgVersion;
  }

  // Decide whether a newly published/synced version should enter the dependency isolation buffer.
  private _shouldIsolateNewVersion(pkg: Package, cmd: PublishPackageCmd): boolean {
    const config = this.config.cnpmcore;
    if (!config.enableDependencyIsolation) return false;
    // buffer enforcement reuses version-level block; without it the version can't be hidden
    if (!config.enableBlockPackageVersion) return false;
    const duration = config.dependencyIsolationDuration;
    if (!duration || duration <= 0) return false;
    // only isolate external/synced (public) versions, never user-published private packages
    if (cmd.isPrivate) return false;
    // allowlist: trusted packages skip the buffer (analogous to pnpm minimumReleaseAgeExclude)
    if (this._isDependencyIsolationExcluded(pkg.fullname)) return false;
    return true;
  }

  // Persist a buffer block record (type='buffer', expiredAt) and hide the version from the manifest.
  private async _isolateNewVersion(pkg: Package, cmd: PublishPackageCmd, version: string): Promise<void> {
    const duration = this.config.cnpmcore.dependencyIsolationDuration as number;
    const expiredAt = new Date(Date.now() + duration);
    const block = PackageVersionBlock.create({
      packageId: pkg.packageId,
      version,
      reason: `[buffer] in dependency isolation zone, release at ${expiredAt.toISOString()}`,
      type: PACKAGE_VERSION_BLOCK_TYPE_BUFFER,
      expiredAt,
    });
    await this.packageVersionBlockRepository.savePackageVersionBlock(block);
    // hide it now for the user-publish path (manifestsDist already built above). the sync path
    // (skipRefreshPackageManifests) leaves it to the batch refresh, which is block-aware.
    if (cmd.skipRefreshPackageManifests !== true) {
      await this._refreshPackageManifestsToDists(pkg);
    }
    this.logger.info(
      '[packageManagerService.isolateNewVersion] packageId: %s, version: %s, release at: %s',
      pkg.packageId,
      version,
      expiredAt.toISOString(),
    );
  }

  // Match `dependencyIsolationExclude` rules: exact name (`lodash`, `@scope/pkg`) or scope wildcard (`@scope/*`)
  private _isDependencyIsolationExcluded(fullname: string): boolean {
    const list = this.config.cnpmcore.dependencyIsolationExclude;
    if (!list || list.length === 0) return false;
    const [scope] = getScopeAndName(fullname);
    return list.some((rule) => {
      if (rule === fullname) return true;
      if (rule.endsWith('/*')) return scope !== '' && scope === rule.slice(0, -2);
      return false;
    });
  }

  async blockPackageByFullname(name: string, reason: string) {
    const [scope, pkgName] = getScopeAndName(name);
    const pkg = await this.packageRepository.findPackage(scope, pkgName);
    if (!pkg) {
      throw new NotFoundError(`Package name(${name}) not found`);
    }
    return await this.blockPackage(pkg, reason);
  }

  async blockPackage(pkg: Package, reason: string) {
    let block = await this.packageVersionBlockRepository.findPackageBlock(pkg.packageId);
    if (block) {
      block.reason = reason;
    } else {
      block = PackageVersionBlock.create({
        packageId: pkg.packageId,
        version: '*',
        reason,
      });
    }
    await this.packageVersionBlockRepository.savePackageVersionBlock(block);
    if (pkg.manifestsDist && pkg.abbreviatedsDist) {
      if (this.config.cnpmcore.experimental.enableJSONBuilder) {
        const fullManifestsBuilder = await this.distRepository.readDistBytesToJSONBuilder(pkg.manifestsDist);
        if (fullManifestsBuilder) {
          fullManifestsBuilder.setIn(['block'], reason);
        }
        const abbreviatedManifestsBuilder = await this.distRepository.readDistBytesToJSONBuilder(pkg.abbreviatedsDist);
        if (abbreviatedManifestsBuilder) {
          abbreviatedManifestsBuilder.setIn(['block'], reason);
        }
        await this._updatePackageManifestsToDistsWithBuilder(pkg, fullManifestsBuilder, abbreviatedManifestsBuilder);
      } else {
        const fullManifests = await this.distRepository.readDistBytesToJSON<PackageManifestType>(pkg.manifestsDist);
        if (fullManifests) {
          fullManifests.block = reason;
        }
        const abbreviatedManifests = await this.distRepository.readDistBytesToJSON<AbbreviatedPackageManifestType>(
          pkg.abbreviatedsDist,
        );
        if (abbreviatedManifests) {
          abbreviatedManifests.block = reason;
        }
        await this._updatePackageManifestsToDists(pkg, fullManifests || null, abbreviatedManifests || null);
      }
      this.eventBus.emit(PACKAGE_BLOCKED, pkg.fullname);
      this.logger.info('[packageManagerService.blockPackage:success] packageId: %s, reason: %j', pkg.packageId, reason);
    }
    return block;
  }

  async unblockPackageByFullname(name: string) {
    const [scope, pkgName] = getScopeAndName(name);
    const pkg = await this.packageRepository.findPackage(scope, pkgName);
    if (!pkg) {
      throw new NotFoundError(`Package name(${name}) not found`);
    }
    return await this.unblockPackage(pkg);
  }

  async unblockPackage(pkg: Package) {
    const block = await this.packageVersionBlockRepository.findPackageVersionBlock(pkg.packageId, '*');
    if (block) {
      await this.packageVersionBlockRepository.removePackageVersionBlock(block.packageVersionBlockId);
    }
    if (pkg.manifestsDist && pkg.abbreviatedsDist) {
      if (this.config.cnpmcore.experimental.enableJSONBuilder) {
        const fullManifestsBuffer = await this.distRepository.readDistBytesToBuffer(pkg.manifestsDist);
        let fullManifestsBuilder: JSONBuilder | undefined;
        if (fullManifestsBuffer) {
          fullManifestsBuilder = new JSONBuilder(fullManifestsBuffer);
          fullManifestsBuilder.deleteIn(['block']);
        }
        const abbreviatedManifestsBuffer = await this.distRepository.readDistBytesToBuffer(pkg.abbreviatedsDist);
        let abbreviatedManifestsBuilder: JSONBuilder | undefined;
        if (abbreviatedManifestsBuffer) {
          abbreviatedManifestsBuilder = new JSONBuilder(abbreviatedManifestsBuffer);
          abbreviatedManifestsBuilder.deleteIn(['block']);
        }
        await this._updatePackageManifestsToDistsWithBuilder(pkg, fullManifestsBuilder, abbreviatedManifestsBuilder);
      } else {
        const fullManifests = await this.distRepository.readDistBytesToJSON<PackageManifestType>(pkg.manifestsDist);
        if (fullManifests) {
          fullManifests.block = undefined;
        }
        const abbreviatedManifests = await this.distRepository.readDistBytesToJSON<AbbreviatedPackageManifestType>(
          pkg.abbreviatedsDist,
        );
        if (abbreviatedManifests) {
          abbreviatedManifests.block = undefined;
        }
        await this._updatePackageManifestsToDists(pkg, fullManifests || null, abbreviatedManifests || null);
      }
      this.eventBus.emit(PACKAGE_UNBLOCKED, pkg.fullname);
      this.logger.info('[packageManagerService.unblockPackage:success] packageId: %s', pkg.packageId);
    }
  }

  async blockPackageVersion(pkg: Package, version: string, reason: string) {
    // Check if manifests exist
    if (!pkg.manifestsDist || !pkg.abbreviatedsDist) {
      throw new Error(`Package "${pkg.fullname}" manifests not found`);
    }

    // Check if package-level block exists
    const packageBlock = await this.packageVersionBlockRepository.findPackageBlock(pkg.packageId);
    if (packageBlock) {
      throw new ForbiddenError(
        `Package "${pkg.fullname}" is already blocked at package-level, cannot block individual versions`,
      );
    }

    // Check if version exists
    const pkgVersion = await this.packageRepository.findPackageVersion(pkg.packageId, version);
    if (!pkgVersion) {
      throw new NotFoundError(`Version ${version} not found for package ${pkg.fullname}`);
    }

    let block = await this.packageVersionBlockRepository.findPackageVersionBlockExact(pkg.packageId, version);
    if (block) {
      block.reason = reason;
      // a permanent block always overrides a dependency-isolation buffer record
      block.type = null;
      block.expiredAt = null;
    } else {
      block = PackageVersionBlock.create({
        packageId: pkg.packageId,
        version,
        reason,
      });
    }
    await this.packageVersionBlockRepository.savePackageVersionBlock(block);

    // Refresh manifests to update dist files (will filter blocked versions and update dist-tags)
    await this._refreshPackageManifestsToDists(pkg);

    this.eventBus.emit(PACKAGE_BLOCKED, pkg.fullname);
    this.logger.info(
      '[packageManagerService.blockPackageVersion:success] packageId: %s, version: %s, reason: %j',
      pkg.packageId,
      version,
      reason,
    );

    return block;
  }

  async unblockPackageVersion(pkg: Package, version: string) {
    // Check if manifests exist
    if (!pkg.manifestsDist || !pkg.abbreviatedsDist) {
      throw new Error(`Package "${pkg.fullname}" manifests not found`);
    }

    const block = await this.packageVersionBlockRepository.findPackageVersionBlockExact(pkg.packageId, version);
    if (block) {
      await this.packageVersionBlockRepository.removePackageVersionBlock(block.packageVersionBlockId);
    }

    // Refresh manifests to update dist files (will restore unblocked version and update dist-tags)
    await this._refreshPackageManifestsToDists(pkg);

    this.eventBus.emit(PACKAGE_UNBLOCKED, pkg.fullname);
    if (block) {
      // the version becomes visible again -> emit PACKAGE_VERSION_ADDED so consumers that only
      // listen to it (changes stream / store-manifest / unpkg file sync) pick it up. Needed
      // because an isolated version's PACKAGE_VERSION_ADDED was suppressed at publish; if it was
      // permanently blocked and is now unblocked, this is the first time the event fires for it.
      this.eventBus.emit(PACKAGE_VERSION_ADDED, pkg.fullname, version, undefined);
    }
    this.logger.info(
      '[packageManagerService.unblockPackageVersion:success] packageId: %s, version: %s',
      pkg.packageId,
      version,
    );
  }

  /**
   * Idempotently set whether a package version is available (visible) to the outside, for
   * external decision sources (e.g. a deployment's security scan).
   * - available=false: permanently block; if the version is currently in the dependency-isolation
   *   buffer, the buffer record is overwritten to a permanent block (type=null, no auto-release).
   * - available=true: only lifts a PERMANENT block. It deliberately does NOT release a buffer
   *   record — automated "make available" must not let a version escape the isolation window
   *   ahead of its timer. Buffer release is owned by the timer (releaseBufferedVersions); an
   *   admin can still force-release via unblockPackageVersion (the explicit escape channel).
   */
  async ensurePackageVersionAvailability(
    pkg: Package,
    version: string,
    available: boolean,
    reason?: string,
  ): Promise<{ changed: boolean }> {
    const existing = await this.packageVersionBlockRepository.findPackageVersionBlockExact(pkg.packageId, version);
    if (available) {
      if (!existing) return { changed: false };
      // never spring a buffered version out of isolation here (no automated escape)
      if (existing.isBuffer) return { changed: false };
      await this.unblockPackageVersion(pkg, version);
      return { changed: true };
    }
    // make unavailable (permanent block)
    if (existing && !existing.isBuffer && existing.reason === (reason ?? '')) {
      return { changed: false };
    }
    await this.blockPackageVersion(pkg, version, reason ?? '');
    return { changed: true };
  }

  /**
   * Dependency isolation: release expired buffer versions of a single package in one batch.
   * Only records still of type='buffer' are released (a record overwritten to a permanent
   * block is left alone). The package manifest is rebuilt once for the whole batch (the
   * rebuild is O(versions) regardless of how many are released), then PACKAGE_VERSION_ADDED
   * is emitted per released version so search / changes stream / file sync pick them up.
   * Idempotent: already-removed / no-longer-buffer versions are skipped.
   */
  async releaseBufferedVersions(packageId: string, versions: string[]): Promise<string[]> {
    const pkg = await this.packageRepository.findPackageByPackageId(packageId);
    if (!pkg) return [];
    const released: { version: string; reason: string; expiredAt: Date | null }[] = [];
    for (const version of versions) {
      const block = await this.packageVersionBlockRepository.findPackageVersionBlockExact(packageId, version);
      if (!block || !block.isBuffer) continue;
      // atomically remove only while it is still a buffer row: a concurrent permanent block
      // (ensurePackageVersionAvailability(false) / blockPackageVersion sets type=null) must win
      // this race and keep the version hidden.
      const removed = await this.packageVersionBlockRepository.removeBufferBlock(block.packageVersionBlockId);
      if (!removed) continue;
      // only emit a publish event for a version that still exists; an orphan buffer row left by
      // an unpublished version is cleaned up above without a phantom PACKAGE_VERSION_ADDED.
      const pkgVersion = await this.packageRepository.findPackageVersion(packageId, version);
      if (pkgVersion) {
        released.push({ version, reason: block.reason, expiredAt: block.expiredAt });
      }
    }
    if (released.length === 0) return [];
    try {
      // rebuild the package manifest once for the whole batch (restores released versions + dist-tags)
      await this._refreshPackageManifestsToDists(pkg);
    } catch (err) {
      // the manifest rebuild (NFS write) is the only non-transactional step. if it fails after the
      // buffer rows were removed, re-create them so the dispatcher re-enqueues and retries — keeping
      // DB rows as the release source-of-truth instead of leaving the version permanently stale.
      for (const r of released) {
        await this.packageVersionBlockRepository.savePackageVersionBlock(
          PackageVersionBlock.create({
            packageId,
            version: r.version,
            reason: r.reason,
            type: PACKAGE_VERSION_BLOCK_TYPE_BUFFER,
            expiredAt: r.expiredAt ?? new Date(0),
          }),
        );
      }
      throw err;
    }
    // emit only after a successful refresh, so a failed rebuild never produces phantom events
    this.eventBus.emit(PACKAGE_UNBLOCKED, pkg.fullname);
    for (const r of released) {
      this.eventBus.emit(PACKAGE_VERSION_ADDED, pkg.fullname, r.version, undefined);
    }
    const releasedVersions = released.map((r) => r.version);
    this.logger.info(
      '[packageManagerService.releaseBufferedVersions:success] packageId: %s, released: %j',
      packageId,
      releasedVersions,
    );
    return releasedVersions;
  }

  async replacePackageMaintainersAndDist(pkg: Package, maintainers: User[]) {
    await this.packageRepository.replacePackageMaintainers(
      pkg.packageId,
      maintainers.map((m) => m.userId),
    );
    await this.refreshPackageMaintainersToDists(pkg);
    this.eventBus.emit(PACKAGE_MAINTAINER_CHANGED, pkg.fullname, maintainers);
  }

  async savePackageMaintainers(pkg: Package, maintainers: User[]): Promise<boolean> {
    let hasNewRecord = false;
    for (const maintainer of maintainers) {
      const newRecord = await this.packageRepository.savePackageMaintainer(pkg.packageId, maintainer.userId);
      if (newRecord) {
        hasNewRecord = true;
      }
    }
    if (hasNewRecord) {
      this.eventBus.emit(PACKAGE_MAINTAINER_CHANGED, pkg.fullname, maintainers);
    }
    return hasNewRecord;
  }

  async removePackageMaintainer(pkg: Package, maintainer: User) {
    await this.packageRepository.removePackageMaintainer(pkg.packageId, maintainer.userId);
    this.eventBus.emit(PACKAGE_MAINTAINER_REMOVED, pkg.fullname, maintainer.name);
  }

  async refreshPackageMaintainersToDists(pkg: Package) {
    await this._refreshPackageManifestRootAttributeOnlyToDists(pkg, 'maintainers');
  }

  async refreshPackageDistTagsToDists(pkg: Package) {
    await this._refreshPackageManifestRootAttributeOnlyToDists(pkg, 'dist-tags');
  }

  async listPackageFullManifests(scope: string, name: string, isSync = false) {
    return await this._listPackageFullOrAbbreviatedManifests<PackageManifestType>(scope, name, true, isSync);
  }

  async listPackageFullManifestsBuffer(scope: string, name: string) {
    return await this._listPackageFullOrAbbreviatedManifestsBuffer(scope, name, true);
  }

  async listPackageAbbreviatedManifests(scope: string, name: string, isSync = false) {
    return await this._listPackageFullOrAbbreviatedManifests(scope, name, false, isSync);
  }

  async listPackageAbbreviatedManifestsBuffer(scope: string, name: string) {
    return await this._listPackageFullOrAbbreviatedManifestsBuffer(scope, name, false);
  }

  async showPackageVersionByVersionOrTag(
    scope: string,
    name: string,
    spec: string,
  ): Promise<{
    blockReason?: string;
    pkg?: Package;
    packageVersion?: PackageVersion | null;
  }> {
    const pkg = await this.packageRepository.findPackage(scope, name);
    if (!pkg) return {};
    const block = await this.packageVersionBlockRepository.findPackageBlock(pkg.packageId);
    if (block) {
      return { blockReason: block.reason, pkg };
    }
    const fullname = getFullname(scope, name);
    const result = npa(`${fullname}@${spec}`);
    const version = await this.packageVersionService.getVersion(result);
    if (!version) {
      return {};
    }
    // version-level block (incl. dependency-isolation buffer)
    if (this.config.cnpmcore.enableBlockPackageVersion) {
      const versionBlock = await this.packageVersionBlockRepository.findPackageVersionBlockExact(
        pkg.packageId,
        version,
      );
      if (versionBlock) {
        return { blockReason: versionBlock.reason, pkg };
      }
    }
    const packageVersion = await this.packageRepository.findPackageVersion(pkg.packageId, version);
    return { packageVersion, pkg };
  }

  async showPackageVersionManifest(scope: string, name: string, spec: string, isSync = false, isFullManifests = false) {
    const pkg = await this.packageRepository.findPackage(scope, name);
    if (!pkg) return {};
    const block = await this.packageVersionBlockRepository.findPackageBlock(pkg.packageId);
    if (block) {
      return { blockReason: block.reason, pkg };
    }
    const fullname = getFullname(scope, name);
    const result = npa(`${fullname}@${spec}`);
    // version-level block (incl. dependency-isolation buffer)
    if (this.config.cnpmcore.enableBlockPackageVersion) {
      const version = await this.packageVersionService.getVersion(result);
      if (version) {
        const versionBlock = await this.packageVersionBlockRepository.findPackageVersionBlockExact(
          pkg.packageId,
          version,
        );
        if (versionBlock) {
          return { blockReason: versionBlock.reason, pkg };
        }
      }
    }
    const manifest = await this.packageVersionService.readManifest(pkg.packageId, result, isFullManifests, !isSync);
    return { manifest, blockReason: null, pkg };
  }

  async downloadPackageVersionTar(packageVersion: PackageVersion) {
    return await this.distRepository.downloadDist(packageVersion.tarDist);
  }

  // excludeFromAggregates: team-private package downloads are not added to the public total/scope counters
  public plusPackageVersionCounter(fullname: string, version: string, excludeFromAggregates = false) {
    // set counter + 1, schedule will store them into database
    const counters: Record<string, Record<string, number>> = PackageManagerService.downloadCounters;
    if (!counters[fullname]) counters[fullname] = {};
    counters[fullname][version] = (counters[fullname][version] || 0) + 1;
    if (excludeFromAggregates) return;
    // Total
    const ALL = '*';
    if (!counters[TOTAL]) counters[TOTAL] = {};
    counters[TOTAL][ALL] = (counters[TOTAL][ALL] || 0) + 1;
    // scope total
    const scope = getScopeAndName(fullname)[0];
    if (scope) {
      const scopeKey = `${SCOPE_TOTAL_PREFIX}${scope}`;
      if (!counters[scopeKey]) counters[scopeKey] = {};
      counters[scopeKey][ALL] = (counters[scopeKey][ALL] || 0) + 1;
    }
  }

  // will be call by schedule/SavePackageVersionDownloadCounter.ts
  async savePackageVersionCounters() {
    // { [fullname]: { [version]: number } }
    const counters: Record<string, Record<string, number>> = PackageManagerService.downloadCounters;
    const fullnames = Object.keys(counters);
    if (fullnames.length === 0) return;

    PackageManagerService.downloadCounters = {};
    this.logger.info('[packageManagerService.savePackageVersionCounters:saving] %d fullnames', fullnames.length);

    let total = 0;
    for (const fullname in counters) {
      const versions = counters[fullname];
      let packageId: string | null = null;
      if (fullname === TOTAL) {
        packageId = 'total';
      } else if (fullname.startsWith(SCOPE_TOTAL_PREFIX)) {
        packageId = fullname.replace(SCOPE_TOTAL_PREFIX, '');
      } else {
        // find packageId from fullname
        const [scope, name] = getScopeAndName(fullname);
        packageId = await this.packageRepository.findPackageId(scope, name);
      }
      if (!packageId) continue;

      for (const version in versions) {
        const counter = versions[version];
        await this.packageVersionDownloadRepository.plus(packageId, version, counter);
        total += counter;
      }
    }
    this.logger.info('[packageManagerService.savePackageVersionCounters:saved] %d total', total);
  }

  public async saveDeprecatedVersions(pkg: Package, deprecatedList: { version: string; deprecated?: string }[]) {
    const updateVersions: string[] = [];
    for (const { version, deprecated } of deprecatedList) {
      const pkgVersion = await this.packageRepository.findPackageVersion(pkg.packageId, version);
      if (!pkgVersion) continue;
      const message = deprecated === '' ? undefined : deprecated;
      await this._mergeManifestDist(pkgVersion.manifestDist, {
        deprecated: message,
      });
      await this._mergeManifestDist(pkgVersion.abbreviatedDist, {
        deprecated: message,
      });
      await this.packageRepository.savePackageVersion(pkgVersion);
      updateVersions.push(version);
    }
    await this.refreshPackageChangeVersionsToDists(pkg, updateVersions);
    this.eventBus.emit(PACKAGE_META_CHANGED, pkg.fullname, {
      deprecateds: deprecatedList,
    });
  }

  public async savePackageVersionManifest(pkgVersion: PackageVersion, mergeManifest: object, mergeAbbreviated: object) {
    await this._mergeManifestDist(pkgVersion.manifestDist, mergeManifest);
    await this._mergeManifestDist(pkgVersion.abbreviatedDist, mergeAbbreviated);
    await this.packageRepository.savePackageVersion(pkgVersion);
  }

  public async savePackageVersionManifestWithBuilder(
    pkgVersion: PackageVersion,
    manifestBuilder: JSONBuilder,
    abbreviatedBuilder?: JSONBuilder,
  ) {
    const manifestBytes = manifestBuilder.build();
    const manifestIntegrity = await calculateIntegrity(manifestBytes);
    pkgVersion.manifestDist.size = manifestBytes.length;
    pkgVersion.manifestDist.shasum = manifestIntegrity.shasum;
    pkgVersion.manifestDist.integrity = manifestIntegrity.integrity;
    await this.distRepository.saveDist(pkgVersion.manifestDist, manifestBytes);
    if (abbreviatedBuilder) {
      const abbreviatedBytes = abbreviatedBuilder.build();
      const abbreviatedIntegrity = await calculateIntegrity(abbreviatedBytes);
      pkgVersion.abbreviatedDist.size = abbreviatedBytes.length;
      pkgVersion.abbreviatedDist.shasum = abbreviatedIntegrity.shasum;
      pkgVersion.abbreviatedDist.integrity = abbreviatedIntegrity.integrity;
      await this.distRepository.saveDist(pkgVersion.abbreviatedDist, abbreviatedBytes);
    }
    await this.packageRepository.savePackageVersion(pkgVersion);
  }

  /**
   * save package version readme
   */
  public async savePackageVersionReadme(pkgVersion: PackageVersion, readmeFile: string) {
    await this.distRepository.saveDist(pkgVersion.readmeDist, readmeFile);
    this.logger.info(
      '[PackageManagerService.savePackageVersionReadme] save packageVersionId:%s readme:%s to dist:%s',
      pkgVersion.packageVersionId,
      readmeFile,
      pkgVersion.readmeDist.distId,
    );
  }

  public async savePackageReadme(pkg: Package, readmeFile: string) {
    if (!pkg.manifestsDist) return;

    // The latest-tag event can finish extracting the README after unpublish.
    const readme = await readFile(readmeFile, 'utf8');

    if (this.config.cnpmcore.experimental.enableJSONBuilder) {
      const fullManifestsBuilder = await this.distRepository.readDistBytesToJSONBuilder(pkg.manifestsDist);
      if (!fullManifestsBuilder || fullManifestsBuilder.hasIn(['time', 'unpublished'])) return;

      fullManifestsBuilder.setIn(['readme'], readme);
      await this._updatePackageManifestsToDistsWithBuilder(pkg, fullManifestsBuilder, undefined);
    } else {
      const fullManifests = await this.distRepository.readDistBytesToJSON<PackageManifestType>(pkg.manifestsDist);
      if (!fullManifests || fullManifests.time?.unpublished) return;

      fullManifests.readme = readme;
      await this._updatePackageManifestsToDists(pkg, fullManifests, null);
    }

    this.logger.info(
      '[PackageManagerService.savePackageReadme] save packageId:%s readme, size: %s',
      pkg.packageId,
      readme.length,
    );
  }

  private async _removePackageVersionAndDist(pkg: Package, version: string, pkgVersion: PackageVersion | null) {
    // A storage object can outlive its version or dist row. Derive paths only for valid versions.
    const paths = new Set(semver.valid(version) ? pkg.versionDistPaths(version) : []);
    if (pkgVersion) {
      for (const dist of [
        pkgVersion.abbreviatedDist,
        pkgVersion.manifestDist,
        pkgVersion.readmeDist,
        pkgVersion.tarDist,
      ]) {
        if (dist?.path) paths.add(dist.path);
      }
    }
    await Promise.all(Array.from(paths, (path) => this.distRepository.destroyDist({ path })));
    if (!pkgVersion) return;

    // Keep the file records until every object has been removed so a failed unpublish can be retried.
    const fileDistIds = await this.packageVersionFileRepository.listPackageVersionFileDistIds(
      pkgVersion.packageVersionId,
    );
    for await (const dists of this.packageVersionFileRepository.listFileDists(fileDistIds)) {
      await pMap(dists, (dist) => this.distRepository.destroyDist(dist), { concurrency: 8 });
    }
    // remove from repository
    await this.packageVersionFileRepository.removePackageVersionFiles(pkgVersion.packageVersionId, fileDistIds);
    await this.packageRepository.removePackageVersion(pkgVersion);
    this.logger.info(
      '[packageManagerService.removePackageVersionAndDist:success] packageVersionId: %s',
      pkgVersion.packageVersionId,
    );
  }

  private async _readManifestForUnpublish(dist?: Pick<Dist, 'path'>, knownVersions?: Set<string>) {
    if (!dist?.path) return;
    try {
      const bytes = await this.distRepository.readDistBytesToBuffer(dist);
      if (!bytes?.length) return;
      const manifest = JSON.parse(bytes.toString()) as PackageManifestType & {
        changeId?: string;
        tarball?: TarballDelete;
      };
      for (const version of Object.keys(manifest?.versions ?? {})) knownVersions?.add(version);
      if (manifest?.time?.unpublished) {
        const { time, changeId, tarball } = manifest;
        return { time, bytes, changeId, tarball };
      }
    } catch (err) {
      // A missing or invalid manifest must not prevent removal of the remaining files.
      if (err.status === 404 || err.code === 'ENOENT') return;
      if (!(err instanceof SyntaxError)) throw err;
      this.logger.warn('[packageManagerService.unpublishPackage] Cannot read %s: %s', dist.path, err.message);
    }
  }

  public async resumeTarballUnpublish(pkg: Package, version: string, rev: string) {
    const versions = await this.packageRepository.listPackageVersionNames(pkg.packageId);
    if (versions.length > 0 && rev === packumentRev(pkg)) return false;
    const pending = await this._readManifestForUnpublish(pendingUnpublish(pkg));
    const tarball = pending?.tarball;
    if (tarball?.version !== version || tarball.rev !== rev) return false;
    if (versions.length > 0) {
      // The first attempt can also fail before it removes the version.
      const current = await this.packageRepository.findPackageVersion(pkg.packageId, version);
      if (!current || current.packageVersionId === tarball.packageVersionId) return false;
      throw new ConflictError(`${pkg.fullname}@${version} has been republished`);
    }
    await this.unpublishPackage(pkg);
    return true;
  }

  public async unpublishPackage(pkg: Package, tarball?: TarballDelete) {
    const versions = await this.packageRepository.listPackageVersionNames(pkg.packageId);
    const tags = await this.packageRepository.listPackageTags(pkg.packageId);
    // A previous attempt may have deleted the rows before replacing both manifests.
    const knownVersions = new Set(versions);
    for (const tag of tags) knownVersions.add(tag.version);
    const full = await this._readManifestForUnpublish(pkg.manifestsDist, knownVersions);
    const abbreviated = await this._readManifestForUnpublish(pkg.abbreviatedsDist, knownVersions);

    // Either surviving manifest can repair the other. A pending operation takes precedence
    // because the worker may have stopped between writing the manifests and recording the change.
    // While versions exist, a marker can only be left over from an earlier operation.
    const pending = pendingUnpublish(pkg);
    const previous = versions.length === 0 ? await this._readManifestForUnpublish(pending) : undefined;
    const completed = versions.length === 0 && !previous ? (full ?? abbreviated) : undefined;
    const originalTime = previous?.time ?? completed?.time;
    const time = {
      created: originalTime?.created ?? pkg.createdAt,
      modified: originalTime?.modified ?? pkg.updatedAt,
      unpublished: originalTime?.unpublished ?? new Date(),
    };
    let change: Change | undefined;
    if (!completed) {
      change = Change.create({ type: PACKAGE_UNPUBLISHED, targetName: pkg.fullname, data: {} });
      if (previous?.changeId) {
        change.changeId = previous.changeId;
      } else {
        // Save the marker before removing anything, so that a retry can finish from any point.
        const marker = { time, changeId: change.changeId, tarball };
        await this.distRepository.saveDist(pending, Buffer.from(JSON.stringify(marker)));
      }
    }

    for (const version of knownVersions) {
      const pkgVersion = await this.packageRepository.findPackageVersion(pkg.packageId, version);
      await this._removePackageVersionAndDist(pkg, version, pkgVersion);
    }
    await this.packageRepository.removeUnpublishedPackageMetadata(pkg.packageId);
    await this._saveEmptyManifests(pkg, time, { force: !!change, full: full?.bytes, abbreviated: abbreviated?.bytes });
    if (change) {
      await this._finishUnpublish(pkg, change);
    } else {
      await this.cacheService.removeCache(pkg.fullname);
      this.logger.info(`[packageManagerService.unpublishPackage:skip] ${pkg.packageId} already unpublished`);
    }
    return versions.length;
  }

  // forceSyncHistory removes the last version and then publishes it again. Keep the tags, and don't
  // mark the package as unpublished: a downstream registry that syncs it now would remove it, and
  // a later unpublish would look completed if the replacement fails.
  private async _removeLastVersionForReplacement(pkg: Package, pkgVersion: PackageVersion) {
    // A marker left over from an earlier unpublish must not pass for the next one.
    await this.distRepository.destroyDist(pendingUnpublish(pkg));
    await this._removePackageVersionAndDist(pkg, pkgVersion.version, pkgVersion);
    await this._saveEmptyManifests(pkg, { created: pkg.createdAt, modified: pkg.updatedAt }, { force: true });
    // A sync task holds its events until it ends, also when it fails. Until then the cached manifests
    // keep installs working while the versions are downloaded again.
    this.eventBus.emit(PACKAGE_MANIFESTS_RESET, pkg.fullname);
  }

  private async _saveEmptyManifests(
    pkg: Package,
    time: PackageManifestType['time'],
    { force, full, abbreviated }: { force: boolean; full?: Buffer; abbreviated?: Buffer },
  ) {
    // keep dist-tags for forward compatibility
    // https://github.com/cnpm/cnpmjs.org/blob/ad622d55e384743b48e79bb6aec574a7f354ee9f/controllers/sync_module_worker.js#L828
    const bytes = Buffer.from(JSON.stringify({ _id: pkg.fullname, name: pkg.fullname, time, 'dist-tags': {} }));
    const info = { size: bytes.length, ...(await calculateIntegrity(bytes)) };
    const descriptionChanged = !!pkg.description;
    pkg.description = '';
    if (!pkg.manifestsDist?.path) pkg.manifestsDist = pkg.createFullManifests(info);
    if (!pkg.abbreviatedsDist?.path) pkg.abbreviatedsDist = pkg.createAbbreviatedManifests(info);
    for (const [dist, manifest] of [
      [pkg.manifestsDist, full],
      [pkg.abbreviatedsDist, abbreviated],
    ] as const) {
      const isFull = dist === pkg.manifestsDist;
      if (!manifest?.equals(bytes)) await this.distRepository.saveDist(dist, bytes);
      const matches = dist.size === info.size && dist.shasum === info.shasum && dist.integrity === info.integrity;
      if (!force && dist.id && matches && !(isFull && descriptionChanged)) continue;
      Object.assign(dist, info);
      await this.packageRepository.savePackageDist(pkg, isFull);
    }
  }

  private async _finishUnpublish(pkg: Package, change: Change) {
    try {
      await this.cacheService.removeCache(pkg.fullname);
    } catch (err) {
      // The event handler clears the cache too.
      this.logger.warn(
        '[packageManagerService.unpublishPackage] Cache cleanup failed for %s: %s',
        pkg.fullname,
        err.message,
      );
    }
    const hookTask = this.config.cnpmcore.hookEnable
      ? Task.createCreateHookTask(HookEvent.createUnpublishEvent(pkg.fullname, change.changeId))
      : undefined;
    const added = await this.changeRepository.addChangeOnce(change, hookTask);
    // An earlier attempt may have stopped before the search index and cache listeners ran, and they
    // can run again. Only the webhook must not be sent twice.
    this.eventBus.emit(PACKAGE_UNPUBLISHED, pkg.fullname, { hookTask: added ? hookTask : undefined });
    // Storage may finish the delete even if the response is lost. A surviving marker
    // will reuse the committed change ID on the next attempt.
    const pending = pendingUnpublish(pkg);
    try {
      await this.distRepository.destroyDist(pending);
    } catch (err) {
      this.logger.warn('[packageManagerService.unpublishPackage] Cannot clear %s: %s', pending.path, err.message);
    }
    this.logger.info(
      '[packageManagerService.unpublishPackage:success] packageId: %s, fullname: %s',
      pkg.packageId,
      pkg.fullname,
    );
  }

  public async removePackageVersion(
    pkg: Package,
    pkgVersion: PackageVersion,
    skipRefreshPackageManifests = false,
    skipChangeEvent = false,
    tarballRev?: string,
  ) {
    const currentVersions = await this.packageRepository.listPackageVersionNames(pkg.packageId);
    // only one version, unpublish the package
    if (currentVersions.length === 1 && currentVersions[0] === pkgVersion.version) {
      if (skipChangeEvent) {
        await this._removeLastVersionForReplacement(pkg, pkgVersion);
        return;
      }
      const { version, packageVersionId } = pkgVersion;
      await this.unpublishPackage(pkg, tarballRev ? { version, rev: tarballRev, packageVersionId } : undefined);
      return;
    }
    // remove version & update tags
    await this._removePackageVersionAndDist(pkg, pkgVersion.version, pkgVersion);
    const versions = await this.packageRepository.listPackageVersionNames(pkg.packageId);
    if (versions.length > 0) {
      let updateTag: string | undefined;
      // make sure latest tag exists
      const latestTag = await this.packageRepository.findPackageTag(pkg.packageId, 'latest');
      if (latestTag?.version === pkgVersion.version) {
        // change latest version
        // https://github.com/npm/libnpmpublish/blob/main/unpublish.js#L62
        const latestVersion = versions.sort(semver.compareLoose).pop();
        if (latestVersion) {
          updateTag = latestTag.tag;
          await this.savePackageTag(pkg, latestTag.tag, latestVersion, true);
        }
      }
      if (skipRefreshPackageManifests !== true) {
        await this.refreshPackageChangeVersionsToDists(pkg, undefined, [pkgVersion.version]);
      }
      if (skipChangeEvent !== true) {
        this.eventBus.emit(PACKAGE_VERSION_REMOVED, pkg.fullname, pkgVersion.version, updateTag);
      }
      return;
    }
  }

  public async savePackageTag(pkg: Package, tag: string, version: string, skipEvent = false) {
    let tagEntity = await this.packageRepository.findPackageTag(pkg.packageId, tag);
    if (!tagEntity) {
      tagEntity = PackageTag.create({
        packageId: pkg.packageId,
        tag,
        version,
      });
      await this.packageRepository.savePackageTag(tagEntity);
      await this._refreshPackageManifestRootAttributeOnlyToDists(pkg, 'dist-tags');
      if (!skipEvent) {
        this.eventBus.emit(PACKAGE_TAG_ADDED, pkg.fullname, tagEntity.tag);
      }
      return true;
    }
    if (tagEntity.version === version) {
      // nothing change
      return false;
    }
    tagEntity.version = version;
    await this.packageRepository.savePackageTag(tagEntity);
    await this._refreshPackageManifestRootAttributeOnlyToDists(pkg, 'dist-tags');
    if (!skipEvent) {
      this.eventBus.emit(PACKAGE_TAG_CHANGED, pkg.fullname, tagEntity.tag);
    }
    return true;
  }

  public async removePackageTag(pkg: Package, tag: string) {
    const tagEntity = await this.packageRepository.findPackageTag(pkg.packageId, tag);
    if (!tagEntity) return false;
    await this.packageRepository.removePackageTag(tagEntity);
    await this._refreshPackageManifestRootAttributeOnlyToDists(pkg, 'dist-tags');
    this.eventBus.emit(PACKAGE_TAG_REMOVED, pkg.fullname, tagEntity.tag);
    return true;
  }

  public async refreshPackageChangeVersionsToDists(pkg: Package, updateVersions?: string[], removeVersions?: string[]) {
    if (this.config.cnpmcore.experimental.enableJSONBuilder) {
      return await this._refreshPackageChangeVersionsToDistsWithBuilder(pkg, updateVersions, removeVersions);
    }
    if (!pkg.manifestsDist?.distId || !pkg.abbreviatedsDist?.distId) {
      // no dists, refresh all again, the first time sync package will not have dists
      return await this._refreshPackageManifestsToDists(pkg);
    }
    const fullManifests = await this.distRepository.readDistBytesToJSON<PackageManifestType>(pkg.manifestsDist);
    const abbreviatedManifests = await this.distRepository.readDistBytesToJSON<AbbreviatedPackageManifestType>(
      pkg.abbreviatedsDist,
    );
    if (!fullManifests?.versions || !abbreviatedManifests?.versions) {
      // is unpublished, refresh all again
      return await this._refreshPackageManifestsToDists(pkg);
    }

    // blocked versions (incl. dependency-isolation buffer) must stay out of the manifest.
    // this incremental path adds versions directly, so it must filter the same way the full
    // rebuild (_listPackageFullManifests) does — otherwise an isolated/blocked version would
    // leak into the dist on publish/sync refresh.
    const blockedVersionSet = await this._listBlockedVersionMap(pkg);
    if (updateVersions) {
      for (const version of updateVersions) {
        if (blockedVersionSet?.has(version)) {
          // keep hidden; also drop it if a previous dist happened to contain it (e.g. re-sync of a blocked version)
          delete fullManifests.versions[version];
          delete fullManifests.time[version];
          delete abbreviatedManifests.versions[version];
          delete abbreviatedManifests.time?.[version];
          continue;
        }
        const packageVersion = await this.packageRepository.findPackageVersion(pkg.packageId, version);
        if (packageVersion) {
          const manifest = await this.distRepository.readDistBytesToJSON<PackageJSONType>(packageVersion.manifestDist);
          if (!manifest) continue;
          if ('readme' in manifest) {
            delete manifest.readme;
          }
          fullManifests.versions[packageVersion.version] = manifest;
          fullManifests.time[packageVersion.version] = packageVersion.publishTime;

          const abbreviatedManifest = await this.distRepository.readDistBytesToJSON<AbbreviatedPackageJSONType>(
            packageVersion.abbreviatedDist,
          );
          if (abbreviatedManifest) {
            abbreviatedManifests.versions[packageVersion.version] = abbreviatedManifest;
            // abbreviatedManifests.time is guaranteed to exist since it's initialized in _listPackageAbbreviatedManifests
            if (abbreviatedManifests.time) {
              abbreviatedManifests.time[packageVersion.version] = packageVersion.publishTime;
            }
          }
        }
      }
    }
    if (removeVersions) {
      for (const version of removeVersions) {
        delete fullManifests.versions[version];
        delete fullManifests.time[version];
        delete abbreviatedManifests.versions[version];
        delete abbreviatedManifests.time?.[version];
      }
    }

    // update dist-tags
    await this._setPackageDistTagsAndLatestInfos(pkg, fullManifests, abbreviatedManifests);
    // store to nfs dist
    await this._updatePackageManifestsToDists(pkg, fullManifests, abbreviatedManifests);
  }

  private async _refreshPackageChangeVersionsToDistsWithBuilder(
    pkg: Package,
    updateVersions?: string[],
    removeVersions?: string[],
  ) {
    if (!pkg.manifestsDist?.distId || !pkg.abbreviatedsDist?.distId) {
      // no dists, refresh all again, the first time sync package will not have dists
      return await this._refreshPackageManifestsToDists(pkg);
    }
    const fullManifestsBuffer = await this.distRepository.readDistBytesToBuffer(pkg.manifestsDist);
    const abbreviatedManifestsBuffer = await this.distRepository.readDistBytesToBuffer(pkg.abbreviatedsDist);
    if (!fullManifestsBuffer || !abbreviatedManifestsBuffer) {
      // is unpublished, refresh all again
      return await this._refreshPackageManifestsToDists(pkg);
    }
    const fullManifestsBuilder = new JSONBuilder(fullManifestsBuffer);
    const abbreviatedManifestsBuilder = new JSONBuilder(abbreviatedManifestsBuffer);
    if (!fullManifestsBuilder.hasIn(['versions']) || !abbreviatedManifestsBuilder.hasIn(['versions'])) {
      // is unpublished, refresh all again
      return await this._refreshPackageManifestsToDists(pkg);
    }

    // blocked versions (incl. dependency-isolation buffer) must stay out of the manifest — same
    // filtering as the full rebuild, applied to the incremental builder path.
    const blockedVersionSet = await this._listBlockedVersionMap(pkg);
    if (updateVersions) {
      for (const version of updateVersions) {
        if (blockedVersionSet?.has(version)) {
          // keep hidden; also drop it if a previous dist happened to contain it (e.g. re-sync of a blocked version)
          fullManifestsBuilder.deleteIn(['versions', version]);
          fullManifestsBuilder.deleteIn(['time', version]);
          abbreviatedManifestsBuilder.deleteIn(['versions', version]);
          abbreviatedManifestsBuilder.deleteIn(['time', version]);
          continue;
        }
        const packageVersion = await this.packageRepository.findPackageVersion(pkg.packageId, version);
        if (packageVersion) {
          const manifest = await this.distRepository.readDistBytesToJSON<PackageJSONType>(packageVersion.manifestDist);
          if (!manifest) continue;
          if ('readme' in manifest) {
            delete manifest.readme;
          }
          fullManifestsBuilder.setIn(['versions', packageVersion.version], manifest);
          fullManifestsBuilder.setIn(['time', packageVersion.version], packageVersion.publishTime);

          const abbreviatedManifest = await this.distRepository.readDistBytesToJSON<AbbreviatedPackageJSONType>(
            packageVersion.abbreviatedDist,
          );
          if (abbreviatedManifest) {
            abbreviatedManifestsBuilder.setIn(['versions', packageVersion.version], abbreviatedManifest);
            // abbreviatedManifests.time is guaranteed to exist since it's initialized in _listPackageAbbreviatedManifests
            abbreviatedManifestsBuilder.setIn(['time', packageVersion.version], packageVersion.publishTime);
          }
        }
      }
    }
    if (removeVersions) {
      for (const version of removeVersions) {
        fullManifestsBuilder.deleteIn(['versions', version]);
        fullManifestsBuilder.deleteIn(['time', version]);
        abbreviatedManifestsBuilder.deleteIn(['versions', version]);
        abbreviatedManifestsBuilder.deleteIn(['time', version]);
      }
    }

    // update dist-tags
    await this._setPackageDistTagsAndLatestInfosWithBuilder(pkg, fullManifestsBuilder, abbreviatedManifestsBuilder);
    // store to nfs dist
    await this._updatePackageManifestsToDistsWithBuilder(pkg, fullManifestsBuilder, abbreviatedManifestsBuilder);
  }

  async getSourceRegistry(pkg: Package): Promise<Registry | null> {
    let registry: Registry | null;
    if (pkg.registryId) {
      registry = await this.registryManagerService.findByRegistryId(pkg.registryId);
    } else {
      registry = await this.registryManagerService.ensureDefaultRegistry();
    }
    return registry;
  }

  async distTags(pkg: Package): Promise<PackageManifestType['dist-tags']> {
    const entities = await this.packageRepository.listPackageTags(pkg.packageId);
    const distTags: PackageManifestType['dist-tags'] = {};

    // when version block is enabled, a blocked version (incl. dependency-isolation buffer) must
    // not be exposed as a dist-tag. for `latest` fall back to the newest non-blocked version.
    let blockedVersionSet: Set<string> | undefined;
    if (this.config.cnpmcore.enableBlockPackageVersion) {
      const blockedVersions = await this.packageVersionBlockRepository.listBlockedVersions(pkg.packageId);
      if (blockedVersions.length > 0) {
        blockedVersionSet = new Set(blockedVersions.map((v) => v.version));
      }
    }

    for (const entity of entities) {
      if (blockedVersionSet?.has(entity.version)) {
        if (entity.tag === 'latest') {
          // find the latest non-blocked version; if all are blocked, omit `latest` entirely
          const allVersions = await this.packageRepository.listPackageVersions(pkg.packageId);
          const nonBlockedVersion = allVersions.find((v) => !blockedVersionSet?.has(v.version));
          if (nonBlockedVersion) {
            distTags[entity.tag] = nonBlockedVersion.version;
          }
        }
        // non-latest tag pointing at a blocked version is simply dropped
        continue;
      }
      distTags[entity.tag] = entity.version;
    }
    return distTags;
  }

  // refresh package full manifests and abbreviated manifests to NFS
  private async _refreshPackageManifestsToDists(pkg: Package) {
    const [fullManifests, abbreviatedManifests] = await Promise.all([
      this._listPackageFullManifests(pkg),
      this._listPackageAbbreviatedManifests(pkg),
    ]);
    await this._updatePackageManifestsToDists(pkg, fullManifests, abbreviatedManifests);
  }

  // only refresh root attributes only, e.g.: dist-tags, maintainers
  private async _refreshPackageManifestRootAttributeOnlyToDists(
    pkg: Package,
    refreshAttr: 'dist-tags' | 'maintainers',
  ) {
    if (this.config.cnpmcore.experimental.enableJSONBuilder) {
      return await this._refreshPackageManifestRootAttributeOnlyToDistsWithBuilder(pkg, refreshAttr);
    }

    if (refreshAttr === 'maintainers') {
      const fullManifests = await this.distRepository.readDistBytesToJSON<PackageManifestType>(pkg.manifestsDist!);
      // keep maintainers out of an unpublished package, older downstream registries don't remove it otherwise
      if (fullManifests && !fullManifests.time?.unpublished) {
        const maintainers = await this.maintainers(pkg);
        fullManifests.maintainers = maintainers;
        await this._updatePackageManifestsToDists(pkg, fullManifests, null);
      }
    } else if (refreshAttr === 'dist-tags') {
      const fullManifests = await this.distRepository.readDistBytesToJSON<PackageManifestType>(pkg.manifestsDist!);
      if (fullManifests) {
        const abbreviatedManifests = await this.distRepository.readDistBytesToJSON<AbbreviatedPackageManifestType>(
          pkg.abbreviatedsDist!,
        );
        if (abbreviatedManifests) {
          await this._setPackageDistTagsAndLatestInfos(pkg, fullManifests, abbreviatedManifests);
        }
        await this._updatePackageManifestsToDists(pkg, fullManifests, abbreviatedManifests);
      }
    }
  }

  private async _refreshPackageManifestRootAttributeOnlyToDistsWithBuilder(
    pkg: Package,
    refreshAttr: 'dist-tags' | 'maintainers',
  ) {
    if (refreshAttr === 'maintainers') {
      const fullManifestsBuilder = await this.distRepository.readDistBytesToJSONBuilder(pkg.manifestsDist!);
      if (fullManifestsBuilder && !fullManifestsBuilder.hasIn(['time', 'unpublished'])) {
        const maintainers = await this.maintainers(pkg);
        fullManifestsBuilder.setIn(['maintainers'], maintainers);
        await this._updatePackageManifestsToDistsWithBuilder(pkg, fullManifestsBuilder, undefined);
      }
    } else if (refreshAttr === 'dist-tags') {
      const fullManifestsBuilder = await this.distRepository.readDistBytesToJSONBuilder(pkg.manifestsDist!);
      if (fullManifestsBuilder) {
        const abbreviatedManifestsBuilder = await this.distRepository.readDistBytesToJSONBuilder(pkg.abbreviatedsDist!);
        if (abbreviatedManifestsBuilder) {
          await this._setPackageDistTagsAndLatestInfosWithBuilder(
            pkg,
            fullManifestsBuilder,
            abbreviatedManifestsBuilder,
          );
        }
        await this._updatePackageManifestsToDistsWithBuilder(pkg, fullManifestsBuilder, abbreviatedManifestsBuilder);
      }
    }
  }

  private _mergeLatestManifestFields(fullManifests: PackageManifestType, latestManifest: PackageJSONType | undefined) {
    if (!latestManifest) return;
    // https://github.com/npm/registry/blob/master/docs/responses/package-metadata.md#full-metadata-format
    const fieldsFromLatestManifest = [
      'author',
      'bugs',
      'contributors',
      'description',
      'homepage',
      'keywords',
      'license',
      'readmeFilename',
      'repository',
    ] as const;
    // the latest version metas
    for (const field of fieldsFromLatestManifest) {
      if (latestManifest[field]) {
        Reflect.set(fullManifests, field, latestManifest[field]);
      }
    }
  }

  private _mergeLatestManifestFieldsWithBuilder(
    fullManifestsBuilder: JSONBuilder,
    latestManifest: PackageJSONType | undefined,
  ) {
    if (!latestManifest) return;
    // https://github.com/npm/registry/blob/master/docs/responses/package-metadata.md#full-metadata-format
    const fieldsFromLatestManifest = [
      'author',
      'bugs',
      'contributors',
      'description',
      'homepage',
      'keywords',
      'license',
      'readmeFilename',
      'repository',
    ] as const;
    // the latest version metas
    for (const field of fieldsFromLatestManifest) {
      if (latestManifest[field]) {
        fullManifestsBuilder.setIn([field], latestManifest[field]);
      }
    }
  }

  private async _setPackageDistTagsAndLatestInfos(
    pkg: Package,
    fullManifests: PackageManifestType,
    abbreviatedManifests: AbbreviatedPackageManifestType,
  ) {
    const distTags = await this.distTags(pkg);
    if (distTags.latest) {
      const packageVersion = await this.packageRepository.findPackageVersion(pkg.packageId, distTags.latest);
      if (packageVersion) {
        fullManifests.readme = await this.distRepository.readDistBytesToString(packageVersion.readmeDist);
        const latestManifest = await this.distRepository.readDistBytesToJSON<PackageJSONType>(
          packageVersion.manifestDist,
        );
        this._mergeLatestManifestFields(fullManifests, latestManifest);
      }
    }
    fullManifests['dist-tags'] = distTags;
    abbreviatedManifests['dist-tags'] = distTags;
  }

  private async _setPackageDistTagsAndLatestInfosWithBuilder(
    pkg: Package,
    fullManifestsBuilder: JSONBuilder,
    abbreviatedManifestsBuilder: JSONBuilder,
  ) {
    const distTags = await this.distTags(pkg);
    if (distTags.latest) {
      const packageVersion = await this.packageRepository.findPackageVersion(pkg.packageId, distTags.latest);
      if (packageVersion) {
        const readme = await this.distRepository.readDistBytesToString(packageVersion.readmeDist);
        fullManifestsBuilder.setIn(['readme'], readme);
        const latestManifest = await this.distRepository.readDistBytesToJSON<PackageJSONType>(
          packageVersion.manifestDist,
        );
        this._mergeLatestManifestFieldsWithBuilder(fullManifestsBuilder, latestManifest);
      }
    }

    fullManifestsBuilder.setIn(['dist-tags'], distTags);
    abbreviatedManifestsBuilder.setIn(['dist-tags'], distTags);
  }

  private async _mergeManifestDist(manifestDist: Dist, mergeData: unknown) {
    const manifest = await this.distRepository.readDistBytesToJSON<PackageManifestType>(manifestDist);
    if (mergeData && manifest) {
      Object.assign(manifest, mergeData);
    }
    const manifestBytes = Buffer.from(JSON.stringify(manifest));
    const manifestIntegrity = await calculateIntegrity(manifestBytes);
    manifestDist.size = manifestBytes.length;
    manifestDist.shasum = manifestIntegrity.shasum;
    manifestDist.integrity = manifestIntegrity.integrity;
    await this.distRepository.saveDist(manifestDist, manifestBytes);
    // FIXME: should store new size, shasum and integrity to database
  }

  private async _updatePackageManifestsToDists(
    pkg: Package,
    fullManifests: PackageManifestType | undefined | null,
    abbreviatedManifests: AbbreviatedPackageManifestType | undefined | null,
  ): Promise<void> {
    const modified = new Date();
    if (fullManifests) {
      fullManifests.time.modified = modified;
      // same to dist
      const fullManifestsDistBytes = Buffer.from(JSON.stringify(fullManifests));
      const fullManifestsDistIntegrity = await calculateIntegrity(fullManifestsDistBytes);
      if (pkg.manifestsDist?.distId) {
        pkg.manifestsDist.size = fullManifestsDistBytes.length;
        pkg.manifestsDist.shasum = fullManifestsDistIntegrity.shasum;
        pkg.manifestsDist.integrity = fullManifestsDistIntegrity.integrity;
      } else {
        pkg.manifestsDist = pkg.createFullManifests({
          size: fullManifestsDistBytes.length,
          shasum: fullManifestsDistIntegrity.shasum,
          integrity: fullManifestsDistIntegrity.integrity,
        });
      }
      await this.distRepository.saveDist(pkg.manifestsDist, fullManifestsDistBytes);
      await this.packageRepository.savePackageDist(pkg, true);
    }
    if (abbreviatedManifests) {
      abbreviatedManifests.modified = modified;
      const abbreviatedManifestsDistBytes = Buffer.from(JSON.stringify(abbreviatedManifests));
      const abbreviatedManifestsDistIntegrity = await calculateIntegrity(abbreviatedManifestsDistBytes);
      if (pkg.abbreviatedsDist?.distId) {
        pkg.abbreviatedsDist.size = abbreviatedManifestsDistBytes.length;
        pkg.abbreviatedsDist.shasum = abbreviatedManifestsDistIntegrity.shasum;
        pkg.abbreviatedsDist.integrity = abbreviatedManifestsDistIntegrity.integrity;
      } else {
        pkg.abbreviatedsDist = pkg.createAbbreviatedManifests({
          size: abbreviatedManifestsDistBytes.length,
          shasum: abbreviatedManifestsDistIntegrity.shasum,
          integrity: abbreviatedManifestsDistIntegrity.integrity,
        });
      }
      await this.distRepository.saveDist(pkg.abbreviatedsDist, abbreviatedManifestsDistBytes);
      await this.packageRepository.savePackageDist(pkg, false);
    }
  }

  private async _updatePackageManifestsToDistsWithBuilder(
    pkg: Package,
    fullManifestsBuilder: JSONBuilder | undefined,
    abbreviatedManifestsBuilder: JSONBuilder | undefined,
  ): Promise<void> {
    const modified = new Date();
    if (fullManifestsBuilder) {
      fullManifestsBuilder.setIn(['time', 'modified'], modified);
      // same to dist
      const fullManifestsDistBytes = fullManifestsBuilder.build();
      const fullManifestsDistIntegrity = await calculateIntegrity(fullManifestsDistBytes);
      if (pkg.manifestsDist?.distId) {
        pkg.manifestsDist.size = fullManifestsDistBytes.length;
        pkg.manifestsDist.shasum = fullManifestsDistIntegrity.shasum;
        pkg.manifestsDist.integrity = fullManifestsDistIntegrity.integrity;
      } else {
        pkg.manifestsDist = pkg.createFullManifests({
          size: fullManifestsDistBytes.length,
          shasum: fullManifestsDistIntegrity.shasum,
          integrity: fullManifestsDistIntegrity.integrity,
        });
      }
      await this.distRepository.saveDist(pkg.manifestsDist, fullManifestsDistBytes);
      await this.packageRepository.savePackageDist(pkg, true);
    }
    if (abbreviatedManifestsBuilder) {
      abbreviatedManifestsBuilder.setIn(['modified'], modified);
      const abbreviatedManifestsDistBytes = abbreviatedManifestsBuilder.build();
      const abbreviatedManifestsDistIntegrity = await calculateIntegrity(abbreviatedManifestsDistBytes);
      if (pkg.abbreviatedsDist?.distId) {
        pkg.abbreviatedsDist.size = abbreviatedManifestsDistBytes.length;
        pkg.abbreviatedsDist.shasum = abbreviatedManifestsDistIntegrity.shasum;
        pkg.abbreviatedsDist.integrity = abbreviatedManifestsDistIntegrity.integrity;
      } else {
        pkg.abbreviatedsDist = pkg.createAbbreviatedManifests({
          size: abbreviatedManifestsDistBytes.length,
          shasum: abbreviatedManifestsDistIntegrity.shasum,
          integrity: abbreviatedManifestsDistIntegrity.integrity,
        });
      }
      await this.distRepository.saveDist(pkg.abbreviatedsDist, abbreviatedManifestsDistBytes);
      await this.packageRepository.savePackageDist(pkg, false);
    }
  }

  private async _listPackageFullOrAbbreviatedManifests<T extends PackageManifestType | AbbreviatedPackageManifestType>(
    scope: string,
    name: string,
    isFullManifests: boolean,
    isSync: boolean,
  ): Promise<ManifestResult<T | null>> {
    const pkg = await this.packageRepository.findPackage(scope, name);
    if (!pkg) {
      return { etag: '', data: null, blockReason: '' };
    }

    const registry = await this.getSourceRegistry(pkg);
    const block = await this.packageVersionBlockRepository.findPackageBlock(pkg.packageId);
    const blockReason = block?.reason ?? '';
    const bugVersion = isSync ? undefined : await this.bugVersionService.getBugVersion();
    const fullname = getFullname(scope, name);

    const dist = isFullManifests ? pkg.manifestsDist : pkg.abbreviatedsDist;
    if (dist?.distId) {
      const data = (await this.distRepository.readDistBytesToJSON(dist)) as T;
      let changed = false;
      if (bugVersion) {
        const fixedVersions = await this.bugVersionService.fixPackageBugVersions(bugVersion, fullname, data);
        changed = fixedVersions.length > 0;
      }
      if (registry?.name && data._source_registry_name !== registry.name) {
        data._source_registry_name = registry.name;
        changed = true;
      }

      if (changed) {
        return serializeManifest(data, blockReason);
      }
      return { etag: `"${dist.shasum}"`, data, blockReason };
    }

    const data = (await this._rebuildPackageManifest(pkg, isFullManifests)) as T | null;
    if (!data) {
      return { etag: '', data: null, blockReason };
    }

    let etag = '';
    if (bugVersion) {
      const fixedVersions = await this.bugVersionService.fixPackageBugVersions(bugVersion, fullname, data);
      if (fixedVersions.length > 0) {
        return serializeManifest(data, blockReason);
      }
    } else {
      const savedDist = isFullManifests ? pkg.manifestsDist : pkg.abbreviatedsDist;
      etag = `"${savedDist!.shasum}"`;
    }
    return { etag, data, blockReason };
  }

  private async _listPackageFullOrAbbreviatedManifestsBuffer(scope: string, name: string, isFullManifests: boolean) {
    const pkg = await this.packageRepository.findPackage(scope, name);
    if (!pkg) {
      return { etag: '', data: null, blockReason: '' };
    }

    const block = await this.packageVersionBlockRepository.findPackageBlock(pkg.packageId);
    const blockReason = block?.reason ?? '';
    const dist = isFullManifests ? pkg.manifestsDist : pkg.abbreviatedsDist;
    if (dist?.distId) {
      const builder = await this.distRepository.readDistBytesToJSONBuilder(dist);
      if (!builder) {
        this.logger.warn('[PackageManagerService] dist: %s not found', dist.distId);
        return { etag: `"${dist.shasum}"`, data: null, blockReason };
      }
      const registryName = (await this.getSourceRegistry(pkg))?.name;
      const registryChanged = registryName && builder.getIn<string>(['_source_registry_name']) !== registryName;
      if (registryChanged) {
        builder.setIn(['_source_registry_name'], registryName);
      }
      const data = builder.build();
      const shasum = registryChanged ? calculateShasum(data) : dist.shasum;
      return { etag: `"${shasum}"`, data, blockReason };
    }

    const manifests = await this._rebuildPackageManifest(pkg, isFullManifests);
    if (!manifests) {
      return { etag: '', data: null, blockReason };
    }

    const savedDist = isFullManifests ? pkg.manifestsDist : pkg.abbreviatedsDist;
    return { etag: `"${savedDist!.shasum}"`, data: Buffer.from(JSON.stringify(manifests)), blockReason };
  }

  private async _rebuildPackageManifest(pkg: Package, isFullManifests: boolean) {
    const full = isFullManifests ? await this._listPackageFullManifests(pkg) : null;
    const abbreviated = isFullManifests ? null : await this._listPackageAbbreviatedManifests(pkg);
    if (!full && !abbreviated) return null;

    await this._updatePackageManifestsToDists(pkg, full, abbreviated);
    return full ?? abbreviated;
  }

  async maintainers(pkg: Package): Promise<AuthorType[]> {
    const users = await this.packageRepository.listPackageMaintainers(pkg.packageId);
    return users.map(({ displayName, email }) => ({
      name: displayName,
      email,
    }));
  }

  // Build a map of blocked version -> reason (excluding the package-level '*') when version block
  // is enabled, so manifest builders can keep them invisible and expose `blockVersions`. The Map
  // supports `.has(version)` like a Set. Returns undefined when disabled or none.
  private async _listBlockedVersionMap(pkg: Package): Promise<Map<string, string> | undefined> {
    if (!this.config.cnpmcore.enableBlockPackageVersion) return undefined;
    const blockedVersions = await this.packageVersionBlockRepository.listBlockedVersions(pkg.packageId);
    if (blockedVersions.length === 0) return undefined;
    return new Map(blockedVersions.map((v) => [v.version, v.reason]));
  }

  private async _listPackageFullManifests(pkg: Package): Promise<PackageManifestType | null> {
    // read all versions from db
    const packageVersions = await this.packageRepository.listPackageVersions(pkg.packageId);
    if (packageVersions.length === 0) return null;

    // blocked versions (incl. dependency-isolation buffer) must be kept out of the public manifest
    const blockedVersionSet = await this._listBlockedVersionMap(pkg);

    const distTags = await this.distTags(pkg);
    const maintainers = await this.maintainers(pkg);
    const registry = await this.getSourceRegistry(pkg);
    // https://github.com/npm/registry/blob/master/docs/responses/package-metadata.md#full-metadata-format
    const data: PackageManifestType = {
      _id: `${pkg.fullname}`,
      _rev: packumentRev(pkg),
      'dist-tags': distTags,
      // the package name
      name: pkg.fullname,
      // an object mapping versions to the time published, along with created and modified timestamps
      time: {
        // '1.0.0': '2012-09-18T14:46:08.346Z',
        created: pkg.createdAt,
        modified: pkg.updatedAt,
      },
      // a mapping of semver-compliant version numbers to version data
      versions: {},
      // The following fields are hoisted to the top-level of the package json from the latest version published:
      // human object
      author: undefined,
      bugs: undefined,
      description: pkg.description,
      homepage: undefined,
      keywords: undefined,
      // the SPDX identifier of the package's license
      license: undefined,
      // array of human objects for people with permission to publish this package; not authoritative but informational
      maintainers,
      // contributors: array of human objects
      // the first 64K of the README data for the most-recently published version of the package
      readme: '',
      // The name of the file from which the readme data was taken
      readmeFilename: undefined,
      // as given in package.json, for the latest version
      repository: undefined,
      // users: an object whose keys are the npm user names of people who have starred this package
      _source_registry_name: registry?.name,
    };

    let latestTagVersion = '';
    if (distTags.latest) {
      latestTagVersion = distTags.latest;
    }

    let latestManifest: PackageJSONType | undefined;
    let latestPackageVersion = packageVersions.find((v) => !blockedVersionSet?.has(v.version)) ?? packageVersions[0];
    // https://github.com/npm/registry/blob/master/docs/responses/package-metadata.md#package-metadata
    for (const packageVersion of packageVersions) {
      if (blockedVersionSet?.has(packageVersion.version)) continue;
      const manifest = await this.distRepository.readDistBytesToJSON<PackageJSONType>(packageVersion.manifestDist);
      if (!manifest) continue;
      if ('readme' in manifest) {
        delete manifest.readme;
      }
      if (latestTagVersion && packageVersion.version === latestTagVersion) {
        latestManifest = manifest;
        latestPackageVersion = packageVersion;
      }
      data.versions[packageVersion.version] = manifest;
      data.time[packageVersion.version] = packageVersion.publishTime;
    }
    // the latest version readme
    data.readme = await this.distRepository.readDistBytesToString(latestPackageVersion.readmeDist);
    if (!latestManifest) {
      latestManifest = data.versions[latestPackageVersion.version];
    }
    this._mergeLatestManifestFields(data, latestManifest as PackageJSONType);
    // expose the blocked versions + reasons so clients/tools can see what is held (incl. buffer)
    if (blockedVersionSet && blockedVersionSet.size > 0) {
      data.blockVersions = Object.fromEntries(blockedVersionSet);
    }
    return data;
  }

  private async _listPackageAbbreviatedManifests(pkg: Package): Promise<AbbreviatedPackageManifestType | null> {
    // read all versions from db
    const packageVersions = await this.packageRepository.listPackageVersions(pkg.packageId);
    if (packageVersions.length === 0) return null;

    // blocked versions (incl. dependency-isolation buffer) must be kept out of the public manifest
    const blockedVersionSet = await this._listBlockedVersionMap(pkg);

    const distTags = await this.distTags(pkg);
    // https://github.com/npm/registry/blob/master/docs/responses/package-metadata.md#package-metadata
    // tiny-tarball is a small package with only one version and no dependencies.
    const data: AbbreviatedPackageManifestType = {
      'dist-tags': distTags,
      modified: pkg.updatedAt,
      name: pkg.fullname,
      versions: {},
      time: {
        created: pkg.createdAt,
        modified: pkg.updatedAt,
      },
    };

    for (const packageVersion of packageVersions) {
      if (blockedVersionSet?.has(packageVersion.version)) continue;
      const manifest = await this.distRepository.readDistBytesToJSON<AbbreviatedPackageJSONType>(
        packageVersion.abbreviatedDist,
      );
      if (manifest) {
        data.versions[packageVersion.version] = manifest;
        // data.time is guaranteed to exist since we initialize it above
        if (data.time) {
          data.time[packageVersion.version] = packageVersion.publishTime;
        }
      }
    }
    // expose the blocked versions + reasons so clients/tools can see what is held (incl. buffer)
    if (blockedVersionSet && blockedVersionSet.size > 0) {
      data.blockVersions = Object.fromEntries(blockedVersionSet);
    }
    return data;
  }

  private async _checkPackageDepsVersion(pkgJSON: PackageJSONType) {
    // 只校验 dependencies
    // devDependencies、optionalDependencies、peerDependencies 不会影响依赖安装 不在这里进行校验
    const { dependencies } = pkgJSON;
    await pMap(
      Object.entries(dependencies || {}),
      async ([fullname, spec]) => {
        try {
          const specResult = npa(`${fullname}@${spec}`);
          // 对于 git、alias、file 等类型的依赖，不进行版本校验
          if (!['range', 'tag', 'version'].includes(specResult.type)) {
            return;
          }
          const pkgVersion = await this.packageVersionService.getVersion(npa(`${fullname}@${spec}`));
          assert.ok(pkgVersion);
        } catch {
          throw new BadRequestError(`deps ${fullname}@${spec} not found`);
        }
      },
      {
        concurrency: 12,
      },
    );
  }
}
