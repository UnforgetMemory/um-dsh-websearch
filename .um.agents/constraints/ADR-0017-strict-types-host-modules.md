<!--
createdAt: 2026-12-27 15:14:27 +08:00 (本地时钟)
updatedAt: 2026-12-27 17:42:03 +08:00 (本地时钟)
-->
# ADR-0017: 严格 TypeScript、Host 模块边界与 Client 自有表单模型

- 状态: Accepted（2026-12-27，重构分支 websearch-hardening）
- Supersedes: ADR-0015 中“Host/Client 仅作为单文件维护源码”的临时边界；ADR-0016 中关于 Host 模块边界与完整构建树的部分
- Superseded by: —
- 前置: [ADR-0015](./ADR-0015-dsh-040-alpha2-ts7.md) · [ADR-0016](./ADR-0016-secure-transport-search-budget.md)

## Context

`Fact`：安全阻断修复完成后，`tsconfig.json` 仍关闭 strict/noImplicitAny/noImplicitThis，严格探针有 30 个错误；Host 逻辑集中在单个 `src/index.ts`，Client 还读写官方 `SettingsFormModel` 的 private `plan/failed/publish`，测试镜像也随官方实现复制。

`Fact`：DSH 的 `packages` 产物会从 `lib/` 加载 Host 入口；拆出运行时模块后，构建器必须发布整个生成树，不能只发布 `index.js` 和 `client.js`。

## Decision

1. `tsconfig.json` 开启 `strict`、`noImplicitAny`、`noImplicitThis`。动态 JSON 使用 `unknown`、`JsonValue` 和类型守卫；仅在 Schemastery 的动态 schema 调用保留局部 `z.any()`。
2. Host 拆分为 `constants`、`contracts`、`endpoints`、`errors`、`results`、`transport`、`backends/*`、`protocol/*`；`src/index.ts` 负责配置、策略、装配与公开导出。依赖方向为 `index → module → contracts/constants`，无循环依赖。
3. 构建器发布 `tsc` 生成的完整 `lib/` 树；`build:check` 比较生成树和已提交树的文件集合及内容，正式构建清理过期文件。
4. Client 使用插件自有 `CardFormModel`，只保留官方公开 `SettingsForm`/`SettingsFormActions` 契约；`save()` 返回 `void`，状态通过 store 发布。移除对 `plan()/failed/publish()` private 成员和测试内官方镜像的依赖。所有标量与结构化设置写入合并为一次带初始 revision fence 的 `scope.mutate`，凭据写入在发出任何 wire 请求前完成引用格式、active provider、值类型和字符校验；保存期间拒绝 edit/discard，防止清空新草稿。
5. Client 仍是单文件 `window.__ModuleLoader__.load` 产物；本次不引入 bundler，不改变三个 require、六个导出和 `remote:credentials` 注入。

## Consequences

- strict 类型错误成为提交门禁，动态边界需要在 adapter/type guard 处显式建模，减少 DSH/Payload 漂移静默通过。
- Host 改为多文件 ESM 发布，`lib/host/**/*.js` 必须保留在包内；`files: ["lib"]` 已覆盖。
- Client 源文件仍较大，但不再依赖未公开表单模型；本地 `CardFormModel` 是为单次 revision-fenced mutate、结构化草稿校验和凭据预检而保留的明确边界，后续若引入 bundler 或改回复用官方模型，需要在独立 ADR/PoC 中证明 ModuleLoader 与保存语义不变。
- 本次重构分支改动尚未提交，主分支基线 `6b655e2` 保持已验证状态。
