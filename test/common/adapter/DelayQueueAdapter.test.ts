import assert from 'node:assert/strict';

import { app } from '@eggjs/mock/bootstrap';

import { DelayQueueAdapter } from '../../../app/common/adapter/DelayQueueAdapter.ts';

describe('test/common/adapter/DelayQueueAdapter.test.ts', () => {
  const key = 'delay_test';
  let delayQueueAdapter: DelayQueueAdapter;

  beforeEach(async () => {
    delayQueueAdapter = await app.getEggObject(DelayQueueAdapter);
  });

  it('should only pop the items that are due, oldest first', async () => {
    assert.deepEqual(await delayQueueAdapter.popDue(key), []);
    await delayQueueAdapter.push(key, { id: 'later' }, 60_000);
    await delayQueueAdapter.push(key, { id: 'second' }, -1000);
    await delayQueueAdapter.push(key, { id: 'first' }, -2000);
    assert.deepEqual(await delayQueueAdapter.popDue(key), [{ id: 'first' }, { id: 'second' }]);
    assert.deepEqual(await delayQueueAdapter.popDue(key), []);
  });

  it('should limit the popped items', async () => {
    await delayQueueAdapter.push(key, 'a', -2000);
    await delayQueueAdapter.push(key, 'b', -1000);
    assert.deepEqual(await delayQueueAdapter.popDue(key, 1), ['a']);
    assert.deepEqual(await delayQueueAdapter.popDue(key, 1), ['b']);
  });

  it('should move the due time when the same item is pushed again', async () => {
    await delayQueueAdapter.push(key, 'a', -1000);
    await delayQueueAdapter.push(key, 'a', 60_000);
    assert.deepEqual(await delayQueueAdapter.popDue(key), []);
    await delayQueueAdapter.push(key, 'a', -1000);
    assert.deepEqual(await delayQueueAdapter.popDue(key), ['a']);
  });

  it('should pop an item only once when processes run at the same time', async () => {
    const ids = Array.from({ length: 20 }, (_, i) => i);
    for (const id of ids) await delayQueueAdapter.push(key, id, id - 1000);
    const results = await Promise.all([delayQueueAdapter.popDue<number>(key), delayQueueAdapter.popDue<number>(key)]);
    assert.deepEqual(
      results.flat().sort((a, b) => a - b),
      ids,
    );
  });
});
