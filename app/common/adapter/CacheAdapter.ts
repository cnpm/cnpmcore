import { randomUUID } from 'node:crypto';

import { AccessLevel, Inject, SingletonProto } from 'egg';
import type { Redis } from 'ioredis';

const ONE_DAY = 3600 * 24;

// Set the lock key and its TTL in one command, so a crash cannot leave the key without a TTL.
// Older versions set them with two commands (SETNX, EXPIRE); if a process died between them,
// the key has no TTL, so give it one instead of letting it hold the lock forever.
const LOCK_SCRIPT = `
if redis.call('SET', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[2]) then
  return 1
end
if redis.call('PTTL', KEYS[1]) == -1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[2])
end
return 0
`;

// Delete the lock key only if it still holds the caller's token.
const UNLOCK_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

@SingletonProto({
  accessLevel: AccessLevel.PUBLIC,
})
export class CacheAdapter {
  @Inject()
  private readonly redis: Redis; // 由 redis 插件引入

  async setBytes(key: string, bytes: Buffer) {
    await this.redis.setex(key, ONE_DAY, bytes);
  }

  async getBytes(key: string) {
    return await this.redis.getBuffer(key);
  }

  async set(key: string, text: string, seconds = ONE_DAY) {
    await this.redis.setex(key, seconds, text);
  }

  async get(key: string) {
    return await this.redis.get(key);
  }

  async delete(key: string) {
    await this.redis.del(key);
  }

  async lock(key: string, seconds: number) {
    const lockName = this.getLockName(key);
    const ttl = seconds * 1000;
    // token format: `<expiry>.<uuid>`
    // - the uuid makes every token unique, so unlock() only deletes the lock it acquired
    // - the expiry prefix keeps the token readable by older versions during a rolling deploy:
    //   their lock() parses it to decide whether the lock has expired
    const token = `${Date.now() + ttl}.${randomUUID()}`;
    const acquired = await this.redis.eval(LOCK_SCRIPT, 1, lockName, token, ttl);
    return acquired === 1 ? token : null;
  }

  async unlock(key: string, lockTimestamp: string) {
    await this.redis.eval(UNLOCK_SCRIPT, 1, this.getLockName(key), lockTimestamp);
  }

  async usingLock(key: string, seconds: number, func: () => Promise<void>) {
    const lockTimestamp = await this.lock(key, seconds);
    if (!lockTimestamp) return false;
    try {
      await func();
    } finally {
      await this.unlock(key, lockTimestamp);
    }
    return true;
  }

  private getLockName(key: string) {
    return `CNPMCORE_L_${key}`;
  }
}
