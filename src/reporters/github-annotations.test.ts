import { describe, expect, it } from "vitest";
import type { GitHubAction, ScanResult } from "../types/index.js";
import { escapeRunnerLog } from "../utils/format.js";
import { formatGitHubAnnotations } from "./github-annotations.js";

const ref: GitHubAction = {
	uses: "demo/task@v1",
	raw: "demo/task@v1",
	owner: "demo",
	repo: "task",
	ref: "",
	version: "v1",
	kind: "step",
	line: 8,
	column: 15,
};
const input: ScanResult = {
	file: "/repo/.github/workflows/ci.yml",
	actions: [ref],
	unpinnedCount: 1,
	pinnedCount: 0,
};

describe("GitHub Actions annotations", () => {
	it("normalizes Windows paths to checkout-relative POSIX paths", () => {
		const file = "C:\\work\\project\\my folder\\ci.yml";
		const [line] = formatGitHubAnnotations(
			[{ ...input, file }],
			false,
			"c:\\work\\project",
		);
		expect(line).toMatch(
			/^::warning file=my folder\/ci.yml,line=8,col=15::.*demo\/task@v1/,
		);
	});

	it("escapes properties and data independently without corrupting literal pipes", () => {
		const file = "/repo/one|two,three:100%\r\n.yml";
		const error = "a|b,c: %0A\r\n::warning::line two";
		const [line] = formatGitHubAnnotations(
			[{ ...input, file, actions: [], parseErrors: [error] }],
			false,
			"/repo",
		);
		expect(line).toBe(
			"::error file=one|two%2Cthree%3A100%25%0D%0A.yml::Pinsha — a|b,c: %250A%0D%0A::warning::line two",
		);
	});

	it("skips pinned, local, Docker and existing findings, and flags dynamic uses", () => {
		const known = { ...ref, baselineStatus: "existing" as const };
		const actions: GitHubAction[] = [
			{ ...ref, sha: "f".repeat(40) },
			{ ...ref, kind: "local-action" },
			{ ...ref, kind: "docker" },
			known,
			{ ...ref, kind: "dynamic", uses: `\${{ matrix.task }}` },
		];
		const lines = formatGitHubAnnotations(
			[{ ...input, actions }],
			true,
			"/repo",
		);
		expect(lines).toHaveLength(1);
		expect(lines[0]).toMatch(
			/^::error file=\.github\/workflows\/ci.yml,line=8,col=15::.*dynamic/,
		);
	});

	it("reports a file-level error when the parser has no reliable coordinates", () => {
		const lines = formatGitHubAnnotations(
			[{ ...input, actions: [], parseErrors: ["Expected a jobs mapping"] }],
			false,
			"/repo",
		);
		expect(lines).toEqual([
			"::error file=.github/workflows/ci.yml::Pinsha — Expected a jobs mapping",
		]);
	});

	it("uses the basename without misleading links or absolute paths outside the checkout", () => {
		const [line] = formatGitHubAnnotations([input], true, "/other");
		expect(line).toMatch(/^::error::.*ci.yml/);
		expect(line).not.toContain("/repo/");
	});

	it("prioritizes parse errors, caps the list and reports the full count", () => {
		const many = { ...input, actions: Array.from({ length: 12 }, () => ref) };
		const lines = formatGitHubAnnotations(
			[many, { ...input, actions: [], parseErrors: ["Bad YAML"] }],
			true,
			"/repo",
		);
		expect(lines).toHaveLength(11);
		expect(lines[0]).toContain("Bad YAML");
		expect(lines.filter((line) => line.startsWith("::error"))).toHaveLength(10);
		expect(lines.at(-1)).toMatch(/10 of 13.*remaining 3/);
	});

	it("bounds long messages and redacts token-like values", () => {
		const actions = [
			{ ...ref, uses: `demo/task@ghp_fake-token-${"x".repeat(1200)}` },
		];
		const [line] = formatGitHubAnnotations(
			[{ ...input, actions }],
			false,
			"/repo",
		);
		expect(line).not.toContain("ghp_fake");
		expect(line).toMatch(/…$/);
		expect(line?.length).toBeLessThan(650);
	});

	it("prevents incidental runner commands in normal logs while preserving JSON data", () => {
		const raw = "  ::notice::text\n   ::warning::more\nother ##[notice]message";
		const log = escapeRunnerLog(raw);
		expect(log).not.toMatch(/^\s*::|##\[/m);
		const json = escapeRunnerLog(JSON.stringify({ raw }, null, 2));
		expect(json).not.toContain("##[");
		expect(JSON.parse(json)).toEqual({ raw });
	});
});
