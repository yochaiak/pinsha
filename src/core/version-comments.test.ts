import { afterEach, describe, expect, it, vi } from "vitest";
import { Resolver } from "../resolvers/resolver-interface.js";
import type { ResolvedRef } from "../types/index.js";
import { ActionPinner } from "./pinner.js";

const sha = "a".repeat(40);
const header = "jobs:\n  build:\n    steps:\n";
const options = { annotateVersion: true };

function resolveAs(kind: ResolvedRef["kind"]) {
	return vi
		.spyOn(Resolver.prototype, "resolveBatch")
		.mockImplementation(
			async (_owner, _repo, refs) =>
				new Map(refs.map((ref) => [ref, { sha, ...(kind && { kind }) }])),
		);
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("opt-in version comments", () => {
	it("preserves the default, then appends exact tags outside quotes and remains idempotent", async () => {
		const lookup = resolveAs("tag");
		const file = `\uFEFF${header}      - uses: 'org/tools/sub@v1.2.3'
      - uses: "org/tools@0.20.3-rc.1+build.02"
      - name: Also use that tag
        uses: org/tools@v1.2.3
  publish:
    uses: org/tools/.github/workflows/check.yml@refs/tags/1.0.0`.replaceAll(
			"\n",
			"\r\n",
		);
		const plain = await new ActionPinner().pinActions(file);
		expect(plain.updatedContent).toBe(file.replace(/@[^'"\r\n]+/g, `@${sha}`));
		expect(plain.actionsPinned.every((item) => !item.versionComment)).toBe(
			true,
		);

		const pinner = new ActionPinner(undefined, options);
		const preview = await pinner.pinActions(file, undefined, true);
		expect(preview.updatedContent).toBe(file);
		expect(preview.actionsPinned.map((a) => a.versionComment)).toEqual([
			{ tag: "v1.2.3" },
			{ tag: "0.20.3-rc.1+build.02" },
			{ tag: "v1.2.3" },
			{ tag: "1.0.0" },
		]);
		const first = await pinner.pinActions(file);
		expect(first.updatedContent).toBe(
			`\uFEFF${header}      - uses: 'org/tools/sub@${sha}' # v1.2.3
      - uses: "org/tools@${sha}" # 0.20.3-rc.1+build.02
      - name: Also use that tag
        uses: org/tools@${sha} # v1.2.3
  publish:
    uses: org/tools/.github/workflows/check.yml@${sha} # 1.0.0`.replaceAll(
				"\n",
				"\r\n",
			),
		);
		expect(first.actionsPinned).toEqual(preview.actionsPinned);
		lookup.mockClear();
		const second = await pinner.pinActions(first.updatedContent);
		expect(second.updatedContent).toEqual(first.updatedContent);
		expect(second.actionsPinned).toHaveLength(0);
		expect(lookup).not.toHaveBeenCalled();
	});

	it("preserves existing comments and skips ambiguous YAML forms without losing safe pins", async () => {
		resolveAs("tag");
		const file = `runs:
  using: composite
  steps:
    - uses: org/tools@v1.2.3  # keep this
    - uses: 'org/tools@v1.2.3' #
    - uses: &useTool org/tools@v1.2.3
    - uses: *useTool
    - {uses: org/tools@v1.2.3, with: {key: value}}
    - {
        uses: org/tools@v1.2.3
      }
    - uses: >-
        org/tools@v1.2.3
    - uses: |-
        org/tools@v1.2.3
    - uses:
        org/tools@v1.2.3
    - uses: ' org/tools@v1.2.3 '
    - uses: !!str org/tools@v1.2.3
`;
		const pinner = new ActionPinner(undefined, options);
		const result = await pinner.pinActions(file);
		expect(result.success).toBe(true);
		expect(result.updatedContent).toEqual(
			file.replaceAll("@v1.2.3", `@${sha}`),
		);
		expect(result.actionsPinned.map((item) => item.versionComment)).toEqual([
			...Array(2).fill({ skipped: "Existing comment." }),
			{ skipped: "Anchored YAML value." },
			...Array(2).fill({ skipped: "Flow-style YAML." }),
			...Array(2).fill({ skipped: "Block scalar." }),
			...Array(3).fill({ skipped: "Ambiguous or multiline YAML value." }),
		]);
		const again = await pinner.pinActions(result.updatedContent);
		expect(again.updatedContent).toBe(result.updatedContent);
	});

	it.each(["branch", "other", undefined] as const)(
		"requires verified tag provenance even for a version-shaped %s ref",
		async (kind) => {
			resolveAs(kind);
			const file = `${header}      - uses: org/tools@v1.2.3`;
			const result = await new ActionPinner(undefined, options).pinActions(
				file,
			);
			expect(result.updatedContent).toBe(file.replace("v1.2.3", sha));
			expect(result.actionsPinned[0]?.versionComment).toEqual({
				skipped:
					kind === "branch" ? "Resolved to a branch." : "No verified tag.",
			});
		},
	);

	it("never guesses versions from partial, moving, prefixed or malformed tags", async () => {
		resolveAs("tag");
		const tags = [
			"v1",
			"v1.2",
			"1.2",
			"stable",
			"release/v1.2.3",
			"v01.2.3",
			"1.02.3",
			"1.2.03",
			"v1.2.3-alpha.01",
			"v1.2.3+build_2",
			"v1.2.3-",
		];
		const source = (refs: string[]) =>
			header + refs.map((ref) => `      - uses: org/tools@${ref}\n`).join("");
		const result = await new ActionPinner(undefined, options).pinActions(
			source(tags),
		);
		expect(result.updatedContent).toBe(source(tags.map(() => sha)));
		expect(result.actionsPinned.map((item) => item.versionComment)).toEqual(
			tags.map(() => ({ skipped: "Tag is not an exact SemVer release." })),
		);
	});
});
