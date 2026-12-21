import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { patchPath, workflowPatch } from "./workflow-patch.js";

describe("Git workflow patches", () => {
	it("groups adjacent edits, preserving context, mixed line endings and a final unterminated line", () => {
		const path = join(process.cwd(), "my workflows", "部署.yml");
		const before = "\uFEFF# before\r\nfirst\nsecond\r\n# after";
		const after = before.replace("first", "FIRST").replace("second", "SECOND");
		expect(workflowPatch(path, before, after)).toBe(
			'diff --git "a/my workflows/部署.yml" "b/my workflows/部署.yml"\n' +
				'--- "a/my workflows/部署.yml"\n' +
				'+++ "b/my workflows/部署.yml"\n' +
				"@@ -1,4 +1,4 @@\n" +
				" \uFEFF# before\r\n-first\n-second\r\n+FIRST\n+SECOND\r\n # after\n" +
				"\\ No newline at end of file\n",
		);
	});

	it("uses two no-newline markers when replacing the last line without a newline", () => {
		expect(workflowPatch("ci.yml", "first", "FIRST")).toBe(
			"diff --git a/ci.yml b/ci.yml\n--- a/ci.yml\n+++ b/ci.yml\n@@ -1,1 +1,1 @@\n" +
				"-first\n\\ No newline at end of file\n+FIRST\n\\ No newline at end of file\n",
		);
	});

	it("joins touching contexts and skips distant unchanged lines", () => {
		const before =
			"first\n" +
			"x\n".repeat(6) +
			"second\n" +
			"x\n".repeat(3) +
			"outside both hunks\n" +
			"x\n".repeat(3) +
			"third\n";
		const after = before.replace(/first|second|third/g, "replacement");
		const patch = workflowPatch("ci.yml", before, after);
		expect(patch.match(/^@@ .*$/gm)).toEqual([
			"@@ -1,11 +1,11 @@",
			"@@ -13,4 +13,4 @@",
		]);
		expect(patch).not.toContain("outside both hunks");
		expect(patch).not.toContain("No newline");
		expect(workflowPatch("ci.yml", before, before)).toBe("");
	});

	it("refuses paths that could escape the worktree or alter patch headers", () => {
		expect(() => patchPath("../ci.yml")).toThrow(/current directory/);
		for (const file of [
			".git/config.yml",
			"sub/.GiT/data.yml",
			"build\nfile.yml",
			"build\tfile.yml",
		]) {
			expect(() => patchPath(file)).toThrow(/Unsafe/);
		}
		if (process.platform !== "win32") {
			expect(() => patchPath("..\\ci.yml")).toThrow(/Unsafe/);
			expect(workflowPatch('a"b.yml', "a\n", "b\n")).toContain(
				'--- "a/a\\"b.yml"',
			);
		}
	});

	it("rejects unexpected multiline edits", () => {
		expect(() => workflowPatch("ci.yml", "a", "a\nb")).toThrow(
			/line structure/,
		);
		expect(() => workflowPatch("ci.yml", "a\n", "a\nb")).toThrow(
			/line structure/,
		);
	});
});
