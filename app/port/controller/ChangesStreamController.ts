import { Type } from '@eggjs/typebox-validate/typebox';
import { HTTPContext, Context, HTTPController, HTTPMethod, HTTPMethodEnum, HTTPQuery, Inject } from 'egg';

import { PRIVATE_CACHE_CONTROL } from '../../common/constants.ts';
import type { Change } from '../../core/entity/Change.ts';
import type { ChangeRepository } from '../../repository/ChangeRepository.ts';
import { AbstractController } from './AbstractController.ts';

const ChangeRule = Type.Object({
  since: Type.Integer({ minimum: 0 }),
});

@HTTPController()
export class ChangesStreamController extends AbstractController {
  static PAGE_SIZE = 1000;
  static MAX_SCAN_PAGES = 10;

  @Inject()
  private changeRepository: ChangeRepository;

  // https://github.com/cnpm/cnpmcore/issues/70
  @HTTPMethod({
    // /_changes?since=${since}
    path: '/_changes',
    method: HTTPMethodEnum.GET,
  })
  async listChanges(@HTTPContext() ctx: Context, @HTTPQuery() since: string) {
    const params = { since: since ? Number(since) : 0 };
    ctx.tValidate(ChangeRule, params);
    const limit = ChangesStreamController.PAGE_SIZE;
    if (!this.config.cnpmcore.enablePrivateChangesFilter) {
      const changes = await this.changeRepository.query(params.since, limit);
      return { results: changes.map((change) => this.formatChange(change)) };
    }

    // Omit the changes of packages the caller can't read. Keep scanning past them to fill the page, within a
    // bounded number of rows. `last_seq` is the last scanned seq (CouchDB style), so consumers can resume past
    // a run of omitted changes even when no change was returned.
    const maxScan = limit * ChangesStreamController.MAX_SCAN_PAGES;
    const results: ReturnType<typeof this.formatChange>[] = [];
    let cursor = params.since;
    let scanned = 0;
    let lastSeq: Change['id'] | undefined;
    while (results.length < limit && scanned < maxScan) {
      const changes = await this.changeRepository.query(cursor, limit);
      // look up the access after reading the changes and again for each page: a package that becomes public
      // meanwhile gets a new change, which must not be omitted
      const unreadable = await this.findUnreadable(ctx, changes);
      for (const change of changes) {
        lastSeq = change.id;
        if (unreadable.has(change.targetName)) continue;
        results.push(this.formatChange(change));
        if (results.length >= limit) break;
      }
      scanned += changes.length;
      if (changes.length < limit) break;
      cursor = Number(lastSeq) + 1;
    }
    // last_seq is omitted (undefined) when there are no changes since `since`
    return { results, last_seq: lastSeq };
  }

  private formatChange(change: Change) {
    return {
      seq: change.id,
      type: change.type,
      id: change.targetName,
      changes: [change.data],
    };
  }

  // Returns the fullnames of the packages in the changes that the caller can't read
  private async findUnreadable(ctx: Context, changes: Change[]): Promise<Set<string>> {
    const fullnames = new Set(changes.map((change) => change.targetName));
    const pkgs = await this.packageRepository.listPackageIdsByFullnames([...fullnames]);
    const { readable, hasTeamBound } = await this.userRoleManager.filterReadablePackages(ctx, pkgs);
    if (hasTeamBound) {
      ctx.set('cache-control', PRIVATE_CACHE_CONTROL);
    }
    const unreadable = new Set(pkgs.map((pkg) => pkg.fullname));
    for (const pkg of readable) {
      unreadable.delete(pkg.fullname);
    }
    return unreadable;
  }
}
