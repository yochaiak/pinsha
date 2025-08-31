import * as fs from "node:fs/promises";
import * as path from "node:path";
import chalk from "chalk";
import { stringify as stringifyYaml } from "yaml";
import type { ConfigOptions } from "../types/index.js";
import type { InitCommandResult } from "../utils/command-result.js";
import { exitManager } from "../utils/exit-manager.js";
import { backupFile, fileExists } from "../utils/file-utils.js";
import { ConsoleLogger, type Logger } from "../utils/logger.js";

export interface InitOptions {
	format: "json" | "yaml";
	force?: boolean;
	path?: string;
}

export class InitCommand {
	private logger: Logger;

	constructor(
		private options: InitOptions,
		logger?: Logger,
	) {
		this.logger =
			logger ?? new ConsoleLogger(false, process.env.NO_COLOR === "true");
	}

	private getConfigPath(): string {
		if (this.options.path) {
			// Validate and normalize path
			const normalizedPath = path.resolve(this.options.path);
			if (path.extname(normalizedPath) === "") {
				// If no extension, add based on format
				const ext = this.options.format === "json" ? ".json" : ".yml";
				return `${normalizedPath}${ext}`;
			}
			return normalizedPath;
		}

		// Default config file names
		return this.options.format === "json" ? ".pinsha.json" : ".pinsha.yml";
	}

	private createDefaultConfig(): ConfigOptions {
		return {
			workflowsPath: ".github/workflows",
			outputFormat: "console",
			dryRun: false,
			verbose: false,
			strictMode: false,
			ignoreFiles: ["*.test.yml", "*.test.yaml", "test-*.yml", "test-*.yaml"],
			excludeActions: [],
			includeOnlyActions: [],
			maxConcurrency: 5,
		};
	}

	private generateYamlConfig(config: ConfigOptions): string {
		const yamlContent = stringifyYaml(config, {
			indent: 2,
			lineWidth: 0,
			sortMapEntries: false,
		});

		// Add comments for documentation
		const lines = yamlContent.split("\n");
		const commentedLines: Array<string> = [];

		for (const line of lines) {
			commentedLines.push(line);

			// Add inline comments for key fields
			if (line.startsWith("workflowsPath:")) {
				commentedLines.push("# Path to GitHub workflow files");
			} else if (line.startsWith("githubToken:")) {
				commentedLines.push(
					"# GitHub token for API access (can also use GITHUB_TOKEN env var)",
				);
			} else if (line.startsWith("outputFormat:")) {
				commentedLines.push("# Output format: console, json, markdown, html");
			} else if (line.startsWith("dryRun:")) {
				commentedLines.push("# Preview changes without applying them");
			} else if (line.startsWith("verbose:")) {
				commentedLines.push("# Show detailed output during operations");
			} else if (line.startsWith("strictMode:")) {
				commentedLines.push("# Exit with error code 1 if issues are found");
			} else if (line.startsWith("ignoreFiles:")) {
				commentedLines.push("# Glob patterns for files to ignore");
			} else if (line.startsWith("excludeActions:")) {
				commentedLines.push(
					'# Actions to exclude from pinning (e.g., ["actions/checkout"])',
				);
			} else if (line.startsWith("includeOnlyActions:")) {
				commentedLines.push(
					"# Only pin these actions (if specified, excludes all others)",
				);
			} else if (line.startsWith("maxConcurrency:")) {
				commentedLines.push("# Maximum concurrent API requests");
			}
		}

		// Add header comment
		const header = [
			"# Pinsha Configuration File",
			"# https://github.com/your-org/pinsha",
			"",
			"# This file configures the Pinsha CLI tool for pinning GitHub Actions",
			"# All options can be overridden via command-line flags",
			"",
			"# To use a GitHub token, you can either:",
			"# 1. Set the GITHUB_TOKEN environment variable",
			"# 2. Add github" +
				"Token field to this config (not recommended for public repos)",
			"",
			...commentedLines,
		];

		return header.join("\n") + "\n";
	}

	private generateJsonConfig(config: ConfigOptions): string {
		// Create config with comments as a schema-like structure
		const configWithSchema = {
			$schema: "https://json.schemastore.org/pinsha.json",
			$comment:
				"Pinsha configuration file. All options can be overridden via CLI flags.",
			...config,
		};

		return JSON.stringify(configWithSchema, null, 2) + "\n";
	}

	async execute(): Promise<InitCommandResult> {
		const result: InitCommandResult = {
			success: false,
			warnings: [],
			data: {
				configPath: "",
				format: this.options.format,
			},
		};

		try {
			const configPath = this.getConfigPath();
			result.data.configPath = configPath;

			// Check if file exists
			const exists = await fileExists(configPath);

			if (exists && !this.options.force) {
				result.error = `Configuration file ${configPath} already exists. Use --force to overwrite.`;
				this.logger.error(result.error);
				result.exitCode = exitManager.setExitCode({
					command: "init",
					error: result.error,
				});
				return result;
			}

			// Backup existing file if forcing
			if (exists && this.options.force) {
				const backupPath = await backupFile(configPath);
				if (backupPath) {
					this.logger.info(`Backed up existing config to ${backupPath}`);
					result.warnings.push(`Existing config backed up to ${backupPath}`);
				}
			}

			// Generate config content
			const config = this.createDefaultConfig();
			let content: string;

			if (this.options.format === "yaml") {
				content = this.generateYamlConfig(config);
			} else {
				content = this.generateJsonConfig(config);
			}

			// Write config file
			await fs.writeFile(configPath, content, "utf-8");

			// Success output
			console.log(chalk.green(`✓ Created ${configPath} configuration file`));
			console.log(chalk.gray("\nNext steps:"));
			console.log(
				chalk.gray("  1. Set GITHUB_TOKEN environment variable for API access"),
			);
			console.log(chalk.gray("  2. Customize the configuration as needed"));
			console.log(
				chalk.gray('  3. Run "pinsha scan" to analyze your workflows'),
			);
			console.log(chalk.gray('  4. Run "pinsha pin" to pin unpinned actions'));
			console.log(
				chalk.gray(
					'  5. Run "pinsha validate" to verify all actions are properly pinned',
				),
			);

			result.success = true;
		} catch (error) {
			result.error = error instanceof Error ? error.message : String(error);
			this.logger.error(`Failed to create configuration: ${result.error}`);
			result.exitCode = exitManager.setExitCode({
				command: "init",
				error: result.error,
			});
		}

		return result;
	}
}

export async function initCommand(options: InitOptions): Promise<void> {
	const command = new InitCommand(options);
	await command.execute();
}
