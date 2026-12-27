<!--
createdAt: 2026-12-24 00:22:11 +08:00 (本地时钟)
updatedAt: 2026-12-27 19:44:55 +08:00 (本地时钟)
-->
# ADR-0014: DSH 0.4.0-alpha.1 单轨适配（关联服务冒号键 + 0.4.0 依赖族基线）

- 状态: Accepted（2026-12-24，用户 `/um umpp umreview 更新适配最新dsh`）
- Supersedes: ADR-0009 D1 / D11 的版本窗口与依赖钉值（其余决策继续有效）
- Superseded by: ADR-0015（D1/D2/D5 版本窗口、依赖族钉值与 TypeScript 基线；其余 alpha.1 迁移事实继续保留）
- 前置: [ADR-0008](./ADR-0008-dsh-021-rc2-peer-only-closure.md)（peer/dev-only 闭包）· [ADR-0009](./ADR-0009-dsh-030-performance-visual.md)（0.3 适配与 `-0` 哨兵）

## Context

`Fact`：当前运行宿主为 **DSH `0.4.0-alpha.1`**（`cordis_inspect` `Runtime.getVersion` 返回 `0.4.0-alpha.1`；安装清单
`@deepseek-ai/dsh/package.json:4` 同为 `0.4.0-alpha.1`）。npm `@deepseek-ai/dsh` dist-tags：`alpha: 0.4.0-alpha.1`、
`next: 0.3.0-rc.5`、`latest: 0.3.0-rc.4`；发布时间（`npm view time`）：`0.3.0-rc.5` = `2026-12-23T08:53:49Z`，
`0.4.0-alpha.1` = `2026-12-23T14:38:31Z`——`0.4.0-alpha.1` 既是当前运行版本，也是 npm 上最新发布的版本。

`Fact`：插件 `0.9.0` 以 `link:C:/a/code/my/um-dsh-websearch` 安装在本机 desktop profile，bundle `enabled: true` 但被
`plugin_manager list_bundles` 判为 `incompatible-version`：`engines.dsh: ">=0.3.0-rc.4 <0.4.0-0"` 拒绝 `0.4.0-alpha.1`；
`cordis_inspect` `Config.listConfigs({ name: "um-dsh-websearch" })` 返回空、`list_bundles` 对该 bundle 给出 `rows: []`，
证明整包在 Loader preflight 阶段被跳过，Host 与 Client 均未挂载。

`Fact`：宿主内嵌核心包版本（ASAR `dsh/node_modules/*/package.json` 实测）：
`@deepseek-ai/cordis@4.2.2-alpha.3`、`@deepseek-ai/schemastery@3.20.2-alpha.3`、`@deepseek-ai/cosmokit@1.10.2-alpha.3`、
`@deepseek-ai/cordis-plugin-loader@1.2.2-alpha.3`、全部 `@deepseek-ai/dsh-*@0.4.0-alpha.1`（彼此 peer `cordis` 为 `~4.2.2-alpha.3`）。

### 升级指南取舍（依据 `dsh-doc/references/upgrading.md`）

起点精确版本取 `0.3.0-rc.4`（锁文件/devDeps/ADR-0009 钉住的开发基线）；`upgrade-guide/` 目录列表与索引均无
`v0.3.0-rc.5` 目录（`0.3.0-rc.4 → 0.4.0-alpha.1` 之间无独立版本目录）。逐条核对索引 `README.md` 后：

- **采用并阅读全文**：
  - `v0.4.0-alpha.1/cordis-associate-colon`（命中：`lib/client.js` Cordis `inject` 含 `"remote.credentials"`，关联服务键改为 `:`）。
    按 step 5 对照目标代码确认变更已在 `0.4.0-alpha.1` 生效且 `.` 兼容层（`normalizeServiceName`）仍在但将移除（指南 L22）。
  - `v0.4.0-alpha.1/cordis-event-options`（核对 `lib/` 的 3 处 `ctx.on`、0 处 `ctx.once`：均无第三参布尔值，`internal/config` 用的 `{ global: true }` 对象选项在 cordis 4.2.2 仍受支持，`@deepseek-ai/cordis/lib/index.js:886` 的 `hook.global` 分支确认）。
- **核对摘要后判定不影响本插件（跳过正文）**：
  - `v0.4.0-alpha.1` 其余 9 项：`agent-carrier`（未用 `agentCarrier`/`dsh-agent`）、`auxiliary-models`（未用标题/翻译/辅助模型覆盖）、
    `job-registry-detach`（未用 `dsh-jobs`）、`new-file-preview-removal`（未用 `ui-sidebar-documentpreview`/`newFilePreview`）、
    `pi-ai-1-11-model-catalog`（未用 pi-ai 模型目录）、`subagent-parent-options`（未用 `parentAgentOptionsForDelegation`）、
    `workspace-client-environments` / `workspace-environment` / `workspace-identity-by-id`（未用 `IWorkspaces`/`workspace/follow`/workspace 存储域或定时任务 workspace 字段）。
  - `v0.3.0-rc.4` 全部 13 项（本插件不使用 agent 工厂、`agent/request-error`、`compaction-basic` 键/摘要窗口、CUA、forge worktree、
    `/client/directories`、SessionPersistence 后端、SSH 主机、subagent `outputSchema`、`dsh-agent-tool-presentation`；
    `credentials-required-at-startup` 针对 profile 缺 `credentials` 行，本插件以 `ctx.get("credentials")` 可选读取且宿主已启用 `credentials` 行）。

### 目标代码逐面核查结论（`Fact`，均为安装内 `app.asar` 源码 / 在线 `cordis_inspect` 证据）

1. **`web` 行 base 配置变化但 `WebRuntime.Config` 未删键**：`dsh-base/cordis.patch.yml:523-526` 的 `web` 行现在只写
   `fetchProvider: http`（不再预写 `searchProvider`）；未配置 `searchProvider` 时 `selectSearchProvider` 按模型路由偏好
   `deepseek-official`（`deepseek-official`/`deepseek-account` 路由）或 `deepseek-search-api`（其他路由/无路由），再退到单可用源，
   多可用且未配置报 `WEB_PROVIDER_AMBIGUOUS`（`dsh-web/lib/index.js:68-92,231-239`）。`WebRuntime.Config` 仍声明
   `searchProvider` / `fetchProvider` 两个 `.volatile()` 键（`dsh-web/lib/index.js:126-129`），且 `this.config.searchProvider.get()`
   每次选择时读取。故本插件 bundle 层覆盖 `{ searchProvider: um-web-search, fetchProvider: http }` 依然成立（安装即接管 + 保留 `http` fetch），
   但「base 行拥有两个键 / 卸载回退固定 `deepseek-official` / `searchProvider` 构造期读取」的旧注释与文档已失实，必须更正。
2. **fetch 侧新增官方 API 提供方**：新包 `@deepseek-ai/dsh-web-deepseek-api`（`web-deepseek-api` 行）额外注册 fetch 提供方
   `deepseek-fetch-api`（其 `lib/index.js:241-253,511-525`）和 search 提供方 `deepseek-search-api`（`:291-292,512-518`）。
   本插件补丁重述 `fetchProvider: http` 可防止多 fetch 提供方歧义，理由在 0.4.0 更强而非变弱。
3. **provider 契约完全兼容**：在线 `cordis_inspect` `Service.listService({ service: "web" })` 返回的 `WebSearchProvider` 仍为
   `{ id, title?, description?, available(), ready?(llmProvider), search(request: { query, maxResults?, llmProvider? }, signal?) }`。
   `web_search` 工具层虽把模型入参改为 `queries: string[]`（`dsh-tool-web/lib/index.js:361-366`），但 `runSearchQueries` 仍逐条调用
   `ctx.web.search({ query, maxResults, llmProvider }, signal)`（`:284-290`），提供方收到的 `request` 形状未变。
4. **`DeepSeekSearchProvider` 包装契约核对**：`available()` 现要求 `(apiKey 非空 || authorize 定义) && dispatchable(baseURL) &&
   isPositiveInteger(maxTokens) && isPositiveInteger(maxUses)`（`dsh-web-search-deepseek/lib/index.js:112`）；请求体发 `max_tokens`/`max_uses`，
   头带 `anthropic-version` 与 `x-api-key`/`authorization`（`:120-160,211-217`）。本插件 `searchDeepseek` 已显式传正整数 `maxUses`/`maxTokens`、
   非空 `apiKey` 与有效 `baseURL`，无需 `authorize`（不传时走 `api-key` 分支，`auth.revoked` 为 undefined，账号登出分支不可达）。
   错误消息 `(HTTP NNN)`（`:173`）、`no web_search_tool_result`（`:62`）、`unprocessable response body`（`:196`）、
   `search request failed`（`:169`）形状保持，本插件降级分类正则继续精确命中。`apiVersion`/`maxTokens` 行号（`:112,121,160`）亦未漂移。
5. **`ready()` 工具闸门更新链路兼容**：`dsh-tool-web` 的 `addWhenRouteReady`（`:32-82`）监听 `credentials/reference-updated`、
   `credentials/record-updated`、`web/providers-changed` 与 agent/model 事件重查 `ctx.web.searchReady(provider)`。`searchReady` 只调被选中
   provider 的 `ready()`（`dsh-web/lib/index.js:223-225,287-295`），本插件伞实例 `ready() -> available()` 本地零网络，满足契约。
6. **`internal/config` 与 volatile 热更新兼容**：cordis `4.2.2-alpha.3` `Context` 的 schema 校验经 Standard Schema
   `Config["~standard"].validate`（`@deepseek-ai/cordis/lib/index.js:287-292,874-877`），跨 schemastery 副本天然兼容；`waterfall` 同步分发，
   回调为 `(fiber, next)`、`this = null`（`:700-703,984-1001`）。`volatileEntries` 用 `Symbol.for("cosmokit.volatile.write")`
   全局符号识别引用（`@deepseek-ai/cosmokit/lib/index.js:83,116-118,125-142`），实测本地 schemastery `3.20.2-alpha.3` 产出物可被宿主 `cosmokit@1.10.2-alpha.3` 识别。
   loader `_commitVolatile`（`@deepseek-ai/cordis-plugin-loader/lib/index.js:774-806`）与 `loader/volatile-update` 发射逻辑未变。
7. **Client 卡片契约兼容**：在线 `cordis_inspect` Client `Slots.listSubTree({ root: "plugins.row.config" })` 实测为 `keyed`、`scope: root`、
   ownerProps `{ view: "summary" | "page", form?: ConfigPageForm }`，key 规则仍为 `<package>#<rowId>`（`@deepseek-ai/dsh-client-ui-plugin-manager/src/client/config-ledger.ts:49-51`）；
   卡片已实现 `props.view === "summary"` 分支（`lib/client.js:1286`）。`SettingsForm` / `SettingsFormModel(scope, specs, secrets)` /
   `settingsTextField` / `settingsNumberField` / `SettingsValueField` / `SettingsSecretField` 与 `configForms.get/whileServed`、
   `ctx.remote.settings.mutate` 均在 0.4.0-alpha.1 保持原签名（`@deepseek-ai/dsh-client-ui-primitives/src/client/settings-form/form-model.ts:201-205`、`@deepseek-ai/dsh-client-ui-settings/src/client/config-form.ts:123-132,278,302`、`@deepseek-ai/dsh-client-ui-primitives/src/client/settings-form/SettingsForm.tsx:26-38`）。
   `MAX_DESCRIBE_REFS = 64` 未变（`@deepseek-ai/dsh-api-settings-controller/lib/types/credentials.js:49-52`）。`credentials/reference-updated`
   仍在 `remote` 事件域（`@deepseek-ai/dsh-credentials/src/types.ts:88`，`ctx.remote.$on` 属性/事件名不变）。
8. **唯一命中代码面的变更**：`lib/client.js:1505` Cordis `inject` 中的关联服务键 `"remote.credentials"` → `"remote:credentials"`。
   `ctx.remote.credentials.set/describe` 与 `ctx.remote.$on(...)` 是 JS 属性访问，按指南明确保持不变。`package.json` 的
   `dsh.client.inject` 是模块图包名边，不是 Cordis 服务键，不改。

## Decision

1. **D1 支持窗口单轨迁到 `0.4.0-alpha.1` 族**：`engines.dsh` 与全部 `@deepseek-ai/dsh-*` peer 改为 `>=0.4.0-alpha.1 <0.5.0-0`；
   `cordis` peer 改为 `>=4.2.2-alpha.3 <5`（冒号关联服务键需要 4.2.2 键语法），`schemastery` peer 改为 `>=3.20.2-alpha.3 <4`。
   - 下界取精确运行版本（含 `-alpha.1` 后缀），上界保留 `-0` 哨兵并推进到 `<0.5.0-0`（挡住未审计的 `0.5.0-*` 预发布，放行整个 `0.4.x`）。
   - 实测宿主 `semver.satisfies` 在 `includePrerelease: true` 与默认 `false` 两种模式下：`0.4.0-alpha.1`/`0.4.0-alpha.2`/`0.4.0-rc.1`/`0.4.0`/`0.4.1`
     均为 `true`，`0.3.0-rc.5`/`0.3.0`/`0.5.0-alpha.1`/`0.5.0` 均为 `false`；cordis 与 schemastery 的 peer 范围对各自宿主精确版本在默认模式下亦为 `true`。
2. **D2 依赖基线全族对齐宿主精确版本**：`devDependencies` 全部 `@deepseek-ai/dsh-*` 精确钉 `0.4.0-alpha.1`，`cordis` `~4.2.2-alpha.3`，
   `schemastery` `~3.20.2-alpha.3`；`pnpm-workspace.yaml` 的 `overrides` 同步钉到上述精确版本并覆盖传递依赖族（含 `dsh-llm`），
   `minimumReleaseAgeExclude` 按 lockfile 实际解析出的新族包更新（`0.4.0-alpha.1`、`cordis@4.2.2-alpha.3` 等发布时间距当前不足 24h）。
   - 继续遵守 ADR-0008：`dependencies` 不加入任何 `@deepseek-ai/*` 包，profile 闭包保持干净；`pnpm-workspace.yaml` 的 overrides 不进 profile。
3. **D3 关联服务键迁移**：`lib/client.js` `inject` 的 `"remote.credentials"` 改为 `"remote:credentials"`，`tests/render.test.mjs` 同步断言；
   属性访问 `ctx.remote.credentials` 与 `ctx.remote.$on("credentials/reference-updated", ...)` 保持原样。
4. **D4 补丁本体不变、注释与文档如实同步**：`cordis.patch.yml` 继续写 `searchProvider: um-web-search` + `fetchProvider: http`（两者都是
   `WebRuntime.Config` 合法 volatile 键），但注释与 README/snippet/hardcode-index 改为 0.4.0-alpha.1 事实：base `web` 行仅写 `fetchProvider: http`、
   卸载后按路由回退 `deepseek-official`/`deepseek-search-api`、fetch 侧新增 `deepseek-fetch-api`、`searchProvider` 为 volatile 每次选择读取。
5. **D5 版本戳与回归门**：`package.json` `version` 与 `lib/index.js` `VERSION` 同步升至 `0.10.0`（延续 ADR-0004/0006 适配升 minor 的仓库惯例；
   仅工作区基版推进，改动记入 CHANGELOG `[Unreleased]`，**不打版本发布节、不 commit、不 tag、不 release**）。
   测试除更新窗口/inject 断言外，新增：真实 `@deepseek-ai/cordis` Context 下的 `internal/config` 作用域与 schema 校验集成测试、
   DeepSeek `max_uses`/`maxUses` 正整数回退与双认证头线格式断言、`inject` 不含 `.` 关联服务键的分隔符回归断言。

## Rationale

- **为什么不保留 `>=0.3.0-rc.4` 下界做成跨族窗口**：客户端改用 `:` 关联服务键后，依赖的是 cordis 4.2.2 的服务键解析语义；项目既定纪律为
  single-track（ADR-0007/0009 与 `pnpm-workspace.yaml` 注释），跨族混跑只会制造未测试矩阵。旧宿主用户继续使用 `0.9.0`。
- **为什么不只改 `engines.dsh` 而不升级本地 devDeps/overrides**：`link:` 安装下，`lib/index.js` 的裸导入从本仓库 `node_modules` 解析。
  若本地仍留 `dsh-web@0.3.0-rc.4` 与 `dsh-web-search-deepseek@0.3.0-rc.4`，插件会与宿主 `0.4.0-alpha.1` 的 `dsh-web`/`dsh-web-search-deepseek`
  形成双份模块实例；尽管跨 cosmokit volatile 已验证兼容，保持单一精确版本族仍是消除 `WebError` 身份分裂与 wire 契约漂移的最稳妥做法。
- **为什么不使用 semver 窗口 `<0.5.0`**：`dsh-app-boot` preflight `satisfies` 固定 `includePrerelease: true`（`dsh-app-boot/lib/index.js:1424`），
  裸 `<0.5.0` 会放行 `0.5.0-alpha.1`。`-0` 哨兵在两种 `includePrerelease` 模式下结果一致，更稳。

## Consequences

- 插件重新被 `0.4.0-alpha.1` preflight 接纳，`um-web-search` Host 行与 `um-dsh-websearch#um-web-search` Client 槽位可挂载。
- 仅支持 `>=0.4.0-alpha.1 <0.5.0-0` 的 DSH；`0.3.x` 宿主需留在 `0.9.0`（`0.3.0-rc.5` 发布于 `next` tag，同样不在本窗口内）。
- 关联服务键全面使用 `:` 新写法，摆脱对「后续破坏性版本将移除」的 `.`→`:` 兼容层（补丁 P19）的依赖。
- 既有业务逻辑（搜索链、并发合并、超时、缓存、卡片 UI）零改动；文档、注释、索引、CHANGELOG 同步到同一事实源。
