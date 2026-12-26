import fs from 'node:fs/promises';
import path from 'node:path';

import { TestUtil } from '../TestUtil.ts';

export async function createNpmFixture() {
  const demoDir = await TestUtil.copyFixtures('demo');
  const root = path.dirname(demoDir);
  return {
    demoDir,
    fooPkgDir: TestUtil.getFixtures('@cnpm/foo'),
    cacheDir: path.join(root, 'cache'),
    userconfig: path.join(root, '.npmrc'),
  };
}

export async function npmLogin(registry: string, userconfig: string) {
  const response = await fetch(`${registry}/-/user/org.couchdb.user:testuser`, {
    headers: {
      Authorization: 'Bearer 123123123',
      'Content-Type': 'application/json',
    },
    method: 'PUT',
    body: JSON.stringify({
      name: 'testuser',
      password: '123123123',
      email: 'testuser@example.com',
      type: 'user',
    }),
  });
  if (!response.ok) {
    throw new Error(`Failed to login: ${await response.text()}`);
  }
  const body = await response.json();
  const registryUrl = new URL(registry);
  await fs.writeFile(userconfig, `\n//${registryUrl.host}/:_authToken=${body.token}\n`);
}
