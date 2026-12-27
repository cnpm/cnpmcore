import assert from 'node:assert/strict';

import { app, mock } from '@eggjs/mock/bootstrap';
import dayjs from 'dayjs';

import { TokenType, type Token } from '../../../../app/core/entity/Token.ts';
import { AuthAdapter } from '../../../../app/infra/AuthAdapter.ts';
import { UserRepository } from '../../../../app/repository/UserRepository.ts';
import { TestUtil } from '../../../../test/TestUtil.ts';

describe('test/port/controller/TokenController/createToken.test.ts', () => {
  describe('[POST /-/npm/v1/tokens] createToken()', () => {
    it('should 200', async () => {
      const { authorization, password, ua } = await TestUtil.createUser();
      await app
        .httpRequest()
        .post('/-/npm/v1/tokens')
        .set('authorization', authorization)
        .set('user-agent', ua)
        .send({
          password,
        })
        .expect(200);
      let res = await app.httpRequest().get('/-/npm/v1/tokens').set('authorization', authorization).expect(200);
      let tokens = res.body.objects;
      assert.equal(tokens.length, 2);
      assert.equal(tokens[1].readonly, false);
      assert.equal(tokens[1].automation, false);
      assert.deepEqual(tokens[1].cidr_whitelist, []);

      // readonly
      await app
        .httpRequest()
        .post('/-/npm/v1/tokens')
        .set('authorization', authorization)
        .set('user-agent', ua)
        .send({
          password,
          readonly: true,
        })
        .expect(200);
      res = await app.httpRequest().get('/-/npm/v1/tokens').set('authorization', authorization).expect(200);
      tokens = res.body.objects;
      assert.equal(tokens.length, 3);
      assert.equal(tokens[2].readonly, true);
      assert.equal(tokens[2].automation, false);
      assert.deepEqual(tokens[2].cidr_whitelist, []);

      // automation
      await app
        .httpRequest()
        .post('/-/npm/v1/tokens')
        .set('authorization', authorization)
        .set('user-agent', ua)
        .send({
          password,
          automation: true,
        })
        .expect(200);

      res = await app.httpRequest().get('/-/npm/v1/tokens').set('authorization', authorization).expect(200);
      tokens = res.body.objects;
      assert.equal(tokens.length, 4);
      assert.equal(tokens[3].readonly, false);
      assert.equal(tokens[3].automation, true);
      assert.deepEqual(tokens[3].cidr_whitelist, []);

      // cidr_whitelist
      await app
        .httpRequest()
        .post('/-/npm/v1/tokens')
        .set('authorization', authorization)
        .set('user-agent', ua)
        .send({
          password,
          automation: true,
          cidr_whitelist: ['192.168.1.1/24'],
        })
        .expect(200);

      res = await app.httpRequest().get('/-/npm/v1/tokens').set('authorization', authorization).expect(200);
      tokens = res.body.objects;
      assert.equal(tokens.length, 5);
      assert.equal(tokens[4].readonly, false);
      assert.equal(tokens[4].automation, true);
      assert.deepEqual(tokens[4].cidr_whitelist, ['192.168.1.1/24']);
    });

    it('should 401 when readonly token access', async () => {
      const { authorization, password, ua } = await TestUtil.createUser({
        tokenOptions: { readonly: true },
      });
      const res = await app
        .httpRequest()
        .post('/-/npm/v1/tokens')
        .set('authorization', authorization)
        .set('user-agent', ua)
        .send({ password })
        .expect(403);
      assert.match(res.body.error, /\[FORBIDDEN\] Read-only Token "cnpm_\w+" can't setting/);
    });
  });

  describe('[POST /-/npm/v1/tokens/gat] createGranularToken()', () => {
    it('should 422 when invalid options', async () => {
      let res = await app
        .httpRequest()
        .post('/-/npm/v1/tokens/gat')
        .send({
          name: 'banana',
        })
        .expect(422);
      assert.match(res.body.error, /\[INVALID_PARAM\] must have required property 'expires'/);

      res = await app
        .httpRequest()
        .post('/-/npm/v1/tokens/gat')
        .send({
          name: 'banana',
          expires: 366,
        })
        .expect(422);
      assert.match(res.body.error, /\[INVALID_PARAM\] expires: must be <= 365/);
    });

    it('should 403 when no login', async () => {
      const res = await app
        .httpRequest()
        .post('/-/npm/v1/tokens/gat')
        .send({
          name: 'banana',
          expires: 30,
        })
        .expect(403);
      assert.match(res.body.error, /\[FORBIDDEN\] need login first/);
    });

    it('should auto create when no user info', async () => {
      mock(AuthAdapter.prototype, 'ensureCurrentUser', async () => {
        return {
          name: 'banana',
          email: 'banana@fruits.com',
        };
      });
      await app
        .httpRequest()
        .post('/-/npm/v1/tokens/gat')
        .send({
          name: 'banana',
          expires: 30,
        })
        .expect(200);
    });

    describe('should 200', () => {
      beforeEach(async () => {
        const { name, email } = await TestUtil.createUser({ name: 'banana' });
        mock(AuthAdapter.prototype, 'ensureCurrentUser', async () => {
          return {
            name,
            email,
          };
        });
      });

      it('should work', async () => {
        const start = Date.now();
        await TestUtil.createPackage({ name: '@cnpm/banana' });
        let res = await app
          .httpRequest()
          .post('/-/npm/v1/tokens/gat')
          .send({
            name: 'apple',
            description: 'lets play',
            allowedPackages: ['@cnpm/banana'],
            allowedScopes: ['@banana'],
            expires: 30,
          })
          .expect(200);

        const userRepository = await app.getEggObject(UserRepository);
        const user = await userRepository.findUserByName('banana');
        assert.ok(user);
        const tokens = await userRepository.listTokens(user.userId);

        let granularToken = tokens.find((token) => token.type === TokenType.granular);

        assert.ok(granularToken);
        assert.ok(granularToken.lastUsedAt === null);
        assert.equal(granularToken.name, 'apple');
        assert.deepEqual(granularToken.allowedScopes, ['@banana']);
        const expiredDate = dayjs(granularToken.expiredAt);
        assert.ok(expiredDate.isAfter(dayjs().add(29, 'days')));
        assert.ok(expiredDate.isBefore(dayjs().add(30, 'days')));

        // should ignore granularToken when use v1 query
        res = await app.httpRequest().get('/-/npm/v1/tokens').set('authorization', `Bearer ${res.body.token}`);

        assert.ok(res.body.objects.length > 0);
        assert.ok(res.body.objects.every((token: Token) => token.type !== TokenType.granular));

        // should update lastUsedAt
        res = await app.httpRequest().get('/-/npm/v1/tokens/gat').expect(200);

        granularToken = res.body.objects.find((token: Token) => token.type === TokenType.granular);
        assert.ok(granularToken?.lastUsedAt);
        assert.ok(dayjs(granularToken?.lastUsedAt).isAfter(start));
      });

      it('should validate cidr_whitelist only when it is checked', async () => {
        const options = { expires: 30, cidr_whitelist: ['10.0.0.*'] };
        await app
          .httpRequest()
          .post('/-/npm/v1/tokens/gat')
          .send({ ...options, name: 'not-checked' })
          .expect(200);

        mock(app.config.cnpmcore, 'enableTokenCidrWhitelist', true);
        const res = await app
          .httpRequest()
          .post('/-/npm/v1/tokens/gat')
          .send({ ...options, name: 'checked' })
          .expect(422);
        assert.equal(
          res.body.error,
          '[UNPROCESSABLE_ENTITY] cidr_whitelist: "10.0.0.*" is not an IP address or a CIDR range',
        );
      });

      it('should check for uniq name', async () => {
        await TestUtil.createPackage({ name: '@cnpm/banana' });
        await app
          .httpRequest()
          .post('/-/npm/v1/tokens/gat')
          .send({
            name: 'apple',
            description: 'lets play',
            allowedPackages: ['@cnpm/banana'],
            allowedScopes: ['@banana'],
            expires: 30,
          })
          .expect(200);

        const res = await app
          .httpRequest()
          .post('/-/npm/v1/tokens/gat')
          .send({
            name: 'apple',
            description: 'lets play',
            allowedPackages: ['@cnpm/banana'],
            allowedScopes: ['@banana'],
            expires: 30,
          });

        assert.match(res.body.error, /ER_DUP_ENTRY|duplicate key value violates unique constraint/);
      });
    });
  });
});

describe('cidr_whitelist without enableTokenCidrWhitelist', () => {
  it('should store the list and not check it by default', async () => {
    assert.equal(app.config.cnpmcore.enableTokenCidrWhitelist, false);
    const user = await TestUtil.createUser({ name: 'cidr-default-user' });
    // 10.0.0.* is not a valid entry, older versions accept it
    const cidrWhitelist = ['10.255.255.1/32', '10.0.0.*'];
    const createRes = await app
      .httpRequest()
      .post('/-/npm/v1/tokens')
      .set('authorization', user.authorization)
      .send({ password: user.password, cidr_whitelist: cidrWhitelist })
      .expect(200);
    assert.deepEqual(createRes.body.cidr_whitelist, cidrWhitelist);
    const authorization = `Bearer ${createRes.body.token}`;

    await app.httpRequest().get('/-/whoami').set('authorization', authorization).expect(200);
    // a proxy without maxIpsCount doesn't matter either
    mock(app.config, 'proxy', true);
    await app
      .httpRequest()
      .get('/-/whoami')
      .set('authorization', authorization)
      .set('x-forwarded-for', '192.0.2.1')
      .expect(200);

    // enabling it applies to the tokens that already exist
    mock(app.config, 'proxy', false);
    mock(app.config.cnpmcore, 'enableTokenCidrWhitelist', true);
    await app.httpRequest().get('/-/whoami').set('authorization', authorization).expect(403);
  });
});

describe('cidr_whitelist enforcement', () => {
  beforeEach(() => {
    mock(app.config.cnpmcore, 'enableTokenCidrWhitelist', true);
  });

  it('should 403 when client IP is outside token cidr_whitelist', async () => {
    const user = await TestUtil.createUser({ name: 'cidr-enforce-user' });
    const createRes = await app
      .httpRequest()
      .post('/-/npm/v1/tokens')
      .set('authorization', user.authorization)
      .send({
        password: user.password,
        cidr_whitelist: ['10.255.255.1/32'],
      })
      .expect(200);
    const token = createRes.body.token;

    await app.httpRequest().get('/-/whoami').set('authorization', `Bearer ${token}`).expect(403);
  });

  it('should allow when client IP matches cidr_whitelist', async () => {
    const user = await TestUtil.createUser({ name: 'cidr-allow-user' });
    // 127.0.0.1 is the typical egg mock client IP
    const createRes = await app
      .httpRequest()
      .post('/-/npm/v1/tokens')
      .set('authorization', user.authorization)
      .send({
        password: user.password,
        cidr_whitelist: ['127.0.0.1/32', '::1/128'],
      })
      .expect(200);
    const token = createRes.body.token;

    const res = await app.httpRequest().get('/-/whoami').set('authorization', `Bearer ${token}`).expect(200);
    assert.ok(res.body.username);
  });

  it('should use the proxy-aware client ip (config.proxy + X-Forwarded-For)', async () => {
    const user = await TestUtil.createUser({ name: 'cidr-proxy-user' });
    const createRes = await app
      .httpRequest()
      .post('/-/npm/v1/tokens')
      .set('authorization', user.authorization)
      .send({ password: user.password, cidr_whitelist: ['10.1.2.0/24'] })
      .expect(200);
    const token = createRes.body.token;

    // without trusting the proxy, the forwarded header is ignored
    await app
      .httpRequest()
      .get('/-/whoami')
      .set('authorization', `Bearer ${token}`)
      .set('x-forwarded-for', '10.1.2.3')
      .expect(403);

    // without the number of trusted proxies the client could forge the address, so the token is refused
    mock(app.config, 'proxy', true);
    const res = await app
      .httpRequest()
      .get('/-/whoami')
      .set('authorization', `Bearer ${token}`)
      .set('x-forwarded-for', '10.1.2.3')
      .expect(403);
    assert.match(res.body.error, /must set config\.maxIpsCount/);
    // egg turns the deprecated maxProxyCount into maxProxyCount + 1 addresses, which still includes a forged one
    mock(app.config, 'maxProxyCount', 1);
    await app
      .httpRequest()
      .get('/-/whoami')
      .set('authorization', `Bearer ${token}`)
      .set('x-forwarded-for', '10.1.2.3, 192.0.2.1')
      .expect(403);
    // tokens without a cidr_whitelist don't depend on the client ip
    await app.httpRequest().get('/-/whoami').set('authorization', user.authorization).expect(200);

    // one trusted proxy appends the real client ip, so an address the client put first is ignored
    mock(app.config, 'maxIpsCount', 1);
    await app
      .httpRequest()
      .get('/-/whoami')
      .set('authorization', `Bearer ${token}`)
      .set('x-forwarded-for', '10.1.2.3')
      .expect(200);
    await app
      .httpRequest()
      .get('/-/whoami')
      .set('authorization', `Bearer ${token}`)
      .set('x-forwarded-for', '10.1.2.3, 192.0.2.1')
      .expect(403);
    await app
      .httpRequest()
      .get('/-/whoami')
      .set('authorization', `Bearer ${token}`)
      .set('x-forwarded-for', '192.0.2.1, 10.1.2.3')
      .expect(200);
  });

  it('should 422 when cidr_whitelist has an invalid entry', async () => {
    const user = await TestUtil.createUser({ name: 'cidr-invalid-user' });
    for (const entry of [
      '10.0.0.*',
      '10.0.0.0/33',
      '10.0.0.0/',
      '::ffff:10.0.0.1',
      '::ffff:a00:1/128',
      'example.com',
    ]) {
      const res = await app
        .httpRequest()
        .post('/-/npm/v1/tokens')
        .set('authorization', user.authorization)
        .send({ password: user.password, cidr_whitelist: ['127.0.0.1', entry] })
        .expect(422);
      assert.equal(
        res.body.error,
        `[UNPROCESSABLE_ENTITY] cidr_whitelist: "${entry}" is not an IP address or a CIDR range`,
      );
    }
  });

  it('should allow when cidr_whitelist is empty', async () => {
    const user = await TestUtil.createUser({ name: 'cidr-empty-user' });
    const createRes = await app
      .httpRequest()
      .post('/-/npm/v1/tokens')
      .set('authorization', user.authorization)
      .send({ password: user.password })
      .expect(200);

    await app.httpRequest().get('/-/whoami').set('authorization', `Bearer ${createRes.body.token}`).expect(200);
  });
});
