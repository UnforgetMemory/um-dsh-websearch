import { WebError } from "@deepseek-ai/dsh-web";
import type { WebSearchResult, WebSearchSource } from "@deepseek-ai/dsh-web";
import { REQUEST_SNIPPET_CHARACTERS, SNIPPET_MAX_CHARACTERS } from "../constants.js";
import type { BackendSpec, JsonObject } from "../contracts.js";
import { clampRange, isRecord } from "../contracts.js";

/** Parallel REST and anonymous MCP backend contract. */
const PARALLEL_SPEC: BackendSpec = {
	name: "parallel",
	providerName: "Parallel",
	mcpTool: "web_search",
	mcpArguments: (request, _opts, sessionId) => ({
		search_queries: [request.query],
		objective: request.query,
		session_id: sessionId,
	}),
	mcpPayload: (text) => {
		if (!text) return { sources: [], truncated: false };
		// A payload that is not the V1SearchResponse JSON is a contract error:
		// it surfaces as WEB_PROVIDER_ERROR and never degrades the chain.
		try {
			return mapParallelRestResponse(JSON.parse(text));
		} catch (error) {
			if (error instanceof WebError) throw error;
			throw new WebError(
				`Parallel anonymous MCP returned an unprocessable payload: ${String(error)}`,
				"WEB_PROVIDER_ERROR",
				{ cause: error },
			);
		}
	},
	mcpPostInitialize: true,
	buildRequest: (request, opts) => {
		const maxResults = clampRange(request.maxResults, opts.numResults, 1, 20);
		const body: JsonObject = {
			search_queries: [request.query],
			objective: request.query,
			mode: opts.mode,
			advanced_settings: {
				max_results: maxResults,
				excerpt_settings: { max_chars_per_result: REQUEST_SNIPPET_CHARACTERS },
			},
		};
		return {
			method: "POST",
			url: `${opts.baseURL}/v1/search`,
			keyHeader: "x-api-key",
			body,
			headers: { "content-type": "application/json", accept: "application/json" },
		};
	},
	mapResponse: (response) => mapParallelRestResponse(response),
	errorMessage: parallelErrorMessage,
};

function parallelErrorMessage(parsed: JsonObject): string | undefined {
	if (parsed == null) return void 0;
	const error = parsed.error;
	if (typeof error === "string" && error.length > 0) return error;
	if (isRecord(error)) {
		if (typeof error["message"] === "string" && error["message"].length > 0) return error["message"];
	}
	return void 0;
}
/** Map a Parallel V1SearchResponse (REST or parsed MCP JSON) to a normalized result. */
function mapParallelRestResponse(response: JsonObject): WebSearchResult {
	if (!Array.isArray(response.results))
		throw new WebError("Parallel returned no results[] array", "WEB_PROVIDER_ERROR");
	const seen = new Set<string>();
	const sources: WebSearchSource[] = [];
	for (const rawItem of response.results as unknown[]) {
		if (!isRecord(rawItem)) continue;
		const item = rawItem;
		if (typeof item.url !== "string" || item.url.length === 0 || seen.has(item.url)) continue;
		seen.add(item.url);
		const snippets: string[] = Array.isArray(item.excerpts)
			? item.excerpts.filter((part: unknown): part is string => typeof part === "string")
			: [];
		const snippet = snippets.join(" … ").trim().slice(0, SNIPPET_MAX_CHARACTERS);
		sources.push({
			url: item.url,
			...(typeof item.title === "string" && item.title.length > 0 ? { title: item.title } : {}),
			...(snippet.length > 0 ? { snippet } : {}),
			...(typeof item.publish_date === "string" && item.publish_date.length > 0
				? { publishedAt: item.publish_date }
				: {}),
		});
	}
	return { sources, truncated: false };
}

export { PARALLEL_SPEC };
