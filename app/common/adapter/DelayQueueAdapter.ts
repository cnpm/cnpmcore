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
   * The items that are due, oldest first. They stay in the queue until `remove()`,
   * so an item is not lost when the process stops before it is handled.
   */
  async findDue<T>(key: string, limit = 1000): Promise<T[]> {
    const members = await this.redis.zrangebyscore(this.getQueueName(key), '-inf', Date.now(), 'LIMIT', 0, limit);
    return members.map((member) => JSON.parse(member) as T);
  }

  async remove<T>(key: string, item: T) {
    await this.redis.zrem(this.getQueueName(key), JSON.stringify(item));
  }
}
