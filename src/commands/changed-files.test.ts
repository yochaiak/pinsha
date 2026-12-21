import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RepositoryDiscovery } from "../core/discovery.js";
import { Resolver } from "../resolvers/resolver-interface.js";
import { checkReportPath } from "../utils/file-utils.js";
import { noChangedInputs } from "../utils/report-metrics.js";
import { PinCommand } from "./pin.js";
import { ScanCommand } from "./scan.js";
import { updateCommand } from "./update.js";
import { ValidateCommand } from "./validate.js";

const changedFrom = "HEAD~1";
const scope = { changedFrom, strictMode: true };
const request = {
	repository: "demo/tool",
	from: "a".repeat(40),
	to: "b".repeat(40),
};
const manifest = "runs: {using: composite, steps: [{uses: demo/tool@v1}]}\n";

describe("commands scoped to changed files", () => {
	const saved = process.exitCode;
	let directory: string;
	let file: string;

	beforeEach(async () => {
		directory = await mkdtemp(join(process.cwd(), ".pinsha-compare-"));
		file = relative(process.cwd(), join(directory, "action.yml"))
			.split(sep)
			.join("/");
		await writeFile(file, manifest);
		vi.spyOn(RepositoryDiscovery.prototype, "changedFiles").mockResolvedValue(
			[],
		);
		vi.spyOn(console, "log").mockImplementation(() => {});
		vi.spyOn(console, "error").mockImplementation(() => {});
		vi.spyOn(process.stdout, "write").mockImplementation(() => true);
	});
	afterEach(async () => {
		process.exitCode = saved;
		vi.restoreAllMocks();
		await rm(directory, { recursive: true, force: true });
	});

	it("treats an empty comparison as success, including strict SARIF and JSON", async () => {
		const outputFile = join(directory, "scan.sarif");
		const scan = await new ScanCommand({
			...scope,
			outputFormat: "sarif",
			outputFile,
		}).execute();
		expect(scan).toMatchObject({
			exitCode: 0,
			warnings: [noChangedInputs],
			data: { totalFiles: 0, pinCoverage: null },
		});
		expect(
			JSON.parse(await readFile(outputFile, "utf8")).runs[0].invocations[0],
		).toMatchObject({
			executionSuccessful: true,
			toolExecutionNotifications: [],
		});
		const validate = await new ValidateCommand({
			...scope,
			outputFormat: "json",
		}).execute();
		expect(validate.exitCode).toBe(0);
		expect(
			JSON.parse(vi.mocked(console.log).mock.calls[0]?.[0]).report.complete,
		).toBe(true);
		const pin = await new PinCommand({ ...scope, patch: true }).execute();
		expect(pin.exitCode).toBe(0);
		await updateCommand(request, scope);
		expect(process.exitCode).toBe(0);
		expect(process.stdout.write).not.toHaveBeenCalled();
		expect(
			vi
				.mocked(console.error)
				.mock.calls.filter(([text]) => text === noChangedInputs),
		).toHaveLength(4);
	});

	it("keeps review hints scoped and distinguishes unmatched pins from an empty comparison", async () => {
		vi.mocked(RepositoryDiscovery.prototype.changedFiles).mockResolvedValue([
			file,
		]);
		const scan = new ScanCommand(scope);
		expect((await scan.execute()).warnings[0]).toContain(
			"pin --changed-from BASE",
		);
		await updateCommand(request, scope);
		expect(process.exitCode).toBe(2);
		expect(console.error).toHaveBeenCalledWith(
			expect.stringContaining("--changed-from selection"),
		);
		await writeFile(file, manifest.replace("@v1", `@${request.from}`));
		expect((await scan.execute()).warnings[0]).toContain(
			"validate --changed-from BASE",
		);
		await writeFile(file, "runs: {using: node24, main: index.js}\n");
		expect((await scan.execute()).warnings[0]).toContain(
			"--changed-from selection",
		);
	});

	it("checks update arguments before Git and does not mistake a bad base for no changes", async () => {
		vi.mocked(RepositoryDiscovery.prototype.changedFiles).mockRejectedValue(
			new Error("Bad Git base"),
		);
		await updateCommand({ ...request, to: "main" }, scope);
		expect(process.exitCode).toBe(1);
		expect(RepositoryDiscovery.prototype.changedFiles).not.toHaveBeenCalled();
		await updateCommand(request, scope);
		expect(process.exitCode).toBe(1);
		expect(console.error).toHaveBeenCalledWith(
			expect.stringContaining("Bad Git base"),
		);
		expect(await new ScanCommand(scope).execute()).toMatchObject({
			exitCode: 1,
		});
		expect(await new PinCommand(scope).execute()).toMatchObject({
			exitCode: 1,
		});
		expect(await new ValidateCommand(scope).execute()).toMatchObject({
			exitCode: 1,
		});
		expect(console.error).not.toHaveBeenCalledWith(noChangedInputs);
	});

	it("rechecks changed paths after resolution and again before direct writes", async () => {
		vi.mocked(RepositoryDiscovery.prototype.changedFiles).mockResolvedValue([
			file,
		]);
		const check = vi
			.spyOn(RepositoryDiscovery.prototype, "find")
			.mockResolvedValueOnce(file)
			.mockResolvedValue(undefined);
		vi.spyOn(Resolver.prototype, "resolveBatch").mockResolvedValue(
			new Map([["v1", { sha: request.from }]]),
		);
		const pin = await new PinCommand(scope).execute();
		expect(pin.exitCode).toBe(2);
		expect(check).toHaveBeenCalledTimes(2);
		expect(await readFile(file, "utf8")).toBe(manifest);
		await writeFile(file, manifest.replace("@v1", `@${request.from}`));
		vi.spyOn(Resolver.prototype, "validateSha").mockResolvedValue({
			sha: request.to,
			treeSha: request.from,
		});
		vi.spyOn(Resolver.prototype, "readDirectory").mockResolvedValue({
			files: new Set(["action.yml"]),
			directories: new Map(),
		});
		await updateCommand(request, scope);
		expect(process.exitCode).toBe(1);
		expect(check).toHaveBeenCalledTimes(3);
		expect(process.stdout.write).not.toHaveBeenCalled();
	});

	it("protects absent checkout inputs but allows unrelated YAML report destinations", async () => {
		for (const name of [
			"action.yml",
			"./src/../tools/action.yaml",
			".github/workflows/sub/job.YML",
		])
			await expect(checkReportPath(name, [], scope)).rejects.toThrow(
				/Cannot overwrite/,
			);
		await expect(
			checkReportPath(join(directory, "report.yml"), [], scope),
		).resolves.toBeUndefined();
		await expect(
			checkReportPath("invalid\0name.yml", [], scope),
		).rejects.toThrow();
	});
});
