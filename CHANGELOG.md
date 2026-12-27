# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.11.1] - 2026-12-27

### Fixed

- **Host lifecycle and transport boundaries.** MCP requests now send
  `MCP-Protocol-Version`, release standard Response bodies on failure, and
  best-effort `DELETE` sessions behind an independent 1-second timeout. Closed
  transports reject new fetches, retired Agents are awaited, dual-stack DNS
  keeps every validated address for family fallback, and proxied routes skip
  local DNS preflight. Cache TTL is clamped to its documented 1–86400 range;
  sequential all-timeout failures retain `WEB_ABORTED`.
- **Client save and credential boundaries.** Partial settings commits keep the
  new revision fence and only retry credential drafts, `RemoteResult.ok` is
  checked, null `keys` drafts render safely, and rapid reference churn
  coalesces to one pending describe under a global four-batch bound. Credential
  drafts are trimmed, draft fields satisfy the full SettingsValueField prop
  contract, and the visual stub returns the RemoteResult shape.
- **Build publish recovery and docs hygiene.** `lib/` is staged before the
  swap, an interrupted `lib` backup is recovered on the next write build, and
  public README/patch files no longer expose upstream implementation paths.

## [0.11.0] - 2026-12-27

### Changed

- **DSH 0.4.0-alpha.2 support window and TypeScript-first sources (ADR-0015).**
  `engines.dsh` and every `dsh-*` peer now span `>=0.4.0-alpha.2 <0.5.0-0`
  (`-0` sentinel on the next minor), `cordis` peer is `>=4.2.2-alpha.4 <5`,
  and `schemastery` peer is `>=3.20.2-alpha.4 <4`. Development pins, workspace
  overrides, and the pnpm release-age whitelist move to `0.4.0-alpha.2` /
  `cordis` `4.2.2-alpha.4` / `schemastery` `3.20.2-alpha.4` as one exact family.
  The package line is `0.11.0`; DSH 0.3.x hosts stay on 0.9.0,
  and DSH 0.4.0-alpha.1 is outside this single-track window.
- **TypeScript 7.1.2 is now the source toolchain.** Host `src/index.ts` plus
  `src/host/**` and browser `src/client.ts` are the maintenance sources;
  `pnpm typecheck` runs strict `tsc -p tsconfig.json --noEmit`, and `pnpm build`
  runs `scripts/build.mjs` to publish the complete `lib/` tree
  (`lib/index.js`, `lib/client.js`, `lib/host/**`).
  The package entry points, single-file client wrapper, settings namespace, and
  provider configuration shape remain unchanged.
- The plugin requires Node.js `>=22.19.0` for the pinned `undici` transport.
- **Security and reliability hardening.** Direct Exa, Parallel, MCP, and DeepSeek Messages requests now use a pinned transport after DNS preflight; paid endpoints require HTTPS, private DNS results are rejected, and DSH proxy routes reuse the official proxy dispatcher. Search attempts now use a 24-second default source budget and a 55-second total budget with explicit partial-result and cancellation semantics.
- **Strict TypeScript and module boundaries.** Host code now uses strict TypeScript with `src/host/**` modules for contracts, endpoints, transport, protocols, results, and backends. The Client owns its public form model instead of reaching into private official model members, and the build publishes the complete `lib/` tree.
- Refresh the bilingual README with the DSH 0.4.0-alpha.2 compatibility baseline and current Desktop 0.4.0-rc.1 setup,
  TypeScript-first development workflow, endpoint safety, and the `numResults`
  contract; align the user patch template with the current support window and
  the base `web` row's `fetchProvider`-only config.

### Fixed

- **Host transport and cancellation hardening.** Endpoint policy rejects IPv6
  multicast/site-local/translation prefixes plus userinfo, query, and fragment
  base URLs. DNS preflight now races attempt cancellation, cancelled attempts
  cannot fetch after a late lookup, and pinned Agents rotate when DNS returns a
  new address. Upstream response bodies are read with a 2 MiB streaming cap.
- **DeepSeek adapter error and snippet handling.** `web_search_tool_result_error`
  objects surface as provider errors instead of empty successes; quota/rate-limit
  errors degrade while invalid input and malformed payloads stay terminal, and
  result/citation snippets share the 800-character cap.
- **Credential probe and dev-version chain.** `prime()` resolves after draining
  its trailing pass, resolved API keys are validated through `normalizeApiKey`,
  and `dev:version` tracks `src/host/constants.ts` / `lib/host/constants.js`
  with a new `--check` preflight.
- **Client save correctness and drafts.** All section edits now share one
  revision-fenced mutation, including `enabled`, `cache`, and `providers`;
  credential drafts are validated before any settings or credential write;
  malformed structured drafts are refused instead of coerced; edits and
  discard are ignored during an in-flight save so new drafts cannot be lost.
- **Dependency cleanup.** Removed the unused direct
  `@deepseek-ai/dsh-web-search-deepseek` peer/dev dependency and orphaned
  override/release-age entries; the lockfile stays aligned with the manifest.
- **Client `inject` keeps the `:` associated service key** (`remote:credentials`
  instead of `remote.credentials`, per the DSH 0.4.0-alpha.1
  `cordis-associate-colon` guide carried forward into alpha.2). Property access
  `ctx.remote.credentials` and `ctx.remote.$on("credentials/reference-updated", ...)`
  are unchanged, and the card no longer relies on the deprecated `.`-to-`:`
  compatibility layer.

### Tests

- The node:test and Playwright suites cover the real-cordis `internal/config`
  scope/invariant contract, the DeepSeek `max_uses` / `maxUses` wire contract,
  the manifest version window, and `remote:credentials` injection. Exact case
  totals are intentionally not pinned here; use the current test-run output.

## [0.9.0] - 2026-12-22

### Added

- **Bounded concurrent fan-out.** `concurrency` now caps in-flight sources
  instead of dispatching every enabled source at once.
- **Pinned formatter tooling.** Prettier 3.8.5, repository configuration,
  ignore rules, and `format` / `format:check` scripts.

### Fixed

- **Partial fan-out answers are never cached.** A soft-deadline merge now
  reports `truncated: true` and skips the result cache.
- **Caller cancellation settles promptly** even when a transport ignores its
  abort signal.
- **Cache invalidation is fenced from in-flight searches**, and credential
  reference updates invalidate cached results.
- **Runtime provider parameters are deep-copied**, so mutating resolved
  options cannot mutate the live section or built-in defaults.
- **Settings edits cannot be lost during an asynchronous save**, and stale
  credential drafts for externally removed references are refused.
- **Invalid typed provider parameters are rejected before the wire** instead
  of being saved as strings.
- **Provider action names include the provider**, so repeated move and
  configure controls are distinguishable.
- **Version updates are preflighted before any file is written.**

### Changed

- Target the DSH 0.3.0-rc.4 family and sync the support window, READMEs,
  ADRs, hardcode index, and test counts.

### Security

- Reject unsafe endpoint schemes and literal loopback, private, link-local,
  metadata, and IPv4-mapped addresses; anonymous MCP requests do not follow
  redirects.

### Tests

- 218 node:test cases and 16 Playwright cases, including endpoint, bounded
  concurrency, partial-cache, cancellation, cache-generation, deep-copy,
  save-race, and invalid-parameter regressions.

## [0.8.4] - 2026-12-21

### Added

- **A per-source ceiling (`sourceTimeoutSeconds`, default 5 minutes).** ADR-0012
  bounded the whole search but explicitly left the per-attempt case open, so one
  wedged upstream (a stalled socket, a hung MCP session) could still sit until the
  host's own budget expired. Each attempt now has its own ceiling, configurable
  from 10 to 3600 seconds and visible on the settings card as "Max wait per
  source". The default is deliberately far above the host's 60 s `web_search`
  budget: the ceiling exists to bound a genuinely frozen endpoint, not to police
  normal latency, and a deployment that raises the host budget should not be
  countermanded by a low plugin cap. A hand-edited out-of-range value clamps to
  the documented bounds when the section resolves (matching `ttlSeconds` /
  `concurrency`) instead of failing the whole resolve; the settings card refuses
  the same value before it reaches the wire, so the clamp is only a
  defence-in-depth path for values that bypass the card.

### Fixed

- **The ceiling is enforced by racing, not by handing down a signal.** The first
  implementation only composed `AbortSignal.timeout()` with the caller's signal
  and passed it down — measured: an attempt against a transport that ignores the
  signal still hung forever, because an `AbortSignal` is a notification and never
  forces a promise to settle. The attempt is now raced against its own timer, so
  a timeout fires regardless of whether the transport cooperates
- **An abandoned attempt no longer keeps the process alive.** `AbortSignal.timeout()`
  carries an uncleatable internal timer: a search that settled in 60 ms left the
  process running for the full **300 s** ceiling (measured `duration_ms: 300207`).
  The ceiling is now an owned `AbortController` plus a clearable timer, cleared in
  `finally` and additionally `unref`'d as defence in depth — the same search now
  lets the process exit in **196 ms**
- **A timed-out source degrades the chain instead of ending the search.** The
  ceiling's error was a bare `WEB_ABORTED` with no `_degradable` flag, which
  `searchSequential` treats as terminal: a paid tier that hung threw away a
  healthy free tier, and a hung provider never gave the next provider its turn
  (measured: one fetch, then `WEB_ABORTED`). A timeout is now marked degradable,
  so it means "this attempt is hopeless, try the next" — while the caller's
  cancel stays terminal, because that one means "stop the whole search"
- **A truncated concurrent result is no longer cached.** `search()` only refused
  to cache a *caller*-cancelled result, but a per-source timeout aborts the
  attempt's own controller, so the caller's signal stayed clean and a fan-out
  that dropped a source cached the short answer for the whole TTL (measured: the
  follow-up search made zero requests). A concurrent search that lost a source to
  the ceiling now skips the cache
- **Every timed-out source is named.** With all concurrent sources timing out,
  only the first one reached the message ("Exa did not answer within 60ms"),
  hiding that Parallel had been tried too. They are now combined like the
  non-timeout path already did
- **The timeout message reports the span that elapsed**, not the configured one:
  a ceiling shortened to 40 ms no longer claims "did not answer within 300s"
- **An out-of-range source timeout is refused on the card** instead of crossing
  the wire and coming back as the generic `saveFailed`, which names neither the
  field nor its range. `concurrency` already had this guard; the new field and
  the cache TTL now have it too
- **Removed dead code left by the concurrency rewrite** (`runPool`, an unused
  `clearDeadline`) and corrected two comments that described behaviour the code
  does not have: a "first-good-wins" fan-out (ADR-0012 D1 explicitly rejected
  that design) and a timeout being "no provider blamed"

### Tests

- 207 node:test cases (up from 196): a truncated attempt reporting `WEB_ABORTED`
  with a message naming the cause, the 5-minute default with its clamping bounds,
  a settled attempt leaving no lingering timer, a timed-out tier degrading to the
  next one, a timed-out provider yielding to the next provider, a truncated
  concurrent result staying out of the cache, every timed-out source being named,
  and the card refusing an out-of-range source timeout before the wire. The whole
  suite finishes in about 1.2 s.
## [0.8.3] - 2026-12-21

Closes the two defects ADR-0011 recorded as "known, not fixed".

### Fixed

- **A hung source can no longer hold a completed result hostage.** The pool settled
  as a whole, so one endpoint that never answered left a finished sibling
  undelivered indefinitely — measured: still hanging at 800 ms with no timeout
  anywhere to bound it, and a merely slow source (5 s) cost **15 s** of wall clock
  while a fast source had already produced results. A concurrent search now runs
  under a shared soft deadline (`10 s`, inside the host's 60 s `web_search`
  budget): whatever has arrived is merged and served, and the stragglers finish
  unawaited with their rejections contained. The deadline only fires once at least
  one source has answered, so a genuinely slow-but-working deployment still
  completes, and it stays a MERGE — sources that answer in time still contribute
  (a first-good-wins version was implemented, broke seven merge tests, and was
  discarded)
- **`params` edits preserve their original type.** The control stringified every
  value, so `true` rendered as `"true"` and `{lang:"en"}` as `"[object Object]"`,
  and editing wrote the string back — `params` is `z.dict(z.any())`, so the Host
  stored the mangled value without complaint. Scalars now print as-is and
  structure prints as JSON; an edit is read back as the type the value already
  had (number / boolean / structure), and text that cannot be read as that shape
  is kept verbatim for the corrupt-draft guard to refuse instead of being silently
  coerced

### Tests

- 196 node:test cases (up from 193): the hung-source deadline, a slow-but-in-time
  source still merging, and the `params` type round-trip. The deadline and the
  `params` rendering were both confirmed RED by injecting the defect.
## [0.8.2] - 2026-12-21

A full-depth review (reading every line of `lib/`, not just the diff) found eight
more defects in code whose tests were already green.

### Fixed

- **The card can no longer accept a save the Host will reject.** `defaultProvider`
  was trimmed by the client but not by the Host, so `"exa "` passed client
  validation and then threw `does not name a configured provider` on the Host —
  surfacing as a generic `saveFailed`. The runtime resolver did not trim either,
  so the same value silently fell through to the first provider. Both Host sites
  now trim, matching the client
- **`primaryTier` no longer flips when a provider is edited.** The Host reads
  `=== "paid" ? "paid" : "free"` (with a `"free"` schema default) while the card
  read `=== "free" ? "free" : "paid"`, so any stored non-canonical value rendered
  as "paid" while the Host served "free" — and every provider edit re-serialises
  the whole list, making one save enough to flip it permanently
- **An abort-truncated concurrent result is never cached.** Returning the sources
  collected so far is correct (ADR-0009 D4), but those sources were never checked
  against the ones still in flight; caching them pinned a partial answer for the
  entire TTL, and a later uncancelled caller got a cache hit instead of a search
- **A client HTTP status no longer degrades on the anonymous path.**
  `markDegradable` is now the single classifier: given a non-degradable status it
  returns the error untouched. Before, the MCP paths marked every failure
  degradable without consulting the status — measured 400/404/422 all switching
  providers, contradicting the README's "client 4xx never falls back" rule that
  the paid REST path already honoured
- **A key saved during an in-flight credential probe is now probed again.** The
  single-flight pass merged the request but had read the pre-change snapshot, so
  the new key was never re-probed, `ready()` stayed false, and the `web_search`
  tool never appeared. A dirty bit schedules exactly one trailing pass
- **An unanswered credential reference reads as unknown, not as "Not
  configured".** A failed or slow `describe` collapsed to `configured: false`
  with a writable input, which invited overwriting a key that is already stored.
  Unknown references now show "Checking…" and lock the field until an answer
  arrives
- **Two classes of unhandled rejection are gone.** `abortable()` left the
  abandoned operation's late rejection unconsumed (a host crash under
  `--unhandled-rejections=strict`), and four `void prime()` /
  `void migrateUmwsCredentials()` call sites discarded a promise that can reject

### Changed

- The `enabled` draft now trims before its blank check, matching the other three
  write-only controls; editing a field clears a stale validation banner; and the
  never-referenced `description` copy key is gone

### Tests

- 193 node:test cases (up from 187). Six new regressions — the trim contract, the
  uncached abort, the 404 no-degrade, the trailing probe, the unknown badge, and
  the `primaryTier` normalisation — four of which were confirmed RED by injecting
  the defect they guard. Known gap recorded in ADR-0011: a hung source still holds
  the whole concurrent search open, because no per-attempt timeout exists yet

## [0.8.1] - 2026-12-20

### Changed

- **The result cache hands back a cheaper, safer copy.** `cloneResult` replaced
  its `JSON.parse(JSON.stringify(...))` round-trip with a field-by-field shallow
  copy over the fixed result shape: measured **8.4 µs → 0.29 µs** for a
  10-source result (≈29×), and `structuredClone` was benchmarked at 9.2 µs so it
  was not an option. Every result mapper builds optional fields through
  conditional spreads, so `undefined` never appears as an own property and the
  two copies are equivalent; the copy stays field-by-field so a future field
  cannot be silently dropped the way a JSON boundary would drop it
- **The slot registration no longer carries an inert `order`.** `ui-slots` sorts
  by `order` only for `list`/`hoc` occupants, and `plugins.row.config` is
  `keyed`, so `order: 60` changed nothing while implying a priority this plugin
  does not have. The option and its now-dead `ORDER` constant are gone
- **`@playwright/test` upgraded 1.62.1 → 1.66.1** (with the matching Chromium
  build). All 16 visual cases pass and **the pixel baselines needed no
  re-shoot** — rendering is identical. The DSH dependency family stays at
  0.3.0-rc.4: that is still npm's `next` tag, and `cordis` 4.2.1 /
  `schemastery` 3.20.1 are already `latest`

### Fixed

- **Credential reads for an oversized configuration no longer serialise.** The
  64-reference batches now dispatch concurrently instead of one round trip after
  another (measured 115 ms → 30 ms for four batches), and each batch still
  settles independently: one rejection leaves only its own references unknown
  while the others publish their answers

- **More than 64 credential references no longer blank every key badge.**
  `MAX_DESCRIBE_REFS = 64` is a hard schema bound on the settings controller's
  `describe` input, and an oversized batch is rejected **wholesale**, so one
  over-limit request turned every badge into "Not configured". Reads now go out
  in batches of 64 and merge their answers; a failed batch leaves only its own
  references unknown while the rest still resolve

### Tests

- 187 node:test cases. The cache-detachment case now also proves the container
  is isolated (pushing onto a returned array cannot grow the stored entry, a
  mutated `truncated` flag does not stick, successive hits share no source
  object) and the describe batching has its own 70-reference regression plus a 130-reference
  case that proves the batches overlap and that one failed batch does not hide the
  rest. Both
  were verified RED by injecting the defect they guard against

## [0.8.0] - 2026-12-20

### Fixed

- **BREAKING: the pre-persist config validation actually runs on DSH 0.3.x
  now.** The `internal/config` waterfall changed shape between cordis 4.0.5 and
  4.2.1: 4.0.5 dispatches `waterfall(fiber, "internal/config", config, next)` so
  a listener sees the fiber as `this`, while 4.2.1 dispatches
  `waterfall("internal/config", fiber, next)` so `this` is `undefined` and the
  fiber arrives as the first argument. The listener scoped itself with
  `this?.runtime`, so on every 0.3 host the guard never matched, the listener
  bailed out through `next()` untouched, and the cross-field invariants
  (duplicate provider ids, a `defaultProvider` naming no provider) were
  **silently unenforced** — no error, no warning, just no validation. The
  listener now recognizes the fiber under either convention and reads the
  candidate through `next()`, which is the innermost `() => config` in both. A
  regression test drives both call shapes plus a foreign row and asserts the
  wire scope stays exact (own row validated once, every other row zero)
- **A concurrent search no longer throws away results it already collected.**
  `searchConcurrent` re-threw `WEB_ABORTED` if ANY source aborted, discarding
  the successes before they could be merged — and the host aborts at its 60s
  `web_search` budget, exactly when a completed answer matters most. Successful
  results are now served; the abort surfaces only when nothing came back
- **The DeepSeek Official provider reports itself available again.** The
  official `DeepSeekSearchProvider` requires a positive `maxTokens` in
  `available()`, sends `max_tokens: options.maxTokens` in the request body, and
  sets `anthropic-version: options.apiVersion` on every call — but the umbrella
  passed neither, so `max_tokens` was `undefined`, the version header went
  missing, and `available()` answered **false** for every DeepSeek row (measured:
  `before: false`, `after: true`). Its own defaults (`2023-06-01` / `4096`) are
  now supplied explicitly and remain overridable through provider `params`
- **The support window no longer admits 0.4.0 prereleases.** The host preflight
  compares with `includePrerelease: true`, so a bare `<0.4.0` upper bound also
  matched `0.4.0-rc.1` and `0.4.0-rc.9` — the next family's prereleases would
  have loaded as "compatible" without ever being audited (this is the same
  mechanism that let the old `>=0.2.0-rc.1 <0.3.0` window accept
  `0.3.0-rc.4`, just pointed the other way). Every range now ends in
  `<0.4.0-0`, which admits `0.3.0`, `0.3.1`, and `0.3.0-rc.4` while excluding
  the whole 0.4.0 prerelease line

### Changed

- **BREAKING: the support window moves to DSH 0.3.0-rc.4** (ADR-0009 D1).
  `engines.dsh` and every `@deepseek-ai/dsh-*` peer are now
  `>=0.3.0-rc.4 <0.4.0-0`, cordis `>=4.2.1 <5`, schemastery `>=3.20.1 <4`;
  devDependencies, the `pnpm-workspace.yaml` overrides and the release-age
  whitelist follow the same family. 0.2.x hosts are no longer supported — stay
  on 0.7.1 for those. The old `>=0.2.0-rc.1 <0.3.0` window did not actually
  reject `0.3.0-rc.4` (the preflight compares with `includePrerelease: true`),
  which is why the plugin loaded while the validation above was dead; it would
  however have rejected the 0.3.0 **stable** release outright
- **Concurrent searches fan out across providers and tiers, one key per paid
  tier** (ADR-0009 D3). The fan-out was the full provider × tier × key product:
  two sources with eight keys produced **18 upstream requests for one
  `web_search`**, ten of them queued behind the pool limit. Every key of one
  provider reaches the same endpoint with the same body, so the extra keys added
  billed requests and tail latency without adding result diversity. One provider
  × one tier is now one source; the remaining keys stay available to the
  sequential fallback chain, and `keysStrategy: random` still works because the
  first key of that strategy is already a per-search shuffle
- **The result cache evicts by least recently USED, not least recently
  inserted** (ADR-0009 D6). Map iteration order is insertion order, and a hit
  did not refresh it, so a hot query inserted early was evicted while colder,
  newer entries survived. `cacheHit()` deletes and re-inserts on a hit, drops
  expired entries on read, and `cachePut()` sweeps expired entries before
  enforcing the cap
- **The cache fingerprint carries only the scalars a request builder reads**
  (ADR-0009 D7). `params` is a free-form dictionary, so serialising it whole let
  an oversized value written by someone else inflate every lookup; it is now
  projected to named scalars in sorted order, and nested values — which no
  builder consumes — no longer reset the cache
- **`prime()` probes credentials concurrently and shares one pass across
  overlapping calls** (ADR-0009 D5). It ran a serial double loop and had no
  in-flight guard, while being fired on activation, on every settings save, and
  on every credential update: four overlapping calls performed 32 store
  resolves. A single-flight promise collapses them into one pass, and the pass
  itself runs every reference in parallel
- **`hasPristineProviders` compares field by field** instead of serialising both
  lists. It runs on every `resolveOptions()`, so a migrated section no longer
  pays a full `JSON.stringify` on every availability check and search

### Added

- **`ready()` and provider metadata for the 0.3.0 seams.** DSH 0.3.0 registers
  the `web_search` tool only while `ctx.web.searchReady(provider)` is true, and
  a provider without `ready()` counts as ready — so the tool was offered even
  with no usable source and failed only on call. The umbrella now answers
  `ready()` with the same local, network-free answer as `available()`. The same
  release adds the `title` and bilingual `description` that 0.3.0's provider
  pickers render through `listProviders()`, so the "Web search and fetch"
  settings page shows what this provider is instead of a bare id
- **A regrouped, token-driven settings card** (ADR-0009 D8). The form now splits
  into a "Behaviour" group (master switch, default provider, concurrency, cache)
  and a "Providers" group, each framed with `--dsw-alias-border-l2` over
  `--dsw-alias-bg-layer-2`; provider rows became individual cards over
  `--dsw-alias-bg-layer-1` with a one-line endpoint summary (host only), so the
  collapsed list answers "what will serve a search?" without opening the details
- **Hint text follows the host's text-scale axis.** `HINT` moved from
  `12px/18px` to `0.75rem` with a unitless `lineHeight`, so it grows with the
  OS/Settings text scale instead of staying fixed while the primitive rows
  beside it resize
- **The validation banner is a live region.** It renders only after a refused
  save, so a `role="alert"` container is what announces it to assistive tech
  rather than leaving it a silent visual change
- **The provider details modal mounts only while open and focuses its content.**
  The primitives render nothing when closed, so an always-mounted modal still
  built that whole subtree on every card render; it is now conditional and
  carries `data-modal-autofocus` so focus lands in the details instead of the
  first tabbable control. That anchor also needs `tabIndex={-1}`: the modal layer
  focuses it with `focusWithoutRing()`, and a plain `div` silently refuses
  focus, which would drop the caret to `BODY` and out of the dialog entirely —
  the attribute alone is worse than nothing, because it skips the
  first-tabbable fallback too
- `.um.agents/constraints/ADR-0009-dsh-030-performance-visual.md` records the
  decisions, the measured evidence, and the remaining verification gap

### Tests

- 185 node:test cases (up from 175), including the two waterfall call shapes,
  foreign-row pass-through, LRU eviction of a touched hot entry, the expired
  sweep on write, `prime()` single-flight, a completed source surviving an abort
  elsewhere, and the DeepSeek wrapper receiving its `apiVersion`/`maxTokens`. The pre-write review added
  two more: the cache TTL stays editable while the cache is off, and the details
  modal body carries `tabIndex={-1}` so the modal layer's autofocus actually
  lands on it instead of falling through to `BODY`. The Playwright case count is
  unchanged at 16, but three pixel baselines were re-shot for the regrouped card

## [0.7.1] - 2026-10-18

### Fixed

- **Configuring models on the Desktop Models page no longer fails with
  `$.providers expected array but got [object Object]`**. The pre-persist
  `internal/config` waterfall is GLOBAL — every row resolves through every
  listener — and this plugin's listener imposed its own schemastery schema on
  every plain-object candidate. `llm-pi-ai` (the official LLM-provider section
  the Models page writes) names a dict-shaped `providers` key of its own, so
  every Models-page save, settings migration, and volatile commit of a
  dict-shaped section died on this plugin's array schema. The listener now
  scopes itself to rows composed from THIS plugin: cordis `dispatch` binds
  `this` to the fiber being resolved (the loader's own listeners discriminate
  the same way), so the listener matches `this.runtime` against the exported
  `Config` identity and the plugin name, and every foreign row rides through
   untouched. Regression tests pin the llm-pi-ai pass-through, the listener
   match, and the own-row enforcement; `tests/plugin.test.mjs` also drives the
   real cordis dispatch for the scoped waterfall integration.
- **A section that passes the schema but breaks a cross-field invariant now
  fails its own load.** The loader's init resolution runs the schema only, and
  the pre-persist waterfall does not exist yet while the entry itself is being
  resolved, so a hand-written patch row with, say, duplicate provider ids
  loaded fine and misbehaved at runtime. `apply` validates its resolved
  section up front (fail loudly per the config rules), and `validateConfig`
  now ranges the default-provider membership over the builtin trio when the
  persisted `providers` list is empty — matching what `resolveOptions` serves
  at runtime instead of rejecting an emptied list that names a builtin
- The agent preset mount no longer fails with `expected object but got
  [object Object],…` (`planning` / `compaction` / `delegation` /
  `cordis:group`). The pre-persist `internal/config` waterfall is GLOBAL —
  `cordis.filter` is never installed, so every row in every subtree resolves
  through every listener — and this plugin's listener ran its own schemastery
  schema over the candidate unguarded. The agent presets mount `cordis:group`
  entries whose config is an entry LIST (an array), so the schema rejected
  those three rows, the preset mount audit failed, and the whole preset
  stopped mounting. Non-object candidates now ride through untouched; a
  regression test pins the listener's pass-through contract

### Added

- **Pre-write validation in the settings card.** The card now mirrors the
  Host's cross-field invariants client-side (duplicate provider ids, empty
  ids, duplicate key refs, credential-reference grammar, default-provider
  membership) and adds the one range the Host schema would reject a save for
  (concurrency 1–8). The whole document a save would produce — committed
  section plus every planned op plus every coerced write-only draft — is
  validated BEFORE anything is sent, so a doomed save is refused with a
  specific bilingual warning instead of failing halfway at the Host with a raw
  schemastery message and its section scalars already written (the form model
  writes scalars before the write-only handlers run). A refused save raises
  the failed flag — so discard still clears the drafts — and shows which id or
  reference is at fault; provider ids are trimmed on save so benign
  surrounding whitespace from a hand-written row no longer wedges the
  trimmed-id invariant
- **Compatibility feedback for a foreign-shaped stored `providers` value.** A
  committed `providers` that is an object rather than an array (an older
  format or a foreign writer) renders as the builtin fallback with a bilingual
  warning tag instead of silently showing an empty list, and the card refuses
  a save that would leave the object shape standing — the Host resolves the
  whole document through the schema and would reject any write to that section
  anyway

### Changed

- **BREAKING: single-track DSH 0.2.0 support (ADR-0007)** — the dependency
  window narrows to `>=0.2.0-rc.1 <0.3.0` on every `@deepseek-ai/dsh*` peer and
  dependency (`engines.dsh` likewise); DSH 0.1.7 and earlier are no longer
  supported. Root cause of the dual-runtime state on DeepSeek Harness Desktop
  0.2.0-rc.2: the previous window `>=0.1.7-alpha.2 <0.3.0` never matches the
  `0.2.0-rc.*` prereleases under plain semver (a prerelease satisfies a range
  only through a comparator of the same `[major,minor,patch]` tuple), so pnpm
  resolved the plugin's whole runtime closure to `0.1.7-rc.2` while the Desktop
  host runs `0.2.0-rc.2` — the compatibility gate passed anyway because it
  compares with `includePrerelease: true`. `>=0.2.0-rc.1` carries the
  `[0,2,0]` prerelease comparator, so the family resolves to the newest 0.2.0
  prerelease (currently `0.2.0-rc.2`) and future `0.2.x` stables
- Test/dev baseline aligned to `0.2.0-rc.2`: all `@deepseek-ai/*`
  devDependencies and the `pnpm-workspace.yaml` overrides family moved from
  `0.1.7-alpha.2`, plus a `dsh-llm: 0.2.0-rc.2` override (pnpm resolved it to
  `0.2.0-rc.1` while `dsh-web`'s peer spec is exact `0.2.0-rc.2`); the
  `SettingsFormModel` mirror in `tests/render.test.mjs` was re-verified
  line-for-line against `dsh-client-ui-primitives@0.2.0-rc.2`
  (`lib/index.js:7104-7377` — semantics unchanged, only references updated)
- `pnpm-workspace.yaml` carries a `minimumReleaseAgeExclude` whitelist for the
  `@deepseek-ai/*` `0.2.0-rc.2` family so fresh installs can resolve versions
  published within pnpm's default 24-hour release-age gate
- **Official packages are no longer runtime dependencies (ADR-0008)** —
  `dependencies` is empty; `@deepseek-ai/cordis` (`>=4.0.4 <5`), `schemastery`
  (`>=3.18.4 <4`), and the five DSH web/seam packages (`>=0.2.0-rc.1 <0.3.0`)
  are peer-declared only, with the exact `0.2.1-rc.2` family kept in
  devDependencies and in the `pnpm-workspace.yaml` overrides as the test
  baseline. The profile's `autoInstallPeers: false` keeps peers out of the
  profile dependency closure, so no official copy can shadow the installation
  copy. Refreshes must **uninstall then reinstall**: a hoisted 0.2.0-rc.2
  closure from an earlier install is not removed by a version bump alone

### Fixed

- Desktop profile installs now resolve the same package versions the Desktop
  runtime carries (single `WebError` / seam family per process) instead of a
  parallel `0.1.7-rc.2` closure
- **The plugin no longer breaks the DSH `web` seam on a 0.2.1 Desktop host
  (`tool-web … waiting for web`)** (ADR-0008). The Desktop auto-updated to DSH
  `0.2.1-rc.2` while the plugin still pinned the official family through
  `dependencies: >=0.2.0-rc.1 <0.3.0`: under plain semver no comparator of the
  `[0,2,1]` tuple exists, so pnpm installed the whole `0.2.0-rc.2` closure into
  the profile. The 0.2.1 profile-resolution preflight judges each row by the
  package the profile actually resolves (profile-local copies win over the
  installation copy), and every `0.2.0-rc.2` official package carries exact
  `0.2.0-rc.2` peers, so it disabled the `web` row outright (`dsh: disabling
  profile plugin row "web": Plugin @deepseek-ai/dsh-web@0.2.0-rc.2 is
  incompatible with dsh 0.2.1-rc.2`). `ctx.web` was never provided and every
  dependent row stayed PENDING — `web-deepseek-api`, `web-fetch-http`, this
  plugin's own `um-web-search`, and the preset-mounted `tool-web` (hence the
  reported message). With the official packages peer/dev-only, every row
  resolves the installation copy and the same package works on both
  `0.2.0-rc.2` and `0.2.1-rc.2` hosts. No `lib/` or `cordis.patch.yml` change
  was needed; `tests/boundary.test.mjs` now pins the empty runtime dependency
  closure as a regression gate

## [0.7.0] - 2026-09-29

### Added

- DSH 0.1.7 settings model (ADR-0006 D2): the settings namespace is now the
  Loader entry id `um-web-search` (was the plugin-chosen `web-search-exa`), the
  Plugins page form is derived from the exported `Config` schema, and the fields
  that apply live are declared `.volatile()` (`enabled`, `defaultProvider`,
  `concurrency`, the whole `cache` object, and the whole `providers` array)
- Settings card rebuilt on the official primitives (ADR-0006 D3):
  `SettingsForm` / `SettingsFormModel` / `SettingsValueField` /
  `SettingsSecretField`, with the provider list and the cache carried as
  write-only controls that persist one `providers` / `cache` path op each
- Cross-field validation (unique provider ids, unique key references, a
  `defaultProvider` that names a configured provider) now rides the pre-persist
  `internal/config` waterfall, replacing the removed settings `validate` hook
- `loader/volatile-update` listener replaces the removed settings `onChange`
  hook: a volatile-only save invalidates the result cache and re-primes
  credential presence without remounting the plugin
- Credentials in the card go through `ctx.remote.credentials.describe(refs)` and
  `ctx.remote.credentials.set(ref, value)` (positional), the 0.1.7 browser wire
  face, replacing the removed `connection.api.credentials` envelope; the card
  also follows `credentials/reference-updated` through `ctx.remote.$on`
- Optional `cordis.patch.snippet.yml` template for a deployment that wants to
  pin another backend or override this plugin's row by hand

### Changed

- Dependency family declares a SUPPORT WINDOW rather than one patch line:
  `>=0.1.7-alpha.2 <0.3.0` on every `@deepseek-ai/dsh*` peer and dependency
  (`@deepseek-ai/cordis` stays `~4.0.4`, `@deepseek-ai/schemastery` `~3.18.4`).
  Peers pinning a single patch (`0.1.7-alpha.2`) or a caret (`^0.1.7-alpha.2`,
  which means `<0.2.0`) are refused by the plugin compatibility gate against a
  0.2.x runtime, see Verification; and the whole RUNTIME closure is declared as
  dependencies because the profile's `nodeLinker: hoisted` +
  `autoInstallPeers: false` never hoists those packages to the profile root, so
  a peers-only declaration cannot resolve at load time. The closure is
  `cordis`, `dsh-llm`, `dsh-credentials`, `dsh-launch-environment`, `dsh-web`,
  `dsh-web-search-deepseek`, `schemastery`; `dsh-brand`, `dsh-invariants`, and
  `dsh-settings` were dropped (zero imports in `lib/`)
- Settings now persist into the profile patch's `um-web-search` row `config`
  (DSH 0.1.7 storage) instead of the separate settings document; changing the
  patch row id moves where the card reads and writes
- The card registers into the Plugins page slot `plugins.row.config` with key
  `um-dsh-websearch#um-web-search` (the retired `settings.plugin.item` slot and
  the `settingsScope` service do not exist on 0.1.7), reads and writes through
  `ctx.configForms.get("um-web-search")`, and gates on
  `ctx.configForms.whileServed([...])` so an uncomposed plugin leaves no trace
- The card renders as the Plugins page row: a one-line effective-strategy
  summary (enabled sources in order → concurrency) plus the official
  `SettingsForm`; the bespoke CSS namespace, modal, tabs, accordion, header
  button, and About section are gone, and the retired `ABOUT_VERSION` constant is
  no longer part of the dev-version chain
- Legacy flat config keys (`preferred`, `exaEnabled`, `allowAnonymous`, …) stay
  readable but non-volatile: while `providers` is still the pristine builtin
  default they synthesize `providers[]`, and after the first save from the new
  card they become inert leftovers the settings service cannot clear
- Key handling in the card: references are still auto-generated and never
  hand-edited, a blank key draft keeps the stored credential, written values are
  trimmed, and a reference the credentials grammar would refuse is reported as an
  unaccepted save instead of being silently skipped
- README/README.en.md rewritten for the 0.1.7 requirements, the new settings
  location and card, the two-key bundle patch, and the migration notes

### Fixed

- Bundle patch no longer drops `fetchProvider`: an id-targeted patch replaces the
  targeted row's whole `config`, so the `web` row override now restates BOTH keys
  (`searchProvider: um-web-search` and `fetchProvider: http`). Previously
  `fetchProvider` was silently deleted and `web_fetch` survived only because the
  base composition registers a single fetch provider; a second one would have
  turned every fetch into `WEB_PROVIDER_AMBIGUOUS`
- Host half links again on DSH 0.1.7: the named import of the removed
  `installSettingsSection` / `settingsNamespace` exports (a module-load failure)
  is gone, along with the `setSource` / `current()` read path that 0.1.7 replaced
  with per-operation `config.<field>.get()`
- Client half mounts again on DSH 0.1.7: the removed `settingsScope` service,
  `settings.plugin.item` slot, `connection.api.credentials` envelope, and
  `Primitives.IconChevronDownOutline14` icon are all out of the code path
- The card's credential drafts round-trip again: the component built its draft map
  from `state.keys.text` while `state.keys` is the already-parsed map, so the map
  was always empty — a staged key literal was not pruned when its row was removed
  (an orphaned literal could still be written), two keys' drafts could not
  coexist, and a typed draft never echoed back into the value control. The
  controller now exposes the write-only control's raw text as `keysText` and the
  card parses that; three regression tests cover the echo, the coexistence, and
  the prune

### Breaking Changes

- **DSH `>=0.1.7-alpha.2 <0.3.0` is required.** The plugin targets the settings
  subsystem introduced in 0.1.7 and verified on both the 0.1.7 line and
  0.2.0-rc.2; the `0.1.1-rc.2` family is no longer supported, and no shim is
  provided (a shim would create duplicate service instances alongside the host,
  which is more dangerous than an outright incompatibility)
- **The `web-search-exa` settings namespace is no longer read.** DSH 0.1.7 stores
  settings in the profile patch's row `config` and the namespace IS the Loader
  row id, so settings previously stored under `web-search-exa` are not imported:
  they fall back to the factory defaults and must be re-entered once in the new
  card. Legacy flat config keys keep bridging the gap until the first save (see
  Changed), but they are no longer the storage model
- **The card UI was rebuilt on the official primitives.** The bespoke stylesheet
  and its `um-dsh-websearch-*` class namespace, the modal/tab/accordion layout,
  the card header button, and the About section are retired; the 5 pixel
  baselines of the Playwright visual suite (ADR-0005) are invalidated and the
  suite must be redone against the official primitives

### Verification

- `dsh plugin --profile dsh017test add <repo>` followed by
  `dsh --profile dsh017test --dump-config` composes `web: {searchProvider:
  um-web-search, fetchProvider: http}` plus the `um-web-search` row, proving the
  bundle layer and the Loader really mount on the 0.1.7 family
- Host suite green: 124 tests, 0 failures (`tests/plugin.test.mjs` 82,
  `tests/boundary.test.mjs` 36, `tests/version.test.mjs` 6)
- Browser-half suite green: 39 tests, 0 failures (`tests/render.test.mjs`,
  re-harnessed against the official primitives and the `configForms` /
  `remote.credentials` contracts) — `pnpm test` totals 163 passing tests and 0
  failures, with no `todo` cases left
- Playwright suite green: 14 cases over the generated `card.html` fixture
  (`pnpm test:visual`), covering the mount gate, the staged save ops, provider
  ordering, the key write path and badges, and the refusal of a corrupt draft
- Published-shape install verified, not just a local link: `pnpm pack` →
  `dsh plugin --profile <p> add <tarball>` passes the plugin compatibility gate,
  unpacks only the published files (no `tests/`, no `scripts/`), records
  `file:…/um-dsh-websearch-0.7.0.tgz`, appends the package to
  `dsh.profile.bundles`, keeps the two-key `web` row in `--dump-config`, and
  `import("um-dsh-websearch")` resolves from inside the profile with 5 volatile
  config fields — verified in BOTH a base-only profile and a profile built from
  the shipped `web` template (the same bundle set as a real deployment)
- The peer RANGE is load-bearing: the gate compares every `@deepseek-ai/dsh*`
  peer against the *app-boot* package's version (which trails the CLI: the
  0.1.7-alpha.2 CLI shipped app-boot `0.1.7-rc.1`). Exact `0.1.7-alpha.2` pins are
  refused outright, and `^0.1.7-alpha.2` — semantically `<0.2.0` — is refused by
  a 0.2.x runtime; `>=0.1.7-alpha.2 <0.3.0` is accepted by both
- Compatible against the CURRENT 0.2.0-rc.2 runtime, verified end to end: with
  the 0.2.0-rc.2 CLI the gate accepts the plugin, `--dump-config` still composes
  `web: {searchProvider: um-web-search, fetchProvider: http}` plus the
  `um-web-search` row, and `import("um-dsh-websearch")` resolves from inside the
  profile. Every API this plugin uses was re-checked against 0.2.0-rc.2 sources:
  `dsh-settings` still exports only `SettingsForms`/`SettingsConflictError`/
  `redactSecrets` with the same `volatileForm`/`mutate` internals, `dsh-web`
  still owns `{searchProvider, fetchProvider}` + `registerSearchProvider` +
  `WebError`, the base `web` row still carries both keys, the client slots are
  still `plugins.row.config` (with `rowConfigKey`), `ctx.configForms` and
  `ctx.remote.credentials` are unchanged, the primitives export every component
  the card uses (and still do not ship `IconChevronDownOutline14`), and both
  credential events (`reference-updated`, `record-updated`) are still fanned out
- Peers alone are not enough to RUN: with `nodeLinker: hoisted` +
  `autoInstallPeers: false` the host packages stay out of the profile root, so
  the load-time imports failed in both profiles until the runtime closure was
  declared as dependencies (the failures and the fix are recorded in ADR-0006 D1)
- Residual gap, stated rather than implied: no real-browser render was verified
  for this release (the card's behaviour is covered by the stub harness and the
  Playwright suite instead)

## [0.6.0] - 2026-09-11

### Added

- Multi-provider strategy rebuild (ADR-0004): an ordered `providers[]` config
  model where every provider carries an independent paid-REST tier, a free
  anonymous-MCP tier, a `primaryTier`, an ordered/random key list, and per-key
  two-way fallback switches (`allowFreeToPaid` / `allowPaidToFree`)
- Paid/free fallback correctness: a tier fallback only fires when BOTH the
  switch on the exhausted key and the target tier's enable flag are on
- DeepSeek Official backend wrapping the framework's own
  `DeepSeekSearchProvider` (new dependency `@deepseek-ai/dsh-web-search-deepseek`
  pinned to the dsh family), never registered under the official id
- Concurrent fan-out: `concurrency > 1` runs every enabled source
  (provider × tier × key) under a bounded pool and merges the successes with
  URL dedup; `concurrency = 1` keeps the sequential fallback chain
- In-memory result cache with a `cache.enabled` switch and a 1–86400s TTL,
  invalidated on every settings change
- `UM_WS_` credential namespace (`UM_WS_EXA_API_KEY` /
  `UM_WS_PARALLEL_API_KEY` / `UM_WS_DEEPSEEK_API_KEY`) with a one-time
  copy migration from the legacy `EXA_API_KEY` / `PARALLEL_API_KEY` defaults
  (the legacy references are never deleted)
- Rebuilt settings card: first screen carries the master switch, live strategy
  line, concurrency and cache controls, and a provider list with role badges
  and ↑↓ ordering; the dialog edits every provider's tiers, keys, endpoints
  and params
- Playwright visual interaction test suite (ADR-0005): 30 cases covering
  static visual snapshots (5 pixel-diff baselines), interactive state toggling,
  modal/tab/save/discard flows, form validation (invalid numResults blocks save),
  modal lifecycle (dirty badge, legacy key unset), radio control, status line
  updates, layout overflow/scroll, viewport-responsive dialog widths, ARIA
  accessibility roles, and CSS design token assertions; fixture generator
  produces browser-executable pages with a minimal React re-render loop
- Settings dialog UX improvements: primary-tier radio auto-enables the target
  tier to prevent "primary = X but X is disabled" contradictions, fallback
  switches show a conditional warning while they are armed and the target
  tier is disabled, the "Add
  key" button moves above the key list for faster access, and the per-provider
  editor renders fully expanded (the provider tab is the navigation, no nested
  collapse controls); Playwright suite expanded to 35 cases
- Card header adopts the official DSH plugin-card interaction: the whole card
  is a header button (`aria-expanded`, "Show/Hide settings" label, rotating
  chevron, unsaved badge) that collapses and expands the card body in place,
  matching the built-in cards in the Plugins settings page; the details dialog
  splits into one tab per provider (Exa / Parallel / DeepSeek Official) plus
  About, mounting only the active provider's editor
- Key credentials flow: references are auto-generated (`UM_WS_EXA_API_KEY`,
  `UM_WS_EXA_API_KEY_1`, …; stable per row, never user-edited), the user
  enters the key VALUE, and saving writes it through the official DSH
  credentials wire face (`connection.api.credentials.set`) with a blank value
  keeping the current stored credential — key literals never land in the
  settings config; each row shows its live configured/unconfigured state via
  `credentials.describe`
- Key value leak hardening: the page only ever learns whether a value is
  non-blank — stored literals are never echoed back (masked placeholder only),
  browser autofill is suppressed (`autoComplete="new-password"`), whitespace
  alone never counts as a value, written values are trimmed, and staged input
  leaves the page on save
- Key rows become accordion items: each key collapses to its reference +
  configured-state badge and expands in place to the value input and its
  switches, with exactly one row open at a time; a newly added key
  auto-expands for immediate input

### Fixed

- KeyEditor received its data through the reserved React `key` prop; real
  React strips `key` from component props, so clicking "Add key" crashed the
  settings card in the live deployment. The row now receives the entry as
  `entry`, and the test React emulates key stripping to keep the regression
  caught

### Changed

- Strategy configuration lives in one `providers[]` array whose index is the
  priority; the legacy flat keys are synthesized at resolve time and cleared
  once the new shape is saved (zero-storage migration, namespace unchanged)

### Breaking Changes

- The pre-0.6.0 flat configuration keys (`preferred`, `exaEnabled`,
  `allowAnonymous`, `fallbackToPaid`, `apiKeyEnv`, …) are no longer stored;
  they are read for migration and removed on the next save

## [0.5.1] - 2026-09-04

### Fixed

- Declared the `@deepseek-ai/dsh-client-ui-settings-plugins` client inject edge
  so the settings card bundle materializes after its slot host
- Removed the unused `credentialRef` import

## [0.5.0] - 2026-09-04

### Added

- `dsh.bundle` manifest (`dsh.bundle.patch: ./cordis.patch.yml`): `dsh plugin
  --profile web add` now registers the package as a profile layer and mounts
  its patch row automatically — no manual profile patch entry

### Changed

- Canonical patch row id `um-web-search` (was `web-search-exa`); the settings
  namespace stays `web-search-exa`, so stored settings need no migration
- Dependency family aligned at 0.1.1-rc.2 (`dsh-launch-environment`
  0.1.0-rc.8 → 0.1.1-rc.2) with pnpm overrides moved to `pnpm-workspace.yaml`
  (pnpm ≥10 ignores the package.json `pnpm` key)

### Breaking Changes

- Profiles that hand-inserted a patch row with the legacy id
  `web-search-exa` must remove it before upgrading, or the plugin mounts twice

### Fixed

- `dsh plugin --profile web add` installing the package as a plain dependency
  with the "declares no dsh.bundle" warning

## [0.4.0] - 2026-08-29

### Added

- Dual-backend strategy behind one umbrella provider (canonical id `um-web-search`,
  legacy `exa` alias): a plugin-level master switch, per-backend enable flags, a
  `preferred` routing choice, and a cross-backend degrade on server-side rejection
- Parallel (parallel.ai) backend: authenticated REST `/v1/search` and keyless
  anonymous MCP (`web_search`), `turbo`/`fast`/`basic`/`advanced` mode presets, and
  a 1–20 result cap
- Layered settings card: a simplified first screen (master switch + live strategy
  status) and an advanced-settings dialog with Overview / Exa / Parallel / About tabs
- Effective-strategy panel: role badges, a primary-backend radio, and mismatch
  warnings with a one-click swap when the preferred backend is disabled
- About tab (version, source, author, Ko-fi support)
- Dev version chain: base + 14-digit version code via `pnpm dev:version`, reset via
  `pnpm dev:version:reset`

### Changed

- Rebuilt the card stylesheet under a `um-dsh-websearch-` class/token namespace with
  theme-adaptive tinted badges and an adaptive dialog width (720px cap, viewport-aware)
- Shortened the bilingual field copy; the master switch now reads "启用搜索 / Enable search"

## [0.3.0] - 2026-08-28

### Added

- Two-way fallback chain between authenticated REST `/search` and keyless anonymous
  MCP, enabled by `fallbackToPaid` / `fallbackToAnonymous`: a server-side rejection
  on the primary transport retries through the other, while aborts, missing
  credentials, client 4xx, contract, and network failures never degrade
- Two fallback switches to the bilingual settings card

### Changed

- Rebranded the settings card title and description to UM (UM 网页搜索 / 非官方网路搜索插件)
- Reworked bilingual READMEs with a modern minimal layout
- Swap the README hero to the PNG banner and inline the badge row

## [0.2.0] - 2026-08-27

### Added

- Exa web search provider for DeepSeek Harness with two transports: authenticated
  REST `/search` and keyless anonymous MCP (`web_search_exa`) via Exa's hosted endpoint
- Settings-driven `enabled` switch, off by default, live-reload without restart
- Bilingual settings card (Simplified Chinese / English) following the DSH UI language
- Credentials-service key resolution with environment fallback
- Provider and settings-card rendering test suites
