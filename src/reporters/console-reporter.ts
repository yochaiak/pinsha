import chalk from "chalk";
import stripAnsi from "strip-ansi";
import { table } from "table";
import type { ScanReport, ScanResult } from "../types/index.js";
import { BaseReporter } from "./base-reporter.js";

export class ConsoleReporter extends BaseReporter {
	private readonly noColor: boolean;

	constructor(options: { noColor?: boolean } = {}) {
		super();
		this.noColor = options.noColor || !process.stdout.isTTY;

		if (this.noColor) {
			chalk.level = 0;
		}
	}

	generate(report: ScanReport): string {
		const output: Array<string> = [];
		const metrics = this.getReportMetrics(report);

		output.push(this.generateHeader());
		output.push(this.generateSummary(report, metrics.securityScore));
		output.push(this.generateDetails(report));
		output.push(this.generateFooter(metrics.recommendations));

		return output.filter(Boolean).join("\n");
	}

	private generateHeader(): string {
		const header = chalk.bold.cyan("\n🔒 Pinsha Security Scan Report\n");
		const timestamp = chalk.gray(
			`Generated: ${this.formatTimestamp(new Date())}\n`,
		);
		return header + timestamp;
	}

	private generateSummary(report: ScanReport, score: number): string {
		const scoreColor =
			score >= 80 ? chalk.green : score >= 60 ? chalk.yellow : chalk.red;

		const summaryTitle = chalk.bold("\n📊 Summary\n");

		const summaryData = [
			["Metric", "Value"],
			["Security Score", scoreColor.bold(`${score}/100`)],
			["Total Workflows", report.totalFiles.toString()],
			["Total Actions", report.totalActions.toString()],
			[
				"Pinned Actions",
				report.totalPinned > 0
					? chalk.green(report.totalPinned.toString())
					: "0",
			],
			[
				"Unpinned Actions",
				report.totalUnpinned > 0
					? chalk.yellow(report.totalUnpinned.toString())
					: "0",
			],
		];

		const tableOutput = table(summaryData, {
			columns: {
				0: { width: 20 },
				1: { width: 15, alignment: "right" },
			},
		});

		return summaryTitle + tableOutput;
	}

	private generateDetails(report: ScanReport): string {
		if (!report.results || report.results.length === 0) {
			return chalk.yellow("\nNo workflow files found.\n");
		}

		const output: Array<string> = [chalk.bold("\n📁 Workflow Details:\n")];

		for (const result of report.results) {
			output.push(this.generateWorkflowDetails(result));
		}

		return output.join("\n");
	}

	private generateWorkflowDetails(result: ScanResult): string {
		const output: Array<string> = [];
		const hasIssues = result.unpinnedCount > 0;

		const status = hasIssues ? chalk.yellow("⚠") : chalk.green("✓");

		output.push(`${status} ${chalk.bold(result.file)}`);

		if (result.actions.length === 0) {
			output.push(chalk.gray("  No actions found"));
			return output.join("\n");
		}

		for (const action of result.actions) {
			const isPinned = !!action.sha;
			const statusIcon = isPinned ? chalk.green("✓") : chalk.yellow("⚠");
			const statusText = isPinned
				? chalk.green("Pinned")
				: chalk.yellow("Unpinned");

			// Show full action name
			output.push(`  ${action.uses}`);

			// Show status and vulnerabilities on the next line(s)
			const statusLine = `    ${statusIcon} ${statusText}`;

			output.push(statusLine);

			output.push(""); // Empty line between actions for readability
		}

		return output.join("\n");
	}

	private generateFooter(recommendations: Array<string>): string {
		const output: Array<string> = [chalk.bold("\n💡 Recommendations:\n")];

		for (const recommendation of recommendations) {
			const text = this.noColor ? stripAnsi(recommendation) : recommendation;
			output.push(`  • ${text}`);
		}

		output.push("\n" + chalk.gray("Generated with: pinsha scan"));
		output.push(chalk.gray("For help: pinsha scan --help\n"));

		return output.join("\n");
	}
}
