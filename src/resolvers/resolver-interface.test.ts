import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GitLsRemoteResolver } from "../utils/git-resolver.js";
import { ConsoleLogger } from "../utils/logger.js";
import { Resolver } from "./resolver-interface.js";

const commit = "a".repeat(40);
const tag = "b".repeat(40);
const innerTag = "c".repeat(40);
const request = vi.fn<typeof fetch>();
const logger = new ConsoleLogger();
const apiOnly = { useGitResolverFirst: false, logger };

beforeEach(() => {
	vi.stubGlobal("fetch", request);
	vi.spyOn(logger, "warn").mockImplementation(() => {});
});
afterEach(() => {
	vi.useRealTimers();
	request.mockReset();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("GitHub ref lookup", () => {
	it("uses Git once and falls back to the API only for missing refs", async () => {
		const git = vi
			.spyOn(GitLsRemoteResolver.prototype, "resolveBatch")
			.mockResolvedValue(
				new Map([["v1", { sha: commit, kind: "tag" as const }]]),
			);
		request.mockResolvedValueOnce(
			Response.json({
				ref: "refs/tags/V1",
				object: { type: "commit", sha: innerTag },
			}),
		);
		const resolver = new Resolver();
		const results = await resolver.resolveBatch("Owner", "Repo", [
			"V1",
			"v1",
			"V1",
		]);
		expect(Object.fromEntries(results)).toEqual({
			V1: { sha: innerTag, kind: "tag" },
			v1: { sha: commit, kind: "tag" },
		});
		expect(await resolver.resolveBatch("owner", "repo", ["v1", "V1"])).toEqual(
			results,
		);
		expect(git).toHaveBeenCalledExactlyOnceWith("Owner", "Repo", ["V1", "v1"]);
		expect(request).toHaveBeenCalledTimes(1);
		resolver.clearCaches();
		await resolver.resolveBatch("owner", "repo", ["v1"]);
		expect(git).toHaveBeenCalledTimes(2);
	});

	it("resolves a nested annotated tag to the underlying commit, even without a token or Git", async () => {
		const git = vi
			.spyOn(GitLsRemoteResolver.prototype, "resolveBatch")
			.mockResolvedValue(new Map());
		request
			.mockResolvedValueOnce(
				Response.json({
					ref: "refs/tags/v1",
					object: { type: "tag", sha: tag },
				}),
			)
			.mockResolvedValueOnce(
				Response.json({ object: { type: "tag", sha: innerTag } }),
			)
			.mockResolvedValueOnce(
				Response.json({ object: { type: "commit", sha: commit } }),
			);
		const resolver = new Resolver(apiOnly);
		expect(
			(await resolver.resolveBatch("owner", "repo", ["v1"])).get("v1"),
		).toEqual({ sha: commit, kind: "tag" });
		expect(git).not.toHaveBeenCalled();
		expect(
			request.mock.calls.map(([url]) => decodeURIComponent(String(url))),
		).toEqual([
			"https://api.github.com/repos/owner/repo/git/ref/tags/v1",
			`https://api.github.com/repos/owner/repo/git/tags/${tag}`,
			`https://api.github.com/repos/owner/repo/git/tags/${innerTag}`,
		]);
	});

	it("tries branches only if a tag is missing, and accepts HEAD", async () => {
		request
			.mockResolvedValueOnce(Response.json({}, { status: 404 }))
			.mockResolvedValueOnce(
				Response.json({
					ref: "refs/heads/release/QA",
					object: { type: "commit", sha: commit },
				}),
			)
			.mockResolvedValueOnce(Response.json({ sha: innerTag }));
		const resolver = new Resolver(apiOnly);
		const results = await resolver.resolveBatch("owner", "repo", [
			"release/QA",
			"HEAD",
		]);
		expect(Object.fromEntries(results)).toEqual({
			"release/QA": { sha: commit, kind: "branch" },
			HEAD: { sha: innerTag, kind: "other" },
		});
		expect(request).toHaveBeenCalledTimes(3);
	});

	it("rejects mismatched, partial, malformed or noncommit responses", async () => {
		request
			.mockResolvedValueOnce(
				Response.json({
					ref: "refs/tags/nearby",
					object: { type: "commit", sha: commit },
				}),
			)
			.mockResolvedValueOnce(
				Response.json({
					ref: "refs/tags/v2",
					object: { type: "commit", sha: "abc1234" },
				}),
			)
			.mockResolvedValueOnce(
				Response.json({
					ref: "refs/tags/v3",
					object: { type: "tree", sha: commit },
				}),
			)
			.mockResolvedValueOnce(
				Response.json({
					ref: "refs/tags/v4",
					object: { type: "tag", sha: "invalid" },
				}),
			);
		request
			.mockResolvedValueOnce(
				Response.json({
					ref: "refs/tags/v5",
					object: { type: "commit", sha: [commit] },
				}),
			)
			.mockResolvedValueOnce(Response.json({ sha: [commit] }));
		const refs = ["v1", "v2", "v3", "v4", "v5", "HEAD"];
		const resolver = new Resolver(apiOnly);
		const failures = new Map(
			refs.map((ref) => [ref, { code: "unresolved_ref" }]),
		);
		expect(await resolver.resolveBatch("owner", "repo", refs)).toEqual(
			failures,
		);
		expect(await resolver.resolveBatch("owner", "repo", refs)).toEqual(
			failures,
		);
		expect(request).toHaveBeenCalledTimes(refs.length);
	});

	it("stops on API failures and never resolves a content ETag", async () => {
		request.mockResolvedValueOnce(
			Response.json(
				{ message: "secondary rate limit" },
				{ status: 403, headers: { "retry-after": "45", etag: commit } },
			),
		);
		const resolver = new Resolver(apiOnly);
		expect(await resolver.resolveBatch("owner", "repo", ["main"])).toEqual(
			new Map([["main", { code: "rate_limited", retryAfterSeconds: 45 }]]),
		);
		expect(request).toHaveBeenCalledTimes(1);
		expect(logger.warn).not.toHaveBeenCalled();
	});

	it("keeps ambiguous 404s after tag and branch checks, without re-querying other files", async () => {
		request.mockImplementation(async () => Response.json({}, { status: 404 }));
		const resolver = new Resolver(apiOnly);
		const failure = { code: "not_found_or_inaccessible" };
		for (const owner of ["owner", "OWNER"]) {
			expect(
				(await resolver.resolveBatch(owner, "repo", ["v1", "v1"])).get("v1"),
			).toEqual(failure);
		}
		expect(request).toHaveBeenCalledTimes(2);
	});

	it("reports the actual error while peeling an annotated tag and never tries a branch", async () => {
		request
			.mockResolvedValueOnce(
				Response.json({
					ref: "refs/tags/v1",
					object: { type: "tag", sha: tag },
				}),
			)
			.mockResolvedValueOnce(
				Response.json({ message: "private" }, { status: 401 }),
			);
		const result = await new Resolver(apiOnly).resolveBatch("owner", "repo", [
			"v1",
		]);
		expect(result.get("v1")).toEqual({ code: "authentication_failed" });
		expect(request).toHaveBeenCalledTimes(2);
	});

	it.each([
		[401, "authentication_failed"],
		[403, "access_denied"],
		[404, "not_found_or_inaccessible"],
		[429, "rate_limited"],
		[422, "api_error"],
	] as const)(
		"does not expose error details for HTTP %i",
		async (status, code) => {
			request.mockResolvedValueOnce(
				Response.json(
					{
						message: "https://name:secret@example.com",
						documentation_url: "sensitive",
					},
					{ status },
				),
			);
			expect(
				await new Resolver(apiOnly).validateSha("owner", "repo", commit),
			).toEqual({ code });
			expect(request).toHaveBeenCalledTimes(1);
		},
	);

	it("reports failed network requests without displaying the fetch error or URL", async () => {
		request.mockRejectedValue(
			new TypeError("proxy error: https://name:secret@example.com"),
		);
		// Advance through the client's two retries without waiting five seconds.
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		const result = new Resolver(apiOnly).validateSha("owner", "repo", commit);
		await vi.advanceTimersByTimeAsync(6_000);
		expect(await result).toEqual({ code: "network_error" });
		expect(request).toHaveBeenCalledTimes(3);
	});

	it("reports the remaining wait when GitHub rejects an exhausted primary quota", async () => {
		request.mockResolvedValueOnce(
			Response.json(
				{},
				{
					status: 403,
					headers: {
						"x-ratelimit-remaining": "0",
						"x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 120),
					},
				},
			),
		);
		const failure = await new Resolver(apiOnly).validateSha(
			"owner",
			"repo",
			commit,
		);
		expect(failure).toMatchObject({
			code: "rate_limited",
			retryAfterSeconds: expect.any(Number),
		});
		expect(request).toHaveBeenCalledTimes(1);
	});

	it("skips invalid inputs before making any network request", async () => {
		const resolver = new Resolver(apiOnly);
		expect(await resolver.resolveBatch("owner", "../repo", ["main"])).toEqual(
			new Map(),
		);
		expect(
			await resolver.resolveBatch("owner", "repo", [
				"123abcd",
				"refs/pull/3/head",
				"*",
				"",
			]),
		).toEqual(new Map());
		expect(await resolver.readDirectory("owner", "repo", "../invalid")).toEqual(
			{
				code: "api_error",
			},
		);
		expect(await resolver.validateSha("owner", "repo", "123abcd")).toEqual({
			code: "unresolved_ref",
		});
		expect(request).not.toHaveBeenCalled();
	});

	it("requires an exact commit match and refuses unavailable commits", async () => {
		request
			.mockResolvedValueOnce(Response.json({ sha: commit }))
			.mockResolvedValueOnce(Response.json({ sha: innerTag }))
			.mockResolvedValueOnce(Response.json({}, { status: 404 }));
		const resolver = new Resolver({ ...apiOnly, githubToken: "example-token" });
		expect(
			await resolver.validateSha("owner", "repo", commit.toUpperCase()),
		).toEqual({ sha: commit });
		expect(await resolver.validateSha("owner", "repo", commit)).toEqual({
			code: "unresolved_ref",
		});
		expect(await resolver.validateSha("owner", "repo", commit)).toEqual({
			code: "not_found_or_inaccessible",
		});
		expect(request).toHaveBeenCalledWith(
			`https://api.github.com/repos/owner/repo/git/commits/${commit}`,
			expect.objectContaining({
				redirect: "error",
				headers: expect.objectContaining({
					authorization: "token example-token",
				}),
			}),
		);
	});
});
