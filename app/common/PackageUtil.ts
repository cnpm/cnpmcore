import { createReadStream } from 'node:fs';

import { fromData, fromStream, type HashLike } from 'ssri';
import * as tar from 'tar';

import type { AuthorType, PackageJSONType } from '../repository/PackageRepository.ts';

const USER_PREFIX_RE = /^.*:/;

// /@cnpm%2ffoo
// /@cnpm%2Ffoo
// /@cnpm/foo
// /foo
// name max length is 214 chars
// https://www.npmjs.com/package/path-to-regexp#custom-matching-parameters
// Reserve the standalone "-" segment for registry API routes.
export const FULLNAME_REG_STRING = '@[^/]{1,220}/[^/]{1,220}|@[^%]+%2[fF][^/]{1,220}|[^@/]{2,220}|[^@/-]';

export function getScopeAndName(fullname: string): string[] {
  if (fullname.startsWith('@')) {
    return fullname.split('/', 2);
  }
  return ['', fullname];
}

export function getFullname(scope: string, name: string): string {
  return scope ? `${scope}/${name}` : name;
}

export function cleanUserPrefix(username: string): string {
  return username.replace(USER_PREFIX_RE, '');
}

export function getPrefixedName(prefix: string, username: string): string {
  return prefix ? `${prefix}${username}` : username;
}

export interface Integrity {
  integrity: string;
  shasum: string;
}

export async function calculateIntegrity(contentOrFile: Uint8Array | string): Promise<Integrity> {
  let integrityObj: HashLike;
  if (typeof contentOrFile === 'string') {
    integrityObj = await fromStream(createReadStream(contentOrFile), {
      algorithms: ['sha512', 'sha1'],
    });
  } else {
    integrityObj = fromData(contentOrFile, {
      algorithms: ['sha512', 'sha1'],
    });
  }
  const integrity = integrityObj.sha512[0].toString() as string;
  const shasum = integrityObj.sha1[0].hexDigest() as string;
  return { integrity, shasum };
}

export function formatTarball(registry: string, scope: string, name: string, version: string) {
  const fullname = getFullname(scope, name);
  return `${registry}/${fullname}/-/${name}-${version}.tgz`;
}

export function detectInstallScript(manifest: { scripts?: Record<string, string> }) {
  // https://github.com/npm/registry/blob/master/docs/responses/package-metadata.md#abbreviated-version-object
  let hasInstallScript = false;
  const scripts = manifest.scripts;
  // https://www.npmjs.com/package/fix-has-install-script
  if (scripts?.install || scripts?.preinstall || scripts?.postinstall) {
    hasInstallScript = true;
  }
  return hasInstallScript;
}

/** 判断一个版本压缩包中是否包含 npm-shrinkwrap.json */
export async function hasShrinkWrapInTgz(contentOrFile: Uint8Array | string): Promise<boolean> {
  let hasShrinkWrap = false;
  const abortScan = new Error('hasShrinkWrapInTgz early abort');
  try {
    // options.strict 默认为 false，会忽略 Recoverable errors，例如 tar 解析失败
    // 详见 https://github.com/isaacs/node-tar#warnings-and-errors
    await tar.t({
      file: typeof contentOrFile === 'string' ? contentOrFile : undefined,
      input: typeof contentOrFile === 'string' ? undefined : contentOrFile,
      onEntry(entry) {
        if (entry.path === 'package/npm-shrinkwrap.json') {
          hasShrinkWrap = true;
          throw abortScan;
        }
      },
    });
    return hasShrinkWrap;
  } catch (e) {
    if (e === abortScan) {
      return hasShrinkWrap;
    }
    throw Object.assign(new Error('[hasShrinkWrapInTgz] Fail to parse input file'), { cause: e });
  }
}

/** 写入 ES 时，格式化 author */
export function formatAuthor(author: string | AuthorType | undefined): AuthorType | undefined {
  if (author === undefined) {
    return author;
  }

  if (typeof author === 'string') {
    return { name: author };
  }

  return author;
}

export async function extractPackageJSON(tarballBytes: Buffer): Promise<PackageJSONType> {
  let packageJSON: PackageJSONType | undefined;
  await tar.t({
    input: tarballBytes,
    filter: (name: string) => name === 'package/package.json',
    onEntry: async (entry: tar.ReadEntry) => {
      try {
        const data = await entry.bytes();
        packageJSON = JSON.parse(Buffer.from(data).toString());
      } catch {
        throw new Error('Error parsing package.json');
      }
    },
  });
  if (packageJSON === undefined) {
    throw new Error('Error parsing package.json');
  }
  return packageJSON;
}
