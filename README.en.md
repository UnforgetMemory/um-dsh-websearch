<div align="center">

<img src="./Hero.png" width="900" alt="um-dsh-websearch — Exa + Parallel + DeepSeek Official multi-source web search · DeepSeek Harness plugin" />

# 🌊 um-dsh-websearch

[![License: MIT](https://img.shields.io/badge/License-MIT-4d9fff?style=flat-square)](./LICENSE) [![DSH](https://img.shields.io/badge/DSH-%3E%3D0.4.0--alpha.2%20%3C0.5.0--0-4d9fff?style=flat-square)](https://github.com/deepseek-ai/deepseek-harness) [![Node](https://img.shields.io/badge/Node-%3E%3D22.19.0-2ea44f?style=flat-square)](https://nodejs.org) [![TypeScript](https://img.shields.io/badge/TypeScript-7.1.2-3178c6?style=flat-square)](https://www.typescriptlang.org/) [![Tests](https://img.shields.io/badge/tests-node%3Atest%20%2B%20Playwright-blueviolet?style=flat-square)](./tests) [![Lang](https://img.shields.io/badge/lang-CN%20%7C%20EN-8a6d3b?style=flat-square)](./README.en.md) <a href="https://ko-fi.com/unforgetmemory" target="_blank" rel="nofollow"><img src="https://img.shields.io/badge/donate-Ko--fi-ff5f5f?logo=ko-fi&style=flat-square" alt="Ko-fi" style="max-width:100%"></a>

**A multi-provider web search plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)** —— Exa, Parallel, and DeepSeek Official behind a single provider 🌊

🧭 ordered provider chain　·　🔀 tier-gated fallback　·　🗝️ multi-key strategies　·　⚡ concurrent fan-out　·　💾 optimistic cache　·　🎨 bilingual settings card on the official primitives

English　·　[🇨🇳 简体中文](./README.md)

</div>

---

## 📖 Table of contents

- [✨ Features](#features)
- [🌍 Supported sources](#sources)
- [📦 Requirements](#requirements)
- [🚀 Quick start](#quickstart)
- [⚙️ Configuration](#config)
- [🔄 Fallback semantics](#fallback)
- [🔐 Credentials](#credentials)
- [🩺 Troubleshooting](#troubleshooting)
- [🧪 Tests](#tests)
- [🛠️ Development & verification](#development)
- [🧩 Development versions](#devversions)
- [🚚 Migration](#migration)
- [🏛️ Architecture decisions & research](#adr)
- [🙏 Support](#support)
- [📄 License](#license)

<a id="features"></a>

## ✨ Features

- **🧭 Multi-provider strategy layer** — the ordered `providers[]` list IS the priority: each source enables independently, `defaultProvider` picks where the sequential chain starts, and a server-side rejection degrades to the next provider
- **🔀 Paid / free tiers with gated fallback** — every source carries a paid REST tier and a keyless anonymous MCP tier, each with its own switch; a tier fallback requires BOTH the exhausted key's direction switch AND the target tier being on, so it never degrades on its own
- **🗝️ Multi-key strategies** — each source can hold several credential references, used `ordered` (array order) or `random` (shuffled per search), with per-key `allowFreeToPaid` / `allowPaidToFree` switches
- **⚡ Concurrent fan-out** — with `concurrency > 1` one search enters a bounded worker pool across every enabled source (provider × tier, one strategy-first key per tier, at most `concurrency` sources in flight) and the successes are merged with URL dedup; `= 1` keeps the sequential fallback chain
- **💾 Optimistic cache** — an in-memory result cache with a 1–86400s TTL and a 64-entry cap, invalidated when configuration or credentials change
- **🤖 DeepSeek Official integration** — the umbrella uses an Anthropic-compatible Messages adapter over its pinned transport and never registers under the official id, so `WEB_DUPLICATE_PROVIDER` cannot fire
- **🔒 Credential safety (`UM_WS_` namespace)** — the configuration stores reference names only; key literals stay in the credential store or the environment. References default to the `UM_WS_` prefix, isolated from the official packages, and legacy values are copied once and **never deleted**
- **🎨 Official-primitives settings card** — the card uses DSH's `SettingsForm` / `SettingsValueField` / `SettingsSecretField` while a plugin-owned form model manages drafts, validation, and saves: the Plugins page row renders the master switch, default provider, concurrency, per-source max wait, cache, and provider list in place, key values are written through the official credentials interface, and key literals never land in the settings document
- **🛡️ Pre-write validation, twice** — a pre-persist waterfall scoped to this plugin's rows on the Host (matched by the `Config` identity on either `this` or the first-argument fiber, plus the plugin name) plus a client-side mirror before save: invalid candidates send no settings or credential write and are stopped before they leave the browser with a bilingual warning; a remote rejection keeps the draft and marks the save failed

<a id="sources"></a>

## 🌍 Supported sources

| Source | Paid tier (REST + key) | Free tier (anonymous MCP) | Default credential ref | Shipped |
| --- | --- | --- | --- | --- |
| **Exa** 🥇 | `POST /search`<br />`https://api.exa.ai` | JSON-RPC direct, tool `web_search_exa`<br />`https://mcp.exa.ai/mcp` | `UM_WS_EXA_API_KEY` | ✅ enabled · default |
| **Parallel** | `POST /v1/search`<br />`https://api.parallel.ai` | JSON-RPC direct, tool `web_search`<br />`https://search.parallel.ai/mcp` | `UM_WS_PARALLEL_API_KEY` | ⏸️ disabled |
| **DeepSeek Official** 🤖 | Anthropic-compatible Messages adapter<br />`https://api.deepseek.com/anthropic/v1` | — (forced off) | `UM_WS_DEEPSEEK_API_KEY` | ⏸️ disabled |

<small>
MCP transport speaks protocol version `2025-06-18` (JSON-RPC over streamable HTTP); the Parallel side additionally sends `notifications/initialized` after `initialize`.
Snippet caps are twofold: 700 characters on the request side, 800 characters retained locally. The REST request builder clamps `numResults` before sending (1–10 for both Exa and Parallel).
</small>

<a id="requirements"></a>

## 📦 Requirements

| Dependency | Requirement |
| --- | --- |
| DeepSeek Harness | **≥ 0.4.0-alpha.2 and < 0.5.0-0** (compatible with the current Desktop 0.4.0-rc.1; development dependencies remain on the alpha.2 baseline; see [ADR-0015](./.um.agents/constraints/ADR-0015-dsh-040-alpha2-ts7.md) for this adaptation and [ADR-0014](./.um.agents/constraints/ADR-0014-dsh-040-alpha1-adaptation.md) / [ADR-0009](./.um.agents/constraints/ADR-0009-dsh-030-performance-visual.md) / [ADR-0008](./.um.agents/constraints/ADR-0008-dsh-021-rc2-peer-only-closure.md) for earlier windows; 0.3.x hosts stay on plugin 0.9.0) |
| Node.js | `>=22.19.0` (required by the pinned undici transport) |
| TypeScript (source development/build only) | 7.1.2 (devDependency; `pnpm typecheck` for type checking, `pnpm build` for the build) |

> ⚠️ **Why the window is `>=0.4.0-alpha.2 <0.5.0-0`, and when an older Desktop install needs a reinstall**
> `0.4.0-alpha.1 → 0.4.0-alpha.2`: the lower bound keeps the `-alpha.2` suffix verbatim to match the development baseline (the live runtime has been verified at `0.4.0-rc.1`), while the `<0.5.0-0` upper bound uses the `-0` sentinel to exclude unaudited `0.5.0-*` prereleases (the host preflight compares with `includePrerelease: true`, so a bare `<0.5.0` would admit `0.5.0-alpha.x`) while admitting all of `0.4.x`. The Cordis peer is `>=4.2.2-alpha.4 <5`, the Schemastery peer is `>=3.20.2-alpha.4 <4`, and the devDependencies, `pnpm-workspace.yaml` overrides, and `minimumReleaseAgeExclude` whitelist align on the development baseline `0.4.0-alpha.2` / `cordis@4.2.2-alpha.4` / `schemastery@3.20.2-alpha.4` ([ADR-0015](./.um.agents/constraints/ADR-0015-dsh-040-alpha2-ts7.md)). This is a single-track window: `0.4.0-alpha.1` and earlier `0.4.x` prereleases are outside it; `0.3.x` hosts stay on 0.9.0.
> 🧱 **TypeScript-first**: Host composition/strategy starts at `src/index.ts` with endpoints, transport, errors, results, protocols, and backends under `src/host/**`; the browser half is maintained as `src/client.ts`. `pnpm build` (TypeScript 7.1.2 via `scripts/build.mjs`) publishes the complete `lib/` tree (`lib/index.js`, `lib/client.js`, `lib/host/**`). Package entry points, the single-file settings-card wrapper, the `um-web-search` namespace, and the `providers[]` shape are unchanged. `pnpm typecheck` runs strict `tsc -p tsconfig.json --noEmit`; the client build keeps the single-file `window.__ModuleLoader__.load` form.
> `0.3.x → 0.4.0-alpha.1` (historical, ADR-0014): the old `<0.4.0-0` upper bound rejects `0.4.0-alpha.1` outright (`incompatible-version`, so the whole bundle is skipped). That lower bound kept the `-alpha.1` suffix verbatim; the client `inject` associated service key moved to `remote:credentials` (the `:` key grammar of cordis 4.2.2), and the dependency baseline and lockfile aligned on `0.4.0-alpha.1` ([ADR-0014](./.um.agents/constraints/ADR-0014-dsh-040-alpha1-adaptation.md)).
> `0.2.1 → 0.3.0`: cordis 4.2.1 changed the shape of the `internal/config` waterfall from `waterfall(fiber, event, config, next)` to `waterfall(event, fiber, next)`, moving the fiber from `this` to the first argument (`this` becomes `undefined`). The old listener read only the runtime on `this`, which meant its validation **silently stopped running** on every 0.3 host — the plugin loaded and searched fine, but the cross-field invariants were no longer enforced. The current implementation accepts both the `this`-bound and first-argument fiber forms (ADR-0009 D2).
> `0.1.7 → 0.2.0`: a prerelease is only matched by a comparator of the same `[major,minor,patch]` tuple, so the old window resolved the runtime closure to `0.1.7-rc.2` (ADR-0007).
> `0.2.0 → 0.2.1`: 0.7.0 still listed the official packages in `dependencies`, so on the 0.2.1 Desktop the profile closure was pinned to `0.2.0-rc.2`; the new 0.2.1 exact-version preflight judges the **package the profile actually resolves**, disables the whole `web` row → `ctx.web` is never provided → `tool-web (@deepseek-ai/dsh-tool-web): waiting for web` (ADR-0008).
> Fix: the official packages are now **peer + dev only** (the profile's `autoInstallPeers: false` keeps them out of the dependency closure) and resolve from the DSH installation at runtime. **Desktop installs upgraded from 0.7.0 or earlier, whose profiles hoisted official copies, must be removed and reinstalled** (hoisted official copies do not disappear by themselves); 0.7.1+ peer/dev-only installs can recompose or restart directly. A reinstall restores the plugin row to factory config, so re-enter your settings once.

<a id="quickstart"></a>

## 🚀 Quick start

```powershell
# If Desktop has not added dsh to PATH, use the bundled CLI
$dsh = "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd"
& $dsh plugin --profile web add (Get-Location).Path                 # local checkout
& $dsh plugin --profile web add github:UnforgetMemory/um-dsh-websearch
```

If `dsh` is already on PATH, the shorthand works too:

```powershell
dsh plugin --profile web add <path-to-this-repo>
```

Restart, then turn on `enabled` under **Settings → Plugins → UM Web Search** (it ships off).

### 🧰 Installing takes over the default search

The package declares `dsh.bundle`, so `dsh plugin add` appends it to `dsh.profile.bundles` and mounts its own patch layer (`cordis.patch.yml`) automatically — no manual profile row:

```yaml
- insert:
    - id: um-web-search
      name: um-dsh-websearch

# Automatically takes over the web row's search backend (live on install, gone on uninstall)
- id: web
  config:
    searchProvider: um-web-search
    fetchProvider: http
```

Installing takes over the default search backend; uninstalling removes the bundle layer and drops its `searchProvider` override, returning to base's route-aware default (`deepseek-official` on DeepSeek model routes, `deepseek-search-api` on other routes). To pin a different backend, write the `web` row explicitly in the profile's `cordis.patch.yml` (later layers win, and you must **restate every key you want to keep, especially `fetchProvider: http`**) — template: [`cordis.patch.snippet.yml`](./cordis.patch.snippet.yml).

> ⚠️ An id-targeted patch **replaces** the targeted row's whole `config` (it is not a deep merge), so a custom override must restate every key it wants to keep. On DSH 0.4.0-alpha.2 the base `web` row's `config` only writes `fetchProvider: http` (`dsh-base/cordis.patch.yml:526-529`; `searchProvider` is still a volatile `WebRuntime.Config` key, simply left unset in base). Omitting `fetchProvider` deletes it silently, and 0.4's `web-deepseek-api` also registers `deepseek-fetch-api` for fetching — multiple fetch providers without an explicit choice then fail `web_fetch` with `WEB_PROVIDER_AMBIGUOUS`.

> ⚠️ **Takeover window** — `enabled` ships `false`, so between the takeover and flipping the switch search is unavailable: the `web` row already points at this plugin, and a disabled plugin answers searches with `WEB_PROVIDER_CONFIGURED_UNAVAILABLE`. Enable `enabled` in the settings card right after installing.

> 📌 **Migration note** — if you previously followed the old README and hand-inserted a row with `id: web-search-exa` into your profile's `cordis.patch.yml`, remove that row first; otherwise the bundle layer mounts alongside it and the plugin loads twice.

### 🖥️ Desktop app

The `desktop` profile is managed exclusively by the Electron application. The desktop-bundled dsh command (menu-bar "Manage dsh command", or `resources\runtime\cli\bin\dsh.cmd`) allows only the `plugin` subcommands against the desktop profile — every other command (e.g. `--dump-config`) is refused. Install or update with the same `dsh plugin --profile desktop add …` or through the app's plugin management UI, then restart the app.

<small>Note that pnpm 11's default 24-hour release-age gate blocks a freshly published `0.4.0-alpha.2` (and same-batch prereleases such as `cordis@4.2.2-alpha.4`): resolving the newest prerelease family from source needs a `minimumReleaseAgeExclude` whitelist in `pnpm-workspace.yaml` (same list as this repo, [ADR-0015](./.um.agents/constraints/ADR-0015-dsh-040-alpha2-ts7.md), historical note in [ADR-0014](./.um.agents/constraints/ADR-0014-dsh-040-alpha1-adaptation.md)). Run `pnpm install && pnpm build` first when linking a local checkout so `lib/` is present.</small>

<a id="config"></a>

## ⚙️ Configuration

Settings are edited in the **Settings → Plugins → UM Web Search** card and persisted into the `config` of the profile patch's `um-web-search` row. The form is derived from the `Config` schema the plugin exports, and the fields that can take effect live are declared volatile (`enabled`, `defaultProvider`, `concurrency`, `sourceTimeoutSeconds`, `cache`, `providers`) — saving needs no plugin remount and applies to the next search.

### 🌐 Global

| Key | Default | Meaning |
| --- | --- | --- |
| `enabled` | `false` | Plugin master switch |
| `defaultProvider` | `exa` | Where the sequential chain starts (must be a provider `id`) |
| `concurrency` | `1` | `1` = sequential fallback chain; `2–8` = fan out across every enabled source |
| `cache.enabled` | `false` | In-memory result cache switch |
| `cache.ttlSeconds` | `60` | How long one cached result stays fresh (1–86400 seconds) |
| `sourceTimeoutSeconds` | `24` | How long one source may take before that attempt is abandoned (10–3600 seconds; default total search budget 55 seconds) |

### 🧱 Providers (`providers[]`, array index = priority)

| Key | Meaning |
| --- | --- |
| `id` | Provider identity (built-in: `exa` / `parallel` / `deepseek`) |
| `name` | Display name (used by the settings card list and role badges) |
| `enabled` | Enable this provider |
| `primaryTier` | Tier tried first: `free` (anonymous MCP) or `paid` (REST + key) |
| `paid.enabled` / `paid.baseURL` | Paid-tier switch and REST endpoint |
| `free.enabled` / `free.baseURL` | Free-tier switch and anonymous MCP endpoint (forced off for deepseek) |
| `keys[].ref` | Credential reference, auto-generated as `UM_WS_<ID>_API_KEY`; appended keys take `_1`, `_2`… |
| `keys[].enabled` | Enable this key |
| `keys[].allowFreeToPaid` / `.allowPaidToFree` | This key's two-way cross-tier gate switches |
| `keysStrategy` | `ordered` (array order) / `random` (shuffled per search) |
| `numResults` | Default result count 1–20 (Exa / DeepSeek default 5, Parallel default 10); the REST builders clamp Exa / Parallel to 1–10 |
| `params` | Exa `searchType` (`auto` / `neural` / `keyword`); Parallel `mode` (`turbo` / `fast` / `basic` / `advanced`); DeepSeek `model` (default `deepseek-v4-flash`) and `maxUses` (default 5) |

> 🔒 Custom paid endpoints must use HTTPS. Anonymous MCP may use an explicitly allowed public HTTP(S) endpoint. Literal loopback, private, link-local, metadata, IPv6 special/translation prefixes, userinfo/query/fragment, DNS-resolved private addresses, and non-HTTP(S) destinations are rejected at runtime; direct connections pin the preflight address and never follow redirects, and a response body over 2 MiB is cancelled while reading. Proxied routes follow DSH's outbound proxy policy, so the proxy must be trusted.

> Deployment boundary: a proxy may resolve targets on behalf of the request. Keep the target allowlist in the DSH egress proxy or network firewall.

> 📌 **Writing the array by hand** — array elements cannot be declared volatile (a schemastery constraint), so `providers` is volatile as a **whole array** and `cache` as a **whole object**; the settings service only writes them wholesale. Write the entire array when editing the provider list in a profile patch.

### 🎨 The settings card

The Plugins page row first shows a one-line **effective strategy summary** (enabled sources in order → concurrency, or an "unavailable" note when everything is off). Expanding it renders the official `SettingsForm`:

- **Master switch, default provider, concurrency, per-source max wait, cache** — edited right in the row; the default per-source wait is 24 seconds and the default total search budget is 55 seconds
- **Provider list** — each row carries a role badge (`Default` / `Fallback` / `Off`), ↑↓ ordering, an enable switch, and "Configure…"
- **Provider details** — a modal that edits one provider's tiers, endpoints, keys, and parameters, with each key showing a **configured / not configured** badge

<a id="fallback"></a>

## 🔄 Fallback semantics

### Sequential mode (`concurrency = 1`)

```text
 primary tier ──▶ same-tier keys (per keysStrategy)
    │
    ├─ gated cross-tier ──▶ the other tier's keys
    │        ▲
    │        └─ requires BOTH "this key's direction switch ∧ target tier on"
    │
    └─ this provider fails terminally ──▶ the next provider
```

### Concurrent mode (`concurrency > 1`)

Every enabled source (provider × tier, one strategy-first key per tier) enters a bounded worker pool with at most `concurrency` sources in flight. One source's failure does not affect the others, and the successes are merged with URL dedup. There is no "fallback" here — whether the free tier participates is its own switch's business.

### What triggers a fallback

| ✅ Triggers a fallback | ❌ Never falls back |
| --- | --- |
| 401 / 402 / 403 / 429 / 5xx (server-side rejection) | Caller cancellation (`WEB_ABORTED`) |
| A per-source timeout (`sourceTimeoutSeconds` exhausted) | Missing credentials (`CREDENTIAL_MISSING`) |
| | Client 4xx (including 422) |
| | Contract errors (the response breaks the API shape) |
| | Network failures |

<small>A caller cancellation and a per-source timeout both surface as `WEB_ABORTED` but mean different things: the first stops the whole search, the second only says this one attempt is hopeless and the chain moves on to the next tier or provider. Neither is cached, and a concurrent search that lost a source to the ceiling skips the cache entirely — a partial answer must not be pinned for a whole TTL.</small>

<small>DeepSeek uses the plugin-owned Anthropic Messages adapter: HTTP 401/402/403/429/5xx follow the table above; quota/rate-limit/unavailable `web_search_tool_result_error` blocks can degrade, while invalid input, malformed responses, and network failures stay terminal. Tool errors are no longer reported as empty successes.</small>

<a id="credentials"></a>

## 🔐 Credentials

- **📝 Type the key value straight into the card** — saving writes it to the **DSH credential store** through the official credentials interface (`ctx.remote.credentials.set(ref, value)`, positional), and the configuration stores only the auto-generated **reference name** — key literals never land in the settings document. **A blank value keeps the currently stored key.**
- **🛡️ Leak hardening** — the page only ever learns whether a value is non-blank (configured / not-configured badges, fed by `ctx.remote.credentials.describe([refs])`); stored literals are never echoed back, whitespace alone never counts as a value, and written values are trimmed.
- **🔑 References are generated for you** — a source's first key uses `UM_WS_<ID>_API_KEY`, further keys take `_1`, `_2`… (created once when the row is added, stable thereafter, explicitly isolated from the official packages' `EXA_API_KEY` / `DEEPSEEK_API_KEY`).
- **🗂️ You can also store the key yourself** — in the **DSH credential store** (Settings → Models API-key area) or as a launch-environment variable; the reference name is all that has to match. A reference shadowed by an environment variable is read-only (`writable: false`) and the card refuses to write it.
- **🌍 Keyless play** — enable a source's free tier (`free.enabled`) to search through its public MCP with no key at all.
- **🚀 DeepSeek Official quick start** — type the key in the card (it lands under `UM_WS_DEEPSEEK_API_KEY`) → enable the `deepseek` provider's paid tier → save, takes effect immediately.
- **🧹 Legacy credential migration** — the legacy default references `EXA_API_KEY` / `PARALLEL_API_KEY` are copied to `UM_WS_EXA_API_KEY` / `UM_WS_PARALLEL_API_KEY` (**copy only, the legacy references are never deleted**).

<a id="troubleshooting"></a>

## 🩺 Troubleshooting

| Symptom | Cause & fix |
| --- | --- |
| Searches answer `WEB_PROVIDER_CONFIGURED_UNAVAILABLE` | The master switch is off. The `web` row already points at this plugin, and `enabled: false` does not fall back to another backend — turn `enabled` on in the settings card |
| `web_fetch` fails with `WEB_PROVIDER_AMBIGUOUS` | The profile's `web` row lost its `fetchProvider` (the patch-replaces-whole-config semantics). Restate every key you want to keep (including `fetchProvider: http`) |
| With no `searchProvider` set, search either reports `WEB_PROVIDER_AMBIGUOUS` or picks an official provider | On 0.4, without a configured `searchProvider` the seam first prefers the usable route-assigned official provider (`deepseek-official` or `deepseek-search-api`), then a single usable provider, and throws `WEB_PROVIDER_AMBIGUOUS` only when several are usable and no route preference matches. This plugin also registers `um-web-search` and the compatibility alias `exa` over the same availability state, so enabling only this plugin can itself produce two usable ids; this bundle already writes `searchProvider: um-web-search`, and hand-mounted rows must set `searchProvider` explicitly if they do not want route-aware selection |
| A settings-card save is refused with a bilingual warning | The client-side pre-write validation stopped a doomed candidate (duplicate or blank provider ids, duplicate/invalid/inactive key references, unusable key values, an out-of-range concurrency, a default provider that names nothing, or a malformed structured draft). Fix it as shown and retry — these candidates send no settings or credential write; a remote rejection leaves the draft visible and marks the save failed |
| A parameter edit is refused or marked invalid | A number, boolean, or JSON parameter could not be restored to its stored type; correct the input and save again. The card keeps the draft instead of writing a string |
| A custom endpoint is unavailable | Endpoints must use HTTP(S); literal loopback, private, link-local, metadata, IPv6 special/translation prefixes, userinfo/query/fragment, and non-HTTP(S) destinations are rejected. Expose a private service through a controlled public gateway |
| An upstream response is too large | A single HTTP/MCP/DeepSeek response over 2 MiB is cancelled while reading and reported as `WEB_PROVIDER_ERROR`; reduce the provider response and retry |
| The stored `providers` shows the built-in defaults plus a bilingual warning | The stored value is an object rather than an array (an older format or a foreign writer). The card renders the built-in fallback and refuses a save that would leave that shape standing |
| Sources are configured but search is still unavailable | Check in order: the master switch, each provider's `enabled`, the tier switches, and whether the key exists and is not shadowed read-only by an environment variable |
| You want the official search backend back | Uninstall this plugin (removing the bundle layer returns to the route-aware default `deepseek-official` / `deepseek-search-api`), or write the `web` row explicitly in the profile patch (restating `fetchProvider`) |

<small>Verify the composition (run the earlier `$dsh = …` first when it is not on PATH): `& $dsh --profile web --dump-config | Select-String um-web-search`. Runtime semantics: `searchProvider` is a volatile field read through `config.searchProvider.get()` on every provider selection (only `DSH_WEB_SEARCH_PROVIDER` is snapshotted at construction); the `enabled` switch live-toggles this plugin's `available()`.</small>

<a id="tests"></a>

## 🧪 Tests

### 🖥️ Host suite (node:test)

```powershell
pnpm test
```

| File | Covers |
| --- | --- |
| `tests/plugin.test.mjs` | The strategy state machine, caching, degradation semantics, concurrent fan-out, the DeepSeek adapter, `UM_WS_` migration, `apply` mounting, waterfall scoping, and real-cordis engine integration |
| `tests/boundary.test.mjs` | Boundaries and contracts: chain degradation, clamping, endpoint safety, cache eviction, state-machine details, the manifest window, dependency-family versions, and the TypeScript-first toolchain contract |
| `tests/render.test.mjs` | The browser half (the `src/client.ts` build output `lib/client.js`) against a React stub plus an official-primitives stub: rendering, path ops, pre-write validation, and save-race contracts |
| `tests/version.test.mjs` | The dev version chain |

### 🎬 Visual interaction suite (Playwright)

```powershell
pnpm build                 # the visual fixture reads the lib/client.js build output
pnpm test:visual           # generate the fixture + run the assertions
pnpm test:visual:update    # refresh the snapshot baselines
```

- the fixture generator `tests/render-visual.mjs` produces one page, `tests/visual/fixtures/card.html`: the inlined `lib/client.js` build output (source `src/client.ts`) plus a minimal React, an official-primitives stub, and a mock DSH client ctx (`configForms` / `remote.credentials` / `slots` / `locale`), with every call recorded on `window.__testLog`
- it covers this plugin's own composition and behaviour (mount gating, staged drafts and the save's path ops, provider ordering, key writes and badges, validation blocking); the framework components' own pixels are out of scope
- after changing the fixture, regenerate the page with `node tests/render-visual.mjs` before refreshing the baselines

> Tests exercise the `lib/` build outputs (maintained in `src/`). `pnpm test` first runs `pnpm run build` and `pnpm run typecheck`, then node:test; `pnpm test:visual` first runs `build:check` to ensure the client artifact matches its source. Test totals are intentionally not pinned here; use the current runner output.

<a id="development"></a>

## 🛠️ Development & verification

Run the complete development gates from the repository root:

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

`src/index.ts` (Host composition/strategy) and `src/client.ts` (browser card) are the maintenance sources; Host endpoints, transport, errors, results, protocols, and backends live under `src/host/`. Type checking uses **TypeScript 7.1.2** in strict mode:
`pnpm typecheck` runs `tsc -p tsconfig.json --noEmit`; `pnpm build` runs `node scripts/build.mjs` and publishes `lib/index.js`, `lib/client.js`, and the full `lib/host/**` tree. The tests and visual fixture read the `lib/` build outputs, so rebuild after editing `src/`
before testing or linking the checkout into a DSH profile. See [ADR-0017](./.um.agents/constraints/ADR-0017-strict-types-host-modules.md) for strict typing and module boundaries.

Link a local checkout into the DSH `web` profile for a live composition check:

```powershell
$dsh = "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd"
& $dsh plugin --profile web add (Get-Location).Path
& $dsh plugin --profile web list --depth 0 --json
& $dsh --profile web --dump-config |
  Select-String -Pattern 'um-dsh-websearch|um-web-search|searchProvider|fetchProvider' -Context 1,1
```

The composed profile should contain `um-web-search`, with
`searchProvider: um-web-search` and `fetchProvider: http`. After changing the
linked checkout, recompose the profile, then refresh or restart the DSH Web
page. Do not pass `--help` to `dsh --dump-config`; config dumps do not accept
app arguments.

> The visual suite uses the project's minimal React / primitives stubs. It verifies this plugin's composition and interaction, not the framework components' pixels in a live DSH page.

<a id="devversions"></a>

## 🧩 Development versions

Dev builds use a base-version + version-code scheme:

```powershell
pnpm dev:version          # produces <base>.<yyyyMMddHHmmss> (base + a 14-digit code)
pnpm dev:version:reset    # return to the base version
```

- the version code is second-level unique and strictly monotonic; the script syncs `package.json` with `VERSION` in `src/host/constants.ts` and `lib/host/constants.js`, and hard-fails on drift
- `scripts/dev-version.mjs` preflights and updates the `VERSION` in `package.json`, `src/host/constants.ts`, and generated `lib/host/constants.js`; `node scripts/dev-version.mjs --check` preflights without writing, and a missing or mismatched constant fails before any file is written
- history stays in the local `.um.agents/memory/` (untracked)
- **dev versions are never committed, tagged, or added to the CHANGELOG** — commits and releases target the base version only

<a id="migration"></a>

## 🚚 Migration

> The sections below are historical migration notes. For new installs, use “Requirements” and “Quick start”.

### 0.6.x → 0.7.0

| Change | Effect |
| --- | --- |
| DSH ≥ 0.1.7-alpha.2 required | This release is rewritten against the 0.1.7 settings subsystem; the 0.1.1-rc.2 family is no longer supported |
| The old settings namespace is no longer read | 0.6.x stored settings under the `web-search-exa` namespace; from 0.1.7 on, settings live in the profile patch's **row `config`**, and the namespace IS the Loader row id (`um-web-search`). The old section is **not imported**, so settings fall back to the factory defaults — re-enter them once in the **Settings → Plugins → UM Web Search** card |
| Legacy flat keys still bridge the gap | While `providers` is still the factory default, the pre-0.6.0 flat keys (`preferred`, `exaEnabled`, `allowAnonymous`, …) are read once and synthesized into `providers[]` (a zero-storage migration). After the first save from the new card the written array IS that synthesis, so those keys become **inert leftovers** the settings service cannot even clear (they are not volatile) and stop affecting behaviour |
| The card UI was rebuilt | The bespoke CSS, modal, accordion, class namespace, and pixel baselines are retired in favour of the official primitives, so both the interaction path and the visual presentation changed |

### Revised 0.7.0 window (ADR-0007)

The dependency window narrows to `>=0.2.0-rc.1 <0.3.0` (the 0.1.7 family is no longer supported); the test/dev baseline moves to `0.2.0-rc.2` — devDependencies and overrides migrated as a family, and the `SettingsFormModel` mirror was re-verified line-for-line against `dsh-client-ui-primitives@0.2.0-rc.2` (semantics unchanged).

### 0.2.0 → 0.2.1 Desktop adaptation (ADR-0008)

| Change | Effect |
| --- | --- |
| Official packages no longer ship with the plugin | `dependencies` is empty; `@deepseek-ai/*` is peer-declared only. The profile's `node_modules/@deepseek-ai` no longer carries any `dsh-*` copy, so every row resolves the DSH installation's own versions |
| You must **uninstall → reinstall** | The old install hoisted the `0.2.0-rc.2` official packages into the profile; a version bump alone will not remove them. Reinstall via the plugin-management UI (or `dsh plugin --profile desktop remove` then `add`), then restart the Desktop app |
| Settings fall back to factory defaults after reinstall | Uninstalling removes the `um-web-search` row and its `config`; re-enter providers and credential references once in **Settings → Plugins → UM Web Search** |
| No code or patch-layer migration | The `cordis.patch.yml` row-override semantics, the `um-web-search` settings namespace, and the `web`-row takeover behaviour are unchanged |

### 0.2.1 → 0.3.0 Desktop adaptation (ADR-0009)

| Change | Effect |
| --- | --- |
| The support window moves to 0.3.0-rc.4 | `engines.dsh` and every `dsh-*` peer are now `>=0.3.0-rc.4 <0.4.0-0` (the `-0` sentinel blocks 0.4.0 prereleases: the host preflight compares with `includePrerelease: true`, so a bare `<0.4.0` would admit `0.4.0-rc.x`), cordis `>=4.2.1`, schemastery `>=3.20.1`; deployments that must stay on 0.2.x should stay on 0.7.1 |
| Write-before-persist validation works on the 0.3 host | cordis 4.2.1 moved the fiber from `this` to the first argument of the `internal/config` waterfall. The old scope check always missed on 0.3, so cross-field validation silently stopped; this release recognizes both dispatch shapes |
| Concurrent fan-out is bounded by real sources | Concurrent mode changed from provider × tier × key to provider × tier (one strategy-first key per paid tier), cutting the maximum request count from 18 to provider × tier while retaining the other keys for sequential fallback |
| The result cache is LRU | A hit refreshes its recency and writes sweep expired entries, so a hot query is not evicted by colder entries |
| The settings card is grouped and scale-aware | Behaviour and providers are separate groups; provider rows show endpoint summaries; hint text uses `rem` and unitless line-height; validation is a live region; the details modal mounts only while open and focuses its content |
| When a reinstall is needed | A profile that never hoisted the old official packages (0.7.1 already uses peer/dev-only) can upgrade and restart directly; otherwise use **uninstall → reinstall** |

### 0.4.0-alpha.1 → 0.4.0-alpha.2 and TypeScript-first (ADR-0015)

| Change | Effect |
| --- | --- |
| Support window moves to the 0.4.0-alpha.2 family | `engines.dsh` and every `dsh-*` peer become `>=0.4.0-alpha.2 <0.5.0-0` (the `<0.5.0-0` sentinel blocks `0.5.0-*` prereleases while admitting all of `0.4.x`), with cordis peer `>=4.2.2-alpha.4 <5` and schemastery peer `>=3.20.2-alpha.4 <4`; DSH 0.4.0-alpha.1 and earlier hosts are outside this window, and 0.3.x hosts stay on plugin 0.9.0 |
| TypeScript-first sources and build | Host `src/index.ts` and Client `src/client.ts` are the maintenance sources; TypeScript 7.1.2 powers `pnpm typecheck` (`tsc -p tsconfig.json --noEmit`) and `pnpm build` (`scripts/build.mjs` → `lib/index.js` / `lib/client.js`). Package `main`/`exports`, the single-file `window.__ModuleLoader__.load` card shape, the `um-web-search` settings namespace, and the `providers[]` shape stay unchanged; rebuild after source edits |
| Dependency family alignment | devDependencies, `pnpm-workspace.yaml` overrides, and `minimumReleaseAgeExclude` move as one family to `0.4.0-alpha.2` / `cordis@4.2.2-alpha.4` / `schemastery@3.20.2-alpha.4`; official packages remain peer/dev-only |
| Base `web` row and patch semantics | The 0.4.0-alpha.2 base `web` row still writes only `fetchProvider: http` (`dsh-base/cordis.patch.yml:526-529`); this plugin still writes `searchProvider: um-web-search` + `fetchProvider: http`, so install-time takeover is unchanged |
| Upgrade path | A peer/dev-only installation needs no uninstall/reinstall: update code/dependencies, run `pnpm install && pnpm build`, then recompose the profile or restart Desktop; the settings namespace and config shape are unchanged, so existing settings stay |

### 0.3.x → 0.4.0 Desktop adaptation (ADR-0014)

| Change | Effect |
| --- | --- |
| Support window moves to the 0.4.0-alpha.1 family | `engines.dsh` and every `dsh-*` peer become `>=0.4.0-alpha.1 <0.5.0-0` (the `<0.5.0-0` sentinel blocks `0.5.0-*` prereleases while admitting all of `0.4.x`), with cordis peer `>=4.2.2-alpha.3 <5` and schemastery peer `>=3.20.2-alpha.3 <4`; stay on plugin 0.9.0 for DSH 0.3.x hosts |
| Client associated service key uses `:` | The client `inject` entry `remote.credentials` becomes `remote:credentials` (the `dsh.client.inject` module-graph package edges are unchanged); credential reads, writes, and notifications behave as before |
| Base `web` row and default selection change | Base 0.4 writes only `fetchProvider: http` on `web`; without `searchProvider` the seam picks `deepseek-official` / `deepseek-search-api` by model route and `web-deepseek-api` adds `deepseek-fetch-api` for fetching. This plugin's patch still writes `searchProvider: um-web-search` + `fetchProvider: http`, so install-time takeover is unchanged |
| Dependency baseline moves as one family | devDependencies, overrides, and `minimumReleaseAgeExclude` move to `0.4.0-alpha.1` (`cordis` `4.2.2-alpha.3`, `schemastery` `3.20.2-alpha.3`), so a local `link:` checkout resolves the same `dsh-web` version as the host; official packages stay peer/dev-only |
| Upgrade path | Upgrading from 0.9.0 (already a peer/dev-only closure) leaves no hoisted official packages behind: update the code/package and recompose the profile or restart Desktop. The `um-web-search` settings namespace and `providers[]` shape are unchanged, so existing settings are kept |

<a id="adr"></a>

## 🏛️ Architecture decisions & research

| Document | Subject |
| --- | --- |
| [ADR-0001](./.um.agents/constraints/ADR-0001-web-search-exa.md) | Exa as a built-in DSH web search provider |
| [ADR-0002](./.um.agents/constraints/ADR-0002-dual-backend-strategy.md) | The dual-backend strategy pattern (umbrella provider) and the layered settings UI |
| [ADR-0003](./.um.agents/constraints/ADR-0003-dev-version-chain.md) | The dev version chain (base version + 14-digit version code) |
| [ADR-0004](./.um.agents/constraints/ADR-0004-multi-source-strategy.md) | The multi-source strategy rebuild: the `providers[]` model, the paid/free state machine, concurrency and caching, the DeepSeek Official integration |
| [ADR-0005](./.um.agents/constraints/ADR-0005-playwright-visual-testing.md) | Choosing Playwright for real visual interaction tests |
| [ADR-0006](./.um.agents/constraints/ADR-0006-dsh-017-adaptation.md) | Adapting to DSH 0.1.7: the settings subsystem rewrite and the card rebuild on the official primitives |
| [ADR-0007](./.um.agents/constraints/ADR-0007-dsh-020-rc2-single-track.md) | Narrowing to the single DSH 0.2.0-rc.2 track: Desktop alignment and the semver prerelease resolution defect |
| [ADR-0008](./.um.agents/constraints/ADR-0008-dsh-021-rc2-peer-only-closure.md) | Adapting to DSH 0.2.1-rc.2: official packages as peer/dev-only, dropping the profile dependency closure (the `waiting for web` root cause) |
| [ADR-0009](./.um.agents/constraints/ADR-0009-dsh-030-performance-visual.md) | Adapting to DSH 0.3.0-rc.4 and the full performance/visual pass: the dual waterfall contract, bounded fan-out, LRU cache, and the grouped settings card |
| [ADR-0010](./.um.agents/constraints/ADR-0010-dependency-upgrade-leftovers.md) | Dependency upgrade and review leftovers: Playwright 1.66, the inert `order` removed from a keyed slot, a 29x cheaper cache copy, and 64-reference describe batching |
| [ADR-0011](./.um.agents/constraints/ADR-0011-deep-review-fixes.md) | Deep-review fixes: client/Host alignment, uncached aborts, single degrade classifier, trailing credential probe, three-state credential badges |
| [ADR-0012](./.um.agents/constraints/ADR-0012-concurrency-deadline.md) | Leftover closure: a concurrency soft deadline so a hung source cannot block, and params edits preserving their original type |
| [ADR-0013](./.um.agents/constraints/ADR-0013-source-timeout.md) | Historical per-source timeout decision (5 min original default); current defaults and total budget are in the consolidated ADR-0016 |
| [ADR-0014](./.um.agents/constraints/ADR-0014-dsh-040-alpha1-adaptation.md) | Single-track DSH 0.4.0-alpha.1 adaptation: `remote:credentials` associated service key, the `>=0.4.0-alpha.1 <0.5.0-0` window, and the 0.4 dependency baseline |
| [ADR-0015](./.um.agents/constraints/ADR-0015-dsh-040-alpha2-ts7.md) | DSH 0.4.0-alpha.2 / Cordis 4.2.2-alpha.4 / Schemastery 3.20.2-alpha.4 alignment and the TypeScript-first migration: `src/index.ts` and `src/client.ts` are the sources, TypeScript 7.1.2 builds `lib/*.js` |
| [ADR-0016](./.um.agents/constraints/ADR-0016-secure-transport-search-budget.md) | Search transport security and budgets: pinned undici dispatcher, DNS/HTTPS blocking, per-source and total ceilings, and cancellation semantics |
| [ADR-0017](./.um.agents/constraints/ADR-0017-strict-types-host-modules.md) | Strict TypeScript, Host module boundaries, the complete `lib/` output tree, and the Client-owned public form model |
| [Parallel API research dossier](./.um.agents/constraints/parallel-search-research.md) | The Parallel REST / MCP shape, its differences from Exa, and the open risks |
| [Hardcoded-semantics index](./.um.agents/constraints/hardcode-index.md) | Every hardcoded value with a short path, to be synced one by one on upgrade |

<a id="support"></a>

## 🙏 Support

If this plugin helps you, consider buying me a coffee ☕️

<div align="center">

<a href="https://ko-fi.com/unforgetmemory" target="_blank" rel="nofollow"><img src="https://img.shields.io/badge/donate-Ko--fi-ff5f5f?logo=ko-fi&style=flat-square" alt="Ko-fi" style="max-width:100%"></a>

</div>

<a id="license"></a>

## 📄 License

[MIT](./LICENSE) © 2026 [UnforgetMemory](https://github.com/UnforgetMemory)
