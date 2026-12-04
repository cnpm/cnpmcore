# CNPMCore Internal API Documentation

Use the [OpenAPI specification](openapi.yaml) or its [JSON bundle](openapi.json)
for routes, parameters and request schemas. The examples below use a placeholder
registry URL and sample data. Replace them with your own values.

## Table of Contents

- [Authentication](#authentication)
- [Package Sync API](#package-sync-api)
- [Binary Sync API](#binary-sync-api)
- [Token Management API](#token-management-api)
- [Package Block/Admin API](#package-blockadmin-api)
- [Registry Management API](#registry-management-api)
- [Hook Management API](#hook-management-api)
- [User Management API](#user-management-api)
- [Complete sync workflow](#complete-sync-workflow)

## Authentication

Most internal APIs require authentication using one of these methods:

### Bearer Token Authentication

```bash
curl -H "Authorization: Bearer ${TOKEN}" https://your-registry.com/api/endpoint
```

### Admin Access

Some APIs require admin privileges. Admin users are configured in the registry settings.

## Package Sync API

The package sync functionality allows you to synchronize packages from external registries (like npmjs.org) to your private registry.

### Create Sync Task (Modern API)

Use `skipDependencies` to fetch only the named package. To limit versions, pass
`specificVersions` as a JSON-encoded array of version strings. Only administrators
can force immediate execution or a history sync. See the [sync tests](../test/port/controller/PackageSyncController/createSyncTask.test.ts)
for registry selection and download statistics.

#### Authentication

The server must allow synchronization. In `admin` mode, only an administrator can start a task.

#### Parameters

- `fullname` (string): Package name (can include scope, e.g., `@scope/package`)

#### Example Request

```bash
curl -X PUT \
  -H "Authorization: Bearer your-token-here" \
  -H "Content-Type: application/json" \
  -d '{
    "skipDependencies": false,
    "syncDownloadData": false,
    "force": false,
    "tips": "Manual sync from API"
  }' \
  https://your-registry.com/-/package/lodash/syncs
```

#### Response

```json
{
  "ok": true,
  "id": "sync-task-uuid",
  "type": "sync_package",
  "state": "waiting"
}
```

### Create Sync Task (Legacy API)

Legacy endpoint for compatibility with cnpmjs.org.

#### Parameters

- `fullname` (string): Package name
- `nodeps` (query): Set to "true" to skip dependencies

#### Example Request

```bash
curl -X PUT \
  -H "Authorization: Bearer your-token-here" \
  "https://your-registry.com/lodash/sync?nodeps=false"
```

#### Response

```json
{
  "ok": true,
  "logId": "sync-task-uuid"
}
```

### Get Sync Task Status

Check the status of a sync task.

#### Parameters

- `fullname` (string): Package name
- `taskId` (string): Task ID returned from sync creation

#### Example Request

```bash
curl -H "Authorization: Bearer your-token-here" \
  https://your-registry.com/-/package/lodash/syncs/sync-task-uuid
```

#### Response

```json
{
  "ok": true,
  "id": "sync-task-uuid",
  "type": "sync_package",
  "state": "success",
  "logUrl": "https://your-registry.com/-/package/lodash/syncs/sync-task-uuid/log"
}
```

#### Task States

- `waiting`: Task is queued
- `processing`: Task is currently running
- `success`: Task completed successfully
- `error`: Task failed

### Get Sync Task Log

Retrieve the log for a sync task.

#### Parameters

- `fullname` (string): Package name
- `taskId` (string): Task ID

#### Example Request

```bash
curl -H "Authorization: Bearer your-token-here" \
  https://your-registry.com/-/package/lodash/syncs/sync-task-uuid/log
```

#### Response

Returns the log content as plain text or redirects to log URL.

### Legacy Sync Status API

Legacy endpoint for checking sync status.

#### Example Request

```bash
curl -H "Authorization: Bearer your-token-here" \
  https://your-registry.com/lodash/sync/log/sync-task-uuid
```

#### Response

```json
{
  "ok": true,
  "syncDone": true,
  "log": "[2024-01-01T12:00:00Z] [done] Sync lodash data: {...}",
  "logUrl": "https://your-registry.com/-/package/lodash/syncs/sync-task-uuid/log"
}
```

## Binary Sync API

Manage and sync binary packages (like Node.js, Python, etc.).

### List All Binaries

Get a list of all available binary packages.

#### Example Request

```bash
curl https://your-registry.com/-/binary/
```

#### Response

```json
[
  {
    "name": "node/",
    "category": "node/",
    "description": "Node.js runtime",
    "distUrl": "https://nodejs.org/dist/",
    "repoUrl": "https://github.com/nodejs/node",
    "type": "dir",
    "url": "https://your-registry.com/-/binary/node/"
  }
]
```

### Browse Binary Directory

Browse files in a binary package directory.

#### Parameters

- `binaryName` (string): Binary package name (e.g., "node", "python")
- `subpath` (string): Path within the binary directory
- `since` (query): Filter files modified since date
- `limit` (query): Limit number of results (max 1000)

#### Example Request

```bash
curl https://your-registry.com/-/binary/node/v18.0.0/
```

## Token Management API

Manage authentication tokens for users.

### Create Token

Create a new authentication token.

#### Authentication

Required. Must provide current password.

#### Example Request

```bash
curl -X POST \
  -H "Authorization: Bearer existing-token" \
  -H "Content-Type: application/json" \
  -d '{
    "password": "my-password",
    "readonly": false,
    "cidr_whitelist": ["127.0.0.1"]
  }' \
  https://your-registry.com/-/npm/v1/tokens
```

#### Response

```json
{
  "token": "npm_xxxxxxxxxxxxxxxxxxxx",
  "key": "full-token-key-hash",
  "cidr_whitelist": ["127.0.0.1"],
  "readonly": false,
  "automation": false,
  "created": "2024-01-01T12:00:00.000Z",
  "updated": "2024-01-01T12:00:00.000Z"
}
```

### List Tokens

Get all tokens for the authenticated user.

#### Authentication

Required.

#### Example Request

```bash
curl -H "Authorization: Bearer your-token" \
  https://your-registry.com/-/npm/v1/tokens
```

#### Response

```json
{
  "objects": [
    {
      "token": "npm_xx...xx",
      "key": "token-key-hash",
      "cidr_whitelist": null,
      "readonly": false,
      "automation": false,
      "created": "2024-01-01T12:00:00.000Z",
      "updated": "2024-01-01T12:00:00.000Z",
      "lastUsedAt": "2024-01-01T12:30:00.000Z"
    }
  ],
  "total": 1,
  "urls": {}
}
```

### Delete Token

Remove an authentication token.

#### Authentication

Required.

#### Parameters

- `tokenKey` (string): The token key to delete

#### Example Request

```bash
curl -X DELETE \
  -H "Authorization: Bearer your-token" \
  https://your-registry.com/-/npm/v1/tokens/token/token-key-hash
```

#### Response

```json
{
  "ok": true
}
```

## Package Block/Admin API

Administrative APIs for blocking and managing packages. Requires admin access.

### Block Package

Block a package from being downloaded or published.

#### Authentication

Required. Admin access only.

#### Parameters

- `fullname` (string): Package name to block

#### Example Request

```bash
curl -X PUT \
  -H "Authorization: Bearer admin-token" \
  -H "Content-Type: application/json" \
  -d '{
    "reason": "Package contains malicious code"
  }' \
  https://your-registry.com/-/package/malicious-package/blocks
```

#### Response

```json
{
  "ok": true,
  "id": "block-record-id",
  "package_id": "package-internal-id"
}
```

### Unblock Package

Remove a block from a package.

#### Authentication

Required. Admin access only.

#### Parameters

- `fullname` (string): Package name to unblock

#### Example Request

```bash
curl -X DELETE \
  -H "Authorization: Bearer admin-token" \
  https://your-registry.com/-/package/malicious-package/blocks
```

#### Response

```json
{
  "ok": true
}
```

### Get Package Block Status

Check if a package is blocked and why.

#### Parameters

- `fullname` (string): Package name to check

#### Example Request

```bash
curl https://your-registry.com/-/package/some-package/blocks
```

#### Response

```json
{
  "blocked": true,
  "reason": "Package contains malicious code (operator: admin/admin-id)",
  "createdAt": "2024-01-01T12:00:00.000Z"
}
```

## Registry Management API

Manage multiple npm registries and their configurations.

### List Registries

Get all configured registries.

#### Query Parameters

- `pageSize` (number): Results per page (1-100, default: 20)
- `pageIndex` (number): Page number (0-based, default: 0)

#### Example Request

```bash
curl "https://your-registry.com/-/registry?pageSize=10&pageIndex=0"
```

#### Response

```json
{
  "data": [
    {
      "registryId": "npmjs",
      "name": "Official NPM Registry",
      "host": "https://registry.npmjs.org",
      "type": "npm",
      "userPrefix": "npm:",
      "changeStream": "https://replicate.npmjs.com"
    }
  ],
  "count": 1
}
```

### Get Registry Details

Get details for a specific registry.

#### Parameters

- `id` (string): Registry ID

#### Example Request

```bash
curl https://your-registry.com/-/registry/npmjs
```

### Create Registry

Create a new registry configuration.

#### Authentication

Required. Admin access only.

#### Example Request

```bash
curl -X POST \
  -H "Authorization: Bearer admin-token" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Custom Registry",
    "host": "https://my-custom-registry.com",
    "changeStream": "https://my-custom-registry.com/_changes",
    "type": "cnpmcore"
  }' \
  https://your-registry.com/-/registry
```

## Hook Management API

Manage webhooks that trigger on package events (publish, install, etc.).

See the [hook tests](../test/port/controller/hook/HookController.test.ts) for complete requests and responses.

### Create Hook

Create a new webhook.

#### Authentication

Required.

#### Example Request

```bash
curl -X POST \
  -H "Authorization: Bearer your-token" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "package",
    "name": "my-webhook",
    "endpoint": "https://my-server.com/webhook",
    "secret": "my-secret-key"
  }' \
  https://your-registry.com/-/npm/v1/hooks/hook
```

#### Response

```json
{
  "id": "hook-uuid",
  "name": "my-webhook",
  "type": "package",
  "endpoint": "https://my-server.com/webhook",
  "created": "2024-01-01T12:00:00.000Z",
  "updated": "2024-01-01T12:00:00.000Z",
  "delivered": false,
  "last_delivery": null
}
```

### Update Hook

Update an existing webhook.

#### Authentication

Required. Must be hook owner.

#### Parameters

- `id` (string): Hook ID

#### Example Request

```bash
curl -X PUT \
  -H "Authorization: Bearer your-token" \
  -H "Content-Type: application/json" \
  -d '{
    "endpoint": "https://updated-server.com/webhook",
    "secret": "updated-secret"
  }' \
  https://your-registry.com/-/npm/v1/hooks/hook/hook-uuid
```

### Delete Hook

Remove a webhook.

#### Authentication

Required. Must be hook owner.

#### Parameters

- `id` (string): Hook ID

#### Example Request

```bash
curl -X DELETE \
  -H "Authorization: Bearer your-token" \
  https://your-registry.com/-/npm/v1/hooks/hook/hook-uuid
```

#### Response

```json
{
  "id": "hook-uuid",
  "name": "my-webhook",
  "type": "package",
  "endpoint": "https://my-server.com/webhook",
  "created": "2024-01-01T12:00:00.000Z",
  "updated": "2024-01-01T12:00:00.000Z",
  "deleted": "2024-01-01T13:00:00.000Z"
}
```

### List Hooks

Get all hooks for the authenticated user.

#### Authentication

Required.

#### Example Request

```bash
curl -H "Authorization: Bearer your-token" \
  https://your-registry.com/-/npm/v1/hooks
```

#### Response

```json
{
  "objects": [
    {
      "id": "hook-uuid",
      "name": "my-webhook",
      "type": "package",
      "endpoint": "https://my-server.com/webhook",
      "created": "2024-01-01T12:00:00.000Z",
      "updated": "2024-01-01T12:00:00.000Z",
      "delivered": true,
      "last_delivery": "2024-01-01T12:30:00.000Z"
    }
  ]
}
```

### Get Hook Details

Get details for a specific hook.

#### Authentication

Required. Must be hook owner.

#### Parameters

- `id` (string): Hook ID

#### Example Request

```bash
curl -H "Authorization: Bearer your-token" \
  https://your-registry.com/-/npm/v1/hooks/hook/hook-uuid
```

## User Management API

Manage user accounts and authentication.

### Create User / Login

Create a new user account or login existing user.

#### Parameters

- `username` (string): Username to create/login

#### Example Request

```bash
curl -X PUT \
  -H "Content-Type: application/json" \
  -d '{
    "_id": "org.couchdb.user:johndoe",
    "name": "johndoe",
    "password": "securepassword123",
    "email": "john@example.com",
    "type": "user",
    "roles": []
  }' \
  https://your-registry.com/-/user/org.couchdb.user:johndoe
```

#### Response (Success - New User)

```json
{
  "ok": true,
  "id": "org.couchdb.user:johndoe",
  "rev": "1-hash",
  "token": "user-token-uuid"
}
```

#### Response (Success - Login)

```json
{
  "ok": true,
  "id": "org.couchdb.user:johndoe",
  "rev": "existing-rev-hash",
  "token": "user-token-uuid"
}
```

#### Error Responses

- `401 Unauthorized`: Wrong password for existing user
- `403 Forbidden`: Public registration disabled
- `409 Conflict`: User exists but email differs
- `422 Unprocessable Entity`: Username mismatch in URL/body

## Examples

### Complete Sync Workflow

1. **Trigger sync for a package:**

```bash
curl -X PUT \
  -H "Authorization: Bearer your-token" \
  -H "Content-Type: application/json" \
  -d '{"tips": "API sync request"}' \
  https://your-registry.com/-/package/lodash/syncs
```

2. **Check sync status:**

```bash
curl -H "Authorization: Bearer your-token" \
  https://your-registry.com/-/package/lodash/syncs/task-id
```

3. **View sync logs:**

```bash
curl -H "Authorization: Bearer your-token" \
  https://your-registry.com/-/package/lodash/syncs/task-id/log
```

### Batch Operations

For multiple packages, send individual requests or implement your own batch processing script using these APIs.

## Rate Limiting

Be mindful of rate limits when making multiple API requests. Consider implementing:

- Delays between requests
- Exponential backoff for retries
- Concurrent request limits

## Security Considerations

- Always use HTTPS in production
- Store tokens securely and rotate them regularly
- Use read-only tokens when possible
- Implement IP whitelisting for sensitive operations
- Monitor API usage for unusual patterns

---

For more information about cnpmcore, visit the [official documentation](https://github.com/cnpm/cnpmcore).
