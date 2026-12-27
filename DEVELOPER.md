# 如何贡献 cnpmcore

## 使用 GitHub Codespaces / Dev Container（推荐）

最快的上手方式是使用 [GitHub Codespaces](https://github.com/features/codespaces) 或本地的
[Dev Containers](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-containers) 扩展，
容器会自动准备好 MySQL、Redis 以及开发数据库 `cnpmcore`。

在 GitHub 仓库页面点击 **Code -> Codespaces -> Create codespace on master**，等待容器初始化完成后即可：

```bash
# 启动开发服务（MySQL）
CNPMCORE_DATABASE_NAME=cnpmcore npm run dev

# 运行测试（自动使用 cnpmcore_unittest_* 数据库）
npm run test
```

详细说明见 [.devcontainer/README.md](.devcontainer/README.md)。如果希望手动初始化本地环境，请继续阅读下文。

## 环境初始化

本项目的外部服务依赖有：MySQL 数据库或 PostgreSQL 数据库、Redis 缓存服务。

生成本地开发环境配置文件：

```bash
cp .env.example .env
```

可以通过 Docker 来快速启动本地开发环境：

MySQL 开发环境：

```bash
# 启动本地依赖服务 - MySQL + Redis
docker-compose -f docker-compose.yml up -d

# 关闭本地依赖服务
docker-compose -f docker-compose.yml down
```

PostgreSQL 开发环境：

```bash
# 启动本地依赖服务 - PostgreSQL + Redis
docker-compose -f docker-compose-postgres.yml up -d

# 关闭本地依赖服务
docker-compose -f docker-compose-postgres.yml down
```

> 手动初始化依赖服务参见[本地开发环境 - MySQL](./docs/setup.md) 或 [本地开发环境 - PostgreSQL](./docs/setup-with-postgresql.md)

## 本地开发

### 安装依赖

```bash
npm install
```

### 开发运行 - MySQL

```bash
# 初始化数据库
CNPMCORE_DATABASE_NAME=cnpmcore bash ./prepare-database-mysql.sh

# 启动 Web 服务
npm run dev

# 访问
curl -v http://127.0.0.1:7001
```

### 开发运行 - PostgreSQL

```bash
# 初始化数据库
CNPMCORE_DATABASE_NAME=cnpmcore bash ./prepare-database-postgresql.sh

# 启动 Web 服务
npm run dev:postgresql

# 访问
curl -v http://127.0.0.1:7001
```

### 登录和测试发包

> cnpmcore 默认不开放注册，可以通过 `config.default.ts` 中的 `allowPublicRegistration` 配置开启，否则只有管理员可以登录

注册 cnpmcore_admin 管理员

```bash
npm login --registry=http://127.0.0.1:7001

# 验证登录
npm whoami --registry=http://127.0.0.1:7001
```

发包

```bash
npm publish --registry=http://127.0.0.1:7001
```

### 单元测试

MySQL

```bash
npm run test
```

PostgreSQL

```bash
npm run test:postgresql
```

### Snapshot 启动和 npm 客户端回归

需要验证打包后的 snapshot 是否能作为真实 npm registry 工作时，先用 `egg-bin bundle`
生成 `dist-bundle`，再启动 `dist-bundle/worker.js`，最后在临时目录中用 npm 客户端把
registry 指向本地 snapshot 服务，完整跑发布、查看、安装、dist-tag、deprecate、owner/access
和 unpublish 链路。

详细步骤见 [docs/bundle.md](./docs/bundle.md)。

## 发布版本

合并 PR 到 master 不会自动发版，需要维护者手动发起：

1. 运行 [Prepare Release](https://github.com/cnpm/cnpmcore/actions/workflows/prepare-release.yml)，填写版本号（如 `4.38.0`、`5.0.0-beta.0`），也可以填 `patch`、`minor` 或 `major`。它会更新 `package.json` 和 `CHANGELOG.md`，并创建 `release: vX.Y.Z` PR。
2. 检查版本号和 changelog 后合并 PR，major 版本要在 changelog 里写清 breaking changes。如果期间有其他 PR 先合并，用同一个版本号重新运行一次 Prepare Release。重新运行会覆盖手动修改，所以最后再改 changelog。
3. 在 [Release](https://github.com/cnpm/cnpmcore/actions/workflows/release.yml) 中审批 `release` 环境。通过后会发布 npm 包，再创建 GitHub Release 并发布 Docker 镜像。

正式版本使用 npm 的 `latest` tag，预发布版本使用 `next`。

发布中途失败时，在该次运行中选择 **Re-run failed jobs**。如果必须先改代码或 workflow：

- npm 包还没发布：合并修复后，在 master 上手动运行 Release。
- npm 包已经发布：把 changelog 中该版本的内容存成文件，用 `gh release create vX.Y.Z --target <发版提交> --notes-file <文件>` 手动补上 GitHub Release（预发布版本加 `--prerelease`）。Docker 镜像随下一个版本发布。

拒绝审批后，不要再批准这个版本，用 Prepare Release 准备一个新版本。

## 项目结构

```txt
app
├── common
│   └── adapter
├── core
│   ├── entity
│   ├── event
│   ├── service
│   └── util
├── port
│   └── controller
├── repository
│   └── model
├── infra
│   └── NFSClientAdapter.ts
└── test
    ├── control
    │   └── response_time.test.js
    └── controller
        └── home.test.js
```

common：

- util：全局工具类
- adapter：外部服务调用

core：

- entity：核心模型，实现业务行为
- event：异步事件定义，以及消费，串联业务
- service：核心业务
- util：服务 core 内部，不对外暴露

repository：

- model：ORM 模型，数据定义
- XXXRepository: 仓储接口，存储、查询过程

port：

- controller：HTTP controller

infra：

基于 PaaS 基础设置实现各种 adapter 真实适配实现，cnpmcore 会内置一种实现，企业自定义的 cnpmcore 应该自行基于自身的
PaaS 环境实现自己的 infra module。

- NFSClientAdapter.ts
- QueueAdapter.ts
- AuthAdapter.ts

## 架构分层依赖图

```txt
+--------------------------------+  +--------+  +----------+
|            Controller          |  |        |  |          |
+----^-------------^-------------+  |        |  |          |
     |             |                |        |  |          |
     | inject      | inject         |        |  |          |
     |             |                |        |  |          |
     |  +----------+-------------+  |        |  |          |
     |  |        Service         |  | Entity |  |          |
     |  +-----------^------------+  |        |  |          |
     |              |               |        |  |  Common  |
     |              | inject        |        |  |          |
     |              |               |        |  |          |
+----+--------------+------------+  |        |  |          |
|          Repository            |  |        |  |          |
+-------------------^------------+  +---^----|  |          |
                    |                   |       |          |
                    | inject        ORM |       |          |
                    |                   |       |          |
        +-----------+------------+      |       |          |
        |         Model          +<-----+       |          |
        +------------------------+              +----------+
```

## Controller 开发指南

目前只支持 HTTP 协议的 Controller，代码在 `app/port/controller` 目录下。
基于类继承的模式来实现，类关系大致如下：

```txt
+----------------------+   +----------------------+   +---------------+
| PackageController    |   | PackageTagController |   | XxxController |
+---------------+------+   +---+------------------+   +--+------------+
                |              |                         |
                | extends      | extends                 | extends
                v              v                         v
            +-----------------------------------------------+
            |               AbstractController              |
            +-----------------------+-----------------------+
                                    |
                                    | extends
                                    v
                          +------------------------+
                          |  MiddlewareController  |
                          +------------------------+
```

- MiddlewareController 里面核心的功能就是编排中间件的加载顺序。

### AbstractController

不会有任何路由处理逻辑。

封装一些基础的数据 Entity 访问方法，如果 Entity 不存在，则直接抛 NotFoundError 异常，避免在每个 Controller 里面重复实现。
例如会封装 PackageEntity、PackageVersionEntity 等查询方法。

```ts
// try to get package entity, throw NotFoundError when package not exists
private async getPackageEntity(scope: string, name: string) {
  const packageEntity = await this.packageRepository.findPackage(scope, name);
  if (!packageEntity) {
    const fullname = getFullname(scope, name);
    throw new NotFoundError(`${fullname} not found`);
  }
  return packageEntity;
}
```

### 请求合法性校验三部曲

我们约定按以下顺序进行请求合法性校验：

- 请求参数校验：必须先对请求参数合法性进行强制校验，降低后续所有潜在的安全、伪造等合法性问题发生的概率
- 用户认证：用户登录和 Token 权限校验，确保当前用户的被认证授权的身份，特别是全站管理员权限，一定要谨慎使用
- 资源操作权限校验：这是我们规避水平权限安全漏洞的唯一防御手段，一旦忘记实现，这里肯定会出现安全漏洞

#### 1、请求参数校验

使用 [@eggjs/typebox-validate](https://github.com/eggjs/egg/tree/next/plugins/typebox-validate) 来做请求参数校验，只需要定义一次参数类型和规则，就能同时拥有参数校验和类型定义。
详细使用方式可以参考 [PR#12](https://github.com/cnpm/cnpmcore/pull/12)。

使用方式请直接参考 `app/port/typebox.ts` 代码。

#### 2、用户登录和 Token 权限校验

UserRoleManager 会封装请求用户相关的接口，已经入注到 AbstractController 下，如获取当前登录用户

```ts
const authorizedUserAndToken = await this.userRoleManager.getAuthorizedUserAndToken(ctx);
```

大多数情况下，直接使用 `userRoleManager.requiredAuthorizedUser(ctx, tokenRole)` 接口获取当前登录用户会更合适，它会对未登录的请求抛出 UnauthorizedError 异常。

```ts
const authorizedUser = await this.userRoleManager.requiredAuthorizedUser(ctx, 'publish');
```

`tokenRole` 默认有以下权限：

- `read`：读权限，代表 token 是 readonly 授权的
- `publish`：写权限，代表 token 是 automation 或者 setting 授权的
- `setting`：管理权限，代表 token 是用户完全授权的

#### 3、资源操作权限校验

通过 UserRoleManager 来收敛所有资源操作的权限校验，已经入注到 AbstractController 下。
我们约定所有用户权限验证都在 Controller 层完成，Service 和 Repository 不做权限校验。

如判断当前请求用户是否是包维护者：

```ts
const authorizedUser = await this.userRoleManager.requiredAuthorizedUser(ctx, 'publish');
const pkg = await this.getPackageEntityByFullname(fullname);
await this.userRoleManager.requiredPackageMaintainer(pkg, authorizedUser);
```

当然，大部分对包进行写操作的请求下，我们在 AbstractController 里面抽取了一个更加简便的方法，一次性将数据获取和权限校验包含在一起：

```ts
const { pkg } = await this.ensurePublishAccess(ctx, fullname);
```

## Service 开发指南

Service 依赖 Repository，然后被 Controller 依赖

```txt
+---------------------------+   +----------------------+   +-------------+
| PackageVersionFileService |   | PackageSyncerService |   | XxxService  |
+---------------^-----------+   +---^------------------+   +--^----------+
                |                   |                         |
                | inject            | inject                  | inject
                |                   |                         |
            +---+-------------------+-------------------------+--+
            |               PackageManagerService                |
            +-----------------------^----------------------------+
                                    |
                                    | inject
                                    |
                          +---------+--------+
                          |   XxxRepository  |
                          +------------------+
```

### PackageManagerService 管理所有包以及版本信息

它会被其他 Service 依赖

## Repository 开发指南

Repository 依赖 Model，然后被 Service 和 Controller 依赖

### Repository 类方法命名规则

- `findSomething` 查询一个模型数据
- `saveSomething` 保存一个模型数据，包含新增、更新逻辑，尽量不单独区分
- `removeSomething` 移除一个模型数据
- `listSomethings` 查询一批模型数据

## DDD 常见问题答疑

### 为什么有了 Model 之后还需要一层 Entity 的封装

请先阅读「[领域驱动设计](https://www.yuque.com/liberty/rf322x)」

### 修改一个 Model

可能需要涉及3个地方的修改：

1. `sql/mysql/*.sql`, `sql/postgresql/*.sql`
2. `repository/model/*.ts`
3. `core/entity/*.ts`

目前还不会做 Model 到 SQL 的自动转换生成，核心原因有：

1. SQL 变更需要进行 Review
2. 自动转换出现问题，很难被发现
3. 我们的经验还不够丰富，先依赖人工
