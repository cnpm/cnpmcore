import assert from 'node:assert/strict';

import { app } from '@eggjs/mock/bootstrap';

import { Scope } from '../../app/core/entity/Scope.ts';
import { ScopeRepository } from '../../app/repository/ScopeRepository.ts';

describe('test/repository/ScopeRepository.test.ts', () => {
  let scopeRepository: ScopeRepository;
  let cnpmjsScope: Scope;

  beforeEach(async () => {
    scopeRepository = await app.getEggObject(ScopeRepository);
    const saved = await scopeRepository.saveScope(
      Scope.create({
        name: '@cnpmjs',
        registryId: '1',
      }),
    );
    assert.ok(saved);
    cnpmjsScope = saved;
  });

  describe('RegistryRepository', () => {
    it('create work', async () => {
      const cnpmScope = await scopeRepository.saveScope(
        Scope.create({
          name: '@cnpm',
          registryId: '1',
        }),
      );
      assert.ok(cnpmScope);
      assert.ok(cnpmjsScope);
    });

    it('list work', async () => {
      // list
      const cnpmScope = await scopeRepository.saveScope(
        Scope.create({
          name: '@cnpm',
          registryId: '1',
        }),
      );
      assert.ok(cnpmScope);
      const scopeRes = await scopeRepository.listScopes({});
      assert.deepEqual([cnpmjsScope.name, cnpmScope.name], Array.from(scopeRes.data.map((scope) => scope.name)));
    });

    it('update work', async () => {
      cnpmjsScope.name = '@anpm';
      await scopeRepository.saveScope(cnpmjsScope);
      const scopeRes = await scopeRepository.listScopes({});
      assert.ok(scopeRes.count === 1);
      assert.ok(scopeRes.data[0].name === '@anpm');
    });

    it('remove work', async () => {
      // remove
      const cnpmScope = await scopeRepository.saveScope(
        Scope.create({
          name: '@cnpm',
          registryId: '1',
        }),
      );
      assert.ok(cnpmScope);
      await scopeRepository.removeScope(cnpmjsScope.scopeId);
      const scopesAfterRemove = await scopeRepository.listScopes({});
      assert.deepEqual(Array.from(scopesAfterRemove.data.map((scope) => scope.name)), [cnpmScope.name]);
      await scopeRepository.removeScopeByRegistryId(cnpmjsScope.registryId);
      const emptyRes = await scopeRepository.listScopes({});
      assert.deepEqual(Array.from(emptyRes.data), []);
    });
  });
});
