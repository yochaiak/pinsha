import type {
	BaselineCounts,
	GitHubAction,
	LocalTrace,
} from "../types/index.js";
import { actionStatus } from "./report-metrics.js";

/** Keep workflow data on a single line in terminals and CI logs. */
export function inlineText(value: string): string {
	return value.replace(
		/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu,
		(char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
	);
}

/** Render a workflow-controlled value as a single GitHub Markdown code span. */
export function markdownCode(value: string): string {
	const text = inlineText(value).replace(/\|/g, "\\|");
	// A closing fence must be longer than every run of backticks in the value.
	const length = (text.match(/`+/g) ?? []).reduce(
		(max, run) => Math.max(max, run.length),
		0,
	);
	const fence = "`".repeat(length + 1);
	return `${fence} ${text} ${fence}`;
}

export function formatBaseline(counts: BaselineCounts): string {
	return `Baseline · ${counts.new} new · ${counts.existing} existing · ${counts.resolved} resolved`;
}

/** Present one chain and every additional direct caller once per file. */
export function formatCallers(
	trace: LocalTrace | undefined,
	render = inlineText,
): string[] {
	if (!trace) return [];
	const primary = trace.path.at(-1);
	const lines: string[] = [];
	if (primary)
		lines.push(
			`Called from ${trace.path.map(({ file, line }) => render(`${file}:${line}`)).join(" → ")}`,
		);
	for (const { file, line, column } of trace.callers) {
		if (
			file === primary?.file &&
			line === primary.line &&
			column === primary.column
		)
			continue;
		lines.push(`Called from ${render(`${file}:${line}`)}`);
	}
	return lines;
}

export function formatStatus(action: GitHubAction): string {
	const status = actionStatus(action);
	return action.baselineStatus
		? `${status} · ${action.baselineStatus}`
		: status;
}

export function formatCoverage(coverage: number | null): string {
	return coverage === null ? "N/A" : `${coverage}%`;
}

/** The Actions runner recognizes current command prefixes after leading space,
 * and legacy commands anywhere on a line. Use JSON-safe escapes for log output. */
export function escapeRunnerLog(text: string): string {
	return text
		.replaceAll("##[", "#\\u0023[")
		.replace(/^([^\S\r\n]*)::/gm, "$1\\u003a:");
}
