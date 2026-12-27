import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';

import { app, mock } from '@eggjs/mock/bootstrap';

import { OrgService } from '../../../../app/core/service/OrgService.ts';
import { TeamService } from '../../../../app/core/service/TeamService.ts';
import { ChangesStreamController } from '../../../../app/port/controller/ChangesStreamController.ts';
import { ChangeRepository } from '../../../../app/repository/ChangeRepository.ts';
import { TeamRepository } from '../../../../app/repository/TeamRepository.ts';
import { TestUtil, type TestUser } from '../../../../test/TestUtil.ts';

describe('test/port/controller/ChangesStreamController/listChanges.test.ts', () => {
  describe('[GET /_changes] listChanges()', () => {
    it('should 422 when since is not number', async () => {
      const res = await app.httpRequest().get('/_changes?since=abc');
      assert.equal(res.status, 422);
      assert.equal(res.body.error, '[INVALID_PARAM] since: must be integer');
    });

    it('should 200', async () => {
      let res = await app.httpRequest().get('/_changes');
      assert.equal(res.status, 200);
      assert.equal(res.body.results.length, 0);
      res = await app.httpRequest().get('/_changes?since=100');
      assert.equal(res.status, 200);
      assert.equal(res.body.results.length, 0);

      const { pkg } = await TestUtil.createPackage();
      await setTimeout(100);
      res = await app.httpRequest().get('/_changes');
      assert.equal(res.status, 200);
      assert.equal(res.body.results.length, 1, `res.body.results.length: ${res.body.results.length}`);
      assert.equal(res.body.results[0].type, 'PACKAGE_VERSION_ADDED');
      assert.equal(res.body.results[0].id, pkg.name);
      assert.ok(res.body.results[0].seq);
      assert.equal(
        res.body.results[0].changes.length,
        1,
        `res.body.results[0].changes.length: ${res.body.results[0].changes.length}`,
      );

      const since = res.body.results[0].seq;
      res = await app.httpRequest().get('/_changes').query({ since });
      assert.equal(res.status, 200);
      assert.equal(res.body.results.length, 1, `res.body.results.length: ${res.body.results.length}`);

      await TestUtil.createPackage({ name: '@cnpm/other-package' });
      await setTimeout(100);
      res = await app.httpRequest().get('/_changes').query({ since });
      assert.equal(res.status, 200);
      assert.equal(res.body.results.length, 2, `res.body.results.length: ${res.body.results.length}`);
      assert.equal(res.body.results[0].type, 'PACKAGE_VERSION_ADDED');

      res = await app.httpRequest().get('/_changes');
      assert.equal(res.status, 200);
      assert.equal(res.body.results.length, 2, `res.body.results.length: ${res.body.results.length}`);
      // the filter is off by default
      assert.equal(app.config.cnpmcore.enablePrivateChangesFilter, false);
      assert.deepEqual(Object.keys(res.body), ['results']);
    });
  });

  describe('[GET /_changes] listChanges() with enablePrivateChangesFilter', () => {
    let owner: TestUser;
    beforeEach(async () => {
      mock(app.config.cnpmcore, 'enablePrivateChangesFilter', true);
      owner = await TestUtil.createUser({ name: 'changes-owner' });
    });

    // wait for the event handlers, they write the changes after the response
    async function publish(name: string, version = '1.0.0') {
      await app
        .httpRequest()
        .put(`/${name}`)
        .set('authorization', owner.authorization)
        .set('user-agent', owner.ua)
        .send(await TestUtil.getFullPackage({ name, version }))
        .expect(201);
      await app.backgroundTasksFinished();
    }

    async function createTeam(team: string) {
      await app
        .httpRequest()
        .put('/-/org/cnpm/team')
        .set('authorization', owner.authorization)
        .send({ name: team })
        .expect(200);
      const org = await app.getEggObject(OrgService).then((service) => service.findOrgByName('cnpm'));
      assert.ok(org);
      const entity = await app.getEggObject(TeamRepository).then((repository) => repository.findTeam(org.orgId, team));
      assert.ok(entity);
      return entity;
    }

    async function bind(team: string, name: string) {
      await app
        .httpRequest()
        .put(`/-/team/cnpm/${team}/package`)
        .set('authorization', owner.authorization)
        .send({ package: name })
        .expect(200);
    }

    async function unbind(team: string, name: string) {
      await app
        .httpRequest()
        .delete(`/-/team/cnpm/${team}/package`)
        .set('authorization', owner.authorization)
        .send({ package: name })
        .expect(200);
      await app.backgroundTasksFinished();
    }

    async function list(since = 0, authorization = '') {
      const res = await app
        .httpRequest()
        .get('/_changes')
        .query({ since })
        .set('authorization', authorization)
        .expect(200);
      const ids: string[] = res.body.results.map((change: { id: string }) => change.id);
      return { ids, seqs: res.body.results.map((change: { seq: number }) => change.seq), res };
    }

    // all PACKAGE_META_CHANGED rows, also the ones that the feed omits
    async function listAnnounced() {
      const changeRepository = await app.getEggObject(ChangeRepository);
      const changes = await changeRepository.query(0, 1000);
      return changes.filter((change) => change.type === 'PACKAGE_META_CHANGED').map((change) => change.targetName);
    }

    it('should only show changes of team-private packages to callers who can read them', async () => {
      const outsider = await TestUtil.createUser({ name: 'changes-outsider' });
      const names = ['@cnpm/changes-public', '@cnpm/changes-private'];
      await publish(names[0]);
      await publish(names[1]);
      await createTeam('changes-team');
      await bind('changes-team', names[1]);

      const anonymous = await list();
      assert.deepEqual(anonymous.ids, [names[0]]);
      // the answer depends on the caller
      assert.equal(anonymous.res.headers['cache-control'], 'private, no-store');
      assert.deepEqual((await list(0, outsider.authorization)).ids, [names[0]]);
      assert.deepEqual((await list(0, 'Bearer cnpm_invalid')).ids, [names[0]]);

      const member = await list(0, owner.authorization);
      assert.deepEqual(member.ids, names);
      assert.equal(member.res.headers['cache-control'], 'private, no-store');
      const admin = await TestUtil.createAdmin();
      assert.deepEqual((await list(0, admin.authorization)).ids, names);

      // the binding decides, not allowScopes: the scope may be missing from the config
      mock(app.config.cnpmcore, 'allowScopes', []);
      assert.deepEqual((await list()).ids, [names[0]]);

      // without the filter everyone sees all changes, and the response has no new fields
      mock(app.config.cnpmcore, 'enablePrivateChangesFilter', false);
      const unfiltered = await list();
      assert.deepEqual(unfiltered.ids, names);
      assert.deepEqual(Object.keys(unfiltered.res.body), ['results']);
      assert.equal(unfiltered.res.headers['cache-control'], undefined);
    });

    it('should not set the cache header when there are no team-private packages', async () => {
      await publish('@cnpm/changes-all-public');
      const { ids, seqs, res } = await list();
      assert.deepEqual(ids, ['@cnpm/changes-all-public']);
      assert.equal(res.body.last_seq, seqs[0]);
      assert.equal(res.headers['cache-control'], undefined);

      // no last_seq when there are no changes
      assert.deepEqual((await list(seqs[0] + 1)).res.body, { results: [] });
    });

    it('should scan past omitted changes, within a limit', async () => {
      mock(ChangesStreamController, 'PAGE_SIZE', 2);
      const names = ['@cnpm/changes-page-a', '@cnpm/changes-page-private', '@cnpm/changes-page-b'];
      await publish(names[0]);
      for (const version of ['1.0.0', '1.0.1', '1.0.2', '1.0.3']) {
        await publish(names[1], version);
      }
      await publish(names[2]);
      await createTeam('changes-page-team');
      await bind('changes-page-team', names[1]);

      // the page is filled with the next visible change instead of stopping at omitted ones
      const { ids, seqs, res } = await list();
      assert.deepEqual(ids, [names[0], names[2]]);
      assert.equal(res.body.last_seq, seqs[1]);

      // the scan is limited, last_seq lets consumers resume past the omitted changes
      mock(ChangesStreamController, 'MAX_SCAN_PAGES', 1);
      let since: number = seqs[0];
      const seen: string[] = [];
      let requests = 0;
      while (!seen.includes(names[2])) {
        const page = await list(since);
        assert.ok(page.res.body.last_seq > since, 'last_seq must advance');
        assert.ok(++requests < 10);
        since = page.res.body.last_seq;
        seen.push(...page.ids);
      }
      assert.ok(requests > 1);
      assert.deepEqual(seen, [names[0], names[2]]);
    });

    it('should not move last_seq past changes that did not fit in the page', async () => {
      mock(ChangesStreamController, 'PAGE_SIZE', 2);
      const names = ['a', 'private', 'b', 'c'].map((name) => `@cnpm/changes-fit-${name}`);
      for (const name of names) {
        await publish(name);
      }
      await createTeam('changes-fit-team');
      await bind('changes-fit-team', names[1]);

      // the second scan reads b and c, only b fits
      const first = await list();
      assert.deepEqual(first.ids, [names[0], names[2]]);
      assert.equal(first.res.body.last_seq, first.seqs[1]);
      assert.deepEqual((await list(first.res.body.last_seq)).ids, [names[2], names[3]]);
    });

    it('should show the new change of a package that becomes public during the scan', async () => {
      mock(ChangesStreamController, 'PAGE_SIZE', 2);
      const name = '@cnpm/changes-race';
      await publish(name, '1.0.0');
      await publish(name, '1.0.1');
      const team = await createTeam('changes-race-team');
      await bind('changes-race-team', name);
      assert.deepEqual((await list()).ids, []);

      const teamService = await app.getEggObject(TeamService);
      const changeRepository = await app.getEggObject(ChangeRepository);
      const query = changeRepository.query.bind(changeRepository);
      let scans = 0;
      mock(ChangeRepository.prototype, 'query', async (since: number, limit: number) => {
        scans++;
        if (scans === 2) {
          await teamService.removeTeam(team.teamId);
          await app.backgroundTasksFinished();
        }
        return await query(since, limit);
      });
      const { res } = await list();
      assert.equal(res.body.results.length, 1);
      assert.equal(res.body.results[0].id, name);
      assert.equal(res.body.results[0].type, 'PACKAGE_META_CHANGED');
    });

    it('should announce a package when it loses its last team binding', async () => {
      const names = ['revoke', 'team', 'org'].map((name) => `@cnpm/changes-unbind-${name}`);
      for (const name of names) {
        await publish(name);
      }
      const team1 = await createTeam('changes-unbind-t1');
      const team2 = await createTeam('changes-unbind-t2');
      await bind(team1.name, names[0]);
      await bind(team2.name, names[1]);
      await bind(team1.name, names[2]);
      await bind(team2.name, names[2]);
      assert.deepEqual((await list()).ids, []);
      assert.deepEqual(await listAnnounced(), []);

      await unbind(team1.name, names[0]);
      assert.deepEqual(await listAnnounced(), [names[0]]);
      // nothing to announce when there was no binding
      await unbind(team1.name, names[0]);
      assert.deepEqual(await listAnnounced(), [names[0]]);

      // team1 still has names[2]
      const teamService = await app.getEggObject(TeamService);
      await teamService.removeTeam(team2.teamId);
      await app.backgroundTasksFinished();
      assert.deepEqual(await listAnnounced(), [names[0], names[1]]);

      const orgService = await app.getEggObject(OrgService);
      await orgService.removeOrg(team1.orgId);
      await app.backgroundTasksFinished();
      assert.deepEqual(await listAnnounced(), names);
      assert.deepEqual((await list()).ids.slice(-3), names);
    });

    it('should not announce packages without the filter', async () => {
      mock(app.config.cnpmcore, 'enablePrivateChangesFilter', false);
      await publish('@cnpm/changes-unfiltered');
      await createTeam('changes-unfiltered-team');
      await bind('changes-unfiltered-team', '@cnpm/changes-unfiltered');
      await unbind('changes-unfiltered-team', '@cnpm/changes-unfiltered');
      assert.deepEqual(await listAnnounced(), []);
    });
  });
});
