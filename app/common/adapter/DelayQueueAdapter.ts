import { AccessLevel, Inject, SingletonProto } from 'egg';
import type { Redis } from 'ioredis';

/**
 * Keep items in a sorted set, scored by the time they are due
 */
@SingletonProto({
  accessLevel: AccessLevel.PUBLIC,
})
export class DelayQueueAdapter {
  @Inject()
  private readonly redis: Redis; // 由 redis 插件引入

  private getQueueName(key: string) {
    return `CNPMCORE_DQ_${key}`;
  }

  /**
   * If the queue has the same item, only its due time changes
   */
  async push<T>(key: string, item: T, delay: number) {
    await this.redis.zadd(this.getQueueName(key), Date.now() + delay, JSON.stringify(item));
  }

  /**
   * Remove and return the items that are due, oldest first
   */
  async popDue<T>(key: string, limit = 1000): Promise<T[]> {
    const queueName = this.getQueueName(key);
    const members = await this.redis.zrangebyscore(queueName, '-inf', Date.now(), 'LIMIT', 0, limit);
    const items: T[] = [];
    for (const member of members) {
      // another process can take the same item, only the one that removes it gets it
      if ((await this.redis.zrem(queueName, member)) === 1) {
        items.push(JSON.parse(member) as T);
      }
    }
    return items;
  }
}
