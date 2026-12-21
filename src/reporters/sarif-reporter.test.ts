import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScanCommand } from "../commands/scan.js";
import { WorkflowScanner } from "../core/scanner.js";
import type { CLIOptions, ScanReport, ScanResult } from "../types/index.js";
import { SarifReporter } from "./sarif-reporter.js";

const empty: ScanReport = {
	timestamp: "2026-01-01T00:00:00.000Z",
	totalFiles: 0,
	totalActions: 0,
	totalUnpinned: 0,
	totalPinned: 0,
	results: [],
	summary: { pinCoverage: null, recommendations: [] },
};

describe("SARIF output", () => {
	let root: string;
	let workflowsPath: string;
	const savedCode = process.exitCode;
	beforeEach(async () => {
		root = await mkdtemp(join(tmpdir(), "pinsha sarif "));
		workflowsPath = join(root, ".github", "workflows");
		await mkdir(workflowsPath, { recursive: true });
		vi.stubEnv("GITHUB_WORKSPACE", root);
		vi.spyOn(console, "log").mockImplementation(() => {});
		vi.spyOn(console, "error").mockImplementation(() => {});
		vi.stubGlobal(
			"fetch",
			vi.fn(() => {
				throw new Error("Unexpected network access");
			}),
		);
	});

	afterEach(async () => {
		process.exitCode = savedCode;
		vi.restoreAllMocks();
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		await rm(root, { recursive: true, force: true });
	});

	async function scan(options: CLIOptions = {}) {
		vi.mocked(console.log).mockClear();
		const result = await new ScanCommand({
			workflowsPath,
			outputFormat: "sarif",
			...options,
		}).execute();
		const stdout = vi.mocked(console.log).mock.calls.flat().join("\n");
		return { ...result, stdout };
	}

	it("emits stable rule metadata and the exact source position for each actionable finding", async () => {
		const file = join(workflowsPath, "部署 #20% + checks.yml");
		await writeFile(
			file,
			`jobs:
  shared:
    uses: acme/tools/.github/workflows/release.yml@main
  ci:
    steps:
      - uses: 'demo/actions/sub@v2'
      - uses: "org/service@\${{ matrix.version }}"
      - uses: ./local
      - uses: docker://alpine:latest
      - uses: owner/tool@${"f".repeat(40)}
`,
		);
		const [source] = await new WorkflowScanner(workflowsPath).scanWorkflows();
		const { stdout, exitCode } = await scan({
			strictMode: true,
			verbose: true,
			githubToken: "private-token",
		});
		expect(exitCode).toBe(4);
		expect(stdout).not.toContain("private-token");
		expect(stdout).not.toContain("matrix.version");
		expect(stdout).not.toContain(root);
		const log = JSON.parse(stdout);
		expect(log.version).toBe("2.1.0");
		expect(log.$schema).toBe("https://json.schemastore.org/sarif-2.1.0.json");
		const [run] = log.runs;
		expect(run.columnKind).toBe("utf16CodeUnits");
		expect(run.tool.driver.name).toBe("Pinsha");
		expect(run.tool.driver.semanticVersion).toMatch(/^\d+\.\d+\.\d+/);
		expect(run.invocations[0]).toMatchObject({
			executionSuccessful: true,
			toolExecutionNotifications: [],
		});
		expect(run.results).toHaveLength(3);
		const ids = [
			"pinsha/unpinned-ref",
			"pinsha/unpinned-ref",
			"pinsha/dynamic-ref",
		];
		for (const [i, id] of ids.entries()) {
			const result = run.results[i];
			const rule = run.tool.driver.rules[result.ruleIndex];
			expect(rule.id).toBe(id);
			expect(rule.shortDescription.text).toBeTruthy();
			expect(rule.help.text).toContain("40-character");
			expect(rule.properties.precision).toBe("high");
			expect(result.ruleId).toBe(id);
			expect(result.message.text).toContain("SHA");
			expect(result.level).toBe("warning");
			expect(result).not.toHaveProperty("baselineState");
			const position = source?.actions[i];
			expect(result.locations).toEqual([
				{
					physicalLocation: {
						artifactLocation: {
							uri: ".github/workflows/%E9%83%A8%E7%BD%B2%20%2320%25%20%2B%20checks.yml",
							uriBaseId: "%SRCROOT%",
						},
						region: {
							startLine: position?.line,
							startColumn: position?.column,
						},
					},
				},
			]);
		}
		expect(run.results[1].message.text).toContain("demo/actions");
		expect((await scan()).stdout).toBe(stdout);
		expect(fetch).not.toHaveBeenCalled();
	});

	it("keeps scanner errors in execution notifications alongside any valid results", async () => {
		const broken = join(workflowsPath, "malformed.yml");
		await writeFile(broken, "jobs: [\n");
		await writeFile(
			join(workflowsPath, "ok.yml"),
			"jobs: {ci: {steps: [{uses: acme/tools@v1}]}}",
		);
		const { exitCode, stdout } = await scan();
		expect(exitCode).toBe(1);
		const [run] = JSON.parse(stdout).runs;
		expect(run.results).toHaveLength(1);
		expect(run.invocations[0]).toMatchObject({
			executionSuccessful: false,
			toolExecutionNotifications: [
				{
					level: "error",
					message: {
						text: expect.stringMatching(/Cannot parse workflow.*YAML/),
					},
					locations: [
						{
							physicalLocation: {
								artifactLocation: { uri: ".github/workflows/malformed.yml" },
								region: { startLine: 2, startColumn: 1 },
							},
						},
					],
				},
			],
		});
	});

	it("distinguishes no findings from an incomplete empty strict scan", async () => {
		const ordinary = await scan();
		const noFiles = await scan({ strictMode: true });
		expect(ordinary.exitCode).toBe(0);
		expect(noFiles.exitCode).toBe(1);
		expect(JSON.parse(ordinary.stdout).runs[0]).toMatchObject({
			results: [],
			invocations: [{ executionSuccessful: true }],
		});
		expect(JSON.parse(noFiles.stdout).runs[0]).toMatchObject({
			results: [],
			invocations: [
				{
					executionSuccessful: false,
					toolExecutionNotifications: [
						{ message: { text: "No workflow files found." } },
					],
				},
			],
		});
		await writeFile(
			join(workflowsPath, "clean.yml"),
			"jobs: {ci: {steps: [{run: echo ok}]}}",
		);
		const clean = await scan({ strictMode: true });
		expect(clean.exitCode).toBe(0);
		expect(JSON.parse(clean.stdout).runs[0].results).toEqual([]);
	});

	it("rejects paths outside the workspace before reading inputs or writing output", async () => {
		const read = vi.spyOn(WorkflowScanner.prototype, "scanWorkflows");
		const result = await scan({ workflowsPath: join(root, "..", "elsewhere") });
		expect(read).not.toHaveBeenCalled();
		expect(result.exitCode).toBe(1);
		expect(result.error).toMatch(/inside the repository/);
		expect(result.stdout).toBe("");
	});

	it("encodes Windows separators and distinguishes input diagnostics without a region", () => {
		vi.stubEnv("GITHUB_WORKSPACE", "C:\\checkout");
		const reporter = new SarifReporter("1.2.3");
		const file: ScanResult = {
			file: "C:\\checkout\\check folder\\review.yml",
			actions: [],
			pinnedCount: 0,
			unpinnedCount: 0,
			parseErrors: ["Invalid action reference"],
			trace: {
				callers: [],
				path: [],
				errors: [
					{
						line: 5,
						column: 8,
						message: "Missing target ghp_PRIVATE_TEST_TOKEN",
					},
				],
			},
		};
		const run = JSON.parse(reporter.generate({ ...empty, results: [file] }))
			.runs[0];
		const [parse, trace] = run.invocations[0].toolExecutionNotifications;
		expect(parse.locations[0].physicalLocation).toEqual({
			artifactLocation: {
				uri: "check%20folder/review.yml",
				uriBaseId: "%SRCROOT%",
			},
		});
		expect(trace.locations[0].physicalLocation.region).toEqual({
			startLine: 5,
			startColumn: 8,
		});
		expect(trace.message.text).toContain("Local trace incomplete");
		expect(trace.message.text).not.toContain("PRIVATE_TEST_TOKEN");
		file.file = "D:\\another\\project.yml";
		expect(() => reporter.generate({ ...empty, results: [file] })).toThrow(
			"inside the repository",
		);
	});

	it("retains baseline findings and counts without turning resolved items into alerts", async () => {
		const file = join(workflowsPath, "ci.yml");
		await writeFile(
			file,
			"jobs: {ci: {steps: [{uses: org/tool@v1}, {uses: org/tool@v2}]}}",
		);
		const [result] = await new WorkflowScanner(workflowsPath).scanWorkflows();
		if (!result?.actions[0] || !result.actions[1])
			throw new Error("Missing test actions");
		result.actions[0].baselineStatus = "existing";
		result.actions[1].baselineStatus = "new";
		const baseline = { existing: 1, new: 1, resolved: 1 };
		const log = JSON.parse(
			new SarifReporter("1.2.3").generate({
				...empty,
				baseline,
				results: [result],
			}),
		);
		expect(log.runs[0].results).toMatchObject([
			{ baselineState: "unchanged" },
			{ baselineState: "new" },
		]);
		expect(log.runs[0].properties.baseline).toEqual(baseline);
	});
});
