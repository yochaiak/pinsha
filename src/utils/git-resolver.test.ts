import { afterEach, describe, expect, it, vi } from "vitest";
import { GitLsRemoteResolver, refCandidates } from "./git-resolver.js";
import { ConsoleLogger } from "./logger.js";

// No repository or credentials are required. Test the actual arguments and
// environment passed to execFile, plus parsing of Git's wire output.
const git = vi.hoisted(() =>
	vi.fn<
		(
			command: string,
			args: string[],
			options: { env: NodeJS.ProcessEnv; timeout: number; maxBuffer: number },
		) => Promise<{ stdout: string }>
	>(),
);
vi.mock("node:child_process", async () => {
	const { promisify } = await import("node:util");
	return { execFile: Object.assign(vi.fn(), { [promisify.custom]: git }) };
});

const tag = "a".repeat(40);
const commit = "b".repeat(40);
const branch = "c".repeat(40);

afterEach(() => {
	git.mockReset();
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

describe("Git ref resolution", () => {
	it("uses one bounded lookup, peels annotated tags and keeps explicit namespaces separate", async () => {
		git.mockResolvedValueOnce({
			stdout: [
				`${commit}\trefs/tags/Stable^{}`,
				`${tag}\trefs/tags/Stable`,
				`${branch}\trefs/heads/Stable`,
				`${branch}\trefs/heads/other/refs/tags/unknown`,
				"broken\trefs/tags/unknown",
				`${branch}\tHEAD`,
			].join("\r\n"),
		});
		const resolver = new GitLsRemoteResolver({
			timeout: 5000,
			maxOutputBytes: 8192,
		});
		const refs = await resolver.resolveBatch("Owner", "Repo", [
			"Stable",
			"refs/heads/Stable",
			"refs/tags/Stable",
			"unknown",
			"HEAD",
		]);
		expect(Object.fromEntries(refs)).toEqual({
			Stable: { sha: commit, kind: "tag" },
			"refs/heads/Stable": { sha: branch, kind: "branch" },
			"refs/tags/Stable": { sha: commit, kind: "tag" },
			HEAD: { sha: branch, kind: "other" },
		});
		expect(git).toHaveBeenCalledTimes(1);
		expect(git).toHaveBeenCalledWith(
			"git",
			expect.arrayContaining([
				"ls-remote",
				"https://github.com/Owner/Repo.git",
				"refs/tags/Stable",
				"refs/tags/Stable^{}",
				"refs/heads/Stable",
			]),
			expect.objectContaining({
				timeout: 5000,
				maxBuffer: 8192,
				killSignal: "SIGKILL",
			}),
		);
	});

	it("rejects invalid or abbreviated refs without making an unfiltered query", async () => {
		const resolver = new GitLsRemoteResolver();
		await resolver.resolveBatch("owner", "..", ["main"]);
		await resolver.resolveBatch("owner", "repo", [
			"",
			"a..b",
			"refs/unknown/a",
			"123abcd",
			"v*",
			"refs/pull/2/head",
			"pull/1/merge",
		]);
		expect(git).not.toHaveBeenCalled();
		expect(refCandidates("refs/pull/2/head", true)).toEqual([
			"refs/pull/2/head",
		]);
		expect(refCandidates("pull/1/merge", true)).toEqual(["refs/pull/1/merge"]);
	});

	it("splits by byte length and keeps bare refs, explicit namespaces and peeled tags consistent", async () => {
		const refs = Array.from(
			{ length: 80 },
			(_, i) => `version-${i}-${"é".repeat(90)}`,
		);
		let active = 0;
		let peak = 0;
		git.mockImplementation(async (_cmd, args) => {
			peak = Math.max(peak, ++active);
			await Promise.resolve();
			active--;
			return {
				stdout: args
					.slice(5)
					.map((name) => {
						const sha = name.endsWith("^{}")
							? commit
							: name.startsWith("refs/tags/")
								? tag
								: branch;
						return `${sha}\t${name}`;
					})
					.join("\n"),
			};
		});
		const results = await new GitLsRemoteResolver().resolveBatch(
			"org",
			"repo",
			[...refs, `refs/heads/${refs[0]}`, `refs/tags/${refs[0]}`],
		);
		expect(peak).toBe(1);
		expect(git.mock.calls.length).toBeGreaterThan(1);
		const seen = new Set<string>();
		for (const [, args] of git.mock.calls) {
			expect(Buffer.byteLength(args.join(" "))).toBeLessThan(24 * 1024);
			const patterns = args.slice(5);
			expect(patterns.length).toBeGreaterThan(0);
			for (const name of patterns) {
				expect(seen.has(name)).toBe(false);
				seen.add(name);
				if (!name.startsWith("refs/heads/")) continue;
				const ref = name.slice("refs/heads/".length);
				expect(patterns).toContain(`refs/tags/${ref}`);
				expect(patterns).toContain(`refs/tags/${ref}^{}`);
				expect(results.get(ref)).toEqual({ sha: commit, kind: "tag" });
			}
		}
		expect(results.size).toBe(refs.length + 2);
		expect(results.get(`refs/heads/${refs[0]}`)?.sha).toBe(branch);
		expect(results.get(`refs/tags/${refs[0]}`)?.sha).toBe(commit);
	});

	it("retains successful chunks and leaves oversized or failed requests for the API", async () => {
		const first = `first-${"x".repeat(5000)}`;
		const second = `next-${"x".repeat(5000)}`;
		const oversized = `huge-${"x".repeat(9000)}`;
		git
			.mockResolvedValueOnce({ stdout: `${commit}\trefs/tags/${first}^{}` })
			.mockRejectedValueOnce(new Error("Git unavailable"));
		const results = await new GitLsRemoteResolver().resolveBatch(
			"org",
			"repo",
			[oversized, first, second],
		);
		expect(git).toHaveBeenCalledTimes(2);
		expect(results).toEqual(new Map([[first, { sha: commit, kind: "tag" }]]));
		expect(git.mock.calls[0]?.[1]).toContain(`refs/tags/${first}`);
		expect(git.mock.calls[1]?.[1]).toContain(`refs/tags/${second}`);
	});

	it("scopes HTTPS auth to GitHub without tokens in argv, raw env variables or logs", async () => {
		const token = "sample-credential";
		const logger = new ConsoleLogger(true);
		const output = vi.spyOn(logger, "info").mockImplementation(() => {});
		vi.stubEnv("GIT_CONFIG_COUNT", "1");
		vi.stubEnv("GITHUB_TOKEN", token);
		vi.stubEnv("PINSHA_GITHUB_TOKEN", token);
		git.mockRejectedValueOnce(new Error(`Authentication error ${token}`));
		const resolver = new GitLsRemoteResolver({ githubToken: token, logger });
		expect(await resolver.resolveBatch("owner", "repo", ["missing"])).toEqual(
			new Map(),
		);
		const call = git.mock.calls[0];
		expect(call?.[1].join(" ")).not.toContain(token);
		expect(call?.[2].env).toMatchObject({
			GIT_CONFIG_COUNT: "3",
			GIT_CONFIG_KEY_2: "http.https://github.com/.extraheader",
			GIT_CONFIG_VALUE_2: `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`,
			GIT_ALLOW_PROTOCOL: "https",
			GIT_TERMINAL_PROMPT: "0",
		});
		expect(call?.[2].env.GITHUB_TOKEN).toBeUndefined();
		expect(call?.[2].env.PINSHA_GITHUB_TOKEN).toBeUndefined();
		expect(JSON.stringify(output.mock.calls)).not.toContain(token);
	});

	it("keeps SSH non-interactive and quotes paths with spaces and apostrophes", async () => {
		git.mockResolvedValueOnce({ stdout: "" });
		const resolver = new GitLsRemoteResolver({
			protocol: "ssh",
			sshKeyPath: "/private/person's key",
			knownHostsPath: "/etc/known hosts",
		});
		await resolver.resolveBatch("owner", "repo", ["main"]);
		expect(git.mock.calls[0]?.[1]).toContain("git@github.com:owner/repo.git");
		expect(git.mock.calls[0]?.[2].env.GIT_SSH_COMMAND).toBe(
			"ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -i '/private/person'\\''s key' -o UserKnownHostsFile='/etc/known hosts'",
		);
	});

	it("warns about explicit verification overrides", async () => {
		git.mockResolvedValue({ stdout: "" });
		const logger = new ConsoleLogger();
		const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
		await new GitLsRemoteResolver({
			unsafeAllowInsecureSSL: true,
			logger,
		}).resolveBatch("owner", "repo", ["main"]);
		await new GitLsRemoteResolver({
			protocol: "ssh",
			unsafeAllowInsecureSSH: true,
			logger,
		}).resolveBatch("owner", "repo", ["main"]);
		expect(git.mock.calls[0]?.[2].env.GIT_SSL_NO_VERIFY).toBe("1");
		expect(git.mock.calls[1]?.[2].env.GIT_SSH_COMMAND).toContain(
			"StrictHostKeyChecking=no",
		);
		expect(warn).toHaveBeenCalledTimes(2);
	});
});
