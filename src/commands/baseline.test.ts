import {
	mkdir,
	mkdtemp,
	readFile,
	rename,
	rm,
	writeFile,
} from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkflowScanner } from "../core/scanner.js";
import type { CLIOptions, ScanReport } from "../types/index.js";
import { ScanCommand } from "./scan.js";
import { scanInputs } from "./workflows.js";

const sha = "a".repeat(40);
const action = "Acme/Tools/setup@Release";
function steps(...refs: string[]) {
	return `jobs:\n  ci:\n    steps:\n${refs.map((ref) => `      - uses: '${ref}'\n`).join("")}`;
}

interface Envelope {
	schemaVersion: string;
	generator: { name: string; version: string };
	metadata: ScanReport["summary"] & { timestamp: string };
	report: ScanReport;
}

describe("scan --baseline", () => {
	let dir: string;
	let workflowsPath: string;
	let file: string;
	let baseline: string;
	let original: Envelope;
	const previousCode = process.exitCode;

	async function scan(options: CLIOptions = {}) {
		vi.mocked(console.log).mockClear();
		const result = await new ScanCommand({
			workflowsPath,
			strictMode: true,
			outputFormat: "json",
			baseline,
			...options,
		}).execute();
		const text = vi.mocked(console.log).mock.calls.flat().join("\n");
		return { result, text };
	}

	beforeEach(async () => {
		vi.spyOn(console, "log").mockImplementation(() => {});
		vi.spyOn(console, "error").mockImplementation(() => {});
		dir = relative(
			process.cwd(),
			await mkdtemp(join(process.cwd(), ".pinsha-baseline-")),
		);
		workflowsPath = join(dir, ".github", "workflows");
		file = join(workflowsPath, "ci.yml");
		baseline = join(dir, "base.json");
		await mkdir(workflowsPath, { recursive: true });
		await writeFile(file, steps(action));
		const base = await new ScanCommand({
			workflowsPath,
			outputFormat: "json",
			outputFile: baseline,
		}).execute();
		expect(base.exitCode).toBe(0);
		original = JSON.parse(await readFile(baseline, "utf8"));
	});

	afterEach(async () => {
		process.exitCode = previousCode;
		vi.restoreAllMocks();
		await rm(dir, { recursive: true, force: true });
	});

	it("matches trusted scanner rows in memory with the same duplicate rules as a JSON baseline", async () => {
		const scanner = new WorkflowScanner(workflowsPath);
		const trusted = await scanner.scanWorkflows();
		await writeFile(file, steps(action, action));
		const rows = await scanner.scanWorkflows();
		const expected = await scan();
		await rm(baseline);
		const result = await new ScanCommand({ strictMode: true }).execute({
			results: rows,
			baseline: trusted,
		});
		expect(result.exitCode).toBe(4);
		expect(result.data).toEqual(expected.result.data);
		expect(rows[0]?.actions.map((row) => row.baselineStatus)).toEqual([
			"existing",
			"new",
		]);
		expect(trusted[0]?.actions[0]?.baselineStatus).toBeUndefined();
	});

	it("rejects an incomplete trusted trace before matching any findings", async () => {
		const results = await scanInputs({ workflowsPath }, "checkout");
		expect(results[0]?.file).toBe(file.replaceAll("\\", "/"));
		const trusted = results.map((input) => ({
			...input,
			trace: {
				callers: [],
				path: [],
				errors: [{ line: 4, column: 15, message: "Missing local action" }],
			},
		}));
		const result = await new ScanCommand({ strictMode: false }).execute({
			results,
			baseline: trusted,
		});
		expect(result.exitCode).toBe(1);
		expect(result.error).toContain("Invalid baseline. Local trace incomplete");
		expect(result.data.baseline).toBeUndefined();
		expect(results[0]?.actions[0]?.baselineStatus).toBeUndefined();
		await expect(
			scanInputs({ workflowsPath: resolve(workflowsPath) }, "checkout"),
		).rejects.toThrow(/repository-relative/);
	});

	it("refuses an empty or malformed trusted scan even in advisory mode", async () => {
		const scanner = new WorkflowScanner(workflowsPath);
		const results = await scanner.scanWorkflows();
		const command = new ScanCommand({ strictMode: false });
		await writeFile(file, "jobs: [");
		for (const trusted of [[], await scanner.scanWorkflows()]) {
			const result = await command.execute({ results, baseline: trusted });
			expect(result.exitCode).toBe(1);
			expect(result.error).toContain("Invalid baseline");
			expect(result.data.baseline).toBeUndefined();
		}
	});

	it("ignores moved lines, quote changes, separator style and owner/repository case", async () => {
		const [first] = original.report.results;
		if (!first) throw new Error("Missing fixture");
		first.file = `.\\${first.file.replaceAll("/", "\\")}`;
		await writeFile(baseline, JSON.stringify(original));
		await writeFile(
			file,
			`# moved line\n${steps("ACME/tools/setup@Release").replaceAll("'", "")}`,
		);
		const { result, text } = await scan({
			workflowsPath: resolve(workflowsPath),
		});
		expect(result.exitCode).toBe(0);
		const { report } = JSON.parse(text) as Envelope;
		expect(report.baseline).toEqual({ new: 0, existing: 1, resolved: 0 });
		expect(report.totalUnpinned).toBe(1);
		expect(report.summary.pinCoverage).toBe(0);
		expect(report.results[0]?.actions[0]).toMatchObject({
			line: 5,
			baselineStatus: "existing",
		});
	});

	it("matches each repeated occurrence once and keeps ordinary coverage", async () => {
		await writeFile(
			file,
			steps(action, action, `Acme/tools@${sha}`, "./local", "docker://alpine"),
		);
		const { result, text } = await scan();
		expect(result.exitCode).toBe(4);
		const { report } = JSON.parse(text) as Envelope;
		expect(report.baseline).toEqual({ new: 1, existing: 1, resolved: 0 });
		expect(report).toMatchObject({
			totalPinned: 1,
			totalUnpinned: 2,
			summary: { pinCoverage: 33.3 },
		});
		expect(report.results[0]?.actions.map((a) => a.baselineStatus)).toEqual([
			"existing",
			"new",
			undefined,
			undefined,
			undefined,
		]);

		await new ScanCommand({
			workflowsPath,
			outputFormat: "json",
			outputFile: baseline,
		}).execute();
		await writeFile(file, steps(action));
		const reduced = await scan();
		expect(reduced.result).toMatchObject({
			exitCode: 0,
			data: { baseline: { new: 0, existing: 1, resolved: 1 } },
		});
	});

	it.each([
		"Else/Tools/setup@Release",
		"Acme/Other/setup@Release",
		"Acme/Tools/SETUP@Release",
		"Acme/Tools/setup@release",
		"Acme/Tools/setup@refs/heads/Release",
		"Acme/Tools/setup@refs/tags/Release",
		"Acme/Tools/setup@1234567",
		`\${{ matrix.action }}`,
	])("counts %s as a new finding", async (ref) => {
		await writeFile(file, steps(ref));
		const { result } = await scan();
		expect(result).toMatchObject({
			exitCode: 4,
			data: { baseline: { new: 1, existing: 0, resolved: 1 } },
		});
	});

	it("treats file renames as new and reports fixed or removed findings as resolved", async () => {
		const next = join(workflowsPath, "next.yml");
		await rename(file, next);
		expect((await scan()).result.data.baseline).toEqual({
			new: 1,
			existing: 0,
			resolved: 1,
		});
		await writeFile(next, steps(`Acme/Tools/setup@${sha}`));
		expect((await scan()).result).toMatchObject({
			exitCode: 0,
			data: { baseline: { new: 0, existing: 0, resolved: 1 } },
		});
	});

	it("retains dynamic expressions, reusable workflows and skipped action types in an ordinary baseline", async () => {
		const mixed = `${steps("docker://alpine", "./local", `\${{ matrix.action }}`)}  call:\n    uses: acme/tools/.github/workflows/deploy.yml@main\n  local:\n    uses: ./.github/workflows/test.yml\n`;
		await writeFile(file, mixed);
		await new ScanCommand({
			workflowsPath,
			outputFormat: "json",
			outputFile: baseline,
		}).execute();
		const { result } = await scan();
		expect(result).toMatchObject({
			exitCode: 0,
			data: { totalActions: 5, baseline: { new: 0, existing: 2, resolved: 0 } },
		});
		await writeFile(file, mixed.replace("matrix.action", "matrix.other"));
		expect((await scan()).result.data.baseline).toEqual({
			new: 1,
			existing: 1,
			resolved: 1,
		});
	});

	it.each(["console", "markdown"] as const)(
		"retains full details in %s even when advisory",
		async (outputFormat) => {
			await writeFile(file, steps(action, "other/action@main"));
			const { result, text } = await scan({ strictMode: false, outputFormat });
			expect(result.exitCode).toBe(0);
			expect(text).toContain("1 new · 1 existing · 0 resolved");
			expect(text).toContain("Unpinned · existing");
			expect(text).toContain("Unpinned · new");
			expect(text).toContain(action);
			expect(text).toContain("other/action@main");
		},
	);

	it("fails empty and broken current scans without claiming resolutions, even when advisory", async () => {
		for (const input of ["jobs: [", null]) {
			if (input === null) await rm(file);
			else await writeFile(file, input);
			const { result, text } = await scan({ strictMode: false });
			expect(result.exitCode).toBe(1);
			expect(JSON.parse(text).report.baseline).toBeUndefined();
		}
	});

	it("writes a new comparison report without changing the trusted source", async () => {
		const outputFile = join(dir, "reports", "comparison.json");
		const { result, text } = await scan({ outputFile });
		expect(result.exitCode).toBe(0);
		expect(text).toBe("");
		expect(
			JSON.parse(await readFile(outputFile, "utf8")).report.baseline,
		).toEqual({ new: 0, existing: 1, resolved: 0 });
		expect(JSON.parse(await readFile(baseline, "utf8"))).toEqual(original);
	});

	it("rejects missing, malformed and self-overwriting baseline paths", async () => {
		const content = await readFile(baseline, "utf8");
		expect(
			(await scan({ outputFile: resolve(baseline) })).result.exitCode,
		).toBe(1);
		expect(await readFile(baseline, "utf8")).toBe(content);
		await writeFile(baseline, '{"token":"private-value"');
		const invalid = await scan();
		expect(invalid.result.exitCode).toBe(1);
		expect(invalid.result.error).not.toContain("private-value");
		await rm(baseline);
		expect((await scan()).result.exitCode).toBe(1);
	});

	it.each([
		"../ci.yml",
		"workflows/../ci.yml",
		"/ci.yml",
		"C:\\\\ci.yml",
		"\\\\server\\share\\ci.yml",
		"ci.json",
		"ci\n.yml",
		"",
	])("rejects invalid repository path %j", async (path) => {
		const [first] = original.report.results;
		if (!first) throw new Error("Missing fixture");
		first.file = path;
		await writeFile(baseline, JSON.stringify(original));
		expect((await scan()).result.exitCode).toBe(1);
	});

	it("rejects malformed, incompatible and contradictory baseline reports", async () => {
		const { report, metadata } = original;
		const [entry] = report.results;
		const ref = entry?.actions[0];
		if (!entry || !ref) throw new Error("Missing fixture");
		const changed = (updates: object) => ({
			...original,
			report: { ...report, ...updates },
		});
		const fileWith = (updates: object) =>
			changed({ results: [{ ...entry, ...updates }] });
		const invalid = [
			{},
			{ ...original, schemaVersion: "1.0.0" },
			{ ...original, generator: { name: "unknown", version: "1.0.0" } },
			{
				...original,
				metadata: { ...metadata, timestamp: "2020-01-01T00:00:00Z" },
			},
			changed({
				totalFiles: 0,
				totalUnpinned: 0,
				totalActions: 0,
				results: [],
			}),
			changed({ totalFiles: 2 }),
			changed({ totalUnpinned: 0 }),
			changed({ totalPinned: 1 }),
			changed({ totalActions: 2 }),
			changed({ results: [entry, { ...entry, file: `./${entry.file}` }] }),
			changed({ summary: { ...report.summary, pinCoverage: 100 } }),
			changed({ baseline: { new: 0, existing: 1, resolved: 0 } }),
			fileWith({ parseErrors: ["broken"] }),
			fileWith({ unpinnedCount: 0 }),
			fileWith({ pinnedCount: 1 }),
			fileWith({ actions: [ref, ref] }),
			...[
				null,
				{},
				{ uses: ref.uses },
				{ ...ref, line: 0 },
				{ ...ref, column: -1 },
				{ ...ref, sha },
				{ ...ref, kind: "local-action" },
				{ ...ref, ref: "wrong" },
				{ ...ref, raw: "other/tools@main" },
				{ ...ref, uses: "invalid" },
			].map((row) => fileWith({ actions: [row] })),
		];
		for (const data of invalid) {
			await writeFile(baseline, JSON.stringify(data));
			const { result, text } = await scan({ strictMode: false });
			expect(result.exitCode, JSON.stringify(data)).toBe(1);
			expect(result.error).toContain("baseline");
			expect(text).toBe("");
		}
	});
});
