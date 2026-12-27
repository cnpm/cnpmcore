import { AccessLevel, Inject, SingletonProto } from 'egg';

import type { Change as ChangeEntity } from '../core/entity/Change.ts';
import type { CreateHookTask } from '../core/entity/Task.ts';
import { AbstractRepository } from './AbstractRepository.ts';
import type { Change as ChangeModel } from './model/Change.ts';
import type { Task as TaskModel } from './model/Task.ts';
import { isDuplicateKeyError } from './util/ErrorUtil.ts';
import { ModelConvertor } from './util/ModelConvertor.ts';

@SingletonProto({
  accessLevel: AccessLevel.PUBLIC,
})
export class ChangeRepository extends AbstractRepository {
  @Inject()
  private readonly Change: typeof ChangeModel;

  @Inject()
  private readonly Task: typeof TaskModel;

  async addChange(change: ChangeEntity) {
    await ModelConvertor.convertEntityToModel(change, this.Change);
  }

  // The change ID is also the receipt for its webhook, even after a worker archives the task.
  async addChangeOnce(change: ChangeEntity, hookTask?: CreateHookTask) {
    try {
      await this.Change.transaction(async ({ connection }) => {
        if (hookTask) await ModelConvertor.convertEntityToModel(hookTask, this.Task, { connection });
        // Insert the change last. Its ID is taken now but hidden until the commit, and a reader of
        // /_changes that sees a higher ID first never comes back for it.
        await ModelConvertor.convertEntityToModel(change, this.Change, { connection });
      });
      return true;
    } catch (err) {
      const { changeId, type, targetName } = change;
      if (isDuplicateKeyError(err) && (await this.Change.findOne({ changeId, type, targetName }))) return false;
      throw err;
    }
  }

  async query(since: number, limit: number): Promise<ChangeEntity[]> {
    const models = await this.Change.find({ id: { $gte: since } })
      .order('id', 'asc')
      .limit(limit);
    return models.toObject() as ChangeEntity[];
  }

  async getLastChange() {
    return await this.Change.findOne().order('id', 'desc').limit(1);
  }
}
