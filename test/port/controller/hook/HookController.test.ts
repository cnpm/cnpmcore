import assert from 'node:assert/strict';

import { app } from '@eggjs/mock/bootstrap';

import { HookType } from '../../../../app/common/enum/Hook.ts';
import type { Hook } from '../../../../app/core/entity/Hook.ts';
import { HookManageService } from '../../../../app/core/service/HookManageService.ts';
import { HookRepository } from '../../../../app/repository/HookRepository.ts';
import { UserRepository } from '../../../../app/repository/UserRepository.ts';
import { TestUtil, type TestUser } from '../../../../test/TestUtil.ts';

describe('test/port/controller/hook/HookController.test.ts', () => {
  let hookManageService: HookManageService;
  let user: TestUser;
  let userId: string;

  beforeEach(async () => {
    user = await TestUtil.createUser();
    hookManageService = await app.getEggObject(HookManageService);
    const userRepository = await app.getEggObject(UserRepository);
    const userEntity = await userRepository.findUserByName(user.name);
    assert.ok(userEntity);
    userId = userEntity.userId;
  });

  describe('POST /-/npm/v1/hooks/hook', () => {
    it('should work', async () => {
      const res = await app
        .httpRequest()
        .post('/-/npm/v1/hooks/hook')
        .set('authorization', user.authorization)
        .set('user-agent', user.ua)
        .send({
          type: 'scope',
          name: '@cnpmcore',
          endpoint: 'https://example.com/webhook',
          secret: 'this is certainly very secret',
        })
        .expect(200);
      assert.ok(res.body);
      assert.ok(res.body.id);
      assert.ok(res.body.username === user.name);
      assert.ok(res.body.name === '@cnpmcore');
      assert.ok(res.body.endpoint === 'https://example.com/webhook');
      assert.equal(res.body.secret, '********');
      assert.ok(res.body.type === HookType.Scope);
      assert.ok(res.body.created);
      assert.ok(res.body.updated);
      assert.ok(res.body.delivered === false);
      assert.ok(res.body.last_delivery === null);
      assert.ok(res.body.response_code === 0);
      assert.ok(res.body.status === 'active');
    });
  });

  it('should 422 when creating a hook with the masked secret', async () => {
    const res = await app
      .httpRequest()
      .post('/-/npm/v1/hooks/hook')
      .set('authorization', user.authorization)
      .set('user-agent', user.ua)
      .send({
        type: 'scope',
        name: '@cnpmcore',
        endpoint: 'https://example.com/webhook',
        secret: '********',
      })
      .expect(422);
    assert.match(String(res.body.error || res.text || ''), /secret must not be the masked placeholder/);
  });

  it('should 403 reject private webhook endpoint', async () => {
    const res = await app
      .httpRequest()
      .post('/-/npm/v1/hooks/hook')
      .set('authorization', user.authorization)
      .set('user-agent', user.ua)
      .send({
        type: 'scope',
        name: '@cnpmcore',
        endpoint: 'http://127.0.0.1:8080/webhook',
        secret: 'this is certainly very secret',
      })
      .expect(403);
    assert.match(String(res.body.error || res.text || ''), /private|loopback|not allowed|endpoint/i);
  });

  describe('PUT /-/npm/v1/hooks/hook/:id', () => {
    let hook: Hook;
    beforeEach(async () => {
      hook = await hookManageService.createHook({
        type: HookType.Package,
        ownerId: userId,
        name: 'foo_package',
        endpoint: 'http://foo.com',
        secret: 'mock_secret',
      });
    });

    it('should work', async () => {
      const res = await app
        .httpRequest()
        .put(`/-/npm/v1/hooks/hook/${hook.hookId}`)
        .set('authorization', user.authorization)
        .set('user-agent', user.ua)
        .send({
          endpoint: 'https://new.com/webhook',
          secret: 'new secret',
        })
        .expect(200);
      assert.ok(res.body.endpoint === 'https://new.com/webhook');
      assert.equal(res.body.secret, '********');
    });

    it('should keep the stored secret when the masked value is sent back', async () => {
      await app
        .httpRequest()
        .put(`/-/npm/v1/hooks/hook/${hook.hookId}`)
        .set('authorization', user.authorization)
        .set('user-agent', user.ua)
        .send({
          endpoint: 'https://new.com/webhook',
          secret: '********',
        })
        .expect(200);
      const hookRepository = await app.getEggObject(HookRepository);
      const stored = await hookRepository.findHookById(hook.hookId);
      assert.equal(stored?.endpoint, 'https://new.com/webhook');
      assert.equal(stored?.secret, 'mock_secret');
    });
  });

  describe('DELETE /-/npm/v1/hooks/hook/:id', () => {
    let hook: Hook;
    beforeEach(async () => {
      hook = await hookManageService.createHook({
        type: HookType.Package,
        ownerId: userId,
        name: 'foo_package',
        endpoint: 'http://foo.com',
        secret: 'mock_secret',
      });
    });

    it('should work', async () => {
      const res = await app
        .httpRequest()
        .delete(`/-/npm/v1/hooks/hook/${hook.hookId}`)
        .set('authorization', user.authorization)
        .set('user-agent', user.ua)
        .expect(200);
      assert.ok(res.body.deleted === true);
    });
  });

  describe('GET /-/npm/v1/hooks', () => {
    beforeEach(async () => {
      await hookManageService.createHook({
        type: HookType.Package,
        ownerId: userId,
        name: 'foo_package',
        endpoint: 'http://foo.com',
        secret: 'mock_secret',
      });
    });

    it('should work', async () => {
      const res = await app
        .httpRequest()
        .get('/-/npm/v1/hooks')
        .set('authorization', user.authorization)
        .set('user-agent', user.ua)
        .expect(200);
      assert.ok(res.body.objects.length === 1);
    });

    it('should filter by package name', async () => {
      await hookManageService.createHook({
        type: HookType.Package,
        ownerId: userId,
        name: 'bar_package',
        endpoint: 'http://bar.com',
        secret: 'mock_secret',
      });
      // Filter for foo_package only
      let res = await app
        .httpRequest()
        .get('/-/npm/v1/hooks?package=foo_package')
        .set('authorization', user.authorization)
        .set('user-agent', user.ua)
        .expect(200);
      assert.equal(res.body.objects.length, 1);
      assert.equal(res.body.objects[0].name, 'foo_package');

      // Filter for bar_package
      res = await app
        .httpRequest()
        .get('/-/npm/v1/hooks?package=bar_package')
        .set('authorization', user.authorization)
        .set('user-agent', user.ua)
        .expect(200);
      assert.equal(res.body.objects.length, 1);
      assert.equal(res.body.objects[0].name, 'bar_package');

      // Filter for non-existent package
      res = await app
        .httpRequest()
        .get('/-/npm/v1/hooks?package=non_existent')
        .set('authorization', user.authorization)
        .set('user-agent', user.ua)
        .expect(200);
      assert.equal(res.body.objects.length, 0);
    });

    it('should support limit and offset', async () => {
      await hookManageService.createHook({
        type: HookType.Package,
        ownerId: userId,
        name: 'bar_package',
        endpoint: 'http://bar.com',
        secret: 'mock_secret',
      });
      // Limit to 1
      let res = await app
        .httpRequest()
        .get('/-/npm/v1/hooks?limit=1')
        .set('authorization', user.authorization)
        .set('user-agent', user.ua)
        .expect(200);
      assert.equal(res.body.objects.length, 1);

      // Offset 1
      res = await app
        .httpRequest()
        .get('/-/npm/v1/hooks?offset=1')
        .set('authorization', user.authorization)
        .set('user-agent', user.ua)
        .expect(200);
      assert.equal(res.body.objects.length, 1);

      // Offset beyond total
      res = await app
        .httpRequest()
        .get('/-/npm/v1/hooks?offset=10')
        .set('authorization', user.authorization)
        .set('user-agent', user.ua)
        .expect(200);
      assert.equal(res.body.objects.length, 0);

      // Combined offset and limit
      res = await app
        .httpRequest()
        .get('/-/npm/v1/hooks?offset=1&limit=1')
        .set('authorization', user.authorization)
        .set('user-agent', user.ua)
        .expect(200);
      assert.equal(res.body.objects.length, 1);
    });
  });

  describe('GET /-/npm/v1/hooks/hook/:id', () => {
    let hook: Hook;
    beforeEach(async () => {
      hook = await hookManageService.createHook({
        type: HookType.Package,
        ownerId: userId,
        name: 'foo_package',
        endpoint: 'http://foo.com',
        secret: 'mock_secret',
      });
    });

    it('should work', async () => {
      const res = await app
        .httpRequest()
        .get(`/-/npm/v1/hooks/hook/${hook.hookId}`)
        .set('authorization', user.authorization)
        .set('user-agent', user.ua)
        .expect(200);
      assert.ok(res.body);
      assert.ok(res.body.id === hook.hookId);
      assert.ok(res.body.username === user.name);
      assert.ok(res.body.name === 'foo_package');
      assert.ok(res.body.endpoint === 'http://foo.com');
      assert.equal(res.body.secret, '********');
      assert.ok(res.body.type === HookType.Package);
      assert.ok(res.body.created);
      assert.ok(res.body.updated);
      assert.ok(res.body.delivered === false);
      assert.ok(res.body.last_delivery === null);
      assert.ok(res.body.response_code === 0);
      assert.ok(res.body.status === 'active');
    });
  });
});
