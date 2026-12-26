import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { app, mock } from '@eggjs/mock/bootstrap';

import dayjs from '../../../../app/common/dayjs.ts';
import { PackageRepository } from '../../../../app/repository/PackageRepository.ts';
import { TestUtil, type TestUser } from '../../../../test/TestUtil.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SavePackageVersionDownloadCounterPath = path.join(
  __dirname,
  '../../../../app/port/schedule/SavePackageVersionDownloadCounter.ts',
);

describe('test/port/controller/DownloadController/showPackageDownloads.test.ts', () => {
  let publisher: TestUser;
  beforeEach(async () => {
    publisher = await TestUtil.createUser();
  });

  describe('[GET /downloads/range/:range/:fullname] showPackageDownloads()', () => {
    it('should get package download infos', async () => {
      let pkg = await TestUtil.getFullPackage({
        name: '@cnpm/koa',
        version: '1.0.0',
      });
      await app
        .httpRequest()
        .put(`/${pkg.name}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .send(pkg)
        .expect(201);
      pkg = await TestUtil.getFullPackage({
        name: '@cnpm/koa',
        version: '2.0.0',
      });
      await app
        .httpRequest()
        .put(`/${pkg.name}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .send(pkg)
        .expect(201);
      mock(app.config.cnpmcore, 'allowPublishNonScopePackage', true);
      const pkg2 = await TestUtil.getFullPackage({
        name: 'foo',
        version: '1.0.0',
      });
      await app
        .httpRequest()
        .put(`/${pkg2.name}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .send(pkg2)
        .expect(201);

      const pkg3 = await TestUtil.getFullPackage({
        name: '@malware-test-cloth-diner-bosks-zante/foo',
        version: '1.0.0',
      });
      await app
        .httpRequest()
        .put(`/${pkg3.name}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .send(pkg3)
        .expect(201);
      if (app.config.nfs.client) {
        await app.httpRequest().get(`/${pkg.name}/-/koa-1.0.0.tgz`).expect(302);
        await app.httpRequest().get(`/${pkg.name}/-/koa-1.0.0.tgz`).expect(302);
        await app.httpRequest().get(`/${pkg.name}/-/koa-1.0.0.tgz`).expect(302);
        await app.httpRequest().get(`/${pkg.name}/-/koa-2.0.0.tgz`).expect(302);
        await app.httpRequest().get(`/${pkg2.name}/-/foo-1.0.0.tgz`).expect(302);
        await app.httpRequest().get(`/${pkg3.name}/-/foo-1.0.0.tgz`).expect(302);
      } else {
        await app
          .httpRequest()
          .get(`/${pkg.name}/-/koa-1.0.0.tgz`)
          .expect('content-type', 'application/octet-stream')
          .expect(200);
        await app
          .httpRequest()
          .get(`/${pkg.name}/-/koa-1.0.0.tgz`)
          .expect('content-type', 'application/octet-stream')
          .expect(200);
        await app
          .httpRequest()
          .get(`/${pkg.name}/-/koa-1.0.0.tgz`)
          .expect('content-type', 'application/octet-stream')
          .expect(200);
        await app
          .httpRequest()
          .get(`/${pkg.name}/-/koa-2.0.0.tgz`)
          .expect('content-type', 'application/octet-stream')
          .expect(200);
        await app
          .httpRequest()
          .get(`/${pkg2.name}/-/foo-1.0.0.tgz`)
          .expect('content-type', 'application/octet-stream')
          .expect(200);
        await app
          .httpRequest()
          .get(`/${pkg3.name}/-/foo-1.0.0.tgz`)
          .expect('content-type', 'application/octet-stream')
          .expect(200);
      }

      await app.runSchedule(SavePackageVersionDownloadCounterPath);

      const start = dayjs().subtract(100, 'days').format('YYYY-MM-DD');
      const end = dayjs().add(100, 'days').format('YYYY-MM-DD');
      let res = await app
        .httpRequest()
        .get(`/downloads/range/${start}:${end}/@cnpm/koa`)
        .expect(200)
        .expect('content-type', 'application/json; charset=utf-8');
      let data = res.body;
      // console.log(data);
      assert.ok(data.downloads.length > 0);
      assert.equal(data.downloads[0].downloads, 4);
      assert.equal(data.versions['1.0.0'][0].downloads, 3);

      res = await app
        .httpRequest()
        .get(`/downloads/range/${start}:${end}/foo`)
        .expect(200)
        .expect('content-type', 'application/json; charset=utf-8');
      data = res.body;
      // console.log(data);
      assert.ok(data.downloads.length > 0);
      assert.ok(data.downloads[0].downloads === 1);
      assert.ok(data.versions['1.0.0'][0].downloads === 1);

      // __total__
      res = await app
        .httpRequest()
        .get(`/downloads/total/${start}:${end}`)
        .expect(200)
        .expect('content-type', 'application/json; charset=utf-8');
      data = res.body;
      // console.log(data);
      assert.ok(data.downloads.length > 0);
      assert.equal(data.downloads[0].downloads, 6);
      assert.ok(!data.versions);

      // scope
      res = await app
        .httpRequest()
        .get(`/downloads/@cnpm/${start}:${end}`)
        .expect(200)
        .expect('content-type', 'application/json; charset=utf-8');
      data = res.body;
      // console.log(data);
      assert.ok(data.downloads.length > 0);
      assert.equal(data.downloads[0].downloads, 4);
      assert.ok(!data.versions);

      res = await app
        .httpRequest()
        .get(`/downloads/@malware-test-cloth-diner-bosks-zante/${start}:${end}`)
        .expect(200)
        .expect('content-type', 'application/json; charset=utf-8');
      data = res.body;
      // console.log(data);
      assert.ok(data.downloads.length > 0);
      assert.equal(data.downloads[0].downloads, 1);
      assert.ok(!data.versions);
    });

    it('should get package download infos auto handle start and end position', async () => {
      const pkg = await TestUtil.getFullPackage({
        name: '@cnpm/koa',
        version: '1.0.0',
      });
      await app
        .httpRequest()
        .put(`/${pkg.name}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .send(pkg)
        .expect(201);
      if (app.config.nfs.client) {
        await app.httpRequest().get(`/${pkg.name}/-/koa-1.0.0.tgz`).expect(302);
      } else {
        await app
          .httpRequest()
          .get(`/${pkg.name}/-/koa-1.0.0.tgz`)
          .expect('content-type', 'application/octet-stream')
          .expect(200);
      }

      await app.runSchedule(SavePackageVersionDownloadCounterPath);

      const start = dayjs().format('YYYY-MM-DD');
      const end = dayjs().add(100, 'days').format('YYYY-MM-DD');
      const res = await app
        .httpRequest()
        .get(`/downloads/range/${end}:${start}/@cnpm/koa`)
        .expect(200)
        .expect('content-type', 'application/json; charset=utf-8');
      const data = res.body;
      // console.log(data);
      assert.ok(data.downloads.length > 0);
      assert.ok(data.versions);
    });

    it('should get package download infos with empty data', async () => {
      const pkg = await TestUtil.getFullPackage({
        name: '@cnpm/koa',
        version: '1.0.0',
      });
      await app
        .httpRequest()
        .put(`/${pkg.name}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .send(pkg)
        .expect(201);

      await app.runSchedule(SavePackageVersionDownloadCounterPath);

      const start = dayjs().format('YYYY-MM-DD');
      const end = dayjs().format('YYYY-MM-DD');
      const res = await app
        .httpRequest()
        .get(`/downloads/range/${start}:${end}/@cnpm/koa`)
        .expect(200)
        .expect('content-type', 'application/json; charset=utf-8');
      const data = res.body;
      assert.equal(data.downloads.length, 0);
    });

    it('should 404 when package not exists', async () => {
      const start = dayjs().format('YYYY-MM-DD');
      const end = dayjs().format('YYYY-MM-DD');
      const res = await app
        .httpRequest()
        .get(`/downloads/range/${start}:${end}/@cnpm/koa-not-exists`)
        .expect(404)
        .expect('content-type', 'application/json; charset=utf-8');
      const data = res.body;
      assert.equal(data.error, '[NOT_FOUND] @cnpm/koa-not-exists not found');
    });

    it('should 422 when out of range', async () => {
      const start = dayjs().format('YYYY-MM-DD');
      const end = dayjs().add(1, 'year').add(1, 'day').format('YYYY-MM-DD');
      const res = await app
        .httpRequest()
        .get(`/downloads/range/${start}:${end}/@cnpm/koa`)
        .expect(422)
        .expect('content-type', 'application/json; charset=utf-8');
      const data = res.body;
      assert.match(data.error, /beyond the processable range/);
    });

    it('should 422 when out of range, switch start and end range', async () => {
      const start = dayjs().format('YYYY-MM-DD');
      const end = dayjs().add(1, 'year').add(10, 'day').format('YYYY-MM-DD');
      const res = await app
        .httpRequest()
        .get(`/downloads/range/${end}:${start}/@cnpm/koa`)
        .expect(422)
        .expect('content-type', 'application/json; charset=utf-8');
      const data = res.body;
      assert.match(data.error, /beyond the processable range/);
    });

    it('should 422 when range format invalid', async () => {
      let res = await app
        .httpRequest()
        .get('/downloads/range/f:b/@cnpm/koa')
        .expect('content-type', 'application/json; charset=utf-8');
      let data = res.body;
      assert.equal(res.status, 422);
      assert.equal(
        data.error,
        '[UNPROCESSABLE_ENTITY] range(f:b) format invalid, must be "last-day", "last-week", "last-month", "last-year", "YYYY-MM-DD" or "YYYY-MM-DD:YYYY-MM-DD" style',
      );

      res = await app
        .httpRequest()
        .get('/downloads/range/2017-10-1:2017-09-10/@cnpm/koa')
        .expect('content-type', 'application/json; charset=utf-8');
      data = res.body;
      assert.equal(res.status, 422);
      assert.equal(
        data.error,
        '[UNPROCESSABLE_ENTITY] range(2017-10-1:2017-09-10) format invalid, must be "last-day", "last-week", "last-month", "last-year", "YYYY-MM-DD" or "YYYY-MM-DD:YYYY-MM-DD" style',
      );

      res = await app
        .httpRequest()
        .get('/downloads/range/2017-10-91:2017-09-10/@cnpm/koa')
        .expect('content-type', 'application/json; charset=utf-8');
      data = res.body;
      assert.equal(res.status, 422);
      assert.equal(
        data.error,
        '[UNPROCESSABLE_ENTITY] range(2017-10-91:2017-09-10) format invalid, must be "last-day", "last-week", "last-month", "last-year", "YYYY-MM-DD" or "YYYY-MM-DD:YYYY-MM-DD" style',
      );

      res = await app
        .httpRequest()
        .get('/downloads/range/2017-10-91:2017-00-10/@cnpm/koa')
        .expect('content-type', 'application/json; charset=utf-8');
      data = res.body;
      assert.equal(res.status, 422);
      assert.equal(
        data.error,
        '[UNPROCESSABLE_ENTITY] range(2017-10-91:2017-00-10) format invalid, must be "last-day", "last-week", "last-month", "last-year", "YYYY-MM-DD" or "YYYY-MM-DD:YYYY-MM-DD" style',
      );

      res = await app
        .httpRequest()
        .get('/downloads/range/2017-10-11:2017-09-99/@cnpm/koa')
        .expect('content-type', 'application/json; charset=utf-8');
      data = res.body;
      assert.equal(res.status, 422);
      assert.equal(
        data.error,
        '[UNPROCESSABLE_ENTITY] range(2017-10-11:2017-09-99) format invalid, must be "last-day", "last-week", "last-month", "last-year", "YYYY-MM-DD" or "YYYY-MM-DD:YYYY-MM-DD" style',
      );
    });
  });

  describe('[GET /downloads/point/:range/:fullname] showPackageDownloadPoint()', () => {
    it('should get point downloads with date range', async () => {
      const pkg = await TestUtil.getFullPackage({ name: '@cnpm/koa', version: '1.0.0' });
      await app
        .httpRequest()
        .put(`/${pkg.name}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .send(pkg)
        .expect(201);
      if (app.config.nfs.client) {
        await app.httpRequest().get(`/${pkg.name}/-/koa-1.0.0.tgz`).expect(302);
        await app.httpRequest().get(`/${pkg.name}/-/koa-1.0.0.tgz`).expect(302);
      } else {
        await app.httpRequest().get(`/${pkg.name}/-/koa-1.0.0.tgz`).expect(200);
        await app.httpRequest().get(`/${pkg.name}/-/koa-1.0.0.tgz`).expect(200);
      }
      await app.runSchedule(SavePackageVersionDownloadCounterPath);

      const start = dayjs().subtract(1, 'day').format('YYYY-MM-DD');
      const end = dayjs().add(1, 'day').format('YYYY-MM-DD');
      const res = await app.httpRequest().get(`/downloads/point/${start}:${end}/@cnpm/koa`).expect(200);
      const data = res.body;
      assert.equal(data.downloads, 2);
      assert.equal(data.package, '@cnpm/koa');
      assert.equal(data.start, start);
      assert.equal(data.end, end);
    });

    it('should support last-day period alias', async () => {
      const pkg = await TestUtil.getFullPackage({ name: '@cnpm/koa', version: '1.0.0' });
      await app
        .httpRequest()
        .put(`/${pkg.name}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .send(pkg)
        .expect(201);
      const res = await app.httpRequest().get('/downloads/point/last-day/@cnpm/koa').expect(200);
      const data = res.body;
      assert.equal(typeof data.downloads, 'number');
      assert.equal(data.package, '@cnpm/koa');
      assert.ok(data.start);
      assert.ok(data.end);
      assert.equal(data.start, data.end);
    });

    it('should support last-week period alias', async () => {
      const pkg = await TestUtil.getFullPackage({ name: '@cnpm/koa', version: '1.0.0' });
      await app
        .httpRequest()
        .put(`/${pkg.name}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .send(pkg)
        .expect(201);
      const res = await app.httpRequest().get('/downloads/point/last-week/@cnpm/koa').expect(200);
      const data = res.body;
      assert.equal(typeof data.downloads, 'number');
      assert.equal(data.package, '@cnpm/koa');
      assert.ok(data.start);
      assert.ok(data.end);
    });

    it('should return 404 for non-existent package', async () => {
      const res = await app.httpRequest().get('/downloads/point/last-week/@cnpm/non-existent-pkg').expect(404);
      assert.match(res.body.error, /not found/);
    });

    it('should support single date for point endpoint', async () => {
      const pkg = await TestUtil.getFullPackage({ name: '@cnpm/koa', version: '1.0.0' });
      await app
        .httpRequest()
        .put(`/${pkg.name}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .send(pkg)
        .expect(201);
      const today = dayjs().format('YYYY-MM-DD');
      const res = await app.httpRequest().get(`/downloads/point/${today}/@cnpm/koa`).expect(200);
      const data = res.body;
      assert.equal(typeof data.downloads, 'number');
      assert.equal(data.start, today);
      assert.equal(data.end, today);
      assert.equal(data.package, '@cnpm/koa');
    });
  });

  describe('[GET /downloads/total/point/:range] showTotalDownloadPoint()', () => {
    it('should get total point downloads', async () => {
      const pkg = await TestUtil.getFullPackage({ name: '@cnpm/koa', version: '1.0.0' });
      await app
        .httpRequest()
        .put(`/${pkg.name}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .send(pkg)
        .expect(201);
      if (app.config.nfs.client) {
        await app.httpRequest().get(`/${pkg.name}/-/koa-1.0.0.tgz`).expect(302);
      } else {
        await app.httpRequest().get(`/${pkg.name}/-/koa-1.0.0.tgz`).expect(200);
      }
      await app.runSchedule(SavePackageVersionDownloadCounterPath);

      const start = dayjs().subtract(1, 'day').format('YYYY-MM-DD');
      const end = dayjs().add(1, 'day').format('YYYY-MM-DD');
      const res = await app.httpRequest().get(`/downloads/total/point/${start}:${end}`).expect(200);
      const data = res.body;
      assert.equal(typeof data.downloads, 'number');
      assert.ok(data.downloads >= 0);
      assert.ok(!data.package);
      assert.equal(data.start, start);
      assert.equal(data.end, end);
    });

    it('should support last-day alias for total point', async () => {
      const res = await app.httpRequest().get('/downloads/total/point/last-day').expect(200);
      const data = res.body;
      assert.equal(typeof data.downloads, 'number');
      assert.ok(!data.package);
    });
  });

  describe('[GET /downloads/range/:range/:fullname] period aliases', () => {
    it('should support last-month period alias for range endpoint', async () => {
      const pkg = await TestUtil.getFullPackage({ name: '@cnpm/koa', version: '1.0.0' });
      await app
        .httpRequest()
        .put(`/${pkg.name}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .send(pkg)
        .expect(201);
      const res = await app.httpRequest().get('/downloads/range/last-month/@cnpm/koa').expect(200);
      const data = res.body;
      assert.ok(Array.isArray(data.downloads));
      assert.equal(data.package, '@cnpm/koa');
      assert.ok(data.start);
      assert.ok(data.end);
    });

    it('should support last-year period alias for range endpoint', async () => {
      const pkg = await TestUtil.getFullPackage({ name: '@cnpm/koa', version: '1.0.0' });
      await app
        .httpRequest()
        .put(`/${pkg.name}`)
        .set('authorization', publisher.authorization)
        .set('user-agent', publisher.ua)
        .send(pkg)
        .expect(201);
      const res = await app.httpRequest().get('/downloads/range/last-year/@cnpm/koa').expect(200);
      const data = res.body;
      assert.ok(Array.isArray(data.downloads));
      assert.equal(data.package, '@cnpm/koa');
    });
  });

  describe('team-private package download access', () => {
    it('should 403 package download endpoints without read access', async () => {
      const victim = await TestUtil.createUser({ name: 'dl-victim-priv' });
      const attacker = await TestUtil.createUser({ name: 'dl-attacker-priv' });
      const pkg = await TestUtil.getFullPackage({ name: '@cnpm/dl-private', version: '1.0.0' });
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
        .send({ name: 'dl-vteam' })
        .expect(200);
      await app
        .httpRequest()
        .put('/-/team/cnpm/dl-vteam/package')
        .set('authorization', victim.authorization)
        .send({ package: pkg.name })
        .expect(200);

      const today = dayjs().format('YYYY-MM-DD');
      await app
        .httpRequest()
        .get(`/downloads/point/${today}/${encodeURIComponent(pkg.name)}`)
        .expect(401);
      await app
        .httpRequest()
        .get(`/downloads/point/${today}/${encodeURIComponent(pkg.name)}`)
        .set('authorization', attacker.authorization)
        .expect(403);
      await app
        .httpRequest()
        .get(`/downloads/range/${today}:${today}/${encodeURIComponent(pkg.name)}`)
        .set('authorization', attacker.authorization)
        .expect(403);
      const ok = await app
        .httpRequest()
        .get(`/downloads/point/${today}/${encodeURIComponent(pkg.name)}`)
        .set('authorization', victim.authorization)
        .expect(200);
      assert.equal(ok.headers['cache-control'], 'private, no-store');
    });

    it('should not count team-private downloads in public scope/total aggregates', async () => {
      const victim = await TestUtil.createUser({ name: 'dl-agg-victim' });
      const pkg = await TestUtil.getFullPackage({ name: '@cnpm/dl-agg-private', version: '1.0.0' });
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
        .send({ name: 'dl-agg-team' })
        .expect(200);
      await app
        .httpRequest()
        .put('/-/team/cnpm/dl-agg-team/package')
        .set('authorization', victim.authorization)
        .send({ package: pkg.name })
        .expect(200);

      const res = await app
        .httpRequest()
        .get(`/${pkg.name}/-/dl-agg-private-1.0.0.tgz`)
        .set('authorization', victim.authorization);
      assert.ok(res.status === 200 || res.status === 302, `unexpected status ${res.status}`);
      await app.runSchedule(SavePackageVersionDownloadCounterPath);

      const start = dayjs().subtract(1, 'days').format('YYYY-MM-DD');
      const end = dayjs().add(1, 'days').format('YYYY-MM-DD');
      const own = await app
        .httpRequest()
        .get(`/downloads/range/${start}:${end}/${pkg.name}`)
        .set('authorization', victim.authorization)
        .expect(200);
      assert.equal(own.body.downloads[0].downloads, 1);

      // the aggregate endpoint only serves `total` and scopes, not single packages by id
      const packageRepository = await app.getEggObject(PackageRepository);
      const packageId = await packageRepository.findPackageId('@cnpm', 'dl-agg-private');
      assert.ok(packageId);
      await app.httpRequest().get(`/downloads/${packageId}/${start}:${end}`).expect(404);

      const scopeTotal = await app.httpRequest().get(`/downloads/@cnpm/${start}:${end}`).expect(200);
      assert.deepEqual(scopeTotal.body.downloads, []);
      const total = await app.httpRequest().get(`/downloads/total/${start}:${end}`).expect(200);
      assert.deepEqual(total.body.downloads, []);
    });
  });
});
