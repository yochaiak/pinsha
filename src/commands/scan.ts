import type { Reporter } from "../reporters/base-reporter.js";
import { ConsoleReporter } from "../reporters/console-reporter.js";
import { formatGitHubAnnotations } from "../reporters/github-annotations.js";
import { JsonReporter } from "../reporters/json-reporter.js";
import { MarkdownReporter } from "../reporters/markdown-reporter.js";
import type { CLIOptions, ScanReport, ScanResult } from "../types/index.js";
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
			case "sarif": {
				const { SarifReporter } = await import(
					"../reporters/sarif-reporter.js"
				);
				return new SarifReporter(await getPackageVersion(), this.options);
			}
			case "json":
				return new JsonReporter(await getPackageVersion());
			case "markdown":
				return new MarkdownReporter();
			default:
				return new ConsoleReporter();
		}
	}

	private async scanInputs() {
		if (this.options.traceLocal) {
			const { traceLocal } = await import("../core/trace.js");
			return traceLocal(this.options);
		}
		return this.options.repository
			? scanRepository(this.options)
			: scanWorkflows(this.options);
	}

	async execute(comparison?: {
		results: ScanResult[];
		baseline: ScanResult[];
	}): Promise<ScanCommandResult> {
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
			const reporter = await this.createReporter();
			const results = comparison?.results ?? (await this.scanInputs());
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
				summary: getMetrics(
					{ ...totals, results },
					this.options.repository || this.options.traceLocal,
				),
			};
			result.data = { ...totals, pinCoverage: report.summary.pinCoverage };
			result.warnings = report.summary.recommendations;
			const baseline = comparison?.baseline ?? this.options.baseline;
			if (baseline !== undefined) {
				const { compareBaseline } = await import("../core/baseline.js");
				await compareBaseline(baseline, report, this.options.outputFile);
				if (report.baseline) result.data.baseline = report.baseline;
			}

			// Keep the report available to CI even on a parse error or strict failure.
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
			for (const { file, trace } of results) {
				const first = trace?.errors[0];
				if (first)
					throw new Error(
						`Local trace incomplete at ${file}:${first.line}. ${first.message}`,
					);
			}
			if (
				!results.length &&
				(this.options.strictMode || baseline !== undefined)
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
