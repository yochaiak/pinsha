import type { LookupFailure } from "../types/index.js";

// Octokit errors can include credentials, request URLs and raw response text.
// Return only known codes and bounded numeric delays, never error strings.
export function apiFailure(error: unknown): LookupFailure {
	const { status, response, message } = (error ?? {}) as {
		status?: number;
		message?: string;
		response?: { headers?: Record<string, string> };
	};
	if (status === 401) return { code: "authentication_failed" };
	if (status === 404) return { code: "not_found_or_inaccessible" };
	if (status === 429 || status === 403) {
		const headers = response?.headers ?? {};
		const retry = headers["retry-after"];
		const reset = headers["x-ratelimit-reset"];
		const exhausted = headers["x-ratelimit-remaining"] === "0";
		if (
			status === 403 &&
			retry === undefined &&
			!exhausted &&
			!/\brate limit\b/i.test(message ?? "")
		) {
			return { code: "access_denied" };
		}

		const failure: LookupFailure = { code: "rate_limited" };
		if (retry && /^\d{1,8}$/.test(retry)) {
			failure.retryAfterSeconds = Number(retry);
		} else if (exhausted && reset && /^\d{1,10}$/.test(reset)) {
			const seconds = Number(reset) - Math.floor(Date.now() / 1000);
			if (seconds > 0) failure.retryAfterSeconds = seconds;
		}
		return failure;
	}
	// Octokit wraps fetch failures as status 500 without an HTTP response.
	return !status || (status === 500 && !response)
		? { code: "network_error" }
		: { code: "api_error" };
}

export function describeFailure({
	code,
	retryAfterSeconds,
}: LookupFailure): string {
	switch (code) {
		case "unresolved_ref":
			return "Could not resolve the exact commit. Check the ref or supply a full 40-character SHA.";
		case "not_found_or_inaccessible":
			return "GitHub could not find the resource or you lack access. Check the ref and repository read permissions.";
		case "authentication_failed":
			return "GitHub rejected authentication. Check that your token is valid and has not expired.";
		case "access_denied":
			return "GitHub denied access. Check repository read permissions and organization restrictions.";
		case "rate_limited":
			return retryAfterSeconds === undefined
				? "GitHub API rate limit reached. Wait before retrying."
				: `GitHub API rate limit reached. Retry in ${retryAfterSeconds}s.`;
		case "network_error":
			return "Could not reach the GitHub API. Check your connection and retry.";
		case "api_error":
			return "GitHub API request failed. Check the ref and GitHub service status, then retry.";
	}
}
