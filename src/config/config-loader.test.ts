import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getEnvOptions, mergeOptions } from "../utils/options.js";
import { sanitizeError, sanitizeOptions } from "../utils/sanitize.js";
import { loadOptions } from "./config-loader.js";

describe("configuration", () => {
	afterEach(() => vi.unstubAllEnvs());
	it("reads supported environment values without discarding explicit false", () => {
		expect(
			getEnvOptions({
				GITHUB_TOKEN: "fallback",
				PINSHA_GITHUB_TOKEN: "preferred",
				PINSHA_WORKFLOWS_PATH: "jobs",
				PINSHA_OUTPUT_FORMAT: "json",
				PINSHA_GIT_PROTOCOL: "ssh",
				PINSHA_SSH_KEY_PATH: "key",
				PINSHA_KNOWN_HOSTS_PATH: "hosts",
				PINSHA_MAX_CONCURRENCY: "2",
				PINSHA_INCLUDE_PR_REFS: "true",
				PINSHA_NO_GIT_RESOLVER: "false",
				PINSHA_STRICT_MODE: "false",
				PINSHA_VERBOSE: "true",
				PINSHA_DRY_RUN: "true",
			}),
		).toEqual({
			githubToken: "preferred",
			workflowsPath: "jobs",
			outputFormat: "json",
			gitProtocol: "ssh",
			sshKeyPath: "key",
			knownHostsPath: "hosts",
			maxConcurrency: 2,
			includePRRefs: true,
			useGitResolverFirst: true,
			strictMode: false,
			verbose: true,
			dryRun: true,
		});
		expect(getEnvOptions({ GITHUB_TOKEN: "only" })).toEqual({
			githubToken: "only",
		});
		expect(getEnvOptions({})).toEqual({});
		expect(() => getEnvOptions({ PINSHA_DRY_RUN: "yes" })).toThrow(
			"must be true or false",
		);
	});
	it("overrides config and environment in order, replacing filter arrays", () => {
		expect(
			mergeOptions(
				{ includeOnlyActions: ["a/b"], verbose: true },
				{ includeOnlyActions: ["a/*"], verbose: false, strictMode: true },
				{ verbose: false, strictMode: false },
			),
		).toMatchObject({
			includeOnlyActions: ["a/b"],
			verbose: true,
			strictMode: false,
			outputFormat: "console",
		});
	});
	it.each([0, -1, 33, 1.2, Number.NaN, Infinity])(
		"rejects invalid parallelism %s",
		async (maxConcurrency) => {
			await expect(loadOptions(undefined, { maxConcurrency })).rejects.toThrow(
				"maxConcurrency",
			);
		},
	);
	it("rejects unknown and unsupported options", async () => {
		vi.stubEnv("PINSHA_OUTPUT_FORMAT", "html");
		await expect(loadOptions()).rejects.toThrow("outputFormat");
		await expect(loadOptions("pinsha.config.js")).rejects.toThrow(
			"config file",
		);
	});
	it("reports invalid files without echoing credentials", async () => {
		const dir = await mkdtemp(join(tmpdir(), "pinsha-"));
		try {
			for (const name of ["bad.json", "bad.yaml"]) {
				const file = join(dir, name);
				await writeFile(file, "[private-token");
				await expect(loadOptions(file)).rejects.toThrow(
					/^Cannot parse configuration file .*Check its syntax\.$/,
				);
			}
			const path = join(dir, "checks.yml");
			await writeFile(path, "unknownOption: true\n");
			await expect(loadOptions(path)).rejects.toThrow("unknownOption");
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
	it("redacts credentials and preserves non-sensitive diagnostics", () => {
		expect(sanitizeOptions({ githubToken: "test", protocol: "ssh" })).toEqual({
			githubToken: "<redacted>",
			protocol: "ssh",
		});
		expect(
			sanitizeError(
				new Error("Basic abc= ghp_123 github_pat_abc ?token=abcd&other=1"),
			),
		).toBe(
			"Basic <redacted> <github-token> <github-token> ?token=<redacted>&other=1",
		);
		expect(sanitizeError("Bearer abc")).toBe("Bearer <redacted>");
	});
});
