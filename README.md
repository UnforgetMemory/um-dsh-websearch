<div align="center">

<img src="./Hero.png" width="900" alt="um-dsh-websearch — Exa + Parallel + DeepSeek 官方多源网页搜索 · DeepSeek Harness 插件" />

# 🌊 um-dsh-websearch

[![License: MIT](https://img.shields.io/badge/License-MIT-4d9fff?style=flat-square)](./LICENSE) [![DSH](https://img.shields.io/badge/DSH-%3E%3D0.4.0--alpha.2%20%3C0.5.0--0-4d9fff?style=flat-square)](https://github.com/deepseek-ai/deepseek-harness) [![Node](https://img.shields.io/badge/Node-%3E%3D22.19.0-2ea44f?style=flat-square)](https://nodejs.org) [![TypeScript](https://img.shields.io/badge/TypeScript-7.1.2-3178c6?style=flat-square)](https://www.typescriptlang.org/) [![Tests](https://img.shields.io/badge/tests-node%3Atest%20%2B%20Playwright-blueviolet?style=flat-square)](./tests) [![Lang](https://img.shields.io/badge/lang-CN%20%7C%20EN-8a6d3b?style=flat-square)](./README.en.md) <a href="https://ko-fi.com/unforgetmemory" target="_blank" rel="nofollow"><img src="https://img.shields.io/badge/donate-Ko--fi-ff5f5f?logo=ko-fi&style=flat-square" alt="Ko-fi" style="max-width:100%"></a>

**为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 提供的多源网页搜索插件** —— 一个 provider 之下，让 Exa、Parallel 与 DeepSeek 官方一起出海 🌊

🧭 有序 provider 链　·　🔀 双档位门控回退　·　🗝️ 多密钥策略　·　⚡ 并发扇出　·　💾 乐观缓存　·　🎨 官方 primitives 双语设置卡

[🌐 English](./README.en.md)　·　🇨🇳 简体中文

</div>

---

## 📖 目录

- [✨ 特性](#features)
- [🌍 支持的数据源](#sources)
- [📦 环境要求](#requirements)
- [🚀 快速开始](#quickstart)
- [⚙️ 配置](#config)
- [🔄 回退语义](#fallback)
- [🔐 凭据](#credentials)
- [🩺 故障排查](#troubleshooting)
- [🧪 测试](#tests)
- [🛠️ 开发与验证](#development)
- [🧩 开发版本](#devversions)
- [🚚 迁移说明](#migration)
- [🏛️ 架构决策与调研](#adr)
- [🙏 支持](#support)
- [📄 许可证](#license)

<a id="features"></a>

## ✨ 特性

- **🧭 多 provider 策略层** — `providers[]` 有序列表即优先级：每个数据源独立启停，`defaultProvider` 决定顺序链起点，主源被服务器拒绝时逐级降级
- **🔀 付费 / 免费双档位 + 门控回退** — 每个数据源各带一个付费 REST 档与一个免密钥匿名 MCP 档，各自独立开关；跨档必须**同时满足**「耗尽密钥的方向开关」与「目标档位已开启」，绝不擅自降级
- **🗝️ 多密钥策略** — 每个数据源可挂多条凭据引用，`ordered` 按序 / `random` 每次搜索洗牌；每把 key 单独控制 `allowFreeToPaid` / `allowPaidToFree`
- **⚡ 并发扇出** — `concurrency > 1` 时一次搜索以有界并发分发到全部启用源（provider × 档位，每档只用首选 key，最多 `concurrency` 个源在途），结果按 URL 去重合并；`= 1` 保持顺序回退链
- **💾 乐观缓存** — 内存结果缓存，1–86400 秒 TTL、64 条上限，配置或凭据变化即时失效
- **🤖 DeepSeek 官方接入** — 伞内使用 Anthropic 兼容 Messages 协议和插件自有 pinned transport，从不以官方 id 注册，`WEB_DUPLICATE_PROVIDER` 永不触发
- **🔒 凭据安全（`UM_WS_` 命名空间）** — 配置只存引用名，密钥本体留在凭据库或环境变量；引用默认带 `UM_WS_` 前缀与官方包隔离，旧引用值一次性拷贝迁移且**绝不删除**
- **🎨 官方 primitives 设置卡** — 卡片使用 DSH 官方 `SettingsForm` / `SettingsValueField` / `SettingsSecretField`，由插件自有表单模型管理暂存、校验和保存：插件页行内直接渲染总开关、默认源、并发、单源最久等待、缓存与 provider 列表，密钥值经官方凭据接口写入凭据库，密钥字面量绝不落设置文件
- **🛡️ 写前双闸校验** — 宿主侧按 `this` / 首参 fiber 的 `Config` 身份与插件名双重限定本插件行的预持久化瀑布 + 客户端保存前镜像校验：非法候选在离开浏览器前即被双语警示拦下，不会发出 settings 或 credential 写入；远程服务拒绝时保留草稿并显示失败

<a id="sources"></a>

## 🌍 支持的数据源

| 数据源 | 付费档（REST + 密钥） | 免费档（匿名 MCP） | 默认凭据引用 | 出厂状态 |
| --- | --- | --- | --- | --- |
| **Exa** 🥇 | `POST /search`<br />`https://api.exa.ai` | JSON-RPC 直发，工具 `web_search_exa`<br />`https://mcp.exa.ai/mcp` | `UM_WS_EXA_API_KEY` | ✅ 启用 · 默认源 |
| **Parallel** | `POST /v1/search`<br />`https://api.parallel.ai` | JSON-RPC 直发，工具 `web_search`<br />`https://search.parallel.ai/mcp` | `UM_WS_PARALLEL_API_KEY` | ⏸️ 停用 |
| **DeepSeek 官方** 🤖 | 伞内 Anthropic 兼容 Messages adapter<br />`https://api.deepseek.com/anthropic/v1` | — （强制关闭） | `UM_WS_DEEPSEEK_API_KEY` | ⏸️ 停用 |

<small>
MCP 传输使用协议版本 `2025-06-18`（JSON-RPC over streamable HTTP）；Parallel 端在 `initialize` 后额外发送 `notifications/initialized`。
结果片段双上限：请求侧 700 字符、本地留存 800 字符。REST 请求构造器在发送前截断 `numResults`（Exa / Parallel 均为 1–10）。
</small>

<a id="requirements"></a>

## 📦 环境要求

| 依赖 | 要求 |
| --- | --- |
| DeepSeek Harness | **≥ 0.4.0-alpha.2 且 < 0.5.0-0**（兼容当前 Desktop 0.4.0-rc.1；开发依赖基线为 alpha.2；本次适配见 [ADR-0015](./.um.agents/constraints/ADR-0015-dsh-040-alpha2-ts7.md)，历史窗口见 [ADR-0014](./.um.agents/constraints/ADR-0014-dsh-040-alpha1-adaptation.md) / [ADR-0009](./.um.agents/constraints/ADR-0009-dsh-030-performance-visual.md) / [ADR-0008](./.um.agents/constraints/ADR-0008-dsh-021-rc2-peer-only-closure.md)；0.3.x 宿主请使用 0.9.0） |
| Node.js | `>=22.19.0`（undici pinned transport；当前 Desktop 运行时更高） |
| TypeScript（仅源码开发/构建） | 7.1.2（devDependency；`pnpm typecheck` 类型检查、`pnpm build` 构建） |

> ⚠️ **为什么是 `>=0.4.0-alpha.2 <0.5.0-0`，以及旧桌面安装何时需要重装**
> `0.4.0-alpha.1 → 0.4.0-alpha.2`：下界原样带 `-alpha.2` 后缀以匹配开发基线（当前 live 已验证 `0.4.0-rc.1`）；上界 `<0.5.0-0` 用 `-0` 哨兵挡住未审计的 `0.5.0-*` 预发布（宿主 preflight 用 `includePrerelease: true` 比较，裸 `<0.5.0` 会放行 `0.5.0-alpha.x`），同时接纳整个 `0.4.x`。Cordis peer `>=4.2.2-alpha.4 <5`、Schemastery peer `>=3.20.2-alpha.4 <4`，开发依赖、`pnpm-workspace.yaml` 的 `overrides` 与 `minimumReleaseAgeExclude` 全族对齐开发基线 `0.4.0-alpha.2`、`cordis@4.2.2-alpha.4`、`schemastery@3.20.2-alpha.4`（[ADR-0015](./.um.agents/constraints/ADR-0015-dsh-040-alpha2-ts7.md)）。这是 single-track 窗口：`0.4.0-alpha.1` 及更早的 `0.4.x` 预发布不在内，`0.3.x` 宿主请使用 0.9.0。
> 🧱 **TypeScript-first**：Host 装配/策略以 `src/index.ts` 为入口、端点/传输/错误/结果/协议/后端拆在 `src/host/**`，浏览器半边以 `src/client.ts` 为维护源码；`pnpm build`（TypeScript 7.1.2，`scripts/build.mjs`）生成完整的 `lib/` 树（`lib/index.js`、`lib/client.js`、`lib/host/**`）；包入口、设置卡单文件 wrapper、`um-web-search` 命名空间与 `providers[]` 结构保持不变。`pnpm typecheck` 执行严格 `tsc -p tsconfig.json --noEmit`；客户端构建产物仍保持 `window.__ModuleLoader__.load` 单文件形态。
> `0.3.x → 0.4.0-alpha.1`（历史，ADR-0014）：旧窗口 `<0.4.0-0` 会拒绝 `0.4.0-alpha.1`（`incompatible-version`，bundle 被整包跳过）。当时新下界原样带 `-alpha.1` 后缀；客户端 `inject` 的关联服务键改为 `remote:credentials`（cordis 4.2.2 的 `:` 键语法），依赖基线与锁文件全族对齐 `0.4.0-alpha.1`（[ADR-0014](./.um.agents/constraints/ADR-0014-dsh-040-alpha1-adaptation.md)）。
> `0.2.1 → 0.3.0`：cordis 4.2.1 把 `internal/config` 瀑布的调用形态从 `waterfall(fiber, 事件, config, next)` 改成 `waterfall(事件, fiber, next)`——监听器里的 fiber 从 `this` 移到首参，`this` 变成 `undefined`。旧代码只读 `this` 上的 runtime 做作用域判别，于是在 0.3 宿主上**校验静默失效**（能加载、能搜索，但跨字段不变量不再生效）。当前实现同时兼容 `this` 与首参 fiber 两种形态（ADR-0009 D2）。
> `0.1.7 → 0.2.0`：预发布版只被同 `[major,minor,patch]` 元组的比较器命中，旧窗口会把运行时闭包解析到 0.1.7-rc.2（ADR-0007）。
> `0.2.0 → 0.2.1`：0.7.0 仍把官方包写在 `dependencies`，在 0.2.1 桌面版下闭包被钉在 0.2.0-rc.2；0.2.1 新增的「精确版本」兼容性 preflight 按 **profile 实际解析到的副本**判定，把 `web` 行整行禁用 → `ctx.web` 缺席 → `tool-web (@deepseek-ai/dsh-tool-web): waiting for web`（ADR-0008）。
> 修复：官方包改为 **peer + dev-only**（profile 的 `autoInstallPeers: false` 使它们不进入依赖闭包），运行时由 DSH 安装目录提供。**从 0.7.0 或更早版本升级、且 profile 曾 hoist 官方副本的桌面端必须「卸载 → 重装」**（hoisted 的官方副本不会自动消失）；0.7.1 及之后的 peer/dev-only 安装可直接重新组合或重启。重装会把插件行恢复为出厂配置，请在设置卡里重新填写一次。

<a id="quickstart"></a>

## 🚀 快速开始

```powershell
# 如果 Desktop 未把 dsh 加入 PATH，直接使用随应用安装的 CLI
$dsh = "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd"
& $dsh plugin --profile web add (Get-Location).Path                 # 本地 checkout
& $dsh plugin --profile web add github:UnforgetMemory/um-dsh-websearch
```

如果 `dsh` 已在 PATH 中，也可以使用简写：

```powershell
dsh plugin --profile web add <本仓库路径>
```

安装后重启，在 **设置 → 插件 → UM 网页搜索** 打开 `enabled`（出厂默认关闭）。

### 🧰 安装即接管默认搜索

本包声明了 `dsh.bundle`，`dsh plugin add` 会把它追加进 `dsh.profile.bundles` 并自动挂载自带的补丁层（`cordis.patch.yml`），无需再往 profile 手工插行：

```yaml
- insert:
    - id: um-web-search
      name: um-dsh-websearch

# 自动接管 web 行的搜索后端（安装即生效，卸载随层移除）
- id: web
  config:
    searchProvider: um-web-search
    fetchProvider: http
```

安装即接管默认搜索；卸载本 bundle 后 `searchProvider` 覆盖随层移除，回到 base 的路由感知默认（DeepSeek 模型路由优先 `deepseek-official`，其他路由优先 `deepseek-search-api`）。部署如需固定其他后端，在 profile 的 `cordis.patch.yml` 显式写 `web` 行即可（后层覆盖前层，**同样要重述想保留的全部键，尤其 `fetchProvider: http`**）——模板见 [`cordis.patch.snippet.yml`](./cordis.patch.snippet.yml)。

> ⚠️ 按 id 定向的 patch **整体替换**目标行的 `config`（不是深合并），所以自定义覆盖必须写全想保留的键。DSH 0.4.0-alpha.2 的 base `web` 行 `config` 只预写 `fetchProvider: http`（`dsh-base/cordis.patch.yml:526-529`；`searchProvider` 仍是 `WebRuntime.Config` 的 volatile 键、只是 base 未预填）；漏写 `fetchProvider` 会把它静默删掉，而 0.4 的 `web-deepseek-api` 还会注册 `deepseek-fetch-api` 抓取源，多抓取源并存且未指定时 `web_fetch` 就会报 `WEB_PROVIDER_AMBIGUOUS`。

> ⚠️ **接管窗口**：出厂默认 `enabled: false`，接管之后、开启 `enabled` 之前搜索不可用 —— `web` 行已指向本插件，关闭状态下搜索返回 `WEB_PROVIDER_CONFIGURED_UNAVAILABLE`。安装后请立即在设置卡开启 `enabled`。

> 📌 **迁移提示**：若你按旧版 README 手工插过 `id: web-search-exa` 的注册行，请先从 profile 的 `cordis.patch.yml` 删除该行，否则 bundle 层挂载后会与新行同时存在、插件被重复加载。

### 🖥️ Desktop（桌面版）

desktop profile 由 Electron 应用独占管理。桌面内置的 dsh 命令（菜单栏「Manage dsh command」安装，或 `resources\runtime\cli\bin\dsh.cmd`）只放行 `plugin` 子命令，其余命令（如 `--dump-config`）对 desktop profile 一律拒绝。桌面端安装/更新即走上述同款 `dsh plugin --profile desktop add …`，或在应用的插件管理 UI 里操作；装完重启桌面应用生效。

<small>注意 pnpm 11 默认的 24 小时 release-age 门会拦住刚发布的 `0.4.0-alpha.2`（以及同批 `cordis@4.2.2-alpha.4` 等预发布包）：源码安装解析最新预发布族时，`pnpm-workspace.yaml` 需要 `minimumReleaseAgeExclude` 白名单（本仓库同款列表，[ADR-0015](./.um.agents/constraints/ADR-0015-dsh-040-alpha2-ts7.md)，历史见 [ADR-0014](./.um.agents/constraints/ADR-0014-dsh-040-alpha1-adaptation.md)）。本地 checkout 通过 `link:` 挂载前请先 `pnpm install && pnpm build` 生成 `lib/` 构建产物。</small>

<a id="config"></a>

## ⚙️ 配置

设置在 **设置 → 插件 → UM 网页搜索** 卡片里编辑，落盘到 profile patch 中 `um-web-search` 行的 `config`。表单由插件导出的 `Config` schema 派生；可实时生效的字段声明为 volatile（`enabled`、`defaultProvider`、`concurrency`、`sourceTimeoutSeconds`、`cache`、`providers`）——保存后无需重挂插件，下一次搜索即生效。

### 🌐 全局

| Key | 默认值 | 说明 |
| --- | --- | --- |
| `enabled` | `false` | 插件总开关 |
| `defaultProvider` | `exa` | 顺序链起点（须为某 provider 的 `id`） |
| `concurrency` | `1` | `1` = 顺序回退链；`2–8` = 有界并发扇出所有启用源，最多同时运行对应数量的源 |
| `cache.enabled` | `false` | 内存结果缓存开关 |
| `cache.ttlSeconds` | `60` | 缓存保鲜时长（1–86400 秒） |
| `sourceTimeoutSeconds` | `24` | 单个数据源最长允许耗时，超时即放弃该次尝试（10–3600 秒；整次搜索默认预算 55 秒） |

### 🧱 Provider（`providers[]`，数组索引 = 优先级）

| Key | 说明 |
| --- | --- |
| `id` | provider 标识（内置：`exa` / `parallel` / `deepseek`） |
| `name` | 显示名（设置卡列表与角色徽章用） |
| `enabled` | 本 provider 启停 |
| `primaryTier` | 首选档位：`free`（匿名 MCP）或 `paid`（REST + 密钥） |
| `paid.enabled` / `paid.baseURL` | 付费档开关与 REST 端点 |
| `free.enabled` / `free.baseURL` | 免费档开关与匿名 MCP 端点（deepseek 强制关闭） |
| `keys[].ref` | 凭据引用名，自动生成 `UM_WS_<ID>_API_KEY`，追加的依次为 `_1`、`_2`… |
| `keys[].enabled` | 该密钥启停 |
| `keys[].allowFreeToPaid` / `.allowPaidToFree` | 该密钥的双向跨档门控开关 |
| `keysStrategy` | `ordered`（数组序）/ `random`（每次搜索洗牌） |
| `numResults` | 默认结果数 1–20（Exa / DeepSeek 默认 5，Parallel 默认 10）；REST 请求构造器会对 Exa / Parallel 截断到 1–10 |
| `params` | Exa `searchType`（`auto` / `neural` / `keyword`）；Parallel `mode`（`turbo` / `fast` / `basic` / `advanced`）；DeepSeek `model`（默认 `deepseek-v4-flash`）与 `maxUses`（默认 5） |

> 🔒 自定义付费端点必须使用 HTTPS；匿名 MCP 可使用显式允许的公共 HTTP(S) 端点。字面量回环、私网、link-local、metadata、IPv6 特殊/转换前缀、userinfo/query/fragment、DNS 解析到私网和非 HTTP(S) 地址会在运行时拒绝，直接连接会固定到预检地址且禁止重定向；单个上游响应体超过 2 MiB 会在读取时取消。代理路径遵循 DSH 的出站代理策略，代理本身必须可信。

> 部署边界：使用代理时，代理可以代表请求方解析目标地址；请在 DSH 出站代理或网络防火墙继续配置目标 allowlist。

> 📌 **手写数组的注意点**：数组元素不能声明 volatile（schemastery 限制），所以 `providers` 是**整数组** volatile、`cache` 是**整对象** volatile，设置服务只能整体写入 —— 手工在 profile patch 里改 provider 列表时请一次写全整个数组。

### 🎨 设置卡界面

插件页里该行先显示一行**有效策略摘要**（启用源顺序 → 并发数；全部关闭时提示不可用），展开后是官方 `SettingsForm`：

- **总开关、默认源、并发、单源最久等待、缓存** —— 行内直接编辑；单源默认 24 秒，整次搜索默认预算 55 秒
- **provider 列表** —— 每行带角色徽章（`默认` / `备用` / `停用`）、↑↓ 排序、启停开关与「详细配置…」
- **详细配置** —— 在 Modal 里编辑单个 provider 的档位、端点、密钥与参数，每把 key 显示**已配置 / 未配置**徽章

<a id="fallback"></a>

## 🔄 回退语义

### 顺序模式（`concurrency = 1`）

```text
 首选档位 ──▶ 同档 keys（按 keysStrategy）
    │
    ├─ 门控跨档 ──▶ 另一档位的 keys
    │        ▲
    │        └─ 需同时满足「当前 key 方向开关 ∧ 目标档位已开启」
    │
    └─ 本 provider 终态失败 ──▶ 下一个 provider
```

### 并发模式（`concurrency > 1`）

所有启用源（provider × 档位，每档只用首选 key）进入有界 worker pool，最多同时运行 `concurrency` 个源；单源失败不影响其他源，成功结果按 URL 去重合并。这里没有「回退」概念 —— 免费档是否参与由其自身开关决定。

### 什么会触发回退

| ✅ 触发回退 | ❌ 永不回退 |
| --- | --- |
| 401 / 402 / 403 / 429 / 5xx（服务端拒绝） | 调用方取消（`WEB_ABORTED`） |
| 单源超时（`sourceTimeoutSeconds` 用尽） | 密钥缺失（`CREDENTIAL_MISSING`） |
| | 客户端 4xx（含 422） |
| | 契约错误（响应不符合 API 形状） |
| | 网络失败 |

<small>「调用方取消」与「单源超时」都是 `WEB_ABORTED`，但语义不同：前者是整次搜索停止（终态），后者只说明**这一次尝试**没救了，链会换下一个档位/数据源继续。两者都不进缓存；此外并发模式下只要有源因超时被放弃，本次合并结果整体不进缓存（部分答案不该被钉死整个 TTL）。</small>

<small>DeepSeek 由插件自有 Anthropic Messages adapter 直接处理：HTTP 401/402/403/429/5xx 按上表判定；`web_search_tool_result_error` 的配额/限流/不可用错误可降级，非法输入、畸形响应和网络失败不降级。工具错误不再被当作空成功结果。</small>

<a id="credentials"></a>

## 🔐 凭据

- **📝 设置卡里直接输入密钥值** —— 保存时经官方凭据接口（`ctx.remote.credentials.set(ref, value)`，位置参数）写入 **DSH 凭据库**，配置只存自动生成的**引用名**，密钥字面量绝不落设置文件。**留空 = 保持当前已存密钥。**
- **🛡️ 防泄露** —— 页面只知「是否非空白地配置了密钥」（已配置 / 未配置徽章，来自 `ctx.remote.credentials.describe([refs])`），已存值**绝不回显**；空白串不算已填写，写入前 trim。
- **🔑 引用名自动生成** —— 每个 provider 的第一把 key 用 `UM_WS_<ID>_API_KEY`，追加的 key 依次为 `_1`、`_2`…（添加时生成、此后稳定不变，与官方包共享的 `EXA_API_KEY` / `DEEPSEEK_API_KEY` 等显式隔离）。
- **🗂️ 也可手工存入凭据库**（设置 → Models 页的 API 密钥区）或作为启动环境变量注入 —— 引用名对上即可用。被环境变量遮蔽的引用为只读（`writable: false`），卡片会拒绝写入。
- **🌍 免密钥玩法** —— 开启某 provider 的免费档（`free.enabled`）即走公共 MCP，无需任何密钥。
- **🚀 DeepSeek 官方快速启用** —— 在设置卡输入 key（自动写入 `UM_WS_DEEPSEEK_API_KEY`）→ 开启 `deepseek` provider 的付费档 → 保存即生效。
- **🧹 旧凭据迁移** —— 旧默认引用 `EXA_API_KEY` / `PARALLEL_API_KEY` 的值会自动拷贝到 `UM_WS_EXA_API_KEY` / `UM_WS_PARALLEL_API_KEY`（**仅拷贝，绝不删除旧引用**）。

<a id="troubleshooting"></a>

## 🩺 故障排查

| 现象 | 原因与解法 |
| --- | --- |
| 搜索返回 `WEB_PROVIDER_CONFIGURED_UNAVAILABLE` | 总开关关闭。`web` 行已指向本插件，`enabled` 为 `false` 时不回退其他后端；在设置卡开启 `enabled` |
| `web_fetch` 报 `WEB_PROVIDER_AMBIGUOUS` | profile 的 `web` 行 `fetchProvider` 被漏写删除（patch 整体替换语义）。写全需保留的键（含 `fetchProvider: http`） |
| 未配置 `searchProvider` 时搜索报 `WEB_PROVIDER_AMBIGUOUS` 或选到官方源 | 0.4 seam 在未配置 `searchProvider` 时先选当前模型路由偏好的可用官方源（`deepseek-official` 或 `deepseek-search-api`），再选唯一可用源，多可用且无路由偏好源时抛 `WEB_PROVIDER_AMBIGUOUS`。本插件还注册 `um-web-search` 与共享可用性的兼容别名 `exa`，因此只启用本插件时也可能出现两个可用 id；本 bundle 已默认写 `searchProvider: um-web-search`，手工挂载或改回自动选择时需按需显式写该键 |
| 设置卡保存被拒并弹出双语警示 | 客户端写前校验拦下了非法候选（重复 / 空白的 provider id、重复 / 非法 / 失效的 key 引用、不可用的 key 值、越界并发、不在列表中的默认源或错误的结构化草稿）。按提示修正后重试 —— 这类候选不会发出 settings 或 credential 写入；远程服务拒绝会保留草稿并显示失败 |
| 参数编辑被拒或保存后提示参数无效 | 数字、布尔值或 JSON 参数无法还原为原有类型；修正输入后再保存，卡片会保留草稿而不会写入字符串 |
| 自定义端点显示不可用 | 端点必须是 HTTP(S) 地址；字面量回环、私网、link-local、metadata、IPv6 特殊/转换前缀、userinfo/query/fragment 和非 HTTP(S) 目标会被拒绝。需要内网服务时使用受控公网网关 |
| 上游返回超大响应 | 单个 HTTP/MCP/DeepSeek 响应体超过 2 MiB 会在读取时取消并报 `WEB_PROVIDER_ERROR`；缩小 provider 返回内容后重试 |
| 已存 `providers` 显示为内置默认并带双语警示 | 存的值是对象而非数组（旧格式或其他插件写入）。卡片以内置三源回退渲染，并拒绝保留该形状的保存 |
| 配好了数据源但仍报不可用 | 依次检查：总开关、provider `enabled`、档位开关、密钥是否存在且未被环境变量遮蔽为只读 |
| 想换回官方搜索后端 | 卸载本插件（bundle 层随包移除即回到路由感知默认 `deepseek-official` / `deepseek-search-api`），或在 profile patch 显式写 `web` 行（写全 `fetchProvider`） |

<small>组合验证（未加入 PATH 时先执行前文的 `$dsh = …`）：`& $dsh --profile web --dump-config | Select-String um-web-search`。运行时语义：`searchProvider` 是 volatile 字段，每次选择提供方时读取 `config.searchProvider.get()`（仅环境变量 `DSH_WEB_SEARCH_PROVIDER` 在构造期快照）；`enabled` 开关热切换控制本插件的 `available()`。</small>

<a id="tests"></a>

## 🧪 测试

### 🖥️ 主机测试（node:test）

```powershell
pnpm test
```

| 文件 | 覆盖范围 |
| --- | --- |
| `tests/plugin.test.mjs` | 策略状态机、缓存、降级语义、并发扇出、DeepSeek adapter、`UM_WS_` 迁移、`apply` 挂载、瀑布作用域与真实 cordis 引擎校验集成 |
| `tests/boundary.test.mjs` | 边界与契约：链式降级、clamp、端点安全、缓存逐出、state machine 细节、manifest 窗口、依赖族版本与 TypeScript-first 工具链契约 |
| `tests/render.test.mjs` | 浏览器半边（`src/client.ts` 的构建产物 `lib/client.js`）在 React stub + 官方 primitives stub 上的渲染、path op、写前校验与保存竞态契约 |
| `tests/version.test.mjs` | dev 版本链路 |

### 🎬 视觉交互测试（Playwright）

```powershell
pnpm build                 # 视觉 fixture 读取 lib/client.js 构建产物
pnpm test:visual           # 生成 fixture + 跑断言
pnpm test:visual:update    # 刷新快照基线
```

- fixture 生成器 `tests/render-visual.mjs` 产出单页 `tests/visual/fixtures/card.html`：内联构建产物 `lib/client.js`（源码 `src/client.ts`）+ 最小 React + 官方 primitives 桩 + mock DSH 客户端 ctx（`configForms` / `remote.credentials` / `slots` / `locale`），所有调用记入 `window.__testLog`
- 覆盖插件自有的组合与交互（挂载时机、暂存与保存的 path op、provider 排序、密钥写入与徽章、校验阻断）；官方组件自身的像素不在断言范围内
- 更新快照基线前，改过 fixture 需先跑 `node tests/render-visual.mjs` 重新生成页面

> 测试以 `lib/` 构建产物为被测对象（维护源码在 `src/`）。`pnpm test` 会先执行 `pnpm run build` 与 `pnpm run typecheck`，再运行 node:test；`pnpm test:visual` 会先通过 `build:check` 确认客户端产物与源码一致。本文不固定用例数量，以当次 runner 输出为准。

<a id="development"></a>

## 🛠️ 开发与验证

在仓库根目录运行完整开发门禁：

```powershell
pnpm install
pnpm typecheck
pnpm build
pnpm build:check
pnpm exec prettier --check .
pnpm test
pnpm test:visual
pnpm pack --dry-run --json
pnpm audit --audit-level=high
```

`src/index.ts`（Host 装配/策略）与 `src/client.ts`（浏览器卡片）是维护源码，Host 的端点、传输、错误、结果、协议与 backends 拆在 `src/host/`；使用 **TypeScript 7.1.2** 的严格类型检查：
`pnpm typecheck` 执行 `tsc -p tsconfig.json --noEmit`；`pnpm build` 执行 `node scripts/build.mjs`，完整发布 `lib/index.js`、`lib/client.js` 与 `lib/host/**` 树。`tests/` 与视觉 fixture 读取 `lib/` 构建产物，修改 `src/` 后请先 `pnpm build`
再测试或 link 到 DSH profile。严格类型与模块边界见 [ADR-0017](./.um.agents/constraints/ADR-0017-strict-types-host-modules.md)。

本地 checkout 可以直接 link 到 DSH 的 `web` profile：

```powershell
$dsh = "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd"
& $dsh plugin --profile web add (Get-Location).Path
& $dsh plugin --profile web list --depth 0 --json
& $dsh --profile web --dump-config |
  Select-String -Pattern 'um-dsh-websearch|um-web-search|searchProvider|fetchProvider' -Context 1,1
```

组合配置应包含 `um-web-search`，并显示 `searchProvider: um-web-search` 与
`fetchProvider: http`。修改 link 目录后，重新组合 profile，再刷新或重启 DSH Web
页面；不要把 `dsh --dump-config --help` 当作合法命令，配置导出不接受 app 参数。

> 视觉测试使用项目自带的最小 React / primitives 桩，验证插件自己的组合与交互；它不替代真实 DSH 页面中的框架组件像素检查。

<a id="devversions"></a>

## 🧩 开发版本

dev 构建使用「基版 + 版本码」方案：

```powershell
pnpm dev:version          # 生成形如 <base>.<yyyyMMddHHmmss>（基版 + 14 位版本码）
pnpm dev:version:reset    # 还原为基版
```

- 版本码秒级唯一、严格单调；脚本同步 `package.json`、`src/host/constants.ts` 与 `lib/host/constants.js` 的 `VERSION`，失步即硬报错
- `scripts/dev-version.mjs` 同时预检并同步 `src/host/constants.ts` 与生成产物 `lib/host/constants.js` 的 `VERSION`；`node scripts/dev-version.mjs --check` 只做预检不写文件，任何目标缺失或版本不一致都会在写入前硬失败
- 历史记录在本地 `.um.agents/memory/`（不入库）
- **dev 版本不提交、不打 tag、不进 CHANGELOG** —— 提交/发布仅针对基版

<a id="migration"></a>

## 🚚 迁移说明

> 以下小节记录历史版本迁移。新安装请以“环境要求”和“快速开始”为准。

### 0.6.x → 0.7.0

| 变更 | 影响 |
| --- | --- |
| 需要 DSH ≥ 0.1.7-alpha.2 | 本版按 0.1.7 的设置子系统重写，0.1.1-rc.2 系列不再支持 |
| 旧设置命名空间不再读取 | 0.6.x 存在 `web-search-exa` 命名空间；0.1.7 起设置存进 profile patch 的**行 `config`**，命名空间 = Loader 行 id = `um-web-search`。旧段**不会被导入**，升级后设置回落出厂默认，请在**设置 → 插件 → UM 网页搜索**卡片里重新填写一次 |
| 旧扁平配置键仍可兜底 | `preferred`、`exaEnabled`、`allowAnonymous`… 这组 0.6.0 之前的扁平键，在 `providers` 仍是出厂默认时会被读一次并合成 `providers[]`（零存储迁移）；新卡片保存过一次后，写回的正是合成结果，这些旧键即退化为**惰性残留**（设置服务无法清除非 volatile 键），不再影响行为 |
| 卡片 UI 重建 | 自研 CSS / Modal / 手风琴 / 自研类名与像素基线全部退役，改用官方 primitives；交互入口与视觉呈现随之改变 |

### 0.7.0 窗口修订（ADR-0007）

依赖窗口收窄为 `>=0.2.0-rc.1 <0.3.0`（0.1.7 系列不再支持）；测试/开发基线对齐 `0.2.0-rc.2` —— devDependencies 与 overrides 全族迁移，`SettingsFormModel` 镜像已对照 `dsh-client-ui-primitives@0.2.0-rc.2` 逐行复核（语义未变）。

### 0.2.0 → 0.2.1 桌面版适配（ADR-0008）

| 变更 | 影响 |
| --- | --- |
| 官方包不再随插件安装 | `dependencies` 清空，`@deepseek-ai/*` 只做 peer 声明；profile 的 `node_modules/@deepseek-ai` 下不再出现 `dsh-*` 副本，运行时一律使用 DSH 安装目录自带版本 |
| 必须「卸载 → 重装」 | 旧安装已在 profile 里 hoist 了 0.2.0-rc.2 官方包，只升级版本不会清除；请在插件管理 UI（或 `dsh plugin --profile desktop remove` 后 `add`）重装，再重启桌面应用 |
| 重装后设置回落出厂 | 卸载会移除 `um-web-search` 行及其 `config`；重装后请在 **设置 → 插件 → UM 网页搜索** 重新填写一次 providers / 密钥引用 |
| 无代码或补丁层迁移 | `cordis.patch.yml` 的行覆盖语义、设置命名空间 `um-web-search`、`web` 行接管行为均不变 |

### 0.2.1 → 0.3.0 桌面版适配（ADR-0009）

| 变更 | 影响 |
| --- | --- |
| 支持窗口收窄到 0.3.0-rc.4 | `engines.dsh` 与全部 `dsh-*` peer 改为 `>=0.3.0-rc.4 <0.4.0-0`（`-0` 哨兵挡住 0.4.0 预发布：宿主 preflight 用 `includePrerelease: true`，裸 `<0.4.0` 会放行 `0.4.0-rc.x`），cordis `>=4.2.1`、schemastery `>=3.20.1`；仍停留在 0.2.x 桌面端的部署请留在 0.7.1 |
| 写前校验在 0.3 宿主上真正生效 | cordis 4.2.1 改了 `internal/config` 瀑布形态（fiber 从 `this` 移到首参），旧代码的作用域判别在 0.3 上恒不匹配 → 校验静默失效；本版同时识别两种形态 |
| 并发扇出收敛 | 并发模式由「provider × 档位 × key」改为「provider × 档位（每档只用首选 key）」，一次搜索的上游请求数最多从 18 降到「启用 provider 数 × 启用档位数」；其余 key 仍作为顺序回退 |
| 结果缓存改 LRU | 命中会刷新新鲜度，过期条目在写入时被清扫；热点查询不再被冷条目挤掉 |
| 设置卡重排 | 表单分为「运行行为」与「数据源」两组，数据源行显示档位端点摘要；提示文字改用 `rem` 随系统文字缩放；校验横幅改为实时区域；详细配置弹窗仅在打开时挂载并自动聚焦内容 |
| 无需重装即可生效的条件 | 若 profile 里没有 hoist 过官方包（0.7.1 起即如此），直接升级并重启即可；否则仍走「卸载 → 重装」 |

### 0.4.0-alpha.1 → 0.4.0-alpha.2 与 TypeScript-first（ADR-0015）

| 变更 | 影响 |
| --- | --- |
| 支持窗口迁至 0.4.0-alpha.2 族 | `engines.dsh` 与全部 `dsh-*` peer 改为 `>=0.4.0-alpha.2 <0.5.0-0`（`<0.5.0-0` 哨兵挡住 `0.5.0-*` 预发布、放行整个 `0.4.x`），cordis peer `>=4.2.2-alpha.4 <5`、schemastery peer `>=3.20.2-alpha.4 <4`；`0.4.0-alpha.1` 及更早宿主不在本窗口内，`0.3.x` 请继续使用插件 0.9.0 |
| TypeScript-first 源码与构建 | Host `src/index.ts`、Client `src/client.ts` 成为维护源码；TypeScript 7.1.2 负责 `pnpm typecheck`（`tsc -p tsconfig.json --noEmit`）与 `pnpm build`（`scripts/build.mjs` → `lib/index.js` / `lib/client.js`）。包入口 `main`/`exports`、单文件 `window.__ModuleLoader__.load` 卡片形态、`um-web-search` 设置命名空间与 `providers[]` 结构不变；修改源码后需重新 `pnpm build` |
| 依赖基线全族对齐 | devDependencies、`pnpm-workspace.yaml` 的 `overrides` 与 `minimumReleaseAgeExclude` 全族迁至 `0.4.0-alpha.2` / `cordis@4.2.2-alpha.4` / `schemastery@3.20.2-alpha.4`，官方包仍为 peer/dev-only |
| base `web` 行与补丁语义不变 | 0.4.0-alpha.2 的 base `web` 行仍只写 `fetchProvider: http`（`dsh-base/cordis.patch.yml:526-529`）；本插件补丁继续写 `searchProvider: um-web-search` + `fetchProvider: http`，安装即接管行为不变 |
| 升级方式 | 从 peer/dev-only 闭包升级无需卸载重装：更新代码/依赖后 `pnpm install && pnpm build`，重新组合 profile 或重启桌面端即可；设置命名空间与配置结构不变，原配置保留 |

### 0.3.x → 0.4.0 桌面版适配（ADR-0014）

| 变更 | 影响 |
| --- | --- |
| 支持窗口迁至 0.4.0-alpha.1 族 | `engines.dsh` 与全部 `dsh-*` peer 改为 `>=0.4.0-alpha.1 <0.5.0-0`（`<0.5.0-0` 哨兵挡住 `0.5.0-*` 预发布、放行整个 `0.4.x`），cordis peer `>=4.2.2-alpha.3 <5`、schemastery peer `>=3.20.2-alpha.3 <4`；0.3.x 宿主请继续使用插件 0.9.0 |
| 客户端关联服务键改用 `:` | 客户端 `inject` 的 `remote.credentials` 改为 `remote:credentials`（`dsh-client-ui-settings` 等模块图包名边不变）；密钥读写与监听行为对用户不变 |
| base `web` 行与默认选择变化 | 0.4 base `web` 行只写 `fetchProvider: http`，未配置 `searchProvider` 时按模型路由选 `deepseek-official` / `deepseek-search-api`，并新增 `deepseek-fetch-api` 抓取源；本插件补丁仍写 `searchProvider: um-web-search` + `fetchProvider: http`，安装即接管行为不变 |
| 依赖基线全族对齐 | devDependencies / overrides / `minimumReleaseAgeExclude` 全族迁至 `0.4.0-alpha.1`（`cordis` `4.2.2-alpha.3`、`schemastery` `3.20.2-alpha.3`），本地 `link:` 解析到的 `dsh-web` 与宿主同一版本；官方包仍为 peer/dev-only |
| 升级方式 | 从 0.9.0（已是 peer/dev-only 闭包）升级无 hoist 残留，更新代码/包后重新组合 profile 或重启桌面端即可；设置命名空间 `um-web-search` 与 `providers[]` 结构不变，原配置保留 |

<a id="adr"></a>

## 🏛️ 架构决策与调研

| 文档 | 内容 |
| --- | --- |
| [ADR-0001](./.um.agents/constraints/ADR-0001-web-search-exa.md) | Exa 作为 DSH 内置 web 搜索提供者 |
| [ADR-0002](./.um.agents/constraints/ADR-0002-dual-backend-strategy.md) | 双后端策略模式（伞 provider）与配置 UI 分层 |
| [ADR-0003](./.um.agents/constraints/ADR-0003-dev-version-chain.md) | dev 版本管理链路（基版 + 14 位版本码） |
| [ADR-0004](./.um.agents/constraints/ADR-0004-multi-source-strategy.md) | 多源搜索策略重构：`providers[]` 模型、paid/free 状态机、并发与缓存、DeepSeek 官方接入 |
| [ADR-0005](./.um.agents/constraints/ADR-0005-playwright-visual-testing.md) | Playwright 真实视觉交互测试选型 |
| [ADR-0006](./.um.agents/constraints/ADR-0006-dsh-017-adaptation.md) | DSH 0.1.7 适配：设置子系统重写 + 官方 primitives 卡片重建 |
| [ADR-0007](./.um.agents/constraints/ADR-0007-dsh-020-rc2-single-track.md) | DSH 0.2.0-rc.2 单线收窄：桌面版对齐 + semver 预发布解析缺陷修复 |
| [ADR-0008](./.um.agents/constraints/ADR-0008-dsh-021-rc2-peer-only-closure.md) | DSH 0.2.1-rc.2 适配：官方包 peer/dev-only，消除 profile 依赖闭包（`waiting for web` 根因） |
| [ADR-0009](./.um.agents/constraints/ADR-0009-dsh-030-performance-visual.md) | DSH 0.3.0-rc.4 适配 + 全面性能与视觉优化：`internal/config` 双契约、并发扇出收敛、缓存 LRU、设置卡重排 |
| [ADR-0010](./.um.agents/constraints/ADR-0010-dependency-upgrade-leftovers.md) | 依赖升级与审查遗留项收口：Playwright 1.66、keyed slot 的 order 移除、缓存拷贝 29×、describe 64 分批 |
| [ADR-0011](./.um.agents/constraints/ADR-0011-deep-review-fixes.md) | 全深度审查修复：client/Host 语义对齐、abort 不缓存、降级单一裁决、prime 尾沿重跑、凭据三态 |
| [ADR-0012](./.um.agents/constraints/ADR-0012-concurrency-deadline.md) | 遗留收口：并发软期限（挂死源不再阻塞）、params 按原类型还原 |
| [ADR-0013](./.um.agents/constraints/ADR-0013-source-timeout.md) | 历史单源超时决策（原默认 5 分钟）；当前默认值与总预算见已收口的 ADR-0016 |
| [ADR-0014](./.um.agents/constraints/ADR-0014-dsh-040-alpha1-adaptation.md) | DSH 0.4.0-alpha.1 单轨适配：`remote:credentials` 关联服务键、`>=0.4.0-alpha.1 <0.5.0-0` 窗口与 0.4 依赖族基线 |
| [ADR-0015](./.um.agents/constraints/ADR-0015-dsh-040-alpha2-ts7.md) | DSH 0.4.0-alpha.2 / Cordis 4.2.2-alpha.4 / Schemastery 3.20.2-alpha.4 对齐与 TypeScript-first 迁移：`src/index.ts`、`src/client.ts` 为源码，TypeScript 7.1.2 构建到 `lib/*.js` |
| [ADR-0016](./.um.agents/constraints/ADR-0016-secure-transport-search-budget.md) | 搜索传输安全与预算：固定 undici dispatcher、DNS/HTTPS 阻断、单源/总预算与取消语义 |
| [ADR-0017](./.um.agents/constraints/ADR-0017-strict-types-host-modules.md) | 严格 TypeScript、Host 模块边界、完整 `lib/` 生成树，以及 Client 自有公开表单模型 |
| [Parallel 接口调研档案](./.um.agents/constraints/parallel-search-research.md) | Parallel REST / MCP 的形态对照、与 Exa 的差异与风险点 |
| [硬编码语义索引](./.um.agents/constraints/hardcode-index.md) | 全部硬编码值的短路径登记表，升级时按短路径逐处同步 |

<a id="support"></a>

## 🙏 支持

如果这个项目对你有帮助，欢迎请我喝杯咖啡 ☕️

<div align="center">

<a href="https://ko-fi.com/unforgetmemory" target="_blank" rel="nofollow"><img src="https://img.shields.io/badge/donate-Ko--fi-ff5f5f?logo=ko-fi&style=flat-square" alt="Ko-fi" style="max-width:100%"></a>

</div>

<a id="license"></a>

## 📄 许可证

[MIT](./LICENSE) © 2026 [UnforgetMemory](https://github.com/UnforgetMemory)
