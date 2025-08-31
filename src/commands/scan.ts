import * as fs from "node:fs/promises";
import ora, { type Ora } from "ora";
import { WorkflowScanner, type ScannerOptions } from "../core/scanner.js";
import { ConsoleReporter } from "../reporters/console-reporter.js";
import { JsonReporter } from "../reporters/json-reporter.js";
import { MarkdownReporter } from "../reporters/markdown-reporter.js";
import type { CLIOptions, ScanReport } from "../types";
import type { ScanCommandResult } from "../utils/command-result.js";
import { exitManager } from "../utils/exit-manager.js";
import { ensureDirFor } from "../utils/file-utils.js";
import { isValidFormat, normalizeOutputFormat } from "../utils/format.js";
import { ConsoleLogger, type Logger } from "../utils/logger.js";
import { getEnvOptions, mergeOptions } from "../utils/options.js";
import { getPackageVersion } from "../utils/version.js";

interface Reporter {
	generate(report: ScanReport): string;
}

export class ScanCommand {
	private logger: Logger;

	constructor(
		private options: CLIOptions,
		logger?: Logger,
	) {
		this.logger =
			logger ??
			new ConsoleLogger(options.verbose, process.env.NO_COLOR === "true");
		this.options = mergeOptions(options, {}, getEnvOptions());

		// Log sanitized options in debug mode
		this.logger.debugOptions(
			"Scan command initialized with options",
			this.options,
		);
	}

	private async createReporter(format?: CLIOptions["outputFormat"]): Promise<Reporter> {
		if (format && !isValidFormat(format)) {
			this.logger.warn(
				`Invalid output format '${format}'. Using 'console' instead.`,
			);
		}

		const normalizedFormat = normalizeOutputFormat(format);
		const version = await getPackageVersion();

		switch (normalizedFormat) {
			case "json":
				return new JsonReporter({ version });
			case "markdown":
				return new MarkdownReporter();
			case "console":
			default:
				return new ConsoleReporter();
		}
	}

	private calculateSecurityScore(report: ScanReport): number {
		const { totalActions, totalUnpinned } = report;
		if (totalActions === 0) return 100;

		const unpinnedPenalty = totalUnpinned * 2;
		const penaltyRatio = unpinnedPenalty / totalActions;

		return Math.max(0, Math.round(100 - Math.min(100, penaltyRatio * 10)));
	}

	private generateRecommendations(report: ScanReport): Array<string> {
		const recommendations: Array<string> = [];

		if (report.totalActions === 0) {
			recommendations.push(
				"No actions detected. Verify your workflows path or check if workflows exist.",
			);
		} else {
			if (report.totalUnpinned > 0) {
				recommendations.push(
					`Pin ${report.totalUnpinned} unpinned action(s) to commit SHAs using 'pinsha pin'.`,
				);
			}

			if (report.totalPinned === report.totalActions) {
				recommendations.push(
					"All actions are properly pinned and secure. Keep monitoring for updates.",
				);
			}
		}

		return recommendations;
	}

	async execute(): Promise<ScanCommandResult> {
		let spinner: Ora | undefined;
		const result: ScanCommandResult = {
			success: false,
			warnings: [],
			data: {
				totalFiles: 0,
				totalActions: 0,
				totalUnpinned: 0,
				totalPinned: 0,
				totalVulnerable: 0,
				securityScore: 100,
			},
		};

		try {
			if (!this.options.outputFile) {
				spinner = ora("Scanning workflows...").start();
			} else {
				this.logger.info("Scanning workflows...");
			}

			const scannerOptions: ScannerOptions = {};
			if (this.options.excludeActions) {
				scannerOptions.excludeActions = this.options.excludeActions;
			}
			if (this.options.includeOnlyActions) {
				scannerOptions.includeOnlyActions = this.options.includeOnlyActions;
			}
			
			const scanner = new WorkflowScanner(
				this.options.workflowsPath ?? ".github/workflows",
				this.options.ignoreFiles ?? [],
				scannerOptions
			);

			const results = await scanner.scanWorkflows();

			if (results.length === 0) {
				if (spinner?.isSpinning) {
					spinner.warn("No workflow files found.");
				} else {
					this.logger.warn("No workflow files found.");
				}
				result.warnings.push("No workflow files found to scan.");
			}

			// Calculate totals
			for (const r of results) {
				result.data.totalFiles++;
				result.data.totalActions += r.actions.length;
				result.data.totalUnpinned += r.unpinnedCount ?? 0;
				result.data.totalPinned += r.pinnedCount ?? 0;
			}

			const report: ScanReport = {
				timestamp: new Date().toISOString(),
				totalFiles: result.data.totalFiles,
				totalActions: result.data.totalActions,
				totalUnpinned: result.data.totalUnpinned,
				totalPinned: result.data.totalPinned,
				results,
				summary: {
					securityScore: 0,
					recommendations: [],
				},
			};

			report.summary.securityScore = this.calculateSecurityScore(report);
			report.summary.recommendations = this.generateRecommendations(report);
			result.data.securityScore = report.summary.securityScore;

			if (spinner?.isSpinning) {
				spinner.succeed("Scan completed");
			} else if (!this.options.outputFile) {
				this.logger.success("Scan completed");
			}

			// Generate and output report
			const reporter = await this.createReporter(this.options.outputFormat);
			const output = reporter.generate(report);

			if (this.options.outputFile) {
				await ensureDirFor(this.options.outputFile);
				await fs.writeFile(this.options.outputFile, output, "utf-8");
				this.logger.success(`Report saved to ${this.options.outputFile}`);
			} else {
				console.log(output);
			}

			// Use ExitManager for consistent exit codes
			const exitCode = exitManager.setExitCode({
				command: "scan",
				strictMode: this.options.strictMode ?? false,
				unpinnedCount: report.totalUnpinned,
			});

			result.exitCode = exitCode;

			if (exitCode !== 0) {
				this.logger.debug(
					`Exit code: ${exitCode} - ${exitManager.getExitSummary()}`,
				);
			}

			result.success = true;
			result.warnings.push(...report.summary.recommendations);
		} catch (error) {
			if (spinner?.isSpinning) {
				spinner.fail("Scan failed");
			}

			result.error = error instanceof Error ? error.message : String(error);
			if (this.logger && typeof this.logger.error === "function") {
				this.logger.error(result.error);
			} else {
				console.error(`✗ ${result.error}`);
			}

			const exitCode = exitManager.setExitCode({
				command: "scan",
				error: result.error,
			});
			result.exitCode = exitCode;
		} finally {
			if (spinner?.isSpinning) {
				spinner.stop();
			}
		}

		return result;
	}
}

export async function scanCommand(options: CLIOptions): Promise<void> {
	const command = new ScanCommand(options);
	await command.execute();
}
