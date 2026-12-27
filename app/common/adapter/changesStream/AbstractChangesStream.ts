import { Inject, QualifierImplDecoratorUtil, type ImplDecorator, Logger, HttpClient } from 'egg';

import type { RegistryType } from '../../../common/enum/Registry.ts';
import type { Registry } from '../../../core/entity/Registry.ts';

export const CHANGE_STREAM_ATTRIBUTE = 'CHANGE_STREAM_ATTRIBUTE';
export interface ChangesStreamChange {
  seq: string;
  // empty string means a cursor-only change: advance `since` to `seq` without syncing a package
  fullname: string;
  // revision of the package document after the change, e.g. 3-be3a014aab8e379ba28a28adb8e10142
  rev?: string;
  // the package does not exist any more
  deleted?: boolean;
}

export abstract class AbstractChangeStream {
  @Inject()
  protected logger: Logger;

  @Inject()
  protected httpClient: HttpClient;

  abstract getInitialSince(registry: Registry): Promise<string>;
  abstract fetchChanges(registry: Registry, since: string): AsyncGenerator<ChangesStreamChange>;

  getChangesStreamUrl(registry: Registry, since: string, limit?: number): string {
    const url = new URL(registry.changeStream);
    url.searchParams.set('since', since);
    if (limit) {
      url.searchParams.set('limit', String(limit));
    }
    return url.toString();
  }
}

export const RegistryChangesStream: ImplDecorator<AbstractChangeStream, typeof RegistryType> =
  QualifierImplDecoratorUtil.generatorDecorator(AbstractChangeStream, CHANGE_STREAM_ATTRIBUTE);
