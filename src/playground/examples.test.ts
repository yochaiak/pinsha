import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { scanText } from "./scan.js";
import { getPackageVersion } from "../utils/version.js";

describe("published examples", () => {
	it.each(["README.md", "docs/guide.md"])(
		"checks the workflow examples in %s for literal pins",
		async (path) => {
			const source = await readFile(path, "utf8");
			const workflows = [...source.matchAll(/```yaml\n([\s\S]*?)\n```/g)]
				.map((match) => match[1] ?? "")
				.filter((s) => parse(s).jobs);
			expect(workflows.length).toBeGreaterThan(0);
			for (const workflow of workflows) {
				expect(scanText(workflow)).toMatchObject({
					errors: [],
					unpinned: 0,
				});
			}
		},
	);
	it("demonstrates a local reusable workflow and a Dependabot update entry", async () => {
		const source = await readFile("docs/guide.md", "utf8");
		const recipes = [...source.matchAll(/```yaml\n([\s\S]*?)\n```/g)].map(
			(match) => parse(match[1] ?? ""),
		);
		expect(recipes).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					jobs: { verify: { uses: "./.github/workflows/verify.yml" } },
				}),
				expect.objectContaining({
					on: "workflow_call",
				}),
				{
					version: 2,
					updates: [
						{
							"package-ecosystem": "github-actions",
							directory: "/",
							schedule: { interval: "weekly" },
						},
					],
				},
			]),
		);
	});
	it("uses the matching GitHub archive in every quick start", async () => {
		const version = await getPackageVersion();
		const archive = `https://github.com/yochaiak/pinsha/releases/download/v${version}/yochaiak-pinsha-${version}.tgz`;
		for (const file of [
			"README.md",
			"docs/guide.md",
			"site/index.html",
			`docs/releases/v${version}.md`,
		]) {
			expect(await readFile(file, "utf8")).toContain(
				`npm install -D ${archive}`,
			);
		}
		for (const file of [
			"README.md",
			"docs/guide.md",
			`docs/releases/v${version}.md`,
		]) {
			expect(await readFile(file, "utf8")).toContain(
				`npm install -D "@yochaiak/pinsha@${version}"`,
			);
		}
	});
	it("scans the exact example visitors see in the playground", async () => {
		const home = await readFile("site/index.html", "utf8");
		const example =
			home.match(/<textarea[^>]*>([\s\S]*?)<\/textarea>/)?.[1] ?? "";
		expect(scanText(example)).toMatchObject({
			errors: [],
			pinned: 1,
			unpinned: 1,
			skipped: 1,
		});
	});
});
