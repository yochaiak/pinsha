import { mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Resolver } from "../resolvers/resolver-interface.js";
import { ScanCommand } from "./scan.js";
import { updateCommand } from "./update.js";
import { scanInputs } from "./workflows.js";

describe("individual file scope", () => {
	const originalCode = process.exitCode;
	const from = "a".repeat(40);
	const to = "b".repeat(40);
	const request = { repository: "demo/tool", from, to };
	let dir: string;
	let file: string;
	beforeEach(async () => {
		dir = await mkdtemp(join(process.cwd(), ".pinsha-scope-"));
		file = relative(process.cwd(), join(dir, "action.yml"))
			.split(sep)
			.join("/");
		vi.spyOn(console, "error").mockImplementation(() => {});
		vi.spyOn(console, "log").mockImplementation(() => {});
		vi.spyOn(process.stdout, "write").mockImplementation(() => true);
	});
	afterEach(async () => {
		process.exitCode = originalCode;
		vi.restoreAllMocks();
		await rm(dir, { recursive: true, force: true });
	});

	it.each([
		{ repository: true },
		{ manifests: ["action.yml"] },
		{ workflowsPath: "other" },
	])("rejects conflicting programmatic settings %j", async (other) => {
		await expect(
			scanInputs({ files: ["action.yml"], ...other }),
		).rejects.toThrow(/Use --file without/);
	});

	it("checks selected manifest shape and recommends a preview scoped to the same files", async () => {
		const scan = new ScanCommand({ files: [file] });
		await writeFile(file, "jobs: {}\n");
		expect((await scan.execute()).error).toContain("Expected a composite");
		await writeFile(
			file,
			"runs: {using: composite, steps: [{uses: demo/tool@v1}]}\n",
		);
		expect((await scan.execute()).warnings[0]).toContain(
			"pin --file PATH --patch",
		);
		await writeFile(
			file,
			`runs: {using: composite, steps: [{uses: demo/tool@${from}}]}\n`,
		);
		expect((await scan.execute()).warnings[0]).toContain(
			"validate --file PATH",
		);
	});

	it("rechecks a selected input after target verification and withholds a stale patch", async () => {
		await writeFile(
			file,
			`runs: {using: composite, steps: [{uses: demo/tool@${from}}]}\n`,
		);
		vi.spyOn(Resolver.prototype, "validateSha").mockImplementationOnce(
			async () => {
				await unlink(file);
				return { sha: to, treeSha: from };
			},
		);
		vi.spyOn(Resolver.prototype, "readDirectory").mockResolvedValue({
			files: new Set(["action.yml"]),
			directories: new Map(),
		});
		await updateCommand(request, { files: [file] });
		expect(process.exitCode).toBe(1);
		expect(console.error).toHaveBeenCalledWith(
			expect.stringContaining("Selected file changed"),
		);
		expect(process.stdout.write).not.toHaveBeenCalled();
	});

	it("reports the file selection when no pin matches", async () => {
		await writeFile(file, "runs: {using: node24, main: index.js}\n");
		const scan = await new ScanCommand({ files: [file] }).execute();
		expect(scan.warnings[0]).toContain("--file selection");
		await updateCommand(request, { files: [file] });
		expect(process.exitCode).toBe(2);
		expect(console.error).toHaveBeenCalledWith(
			expect.stringContaining("--file selection"),
		);
	});
});
