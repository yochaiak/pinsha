import type { Reporter } from "../reporters/base-reporter.js";
import { ConsoleReporter } from "../reporters/console-reporter.js";
import { formatGitHubAnnotations } from "../reporters/github-annotations.js";
import { JsonReporter } from "../reporters/json-reporter.js";
import { MarkdownReporter } from "../reporters/markdown-reporter.js";
import type { CLIOptions, ScanReport } from "../types/index.js";
import type { ScanCommandResult } from "../utils/command-result.js";
import { exitManager } from "../utils/exit-manager.js";
import { checkReportPath, writeAtomic } from "../utils/file-utils.js";
import { escapeRunnerLog } from "../utils/format.js";
import { ConsoleLogger, type Logger } from "../utils/logger.js";
import { getMetrics } from "../utils/report-metrics.js";
import { sanitizeError } from "../utils/sanitize.js";
import { getPackageVersion } from "../utils/version.js";
import {
	checkParseErrors,
	scanRepository,
	scanWorkflows,
} from "./workflows.js";

export class ScanCommand {
	constructor(
		private readonly options: CLIOptions,
		private readonly logger: Logger = new ConsoleLogger(options.verbose),
	) {}

	private async createReporter(): Promise<Reporter> {
		switch (this.options.outputFormat) {
			case "json":
				return new JsonReporter(await getPackageVersion());
			case "markdown":
				return new MarkdownReporter();
			default:
				return new ConsoleReporter();
		}
	}

	async execute(): Promise<ScanCommandResult> {
		const result: ScanCommandResult = {
			success: false,
			warnings: [],
			data: {
				totalFiles: 0,
				totalActions: 0,
				totalUnpinned: 0,
				totalPinned: 0,
				pinCoverage: null,
			},
		};

		try {
			this.logger.debugOptions("Scanning workflows", this.options);
			const results = this.options.repository
				? await scanRepository(this.options)
				: await scanWorkflows(this.options);
			const totals = {
				totalFiles: results.length,
				totalActions: 0,
				totalUnpinned: 0,
				totalPinned: 0,
			};
			for (const file of results) {
				totals.totalActions += file.actions.length;
				totals.totalUnpinned += file.unpinnedCount;
				totals.totalPinned += file.pinnedCount;
			}
			const report: ScanReport = {
				timestamp: new Date().toISOString(),
				...totals,
				results,
				summary: getMetrics({ ...totals, results }, this.options.repository),
			};
			result.data = { ...totals, pinCoverage: report.summary.pinCoverage };
			result.warnings = report.summary.recommendations;
			if (this.options.baseline !== undefined) {
				const { compareBaseline } = await import("../core/baseline.js");
				await compareBaseline(
					this.options.baseline,
					report,
					this.options.outputFile,
				);
				if (report.baseline) result.data.baseline = report.baseline;
			}

			// Keep the report available to CI even on a parse error or strict failure.
			const reporter = await this.createReporter();
			const output = reporter.generate(report);
			const { outputFile } = this.options;
			if (outputFile) {
				await checkReportPath(outputFile, results);
				await writeAtomic(outputFile, `${output}\n`);
				this.logger.success(`Report saved to ${outputFile}`);
			} else {
				console.log(escapeRunnerLog(output));
			}
			if (this.options.githubAnnotations) {
				for (const line of formatGitHubAnnotations(
					results,
					this.options.strictMode,
				)) {
					this.logger.info(line);
				}
			}
			checkParseErrors(results);
			if (
				!results.length &&
				(this.options.strictMode || this.options.baseline !== undefined)
			)
				throw new Error("No workflow files found.");
			result.exitCode = exitManager.setExitCode({
				command: "scan",
				strictMode: this.options.strictMode ?? false,
				unpinnedCount: report.baseline?.new ?? report.totalUnpinned,
			});
			result.success = result.exitCode === 0;
		} catch (error) {
			result.error = sanitizeError(error);
			this.logger.error(result.error);
			result.exitCode = exitManager.setExitCode({
				command: "scan",
				error: result.error,
			});
		}
		return result;
	}
}

export async function scanCommand(options: CLIOptions): Promise<void> {
	await new ScanCommand(options).execute();
}
