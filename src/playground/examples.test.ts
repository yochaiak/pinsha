import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { scanText } from "./scan.js";
import { getPackageVersion } from "../utils/version.js";

describe("published examples", () => {
	it.each(["README.md", "docs/guide.md"])(
		"keeps the CI example in %s fully pinned",
		async (path) => {
			const source = await readFile(path, "utf8");
			const workflows = [...source.matchAll(/```yaml\n([\s\S]*?)\n```/g)]
				.map((match) => match[1] ?? "")
				.filter((s) => parse(s).jobs);
			expect(workflows).toHaveLength(1);
			for (const workflow of workflows) {
				expect(scanText(workflow)).toMatchObject({
					errors: [],
					pinned: 2,
					unpinned: 0,
				});
			}
		},
	);
	it("uses the scoped package and matching version in all quick starts", async () => {
		const version = await getPackageVersion();
		const archive = `https://github.com/yochaiak/pinsha/releases/download/v${version}/yochaiak-pinsha-${version}.tgz`;
		for (const file of [
			"README.md",
			"docs/guide.md",
			"site/index.html",
			`docs/releases/v${version}.md`,
		]) {
			expect(await readFile(file, "utf8")).toContain(
				`npm install -D "@yochaiak/pinsha@${version}"`,
			);
		}
		for (const file of ["docs/guide.md", `docs/releases/v${version}.md`]) {
			expect(await readFile(file, "utf8")).toContain(
				`npm install -D ${archive}`,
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
