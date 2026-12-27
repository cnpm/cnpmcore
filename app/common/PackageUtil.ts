import { hash } from 'node:crypto';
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

export function calculateShasum(bytes: Uint8Array): string {
  return hash('sha1', bytes);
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
  try {
    const input = typeof contentOrFile === 'string' ? createReadStream(contentOrFile) : contentOrFile;
    for await (const entry of tar.entries(input)) {
      if (entry.path === 'package/npm-shrinkwrap.json') return true;
    }
    return false;
  } catch (cause) {
    throw new Error('[hasShrinkWrapInTgz] Fail to parse input file', { cause });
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
  for await (const entry of tar.entries(tarballBytes)) {
    if (entry.path !== 'package/package.json') continue;
    try {
      return JSON.parse(await entry.text());
    } catch (cause) {
      throw new Error('Error parsing package.json', { cause });
    }
  }
  throw new Error('Error parsing package.json');
}
