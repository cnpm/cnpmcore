import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { app } from '@eggjs/mock/bootstrap';
import { parse } from 'yaml';

import bundle from '../../docs/openapi.json' with { type: 'json' };

const httpMethods = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']);

function operations(paths: Record<string, object>) {
  return new Set(
    Object.entries(paths).flatMap(([path, item]) =>
      Object.keys(item)
        .filter((key) => httpMethods.has(key))
        .map((key) => `${key.toUpperCase()} ${path}`),
    ),
  );
}

describe('test/port/OpenAPI.test.ts', () => {
  it('should document the registered HTTP methods and paths in both OpenAPI files', async () => {
    const registered = new Set<string>();
    for (const route of app.router.stack) {
      // HomeController handles unknown requests with two fallback routes.
      if (route.path === '/*') continue;
      let variants: Record<string, string>[] = [{}];
      for (const { name, optional } of route.paramNames) {
        const withParam = variants.map((params) => ({ ...params, [name]: `{${name}}` }));
        variants = optional ? [...variants, ...withParam] : withParam;
      }
      for (const params of variants) {
        // Let Egg expand constrained and repeated params, preserving literal colons and suffixes.
        const path = decodeURIComponent(route.url(params)).replace(/\/$/, '') || '/';
        for (const method of route.methods) {
          if (method === 'HEAD' && route.methods.includes('GET')) continue;
          registered.add(`${method} ${path}`);
        }
      }
    }

    const source = parse(await readFile(new URL('../../docs/openapi.yaml', import.meta.url), 'utf8'));
    assert.deepEqual(operations(source.paths), registered);
    assert.deepEqual(operations(bundle.paths), registered);
  });
});
