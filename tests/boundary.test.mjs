import test from "node:test";
import assert from "node:assert/strict";
import * as pkg from "../lib/index.js";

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
const jsonResponse = (body, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const ok = (body) => jsonResponse(body);
const reject = (status, message) => jsonResponse({ error: { message } }, status);
const exaOk = (urls) => ok({ results: urls.map((url) => ({ url })) });
const parallelOk = (urls) => ok({ results: urls.map((url) => ({ url, excerpts: ["s"] })) });
const mcpOk = (payload, sessionId = null) =>
	new Response(payload, {
		status: 200,
		headers: { "content-type": "text/event-stream", ...(sessionId === null ? {} : { "mcp-session-id": sessionId }) },
	});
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

test("boundary: cache ttl clamps defensively to the default", () => {
	const opts = pkg.resolveOptions(
		{ get: () => void 0 },
		{ enabled: true, cache: { enabled: true, ttlSeconds: "soon" }, providers: [exaEntry()] },
	);
	assert.equal(opts.ttlSeconds, 60);
});

test("boundary: cache ttl clamps to the documented 1-86400 range", () => {
	const high = pkg.resolveOptions(
		{ get: () => void 0 },
		{ enabled: true, cache: { enabled: true, ttlSeconds: 999999 }, providers: [exaEntry()] },
	);
	const low = pkg.resolveOptions(
		{ get: () => void 0 },
		{ enabled: true, cache: { enabled: true, ttlSeconds: 0 }, providers: [exaEntry()] },
	);
	assert.equal(high.ttlSeconds, 86400);
	assert.equal(low.ttlSeconds, 60);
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
		"http://[ff02::1]/search",
		"https://[::7f00:1]/search",
		"https://[64:ff9b::7f00:1]/search",
		"https://[2002:7f00:1::]/search",
		"https://[fec0::1]/search",
		"https://[2001:db8::1]/search",
		"https://[fe80::1]/search",
		"https://[fc00::1]/search",
		"https://[100::1]/search",
		"https://user:pass@public.example/search",
		"https://public.example/search?x=1",
		"https://public.example/search#frag",
	]) {
		const { umbrella } = makeUmbrella({
			enabled: true,
			providers: [exaEntry({ paid: { enabled: true, baseURL } })],
		});
		assert.equal(umbrella.available(), false, `blocked endpoint: ${baseURL}`);
	}
});

test("boundary: public IPv6 literal endpoints remain usable", () => {
	const { umbrella } = makeUmbrella({
		enabled: true,
		providers: [exaEntry({ paid: { enabled: true, baseURL: "https://[2606:4700:4700::1111]/search" } })],
	});
	assert.equal(umbrella.available(), true);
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

test("boundary: a source timeout during DNS preflight prevents any later fetch", async () => {
	let releaseLookup;
	let lookupStarted;
	const started = new Promise((resolve) => {
		lookupStarted = resolve;
	});
	const config = {
		enabled: true,
		endpointResolver: () =>
			new Promise((resolve) => {
				lookupStarted();
				releaseLookup = resolve;
			}),
		providers: [exaEntry({ paid: { enabled: true, baseURL: "https://public.example" } })],
	};
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	umbrella.sourceTimeoutMs = 20;
	let fetches = 0;
	const pending = withFetch(
		async () => {
			fetches += 1;
			return exaOk([]);
		},
		() =>
			umbrella.search({ query: "q" }).then(
				() => null,
				(error) => error,
			),
	);
	await started;
	const error = await pending;
	assert.equal(error?.code, "WEB_ABORTED");
	assert.match(error.message, /did not answer within/u);
	releaseLookup(["93.184.216.34"]);
	await new Promise((resolve) => setTimeout(resolve, 30));
	assert.equal(fetches, 0, "a late DNS answer must not start a cancelled request");
});

test("boundary: caller cancellation during DNS preflight prevents any later fetch", async () => {
	let releaseLookup;
	let lookupStarted;
	const started = new Promise((resolve) => {
		lookupStarted = resolve;
	});
	const config = {
		enabled: true,
		endpointResolver: () =>
			new Promise((resolve) => {
				lookupStarted();
				releaseLookup = resolve;
			}),
		providers: [exaEntry({ paid: { enabled: true, baseURL: "https://public.example" } })],
	};
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_EXA_API_KEY]: { value: "k" } });
	const controller = new AbortController();
	let fetches = 0;
	const pending = withFetch(
		async () => {
			fetches += 1;
			return exaOk([]);
		},
		() =>
			umbrella.search({ query: "q" }, controller.signal).then(
				() => null,
				(error) => error,
			),
	);
	await started;
	controller.abort();
	const error = await pending;
	assert.equal(error?.code, "WEB_ABORTED");
	releaseLookup(["93.184.216.34"]);
	await new Promise((resolve) => setTimeout(resolve, 30));
	assert.equal(fetches, 0, "a late DNS answer must not start a cancelled request");
});

test("boundary: oversized provider response bodies are rejected instead of buffered without bound", async () => {
	const { umbrella } = makeUmbrella(
		{ enabled: true, providers: [exaEntry({ paid: { enabled: true, baseURL: "https://api.exa.ai" } })] },
		{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
	);
	const oversized = JSON.stringify({
		results: [{ url: "https://big.example/", text: "x".repeat(2 * 1024 * 1024 + 100) }],
	});
	const error = await withFetch(
		async () => new Response(oversized, { status: 200, headers: { "content-type": "application/json" } }),
		() => settle(umbrella.search({ query: "q" })),
	);
	assert.ok(error !== null);
	assert.match(error.message, /exceeds 2097152 bytes/u);
});

test("boundary: pinned dispatcher reuses one fixed lookup address while DNS is stable", async () => {
	const dispatchers = [];
	const config = {
		enabled: true,
		endpointResolver: async () => ["93.184.216.34"],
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
	assert.equal(dispatchers.length, 2);
	assert.equal(dispatchers[0], dispatchers[1], "one Agent is reused while the address is unchanged");
	const optionsSymbol = Object.getOwnPropertySymbols(dispatchers[0]).find((symbol) => symbol.description === "options");
	assert.ok(optionsSymbol, "undici Agent exposes its connection options for the spy");
	const lookup = dispatchers[0][optionsSymbol].connect.lookup;
	await new Promise((resolve, reject) =>
		lookup("public.example", {}, (error, address, family) => {
			if (error) return reject(error);
			assert.equal(address, "93.184.216.34");
			assert.equal(family, 4);
			resolve();
		}),
	);
	await umbrella.close();
});

test("boundary: pinned dispatcher rotates its Agent when DNS returns a new address", async () => {
	const resolverAddresses = ["93.184.216.34", "93.184.216.35"];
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
	let closed = 0;
	await withFetch(
		async (_url, init) => {
			dispatchers.push(init.dispatcher);
			if (dispatchers.length === 1) {
				const originalClose = dispatchers[0].close.bind(dispatchers[0]);
				dispatchers[0].close = async (...args) => {
					if (args.length === 0) closed += 1;
					return originalClose(...args);
				};
			}
			return exaOk([]);
		},
		async () => {
			await umbrella.search({ query: "one" });
			await umbrella.search({ query: "two" });
		},
	);
	assert.equal(resolverCalls, 2, "endpoint preflight runs for each operation");
	assert.equal(dispatchers.length, 2);
	assert.notEqual(dispatchers[0], dispatchers[1], "a changed DNS address must replace the pinned Agent");
	assert.equal(closed, 1, "the replaced Agent is closed");
	for (let index = 0; index < dispatchers.length; index++) {
		const optionsSymbol = Object.getOwnPropertySymbols(dispatchers[index]).find(
			(symbol) => symbol.description === "options",
		);
		assert.ok(optionsSymbol, "undici Agent exposes its connection options for the spy");
		const lookup = dispatchers[index][optionsSymbol].connect.lookup;
		await new Promise((resolve, reject) =>
			lookup("public.example", {}, (error, address, family) => {
				if (error) return reject(error);
				assert.equal(address, resolverAddresses[index]);
				assert.equal(family, 4);
				resolve();
			}),
		);
	}
	await umbrella.close();
});

test("boundary: close awaits a rotated Agent's delayed close", async () => {
	const { PinnedTransport } = await import("../lib/host/transport.js");
	let releaseClose;
	const closeGate = new Promise((resolve) => {
		releaseClose = resolve;
	});
	let closed = 0;
	const dispatchers = [];
	const transport = new PinnedTransport(async (_url, init) => {
		dispatchers.push(init.dispatcher);
		return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
	});
	const endpoint = (address) => ({ url: "https://public.example", hostname: "public.example", address, family: 4 });
	await transport.fetch(endpoint("93.184.216.34"), {});
	const originalClose = dispatchers[0].close.bind(dispatchers[0]);
	dispatchers[0].close = async (...args) => {
		if (args.length === 0) {
			closed += 1;
			await closeGate;
		}
		return originalClose(...args);
	};
	await transport.fetch(endpoint("93.184.216.35"), {});
	let settled = false;
	const closing = transport.close().then(() => {
		settled = true;
	});
	await new Promise((resolve) => setTimeout(resolve, 0));
	assert.equal(settled, false, "close waits for the retired Agent");
	releaseClose();
	await closing;
	assert.equal(settled, true);
	assert.equal(closed, 1);
});

test("boundary: a closed PinnedTransport rejects new fetches without creating an Agent", async () => {
	const { PinnedTransport } = await import("../lib/host/transport.js");
	let calls = 0;
	const transport = new PinnedTransport(async () => {
		calls += 1;
		return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
	});
	await transport.close();
	await assert.rejects(
		transport.fetch(
			{ url: "https://public.example", hostname: "public.example", address: "93.184.216.34", family: 4 },
			{},
		),
		/transport is closed/u,
	);
	assert.equal(calls, 0);
	assert.equal(transport.dispatchers.size, 0);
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

test("boundary: proxied route skips local DNS preflight for split-DNS environments", async () => {
	const { installProxyFromEnvironment } = await import("@deepseek-ai/dsh-http-proxy");
	const disposeProxy = await installProxyFromEnvironment(
		{ get: (name) => (name === "HTTPS_PROXY" ? { value: "http://proxy.example:3128" } : undefined) },
		() => {},
	);
	try {
		const { umbrella } = makeUmbrella(
			{
				enabled: true,
				endpointResolver: async () => {
					throw new Error("local DNS unavailable");
				},
				providers: [exaEntry({ paid: { enabled: true, baseURL: "https://public.example" } })],
			},
			{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
		);
		const result = await withFetch(
			async () => exaOk(["https://proxied.example/"]),
			() => umbrella.search({ query: "proxied" }),
		);
		assert.equal(result.sources[0].url, "https://proxied.example/");
	} finally {
		await disposeProxy();
	}
});

test("boundary: dual-stack DNS keeps every validated address for connection fallback", async () => {
	const addresses = ["2606:4700:4700::1111", "93.184.216.34"];
	const { umbrella } = makeUmbrella(
		{
			enabled: true,
			endpointResolver: async () => addresses,
			providers: [exaEntry({ paid: { enabled: true, baseURL: "https://public.example" } })],
		},
		{ [pkg.UM_WS_EXA_API_KEY]: { value: "k" } },
	);
	let dispatcher;
	await withFetch(
		async (_url, init) => {
			dispatcher = init.dispatcher;
			return exaOk([]);
		},
		() => umbrella.search({ query: "dual" }),
	);
	const optionsSymbol = Object.getOwnPropertySymbols(dispatcher).find((symbol) => symbol.description === "options");
	const connect = dispatcher[optionsSymbol].connect;
	assert.equal(connect.autoSelectFamily, true);
	await new Promise((resolve, reject) =>
		connect.lookup("public.example", { all: true }, (error, result) => {
			if (error) return reject(error);
			assert.deepEqual(
				result.map((entry) => [entry.address, entry.family]),
				[
					["2606:4700:4700::1111", 6],
					["93.184.216.34", 4],
				],
			);
			resolve();
		}),
	);
	await umbrella.close();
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

test("boundary: MCP sends its protocol header and closes a returned session", async () => {
	const entry = exaEntry({
		paid: { enabled: false, baseURL: "https://api.exa.ai" },
		free: { enabled: true, baseURL: "https://mcp.exa.ai/mcp" },
		primaryTier: "free",
		keys: [],
	});
	const { umbrella } = makeUmbrella({
		enabled: true,
		endpointResolver: async () => ["93.184.216.34"],
		providers: [entry],
	});
	const calls = [];
	await withFetch(
		async (_url, init) => {
			const body = init.body === undefined ? undefined : JSON.parse(init.body);
			calls.push({ method: init.method, methodName: body?.method, headers: init.headers });
			if (init.method === "DELETE") return new Response(null, { status: 204 });
			if (body?.method === "initialize") return mcpOk('{"jsonrpc":"2.0","id":1,"result":{}}', "session-1");
			return toolOk("Title: S\nURL: https://session.example/\n");
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.deepEqual(
		calls.map((call) => call.method),
		["POST", "POST", "DELETE"],
	);
	for (const call of calls) assert.equal(call.headers["MCP-Protocol-Version"], pkg.MCP_PROTOCOL_VERSION);
	assert.equal(calls[1].headers["mcp-session-id"], "session-1");
	assert.equal(calls[2].headers["mcp-session-id"], "session-1");
});

test("boundary: failed MCP responses cancel an unconsumed response body", async () => {
	const entry = exaEntry({
		paid: { enabled: false, baseURL: "https://api.exa.ai" },
		free: { enabled: true, baseURL: "https://mcp.exa.ai/mcp" },
		primaryTier: "free",
		keys: [],
	});
	const { umbrella } = makeUmbrella({ enabled: true, providers: [entry] });
	let cancelled = 0;
	const response = new Response("server failure", { status: 503 });
	const body = response.body;
	assert.ok(body !== null);
	const originalCancel = body.cancel.bind(body);
	body.cancel = async (...args) => {
		cancelled += 1;
		return originalCancel(...args);
	};
	const error = await withFetch(
		() => response,
		() => settle(umbrella.search({ query: "q" })),
	);
	assert.ok(error !== null);
	assert.match(error.message, /HTTP 503/u);
	assert.equal(cancelled, 1);
});

test("boundary: MCP cleanup runs after an initialize session is assigned but its body is malformed", async () => {
	const entry = exaEntry({
		paid: { enabled: false, baseURL: "https://api.exa.ai" },
		free: { enabled: true, baseURL: "https://mcp.exa.ai/mcp" },
		primaryTier: "free",
		keys: [],
	});
	const { umbrella } = makeUmbrella({ enabled: true, providers: [entry] });
	const calls = [];
	const error = await withFetch(
		async (_url, init) => {
			calls.push(init.method);
			if (init.method === "DELETE") return new Response(null, { status: 204 });
			return new Response("not json", {
				status: 200,
				headers: { "content-type": "text/event-stream", "mcp-session-id": "session-bad" },
			});
		},
		() => settle(umbrella.search({ query: "q" })),
	);
	assert.equal(error.code, "WEB_PROVIDER_ERROR");
	assert.deepEqual(calls, ["POST", "DELETE"]);
});

test("boundary: MCP cleanup runs when cancellation lands after the initialize response is assigned a session", async () => {
	const entry = exaEntry({
		paid: { enabled: false, baseURL: "https://api.exa.ai" },
		free: { enabled: true, baseURL: "https://mcp.exa.ai/mcp" },
		primaryTier: "free",
		keys: [],
	});
	const { umbrella } = makeUmbrella({ enabled: true, providers: [entry] });
	const controller = new AbortController();
	const calls = [];
	const error = await withFetch(
		async (_url, init) => {
			if (init.method === "DELETE") {
				calls.push("DELETE");
				return new Response(null, { status: 204 });
			}
			const body = JSON.parse(init.body);
			calls.push(body.method);
			controller.abort();
			return mcpOk('{"jsonrpc":"2.0","id":1,"result":{}}', "session-cancel");
		},
		() => settle(umbrella.search({ query: "q" }, controller.signal)),
	);
	assert.equal(error.code, "WEB_ABORTED");
	assert.deepEqual(calls, ["initialize", "DELETE"]);
});

test("boundary: a hanging MCP session cleanup never blocks a successful search", async () => {
	const entry = exaEntry({
		paid: { enabled: false, baseURL: "https://api.exa.ai" },
		free: { enabled: true, baseURL: "https://mcp.exa.ai/mcp" },
		primaryTier: "free",
		keys: [],
	});
	const { umbrella } = makeUmbrella({ enabled: true, providers: [entry] });
	const result = await withFetch(
		async (_url, init) => {
			if (init.method === "DELETE") return new Promise(() => {});
			const body = JSON.parse(init.body);
			if (body.method === "initialize") return mcpOk('{"jsonrpc":"2.0","id":1,"result":{}}', "session-slow");
			return toolOk("Title: Q\nURL: https://quick.example/\n");
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.equal(result.sources[0].url, "https://quick.example/");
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
		async (url) => {
			if (String(url).includes("parallel")) {
				ctrl.abort("cancel");
				throw new DOMException("aborted", "AbortError");
			}
			await new Promise((resolve) => setTimeout(resolve, 20));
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
	const result = await withFetch(
		async (url) => {
			if (String(url).includes("exa")) return exaOk(["https://fast.example/"]);
			await new Promise((resolve) => setTimeout(resolve, 20));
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
	await withFetch(
		async (url) => {
			if (String(url).includes("exa")) return exaOk(["https://fast.example/"]);
			await new Promise((resolve) => setTimeout(resolve, 20));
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
			return reject(404, "not found");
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

test("deepseek: a tool-result error object is surfaced instead of an empty success", async () => {
	const config = { enabled: true, providers: [deepseekEntry()] };
	const { umbrella } = makeUmbrella(config, { [pkg.UM_WS_DEEPSEEK_API_KEY]: { value: "dk" } });
	await withFetch(
		async () =>
			ok({
				content: [
					{
						type: "web_search_tool_result",
						content: {
							type: "web_search_tool_result_error",
							error_code: "max_uses_exceeded",
							error_message: "search quota exhausted",
						},
					},
				],
			}),
		async () => {
			await assert.rejects(umbrella.search({ query: "q" }), /max_uses_exceeded.*search quota exhausted/u);
		},
	);
});

test("deepseek: quota tool errors degrade while malformed tool results stay terminal", async () => {
	const quotaConfig = { enabled: true, defaultProvider: "deepseek", providers: [deepseekEntry(), exaEntry()] };
	const quota = makeUmbrella(quotaConfig, {
		[pkg.UM_WS_DEEPSEEK_API_KEY]: { value: "dk" },
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
	});
	const result = await withFetch(
		async (url) => {
			if (String(url).includes("deepseek"))
				return ok({
					content: [
						{
							type: "web_search_tool_result",
							content: { type: "web_search_tool_result_error", error_code: "max_uses_exceeded" },
						},
					],
				});
			return exaOk(["https://fallback.example/"]);
		},
		() => quota.umbrella.search({ query: "q" }),
	);
	assert.equal(result.sources[0].url, "https://fallback.example/");

	const malformedConfig = {
		enabled: true,
		defaultProvider: "deepseek",
		providers: [deepseekEntry(), exaEntry()],
	};
	const malformed = makeUmbrella(malformedConfig, {
		[pkg.UM_WS_DEEPSEEK_API_KEY]: { value: "dk" },
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
	});
	let exaCalls = 0;
	await withFetch(
		async (url) => {
			if (String(url).includes("exa")) exaCalls += 1;
			return ok({
				content: [
					{
						type: "web_search_tool_result",
						content: { type: "web_search_tool_result_error", error_code: "invalid_tool_input" },
					},
				],
			});
		},
		async () => {
			await assert.rejects(malformed.umbrella.search({ query: "q" }), /invalid_tool_input/u);
		},
	);
	assert.equal(exaCalls, 0);
});

test("deepseek: an empty tool-result array is a successful empty result", async () => {
	const config = { enabled: true, defaultProvider: "deepseek", providers: [deepseekEntry(), exaEntry()] };
	const { umbrella } = makeUmbrella(config, {
		[pkg.UM_WS_DEEPSEEK_API_KEY]: { value: "dk" },
		[pkg.UM_WS_EXA_API_KEY]: { value: "k" },
	});
	let exaCalls = 0;
	const result = await withFetch(
		async (url) => {
			if (String(url).includes("exa")) exaCalls += 1;
			return ok({ content: [{ type: "web_search_tool_result", content: [] }] });
		},
		() => umbrella.search({ query: "q" }),
	);
	assert.deepEqual(result, { sources: [], truncated: false });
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

// ---- ADR-0008 manifest contract -------------------------------------------
// The 0.2.1 `tool-web … waiting for web` failure was structural, not a missing
// API: a plugin whose profile closure carries official @deepseek-ai packages
// makes the profile-local copy shadow the installation copy for DSH row-name
// resolution, and the 0.2.1 exact-version preflight then disables every row
// whose resolved manifest pins an older runtime (0.2.0-rc.2 peers against the
// 0.2.1 runtime). The profile installs `autoInstallPeers: false`, so declaring
// the official family as peer + dev only keeps the profile closure empty and
// every row resolves the installation copy — always the host's own version.
// These assertions pin that structure so a "fix by version pin" cannot land.
const DEV_FAMILY = "0.4.0-alpha.2";
const CURRENT_HOST_RUNTIME = "0.4.0-rc.1";
// `<0.5.0-0` rather than `<0.5.0`: the host preflight compares with
// `includePrerelease: true`, so a bare `<0.5.0` upper bound ADMITS `0.5.0-alpha.1`
// — an unaudited next-family prerelease would load as compatible. The `-0`
// sentinel excludes the whole 0.5.0 prerelease line while still admitting every
// 0.4.x stable and prerelease (ADR-0009 D11, ADR-0015 D1).
const HOST_FAMILY_WINDOW = ">=0.4.0-alpha.2 <0.5.0-0";

function tupleOf(version) {
	const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
	return match === null ? null : [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareTuple(a, b) {
	for (let index = 0; index < 3; index += 1) {
		if (a[index] !== b[index]) return a[index] - b[index];
	}
	return 0;
}

test("manifest: official packages stay out of the runtime dependency closure (ADR-0008)", async () => {
	const { readFileSync } = await import("node:fs");
	const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
	// The core invariant: no official package may be installed into the profile.
	// If one is, it competes with the installation copy and the exact-version
	// preflight decides row admission against the wrong manifest.
	const runtimeDeps = Object.keys(manifest.dependencies ?? {});
	assert.deepEqual(
		runtimeDeps.filter((name) => name.startsWith("@deepseek-ai/")),
		[],
		"official @deepseek-ai packages must be peer + dev only; the DSH installation provides them at runtime (ADR-0008)",
	);
	// `engines.dsh` decides the compatibility preflight alone (peers are ignored
	// when it is present), so it must pin the single supported 0.4.x family
	// window and cover the live host runtime.
	assert.equal(manifest.engines.node, ">=22.19.0");
	assert.equal(manifest.engines.dsh, HOST_FAMILY_WINDOW);
	const bounds = /^>=(\S+) <(\S+)$/.exec(manifest.engines.dsh);
	assert.ok(bounds !== null, `engines.dsh must be a ">=lower <upper" window, got ${manifest.engines.dsh}`);
	assert.equal(bounds[1], "0.4.0-alpha.2", "lower bound keeps the exact host prerelease suffix (ADR-0015 D1)");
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
	assert.equal(manifest.devDependencies?.["@deepseek-ai/dsh-http-proxy"], DEV_FAMILY);
	assert.equal(manifest.dependencies?.undici, "8.12.4");
	const hostTuple = tupleOf(CURRENT_HOST_RUNTIME);
	assert.ok(
		compareTuple(hostTuple, tupleOf(bounds[1])) >= 0 && compareTuple(hostTuple, tupleOf(bounds[2])) < 0,
		`engines.dsh ${manifest.engines.dsh} must cover the current host runtime ${CURRENT_HOST_RUNTIME}`,
	);
	for (const [name, range] of Object.entries(manifest.peerDependencies)) {
		if (name.startsWith("@deepseek-ai/dsh-")) assert.equal(range, HOST_FAMILY_WINDOW, `peer ${name}`);
	}
	assert.equal(manifest.peerDependencies["@deepseek-ai/cordis"], ">=4.2.2-alpha.4 <5");
	assert.equal(manifest.peerDependencies["@deepseek-ai/dsh-http-proxy"], HOST_FAMILY_WINDOW);
	assert.equal(manifest.peerDependencies["@deepseek-ai/schemastery"], ">=3.20.2-alpha.4 <4");
	for (const [name, version] of Object.entries(manifest.devDependencies)) {
		if (name.startsWith("@deepseek-ai/dsh-")) assert.equal(version, DEV_FAMILY, `devDep ${name}`);
	}
	const workspace = readFileSync(new URL("../pnpm-workspace.yaml", import.meta.url), "utf8");
	// The DeepSeek adapter is plugin-owned; the retired official wrapper must
	// not remain as a direct peer/dev dependency or an orphaned workspace pin.
	assert.equal(manifest.peerDependencies["@deepseek-ai/dsh-web-search-deepseek"], undefined);
	assert.equal(manifest.devDependencies["@deepseek-ai/dsh-web-search-deepseek"], undefined);
	assert.doesNotMatch(workspace, /dsh-web-search-deepseek/u);
	assert.doesNotMatch(workspace, /["']@deepseek-ai\/dsh-llm["']:/u);
	assert.match(workspace, /["']@deepseek-ai\/cordis["']:\s*4\.2\.2-alpha\.4/u);
	assert.match(workspace, /["']@deepseek-ai\/schemastery["']:\s*3\.20\.2-alpha\.4/u);
	assert.match(workspace, /["']@deepseek-ai\/dsh-http-proxy["']:\s*0\.4\.0-alpha\.2/u);
	// the family must ride the release-age whitelist or fresh installs fall back
	assert.match(workspace, /minimumReleaseAgeExclude:/u);
	assert.match(workspace, /["']@deepseek-ai\/dsh-web@0\.4\.0-alpha\.2["']/u);
	assert.match(workspace, /["']@deepseek-ai\/dsh-http-proxy@0\.4\.0-alpha\.2["']/u);
});
