# 本地搭建 ES 搜索环境

## 单机搭建

下载相同版本的 [Elasticsearch](https://www.elastic.co/cn/downloads/elasticsearch)
和 [Kibana](https://www.elastic.co/cn/downloads/kibana)。分别在解压目录中运行
`./bin/elasticsearch` 和 `./bin/kibana`，按启动提示配置连接。
如果已在本机运行这两个服务，可直接[创建索引](#创建索引)。

## Docker Compose

### 新建 .env 文件

在项目根目录将 [.env.example](../.env.example) 复制为 `.env`。如果已有 `.env`，只需补齐
[Compose 配置](../docker-compose-es.yml) 所需的变量。设置 `ELASTIC_PASSWORD` 和
`KIBANA_PASSWORD`，在 ARM64 上按示例选择镜像和平台。

```bash
docker compose -f docker-compose-es.yml up -d
```

打开 [Kibana 控制台](http://localhost:5601/app/dev_tools#/console)，使用 `elastic` 和
`ELASTIC_PASSWORD` 登录。

## 创建索引

在 Kibana 控制台输入 `PUT /cnpmcore_packages`，在下一行粘贴
[elasticsearch-index.json](elasticsearch-index.json) 的完整内容并执行。
如果改用其他索引名，请将 `config.cnpmcore.elasticsearchIndex` 设为相同的名称。

## 开启 cnpmcore 中的 ES 服务

在 [.env.example](../.env.example) 中找到 `CNPMCORE_CONFIG_ENABLE_ES` 和
`CNPMCORE_CONFIG_ES_CLIENT_*`，在 `.env` 中启用这些设置，并填写 Elasticsearch 的地址、用户名和密码。
使用 Compose 时，用户名为 `elastic`，密码与 `ELASTIC_PASSWORD` 一致。
按[开发指南](../DEVELOPER.md)初始化数据库后，用 `node --env-file=.env --run dev` 加载配置并启动服务。
使用 PostgreSQL 时，将 `dev` 换成 `dev:postgresql`。

### 同步和查询

将 `pkgName` 设为本地 registry 已有的包名。重复同步会覆盖索引中的旧数据。

```bash
pkgName=colors
curl -X PUT "http://localhost:7001/-/v1/search/sync/${pkgName}"
npm search "$pkgName" --registry=http://localhost:7001
```

### 删除索引中的包

将 `token` 设为本地管理员的令牌，再执行以下命令。

```bash
curl -X DELETE -H "Authorization: Bearer ${token}" "http://localhost:7001/-/v1/search/sync/${pkgName}"
```
