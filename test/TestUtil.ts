import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
// oxlint-disable typescript-eslint/no-explicit-any
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { app as globalApp } from '@eggjs/mock/bootstrap';
// 统一通过 coffee 执行 child_process，获取运行时的一些环境信息
import coffee from 'coffee';
import { BackgroundTaskHelper } from 'egg';
import mysql from 'mysql2/promise';
import { Client } from 'pg';
import semver from 'semver';

import { cleanUserPrefix, getScopeAndName } from '../app/common/PackageUtil.ts';
import { Package as PackageModel } from '../app/repository/model/Package.ts';
import type { PackageJSONType } from '../app/repository/PackageRepository.ts';
import { DATABASE_TYPE, database } from '../config/database.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface PackageOptions {
  _npmUser?: {
    name: string;
    email: string;
  };
  name?: string;
  version?: string;
  versionObject?: object;
  attachment?: object;
  dist?: object;
  config?: object;
  readme?: string | null;
  distTags?: object | null;
  isPrivate?: boolean;
  libc?: string[];
  description?: string;
  registryId?: string;
  main?: string;
}

interface UserOptions {
  name?: string;
  password?: string;
  email?: string;
  tokenOptions?: {
    automation?: boolean;
    readonly?: boolean;
    cidr_whitelist?: string[];
  };
}

export interface TestUser {
  name: string;
  displayName: string;
  password: string;
  email: string;
  token: string;
  authorization: string;
  ua: string;
}

export class TestUtil {
  private static connection: any;
  private static truncateSql: string;
  private static _app: any;
  private static workerReady = false;
  private static tmpDirs: string[] = [];
  private static ua = 'npm/7.0.0 cnpmcore-unittest/1.0.0';

  static getDatabaseConfig() {
    return {
      ...database,
      database: database.name ?? 'cnpmcore_unittest',
      multipleStatements: true,
    };
  }

  // 不同的 npm 版本 cli 命令不同
  // 通过 coffee 运行时获取对应版本号
  static async getNpmVersion() {
    const res = await coffee.spawn('npm', ['-v']).end();
    return semver.clean(res.stdout);
  }

  static async query(sql: string): Promise<any[]> {
    const conn = await this.getConnection();
    try {
      const result = await conn.query(sql);
      if (result.rows) {
        // pg: { rows }
        return result.rows;
      }
      // mysql: [ RowDataPacket[], others ]
      return result[0];
    } catch (err) {
      // oxlint-disable-next-line no-console
      console.error('[TestUtil] query %o error: %s', sql, err);
      throw err;
    }
  }

  static async getConnection() {
    if (!this.connection) {
      const config = this.getDatabaseConfig();
      if (process.env.CI) {
        // oxlint-disable-next-line no-console
        console.log('[TestUtil] connection to database: %j', config);
      }
      if (config.type === DATABASE_TYPE.MySQL) {
        this.connection = await mysql.createConnection(config as any);
      } else if (config.type === DATABASE_TYPE.PostgreSQL) {
        this.connection = new Client(config as any);
      }
      await this.connection.connect();
    }
    return this.connection;
  }

  static destroyConnection() {
    if (this.connection) {
      this.connection.destroy();
      this.connection = null;
    }
  }

  /** Prepare the app of this Vitest worker. Only the first call does something. */
  static async setupWorker() {
    if (this.workerReady) return;
    this.workerReady = true;
    const { app } = this;

    // Workers publish the same packages at the same time, so each one needs its own bucket.
    if (process.env.CNPMCORE_NFS_TYPE === 's3') {
      app.config.nfs.client.config.bucket += `-${process.env.VITEST_POOL_ID}`;
    }

    // Event handlers and background tasks can outlive the request that started them. Let the
    // `app.backgroundTasksFinished()` that runs after each test wait for them too, or they may
    // write to the database after it was emptied for the next test.
    const track = <T>(work: Promise<T>) => {
      app._backgroundTasks.push(work.catch(() => {}));
      return work;
    };

    const eventBus = await app.getEventbus();
    const doEmit = eventBus.doEmit.bind(eventBus);
    eventBus.doEmit = (...args: unknown[]) => track(doEmit(...args));

    // oxlint-disable-next-line typescript-eslint/unbound-method
    const { run } = BackgroundTaskHelper.prototype;
    BackgroundTaskHelper.prototype.run = function (fn) {
      run.call(this, () => track(fn()));
    };
  }

  static async truncateDatabase() {
    if (database.type === DATABASE_TYPE.PostgreSQL) {
      // Only truncate the tables that were written to since the last time: the others have no data pages.
      // Do not use DELETE here. New rows would reuse the space of deleted ones, and queries without
      // ORDER BY would no longer return rows in the order they were inserted.
      const tables: { relname: string }[] = await this.query(
        `SELECT relname FROM pg_class
          WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND pg_relation_size(oid) > 0;`,
      );
      // Execute per-table TRUNCATE as separate queries so each gets its own implicit transaction.
      // Batching into a single query() call causes all ACCESS EXCLUSIVE locks to be held simultaneously,
      // deadlocking with ORM connections.
      for (const { relname } of tables) {
        await this.query(`TRUNCATE TABLE ${relname} CASCADE;`);
      }
    } else if (database.type === DATABASE_TYPE.MySQL) {
      // Use DELETE, not TRUNCATE. DELETE takes about 1ms for all of these small tables, while TRUNCATE
      // recreates every table file under a server-wide lock: 100ms for one worker, over 300ms with four.
      if (!this.truncateSql) {
        const { database: name } = this.getDatabaseConfig();
        const tables: { TABLE_NAME: string }[] = await this.query(
          `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = '${name}';`,
        );
        const statements = tables.map((table) => `DELETE FROM ${table.TABLE_NAME};`).join(' ');
        this.truncateSql = `SET FOREIGN_KEY_CHECKS=0; ${statements} SET FOREIGN_KEY_CHECKS=1;`;
      }
      await this.query(this.truncateSql);
    }
  }

  static get app() {
    if (!this._app) {
      this._app = globalApp;
    }
    return this._app;
  }

  static allowPublicRegistration() {
    this.app.config.cnpmcore.allowPublicRegistration = true;
  }

  static getFixtures(name?: string): string {
    return path.join(__dirname, 'fixtures', name ?? '');
  }

  static async copyFixtures(name: string): Promise<string> {
    const tmpDir = await fs.mkdtemp(path.join(tmpdir(), 'cnpmcore-unittest-'));
    this.tmpDirs.push(tmpDir);
    const dest = path.join(tmpDir, name);
    await fs.cp(this.getFixtures(name), dest, {
      recursive: true,
      filter: (src) => !src.includes('node_modules'),
    });
    return dest;
  }

  static async cleanupFixtures() {
    await Promise.all(this.tmpDirs.map((dir) => fs.rm(dir, { recursive: true, force: true })));
    this.tmpDirs = [];
  }

  static async readFixturesFile(name?: string): Promise<Buffer> {
    return await fs.readFile(this.getFixtures(name));
  }

  static readFixturesFileSync(name?: string): Buffer {
    return readFileSync(this.getFixtures(name));
  }

  static async readFixturesJSONFile(name?: string) {
    return TestUtil.readJSONFile(this.getFixtures(name));
  }

  static async readJSONFile(filepath: string) {
    const bytes = await fs.readFile(filepath);
    return JSON.parse(bytes.toString());
  }

  static async getFullPackage(
    options?: PackageOptions,
  ): Promise<PackageJSONType & { versions: Record<string, PackageJSONType> }> {
    const pkg = await this.readFixturesJSONFile('exampleFullPackage.json');
    if (options) {
      const attachments = pkg._attachments || {};
      const firstFilename = Object.keys(attachments)[0];
      const attach = attachments[firstFilename];
      const versions = pkg.versions || {};
      const firstVersion = Object.keys(versions)[0];
      const version = versions[firstVersion];
      let updateAttach = false;
      if (options._npmUser) {
        pkg._npmUser = options._npmUser;
        version._npmUser = options._npmUser;
      }
      if (options.name) {
        pkg.name = options.name;
        version.name = options.name;
        updateAttach = true;
      }
      if (options.version) {
        version.version = options.version;
        updateAttach = true;
      }
      if (options.libc) {
        version.libc = options.libc;
      }
      if (options.versionObject) {
        Object.assign(version, options.versionObject);
      }
      if (options.attachment) {
        Object.assign(attach, options.attachment);
      }
      if (options.dist) {
        Object.assign(version.dist, options.dist);
      }
      if (updateAttach) {
        attachments[`${version.name}-${version.version}.tgz`] = attach;
        delete attachments[firstFilename];
      }
      if (options.readme === null) {
        delete pkg.readme;
        delete version.readme;
      } else if (options.readme) {
        pkg.readme = options.readme;
        version.readme = options.readme;
      }
      if (options.description) {
        version.description = options.description;
      }
      if ('distTags' in options) {
        pkg['dist-tags'] = options.distTags;
      } else {
        pkg['dist-tags'].latest = version.version;
      }
      if ('main' in options) {
        version.main = options.main;
      }
    }
    return pkg;
  }

  static async createPackage(options?: PackageOptions, userOptions?: UserOptions) {
    const pkg = await this.getFullPackage(options);
    const user = await this.createUser(userOptions);
    const res = await this.app
      .httpRequest()
      .put(`/${pkg.name}`)
      .set('authorization', user.authorization)
      .set('user-agent', user.ua)
      .send(pkg);
    if (res.status !== 201) {
      throw new Error(`Failed to create package: ${JSON.stringify(res.body)}`);
    }

    if (options?.isPrivate === false) {
      const [scope, name] = getScopeAndName(pkg.name);
      await PackageModel.update({ scope, name }, { isPrivate: false, registryId: options?.registryId });
    }
    return { user, pkg };
  }

  static async createUser(user?: UserOptions): Promise<TestUser> {
    if (!user) {
      user = {};
    }
    if (!user.name) {
      user.name = `testuser-${crypto.randomBytes(20).toString('hex')}`;
    }
    const password = user.password ?? 'password-is-here';
    const email = cleanUserPrefix(user.email ?? `${user.name}@example.com`);
    let res = await this.app.httpRequest().put(`/-/user/org.couchdb.user:${user.name}`).send({
      name: user.name,
      password,
      type: 'user',
      email,
    });
    if (res.status !== 201) {
      throw new Error(`Failed to create user: ${JSON.stringify(res.body)}, status: ${res.status}`);
    }
    let token: string = res.body.token;
    if (user.tokenOptions) {
      res = await this.app
        .httpRequest()
        .post('/-/npm/v1/tokens')
        .set('authorization', `Bearer ${token}`)
        .send({
          password,
          ...user.tokenOptions,
        })
        .expect(200);
      token = res.body.token;
    }
    return {
      name: user.name,
      displayName: cleanUserPrefix(user.name),
      token,
      authorization: `Bearer ${token}`,
      password,
      email,
      ua: this.ua,
    };
  }

  static async createTokenByUser(user: {
    password: string;
    token: string;
    readonly?: true;
    automation?: true;
    cidr_whitelist?: string[];
  }) {
    const res = await this.app
      .httpRequest()
      .post('/-/npm/v1/tokens')
      .set('authorization', `Bearer ${user.token}`)
      .set('user-agent', this.ua)
      .send(user)
      .expect(200);
    const token = res.body.token;
    return {
      token,
      authorization: `Bearer ${token}`,
    };
  }

  static async createAdmin() {
    const adminName = Object.keys(this.app.config.cnpmcore.admins)[0];
    return await this.createUser({
      name: adminName,
    });
  }

  static async createRegistryAndScope() {
    // create success
    const adminUser = await this.createAdmin();
    await this.app.httpRequest().post('/-/registry').set('authorization', adminUser.authorization).send({
      name: 'custom6',
      host: 'https://r.cnpmjs.org/',
      changeStream: 'https://r.cnpmjs.org/_changes',
      type: 'cnpmcore',
    });
  }

  static async readStreamToLog(urlOrStream: any) {
    let stream: Readable;
    if (typeof urlOrStream === 'string') {
      const { res } = await this.app.curl(urlOrStream, { streaming: true });
      stream = res;
    } else {
      stream = urlOrStream;
    }
    const chunks: any[] = [];
    for await (const chunk of stream) {
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString();
  }

  static pickKeys(obj: any[], keys: any) {
    const d: Record<string, any>[] = [];
    for (const item of obj) {
      const newItem: Record<string, any> = {};
      for (const key of keys) {
        newItem[key] = item[key];
      }

      d.push(newItem);
    }
    return d;
  }
}
