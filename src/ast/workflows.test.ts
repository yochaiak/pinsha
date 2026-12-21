import { describe, expect, it } from "vitest";
import { toGitHubAction } from "../core/scanner.js";
import { getResolutionKey } from "../utils/action-key.js";
import { DocumentRegistry, parseWorkflow } from "./document-registry.js";
import { EditPlanner } from "./edit-planner.js";
import { IRBuilder } from "./ir-builder.js";
import { applyEdits, PinPlanVisitor, ScannerVisitor } from "./visitor.js";

const sha = "a1".repeat(20);
const other = "c3".repeat(20);
const filePath = "ci.yml";
const build = (content: string) =>
	new IRBuilder().build(parseWorkflow(content));
const workflow = (value: string) =>
	`jobs:\n  ci:\n    steps:\n      - uses: ${value}\n`;

function plan(
	content: string,
	resolutions = new Map([["acme/tool@v1", { sha }]]),
) {
	const { actions, errors } = build(content);
	expect(errors).toEqual([]);
	return new PinPlanVisitor({
		filePath,
		content,
		eol: "\n",
		resolutions,
	}).visit(actions);
}

describe("workflow references", () => {
	it("indexes reusable workflows, step uses and composite actions, ignoring lookalikes", () => {
		const yaml = `name: "💫 uses: not/an-action@v1"
jobs:
  release:
    uses: Acme/Tool/.github/workflows/release.yml@Release
    with:
      uses: ignored/nested@v1
  local:
    uses: ./.github/workflows/deploy.yml
  ci:
    steps:
      - run: |
          echo "uses: ignored/script@v1"
      - USES: Acme/Tool/modules/render@main
      - uses: ./.github/actions/build
      - uses: $/tools/deploy
---
runs:
  using: composite
  steps:
    - uses: acme/tool@v1
`;
		const { actions, errors } = build(yaml);
		expect(errors).toEqual([]);
		const scan = actions.map(toGitHubAction);
		expect(scan.map((a) => a.kind)).toEqual([
			"reusable-workflow",
			"local-reusable-workflow",
			"step",
			"local-action",
			"local-action",
			"step",
		]);
		expect(scan[0]).toMatchObject({
			owner: "Acme",
			repo: "Tool/.github/workflows/release.yml",
			subpath: ".github/workflows/release.yml",
			baseRepo: "Acme/Tool",
			ref: "Release",
			line: 4,
			column: 11,
		});
		expect(scan[2]).toMatchObject({
			ref: "main",
			subpath: "modules/render",
			line: 13,
			column: 15,
		});
		expect(scan[5]).toMatchObject({ uses: "acme/tool@v1", line: 20 });
	});

	it("counts dynamic expressions and short SHAs as unpinned and excludes local and Docker references", () => {
		const digest = `sha256:${"d".repeat(64)}`;
		const content = `jobs:
  test:
    steps:
      - uses: acme/tool@${sha.toUpperCase()}
      - uses: acme/tool@abcDEF0
      - uses: \${{ matrix.action }}
      - uses: acme/tool@\${{ env.VERSION }}
      - uses: ./local
      - uses: docker://alpine:latest
      - uses: docker://registry.org:5000/tools/test:1@${digest}
`;
		const { actions, errors } = build(content);
		expect(errors).toEqual([]);
		expect(actions[0]?.sha).toBe(sha);
		expect(actions[1]).toMatchObject({ ref: "abcDEF0", pinnedBy: null });
		expect(actions[6]).toMatchObject({
			repo: "registry.org:5000/tools/test",
			version: "1",
			sha: digest,
			pinnedBy: "digest",
		});
		const stats = new ScannerVisitor({ filePath, content, eol: "\n" }).visit(
			actions,
		);
		expect(stats).toMatchObject({
			total: 4,
			pinned: 1,
			unpinned: 3,
			skipped: { local: 1, docker: 2 },
			byType: { dynamic: 2 },
		});
		const edits = plan(content);
		expect(edits.skipped.map((s) => s.reason)).toEqual([
			"already-pinned",
			"dynamic",
			"dynamic",
			"local",
			"docker",
			"docker",
		]);
		expect(edits.failed[0]?.error).toMatch(/Short SHA/);
		expect(edits.editPlanner.apply(content)).toBe(content);
	});

	it.each([
		"%YAML unrecognized",
		"jobs: [unterminated",
		"jobs: {ci: {uses: acme/tool@v1, uses: acme/tool@v2}}",
		"jobs: {ci: {USES: acme/tool@v1, uses: acme/tool@v2}}",
		"jobs: []",
		"jobs: {ci: false}",
		"jobs: {ci: {steps: {uses: acme/tool@v1}}}",
		"jobs: {ci: {steps: [null]}}",
		workflow(""),
		workflow("null"),
		workflow("[one, two]"),
		workflow("owner/repo"),
		workflow("owner/repo@"),
		workflow("owner/../unsafe@v1"),
		workflow("owner/repo/sub/../action@main"),
		workflow("https://example.org/org/repo@main"),
		workflow(`owner/repo@sha256:${"d".repeat(64)}`),
		workflow("*not_defined"),
	])("returns an explicit error for malformed input %s", (content) => {
		expect(build(content).errors.length).toBeGreaterThan(0);
	});
});

describe("source edits", () => {
	it.each([
		"acme/tool@v1   # keep the comment",
		"'acme/tool@v1' # keep single quotes",
		'"acme/tool@v1" # keep double quotes',
		'"  acme/tool@v1  "',
		">- # keep the header\n          acme/tool@v1",
		"|-\n          acme/tool@v1",
		"|\n          acme/tool@v1",
	])("preserves all surrounding text in %s", (value) => {
		const content = (
			`# 🔧 acme/tool@v1\n` +
			workflow(value) +
			"      - run: echo acme/tool@v1\n"
		).replaceAll("\n", "\r\n");
		const { editPlanner, pinned } = plan(content);
		expect(pinned).toHaveLength(1);
		const updated = applyEdits(content, editPlanner);
		expect(updated).toBe(
			content.replace(
				value.replaceAll("\n", "\r\n"),
				value.replaceAll("\n", "\r\n").replace("@v1", `@${sha}`),
			),
		);
		expect(plan(updated).pinned).toHaveLength(0);
	});

	it("leaves a UTF-8 BOM and missing final newline intact", () => {
		const content = "\ufeffjobs: {job: {steps: [{uses: acme/tool@v1}]}}";
		expect(plan(content).editPlanner.apply(content)).toBe(
			content.replace("@v1", `@${sha}`),
		);
	});

	it("distinguishes Git ref case and explicit namespaces while resolving subpaths against the base repository", () => {
		const content =
			'jobs: {ci: {steps: [{uses: "Acme/Tool/sub@v1"}, {uses: acme/tool@V1}, {uses: acme/tool@refs/heads/v1}, {uses: acme/tool@refs/tags/v1}]}}';
		const resolutions = new Map([
			["acme/tool@v1", { sha }],
			["acme/tool@V1", { sha: other }],
			["acme/tool@refs/heads/v1", { sha: other }],
			["acme/tool@refs/tags/v1", { sha }],
		]);
		expect(getResolutionKey("Acme", "Tool/sub", "V1")).toBe("acme/tool@V1");
		const { editPlanner } = plan(content, resolutions);
		expect(editPlanner.apply(content)).toBe(
			content
				.replace("@v1", `@${sha}`)
				.replace("@V1", `@${other}`)
				.replace("@refs/heads/v1", `@${other}`)
				.replace("@refs/tags/v1", `@${sha}`),
		);
	});

	it("edits scalar and step anchors once and never mixes aliases across documents", () => {
		const part = `jobs:
  test:
    steps:
      - &shared
        uses: &action "acme/tool@v1"
      - *shared
      - uses: *action
`;
		const content = `${part}---\n${part}`;
		const { editPlanner, statistics, failed } = plan(content);
		expect(failed).toEqual([]);
		expect(statistics).toMatchObject({ planned: 2, aliasesSkipped: 2 });
		expect(editPlanner.apply(content)).toBe(
			content.replaceAll("@v1", `@${sha}`),
		);
		expect(
			build(`env: &v acme/tool@v1\n---\n${workflow("*v")}`).errors[0],
		).toMatch(/Unresolved YAML alias/);
	});

	it("indexes aliased keys and case-insensitive composite manifests", () => {
		const content = `name: &key uses
runs:
  using: Composite
  steps:
    - *key : acme/tool@v1
`;
		expect(plan(content).editPlanner.apply(content)).toBe(
			content.replace("@v1", `@${sha}`),
		);
	});

	it("reports aliases pointing outside uses without mutating arbitrary environment variables", () => {
		const content = `env:\n  TOOL: &action acme/tool@v1\n${workflow("*action")}`;
		const { editPlanner, failed } = plan(content);
		expect(failed[0]?.error).toMatch(/anchor/);
		expect(editPlanner.apply(content)).toBe(content);
	});

	it("does not change anchors shared by a step and an unrelated input", () => {
		const content = `${workflow("&tool acme/tool@v1")}        with:\n          label: *tool\n`;
		const { editPlanner, failed } = plan(content);
		expect(failed[0]?.error).toMatch(/anchor/);
		expect(editPlanner.apply(content)).toBe(content);
	});

	it("refuses escaped scalars whose source cannot be matched exactly", () => {
		const content = workflow('"acme/tool@\\x761"');
		const { editPlanner, failed } = plan(content);
		expect(failed[0]?.error).toMatch(/safely edit/);
		expect(editPlanner.apply(content)).toBe(content);
	});

	it.each(["", "abc1234", "f".repeat(39), "g".repeat(40), "a".repeat(41)])(
		"rejects invalid resolver output %s",
		(invalid) => {
			const content = workflow("acme/tool@v1");
			const edits = plan(
				content,
				new Map([["acme/tool@v1", { sha: invalid }]]),
			);
			expect(edits.failed).toHaveLength(1);
			expect(edits.editPlanner.apply(content)).toBe(content);
		},
	);

	it("preserves line numbers and every source span in a large workflow", () => {
		const n = 1000;
		const content = `jobs:\n  test:\n    steps:\n${"      - uses: acme/tool@v1\n".repeat(n)}`;
		const { editPlanner, pinned } = plan(content);
		expect(pinned).toHaveLength(n);
		expect(pinned.at(-1)?.line).toBe(n + 3);
		expect(editPlanner.apply(content)).toBe(
			content.replaceAll("@v1", `@${sha}`),
		);
	});
});

describe("edit and document boundaries", () => {
	it("sorts edits, rejects cross-document overlaps and invalid offsets, and supports reuse", () => {
		const planner = new EditPlanner();
		const add = (start: number, end: number, docIndex = 0) =>
			planner.addEdit({ range: { start, end }, replacement: "X", docIndex });
		add(2, 3);
		add(0, 1);
		expect(planner.apply("abc")).toBe("XbX");
		add(0, 2, 1);
		expect(() => planner.validate()).toThrow(/Overlapping/);
		planner.clear();
		add(-1, 2);
		expect(() => planner.apply("abc")).toThrow(/Invalid edit/);
		planner.clear();
		add(0, 4);
		expect(() => planner.apply("abc")).toThrow(/Invalid edit/);
	});

	it("reuses identical text and invalidates a cache entry on change", () => {
		const registry = new DocumentRegistry();
		const first = registry.load(filePath, "name: old");
		expect(registry.load(filePath, "name: old")).toBe(first);
		expect(registry.load(filePath, "name: new")).not.toBe(first);
		registry.clear();
		expect(registry.load(filePath, "name: old")).not.toBe(first);
	});
});
