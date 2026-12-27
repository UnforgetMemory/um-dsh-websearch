import { WebError } from "@deepseek-ai/dsh-web";
import type { DegradableWebError } from "./contracts.js";

/**
 * Flag a provider error as a server-side rejection eligible for chain degradation.
 *
 * When a status is supplied it is CLASSIFIED here rather than trusted from the
 * caller: a client error (400/404/422) must stay terminal no matter which call
 * site raised it, otherwise the anonymous-MCP paths would silently switch
 * providers on a request the README promises never degrades. Callers with no
 * status to offer (a JSON-RPC `error` object) mark unconditionally, which is the
 * documented behaviour for an unclassifiable server-side rejection.
 */
function markDegradable(error: WebError, status?: number): DegradableWebError {
	const degraded = error as DegradableWebError;
	if (status !== void 0 && Number.isInteger(status)) {
		if (!isDegradableStatus(status)) return degraded;
		degraded.degradedStatus = status;
	}
	degraded._degradable = true;
	return degraded;
}
/**
 * True for the error this plugin raises when ONE source ran past
 * `sourceTimeoutSeconds` and was abandoned.
 *
 * A timeout is deliberately NOT a caller cancellation, even though both surface
 * as `WEB_ABORTED`: the caller's abort means "stop the whole search", while a
 * source timing out means "this one attempt is hopeless, try the next". Keeping
 * them apart is what lets the chain degrade on a hung tier without letting a
 * cancelled search continue in the background.
 */
function isSourceTimeout(error: unknown): error is DegradableWebError {
	return error instanceof WebError && (error as DegradableWebError).timedOut === true;
}
/** Render a millisecond span the way the timeout message reports it. */
function formatSpan(ms: number): string {
	return ms % 1000 === 0 ? `${ms / 1000}s` : `${ms}ms`;
}
/** HTTP statuses that signal a server-side rejection the chain may degrade from. */
function isDegradableStatus(status: number): boolean {
	return status === 401 || status === 402 || status === 403 || status === 429 || status >= 500;
}

/** Throw the provider's stable cancellation error while retaining the caller's reason. */
function searchAborted(signal: AbortSignal | undefined, fallback?: unknown): WebError {
	return new WebError("web search aborted", "WEB_ABORTED", {
		cause: signal?.aborted === true ? signal.reason : fallback,
	});
}
/** Race a same-process asynchronous preflight against caller cancellation. */
function abortable<T>(operation: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
	if (signal === void 0) return operation;
	if (signal.aborted) {
		// The operation is already in flight and nobody will await it now; a late
		// rejection must not surface as an unhandled rejection.
		Promise.resolve(operation).catch(() => {});
		return Promise.reject(searchAborted(signal));
	}
	return new Promise((resolve, reject) => {
		let settled = false;
		const onAbort = () => {
			settled = true;
			// Same reason: the abort wins, so the abandoned operation's eventual
			// rejection has no consumer — swallow it rather than crashing the host.
			Promise.resolve(operation).catch(() => {});
			reject(searchAborted(signal));
		};
		signal.addEventListener("abort", onAbort, { once: true });
		operation.then(
			(value) => {
				signal.removeEventListener("abort", onAbort);
				if (!settled) resolve(value);
			},
			(error) => {
				signal.removeEventListener("abort", onAbort);
				if (!settled) reject(new Error(String(error).replace(/^Error: /u, ""), { cause: error }));
			},
		);
	});
}
/** Throw the provider's stable cancellation error when the caller already aborted. */
function throwIfSearchAborted(signal: AbortSignal | undefined): void {
	if (signal?.aborted === true) throw searchAborted(signal);
}
/** True for a fetch/`AbortSignal` abort, surfaced as `WEB_ABORTED`. */
function isAbortError(error: unknown): boolean {
	return typeof DOMException === "function" && error instanceof DOMException && error.name === "AbortError";
}
/** Combine every provider's terminal failure into one surfaced error. */
function combinedFailure(errors: readonly unknown[], prefix: string): WebError {
	const joined = errors
		.map((error) => (error as { message?: unknown } | null | undefined)?.message ?? String(error))
		.join("; ");
	return new WebError(`${prefix} (${joined})`, "WEB_PROVIDER_ERROR", { cause: errors.at(-1) });
}
/**
 * Combine every timed-out source into one surfaced error.
 *
 * Kept at `WEB_ABORTED` because the search still failed for the same reason a
 * cancellation does — nothing was wrong with the request — and kept `timedOut`
 * so an enclosing chain may still degrade from it.
 */
function combinedTimeouts(
	errors: readonly DegradableWebError[],
	scope = "every concurrent source",
): DegradableWebError {
	const joined = errors.map((error) => error?.message ?? String(error)).join("; ");
	const combined = new WebError(`web search failed on ${scope} (${joined})`, "WEB_ABORTED", {
		cause: errors.at(-1),
	}) as DegradableWebError;
	combined.timedOut = true;
	return markDegradable(combined);
}
/** Distinct whole-search budget error; unlike a source timeout it never degrades. */
function searchBudgetExceeded(maxMs: number): WebError {
	const error = new WebError(
		`web search exceeded its total budget of ${formatSpan(maxMs)}`,
		"WEB_ABORTED",
	) as DegradableWebError;
	error.budgetExceeded = true;
	return error;
}

export {
	markDegradable,
	isSourceTimeout,
	formatSpan,
	isDegradableStatus,
	searchAborted,
	abortable,
	throwIfSearchAborted,
	isAbortError,
	combinedFailure,
	combinedTimeouts,
	searchBudgetExceeded,
};
