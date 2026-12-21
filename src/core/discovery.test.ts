import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RepositoryDiscovery } from "./discovery.js";

vi.mock("node:fs/promises", { spy: true });

describe("repository discovery", () => {
	let temp: string;
	let root: string;
	let discovery: RepositoryDiscovery;

	async function put(path: string) {
		const file = join(root, path);
		await fs.mkdir(dirname(file), { recursive: true });
		await fs.writeFile(file, "name: fixture\n");
	}

	beforeEach(async () => {
		temp = await fs.mkdtemp(join(tmpdir(), "pinsha-discovery-"));
		root = join(temp, "test checkout");
		await fs.mkdir(root);
		discovery = new RepositoryDiscovery([], root);
	});

	afterEach(async () => {
		vi.restoreAllMocks();
		await fs.rm(temp, { recursive: true, force: true });
	});

	it("sorts selected files once, limiting manifest discovery to action.yml and action.yaml", async () => {
		const selected = [
			".github/actions/.setup/action.yaml",
			".github/actions/outer/inner/action.yml",
			".github/workflows/build.yml",
			".github/workflows/sub/check.yaml",
			"action.yaml",
			"action.yml",
			"tools/setup ext/action.yml",
		];
		const unrelated = [
			".github/actions/config.yaml",
			".github/actions/outer/LICENSE",
			".github/actions/node_modules/lib/action.yml",
			".github/actions/.git/action.yml",
			".github/workflows/.internal/example.yml",
			".github/workflows/notes.md",
			".github/dependabot.yml",
			"etc/config.yml",
			"tools/other/action.yml",
		];
		await Promise.all([...unrelated, ...selected].map(put));
		const extras = [
			"./tools/setup ext/action.yml",
			".github/actions/outer/inner/action.yml",
			"./action.yaml",
			"tools//setup ext/action.yml",
		];
		expect(await discovery.files(extras)).toEqual(selected);
		expect(await discovery.files(extras.reverse())).toEqual(selected);
	});

	it("handles absent optional directories in workflow-only and action-only checkouts", async () => {
		expect(await discovery.files()).toEqual([]);
		await put("action.yml");
		expect(await discovery.files()).toEqual(["action.yml"]);
		await fs.unlink(join(root, "action.yml"));
		await put(".github/workflows/ci.yml");
		expect(await discovery.files()).toEqual([".github/workflows/ci.yml"]);
	});

	it("selects only exact workflow and manifest paths without walking adjacent directories", async () => {
		const expected = [
			".github/workflows/action.yml",
			".github/workflows/sub/CI.yaml",
			"action.yaml",
			"tools/build job/action.yml",
		];
		await Promise.all(
			[
				...expected,
				".github/workflows/other.yml",
				".github/actions/task/action.yml",
				"action.yml",
			].map(put),
		);
		const requested = [
			...[...expected].reverse(),
			"./action.yaml",
			".github//workflows/./action.yml",
			join("tools", "build job", "action.yml"),
		];
		vi.mocked(fs.readdir).mockClear();
		expect(await discovery.selectedFiles(requested)).toEqual(expected);
		expect(fs.readdir).not.toHaveBeenCalled();
	});

	it("fails the entire selection for ignored, missing, mis-cased or unsupported files", async () => {
		const workflow = ".github/workflows/ci.yml";
		const action = "Tools/action.yml";
		await Promise.all([workflow, action, ".github/dependabot.yml"].map(put));
		const ignored = new RepositoryDiscovery(["ci.yml", "Tools/**"], root);
		for (const file of [workflow, action])
			await expect(ignored.selectedFiles([file])).rejects.toThrow(
				/ignored by ignoreFiles/,
			);
		for (const file of ["missing/action.yml", "tools/action.yml"])
			await expect(discovery.selectedFiles([workflow, file])).rejects.toThrow(
				/file not found.*exact case/,
			);
		await expect(discovery.selectedFiles([])).rejects.toThrow(/at least one/);
		for (const file of [
			".github/dependabot.yml",
			".github/workflows-backup/ci.yml",
			".github/workflows/notes.txt",
			"Tools/action.yaml/",
			"Tools/action.yml/.",
			"Tools/Action.yml",
		])
			await expect(discovery.selectedFiles([workflow, file])).rejects.toThrow(
				/--file requires/,
			);
		await fs.mkdir(join(root, "directory/action.yml"), { recursive: true });
		await expect(
			discovery.selectedFiles(["directory/action.yml"]),
		).rejects.toThrow(/regular file/);
	});

	it("honors both repository-relative globs and existing workflow-relative globs", async () => {
		for (const file of [
			".github/workflows/ci.yml",
			".github/workflows/test/ignored.yml",
			".github/workflows/examples/build.yml",
			".github/actions/test/action.yml",
			"custom/action.yaml",
			"action.yml",
		])
			await put(file);
		const selection = new RepositoryDiscovery(
			["examples/**", "**/test/**", "custom/action.yaml", "action.yml"],
			root,
		);
		expect(await selection.files(["custom/action.yaml", "action.yml"])).toEqual(
			[".github/workflows/ci.yml"],
		);
	});

	it("resolves exact case, reports absent alternatives, and accepts native path separators", async () => {
		await put("Tools/Build/action.yaml");
		expect(await discovery.find("Tools/Build/action.yml")).toBeUndefined();
		expect(await discovery.find("tools/build/action.yaml")).toBeUndefined();
		expect(await discovery.find(join("Tools", "Build", "action.yaml"))).toBe(
			"Tools/Build/action.yaml",
		);
		await expect(discovery.files(["missing/action.yml"])).rejects.toThrow(
			/manifest not found/,
		);
		await expect(discovery.files(["tools/config.yaml"])).rejects.toThrow(
			/requires a path/,
		);
		await expect(discovery.find("Tools")).rejects.toThrow(/regular file/);
		await expect(
			discovery.find("Tools/Build/action.yaml/nested"),
		).rejects.toThrow(/directory/);
	});

	it("scopes a selected workflow tree and its patterns to the checkout", async () => {
		await put("custom workflows/ci.yml");
		await put("custom workflows/examples/ci.yml");
		const selection = new RepositoryDiscovery(["examples/**"], root);
		expect(await selection.workflowFiles("./custom workflows")).toEqual([
			"custom workflows/ci.yml",
		]);
		expect(await selection.workflowFiles(".")).toEqual([
			"custom workflows/ci.yml",
			"custom workflows/examples/ci.yml",
		]);
		await expect(selection.workflowFiles("missing")).rejects.toThrow(
			/directory not found/,
		);
		await expect(selection.workflowFiles("../outside")).rejects.toThrow(
			/repository-relative/,
		);
	});

	it.each([
		"",
		"/action.yml",
		"../action.yml",
		".git/action.yml",
		"C:\\outside\\action.yml",
		"dir/../action.yml",
		"dir/line\nbreak/action.yml",
	])("rejects ambiguous or outside input %j", async (file) => {
		await expect(discovery.find(file)).rejects.toThrow(/repository-relative/);
		await expect(discovery.selectedFiles([file])).rejects.toThrow(
			/repository-relative/,
		);
	});

	it.each([".github", ".github/actions/link", "custom/link"])(
		"rejects directory links and junctions at %s before reading through them",
		async (dir) => {
			await put("../outside/action.yml");
			const link = join(root, dir);
			await fs.mkdir(dirname(link), { recursive: true });
			await fs.symlink(
				join(temp, "outside"),
				link,
				process.platform === "win32" ? "junction" : "dir",
			);
			await expect(discovery.find(`${dir}/action.yml`)).rejects.toThrow(
				/symbolic link/,
			);
			await expect(
				discovery.selectedFiles([`${dir}/action.yml`]),
			).rejects.toThrow(/symbolic link/);
			await expect(
				discovery.files(dir.startsWith("custom") ? [`${dir}/action.yml`] : []),
			).rejects.toThrow(/symbolic link/);
		},
	);

	it.skipIf(process.platform === "win32")(
		"rejects symlinked leaf manifests in either selection",
		async () => {
			await put("../outside.yml");
			await put(".github/actions/setup/README");
			const file = ".github/actions/setup/action.yml";
			await fs.symlink(join(temp, "outside.yml"), join(root, file));
			await expect(discovery.files()).rejects.toThrow(/symbolic link/);
			await expect(discovery.find(file)).rejects.toThrow(/symbolic link/);
			await expect(discovery.selectedFiles([file])).rejects.toThrow(
				/symbolic link/,
			);
		},
	);

	it("fails closed if a path resolves outside the checkout despite appearing regular", async () => {
		await put("action.yml");
		const canonical = await fs.realpath(root);
		vi.mocked(fs.realpath)
			.mockResolvedValueOnce(canonical)
			.mockResolvedValueOnce(join(dirname(canonical), "outside.yml"));
		await expect(discovery.find("action.yml")).rejects.toThrow(
			/escapes the repository/,
		);
	});
});
