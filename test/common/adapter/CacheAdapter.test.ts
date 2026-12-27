import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';

import { app, mock } from '@eggjs/mock/bootstrap';

import { CacheAdapter } from '../../../app/common/adapter/CacheAdapter.ts';

describe('test/common/adapter/CacheAdapter.test.ts', () => {
  let cache: CacheAdapter;

  beforeEach(async () => {
    cache = await app.getEggObject(CacheAdapter);
  });

  describe('lock(), unlock()', () => {
    it('should work', async () => {
      const lockId = await cache.lock('unittest', 1);
      assert.ok(lockId);
      assert.equal(typeof lockId, 'string');
      const lockId2 = await cache.lock('unittest', 1);
      assert.ok(!lockId2);
      const lockId3 = await cache.lock('unittest', 1);
      assert.ok(!lockId3);
      await setTimeout(1100);
      // lock timeout
      const lockId4 = await cache.lock('unittest', 1);
      assert.ok(lockId4);
      assert.equal(typeof lockId4, 'string');
      assert.notEqual(lockId4, lockId);
      // unlock wrong
      await cache.unlock('unittest', lockId);
      const lockId5 = await cache.lock('unittest', 1);
      assert.ok(!lockId5);
      // unlock success
      await cache.unlock('unittest', lockId4);
      const lockId6 = await cache.lock('unittest', 1);
      assert.ok(lockId6);
      // unlock not exists key
      await cache.unlock('unittest-not-exists', lockId6);
      const lockId7 = await cache.lock('unittest', 1);
      assert.ok(!lockId7);
    });

    it('should work on concurrency', async () => {
      // lock concurrency tests
      const locks = await Promise.all([
        cache.lock('unittest-concurrency', 1),
        cache.lock('unittest-concurrency', 1),
        cache.lock('unittest-concurrency', 1),
        cache.lock('unittest-concurrency', 1),
        cache.lock('unittest-concurrency', 1),
        cache.lock('unittest-concurrency', 1),
        cache.lock('unittest-concurrency', 1),
        cache.lock('unittest-concurrency', 1),
        cache.lock('unittest-concurrency', 1),
        cache.lock('unittest-concurrency', 1),
      ]);
      assert.ok(locks.filter((lockId) => !!lockId).length === 1);
    });

    it('should give a TTL to a lock key that has none', async () => {
      // older versions set the key and its TTL with two commands, and a process could die between them
      await app.redis.set('CNPMCORE_L_unittest-no-ttl', `${Date.now() - 1000}.no-ttl`);
      assert.equal(await cache.lock('unittest-no-ttl', 1), null);
      const ttl = await app.redis.pttl('CNPMCORE_L_unittest-no-ttl');
      assert.ok(ttl > 0 && ttl <= 1000);
      await setTimeout(1100);
      assert.ok(await cache.lock('unittest-no-ttl', 1));
    });

    it('should issue a unique token when re-locking within the same millisecond', async () => {
      // pin the clock so both acquisitions observe the same Date.now()
      const fixedNow = Date.now();
      mock(Date, 'now', () => fixedNow);
      const lockId = await cache.lock('unittest-same-ms', 10);
      assert.ok(lockId);
      // release and re-acquire within the same millisecond; the token must still differ
      await cache.unlock('unittest-same-ms', lockId);
      const lockId2 = await cache.lock('unittest-same-ms', 10);
      assert.ok(lockId2);
      // tokens must differ so unlock() can tell owners apart even without clock movement
      assert.notEqual(lockId2, lockId);
    });

    it('should expire the lock after the given seconds', async () => {
      const lockId = await cache.lock('unittest-expiry', 10);
      assert.ok(lockId);
      const ttl = await app.redis.pttl('CNPMCORE_L_unittest-expiry');
      assert.ok(ttl > 9000 && ttl <= 10_000);
    });

    it('should not take a lock that another client holds when this client read a stale value', async () => {
      const lockA = await cache.lock('unittest-stale-read', 10);
      assert.ok(lockA);
      // Client B read the key just before A replaced an expired lock with lockA,
      // so B's read still returns the expired value.
      mock.data(app.redis, 'get', `${Date.now() - 1000}.expired`);
      const lockB = await cache.lock('unittest-stale-read', 10);
      await mock.restore();
      assert.equal(lockB, null);
      assert.equal(await app.redis.get('CNPMCORE_L_unittest-stale-read'), lockA);
    });

    it('should not take a lock that another client holds when this host clock runs ahead', async () => {
      const lockA = await cache.lock('unittest-clock-skew', 10);
      assert.ok(lockA);
      // client B runs on a host whose clock is 11s ahead of client A's host
      const skewedNow = Date.now() + 11_000;
      mock(Date, 'now', () => skewedNow);
      const lockB = await cache.lock('unittest-clock-skew', 10);
      await mock.restore();
      assert.equal(lockB, null);
      assert.equal(await app.redis.get('CNPMCORE_L_unittest-clock-skew'), lockA);
    });

    it('should not delete a lock that another client took after this lock expired', async () => {
      const lockA = await cache.lock('unittest-unlock-race', 10);
      assert.ok(lockA);
      // lockA expires and client B takes the lock
      await app.redis.del('CNPMCORE_L_unittest-unlock-race');
      const lockB = await cache.lock('unittest-unlock-race', 10);
      assert.ok(lockB);
      // client A read the key just before lockA expired, so A's read still returns lockA
      mock.data(app.redis, 'get', lockA);
      await cache.unlock('unittest-unlock-race', lockA);
      await mock.restore();
      assert.equal(await app.redis.get('CNPMCORE_L_unittest-unlock-race'), lockB);
    });
  });
});
