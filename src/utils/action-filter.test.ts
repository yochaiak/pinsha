import { describe, expect, it } from "vitest";
import { parseWorkflow } from "../ast/document-registry.js";
import { IRBuilder } from "../ast/ir-builder.js";
import { ScannerVisitor } from "../ast/visitor.js";
import type { GitHubAction } from "../types/index.js";
import {
	filterActions,
	getFilterReason,
	shouldFilterAction,
} from "./action-filter.js";

function action(
	owner: string,
	repo: string,
	kind: NonNullable<GitHubAction["kind"]> = "step",
): GitHubAction {
	const uses = `${owner}/${repo}@main`;
	return {
		uses,
		raw: uses,
		owner,
		repo,
		ref: "main",
		version: "",
		line: 1,
		column: 1,
		kind,
		refType: "branch",
	};
}

describe("repository filtering", () => {
	const checkout = action("Actions", "Checkout");
	const node = action("actions", "setup-node");
	const cache = action("actions", "cache");
	const deploy = action(
		"Acme",
		"Tool/.github/workflows/deploy.yml",
		"reusable-workflow",
	);
	const tasks = [checkout, node, cache, deploy];

	it("leaves an unfiltered list untouched", () => {
		expect(filterActions(tasks, {})).toBe(tasks);
		expect(
			filterActions(tasks, { includeOnlyActions: [], excludeActions: [] }),
		).toBe(tasks);
	});

	it("matches exact repository names case-insensitively and preserves order and repetitions", () => {
		const actions = [...tasks, checkout];
		expect(
			filterActions(actions, {
				includeOnlyActions: ["actions/CACHE", "actions/checkout"],
			}),
		).toEqual([checkout, cache, checkout]);
		expect(
			filterActions(tasks, {
				excludeActions: ["ACTIONS/checkout", "actions/setup-node"],
			}),
		).toEqual([cache, deploy]);
	});

	it("prioritizes exclusions over matching includes", () => {
		expect(
			filterActions(tasks, {
				includeOnlyActions: ["actions/*", "acme/tool"],
				excludeActions: ["*/CACHE", "actions/check*", "acme/*"],
			}),
		).toEqual([node]);
	});

	it("filters subdirectory actions and reusable workflows by containing repository", () => {
		const subpath = action("acme", "tool/subfolder/step");
		const steps = [subpath, deploy, checkout];
		expect(filterActions(steps, { includeOnlyActions: ["ACME/tool"] })).toEqual(
			[subpath, deploy],
		);
		expect(filterActions(steps, { excludeActions: ["*/tool"] })).toEqual([
			checkout,
		]);
		expect(getFilterReason(deploy, { excludeActions: ["acme/tool"] })).toBe(
			"Action Acme/Tool is excluded",
		);
	});

	it.each([
		["*", true],
		["*/*", true],
		["ACTIONS/*", true],
		["*/CHECKOUT", true],
		["*tio*s/c*ck*t", true],
		["act***ions/ch**out", true],
		["actions/check*out", true],
		["actions/check*checkout", false],
		["actions/check*ck*out", false],
		["*out*check*", false],
		["actions/checkout*", true],
		["actions/check", false],
		["ions/*", false],
		["*outx", false],
		["*check?ut", false],
		["actions/[c]heckout", false],
		["actions/.*", false],
		["act*missing*ut", false],
	])("uses * as the only wildcard in %s", (pattern, matches) => {
		const options = { includeOnlyActions: [pattern] };
		expect(shouldFilterAction(checkout, options)).toBe(!matches);
		expect(getFilterReason(checkout, options)).toBe(
			matches ? null : "Action Actions/Checkout not in include list",
		);
		expect(filterActions([checkout], options)).toHaveLength(matches ? 1 : 0);
	});

	it("does not backtrack through repeated overlapping wildcard segments", () => {
		const text = action("org", "a".repeat(1000));
		const pattern = `org/${"*a".repeat(500)}*b*`;
		expect(shouldFilterAction(text, { excludeActions: [pattern] })).toBe(false);
	});

	it.each([
		"local",
		"local-action",
		"local-reusable-workflow",
		"docker",
		"dynamic",
	] as const)(
		"keeps %s entries visible even when every repository is excluded",
		(kind) => {
			const entry = action("other", "repo", kind);
			const options = {
				excludeActions: ["*/*"],
				includeOnlyActions: ["actions/*"],
			};
			expect(filterActions([checkout, entry], options)).toEqual([entry]);
			expect(shouldFilterAction(entry, options)).toBe(false);
			expect(getFilterReason(entry, options)).toBeNull();
		},
	);

	it("keeps dynamic targets unpinned in strict scans even with matching exclusions and restrictive includes", () => {
		const content = `jobs:
  check:
    steps:
      - uses: org/tool@v2
      - uses: \${{ matrix.action }}
      - uses: org/tool@\${{ inputs.version }}
`;
		const { actions, errors } = new IRBuilder().build(parseWorkflow(content));
		expect(errors).toEqual([]);
		const selected = filterActions(actions, {
			includeOnlyActions: ["other/*"],
			excludeActions: ["*/*"],
		});
		expect(selected.map((item) => item.kind)).toEqual(["dynamic", "dynamic"]);
		expect(
			new ScannerVisitor({ filePath: "ci.yml", content, eol: "\n" }).visit(
				selected,
			),
		).toMatchObject({ pinned: 0, unpinned: 2 });
	});

	it("also recognizes dynamic metadata when a caller provides only the ref type", () => {
		expect(
			shouldFilterAction(
				{ ...checkout, refType: "dynamic" },
				{ excludeActions: ["*"] },
			),
		).toBe(false);
	});
});
