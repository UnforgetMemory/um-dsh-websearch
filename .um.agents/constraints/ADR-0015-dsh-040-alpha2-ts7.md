<!--
createdAt: 2026-12-26 17:01:52 +08:00 (本地时钟)
updatedAt: 2026-12-30 17:22:59 +08:00 (本地时钟)
-->
# ADR-0015: DSH 0.4.0-alpha.2 单轨适配与 TypeScript-first 源码

- 状态: Accepted（2026-12-26，本次 DSH alpha.2 升级）
- Supersedes: [ADR-0014](./ADR-0014-dsh-040-alpha1-adaptation.md) D1/D2/D5 中的 alpha.1 版本窗口、依赖族钉值与版本基线说明（D3/D4 及其余决策继续有效）
- Superseded by: D6（当前 0.11.2/rc.2 支持基线与共享 runtime closure；D3/D4 语义继续有效）
- 前置: [ADR-0014](./ADR-0014-dsh-040-alpha1-adaptation.md)（DSH 0.4.0-alpha.1 适配）· [ADR-0008](./ADR-0008-dsh-021-rc2-peer-only-closure.md)（官方包 peer/dev-only 闭包）· [ADR-0009](./ADR-0009-dsh-030-performance-visual.md)（`-0` 预发布上界哨兵）

## Context

`Fact`（历史，2026-12-26）：当时运行宿主为 **DSH `0.4.0-alpha.2`**。在线 `cordis_inspect` 的 `Runtime.getVersion` 返回 `0.4.0-alpha.2`；同一安装 ASAR 的 `@deepseek-ai/dsh/package.json:4` 也为 `0.4.0-alpha.2`。

`Fact`（历史，2026-12-26）：该宿主的核心依赖族已经推进到 `@deepseek-ai/cordis@4.2.2-alpha.4`（ASAR `node_modules/@deepseek-ai/cordis/package.json:4`）与 `@deepseek-ai/schemastery@3.20.2-alpha.4`（ASAR `node_modules/@deepseek-ai/schemastery/package.json:4`）。升级前工作区仍写着 alpha.1 / alpha.3 基线，manifest、锁文件与当前宿主不一致；本次已对齐。

`Fact`：DSH 的 `dsh-base` 在 alpha.2 的 `web` 行只写 `fetchProvider: http`（安装内 `@deepseek-ai/dsh-base/cordis.patch.yml:526-529`）。`@deepseek-ai/dsh-web` 仍声明 `searchProvider` 与 `fetchProvider` 两个 volatile 字段（`lib/index.js:126-129`），并在每次选择时读取 `searchProvider.get()`、按模型路由优先 `deepseek-official` 或 `deepseek-search-api`（`lib/index.js:231-238`）。因此插件补丁继续同时写 `searchProvider: um-web-search` 与 `fetchProvider: http`。

`Fact`：Host 与 Client 的维护源码已迁移到 TypeScript-first 入口 `src/index.ts` 与 `src/client.ts`；包入口和浏览器模块仍从 `lib/index.js` / `lib/client.js` 导出，Client 仍必须保持单文件 `window.__ModuleLoader__.load` wrapper。TypeScript 工具链固定为 `typescript@7.1.2`；`pnpm typecheck` 使用 `tsc -p tsconfig.json --noEmit`，`pnpm build` 使用 `scripts/build.mjs` 生成 `lib/` 构建产物，`pnpm build:check` 用 `--check` 校验生成物存在且与源码一致。

### 升级指南取舍

起点是仓库与上一份 ADR 已对齐的 `0.4.0-alpha.1`，目标是已发布的 `0.4.0-alpha.2`。按 `dsh-doc/references/upgrading.md` 的相邻版本规则，本次只检查安装内 `docs/upgrade-guide/v0.4.0-alpha.1/`；`v0.4.0-alpha.2/` 描述 alpha.2 之后的下一步变化，不属于本次升级。

- **已采用并复核**：
  - `v0.4.0-alpha.1/cordis-associate-colon/guide.md`：`lib/client.js` 的 Cordis `inject` 使用 `remote:credentials`；属性访问 `ctx.remote.credentials` 与 `ctx.remote.$on(...)` 保持点号。该迁移已由 ADR-0014 落地，本次确认在 alpha.2 仍成立。
  - `v0.4.0-alpha.1/cordis-event-options/guide.md`：插件源码与测试没有把布尔值作为 `ctx.on()` / `ctx.once()` 第三个参数；全局校验监听器继续使用 `{ global: true }` 对象选项。
- **按未命中使用面跳过**：`agent-carrier`、`auxiliary-models`、`compaction-pressure-trigger`、`job-registry-detach`、`new-file-preview-removal`、`pi-ai-1-11-model-catalog`、`subagent-parent-options` 与三个 `workspace-*` 指南。插件不使用这些服务、模型目录、持久化域或配置字段。

## Decision

### D1（历史，当前版本窗口由 D6 取代）：支持窗口迁移到 alpha.2 单轨

历史 alpha.2 版本的 `engines.dsh` 与全部 `@deepseek-ai/dsh-*` peer 为 `>=0.4.0-alpha.2 <0.5.0-0`；`@deepseek-ai/cordis` peer 为 `>=4.2.2-alpha.4 <5`；`@deepseek-ai/schemastery` peer 为 `>=3.20.2-alpha.4 <4`。

- 下界原样保留当前运行版的 `-alpha.2` 后缀，避免把更早的 alpha.1 族混入同一测试窗口。
- 上界继续使用 `<0.5.0-0` 哨兵。宿主 preflight 以 `includePrerelease: true` 比较（安装内 `@deepseek-ai/dsh-app-boot/lib/index.js:1424`）；裸 `<0.5.0` 会放行未经审计的 `0.5.0-alpha.*`。
- 这是 single-track 窗口：DSH `0.4.0-alpha.1` 及更早的 `0.4.x` 预发布不在本次支持面；DSH `0.3.x` 继续使用已发布的插件 `0.9.0`。

### D2（历史，local-link 分发模型由 D6 取代）：依赖族与 pnpm 白名单整体推进

历史 alpha.2 版本将所有 `@deepseek-ai/dsh-*` devDependency、`pnpm-workspace.yaml` 的 `overrides` 与 `minimumReleaseAgeExclude` 对齐到精确族基线 `0.4.0-alpha.2`；Cordis 使用 `~4.2.2-alpha.4` / override `4.2.2-alpha.4`，Schemastery 使用 `~3.20.2-alpha.4` / override `3.20.2-alpha.4`。本 ADR 的 local-link 开发模型继续遵守 ADR-0008：官方包通过 peer/dev-only 解析宿主安装目录的副本。`package.json` 的 `engines.node` 保持 `>=20`（当前 Desktop alpha.2 运行时实测 Node 24.22.3）。

### D3：TypeScript-first 源码与构建产物边界

1. `src/index.ts` 是 Host 维护源码，`src/client.ts` 是浏览器卡片维护源码；`lib/index.js` 与 `lib/client.js` 是 `pnpm build` 生成的发布/测试产物。
2. `typescript@7.1.2` 是唯一声明的 TypeScript 编译器。`pnpm typecheck` 执行 `tsc -p tsconfig.json --noEmit`；`pnpm build` 执行 `node scripts/build.mjs`，生成 `lib/*.js`；`pnpm build:check` 执行 `node scripts/build.mjs --check`，只比对不写盘。
3. 包的 `main` / `exports["."]` / `exports["./client"]` 继续指向 `lib/`；Client 不改成 bundler 输出，保留 `window.__ModuleLoader__.load` 单文件 wrapper，以满足 `tests/render.test.mjs` 与 `tests/render-visual.mjs` 的动态载入约定。
4. 设置命名空间 `um-web-search`、provider id 族与 `providers[]` 配置结构不变；这次迁移不改变 Host/Client 运行语义。

### D4：补丁层继续显式固定 web 搜索与抓取源

`cordis.patch.yml` 与用户模板继续写：

```yaml
- id: web
  config:
    searchProvider: um-web-search
    fetchProvider: http
```

id 定向 patch 仍整体替换目标行的 `config`；必须重述 `fetchProvider: http`，否则 alpha.2 新增的 `deepseek-fetch-api` 与本地 `http` 抓取源可能造成 `WEB_PROVIDER_AMBIGUOUS`。注释、README 与 hardcode index 同步 alpha.2 的 base 行路径 `dsh-base/cordis.patch.yml:526-529`。

### D5（历史回归门；当前 gate 见 package.json 与 D6）：回归门与文档事实

历史 `tests/boundary.test.mjs` manifest gate 固定 `HOST_RUNTIME = "0.4.0-alpha.2"` 与该时点依赖窗口；当前 gate 验证 rc.2 窗口、完整闭包和 peer/dev pins；只有检测到 live DSH environment 时才校验该宿主版本，CI 无 Desktop 时会明确 skip。README、CHANGELOG 与 hardcode index 说明 TypeScript-first 源码和构建流程，但不固定未经当次运行核实的 node:test / Playwright 用例总数。

旧 ADR（尤其 ADR-0014）保留为历史记录，不删除、不改写其当时的 alpha.1 事实。

## Consequences

- 历史宿主 `0.4.0-alpha.2` 能通过当时插件的版本 preflight，Host 行与 Client 槽位继续使用原有 id 和配置形状。
- 该次升级后，alpha.1 与 alpha.2 依赖族不再混装；当前依赖分发模型由 D6 更新，减少 Cordis/Schemastery/DSH 包的实例身份与 wire 契约漂移。
- 历史验证要求修改源码后手动 build 再跑 visual；当前 `pnpm test` 已聚合 build/typecheck/Node/pack smoke/Chromium，单独重跑视觉仍使用 `pnpm test:visual`。
- 精确测试数量以当次 runner 输出为准，文档不再传播没有证据的固定数字。

## Evidence

- Historical Runtime: `cordis_inspect host Runtime.getVersion` → `0.4.0-alpha.2` on 2026-12-26.
- Historical installed manifests: `@deepseek-ai/dsh/package.json:4` → `0.4.0-alpha.2`; `@deepseek-ai/cordis/package.json:4` → `4.2.2-alpha.4`; `@deepseek-ai/schemastery/package.json:4` → `3.20.2-alpha.4`。
- Web seam: `@deepseek-ai/dsh-base/cordis.patch.yml:526-529`; `@deepseek-ai/dsh-web/lib/index.js:126-129,231-238`。
- DeepSeek wrapper: `@deepseek-ai/dsh-web-search-deepseek/lib/index.js:110-135,160,169,194-196` retains the `maxUses`/`max_uses` contract and the error message shapes used by the plugin classifier.
- Upgrade guides: installed `docs/upgrade-guide/README.md` `v0.4.0-alpha.1` table; `cordis-associate-colon/guide.md`; `cordis-event-options/guide.md`.
### D6：local link 与 Git bundle 共用固定运行时闭包（2026-12-30）

`Fact`：Desktop profile 使用 `autoInstallPeers=false` 时，peer 不会自动安装；该仓库的 `package.json` 同时用于 local link 与 Git tarball，因此两种来源都需要同一固定 runtime closure。

`Decision`：共享 manifest 的 runtime `dependencies` 精确锁定 Cordis `4.3.0`、DSH `0.4.0-rc.2` 家族和 Schemastery `3.21.0`；local link 与 Git tarball 统一使用这一闭包，peer 范围仅保留兼容声明。当前 DSH `0.4.1-alpha.1` Desktop 的 local link 已由 live `plugin_manager`/Config inspect 验证 active/schema；这证明当前 Host load/config seam，但不等于未来所有 0.4.x 版本均已集成验证。

`Evidence / Guard`：当前 DSH `0.4.1-alpha.1` local-link plugin 为 `fiberPhase: active`，Config status 为 `schema`；`tests/git-distribution.test.mjs` 对 tarball 执行 `pnpm pack`、peers-disabled offline install、exports/file check 与 entry import。宿主版本或 seam API 变化时，必须重新做 live Desktop integration smoke 后才扩大兼容声明。
