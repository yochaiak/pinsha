import chalk from "chalk";
import type { ScanReport } from "../types/index.js";
import {
	formatBaseline,
	formatCoverage,
	formatStatus,
	inlineText,
} from "../utils/format.js";
import type { Reporter } from "./base-reporter.js";

export class ConsoleReporter implements Reporter {
	generate(report: ScanReport): string {
		const skipped =
			report.totalActions - report.totalPinned - report.totalUnpinned;
		const lines = [
			chalk.bold(
				`Pinsha · ${report.totalFiles} workflow file${report.totalFiles === 1 ? "" : "s"}`,
			),
			`Pin coverage ${formatCoverage(report.summary.pinCoverage)}  ·  ${report.totalPinned} pinned  ·  ${report.totalUnpinned} unpinned  ·  ${skipped} skipped`,
		];
		if (report.baseline) lines.push(formatBaseline(report.baseline));
		for (const file of report.results) {
			lines.push("", chalk.bold(inlineText(file.file)));
			for (const error of file.parseErrors ?? [])
				lines.push(chalk.red(`  Parse error: ${inlineText(error)}`));
			if (!file.actions.length && !file.parseErrors?.length)
				lines.push("  No matching actions");
			for (const action of file.actions) {
				const status = formatStatus(action);
				const color =
					status === "Pinned"
						? chalk.green
						: status === "Skipped"
							? chalk.gray
							: chalk.yellow;
				lines.push(
					`  ${String(action.line).padStart(3)}  ${color(status.padEnd(9))} ${inlineText(action.uses)}`,
				);
			}
		}
		return [...lines, "", ...report.summary.recommendations].join("\n");
	}
}
