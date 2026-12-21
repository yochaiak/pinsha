import * as fs from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RepositoryDiscovery } from "../core/discovery.js";
import { Resolver } from "../resolvers/resolver-interface.js";
import { PinCommand } from "./pin.js";
import { updateCommand } from "./update.js";

const from = "a".repeat(40);
const sha = "b".repeat(40);
const request = { repository: "demo/tools", from, to: sha };
const manifest = `runs:
  using: composite
  steps:
    - uses: demo/tools@v1
    - uses: demo/tools@${from}
    - uses: ./outside-selection
`;

describe("repository edit selection", () => {
	const previous = process.exitCode;
	let directory: string;
	let first: string;
	let later: string;
	beforeEach(async () => {
		directory = relative(
			process.cwd(),
			await fs.mkdtemp(join(process.cwd(), ".pinsha-edit-")),
		)
			.split(sep)
			.join("/");
		first = `${directory}/first/action.yml`;
		later = `${directory}/last/action.yaml`;
		await fs.mkdir(`${directory}/first`);
		await fs.mkdir(`${directory}/last`);
		await fs.writeFile(first, manifest);
		await fs.writeFile(later, manifest);
		// Isolate command tests from the project's real editable workflows.
		vi.spyOn(RepositoryDiscovery.prototype, "files").mockResolvedValue([
			first,
			later,
		]);
		vi.spyOn(process.stdout, "write").mockImplementation(() => true);
		vi.spyOn(console, "log").mockImplementation(() => {});
		vi.spyOn(console, "error").mockImplementation(() => {});
		vi.spyOn(Resolver.prototype, "resolveBatch").mockResolvedValue(
			new Map([["v1", { sha }]]),
		);
		vi.spyOn(Resolver.prototype, "validateSha").mockResolvedValue({
			sha,
			treeSha: from,
		});
		vi.spyOn(Resolver.prototype, "readDirectory").mockResolvedValue({
			files: new Set(["action.yml"]),
			directories: new Map(),
		});
	});

	afterEach(async () => {
		process.exitCode = previous;
		vi.restoreAllMocks();
		await fs.rm(directory, { recursive: true, force: true });
	});

	it.each([
		"runs: [",
		"runs: {using: composite, steps: [{uses: invalid}]}",
		"runs: {using: composite}",
		"runs: {using: node24}",
		"runs: {using: docker}",
		"jobs: {ci: {steps: [{uses: demo/tools@v1}]}}",
	])(
		"rejects a malformed later manifest before any lookup or write: %s",
		async (content) => {
			await fs.writeFile(later, content);
			const options = { repository: true };
			const result = await new PinCommand(options).execute();
			expect(result.exitCode).toBe(1);
			expect(result.error).toContain(later);
			await updateCommand(request, options);
			expect(process.exitCode).toBe(1);
			expect(Resolver.prototype.resolveBatch).not.toHaveBeenCalled();
			expect(Resolver.prototype.validateSha).not.toHaveBeenCalled();
			expect(process.stdout.write).not.toHaveBeenCalled();
			expect(await fs.readFile(first, "utf8")).toBe(manifest);
		},
	);

	it.each([
		"runs: {using: node24, main: dist/index.js}",
		"runs: {using: docker, image: Dockerfile}",
	])(
		"accepts a leaf action without following local references: %s",
		async (leaf) => {
			await fs.writeFile(later, leaf);
			const options = {
				repository: true,
				manifests: [first],
				traceLocal: true,
				patch: true,
			};
			const result = await new PinCommand(options).execute();
			expect(result.exitCode).toBe(0);
			expect(RepositoryDiscovery.prototype.files).toHaveBeenCalledWith([first]);
			expect(process.stdout.write).toHaveBeenCalledExactlyOnceWith(
				expect.stringContaining(`+    - uses: demo/tools@${sha}`),
			);
			vi.mocked(process.stdout.write).mockClear();
			await updateCommand(request, options);
			expect(process.exitCode).toBe(0);
			expect(process.stdout.write).toHaveBeenCalledExactlyOnceWith(
				expect.stringContaining(`-    - uses: demo/tools@${from}`),
			);
			expect(await fs.readFile(first, "utf8")).toBe(manifest);
			expect(await fs.readFile(later, "utf8")).toBe(leaf);
		},
	);

	it.each([
		{ manifests: ["action.yml"] },
		{ repository: true, workflowsPath: "other" },
	])("rejects an ambiguous selection before discovery: %j", async (options) => {
		expect((await new PinCommand(options).execute()).exitCode).toBe(1);
		await updateCommand(request, options);
		expect(process.exitCode).toBe(1);
		expect(RepositoryDiscovery.prototype.files).not.toHaveBeenCalled();
		expect(Resolver.prototype.resolveBatch).not.toHaveBeenCalled();
	});

	it("rechecks parent directories after network resolution before a direct write", async () => {
		vi.mocked(RepositoryDiscovery.prototype.files).mockResolvedValue([first]);
		vi.mocked(Resolver.prototype.resolveBatch).mockImplementationOnce(
			async () => {
				await fs.rename(`${directory}/first`, `${directory}/renamed`);
				await fs.symlink(
					join(process.cwd(), directory, "renamed"),
					`${directory}/first`,
					process.platform === "win32" ? "junction" : "dir",
				);
				return new Map([["v1", { sha }]]);
			},
		);
		const result = await new PinCommand({ repository: true }).execute();
		expect(result.exitCode).toBe(2);
		expect(result.warnings[0]).toMatch(/symbolic link/);
		expect(await fs.readFile(first, "utf8")).toBe(manifest);
	});

	it("rejects the whole update if a selected manifest disappears during verification", async () => {
		vi.mocked(Resolver.prototype.validateSha).mockImplementationOnce(
			async () => {
				await fs.unlink(later);
				return { sha, treeSha: from };
			},
		);
		await updateCommand(request, { repository: true });
		expect(process.exitCode).toBe(1);
		expect(process.stdout.write).not.toHaveBeenCalled();
		expect(console.error).toHaveBeenCalledWith(
			expect.stringContaining("Selected file changed"),
		);
	});
});
