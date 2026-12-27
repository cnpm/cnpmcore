import { AccessLevel, Inject, SingletonProto, Config } from 'egg';
import { ForbiddenError, NotFoundError, UnprocessableEntityError } from 'egg/errors';

import type { HookType } from '../../common/enum/Hook.ts';
import {
  assertSafeWebhookEndpoint,
  MASKED_WEBHOOK_SECRET,
  type WebhookNetworkOptions,
} from '../../common/WebhookUrlUtil.ts';
import type { HookRepository } from '../../repository/HookRepository.ts';
import { Hook } from '../entity/Hook.ts';

export interface CreateHookCommand {
  type: HookType;
  ownerId: string;
  name: string;
  endpoint: string;
  secret: string;
}

export interface UpdateHookCommand {
  operatorId: string;
  hookId: string;
  endpoint: string;
  secret: string;
}

export interface DeleteHookCommand {
  operatorId: string;
  hookId: string;
}

@SingletonProto({
  accessLevel: AccessLevel.PUBLIC,
})
export class HookManageService {
  @Inject()
  private readonly hookRepository: HookRepository;

  @Inject()
  private readonly config: Config;

  get hooksLimit() {
    return this.config.cnpmcore.hooksLimit;
  }

  get webhookNetworkOptions(): WebhookNetworkOptions {
    const { hookAllowPrivateNetwork, hookAllowedHosts, hookAllowedCIDRs } = this.config.cnpmcore;
    return {
      allowPrivateNetwork: hookAllowPrivateNetwork,
      allowedHosts: hookAllowedHosts,
      allowedCIDRs: hookAllowedCIDRs,
    };
  }

  async createHook(cmd: CreateHookCommand): Promise<Hook> {
    // the placeholder is public, so a hook signed with it could be forged by anyone
    if (cmd.secret === MASKED_WEBHOOK_SECRET) {
      throw new UnprocessableEntityError('secret must not be the masked placeholder');
    }
    assertSafeWebhookEndpoint(cmd.endpoint, this.webhookNetworkOptions);
    const hooks = await this.hookRepository.listHooksByOwnerId(cmd.ownerId);
    // FIXME: 会有并发问题，需要有一个用户全局锁去记录
    if (hooks.length >= this.hooksLimit) {
      throw new ForbiddenError('hooks limit exceeded');
    }
    const hook = Hook.create(cmd);
    await this.hookRepository.saveHook(hook);
    return hook;
  }

  async updateHook(cmd: UpdateHookCommand): Promise<Hook> {
    const hook = await this.hookRepository.findHookById(cmd.hookId);
    if (!hook) {
      throw new NotFoundError(`hook ${cmd.hookId} not found`);
    }
    if (hook.ownerId !== cmd.operatorId) {
      throw new ForbiddenError(`hook ${cmd.hookId} not belong to ${cmd.operatorId}`);
    }
    assertSafeWebhookEndpoint(cmd.endpoint, this.webhookNetworkOptions);
    hook.endpoint = cmd.endpoint;
    // keep the stored secret when a client round-trips the masked value from a previous response
    if (cmd.secret !== MASKED_WEBHOOK_SECRET) {
      hook.secret = cmd.secret;
    }
    await this.hookRepository.saveHook(hook);
    return hook;
  }

  async deleteHook(cmd: DeleteHookCommand): Promise<Hook> {
    const hook = await this.hookRepository.findHookById(cmd.hookId);
    if (!hook) {
      throw new NotFoundError(`hook ${cmd.hookId} not found`);
    }
    if (hook.ownerId !== cmd.operatorId) {
      throw new ForbiddenError(`hook ${cmd.hookId} not belong to ${cmd.operatorId}`);
    }
    await this.hookRepository.removeHook(cmd.hookId);
    return hook;
  }

  async listHooksByOwnerId(ownerId: string): Promise<Hook[]> {
    return await this.hookRepository.listHooksByOwnerId(ownerId);
  }

  async getHookByOwnerId(hookId: string, userId: string): Promise<Hook> {
    const hook = await this.hookRepository.findHookById(hookId);
    if (!hook) {
      throw new NotFoundError(`hook ${hookId} not found`);
    }
    if (hook.ownerId !== userId) {
      throw new ForbiddenError(`hook ${hookId} not belong to ${userId}`);
    }
    return hook;
  }
}
