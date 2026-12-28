import test from "node:test";
import assert from "node:assert/strict";
import { Context as CordisContext } from "@deepseek-ai/cordis";
import * as pkg from "../lib/index.js";

// ---- test harness --------------------------------------------------------

/** One new-model Exa provider entry (paid primary, one UM_WS_ key). */
function exaEntry(overrides = {}) {
	return {
		id: "exa",
		name: "Exa",
		enabled: true,
		primaryTier: "paid",
		paid: { enabled: true, baseURL: "https://api.exa.ai" },
		free: { enabled: false, baseURL: "https://mcp.exa.ai/mcp" },
		keys: [{ ref: pkg.UM_WS_EXA_API_KEY, enabled: true, allowFreeToPaid: false, allowPaidToFree: false }],
		keysStrategy: "ordered",
		numResults: 5,
		params: { searchType: "auto" },
		...overrides,
	};
}
/** One new-model Parallel provider entry. */
function parallelEntry(overrides = {}) {
	return {
		id: "parallel",
		name: "Parallel",
		enabled: true,
		primaryTier: "paid",
		paid: { enabled: true, baseURL: "https://api.parallel.ai" },
		free: { enabled: false, baseURL: "https://search.parallel.ai/mcp" },
		keys: [{ ref: pkg.UM_WS_PARALLEL_API_KEY, enabled: true, allowFreeToPaid: false, allowPaidToFree: false }],
		keysStrategy: "ordered",
		numResults: 10,
		params: { mode: "fast" },
		...overrides,
	};
}
/** Mock context: credentials store, event capture, provider capture. */
function makeCtx(creds = {}) {
	const events = new Map();
	const ctx = {
		get: (name) =>
			name === "credentials"
				? {
						resolve: async (ref) => creds[ref] ?? void 0,
						set: async (ref, value) => {
							creds[ref] = { value };
						},
						unset: async (ref) => {
							delete creds[ref];
						},
					}
				: void 0,
		inject: () => {},
		on: (name, handler) => {
			events.set(name, handler);
		},
		web: { registerSearchProvider: () => {} },
	};
	const registered = [];
	ctx.web.registerSearchProvider = (provider) => registered.push(provider);
	return { ctx, registered, events, creds };
}
/** An umbrella over one fixed config, wired to a mock credential store. */
function makeUmbrella(config, creds = {}) {
	const harness = makeCtx(creds);
	const runtimeConfig = config;
	if (
		runtimeConfig != null &&
		typeof runtimeConfig === "object" &&
		typeof runtimeConfig.endpointResolver !== "function"
	)
		runtimeConfig.endpointResolver = testEndpointResolver;
	const umbrella = new pkg.UmWebSearchProvider(() => pkg.resolveOptions(harness.ctx, runtimeConfig), testTransport);
	return { ...harness, umbrella };
}
/**
 * Resolve a raw config through the exported schema and unwrap the live
 * references: on DSH 0.1.7+ `Config(raw)` yields `Volatile` references whose
 * `.get()` is the value an operation reads (ADR-0006 D2).
 */
const resolved = (raw) => pkg.liveSection(pkg.Config(raw));
/** Apply the plugin for one fixed config; returns the registered providers. */
function applyWithConfig(config, creds = {}) {
	const harness = makeCtx(creds);
	pkg.apply(harness.ctx, pkg.Config(config));
	return harness;
}
const withFetch = async (mock, run) => {
	const original = globalThis.fetch;
	globalThis.fetch = mock;
	try {
		return await run();
	} finally {
		globalThis.fetch = original;
	}
};
const testTransport = (url, init) => globalThis.fetch(url, init);
const jsonOk = (body) => ({ ok: true, status: 200, json: async () => body });
const jsonReject = (status, message) => ({ ok: false, status, json: async () => ({ error: { message } }) });
const mcpResponse = (text) => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => text });
// Search tests replace global fetch, so use a deterministic public answer for
// transport preflight instead of touching the real DNS resolver.
const testEndpointResolver = async () => ["93.184.216.34"];
/** Parallel REST success payload. */
const parallelResults = (urls) =>
	jsonOk({ results: urls.map((url, i) => ({ url, title: `P${i}`, excerpts: [`snippet ${i}`] })) });
/** Exa REST success payload. */
const exaResults = (results) => jsonOk({ results });

// ---- config defaults + lenient enums ------------------------------------

test("config: new-model defaults are safe (master off, 3 builtin providers)", () => {
	const value = resolved({});
	assert.equal(value.enabled, false);
	assert.equal(value.defaultProvider, "exa");
	assert.equal(value.concurrency, 1);
	assert.equal(value.cache.enabled, false);
	assert.equal(value.cache.ttlSeconds, 60);
	assert.equal(value.providers.length, 3);
	assert.deepEqual(
		value.providers.map((p) => p.id),
		["exa", "parallel", "deepseek"],
	);
	assert.equal(value.providers[0].enabled, true);
	assert.equal(value.providers[1].enabled, false);
	assert.equal(value.providers[2].enabled, false);
});

test("config: every editable field is volatile so the 0.1.7 settings form can serve it", () => {
	// A field without `.volatile()` is invisible to `ctx.settings.describe()`
	// and every write through the settings service is refused (ADR-0006 D2).
	const flags = Object.fromEntries(
		Object.entries(pkg.Config.dict).map(([key, schema]) => [key, schema.meta?.volatile === true]),
	);
	assert.deepEqual(flags, {
		enabled: true,
		defaultProvider: true,
		concurrency: true,
		cache: true,
		sourceTimeoutSeconds: true,
		providers: true,
	});
	// The array is volatile as a WHOLE: schemastery forbids volatile array
	// elements, so the card writes `providers` with one path op.
	assert.equal(pkg.Config.dict.providers.meta?.volatile, true);
	assert.equal(pkg.Config.dict.providers.inner?.meta?.volatile, undefined);
});

test("config: the settings namespace is the Loader entry id", () => {
	// DSH 0.1.7 addresses settings by entry id, not by a plugin-chosen string.
	assert.equal(pkg.WEB_SEARCH_EXA_SETTINGS_NAMESPACE, "um-web-search");
});

test("config: provider/key defaults resolve for sparse entries", () => {
	const value = resolved({ providers: [{ id: "exa" }] });
	assert.equal(value.providers[0].enabled, true);
	assert.equal(value.providers[0].primaryTier, "free");
	assert.equal(value.providers[0].paid.enabled, false);
	assert.equal(value.providers[0].free.enabled, false);
	assert.deepEqual(value.providers[0].keys, []);
});

test("config: lenient enum strings survive resolution; runtime normalizes them", () => {
	// A hand-edited invalid enum value must not fail the section resolve.
	const value = resolved({ providers: [{ id: "exa", primaryTier: "turbo", keysStrategy: "weird" }] });
	assert.equal(value.providers[0].primaryTier, "turbo");
	assert.equal(value.providers[0].keysStrategy, "weird");
	// The runtime projection normalizes both back to defaults.
	const opts = pkg.resolveOptions(makeCtx().ctx, value);
	assert.equal(opts.providers[0].primaryTier, "free");
	assert.equal(opts.providers[0].keysStrategy, "ordered");
});

test("config: invalid numeric ranges are rejected by the schema", () => {
	assert.throws(() => pkg.Config({ concurrency: 0 }));
	assert.throws(() => pkg.Config({ concurrency: 9 }));
	assert.throws(() => pkg.Config({ cache: { ttlSeconds: 0 } }));
});

test("validateConfig: duplicate provider ids are rejected", () => {
	assert.throws(
		() => pkg.validateConfig(resolved({ providers: [exaEntry(), { ...exaEntry(), id: "exa" }] })),
		/duplicate provider id "exa"/u,
	);
});

test("validateConfig: empty provider id is rejected", () => {
	assert.throws(() => pkg.validateConfig(resolved({ providers: [{ id: "  " }] })), /non-empty id/u);
});

test("validateConfig: duplicate key references inside one provider are rejected", () => {
	const entry = exaEntry();
	entry.keys = [
		{ ref: "UM_WS_EXA_API_KEY", enabled: true, allowFreeToPaid: false, allowPaidToFree: false },
		{ ref: "UM_WS_EXA_API_KEY", enabled: true, allowFreeToPaid: false, allowPaidToFree: false },
	];
	assert.throws(() => pkg.validateConfig(resolved({ providers: [entry] })), /repeats the key reference/u);
});

test("validateConfig: defaultProvider must name a configured provider", () => {
	assert.throws(
		() => pkg.validateConfig(resolved({ defaultProvider: "brave" })),
		/does not name a configured provider/u,
	);
	assert.doesNotThrow(() => pkg.validateConfig(resolved({ defaultProvider: "exa" })));
});

// ---- legacy zero-storage migration --------------------------------------

test("legacy: flat keys synthesize providers, preferred routes the order", () => {
	const legacy = {
		enabled: true,
		preferred: "parallel",
		exaEnabled: true,
		parallelEnabled: true,
		allowAnonymous: false,
		fallbackToAnonymous: true,
		fallbackToPaid: false,
		apiKeyEnv: "EXA_API_KEY",
		baseURL: "https://api.exa.ai",
		mcpBaseURL: "https://mcp.exa.ai/mcp",
		numResults: 7,
		searchType: "neural",
		parallelAllowAnonymous: true,
		parallelFallbackToPaid: true,
		parallelFallbackToAnonymous: false,
		parallelApiKeyEnv: "PARALLEL_API_KEY",
		parallelBaseURL: "https://api.parallel.ai",
		parallelMcpBaseURL: "https://search.parallel.ai/mcp",
		parallelNumResults: 12,
		parallelMode: "basic",
	};
	const { umbrella } = makeUmbrella(legacy);
	const opts = umbrella.resolveOptions();
	assert.equal(opts.defaultProvider, "parallel");
	assert.equal(opts.enabled, true);
	const exa = opts.providers.find((p) => p.id === "exa");
	assert.equal(exa.enabled, true);
	assert.equal(exa.primaryTier, "paid");
	assert.equal(exa.paid.enabled, true);
	assert.equal(exa.free.enabled, true); // fallbackToAnonymous
	assert.equal(exa.numResults, 7);
	assert.equal(exa.params.searchType, "neural");
	assert.equal(exa.keys[0].ref, pkg.UM_WS_EXA_API_KEY); // legacy default remapped
	assert.equal(exa.keys[0].allowPaidToFree, true);
	assert.equal(exa.keys[0].allowFreeToPaid, false);
	const parallel = opts.providers.find((p) => p.id === "parallel");
	assert.equal(parallel.enabled, true);
	assert.equal(parallel.primaryTier, "free");
	assert.equal(parallel.free.enabled, true);
	assert.equal(parallel.paid.enabled, true); // fallbackToPaid
	assert.equal(parallel.numResults, 12);
	assert.equal(parallel.params.mode, "basic");
	assert.equal(parallel.keys[0].ref, pkg.UM_WS_PARALLEL_API_KEY);
	assert.equal(parallel.keys[0].allowFreeToPaid, true);
	assert.ok(opts.providers.some((p) => p.id === "deepseek" && p.enabled === false));
});

test("legacy: custom credential references survive the remap untouched", () => {
	const opts = pkg.resolveOptions(makeCtx().ctx, {
		enabled: true,
		preferred: "exa",
		exaEnabled: true,
		allowAnonymous: false,
		apiKeyEnv: "MY_EXA_KEY",
	});
	assert.equal(opts.providers.find((p) => p.id === "exa").keys[0].ref, "MY_EXA_KEY");
});

test("legacy: new-model providers win when no legacy keys survive", () => {
	const config = { enabled: true, defaultProvider: "exa", providers: [exaEntry(), parallelEntry({ enabled: false })] };
	const opts = pkg.resolveOptions(makeCtx().ctx, config);
	assert.equal(opts.providers.length, 2);
	assert.equal(opts.defaultProvider, "exa");
});

test("legacy: no legacy keys and no providers falls back to the builtin trio", () => {
	const opts = pkg.resolveOptions(makeCtx().ctx, { enabled: true });
	assert.deepEqual(
		opts.providers.map((p) => p.id),
		["exa", "parallel", "deepseek"],
	);
	assert.equal(opts.defaultProvider, "exa");
});

test("resolveOptions: invalid concurrency/ttl clamp defensively", () => {
	const opts = pkg.resolveOptions(makeCtx().ctx, {
		enabled: true,
		concurrency: "many",
		cache: { enabled: true, ttlSeconds: -5 },
	});
	assert.equal(opts.concurrency, 1);
	assert.equal(opts.ttlSeconds, 60);
});

test("resolveOptions: runtime params are detached from persisted and builtin objects", () => {
	const config = { enabled: true, providers: [exaEntry({ params: { searchType: "auto", nested: { depth: 1 } } })] };
	const { umbrella } = makeUmbrella(config);
	const first = umbrella.resolveOptions();
	first.providers[0].params.nested.depth = 9;
	first.providers[0].params.extra = true;
	assert.equal(config.providers[0].params.nested.depth, 1);
	assert.equal(config.providers[0].params.extra, undefined);
	const second = umbrella.resolveOptions();
	assert.equal(second.providers[0].params.nested.depth, 1);

	const builtin = new pkg.UmWebSearchProvider(() => pkg.resolveOptions(makeCtx().ctx, {}));
	const builtinOptions = builtin.resolveOptions();
	builtinOptions.providers[0].params.searchType = "keyword";
	assert.equal(pkg.BUILTIN_PROVIDERS[0].params.searchType, "auto");
});

test("resolveOptions: unknown provider ids are dropped", () => {
	const opts = pkg.resolveOptions(makeCtx().ctx, {
		enabled: true,
		providers: [
			exaEntry(),
			{
				id: "brave",
				name: "Brave",
				enabled: true,
				paid: { enabled: true, baseURL: "https://api.brave.com" },
				free: { enabled: false, baseURL: "" },
				keys: [],
				keysStrategy: "ordered",
				numResults: 5,
				params: {},
			},
		],
	});
	assert.deepEqual(
		opts.providers.map((p) => p.id),
		["exa"],
	);
});

// ---- availability matrix -------------------------------------------------

test("available(): master switch off is unavailable regardless of providers", () => {
	const { umbrella } = makeUmbrella(
		{ enabled: false, providers: [exaEntry()] },
		{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
	);
	assert.equal(umbrella.available(), false);
});

test("available(): enabled provider with a usable paid tier is available (unknown optimistic)", () => {
	const { umbrella } = makeUmbrella({ enabled: true, providers: [exaEntry()] });
	assert.equal(umbrella.available(), true);
});

test("available(): probed-absent key turns availability off honestly", async () => {
	const { umbrella } = makeUmbrella({ enabled: true, providers: [exaEntry()] }, {});
	await umbrella.prime();
	assert.equal(umbrella.keyPresence.get(pkg.UM_WS_EXA_API_KEY), "no");
	assert.equal(umbrella.available(), false);
});

test("available(): unparseable base URL is unusable", () => {
	const { umbrella } = makeUmbrella({
		enabled: true,
		providers: [exaEntry({ paid: { enabled: true, baseURL: "not a url" } })],
	});
	assert.equal(umbrella.available(), false);
});

test("config: defaultProvider whitespace follows the client trim contract", () => {
	const section = {
		enabled: true,
		defaultProvider: "exa ",
		concurrency: 1,
		cache: { enabled: false, ttlSeconds: 60 },
		providers: [exaEntry()],
	};
	// Client validateCandidate trims before membership; Host validation and the
	// runtime resolver must do the same, or the card accepts a save that the Host
	// rejects / then silently falls back to the first provider.
	assert.doesNotThrow(() => pkg.validateConfig(section));
	const opts = pkg.resolveOptions({}, section);
	assert.equal(opts.defaultProvider, "exa");
});

test("config: provider ids and credential refs use the same trimmed values at validation and runtime", () => {
	const entry = exaEntry({
		id: " exa ",
		keys: [{ ref: ` ${pkg.UM_WS_EXA_API_KEY} `, enabled: true, allowFreeToPaid: false, allowPaidToFree: false }],
	});
	assert.doesNotThrow(() => pkg.validateConfig({ providers: [entry], defaultProvider: " exa " }));
	const opts = pkg.resolveOptions(makeCtx().ctx, { enabled: true, providers: [entry], defaultProvider: " exa " });
	assert.equal(opts.providers[0].id, "exa");
	assert.equal(opts.providers[0].keys[0].ref, pkg.UM_WS_EXA_API_KEY);
	assert.equal(opts.defaultProvider, "exa");
});

test("ready(): mirrors availability so the 0.3.0 tool gate can hide web_search (ADR-0009 D10)", async () => {
	// DSH 0.3.0 registers `web_search` only while `ctx.web.searchReady(provider)`
	// is true, and a provider WITHOUT `ready()` counts as ready — so omitting it
	// offered the tool even with no usable source. `ready()` must answer exactly
	// what `available()` answers, without touching the network.
	const off = makeUmbrella(
		{ enabled: false, providers: [exaEntry()] },
		{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
	).umbrella;
	assert.equal(await off.ready(), false, "master switch off is not ready");

	const on = makeUmbrella({ enabled: true, providers: [exaEntry()] }).umbrella;
	assert.equal(await on.ready(), true, "an enabled provider with a usable tier is ready");

	const absent = makeUmbrella({ enabled: true, providers: [exaEntry()] }, {}).umbrella;
	await absent.prime();
	assert.equal(await absent.ready(), false, "a probed-absent key is not ready");
	assert.equal(await absent.ready(), absent.available(), "ready() and available() never disagree");
});

test("the provider carries the localized metadata the 0.3.0 pickers render (ADR-0009 D10)", () => {
	const { umbrella } = makeUmbrella({ enabled: true, providers: [exaEntry()] });
	assert.equal(typeof umbrella.title, "string");
	assert.ok(umbrella.title.length > 0, "title is non-empty");
	assert.equal(typeof umbrella.description, "object");
	assert.ok(umbrella.description.en.length > 0 && umbrella.description.zh.length > 0, "description is bilingual");
});

test("available(): invalid key reference disqualifies the paid tier but free fallback may carry it", () => {
	const entry = exaEntry();
	entry.keys[0].ref = "not a name";
	entry.free.enabled = true;
	entry.keys[0].allowPaidToFree = true;
	entry.primaryTier = "paid";
	const { umbrella } = makeUmbrella({ enabled: true, providers: [entry] });
	// paid disqual, free switched on and parseable -> chain usable
	assert.equal(umbrella.available(), true);
});

test("available(): disabled provider never contributes even when configured", () => {
	const { umbrella } = makeUmbrella(
		{ enabled: true, providers: [exaEntry({ enabled: false })] },
		{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
	);
	assert.equal(umbrella.available(), false);
});

test("available(): deepseek's free tier is forced off even when enabled in config", () => {
	const config = {
		enabled: true,
		providers: [
			{
				id: "deepseek",
				name: "DeepSeek Official",
				enabled: true,
				primaryTier: "free",
				paid: { enabled: false, baseURL: "https://api.deepseek.com/anthropic/v1" },
				free: { enabled: true, baseURL: "https://mcp.example" },
				keys: [],
				keysStrategy: "ordered",
				numResults: 5,
				params: {},
			},
		],
	};
	const opts = pkg.resolveOptions(makeCtx().ctx, config);
	assert.equal(opts.providers[0].free.enabled, false);
});

// ---- sequential paid search (Exa invariants) -----------------------------

test("search(): maps sources, dedupes urls, clamps numResults, normalizes baseURL", async () => {
	const { umbrella } = makeUmbrella(
		{ enabled: true, providers: [exaEntry()] },
		{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
	);
	const result = await withFetch(
		async (url, init) => {
			assert.equal(String(url), "https://api.exa.ai/search");
			assert.equal(JSON.parse(init.body).numResults, 10);
			return exaResults([
				{ url: "https://a.example/", title: "A", text: "  hello world  ", publishedDate: "2026-01-02" },
				{ url: "https://a.example/", title: "dup ignored" },
				{ url: "https://b.example/", highlights: ["h1", 3, "h2"] },
			]);
		},
		() => umbrella.search({ query: "q", maxResults: 99 }),
	);
	assert.equal(result.truncated, false);
	assert.deepEqual(
		result.sources.map((s) => s.url),
		["https://a.example/", "https://b.example/"],
	);
	assert.equal(result.sources[0].title, "A");
	assert.equal(result.sources[0].snippet, "hello world");
	assert.equal(result.sources[0].publishedAt, "2026-01-02");
	assert.equal(result.sources[1].snippet, "h1 … h2");
});

test("search(): paid tiers reject plain HTTP even when the public host is otherwise valid", async () => {
	const { umbrella } = makeUmbrella(
		{ enabled: true, providers: [exaEntry({ paid: { enabled: true, baseURL: "http://api.exa.ai" } })] },
		{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
	);
	assert.equal(umbrella.available(), false);
	let fetches = 0;
	await withFetch(
		async () => {
			fetches += 1;
			throw new Error("paid HTTP must not reach the network");
		},
		() =>
			umbrella.search({ query: "q" }).then(
				() => null,
				(error) => error,
			),
	);
	assert.equal(fetches, 0);
});

test("search(): HTTP error surfaces the Exa body message and marks degradable statuses", async () => {
	const { umbrella } = makeUmbrella(
		{ enabled: true, providers: [exaEntry()] },
		{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
	);
	const error = await withFetch(
		async () => jsonReject(429, "rate limited"),
		() =>
			umbrella.search({ query: "x" }).then(
				() => null,
				(e) => e,
			),
	);
	assert.match(error.message, /rate limited/u);
	assert.equal(error.code, "WEB_PROVIDER_ERROR");
	assert.equal(error._degradable, true);
	assert.equal(error.degradedStatus, 429);
});

test("search(): pre-aborted caller surfaces WEB_ABORTED without a fetch", async () => {
	const { umbrella } = makeUmbrella(
		{ enabled: true, providers: [exaEntry()] },
		{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
	);
	const ctrl = new AbortController();
	ctrl.abort();
	let fetched = 0;
	const error = await withFetch(
		async () => {
			fetched += 1;
			throw new Error("must not run");
		},
		() =>
			umbrella.search({ query: "x" }, ctrl.signal).then(
				() => null,
				(e) => e,
			),
	);
	assert.equal(error.code, "WEB_ABORTED");
	assert.equal(fetched, 0);
});

test("search(): response without results[] throws the stable provider error", async () => {
	const { umbrella } = makeUmbrella(
		{ enabled: true, providers: [exaEntry()] },
		{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
	);
	await withFetch(
		async () => jsonOk({}),
		async () => {
			await assert.rejects(umbrella.search({ query: "x" }), /no results\[\] array/u);
		},
	);
});

test("search(): empty credential resolution throws CREDENTIAL_MISSING before any fetch", async () => {
	const { umbrella } = makeUmbrella({ enabled: true, providers: [exaEntry()] }, {});
	let fetched = 0;
	await withFetch(
		async () => {
			fetched += 1;
			throw new Error("must not run");
		},
		async () => {
			await assert.rejects(
				umbrella.search({ query: "x" }),
				/no API key for "UM_WS_EXA_API_KEY"|WEB_PROVIDER_CREDENTIAL_MISSING/u,
			);
		},
	);
	assert.equal(fetched, 0);
});

test("search(): an invalid stored key reference degrades to CREDENTIAL_MISSING, not a crash", async () => {
	const entry = exaEntry();
	entry.keys[0].ref = "not a name";
	const { umbrella } = makeUmbrella({ enabled: true, providers: [entry] });
	await assert.rejects(
		umbrella.search({ query: "x" }),
		/not a valid environment-variable name|WEB_PROVIDER_CREDENTIAL_MISSING/u,
	);
});

test("search(): failing credential resolution surfaces a provider error", async () => {
	const creds = {
		resolve: async () => {
			throw new Error("vault down");
		},
		set: async () => {},
	};
	const ctx = {
		get: (name) => (name === "credentials" ? creds : void 0),
		inject: () => {},
		on: () => {},
		web: { registerSearchProvider: () => {} },
	};
	const umbrella = new pkg.UmWebSearchProvider(() =>
		pkg.resolveOptions(ctx, { enabled: true, providers: [exaEntry()] }),
	);
	await assert.rejects(umbrella.search({ query: "x" }), /credential resolution failed/u);
});

test("search(): snippets beyond the local cap are truncated", async () => {
	const { umbrella } = makeUmbrella(
		{ enabled: true, providers: [exaEntry()] },
		{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
	);
	const result = await withFetch(
		async () => exaResults([{ url: "https://a.example/", title: "A", text: "x".repeat(2000) }]),
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(result.sources[0].snippet.length, 800);
});

test("search(): zero maxResults falls back to the configured default", async () => {
	const { umbrella } = makeUmbrella(
		{ enabled: true, providers: [exaEntry()] },
		{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
	);
	await withFetch(
		async (url, init) => {
			assert.equal(JSON.parse(init.body).numResults, 5);
			return exaResults([]);
		},
		() => umbrella.search({ query: "q", maxResults: 0 }),
	);
});

test("search(): disabled umbrella throws the settings-disabled error", async () => {
	const { umbrella } = makeUmbrella(
		{ enabled: false, providers: [exaEntry()] },
		{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
	);
	await assert.rejects(umbrella.search({ query: "x" }), /disabled by its settings/u);
});

test("prime(): transient probe failure keeps the optimistic unknown", async () => {
	const creds = {
		resolve: async () => {
			throw new Error("boom");
		},
		set: async () => {},
	};
	const ctx = {
		get: (name) => (name === "credentials" ? creds : void 0),
		inject: () => {},
		on: () => {},
		web: { registerSearchProvider: () => {} },
	};
	const umbrella = new pkg.UmWebSearchProvider(() =>
		pkg.resolveOptions(ctx, { enabled: true, providers: [exaEntry()] }),
	);
	await umbrella.prime();
	assert.equal(umbrella.keyPresence.get(pkg.UM_WS_EXA_API_KEY), undefined);
	assert.equal(umbrella.available(), true);
});

// ---- feature 8: paid/free fallback gating --------------------------------

test("paid→free: server rejection degrades to free only when the last key's switch AND the free tier are on", async () => {
	const entry = exaEntry();
	entry.free.enabled = true;
	entry.keys[0].allowPaidToFree = true;
	const { umbrella } = makeUmbrella({ enabled: true, providers: [entry] }, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	const calls = [];
	const result = await withFetch(
		async (url, init) => {
			calls.push(String(url));
			if (String(url).includes("/search")) return jsonReject(401, "bad key");
			const body = JSON.parse(init.body);
			if (body.method === "initialize")
				return {
					ok: true,
					status: 200,
					headers: { get: () => null },
					text: async () => '{"jsonrpc":"2.0","id":1,"result":{}}',
				};
			return {
				ok: true,
				status: 200,
				headers: { get: () => null },
				text: async () =>
					'{"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"Title: F\\nURL: https://f.example/\\n"}]}}',
			};
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(result.sources[0].url, "https://f.example/");
	assert.ok(calls.some((c) => c.includes("mcp.exa.ai")));
});

test("paid→free: switch on but free tier off means NO fallback (feature 8)", async () => {
	const entry = exaEntry();
	entry.free.enabled = false;
	entry.keys[0].allowPaidToFree = true;
	const { umbrella } = makeUmbrella({ enabled: true, providers: [entry] }, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	let mcpCalls = 0;
	await withFetch(
		async (url) => {
			if (String(url).includes("mcp")) mcpCalls += 1;
			return jsonReject(401, "bad key");
		},
		async () => {
			await assert.rejects(umbrella.search({ query: "x" }), /bad key/u);
		},
	);
	assert.equal(mcpCalls, 0);
});

test("paid→free: switch off blocks the free attempt entirely", async () => {
	const entry = exaEntry();
	entry.free.enabled = true;
	entry.keys[0].allowPaidToFree = false;
	const { umbrella } = makeUmbrella({ enabled: true, providers: [entry] }, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	let mcpCalls = 0;
	await withFetch(
		async (url) => {
			if (String(url).includes("mcp")) mcpCalls += 1;
			return jsonReject(401, "bad key");
		},
		async () => {
			await assert.rejects(umbrella.search({ query: "x" }), /bad key/u);
		},
	);
	assert.equal(mcpCalls, 0);
});

test("free→paid: anonymous rejection degrades to paid only via a key with the switch on", async () => {
	const entry = exaEntry();
	entry.primaryTier = "free";
	entry.free.enabled = true;
	entry.paid.enabled = true;
	entry.keys[0].allowFreeToPaid = true;
	const { umbrella } = makeUmbrella({ enabled: true, providers: [entry] }, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	const result = await withFetch(
		async (url) => {
			if (String(url).includes("mcp.exa.ai")) return { ok: false, status: 503, json: async () => ({}) };
			return exaResults([{ url: "https://p.example/", title: "P" }]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(result.sources[0].url, "https://p.example/");
});

test("free→paid: no key carries the switch, so the failure is terminal (feature 8)", async () => {
	const entry = exaEntry();
	entry.primaryTier = "free";
	entry.free.enabled = true;
	entry.paid.enabled = true;
	entry.keys[0].allowFreeToPaid = false;
	const { umbrella } = makeUmbrella({ enabled: true, providers: [entry] }, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	let restCalls = 0;
	await withFetch(
		async (url) => {
			if (String(url).includes("/search")) restCalls += 1;
			return { ok: false, status: 503, json: async () => ({ error: { message: "mcp down" } }) };
		},
		async () => {
			await assert.rejects(umbrella.search({ query: "x" }), /HTTP 503/u);
		},
	);
	assert.equal(restCalls, 0);
});

test("free→paid: switch on but paid tier off means NO fallback (feature 8)", async () => {
	const entry = exaEntry();
	entry.primaryTier = "free";
	entry.free.enabled = true;
	entry.paid.enabled = false;
	entry.keys[0].allowFreeToPaid = true;
	const { umbrella } = makeUmbrella({ enabled: true, providers: [entry] }, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	let restCalls = 0;
	await withFetch(
		async (url) => {
			if (String(url).includes("/search")) restCalls += 1;
			return { ok: false, status: 503, json: async () => ({ error: { message: "mcp down" } }) };
		},
		async () => {
			await assert.rejects(umbrella.search({ query: "x" }), /HTTP 503/u);
		},
	);
	assert.equal(restCalls, 0);
});

// ---- feature 9: multi-key iteration --------------------------------------

test("ordered keys: a server rejection on K1 advances to K2", async () => {
	const entry = exaEntry();
	entry.keys = [
		{ ref: "UM_WS_KEY_ONE", enabled: true, allowFreeToPaid: false, allowPaidToFree: false },
		{ ref: "UM_WS_KEY_TWO", enabled: true, allowFreeToPaid: false, allowPaidToFree: false },
	];
	const { umbrella } = makeUmbrella(
		{ enabled: true, providers: [entry] },
		{ UM_WS_KEY_ONE: { value: "key-1" }, UM_WS_KEY_TWO: { value: "key-2" } },
	);
	const headers = [];
	const result = await withFetch(
		async (url, init) => {
			headers.push(init.headers["x-api-key"]);
			if (init.headers["x-api-key"] === "key-1") return jsonReject(401, "K1 rejected");
			return exaResults([{ url: "https://k2.example/", title: "K2" }]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.deepEqual(headers, ["key-1", "key-2"]);
	assert.equal(result.sources[0].url, "https://k2.example/");
});

test("ordered keys: an auth failure cools the rejected key for the next search", async () => {
	const entry = exaEntry();
	entry.keys = [
		{ ref: "UM_WS_KEY_ONE", enabled: true, allowFreeToPaid: false, allowPaidToFree: false },
		{ ref: "UM_WS_KEY_TWO", enabled: true, allowFreeToPaid: false, allowPaidToFree: false },
	];
	const { umbrella } = makeUmbrella(
		{ enabled: true, providers: [entry] },
		{ UM_WS_KEY_ONE: { value: "key-1" }, UM_WS_KEY_TWO: { value: "key-2" } },
	);
	const headers = [];
	await withFetch(
		async (_url, init) => {
			headers.push(init.headers["x-api-key"]);
			if (init.headers["x-api-key"] === "key-1") return jsonReject(401, "K1 rejected");
			return exaResults([]);
		},
		async () => {
			await umbrella.search({ query: "one" });
			await umbrella.search({ query: "two" });
		},
	);
	assert.deepEqual(headers, ["key-1", "key-2", "key-2"]);
});

test("cross-provider: a server failure cools the provider for the next search", async () => {
	const config = { enabled: true, defaultProvider: "exa", providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	const hits = [];
	await withFetch(
		async (url) => {
			hits.push(String(url));
			if (String(url).includes("exa")) return jsonReject(503, "exa down");
			return parallelResults(["https://p.example/"]);
		},
		async () => {
			await umbrella.search({ query: "one" });
			await umbrella.search({ query: "two" });
		},
	);
	assert.deepEqual(hits, [
		"https://api.exa.ai/search",
		"https://api.parallel.ai/v1/search",
		"https://api.parallel.ai/v1/search",
	]);
});

test("cross-provider: shared refs keep key cooldown scoped to the provider", async () => {
	const exa = exaEntry({ keys: [{ ref: "SHARED", enabled: true, allowFreeToPaid: false, allowPaidToFree: false }] });
	const parallel = parallelEntry({
		keys: [{ ref: "SHARED", enabled: true, allowFreeToPaid: false, allowPaidToFree: false }],
	});
	const { umbrella } = makeUmbrella(
		{ enabled: true, defaultProvider: "exa", providers: [exa, parallel] },
		{ SHARED: { value: "shared-key" } },
	);
	const hits = [];
	const result = await withFetch(
		async (url) => {
			hits.push(String(url));
			if (String(url).includes("exa")) return jsonReject(401, "exa bad");
			return parallelResults(["https://p.example/"]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.deepEqual(hits, ["https://api.exa.ai/search", "https://api.parallel.ai/v1/search"]);
	assert.equal(result.sources[0].url, "https://p.example/");
});

test("search: waits for an in-flight credential probe after a missing key becomes available", async () => {
	const entry = exaEntry();
	const creds = {};
	const { umbrella } = makeUmbrella({ enabled: true, providers: [entry] }, creds);
	await umbrella.prime();
	creds[pkg.UM_WS_EXA_API_KEY] = { value: "now-present" };
	let release;
	const gate = new Promise((resolve) => {
		release = resolve;
	});
	const original = umbrella.resolveCredentialWithLegacy.bind(umbrella);
	umbrella.resolveCredentialWithLegacy = async (ctx, ref, legacyRef) => {
		await gate;
		return original(ctx, ref, legacyRef);
	};
	const priming = umbrella.prime();
	const searching = withFetch(
		async () => exaResults([]),
		() => umbrella.search({ query: "q" }),
	);
	release();
	await priming;
	await searching;
});

test("random keys: the shuffle picks a different first key (deterministic stub)", async () => {
	const entry = exaEntry();
	entry.keysStrategy = "random";
	entry.keys = [
		{ ref: "UM_WS_KEY_ONE", enabled: true, allowFreeToPaid: false, allowPaidToFree: false },
		{ ref: "UM_WS_KEY_TWO", enabled: true, allowFreeToPaid: false, allowPaidToFree: false },
	];
	const { umbrella } = makeUmbrella(
		{ enabled: true, providers: [entry] },
		{ UM_WS_KEY_ONE: { value: "key-1" }, UM_WS_KEY_TWO: { value: "key-2" } },
	);
	const originalRandom = Math.random;
	Math.random = () => 0; // Fisher-Yates with j=0 reverses the order: K2 first
	let firstKey;
	try {
		await withFetch(
			async (url, init) => {
				if (firstKey === undefined) firstKey = init.headers["x-api-key"];
				return exaResults([{ url: "https://x.example/" }]);
			},
			() => umbrella.search({ query: "q" }),
		);
	} finally {
		Math.random = originalRandom;
	}
	assert.equal(firstKey, "key-2");
});

test("disabled keys never participate in any strategy", async () => {
	const entry = exaEntry();
	entry.keys = [
		{ ref: "UM_WS_KEY_ONE", enabled: false, allowFreeToPaid: false, allowPaidToFree: false },
		{ ref: "UM_WS_KEY_TWO", enabled: true, allowFreeToPaid: false, allowPaidToFree: false },
	];
	const { umbrella } = makeUmbrella(
		{ enabled: true, providers: [entry] },
		{ UM_WS_KEY_ONE: { value: "key-1" }, UM_WS_KEY_TWO: { value: "key-2" } },
	);
	const headers = [];
	await withFetch(
		async (url, init) => {
			headers.push(init.headers["x-api-key"]);
			return exaResults([]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.deepEqual(headers, ["key-2"]);
});

// ---- cross-provider degrade boundaries ------------------------------------

test("cross-provider: a 403 on the head degrades to the next enabled provider", async () => {
	const config = { enabled: true, defaultProvider: "exa", providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	const hits = [];
	const result = await withFetch(
		async (url) => {
			hits.push(String(url));
			if (String(url).includes("exa")) return jsonReject(403, "exa forbidden");
			return parallelResults(["https://p.example/"]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(result.sources[0].url, "https://p.example/");
	assert.deepEqual(hits, ["https://api.exa.ai/search", "https://api.parallel.ai/v1/search"]);
});

test("cross-provider: 400 (client error) never degrades", async () => {
	const config = { enabled: true, defaultProvider: "exa", providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	let parallelCalls = 0;
	await withFetch(
		async (url) => {
			if (String(url).includes("parallel")) parallelCalls += 1;
			return jsonReject(400, "exa validation");
		},
		async () => {
			await assert.rejects(umbrella.search({ query: "q" }), /exa validation/u);
		},
	);
	assert.equal(parallelCalls, 0);
});

test("cross-provider: abort never degrades", async () => {
	const config = { enabled: true, defaultProvider: "exa", providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	const ctrl = new AbortController();
	ctrl.abort();
	let fetches = 0;
	await withFetch(
		async () => {
			fetches += 1;
			throw new Error("must not run");
		},
		async () => {
			await assert.rejects(umbrella.search({ query: "q" }, ctrl.signal), /aborted/u);
		},
	);
	assert.equal(fetches, 0);
});

test("cross-provider: credential missing on the head never degrades", async () => {
	const config = { enabled: true, defaultProvider: "exa", providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" } });
	let fetches = 0;
	await withFetch(
		async () => {
			fetches += 1;
			throw new Error("must not run");
		},
		async () => {
			await assert.rejects(umbrella.search({ query: "q" }), /no API key/u);
		},
	);
	assert.equal(fetches, 0);
});

test("cross-provider: a probed-missing head is skipped in favor of the next provider", async () => {
	const config = { enabled: true, defaultProvider: "exa", providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" } });
	await umbrella.prime();
	const hits = [];
	const result = await withFetch(
		async (url) => {
			hits.push(String(url));
			return parallelResults(["https://p.example/"]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.deepEqual(hits, ["https://api.parallel.ai/v1/search"]);
	assert.equal(result.sources[0].url, "https://p.example/");
});

test("cross-provider: a contract error on the head never degrades", async () => {
	const config = { enabled: true, defaultProvider: "exa", providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	let parallelCalls = 0;
	await withFetch(
		async (url) => {
			if (String(url).includes("parallel")) parallelCalls += 1;
			return jsonOk({});
		},
		async () => {
			await assert.rejects(umbrella.search({ query: "q" }), /no results\[\] array/u);
		},
	);
	assert.equal(parallelCalls, 0);
});

test("cross-provider: both providers server-reject produce a combined error", async () => {
	const config = { enabled: true, defaultProvider: "parallel", providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	const error = await withFetch(
		async (url) => {
			if (String(url).includes("parallel")) return jsonReject(401, "parallel bad key");
			return jsonReject(403, "exa forbidden");
		},
		() =>
			umbrella.search({ query: "q" }).then(
				() => null,
				(e) => e,
			),
	);
	assert.equal(error.code, "WEB_PROVIDER_ERROR");
	assert.match(error.message, /parallel bad key/u);
	assert.match(error.message, /exa forbidden/u);
});

test("cross-provider: a disabled head provider is skipped on search", async () => {
	const config = { enabled: true, defaultProvider: "exa", providers: [exaEntry({ enabled: false }), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" } });
	const hits = [];
	const result = await withFetch(
		async (url) => {
			hits.push(String(url));
			return parallelResults(["https://p.example/"]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.deepEqual(hits, ["https://api.parallel.ai/v1/search"]);
	assert.equal(result.sources[0].url, "https://p.example/");
});

test("cross-provider: defaultProvider flip takes effect on the next search", async () => {
	const config = { enabled: true, defaultProvider: "exa", providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	const hits = [];
	await withFetch(
		async (url) => {
			hits.push(String(url));
			return exaResults([]);
		},
		async () => {
			await umbrella.search({ query: "q" });
			config.defaultProvider = "parallel";
			await umbrella.search({ query: "q" });
		},
	);
	assert.equal(hits[0], "https://api.exa.ai/search");
	assert.equal(hits[1], "https://api.parallel.ai/v1/search");
});

// ---- alias + apply wiring --------------------------------------------------

test("apply: registers um-web-search plus the legacy exa alias, never deepseek-official", () => {
	const { registered } = applyWithConfig(
		{ enabled: true, providers: [exaEntry()] },
		{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
	);
	assert.deepEqual(registered.map((p) => p.id).sort(), ["exa", "um-web-search"]);
});

test("apply: the legacy alias shares the umbrella's availability", () => {
	const { registered } = applyWithConfig(
		{ enabled: true, providers: [exaEntry()] },
		{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
	);
	const alias = registered.find((p) => p.id === "exa");
	assert.equal(alias.available(), true);
});

test("apply: credentials/reference-updated re-primes participating refs", async () => {
	const creds = {};
	const { registered, events } = applyWithConfig({ enabled: true, providers: [exaEntry()] }, creds);
	const umbrella = registered.find((p) => p.id === "um-web-search");
	await umbrella.prime();
	assert.equal(umbrella.keyPresence.get(pkg.UM_WS_EXA_API_KEY), "no");
	umbrella.cache.set("stale", { expiresAt: Date.now() + 60_000, result: { sources: [], truncated: false } });
	creds[pkg.UM_WS_EXA_API_KEY] = { value: "k" };
	const handler = events.get("credentials/reference-updated");
	assert.equal(typeof handler, "function");
	handler(pkg.UM_WS_EXA_API_KEY);
	await new Promise((resolve) => setTimeout(resolve, 0));
	assert.equal(umbrella.keyPresence.get(pkg.UM_WS_EXA_API_KEY), "yes");
	assert.equal(umbrella.cache.size, 0, "credential rotation invalidates cached results");
});

test("apply: the legacy alias reports key presence, falling back to the legacy reference", () => {
	const { registered } = applyWithConfig({ enabled: true, providers: [exaEntry()] }, {});
	const umbrella = registered.find((p) => p.id === "um-web-search");
	const alias = registered.find((p) => p.id === "exa");
	// Neither reference has been probed yet: the getter must not throw while it
	// resolves the two constants.
	assert.equal(alias.keyPresence, undefined);
	umbrella.keyPresence.set(pkg.LEGACY_EXA_API_KEY_ENV, "yes");
	assert.equal(alias.keyPresence, "yes", "the alias answers with the legacy reference when the UM_WS_ one is unknown");
	umbrella.keyPresence.set(pkg.UM_WS_EXA_API_KEY, "no");
	assert.equal(alias.keyPresence, "no", "a probed UM_WS_ answer wins over the legacy alias");
});

test("apply: cross-field validation rides the pre-persist internal/config waterfall", () => {
	const { events } = applyWithConfig({ enabled: true, providers: [exaEntry()] }, {});
	const handler = events.get("internal/config");
	assert.equal(typeof handler, "function");
	// Dispatch scopes the listener to the fiber being resolved. ADR-0009 D2: the
	// fiber arrives as `this` on cordis 4.0.5 and as the FIRST argument on
	// cordis 4.2.1+, where `this` is undefined — the listener must read both.
	const ownFiber = { runtime: { name: pkg.name, Config: pkg.Config } };
	const candidate = { providers: [exaEntry(), { ...exaEntry(), id: "exa" }] };
	// cordis 4.0.5 shape: handler.call(fiber, config, next)
	assert.throws(() => handler.call(ownFiber, candidate, () => candidate), /duplicate provider id "exa"/u);
	// cordis 4.2.1+ shape: handler(fiber, next) with `this` undefined
	assert.throws(() => handler.call(undefined, ownFiber, () => candidate), /duplicate provider id "exa"/u);
	// The candidate is resolved through the schema first, so a sparse raw layer
	// still validates against the defaults it would actually run with.
	assert.deepEqual(
		handler.call(ownFiber, { enabled: true }, () => ({ enabled: true })),
		{ enabled: true },
	);
	assert.deepEqual(
		handler.call(undefined, ownFiber, () => ({ enabled: true })),
		{ enabled: true },
	);
	assert.throws(
		() => handler.call(ownFiber, { defaultProvider: "ghost" }, () => ({ defaultProvider: "ghost" })),
		/does not name a configured provider/u,
	);
	assert.throws(
		() => handler.call(undefined, ownFiber, () => ({ defaultProvider: "ghost" })),
		/does not name a configured provider/u,
	);
	// A runtime that shares our schema (a wrapper that re-declares it) is still ours.
	const wrapperFiber = { runtime: { name: "some-wrapper", Config: pkg.Config } };
	assert.throws(() => handler.call(wrapperFiber, candidate, () => candidate), /duplicate provider id "exa"/u);
	assert.throws(() => handler.call(undefined, wrapperFiber, () => candidate), /duplicate provider id "exa"/u);
});

test("apply: a foreign row is never validated under either dispatch convention", () => {
	const { events } = applyWithConfig({ enabled: true, providers: [exaEntry()] }, {});
	const handler = events.get("internal/config");
	// `llm-pi-ai` names a dict-shaped `providers` of its own; running our array
	// schema over it is what broke every Models-page save.
	const foreign = { runtime: { name: "llm-pi-ai", Config: undefined } };
	const candidate = { providers: { someModel: {} } };
	assert.deepEqual(
		handler.call(foreign, candidate, () => candidate),
		candidate,
	);
	assert.deepEqual(
		handler.call(undefined, foreign, () => candidate),
		candidate,
	);
});

test("apply: real cordis engine dispatches internal/config to our guard on own fibers only", async () => {
	const root = new CordisContext();
	const registered = [];
	root.provide("web", {
		registerSearchProvider: (provider) => {
			registered.push(provider);
			return () => {};
		},
	});
	const ownPlugin = { name: pkg.name, apply: pkg.apply, Config: pkg.Config, inject: pkg.inject };
	const fiber = root.plugin(ownPlugin, { enabled: true, providers: [exaEntry()] });
	try {
		await fiber;
		assert.deepEqual(
			registered.map((provider) => provider.id),
			["um-web-search", "exa"],
		);
		const resolved = fiber.resolveConfig({ enabled: true, defaultProvider: "exa", providers: [exaEntry()] });
		// `.volatile()` fields resolve to cosmokit refs (`config.<field>.get()`), not bare values.
		assert.equal(resolved.defaultProvider.get(), "exa");
		assert.equal(resolved.concurrency.get(), 1, "the real schema pipeline fills defaults after the guard passes");
		assert.throws(
			() => fiber.resolveConfig({ providers: [exaEntry(), { ...exaEntry() }] }),
			/duplicate provider id "exa"/u,
		);
		const foreignPlugin = { name: "llm-pi-ai", apply: () => {} };
		const foreignFiber = root.plugin(foreignPlugin, {});
		try {
			await foreignFiber;
			const foreignRaw = { providers: { magpie: { baseURL: "https://example.invalid" } } };
			assert.deepEqual(foreignFiber.resolveConfig(foreignRaw), foreignRaw);
		} finally {
			await foreignFiber.dispose();
		}
	} finally {
		await fiber.dispose();
		await root.fiber.dispose();
	}
});

test("apply: the waterfall is scoped to this plugin, so foreign rows pass untouched", () => {
	const { events } = applyWithConfig({ enabled: true, providers: [exaEntry()] }, {});
	const handler = events.get("internal/config");
	// Agent presets mount `cordis:group` entries whose config is an entry LIST.
	// An array reaching the schema throws schemastery's "expected object but
	// got [object Object],..." and kills the whole preset mount, so non-object
	// candidates must ride through untouched.
	const groupConfig = [
		{ id: "plan-mode", name: "@deepseek-ai/dsh-plan-mode", config: { section: "x" } },
		{ id: "compaction-basic", name: "@deepseek-ai/dsh-compaction-basic" },
		{
			id: "tool-result-pruner",
			name: "@deepseek-ai/dsh-compaction-tool-result-pruner",
			config: { thresholdChars: 8192 },
		},
	];
	assert.equal(
		handler.call(undefined, groupConfig, () => "next"),
		"next",
	);
	assert.equal(
		handler.call(undefined, null, () => "next"),
		"next",
	);
	assert.equal(
		handler.call(undefined, "a string row", () => "next"),
		"next",
	);
	assert.equal(
		handler.call(undefined, 42, () => "next"),
		"next",
	);
	// a foreign plain object resolves through the defaults and passes
	assert.equal(
		handler.call(undefined, { unrelated: true }, () => "next"),
		"next",
	);
	// THE Models-page collision: `llm-pi-ai` owns a dict-shaped `providers` key
	// of its own (route → provider profile). While the listener imposed this
	// section's schema on every plain-object row, every Models-page save and
	// settings migration died on `$.providers expected array but got
	// [object Object]`. A foreign row with that exact shape must pass.
	const llmPiAiFiber = {
		runtime: { name: "@deepseek-ai/dsh-llm-pi-ai", Config: { "~standard": { validate: () => ({ value: {} }) } } },
	};
	const llmPiAiSection = {
		providers: {
			sensenova: {
				displayName: "商汤Token",
				apiKeyEnv: "SENSENOVA_API_KEY",
				api: "openai-completions",
				baseURL: "https://token.sensenova.cn/v1",
				models: [{ id: "deepseek-v4-flash", name: "deepseek-v4-flash", contextWindow: 1048576 }],
			},
		},
	};
	assert.equal(
		handler.call(llmPiAiFiber, llmPiAiSection, () => "next"),
		"next",
	);
	// a root fiber carries no runtime at all and is nobody's section
	assert.equal(
		handler.call({}, llmPiAiSection, () => "next"),
		"next",
	);
});

test("apply: a section that passes the schema but breaks an invariant fails the load", () => {
	// The loader's init resolution runs the schema only, and the pre-persist
	// waterfall does not exist yet while this entry is being resolved — so the
	// load itself validates the invariants it is about to run with.
	assert.throws(
		() => applyWithConfig({ enabled: true, providers: [exaEntry(), { ...exaEntry(), id: "exa" }] }),
		/duplicate provider id "exa"/u,
	);
	assert.throws(
		() => applyWithConfig({ enabled: true, defaultProvider: "ghost" }),
		/does not name a configured provider/u,
	);
});

test("validateConfig: an emptied providers list names the builtin trio for membership", () => {
	// `resolveOptions` serves the builtins when the persisted array is empty, so
	// membership must not demand a persisted entry for the fallback default.
	assert.equal(pkg.validateConfig({ providers: [], defaultProvider: "exa" }), undefined);
	assert.throws(
		() => pkg.validateConfig({ providers: [], defaultProvider: "ghost" }),
		/does not name a configured provider/u,
	);
});

test("apply: loader/volatile-update drops the derived state (cache + prime)", async () => {
	const creds = { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } };
	const { registered, events } = applyWithConfig({ enabled: true, providers: [exaEntry()] }, creds);
	const umbrella = registered.find((p) => p.id === "um-web-search");
	await umbrella.prime();
	umbrella.cache.set("fingerprint", { expiresAt: Date.now() + 60_000, result: { sources: [] } });
	const handler = events.get("loader/volatile-update");
	assert.equal(typeof handler, "function");
	handler([["enabled"]]);
	await new Promise((resolve) => setTimeout(resolve, 0));
	assert.equal(umbrella.cache.size, 0, "a volatile save invalidates the in-memory result cache");
	assert.equal(umbrella.keyPresence.get(pkg.UM_WS_EXA_API_KEY), "yes", "the save re-primes credential presence");
});

test("apply: each operation reads the live section, so a saved value needs no remount", () => {
	const harness = makeCtx({ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	const config = pkg.Config({ enabled: true, providers: [exaEntry()] });
	pkg.apply(harness.ctx, config);
	const umbrella = harness.registered.find((p) => p.id === "um-web-search");
	assert.equal(umbrella.resolveOptions().enabled, true);
	// The Loader re-points the volatile reference in place when the user saves.
	Object.defineProperty(config, "enabled", {
		value: pkg.Config({ enabled: false }).enabled,
		enumerable: true,
		writable: true,
		configurable: true,
	});
	assert.equal(
		umbrella.resolveOptions().enabled,
		false,
		"the next operation sees the saved value without a plugin remount",
	);
});

test("apply: legacy flat keys survive the schema and keep driving the zero-storage migration", () => {
	const harness = makeCtx({ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	const config = pkg.Config({
		enabled: true,
		preferred: "parallel",
		parallelEnabled: true,
		parallelApiKeyEnv: pkg.UM_WS_PARALLEL_API_KEY,
	});
	pkg.apply(harness.ctx, config);
	const umbrella = harness.registered.find((p) => p.id === "um-web-search");
	const opts = umbrella.resolveOptions();
	assert.equal(opts.defaultProvider, "parallel");
	assert.deepEqual(
		opts.providers.map((p) => p.id),
		["exa", "parallel", "deepseek"],
	);
});

// ---- feature 7: concurrency fan-out ----------------------------------------

test("concurrent: fans out across providers and tiers, one key per paid tier", async () => {
	const entry = exaEntry();
	entry.keys = [
		{ ref: "UM_WS_KEY_ONE", enabled: true, allowFreeToPaid: false, allowPaidToFree: false },
		{ ref: "UM_WS_KEY_TWO", enabled: true, allowFreeToPaid: false, allowPaidToFree: false },
	];
	const config = { enabled: true, defaultProvider: "exa", concurrency: 4, providers: [entry, parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		UM_WS_KEY_ONE: { value: "1" },
		UM_WS_KEY_TWO: { value: "2" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	const keyed = [];
	const result = await withFetch(
		async (url, init) => {
			if (String(url).includes("parallel")) return parallelResults(["https://p.example/", "https://shared.example/"]);
			keyed.push(init.headers["x-api-key"]);
			if (init.headers["x-api-key"] === "1")
				return exaResults([{ url: "https://k1.example/" }, { url: "https://shared.example/" }]);
			return exaResults([{ url: "https://k2.example/" }]);
		},
		() => umbrella.search({ query: "q", maxResults: 8 }),
	);
	// ADR-0009 D3: concurrency races providers and tiers, not redundant keys, so
	// only the first strategy key reaches the wire — extra keys cost billed
	// requests without changing what one provider can return.
	assert.deepEqual(keyed, ["1"], "only the first strategy key of the paid tier is dispatched");
	assert.deepEqual(
		result.sources.map((s) => s.url),
		["https://k1.example/", "https://shared.example/", "https://p.example/"],
	);
	assert.equal(result.truncated, false);
});

test("concurrent: maxResults caps the merged result and marks truncation", async () => {
	const config = { enabled: true, defaultProvider: "exa", concurrency: 4, providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	const result = await withFetch(
		async (url) => {
			if (String(url).includes("parallel")) return parallelResults(["https://p.example/"]);
			return exaResults([{ url: "https://a.example/" }, { url: "https://b.example/" }]);
		},
		() => umbrella.search({ query: "q", maxResults: 2 }),
	);
	assert.deepEqual(
		result.sources.map((s) => s.url),
		["https://a.example/", "https://b.example/"],
	);
	assert.equal(result.truncated, true);
});

test("concurrent: one source's failure does not kill the others", async () => {
	const config = { enabled: true, defaultProvider: "exa", concurrency: 4, providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	const result = await withFetch(
		async (url) => {
			if (String(url).includes("exa")) return jsonReject(401, "exa bad");
			return parallelResults(["https://p.example/"]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(result.sources[0].url, "https://p.example/");
});

test("concurrent: a sibling failure marks the merged result partial and skips cache", async () => {
	const config = {
		enabled: true,
		concurrency: 2,
		cache: { enabled: true, ttlSeconds: 600 },
		providers: [exaEntry(), parallelEntry()],
	};
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	const result = await withFetch(
		async (url) =>
			String(url).includes("exa") ? jsonReject(503, "exa down") : parallelResults(["https://p.example/"]),
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(result.truncated, true);
	assert.equal(umbrella.cache.size, 0);
});

test("source timeout: one attempt is cut off at sourceTimeoutSeconds (ADR-0013 D1)", async () => {
	// The ceiling must hold even when the transport ignores the signal entirely:
	// passing a signal is not enough, the attempt has to be RACED against a timer.
	const config = { enabled: true, providers: [exaEntry()], sourceTimeoutSeconds: 10 };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	umbrella.sourceTimeoutMs = 40; // override so the test does not wait 10s
	const outcome = await withFetch(
		async () => new Promise(() => {}),
		() =>
			umbrella.search({ query: "q" }).then(
				() => null,
				(error) => error,
			),
	);
	assert.ok(outcome !== null, "the search failed instead of hanging");
	assert.equal(outcome.code, "WEB_ABORTED", "a timeout is classified like a cancellation");
	assert.match(String(outcome.message), /did not answer within/u, "the message names the cause");
});

test("source timeout: a timed-out attempt degrades the chain like a cancellation", async () => {
	// A timeout is a statement about ONE source, not a verdict on the search:
	// the doc on `runAttempt` promises the chain treats it "exactly like a caller
	// cancellation". Before this, the ceiling threw a bare WEB_ABORTED with no
	// `_degradable`, so `searchSequential` rethrew it and abandoned a healthy
	// sibling tier — a paid tier that hung cost the user the working free tier.
	const entry = exaEntry({
		free: { enabled: true, baseURL: "https://mcp.exa.ai/mcp" },
		keys: [{ ref: pkg.UM_WS_EXA_API_KEY, enabled: true, allowFreeToPaid: false, allowPaidToFree: true }],
	});
	const config = { enabled: true, defaultProvider: "exa", providers: [entry], sourceTimeoutSeconds: 10 };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	umbrella.sourceTimeoutMs = 40;
	const urls = [];
	const result = await withFetch(
		(url) => {
			urls.push(String(url));
			// The paid REST tier hangs; the anonymous MCP tier answers.
			if (String(url).includes("api.exa.ai")) return new Promise(() => {});
			return Promise.resolve({
				ok: true,
				status: 200,
				headers: { get: () => null },
				text: async () =>
					JSON.stringify({
						jsonrpc: "2.0",
						id: 2,
						result: { content: [{ type: "text", text: "Title: T\nURL: https://free.example/\n" }] },
					}),
			});
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.ok(
		urls.some((url) => url.includes("api.exa.ai")),
		"the paid tier was tried first",
	);
	assert.ok(
		urls.some((url) => !url.includes("api.exa.ai")),
		"the timed-out tier gave the free MCP tier its turn",
	);
	assert.equal(result.sources[0].url, "https://free.example/", "the healthy tier served the query");
});

test("source timeout: a timed-out provider yields to the next provider", async () => {
	const config = {
		enabled: true,
		defaultProvider: "exa",
		providers: [exaEntry(), parallelEntry()],
		sourceTimeoutSeconds: 10,
	};
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	umbrella.sourceTimeoutMs = 40;
	const result = await withFetch(
		(url) => {
			if (String(url).includes("api.exa.ai")) return new Promise(() => {});
			return parallelResults(["https://p.example/"]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(result.sources[0].url, "https://p.example/", "the next provider was tried after a timeout");
});

test("source timeout: a truncated search is never cached", async () => {
	// `search()` only refuses to cache a CALLER-cancelled result
	// (`signal?.aborted !== true`), but a per-source timeout aborts its own
	// controller, so the caller's signal stays clean. The merged answer is a
	// partial one — the timed-out source contributed nothing and was never
	// re-checked — so caching it pins that partial answer for the whole TTL.
	const config = {
		enabled: true,
		defaultProvider: "exa",
		concurrency: 2,
		cache: { enabled: true, ttlSeconds: 600 },
		sourceTimeoutSeconds: 10,
		providers: [exaEntry(), parallelEntry()],
	};
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	umbrella.sourceTimeoutMs = 40;
	umbrella.softDeadlineMs = 5_000;
	const mock = (url) => {
		if (String(url).includes("api.exa.ai")) return new Promise(() => {});
		return parallelResults(["https://p.example/"]);
	};
	await withFetch(mock, () => umbrella.search({ query: "q" }));
	assert.equal(umbrella.cache.size, 0, "a truncated result was not cached");
	let fetches = 0;
	await withFetch(
		(url) => {
			fetches += 1;
			return mock(url);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.ok(fetches > 0, "the follow-up search went to the network instead of replaying the partial answer");
});

test("source timeout: every timed-out source is named, and the span is the one that elapsed", async () => {
	const config = {
		enabled: true,
		defaultProvider: "exa",
		concurrency: 2,
		providers: [exaEntry(), parallelEntry()],
		sourceTimeoutSeconds: 10,
	};
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	umbrella.sourceTimeoutMs = 40;
	umbrella.softDeadlineMs = 5_000;
	const error = await withFetch(
		async () => new Promise(() => {}),
		() =>
			umbrella.search({ query: "q" }).then(
				() => null,
				(failure) => failure,
			),
	);
	assert.ok(error !== null, "the search failed");
	assert.match(String(error.message), /Exa/u, "the first source is named");
	assert.match(String(error.message), /Parallel/u, "and so is the second — both were abandoned");
});

test("source timeout: the message reports the span that actually elapsed", async () => {
	// The ceiling honours the instance override, so the message must describe the
	// span that really ran out rather than the configured one; otherwise a
	// shortened ceiling reports a number it never waited.
	const config = { enabled: true, providers: [exaEntry()], sourceTimeoutSeconds: 300 };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	umbrella.sourceTimeoutMs = 40;
	const error = await withFetch(
		async () => new Promise(() => {}),
		() =>
			umbrella.search({ query: "q" }).then(
				() => null,
				(failure) => failure,
			),
	);
	assert.match(
		String(error.message),
		/within 0\.04s|within 40ms/u,
		`the elapsed span is reported, not 300s (got: ${String(error?.message)})`,
	);
});

test("source timeout: an abandoned attempt leaves no timer behind (ADR-0013 D2)", async () => {
	// `AbortSignal.timeout()` keeps its own uncleatable timer, which kept the
	// process alive for the whole ceiling even after the search settled (measured:
	// 300 s for a search that returned in 60 ms). The ceiling timer must be
	// cleared, so a settled attempt cannot hold the event loop open.
	const config = { enabled: true, providers: [exaEntry()] };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	umbrella.sourceTimeoutMs = 50;
	const before = process.getActiveResourcesInfo().filter((kind) => kind === "Timeout").length;
	await withFetch(
		async () => new Promise(() => {}),
		() =>
			umbrella.search({ query: "q" }).then(
				() => {},
				() => {},
			),
	);
	await new Promise((resolve) => setTimeout(resolve, 10));
	const after = process.getActiveResourcesInfo().filter((kind) => kind === "Timeout").length;
	// The cleared ceiling must not ADD a lingering timer of its own. The suite
	// finishes in ~1.5 s overall, which is the real proof the loop drains.
	assert.ok(after <= before, `the settled attempt added no timer (before=${before}, after=${after})`);
});

test("source timeout: abort cancels a reader waiting on a body chunk", async () => {
	const { umbrella } = makeUmbrella(
		{ enabled: true, providers: [exaEntry()] },
		{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
	);
	umbrella.sourceTimeoutMs = 30;
	let cancelled = 0;
	const body = new ReadableStream({
		start(controller) {
			controller.enqueue(new TextEncoder().encode('{"results":[]}'));
		},
		pull() {
			return new Promise(() => {});
		},
		cancel() {
			cancelled += 1;
		},
	});
	const error = await withFetch(
		async () => ({ ok: true, status: 200, body, headers: { get: () => null } }),
		() =>
			umbrella.search({ query: "q" }).then(
				() => null,
				(failure) => failure,
			),
	);
	assert.equal(error.code, "WEB_ABORTED");
	await new Promise((resolve) => setTimeout(resolve, 0));
	assert.ok(cancelled >= 1);
});

test("source timeout: the schema default stays inside the host web_search budget", () => {
	assert.ok(pkg.Config.dict.sourceTimeoutSeconds.meta?.default <= 60, "the default fits the host's 60s budget");
	// Out-of-range values fall back to the documented bounds, never to Infinity.
	assert.equal(pkg.resolveOptions({}, { providers: [exaEntry()], sourceTimeoutSeconds: 1 }).sourceTimeoutSeconds, 10);
	assert.equal(
		pkg.resolveOptions({}, { providers: [exaEntry()], sourceTimeoutSeconds: 99_999 }).sourceTimeoutSeconds,
		3600,
	);
	assert.equal(
		pkg.resolveOptions({}, { providers: [exaEntry()] }).sourceTimeoutSeconds,
		pkg.Config.dict.sourceTimeoutSeconds.meta?.default,
	);
});

test("search budget: a hung head source gives the next provider a turn within the total budget", async () => {
	const config = {
		enabled: true,
		defaultProvider: "exa",
		searchBudgetMs: 120,
		sourceTimeoutSeconds: 10,
		providers: [exaEntry(), parallelEntry()],
	};
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	umbrella.sourceTimeoutMs = 30;
	const result = await withFetch(
		async (url) => {
			if (String(url).includes("api.exa.ai")) return new Promise(() => {});
			return parallelResults(["https://budget-fallback.example/"]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(result.sources[0].url, "https://budget-fallback.example/");
});

test("search budget: total budget has its own error and does not masquerade as source timeout", async () => {
	const config = { enabled: true, searchBudgetMs: 30, sourceTimeoutSeconds: 10, providers: [exaEntry()] };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	umbrella.sourceTimeoutMs = 1_000;
	const error = await withFetch(
		async () => new Promise(() => {}),
		() =>
			umbrella.search({ query: "q" }).then(
				() => null,
				(failure) => failure,
			),
	);
	assert.equal(error.code, "WEB_ABORTED");
	assert.equal(error.budgetExceeded, true);
});

test("concurrent budget: a late first success still truncates and cancels stragglers", async () => {
	const config = {
		enabled: true,
		concurrency: 2,
		searchBudgetMs: 300,
		providers: [exaEntry(), parallelEntry()],
	};
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	umbrella.sourceTimeoutMs = 1_000;
	umbrella.softDeadlineMs = 20;
	let cancelled = 0;
	const result = await withFetch(
		async (url, init) => {
			if (String(url).includes("api.exa.ai")) {
				await new Promise((resolve) => setTimeout(resolve, 35));
				return exaResults([{ url: "https://late-first.example/" }]);
			}
			init.signal?.addEventListener("abort", () => {
				cancelled += 1;
			});
			return new Promise(() => {});
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(result.truncated, true);
	assert.equal(result.sources[0].url, "https://late-first.example/");
	assert.ok(cancelled >= 1, "the straggling source was cancelled after the late first success");
});

test("concurrent: a hung source cannot hold a completed sibling hostage (ADR-0012 D1)", async () => {
	// Before the soft deadline the pool settled as a whole, so one endpoint that
	// never answers left a finished result undelivered indefinitely.
	const config = { enabled: true, defaultProvider: "exa", concurrency: 2, providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	umbrella.softDeadlineMs = 50; // keep the test fast instead of waiting 10s
	const result = await withFetch(
		async (url) => {
			if (String(url).includes("exa")) return exaResults([{ url: "https://fast.example/" }]);
			return new Promise(() => {}); // never settles
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.deepEqual(
		result.sources.map((s) => s.url),
		["https://fast.example/"],
		"the finished source is served",
	);
});

test("concurrent: a soft-deadline partial result is marked and never cached", async () => {
	const config = {
		enabled: true,
		defaultProvider: "exa",
		concurrency: 2,
		cache: { enabled: true, ttlSeconds: 600 },
		providers: [exaEntry(), parallelEntry()],
	};
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	umbrella.softDeadlineMs = 20;
	const result = await withFetch(
		async (url) => {
			if (String(url).includes("exa")) return exaResults([{ url: "https://fast.example/" }]);
			return new Promise(() => {});
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(result.truncated, true);
	assert.equal(umbrella.cache.size, 0);
});

test("concurrent: a source that answers within the deadline still contributes to the merge", async () => {
	// The deadline must not turn a merely-slow source into a dropped one.
	const config = { enabled: true, defaultProvider: "exa", concurrency: 2, providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	const result = await withFetch(
		async (url) => {
			if (String(url).includes("exa")) return exaResults([{ url: "https://fast.example/" }]);
			await new Promise((resolve) => setTimeout(resolve, 5));
			return parallelResults(["https://slow.example/"]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.deepEqual(
		result.sources.map((s) => s.url).sort(),
		["https://fast.example/", "https://slow.example/"],
		"both sources contributed",
	);
});

test("concurrent: all sources failing produce a combined error", async () => {
	const config = { enabled: true, defaultProvider: "exa", concurrency: 4, providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	const error = await withFetch(
		async (url) => {
			if (String(url).includes("parallel")) return jsonReject(503, "parallel down");
			return jsonReject(403, "exa forbidden");
		},
		() =>
			umbrella.search({ query: "q" }).then(
				() => null,
				(e) => e,
			),
	);
	assert.equal(error.code, "WEB_PROVIDER_ERROR");
	assert.match(error.message, /parallel down/u);
	assert.match(error.message, /exa forbidden/u);
});

test("concurrent: pre-aborted signal surfaces WEB_ABORTED with zero fetches", async () => {
	const config = { enabled: true, defaultProvider: "exa", concurrency: 4, providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	const ctrl = new AbortController();
	ctrl.abort();
	let fetches = 0;
	await withFetch(
		async () => {
			fetches += 1;
			throw new Error("must not run");
		},
		async () => {
			await assert.rejects(umbrella.search({ query: "q" }, ctrl.signal), /aborted/u);
		},
	);
	assert.equal(fetches, 0);
});

test("concurrent: caller abort settles even when transport ignores the signal", async () => {
	const config = { enabled: true, defaultProvider: "exa", concurrency: 2, providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	umbrella.sourceTimeoutMs = 1_000;
	const ctrl = new AbortController();
	const result = await withFetch(
		async () => new Promise(() => {}),
		async () => {
			const pending = umbrella.search({ query: "q" }, ctrl.signal).then(
				() => null,
				(error) => error,
			);
			setTimeout(() => ctrl.abort("cancel"), 10);
			return pending;
		},
	);
	assert.equal(result.code, "WEB_ABORTED");
});

test("concurrent: the pool bounds in-flight requests to the concurrency limit", async () => {
	// One provider × one tier yields ONE source under ADR-0009 D3, so the pool
	// bound is exercised with two providers enabled at concurrency 2.
	const exa = exaEntry();
	exa.keys = [{ ref: "UM_WS_KEY_ZERO", enabled: true, allowFreeToPaid: false, allowPaidToFree: false }];
	const config = { enabled: true, defaultProvider: "exa", concurrency: 2, providers: [exa, parallelEntry()] };
	const creds = { UM_WS_KEY_ZERO: { value: "v" }, [pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" } };
	const { umbrella } = makeUmbrella(config, creds);
	let inFlight = 0;
	let peak = 0;
	await withFetch(
		async () => {
			inFlight += 1;
			peak = Math.max(peak, inFlight);
			await new Promise((resolve) => setTimeout(resolve, 5));
			inFlight -= 1;
			return exaResults([]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(peak, 2);
});

test("concurrent: the configured limit holds when sources outnumber workers", async () => {
	const exa = exaEntry({ free: { enabled: true, baseURL: "https://mcp.exa.ai/mcp" } });
	const config = { enabled: true, defaultProvider: "exa", concurrency: 2, providers: [exa, parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	let inFlight = 0;
	let peak = 0;
	await withFetch(
		async (url, init) => {
			inFlight += 1;
			peak = Math.max(peak, inFlight);
			await new Promise((resolve) => setTimeout(resolve, 5));
			inFlight -= 1;
			if (String(url).includes("mcp")) {
				const body = JSON.parse(init.body);
				return mcpResponse(
					body.method === "initialize"
						? JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} })
						: JSON.stringify({ jsonrpc: "2.0", id: 2, result: { content: [{ type: "text", text: "" }] } }),
				);
			}
			return exaResults([]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(peak, 2);
});

// ---- feature 6: TTL cache ----------------------------------------------------

test("cache: a second identical search is served from the cache without a fetch", async () => {
	const config = { enabled: true, providers: [exaEntry()], cache: { enabled: true, ttlSeconds: 60 } };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	let fetches = 0;
	const first = await withFetch(
		async () => {
			fetches += 1;
			return exaResults([{ url: "https://a.example/" }]);
		},
		() => umbrella.search({ query: "q" }),
	);
	const second = await withFetch(
		async () => {
			fetches += 1;
			throw new Error("must not run");
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(fetches, 1);
	assert.deepEqual(second, first);
});

test("cache: hits are detached — mutating a hit cannot poison the store", async () => {
	const config = { enabled: true, providers: [exaEntry()], cache: { enabled: true, ttlSeconds: 60 } };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	await withFetch(
		async () => exaResults([{ url: "https://a.example/", title: "original" }]),
		() => umbrella.search({ query: "q" }),
	);
	const hit = await umbrella.search({ query: "q" });
	hit.sources[0].title = "mutated";
	const again = await umbrella.search({ query: "q" });
	assert.equal(again.sources[0].title, "original");
	// The container must be detached too, not just its elements: pushing onto a
	// returned array would otherwise grow the stored entry on every hit.
	hit.sources.push({ url: "https://injected.example/" });
	hit.truncated = true;
	const third = await umbrella.search({ query: "q" });
	assert.equal(third.sources.length, 1, "the stored source list keeps its length");
	assert.equal(third.truncated, false, "a mutated flag does not stick to the stored entry");
	// Two hits never share a source object.
	const a = await umbrella.search({ query: "q" });
	const b = await umbrella.search({ query: "q" });
	assert.notEqual(a.sources[0], b.sources[0], "successive hits yield independent source objects");
});

test("cache: an expired entry refetches", async () => {
	const config = { enabled: true, providers: [exaEntry()], cache: { enabled: true, ttlSeconds: 60 } };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	let fetches = 0;
	await withFetch(
		async () => {
			fetches += 1;
			return exaResults([{ url: "https://a.example/" }]);
		},
		() => umbrella.search({ query: "q" }),
	);
	const opts = umbrella.resolveOptions();
	const key = umbrella.cacheFingerprint(opts, { query: "q", maxResults: undefined });
	umbrella.cache.get(key).expiresAt = Date.now() - 1;
	await withFetch(
		async () => {
			fetches += 1;
			return exaResults([{ url: "https://b.example/" }]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(fetches, 2);
});

test("cache: disabled means every search fetches", async () => {
	const config = { enabled: true, providers: [exaEntry()], cache: { enabled: false, ttlSeconds: 60 } };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	let fetches = 0;
	await withFetch(
		async () => {
			fetches += 1;
			return exaResults([]);
		},
		async () => {
			await umbrella.search({ query: "q" });
			await umbrella.search({ query: "q" });
		},
	);
	assert.equal(fetches, 2);
});

test("cache: a config fingerprint change bypasses the cache", async () => {
	const config = { enabled: true, providers: [exaEntry()], cache: { enabled: true, ttlSeconds: 60 } };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	let fetches = 0;
	await withFetch(
		async () => {
			fetches += 1;
			return exaResults([]);
		},
		() => umbrella.search({ query: "q" }),
	);
	config.providers[0].numResults = 10;
	await withFetch(
		async () => {
			fetches += 1;
			return exaResults([]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(fetches, 2);
});

test("cache: invalidateCache drops every entry", async () => {
	const config = { enabled: true, providers: [exaEntry()], cache: { enabled: true, ttlSeconds: 60 } };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	let fetches = 0;
	await withFetch(
		async () => {
			fetches += 1;
			return exaResults([]);
		},
		() => umbrella.search({ query: "q" }),
	);
	umbrella.invalidateCache();
	await withFetch(
		async () => {
			fetches += 1;
			return exaResults([]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(fetches, 2);
});

test("cache: a search that started before invalidation cannot repopulate stale data", async () => {
	const config = { enabled: true, providers: [exaEntry()], cache: { enabled: true, ttlSeconds: 60 } };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	let release;
	const gate = new Promise((resolve) => {
		release = resolve;
	});
	const pending = withFetch(
		async () => {
			await gate;
			return exaResults([{ url: "https://stale.example/" }]);
		},
		() => umbrella.search({ query: "q" }),
	);
	umbrella.invalidateCache();
	release();
	await pending;
	assert.equal(umbrella.cache.size, 0, "the invalidated generation cannot write its old result back");
});

test("cache: the store never exceeds the entry cap", async () => {
	const config = { enabled: true, providers: [exaEntry()], cache: { enabled: true, ttlSeconds: 60 } };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	await withFetch(
		async () => exaResults([]),
		async () => {
			for (let i = 0; i < 70; i++) await umbrella.search({ query: `q${i}` });
		},
	);
	assert.ok(umbrella.cache.size <= 64);
});

test("cache: eviction drops the least recently USED entry, not the oldest inserted (ADR-0009 D6)", async () => {
	const config = { enabled: true, providers: [exaEntry()], cache: { enabled: true, ttlSeconds: 600 } };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	let fetches = 0;
	await withFetch(
		async () => {
			fetches += 1;
			return exaResults([{ url: `https://n${fetches}.example/` }]);
		},
		async () => {
			// Insert the entry that will be kept hot, then fill the rest of the cap.
			await umbrella.search({ query: "hot" });
			for (let i = 0; i < 63; i++) await umbrella.search({ query: `cold${i}` });
			// Touch the hot entry so it becomes the most recently used.
			await umbrella.search({ query: "hot" });
			// One more insert must evict the oldest untouched entry, not `hot`.
			await umbrella.search({ query: "extra" });
		},
	);
	const before = fetches;
	const hit = await withFetch(
		async () => {
			fetches += 1;
			return exaResults([]);
		},
		() => umbrella.search({ query: "hot" }),
	);
	assert.equal(fetches, before, "the hot entry survived eviction and served from cache");
	assert.equal(hit.sources[0].url, "https://n1.example/");
});

test("cache: expired entries are swept on write so they cannot evict live ones", async () => {
	const config = { enabled: true, providers: [exaEntry()], cache: { enabled: true, ttlSeconds: 1 } };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	await withFetch(
		async () => exaResults([]),
		async () => {
			for (let i = 0; i < 64; i++) await umbrella.search({ query: `stale${i}` });
			// Age every entry past its TTL, then write one fresh entry.
			for (const entry of umbrella.cache.values()) entry.expiresAt = Date.now() - 1;
			await umbrella.search({ query: "fresh" });
		},
	);
	assert.equal(umbrella.cache.size, 1, "the sweep removed every expired entry before inserting");
});

test("prime: overlapping calls share one credential pass, with at most one trailing pass", async () => {
	const entry = exaEntry();
	entry.keys = [
		{ ref: "UM_WS_KEY_A", enabled: true, allowFreeToPaid: false, allowPaidToFree: false },
		{ ref: "UM_WS_KEY_B", enabled: true, allowFreeToPaid: false, allowPaidToFree: false },
	];
	const config = { enabled: true, providers: [entry] };
	const { umbrella } = makeUmbrella(config, { UM_WS_KEY_A: { value: "a" }, UM_WS_KEY_B: { value: "b" } });
	const resolves = [];
	const original = umbrella.resolveCredentialWithLegacy.bind(umbrella);
	umbrella.resolveCredentialWithLegacy = async (ctx, ref, legacyRef) => {
		resolves.push(ref);
		return original(ctx, ref, legacyRef);
	};
	// Four overlapping primes must NOT resolve each reference four times. A pass
	// that was already running when the later calls arrived cannot answer for a
	// key that changed mid-flight, so exactly one trailing pass is allowed — but
	// never one pass per call.
	await Promise.all([umbrella.prime(), umbrella.prime(), umbrella.prime(), umbrella.prime()]);
	await new Promise((resolve) => setTimeout(resolve, 0));
	assert.ok(resolves.length <= 4, `at most two passes of two refs (got ${resolves.length} probes)`);
	assert.equal(
		resolves.filter((ref) => ref === "UM_WS_KEY_A").length <= 2,
		true,
		"key A is probed at most twice, not four times",
	);
	assert.equal(umbrella.keyPresence.get("UM_WS_KEY_A"), "yes");
	assert.equal(umbrella.keyPresence.get("UM_WS_KEY_B"), "yes");
	// The trailing pass is transient: once it settles, a later prime runs normally.
	await umbrella.prime();
	assert.equal(umbrella.reprimeRequested, false, "no re-probe stays queued after the passes settle");
});

test("prime: a call during an in-flight pass schedules exactly one trailing pass", async () => {
	// The regression this guards: a key saved while a pass is running must still be
	// re-probed, otherwise ready() keeps the web_search tool hidden.
	const entry = exaEntry();
	entry.keys = [{ ref: "UM_WS_LATE_KEY", enabled: true, allowFreeToPaid: false, allowPaidToFree: false }];
	const config = { enabled: true, providers: [entry] };
	const { umbrella } = makeUmbrella(config, {});
	let release;
	const gate = new Promise((resolve) => {
		release = resolve;
	});
	let passes = 0;
	const original = umbrella.resolveCredentialWithLegacy.bind(umbrella);
	umbrella.resolveCredentialWithLegacy = async (ctx, ref, legacyRef) => {
		passes += 1;
		if (passes === 1) await gate;
		return original(ctx, ref, legacyRef);
	};
	const first = umbrella.prime();
	// A second prime arrives while the first pass is parked on the gate.
	const second = umbrella.prime();
	assert.equal(umbrella.reprimeRequested, true, "the in-flight pass records the request");
	release();
	await Promise.all([first, second]);
	await new Promise((resolve) => setTimeout(resolve, 0));
	assert.ok(passes >= 2, `the saved key is probed again by the trailing pass (passes=${passes})`);
	assert.equal(umbrella.reprimeRequested, false, "the trailing pass consumed the request");
});

test("ready: waits for an in-flight credential probe before answering", async () => {
	const entry = exaEntry();
	const config = { enabled: true, providers: [entry] };
	const { umbrella, creds } = makeUmbrella(config, {});
	let release;
	const gate = new Promise((resolve) => {
		release = resolve;
	});
	const original = umbrella.resolveCredentialWithLegacy.bind(umbrella);
	umbrella.resolveCredentialWithLegacy = async (ctx, ref, legacyRef) => {
		await gate;
		return original(ctx, ref, legacyRef);
	};
	const probing = umbrella.prime();
	const ready = umbrella.ready();
	creds[pkg.UM_WS_EXA_API_KEY] = { value: "k" };
	release();
	assert.equal(await ready, true);
	await probing;
});

// ---- feature 2: deepseek Messages adapter ------------------------------------

const DEEPSEEK_ENTRY = () => ({
	id: "deepseek",
	name: "DeepSeek Official",
	enabled: true,
	primaryTier: "paid",
	paid: { enabled: true, baseURL: "https://api.deepseek.com/anthropic/v1" },
	free: { enabled: false, baseURL: "" },
	keys: [{ ref: pkg.UM_WS_DEEPSEEK_API_KEY, enabled: true, allowFreeToPaid: false, allowPaidToFree: false }],
	keysStrategy: "ordered",
	numResults: 5,
	params: { model: "deepseek-v4-flash", maxUses: 5 },
});

test("deepseek: the Messages adapter maps web_search_tool_result blocks with citation snippets", async () => {
	const config = { enabled: true, providers: [DEEPSEEK_ENTRY()] };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_DEEPSEEK_API_KEY]: { value: "dk" } });
	const result = await withFetch(
		async (url, init) => {
			assert.equal(String(url), "https://api.deepseek.com/anthropic/v1/messages");
			assert.equal(init.headers["x-api-key"], "dk");
			return jsonOk({
				content: [
					{
						type: "web_search_tool_result",
						content: [{ type: "web_search_result", url: "https://d.example/", title: "D", page_age: "2025-01-01" }],
					},
					{ type: "text", text: "prose", citations: [{ url: "https://d.example/", cited_text: "deep snippet" }] },
				],
			});
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(result.sources[0].url, "https://d.example/");
	assert.equal(result.sources[0].title, "D");
	assert.equal(result.sources[0].snippet, "deep snippet");
	assert.equal(result.sources[0].publishedAt, "2025-01-01");
});

test("deepseek: the wrapper is told the apiVersion and maxTokens it requires (ADR-0009 D9)", async () => {
	// DeepSeek Messages requests require positive maxTokens and an explicit
	// anthropic-version header, so the adapter must supply both defaults.
	const config = { enabled: true, providers: [DEEPSEEK_ENTRY()] };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_DEEPSEEK_API_KEY]: { value: "dk" } });
	let headers;
	let body;
	const result = await withFetch(
		async (url, init) => {
			headers = init.headers;
			body = JSON.parse(init.body);
			return jsonOk({
				content: [
					{
						type: "web_search_tool_result",
						content: [{ type: "web_search_result", url: "https://v.example/", title: "V" }],
					},
				],
			});
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(result.sources[0].url, "https://v.example/");
	assert.equal(headers["anthropic-version"], "2023-06-01", "the version header is sent");
	assert.equal(body.max_tokens, 4096, "max_tokens is a positive integer, never undefined");
});

test("deepseek: the wrapper sends max_uses and both api-key headers, falling back on invalid maxUses", async () => {
	const wireWithParams = async (params) => {
		const entry = { ...DEEPSEEK_ENTRY(), params: { model: "deepseek-v4-flash", ...params } };
		const config = { enabled: true, providers: [entry] };
		const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_DEEPSEEK_API_KEY]: { value: "dk" } });
		let headers;
		let body;
		await withFetch(
			async (_url, init) => {
				headers = init.headers;
				body = JSON.parse(init.body);
				return jsonOk({
					content: [
						{ type: "web_search_tool_result", content: [{ type: "web_search_result", url: "https://u.example/" }] },
					],
				});
			},
			() => umbrella.search({ query: "q" }),
		);
		return { headers, body };
	};
	// The Messages adapter validates maxUses and sends both API-key headers.
	const base = await wireWithParams({ maxUses: 5 });
	// `max_uses` lives on the Anthropic server-tool entry (`body.tools[0].max_uses`, :129-132).
	assert.equal(base.body.tools[0].type, "web_search_20250305");
	assert.equal(base.body.tools[0].max_uses, 5);
	assert.equal(base.headers["x-api-key"], "dk");
	assert.equal(base.headers.authorization, "Bearer dk");
	const custom = await wireWithParams({ maxUses: 9 });
	assert.equal(custom.body.tools[0].max_uses, 9, "an explicit positive integer maxUses overrides the default");
	for (const invalid of [0, -1, 1.5, "many", null]) {
		const fallback = await wireWithParams({ maxUses: invalid });
		assert.equal(fallback.body.tools[0].max_uses, 5, `invalid maxUses ${JSON.stringify(invalid)} falls back to 5`);
	}
});

test("deepseek: HTTP statuses recovered from the message keep degradable marking honest", async () => {
	const config = { enabled: true, defaultProvider: "deepseek", providers: [DEEPSEEK_ENTRY(), exaEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_DEEPSEEK_API_KEY]: { value: "dk" },
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
	});
	// 429 → degradable → the exa provider serves.
	const result429 = await withFetch(
		async (url) => {
			if (String(url).includes("deepseek"))
				return { ok: false, status: 429, json: async () => ({ error: { message: "deepseek limited" } }) };
			return exaResults([{ url: "https://e.example/" }]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(result429.sources[0].url, "https://e.example/");
});

test("deepseek: 400 (client error) never degrades to the next provider", async () => {
	const config = { enabled: true, defaultProvider: "deepseek", providers: [DEEPSEEK_ENTRY(), exaEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_DEEPSEEK_API_KEY]: { value: "dk" },
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
	});
	let exaCalls = 0;
	// An empty error body keeps the official message shape "(HTTP 400)", which
	// the wrapper classifies with the standard status set → not degradable.
	await withFetch(
		async (url) => {
			if (String(url).includes("exa")) exaCalls += 1;
			return { ok: false, status: 400, json: async () => ({}) };
		},
		async () => {
			await assert.rejects(umbrella.search({ query: "q" }), /HTTP 400/u);
		},
	);
	assert.equal(exaCalls, 0);
});

test("deepseek: a missing credential surfaces OUR message and code before any fetch", async () => {
	const config = { enabled: true, providers: [DEEPSEEK_ENTRY()] };
	const { umbrella } = makeUmbrella(config, {});
	let fetches = 0;
	await withFetch(
		async () => {
			fetches += 1;
			throw new Error("must not run");
		},
		async () => {
			await assert.rejects(
				umbrella.search({ query: "q" }),
				/no API key for "UM_WS_DEEPSEEK_API_KEY"|WEB_PROVIDER_CREDENTIAL_MISSING/u,
			);
		},
	);
	assert.equal(fetches, 0);
});

// ---- feature 4: UM_WS_ credential migration ---------------------------------

test("umws: the one-time migration copies a legacy value into the empty UM_WS_ ref", async () => {
	const creds = {
		EXA_API_KEY: { value: "legacy-key" },
		PARALLEL_API_KEY: { value: "legacy-parallel" },
	};
	const ctx = {
		get: (name) =>
			name === "credentials"
				? {
						resolve: async (ref) => creds[ref] ?? void 0,
						set: async (ref, value) => {
							creds[ref] = { value };
						},
						unset: async (ref) => {
							delete creds[ref];
						},
					}
				: void 0,
	};
	await pkg.migrateUmwsCredentials(ctx);
	assert.equal(creds[pkg.UM_WS_EXA_API_KEY].value, "legacy-key");
	assert.equal(creds[pkg.UM_WS_PARALLEL_API_KEY].value, "legacy-parallel");
	// The legacy references are NEVER deleted (collateral damage is forbidden).
	assert.equal(creds.EXA_API_KEY.value, "legacy-key");
	assert.equal(creds.PARALLEL_API_KEY.value, "legacy-parallel");
});

test("umws: a filled UM_WS_ ref is never overwritten", async () => {
	const creds = {
		EXA_API_KEY: { value: "legacy-key" },
		[pkg.UM_WS_EXA_API_KEY]: { value: "modern-key" },
	};
	const ctx = {
		get: (name) =>
			name === "credentials"
				? {
						resolve: async (ref) => creds[ref] ?? void 0,
						set: async (ref, value) => {
							creds[ref] = { value };
						},
					}
				: void 0,
	};
	await pkg.migrateUmwsCredentials(ctx);
	assert.equal(creds[pkg.UM_WS_EXA_API_KEY].value, "modern-key");
});

test("umws: an absent legacy value migrates nothing", async () => {
	const creds = {};
	const ctx = {
		get: (name) =>
			name === "credentials"
				? {
						resolve: async () => void 0,
						set: async () => {
							throw new Error("must not run");
						},
					}
				: void 0,
	};
	await pkg.migrateUmwsCredentials(ctx);
	assert.deepEqual(creds, {});
});

test("umws: a throwing store never breaks migration (best-effort)", async () => {
	const ctx = {
		get: (name) =>
			name === "credentials"
				? {
						resolve: async () => {
							throw new Error("store down");
						},
						set: async () => {},
					}
				: void 0,
	};
	await pkg.migrateUmwsCredentials(ctx); // must not throw
});

test("umws: legacy resolution during a search lazily copies and serves the value", async () => {
	// The user's store still only has EXA_API_KEY: a paid search resolves the
	// legacy alias, serves the key, and copies it into UM_WS_EXA_API_KEY.
	const creds = { EXA_API_KEY: { value: "legacy-key" } };
	const { umbrella } = makeUmbrella({ enabled: true, providers: [exaEntry()] }, creds);
	await withFetch(
		async (url, init) => {
			assert.equal(init.headers["x-api-key"], "legacy-key");
			return exaResults([]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(creds[pkg.UM_WS_EXA_API_KEY].value, "legacy-key");
	assert.equal(creds.EXA_API_KEY.value, "legacy-key"); // never deleted
});

// ---- no-usable-source boundary ----------------------------------------------

test("boundary: no provider can serve → an honest no-source error", async () => {
	const { umbrella } = makeUmbrella({ enabled: true, providers: [exaEntry({ enabled: false })] });
	await assert.rejects(umbrella.search({ query: "q" }), /no usable source/u);
});
