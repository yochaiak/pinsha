import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { ValidateCommand } from "./validate.js";
import type { CLIOptions } from "../types/index.js";

describe("ValidateCommand", () => {
	const fixturesPath = path.join(process.cwd(), "tests/fixtures/workflows");
	
	describe("smoke tests", () => {
		it("should validate pinned workflow successfully", async () => {
			const options: CLIOptions = {
				workflowsPath: fixturesPath,
				verbose: false,
				includeOnlyActions: ["actions/checkout", "actions/setup-node"],
			};

			const command = new ValidateCommand(options);
			const result = await command.execute();

			expect(result.success).toBe(true);
			expect(result.data.valid).toBeGreaterThan(0);
		});

		it("should detect unpinned actions", async () => {
			const options: CLIOptions = {
				workflowsPath: fixturesPath,
				verbose: false,
			};

			const command = new ValidateCommand(options);
			const result = await command.execute();

			expect(result.success).toBe(true);
			expect(result.data.unpinned).toBeGreaterThan(0);
		});

		it("should fail in strict mode with unpinned actions", async () => {
			const options: CLIOptions = {
				workflowsPath: fixturesPath,
				strictMode: true,
				verbose: false,
				excludeActions: ["actions/checkout", "actions/setup-node", "actions/upload-artifact"],
			};

			const command = new ValidateCommand(options);
			const result = await command.execute();

			// In strict mode, unpinned actions cause non-zero exit code
			expect(result.exitCode).not.toBe(0);
		});

		it("should detect unpinned actions in mixed workflow", async () => {
			const options: CLIOptions = {
				workflowsPath: fixturesPath,
				verbose: false,
			};

			const command = new ValidateCommand(options);
			const result = await command.execute();

			expect(result.success).toBe(true);
			// Mixed workflow has unpinned actions
			expect(result.data.unpinned).toBeGreaterThan(0);
		});

		it("should handle action filters", async () => {
			const options: CLIOptions = {
				workflowsPath: fixturesPath,
				verbose: false,
				excludeActions: ["actions/cache", "actions/deploy-pages"],
			};

			const command = new ValidateCommand(options);
			const result = await command.execute();

			expect(result.success).toBe(true);
			// Should exclude specified actions from validation
		});

		it("should skip local and docker actions", async () => {
			const options: CLIOptions = {
				workflowsPath: fixturesPath,
				verbose: false,
			};

			const command = new ValidateCommand(options);
			const result = await command.execute();

			expect(result.success).toBe(true);
			// Local and docker actions should be counted but not affect validation
			const total = result.data.valid + result.data.unpinned + result.data.invalid;
			expect(total).toBeGreaterThan(0);
		});

		it("should provide detailed issue breakdown", async () => {
			const options: CLIOptions = {
				workflowsPath: fixturesPath,
				verbose: false,
			};

			const command = new ValidateCommand(options);
			const result = await command.execute();

			expect(result.success).toBe(true);
			// Check for the properties that exist
			expect(result.data).toBeDefined();
			expect(result.data).toHaveProperty("valid");
			expect(result.data).toHaveProperty("unpinned");
			expect(result.data).toHaveProperty("invalid");
			expect(result.data).toHaveProperty("offenders");
		});

		it("should handle empty workflows directory", async () => {
			const options: CLIOptions = {
				workflowsPath: "/tmp/empty_workflows_" + Date.now(),
				verbose: false,
			};

			const command = new ValidateCommand(options);
			const result = await command.execute();

			// Should handle gracefully
			expect(result.success).toBe(false);
			expect(result.error).toContain("Workflow directory not found");
		});
	});
});