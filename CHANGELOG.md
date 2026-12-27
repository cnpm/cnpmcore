# Changelog

## 4.38.0 (2026-12-27)

No database migration is needed.

### Upgrade notes

* Sync: when npm answers 404 or an old document right after a change, the package is synced again after 1, 5 and 30 minutes. (#1254)
* Sync: when the upstream answers 404 for an existing package, it is only removed after 24 hours of 404 responses. It is still removed at once when the upstream announced the removal with `deleted: true`. Set `CNPMCORE_CONFIG_SYNC_DELETE_ON_NOT_FOUND=false` to never remove a package because of a 404. (#1254)
* Sync: a package that was unpublished from npm is now removed even if its document still lists maintainers. (#1253)
* Download: with `syncMode=all`, the tarball of a removed version is no longer served from the storage. With `CNPMCORE_CONFIG_ENABLE_BLOCK_PACKAGE_VERSION=true`, the tarball of a blocked version returns 451. (#1240)
* New option `CNPMCORE_CONFIG_ENABLE_TOKEN_CIDR_WHITELIST`, off by default: check the `cidr_whitelist` of a token against the client IP. Behind a reverse proxy, read [the deployment guide](https://github.com/cnpm/cnpmcore/blob/master/docs/deploy-in-docker.md) before you turn it on. (#1177, #1251)
* New option `CNPMCORE_CONFIG_ENABLE_PRIVATE_CHANGES_FILTER`, off by default: show changes of private packages in `/_changes` only to tokens that can read them. Upgrade downstream registries before you turn it on. See [the guide](https://github.com/cnpm/cnpmcore/blob/master/docs/org-team.en.md). (#1173)

### Changes

* fix: keep dist rows in sync when stored files are replaced (#1226) ([3375381](https://github.com/cnpm/cnpmcore/commit/3375381))
* fix(sync): skip private packages without a registry (#1255) ([26e8924](https://github.com/cnpm/cnpmcore/commit/26e8924))
* feat: mirror fnOS CLI and Fygo CLI release binaries (#1169) ([63034d7](https://github.com/cnpm/cnpmcore/commit/63034d7))
* fix: preserve version selection across package sync paths (#1182) ([0f03148](https://github.com/cnpm/cnpmcore/commit/0f03148))
* fix(sync): sync again when npm does not serve a change yet (#1254) ([de0a82c](https://github.com/cnpm/cnpmcore/commit/de0a82c))
* feat: filter _changes by read access, behind an option (#1173) ([c43c5c9](https://github.com/cnpm/cnpmcore/commit/c43c5c9))
* fix(sync): remove an unpublished package that still has maintainers (#1253) ([d8428a9](https://github.com/cnpm/cnpmcore/commit/d8428a9))
* fix(sync): clean up stale version data on unpublish (#1240) ([7156445](https://github.com/cnpm/cnpmcore/commit/7156445))
* perf: hash tokens with crypto.hash() (#1252) ([38570d8](https://github.com/cnpm/cnpmcore/commit/38570d8))
* feat: check token cidr_whitelist against client IP, off by default (#1177, #1251) ([f15f989](https://github.com/cnpm/cnpmcore/commit/f15f989), [843ec03](https://github.com/cnpm/cnpmcore/commit/843ec03))
* chore(deps): update docker.elastic.co/elasticsearch/elasticsearch docker tag to v9 (#1250) ([7ef2994](https://github.com/cnpm/cnpmcore/commit/7ef2994))
* chore(deps): update docker.elastic.co/elasticsearch/elasticsearch docker tag to v8.19.27 (#1249) ([1a8cc9c](https://github.com/cnpm/cnpmcore/commit/1a8cc9c))
* ci: speed up the test jobs (#1248) ([90ea54d](https://github.com/cnpm/cnpmcore/commit/90ea54d))
* ci: release through a reviewed release PR (#1247) ([c295d54](https://github.com/cnpm/cnpmcore/commit/c295d54))
* test: expect a redirect for private tarballs on remote storage (#1246) ([0999ccd](https://github.com/cnpm/cnpmcore/commit/0999ccd))

## <small>4.37.17 (2026-12-26)</small>

* fix: require admin for search index sync endpoint (#1180) ([2c03781](https://github.com/cnpm/cnpmcore/commit/2c03781)), closes [#1180](https://github.com/cnpm/cnpmcore/issues/1180)

## <small>4.37.16 (2026-12-26)</small>

* fix: validate webhook endpoints and mask hook secrets (#1179) ([c78f164](https://github.com/cnpm/cnpmcore/commit/c78f164)), closes [#1179](https://github.com/cnpm/cnpmcore/issues/1179)

## <small>4.37.15 (2026-12-26)</small>

* fix: restrict team package listing to members and admins (#1175) ([98e1a78](https://github.com/cnpm/cnpmcore/commit/98e1a78)), closes [#1175](https://github.com/cnpm/cnpmcore/issues/1175)

## <small>4.37.14 (2026-12-26)</small>

* fix: gate private package metadata reads with checkReadAccess (#1172) ([89ae833](https://github.com/cnpm/cnpmcore/commit/89ae833)), closes [#1172](https://github.com/cnpm/cnpmcore/issues/1172)

## <small>4.37.13 (2026-12-26)</small>

* fix: make CacheAdapter lock and unlock atomic (#1239) ([00e0f61](https://github.com/cnpm/cnpmcore/commit/00e0f61)), closes [#1239](https://github.com/cnpm/cnpmcore/issues/1239)
* chore(deps): update codecov/codecov-action digest to 84b9289 (#1244) ([0cc29b2](https://github.com/cnpm/cnpmcore/commit/0cc29b2)), closes [#1244](https://github.com/cnpm/cnpmcore/issues/1244)
* chore(deps): update fitzyracing1/workflow-autofix action to v0.3.0 (#1233) ([454f7fc](https://github.com/cnpm/cnpmcore/commit/454f7fc)), closes [#1233](https://github.com/cnpm/cnpmcore/issues/1233)
* chore(deps): update fitzyracing1/workflow-autofix action to v0.4.0 (#1241) ([76ea819](https://github.com/cnpm/cnpmcore/commit/76ea819)), closes [#1241](https://github.com/cnpm/cnpmcore/issues/1241)
* chore(deps): update node.js to v26.15.1 (#1237) ([cd9f5f0](https://github.com/cnpm/cnpmcore/commit/cd9f5f0)), closes [#1237](https://github.com/cnpm/cnpmcore/issues/1237)
* chore(deps): update vite-plus related packages (#1236) ([1a2d577](https://github.com/cnpm/cnpmcore/commit/1a2d577)), closes [#1236](https://github.com/cnpm/cnpmcore/issues/1236)
* chore(deps): update vite-plus related packages (#1238) ([9e14233](https://github.com/cnpm/cnpmcore/commit/9e14233)), closes [#1238](https://github.com/cnpm/cnpmcore/issues/1238)
* chore(deps): update vite-plus related packages (#1245) ([c995015](https://github.com/cnpm/cnpmcore/commit/c995015)), closes [#1245](https://github.com/cnpm/cnpmcore/issues/1245)
* ci: enable workflow-autofix sponsor note (#1231) ([5ff4faa](https://github.com/cnpm/cnpmcore/commit/5ff4faa)), closes [#1231](https://github.com/cnpm/cnpmcore/issues/1231)

## <small>4.37.12 (2026-12-13)</small>

* perf: reuse package manifest buffers for ETags and caching (#1232) ([eeccaf3](https://github.com/cnpm/cnpmcore/commit/eeccaf3)), closes [#1232](https://github.com/cnpm/cnpmcore/issues/1232)
* chore: replace duplicate agent guidance with automated checks (#1224) ([b1670a1](https://github.com/cnpm/cnpmcore/commit/b1670a1)), closes [#1224](https://github.com/cnpm/cnpmcore/issues/1224)
* chore(deps): update fitzyracing1/workflow-autofix action to v0.2.1 (#1228) ([7f65c43](https://github.com/cnpm/cnpmcore/commit/7f65c43)), closes [#1228](https://github.com/cnpm/cnpmcore/issues/1228)
* chore(deps): update node.js to v26.15.0 (#1230) ([c209f99](https://github.com/cnpm/cnpmcore/commit/c209f99)), closes [#1230](https://github.com/cnpm/cnpmcore/issues/1230)
* chore(deps): update vite-plus related packages (#1209) ([273ad74](https://github.com/cnpm/cnpmcore/commit/273ad74)), closes [#1209](https://github.com/cnpm/cnpmcore/issues/1209)
* chore(deps): update vite-plus related packages (#1229) ([b3f0625](https://github.com/cnpm/cnpmcore/commit/b3f0625)), closes [#1229](https://github.com/cnpm/cnpmcore/issues/1229)
* ci: add workflow-autofix check (#1227) ([c0a2818](https://github.com/cnpm/cnpmcore/commit/c0a2818)), closes [#1227](https://github.com/cnpm/cnpmcore/issues/1227)

## <small>4.37.11 (2026-12-04)</small>

* fix: accept tokens containing hyphens in the Authorization header (#1221) ([5268758](https://github.com/cnpm/cnpmcore/commit/5268758)), closes [#1221](https://github.com/cnpm/cnpmcore/issues/1221) [#1144](https://github.com/cnpm/cnpmcore/issues/1144)
* fix(deps): update dependency tar to v8 [security] (#1223) ([ed8a6db](https://github.com/cnpm/cnpmcore/commit/ed8a6db)), closes [#1223](https://github.com/cnpm/cnpmcore/issues/1223)
* chore(deps): update actions/setup-node digest to 8fccf15 (#1222) ([b797ea8](https://github.com/cnpm/cnpmcore/commit/b797ea8)), closes [#1222](https://github.com/cnpm/cnpmcore/issues/1222)
* chore(deps): update node.js to v26.14.0 (#1219) ([e0344ac](https://github.com/cnpm/cnpmcore/commit/e0344ac)), closes [#1219](https://github.com/cnpm/cnpmcore/issues/1219)
* chore(deps): update zizmorcore/zizmor-action action to v0.9.0 (#1214) ([5ff5651](https://github.com/cnpm/cnpmcore/commit/5ff5651)), closes [#1214](https://github.com/cnpm/cnpmcore/issues/1214)
* chore(deps): update zizmorcore/zizmor-action action to v0.9.2 (#1216) ([fe3ff7d](https://github.com/cnpm/cnpmcore/commit/fe3ff7d)), closes [#1216](https://github.com/cnpm/cnpmcore/issues/1216)

## <small>4.37.10 (2026-11-20)</small>

* chore(deps): update docker/login-action action to v4.8.0 (#1198) ([d92f777](https://github.com/cnpm/cnpmcore/commit/d92f777)), closes [#1198](https://github.com/cnpm/cnpmcore/issues/1198)
* chore(deps): update node.js to v26.13.1 (#1207) ([02ed08a](https://github.com/cnpm/cnpmcore/commit/02ed08a)), closes [#1207](https://github.com/cnpm/cnpmcore/issues/1207)
* chore(deps): update npm to v12.2.3 (#1211) ([050e0ea](https://github.com/cnpm/cnpmcore/commit/050e0ea)), closes [#1211](https://github.com/cnpm/cnpmcore/issues/1211)
* chore(deps): update postgres docker tag to v19 (#1213) ([be8f2a3](https://github.com/cnpm/cnpmcore/commit/be8f2a3)), closes [#1213](https://github.com/cnpm/cnpmcore/issues/1213)
* chore(deps): update vite-plus related packages to v1.6.0 (#1202) ([cb0a9e9](https://github.com/cnpm/cnpmcore/commit/cb0a9e9)), closes [#1202](https://github.com/cnpm/cnpmcore/issues/1202)
* fix(deps): update dependency type-fest to v6 (#1208) ([26b7de2](https://github.com/cnpm/cnpmcore/commit/26b7de2)), closes [#1208](https://github.com/cnpm/cnpmcore/issues/1208)

## <small>4.37.9 (2026-11-09)</small>

* fix: contain upstream package extraction ([4ba73c2](https://github.com/cnpm/cnpmcore/commit/4ba73c2))
* Merge commit from fork ([ea8bc2e](https://github.com/cnpm/cnpmcore/commit/ea8bc2e))

## <small>4.37.8 (2026-11-07)</small>

* fix: enforce team authorization for equivalent package scopes ([66336df](https://github.com/cnpm/cnpmcore/commit/66336df))
* Merge commit from fork ([a9a38af](https://github.com/cnpm/cnpmcore/commit/a9a38af))

## <small>4.37.7 (2026-11-06)</small>

* fix: prevent publication aliases from granting ownership ([be91eca](https://github.com/cnpm/cnpmcore/commit/be91eca))
* Merge commit from fork ([bb8a38f](https://github.com/cnpm/cnpmcore/commit/bb8a38f))

## <small>4.37.6 (2026-11-05)</small>

* fix: reject inherited administrator names ([55c5e79](https://github.com/cnpm/cnpmcore/commit/55c5e79))
* Merge commit from fork ([a91b67d](https://github.com/cnpm/cnpmcore/commit/a91b67d))
* chore(deps): update docker/login-action action to v4.7.0 (#1192) ([3fa9d53](https://github.com/cnpm/cnpmcore/commit/3fa9d53)), closes [#1192](https://github.com/cnpm/cnpmcore/issues/1192)
* chore(deps): update node.js to v26 (#1193) ([0814fea](https://github.com/cnpm/cnpmcore/commit/0814fea)), closes [#1193](https://github.com/cnpm/cnpmcore/issues/1193)
* chore(deps): update npm to v12.2.2 (#1197) ([73f4bf0](https://github.com/cnpm/cnpmcore/commit/73f4bf0)), closes [#1197](https://github.com/cnpm/cnpmcore/issues/1197)
* chore(deps): update vite-plus related packages (#1195) ([31f9ee4](https://github.com/cnpm/cnpmcore/commit/31f9ee4)), closes [#1195](https://github.com/cnpm/cnpmcore/issues/1195)
* chore(deps): update zizmorcore/zizmor-action action to v0.8.1 (#1196) ([79a2987](https://github.com/cnpm/cnpmcore/commit/79a2987)), closes [#1196](https://github.com/cnpm/cnpmcore/issues/1196)

## <small>4.37.5 (2026-10-27)</small>

* fix: restore dist-tags queries for files (#1191) ([3dcf17d](https://github.com/cnpm/cnpmcore/commit/3dcf17d)), closes [#1191](https://github.com/cnpm/cnpmcore/issues/1191)
* chore: refresh Node.js runtimes in CI and container builds (#1187) ([676170a](https://github.com/cnpm/cnpmcore/commit/676170a)), closes [#1187](https://github.com/cnpm/cnpmcore/issues/1187)
* chore(deps): update node.js to v24.22.1 (#1185) ([1653c74](https://github.com/cnpm/cnpmcore/commit/1653c74)), closes [#1185](https://github.com/cnpm/cnpmcore/issues/1185)
* chore(deps): update npm to v12.2.1 (#1186) ([f631374](https://github.com/cnpm/cnpmcore/commit/f631374)), closes [#1186](https://github.com/cnpm/cnpmcore/issues/1186)
* chore(deps): update vite-plus related packages to v1.4.0 (#1188) ([3d64d64](https://github.com/cnpm/cnpmcore/commit/3d64d64)), closes [#1188](https://github.com/cnpm/cnpmcore/issues/1188)
* chore(deps): update zizmorcore/zizmor-action action to v0.8.0 (#1189) ([773d04d](https://github.com/cnpm/cnpmcore/commit/773d04d)), closes [#1189](https://github.com/cnpm/cnpmcore/issues/1189)
* docs: add npmmirror CDN cache clearing guide (#1181) ([4977fc7](https://github.com/cnpm/cnpmcore/commit/4977fc7)), closes [#1181](https://github.com/cnpm/cnpmcore/issues/1181)

## <small>4.37.4 (2026-10-18)</small>

* fix: require package maintainer for team package grant/revoke ([dc3a5f6](https://github.com/cnpm/cnpmcore/commit/dc3a5f6))
* Merge commit from fork ([bf6f4e7](https://github.com/cnpm/cnpmcore/commit/bf6f4e7))
* chore(deps): update vite-plus related packages (#1166) ([0c5fc4c](https://github.com/cnpm/cnpmcore/commit/0c5fc4c)), closes [#1166](https://github.com/cnpm/cnpmcore/issues/1166)
* chore(lint): enable e18e rules (#1168) ([abfffe6](https://github.com/cnpm/cnpmcore/commit/abfffe6)), closes [#1168](https://github.com/cnpm/cnpmcore/issues/1168)
* ci: enable zizmor security checks (#1167) ([ae0998f](https://github.com/cnpm/cnpmcore/commit/ae0998f)), closes [#1167](https://github.com/cnpm/cnpmcore/issues/1167)

## <small>4.37.3 (2026-10-15)</small>

* fix: omit registry credentials from API responses ([3959274](https://github.com/cnpm/cnpmcore/commit/3959274))
* Merge commit from fork ([0bf0052](https://github.com/cnpm/cnpmcore/commit/0bf0052))
* chore(deps): update dependency ioredis to v6 (#1117) ([a6d0d4a](https://github.com/cnpm/cnpmcore/commit/a6d0d4a)), closes [#1117](https://github.com/cnpm/cnpmcore/issues/1117)
* chore(deps): update node.js to v24.22.0 (#1165) ([48ffb26](https://github.com/cnpm/cnpmcore/commit/48ffb26)), closes [#1165](https://github.com/cnpm/cnpmcore/issues/1165)

## <small>4.37.2 (2026-10-14)</small>

* chore(deps): update vite-plus related packages (#1164) ([8c6fead](https://github.com/cnpm/cnpmcore/commit/8c6fead)), closes [#1164](https://github.com/cnpm/cnpmcore/issues/1164)
* perf(ci): parallelize setup, tests, and Docker checks (#1160) ([12915e0](https://github.com/cnpm/cnpmcore/commit/12915e0)), closes [#1160](https://github.com/cnpm/cnpmcore/issues/1160)

## <small>4.37.1 (2026-10-14)</small>

* fix(playwright): sync linux-arm64 chromium from builds/cft on chromium 153+ (#1163) ([73c65f8](https://github.com/cnpm/cnpmcore/commit/73c65f8)), closes [#1163](https://github.com/cnpm/cnpmcore/issues/1163)
* ci: run test-mysql57-s3-nfs against a local S3Mock instead of the remote bucket (#1161) ([269ca4c](https://github.com/cnpm/cnpmcore/commit/269ca4c)), closes [#1161](https://github.com/cnpm/cnpmcore/issues/1161) [#1152](https://github.com/cnpm/cnpmcore/issues/1152)

## 4.37.0 (2026-10-07)

* feat: upgrade Egg to 4.2.0 (#1159) ([4cf7fdf](https://github.com/cnpm/cnpmcore/commit/4cf7fdf)), closes [#1159](https://github.com/cnpm/cnpmcore/issues/1159)
* chore(deps): update vite-plus related packages (#1156) ([c114879](https://github.com/cnpm/cnpmcore/commit/c114879)), closes [#1156](https://github.com/cnpm/cnpmcore/issues/1156)

## <small>4.36.1 (2026-10-05)</small>

* fix: check HTTP readiness after daemon startup (#1154) ([84eae2a](https://github.com/cnpm/cnpmcore/commit/84eae2a)), closes [#1154](https://github.com/cnpm/cnpmcore/issues/1154)
* chore: upgrade Vite+ to 1.0.0-rc.0 (#1152) ([9dbac59](https://github.com/cnpm/cnpmcore/commit/9dbac59)), closes [#1152](https://github.com/cnpm/cnpmcore/issues/1152)
* chore(deps): update node.js to v24 (#1153) ([00f46fc](https://github.com/cnpm/cnpmcore/commit/00f46fc)), closes [#1153](https://github.com/cnpm/cnpmcore/issues/1153)
* chore(deps): update npm to v12.1.0 (#1151) ([0f1080b](https://github.com/cnpm/cnpmcore/commit/0f1080b)), closes [#1151](https://github.com/cnpm/cnpmcore/issues/1151)
* chore(deps): update npm to v12.2.0 (#1157) ([3912176](https://github.com/cnpm/cnpmcore/commit/3912176)), closes [#1157](https://github.com/cnpm/cnpmcore/issues/1157)
* chore(deps): upgrade Egg packages to beta.27 (#1148) ([2c4f7af](https://github.com/cnpm/cnpmcore/commit/2c4f7af)), closes [#1148](https://github.com/cnpm/cnpmcore/issues/1148)

## 4.36.0 (2026-09-19)

* feat(deps): update dependency @simplewebauthn/server to v14 (#1147) ([eac4919](https://github.com/cnpm/cnpmcore/commit/eac4919)), closes [#1147](https://github.com/cnpm/cnpmcore/issues/1147)
* chore(deps): update dependency @simplewebauthn/server to v13 [security] (#1141) ([b322d17](https://github.com/cnpm/cnpmcore/commit/b322d17)), closes [#1141](https://github.com/cnpm/cnpmcore/issues/1141)
* chore(deps): update vite-plus related packages to v0.3.1 (#1142) ([925d2e1](https://github.com/cnpm/cnpmcore/commit/925d2e1)), closes [#1142](https://github.com/cnpm/cnpmcore/issues/1142)
* chore(deps): update vite-plus related packages to v0.3.2 (#1143) ([f742cb1](https://github.com/cnpm/cnpmcore/commit/f742cb1)), closes [#1143](https://github.com/cnpm/cnpmcore/issues/1143)
* chore(deps): update vite-plus related packages to v0.3.3 (#1145) ([0c5a4b6](https://github.com/cnpm/cnpmcore/commit/0c5a4b6)), closes [#1145](https://github.com/cnpm/cnpmcore/issues/1145)

## <small>4.35.3 (2026-09-03)</small>

* fix(playwright): mirror WebKit for Ubuntu 26.04 (#1139) ([e6c63cd](https://github.com/cnpm/cnpmcore/commit/e6c63cd)), closes [#1139](https://github.com/cnpm/cnpmcore/issues/1139) [#1130](https://github.com/cnpm/cnpmcore/issues/1130)
* chore(deps): update vite-plus related packages (#1129) ([61daf8f](https://github.com/cnpm/cnpmcore/commit/61daf8f)), closes [#1129](https://github.com/cnpm/cnpmcore/issues/1129)

## <small>4.35.2 (2026-08-20)</small>

* fix: relay synced version removals (#1132) ([3ba20dc](https://github.com/cnpm/cnpmcore/commit/3ba20dc)), closes [#1132](https://github.com/cnpm/cnpmcore/issues/1132) [#1133](https://github.com/cnpm/cnpmcore/issues/1133)
* chore: remove leoric compatibility mock (#1137) ([481e6b4](https://github.com/cnpm/cnpmcore/commit/481e6b4)), closes [#1137](https://github.com/cnpm/cnpmcore/issues/1137) [cyjake/leoric#499](https://github.com/cyjake/leoric/issues/499)

## <small>4.35.1 (2026-08-20)</small>

* fix: separate tgz and unpacked package size limits (#1136) ([e4232f3](https://github.com/cnpm/cnpmcore/commit/e4232f3)), closes [#1136](https://github.com/cnpm/cnpmcore/issues/1136)

## 4.35.0 (2026-08-18)

* feat: build ES2022 artifacts (#1128) ([c0b81ef](https://github.com/cnpm/cnpmcore/commit/c0b81ef)), closes [#1128](https://github.com/cnpm/cnpmcore/issues/1128)
* chore(deps): update vite-plus related packages to v0.2.9 (#1122) ([8e48d0a](https://github.com/cnpm/cnpmcore/commit/8e48d0a)), closes [#1122](https://github.com/cnpm/cnpmcore/issues/1122)
* docs: guide security reports to GitHub advisories (#1127) ([b99bf2d](https://github.com/cnpm/cnpmcore/commit/b99bf2d)), closes [#1127](https://github.com/cnpm/cnpmcore/issues/1127)
* Merge commit from fork ([d98e316](https://github.com/cnpm/cnpmcore/commit/d98e316))

## <small>4.34.3 (2026-08-16)</small>

* fix(playwright): mirror browsers required by @playwright/cli (#1125) ([60ae121](https://github.com/cnpm/cnpmcore/commit/60ae121)), closes [#1125](https://github.com/cnpm/cnpmcore/issues/1125) [#1123](https://github.com/cnpm/cnpmcore/issues/1123)
* chore(deps): update vite-plus related packages to v0.2.8 (#1120) ([d8b68d9](https://github.com/cnpm/cnpmcore/commit/d8b68d9)), closes [#1120](https://github.com/cnpm/cnpmcore/issues/1120)

## <small>4.34.2 (2026-08-05)</small>

* fix: treat upstream 404 as package deleted when syncing (#1119) ([ae57494](https://github.com/cnpm/cnpmcore/commit/ae57494)), closes [#1119](https://github.com/cnpm/cnpmcore/issues/1119) [#739](https://github.com/cnpm/cnpmcore/issues/739) [#1115](https://github.com/cnpm/cnpmcore/issues/1115)
* chore: disable mysql docker updates in renovate (#1116) ([b25d672](https://github.com/cnpm/cnpmcore/commit/b25d672)), closes [#1116](https://github.com/cnpm/cnpmcore/issues/1116)
* chore(deps): update actions/setup-node action to v7 (#1110) ([1e55d2b](https://github.com/cnpm/cnpmcore/commit/1e55d2b)), closes [#1110](https://github.com/cnpm/cnpmcore/issues/1110)
* chore(deps): update dependency typescript to v7 (#1103) ([2c8df6d](https://github.com/cnpm/cnpmcore/commit/2c8df6d)), closes [#1103](https://github.com/cnpm/cnpmcore/issues/1103)
* chore(deps): update mcr.microsoft.com/devcontainers/typescript-node docker tag to v5 (#1098) ([ba36699](https://github.com/cnpm/cnpmcore/commit/ba36699)), closes [#1098](https://github.com/cnpm/cnpmcore/issues/1098)
* chore(deps): update npm to v11.18.0 (#1097) ([c29aad3](https://github.com/cnpm/cnpmcore/commit/c29aad3)), closes [#1097](https://github.com/cnpm/cnpmcore/issues/1097)
* chore(deps): update npm to v12 (#1104) ([33d87c3](https://github.com/cnpm/cnpmcore/commit/33d87c3)), closes [#1104](https://github.com/cnpm/cnpmcore/issues/1104)
* chore(deps): update npm to v12.0.2 (#1105) ([d8d4cd9](https://github.com/cnpm/cnpmcore/commit/d8d4cd9)), closes [#1105](https://github.com/cnpm/cnpmcore/issues/1105)
* chore(deps): update vite-plus related packages (#1101) ([7e4f92d](https://github.com/cnpm/cnpmcore/commit/7e4f92d)), closes [#1101](https://github.com/cnpm/cnpmcore/issues/1101)
* chore(deps): update vite-plus related packages to v0.2.2 (#1100) ([72961a4](https://github.com/cnpm/cnpmcore/commit/72961a4)), closes [#1100](https://github.com/cnpm/cnpmcore/issues/1100)
* chore(deps): update vite-plus related packages to v0.2.7 (#1113) ([8e93ae3](https://github.com/cnpm/cnpmcore/commit/8e93ae3)), closes [#1113](https://github.com/cnpm/cnpmcore/issues/1113)
* chore(docs): add swagger api docs. (#1118) ([e79483c](https://github.com/cnpm/cnpmcore/commit/e79483c)), closes [#1118](https://github.com/cnpm/cnpmcore/issues/1118)
* docs: update killa contact email (#1111) ([39c881b](https://github.com/cnpm/cnpmcore/commit/39c881b)), closes [#1111](https://github.com/cnpm/cnpmcore/issues/1111)

## <small>4.34.1 (2026-07-02)</small>

* fix(playwright): sync from cdn.playwright.dev instead of deprecated azureedge (#1099) ([13b8f4e](https://github.com/cnpm/cnpmcore/commit/13b8f4e)), closes [#1099](https://github.com/cnpm/cnpmcore/issues/1099)
* docs: add snapshot npm regression guide (#1096) ([ddef97e](https://github.com/cnpm/cnpmcore/commit/ddef97e)), closes [#1096](https://github.com/cnpm/cnpmcore/issues/1096)

## 4.34.0 (2026-06-23)

* feat: dependency isolation (buffer) zone + version-level block (#1057) (#1095) ([9158571](https://github.com/cnpm/cnpmcore/commit/9158571)), closes [#1057](https://github.com/cnpm/cnpmcore/issues/1057) [#1095](https://github.com/cnpm/cnpmcore/issues/1095) [#1057](https://github.com/cnpm/cnpmcore/issues/1057) [906/#909](https://github.com/cnpm/cnpmcore/issues/909)

## <small>4.33.2 (2026-06-18)</small>

* fix: make CacheAdapter lock token unique per acquisition (#1094) ([e8fea92](https://github.com/cnpm/cnpmcore/commit/e8fea92)), closes [#1094](https://github.com/cnpm/cnpmcore/issues/1094)
* chore: devcontainer with codespaces (#350) ([78a7135](https://github.com/cnpm/cnpmcore/commit/78a7135)), closes [#350](https://github.com/cnpm/cnpmcore/issues/350)
* chore: migrate toolchain to Vite+ (vp) (#1063) ([5f5bbab](https://github.com/cnpm/cnpmcore/commit/5f5bbab)), closes [#1063](https://github.com/cnpm/cnpmcore/issues/1063)
* chore(deps-dev): bump tmp from 0.2.5 to 0.2.7 (#1066) ([cae4f48](https://github.com/cnpm/cnpmcore/commit/cae4f48)), closes [#1066](https://github.com/cnpm/cnpmcore/issues/1066)
* chore(deps): update codecov/codecov-action action to v7 (#1084) ([e60509a](https://github.com/cnpm/cnpmcore/commit/e60509a)), closes [#1084](https://github.com/cnpm/cnpmcore/issues/1084)
* chore(deps): update dependency dayjs to v1.11.21 (#1064) ([da8b4e1](https://github.com/cnpm/cnpmcore/commit/da8b4e1)), closes [#1064](https://github.com/cnpm/cnpmcore/issues/1064)
* chore(deps): update dependency fast-xml-parser to v5.8.0 (#1068) ([e36f8d1](https://github.com/cnpm/cnpmcore/commit/e36f8d1)), closes [#1068](https://github.com/cnpm/cnpmcore/issues/1068)
* chore(deps): update dependency ioredis to v5.11.0 (#1069) ([6cf2c39](https://github.com/cnpm/cnpmcore/commit/6cf2c39)), closes [#1069](https://github.com/cnpm/cnpmcore/issues/1069)
* chore(deps): update dependency ioredis to v5.11.1 (#1078) ([45f951e](https://github.com/cnpm/cnpmcore/commit/45f951e)), closes [#1078](https://github.com/cnpm/cnpmcore/issues/1078)
* chore(deps): update dependency mysql2 to v3.22.4 (#1065) ([9333643](https://github.com/cnpm/cnpmcore/commit/9333643)), closes [#1065](https://github.com/cnpm/cnpmcore/issues/1065)
* chore(deps): update dependency mysql2 to v3.22.5 (#1083) ([76507a5](https://github.com/cnpm/cnpmcore/commit/76507a5)), closes [#1083](https://github.com/cnpm/cnpmcore/issues/1083)
* chore(deps): update dependency node-rsa to v2 (#1053) ([248d54e](https://github.com/cnpm/cnpmcore/commit/248d54e)), closes [#1053](https://github.com/cnpm/cnpmcore/issues/1053)
* chore(deps): update dependency npm-package-arg to v14 (#1044) ([84f86f6](https://github.com/cnpm/cnpmcore/commit/84f86f6)), closes [#1044](https://github.com/cnpm/cnpmcore/issues/1044)
* chore(deps): update dependency ssri to v14 (#1040) ([8fc3029](https://github.com/cnpm/cnpmcore/commit/8fc3029)), closes [#1040](https://github.com/cnpm/cnpmcore/issues/1040)
* chore(deps): update dependency tar to v7.5.16 (#1073) ([754d536](https://github.com/cnpm/cnpmcore/commit/754d536)), closes [#1073](https://github.com/cnpm/cnpmcore/issues/1073)
* chore(deps): update dependency type-fest to v5.7.0 (#1071) ([35b6f4c](https://github.com/cnpm/cnpmcore/commit/35b6f4c)), closes [#1071](https://github.com/cnpm/cnpmcore/issues/1071)
* chore(deps): update mcr.microsoft.com/devcontainers/typescript-node docker tag to v4 (#1070) ([632654b](https://github.com/cnpm/cnpmcore/commit/632654b)), closes [#1070](https://github.com/cnpm/cnpmcore/issues/1070)
* chore(deps): update npm to v11.17.0 (#1086) ([98d011d](https://github.com/cnpm/cnpmcore/commit/98d011d)), closes [#1086](https://github.com/cnpm/cnpmcore/issues/1086)
* chore(deps): update vite-plus related dependencies to v0.1.24 and group related renovate updates (#1 ([dcd3042](https://github.com/cnpm/cnpmcore/commit/dcd3042)), closes [#1075](https://github.com/cnpm/cnpmcore/issues/1075)
* chore(deps): upgrade vite-plus to 0.2.1 (#1093) ([c84941d](https://github.com/cnpm/cnpmcore/commit/c84941d)), closes [#1093](https://github.com/cnpm/cnpmcore/issues/1093)
* docs: add npmmirror.com usage policy and Aliyun sponsorship info (#1054) ([33cb404](https://github.com/cnpm/cnpmcore/commit/33cb404)), closes [#1054](https://github.com/cnpm/cnpmcore/issues/1054)

## <small>4.33.1 (2026-05-22)</small>

* fix(PlaywrightBinary): mirror builds/cft/{browserVersion}/ chromium paths (#1050) ([53d263e](https://github.com/cnpm/cnpmcore/commit/53d263e)), closes [#1050](https://github.com/cnpm/cnpmcore/issues/1050) [#1033](https://github.com/cnpm/cnpmcore/issues/1033)
* chore: use `taiki-e/checkout-action` in GitHub workflows (#1035) ([2dfb374](https://github.com/cnpm/cnpmcore/commit/2dfb374)), closes [#1035](https://github.com/cnpm/cnpmcore/issues/1035)
* chore(deps): update dependency lint-staged to v17 (#1038) ([aa8921e](https://github.com/cnpm/cnpmcore/commit/aa8921e)), closes [#1038](https://github.com/cnpm/cnpmcore/issues/1038)
* chore(deps): update dependency oxfmt to ^0.46.0 (#1029) ([be23340](https://github.com/cnpm/cnpmcore/commit/be23340)), closes [#1029](https://github.com/cnpm/cnpmcore/issues/1029)
* chore(deps): update dependency oxfmt to ^0.48.0 (#1037) ([52e90a7](https://github.com/cnpm/cnpmcore/commit/52e90a7)), closes [#1037](https://github.com/cnpm/cnpmcore/issues/1037)
* chore(deps): update dependency oxfmt to ^0.49.0 (#1042) ([4c14c20](https://github.com/cnpm/cnpmcore/commit/4c14c20)), closes [#1042](https://github.com/cnpm/cnpmcore/issues/1042)
* chore(deps): update dependency oxfmt to ^0.51.0 (#1043) ([03a169e](https://github.com/cnpm/cnpmcore/commit/03a169e)), closes [#1043](https://github.com/cnpm/cnpmcore/issues/1043)
* chore(deps): update dependency oxlint-tsgolint to ^0.21.0 (#1031) ([bef3825](https://github.com/cnpm/cnpmcore/commit/bef3825)), closes [#1031](https://github.com/cnpm/cnpmcore/issues/1031)
* chore(deps): update dependency oxlint-tsgolint to ^0.22.0 (#1036) ([6135e02](https://github.com/cnpm/cnpmcore/commit/6135e02)), closes [#1036](https://github.com/cnpm/cnpmcore/issues/1036)
* chore(deps): update dependency oxlint-tsgolint to ^0.23.0 (#1045) ([f2e685f](https://github.com/cnpm/cnpmcore/commit/f2e685f)), closes [#1045](https://github.com/cnpm/cnpmcore/issues/1045)
* chore(deps): update dependency validate-npm-package-name to v8 (#1041) ([f4d57d8](https://github.com/cnpm/cnpmcore/commit/f4d57d8)), closes [#1041](https://github.com/cnpm/cnpmcore/issues/1041)

## 4.33.0 (2026-04-14)

* feat: add @discordjs/opus and @matrix-org/matrix-sdk-crypto-nodejs binary (#1030) ([ff49e85](https://github.com/cnpm/cnpmcore/commit/ff49e85)), closes [#1030](https://github.com/cnpm/cnpmcore/issues/1030)

## <small>4.32.1 (2026-04-08)</small>

* fix(EdgedriverBinary): generate per-platform URLs, drop dead listing API (#1026) ([b85f1cd](https://github.com/cnpm/cnpmcore/commit/b85f1cd)), closes [#1026](https://github.com/cnpm/cnpmcore/issues/1026)

## 4.32.0 (2026-04-08)

* feat: add team member role for team-level permission control (#1023) ([d2fd3c5](https://github.com/cnpm/cnpmcore/commit/d2fd3c5)), closes [#1023](https://github.com/cnpm/cnpmcore/issues/1023) [#1021](https://github.com/cnpm/cnpmcore/issues/1021)
* chore(deps): update dependency oxfmt to ^0.44.0 (#1025) ([2d5df34](https://github.com/cnpm/cnpmcore/commit/2d5df34)), closes [#1025](https://github.com/cnpm/cnpmcore/issues/1025)
* chore(deps): update dependency oxlint-tsgolint to ^0.20.0 (#1024) ([407d659](https://github.com/cnpm/cnpmcore/commit/407d659)), closes [#1024](https://github.com/cnpm/cnpmcore/issues/1024)

## 4.31.0 (2026-04-02)

* feat: skip oversized versions during sync instead of failing the entire task (#1022) ([b17983e](https://github.com/cnpm/cnpmcore/commit/b17983e)), closes [#1022](https://github.com/cnpm/cnpmcore/issues/1022)
* chore(deps): update codecov/codecov-action action to v6 (#1017) ([68dfba6](https://github.com/cnpm/cnpmcore/commit/68dfba6)), closes [#1017](https://github.com/cnpm/cnpmcore/issues/1017)
* chore(deps): update dependency oxfmt to ^0.43.0 (#1020) ([a833241](https://github.com/cnpm/cnpmcore/commit/a833241)), closes [#1020](https://github.com/cnpm/cnpmcore/issues/1020)
* chore(deps): update dependency oxlint-tsgolint to ^0.19.0 (#1011) ([7d1a6b9](https://github.com/cnpm/cnpmcore/commit/7d1a6b9)), closes [#1011](https://github.com/cnpm/cnpmcore/issues/1011)
* chore(deps): update dependency typescript to v6 (#1015) ([50b74b3](https://github.com/cnpm/cnpmcore/commit/50b74b3)), closes [#1015](https://github.com/cnpm/cnpmcore/issues/1015)

## 4.30.0 (2026-04-01)

* feat: add lark-cli binary mirror support (#1019) ([f675552](https://github.com/cnpm/cnpmcore/commit/f675552)), closes [#1019](https://github.com/cnpm/cnpmcore/issues/1019)

## 4.29.0 (2026-04-01)

* feat: Org/Team permission model with private package support (#1018) ([1729848](https://github.com/cnpm/cnpmcore/commit/1729848)), closes [#1018](https://github.com/cnpm/cnpmcore/issues/1018) [#1005](https://github.com/cnpm/cnpmcore/issues/1005) [#1006](https://github.com/cnpm/cnpmcore/issues/1006) [#1008](https://github.com/cnpm/cnpmcore/issues/1008) [#1013](https://github.com/cnpm/cnpmcore/issues/1013) [#1014](https://github.com/cnpm/cnpmcore/issues/1014)

## <small>4.28.4 (2026-03-15)</small>

* fix: isolate CLI test fixtures for parallel test execution (#1010) ([e522887](https://github.com/cnpm/cnpmcore/commit/e522887)), closes [#1010](https://github.com/cnpm/cnpmcore/issues/1010)

## <small>4.28.3 (2026-03-14)</small>

* fix: reset static downloadCounters between tests (#1009) ([c33fa95](https://github.com/cnpm/cnpmcore/commit/c33fa95)), closes [#1009](https://github.com/cnpm/cnpmcore/issues/1009)
* chore(deps): update dependency oxfmt to ^0.37.0 (#1003) ([5026443](https://github.com/cnpm/cnpmcore/commit/5026443)), closes [#1003](https://github.com/cnpm/cnpmcore/issues/1003)
* chore(deps): update docker/metadata-action action to v6 (#1001) ([7c69dbf](https://github.com/cnpm/cnpmcore/commit/7c69dbf)), closes [#1001](https://github.com/cnpm/cnpmcore/issues/1001)

## <small>4.28.2 (2026-03-10)</small>

* fix: latest range (#954) ([91909e2](https://github.com/cnpm/cnpmcore/commit/91909e2)), closes [#954](https://github.com/cnpm/cnpmcore/issues/954)
* chore(deps): update dependency oxlint-tsgolint to ^0.16.0 (#996) ([b5d993b](https://github.com/cnpm/cnpmcore/commit/b5d993b)), closes [#996](https://github.com/cnpm/cnpmcore/issues/996)
* chore(deps): update docker/build-push-action action to v7 (#1000) ([1b7fcca](https://github.com/cnpm/cnpmcore/commit/1b7fcca)), closes [#1000](https://github.com/cnpm/cnpmcore/issues/1000)
* chore(deps): update docker/login-action action to v4 (#997) ([bcfb34e](https://github.com/cnpm/cnpmcore/commit/bcfb34e)), closes [#997](https://github.com/cnpm/cnpmcore/issues/997)
* chore(deps): update docker/setup-buildx-action action to v4 (#999) ([d2f578a](https://github.com/cnpm/cnpmcore/commit/d2f578a)), closes [#999](https://github.com/cnpm/cnpmcore/issues/999)
* chore(deps): update docker/setup-qemu-action action to v4 (#998) ([ed5f6dc](https://github.com/cnpm/cnpmcore/commit/ed5f6dc)), closes [#998](https://github.com/cnpm/cnpmcore/issues/998)

## <small>4.28.1 (2026-03-03)</small>

* fix: reuse force parameter to check all versions for deprecated metadata in packument sync (#995) ([2f8430b](https://github.com/cnpm/cnpmcore/commit/2f8430b)), closes [#995](https://github.com/cnpm/cnpmcore/issues/995) [cnpm/cnpmcore#994](https://github.com/cnpm/cnpmcore/issues/994)

## 4.28.0 (2026-03-03)

* feat: add package/limit/offset query filters to list hooks API (#989) ([28a82b4](https://github.com/cnpm/cnpmcore/commit/28a82b4)), closes [#989](https://github.com/cnpm/cnpmcore/issues/989) [#518](https://github.com/cnpm/cnpmcore/issues/518)

## 4.27.0 (2026-03-02)

* chore(deps): update dependency oxfmt to ^0.36.0 (#968) ([ac56daa](https://github.com/cnpm/cnpmcore/commit/ac56daa)), closes [#968](https://github.com/cnpm/cnpmcore/issues/968)
* feat: use ioredis-mock in tests for faster CI (#987) ([2e60538](https://github.com/cnpm/cnpmcore/commit/2e60538)), closes [#987](https://github.com/cnpm/cnpmcore/issues/987) [#206](https://github.com/cnpm/cnpmcore/issues/206)

## 4.26.0 (2026-03-01)

* feat: implement npm-compatible download counts API (#986) ([de5f074](https://github.com/cnpm/cnpmcore/commit/de5f074)), closes [#986](https://github.com/cnpm/cnpmcore/issues/986) [#516](https://github.com/cnpm/cnpmcore/issues/516) [#516](https://github.com/cnpm/cnpmcore/issues/516)

## <small>4.25.1 (2026-03-01)</small>

* fix: update NwjsBinary to use Cloudflare R2 S3 API for sub-directory listing (#985) ([04ee636](https://github.com/cnpm/cnpmcore/commit/04ee636)), closes [#985](https://github.com/cnpm/cnpmcore/issues/985) [#891](https://github.com/cnpm/cnpmcore/issues/891) [#891](https://github.com/cnpm/cnpmcore/issues/891)

## 4.25.0 (2026-03-01)

* feat: filter deprecated and newly published packages from search results (#984) ([434ebac](https://github.com/cnpm/cnpmcore/commit/434ebac)), closes [#984](https://github.com/cnpm/cnpmcore/issues/984) [#858](https://github.com/cnpm/cnpmcore/issues/858)
* test: add unit tests for ErrorUtil, PaddingSemVer, and isDuplicateKeyError (#983) ([a29a686](https://github.com/cnpm/cnpmcore/commit/a29a686)), closes [#983](https://github.com/cnpm/cnpmcore/issues/983)

## 4.24.0 (2026-02-28)

* feat: reduce docker image size with multi-stage build (#982) ([199aa0e](https://github.com/cnpm/cnpmcore/commit/199aa0e)), closes [#982](https://github.com/cnpm/cnpmcore/issues/982) [#887](https://github.com/cnpm/cnpmcore/issues/887)

## <small>4.23.1 (2026-02-28)</small>

* perf: optimize test database cleanup for faster CI (#981) ([e77620a](https://github.com/cnpm/cnpmcore/commit/e77620a)), closes [#981](https://github.com/cnpm/cnpmcore/issues/981)

## 4.23.0 (2026-02-28)

* feat: add X-Integrity response header for unpkg raw files (#978) ([9c7a11f](https://github.com/cnpm/cnpmcore/commit/9c7a11f)), closes [#978](https://github.com/cnpm/cnpmcore/issues/978) [#634](https://github.com/cnpm/cnpmcore/issues/634)
* chore(deps): update dependency @types/tar to v7 (#971) ([beb61d9](https://github.com/cnpm/cnpmcore/commit/beb61d9)), closes [#971](https://github.com/cnpm/cnpmcore/issues/971) [#8203](https://github.com/cnpm/cnpmcore/issues/8203)
* chore(deps): update dependency oxlint-tsgolint to ^0.15.0 (#969) ([d6a7c46](https://github.com/cnpm/cnpmcore/commit/d6a7c46)), closes [#969](https://github.com/cnpm/cnpmcore/issues/969)

## <small>4.22.1 (2026-02-28)</small>

* fix: use Mozilla product-details JSON API for Firefox version listing (#975) ([1427efe](https://github.com/cnpm/cnpmcore/commit/1427efe)), closes [#975](https://github.com/cnpm/cnpmcore/issues/975) [cnpm/cnpmcore#964](https://github.com/cnpm/cnpmcore/issues/964)
* chore: upgrade oxfmt to ^0.35.0 (#980) ([32ae4b7](https://github.com/cnpm/cnpmcore/commit/32ae4b7)), closes [#980](https://github.com/cnpm/cnpmcore/issues/980)
* chore(deps): update actions/attest-build-provenance action to v4 (#976) ([6fa5e03](https://github.com/cnpm/cnpmcore/commit/6fa5e03)), closes [#976](https://github.com/cnpm/cnpmcore/issues/976)

## 4.22.0 (2026-02-28)

* feat: add isolated-vm to binary sync list (#977) ([567c7c0](https://github.com/cnpm/cnpmcore/commit/567c7c0)), closes [#977](https://github.com/cnpm/cnpmcore/issues/977)
* test: migrate to vitest with parallel test execution (#979) ([1126718](https://github.com/cnpm/cnpmcore/commit/1126718)), closes [#979](https://github.com/cnpm/cnpmcore/issues/979)
* chore(deps): update dependency oxfmt to ^0.28.0 (#966) ([aca7a0d](https://github.com/cnpm/cnpmcore/commit/aca7a0d)), closes [#966](https://github.com/cnpm/cnpmcore/issues/966)
* chore(deps): update dependency oxlint-tsgolint to ^0.14.2 (#973) ([2f5942f](https://github.com/cnpm/cnpmcore/commit/2f5942f)), closes [#973](https://github.com/cnpm/cnpmcore/issues/973)

## <small>4.21.1 (2026-02-05)</small>

* fix: handle OIDC-published packages with empty maintainers by falling back to _npmUser (#967) ([00c0bdf](https://github.com/cnpm/cnpmcore/commit/00c0bdf)), closes [#967](https://github.com/cnpm/cnpmcore/issues/967)
* chore(deps): update dependency oxfmt to ^0.27.0 (#963) ([1e78081](https://github.com/cnpm/cnpmcore/commit/1e78081)), closes [#963](https://github.com/cnpm/cnpmcore/issues/963)
* Fix: Revert SHASUMS256.txt to use GitHub URL (#962) ([79c8e40](https://github.com/cnpm/cnpmcore/commit/79c8e40)), closes [#962](https://github.com/cnpm/cnpmcore/issues/962) [hi#level](https://github.com/hi/issues/level)

## 4.21.0 (2026-01-16)

* feat: Enhance ElectronBinary to support Windows platform directories (#961) ([fbbda8a](https://github.com/cnpm/cnpmcore/commit/fbbda8a)), closes [#961](https://github.com/cnpm/cnpmcore/issues/961) [hi#level](https://github.com/hi/issues/level)
* chore(deps): update dependency oxfmt to ^0.24.0 (#958) ([854b4c4](https://github.com/cnpm/cnpmcore/commit/854b4c4)), closes [#958](https://github.com/cnpm/cnpmcore/issues/958)
* chore(deps): update dependency oxlint-tsgolint to ^0.11.0 (#957) ([efdac42](https://github.com/cnpm/cnpmcore/commit/efdac42)), closes [#957](https://github.com/cnpm/cnpmcore/issues/957)

## 4.20.0 (2026-01-08)

* feat: Include headers file in Electron binary version directory (#955) ([1a4da92](https://github.com/cnpm/cnpmcore/commit/1a4da92)), closes [#955](https://github.com/cnpm/cnpmcore/issues/955) [hi#level](https://github.com/hi/issues/level)
* chore(ci): utoo (#953) ([e5ec277](https://github.com/cnpm/cnpmcore/commit/e5ec277)), closes [#953](https://github.com/cnpm/cnpmcore/issues/953)
* chore(deps): update dependency oxfmt to ^0.23.0 (#952) ([524512b](https://github.com/cnpm/cnpmcore/commit/524512b)), closes [#952](https://github.com/cnpm/cnpmcore/issues/952)

## 4.19.0 (2026-01-05)

* feat: Add Cross-Origin-Resource-Policy header to unpkg endpoints (#951) ([c2f6f31](https://github.com/cnpm/cnpmcore/commit/c2f6f31)), closes [#951](https://github.com/cnpm/cnpmcore/issues/951) [cnpm/cnpmcore#950](https://github.com/cnpm/cnpmcore/issues/950)
* chore(deps): update dependency oxfmt to ^0.21.0 (#948) ([6868960](https://github.com/cnpm/cnpmcore/commit/6868960)), closes [#948](https://github.com/cnpm/cnpmcore/issues/948)

## <small>4.18.1 (2025-12-22)</small>

* chore: replace @node-rs/crc32 with Node.js stdlib zlib.crc32 (#938) ([8a1b79f](https://github.com/cnpm/cnpmcore/commit/8a1b79f)), closes [#938](https://github.com/cnpm/cnpmcore/issues/938) [cnpm/cnpmcore#937](https://github.com/cnpm/cnpmcore/issues/937)
* chore(deps): update dependency oxfmt to ^0.20.0 (#944) ([e6f9208](https://github.com/cnpm/cnpmcore/commit/e6f9208)), closes [#944](https://github.com/cnpm/cnpmcore/issues/944)
* chore(deps): update dependency oxlint-tsgolint to ^0.10.0 (#939) ([6f07c76](https://github.com/cnpm/cnpmcore/commit/6f07c76)), closes [#939](https://github.com/cnpm/cnpmcore/issues/939)
* chore(deps): update oxfmt and remove prettier (#923) ([9ab9d2a](https://github.com/cnpm/cnpmcore/commit/9ab9d2a)), closes [#923](https://github.com/cnpm/cnpmcore/issues/923)
* fix: should refresh package manifests to dists to avoid missing versions (#946) ([7d345b8](https://github.com/cnpm/cnpmcore/commit/7d345b8)), closes [#946](https://github.com/cnpm/cnpmcore/issues/946) [hi#level](https://github.com/hi/issues/level)

## 4.18.0 (2025-12-18)

* feat: show upstream sync error (#936) ([33443ee](https://github.com/cnpm/cnpmcore/commit/33443ee)), closes [#936](https://github.com/cnpm/cnpmcore/issues/936) [hi#level](https://github.com/hi/issues/level)

## <small>4.17.1 (2025-12-16)</small>

* fix: show unpkg-white-list version on sync log (#934) ([0f4aeff](https://github.com/cnpm/cnpmcore/commit/0f4aeff)), closes [#934](https://github.com/cnpm/cnpmcore/issues/934) [hi#level](https://github.com/hi/issues/level)
* chore(deps): update dependency oxlint-tsgolint to ^0.9.0 (#930) ([ba37c25](https://github.com/cnpm/cnpmcore/commit/ba37c25)), closes [#930](https://github.com/cnpm/cnpmcore/issues/930)

## 4.17.0 (2025-12-13)

* feat: support block sync packages (#929) ([4cc30fe](https://github.com/cnpm/cnpmcore/commit/4cc30fe)), closes [#929](https://github.com/cnpm/cnpmcore/issues/929) [hi#level](https://github.com/hi/issues/level)

## <small>4.16.2 (2025-12-13)</small>

* fix: fallback to unpackedSize to limit tgz size (#928) ([30e99ab](https://github.com/cnpm/cnpmcore/commit/30e99ab)), closes [#928](https://github.com/cnpm/cnpmcore/issues/928) [hi#level](https://github.com/hi/issues/level)

## <small>4.16.1 (2025-12-13)</small>

* fix: support allow large check from scopes level (#927) ([ab98ddc](https://github.com/cnpm/cnpmcore/commit/ab98ddc)), closes [#927](https://github.com/cnpm/cnpmcore/issues/927) [hi#level](https://github.com/hi/issues/level)

## 4.16.0 (2025-12-13)

* feat: limit tgz file size through configuration (#926) ([a631fad](https://github.com/cnpm/cnpmcore/commit/a631fad)), closes [#926](https://github.com/cnpm/cnpmcore/issues/926) [hi#level](https://github.com/hi/issues/level)
* chore: test on Node.js v20 (#925) ([deb3748](https://github.com/cnpm/cnpmcore/commit/deb3748)), closes [#925](https://github.com/cnpm/cnpmcore/issues/925) [hi#level](https://github.com/hi/issues/level)

## 4.15.0 (2025-12-10)

* feat: enable skipCloneValue on leoric (#924) ([c04bcbd](https://github.com/cnpm/cnpmcore/commit/c04bcbd)), closes [#924](https://github.com/cnpm/cnpmcore/issues/924) [hi#throughput](https://github.com/hi/issues/throughput)
* feat(deps): restore official tar package (#922) ([7ea05ce](https://github.com/cnpm/cnpmcore/commit/7ea05ce)), closes [#922](https://github.com/cnpm/cnpmcore/issues/922) [cnpm/cnpmcore#921](https://github.com/cnpm/cnpmcore/issues/921)

## 4.14.0 (2025-12-07)

* feat: avoids Bone constructor overhead for each row (#919) ([f8eedd8](https://github.com/cnpm/cnpmcore/commit/f8eedd8)), closes [#919](https://github.com/cnpm/cnpmcore/issues/919) [hi#level](https://github.com/hi/issues/level)
* chore(benchmark): add CPU profiler analysis tools (#917) ([5ef2c67](https://github.com/cnpm/cnpmcore/commit/5ef2c67)), closes [#917](https://github.com/cnpm/cnpmcore/issues/917)

## <small>4.13.3 (2025-12-06)</small>

* fix: zero copy to create a new Buffer (#916) ([683ee1d](https://github.com/cnpm/cnpmcore/commit/683ee1d)), closes [#916](https://github.com/cnpm/cnpmcore/issues/916) [hi#level](https://github.com/hi/issues/level)
* chore(deps): update mime-types to v3 (#899) ([0a5c90c](https://github.com/cnpm/cnpmcore/commit/0a5c90c)), closes [#899](https://github.com/cnpm/cnpmcore/issues/899) [#865](https://github.com/cnpm/cnpmcore/issues/865)
* chore(deps): upgrade base-x to v5 (#897) ([d3e4fae](https://github.com/cnpm/cnpmcore/commit/d3e4fae)), closes [#897](https://github.com/cnpm/cnpmcore/issues/897) [#864](https://github.com/cnpm/cnpmcore/issues/864)

## <small>4.13.2 (2025-12-06)</small>

* fix: enable show package cache (#915) ([dc20401](https://github.com/cnpm/cnpmcore/commit/dc20401)), closes [#915](https://github.com/cnpm/cnpmcore/issues/915) [hi#level](https://github.com/hi/issues/level)

## <small>4.13.1 (2025-12-06)</small>

* fix: auto sync _npmUser field (#912) ([cd57073](https://github.com/cnpm/cnpmcore/commit/cd57073)), closes [#912](https://github.com/cnpm/cnpmcore/issues/912) [hi#level](https://github.com/hi/issues/level)
* refactor: use JSONBuilder to reduce JavaScript GC (#905) ([461c66a](https://github.com/cnpm/cnpmcore/commit/461c66a)), closes [#905](https://github.com/cnpm/cnpmcore/issues/905) [hi#level](https://github.com/hi/issues/level)
* chore: remove mocha overrides (#895) ([5957276](https://github.com/cnpm/cnpmcore/commit/5957276)), closes [#895](https://github.com/cnpm/cnpmcore/issues/895) [hi#level](https://github.com/hi/issues/level)
* chore: use oxfmt (#896) ([8d6a718](https://github.com/cnpm/cnpmcore/commit/8d6a718)), closes [#896](https://github.com/cnpm/cnpmcore/issues/896)
* chore(deps): update dependency oxfmt to ^0.16.0 (#902) ([f3c33ba](https://github.com/cnpm/cnpmcore/commit/f3c33ba)), closes [#902](https://github.com/cnpm/cnpmcore/issues/902)
* chore(deps): update dependency p-map to v7 (#868) ([e1ea970](https://github.com/cnpm/cnpmcore/commit/e1ea970)), closes [#868](https://github.com/cnpm/cnpmcore/issues/868)
* chore(deps): upgrade ua-parser-js to v2 (#898) ([44b80a9](https://github.com/cnpm/cnpmcore/commit/44b80a9)), closes [#898](https://github.com/cnpm/cnpmcore/issues/898) [#872](https://github.com/cnpm/cnpmcore/issues/872)

## 4.13.0 (2025-11-29)

* feat: use packument to parse full manifest json (#894) ([b70a9af](https://github.com/cnpm/cnpmcore/commit/b70a9af)), closes [#894](https://github.com/cnpm/cnpmcore/issues/894) [hi#level](https://github.com/hi/issues/level)
* chore(deps): update actions/checkout action to v6 (#890) ([c5caee6](https://github.com/cnpm/cnpmcore/commit/c5caee6)), closes [#890](https://github.com/cnpm/cnpmcore/issues/890)
* chore(deps): update dependency oxlint-tsgolint to ^0.8.0 (#889) ([fd63422](https://github.com/cnpm/cnpmcore/commit/fd63422)), closes [#889](https://github.com/cnpm/cnpmcore/issues/889)

## 4.12.0 (2025-11-18)

* feat: add builds/driver for playwright (#884) ([93034bf](https://github.com/cnpm/cnpmcore/commit/93034bf)), closes [#884](https://github.com/cnpm/cnpmcore/issues/884) [#883](https://github.com/cnpm/cnpmcore/issues/883)
* feat: add ffmpeg-builds binary mirror (#879) ([d7de1cd](https://github.com/cnpm/cnpmcore/commit/d7de1cd)), closes [#879](https://github.com/cnpm/cnpmcore/issues/879)
* feat: try to avoid recalculating integrity (#880) ([4859ce8](https://github.com/cnpm/cnpmcore/commit/4859ce8)), closes [#880](https://github.com/cnpm/cnpmcore/issues/880)
* chore: add deployment test (#874) ([0d32146](https://github.com/cnpm/cnpmcore/commit/0d32146)), closes [#874](https://github.com/cnpm/cnpmcore/issues/874)
* chore: Configure Renovate (#845) ([f3f3584](https://github.com/cnpm/cnpmcore/commit/f3f3584)), closes [#845](https://github.com/cnpm/cnpmcore/issues/845)
* chore(deps): update actions/attest-build-provenance action to v3 (#847) ([957f43d](https://github.com/cnpm/cnpmcore/commit/957f43d)), closes [#847](https://github.com/cnpm/cnpmcore/issues/847)
* chore(deps): update actions/checkout action to v5 (#849) ([e8a3ee5](https://github.com/cnpm/cnpmcore/commit/e8a3ee5)), closes [#849](https://github.com/cnpm/cnpmcore/issues/849)
* chore(deps): update actions/first-interaction action to v3 (#850) ([35a7be3](https://github.com/cnpm/cnpmcore/commit/35a7be3)), closes [#850](https://github.com/cnpm/cnpmcore/issues/850)
* chore(deps): update actions/setup-node action to v6 (#851) ([3671c52](https://github.com/cnpm/cnpmcore/commit/3671c52)), closes [#851](https://github.com/cnpm/cnpmcore/issues/851)
* chore(deps): update dependency lint-staged to v16 (#853) ([e1848c7](https://github.com/cnpm/cnpmcore/commit/e1848c7)), closes [#853](https://github.com/cnpm/cnpmcore/issues/853)
* chore(deps): update dependency mocha to v11.7.4 (#846) ([4213bd8](https://github.com/cnpm/cnpmcore/commit/4213bd8)), closes [#846](https://github.com/cnpm/cnpmcore/issues/846)
* chore(deps): update dependency oxlint-tsgolint to ^0.3.0 (#863) ([0c987a7](https://github.com/cnpm/cnpmcore/commit/0c987a7)), closes [#863](https://github.com/cnpm/cnpmcore/issues/863)
* chore(deps): update dependency oxlint-tsgolint to ^0.5.0 (#875) ([95543b1](https://github.com/cnpm/cnpmcore/commit/95543b1)), closes [#875](https://github.com/cnpm/cnpmcore/issues/875)
* chore(deps): update dependency oxlint-tsgolint to ^0.7.0 (#885) ([06a3ae1](https://github.com/cnpm/cnpmcore/commit/06a3ae1)), closes [#885](https://github.com/cnpm/cnpmcore/issues/885)
* chore(deps): update dependency type-fest to v5 [skip ci] (#871) ([01385f4](https://github.com/cnpm/cnpmcore/commit/01385f4)), closes [#871](https://github.com/cnpm/cnpmcore/issues/871)
* fix(deps): update dependency npm-package-arg to v13 (#866) ([c3059c7](https://github.com/cnpm/cnpmcore/commit/c3059c7)), closes [#866](https://github.com/cnpm/cnpmcore/issues/866)
* fix(deps): update dependency read-env-value to v2 (#869) ([098c75a](https://github.com/cnpm/cnpmcore/commit/098c75a)), closes [#869](https://github.com/cnpm/cnpmcore/issues/869)
* fix(deps): update dependency ssri to v13 (#870) ([0f11e77](https://github.com/cnpm/cnpmcore/commit/0f11e77)), closes [#870](https://github.com/cnpm/cnpmcore/issues/870)
* fix(deps): update dependency validate-npm-package-name to v7 [skip ci] (#873) ([6c29f08](https://github.com/cnpm/cnpmcore/commit/6c29f08)), closes [#873](https://github.com/cnpm/cnpmcore/issues/873)
* refactor: use all in one egg v4 (#855) ([89f1250](https://github.com/cnpm/cnpmcore/commit/89f1250)), closes [#855](https://github.com/cnpm/cnpmcore/issues/855)

## <small>4.11.1 (2025-10-22)</small>

* fix: improve TypeScript type definitions across codebase (#844) ([e5162f2](https://github.com/cnpm/cnpmcore/commit/e5162f2)), closes [#844](https://github.com/cnpm/cnpmcore/issues/844)

## 4.11.0 (2025-10-15)

* feat: perpage config (#843) ([3e1dbd8](https://github.com/cnpm/cnpmcore/commit/3e1dbd8)), closes [#843](https://github.com/cnpm/cnpmcore/issues/843)

## 4.10.0 (2025-10-15)

* feat: Add time field to abbreviated metadata for pnpm time-based resolution (#834) ([2e51399](https://github.com/cnpm/cnpmcore/commit/2e51399)), closes [#834](https://github.com/cnpm/cnpmcore/issues/834)
* feat: mirror microsoft/ripgrep-prebuilt binary (#842) ([606c983](https://github.com/cnpm/cnpmcore/commit/606c983)), closes [#842](https://github.com/cnpm/cnpmcore/issues/842) [cnpm/cnpmcore#841](https://github.com/cnpm/cnpmcore/issues/841)
* docs: Add comprehensive internal API documentation for direct HTTP requests (#832) ([5b1da74](https://github.com/cnpm/cnpmcore/commit/5b1da74)), closes [#832](https://github.com/cnpm/cnpmcore/issues/832) [#709](https://github.com/cnpm/cnpmcore/issues/709)
* docs: Enhance Copilot instructions with DDD architecture [skip ci] (#838) ([cb93141](https://github.com/cnpm/cnpmcore/commit/cb93141)), closes [#838](https://github.com/cnpm/cnpmcore/issues/838) [cnpm/cnpmcore#837](https://github.com/cnpm/cnpmcore/issues/837)
* test: enable test shard (#839) ([324511d](https://github.com/cnpm/cnpmcore/commit/324511d)), closes [#839](https://github.com/cnpm/cnpmcore/issues/839)
* refactor: use tegg and egg v4 beta (#836) ([c7df471](https://github.com/cnpm/cnpmcore/commit/c7df471)), closes [#836](https://github.com/cnpm/cnpmcore/issues/836)

## 4.9.0 (2025-09-12)

* feat: add Firefox binary mirroring support for Puppeteer with version filtering and comprehensive te ([17b1b81](https://github.com/cnpm/cnpmcore/commit/17b1b81)), closes [#828](https://github.com/cnpm/cnpmcore/issues/828) [#826](https://github.com/cnpm/cnpmcore/issues/826)
* chore: Add comprehensive GitHub Copilot instructions with validated commands and timing expectations ([bb0bdef](https://github.com/cnpm/cnpmcore/commit/bb0bdef)), closes [#830](https://github.com/cnpm/cnpmcore/issues/830) [#829](https://github.com/cnpm/cnpmcore/issues/829)

## 4.8.0 (2025-09-08)

* chore: add permissions to release workflow ([8587d27](https://github.com/cnpm/cnpmcore/commit/8587d27))
* feat: new node binary date format (#827) ([13b2da0](https://github.com/cnpm/cnpmcore/commit/13b2da0)), closes [#827](https://github.com/cnpm/cnpmcore/issues/827)

## <small>4.7.6 (2025-08-08)</small>

* fix: use npm truster publisher (#825) ([0a5500b](https://github.com/cnpm/cnpmcore/commit/0a5500b)), closes [#825](https://github.com/cnpm/cnpmcore/issues/825)
* chore: update oxlint config to use @eggjs/oxlint-config (#824) ([f94531c](https://github.com/cnpm/cnpmcore/commit/f94531c)), closes [#824](https://github.com/cnpm/cnpmcore/issues/824)

## [4.7.5](https://github.com/cnpm/cnpmcore/compare/v4.7.4...v4.7.5) (2025-08-07)


### Bug Fixes

* use NPM description ([b23f3fe](https://github.com/cnpm/cnpmcore/commit/b23f3fe22e71df9a6347bc2b1338aab0a6160ed3))

## [4.7.4](https://github.com/cnpm/cnpmcore/compare/v4.7.3...v4.7.4) (2025-06-27)

### Bug Fixes

- remove descending ([#815](https://github.com/cnpm/cnpmcore/issues/815)) ([1001e1f](https://github.com/cnpm/cnpmcore/commit/1001e1ffa2013e36ac197a318ef7711ffda1128a))

## [4.7.3](https://github.com/cnpm/cnpmcore/compare/v4.7.2...v4.7.3) (2025-06-26)

### Bug Fixes

- latest version maybe not exists ([#814](https://github.com/cnpm/cnpmcore/issues/814)) ([bed4778](https://github.com/cnpm/cnpmcore/commit/bed4778cbca3797407be1af1cbd28d6e559ed09f))

## [4.7.2](https://github.com/cnpm/cnpmcore/compare/v4.7.1...v4.7.2) (2025-06-18)

### Bug Fixes

- npm stream descending ([#812](https://github.com/cnpm/cnpmcore/issues/812)) ([e932624](https://github.com/cnpm/cnpmcore/commit/e932624c6fbd8cb7aa075fa9656931f1b05d1492))

## [4.7.1](https://github.com/cnpm/cnpmcore/compare/v4.7.0...v4.7.1) (2025-06-10)

### Bug Fixes

- should change npm package version ([eaed6fe](https://github.com/cnpm/cnpmcore/commit/eaed6fe478e5e3d88c637b3ce5284a125bb8ad8f))

## [4.7.0](https://github.com/cnpm/cnpmcore/compare/v4.6.3...v4.7.0) (2025-06-10)

### Features

- add shouldNotMerge for task data for skip task merge ([#807](https://github.com/cnpm/cnpmcore/issues/807)) ([490dce3](https://github.com/cnpm/cnpmcore/commit/490dce3ad203975fabab7ff11041f988f4a5c5d8))

### Bug Fixes

- content type check ([#809](https://github.com/cnpm/cnpmcore/issues/809)) ([b8c7c06](https://github.com/cnpm/cnpmcore/commit/b8c7c065364cdad2600189b5e202b66c19ee3f16)), closes [#693](https://github.com/cnpm/cnpmcore/issues/693)
- order binary by date ([#808](https://github.com/cnpm/cnpmcore/issues/808)) ([12aa425](https://github.com/cnpm/cnpmcore/commit/12aa425c2627c3145bf4f6952f7ac5412d578d5f))

## [4.7.0](https://github.com/cnpm/cnpmcore/compare/v4.6.3...v4.7.0) (2025-06-09)

### Features

- add shouldNotMerge for task data for skip task merge ([#807](https://github.com/cnpm/cnpmcore/issues/807)) ([490dce3](https://github.com/cnpm/cnpmcore/commit/490dce3ad203975fabab7ff11041f988f4a5c5d8))

### Bug Fixes

- content type check ([#809](https://github.com/cnpm/cnpmcore/issues/809)) ([b8c7c06](https://github.com/cnpm/cnpmcore/commit/b8c7c065364cdad2600189b5e202b66c19ee3f16)), closes [#693](https://github.com/cnpm/cnpmcore/issues/693)
- order binary by date ([#808](https://github.com/cnpm/cnpmcore/issues/808)) ([12aa425](https://github.com/cnpm/cnpmcore/commit/12aa425c2627c3145bf4f6952f7ac5412d578d5f))

## [4.7.0](https://github.com/cnpm/cnpmcore/compare/v4.6.3...v4.7.0) (2025-05-31)

### Features

- add shouldNotMerge for task data for skip task merge ([#807](https://github.com/cnpm/cnpmcore/issues/807)) ([490dce3](https://github.com/cnpm/cnpmcore/commit/490dce3ad203975fabab7ff11041f988f4a5c5d8))

### Bug Fixes

- order binary by date ([#808](https://github.com/cnpm/cnpmcore/issues/808)) ([12aa425](https://github.com/cnpm/cnpmcore/commit/12aa425c2627c3145bf4f6952f7ac5412d578d5f))

## [4.7.0](https://github.com/cnpm/cnpmcore/compare/v4.6.3...v4.7.0) (2025-05-31)

### Features

- add shouldNotMerge for task data for skip task merge ([#807](https://github.com/cnpm/cnpmcore/issues/807)) ([490dce3](https://github.com/cnpm/cnpmcore/commit/490dce3ad203975fabab7ff11041f988f4a5c5d8))

## [4.6.3](https://github.com/cnpm/cnpmcore/compare/v4.6.2...v4.6.3) (2025-05-29)

### Bug Fixes

- set puppeteer loop only once ([#805](https://github.com/cnpm/cnpmcore/issues/805)) ([54e3335](https://github.com/cnpm/cnpmcore/commit/54e3335abde7f4b021f0d315613f861b2a7b09ce))

## [4.6.2](https://github.com/cnpm/cnpmcore/compare/v4.6.1...v4.6.2) (2025-05-29)

### Bug Fixes

- only set lastSyncTime if lastData.lastSyncTime is undefined ([#804](https://github.com/cnpm/cnpmcore/issues/804)) ([1239dc9](https://github.com/cnpm/cnpmcore/commit/1239dc9f49ff1ae0c584abf6c5f79b35573866ae))

## [4.6.1](https://github.com/cnpm/cnpmcore/compare/v4.6.0...v4.6.1) (2025-05-29)

### Bug Fixes

- lastSyncTime is string should not stringify again ([#803](https://github.com/cnpm/cnpmcore/issues/803)) ([f6f5314](https://github.com/cnpm/cnpmcore/commit/f6f53149a1568d8f8eff02ec8586f6bc30b9951d))

## [4.6.0](https://github.com/cnpm/cnpmcore/compare/v4.5.3...v4.6.0) (2025-05-29)

### Features

- add since for api sync binary ([#802](https://github.com/cnpm/cnpmcore/issues/802)) ([297bd7a](https://github.com/cnpm/cnpmcore/commit/297bd7a745ad03cd541927e7fb7c772dd775046f))

## [4.5.3](https://github.com/cnpm/cnpmcore/compare/v4.5.2...v4.5.3) (2025-05-14)

### Bug Fixes

- use new changestream endpoint ([#800](https://github.com/cnpm/cnpmcore/issues/800)) ([2d8bad3](https://github.com/cnpm/cnpmcore/commit/2d8bad3ca23df603e55f2e2b9f7802e0f653fbe0))

## [4.5.2](https://github.com/cnpm/cnpmcore/compare/v4.5.1...v4.5.2) (2025-04-17)

### Bug Fixes

- init release ([#795](https://github.com/cnpm/cnpmcore/issues/795)) ([3203c64](https://github.com/cnpm/cnpmcore/commit/3203c64c48ae217731b6409a240a04f01ee57b27)), closes [/github.com/cnpm/cnpm/issues/459#issue-2998106947](https://github.com/cnpm//github.com/cnpm/cnpm/issues/459/issues/issue-2998106947)

## [4.5.1](https://github.com/cnpm/cnpmcore/compare/v4.5.0...v4.5.1) (2025-04-15)

### Bug Fixes

- disable information_schema.tables count ([#794](https://github.com/cnpm/cnpmcore/issues/794)) ([0a6eab3](https://github.com/cnpm/cnpmcore/commit/0a6eab325e3b3a29e0ad54c7d8b51cdff1206e33))

## [4.5.0](https://github.com/cnpm/cnpmcore/compare/v4.4.0...v4.5.0) (2025-04-11)

### Features

- use npm new replication api ([#792](https://github.com/cnpm/cnpmcore/issues/792)) ([de97428](https://github.com/cnpm/cnpmcore/commit/de97428ffdb914626ddacec31c3dadf523c3f551))

## [4.4.0](https://github.com/cnpm/cnpmcore/compare/v4.3.1...v4.4.0) (2025-04-09)

### Features

- add onnxruntime binary mirror ([#790](https://github.com/cnpm/cnpmcore/issues/790)) ([f4f09c2](https://github.com/cnpm/cnpmcore/commit/f4f09c2d6611781e5ddb396e9cda3e916549a741))

## [4.3.1](https://github.com/cnpm/cnpmcore/compare/v4.3.0...v4.3.1) (2025-04-08)

### Bug Fixes

- execute SyncBinaryTask should with data ([#788](https://github.com/cnpm/cnpmcore/issues/788)) ([af3672e](https://github.com/cnpm/cnpmcore/commit/af3672ebdba51f55c3fc1a8b1fa7f4be232b8b04))

## [4.3.0](https://github.com/cnpm/cnpmcore/compare/v4.2.0...v4.3.0) (2025-04-07)

### Features

- mirror astral-sh/python-build-standalone ([#787](https://github.com/cnpm/cnpmcore/issues/787)) ([58a1a9c](https://github.com/cnpm/cnpmcore/commit/58a1a9c2af49d7be15f4cb8c54ad65bb68b8de09))

## [4.2.0](https://github.com/cnpm/cnpmcore/compare/v4.1.6...v4.2.0) (2025-04-03)

### Features

- **sql:** add gmt_create for binaries index idx_category_parent_gmt_create ([#786](https://github.com/cnpm/cnpmcore/issues/786)) ([080035f](https://github.com/cnpm/cnpmcore/commit/080035f7bce47ddf894870dee3db0a9060ec2ebc))

## [4.1.6](https://github.com/cnpm/cnpmcore/compare/v4.1.5...v4.1.6) (2025-04-02)

### Bug Fixes

- iterator chromium bucket to get all versions ([#785](https://github.com/cnpm/cnpmcore/issues/785)) ([facb26d](https://github.com/cnpm/cnpmcore/commit/facb26d192f73a8f92632e999a3c62b1b9204e50))

## [4.1.5](https://github.com/cnpm/cnpmcore/compare/v4.1.4...v4.1.5) (2025-03-27)

### Bug Fixes

- 🐛 oss config assert ([#780](https://github.com/cnpm/cnpmcore/issues/780)) ([5c132b8](https://github.com/cnpm/cnpmcore/commit/5c132b882b209e57b5a7f919997e84bb1593d8dd)), closes [#779](https://github.com/cnpm/cnpmcore/issues/779)

## [4.1.4](https://github.com/cnpm/cnpmcore/compare/v4.1.3...v4.1.4) (2025-03-16)

### Bug Fixes

- use tegg beta ([#776](https://github.com/cnpm/cnpmcore/issues/776)) ([dd5ee4f](https://github.com/cnpm/cnpmcore/commit/dd5ee4ff3022f08e35aad224bc3ed547bddd17b3))

## [4.1.3](https://github.com/cnpm/cnpmcore/compare/v4.1.2...v4.1.3) (2025-03-16)

### Performance Improvements

- refactor AsyncTimer advice to Singleton ([#775](https://github.com/cnpm/cnpmcore/issues/775)) ([884ff50](https://github.com/cnpm/cnpmcore/commit/884ff50a2f4c85de8de26789b00351936b296dcb))

## [4.1.2](https://github.com/cnpm/cnpmcore/compare/v4.1.1...v4.1.2) (2025-03-14)

### Bug Fixes

- use tsconfig.json for tsc ([#773](https://github.com/cnpm/cnpmcore/issues/773)) ([acb988b](https://github.com/cnpm/cnpmcore/commit/acb988b553d672fb3701db04c1747ee7e6c354a3))

## [4.1.1](https://github.com/cnpm/cnpmcore/compare/v4.1.0...v4.1.1) (2025-03-11)

### Bug Fixes

- don't block tgz ([#770](https://github.com/cnpm/cnpmcore/issues/770)) ([b92354d](https://github.com/cnpm/cnpmcore/commit/b92354d28055eff5204013be3543cfeb595fd5c9))

## [4.1.0](https://github.com/cnpm/cnpmcore/compare/v4.0.3...v4.1.0) (2025-03-09)

### Features

- remove codeql-analysis.yml ([3f3751b](https://github.com/cnpm/cnpmcore/commit/3f3751b2d5f124a8d057cbe07fab105c1b856134))
- use tegg v4 ([#769](https://github.com/cnpm/cnpmcore/issues/769)) ([7938919](https://github.com/cnpm/cnpmcore/commit/7938919d81ab1508c4e2a0c4521bb9e121bfd13d))

## [4.0.2](https://github.com/cnpm/cnpmcore/compare/v4.0.1...v4.0.2) (2025-02-10)

- should return default value when env is empty string ([#759](https://github.com/cnpm/cnpmcore/issues/759)) ([b6c781e](https://github.com/cnpm/cnpmcore/commit/b6c781ec250150a689a9d04080ebca716f0840dd))

## [4.0.1](https://github.com/cnpm/cnpmcore/compare/v4.0.0...v4.0.1) (2025-02-09)

### Bug Fixes

- remove npm-cli-login for ssri security ([#754](https://github.com/cnpm/cnpmcore/issues/754)) ([d18981e](https://github.com/cnpm/cnpmcore/commit/d18981e658902dab54297cc5cc4798a6a9e1c84f))

## [4.0.0](https://github.com/cnpm/cnpmcore/compare/v3.74.0...v4.0.0) (2025-02-09)

### ⚠ BREAKING CHANGES

- only support egg >= 4.0.0

the first app on egg v4

https://github.com/eggjs/egg/issues/3644

### Features

- use egg v4 ([#747](https://github.com/cnpm/cnpmcore/issues/747)) ([4427a4f](https://github.com/cnpm/cnpmcore/commit/4427a4fca58e3d1aca4c27f817798f3820db89b9))

## [3.75.1](https://github.com/cnpm/cnpmcore/compare/v3.75.0...v3.75.1) (2025-03-09)

### Bug Fixes

- only get packageId from database ([#768](https://github.com/cnpm/cnpmcore/issues/768)) ([bc068d1](https://github.com/cnpm/cnpmcore/commit/bc068d165c029e312d940e0d39216d8789a80015))

## [3.75.0](https://github.com/cnpm/cnpmcore/compare/v3.74.2...v3.75.0) (2025-03-09)

### Features

- mirror node-pty-prebuilt-multiarch ([#767](https://github.com/cnpm/cnpmcore/issues/767)) ([cbefb5c](https://github.com/cnpm/cnpmcore/commit/cbefb5c6d07ddb885e81b7854ccc9a6ef9df4327))

## [3.74.2](https://github.com/cnpm/cnpmcore/compare/v3.74.1...v3.74.2) (2025-02-27)

### Bug Fixes

- block tgz ([#763](https://github.com/cnpm/cnpmcore/issues/763)) ([3054577](https://github.com/cnpm/cnpmcore/commit/305457777e96b81570b2750cce92a8e36ddbf0b8))

## [3.74.1](https://github.com/cnpm/cnpmcore/compare/v3.74.0...v3.74.1) (2025-02-10)

### Bug Fixes

- should return default value when env is empty string ([#758](https://github.com/cnpm/cnpmcore/issues/758)) ([e72e396](https://github.com/cnpm/cnpmcore/commit/e72e396e3c52945489a632550e216e33b3af7b5a))

## [3.74.0](https://github.com/cnpm/cnpmcore/compare/v3.73.1...v3.74.0) (2025-02-09)

### Features

- allow to set sourceRegistry by CNPMCORE_CONFIG_SOURCE_REGISTRY ([#753](https://github.com/cnpm/cnpmcore/issues/753)) ([9f4f1f1](https://github.com/cnpm/cnpmcore/commit/9f4f1f1e28f001bc575dc85fc56058d2126a14e6))

## [3.73.1](https://github.com/cnpm/cnpmcore/compare/v3.73.0...v3.73.1) (2025-02-08)

### Bug Fixes

- webauth no need to validate hostname on cli request ([#752](https://github.com/cnpm/cnpmcore/issues/752)) ([f1fc249](https://github.com/cnpm/cnpmcore/commit/f1fc2492b63bc36f69d3fefc9aeee81f9b00cd0f))

## [3.73.0](https://github.com/cnpm/cnpmcore/compare/v3.72.1...v3.73.0) (2025-02-07)

### Features

- update playwright DOWNLOAD_PATHS ([#751](https://github.com/cnpm/cnpmcore/issues/751)) ([1850c8b](https://github.com/cnpm/cnpmcore/commit/1850c8b2d4c442c3526341711dafe9d6c3c0d3c4))

## [3.72.1](https://github.com/cnpm/cnpmcore/compare/v3.72.0...v3.72.1) (2025-02-07)

### Bug Fixes

- chromium-headless-shell should under the chromium dir ([#749](https://github.com/cnpm/cnpmcore/issues/749)) ([a580b05](https://github.com/cnpm/cnpmcore/commit/a580b05004e28855c2d7c3b7a52e05d46c6349a5))

## [3.72.0](https://github.com/cnpm/cnpmcore/compare/v3.71.3...v3.72.0) (2025-02-07)

### Features

- **mirror:** add chromium-headless-shell ([#748](https://github.com/cnpm/cnpmcore/issues/748)) ([3a3aa81](https://github.com/cnpm/cnpmcore/commit/3a3aa818a3d5aed964a06f1624c98e0e3e90410a)), closes [#742](https://github.com/cnpm/cnpmcore/issues/742)

## [3.71.3](https://github.com/cnpm/cnpmcore/compare/v3.71.2...v3.71.3) (2024-12-23)

### Bug Fixes

- incorrect request headers in proxy mode and deleted unparsable cached data ([#719](https://github.com/cnpm/cnpmcore/issues/719)) ([2780c53](https://github.com/cnpm/cnpmcore/commit/2780c532e113ed801fb5ae6f20bdca0a4bf10130))

## [3.71.2](https://github.com/cnpm/cnpmcore/compare/v3.71.1...v3.71.2) (2024-12-18)

### Bug Fixes

- **search:** author is `???` in result ([#741](https://github.com/cnpm/cnpmcore/issues/741)) ([acffb14](https://github.com/cnpm/cnpmcore/commit/acffb14ea096a64755c403f119a119d22543d590)), closes [/github.com/npm/cli/pull/7407/files#diff-4bc15933c685fc9a9ce8be0c13a2f067f5e2b3334bacd6664bdfa7ddc46aedb6L58](https://github.com/cnpm//github.com/npm/cli/pull/7407/files/issues/diff-4bc15933c685fc9a9ce8be0c13a2f067f5e2b3334bacd6664bdfa7ddc46aedb6L58) [/github.com/npm/cli/pull/7407/files#diff-4bc15933c685fc9a9ce8be0c13a2f067f5e2b3334bacd6664bdfa7ddc46aedb6R162](https://github.com/cnpm//github.com/npm/cli/pull/7407/files/issues/diff-4bc15933c685fc9a9ce8be0c13a2f067f5e2b3334bacd6664bdfa7ddc46aedb6R162)

## [3.71.1](https://github.com/cnpm/cnpmcore/compare/v3.71.0...v3.71.1) (2024-12-09)

### Bug Fixes

- ignore npm registry 404 status response on sync process ([#740](https://github.com/cnpm/cnpmcore/issues/740)) ([57226c5](https://github.com/cnpm/cnpmcore/commit/57226c57a64a978780ae4032235b4a9a216abb7f))

## [3.71.0](https://github.com/cnpm/cnpmcore/compare/v3.70.0...v3.71.0) (2024-11-30)

### Features

- sync chrome-for-testing json files ([#737](https://github.com/cnpm/cnpmcore/issues/737)) ([9bb12fd](https://github.com/cnpm/cnpmcore/commit/9bb12fde120f3ea071b38785a600f4c847e09359))

## [3.70.0](https://github.com/cnpm/cnpmcore/compare/v3.69.0...v3.70.0) (2024-11-30)

### Features

- support PostgreSQL ([#733](https://github.com/cnpm/cnpmcore/issues/733)) ([f240799](https://github.com/cnpm/cnpmcore/commit/f240799fa2089174940c1ad42142eaf9a891ad80))

## [3.69.0](https://github.com/cnpm/cnpmcore/compare/v3.68.0...v3.69.0) (2024-11-30)

### Features

- mirror deno ([#736](https://github.com/cnpm/cnpmcore/issues/736)) ([6de0876](https://github.com/cnpm/cnpmcore/commit/6de0876d35c9ae423b2b4c4a1b4fb9e52af730cd))

## [3.68.0](https://github.com/cnpm/cnpmcore/compare/v3.67.1...v3.68.0) (2024-11-30)

### Features

- enable allowH2 by default and require Node.js >= 18.20.0 ([#734](https://github.com/cnpm/cnpmcore/issues/734)) ([9b01383](https://github.com/cnpm/cnpmcore/commit/9b01383210c07fe943387d2cdccb87ee6f235ece))

## [3.67.1](https://github.com/cnpm/cnpmcore/compare/v3.67.0...v3.67.1) (2024-11-14)

### Bug Fixes

- adapter new html format on nodejs.org/dist ([#728](https://github.com/cnpm/cnpmcore/issues/728)) ([914b59c](https://github.com/cnpm/cnpmcore/commit/914b59c7efde9dac5aca5fc6b8ceef0f25a73040))

## [3.67.0](https://github.com/cnpm/cnpmcore/compare/v3.66.0...v3.67.0) (2024-11-09)

### Features

- say goodbye to alinode ([#726](https://github.com/cnpm/cnpmcore/issues/726)) ([99a5ef1](https://github.com/cnpm/cnpmcore/commit/99a5ef1715b0575007e83304000afe09b40b44d4))

## [3.66.0](https://github.com/cnpm/cnpmcore/compare/v3.65.0...v3.66.0) (2024-11-03)

### Features

- compatible verdaccio path style ([#723](https://github.com/cnpm/cnpmcore/issues/723)) ([7158e66](https://github.com/cnpm/cnpmcore/commit/7158e66c9f09af76144beff28aa1899510080f4b))

## [3.65.0](https://github.com/cnpm/cnpmcore/compare/v3.64.0...v3.65.0) (2024-10-26)

### Features

- strict validate deps ([#720](https://github.com/cnpm/cnpmcore/issues/720)) ([12650ac](https://github.com/cnpm/cnpmcore/commit/12650acf72bba3a7cf7d95e7746f08c6ae8bab84))

## [3.64.0](https://github.com/cnpm/cnpmcore/compare/v3.63.1...v3.64.0) (2024-10-18)

### Features

- mirror protobuf binary ([#717](https://github.com/cnpm/cnpmcore/issues/717)) ([d6f0e1d](https://github.com/cnpm/cnpmcore/commit/d6f0e1d866e737ec2e4b362c4d7bca8ea3762a36))

## [3.63.1](https://github.com/cnpm/cnpmcore/compare/v3.63.0...v3.63.1) (2024-10-13)

### Bug Fixes

- change skia-canvas to github release ([#715](https://github.com/cnpm/cnpmcore/issues/715)) ([99a8660](https://github.com/cnpm/cnpmcore/commit/99a86600db8252bd0ad06d79a3201d15396c270a))

## [3.63.0](https://github.com/cnpm/cnpmcore/compare/v3.62.2...v3.63.0) (2024-10-13)

### Features

- proxy mode [sql changed] ([#571](https://github.com/cnpm/cnpmcore/issues/571)) ([91aea0f](https://github.com/cnpm/cnpmcore/commit/91aea0f1068f533dce5c649a87c607871f8a224c))

## [3.62.2](https://github.com/cnpm/cnpmcore/compare/v3.62.1...v3.62.2) (2024-10-10)

### Bug Fixes

- dup clz name ([#711](https://github.com/cnpm/cnpmcore/issues/711)) ([f7c49e5](https://github.com/cnpm/cnpmcore/commit/f7c49e55fa34dee7c38b18677676100b49a91f15))

## [3.62.1](https://github.com/cnpm/cnpmcore/compare/v3.62.0...v3.62.1) (2024-09-25)

### Reverts

- Revert "feat: set allowH2 to true and require Node.js >= 18 (#705)" (#707) ([526b66a](https://github.com/cnpm/cnpmcore/commit/526b66a93c30c092d7e938b7b9e25d273282d5e3)), closes [#705](https://github.com/cnpm/cnpmcore/issues/705) [#707](https://github.com/cnpm/cnpmcore/issues/707)

## [3.62.0](https://github.com/cnpm/cnpmcore/compare/v3.61.6...v3.62.0) (2024-09-22)

### Features

- set allowH2 to true and require Node.js >= 18 ([#705](https://github.com/cnpm/cnpmcore/issues/705)) ([9a79940](https://github.com/cnpm/cnpmcore/commit/9a7994090b18df0847eb7552ceff273eab80dea9))

## [3.61.6](https://github.com/cnpm/cnpmcore/compare/v3.61.5...v3.61.6) (2024-07-11)

### Bug Fixes

- ignore hook when disable ([#702](https://github.com/cnpm/cnpmcore/issues/702)) ([bd49917](https://github.com/cnpm/cnpmcore/commit/bd49917b865689795b8d69a49b9ef954902cf95b))

## [3.61.5](https://github.com/cnpm/cnpmcore/compare/v3.61.4...v3.61.5) (2024-06-25)

### Bug Fixes

- auto remove blocked package on sync process ([#700](https://github.com/cnpm/cnpmcore/issues/700)) ([ca6ce4e](https://github.com/cnpm/cnpmcore/commit/ca6ce4e8605db226216bef394ac527a04c8b9ec4))

## [3.61.4](https://github.com/cnpm/cnpmcore/compare/v3.61.3...v3.61.4) (2024-06-14)

### Bug Fixes

- perf diff ([#699](https://github.com/cnpm/cnpmcore/issues/699)) ([753e519](https://github.com/cnpm/cnpmcore/commit/753e519f1719ed0e43bcf2dba1d6b4bf546ffd54)), closes [#698](https://github.com/cnpm/cnpmcore/issues/698)

## [3.61.3](https://github.com/cnpm/cnpmcore/compare/v3.61.2...v3.61.3) (2024-05-30)

### Bug Fixes

- force detect unpkg-white-list ([#695](https://github.com/cnpm/cnpmcore/issues/695)) ([9664504](https://github.com/cnpm/cnpmcore/commit/96645041519e88544c73ebc63c1da0a923aa2093))

## [3.61.2](https://github.com/cnpm/cnpmcore/compare/v3.61.1...v3.61.2) (2024-05-30)

### Bug Fixes

- support + wildcast ([#694](https://github.com/cnpm/cnpmcore/issues/694)) ([c8f5ee8](https://github.com/cnpm/cnpmcore/commit/c8f5ee82f14515e60cd1514f958676193f4cc056)), closes [#692](https://github.com/cnpm/cnpmcore/issues/692)

## [3.61.1](https://github.com/cnpm/cnpmcore/compare/v3.61.0...v3.61.1) (2024-05-30)

### Bug Fixes

- rc version should match `*` version ([#692](https://github.com/cnpm/cnpmcore/issues/692)) ([0b62238](https://github.com/cnpm/cnpmcore/commit/0b6223882e4fcba817343d5c5fc6d4ae41ce7641))

## [3.61.0](https://github.com/cnpm/cnpmcore/compare/v3.60.0...v3.61.0) (2024-05-25)

### Features

- sync missing acceptDependencies on abbreviated format ([#691](https://github.com/cnpm/cnpmcore/issues/691)) ([96648fd](https://github.com/cnpm/cnpmcore/commit/96648fddaf5b608dac6403b1955cff07934f2155))

## [3.60.0](https://github.com/cnpm/cnpmcore/compare/v3.59.1...v3.60.0) (2024-05-24)

### Features

- mirror homebrew-macos-cross-toolchains ([#690](https://github.com/cnpm/cnpmcore/issues/690)) ([a247065](https://github.com/cnpm/cnpmcore/commit/a2470650d5df9b0bf08bba0178ce5ebbb1d996ee))

## [3.59.1](https://github.com/cnpm/cnpmcore/compare/v3.59.0...v3.59.1) (2024-05-19)

### Bug Fixes

- files meta only return currrent files and sub directory ([#687](https://github.com/cnpm/cnpmcore/issues/687)) ([e442580](https://github.com/cnpm/cnpmcore/commit/e442580b81d3591649b03e43caef3a328f5414f8))

## [3.59.0](https://github.com/cnpm/cnpmcore/compare/v3.58.1...v3.59.0) (2024-05-18)

### Features

- add unpkg-white-list to detect sync unpkg files or not ([#686](https://github.com/cnpm/cnpmcore/issues/686)) ([0530116](https://github.com/cnpm/cnpmcore/commit/05301166a2aa1819429f10a60652e9b7b6eb93c6))

## [3.58.1](https://github.com/cnpm/cnpmcore/compare/v3.58.0...v3.58.1) (2024-05-17)

### Bug Fixes

- remove CVE-2023-46809 revert config ([#683](https://github.com/cnpm/cnpmcore/issues/683)) ([ff00e42](https://github.com/cnpm/cnpmcore/commit/ff00e426685207ce292a3c47170be2f3910ee304))

## [3.58.0](https://github.com/cnpm/cnpmcore/compare/v3.57.0...v3.58.0) (2024-05-16)

### Features

- support unpkg alias path access entry file [#674](https://github.com/cnpm/cnpmcore/issues/674) ([#675](https://github.com/cnpm/cnpmcore/issues/675)) ([a51891d](https://github.com/cnpm/cnpmcore/commit/a51891d3b9866aa12414005c52e6b8475b0f74ba))

## [3.57.0](https://github.com/cnpm/cnpmcore/compare/v3.56.2...v3.57.0) (2024-05-14)

### Features

- update playwright config ([#681](https://github.com/cnpm/cnpmcore/issues/681)) ([6bfbe35](https://github.com/cnpm/cnpmcore/commit/6bfbe35c657100c4450677b0d6d121fddc2fbfc9))

## [3.56.2](https://github.com/cnpm/cnpmcore/compare/v3.56.1...v3.56.2) (2024-05-14)

### Bug Fixes

- allow to disable sync unpkg files ([#679](https://github.com/cnpm/cnpmcore/issues/679)) ([101c9b3](https://github.com/cnpm/cnpmcore/commit/101c9b30b5e3c45b251e847a4bd562782fbd8152))

## [3.56.1](https://github.com/cnpm/cnpmcore/compare/v3.56.0...v3.56.1) (2024-05-14)

### Bug Fixes

- only set err.status on statusCode >= 200 ([#677](https://github.com/cnpm/cnpmcore/issues/677)) ([668eed2](https://github.com/cnpm/cnpmcore/commit/668eed2d50aa061343aa2b3fbd7ad3b46d574d0c))

## [3.56.0](https://github.com/cnpm/cnpmcore/compare/v3.55.1...v3.56.0) (2024-05-11)

### Features

- mirror edgewebdriver ([#676](https://github.com/cnpm/cnpmcore/issues/676)) ([21cbc18](https://github.com/cnpm/cnpmcore/commit/21cbc1849fd8be8f04ebf730b3b66e1f9f936c42))

## [3.55.1](https://github.com/cnpm/cnpmcore/compare/v3.55.0...v3.55.1) (2024-04-17)

### Bug Fixes

- add logs fro aggregate errors ([#672](https://github.com/cnpm/cnpmcore/issues/672)) ([c0f96d7](https://github.com/cnpm/cnpmcore/commit/c0f96d72e5ca0a4171528e298daa146257e1c5dc))

## [3.55.0](https://github.com/cnpm/cnpmcore/compare/v3.54.0...v3.55.0) (2024-04-15)

### Features

- use mysql2 ([#671](https://github.com/cnpm/cnpmcore/issues/671)) ([58d19b1](https://github.com/cnpm/cnpmcore/commit/58d19b17f037c5fc4684e04b18aee81aa102d07c))

## [3.54.0](https://github.com/cnpm/cnpmcore/compare/v3.53.4...v3.54.0) (2024-04-13)

### Features

- use mysql2@^3.9.4 ([#669](https://github.com/cnpm/cnpmcore/issues/669)) ([468f9e4](https://github.com/cnpm/cnpmcore/commit/468f9e4e36717ffb984be38199988beaa5ef4bb4))

### Bug Fixes

- remove unuse mysql2 deps ([#670](https://github.com/cnpm/cnpmcore/issues/670)) ([c71d185](https://github.com/cnpm/cnpmcore/commit/c71d185ee1bb5149fed12701453daf2b4df3420f))

## [3.53.4](https://github.com/cnpm/cnpmcore/compare/v3.53.3...v3.53.4) (2024-03-28)

### Bug Fixes

- sync cypress linux-arm64 binary ([#662](https://github.com/cnpm/cnpmcore/issues/662)) ([049b186](https://github.com/cnpm/cnpmcore/commit/049b186a0edd28744922e7e007d2813b352e7b18))

## [3.53.3](https://github.com/cnpm/cnpmcore/compare/v3.53.2...v3.53.3) (2024-02-23)

### Bug Fixes

- dont set empty string authorization header ([#654](https://github.com/cnpm/cnpmcore/issues/654)) ([64bb78c](https://github.com/cnpm/cnpmcore/commit/64bb78cf8a2c766b35a7072d033430d2ef38d492))

## [3.53.2](https://github.com/cnpm/cnpmcore/compare/v3.53.1...v3.53.2) (2024-02-23)

### Bug Fixes

- only set chrome-for-testing data timestamp after sync task finish ([#653](https://github.com/cnpm/cnpmcore/issues/653)) ([4bc0c9c](https://github.com/cnpm/cnpmcore/commit/4bc0c9ca59cc63a4698413f2c2c2ecb506e096fc))

## [3.53.1](https://github.com/cnpm/cnpmcore/compare/v3.53.0...v3.53.1) (2024-02-20)

### Bug Fixes

- fix breaking change about RSA_PKCS1_PADDING ([#650](https://github.com/cnpm/cnpmcore/issues/650)) ([a6737e6](https://github.com/cnpm/cnpmcore/commit/a6737e615066b10ca5a1894f4676581119b2ccdd))

## [3.53.0](https://github.com/cnpm/cnpmcore/compare/v3.52.0...v3.53.0) (2024-01-27)

### Features

- mirror bun ([#645](https://github.com/cnpm/cnpmcore/issues/645)) ([26d2ef2](https://github.com/cnpm/cnpmcore/commit/26d2ef212440f81388c5996ac73bf4bf4331f1ab))

## [3.52.0](https://github.com/cnpm/cnpmcore/compare/v3.51.1...v3.52.0) (2024-01-25)

### Features

- mirror pkg-fetch from yao-pkg/pkg-fetch ([#644](https://github.com/cnpm/cnpmcore/issues/644)) ([6e32679](https://github.com/cnpm/cnpmcore/commit/6e326790c4f63b43a214ff260d60f0afc9361a06))

## [3.51.1](https://github.com/cnpm/cnpmcore/compare/v3.51.0...v3.51.1) (2024-01-23)

### Bug Fixes

- hooks triggers ([#641](https://github.com/cnpm/cnpmcore/issues/641)) ([838eecf](https://github.com/cnpm/cnpmcore/commit/838eecff2d59e4f43587c1a1dad6523d4bb685c8))

## [3.51.0](https://github.com/cnpm/cnpmcore/compare/v3.50.0...v3.51.0) (2024-01-13)

### Features

- support GITHUB_TOKEN to increae github api request rate ([#639](https://github.com/cnpm/cnpmcore/issues/639)) ([0f7aa4a](https://github.com/cnpm/cnpmcore/commit/0f7aa4a50f8925f6b182c42b2f6849410d7ef71e))

## [3.50.0](https://github.com/cnpm/cnpmcore/compare/v3.49.5...v3.50.0) (2024-01-13)

### Features

- mirror ant-design-charts releases ([#638](https://github.com/cnpm/cnpmcore/issues/638)) ([ad86be3](https://github.com/cnpm/cnpmcore/commit/ad86be312ef22e4a203c0c31e02ef7359b21b79c))

## [3.49.5](https://github.com/cnpm/cnpmcore/compare/v3.49.4...v3.49.5) (2024-01-06)

### Bug Fixes

- read @prisma/engines-version from dependencies ([#633](https://github.com/cnpm/cnpmcore/issues/633)) ([a009668](https://github.com/cnpm/cnpmcore/commit/a0096685fc2513e63fdf90bf73d26e5b7b45bef7))

## [3.49.4](https://github.com/cnpm/cnpmcore/compare/v3.49.3...v3.49.4) (2024-01-06)

### Bug Fixes

- github file size limit increased to 250mb ([#632](https://github.com/cnpm/cnpmcore/issues/632)) ([d5bf9ce](https://github.com/cnpm/cnpmcore/commit/d5bf9ceb1bf5b4c67c43a77dfce300acc4674180))

## [3.49.3](https://github.com/cnpm/cnpmcore/compare/v3.49.2...v3.49.3) (2023-12-25)

### Bug Fixes

- unpkg lock ([#629](https://github.com/cnpm/cnpmcore/issues/629)) ([5a8a4eb](https://github.com/cnpm/cnpmcore/commit/5a8a4eb10c42c66dcbd1d3924457b3c43308231a))

## [3.49.2](https://github.com/cnpm/cnpmcore/compare/v3.49.1...v3.49.2) (2023-12-19)

### Bug Fixes

- ignore db query error default logger ([#626](https://github.com/cnpm/cnpmcore/issues/626)) ([6cc2f2d](https://github.com/cnpm/cnpmcore/commit/6cc2f2d8304d34ef4d195e8486a3d23456376cc5))
- should search default packages when text is empty ([#623](https://github.com/cnpm/cnpmcore/issues/623)) ([0c4a52d](https://github.com/cnpm/cnpmcore/commit/0c4a52d220e7206a767423be9deec249c58458b2))

## [3.49.2](https://github.com/cnpm/cnpmcore/compare/v3.49.1...v3.49.2) (2023-12-18)

### Bug Fixes

- should search default packages when text is empty ([#623](https://github.com/cnpm/cnpmcore/issues/623)) ([0c4a52d](https://github.com/cnpm/cnpmcore/commit/0c4a52d220e7206a767423be9deec249c58458b2))

## [3.49.1](https://github.com/cnpm/cnpmcore/compare/v3.49.0...v3.49.1) (2023-12-18)

### Bug Fixes

- use tar fork version to fix memory leak ([#625](https://github.com/cnpm/cnpmcore/issues/625)) ([6c519f7](https://github.com/cnpm/cnpmcore/commit/6c519f73ce453b40bd2f7c9b2bd92fd0a1f6836b))

## [3.49.0](https://github.com/cnpm/cnpmcore/compare/v3.48.4...v3.49.0) (2023-12-12)

### Features

- use egg-cors@3 ([#620](https://github.com/cnpm/cnpmcore/issues/620)) ([fcca3c3](https://github.com/cnpm/cnpmcore/commit/fcca3c30ce34efe870670659bac7e51993e31b02))

## [3.48.4](https://github.com/cnpm/cnpmcore/compare/v3.48.3...v3.48.4) (2023-12-07)

### Bug Fixes

- incorrect latest tag in strict specific version ([#610](https://github.com/cnpm/cnpmcore/issues/610)) ([acfd667](https://github.com/cnpm/cnpmcore/commit/acfd66748fee84f5a1fdf40755a96323cf4f15ef))

## [3.48.4](https://github.com/cnpm/cnpmcore/compare/v3.48.3...v3.48.4) (2023-11-28)

### Bug Fixes

- incorrect latest tag in strict specific version ([#610](https://github.com/cnpm/cnpmcore/issues/610)) ([acfd667](https://github.com/cnpm/cnpmcore/commit/acfd66748fee84f5a1fdf40755a96323cf4f15ef))

## [3.48.3](https://github.com/cnpm/cnpmcore/compare/v3.48.2...v3.48.3) (2023-11-06)

### Bug Fixes

- es query script score syntax fix and add error handler for 404 error ([#607](https://github.com/cnpm/cnpmcore/issues/607)) ([8e1f4ca](https://github.com/cnpm/cnpmcore/commit/8e1f4ca880c6ad09f766807e6a751b5ae960b550))

## [3.48.2](https://github.com/cnpm/cnpmcore/compare/v3.48.1...v3.48.2) (2023-11-03)

### Bug Fixes

- should set OPTIONS on access-control-allow-methods ([#608](https://github.com/cnpm/cnpmcore/issues/608)) ([0179ef3](https://github.com/cnpm/cnpmcore/commit/0179ef364a5bc6aac5eafafee7136bf61405ee43))

## [3.48.1](https://github.com/cnpm/cnpmcore/compare/v3.48.0...v3.48.1) (2023-11-03)

### Bug Fixes

- should set access-control-allow-origin and headers ([#606](https://github.com/cnpm/cnpmcore/issues/606)) ([18ef7f4](https://github.com/cnpm/cnpmcore/commit/18ef7f49affd2656cdba26fe21078f46ca1e0cc5))

## [3.48.0](https://github.com/cnpm/cnpmcore/compare/v3.47.2...v3.48.0) (2023-11-03)

### Features

- allow OPTIONS request on tgz downlaod url ([#605](https://github.com/cnpm/cnpmcore/issues/605)) ([5bedb25](https://github.com/cnpm/cnpmcore/commit/5bedb25f9dd29d684add0e1f4b827db0c8e0e818))

## [3.47.2](https://github.com/cnpm/cnpmcore/compare/v3.47.1...v3.47.2) (2023-10-28)

### Bug Fixes

- ignore BodyTimeoutError ([#603](https://github.com/cnpm/cnpmcore/issues/603)) ([cde4f03](https://github.com/cnpm/cnpmcore/commit/cde4f03c30dea074a32dc32f22f16c16c08fbe0d))

## [3.47.1](https://github.com/cnpm/cnpmcore/compare/v3.47.0...v3.47.1) (2023-10-26)

### Bug Fixes

- ignore HttpClientRequestTimeoutError on change stream worker ([#601](https://github.com/cnpm/cnpmcore/issues/601)) ([0791769](https://github.com/cnpm/cnpmcore/commit/079176926dd00c14cbf937d19a8e21dba8376a46))

## [3.47.0](https://github.com/cnpm/cnpmcore/compare/v3.46.0...v3.47.0) (2023-10-26)

### Features

- ignore network error to error log ([#600](https://github.com/cnpm/cnpmcore/issues/600)) ([22d401e](https://github.com/cnpm/cnpmcore/commit/22d401ee1f103a9702448d4749f0028a676eddc0))

## [3.46.0](https://github.com/cnpm/cnpmcore/compare/v3.45.1...v3.46.0) (2023-10-11)

### Features

- read remote auth token from database ([#595](https://github.com/cnpm/cnpmcore/issues/595)) ([707a1d3](https://github.com/cnpm/cnpmcore/commit/707a1d3809f14cc9a7d613a16f8bea4e5baa7127))

## [3.45.1](https://github.com/cnpm/cnpmcore/compare/v3.45.0...v3.45.1) (2023-10-07)

### Bug Fixes

- use oss-cnpm@5.0.1 ([#597](https://github.com/cnpm/cnpmcore/issues/597)) ([413ec56](https://github.com/cnpm/cnpmcore/commit/413ec5685ee54dd90fcfcd5cb59a9b732ec73d84))

## [3.44.0](https://github.com/cnpm/cnpmcore/compare/v3.43.5...v3.44.0) (2023-10-07)

### Features

- sync all crhome for test binaries ([#592](https://github.com/cnpm/cnpmcore/issues/592)) ([4596b21](https://github.com/cnpm/cnpmcore/commit/4596b2127119f7c3c31f5fbe786504a7972d62a9))
- use oss-client v2 ([#596](https://github.com/cnpm/cnpmcore/issues/596)) ([d24e3bd](https://github.com/cnpm/cnpmcore/commit/d24e3bd235fb73b1c145ff3b06dcc168d65b0f9f))

## [3.44.0](https://github.com/cnpm/cnpmcore/compare/v3.43.5...v3.44.0) (2023-09-19)

### Features

- sync all crhome for test binaries ([#592](https://github.com/cnpm/cnpmcore/issues/592)) ([4596b21](https://github.com/cnpm/cnpmcore/commit/4596b2127119f7c3c31f5fbe786504a7972d62a9))

## [3.43.5](https://github.com/cnpm/cnpmcore/compare/v3.43.4...v3.43.5) (2023-09-05)

### Bug Fixes

- the license may be an object ([#587](https://github.com/cnpm/cnpmcore/issues/587)) ([88b6afb](https://github.com/cnpm/cnpmcore/commit/88b6afb66e77c825d24189f904c448a9cbb86fab)), closes [/github.com/cnpm/cnpmcore/issues/585#issuecomment-1706009496](https://github.com/cnpm//github.com/cnpm/cnpmcore/issues/585/issues/issuecomment-1706009496)

## [3.43.4](https://github.com/cnpm/cnpmcore/compare/v3.43.3...v3.43.4) (2023-09-02)

### Bug Fixes

- add CDN cache header on search api ([#583](https://github.com/cnpm/cnpmcore/issues/583)) ([89f6b98](https://github.com/cnpm/cnpmcore/commit/89f6b989c18e714ddd8a1c81fc96778ac53214d7))

## [3.43.3](https://github.com/cnpm/cnpmcore/compare/v3.43.2...v3.43.3) (2023-09-01)

### Bug Fixes

- author display in cli ([#582](https://github.com/cnpm/cnpmcore/issues/582)) ([9b2dc41](https://github.com/cnpm/cnpmcore/commit/9b2dc4113485402d5475410e7e8fcd393a562054))

## [3.43.2](https://github.com/cnpm/cnpmcore/compare/v3.43.1...v3.43.2) (2023-09-01)

### Bug Fixes

- author info ([#581](https://github.com/cnpm/cnpmcore/issues/581)) ([6dd241d](https://github.com/cnpm/cnpmcore/commit/6dd241d6900bfcebab17aa7814f3c750994a337e))

## [3.43.1](https://github.com/cnpm/cnpmcore/compare/v3.43.0...v3.43.1) (2023-09-01)

### Bug Fixes

- use env.CNPMCORE_CONFIG_ENABLE_ES to enable ([#580](https://github.com/cnpm/cnpmcore/issues/580)) ([bcf67c4](https://github.com/cnpm/cnpmcore/commit/bcf67c4cea675793c4804d1892c4a12a2e25c0b8))

## [3.43.0](https://github.com/cnpm/cnpmcore/compare/v3.42.2...v3.43.0) (2023-09-01)

### Features

- support npm search command like npmio ([#513](https://github.com/cnpm/cnpmcore/issues/513)) ([7f85848](https://github.com/cnpm/cnpmcore/commit/7f858482f7c26457a37d4e99fb84bd4b9f0ca5da))

## [3.42.2](https://github.com/cnpm/cnpmcore/compare/v3.42.1...v3.42.2) (2023-08-31)

### Bug Fixes

- should use NodeNext on module and moduleResolution tsconfig ([#578](https://github.com/cnpm/cnpmcore/issues/578)) ([10d7a84](https://github.com/cnpm/cnpmcore/commit/10d7a8499e5f53663f087e132642018c77783948))

## [3.42.1](https://github.com/cnpm/cnpmcore/compare/v3.42.0...v3.42.1) (2023-08-23)

### Bug Fixes

- default latest tag ([#575](https://github.com/cnpm/cnpmcore/issues/575)) ([ffe8fa7](https://github.com/cnpm/cnpmcore/commit/ffe8fa7d190550d9ca340fe62b31397ff018f5d2)), closes [#574](https://github.com/cnpm/cnpmcore/issues/574)

## [3.42.0](https://github.com/cnpm/cnpmcore/compare/v3.41.0...v3.42.0) (2023-08-22)

### Features

- revalidate latest version ([#573](https://github.com/cnpm/cnpmcore/issues/573)) ([73b4383](https://github.com/cnpm/cnpmcore/commit/73b4383f5c0805c65abed9c5ac50758402321a53)), closes [#376](https://github.com/cnpm/cnpmcore/issues/376)

## [3.41.0](https://github.com/cnpm/cnpmcore/compare/v3.40.0...v3.41.0) (2023-08-17)

### Features

- improved readability of emoji in sync logs ([#572](https://github.com/cnpm/cnpmcore/issues/572)) ([0ac275a](https://github.com/cnpm/cnpmcore/commit/0ac275a348080822e26c66ede81f56c0d3ac94d2))

## [3.40.0](https://github.com/cnpm/cnpmcore/compare/v3.39.5...v3.40.0) (2023-08-08)

### Features

- signup on auth ([#567](https://github.com/cnpm/cnpmcore/issues/567)) ([c710600](https://github.com/cnpm/cnpmcore/commit/c7106008d9e5da1760919010899f7a0e24acd051))

## [3.39.5](https://github.com/cnpm/cnpmcore/compare/v3.39.4...v3.39.5) (2023-08-08)

### Bug Fixes

- noImplicitAny ts ([#568](https://github.com/cnpm/cnpmcore/issues/568)) ([1932bb9](https://github.com/cnpm/cnpmcore/commit/1932bb9713187bcd4d7e0b0dde410cb0118ab607))

## [3.39.4](https://github.com/cnpm/cnpmcore/compare/v3.39.3...v3.39.4) (2023-08-04)

### Bug Fixes

- publisher info ([#565](https://github.com/cnpm/cnpmcore/issues/565)) ([94bcc1a](https://github.com/cnpm/cnpmcore/commit/94bcc1a37ec621a292937b21699ee007c2994974))

## [3.39.3](https://github.com/cnpm/cnpmcore/compare/v3.39.2...v3.39.3) (2023-08-01)

### Bug Fixes

- don't log NotImplementedError to error log ([#563](https://github.com/cnpm/cnpmcore/issues/563)) ([bcf3547](https://github.com/cnpm/cnpmcore/commit/bcf3547ff2ee5830fc8cd61bd21b5629d73de316))

## [3.39.2](https://github.com/cnpm/cnpmcore/compare/v3.39.1...v3.39.2) (2023-07-29)

### Bug Fixes

- rename libpg-query to libpg-query-node ([#561](https://github.com/cnpm/cnpmcore/issues/561)) ([9483a46](https://github.com/cnpm/cnpmcore/commit/9483a460a395e34c68cb9273ec2e52add4ed1962))

## [3.39.1](https://github.com/cnpm/cnpmcore/compare/v3.39.0...v3.39.1) (2023-07-27)

### Bug Fixes

- body parser ignore ([#558](https://github.com/cnpm/cnpmcore/issues/558)) ([81d6455](https://github.com/cnpm/cnpmcore/commit/81d6455ff811b53618c622df74b1f04cf99af3e4))

## [3.39.0](https://github.com/cnpm/cnpmcore/compare/v3.38.2...v3.39.0) (2023-07-27)

### Features

- Sync libpg-query binary ([#557](https://github.com/cnpm/cnpmcore/issues/557)) ([8556b5f](https://github.com/cnpm/cnpmcore/commit/8556b5f92f3a6525dd6dde2661a24de9137122d4))

## [3.38.2](https://github.com/cnpm/cnpmcore/compare/v3.38.1...v3.38.2) (2023-07-21)

### Bug Fixes

- \_npmUser info in fullManifest ([#554](https://github.com/cnpm/cnpmcore/issues/554)) ([4455295](https://github.com/cnpm/cnpmcore/commit/44552959eb8052ac534cc60c1c2820962deed5b8)), closes [#553](https://github.com/cnpm/cnpmcore/issues/553)

## [3.38.1](https://github.com/cnpm/cnpmcore/compare/v3.38.0...v3.38.1) (2023-07-21)

### Bug Fixes

- publish lock ([#555](https://github.com/cnpm/cnpmcore/issues/555)) ([ec90ab8](https://github.com/cnpm/cnpmcore/commit/ec90ab85fa529a9666f7f3f03e54d063ddeebc0b))

## [3.38.0](https://github.com/cnpm/cnpmcore/compare/v3.37.1...v3.38.0) (2023-07-17)

### Features

- misc router ([#552](https://github.com/cnpm/cnpmcore/issues/552)) ([e9e3a7b](https://github.com/cnpm/cnpmcore/commit/e9e3a7b70f78a13dd7ded2795c62f4d6fcbbe431)), closes [#551](https://github.com/cnpm/cnpmcore/issues/551)

## [3.37.1](https://github.com/cnpm/cnpmcore/compare/v3.37.0...v3.37.1) (2023-07-13)

### Bug Fixes

- playwright bianry sync config ([#548](https://github.com/cnpm/cnpmcore/issues/548)) ([166e334](https://github.com/cnpm/cnpmcore/commit/166e3341f424fe514fd7c8c62d0530ac51ef6c12))

## [3.37.0](https://github.com/cnpm/cnpmcore/compare/v3.36.0...v3.37.0) (2023-07-12)

### Features

- add lastUsedAt for classic token ([#547](https://github.com/cnpm/cnpmcore/issues/547)) ([e061685](https://github.com/cnpm/cnpmcore/commit/e0616859ffd64f1f273b1dfff711f0d1796b9ec4))

## [3.36.0](https://github.com/cnpm/cnpmcore/compare/v3.35.1...v3.36.0) (2023-07-09)

### Features

- support strictValidateTarballPkg ([#546](https://github.com/cnpm/cnpmcore/issues/546)) ([dd3438f](https://github.com/cnpm/cnpmcore/commit/dd3438f470a87ee4f7be058345bbaaa914ea8b2e)), closes [#542](https://github.com/cnpm/cnpmcore/issues/542)

## [3.35.1](https://github.com/cnpm/cnpmcore/compare/v3.35.0...v3.35.1) (2023-06-29)

### Bug Fixes

- update source registry ([#537](https://github.com/cnpm/cnpmcore/issues/537)) ([ab2fde7](https://github.com/cnpm/cnpmcore/commit/ab2fde7c809720b1e9692ce2aaf383a9db64e957))

## [3.35.0](https://github.com/cnpm/cnpmcore/compare/v3.34.10...v3.35.0) (2023-06-28)

### Features

- adaptive username ([#536](https://github.com/cnpm/cnpmcore/issues/536)) ([dd69606](https://github.com/cnpm/cnpmcore/commit/dd696063652467f7ad1cc94d202f001cdb637906)), closes [/github.com/npm/cli/blob/latest/lib/commands/owner.js#L151](https://github.com/cnpm//github.com/npm/cli/blob/latest/lib/commands/owner.js/issues/L151)

## [3.34.10](https://github.com/cnpm/cnpmcore/compare/v3.34.9...v3.34.10) (2023-06-28)

### Bug Fixes

- only syncUpstream in default registry ([#535](https://github.com/cnpm/cnpmcore/issues/535)) ([bb5d993](https://github.com/cnpm/cnpmcore/commit/bb5d9930301426e300ba47d360ab4c92543ab05a))

## [3.34.9](https://github.com/cnpm/cnpmcore/compare/v3.34.8...v3.34.9) (2023-06-27)

### Bug Fixes

- console ([#534](https://github.com/cnpm/cnpmcore/issues/534)) ([4141003](https://github.com/cnpm/cnpmcore/commit/4141003e136c82a3a4e68db406b03b3242a1f1fd))

## [3.34.8](https://github.com/cnpm/cnpmcore/compare/v3.34.7...v3.34.8) (2023-06-27)

### Bug Fixes

- legacy pkg publish ([#533](https://github.com/cnpm/cnpmcore/issues/533)) ([20ffba8](https://github.com/cnpm/cnpmcore/commit/20ffba8d4115923ddbc9a5407db2110a3c684806))

## [3.34.7](https://github.com/cnpm/cnpmcore/compare/v3.34.6...v3.34.7) (2023-06-25)

### Bug Fixes

- sync self pkg ([#532](https://github.com/cnpm/cnpmcore/issues/532)) ([ada3e22](https://github.com/cnpm/cnpmcore/commit/ada3e220a11b6ee0b09b4630ccaf31e5918138c3))

## [3.34.6](https://github.com/cnpm/cnpmcore/compare/v3.34.5...v3.34.6) (2023-06-25)

### Bug Fixes

- only auto install s3-cnpmcore on Node.js 18+ ([#531](https://github.com/cnpm/cnpmcore/issues/531)) ([c9d9ce8](https://github.com/cnpm/cnpmcore/commit/c9d9ce8205b115a68a2b7b7184ec58b97721a152))

## [3.34.5](https://github.com/cnpm/cnpmcore/compare/v3.34.4...v3.34.5) (2023-06-21)

### Bug Fixes

- create sync task by 'GET /:fullname/-/:filenameWithVersion.tgz' ([#526](https://github.com/cnpm/cnpmcore/issues/526)) ([5ceaa6b](https://github.com/cnpm/cnpmcore/commit/5ceaa6b8dd43aee907e00ac979b55f02a08dba62))

## [3.34.4](https://github.com/cnpm/cnpmcore/compare/v3.34.3...v3.34.4) (2023-06-20)

### Bug Fixes

- avoid db query on sync mode all ([#527](https://github.com/cnpm/cnpmcore/issues/527)) ([49855d9](https://github.com/cnpm/cnpmcore/commit/49855d97e5dd08a747f6e999b7eef03362399634)), closes [/github.com/cnpm/cnpmcore/pull/522/files#r1234655574](https://github.com/cnpm//github.com/cnpm/cnpmcore/pull/522/files/issues/r1234655574)

## [3.34.3](https://github.com/cnpm/cnpmcore/compare/v3.34.2...v3.34.3) (2023-06-17)

### Bug Fixes

- merge docker ENV into one layer ([#523](https://github.com/cnpm/cnpmcore/issues/523)) ([eb91b83](https://github.com/cnpm/cnpmcore/commit/eb91b834c0edb65248073573840fc8c0511a0ce0))

## [3.34.2](https://github.com/cnpm/cnpmcore/compare/v3.34.1...v3.34.2) (2023-06-17)

### Bug Fixes

- should redirect when nfs adapter support url ([#522](https://github.com/cnpm/cnpmcore/issues/522)) ([3d6864c](https://github.com/cnpm/cnpmcore/commit/3d6864c713c3c59905cdf0a4287e0ca2ad291398))

## [3.34.1](https://github.com/cnpm/cnpmcore/compare/v3.34.0...v3.34.1) (2023-06-14)

### Bug Fixes

- add block package by packageId and name function ([#514](https://github.com/cnpm/cnpmcore/issues/514)) ([b81b2a0](https://github.com/cnpm/cnpmcore/commit/b81b2a03f85010bb8e94c334e2338ecc8064e833))

## [3.34.0](https://github.com/cnpm/cnpmcore/compare/v3.33.0...v3.34.0) (2023-06-13)

### Features

- sync package readme ([#512](https://github.com/cnpm/cnpmcore/issues/512)) ([f64e273](https://github.com/cnpm/cnpmcore/commit/f64e27356691417c2323f9e0951e4f110bae3c6b))
- use unpkg README.md to update package version readme property ([#511](https://github.com/cnpm/cnpmcore/issues/511)) ([56d8e1a](https://github.com/cnpm/cnpmcore/commit/56d8e1ad877c456042f891b76ff4fe2a771522c4))

## [3.33.0](https://github.com/cnpm/cnpmcore/compare/v3.32.0...v3.33.0) (2023-06-12)

### Features

- support Dockerfile and S3 nfs ([#509](https://github.com/cnpm/cnpmcore/issues/509)) ([f61ef1c](https://github.com/cnpm/cnpmcore/commit/f61ef1c0586f668c7c67ca30356e82026afc234d))

## [3.32.0](https://github.com/cnpm/cnpmcore/compare/v3.31.0...v3.32.0) (2023-06-11)

### Features

- sync specified versions ([#487](https://github.com/cnpm/cnpmcore/issues/487)) ([a9bb81a](https://github.com/cnpm/cnpmcore/commit/a9bb81adfb0d4eb2ff8b755995272dda22511e58))

## [3.31.0](https://github.com/cnpm/cnpmcore/compare/v3.30.2...v3.31.0) (2023-06-11)

### Features

- Support environment variable for config :rocket: ([#489](https://github.com/cnpm/cnpmcore/issues/489)) ([d4d7a3d](https://github.com/cnpm/cnpmcore/commit/d4d7a3d7c8bb089cd6e00050a9849749a089ae64))

## [3.30.2](https://github.com/cnpm/cnpmcore/compare/v3.30.1...v3.30.2) (2023-06-09)

### Bug Fixes

- sync DOWNLOAD_PATHS code update ([#506](https://github.com/cnpm/cnpmcore/issues/506)) ([bf2bf64](https://github.com/cnpm/cnpmcore/commit/bf2bf64532521b7fa78985cf99e7d48efe5261f0))

## [3.30.1](https://github.com/cnpm/cnpmcore/compare/v3.30.0...v3.30.1) (2023-06-07)

### Bug Fixes

- type import ([#502](https://github.com/cnpm/cnpmcore/issues/502)) ([27ee3d6](https://github.com/cnpm/cnpmcore/commit/27ee3d61a3a2a555c44e832ca1fdcdd6556cb63b))

## [3.30.0](https://github.com/cnpm/cnpmcore/compare/v3.29.4...v3.30.0) (2023-06-07)

### Features

- bulk update maintainers ([#501](https://github.com/cnpm/cnpmcore/issues/501)) ([1b6dce6](https://github.com/cnpm/cnpmcore/commit/1b6dce65acb870c6bb0540b90c5f3c7a5af13a5e))

## [3.29.4](https://github.com/cnpm/cnpmcore/compare/v3.29.3...v3.29.4) (2023-06-07)

### Bug Fixes

- validate pkg@version spec ([#500](https://github.com/cnpm/cnpmcore/issues/500)) ([a9d2ff7](https://github.com/cnpm/cnpmcore/commit/a9d2ff7e542b2250dc0e9c9431bb0b8bc97f504d))

## [3.29.3](https://github.com/cnpm/cnpmcore/compare/v3.29.2...v3.29.3) (2023-06-07)

### Bug Fixes

- auto fix invalid version to any version ([#499](https://github.com/cnpm/cnpmcore/issues/499)) ([0cf6470](https://github.com/cnpm/cnpmcore/commit/0cf6470993bba77e978be08f234f841efc1c47e9))

## [3.29.2](https://github.com/cnpm/cnpmcore/compare/v3.29.1...v3.29.2) (2023-06-07)

### Bug Fixes

- ignore fix invalid version ([#498](https://github.com/cnpm/cnpmcore/issues/498)) ([f5607c0](https://github.com/cnpm/cnpmcore/commit/f5607c0a8723f5ef500cf88399f04b16b5491179))

## [3.29.1](https://github.com/cnpm/cnpmcore/compare/v3.29.0...v3.29.1) (2023-06-07)

### Bug Fixes

- fix encoded semver spec ([#497](https://github.com/cnpm/cnpmcore/issues/497)) ([aa39ced](https://github.com/cnpm/cnpmcore/commit/aa39cedf35734528af820e19dab2554ff0c6a125))

## [3.29.0](https://github.com/cnpm/cnpmcore/compare/v3.28.0...v3.29.0) (2023-06-06)

### Features

- infer userPrefix when update maintainers ([#496](https://github.com/cnpm/cnpmcore/issues/496)) ([e02ea2a](https://github.com/cnpm/cnpmcore/commit/e02ea2a3e54b393ffa46cc10e5fc6e29f452e5eb))

## [3.28.0](https://github.com/cnpm/cnpmcore/compare/v3.27.0...v3.28.0) (2023-06-06)

### Features

- impl fast semver search ([#495](https://github.com/cnpm/cnpmcore/issues/495)) ([a7fd3a8](https://github.com/cnpm/cnpmcore/commit/a7fd3a8c8ac8692667a3010e3e66f9c139ead0d9))

## [3.27.0](https://github.com/cnpm/cnpmcore/compare/v3.26.0...v3.27.0) (2023-06-04)

### Features

- source registry manifest ([#493](https://github.com/cnpm/cnpmcore/issues/493)) ([bbec9a3](https://github.com/cnpm/cnpmcore/commit/bbec9a38bd2a8291913d1e21df1a49c7eb77783a))

## [3.26.0](https://github.com/cnpm/cnpmcore/compare/v3.25.1...v3.26.0) (2023-06-04)

### Features

- whoami return granular token info ([#494](https://github.com/cnpm/cnpmcore/issues/494)) ([d0d2f78](https://github.com/cnpm/cnpmcore/commit/d0d2f78d7bf53bcf5b4b75409598f0f7f1625f1a))

## [3.25.1](https://github.com/cnpm/cnpmcore/compare/v3.25.0...v3.25.1) (2023-06-03)

### Bug Fixes

- hook enable ([#492](https://github.com/cnpm/cnpmcore/issues/492)) ([40e2f92](https://github.com/cnpm/cnpmcore/commit/40e2f92b944583d609c7eece2391ec5b563866f7))

## [3.25.0](https://github.com/cnpm/cnpmcore/compare/v3.24.0...v3.25.0) (2023-06-02)

### Features

- add \_npmUser ([#491](https://github.com/cnpm/cnpmcore/issues/491)) ([f7b5d5a](https://github.com/cnpm/cnpmcore/commit/f7b5d5af12b5fcdeaab041061479cc2890101bd2))

## [3.24.0](https://github.com/cnpm/cnpmcore/compare/v3.23.2...v3.24.0) (2023-06-01)

### Features

- token last used at ([#488](https://github.com/cnpm/cnpmcore/issues/488)) ([3a8a91a](https://github.com/cnpm/cnpmcore/commit/3a8a91ae0b7370e2f38534e75db75132dcb08151))

## [3.23.2](https://github.com/cnpm/cnpmcore/compare/v3.23.1...v3.23.2) (2023-05-31)

### Bug Fixes

- unpkg support non-npm publish tgz file ([#485](https://github.com/cnpm/cnpmcore/issues/485)) ([5fe883f](https://github.com/cnpm/cnpmcore/commit/5fe883f878014639d9978aadec152d54e1d9ff3e)), closes [/github.com/cnpm/cnpmcore/issues/452#issuecomment-1570077310](https://github.com/cnpm//github.com/cnpm/cnpmcore/issues/452/issues/issuecomment-1570077310)

## [3.23.1](https://github.com/cnpm/cnpmcore/compare/v3.23.0...v3.23.1) (2023-05-30)

### Bug Fixes

- use package version publishTime instead of file mtime ([#483](https://github.com/cnpm/cnpmcore/issues/483)) ([68f6b6b](https://github.com/cnpm/cnpmcore/commit/68f6b6b94406c446f639161fc995efe11d1aeb6d))

## [3.23.0](https://github.com/cnpm/cnpmcore/compare/v3.22.3...v3.23.0) (2023-05-29)

### Features

- export getUserAndToken ([#480](https://github.com/cnpm/cnpmcore/issues/480)) ([aa4fdd3](https://github.com/cnpm/cnpmcore/commit/aa4fdd3545caeca7ad80c9fee3d2e1b7862ebef3))

## [3.22.3](https://github.com/cnpm/npmcore/compare/v3.22.2...v3.22.3) (2023-05-29)

### Bug Fixes

- unpkg redirect ([#479](https://github.com/cnpm/npmcore/issues/479)) ([c395c79](https://github.com/cnpm/npmcore/commit/c395c7906b8ab355743f04f0a1edce2ff3571979))

## [3.22.2](https://github.com/cnpm/npmcore/compare/v3.22.1...v3.22.2) (2023-05-25)

### Bug Fixes

- use S3 url to download file ([#477](https://github.com/cnpm/npmcore/issues/477)) ([9bed829](https://github.com/cnpm/npmcore/commit/9bed8296285bdb2f4273f77f89ddb9ec6c31693b)), closes [/github.com/cnpm/cnpmcore/issues/472#issuecomment-1562452369](https://github.com/cnpm//github.com/cnpm/cnpmcore/issues/472/issues/issuecomment-1562452369)

## [3.22.1](https://github.com/cnpm/npmcore/compare/v3.22.0...v3.22.1) (2023-05-25)

### Bug Fixes

- refactor config type ([#476](https://github.com/cnpm/npmcore/issues/476)) ([ebc8c98](https://github.com/cnpm/npmcore/commit/ebc8c98fa48c589657cade62d4f88bb7e52b62d1))

## [3.22.0](https://github.com/cnpm/npmcore/compare/v3.21.0...v3.22.0) (2023-05-25)

### Features

- sync prisma binary from R2 ([#474](https://github.com/cnpm/npmcore/issues/474)) ([ce4e868](https://github.com/cnpm/npmcore/commit/ce4e8681aeab9f3a45b467806e3c0dcc035db587))

## [3.21.0](https://github.com/cnpm/npmcore/compare/v3.20.3...v3.21.0) (2023-05-21)

### Features

- easy config ([#468](https://github.com/cnpm/npmcore/issues/468)) ([9208392](https://github.com/cnpm/npmcore/commit/92083924eaa3fbcd5f3c651d0ddc056d9affba30))

## [3.20.3](https://github.com/cnpm/npmcore/compare/v3.20.2...v3.20.3) (2023-05-18)

### Bug Fixes

- unpublish idempotent ([#466](https://github.com/cnpm/npmcore/issues/466)) ([2a7eacf](https://github.com/cnpm/npmcore/commit/2a7eacf27c38ca5443f8b04b0c6abfd500869807))

## [3.20.2](https://github.com/cnpm/npmcore/compare/v3.20.1...v3.20.2) (2023-05-06)

### Bug Fixes

- set cache-control default value to "public, max-age=300" ([#462](https://github.com/cnpm/npmcore/issues/462)) ([adda725](https://github.com/cnpm/npmcore/commit/adda72566d270171cad18f3fabe203cae2e6e34f))

## [3.20.1](https://github.com/cnpm/npmcore/compare/v3.20.0...v3.20.1) (2023-05-06)

### Bug Fixes

- use nfs download api ([#461](https://github.com/cnpm/npmcore/issues/461)) ([bb16957](https://github.com/cnpm/npmcore/commit/bb169577e2be56c2ac3e9ca509b6a3cfb2d28cdc))

## [3.20.0](https://github.com/cnpm/npmcore/compare/v3.19.3...v3.20.0) (2023-05-06)

### Features

- enable sql logger ([#460](https://github.com/cnpm/npmcore/issues/460)) ([51cd044](https://github.com/cnpm/npmcore/commit/51cd0447425ca0a96f328bd05d21168206274289))

## [3.19.3](https://github.com/cnpm/npmcore/compare/v3.19.2...v3.19.3) (2023-05-06)

### Bug Fixes

- ignore hidden dir files ([#459](https://github.com/cnpm/npmcore/issues/459)) ([637e8ad](https://github.com/cnpm/npmcore/commit/637e8ad9a04d36370ce6044b67c7a3ba4f89dd1b))

## [3.19.2](https://github.com/cnpm/npmcore/compare/v3.19.1...v3.19.2) (2023-05-05)

### Bug Fixes

- ignore non-file on tar entry filter ([#458](https://github.com/cnpm/npmcore/issues/458)) ([7e63e7f](https://github.com/cnpm/npmcore/commit/7e63e7f0eb2d324275d72293c40d3d7ac060bf73))

## [3.19.1](https://github.com/cnpm/npmcore/compare/v3.19.0...v3.19.1) (2023-05-05)

### Bug Fixes

- download tgz file to local file before untar it ([#457](https://github.com/cnpm/npmcore/issues/457)) ([90d5046](https://github.com/cnpm/npmcore/commit/90d504622a6ed911e3df3f0c4204ef82b75be714))

## [3.19.0](https://github.com/cnpm/npmcore/compare/v3.18.0...v3.19.0) (2023-05-05)

### Features

- support unpkg features ([#456](https://github.com/cnpm/npmcore/issues/456)) ([8ec081a](https://github.com/cnpm/npmcore/commit/8ec081acd675e9738647f5b8791c89aa905dee5d))

## [3.18.0](https://github.com/cnpm/npmcore/compare/v3.17.1...v3.18.0) (2023-05-05)

### Features

- sync chrome-for-testing binary ([#455](https://github.com/cnpm/npmcore/issues/455)) ([dd7d73e](https://github.com/cnpm/npmcore/commit/dd7d73e871659401e14d528b9e31b7caa01e66fa))

## [3.17.1](https://github.com/cnpm/npmcore/compare/v3.17.0...v3.17.1) (2023-05-04)

### Bug Fixes

- calculate \_hasShrinkwrap on server-side if not present ([#450](https://github.com/cnpm/npmcore/issues/450)) ([db59bd6](https://github.com/cnpm/npmcore/commit/db59bd6cd9ebf678ea16d739b1d7ef11c5349f2f))

## [3.17.0](https://github.com/cnpm/npmcore/compare/v3.16.0...v3.17.0) (2023-04-25)

### Features

- add source registry name in manifest ([#448](https://github.com/cnpm/npmcore/issues/448)) ([f891aed](https://github.com/cnpm/npmcore/commit/f891aedea822eeef6e5ffa7956423bda845fc696))

## [3.16.0](https://github.com/cnpm/npmcore/compare/v3.15.0...v3.16.0) (2023-04-21)

### Features

- add health checker for slb ([#445](https://github.com/cnpm/npmcore/issues/445)) ([4dcfe89](https://github.com/cnpm/npmcore/commit/4dcfe89575bd2bedbd34228020e3f7f9dfdf38b9))

## [3.15.0](https://github.com/cnpm/npmcore/compare/v3.14.0...v3.15.0) (2023-04-21)

### Features

- create sync task with auth header ([#442](https://github.com/cnpm/npmcore/issues/442)) ([d95c58b](https://github.com/cnpm/npmcore/commit/d95c58b5ce1f6c3137f3d8b09c10a12ed3a8af5e))

## [3.14.0](https://github.com/cnpm/npmcore/compare/v3.13.2...v3.14.0) (2023-04-20)

### Features

- support granular token ([#443](https://github.com/cnpm/npmcore/issues/443)) ([92ddf2c](https://github.com/cnpm/npmcore/commit/92ddf2c8c35fbf9dee458926e7a6d505fbbe06f1))

## [3.13.2](https://github.com/cnpm/npmcore/compare/v3.13.1...v3.13.2) (2023-04-10)

### Bug Fixes

- skip tag name out of utf8mb3 ([#440](https://github.com/cnpm/npmcore/issues/440)) ([a64c90b](https://github.com/cnpm/npmcore/commit/a64c90b28de658f9933fa95ff89d272a8a97f95d))

## [3.13.1](https://github.com/cnpm/npmcore/compare/v3.13.0...v3.13.1) (2023-04-10)

### Bug Fixes

- update webauth default URL to registry ([#432](https://github.com/cnpm/npmcore/issues/432)) ([cf95d7d](https://github.com/cnpm/npmcore/commit/cf95d7dce4d7a05056eadc09024958e9b35df9b9))

## [3.13.0](https://github.com/cnpm/npmcore/compare/v3.12.1...v3.13.0) (2023-04-07)

### Features

- support npm access command ([#436](https://github.com/cnpm/npmcore/issues/436)) ([0ffb614](https://github.com/cnpm/npmcore/commit/0ffb61484eed78e1a819cb2a3af3f225183246cb))

## [3.12.1](https://github.com/cnpm/npmcore/compare/v3.12.0...v3.12.1) (2023-04-07)

### Bug Fixes

- allow to remove the package entity ([#437](https://github.com/cnpm/npmcore/issues/437)) ([613e0a1](https://github.com/cnpm/npmcore/commit/613e0a11db65d6222eefb18462fceaf1023231d3))

## [3.12.0](https://github.com/cnpm/npmcore/compare/v3.11.2...v3.12.0) (2023-04-06)

### Features

- allow admin to sync package only ([#434](https://github.com/cnpm/npmcore/issues/434)) ([c5ac715](https://github.com/cnpm/npmcore/commit/c5ac715b2b48af8a353a0374631f35f46c66a740)), closes [#412](https://github.com/cnpm/npmcore/issues/412)

## [3.11.2](https://github.com/cnpm/npmcore/compare/v3.11.1...v3.11.2) (2023-04-03)

### Bug Fixes

- init sync spec registry ([#433](https://github.com/cnpm/npmcore/issues/433)) ([eedfb2b](https://github.com/cnpm/npmcore/commit/eedfb2bb86e535ad8258d4dbb85e43917ac023e1))

## [3.11.1](https://github.com/cnpm/npmcore/compare/v3.11.0...v3.11.1) (2023-03-30)

### Bug Fixes

- timeout handler not work ([#430](https://github.com/cnpm/npmcore/issues/430)) ([3f83808](https://github.com/cnpm/npmcore/commit/3f838080cac7ecbf572105fa3869a62a0400d3a7))
- update login assets cdn url ([#429](https://github.com/cnpm/npmcore/issues/429)) ([4ee410a](https://github.com/cnpm/npmcore/commit/4ee410a62eea250f2db9ef26c8508eae43a27a83))

## [3.11.1](https://github.com/cnpm/npmcore/compare/v3.11.0...v3.11.1) (2023-03-28)

### Bug Fixes

- update login assets cdn url ([#429](https://github.com/cnpm/npmcore/issues/429)) ([4ee410a](https://github.com/cnpm/npmcore/commit/4ee410a62eea250f2db9ef26c8508eae43a27a83))

## [3.11.0](https://github.com/cnpm/npmcore/compare/v3.10.0...v3.11.0) (2023-03-27)

### Features

- support webauthn ([#422](https://github.com/cnpm/npmcore/issues/422)) ([1b8512b](https://github.com/cnpm/npmcore/commit/1b8512b3218e05d440f7cff6b95e0a1f65c0557d))

## [3.10.0](https://github.com/cnpm/npmcore/compare/v3.9.0...v3.10.0) (2023-03-27)

### Features

- redirect not found can be false when syncMode='none' ([#428](https://github.com/cnpm/npmcore/issues/428)) ([91ebd19](https://github.com/cnpm/npmcore/commit/91ebd195ce34c895feff70a71abacba8df2a7538))

## [3.9.0](https://github.com/cnpm/npmcore/compare/v3.8.0...v3.9.0) (2023-03-20)

### Features

- redis weak ([#426](https://github.com/cnpm/npmcore/issues/426)) ([300f0e4](https://github.com/cnpm/npmcore/commit/300f0e4fd97e1e3f181991841442e771b1451185))

## [3.8.0](https://github.com/cnpm/npmcore/compare/v3.7.0...v3.8.0) (2023-03-08)

### Features

- Support for migrating packages into current registry ([#417](https://github.com/cnpm/npmcore/issues/417)) ([e5f905b](https://github.com/cnpm/npmcore/commit/e5f905bd4834ae31580ed0bc2d8e5b750800275f))

## [3.7.0](https://github.com/cnpm/npmcore/compare/v3.6.0...v3.7.0) (2023-03-01)

### Features

- retry changes task when current work error ([#414](https://github.com/cnpm/npmcore/issues/414)) ([d7ae7aa](https://github.com/cnpm/npmcore/commit/d7ae7aaaf2322985945967dc9e849c2fd798fc77))

## [3.6.0](https://github.com/cnpm/npmcore/compare/v3.5.0...v3.6.0) (2023-02-27)

### Features

- add integrate doc ([#413](https://github.com/cnpm/npmcore/issues/413)) ([a02f8b4](https://github.com/cnpm/npmcore/commit/a02f8b45d3f1436f392330b85b68101b74c43332))

## [3.5.0](https://github.com/cnpm/npmcore/compare/v3.4.3...v3.5.0) (2023-02-21)

### Features

- support webauth infra ([#411](https://github.com/cnpm/npmcore/issues/411)) ([583437a](https://github.com/cnpm/npmcore/commit/583437a83ea8cb04667629b70d637891808ae3dc))

## [3.4.3](https://github.com/cnpm/npmcore/compare/v3.4.2...v3.4.3) (2023-02-15)

### Bug Fixes

- changesStream suspend ([#408](https://github.com/cnpm/npmcore/issues/408)) ([2c821ea](https://github.com/cnpm/npmcore/commit/2c821eaa64a98b5515327ae5ffad0af2358a8554))

## [3.4.2](https://github.com/cnpm/npmcore/compare/v3.4.1...v3.4.2) (2023-02-14)

### Bug Fixes

- distinct processing task ([#406](https://github.com/cnpm/npmcore/issues/406)) ([c43c067](https://github.com/cnpm/npmcore/commit/c43c067211e80f402aa645cd9da36ae1e8c42153))

## [3.4.1](https://github.com/cnpm/npmcore/compare/v3.4.0...v3.4.1) (2023-02-13)

### Bug Fixes

- forbidden non-ascii binary subpath ([#405](https://github.com/cnpm/npmcore/issues/405)) ([7b52f6f](https://github.com/cnpm/npmcore/commit/7b52f6f30332a9d83be4f958bd3c9b0577021507))

## [3.4.0](https://github.com/cnpm/npmcore/compare/v3.3.2...v3.4.0) (2023-02-10)

### Features

- sync delete mode ([#398](https://github.com/cnpm/npmcore/issues/398)) ([27af0be](https://github.com/cnpm/npmcore/commit/27af0beaadba4e83177946100c3d47391c1c6b18))

## [3.3.2](https://github.com/cnpm/npmcore/compare/v3.3.1...v3.3.2) (2023-02-10)

### Reverts

- Revert "fix: should sync package deps by default (#400)" (#401) ([b021e1e](https://github.com/cnpm/npmcore/commit/b021e1ebc31b2eea118694b0816eeb99e5112f7d)), closes [#400](https://github.com/cnpm/npmcore/issues/400) [#401](https://github.com/cnpm/npmcore/issues/401)

## [3.3.1](https://github.com/cnpm/npmcore/compare/v3.3.0...v3.3.1) (2023-02-10)

### Bug Fixes

- should sync package deps by default ([#400](https://github.com/cnpm/npmcore/issues/400)) ([282abf6](https://github.com/cnpm/npmcore/commit/282abf692045f4660831ceacf7e1e7851ff58241))

## [3.3.0](https://github.com/cnpm/npmcore/compare/v3.2.6...v3.3.0) (2023-02-09)

### Features

- auto sync package's optionalDependencies ([#399](https://github.com/cnpm/npmcore/issues/399)) ([07a19cf](https://github.com/cnpm/npmcore/commit/07a19cfd1df84b4dce79e3fad666c91635d13d6e))

## [3.2.6](https://github.com/cnpm/npmcore/compare/v3.2.5...v3.2.6) (2023-02-05)

### Bug Fixes

- should init binary adapter before reuse it ([#393](https://github.com/cnpm/npmcore/issues/393)) ([b9985ab](https://github.com/cnpm/npmcore/commit/b9985ab1660a4b5a7957988d33be273c07ac2f9d))

## [3.2.5](https://github.com/cnpm/npmcore/compare/v3.2.4...v3.2.5) (2023-02-03)

### Bug Fixes

- allow publish 10mb tarball package by default ([#391](https://github.com/cnpm/npmcore/issues/391)) ([f873b8d](https://github.com/cnpm/npmcore/commit/f873b8d3e419fba22e9a3bbf906a7c2b5a3db14d))

## [3.2.4](https://github.com/cnpm/npmcore/compare/v3.2.3...v3.2.4) (2023-02-02)

### Bug Fixes

- skip download exists binary file ([#389](https://github.com/cnpm/npmcore/issues/389)) ([f4f40ed](https://github.com/cnpm/npmcore/commit/f4f40edf43452e2ffdaa626d3dd4281cf5391d7d))

## [3.2.3](https://github.com/cnpm/npmcore/compare/v3.2.2...v3.2.3) (2023-01-30)

### Bug Fixes

- config path ([#385](https://github.com/cnpm/npmcore/issues/385)) ([ab72a3b](https://github.com/cnpm/npmcore/commit/ab72a3bb8e0d429d1c96adbbc2a95ccf3ef11388))

## [3.2.2](https://github.com/cnpm/npmcore/compare/v3.2.1...v3.2.2) (2023-01-29)

### Bug Fixes

- import path ([#384](https://github.com/cnpm/npmcore/issues/384)) ([750ef60](https://github.com/cnpm/npmcore/commit/750ef6092ef35c73056081c620ff83bdc200bd52))

## [3.2.1](https://github.com/cnpm/npmcore/compare/v3.2.0...v3.2.1) (2023-01-29)

### Bug Fixes

- api binary host config ([#383](https://github.com/cnpm/npmcore/issues/383)) ([8a2415f](https://github.com/cnpm/npmcore/commit/8a2415f5a7e3e6ac5fb8df48ae2c2bd51ebf460e))

## [3.2.0](https://github.com/cnpm/npmcore/compare/v3.1.2...v3.2.0) (2023-01-28)

### Features

- update index json ([#379](https://github.com/cnpm/npmcore/issues/379)) ([bce6e79](https://github.com/cnpm/npmcore/commit/bce6e7971f21a9a3bad9a70d85214ce04462f0c4))

## [3.1.2](https://github.com/cnpm/npmcore/compare/v3.1.1...v3.1.2) (2023-01-28)

### Bug Fixes

- binary path ([#381](https://github.com/cnpm/npmcore/issues/381)) ([790621b](https://github.com/cnpm/npmcore/commit/790621b4b941f06ac075423c139c365bd440fb9e))

## [3.1.1](https://github.com/cnpm/npmcore/compare/v3.1.0...v3.1.1) (2023-01-18)

### Bug Fixes

- not exists binary should return 404 ([#377](https://github.com/cnpm/npmcore/issues/377)) ([0cc348d](https://github.com/cnpm/npmcore/commit/0cc348dd6e92ef8666d98991e8a6135a267ac2a6))

## [3.1.0](https://github.com/cnpm/npmcore/compare/v3.0.1...v3.1.0) (2023-01-18)

### Features

- support auto sync when package not found ([#337](https://github.com/cnpm/npmcore/issues/337)) ([8734413](https://github.com/cnpm/npmcore/commit/873441374fa67c2ec827ad7b9157d6f2f5dec217)), closes [#335](https://github.com/cnpm/npmcore/issues/335) [/github.com/cnpm/cnpmcore/pull/50/files#diff-97cbafa75ed0bae6a1f0a2df0676c00f56b9cf8944b04ddb82d6dd0ab141961](https://github.com/cnpm//github.com/cnpm/cnpmcore/pull/50/files/issues/diff-97cbafa75ed0bae6a1f0a2df0676c00f56b9cf8944b04ddb82d6dd0ab141961)

## [3.0.1](https://github.com/cnpm/npmcore/compare/v3.0.0...v3.0.1) (2023-01-18)

### Bug Fixes

- try to show latest version on sync log ([#375](https://github.com/cnpm/npmcore/issues/375)) ([1c64a57](https://github.com/cnpm/npmcore/commit/1c64a57dbe65f062751b11df7e5aa698e8fb1c77))

## [3.0.0](https://github.com/cnpm/npmcore/compare/v2.10.1...v3.0.0) (2023-01-17)

### ⚠ BREAKING CHANGES

- use SingletonProto instead of ContextProto

Co-authored-by: killagu <killa123@126.com>

### Code Refactoring

- use tegg v3 ([#370](https://github.com/cnpm/npmcore/issues/370)) ([8e3acae](https://github.com/cnpm/npmcore/commit/8e3acaead9d0b9d54f0d62444d51d8a34e0842ef))

## [2.10.1](https://github.com/cnpm/npmcore/compare/v2.10.0...v2.10.1) (2023-01-08)

### Bug Fixes

- export \_cnpmcore_publish_time on abbreviated manifests ([#374](https://github.com/cnpm/npmcore/issues/374)) ([4bceac5](https://github.com/cnpm/npmcore/commit/4bceac5a4c94f8e8624ae1113ad1c5e69a5a2ae1))

## [2.10.0](https://github.com/cnpm/npmcore/compare/v2.9.1...v2.10.0) (2023-01-05)

### Features

- unpublish pkg when upstream block ([#372](https://github.com/cnpm/npmcore/issues/372)) ([7e419c1](https://github.com/cnpm/npmcore/commit/7e419c1fb4fe297adea86cb5d9eae4c8e77e2aec))

## [2.9.1](https://github.com/cnpm/npmcore/compare/v2.9.0...v2.9.1) (2022-12-17)

### Bug Fixes

- Auto enable npm publish on github action ([3d366dd](https://github.com/cnpm/npmcore/commit/3d366dd996161f8f08ae43bde29b7768f5a5241c))
- fix tsc:prod ([ca78d00](https://github.com/cnpm/npmcore/commit/ca78d00f28930180a9374c01d2a9b3b47d6e9db3))

---

# 2.9.0 / 2022-12-15

**features**

- [[`c562645`](http://github.com/cnpm/cnpmcore/commit/c562645db7c88f9c3c5787fd450b457574d1cce6)] - feat: suspend task before app close (#365) (elrrrrrrr <<elrrrrrrr@gmail.com>>)

# 2.8.1 / 2022-12-05

**features**

- [[`fad30ad`](http://github.com/cnpm/cnpmcore/commit/fad30adc564c931c0bf63828d83bab84105aaef0)] - feat: npm command support npm v6 (#356) (laibao101 <<369632567@qq.com>>)

**fixes**

- [[`f961219`](http://github.com/cnpm/cnpmcore/commit/f961219dbe4676156e1766db82379ee40087bcd8)] - fix: Sync save ignore ER_DUP_ENTRY error (#364) (elrrrrrrr <<elrrrrrrr@gmail.com>>)

**others**

- [[`7bc0fcc`](http://github.com/cnpm/cnpmcore/commit/7bc0fccaca880efe08228b4109953bd3974d2eb9)] - 🤖 TEST: Fix async function mock (fengmk2 <<fengmk2@gmail.com>>)
- [[`84ae9bc`](http://github.com/cnpm/cnpmcore/commit/84ae9bcfa06124255703b926f83fb5e6a6bf9d6b)] - 📖 DOC: Update contributors (fengmk2 <<fengmk2@gmail.com>>)

# 2.8.0 / 2022-11-29

**others**

- [[`d55c680`](http://github.com/cnpm/cnpmcore/commit/d55c680ef906ecb27f7967782ad7d25987cef7d4)] - Event cork (#361) (elrrrrrrr <<elrrrrrrr@gmail.com>>)

# 2.7.1 / 2022-11-25

**fixes**

- [[`c6b8aec`](http://github.com/cnpm/cnpmcore/commit/c6b8aecfd0c2b0d454389e931747c431dac5742b)] - fix: request binary error (#360) (Ke Wu <<gemwuu@163.com>>)

# 2.7.0 / 2022-11-25

**others**

- [[`5738d56`](http://github.com/cnpm/cnpmcore/commit/5738d569ea691c05c3f3b0b74a454a33fefb8fc7)] - refactor: binary sync task use binaryName by default (#358) (Ke Wu <<gemwuu@163.com>>)

# 2.6.1 / 2022-11-23

**fixes**

- [[`0b35ead`](http://github.com/cnpm/cnpmcore/commit/0b35ead2a0cd73b89d2d961bafec13d7250fe805)] - 🐛 FIX: typo for canvas (fengmk2 <<fengmk2@gmail.com>>)

# 2.6.0 / 2022-11-23

**features**

- [[`be8387d`](http://github.com/cnpm/cnpmcore/commit/be8387dfa48b9487156542000a93081fa823694a)] - feat: Support canvas sync from different binary (#357) (Ke Wu <<gemwuu@163.com>>)

**fixes**

- [[`d6c4cf5`](http://github.com/cnpm/cnpmcore/commit/d6c4cf5029ca6450064fc05696a8624b6c36f0b2)] - fix: duplicate binary task (#354) (elrrrrrrr <<elrrrrrrr@gmail.com>>)

# 2.5.2 / 2022-11-11

**fixes**

- [[`7eb209d`](http://github.com/cnpm/cnpmcore/commit/7eb209de1332417db2070846891d78f5afa0cd10)] - fix: create task when waiting (#352) (elrrrrrrr <<elrrrrrrr@gmail.com>>)

# 2.5.1 / 2022-11-07

**others**

- [[`e40c502`](http://github.com/cnpm/cnpmcore/commit/e40c5021bb2ba78f8879d19bc477883168560b85)] - 🐛 FIX: Mirror cypress arm64 binary (#351) (fengmk2 <<fengmk2@gmail.com>>)

# 2.5.0 / 2022-11-04

**features**

- [[`43d77ee`](http://github.com/cnpm/cnpmcore/commit/43d77ee91e52bd74594d9d569b839c1a4b7fbac6)] - feat: long description (#349) (elrrrrrrr <<elrrrrrrr@gmail.com>>)

# 2.4.1 / 2022-10-28

**features**

- [[`92350a8`](http://github.com/cnpm/cnpmcore/commit/92350a864313ee42a048d9e83886ef42db3419de)] - 👌 IMPROVE: Show changes stream create task log (#347) (fengmk2 <<fengmk2@gmail.com>>)

**fixes**

- [[`28eeeaf`](http://github.com/cnpm/cnpmcore/commit/28eeeafd9870c6b1c5b4f4c23916f6ae73ddda12)] - fix: registry host config (#346) (elrrrrrrr <<elrrrrrrr@gmail.com>>)
- [[`cd5bd92`](http://github.com/cnpm/cnpmcore/commit/cd5bd923b8d47bf90b5f077ce04777b38653b850)] - 🐛 FIX: Catch all error on changes stream handler (#344) (fengmk2 <<fengmk2@gmail.com>>)

# 2.4.0 / 2022-10-25

**features**

- [[`6aa302d`](http://github.com/cnpm/cnpmcore/commit/6aa302d074f2c84f39e2065fa20853b007f6fa3b)] - 📦 NEW: Use oss-cnpm v4 (#340) (fengmk2 <<fengmk2@gmail.com>>)
- [[`a217fd0`](http://github.com/cnpm/cnpmcore/commit/a217fd07ccad3fe5058881654a13e0c69c758717)] - 👌 IMPROVE: Reduce warning log (#326) (fengmk2 <<fengmk2@gmail.com>>)

**fixes**

- [[`b19b0a0`](http://github.com/cnpm/cnpmcore/commit/b19b0a0496e35ac1c6b3de746b9221990ba9dc93)] - fix: Lazy set registryId when executeTask (#341) (elrrrrrrr <<elrrrrrrr@gmail.com>>)

**others**

- [[`305175a`](http://github.com/cnpm/cnpmcore/commit/305175ab5fcdc3ad3b60055d45cfcacb23065a80)] - 🤖 TEST: Use enum define on unittest (#333) (fengmk2 <<fengmk2@gmail.com>>)
- [[`07f2eba`](http://github.com/cnpm/cnpmcore/commit/07f2eba137ba625b2d422677a465920617141b87)] - 🤖 TEST: Mock all binary http requests (#328) (fengmk2 <<fengmk2@gmail.com>>)
- [[`4b0c7dc`](http://github.com/cnpm/cnpmcore/commit/4b0c7dc6196960d34b2529bfde724e97f1af8444)] - 🤖 TEST: Mock all httpclient request (#327) (fengmk2 <<fengmk2@gmail.com>>)

# 2.3.1 / 2022-10-06

**features**

- [[`bbc08fd`](http://github.com/cnpm/cnpmcore/commit/bbc08fd26887d55b98b70d1ed210caf81f9d5c22)] - 👌 IMPROVE: syncPackageWorkerMaxConcurrentTasks up to 20 (#322) (fengmk2 <<fengmk2@gmail.com>>)
- [[`5852f22`](http://github.com/cnpm/cnpmcore/commit/5852f22023525d857ff1ceea205e4315c8079877)] - feat: support sync exist mode (#275) (zhangyuantao <<zhangyuantao@163.com>>)

**fixes**

- [[`d79634e`](http://github.com/cnpm/cnpmcore/commit/d79634eea749fef1a420988a8599f156f28ee85a)] - 🐛 FIX: Should sync package when registry id is null (#324) (fengmk2 <<fengmk2@gmail.com>>)
- [[`24f920d`](http://github.com/cnpm/cnpmcore/commit/24f920d65b31f9eb83c1ecda36adf7f9e2c379c3)] - 🐛 FIX: Should run sync package on all worker (#323) (fengmk2 <<fengmk2@gmail.com>>)

# 2.3.0 / 2022-09-24

**others**

- [[`bd83a19`](http://github.com/cnpm/cnpmcore/commit/bd83a19eca761c96bcee04e6ae91e68eac3cb6bf)] - 👌 IMPROVE: use urllib3 instead (#302) (fengmk2 <<fengmk2@gmail.com>>)
- [[`35e7d3a`](http://github.com/cnpm/cnpmcore/commit/35e7d3ad3c78712b507d522a0b72b5a6a5a4ec1c)] - 👌 IMPROVE: Enable phpmyadmin and DEBUG_LOCAL_SQL by default (#320) (fengmk2 <<fengmk2@gmail.com>>)

# 2.2.0 / 2022-09-22

**features**

- [[`bca0fb3`](http://github.com/cnpm/cnpmcore/commit/bca0fb3c37b9f74f3c41ab181dd3113d9dab4c05)] - feat: only allow pkg sync from registry it belong (#317) (killa <<killa123@126.com>>)

**fixes**

- [[`7e9beea`](http://github.com/cnpm/cnpmcore/commit/7e9beead576a41de3aa042b92b788bde5d55f44a)] - fix: only append / if path is not empty and not ends with / (#316) (killa <<killa123@126.com>>)
- [[`4fe68cb`](http://github.com/cnpm/cnpmcore/commit/4fe68cbf38f303e797b80b88407f714ec76bfae0)] - fix: fix directory path (#313) (killa <<killa123@126.com>>)

**others**

- [[`e72ce35`](http://github.com/cnpm/cnpmcore/commit/e72ce3576f9a3cda095e3feac59eeb1d8c1e8033)] - 🤖 TEST: Skip unstable tests (#318) (fengmk2 <<fengmk2@gmail.com>>)
- [[`171b11f`](http://github.com/cnpm/cnpmcore/commit/171b11f7bba534c993af4088b00f8545216734a9)] - Revert "fix: fix directory path (#313)" (fengmk2 <<fengmk2@gmail.com>>)

# 2.1.1 / 2022-09-08

**fixes**

- [[`8fb9dd8`](http://github.com/cnpm/cnpmcore/commit/8fb9dd8cf4800afe3f54aba9ee4c0ae05efb4f1d)] - fix: findExecuteTask only return waiting task (#312) (killa <<killa123@126.com>>)

# 2.1.0 / 2022-09-05

**features**

- [[`c5d2b49`](http://github.com/cnpm/cnpmcore/commit/c5d2b49ab3a0ce0d67f6e7cc19e0be867c92d04c)] - feat: auto get next valid task (#311) (elrrrrrrr <<elrrrrrrr@gmail.com>>)

# 2.0.0 / 2022-09-05

**others**

- [[`fc4baff`](http://github.com/cnpm/cnpmcore/commit/fc4baff226540e7cfee9adc069e17a59f4050a43)] - chore: refactor schedule with @Schedule (#309) (killa <<killa123@126.com>>)

# 1.11.6 / 2022-09-04

**fixes**

- [[`768f951`](http://github.com/cnpm/cnpmcore/commit/768f951b6f2509f14c30a70d86a6719107d963a4)] - fix: cnpmjsorg changesstream limit (#310) (elrrrrrrr <<elrrrrrrr@gmail.com>>)

# 1.11.5 / 2022-09-02

**fixes**

- [[`f673ab8`](http://github.com/cnpm/cnpmcore/commit/f673ab8ba1545909ff6b8e445364646511930891)] - fix: execute state check (#308) (elrrrrrrr <<elrrrrrrr@gmail.com>>)

**others**

- [[`091420a`](http://github.com/cnpm/cnpmcore/commit/091420ae2677ecedd1a26a238921321c2a191675)] - 🤖 TEST: Add SQL Review Action (#307) (fengmk2 <<fengmk2@gmail.com>>)

# 1.11.4 / 2022-08-30

**fixes**

- [[`f9210ca`](http://github.com/cnpm/cnpmcore/commit/f9210ca7e180e19bce08da9ef33e46e990b86ef1)] - fix: changes stream empty (#306) (elrrrrrrr <<elrrrrrrr@gmail.com>>)

# 1.11.3 / 2022-08-29

**fixes**

- [[`48f228d`](http://github.com/cnpm/cnpmcore/commit/48f228da447d8cde62849fa52cf43bae7754e2e3)] - fix: changes stream updatedAt (#304) (elrrrrrrr <<elrrrrrrr@gmail.com>>)
- [[`87045ba`](http://github.com/cnpm/cnpmcore/commit/87045ba8b0e14547c93689600eb7e2c1de2a611b)] - fix: task updatedAt save (#305) (elrrrrrrr <<elrrrrrrr@gmail.com>>)

# 1.11.2 / 2022-08-28

**fixes**

- [[`4e8700c`](http://github.com/cnpm/cnpmcore/commit/4e8700c4f7c6fb5c4f4d4a2b9a9546096c5d10e2)] - fix: only create createHookTask if hook enable (#299) (killa <<killa123@126.com>>)

**others**

- [[`e06c841`](http://github.com/cnpm/cnpmcore/commit/e06c841537113fdb0c00beb22b0a55378c61ce80)] - 🐛 FIX: Should sync public package when registryName not exists (#303) (fengmk2 <<fengmk2@gmail.com>>)
- [[`f139444`](http://github.com/cnpm/cnpmcore/commit/f139444213403494ebe9bf073df62125413892d9)] - 📖 DOC: Update contributors (fengmk2 <<fengmk2@gmail.com>>)
- [[`c4a9de5`](http://github.com/cnpm/cnpmcore/commit/c4a9de598dce9a1b82bbcdd91968a15bbc5a4b6b)] - Create SECURITY.md (fengmk2 <<fengmk2@gmail.com>>)
- [[`709d65b`](http://github.com/cnpm/cnpmcore/commit/709d65bd0473856c9bfc4416ea2ca375136e354f)] - 🤖 TEST: Use diff bucket on OSS test (#301) (fengmk2 <<fengmk2@gmail.com>>)
- [[`9576699`](http://github.com/cnpm/cnpmcore/commit/95766990fa9c4c2c43d462f6b151557425b0c741)] - chore: use AsyncGenerator insteadof Transform stream (#300) (killa <<killa123@126.com>>)
- [[`3ed5269`](http://github.com/cnpm/cnpmcore/commit/3ed5269f1d22ca3aaca89a90a4fff90f293e2464)] - 📦 NEW: Mirror better-sqlite3 binary (#296) (fengmk2 <<fengmk2@gmail.com>>)

# 1.11.1 / 2022-08-24

**fixes**

- [[`359a150`](http://github.com/cnpm/cnpmcore/commit/359a150eb450d69e6523b20efcc5c7cfe3efab4d)] - fix: changes stream (#297) (elrrrrrrr <<elrrrrrrr@gmail.com>>)

# 1.11.0 / 2022-08-23

**features**

- [[`a91c8ac`](http://github.com/cnpm/cnpmcore/commit/a91c8ac4d05dc903780fda516b09364a05a2b1e6)] - feat: sync package from spec regsitry (#293) (elrrrrrrr <<elrrrrrrr@gmail.com>>)
- [[`de37008`](http://github.com/cnpm/cnpmcore/commit/de37008261b05845f392d66764cdfe14ae324756)] - feat: changesStream adapter & needSync() method (#292) (elrrrrrrr <<elrrrrrrr@gmail.com>>)
- [[`4b506c8`](http://github.com/cnpm/cnpmcore/commit/4b506c8371697ddacdbe99a8ecb330bfc1911ec6)] - feat: init registry & scope (#286) (elrrrrrrr <<elrrrrrrr@gmail.com>>)
- [[`41c6e24`](http://github.com/cnpm/cnpmcore/commit/41c6e24c84d546eb9d5515cc0940cc3e4274687b)] - feat: impl trigger Hooks (#289) (killa <<killa123@126.com>>)
- [[`79cb826`](http://github.com/cnpm/cnpmcore/commit/79cb82615f04bdb3da3ccbe09bb6a861608b69c5)] - feat: impl migration sql (#290) (killa <<killa123@126.com>>)
- [[`4cfa8ed`](http://github.com/cnpm/cnpmcore/commit/4cfa8ed9d687ce7d950d7d20c0ea28221763ba5f)] - feat: impl hooks api (#287) (killa <<killa123@126.com>>)
- [[`47d53d2`](http://github.com/cnpm/cnpmcore/commit/47d53d22ad03c02ee9cb9035a38ae205a6d38381)] - feat: add bizId for task (#285) (killa <<killa123@126.com>>)
- [[`3b1536b`](http://github.com/cnpm/cnpmcore/commit/3b1536b070b2f9062bc2cc377db96d2f4a160efc)] - feat: add node-webrtc mirror (#274) (Opportunity <<opportunity@live.in>>)

**others**

- [[`7106807`](http://github.com/cnpm/cnpmcore/commit/710680742a078b2faf4cb18c3a39c0397308712e)] - 🐛 FIX: Should show queue size on logging (#280) (fengmk2 <<fengmk2@gmail.com>>)
- [[`3a41b21`](http://github.com/cnpm/cnpmcore/commit/3a41b2161cc99bb2f6f6dd7cbaa7abef25ff4393)] - 🐛 FIX: Handle binary configuration value (#278) (fengmk2 <<fengmk2@gmail.com>>)

# 1.10.0 / 2022-08-04

**features**

- [[`c2b7d5a`](http://github.com/cnpm/cnpmcore/commit/c2b7d5aa98b5ba8649ec246c616574a22e9a74b8)] - feat: use sort set to impl queue (#277) (killa <<killa123@126.com>>)

# 1.9.1 / 2022-07-29

**fixes**

- [[`c54aa21`](http://github.com/cnpm/cnpmcore/commit/c54aa2165c3938dcbb5a2b3b54e66a0d961cc813)] - fix: check executingCount after task is done (#276) (killa <<killa123@126.com>>)

**others**

- [[`3268d03`](http://github.com/cnpm/cnpmcore/commit/3268d030b620825c8c2e6331e1745c1788066c61)] - 🤖 TEST: show package not use cache if isSync (#273) (fengmk2 <<fengmk2@gmail.com>>)

# 1.9.0 / 2022-07-25

**features**

- [[`af6a75a`](http://github.com/cnpm/cnpmcore/commit/af6a75af32ea04c90fda82be3a56c99ec77e5807)] - feat: add forceSyncHistory options (#271) (killa <<killa123@126.com>>)

# 1.8.0 / 2022-07-21

**features**

- [[`b49a38c`](http://github.com/cnpm/cnpmcore/commit/b49a38c77e044c978e6de32a9d3e257cc90ea7c1)] - feat: use Model with inject (#269) (killa <<killa123@126.com>>)

# 1.7.1 / 2022-07-20

**fixes**

- [[`52fca55`](http://github.com/cnpm/cnpmcore/commit/52fca55aa883865f0ae70bfc1ff274c313b8f76a)] - fix: show package not use cache if isSync (#268) (killa <<killa123@126.com>>)

# 1.7.0 / 2022-07-12

**others**

- [[`4f7ce8b`](http://github.com/cnpm/cnpmcore/commit/4f7ce8b4b2a5806a225ce67228388e14388b7059)] - deps: upgrade leoric to 2.x (#262) (killa <<killa123@126.com>>)

# 1.6.0 / 2022-07-11

**features**

- [[`1b9a9c7`](http://github.com/cnpm/cnpmcore/commit/1b9a9c70f66d8393e3b132f18713461a9243db73)] - feat: mirror nydus binaries (#261) (killa <<killa123@126.com>>)

**others**

- [[`c1256bf`](http://github.com/cnpm/cnpmcore/commit/c1256bf3807bcc9a5c8be2ec5bf5ca8a5eef112e)] - 🐛 FIX: Ignore 403 status on s3 download fail (#260) (fengmk2 <<fengmk2@gmail.com>>)
- [[`d685772`](http://github.com/cnpm/cnpmcore/commit/d6857724307fb0df0c4c118491784b30d19a9a15)] - 🐛 FIX: skia-canvas should use NodePreGypBinary (#259) (fengmk2 <<fengmk2@gmail.com>>)

# 1.5.0 / 2022-07-09

**features**

- [[`b15b10c`](http://github.com/cnpm/cnpmcore/commit/b15b10c5c6cfb32bcc2b1d94434cdd16871ae565)] - feat(mirror): add skia-canvas mirror (#258) (Beace <<beaceshimin@gmail.com>>)

**others**

- [[`2bd6ed0`](http://github.com/cnpm/cnpmcore/commit/2bd6ed0e5dace1d8840c342ecf4c86e8973dc6b7)] - 👌 IMPROVE: use tegg@1.2.0 (fengmk2 <<fengmk2@gmail.com>>)

# 1.4.0 / 2022-06-28

**features**

- [[`57da0a3`](http://github.com/cnpm/cnpmcore/commit/57da0a3c7e56d6613b57391948949ffea24ec058)] - feat: add configuration enableNopmClientAndVersionCheck (laibao101 <<369632567@qq.com>>)

**others**

- [[`bf62932`](http://github.com/cnpm/cnpmcore/commit/bf62932f2e5224de6e34b873bf690a6e887b94b0)] - 🤖 TEST: Fix unstable test cases on OSS env (#254) (fengmk2 <<fengmk2@gmail.com>>)

# 1.3.2 / 2022-06-27

**fixes**

- [[`c63159d`](http://github.com/cnpm/cnpmcore/commit/c63159d8df804fe711b664606fe42be42010eb38)] - fix: valid npm client with correct pattern (#252) (TZ | 天猪 <<atian25@qq.com>>)

**others**

- [[`d578baf`](http://github.com/cnpm/cnpmcore/commit/d578bafff07a0f9d4dd75393492cffc7f5d2660b)] - 🐛 FIX: Ignore exists seq on changes worker (#253) (fengmk2 <<fengmk2@gmail.com>>)

# 1.3.1 / 2022-06-24

**fixes**

- [[`4ea0ef6`](http://github.com/cnpm/cnpmcore/commit/4ea0ef63b7af9fd4dcc247c2c2ac8e4d579f941a)] - fix: query changes with order by id asc (#251) (killa <<killa123@126.com>>)

# 1.3.0 / 2022-06-24

**features**

- [[`0948a71`](http://github.com/cnpm/cnpmcore/commit/0948a71a40ac4897d129ef56830665dc028f07c7)] - feat: read enableChangesStream when sync changes stream (#250) (killa <<killa123@126.com>>)

# 1.2.0 / 2022-06-20

**others**

- [[`c0d8b52`](http://github.com/cnpm/cnpmcore/commit/c0d8b52ea09736ac11b0ef780aec781d172fb94c)] - refactor: move CacheAdapter to ContextProto (#249) (killa <<killa123@126.com>>)

# 1.1.0 / 2022-06-20

**features**

- [[`66b411e`](http://github.com/cnpm/cnpmcore/commit/66b411ea5bf6192dc9509df408525078e7128a27)] - feat: add type for exports (#248) (killa <<killa123@126.com>>)

# 1.0.0 / 2022-06-17

**others**

- [[`5cadbf4`](http://github.com/cnpm/cnpmcore/commit/5cadbf4b22bee7d85cd14526f5d6c6e2cd3a2e4b)] - refactor: add infra module (#245) (killa <<killa123@126.com>>),fatal: No names found, cannot describe anything.
