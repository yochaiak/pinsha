import {
	mkdir,
	mkdtemp,
	readFile,
	rm,
	symlink,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScanCommand } from "../commands/scan.js";
import type { CLIOptions } from "../types/index.js";
import { WorkflowScanner } from "./scanner.js";
import { traceLocal } from "./trace.js";

const original = process.cwd();
const exitCode = process.exitCode;
const workflow = ".github/workflows/build.yml";
const called = ".github/workflows/check.yaml";
const shared = "tools/common/action.yaml";
const sha = "d".repeat(40);
const steps = (uses: string[]) =>
	uses.map((ref) => `      - uses: ${ref}\n`).join("");
const job = (...uses: string[]) => `jobs:\n  test:\n    steps:\n${steps(uses)}`;
const action = (...uses: string[]) =>
	`runs:\n  using: composite\n  steps:\n${steps(uses)}`;

async function write(file: string, text: string) {
	await mkdir(dirname(file), { recursive: true });
	await writeFile(file, text);
}

async function scan(options: CLIOptions = {}) {
	vi.mocked(console.log).mockClear();
	vi.mocked(console.error).mockClear();
	const result = await new ScanCommand({
		traceLocal: true,
		strictMode: true,
		...options,
	}).execute();
	return {
		...result,
		stdout: vi.mocked(console.log).mock.calls.flat().join("\n"),
		stderr: vi.mocked(console.error).mock.calls.flat().join("\n"),
	};
}

describe("local dependency tracing", () => {
	let root: string;
	beforeEach(async () => {
		root = await mkdtemp(join(tmpdir(), "pinsha-trace-"));
		process.chdir(root);
		vi.stubEnv("GITHUB_WORKSPACE", process.cwd());
		vi.spyOn(console, "log").mockImplementation(() => {});
		vi.spyOn(console, "error").mockImplementation(() => {});
		vi.stubGlobal(
			"fetch",
			vi.fn(() => {
				throw new Error("No network");
			}),
		);
	});

	afterEach(async () => {
		process.chdir(original);
		process.exitCode = exitCode;
		vi.restoreAllMocks();
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		await rm(root, { recursive: true, force: true });
	});

	it("reports shared files once, with a stable path through reusable workflows and nested actions", async () => {
		await write(workflow, `jobs:\n  check:\n    uses: $/${called}\n`);
		await write(called, `on: workflow_call\n${job("./.github/actions/test")}`);
		await write(".github/actions/test/action.yml", action("$/tools/common"));
		await write(
			".github/workflows/more.yml",
			job("./tools/common", "./tools/common/"),
		);
		await write(shared, action("acme/float@v1", `acme/fixed@${sha}`));

		expect((await scan({ traceLocal: false })).exitCode).toBe(0);
		const options = { repository: true, manifests: [shared] };
		const first = await traceLocal({ ...options, maxConcurrency: 1 });
		expect(first).toEqual(await traceLocal({ ...options, maxConcurrency: 8 }));
		const target = first.find((file) => file.file === shared);
		expect(target?.trace?.path).toMatchObject([
			{ file: workflow, line: 3 },
			{ file: called, line: 5 },
			{ file: ".github/actions/test/action.yml", line: 4 },
		]);
		expect(target?.trace?.callers).toHaveLength(3);
		const result = await scan({ ...options, githubAnnotations: true });
		expect(result.exitCode).toBe(4);
		expect(result.data).toMatchObject({
			totalFiles: 5,
			totalPinned: 1,
			totalUnpinned: 1,
		});
		expect(result.stdout).toContain(
			`Called from ${workflow}:3 → ${called}:5 → .github/actions/test/action.yml:4`,
		);
		expect(result.stdout).toContain("Called from .github/workflows/more.yml:5");
		expect(result.stderr).toContain(`::error file=${shared},line=4`);
		expect(result.stderr).toContain(`Called from ${workflow}:3`);
		const markdown = await scan({ ...options, outputFormat: "markdown" });
		expect(markdown.stdout).toContain(`${workflow}:3`);
		expect(markdown.stdout).toContain(`${called}:5`);
		expect((await scan({ excludeActions: ["acme/float"] })).exitCode).toBe(0);
		expect(fetch).not.toHaveBeenCalled();
	});

	it("follows the root action and custom directories, even when --repository is absent", async () => {
		await write("custom/entry.yml", job("./"));
		await write("action.yml", action("./tools/common"));
		await write(shared, action("org/tool@main"));
		const report = await scan({ workflowsPath: "custom", strictMode: false });
		expect(report.exitCode).toBe(0);
		expect(report.data).toMatchObject({ totalFiles: 3, totalUnpinned: 1 });
		expect(report.stdout).toContain("custom/entry.yml:4 → action.yml:4");
	});

	it("traces only explicit roots and their dependencies, deduplicating selected targets", async () => {
		const entry = ".github/workflows/action.yml";
		await write(entry, `jobs:\n  test:\n    uses: $/${called}\n`);
		await write(called, job("./tools/common"));
		await write(shared, action("org/tool@v2"));
		await write(workflow, "jobs: [");
		await write("action.yml", action("org/unrelated@main"));
		await write(".github/actions/test/action.yml", action("./missing"));
		const files = [entry, shared, `./${entry}`];
		const result = await scan({ files });
		expect(result.exitCode).toBe(4);
		expect(result.data).toMatchObject({ totalFiles: 3, totalUnpinned: 1 });
		expect(result.stdout).toContain(`Called from ${entry}:3 → ${called}:4`);
		expect(result.stdout).not.toContain("unrelated");
		const nested = await traceLocal({ files: [entry] });
		expect(nested.map((item) => item.file)).toEqual([entry, called, shared]);
		expect(nested).toEqual(await traceLocal({ files: [...files].reverse() }));
		expect(fetch).not.toHaveBeenCalled();
	});

	it("accepts an action-only root and keeps invalid or unreachable manifests incomplete", async () => {
		await write(shared, action("./other"));
		const options = { files: [shared] };
		const missing = await scan(options);
		expect(missing.exitCode).toBe(1);
		expect(missing.stderr).toContain(`${shared}:4`);
		await write("other/action.yml", action(`org/tool@${sha}`));
		expect((await scan(options)).exitCode).toBe(0);
		const ignored = await scan({ ...options, ignoreFiles: ["other/**"] });
		expect(ignored.exitCode).toBe(1);
		expect(ignored.stderr).toContain("Ignored local target");
		await write("other/action.yml", "runs: {using: unknown}");
		expect((await scan(options)).stderr).toContain("Unsupported local target");
		await write(shared, job("org/task@v1"));
		const invalid = await scan(options);
		expect(invalid.exitCode).toBe(1);
		expect(invalid.stderr).toContain("action manifest");
	});

	it("checks all root selections before reading any workflow", async () => {
		await write(workflow, job("./missing"));
		const read = vi.spyOn(WorkflowScanner.prototype, "scanFiles");
		await expect(traceLocal({ files: [workflow, shared] })).rejects.toThrow(
			/file not found/,
		);
		await expect(
			traceLocal({ files: [workflow], ignoreFiles: ["build.yml"] }),
		).rejects.toThrow(/ignored/);
		await expect(traceLocal({ files: [] })).rejects.toThrow(/at least one/);
		expect(read).not.toHaveBeenCalled();
	});

	it("rejects cycles even if their targets were already independently discovered", async () => {
		await write(workflow, `jobs:\n  loop:\n    uses: ./${called}\n`);
		await write(called, `jobs:\n  loop:\n    uses: $/${workflow}\n`);
		const result = await scan({ strictMode: false, outputFormat: "json" });
		expect(result.exitCode).toBe(1);
		expect(result.data.pinCoverage).toBeNull();
		expect(result.stderr).toMatch(/incomplete.*cycle/);
		expect(JSON.parse(result.stdout).report.totalFiles).toBe(2);
	});

	it("stops at JavaScript and Docker manifests without evaluating their entry points", async () => {
		await write(workflow, job("./", "$/container", `org/tool@${sha}`));
		await write("action.yml", "runs: {using: node24, main: dist/index.js}\n");
		await write(
			"container/action.yaml",
			"runs: {using: docker, image: Dockerfile}\n",
		);
		const result = await scan({ repository: true });
		expect(result.exitCode).toBe(0);
		expect(result.data).toMatchObject({ totalFiles: 3, pinCoverage: 100 });
		expect(result.stdout).toContain(`Called from ${workflow}:4`);
		expect(result.stdout).toContain(`Called from ${workflow}:5`);
		expect(fetch).not.toHaveBeenCalled();
	});

	it("reports dynamic local paths, malformed leaf manifests and mixed modes as incomplete", async () => {
		await write(
			workflow,
			job(
				`./\${{ matrix.path }}`,
				`$/\${{ inputs.directory }}`,
				"./js",
				"./container",
				"./mixed",
			),
		);
		await write("js/action.yml", "runs: {using: node24}\n");
		await write("container/action.yml", "runs: {using: docker, image: ''}\n");
		await write(
			"mixed/action.yml",
			"runs: {using: node20, main: app.js, steps: []}\n",
		);
		const result = await scan();
		expect(result.exitCode).toBe(1);
		expect(
			result.stdout.match(/Cannot trace a dynamic local target/g),
		).toHaveLength(2);
		expect(result.stdout.match(/Unsupported local target/g)).toHaveLength(3);
		await write(workflow, job(`org/task@\${{ matrix.ref }}`));
		expect((await scan()).exitCode).toBe(4);
	});

	it("rejects unsupported, ignored, nonexistent and escaping targets while reporting safe files", async () => {
		await write(
			workflow,
			job(
				"../outside",
				"./nested/../../escape",
				"$/bad@v3",
				"./missing",
				"./other",
				"./empty",
				"./ignored",
				"./tools/common",
				"./broken",
			),
		);
		await write("other/action.yml", "runs: {using: unknown, main: index.js}\n");
		await write("empty/action.yml", "runs: {using: composite}\n");
		await write("ignored/action.yml", action("org/ignored@v1"));
		await write("broken/action.yml", "runs: [\n");
		await write(shared, action("org/task@main"));
		const result = await scan({
			ignoreFiles: ["ignored/**"],
			githubAnnotations: true,
		});
		expect(result.exitCode).toBe(1);
		expect(result.data.totalUnpinned).toBe(1);
		expect(result.stdout).toContain("Missing action.yml");
		expect(result.stdout).toContain("Ignored local target");
		expect(result.stdout).toContain(
			"Unsupported local target other/action.yml",
		);
		expect(result.stdout).toContain(
			"Unsupported local target empty/action.yml",
		);
		expect(result.stdout).toContain("Unsupported or unsafe local reference");
		expect(result.stdout).toContain("Parse error");
		expect(result.stdout).not.toContain("org/ignored");
		expect(result.stderr).toContain(`::error file=${workflow},line=4`);
	});

	it("reports missing and invalid reusable workflow paths in Markdown", async () => {
		await write(
			workflow,
			`jobs:
  missing:
    uses: ./${called}
  wrong:
    uses: ./.github/workflows/folder/other.yml
  unsupported:
    uses: ./.github/workflows/doc.yml
`,
		);
		await write(".github/workflows/doc.yml", "description: unsupported\n");
		const result = await scan({ outputFormat: "markdown" });
		expect(result.exitCode).toBe(1);
		expect(result.stdout).toContain("Missing reusable workflow");
		expect(result.stdout).toContain("directly in .github/workflows");
		expect(result.stdout).toContain("Unsupported local target");
	});

	it("never follows a parent symlink to another checkout", async () => {
		await write(workflow, job("./external"));
		await symlink(
			dirname(root),
			"external",
			process.platform === "win32" ? "junction" : "dir",
		);
		const result = await scan();
		expect(result.exitCode).toBe(1);
		expect(result.stderr).toMatch(/incomplete.*symbolic link/i);
		expect(result.data.totalFiles).toBe(1);
	});

	it("bounds input files, new files, edge count and depth", async () => {
		await write(workflow, job("./one", "./two"));
		await write("one/action.yml", action("./two"));
		await write("two/action.yml", action("org/task@main"));
		const bounds = { files: 10, calls: 10, depth: 10 };
		const limited = async (override: Partial<typeof bounds>) =>
			JSON.stringify(await traceLocal({}, { ...bounds, ...override }));
		await expect(limited({ files: 0 })).rejects.toThrow("input files");
		expect(await limited({ files: 1 })).toContain("exceeds 1 files");
		expect(await limited({ calls: 1 })).toContain("exceeds 1 calls");
		expect(await limited({ depth: 0 })).toContain("depth exceeds 0");
		expect(await limited({ depth: 1 })).toContain("depth exceeds 1");
	});

	it("accepts complete traced baselines and never marks unreachable references as resolved", async () => {
		await write(workflow, job("./tools/common"));
		await write(shared, action("org/task@main"));
		const baseline = "base.json";
		const json = { outputFormat: "json" as const };
		expect((await scan({ ...json, outputFile: baseline })).exitCode).toBe(4);
		const previous = await scan({ ...json, baseline });
		expect(previous.exitCode).toBe(0);
		expect(previous.data.baseline).toMatchObject({ existing: 1, new: 0 });
		await rm(shared);
		const failed = await scan({ ...json, baseline });
		expect(failed.exitCode).toBe(1);
		expect(failed.data.baseline).toBeUndefined();
		await write("broken.json", failed.stdout);
		expect((await scan({ ...json, baseline: "broken.json" })).stderr).toContain(
			"Invalid baseline",
		);
		expect(await readFile(workflow, "utf8")).toBe(job("./tools/common"));
	});
});
