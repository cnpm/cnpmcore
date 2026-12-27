import assert from 'node:assert/strict';

import { app } from '@eggjs/mock/bootstrap';

import { DelayQueueAdapter } from '../../../app/common/adapter/DelayQueueAdapter.ts';

describe('test/common/adapter/DelayQueueAdapter.test.ts', () => {
  const key = 'delay_test';
  let delayQueueAdapter: DelayQueueAdapter;

  beforeEach(async () => {
    delayQueueAdapter = await app.getEggObject(DelayQueueAdapter);
  });

  it('should only find the items that are due, oldest first', async () => {
    assert.deepEqual(await delayQueueAdapter.findDue(key), []);
    await delayQueueAdapter.push(key, { id: 'later' }, 60_000);
    await delayQueueAdapter.push(key, { id: 'second' }, -1000);
    await delayQueueAdapter.push(key, { id: 'first' }, -2000);
    assert.deepEqual(await delayQueueAdapter.findDue(key), [{ id: 'first' }, { id: 'second' }]);
  });

  it('should keep an item until it is removed', async () => {
    await delayQueueAdapter.push(key, { id: 'a', none: undefined }, -2000);
    await delayQueueAdapter.push(key, { id: 'b' }, -1000);
    const [item] = await delayQueueAdapter.findDue(key);
    assert.deepEqual(await delayQueueAdapter.findDue(key), [{ id: 'a' }, { id: 'b' }]);
    await delayQueueAdapter.remove(key, item);
    assert.deepEqual(await delayQueueAdapter.findDue(key), [{ id: 'b' }]);
  });

  it('should limit the items', async () => {
    await delayQueueAdapter.push(key, 'a', -2000);
    await delayQueueAdapter.push(key, 'b', -1000);
    assert.deepEqual(await delayQueueAdapter.findDue(key, 1), ['a']);
  });

  it('should move the due time when the same item is pushed again', async () => {
    await delayQueueAdapter.push(key, 'a', -1000);
    await delayQueueAdapter.push(key, 'a', 60_000);
    assert.deepEqual(await delayQueueAdapter.findDue(key), []);
    await delayQueueAdapter.push(key, 'a', -1000);
    assert.deepEqual(await delayQueueAdapter.findDue(key), ['a']);
  });
});
