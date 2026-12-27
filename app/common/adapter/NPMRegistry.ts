import { setTimeout } from 'node:timers/promises';

import {
  ContextProto,
  AccessLevel,
  Inject,
  EggAppConfig,
  HttpClient,
  Logger,
  HttpClientRequestOptions,
  HttpClientResponse,
} from 'egg';

import type { PackageManifestType } from '../../repository/PackageRepository.ts';
import { isTimeoutError } from '../ErrorUtil.ts';

type HttpMethod = HttpClientRequestOptions['method'];

const INSTANCE_NAME = 'npmRegistry';

export type RegistryResponse<T = unknown> = { method: HttpMethod } & HttpClientResponse<T>;

@ContextProto({
  name: INSTANCE_NAME,
  accessLevel: AccessLevel.PUBLIC,
})
export class NPMRegistry {
  @Inject()
  private readonly logger: Logger;
  @Inject()
  private readonly httpClient: HttpClient;
  @Inject()
  private config: EggAppConfig;
  private timeout = 10_000;
  public registryHost: string;

  get registry(): string {
    return this.registryHost || this.config.cnpmcore.sourceRegistry;
  }

  public setRegistryHost(registryHost = '') {
    this.registryHost = registryHost;
  }

  public async getFullManifests(
    fullname: string,
    optionalConfig?: { retries?: number; remoteAuthToken?: string },
  ): Promise<RegistryResponse<PackageManifestType>> {
    const res = await this.getFullManifestsBuffer(fullname, optionalConfig);
    // @ts-expect-error JSON.parse accepts Buffer in Node.js, though TypeScript types don't reflect this
    res.data = JSON.parse(res.data);
    return res as unknown as RegistryResponse<PackageManifestType>;
  }

  public async getFullManifestsBuffer(
    fullname: string,
    optionalConfig?: { retries?: number; remoteAuthToken?: string },
  ): Promise<RegistryResponse<Buffer>> {
    let retries = optionalConfig?.retries || 3;
    // set query t=timestamp, make sure CDN cache disable
    // cache=0 is sync worker request flag
    const url = `${this.registry}/${encodeURIComponent(fullname)}?t=${Date.now()}&cache=0`;
    let lastError: Error | undefined;
    while (retries > 0) {
      try {
        // large package: https://r.cnpmjs.org/%40procore%2Fcore-icons
        // https://r.cnpmjs.org/intraactive-sdk-ui 44s
        const authorization = this.genAuthorizationHeader(optionalConfig?.remoteAuthToken);
        return await this.requestBuffer('GET', url, undefined, {
          timeout: 120_000,
          headers: { authorization },
        });
      } catch (err) {
        if (isTimeoutError(err)) {
          throw err;
        }
        lastError = err;
      }
      retries--;
      if (retries > 0) {
        // sleep 1s ~ 4s in random
        const delay = process.env.NODE_ENV === 'test' ? 1 : 1000 + Math.random() * 4000;
        await setTimeout(delay);
      }
    }
    throw lastError;
  }

  // app.put('/:name/sync', sync.sync);
  public async createSyncTask(
    fullname: string,
    optionalConfig?: { remoteAuthToken?: string; specificVersions?: string[] },
  ): Promise<RegistryResponse<{ ok: boolean; logId?: string }>> {
    if (optionalConfig?.specificVersions) {
      return await this.createSyncTaskWithToken(fullname, optionalConfig);
    }
    const authorization = this.genAuthorizationHeader(optionalConfig?.remoteAuthToken);
    const url = `${this.registry}/${encodeURIComponent(fullname)}/sync?sync_upstream=true&nodeps=true`;
    return await this.requestJSON('PUT', url, undefined, { authorization });
  }

  // app.put('/-/package/:name/syncs'), sync all versions without `specificVersions`
  public async createSyncTaskWithToken(
    fullname: string,
    optionalConfig?: { remoteAuthToken?: string; specificVersions?: string[] },
  ): Promise<RegistryResponse<{ ok: boolean; logId?: string }>> {
    const authorization = this.genAuthorizationHeader(optionalConfig?.remoteAuthToken);
    const url = `${this.registry}/-/package/${encodeURIComponent(fullname)}/syncs`;
    const specificVersions = optionalConfig?.specificVersions && JSON.stringify(optionalConfig.specificVersions);
    const response = await this.requestJSON<{ ok: boolean; id?: string }>(
      'PUT',
      url,
      { skipDependencies: true, specificVersions },
      { headers: { authorization }, contentType: 'json' },
    );
    return { ...response, data: { ...response.data, logId: response.data?.id } };
  }

  // app.get('/:name/sync/log/:id', sync.getSyncLog);
  public async getSyncTask(
    fullname: string,
    id: string,
    offset: number,
    optionalConfig?: { remoteAuthToken?: string },
  ): Promise<RegistryResponse<{ ok: true; syncDone: boolean; log?: string; logUrl?: string; error?: string }>> {
    const authorization = this.genAuthorizationHeader(optionalConfig?.remoteAuthToken);
    const url = `${this.registry}/${encodeURIComponent(fullname)}/sync/log/${id}?offset=${offset}`;
    // { ok: true, syncDone: boolean, log: string, logUrl: string, error?: string }
    // https://registry.npmmirror.com/viewport-cli/sync/log/6943749899c5663aad8a534c
    return await this.requestJSON('GET', url, undefined, { headers: { authorization } });
  }

  public async getDownloadRanges(
    registry: string,
    fullname: string,
    start: string,
    end: string,
    optionalConfig?: { remoteAuthToken?: string },
  ): Promise<RegistryResponse<{ downloads?: { day: string; downloads: number }[] }>> {
    const authorization = this.genAuthorizationHeader(optionalConfig?.remoteAuthToken);
    const url = `${registry}/downloads/range/${start}:${end}/${encodeURIComponent(fullname)}`;
    return await this.requestJSON('GET', url, undefined, { authorization });
  }

  private async requestJSON<T>(
    method: HttpMethod,
    url: string,
    params?: object,
    options?: object,
  ): Promise<RegistryResponse<T>> {
    return await this.request(method, url, params, {
      ...options,
      dataType: 'json',
    });
  }

  private async requestBuffer(
    method: HttpMethod,
    url: string,
    params?: object,
    options?: object,
  ): Promise<RegistryResponse<Buffer>> {
    return await this.request(method, url, params, {
      ...options,
      dataType: 'buffer',
    });
  }

  private async request<T>(
    method: HttpMethod,
    url: string,
    params?: object,
    options?: object,
  ): Promise<RegistryResponse<T>> {
    const res = await this.httpClient.request<T>(url, {
      method,
      data: params,
      timing: true,
      retry: 3,
      timeout: this.timeout,
      followRedirect: true,
      gzip: true,
      ...options,
    });
    this.logger.info('[NPMRegistry:request] %s %s, status: %s', method, url, res.status);
    return {
      method,
      ...res,
    };
  }

  public genAuthorizationHeader(remoteAuthToken?: string) {
    return remoteAuthToken ? `Bearer ${remoteAuthToken}` : '';
  }
}
