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

## 从一个请求了解项目结构

以修改包标签为例，[PackageTagController.saveTag](app/port/controller/PackageTagController.ts)
先按 [TypeBox 规则](app/port/typebox.ts) 校验参数，再通过
[AbstractController.ensurePublishAccess](app/port/controller/AbstractController.ts)
检查用户身份和包的发布权限。请求通过后，[PackageManagerService](app/core/service/PackageManagerService.ts)
更新标签。具体请求和错误响应见 [saveTag 测试](test/port/controller/PackageTagController/saveTag.test.ts)。

企业内部的存储、队列和登录方式可通过 [infra](app/infra) 适配，详见[集成示例](INTEGRATE.md)。

## 数据库变更

[领域实体](app/core/entity)与 [ORM 模型](app/repository/model)通过
[ModelConvertor](app/repository/util/ModelConvertor.ts) 转换。
[MySQL](sql/mysql) 和 [PostgreSQL](sql/postgresql) 的迁移脚本需要单独评审，便于发现自动转换可能遗漏的差异。
