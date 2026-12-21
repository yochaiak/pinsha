import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scanInputs } from "../commands/workflows.js";
import { RepositoryDiscovery } from "./discovery.js";
import { WorkflowScanner } from "./scanner.js";
import { traceLocal } from "./trace.js";

const { changedPaths } = vi.hoisted(() => ({
	changedPaths: vi.fn<typeof import("./git-changes.js").changedPaths>(),
}));
vi.mock("./git-changes.js", () => ({ changedPaths }));

const original = process.cwd();
const workflow = ".github/workflows/ci.yml";
const manifest = "tools/setup/action.yml";
const options = { changedFrom: "origin/main" };
const job = "jobs: {ci: {steps: [{uses: org/tool@v1}]}}";
const composite = "runs: {using: composite, steps: [{uses: org/setup@main}]}";

async function write(file: string, text = job) {
	await mkdir(dirname(file), { recursive: true });
	await writeFile(file, text);
}

describe("Git file selection", () => {
	let root: string;
	beforeEach(async () => {
		root = await mkdtemp(join(tmpdir(), "pinsha-changes-"));
		process.chdir(root);
	});

	afterEach(async () => {
		process.chdir(original);
		changedPaths.mockReset();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
		await rm(root, { recursive: true, force: true });
	});

	it("selects canonical workflow and manifest paths once, honoring both ignore scopes", async () => {
		const selected = [
			".github/workflows/action.yml",
			".github/workflows/sub/test.YAML",
			"action.yaml",
			"custom job/action.yaml",
			manifest,
		];
		for (const file of selected)
			await write(file, file.startsWith(".github/") ? job : composite);
		await write(workflow);
		changedPaths.mockResolvedValue([
			...selected.slice().reverse(),
			manifest,
			".github/workflows/ignore-me.yml",
			"generated/action.yml",
			"notes:unrelated.md",
			".github/dependabot.yml",
			".github/workflows-other/ci.yml",
			"tools/Action.yaml",
		]);
		const results = await scanInputs({
			...options,
			workflowsPath: ".github/workflows",
			ignoreFiles: ["ignore-me.yml", "generated/**"],
		});
		expect(changedPaths).toHaveBeenCalledExactlyOnceWith(
			options.changedFrom,
			expect.objectContaining({ cwd: process.cwd() }),
		);
		expect(results.map(({ file }) => file)).toEqual(selected);
		expect(results.every((scan) => !scan.parseErrors)).toBe(true);
	});

	it("asks Git to inspect the same checkout and ignore rules used for file checks", async () => {
		const checkout = join(root, "other checkout");
		await write(join(checkout, manifest), composite);
		await mkdir(join(checkout, workflow), { recursive: true });
		changedPaths.mockImplementation(async (_, git) => {
			expect(git?.cwd).toBe(checkout);
			expect(git?.eligible?.(manifest)).toBe(true);
			expect(git?.eligible?.(workflow)).toBe(false);
			expect(git?.eligible?.(".github/workflows/README.md")).toBe(false);
			await git?.checkDeleted?.(workflow);
			return [manifest];
		});
		const discovery = new RepositoryDiscovery(["ci.yml"], checkout);
		expect(await discovery.changedFiles("HEAD")).toEqual([manifest]);
	});

	it("never widens an empty, unrelated or ignored change set to the workflow directory", async () => {
		await write(workflow);
		const config = { ...options, ignoreFiles: ["ci.yml"] };
		for (const changes of [[], ["README.md"], [workflow]]) {
			changedPaths.mockResolvedValue(changes);
			expect(await scanInputs(config)).toEqual([]);
			expect(await scanInputs(config, "edit")).toEqual([]);
			expect(await scanInputs({ ...config, traceLocal: true })).toEqual([]);
		}
	});

	it("traces unchanged dependencies of changed roots and keeps edits confined to the roots", async () => {
		const called = ".github/workflows/called.yaml";
		await write(workflow, `jobs: {call: {uses: ./${called}}}`);
		await write(called, "jobs: {ci: {steps: [{uses: ./tools/setup}]}}");
		await write(manifest, composite);
		await write(".github/workflows/unrelated.yml", "jobs: [");
		changedPaths.mockResolvedValue([workflow]);
		const config = { ...options, traceLocal: true };
		const traced = await scanInputs(config);
		expect(traced.map(({ file }) => file).sort()).toEqual([
			called,
			workflow,
			manifest,
		]);
		expect(
			traced.find(({ file }) => file === manifest)?.trace?.callers,
		).toMatchObject([{ file: called }]);
		const ignored = await scanInputs({ ...config, ignoreFiles: ["tools/**"] });
		expect(
			ignored.find(({ file }) => file === called)?.trace?.errors[0]?.message,
		).toMatch(/Ignored local target/);
		const edited = await scanInputs(config, "edit");
		expect(edited.map(({ file }) => file)).toEqual([workflow]);
	});

	it("requires valid action manifests in direct and traced scope", async () => {
		await write(manifest, job);
		changedPaths.mockResolvedValue([manifest]);
		for (const traceLocal of [true, false]) {
			const [scan] = await scanInputs({ ...options, traceLocal });
			expect(scan?.parseErrors?.[0]).toMatch(/action manifest/);
		}
	});

	it("rejects conflicting programmatic scopes before inspecting Git", async () => {
		for (const conflict of [
			{ files: [manifest] },
			{ repository: true },
			{ manifests: [manifest] },
			{ workflowsPath: "custom" },
			{ baseline: "baseline.json" },
		]) {
			const config = { ...options, ...conflict };
			await expect(scanInputs(config)).rejects.toThrow(/--changed-from/);
			await expect(scanInputs(config, "edit")).rejects.toThrow(
				/--changed-from/,
			);
			await expect(traceLocal(config)).rejects.toThrow(/--changed-from/);
		}
		await expect(scanInputs(options, "checkout")).rejects.toThrow(
			/--changed-from/,
		);
		expect(changedPaths).not.toHaveBeenCalled();
	});

	it("keeps Git out of other scopes and the standalone Action", async () => {
		await write(workflow);
		vi.stubGlobal("PINSHA_BUNDLED_ACTION", true);
		await expect(scanInputs(options)).rejects.toThrow(/only in the CLI/);
		for (const scope of [{}, { repository: true }, { files: [workflow] }])
			expect(await scanInputs(scope)).toHaveLength(1);
		expect(changedPaths).not.toHaveBeenCalled();
	});

	it("validates every changed candidate before parsing and never falls back after a Git error", async () => {
		await write(workflow);
		await write(manifest, composite);
		await mkdir("folder/action.yaml", { recursive: true });
		const scan = vi.spyOn(WorkflowScanner.prototype, "scanFiles");
		for (const [path, reason] of [
			["absent/action.yaml", /not found/],
			["Tools/setup/action.yml", /exact case/],
			["folder/action.yaml", /regular file/],
			["dir/../action.yml", /repository-relative/],
		] as const) {
			changedPaths.mockResolvedValue([workflow, path]);
			await expect(scanInputs(options, "edit")).rejects.toThrow(reason);
		}
		changedPaths.mockRejectedValue(new Error("Unknown Git base"));
		await expect(scanInputs(options)).rejects.toThrow(/Unknown Git base/);
		expect(scan).not.toHaveBeenCalled();
	});

	it("skips real deletions but refuses directories and linked parents replacing deleted files", async () => {
		changedPaths.mockImplementation(async (_, git) => {
			await git?.checkDeleted?.(manifest);
			return [];
		});
		const discovery = new RepositoryDiscovery();
		expect(await discovery.changedFiles("HEAD")).toEqual([]);
		await mkdir(manifest, { recursive: true });
		await expect(discovery.changedFiles("HEAD")).rejects.toThrow(
			/regular file/,
		);
		await rm("tools", { recursive: true });
		await mkdir("elsewhere");
		await symlink(
			join(root, "elsewhere"),
			"tools",
			process.platform === "win32" ? "junction" : "dir",
		);
		await expect(discovery.changedFiles("HEAD")).rejects.toThrow(
			/symbolic link/,
		);
		changedPaths.mockResolvedValue([manifest]);
		await expect(scanInputs(options)).rejects.toThrow(/symbolic link/);
	});

	it.skipIf(process.platform === "win32")(
		"rejects a changed workflow replaced by a symlink",
		async () => {
			await write("target.yml");
			await mkdir(dirname(workflow), { recursive: true });
			await symlink(join(root, "target.yml"), workflow);
			changedPaths.mockResolvedValue([workflow]);
			await expect(scanInputs(options, "edit")).rejects.toThrow(
				/symbolic link/,
			);
		},
	);
});
