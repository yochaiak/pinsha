export function sanitizeOptions(options: object): Record<string, unknown> {
	return Object.fromEntries(
		Object.entries(options).map(([key, value]) => [
			key,
			/token|secret|password|apikey/i.test(key) ? "<redacted>" : value,
		]),
	);
}

export function sanitizeError(error: unknown): string {
	const message = error instanceof Error ? error.message : String(error);
	return message
		.replace(/(?:gh[pousr]_|github_pat_)[\w]+/gi, "<github-token>")
		.replace(/(Bearer |Basic |token=)[^\s&]+/gi, "$1<redacted>");
}
