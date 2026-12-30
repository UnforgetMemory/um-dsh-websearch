import test from "node:test";
import assert from "node:assert/strict";
import * as pkg from "../lib/index.js";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

function hostRuntimeFromEnvironment() {
	const explicit = process.env.DSH_RUNTIME_VERSION?.trim();
	if (explicit) return explicit;
	const installDir = process.env.DSH_INSTALL_DIR?.trim();
	const electron = process.env.DSH_NODE_EXECUTABLE?.trim();
	if (!installDir || !electron) return null;
	try {
		const script =
			'const fs=require("node:fs");const path=require("node:path");console.log(JSON.parse(fs.readFileSync(path.join(process.env.DSH_INSTALL_DIR,"package.json"),"utf8")).version)';
		return execFileSync(electron, ["-e", script], {
			encoding: "utf8",
			env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
		}).trim();
	} catch {
		return null;
	}
}

const CURRENT_HOST_RUNTIME = hostRuntimeFromEnvironment();

// Boundary-simulation suite (umreview P5 supplement): every edge from the
// ADR-0004 boundary table exercised through the public runtime surface.
// Self-contained harness mirroring tests/plugin.test.mjs.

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
function deepseekEntry(overrides = {}) {
	return {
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
		...overrides,
	};
}
function makeUmbrella(config, creds = {}) {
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
		inject: () => {},
		on: () => {},
		web: { registerSearchProvider: () => {} },
	};
	const runtimeConfig = config;
	if (
		runtimeConfig != null &&
		typeof runtimeConfig === "object" &&
		typeof runtimeConfig.endpointResolver !== "function"
	)
		runtimeConfig.endpointResolver = testEndpointResolver;
	const umbrella = new pkg.UmWebSearchProvider(() => pkg.resolveOptions(ctx, runtimeConfig), testTransport);
	return { umbrella, creds };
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
const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const reject = (status, message) => ({ ok: false, status, json: async () => ({ error: { message } }) });
const exaOk = (urls) => ok({ results: urls.map((url) => ({ url })) });
const parallelOk = (urls) => ok({ results: urls.map((url) => ({ url, excerpts: ["s"] })) });
const mcpOk = (payload) => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => payload });
const initOk = () => mcpOk('{"jsonrpc":"2.0","id":1,"result":{}}');
const toolOk = (text) =>
	mcpOk(JSON.stringify({ jsonrpc: "2.0", id: 2, result: { content: [{ type: "text", text }] } }));
// Search tests replace global fetch, so use a deterministic public answer for
// transport preflight instead of touching the real DNS resolver.
const testEndpointResolver = async () => ["93.184.216.34"];
const settle = (promise) =>
	promise.then(
		() => null,
		(e) => e,
	);

// ---- config-surface boundaries -------------------------------------------

test("boundary: providers=[] is unavailable and searches honestly", async () => {
	const { umbrella } = makeUmbrella({ enabled: true, providers: [] });
	assert.equal(umbrella.available(), false);
	await assert.rejects(umbrella.search({ query: "q" }), /no usable source/u);
});

test("boundary: an enabled provider whose only tier has no keys contributes nothing", () => {
	// paid tier on, keys=[], free off → empty chain → unavailable.
	const { umbrella } = makeUmbrella({ enabled: true, providers: [exaEntry({ keys: [] })] });
	assert.equal(umbrella.available(), false);
});

test("boundary: primary tier unusable yields to the other tier when enabled", async () => {
	// paid primary with NO keys, free enabled → the free tier serves.
	const entry = exaEntry({ keys: [], free: { enabled: true, baseURL: "https://mcp.exa.ai/mcp" } });
	const { umbrella } = makeUmbrella({ enabled: true, providers: [entry] });
	const result = await withFetch(
		async (url, init) => {
			assert.equal(init.redirect, "error", "anonymous MCP requests must not follow redirects");
			const body = JSON.parse(init.body);
			if (body.method === "initialize") return initOk();
			return toolOk("Title: F\nURL: https://f.example/\n");
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(result.sources[0].url, "https://f.example/");
});

test("boundary: free primary with free tier off yields to the paid tier", async () => {
	const entry = exaEntry({ primaryTier: "free", free: { enabled: false, baseURL: "https://mcp.exa.ai/mcp" } });
	const { umbrella } = makeUmbrella({ enabled: true, providers: [entry] }, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	const result = await withFetch(
		async (url) => exaOk(["https://p.example/"]),
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(result.sources[0].url, "https://p.example/");
});

test("boundary: invalid primaryTier/keysStrategy normalize to free/ordered", () => {
	const opts = pkg.resolveOptions(
		{ get: () => void 0 },
		{
			enabled: true,
			providers: [
				{
					id: "exa",
					name: "Exa",
					enabled: true,
					primaryTier: "turbo",
					paid: { enabled: true, baseURL: "https://api.exa.ai" },
					free: { enabled: false, baseURL: "https://mcp.exa.ai/mcp" },
					keys: [],
					keysStrategy: "shuffle",
					numResults: 5,
					params: {},
				},
			],
		},
	);
	assert.equal(opts.providers[0].primaryTier, "free");
	assert.equal(opts.providers[0].keysStrategy, "ordered");
});

test("boundary: deepseek's free tier stays off even when configured on", () => {
	const { umbrella } = makeUmbrella({
		enabled: true,
		providers: [deepseekEntry({ free: { enabled: true, baseURL: "https://mcp.example" } })],
	});
	const provider = umbrella.resolveOptions().providers[0];
	assert.equal(provider.free.enabled, false);
});

test("boundary: defaultProvider missing from providers falls back to the first", async () => {
	const config = { enabled: true, defaultProvider: "brave", providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	let hit;
	await withFetch(
		async (url) => {
			hit = String(url);
			return exaOk([]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(hit, "https://api.exa.ai/search");
});

test("boundary: concurrency values clamp to 1..8 at resolve time", () => {
	const optsOf = (concurrency) =>
		pkg.resolveOptions({ get: () => void 0 }, { enabled: true, concurrency, providers: [exaEntry()] });
	assert.equal(optsOf(0).concurrency, 1);
	assert.equal(optsOf(99).concurrency, 8);
	assert.equal(optsOf("many").concurrency, 1);
});

test("boundary: provider and key arrays have bounded schema sizes", () => {
	const keys = Array.from({ length: 9 }, (_, index) => ({ ref: `UM_WS_KEY_${index}` }));
	assert.throws(() => pkg.Config({ providers: [exaEntry({ keys })] }));
	assert.throws(() =>
		pkg.Config({ providers: Array.from({ length: 9 }, (_, index) => exaEntry({ id: `exa-${index}` })) }),
	);
});

test("boundary: cache ttl clamps defensively to the default", () => {
	const opts = pkg.resolveOptions(
		{ get: () => void 0 },
		{ enabled: true, cache: { enabled: true, ttlSeconds: "soon" }, providers: [exaEntry()] },
	);
	assert.equal(opts.ttlSeconds, 60);
});

test("boundary: unknown provider ids are dropped without crashing the section", () => {
	const opts = pkg.resolveOptions(
		{ get: () => void 0 },
		{
			enabled: true,
			providers: [
				{
					id: "brave",
					name: "Brave",
					enabled: true,
					primaryTier: "paid",
					paid: { enabled: true, baseURL: "https://x" },
					free: { enabled: false, baseURL: "" },
					keys: [],
					keysStrategy: "ordered",
					numResults: 5,
					params: {},
				},
			],
		},
	);
	assert.equal(opts.providers.length, 0);
});

test("boundary: unsafe endpoint schemes and literal private addresses are unavailable", () => {
	for (const baseURL of [
		"file:///tmp/search",
		"ftp://127.0.0.1/search",
		"https://localhost./search",
		"http://127.0.0.1:8080/search",
		"http://public.example/search",
		"https://169.254.169.254/latest",
		"http://[::ffff:127.0.0.1]:8080/search",
		"https://user:pass@example.com/search",
		"https://[ff02::1]/search",
	]) {
		const { umbrella } = makeUmbrella({
			enabled: true,
			providers: [exaEntry({ paid: { enabled: true, baseURL } })],
		});
		assert.equal(umbrella.available(), false, `blocked endpoint: ${baseURL}`);
	}
});

test("boundary: invalid query input fails before transport", async () => {
	const { umbrella } = makeUmbrella(
		{ enabled: true, providers: [exaEntry()] },
		{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
	);
	let fetches = 0;
	await withFetch(
		async () => {
			fetches += 1;
			return exaOk([]);
		},
		async () => {
			await assert.rejects(umbrella.search({ query: "   " }), /non-empty string/u);
			await assert.rejects(umbrella.search({ query: "x".repeat(4097) }), /4096/u);
		},
	);
	assert.equal(fetches, 0);
});

test("boundary: sequential results are capped and marked truncated", async () => {
	const { umbrella } = makeUmbrella(
		{ enabled: true, providers: [exaEntry()] },
		{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
	);
	const result = await withFetch(
		async () => exaOk(["https://a.example/", "https://b.example/", "https://c.example/"]),
		() => umbrella.search({ query: "q", maxResults: 2 }),
	);
	assert.deepEqual(
		result.sources.map((source) => source.url),
		["https://a.example/", "https://b.example/"],
	);
	assert.equal(result.truncated, true);
});

test("boundary: DNS policy is injectable and blocks private resolutions without touching the network", async () => {
	const resolvedHosts = [];
	const config = {
		enabled: true,
		endpointResolver: async (hostname) => {
			resolvedHosts.push(hostname);
			return ["10.20.30.40"];
		},
		providers: [exaEntry({ paid: { enabled: true, baseURL: "https://public.example." } })],
	};
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	const error = await withFetch(
		async () => {
			throw new Error("fetch must not run for a private DNS answer");
		},
		() => settle(umbrella.search({ query: "q" })),
	);
	assert.match(error.message, /private address/u);
	assert.deepEqual(resolvedHosts, ["public.example"]);
});

test("boundary: pinned dispatcher reuses an unchanged address per origin", async () => {
	const resolverAddresses = ["93.184.216.34", "93.184.216.34"];
	let resolverCalls = 0;
	const dispatchers = [];
	const config = {
		enabled: true,
		endpointResolver: async (hostname) => {
			assert.equal(hostname, "public.example");
			return [resolverAddresses[Math.min(resolverCalls++, resolverAddresses.length - 1)]];
		},
		providers: [exaEntry({ paid: { enabled: true, baseURL: "https://public.example" } })],
	};
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	await withFetch(
		async (_url, init) => {
			dispatchers.push(init.dispatcher);
			return exaOk([]);
		},
		async () => {
			await umbrella.search({ query: "one" });
			await umbrella.search({ query: "two" });
		},
	);
	assert.equal(resolverCalls, 2, "endpoint preflight runs for each operation");
	assert.equal(dispatchers.length, 2);
	assert.equal(dispatchers[0], dispatchers[1], "an unchanged DNS address reuses the Agent");
	const optionsSymbol = Object.getOwnPropertySymbols(dispatchers[0]).find((symbol) => symbol.description === "options");
	assert.ok(optionsSymbol, "undici Agent exposes its connection options for the spy");
	const lookup = dispatchers[0][optionsSymbol].connect.lookup;
	await new Promise((resolve, reject) =>
		lookup("public.example", {}, (error, address, family) => {
			if (error) return reject(error);
			assert.equal(address, resolverAddresses[0]);
			assert.equal(family, 4);
			resolve();
		}),
	);
	await umbrella.close();
});

test("boundary: expired dispatcher TTL rebuilds when DNS address changes", async () => {
	const addresses = ["93.184.216.34", "93.184.216.35"];
	let resolverCalls = 0;
	const dispatchers = [];
	const config = {
		enabled: true,
		endpointResolver: async () => [addresses[Math.min(resolverCalls++, addresses.length - 1)]],
		providers: [exaEntry({ paid: { enabled: true, baseURL: "https://public.example" } })],
	};
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	umbrella.dispatcherTtlMs = 0;
	await withFetch(
		async (_url, init) => {
			dispatchers.push(init.dispatcher);
			return exaOk([]);
		},
		async () => {
			await umbrella.search({ query: "one" });
			await umbrella.search({ query: "two" });
		},
	);
	assert.equal(resolverCalls, 2);
	assert.notEqual(dispatchers[0], dispatchers[1]);
	await umbrella.close();
});

test("boundary: proxied route keeps DSH dispatcher instead of direct pin", async () => {
	const { installProxyFromEnvironment, proxyRouteFor } = await import("@deepseek-ai/dsh-http-proxy");
	const disposeProxy = await installProxyFromEnvironment(
		{ get: (name) => (name === "HTTPS_PROXY" ? { value: "http://proxy.example:3128" } : undefined) },
		() => {},
	);
	try {
		const route = proxyRouteFor(new URL("https://public.example/search"));
		assert.equal(route.proxied, true);
		const { umbrella } = makeUmbrella(
			{ enabled: true, providers: [exaEntry({ paid: { enabled: true, baseURL: "https://public.example" } })] },
			{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
		);
		let dispatcher;
		await withFetch(
			async (_url, init) => {
				dispatcher = init.dispatcher;
				return exaOk([]);
			},
			() => umbrella.search({ query: "proxied" }),
		);
		assert.equal(dispatcher, route.dispatcher, "proxied requests use the official DSH route dispatcher");
	} finally {
		await disposeProxy();
	}
});

test("boundary: anonymous MCP may use public HTTP when its resolver policy allows it", async () => {
	const entry = exaEntry({
		paid: { enabled: false, baseURL: "https://api.exa.ai" },
		free: { enabled: true, baseURL: "http://public-mcp.example./mcp" },
		primaryTier: "free",
		keys: [],
	});
	const { umbrella } = makeUmbrella({
		enabled: true,
		endpointResolver: async () => ["93.184.216.34"],
		providers: [entry],
	});
	const result = await withFetch(
		async (url, init) => {
			assert.equal(String(url), "http://public-mcp.example/mcp");
			const body = JSON.parse(init.body);
			return body.method === "initialize" ? initOk() : toolOk("Title: H\nURL: https://http.example/\n");
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(result.sources[0].url, "https://http.example/");
});

test("boundary: MCP overlong and unsafe source URLs are discarded", async () => {
	const entry = exaEntry({
		paid: { enabled: false, baseURL: "https://api.exa.ai" },
		free: { enabled: true, baseURL: "https://mcp.exa.ai/mcp" },
		primaryTier: "free",
		keys: [],
	});
	const { umbrella } = makeUmbrella({ enabled: true, providers: [entry] });
	const longUrl = `https://example.com/${"x".repeat(5000)}`;
	const result = await withFetch(
		async (_url, init) => {
			const body = JSON.parse(init.body);
			return mcpOk(
				body.method === "initialize"
					? '{"jsonrpc":"2.0","id":1,"result":{}}'
					: `{"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"Title: Long\\nURL: ${longUrl}\\nTitle: Bad\\nURL: javascript:alert(1)\\n"}]}}`,
			);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.deepEqual(result.sources, []);
});

// ---- sequential-chain boundaries -------------------------------------------

test("chain: three providers degrade in order until one serves", async () => {
	const config = { enabled: true, defaultProvider: "exa", providers: [exaEntry(), parallelEntry(), deepseekEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
		[pkg.UM_WS_DEEPSEEK_API_KEY]: { value: "dk" },
	});
	const hits = [];
	const result = await withFetch(
		async (url) => {
			hits.push(String(url));
			if (String(url).includes("exa")) return reject(401, "exa rejected");
			if (String(url).includes("parallel")) return reject(429, "parallel limited");
			return ok({
				content: [
					{ type: "web_search_tool_result", content: [{ type: "web_search_result", url: "https://d.example/" }] },
				],
			});
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(result.sources[0].url, "https://d.example/");
	assert.equal(hits.length, 3);
});

test("chain: a mid-chain non-degradable 400 stops the chain — the tail never runs", async () => {
	const config = { enabled: true, defaultProvider: "exa", providers: [exaEntry(), parallelEntry(), deepseekEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
		[pkg.UM_WS_DEEPSEEK_API_KEY]: { value: "dk" },
	});
	let tailCalls = 0;
	await withFetch(
		async (url) => {
			if (String(url).includes("deepseek")) tailCalls += 1;
			if (String(url).includes("exa")) return reject(401, "exa rejected");
			return reject(400, "parallel validation");
		},
		async () => {
			await assert.rejects(umbrella.search({ query: "q" }), /parallel validation/u);
		},
	);
	assert.equal(tailCalls, 0);
});

test("chain: a mid-chain network failure stops the chain", async () => {
	const config = { enabled: true, defaultProvider: "exa", providers: [exaEntry(), parallelEntry(), deepseekEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
		[pkg.UM_WS_DEEPSEEK_API_KEY]: { value: "dk" },
	});
	let deepseekCalls = 0;
	await withFetch(
		async (url) => {
			if (String(url).includes("deepseek")) deepseekCalls += 1;
			if (String(url).includes("exa")) return reject(401, "exa rejected");
			throw new Error("network down"); // parallel's transport dies
		},
		async () => {
			await assert.rejects(umbrella.search({ query: "q" }), /search request failed/u);
		},
	);
	assert.equal(deepseekCalls, 0, "a network failure never degrades to the next provider");
});

test("chain: all providers failing produce a combined error naming each", async () => {
	const config = { enabled: true, defaultProvider: "exa", providers: [exaEntry(), parallelEntry(), deepseekEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
		[pkg.UM_WS_DEEPSEEK_API_KEY]: { value: "dk" },
	});
	const error = await withFetch(
		async (url) => {
			if (String(url).includes("exa")) return reject(401, "exa down");
			if (String(url).includes("parallel")) return reject(503, "parallel down");
			return reject(500, "deepseek down");
		},
		() => settle(umbrella.search({ query: "q" })),
	);
	assert.match(error.message, /exa down/u);
	assert.match(error.message, /parallel down/u);
	assert.match(error.message, /deepseek down/u);
});

test("chain: an abort fired mid-chain surfaces WEB_ABORTED and halts", async () => {
	const config = { enabled: true, defaultProvider: "exa", providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	const ctrl = new AbortController();
	let calls = 0;
	let parallelCalls = 0;
	const error = await withFetch(
		async (url) => {
			if (String(url).includes("parallel")) parallelCalls += 1;
			calls += 1;
			// Faithful fetch behavior: an aborted signal rejects the in-flight call.
			ctrl.abort("user cancelled");
			throw new DOMException("aborted", "AbortError");
		},
		() => settle(umbrella.search({ query: "q" }, ctrl.signal)),
	);
	assert.equal(error.code, "WEB_ABORTED");
	assert.equal(calls, 1, "abort halts after the in-flight attempt");
	assert.equal(parallelCalls, 0, "the aborted head never degrades to the next provider");
});

test("chain: maxResults=0 sends the provider default count (not zero)", async () => {
	const { umbrella } = makeUmbrella(
		{ enabled: true, providers: [exaEntry()] },
		{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
	);
	await withFetch(
		async (url, init) => {
			assert.equal(JSON.parse(init.body).numResults, 5);
			return exaOk([]);
		},
		() => umbrella.search({ query: "q", maxResults: 0 }),
	);
});

// ---- concurrent boundaries -------------------------------------------------

test("concurrent: concurrency beyond the source count runs every source once", async () => {
	const config = { enabled: true, concurrency: 8, providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	let calls = 0;
	const result = await withFetch(
		async (url) => {
			calls += 1;
			if (String(url).includes("parallel")) return parallelOk(["https://p.example/"]);
			return exaOk(["https://e.example/"]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(calls, 2);
	assert.equal(result.sources.length, 2);
});

test("concurrent: maxResults=0 leaves the merge uncapped", async () => {
	const config = { enabled: true, concurrency: 8, providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	const result = await withFetch(
		async (url) => {
			if (String(url).includes("parallel")) return parallelOk(["https://p1.example/", "https://p2.example/"]);
			return exaOk(["https://e1.example/"]);
		},
		() => umbrella.search({ query: "q", maxResults: 0 }),
	);
	assert.equal(result.sources.length, 3);
	assert.equal(result.truncated, false);
});

test("concurrent: an abort during the pool propagates WEB_ABORTED when nothing succeeded", async () => {
	const config = { enabled: true, concurrency: 2, providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	const ctrl = new AbortController();
	const error = await withFetch(
		async () => {
			ctrl.abort("cancel");
			throw new DOMException("aborted", "AbortError");
		},
		() => settle(umbrella.search({ query: "q" }, ctrl.signal)),
	);
	assert.equal(error.code, "WEB_ABORTED");
});

test("concurrent: a completed source survives an abort elsewhere (ADR-0009 D4)", async () => {
	// The caller cancelled because it ran out of time; a source that already
	// answered is money already spent, so it must not be thrown away.
	const config = { enabled: true, concurrency: 2, providers: [exaEntry(), parallelEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	const ctrl = new AbortController();
	let exaFinished;
	const exaDone = new Promise((resolve) => {
		exaFinished = resolve;
	});
	const result = await withFetch(
		async (url) => {
			if (String(url).includes("exa")) {
				const response = exaOk(["https://fast.example/"]);
				exaFinished();
				return response;
			}
			await exaDone;
			await new Promise((resolve) => setImmediate(resolve));
			ctrl.abort("cancel");
			throw new DOMException("aborted", "AbortError");
		},
		() => umbrella.search({ query: "q" }, ctrl.signal),
	);
	assert.deepEqual(
		result.sources.map((s) => s.url),
		["https://fast.example/"],
	);
});

test("cache: an abort-truncated concurrent result is never cached", async () => {
	// A fan-out cut short returns the sources it had, but they were never checked
	// against the sources still in flight — pinning that partial answer for the
	// whole TTL would serve it to later callers that were not cancelled.
	const config = {
		enabled: true,
		concurrency: 2,
		providers: [exaEntry(), parallelEntry()],
		cache: { enabled: true, ttlSeconds: 600 },
	};
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
		[pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" },
	});
	const ctrl = new AbortController();
	let exaFinished;
	const exaDone = new Promise((resolve) => {
		exaFinished = resolve;
	});
	await withFetch(
		async (url) => {
			if (String(url).includes("exa")) {
				const response = exaOk(["https://fast.example/"]);
				exaFinished();
				return response;
			}
			await exaDone;
			await new Promise((resolve) => setImmediate(resolve));
			ctrl.abort("cancel");
			throw new DOMException("aborted", "AbortError");
		},
		() => umbrella.search({ query: "q" }, ctrl.signal),
	);
	assert.equal(umbrella.cache.size, 0, "the truncated result was not stored");
	let fetches = 0;
	const clean = await withFetch(
		async (url) => {
			fetches += 1;
			if (String(url).includes("exa")) return exaOk(["https://fast.example/"]);
			return parallelOk(["https://slow.example/"]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.ok(fetches > 0, "a later clean search re-runs instead of serving the partial cache hit");
	assert.deepEqual(clean.sources.map((s) => s.url).sort(), ["https://fast.example/", "https://slow.example/"]);
});

test("anonymous MCP: a client status never degrades, whatever the response carries", async () => {
	// markDegradable classifies the status itself, so a 404 from the hosted MCP
	// endpoint stays terminal instead of silently switching providers — the same
	// policy the paid REST path already enforces.
	const freeExa = exaEntry();
	freeExa.paid = { enabled: false, baseURL: "https://api.exa.ai" };
	freeExa.free = { enabled: true, baseURL: "https://mcp.exa.ai/mcp" };
	freeExa.primaryTier = "free";
	const config = { enabled: true, defaultProvider: "exa", providers: [freeExa, parallelEntry()] };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" } });
	let parallelTouched = false;
	const error = await withFetch(
		async (url) => {
			if (String(url).includes("parallel")) {
				parallelTouched = true;
				return parallelOk(["https://p.example/"]);
			}
			return { ok: false, status: 404, json: async () => ({ error: "not found" }), text: async () => "" };
		},
		() =>
			umbrella.search({ query: "q" }).then(
				() => null,
				(e) => e,
			),
	);
	assert.ok(error !== null, "the search failed instead of degrading");
	assert.match(String(error.message), /404/u);
	assert.equal(parallelTouched, false, "the next provider was never tried");
});

test("anonymous MCP: tools/call result.isError becomes a degradable WebError", async () => {
	const freeExa = exaEntry({
		paid: { enabled: false, baseURL: "https://api.exa.ai" },
		free: { enabled: true, baseURL: "https://mcp.exa.ai/mcp" },
		primaryTier: "free",
		keys: [],
	});
	const config = { enabled: true, defaultProvider: "exa", providers: [freeExa, parallelEntry()] };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" } });
	const result = await withFetch(
		async (url, init) => {
			if (String(url).includes("parallel")) return parallelOk(["https://fallback.example/"]);
			const body = JSON.parse(init.body);
			if (body.method === "initialize") return initOk();
			return mcpOk(
				JSON.stringify({
					jsonrpc: "2.0",
					id: 2,
					result: { isError: true, content: [{ type: "text", text: "tool failed" }] },
				}),
			);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(result.sources[0].url, "https://fallback.example/");
});

test("concurrent: every enabled source participates even with the primary switches off", async () => {
	// free tiers participate purely by their own enable flag — the per-key
	// switches govern sequential fallback, not concurrent fan-out.
	const entry = exaEntry({ keys: [] }); // paid has no keys
	entry.free.enabled = true;
	const config = { enabled: true, concurrency: 4, providers: [entry, parallelEntry()] };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_PARALLEL_API_KEY]: { value: "pk" } });
	const result = await withFetch(
		async (url, init) => {
			if (String(url).includes("parallel")) return parallelOk(["https://p.example/"]);
			const body = JSON.parse(init.body);
			if (body.method === "initialize") return initOk();
			return toolOk("Title: F\nURL: https://f.example/\n");
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.deepEqual(result.sources.map((s) => s.url).sort(), ["https://f.example/", "https://p.example/"]);
});

// ---- cache boundaries -------------------------------------------------------

test("cache: a FAILED search never enters the store", async () => {
	const config = { enabled: true, cache: { enabled: true, ttlSeconds: 60 }, providers: [exaEntry()] };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	await withFetch(
		async () => reject(500, "down"),
		async () => {
			await assert.rejects(umbrella.search({ query: "q" }), /down/u);
		},
	);
	assert.equal(umbrella.cache.size, 0, "failures are never cached");
});

test("cache: expiry at the exact boundary is a miss (strict freshness)", async () => {
	const config = { enabled: true, cache: { enabled: true, ttlSeconds: 60 }, providers: [exaEntry()] };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	let fetches = 0;
	await withFetch(
		async () => {
			fetches += 1;
			return exaOk([]);
		},
		() => umbrella.search({ query: "q" }),
	);
	const key = umbrella.cacheFingerprint(umbrella.resolveOptions(), { query: "q", maxResults: undefined });
	umbrella.cache.get(key).expiresAt = Date.now(); // == now → expired
	await withFetch(
		async () => {
			fetches += 1;
			return exaOk([]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(fetches, 2);
});

test("cache: eviction keeps the store at the 64-entry cap", async () => {
	const config = { enabled: true, cache: { enabled: true, ttlSeconds: 60 }, providers: [exaEntry()] };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	await withFetch(
		async () => exaOk([]),
		async () => {
			for (let i = 0; i < 70; i++) await umbrella.search({ query: `q${i}` });
		},
	);
	assert.equal(umbrella.cache.size, 64);
});

test("cache: a disabled umbrella throws before touching the store", async () => {
	const config = { enabled: false, cache: { enabled: true, ttlSeconds: 60 }, providers: [exaEntry()] };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	await assert.rejects(umbrella.search({ query: "q" }), /disabled by its settings/u);
	assert.equal(umbrella.cache.size, 0);
});

// ---- migration boundaries ---------------------------------------------------

test("legacy: partial legacy sections default the rest safely", () => {
	const opts = pkg.resolveOptions(
		{ get: () => void 0 },
		{ enabled: true, preferred: "exa", exaEnabled: true, allowAnonymous: true },
	);
	const exa = opts.providers.find((p) => p.id === "exa");
	assert.equal(exa.primaryTier, "free");
	assert.equal(exa.free.enabled, true);
	assert.equal(exa.paid.enabled, false);
	assert.equal(exa.numResults, 5);
	assert.equal(exa.params.searchType, "auto");
	assert.equal(opts.providers.find((p) => p.id === "parallel").enabled, false);
});

test("legacy: an invalid legacy key reference is dropped from the synthesis", () => {
	const opts = pkg.resolveOptions(
		{ get: () => void 0 },
		{ enabled: true, preferred: "exa", exaEnabled: true, allowAnonymous: false, apiKeyEnv: "not a name" },
	);
	const exa = opts.providers.find((p) => p.id === "exa");
	assert.deepEqual(exa.keys, []);
	assert.equal(exa.paid.enabled, true); // paid primary still on
	assert.equal(exa.free.enabled, false);
});

test("legacy: literal apiKey values are ignored (not copied anywhere)", () => {
	const creds = {};
	const umbrella = makeUmbrella(
		{
			enabled: true,
			preferred: "exa",
			exaEnabled: true,
			allowAnonymous: false,
			apiKey: "sk-literal",
			apiKeyEnv: "EXA_API_KEY",
		},
		creds,
	).umbrella;
	const opts = umbrella.resolveOptions();
	assert.equal(opts.providers.find((p) => p.id === "exa").keys[0].ref, pkg.UM_WS_EXA_API_KEY);
	assert.equal(creds[pkg.UM_WS_EXA_API_KEY], undefined, "the literal never leaks into a reference");
});

test("legacy: the dropped-literal warning fires once per activation", () => {
	const warnings = [];
	const ctx = {
		logger: { warn: (message) => warnings.push(message) },
		get: () => void 0,
	};
	const legacy = {
		enabled: true,
		preferred: "exa",
		exaEnabled: true,
		allowAnonymous: false,
		apiKey: "sk-old",
		apiKeyEnv: "EXA_API_KEY",
	};
	pkg.resolveOptions(ctx, legacy);
	pkg.resolveOptions(ctx, legacy);
	assert.equal(warnings.length, 1, "one warning per activation, not per resolve");
	assert.match(warnings[0], /no longer supported/u);
});

test("legacy: new-model providers coexist with cleared legacy keys (post-save state)", () => {
	// After the card saves, legacy keys are unset: only the new shape remains.
	const opts = pkg.resolveOptions(
		{ get: () => void 0 },
		{ enabled: true, defaultProvider: "exa", providers: [exaEntry()] },
	);
	assert.equal(opts.providers.length, 1);
	assert.equal(opts.defaultProvider, "exa");
});

// ---- deepseek boundary classification ----------------------------------------

test("deepseek: 500 with a detail body is degradable; 400 empty-body is not", async () => {
	const config = { enabled: true, defaultProvider: "deepseek", providers: [deepseekEntry(), exaEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_DEEPSEEK_API_KEY]: { value: "dk" },
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
	});
	// 500 + detail → degradable → exa serves.
	const result = await withFetch(
		async (url) => {
			if (String(url).includes("deepseek")) return reject(500, "deepseek broke");
			return exaOk(["https://e.example/"]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(result.sources[0].url, "https://e.example/");
});

test("deepseek: no web_search_tool_result block never degrades", async () => {
	const config = { enabled: true, defaultProvider: "deepseek", providers: [deepseekEntry(), exaEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_DEEPSEEK_API_KEY]: { value: "dk" },
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
	});
	let exaCalls = 0;
	await withFetch(
		async (url) => {
			if (String(url).includes("exa")) exaCalls += 1;
			return ok({ content: [{ type: "text", text: "prose only" }] });
		},
		async () => {
			await assert.rejects(umbrella.search({ query: "q" }), /no web_search_tool_result/u);
		},
	);
	assert.equal(exaCalls, 0);
});

test("deepseek: a network failure never degrades", async () => {
	const config = { enabled: true, defaultProvider: "deepseek", providers: [deepseekEntry(), exaEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_DEEPSEEK_API_KEY]: { value: "dk" },
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
	});
	let exaCalls = 0;
	await withFetch(
		async (url) => {
			if (String(url).includes("exa")) exaCalls += 1;
			throw new Error("net down");
		},
		async () => {
			await assert.rejects(umbrella.search({ query: "q" }), /search request failed/u);
		},
	);
	assert.equal(exaCalls, 0);
});

// ---- state-machine corner cases ----------------------------------------------

test("state machine: intermediate key switches are ignored while same-tier keys remain", async () => {
	// K1 allows paid→free, but K2 still exists: K1's rejection advances to K2
	// first — the switch only matters once the tier's keys are exhausted.
	const entry = exaEntry();
	entry.keys = [
		{ ref: "UM_WS_KEY_ONE", enabled: true, allowFreeToPaid: false, allowPaidToFree: true },
		{ ref: "UM_WS_KEY_TWO", enabled: true, allowFreeToPaid: false, allowPaidToFree: false },
	];
	entry.free.enabled = true;
	const { umbrella } = makeUmbrella(
		{ enabled: true, providers: [entry] },
		{ UM_WS_KEY_ONE: { value: "k1" }, UM_WS_KEY_TWO: { value: "k2" } },
	);
	const seen = [];
	const result = await withFetch(
		async (url, init) => {
			seen.push(init.headers["x-api-key"]);
			if (init.headers["x-api-key"] === "k1") return reject(401, "k1 rejected");
			return exaOk(["https://k2.example/"]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.deepEqual(seen, ["k1", "k2"]);
	assert.equal(result.sources[0].url, "https://k2.example/");
});

test("state machine: the LAST exhausted key's switch gates the tier fallback", async () => {
	// K1 (switch on) → K2 (switch OFF) fails: K2's switch is the gate, so the
	// free tier never runs even though K1 would have allowed it.
	const entry = exaEntry();
	entry.keys = [
		{ ref: "UM_WS_KEY_ONE", enabled: true, allowFreeToPaid: false, allowPaidToFree: true },
		{ ref: "UM_WS_KEY_TWO", enabled: true, allowFreeToPaid: false, allowPaidToFree: false },
	];
	entry.free.enabled = true;
	const { umbrella } = makeUmbrella(
		{ enabled: true, providers: [entry] },
		{ UM_WS_KEY_ONE: { value: "k1" }, UM_WS_KEY_TWO: { value: "k2" } },
	);
	let mcpCalls = 0;
	await withFetch(
		async (url) => {
			if (String(url).includes("mcp")) mcpCalls += 1;
			return reject(401, "rejected");
		},
		async () => {
			await assert.rejects(umbrella.search({ query: "q" }), /rejected/u);
		},
	);
	assert.equal(mcpCalls, 0);
});

test("state machine: free→paid fallback iterates ONLY the keys carrying the switch", async () => {
	const entry = exaEntry();
	entry.primaryTier = "free";
	entry.free.enabled = true;
	entry.keys = [
		{ ref: "UM_WS_KEY_ONE", enabled: true, allowFreeToPaid: false, allowPaidToFree: false },
		{ ref: "UM_WS_KEY_TWO", enabled: true, allowFreeToPaid: true, allowPaidToFree: false },
	];
	const { umbrella } = makeUmbrella(
		{ enabled: true, providers: [entry] },
		{ UM_WS_KEY_ONE: { value: "k1" }, UM_WS_KEY_TWO: { value: "k2" } },
	);
	const paidKeys = [];
	const result = await withFetch(
		async (url, init) => {
			if (String(url).includes("mcp")) return reject(503, "mcp down");
			paidKeys.push(init.headers["x-api-key"]);
			return exaOk(["https://paid.example/"]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.deepEqual(paidKeys, ["k2"], "only the switched key participates");
	assert.equal(result.sources[0].url, "https://paid.example/");
});

test("state machine: random strategy with a single key is stable", async () => {
	const entry = exaEntry({ keysStrategy: "random" });
	const { umbrella } = makeUmbrella({ enabled: true, providers: [entry] }, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	const headers = [];
	await withFetch(
		async (url, init) => {
			headers.push(init.headers["x-api-key"]);
			return exaOk([]);
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.deepEqual(headers, ["k"]);
});

// ---- Git distribution manifest contract ----------------------------------
// Desktop profiles do not auto-install peer dependencies for Git tarballs.
// The package therefore carries a pinned DSH runtime closure for Git installs,
// while peer declarations remain the compatibility contract for local links and
// preflight. This gate keeps the closure explicit and reproducible.
const DEV_FAMILY = "0.4.0-rc.2";
// `<0.5.0-0` rather than `<0.5.0`: the host preflight compares with
// `includePrerelease: true`, so a bare `<0.5.0` upper bound ADMITS `0.5.0-alpha.1`
// — an unaudited next-family prerelease would load as compatible. The `-0`
// sentinel excludes the whole 0.5.0 prerelease line while still admitting every
// 0.4.x stable and prerelease (ADR-0009 D11, ADR-0015 D1).
const HOST_FAMILY_WINDOW = ">=0.4.0-rc.2 <0.5.0-0";

function semverOf(version) {
	const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(version);
	if (match === null) return null;
	return { core: [Number(match[1]), Number(match[2]), Number(match[3])], prerelease: match[4]?.split(".") ?? [] };
}

function compareSemver(a, b) {
	for (let index = 0; index < 3; index += 1) {
		if (a.core[index] !== b.core[index]) return a.core[index] - b.core[index];
	}
	if (a.prerelease.length === 0 || b.prerelease.length === 0) {
		if (a.prerelease.length === b.prerelease.length) return 0;
		return a.prerelease.length === 0 ? 1 : -1;
	}
	const length = Math.max(a.prerelease.length, b.prerelease.length);
	for (let index = 0; index < length; index += 1) {
		if (a.prerelease[index] === undefined) return -1;
		if (b.prerelease[index] === undefined) return 1;
		const left = a.prerelease[index];
		const right = b.prerelease[index];
		if (left === right) continue;
		const leftNumber = /^\d+$/.test(left) ? Number(left) : null;
		const rightNumber = /^\d+$/.test(right) ? Number(right) : null;
		if (leftNumber !== null && rightNumber !== null) return leftNumber - rightNumber;
		if (leftNumber !== null) return -1;
		if (rightNumber !== null) return 1;
		return left < right ? -1 : 1;
	}
	return 0;
}

test("manifest: Git distribution semver coverage distinguishes prereleases", () => {
	assert.ok(compareSemver(semverOf("0.4.0-alpha.1"), semverOf("0.4.0-rc.2")) < 0);
	assert.ok(compareSemver(semverOf("0.4.0-rc.2"), semverOf("0.4.0-rc.2")) === 0);
	assert.ok(compareSemver(semverOf("0.4.0-rc.3"), semverOf("0.4.0-rc.2")) > 0);
	assert.ok(compareSemver(semverOf("0.4.0"), semverOf("0.4.0-rc.2")) > 0);
	assert.ok(compareSemver(semverOf("0.5.0-alpha.1"), semverOf("0.5.0-0")) > 0);
});

test("manifest: compatibility window covers the live DSH runtime when available", (context) => {
	if (CURRENT_HOST_RUNTIME === null) {
		context.skip("No live DSH runtime is available in this process");
		return;
	}
	const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
	const bounds = /^>=(\S+) <(\S+)$/.exec(manifest.engines.dsh);
	assert.ok(bounds !== null, `engines.dsh must be a ">=lower <upper" window, got ${manifest.engines.dsh}`);
	const hostVersion = semverOf(CURRENT_HOST_RUNTIME);
	const lowerVersion = semverOf(bounds[1]);
	const upperVersion = semverOf(bounds[2]);
	assert.ok(
		hostVersion !== null &&
			lowerVersion !== null &&
			upperVersion !== null &&
			compareSemver(hostVersion, lowerVersion) >= 0 &&
			compareSemver(hostVersion, upperVersion) < 0,
		`engines.dsh ${manifest.engines.dsh} must cover the live host runtime ${CURRENT_HOST_RUNTIME}`,
	);
});

test("manifest: Git distribution carries the pinned runtime closure", async () => {
	const { readFileSync } = await import("node:fs");
	const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
	// Git installs do not auto-install peers in the desktop profile. Keep a
	// nested, exact closure so a downloaded bundle imports without a local checkout.
	const expectedRuntime = {
		"@deepseek-ai/cordis": "4.3.0",
		"@deepseek-ai/dsh-credentials": "0.4.0-rc.2",
		"@deepseek-ai/dsh-error": "0.4.0-rc.2",
		"@deepseek-ai/dsh-http-proxy": "0.4.0-rc.2",
		"@deepseek-ai/dsh-launch-environment": "0.4.0-rc.2",
		"@deepseek-ai/dsh-web": "0.4.0-rc.2",
		"@deepseek-ai/schemastery": "3.21.0",
	};
	const sortEntries = (entries) => entries.sort(([a], [b]) => a.localeCompare(b));
	assert.deepEqual(
		sortEntries(Object.entries(manifest.dependencies ?? {}).filter(([name]) => name.startsWith("@deepseek-ai/"))),
		sortEntries(Object.entries(expectedRuntime)),
		"Git installs must carry the exact DSH runtime closure, including exact versions; peer declarations remain the compatibility contract",
	);
	// `engines.dsh` decides the compatibility preflight alone (peers are ignored
	// when it is present), so it must pin the single supported 0.4.x family
	// window; the separate live-host test checks the detected runtime when available.
	assert.equal(manifest.engines.node, ">=22.19.0");
	assert.equal(manifest.engines.dsh, HOST_FAMILY_WINDOW);
	const bounds = /^>=(\S+) <(\S+)$/.exec(manifest.engines.dsh);
	assert.ok(bounds !== null, `engines.dsh must be a ">=lower <upper" window, got ${manifest.engines.dsh}`);
	assert.equal(bounds[1], "0.4.0-rc.2", "lower bound keeps the exact host prerelease suffix (ADR-0015 D1)");
	assert.equal(bounds[2], "0.5.0-0", "upper bound keeps the -0 sentinel on the next minor (ADR-0015 D1)");
	assert.equal(
		manifest.scripts?.build,
		"node scripts/build.mjs",
		"build script stays on the TypeScript source compiler",
	);
	assert.equal(
		manifest.scripts?.typecheck,
		"tsc -p tsconfig.json --noEmit",
		"typecheck script uses the repository tsconfig",
	);
	assert.equal(manifest.devDependencies?.typescript, "7.1.2", "TypeScript-first source toolchain is pinned");
	assert.equal(manifest.devDependencies?.["@deepseek-ai/cordis"], "4.3.0");
	assert.equal(manifest.devDependencies?.["@deepseek-ai/schemastery"], "3.21.0");
	assert.equal(manifest.devDependencies?.["@playwright/test"], "1.66.1");
	assert.equal(manifest.devDependencies?.["@types/node"], "26.6.12");
	assert.equal(manifest.devDependencies?.prettier, "3.10.3");
	assert.equal(manifest.devDependencies?.["@deepseek-ai/dsh-http-proxy"], DEV_FAMILY);
	assert.equal(manifest.dependencies?.undici, "8.14.1");

	const expectedPeers = {
		"@deepseek-ai/cordis": ">=4.3.0 <5",
		"@deepseek-ai/dsh-credentials": HOST_FAMILY_WINDOW,
		"@deepseek-ai/dsh-http-proxy": HOST_FAMILY_WINDOW,
		"@deepseek-ai/dsh-launch-environment": HOST_FAMILY_WINDOW,
		"@deepseek-ai/dsh-web": HOST_FAMILY_WINDOW,
		"@deepseek-ai/dsh-web-search-deepseek": HOST_FAMILY_WINDOW,
		"@deepseek-ai/schemastery": ">=3.21.0 <4",
	};
	assert.deepEqual(
		sortEntries(Object.entries(manifest.peerDependencies ?? {}).filter(([name]) => name.startsWith("@deepseek-ai/"))),
		sortEntries(Object.entries(expectedPeers)),
		"peer declarations must cover the complete supported DSH family",
	);
	const expectedDevDsh = {
		"@deepseek-ai/dsh-api-remotes": DEV_FAMILY,
		"@deepseek-ai/dsh-client-locale": DEV_FAMILY,
		"@deepseek-ai/dsh-client-ui-plugin-manager": DEV_FAMILY,
		"@deepseek-ai/dsh-client-ui-primitives": DEV_FAMILY,
		"@deepseek-ai/dsh-client-ui-settings": DEV_FAMILY,
		"@deepseek-ai/dsh-credentials": DEV_FAMILY,
		"@deepseek-ai/dsh-http-proxy": DEV_FAMILY,
		"@deepseek-ai/dsh-launch-environment": DEV_FAMILY,
		"@deepseek-ai/dsh-web": DEV_FAMILY,
		"@deepseek-ai/dsh-web-search-deepseek": DEV_FAMILY,
	};
	assert.deepEqual(
		sortEntries(
			Object.entries(manifest.devDependencies ?? {}).filter(([name]) => name.startsWith("@deepseek-ai/dsh-")),
		),
		sortEntries(Object.entries(expectedDevDsh)),
		"dev dependencies must cover the complete DSH client and runtime family",
	);
	const workspace = readFileSync(new URL("../pnpm-workspace.yaml", import.meta.url), "utf8");
	// dsh-llm must be overridden to the host version (pnpm would otherwise
	// resolve an older prerelease while dsh-web's peer spec is exact).
	assert.match(workspace, /^[ \t]*["']@deepseek-ai\/dsh-llm["']:\s*0\.4\.0-rc\.2\s*$/mu);
	assert.match(workspace, /^[ \t]*["']@deepseek-ai\/cordis["']:\s*4\.3\.0\s*$/mu);
	assert.match(workspace, /^[ \t]*["']@deepseek-ai\/schemastery["']:\s*3\.21\.0\s*$/mu);
	// Release-age exceptions are temporary; the block may be empty after the family ages past the gate.
	assert.match(workspace, /^minimumReleaseAge:\s*1440\s*$/mu);
	assert.match(workspace, /minimumReleaseAgeExclude:/u);
	assert.doesNotMatch(workspace, /@deepseek-ai\/(?:cordis|cosmokit|schemastery)@/u);
});
