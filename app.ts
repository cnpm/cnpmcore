import { readFile } from 'node:fs/promises';
import path from 'node:path';

import type { Application, ILifecycleBoot } from 'egg';

import { buildWebhookAllowList } from './app/common/WebhookUrlUtil.ts';
import { ChangesStreamService } from './app/core/service/ChangesStreamService.ts';

declare module 'egg' {
  interface Application {
    binaryHTML: string;
  }
}

export default class CnpmcoreAppHook implements ILifecycleBoot {
  private readonly app: Application;

  constructor(app: Application) {
    this.app = app;
    this.app.binaryHTML = '';
  }

  configWillLoad() {
    const app = this.app;
    // https://github.com/eggjs/egg/blob/next/tegg/plugin/orm/src/app.ts#L37
    // store query sql to log
    app.config.orm.logger = {
      ...app.config.orm.logger,
      logQuery(sql: string, duration: number) {
        app.getLogger('sqlLogger').info('[%s] %s', duration, sql);
      },
    };
  }

  configDidLoad() {
    // fail at boot on a malformed entry, not on every hook request and delivery
    buildWebhookAllowList(this.app.config.cnpmcore.hookAllowedCIDRs);
  }

  // Use willReady instead of didReady so that app.ready() awaits completion.
  // didReady is fire-and-forget in egg lifecycle, causing race conditions in tests.
  async willReady() {
    // ready binary.html and replace registry
    const filepath = path.join(this.app.baseDir, 'app/port/binary.html');
    const text = await readFile(filepath, 'utf8');
    this.app.binaryHTML = text.replace('{{registry}}', this.app.config.cnpmcore.registry);
  }

  // 应用退出时执行
  // 需要暂停当前执行的 changesStream task
  async beforeClose() {
    const changesStreamService = await this.app.getEggObject(ChangesStreamService);
    await changesStreamService.suspendSync(true);
  }
}
