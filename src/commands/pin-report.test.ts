import { hash } from "node:crypto";
import {
	link,
	mkdir,
	mkdtemp,
	readFile,
	rm,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Resolver } from "../resolvers/resolver-interface.js";
import type { CLIOptions, LookupResult } from "../types/index.js";
import * as fileUtils from "../utils/file-utils.js";
import { getPackageVersion } from "../utils/version.js";
import { PinCommand } from "./pin.js";

const sha = "f".repeat(40);
const file = ".github/workflows/test.yml";
const pinReportPath = "reports/review.json";
const use = "org/tool/setup@v1";
const steps = (...refs: string[]) =>
	"jobs:\n  test:\n    steps:\n" +
	refs.map((ref) => `      - uses: ${ref}\n`).join("");
const resolved = new Map([["v1", { sha }]]);

function preview(options: CLIOptions = {}) {
	return new PinCommand({ pinReportPath, patch: true, ...options }).execute();
}

async function report() {
	return JSON.parse(await readFile(pinReportPath, "utf8")).report;
}

describe("pin preview JSON", () => {
	const original = process.cwd();
	const exitCode = process.exitCode;
	let root: string;
	beforeEach(async () => {
		root = await mkdtemp(join(tmpdir(), "pinsha-review-"));
		process.chdir(root);
		await mkdir(".github/workflows", { recursive: true });
		await writeFile(file, steps(use));
		vi.spyOn(Resolver.prototype, "resolveBatch").mockResolvedValue(resolved);
		vi.spyOn(process.stdout, "write").mockImplementation(() => true);
		vi.spyOn(console, "log").mockImplementation(() => {});
		vi.spyOn(console, "error").mockImplementation(() => {});
	});
	afterEach(async () => {
		process.chdir(original);
		process.exitCode = exitCode;
		vi.restoreAllMocks();
		await rm(root, { recursive: true, force: true });
	});

	it("pairs the actual patch bytes with sorted source rows, including anchors and clean inputs", async () => {
		const clean = ".github/workflows/clean.yml";
		await writeFile(
			clean,
			steps("./local", "docker://alpine", `org/tool@${sha}`),
		);
		await writeFile(file, steps(`&tool ${use}`, "*tool"));
		expect((await preview()).exitCode).toBe(0);
		expect(Resolver.prototype.resolveBatch).toHaveBeenCalledExactlyOnceWith(
			"org",
			"tool",
			["v1"],
		);
		const bytes = String(vi.mocked(process.stdout.write).mock.calls[0]?.[0]);
		expect(bytes).toContain(`&tool org/tool/setup@${sha}`);
		const saved = JSON.parse(await readFile(pinReportPath, "utf8"));
		expect(saved).toMatchObject({
			schemaVersion: "1.0.0",
			command: "pin",
			mode: "patch",
			generator: { name: "pinsha", version: await getPackageVersion() },
			report: {
				complete: true,
				patchSha256: hash("sha256", bytes),
				totals: {
					files: 2,
					references: 5,
					proposed: 1,
					skipped: 4,
					manual: 0,
					failed: 0,
				},
				results: [
					{ file: clean, outcome: "skipped", code: "local" },
					{ file: clean, outcome: "skipped", code: "docker" },
					{ file: clean, outcome: "skipped", code: "already_pinned" },
					{
						file,
						line: 4,
						column: 21,
						uses: use,
						outcome: "proposed",
						sha,
						commitUrl: `https://github.com/org/tool/commit/${sha}`,
					},
					{ file, line: 5, uses: use, outcome: "skipped", code: "alias" },
				],
				errors: [],
			},
		});
	});

	it("retains retry advice and manual work across partial dry runs without exposing credentials or source text", async () => {
		const token = "private-test-key";
		await writeFile(
			file,
			`${steps(
				use,
				`org/tool@${token}`,
				`org/tool@\${{ matrix.tag }}`,
				"docker://user:secret@registry.example/image",
			)}# private source text\n`,
		);
		vi.mocked(Resolver.prototype.resolveBatch).mockResolvedValue(
			new Map<string, LookupResult>([
				["v1", { sha }],
				[token, { code: "rate_limited", retryAfterSeconds: 45 }],
			]),
		);
		expect(
			(await preview({ patch: false, dryRun: true, githubToken: token }))
				.exitCode,
		).toBe(3);
		const text = await readFile(pinReportPath, "utf8");
		expect(text).not.toMatch(
			/private-test-key|private source text|user:secret/,
		);
		expect(JSON.parse(text)).toMatchObject({
			mode: "dry-run",
			report: {
				complete: false,
				totals: { proposed: 1, failed: 1, manual: 1, skipped: 1 },
				results: [
					{ outcome: "proposed", sha },
					{
						outcome: "failed",
						uses: "org/tool@<redacted>",
						code: "rate_limited",
						retryAfterSeconds: 45,
						message: expect.stringContaining("45s"),
					},
					{ outcome: "manual", code: "dynamic" },
					{ outcome: "skipped", code: "docker" },
				],
			},
		});
		expect((await report()).patchSha256).toBeUndefined();
	});

	it("records unsafe YAML edits separately from failed lookups and withholds the whole patch", async () => {
		await writeFile(
			file,
			steps(use, "org/tool@abcdef1", "&shared org/tool@v1") +
				"      - run: *shared\n",
		);
		expect((await preview()).exitCode).toBe(2);
		expect(await report()).toMatchObject({
			complete: false,
			results: [
				{ outcome: "proposed" },
				{ outcome: "failed", code: "unresolved_ref" },
				{ outcome: "manual", code: "unsafe_edit" },
			],
		});
		expect(process.stdout.write).not.toHaveBeenCalled();
	});

	it("replaces stale reviews with safe parse errors before making any lookup", async () => {
		await mkdir("reports");
		await writeFile(pinReportPath, '{"complete":true}');
		await writeFile(file, "jobs: [private-source");
		expect((await preview()).exitCode).toBe(1);
		expect(await report()).toMatchObject({
			complete: false,
			results: [],
			errors: [
				{
					file,
					line: 1,
					code: "input_error",
					message: "Cannot parse workflow.",
				},
			],
		});
		expect(Resolver.prototype.resolveBatch).not.toHaveBeenCalled();
		expect(process.stdout.write).not.toHaveBeenCalled();
	});

	it("reports each affected source when a file changed during resolution", async () => {
		await writeFile(file, steps(use, use, "./local"));
		vi.mocked(Resolver.prototype.resolveBatch).mockImplementationOnce(
			async () => {
				await writeFile(file, steps(use));
				return resolved;
			},
		);
		expect((await preview()).exitCode).toBe(2);
		expect(await report()).toMatchObject({
			complete: false,
			totals: { failed: 2, skipped: 1, proposed: 0, references: 3 },
			errors: [{ file, code: "preview_error" }],
			results: [
				{ outcome: "failed", line: 4, code: "preview_error" },
				{ outcome: "failed", line: 5, code: "preview_error" },
				{ outcome: "skipped", line: 6 },
			],
		});
		expect(process.stdout.write).not.toHaveBeenCalled();
	});

	it("never emits a patch when the report destination becomes unusable during resolution", async () => {
		vi.mocked(Resolver.prototype.resolveBatch).mockImplementationOnce(
			async () => {
				await mkdir(pinReportPath, { recursive: true });
				return resolved;
			},
		);
		expect((await preview()).exitCode).toBe(1);
		expect(process.stdout.write).not.toHaveBeenCalled();
		expect(await readFile(file, "utf8")).toBe(steps(use));
	});

	it("withholds the patch if the final atomic write fails", async () => {
		await mkdir("reports");
		await writeFile(pinReportPath, "previous review");
		vi.spyOn(fileUtils, "writeAtomic").mockRejectedValueOnce(
			new Error("Cannot save review"),
		);
		const result = await preview({ sshKeyPath: "unused-key" });
		expect(result.exitCode).toBe(1);
		expect(result.error).toBe("Cannot save review");
		expect(fileUtils.writeAtomic).toHaveBeenCalledOnce();
		expect(process.stdout.write).not.toHaveBeenCalled();
		expect(await readFile(pinReportPath, "utf8")).toBe("previous review");
	});

	it("protects explicit inputs, credential aliases and workflow sources before resolution", async () => {
		await mkdir("reports");
		await writeFile("config.json", "{}");
		await link("config.json", pinReportPath);
		for (const options of [
			{ pinReportPath: file },
			{ config: "config.json" },
			{ sshKeyPath: "config.json" },
			{ knownHostsPath: "config.json" },
			{ patch: false },
			{ pinReportPath: "-" },
			{ pinReportPath: " " },
		])
			expect((await preview(options)).exitCode).toBe(1);
		expect(Resolver.prototype.resolveBatch).not.toHaveBeenCalled();
		expect(await readFile(file, "utf8")).toBe(steps(use));
		expect(await readFile(pinReportPath, "utf8")).toBe("{}");
	});

	it("records a complete empty patch without a digest or any GitHub requests", async () => {
		await writeFile(file, steps(`org/tool@${sha}`));
		expect((await preview()).exitCode).toBe(0);
		const review = await report();
		expect(review).toMatchObject({
			complete: true,
			totals: { proposed: 0, skipped: 1 },
		});
		expect(review.patchSha256).toBeUndefined();
		expect(process.stdout.write).not.toHaveBeenCalled();
		expect(Resolver.prototype.resolveBatch).not.toHaveBeenCalled();
	});
});
