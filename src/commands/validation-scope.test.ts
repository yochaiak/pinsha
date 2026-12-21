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
import { Resolver } from "../resolvers/resolver-interface.js";
import type { CLIOptions } from "../types/index.js";
import { ValidateCommand } from "./validate.js";

const workflow = ".github/workflows/main.yml";
const reusable = ".github/workflows/ci.yml";
const entry = ".github/actions/build/action.yml";
const custom = "tools/extra/action.yml";
const shared = "private/shared/action.yaml";
const sha = "a".repeat(40);
const pin = `org/tools/Setup@${sha}`;
const steps = (...uses: string[]) =>
	uses.map((value) => `      - uses: ${value}\n`).join("");
const job = (...uses: string[]) =>
	`jobs:\n  ci:\n    steps:\n${steps(...uses)}`;
const action = (...uses: string[]) =>
	`runs:\n  using: composite\n  steps:\n${steps(...uses)}`;

async function write(file: string, text: string) {
	await mkdir(dirname(file), { recursive: true });
	await writeFile(file, text);
}

async function validate(options: CLIOptions = {}) {
	vi.mocked(console.log).mockClear();
	const result = await new ValidateCommand({
		traceLocal: true,
		outputFormat: "json",
		checkTargets: true,
		...options,
	}).execute();
	const stdout = vi.mocked(console.log).mock.calls.flat().join("\n");
	const { schemaVersion, report } = JSON.parse(stdout);
	expect(schemaVersion).toBe("1.0.0");
	return { ...result, report, stdout };
}

describe("validation scope", () => {
	const original = process.cwd();
	const exitCode = process.exitCode;
	let root: string;

	beforeEach(async () => {
		root = await mkdtemp(join(tmpdir(), "pinsha-validation-scope-"));
		process.chdir(root);
		vi.spyOn(console, "log").mockImplementation(() => {});
		vi.spyOn(console, "error").mockImplementation(() => {});
		vi.spyOn(Resolver.prototype, "validateSha").mockResolvedValue({
			sha,
			treeSha: "root",
		});
		vi.spyOn(Resolver.prototype, "readDirectory").mockImplementation(
			async (_owner, _repo, tree) =>
				tree === "root"
					? { directories: new Map([["Setup", "nested"]]), files: new Set() }
					: { directories: new Map(), files: new Set(["action.yaml"]) },
		);
	});

	afterEach(async () => {
		process.chdir(original);
		process.exitCode = exitCode;
		vi.restoreAllMocks();
		await rm(root, { recursive: true, force: true });
	});

	it("checks each nested target once and keeps every source occurrence in order", async () => {
		await write(workflow, `jobs:\n  ci:\n    uses: ./${reusable}\n`);
		await write(reusable, job("./.github/actions/build"));
		await write(entry, action("$/private/shared"));
		await write(custom, action("./private/shared", pin));
		await write(shared, action(pin, pin.replace("Setup", "setup")));
		const scope = { repository: true, manifests: [custom], strictMode: true };
		const result = await validate({ ...scope, maxConcurrency: 8 });
		expect(result.exitCode).toBe(4);
		expect(result.report).toMatchObject({
			complete: true,
			totals: {
				files: 5,
				references: 7,
				skipped: 4,
				verified: 2,
				unverified: 1,
			},
			results: [
				{ file: entry, outcome: "skipped" },
				{ file: reusable, outcome: "skipped" },
				{ file: workflow, outcome: "skipped" },
				{
					file: shared,
					line: 4,
					outcome: "verified",
					target: "Setup/action.yaml",
				},
				{
					file: shared,
					line: 5,
					outcome: "unverified",
					code: "unresolved_ref",
				},
				{ file: custom, line: 4, outcome: "skipped" },
				{
					file: custom,
					line: 5,
					outcome: "verified",
					target: "Setup/action.yaml",
				},
			],
		});
		expect(Resolver.prototype.validateSha).toHaveBeenCalledExactlyOnceWith(
			"org",
			"tools",
			sha,
		);
		expect(Resolver.prototype.readDirectory).toHaveBeenCalledTimes(2);
		expect((await validate({ ...scope, maxConcurrency: 1 })).stdout).toBe(
			result.stdout,
		);
	});

	it("reports missing, unsafe and cyclic calls at their sources before any remote lookup", async () => {
		await write(
			workflow,
			job(pin, "./private/shared", "./missing", "../unsafe"),
		);
		await write(shared, action("./private/shared"));
		const result = await validate();
		expect(result.exitCode).toBe(1);
		expect(result.error).toContain(`${workflow}:6:15`);
		expect(result.report).toMatchObject({
			complete: false,
			results: [],
			errors: [
				{
					code: "input_error",
					file: workflow,
					line: 6,
					column: 15,
					message: expect.stringContaining("Missing action"),
				},
				{
					code: "input_error",
					file: workflow,
					line: 7,
					column: 15,
					message: expect.stringContaining("unsafe local"),
				},
				{
					code: "input_error",
					file: shared,
					line: 4,
					column: 15,
					message: expect.stringContaining("cycle"),
				},
			],
		});
		expect(Resolver.prototype.validateSha).not.toHaveBeenCalled();
		expect(Resolver.prototype.readDirectory).not.toHaveBeenCalled();
	});

	it("keeps parse and trace locations together and redacts credentials on an incomplete graph", async () => {
		await write(workflow, job(pin, "./private/shared", "./secret-token"));
		await write(shared, "runs: [");
		const result = await validate({ githubToken: "secret-token" });
		expect(result.exitCode).toBe(1);
		expect(result.report.errors).toMatchObject([
			{
				file: workflow,
				line: 6,
				message: expect.stringContaining("<redacted>"),
			},
			{ file: shared, line: 1, message: "Cannot parse workflow." },
		]);
		expect(result.stdout).not.toContain("secret-token");
		expect(Resolver.prototype.validateSha).not.toHaveBeenCalled();
	});

	it("rejects an escaping manifest before starting repository checks", async () => {
		await write(workflow, job(pin));
		const result = await validate({
			traceLocal: false,
			repository: true,
			manifests: ["../outside/action.yml"],
		});
		expect(result.exitCode).toBe(1);
		expect(result.error).toContain("repository-relative");
		expect(result.report.complete).toBe(false);
		expect(Resolver.prototype.validateSha).not.toHaveBeenCalled();
	});

	it("protects a rejected explicit input from its report and permits a separate output", async () => {
		const input = '{"private":true}\n';
		await writeFile("package.json", input);
		const validation: CLIOptions = {
			files: ["./package.json"],
			outputFormat: "json",
		};
		const collision = await new ValidateCommand({
			...validation,
			outputFile: "package.json",
		}).execute();
		expect(collision.exitCode).toBe(1);
		expect(collision.error).toContain("Cannot overwrite an input file");
		expect(await readFile("package.json", "utf8")).toBe(input);
		const separate = await new ValidateCommand({
			...validation,
			outputFile: "validation.json",
		}).execute();
		expect(separate.exitCode).toBe(1);
		expect(JSON.parse(await readFile("validation.json", "utf8"))).toMatchObject(
			{
				report: { complete: false },
			},
		);
		expect(Resolver.prototype.validateSha).not.toHaveBeenCalled();
	});

	it.skipIf(process.platform === "win32")(
		"protects a workflow when a report path traverses a symlink before its parent segment",
		async () => {
			const input = job("org/tools@v1");
			await write(workflow, input);
			await mkdir(".github/workflows/nested");
			await symlink(join(root, ".github/workflows/nested"), ".github/alias");
			const result = await new ValidateCommand({
				files: [workflow],
				outputFormat: "json",
				outputFile: ".github/alias/../main.yml",
			}).execute();
			expect(result.exitCode).toBe(1);
			expect(result.error).toContain("Cannot overwrite an input file");
			expect(await readFile(workflow, "utf8")).toBe(input);
		},
	);
});
