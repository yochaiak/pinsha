import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WorkflowScanner } from "../core/scanner.js";

const workflow =
	"jobs: {ci: {steps: [{uses: acme/tool@v1}, {uses: other/job@main}]}}\n";
describe("workflow discovery", () => {
	let root: string;
	beforeEach(async () => {
		root = await mkdtemp(join(process.cwd(), ".pinsha-discovery-"));
	});
	afterEach(async () => {
		await rm(root, { recursive: true, force: true });
	});

	it("orders results across nested files consistently and applies globs relative to the supplied directory", async () => {
		for (const dir of ["nested", "node_modules", ".hidden"]) {
			await mkdir(join(root, dir));
			await writeFile(join(root, dir, "ci.yaml"), workflow);
		}
		await writeFile(join(root, "nested", "draft.yml"), workflow);
		await writeFile(join(root, "README.md"), workflow);
		await writeFile(join(root, "build.YML"), workflow);
		const scanner = new WorkflowScanner(root, ["**/draft.yml"], {
			maxConcurrency: 2,
			includeOnlyActions: ["acme/*"],
		});
		const files = await scanner.scanWorkflows();
		expect(files.map((item) => item.file)).toEqual([
			join(root, "build.YML"),
			join(root, "nested", "ci.yaml"),
		]);
		for (const result of files) {
			expect(result.unpinnedCount).toBe(1);
			expect(result.actions.map((action) => action.uses)).toEqual([
				"acme/tool@v1",
			]);
		}

		// Reusing a scanner after a source change must not return cached output.
		await writeFile(join(root, "build.YML"), "jobs: {}\n");
		expect((await scanner.scanWorkflows())[0]?.actions).toHaveLength(0);
	});

	it("discovers workflows and composite actions under .github when scanning a project root", async () => {
		const manifests = [
			".github/workflows/ci.yml",
			"packages/demo/.github/actions/build/action.yaml",
		];
		for (const file of [
			...manifests,
			".git/private.yml",
			".hidden/.github/workflows/ci.yml",
			"node_modules/.github/workflows/ci.yml",
		]) {
			const path = join(root, file);
			await mkdir(dirname(path), { recursive: true });
			await writeFile(
				path,
				file.endsWith("action.yaml")
					? "runs: {using: composite, steps: [{uses: acme/build@v1}]}\n"
					: workflow,
			);
		}
		const found = await new WorkflowScanner(root).scanWorkflows();
		expect(found.map((item) => item.file)).toEqual(
			manifests.map((file) => join(root, file)),
		);
		expect(found.map((item) => item.unpinnedCount)).toEqual([2, 1]);
		const filtered = await new WorkflowScanner(root, [
			"**/.github/actions/**",
		]).scanWorkflows();
		expect(filtered.map((item) => item.file)).toEqual([
			join(root, ".github/workflows/ci.yml"),
		]);
	});

	it("reports syntax positions without echoing adjacent source into logs", async () => {
		await writeFile(
			join(root, "bad.yml"),
			"env: {token: hidden-value}\njobs: [",
		);
		const [file] = await new WorkflowScanner(root).scanWorkflows();
		expect(file?.parseErrors?.[0]).toMatch(/line 2, column/);
		expect(file?.parseErrors?.[0]).not.toContain("hidden-value");
	});

	it("returns a path-specific error for a missing directory", async () => {
		await expect(
			new WorkflowScanner(join(root, "missing")).scanWorkflows(),
		).rejects.toThrow(/Workflow directory not found: .*missing/);
	});

	it.skipIf(process.platform === "win32")(
		"refuses YAML symlinks before following their targets",
		async () => {
			await symlink(join(root, "missing"), join(root, "ci.yml"));
			await expect(new WorkflowScanner(root).scanWorkflows()).rejects.toThrow(
				/symbolic link/,
			);
			expect(
				await new WorkflowScanner(root, ["ci.yml"]).scanWorkflows(),
			).toEqual([]);
		},
	);

	it.skipIf(process.platform === "win32")(
		"rejects symlinks replacing the workflow directory or an ancestor in the checkout",
		async () => {
			await mkdir(join(root, "target", "workflows"), { recursive: true });
			await symlink(join(root, "target"), join(root, ".github"), "dir");
			for (const entry of [".github", ".github/workflows"]) {
				await expect(
					new WorkflowScanner(join(root, entry)).scanWorkflows(),
				).rejects.toThrow(/symbolic link/);
			}
		},
	);
});
