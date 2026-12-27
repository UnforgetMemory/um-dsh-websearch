import { proxyRouteFor } from "@deepseek-ai/dsh-http-proxy";
import { Agent, fetch as undiciFetch } from "undici";
import type { Dispatcher } from "undici";
import type { CachedDispatcher, OwnedFetch, PinnedEndpoint } from "./contracts.js";
import { WebError } from "@deepseek-ai/dsh-web";
import { MAX_RESPONSE_BYTES } from "./constants.js";
import { isAbortError, searchAborted } from "./errors.js";

const defaultOwnedFetch = undiciFetch as unknown as OwnedFetch;

function oversizedBody(providerName: string): WebError {
	return new WebError(`${providerName} response body exceeds ${MAX_RESPONSE_BYTES} bytes`, "WEB_PROVIDER_ERROR");
}

/** Read a standard Response body without ever buffering more than MAX_RESPONSE_BYTES. */
async function readResponseText(response: Response, providerName: string, signal?: AbortSignal): Promise<string> {
	const body = response.body;
	if (body !== null && body !== undefined && typeof body.getReader === "function") {
		const reader = body.getReader();
		const decoder = new TextDecoder();
		let total = 0;
		let text = "";
		try {
			while (true) {
				const { done, value } = await reader.read();
				if (done) break;
				if (signal?.aborted === true) throw searchAborted(signal);
				if (value === undefined) continue;
				total += value.byteLength;
				if (total > MAX_RESPONSE_BYTES) {
					await reader.cancel().catch(() => {});
					throw oversizedBody(providerName);
				}
				text += decoder.decode(value, { stream: true });
			}
			text += decoder.decode();
			return text;
		} catch (error) {
			if (signal?.aborted === true || isAbortError(error)) throw searchAborted(signal, error);
			if (error instanceof WebError) throw error;
			throw new WebError(`${providerName} response body read failed: ${String(error)}`, "WEB_PROVIDER_ERROR", {
				cause: error,
			});
		} finally {
			try {
				reader.releaseLock();
			} catch {
				// The reader is already released when the stream was cancelled by the peer.
			}
		}
	}
	throw new WebError(`${providerName} response body is not a readable standard Response`, "WEB_PROVIDER_ERROR");
}

/** Release an unconsumed standard Response body on status/error paths. */
async function cancelResponseBody(response: Response): Promise<void> {
	if (response.body !== null) await response.body.cancel().catch(() => {});
}

/** Parse JSON from a bounded standard Response body. */
async function readResponseJson<T>(response: Response, providerName: string, signal?: AbortSignal): Promise<T> {
	return JSON.parse(await readResponseText(response, providerName, signal)) as T;
}

/** Owns DNS-pinned undici Agents and preserves DSH proxy routing. */
function endpointAddresses(endpoint: PinnedEndpoint): readonly { address: string; family: 4 | 6 }[] {
	return endpoint.addresses ?? [{ address: endpoint.address, family: endpoint.family }];
}
function sameAddressSet(left: PinnedEndpoint, right: PinnedEndpoint): boolean {
	const key = (endpoint: PinnedEndpoint) =>
		endpointAddresses(endpoint)
			.map(({ address, family }) => `${family}:${address}`)
			.sort()
			.join("|");
	return key(left) === key(right);
}
class PinnedTransport {
	private dispatchers = new Map<string, CachedDispatcher>();
	private retiredClosures = new Set<Promise<unknown>>();
	private closed = false;
	private closePromise: Promise<void> | undefined;
	private transport: OwnedFetch;
	constructor(transport: OwnedFetch = defaultOwnedFetch) {
		this.transport = transport;
	}
	private dispatcherFor(endpoint: PinnedEndpoint): Agent {
		const origin = new URL(endpoint.url).origin;
		const cached = this.dispatchers.get(origin);
		if (cached !== void 0) {
			if (sameAddressSet(cached.endpoint, endpoint)) return cached.dispatcher;
			this.dispatchers.delete(origin);
			const closing = cached.dispatcher.close().catch(() => {});
			this.retiredClosures.add(closing);
			void closing.finally(() => this.retiredClosures.delete(closing));
		}
		const lookupPinned = (
			_hostname: string,
			options: { all?: boolean },
			callback: (
				error: NodeJS.ErrnoException | null,
				address: string | Array<{ address: string; family: number }>,
				family?: number,
			) => void,
		): void => {
			if (options?.all === true)
				callback(
					null,
					endpointAddresses(endpoint).map(({ address, family }) => ({ address, family })),
				);
			else callback(null, endpoint.address, endpoint.family);
		};
		const dispatcher = new Agent({
			connect: {
				lookup: lookupPinned,
				autoSelectFamily: endpointAddresses(endpoint).length > 1,
				...(new URL(endpoint.url).protocol === "https:" ? { servername: endpoint.hostname } : {}),
			},
		});
		this.dispatchers.set(origin, { dispatcher, endpoint });
		return dispatcher;
	}
	fetch(endpoint: PinnedEndpoint, init: RequestInit, requestUrl = endpoint.url): Promise<Response> {
		if (this.closed) return Promise.reject(new WebError("web search transport is closed", "WEB_ABORTED"));
		const route = proxyRouteFor(new URL(requestUrl));
		const dispatcher = route.proxied ? route.dispatcher : this.dispatcherFor(endpoint);
		return this.transport(requestUrl, { ...init, dispatcher });
	}
	async close(): Promise<void> {
		if (this.closePromise !== undefined) return this.closePromise;
		this.closed = true;
		const dispatchers = [...this.dispatchers.values()].map(({ dispatcher }) => dispatcher);
		this.dispatchers.clear();
		const retired = [...this.retiredClosures];
		this.retiredClosures.clear();
		this.closePromise = Promise.allSettled([...dispatchers.map((dispatcher) => dispatcher.close()), ...retired]).then(
			() => undefined,
		);
		await this.closePromise;
	}
}

export { PinnedTransport, cancelResponseBody, defaultOwnedFetch, readResponseText, readResponseJson };
