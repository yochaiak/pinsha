import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RepositoryDiscovery } from "../core/discovery.js";
import { ScanCommand, scanCommand } from "./scan.js";

const SHA = "f".repeat(40);
const workflow = `jobs:
  build:
    steps:
      - uses: org/task@${SHA}
      - uses: other/tool@v2
      - uses: ./local
      - uses: docker://alpine:latest
`;

describe("scan", () => {
	let workflowsPath: string;
	let file: string;
	const savedExitCode = process.exitCode;

	beforeEach(async () => {
		workflowsPath = await fs.mkdtemp(join(tmpdir(), "pinsha-scan-"));
		file = join(workflowsPath, "ci.yml");
		await fs.writeFile(file, workflow);
		vi.spyOn(console, "log").mockImplementation(() => {});
		vi.spyOn(console, "error").mockImplementation(() => {});
	});

	afterEach(async () => {
		process.exitCode = savedExitCode;
		vi.restoreAllMocks();
		await fs.rm(workflowsPath, { recursive: true, force: true });
	});

	it("checks repository inputs with the same filters and strict policy as workflows", async () => {
		const files = vi
			.spyOn(RepositoryDiscovery.prototype, "files")
			.mockResolvedValue([file]);
		const selection = {
			repository: true,
			strictMode: true,
			manifests: ["tools/action.yml"],
		};
		const result = await new ScanCommand(selection).execute();
		expect(files).toHaveBeenCalledWith(selection.manifests);
		expect(result).toMatchObject({
			exitCode: 4,
			data: { totalPinned: 1, totalUnpinned: 1 },
		});
		expect(result.warnings[0]).toContain("pin --repository --patch");
		const filtered = await new ScanCommand({
			...selection,
			excludeActions: ["other/*"],
		}).execute();
		expect(filtered).toMatchObject({
			exitCode: 0,
			data: { totalPinned: 1, totalUnpinned: 0 },
		});
		expect(filtered.warnings[0]).toContain("validate --repository");
	});

	it("keeps stdout parseable in verbose mode and reports exact coverage", async () => {
		await scanCommand({
			workflowsPath,
			verbose: true,
			outputFormat: "json",
			githubToken: "private-test-token",
		});
		expect(process.exitCode).toBe(0);
		const stdout = vi.mocked(console.log).mock.calls.flat().join("\n");
		const output = JSON.parse(stdout);
		expect(output).toMatchObject({
			schemaVersion: "2.0.0",
			generator: { name: "pinsha" },
			metadata: { pinCoverage: 50 },
			report: {
				totalFiles: 1,
				totalActions: 4,
				totalUnpinned: 1,
				totalPinned: 1,
				summary: { pinCoverage: 50 },
			},
		});
		expect(output.report.results[0].actions[1]).toMatchObject({
			uses: "other/tool@v2",
			line: 5,
		});
		expect(console.error).toHaveBeenCalled();
		expect(vi.mocked(console.error).mock.calls.flat().join(" ")).not.toContain(
			"private-test-token",
		);
	});

	it("fails strict mode, preserves the report and supports nested output paths", async () => {
		const outputFile = join(workflowsPath, "reports", "scan.json");
		const result = await new ScanCommand({
			workflowsPath,
			strictMode: true,
			outputFormat: "json",
			outputFile,
		}).execute();
		expect(result).toMatchObject({
			success: false,
			exitCode: 4,
			data: { pinCoverage: 50 },
		});
		expect(process.exitCode).toBe(4);
		expect(console.log).not.toHaveBeenCalled();
		expect(
			JSON.parse(await fs.readFile(outputFile, "utf8")).report.totalUnpinned,
		).toBe(1);
	});

	it("sends only in-scope findings to annotations when saving a strict report", async () => {
		vi.stubEnv("GITHUB_WORKSPACE", workflowsPath);
		try {
			const outputFile = join(workflowsPath, "report.json");
			await scanCommand({
				workflowsPath,
				githubAnnotations: true,
				strictMode: true,
				outputFormat: "json",
				outputFile,
			});
			expect(process.exitCode).toBe(4);
			expect(console.log).not.toHaveBeenCalled();
			const stream = vi
				.mocked(console.error)
				.mock.calls.flat()
				.filter((line) => String(line).startsWith("::"));
			expect(stream).toHaveLength(1);
			expect(stream[0]).toMatch(
				/^::error file=ci\.yml,line=5,col=15::.*other\/tool@v2/,
			);
			expect(
				JSON.parse(await fs.readFile(outputFile, "utf8")).report.totalUnpinned,
			).toBe(1);
		} finally {
			vi.unstubAllEnvs();
		}
	});

	it("respects inclusion and exclusion and labels ignored action kinds", async () => {
		const result = await new ScanCommand({
			workflowsPath,
			strictMode: true,
			includeOnlyActions: ["org/*", "other/tool"],
			excludeActions: ["other/tool"],
		}).execute();
		expect(result).toMatchObject({
			success: true,
			data: { pinCoverage: 100, totalPinned: 1, totalUnpinned: 0 },
		});
		const report = vi.mocked(console.log).mock.calls.flat().join("");
		expect(report).toContain("100%");
		expect(report).toContain("2 skipped");
		expect(report).not.toContain("other/tool");
	});

	it("renders a Markdown table with positions, paths, skipped actions and intact names", async () => {
		const outputFile = join(workflowsPath, "report.md");
		await scanCommand({ workflowsPath, outputFormat: "markdown", outputFile });
		const content = await fs.readFile(outputFile, "utf8");
		expect(content).toContain("Pin coverage");
		expect(content).toContain("50%");
		expect(content).toContain(file);
		expect(content).toContain("| 5 |");
		expect(content).toContain("other/tool@v2");
		expect(content).toContain("Skipped");
		expect(content).not.toMatch(/Security Score|[Vv]ulnerab/);
	});

	it("counts dynamic references as unpinned and recommends manual review", async () => {
		await fs.writeFile(
			file,
			`jobs:\n  build:\n    steps:\n      - uses: \${{ matrix.action }}\n`,
		);
		const result = await new ScanCommand({
			workflowsPath,
			strictMode: true,
		}).execute();
		expect(result).toMatchObject({
			exitCode: 4,
			data: { totalUnpinned: 1, pinCoverage: 0 },
		});
		expect(console.log).toHaveBeenCalledWith(
			expect.stringContaining("dynamic"),
		);
		expect(result.warnings.join(" ")).toContain("manually");
	});

	it.each(["console", "markdown", "json"] as const)(
		"provides a %s parse error report and fails without strict mode",
		async (outputFormat) => {
			await fs.writeFile(file, "jobs: [\n");
			const result = await new ScanCommand({
				workflowsPath,
				outputFormat,
			}).execute();
			expect(result).toMatchObject({
				success: false,
				exitCode: 1,
				data: { pinCoverage: null },
			});
			expect(result.error).toContain(file);
			const output = vi.mocked(console.log).mock.calls.flat().join("");
			if (outputFormat === "json") {
				expect(
					JSON.parse(output).report.results[0].parseErrors.length,
				).toBeGreaterThan(0);
			} else {
				expect(output).toContain("Parse error");
			}
		},
	);

	it.each(["console", "markdown"] as const)(
		"reports no matching actions in %s without inventing coverage",
		async (outputFormat) => {
			await fs.writeFile(file, "jobs: {}\n");
			const result = await new ScanCommand({
				workflowsPath,
				outputFormat,
			}).execute();
			expect(result).toMatchObject({
				success: true,
				data: { pinCoverage: null, totalActions: 0 },
			});
			expect(console.log).toHaveBeenCalledWith(
				expect.stringContaining("No matching actions"),
			);
		},
	);

	it("rejects an empty scan in strict mode, and a missing directory in any mode", async () => {
		await fs.unlink(file);
		await scanCommand({ workflowsPath });
		expect(process.exitCode).toBe(0);
		await scanCommand({ workflowsPath, strictMode: true });
		expect(process.exitCode).toBe(1);
		const missing = await new ScanCommand({
			workflowsPath: join(workflowsPath, "missing"),
		}).execute();
		expect(missing).toMatchObject({ success: false, exitCode: 1 });
		expect(missing.error).toContain("Workflow directory not found");
	});

	it("quotes workflow-controlled Markdown and keeps terminal output on one line", async () => {
		await fs.writeFile(
			file,
			'jobs:\n  test:\n    steps:\n      - uses: "./local/``|demo\\nnext"\n',
		);
		await scanCommand({ workflowsPath, outputFormat: "markdown" });
		expect(console.log).toHaveBeenCalledWith(
			expect.stringContaining("``` ./local/``\\|demo\\u000anext ```"),
		);
		await scanCommand({ workflowsPath });
		expect(console.log).toHaveBeenLastCalledWith(
			expect.stringContaining("./local/``|demo\\u000anext"),
		);
	});

	it.skipIf(process.platform === "win32")(
		"rejects output symlinks and directory aliases to an input file",
		async () => {
			const outputFile = join(workflowsPath, "report.md");
			await fs.symlink(file, outputFile);
			await scanCommand({ workflowsPath, outputFile });
			expect(process.exitCode).toBe(1);
			const alias = join(workflowsPath, "alias");
			await fs.symlink(workflowsPath, alias, "dir");
			await scanCommand({ workflowsPath, outputFile: join(alias, "ci.yml") });
			expect(process.exitCode).toBe(1);
			expect(await fs.readFile(file, "utf8")).toBe(workflow);
		},
	);

	it("can replace a separate report with the same basename as an input", async () => {
		const outputFile = join(workflowsPath, ".reports", "ci.yml");
		await fs.writeFile(join(workflowsPath, "another.yaml"), "jobs: {}");
		for (const outputFormat of ["console", "json"] as const) {
			await scanCommand({ workflowsPath, outputFile, outputFormat });
			expect(process.exitCode).toBe(0);
		}
		expect(
			JSON.parse(await fs.readFile(outputFile, "utf8")).report.totalFiles,
		).toBe(2);
		expect(await fs.readFile(file, "utf8")).toBe(workflow);
	});

	it("refuses to overwrite the workflow being scanned", async () => {
		const result = await new ScanCommand({
			workflowsPath,
			outputFile: file,
		}).execute();
		expect(result.exitCode).toBe(1);
		expect(await fs.readFile(file, "utf8")).toBe(workflow);
	});
});
