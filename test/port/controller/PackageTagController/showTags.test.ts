import assert from 'node:assert/strict';

import { app, mock } from '@eggjs/mock/bootstrap';

import { TestUtil, type TestUser } from '../../../../test/TestUtil.ts';

describe('test/port/controller/PackageTagController/showTags.test.ts', () => {
  let publisher: TestUser;
  beforeEach(async () => {
    publisher = await TestUtil.createUser();
  });

  describe('[GET /-/package/:fullname/dist-tags] showTags()', () => {
    it('should 404 when package not exists', async () => {
      const res = await app.httpRequest().get('/-/package/@cnpm/not-exists/dist-tags').expect(404);
      assert.equal(res.body.error, '[NOT_FOUND] @cnpm/not-exists not found');
    });

    it('should 404 when package not exists on syncMode=all', async () => {
      mock(app.config.cnpmcore, 'syncMode', 'all');
      let res = await app.httpRequest().get('/-/package/not-exists/dist-tags');
      assert.ok(res.status === 404);
      assert.ok(res.body.error === '[NOT_FOUND] not-exists not found');

      res = await app.httpRequest().get('/-/package/@foo/not-exists/dist-tags');
      assert.ok(res.status === 404);
      assert.ok(res.body.error === '[NOT_FOUND] @foo/not-exists not found');
    });

    it('should 302 when package not exists on syncMode=none', async () => {
      mock(app.config.cnpmcore, 'syncMode', 'none');
      let res = await app.httpRequest().get('/-/package/not-exists/dist-tags');
      assert.ok(res.status === 302);
      assert.ok(res.headers.location === 'https://registry.npmjs.org/-/package/not-exists/dist-tags');

      res = await app.httpRequest().get('/-/package/@foo/not-exists/dist-tags');
      assert.ok(res.status === 302);
      assert.ok(res.headers.location === 'https://registry.npmjs.org/-/package/@foo/not-exists/dist-tags');
    });

    for (const name of ['@cnpm/koa', 'files', 'a', 'is-number']) {
      it(`should get package tags for ${name}`, async () => {
        mock(app.config.cnpmcore, 'allowPublishNonScopePackage', true);
        const pkg = await TestUtil.getFullPackage({
          name,
          version: '1.0.0',
        });
        await app
          .httpRequest()
          .put(`/${pkg.name}`)
          .set('authorization', publisher.authorization)
          .set('user-agent', publisher.ua)
          .send(pkg)
          .expect(201);

        const res = await app.httpRequest().get(`/-/package/${pkg.name}/dist-tags`).expect(200);
        assert.equal(res.body.latest, '1.0.0');
        assert.deepEqual(Object.keys(res.body), ['latest']);
      });
    }

    it('should 403 dist-tags for team-private package without access', async () => {
      const victim = await TestUtil.createUser({ name: 'tag-victim-priv' });
      const attacker = await TestUtil.createUser({ name: 'tag-attacker-priv' });
      const pkg = await TestUtil.getFullPackage({ name: '@cnpm/tag-private', version: '1.0.0' });
      await app
        .httpRequest()
        .put(`/${pkg.name}`)
        .set('authorization', victim.authorization)
        .set('user-agent', victim.ua)
        .send(pkg)
        .expect(201);
      await app
        .httpRequest()
        .put('/-/org/cnpm/team')
        .set('authorization', victim.authorization)
        .send({ name: 'tag-vteam' })
        .expect(200);
      await app
        .httpRequest()
        .put('/-/team/cnpm/tag-vteam/package')
        .set('authorization', victim.authorization)
        .send({ package: pkg.name })
        .expect(200);

      await app.httpRequest().get(`/-/package/${pkg.name}/dist-tags`).expect(401);
      await app
        .httpRequest()
        .get(`/-/package/${pkg.name}/dist-tags`)
        .set('authorization', attacker.authorization)
        .expect(403);
      const ok = await app
        .httpRequest()
        .get(`/-/package/${pkg.name}/dist-tags`)
        .set('authorization', victim.authorization)
        .expect(200);
      assert.equal(ok.body.latest, '1.0.0');
      assert.equal(ok.headers['cache-control'], 'private, no-store');
    });
  });
});
