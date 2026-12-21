import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFailure, describeFailure } from "./lookup-failure.js";

afterEach(() => vi.restoreAllMocks());

describe("GitHub API failures", () => {
	it("reports an exhausted primary quota using reset time, preferring Retry-After", () => {
		vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_250);
		const headers = {
			"x-ratelimit-remaining": "0",
			"x-ratelimit-reset": "1800000123",
		};
		expect(apiFailure({ status: 403, response: { headers } })).toEqual({
			code: "rate_limited",
			retryAfterSeconds: 123,
		});
		expect(
			apiFailure({
				status: 429,
				response: { headers: { ...headers, "retry-after": "24" } },
			}),
		).toEqual({
			code: "rate_limited",
			retryAfterSeconds: 24,
		});
	});

	it("never echoes untrusted or expired delays and ignores unrelated reset windows", () => {
		for (const headers of [
			{ "retry-after": "60s Bearer SECRET" },
			{ "retry-after": "-42" },
			{ "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1" },
			{ "x-ratelimit-remaining": "8", "x-ratelimit-reset": "3100000000" },
		]) {
			expect(apiFailure({ status: 429, response: { headers } })).toEqual({
				code: "rate_limited",
			});
		}
		const failure = apiFailure({
			status: 403,
			message: "You have exceeded a secondary rate limit. SECRET",
		});
		expect(failure).toEqual({ code: "rate_limited" });
		expect(describeFailure(failure)).toMatch(/Wait before retrying/);
	});

	it("distinguishes an HTTP service failure from a missing response", () => {
		const network = apiFailure(new Error("private"));
		expect(network).toEqual({ code: "network_error" });
		expect(describeFailure(network)).toMatch(/connection/);
		const service = apiFailure({ status: 500, response: { data: "private" } });
		expect(service).toEqual({ code: "api_error" });
		expect(describeFailure(service)).toMatch(/service status/);
		expect(describeFailure({ code: "authentication_failed" })).toMatch(/token/);
		expect(describeFailure({ code: "not_found_or_inaccessible" })).toMatch(
			/or you lack access/,
		);
	});
});
