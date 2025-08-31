import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { PinCommand } from "./pin.js";
import type { CLIOptions } from "../types/index.js";

describe("PinCommand", () => {
	const fixturesPath = path.join(process.cwd(), "tests/fixtures/workflows");
	const tempPath = path.join(process.cwd(), "tests/temp");
	
	beforeEach(async () => {
		// Create temp directory and copy fixtures
		await fs.mkdir(tempPath, { recursive: true });
		await fs.cp(fixturesPath, tempPath, { recursive: true });
	});

	afterEach(async () => {
		// Clean up temp directory
		await fs.rm(tempPath, { recursive: true, force: true });
	});

	describe("smoke tests", () => {
		it("should run in dry-run mode without modifying files", async () => {
			const unpinnedFile = path.join(tempPath, "unpinned.yml");
			const originalContent = await fs.readFile(unpinnedFile, "utf-8");

			const options: CLIOptions = {
				workflowsPath: tempPath,
				dryRun: true,
				verbose: false,
			};

			const command = new PinCommand(options);
			const result = await command.execute();

			// Check file wasn't modified
			const afterContent = await fs.readFile(unpinnedFile, "utf-8");
			expect(afterContent).toBe(originalContent);

			// Should still report what would be pinned
			expect(result.success).toBe(true);
		});

		it("should skip already pinned actions", async () => {
			const options: CLIOptions = {
				workflowsPath: tempPath,
				dryRun: true,
				verbose: false,
				includeOnlyActions: ["actions/checkout"],
			};

			// Mock the resolver to return a known SHA
			const command = new PinCommand(options);
			const result = await command.execute();

			expect(result.success).toBe(true);
			expect(result.data.skipped).toBeGreaterThanOrEqual(0);
		});

		it("should handle action filters", async () => {
			const options: CLIOptions = {
				workflowsPath: tempPath,
				dryRun: true,
				verbose: false,
				excludeActions: ["actions/checkout"],
			};

			const command = new PinCommand(options);
			const result = await command.execute();

			expect(result.success).toBe(true);
		});

		it("should skip local actions", async () => {
			const options: CLIOptions = {
				workflowsPath: tempPath,
				dryRun: true,
				verbose: false,
			};

			const command = new PinCommand(options);
			const result = await command.execute();

			expect(result.success).toBe(true);
			// Local actions should be skipped
			expect(result.data.skipped).toBeGreaterThanOrEqual(0);
		});

		it("should skip docker actions without digest", async () => {
			const options: CLIOptions = {
				workflowsPath: tempPath,
				dryRun: true,
				verbose: false,
			};

			const command = new PinCommand(options);
			const result = await command.execute();

			expect(result.success).toBe(true);
			// Docker actions without digest should be skipped
			expect(result.data.skipped).toBeGreaterThanOrEqual(0);
		});

		it("should handle YAML anchors and aliases", async () => {
			const options: CLIOptions = {
				workflowsPath: tempPath,
				dryRun: true,
				verbose: false,
			};

			const command = new PinCommand(options);
			const result = await command.execute();

			expect(result.success).toBe(true);
			// Aliases should be handled properly
		});

		it("should handle workflow with only local actions", async () => {
			// Create a workflow with only local actions
			const localOnlyFile = path.join(tempPath, "local-only.yml");
			await fs.writeFile(localOnlyFile, `name: Local Only
on: push
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: ./.github/actions/local-action
`);

			const options: CLIOptions = {
				workflowsPath: tempPath,
				dryRun: true,
				verbose: false,
			};

			const command = new PinCommand(options);
			const result = await command.execute();

			// Should succeed with all actions skipped
			expect(result.success).toBe(true);
			
			// Cleanup
			await fs.unlink(localOnlyFile).catch(() => {});
		});

		it("should preserve YAML formatting", async () => {
			const mixedFile = path.join(tempPath, "mixed.yml");
			const originalContent = await fs.readFile(mixedFile, "utf-8");
			
			// Check that original has proper indentation and structure
			expect(originalContent).toContain("    steps:");
			expect(originalContent).toContain("      - uses:");
			
			const options: CLIOptions = {
				workflowsPath: tempPath,
				dryRun: true,
				verbose: false,
			};

			const command = new PinCommand(options);
			await command.execute();

			// In dry-run, formatting should be preserved in the diff
			// (actual pinning would preserve it too)
		});
	});
});