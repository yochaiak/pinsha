import { afterEach, describe, expect, it, vi } from "vitest";
import { Resolver } from "../resolvers/resolver-interface.js";
import { GitLsRemoteResolver } from "../utils/git-resolver.js";
import { ActionPinner } from "./pinner.js";

const first = "a".repeat(40);
const second = "b".repeat(40);
const third = "c".repeat(40);
const mixed = `jobs:
  job:
    steps:
      - uses: 'Org/Tools/run@Next' # one
      - uses: org/tools/deploy@next
      - uses: ORG/TOOLS/run@Next
  reusable:
    uses: org/tools/.github/workflows/check.yml@refs/heads/Next
`;

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

describe("pinning a workflow", () => {
	it("shares lookups across subpaths and files, preserving case-sensitive ref names", async () => {
		const git = vi
			.spyOn(GitLsRemoteResolver.prototype, "resolveBatch")
			.mockResolvedValue(
				new Map([
					["Next", { sha: first }],
					["next", { sha: second }],
					["refs/heads/Next", { sha: third }],
				]),
			);
		const pinner = new ActionPinner();
		const preview = await pinner.pinActions(mixed, undefined, true);
		expect(preview.updatedContent).toBe(mixed);
		expect(
			preview.actionsPinned.map((action) => [action.line, action.sha]),
		).toEqual([
			[4, first],
			[5, second],
			[6, first],
			[8, third],
		]);
		const result = await pinner.pinActions(
			mixed,
			undefined,
			false,
			"next-file.yml",
		);
		expect(git).toHaveBeenCalledExactlyOnceWith("Org", "Tools", [
			"Next",
			"next",
			"refs/heads/Next",
		]);
		expect(result.updatedContent).toBe(
			mixed
				.replaceAll("@Next", `@${first}`)
				.replace("@next", `@${second}`)
				.replace("@refs/heads/Next", `@${third}`),
		);
		pinner.destroy();
	});

	it("limits concurrent repository lookups and never shares commits across owners", async () => {
		const commits = new Map([
			["one", first],
			["two", second],
			["three", third],
		]);
		const workflow = `jobs:
  job:
    steps:
      - uses: one/tool@main
      - uses: two/tool@main
      - uses: three/tool@main
`;
		let running = 0;
		let peak = 0;
		vi.spyOn(GitLsRemoteResolver.prototype, "resolveBatch").mockImplementation(
			async (owner) => {
				peak = Math.max(peak, ++running);
				await Promise.resolve();
				running--;
				return new Map([["main", { sha: commits.get(owner) ?? "" }]]);
			},
		);
		const result = await new ActionPinner(undefined, {
			maxConcurrency: 2,
		}).pinActions(workflow);
		expect(peak).toBe(2);
		expect(result.actionsPinned.map((action) => action.sha)).toEqual([
			first,
			second,
			third,
		]);
	});

	it("rejects short SHAs without looking them up", async () => {
		const lookup = vi
			.spyOn(Resolver.prototype, "resolveBatch")
			.mockResolvedValue(new Map());
		const file = "jobs: {build: {steps: [{uses: owner/repo@abcdef1}]}}";
		const result = await new ActionPinner().pinActions(file);
		expect(result.success).toBe(false);
		expect(result.updatedContent).toBe(file);
		expect(result.actionsFailed[0]?.error).toContain("Short SHA");
		expect(lookup).not.toHaveBeenCalled();
	});

	it("rejects malformed or changed workflows before resolution", async () => {
		const lookup = vi
			.spyOn(Resolver.prototype, "resolveBatch")
			.mockResolvedValue(new Map());
		const pinner = new ActionPinner();
		await expect(pinner.pinActions("jobs: [")).rejects.toThrow(
			"Cannot parse workflow",
		);
		await expect(pinner.pinActions(mixed, [])).rejects.toThrow(
			"changed during pinning",
		);
		await expect(
			new ActionPinner(undefined, { maxConcurrency: 0 }).pinActions(mixed),
		).rejects.toThrow("positive integer");
		expect(lookup).not.toHaveBeenCalled();
	});

	it("validates against the base repository even under a test environment", async () => {
		vi.stubEnv("NODE_ENV", "test");
		vi.stubEnv("PINSHA_SKIP_SHA_VALIDATION", "true");
		const lookup = vi
			.spyOn(Resolver.prototype, "validateSha")
			.mockResolvedValue({ code: "access_denied" });
		const action = {
			uses: `owner/repo/sub@${first}`,
			owner: "owner",
			repo: "repo/sub",
			ref: "",
			version: "",
			raw: "",
			line: 1,
			column: 1,
		};
		const pinner = new ActionPinner();
		expect(await pinner.validatePinnedAction(action)).toEqual({
			code: "unresolved_ref",
		});
		expect(
			await pinner.validatePinnedAction({ ...action, sha: first }),
		).toEqual({ code: "access_denied" });
		expect(lookup).toHaveBeenCalledExactlyOnceWith("owner", "repo", first);
	});
});
