# npm registry API

The [OpenAPI specification](openapi.yaml) lists the HTTP operations and request schemas.
Use the [JSON bundle](openapi.json) with API clients. The examples below use a local registry.

## Package

Read a package manifest, resolve a tag, and list the available tags.

```sh
registry=http://127.0.0.1:7001
curl -fsS "$registry/cnpmcore"
curl -fsS "$registry/cnpmcore/latest"
curl -fsS "$registry/-/package/cnpmcore/dist-tags"
```

For scoped packages, use the full name, such as `@cnpm/foo`.
The [manifest tests](../test/port/controller/package/ShowPackageController.test.ts)
cover abbreviated metadata, content negotiation and caching.

### Publish a new package

Run `npm publish --registry="$registry"` from the package directory. If you implement a
client, see the [publish requests](../test/port/controller/package/SavePackageVersionController.test.ts)
for examples with version metadata, dist-tags and tarball attachments.

### Update a package's tag

Send the version as a JSON string. For example, to point `beta` at an existing version
of a package you maintain, set `TOKEN` to your publish token and run the following command.

```sh
curl -fsS -X PUT -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  --data '"1.0.0"' "$registry/-/package/@cnpm/foo/dist-tags/beta"
```

See the [tag tests](../test/port/controller/PackageTagController) for permission checks and errors.

### Update a package's maintainers

Use `npm owner` to change maintainers. A direct client must send the complete replacement
list and the `npm-command: owner` header. See the
[owner requests](../test/port/controller/package/UpdatePackageController.test.ts).

### Remove one version from package

Use `npm unpublish <package>@<version>`. The registry distinguishes a tarball deletion
from a package deletion. See the [unpublish requests](../test/port/controller/package/RemovePackageVersionController.test.ts)
for the required headers, revision paths and time limits.

## User

Use `npm login --registry="$registry"` and `npm whoami --registry="$registry"` to verify
the account. See the [user tests](../test/port/controller/UserController) for login,
profile updates and logout, and the [organization guide](org-team.en.md) for team access.

## Search

```sh
curl -fsS "$registry/-/v1/search?text=cnpmcore"
```

## Token

See the [token examples](internal-api.md#token-management-api) and
[create, list and delete tests](../test/port/controller/TokenController).

## Trend

Use a date range for daily counts or a point query for the total.

```sh
curl -fsS "$registry/downloads/range/2024-01-01:2024-12-31/cnpmcore"
curl -fsS "$registry/downloads/point/last-week/cnpmcore"
```

See the [download tests](../test/port/controller/DownloadController/showPackageDownloads.test.ts)
for date formats and per-version results.
