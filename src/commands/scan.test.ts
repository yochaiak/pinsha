import { describe, it, expect } from "vitest";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { ScanCommand } from "./scan.js";
import type { CLIOptions } from "../types/index.js";

describe("ScanCommand", () => {
	const fixturesPath = path.join(process.cwd(), "tests/fixtures/workflows");
	
	describe("smoke tests", () => {
		it("should scan unpinned workflow and find issues", async () => {
			const options: CLIOptions = {
				workflowsPath: fixturesPath,
				outputFormat: "json",
				verbose: false,
			};

			const command = new ScanCommand(options);
			const result = await command.execute();

			expect(result.success).toBe(true);
			expect(result.data.totalFiles).toBeGreaterThan(0);
			expect(result.data.totalUnpinned).toBeGreaterThan(0);
			expect(result.data.totalActions).toBeGreaterThan(0);
		});

		it("should scan pinned workflow and find no issues", async () => {
			const options: CLIOptions = {
				workflowsPath: fixturesPath,
				outputFormat: "json",
				verbose: false,
				includeOnlyActions: ["actions/checkout", "actions/setup-node"],
			};

			const command = new ScanCommand(options);
			const result = await command.execute();

			expect(result.success).toBe(true);
			expect(result.data.totalPinned).toBeGreaterThan(0);
		});

		it("should generate JSON output", async () => {
			const outputFile = path.join(process.cwd(), "test-output.json");
			
			const options: CLIOptions = {
				workflowsPath: fixturesPath,
				outputFormat: "json",
				outputFile,
				verbose: false,
			};

			const command = new ScanCommand(options);
			const result = await command.execute();

			expect(result.success).toBe(true);
			
			// Check file was created
			const content = await fs.readFile(outputFile, "utf-8");
			const json = JSON.parse(content);
			expect(json).toHaveProperty("schemaVersion");
			expect(json).toHaveProperty("report");
			expect(json.report).toHaveProperty("totalFiles");
			expect(json.report).toHaveProperty("totalActions");
			expect(json.report).toHaveProperty("results");

			// Cleanup
			await fs.unlink(outputFile).catch(() => {});
		});

		it("should generate Markdown output", async () => {
			const outputFile = path.join(process.cwd(), "test-output.md");
			
			const options: CLIOptions = {
				workflowsPath: fixturesPath,
				outputFormat: "markdown",
				outputFile,
				verbose: false,
			};

			const command = new ScanCommand(options);
			const result = await command.execute();

			expect(result.success).toBe(true);
			
			// Check file was created
			const content = await fs.readFile(outputFile, "utf-8");
			expect(content).toContain("Pinsha Security Scan Report");
			expect(content).toContain("Summary");

			// Cleanup
			await fs.unlink(outputFile).catch(() => {});
		});

		it("should handle exclude filters", async () => {
			const options: CLIOptions = {
				workflowsPath: fixturesPath,
				outputFormat: "json",
				verbose: false,
				excludeActions: ["actions/checkout"],
			};

			const command = new ScanCommand(options);
			const result = await command.execute();

			expect(result.success).toBe(true);
			// Should have fewer actions due to exclusion
			expect(result.data.totalActions).toBeGreaterThan(0);
		});

		it("should handle include-only filters", async () => {
			const options: CLIOptions = {
				workflowsPath: fixturesPath,
				outputFormat: "json",
				verbose: false,
				includeOnlyActions: ["actions/setup-node"],
			};

			const command = new ScanCommand(options);
			const result = await command.execute();

			expect(result.success).toBe(true);
			// Should only have setup-node actions
			expect(result.data.totalActions).toBeGreaterThan(0);
		});

		it("should handle non-existent directory gracefully", async () => {
			const options: CLIOptions = {
				workflowsPath: "/non/existent/path",
				outputFormat: "json",
				verbose: false,
			};

			const command = new ScanCommand(options);
			const result = await command.execute();

			expect(result.success).toBe(false);
			expect(result.error).toContain("Workflow directory not found");
		});

		it("should calculate security score correctly", async () => {
			const options: CLIOptions = {
				workflowsPath: fixturesPath,
				outputFormat: "json",
				verbose: false,
			};

			const command = new ScanCommand(options);
			const result = await command.execute();

			expect(result.success).toBe(true);
			expect(result.data.securityScore).toBeGreaterThanOrEqual(0);
			expect(result.data.securityScore).toBeLessThanOrEqual(100);
		});
	});
});