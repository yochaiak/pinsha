import type { ScanReport, ScanResult } from "../types";
import { escapeMarkdown } from "../utils/report-metrics.js";
import { BaseReporter } from "./base-reporter.js";

export class MarkdownReporter extends BaseReporter {
	private readonly includeToc: boolean;

	constructor(options: { includeToc?: boolean } = {}) {
		super();
		this.includeToc = options.includeToc ?? true;
	}

	generate(report: ScanReport): string {
		const output: Array<string> = [];
		const metrics = this.getReportMetrics(report);
		const workflowFiles = report.results;

		output.push("# 🔒 Pinsha Security Scan Report\n");
		output.push(`> Generated: ${this.formatTimestamp(report.timestamp)}\n`);

		const badge = this.generateScoreBadge(metrics.securityScore);
		output.push(badge + "\n");

		if (this.includeToc && workflowFiles && workflowFiles.length > 3) {
			output.push(this.generateToc(workflowFiles));
		}

		output.push(this.generateSummary(report, metrics.securityScore));
		output.push(this.generateDetails(report));
		output.push(this.generateRecommendations(metrics.recommendations));
		output.push(this.generateLegend());
		output.push(this.generateFooter());

		return output.join("\n");
	}

	private generateScoreBadge(score: number): string {
		let color: string;
		let label: string;

		if (score >= 90) {
			color = "brightgreen";
			label = "excellent";
		} else if (score >= 70) {
			color = "green";
			label = "good";
		} else if (score >= 50) {
			color = "yellow";
			label = "needs improvement";
		} else if (score >= 30) {
			color = "orange";
			label = "poor";
		} else {
			color = "red";
			label = "critical";
		}

		return `![Security Score](https://img.shields.io/badge/Security_Score-${score}%25_${label.replace(" ", "_")}-${color})`;
	}

	private generateToc(workflowFiles: Array<ScanResult>): string {
		const output: Array<string> = ["## 📑 Table of Contents\n"];

		output.push("- [Summary](#-summary)");
		output.push("- [Workflow Details](#-workflow-details)");

		for (const workflow of workflowFiles) {
			const anchor = workflow.file.toLowerCase().replace(/[^a-z0-9]/g, "-");
			const escapedPath = escapeMarkdown(workflow.file);
			output.push(`  - [${escapedPath}](#${anchor})`);
		}

		output.push("- [Recommendations](#-recommendations)\n");

		return output.join("\n");
	}

	private generateSummary(report: ScanReport, score: number): string {
		const output: Array<string> = ["## 📊 Summary\n"];

		output.push(`**Security Score:** ${score}/100\n`);
		output.push("| Metric | Value | Status |");
		output.push("|--------|-------|--------|");
		output.push(`| Total Workflows | ${report.totalFiles} | - |`);
		output.push(`| Total Actions | ${report.totalActions} | - |`);
		output.push(`| Pinned Actions | ${report.totalPinned} | ✅ |`);
		output.push(
			`| Unpinned Actions | ${report.totalUnpinned} | ${report.totalUnpinned > 0 ? "⚠️" : "✅"} |`,
		);

		return output.join("\n") + "\n";
	}

	private generateDetails(report: ScanReport): string {
		const workflowFiles = report.results;

		if (!workflowFiles || workflowFiles.length === 0) {
			return "## 📁 Workflow Details\n\n*No workflow files found.*\n";
		}

		const output: Array<string> = ["## 📁 Workflow Details\n"];

		for (const workflow of workflowFiles) {
			const anchor = workflow.file.toLowerCase().replace(/[^a-z0-9]/g, "-");
			output.push(`<a id="${anchor}"></a>`);
			output.push(this.generateWorkflowDetails(workflow));
		}

		return output.join("\n");
	}

	private generateWorkflowDetails(workflow: ScanResult): string {
		const output: Array<string> = [];
		const hasIssues = workflow.unpinnedCount > 0;
		const status = hasIssues ? "⚠️" : "✅";

		const escapedPath = escapeMarkdown(workflow.file);
		output.push(`### ${status} \`${escapedPath}\`\n`);

		if (workflow.actions.length === 0) {
			output.push("*No actions found in this workflow.*\n");
			return output.join("\n");
		}

		output.push("| Action | Status |");
		output.push("|--------|--------|");

		for (const action of workflow.actions) {
			const isPinned = !!action.sha;
			const statusIcon = isPinned ? "✅ Pinned" : "⚠️ Unpinned";

			const escapedUses = escapeMarkdown(action.uses);

			output.push(`| \`${escapedUses}\` | ${statusIcon} |`);
		}

		return output.join("\n") + "\n";
	}

	private generateRecommendations(recommendations: Array<string>): string {
		const output: Array<string> = ["## 💡 Recommendations\n"];

		for (const recommendation of recommendations) {
			const escaped = escapeMarkdown(recommendation);
			output.push(`- ${escaped}`);
		}

		return output.join("\n") + "\n";
	}

	private generateLegend(): string {
		const output: Array<string> = ["## 📋 Legend\n"];

		output.push("| Icon | Meaning |");
		output.push("|------|---------|");
		output.push("| ✅ | Secure/Pinned |");
		output.push("| ⚠️ | Warning/Unpinned |");
		output.push("| 🔴 | Critical/Vulnerable |");

		return output.join("\n") + "\n";
	}

	private generateFooter(): string {
		const output: Array<string> = ["---\n"];
		output.push(
			"*Generated by [Pinsha](https://github.com/yochaiakoka/pinsha) - Keep your GitHub Actions secure*",
		);

		return output.join("\n");
	}
}
