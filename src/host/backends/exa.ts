import { WebError } from "@deepseek-ai/dsh-web";
import type { WebSearchRequest, WebSearchResult, WebSearchSource } from "@deepseek-ai/dsh-web";
import {
	DEFAULT_SEARCH_TYPE,
	MCP_TOOL_WEB_SEARCH,
	REQUEST_SNIPPET_CHARACTERS,
	SNIPPET_MAX_CHARACTERS,
} from "../constants.js";
import type { BackendSpec, JsonObject, McpResultBlock } from "../contracts.js";
import { clampRange, isRecord } from "../contracts.js";

/** Exa REST and anonymous MCP backend contract. */
const EXA_SPEC: BackendSpec = {
	name: "exa",
	providerName: "Exa",
	mcpTool: MCP_TOOL_WEB_SEARCH,
	mcpArguments: (request, opts) => ({
		query: request.query,
		numResults: clampRange(request.maxResults, opts.numResults, 1, 10),
	}),
	mcpPayload: (text) => ({ sources: parseMcpResults(text), truncated: false }),
	mcpPostInitialize: false,
	buildRequest: (request, opts) => {
		const numResults = clampRange(request.maxResults, opts.numResults, 1, 10);
		const body: JsonObject = {
			query: request.query,
			numResults,
			contents: { text: { maxCharacters: REQUEST_SNIPPET_CHARACTERS } },
		};
		if (opts.searchType !== DEFAULT_SEARCH_TYPE) body.type = opts.searchType;
		return {
			method: "POST",
			url: `${opts.baseURL}/search`,
			keyHeader: "x-api-key",
			body,
			headers: { "content-type": "application/json", accept: "application/json" },
		};
	},
	mapResponse: (response) => mapExaRestResponse(response),
	errorMessage: exaErrorMessage,
};

function exaErrorMessage(parsed: JsonObject): string | undefined {
	if (parsed == null) return void 0;
	const error = parsed.error;
	if (typeof error === "string" && error.length > 0) return error;
	if (isRecord(error)) {
		if (typeof error["message"] === "string" && error["message"].length > 0) return error["message"];
		if (typeof error["type"] === "string" && error["type"].length > 0) return error["type"];
	}
	if (typeof parsed.message === "string" && parsed.message.length > 0) return parsed.message;
	return void 0;
}
/** Map one Exa `/search` response to a normalized search result. */
function mapExaRestResponse(response: JsonObject): WebSearchResult {
	if (!Array.isArray(response.results)) throw new WebError("Exa returned no results[] array", "WEB_PROVIDER_ERROR");
	const seen = new Set<string>();
	const sources: WebSearchSource[] = [];
	for (const rawItem of response.results as unknown[]) {
		if (!isRecord(rawItem)) continue;
		const item = rawItem;
		if (typeof item.url !== "string" || item.url.length === 0 || seen.has(item.url)) continue;
		seen.add(item.url);
		sources.push({
			url: item.url,
			...(typeof item.title === "string" && item.title.length > 0 ? { title: item.title } : {}),
			...exaSnippetOf(item),
			...(typeof item.publishedDate === "string" && item.publishedDate.length > 0
				? { publishedAt: item.publishedDate }
				: {}),
		});
	}
	return { sources, truncated: false };
}
function exaSnippetOf(item: JsonObject): { snippet?: string } {
	let snippet = "";
	if (typeof item.text === "string") snippet = item.text;
	else if (typeof item.summary === "string") snippet = item.summary;
	else if (Array.isArray(item.highlights))
		snippet = (item.highlights as unknown[]).filter((part: unknown) => typeof part === "string").join(" … ");
	snippet = snippet.trim().slice(0, SNIPPET_MAX_CHARACTERS);
	return snippet.length > 0 ? { snippet } : {};
}
/**
 * Parse the `web_search_exa` text payload into normalized sources. The tool
 * emits one block per result starting on a `Title:` line — split on `Title:`
 * alone so markdown `---` separators inside a block must not break it.
 */
function parseMcpResults(text: string): WebSearchSource[] {
	const seen = new Set();
	const sources: WebSearchSource[] = [];
	const blocks: McpResultBlock[] = [];
	let block: McpResultBlock | null = null;
	for (const raw of text.split(/\r?\n/u)) {
		if (/^Title:\s*/u.test(raw)) {
			if (block !== null) blocks.push(block);
			block = { title: raw.replace(/^Title:\s*/u, "").trim() };
			continue;
		}
		if (block === null) continue;
		const urlMatch = /^URL:\s*(\S+)/u.exec(raw);
		if (urlMatch !== null) {
			block.url = urlMatch[1];
			continue;
		}
		const pubMatch = /^Published:\s*(.+)$/u.exec(raw);
		if (pubMatch !== null) {
			const value = pubMatch[1].trim();
			if (value.length > 0 && value !== "N/A") block.publishedAt = value;
			continue;
		}
		if (/^Author:\s*/u.test(raw)) continue;
		if (/^Highlights:\s*$/u.test(raw)) {
			block.highlights = [];
			continue;
		}
		if (Array.isArray(block.highlights)) block.highlights.push(raw);
	}
	if (block !== null) blocks.push(block);
	for (const entry of blocks) {
		if (entry.url == null || seen.has(entry.url)) continue;
		seen.add(entry.url);
		const snippet = Array.isArray(entry.highlights)
			? entry.highlights.join("\n").trim().slice(0, SNIPPET_MAX_CHARACTERS)
			: "";
		sources.push({
			url: entry.url,
			...(entry.title != null && entry.title.length > 0 ? { title: entry.title } : {}),
			...(snippet.length > 0 ? { snippet } : {}),
			...(entry.publishedAt != null ? { publishedAt: entry.publishedAt } : {}),
		});
	}
	return sources;
}

export { EXA_SPEC };
