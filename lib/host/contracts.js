/** Narrow one dynamic value at a JSON/configuration boundary. */
function isRecord(value) {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}
/** True for result limits that can be sent to the APIs. */
function isPositiveInteger(value) {
	return Number.isInteger(value) && value > 0;
}
/** Clamp one search's result count into [min, max]. */
function clampRange(value, fallback, min, max) {
	if (!isPositiveInteger(value)) return fallback;
	return Math.min(Math.max(value, min), max);
}
export { isRecord, isPositiveInteger, clampRange };
