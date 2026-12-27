import assert from 'node:assert/strict';

import { app, mock } from '@eggjs/mock/bootstrap';

import { DEVELOPERS_TEAM, SyncMode } from '../../../../app/common/constants.ts';
import { Package as PackageEntity } from '../../../../app/core/entity/Package.ts';
import { TeamMember } from '../../../../app/core/entity/TeamMember.ts';
import { TeamPackage } from '../../../../app/core/entity/TeamPackage.ts';
import { OrgService } from '../../../../app/core/service/OrgService.ts';
import { OrgRepository } from '../../../../app/repository/OrgRepository.ts';
import { PackageRepository } from '../../../../app/repository/PackageRepository.ts';
import { TeamRepository } from '../../../../app/repository/TeamRepository.ts';
import { UserRepository } from '../../../../app/repository/UserRepository.ts';
import { DATABASE_TYPE, database } from '../../../../config/database.ts';
import { TestUtil } from '../../../TestUtil.ts';

// Remote NFS clients (OSS, S3) expose url(), so a tarball download is a redirect instead of a stream.
const nfsClientHasUrl = ['oss', 's3'].includes(process.env.CNPMCORE_NFS_TYPE ?? '');

describe('test/port/controller/package/ReadAccessAuth.test.ts', () => {
  let adminUser: any;
  let normalUser: any;
  let teamMember: any;
  let orgRepository: OrgRepository;
  let teamRepository: TeamRepository;
  let packageRepository: PackageRepository;
  let userRepository: UserRepository;

  beforeEach(async () => {
    orgRepository = await app.getEggObject(OrgRepository);
    teamRepository = await app.getEggObject(TeamRepository);
    packageRepository = await app.getEggObject(PackageRepository);
    userRepository = await app.getEggObject(UserRepository);

    adminUser = await TestUtil.createAdmin();
    normalUser = await TestUtil.createUser({ name: 'org-read-normaluser' });
    teamMember = await TestUtil.createUser({ name: 'org-read-teammember' });
  });

  describe('self scope + no team binding = everyone can read', () => {
    beforeEach(async () => {
      // Create a package in @cnpm scope with NO team binding
      const pkgEntity = PackageEntity.create({
        scope: '@cnpm',
        name: 'public-pkg',
        isPrivate: true,
        description: 'test package without team binding',
      });
      await packageRepository.savePackage(pkgEntity);
    });

    it('should allow read without login (GET /:fullname)', async () => {
      const res = await app.httpRequest().get('/@cnpm/public-pkg').set('Accept', 'application/json');
      // Should not be 401 or 403
      assert(![401, 403].includes(res.status), `expected no auth error, got ${res.status}`);
    });

    it('should allow read without login (GET /:fullname/:version)', async () => {
      const res = await app.httpRequest().get('/@cnpm/public-pkg/1.0.0');
      assert(![401, 403].includes(res.status), `expected no auth error, got ${res.status}`);
    });

    it('should allow read without login (GET /:fullname/-/:file.tgz)', async () => {
      const res = await app.httpRequest().get('/@cnpm/public-pkg/-/public-pkg-1.0.0.tgz');
      assert(![401, 403].includes(res.status), `expected no auth error, got ${res.status}`);
    });

    it('should not set private cache-control when no team binding', async () => {
      const res = await app.httpRequest().get('/@cnpm/public-pkg').set('Accept', 'application/json');
      // no team binding = normal CDN behavior, not private
      assert.notEqual(res.headers['cache-control'], 'private, no-store');
    });
  });

  describe('self scope + team binding = only team members can read', () => {
    beforeEach(async () => {
      // Create org and team
      const orgService = await app.getEggObject(OrgService);
      const adminEntity = await userRepository.findUserByName(adminUser.name);
      assert(adminEntity);
      await orgService.createOrg({
        name: 'cnpm',
        creatorUserId: adminEntity.userId,
      });

      const org = await orgRepository.findOrgByName('cnpm');
      assert(org);
      const team = await teamRepository.findTeam(org.orgId, DEVELOPERS_TEAM);
      assert(team);

      // Create package and bind to team
      await TestUtil.createPackage({ name: '@cnpm/private-pkg', version: '1.0.0' });
      const pkg = await packageRepository.findPackage('@cnpm', 'private-pkg');
      assert(pkg);
      await teamRepository.addPackage(
        TeamPackage.create({
          teamId: team.teamId,
          packageId: pkg.packageId,
        }),
      );

      // Add teamMember to the team
      const teamMemberEntity = await userRepository.findUserByName(teamMember.name);
      assert(teamMemberEntity);
      await teamRepository.addMember(
        TeamMember.create({
          teamId: team.teamId,
          userId: teamMemberEntity.userId,
          role: 'member',
        }),
      );
    });

    const readPaths = ['', '/1.0.0', '/-/private-pkg-1.0.0.tgz', '/1.0.0/files?meta', '/1.0.0/files/package.json'];

    for (const suffix of readPaths) {
      it(`should enforce team access after scope configuration changes (${suffix || 'manifest'})`, async () => {
        mock(app.config.cnpmcore, 'allowScopes', []);
        mock(app.config.cnpmcore, 'enableUnpkg', true);
        const url = `/@cnpm/private-pkg${suffix}`;
        await app.httpRequest().get(url).expect(401);
        await app.httpRequest().get(url).set('authorization', normalUser.authorization).expect(403);
      });
    }

    for (const suffix of [...readPaths, '/latest', '/latest/files/package.json', '/1.0.0/files/']) {
      const isRedirect = suffix === '/latest/files/package.json' || (nfsClientHasUrl && suffix.endsWith('.tgz'));
      it(`should not let a shared cache store the response (${suffix || 'manifest'})`, async () => {
        mock(app.config.cnpmcore, 'enableCDN', true);
        mock(app.config.cnpmcore, 'enableUnpkg', true);
        const res = await app
          .httpRequest()
          .get(`/@cnpm/private-pkg${suffix}`)
          .set('authorization', teamMember.authorization)
          .expect(isRedirect ? 302 : 200);
        assert.equal(res.headers['cache-control'], 'private, no-store');
      });
    }

    it('should not let a shared cache store a tarball proxied from upstream', async () => {
      mock(app.config.cnpmcore, 'syncMode', SyncMode.proxy);
      mock(app.config.cnpmcore, 'redirectNotFound', false);
      app.mockHttpclient('https://registry.npmjs.org/@cnpm/private-pkg/-/private-pkg-2.0.0.tgz', 'GET', {
        data: await TestUtil.readFixturesFile('registry.npmjs.org/foobar/-/foobar-1.0.0.tgz'),
        headers: { 'cache-control': 'public, max-age=31557600' },
        persist: false,
      });
      const res = await app
        .httpRequest()
        .get('/@cnpm/private-pkg/-/private-pkg-2.0.0.tgz')
        .set('authorization', teamMember.authorization)
        .expect(200);
      assert.equal(res.headers['cache-control'], 'private, no-store');
    });

    // These spellings resolve to the same package under the shipped MySQL scope collation.
    const mysqlIt = database.type === DATABASE_TYPE.MySQL ? it : it.skip;
    for (const alias of ['@CNPM', '@CnPm', '@cnpm%20', '@c%C3%B1pm']) {
      // Version/file routes reject whitespace and accents during spec validation.
      const paths = alias.includes('%') ? ['', '/-/private-pkg-1.0.0.tgz'] : readPaths;
      for (const suffix of paths) {
        mysqlIt(`should deny unauthorized database-equivalent scope ${alias}${suffix}`, async () => {
          mock(app.config.cnpmcore, 'enableUnpkg', true);
          const url = `/${alias}/private-pkg${suffix}`;
          await app.httpRequest().get(url).expect(401);
          await app.httpRequest().get(url).set('authorization', normalUser.authorization).expect(403);
        });
      }
    }

    mysqlIt(
      'should authorize a team member using a database-equivalent scope before serving cached manifests',
      async () => {
        for (const scope of ['@cnpm', '@CNPM']) {
          for (let attempt = 0; attempt < 2; attempt++) {
            const res = await app
              .httpRequest()
              .get(`/${scope}/private-pkg`)
              .set('authorization', teamMember.authorization)
              .expect(200);
            assert.equal(res.body.name, '@cnpm/private-pkg');
            assert.equal(res.headers['cache-control'], 'private, no-store');
          }
          await app.httpRequest().get(`/${scope}/private-pkg`).expect(401);
        }
      },
    );

    it('should 401 without login (GET /:fullname)', async () => {
      const res = await app.httpRequest().get('/@cnpm/private-pkg').set('Accept', 'application/json');
      assert.equal(res.status, 401);
    });

    it('should 403 for user not in team (GET /:fullname)', async () => {
      const res = await app
        .httpRequest()
        .get('/@cnpm/private-pkg')
        .set('authorization', normalUser.authorization)
        .set('Accept', 'application/json');
      assert.equal(res.status, 403);
    });

    it('should pass for team member (GET /:fullname)', async () => {
      const res = await app
        .httpRequest()
        .get('/@cnpm/private-pkg')
        .set('authorization', teamMember.authorization)
        .set('Accept', 'application/json');
      assert([200, 404].includes(res.status), `expected 200 or 404, got ${res.status}`);
    });

    it('should pass for admin (GET /:fullname)', async () => {
      const res = await app
        .httpRequest()
        .get('/@cnpm/private-pkg')
        .set('authorization', adminUser.authorization)
        .set('Accept', 'application/json');
      assert([200, 404].includes(res.status), `expected 200 or 404, got ${res.status}`);
    });

    it('should 401 without login (GET /:fullname/:version)', async () => {
      const res = await app.httpRequest().get('/@cnpm/private-pkg/1.0.0');
      assert.equal(res.status, 401);
    });

    it('should 403 for user not in team (GET /:fullname/:version)', async () => {
      const res = await app
        .httpRequest()
        .get('/@cnpm/private-pkg/1.0.0')
        .set('authorization', normalUser.authorization);
      assert.equal(res.status, 403);
    });

    it('should 401 without login (GET /:fullname/-/:file.tgz)', async () => {
      const res = await app.httpRequest().get('/@cnpm/private-pkg/-/private-pkg-1.0.0.tgz');
      assert.equal(res.status, 401);
    });

    it('should 403 for user not in team (GET /:fullname/-/:file.tgz)', async () => {
      const res = await app
        .httpRequest()
        .get('/@cnpm/private-pkg/-/private-pkg-1.0.0.tgz')
        .set('authorization', normalUser.authorization);
      assert.equal(res.status, 403);
    });

    it('should pass for admin (GET /:fullname/-/:file.tgz)', async () => {
      const res = await app
        .httpRequest()
        .get('/@cnpm/private-pkg/-/private-pkg-1.0.0.tgz')
        .set('authorization', adminUser.authorization);
      assert(![401, 403].includes(res.status), `expected auth to pass, got ${res.status}`);
    });
  });
});
