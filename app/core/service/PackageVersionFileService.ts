import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { AccessLevel, Inject, SingletonProto } from 'egg';
import { ConflictError, ForbiddenError } from 'egg/errors';
import semver from 'semver';
import * as tar from 'tar';

import { AbstractService } from '../../common/AbstractService.ts';
import type { CacheAdapter } from '../../common/adapter/CacheAdapter.ts';
import { createTempDir, mimeLookup } from '../../common/FileUtil.ts';
import { calculateIntegrity, getFullname } from '../../common/PackageUtil.ts';
import type { DistRepository } from '../../repository/DistRepository.ts';
import type { PackageRepository } from '../../repository/PackageRepository.ts';
import type { PackageVersionFileRepository } from '../../repository/PackageVersionFileRepository.ts';
import type { PackageVersionRepository } from '../../repository/PackageVersionRepository.ts';
import { isDuplicateKeyError } from '../../repository/util/ErrorUtil.ts';
import type { Package } from '../entity/Package.ts';
import type { PackageVersion } from '../entity/PackageVersion.ts';
import { PackageVersionFile } from '../entity/PackageVersionFile.ts';
import type { PackageManagerService } from './PackageManagerService.ts';

export const UNPKG_WHITE_LIST_URL = 'https://github.com/cnpm/unpkg-white-list';
const CHECK_TIMEOUT = process.env.NODE_ENV === 'test' ? 1 : 60_000;
const README_FILENAME_RE = /^README(\.\w{1,20})?$/i;
const MARKDOWN_EXTENSION_RE = /\.m?a?r?k?d?o?w?n?$/i;

// Filesystem APIs reject paths and link targets that contain NUL bytes.
function hasValidTarPath(path: string, entry: tar.ReadEntry) {
  return !path.includes('\0') && !entry.linkpath?.includes('\0');
}

interface ExtractedPackageFile {
  filename: string;
  localFile: string;
}

interface UnpkgWhiteList {
  version: string;
  allowPackages?: Record<string, { version: string }>;
  allowScopes?: string[];
  allowLargePackages?: Record<string, { version: string }>;
  allowLargeScopes?: string[];
  blockSyncScopes?: string[];
  blockSyncPackages?: string[];
}

@SingletonProto({
  accessLevel: AccessLevel.PUBLIC,
})
export class PackageVersionFileService extends AbstractService {
  @Inject()
  private readonly packageVersionRepository: PackageVersionRepository;
  @Inject()
  private readonly packageRepository: PackageRepository;
  @Inject()
  private readonly packageVersionFileRepository: PackageVersionFileRepository;
  @Inject()
  private readonly distRepository: DistRepository;
  @Inject()
  private readonly packageManagerService: PackageManagerService;
  @Inject()
  private readonly cacheAdapter: CacheAdapter;

  #unpkgWhiteListCheckTime = 0;
  #unpkgWhiteListCurrentVersion = '';
  #unpkgWhiteListAllowPackages: Record<
    string,
    {
      version: string;
    }
  > = {};
  #unpkgWhiteListAllowScopes: string[] = [];
  // allow large packages, e.g. 100MB
  // e.g.: { '@foo/bar': { version: '*' } }
  #unpkgWhiteListAllowLargePackages: Record<
    string,
    {
      version: string;
    }
  > = {};
  // allow large package scopes, e.g. ['@foo', '@bar']
  #unpkgWhiteListAllowLargeScopes: string[] = [];
  // block sync scopes, e.g. ['@foo', '@bar']
  #unpkgWhiteListBlockSyncScopes: string[] = [];
  // block sync packages, e.g. ['@foo/foo', '@foo/bar']
  #unpkgWhiteListBlockSyncPackages: string[] = [];

  get unpkgWhiteListVersion() {
    return this.#unpkgWhiteListCurrentVersion;
  }

  async listPackageVersionFiles(pkgVersion: PackageVersion, directory: string) {
    await this.#ensurePackageVersionFilesSync(pkgVersion);
    return await this.packageVersionFileRepository.listPackageVersionFiles(pkgVersion.packageVersionId, directory);
  }

  async showPackageVersionFile(pkgVersion: PackageVersion, path: string) {
    await this.#ensurePackageVersionFilesSync(pkgVersion);
    const { directory, name } = this.#getDirectoryAndName(path);
    return await this.packageVersionFileRepository.findPackageVersionFile(pkgVersion.packageVersionId, directory, name);
  }

  async #ensurePackageVersionFilesSync(pkgVersion: PackageVersion) {
    const hasFiles = await this.packageVersionFileRepository.hasPackageVersionFiles(pkgVersion.packageVersionId);
    if (!hasFiles) {
      const lockName = `${pkgVersion.packageVersionId}:syncFiles`;
      const lockRes = await this.cacheAdapter.usingLock(lockName, 60, async () => {
        await this.syncPackageVersionFiles(pkgVersion);
      });
      // lock fail
      if (!lockRes) {
        this.logger.warn('[package:version:syncPackageVersionFiles] check lock:%s fail', lockName);
        throw new ConflictError('Package version file sync is currently in progress. Please try again later.');
      }
    }
  }

  async #updateUnpkgWhiteList() {
    if (!this.config.cnpmcore.enableSyncUnpkgFilesWhiteList) return;
    if (Date.now() - this.#unpkgWhiteListCheckTime <= CHECK_TIMEOUT) {
      // check update every 60s
      return;
    }
    this.#unpkgWhiteListCheckTime = Date.now();
    const whiteListScope = '';
    const whiteListPackageName = 'unpkg-white-list';
    const whiteListPackageVersion = await this.packageVersionRepository.findVersionByTag(
      whiteListScope,
      whiteListPackageName,
      'latest',
    );
    if (!whiteListPackageVersion) return;
    // same version, skip update for performance
    if (this.#unpkgWhiteListCurrentVersion === whiteListPackageVersion) return;

    // update the new version white list
    const { manifest }: { manifest?: UnpkgWhiteList } = await this.packageManagerService.showPackageVersionManifest(
      whiteListScope,
      whiteListPackageName,
      whiteListPackageVersion,
      false,
      true,
    );
    if (!manifest) return;
    this.#unpkgWhiteListCurrentVersion = manifest.version;
    this.#unpkgWhiteListAllowPackages = manifest.allowPackages ?? {};
    this.#unpkgWhiteListAllowScopes = manifest.allowScopes ?? [];
    this.#unpkgWhiteListAllowLargePackages = manifest.allowLargePackages ?? {};
    this.#unpkgWhiteListAllowLargeScopes = manifest.allowLargeScopes ?? [];
    this.#unpkgWhiteListBlockSyncScopes = manifest.blockSyncScopes ?? [];
    this.#unpkgWhiteListBlockSyncPackages = manifest.blockSyncPackages ?? [];
    this.logger.info(
      '[PackageVersionFileService.updateUnpkgWhiteList] version:%s, total %s packages, %s scopes, %s large packages, %s block sync scopes, %s block sync packages',
      whiteListPackageVersion,
      Object.keys(this.#unpkgWhiteListAllowPackages).length,
      this.#unpkgWhiteListAllowScopes.length,
      Object.keys(this.#unpkgWhiteListAllowLargePackages).length,
      this.#unpkgWhiteListBlockSyncScopes.length,
      this.#unpkgWhiteListBlockSyncPackages.length,
    );
  }

  async isLargePackageVersionAllowed(pkgScope: string, pkgName: string, pkgVersion: string) {
    if (!this.config.cnpmcore.enableSyncUnpkgFilesWhiteList) return false;
    await this.#updateUnpkgWhiteList();

    // check allow large scopes
    if (this.#unpkgWhiteListAllowLargeScopes.includes(pkgScope)) return true;

    const fullname = getFullname(pkgScope, pkgName);
    const pkgConfig = this.#unpkgWhiteListAllowLargePackages[fullname];
    if (!pkgConfig?.version) return false;
    return semver.satisfies(pkgVersion, pkgConfig.version, {
      includePrerelease: true,
    });
  }

  /**
   * Check if the package is blocked to sync
   * @param pkgScope - The scope of the package
   * @param pkgName - The name of the package
   * @returns True if the package is blocked to sync, false otherwise
   */
  async isPackageBlockedToSync(pkgScope: string, pkgName: string) {
    if (!this.config.cnpmcore.enableSyncUnpkgFilesWhiteList) return false;
    await this.#updateUnpkgWhiteList();

    // check block scopes
    if (this.#unpkgWhiteListBlockSyncScopes.includes(pkgScope)) return true;

    // check block packages
    const fullname = getFullname(pkgScope, pkgName);
    return this.#unpkgWhiteListBlockSyncPackages.includes(fullname);
  }

  async checkPackageVersionInUnpkgWhiteList(pkgScope: string, pkgName: string, pkgVersion: string) {
    if (!this.config.cnpmcore.enableSyncUnpkgFilesWhiteList) return;
    await this.#updateUnpkgWhiteList();

    // check allow scopes
    if (this.#unpkgWhiteListAllowScopes.includes(pkgScope)) return;

    // check allow packages
    const fullname = getFullname(pkgScope, pkgName);
    const pkgConfig = this.#unpkgWhiteListAllowPackages[fullname];
    if (!pkgConfig?.version) {
      throw new ForbiddenError(
        `"${fullname}" is not allow to unpkg files, see ${UNPKG_WHITE_LIST_URL}, white list version: ${this.#unpkgWhiteListCurrentVersion}`,
      );
    }

    // satisfies not include prerelease version by default
    // https://docs.npmjs.com/about-semantic-versioning#using-semantic-versioning-to-specify-update-types-your-package-can-accept
    // [x, *] means any version, here use `semver` to check
    if (
      !semver.satisfies(pkgVersion, pkgConfig.version, {
        includePrerelease: true,
      })
    ) {
      throw new ForbiddenError(
        `"${fullname}@${pkgVersion}" not satisfies "${pkgConfig.version}" to unpkg files, see ${UNPKG_WHITE_LIST_URL}, white list version: ${this.#unpkgWhiteListCurrentVersion}`,
      );
    }
  }

  // sync package readme based on latest version
  async syncPackageReadme(pkg: Package, latestPkgVersion: PackageVersion) {
    const tmpdir = await createTempDir(this.config.dataDir, `unpkg_${randomUUID()}`);
    const tarFile = `${tmpdir}.tgz`;
    const readmeFilenames: string[] = [];
    try {
      this.logger.info(
        '[PackageVersionFileService.syncPackageReadme:download-start] dist:%s(path:%s, size:%s) => tarFile:%s',
        latestPkgVersion.tarDist.distId,
        latestPkgVersion.tarDist.path,
        latestPkgVersion.tarDist.size,
        tarFile,
      );
      await this.distRepository.downloadDistToFile(latestPkgVersion.tarDist, tarFile);
      this.logger.info('[PackageVersionFileService.syncPackageReadme:extract-start] tmpdir:%s', tmpdir);
      await tar.extract({
        file: tarFile,
        cwd: tmpdir,
        strip: 1,
        filter: hasValidTarPath,
      });
      const extractedFiles = await this.#listExtractedPackageFiles(tmpdir);
      for (const file of extractedFiles) {
        if (this.#matchReadmeFilename(file.filename)) {
          readmeFilenames.push(file.filename);
        }
      }
      if (readmeFilenames.length > 0) {
        const readmeFilename = this.#preferMarkdownReadme(readmeFilenames);
        const readmeFile = extractedFiles.find((file) => file.filename === readmeFilename);
        if (readmeFile) {
          await this.packageManagerService.savePackageReadme(pkg, readmeFile.localFile);
        }
      }
    } catch (err) {
      this.logger.warn(
        '[PackageVersionFileService.syncPackageReadme:error] packageVersionId: %s, readmeFilenames: %j, tmpdir: %s, error: %s',
        latestPkgVersion.packageVersionId,
        readmeFilenames,
        tmpdir,
        err,
      );
      // ignore TAR_BAD_ARCHIVE error
      if (err.code === 'TAR_BAD_ARCHIVE') return;
      throw err;
    } finally {
      try {
        await fs.rm(tarFile, { force: true });
        await fs.rm(tmpdir, { recursive: true, force: true });
      } catch (err) {
        this.logger.warn(
          '[PackageVersionFileService.syncPackageReadme:warn] remove tmpdir: %s, error: %s',
          tmpdir,
          err,
        );
      }
    }
  }

  async syncPackageVersionFiles(pkgVersion: PackageVersion) {
    const files: PackageVersionFile[] = [];
    // must set enableUnpkg and enableSyncUnpkgFiles = true both
    if (!this.config.cnpmcore.enableUnpkg) return files;
    if (!this.config.cnpmcore.enableSyncUnpkgFiles) return files;

    const pkg = await this.packageRepository.findPackageByPackageId(pkgVersion.packageId);
    if (!pkg) return files;

    // check unpkg white list
    await this.checkPackageVersionInUnpkgWhiteList(pkg.scope, pkg.name, pkgVersion.version);

    const tmpdir = await createTempDir(this.config.dataDir, `unpkg_${randomUUID()}`);
    const tarFile = `${tmpdir}.tgz`;
    const paths: string[] = [];
    const readmeFilenames: string[] = [];
    try {
      this.logger.info(
        '[PackageVersionFileService.syncPackageVersionFiles:download-start] dist:%s(path:%s, size:%s) => tarFile:%s',
        pkgVersion.tarDist.distId,
        pkgVersion.tarDist.path,
        pkgVersion.tarDist.size,
        tarFile,
      );
      await this.distRepository.downloadDistToFile(pkgVersion.tarDist, tarFile);
      this.logger.info('[PackageVersionFileService.syncPackageVersionFiles:extract-start] tmpdir:%s', tmpdir);
      await tar.extract({
        file: tarFile,
        cwd: tmpdir,
        strip: 1,
        filter: hasValidTarPath,
      });
      const extractedFiles = await this.#listExtractedPackageFiles(tmpdir);
      for (const extractedFile of extractedFiles) {
        const path = `/${extractedFile.filename}`;
        paths.push(path);
        if (this.#matchReadmeFilename(extractedFile.filename)) {
          readmeFilenames.push(extractedFile.filename);
        }
        const file = await this.#savePackageVersionFile(pkg, pkgVersion, path, extractedFile.localFile);
        files.push(file);
      }
      this.logger.info(
        '[PackageVersionFileService.syncPackageVersionFiles:success] packageVersionId: %s, %d paths, %d files, tmpdir: %s',
        pkgVersion.packageVersionId,
        paths.length,
        files.length,
        tmpdir,
      );
      if (readmeFilenames.length > 0) {
        const readmeFilename = this.#preferMarkdownReadme(readmeFilenames);
        const readmeFile = extractedFiles.find((file) => file.filename === readmeFilename);
        if (readmeFile) {
          await this.packageManagerService.savePackageVersionReadme(pkgVersion, readmeFile.localFile);
        }
      }
      return files;
    } catch (err) {
      this.logger.warn(
        '[PackageVersionFileService.syncPackageVersionFiles:error] packageVersionId: %s, %d paths, tmpdir: %s, error: %s',
        pkgVersion.packageVersionId,
        paths.length,
        tmpdir,
        err,
      );
      // ignore TAR_BAD_ARCHIVE error
      if (err.code === 'TAR_BAD_ARCHIVE') return files;
      throw err;
    } finally {
      try {
        await fs.rm(tarFile, { force: true });
        await fs.rm(tmpdir, { recursive: true, force: true });
      } catch (err) {
        this.logger.warn(
          '[PackageVersionFileService.syncPackageVersionFiles:warn] remove tmpdir: %s, error: %s',
          tmpdir,
          err,
        );
      }
    }
  }

  async #savePackageVersionFile(pkg: Package, pkgVersion: PackageVersion, path: string, localFile: string) {
    const { directory, name } = this.#getDirectoryAndName(path);
    let file = await this.packageVersionFileRepository.findPackageVersionFile(
      pkgVersion.packageVersionId,
      directory,
      name,
    );
    if (file) return file;
    const stat = await fs.stat(localFile);
    const distIntegrity = await calculateIntegrity(localFile);
    // make sure dist.path store to ascii, e.g. '/resource/ToOneFromχ.js' => '/resource/ToOneFrom%CF%87.js'
    // https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/encodeURI
    const distPath = encodeURI(path);
    const dist = pkg.createPackageVersionFile(distPath, pkgVersion.version, {
      size: stat.size,
      shasum: distIntegrity.shasum,
      integrity: distIntegrity.integrity,
    });
    await this.distRepository.saveDist(dist, localFile);
    file = PackageVersionFile.create({
      packageVersionId: pkgVersion.packageVersionId,
      directory,
      name,
      dist,
      contentType: mimeLookup(path),
      mtime: pkgVersion.publishTime,
    });
    try {
      await this.packageVersionFileRepository.createPackageVersionFile(file);
      this.logger.info(
        '[PackageVersionFileService.#savePackageVersionFile:success] fileId: %s, size: %s, path: %s',
        file.packageVersionFileId,
        dist.size,
        file.path,
      );
    } catch (err) {
      // ignore Duplicate entry
      if (isDuplicateKeyError(err)) {
        return file;
      }
      throw err;
    }
    return file;
  }

  #getDirectoryAndName(path: string) {
    return {
      directory: dirname(path),
      name: basename(path),
    };
  }

  async #listExtractedPackageFiles(rootDir: string, pathSegments: string[] = []): Promise<ExtractedPackageFile[]> {
    const currentDir = join(rootDir, ...pathSegments);
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));

    const files: ExtractedPackageFile[] = [];
    for (const entry of entries) {
      const entryPathSegments = [...pathSegments, entry.name];
      const localFile = join(rootDir, ...entryPathSegments);
      const stat = await fs.lstat(localFile);
      if (stat.isDirectory()) {
        files.push(...(await this.#listExtractedPackageFiles(rootDir, entryPathSegments)));
      } else if (stat.isFile()) {
        files.push({
          filename: entryPathSegments.join('/'),
          localFile,
        });
      }
    }
    return files;
  }

  #matchReadmeFilename(filename: string) {
    // support README,README.*
    // https://github.com/npm/read-package-json/blob/main/lib/read-json.js#L280
    return README_FILENAME_RE.test(filename);
  }

  // https://github.com/npm/read-package-json/blob/main/lib/read-json.js#L280
  #preferMarkdownReadme(files: string[]) {
    let fallback = 0;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (MARKDOWN_EXTENSION_RE.test(file)) {
        return file;
      } else if (file.toLowerCase() === 'README') {
        fallback = i;
      }
    }
    // prefer README.md, followed by README; otherwise, return
    // the first filename (which could be README)
    return files[fallback];
  }
}
