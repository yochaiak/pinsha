import { posix, win32 } from "node:path";
import {
	parseErrorPositions,
	type ScanResult,
	type SourcePosition,
} from "../types/index.js";
import { inlineText } from "../utils/format.js";
import { actionStatus } from "../utils/report-metrics.js";
import { sanitizeError } from "../utils/sanitize.js";

const MAX_ANNOTATIONS = 10;

// Follow GitHub's workflow command protocol. A pipe is literal in both parts.
// https://github.com/actions/toolkit/blob/main/packages/core/src/command.ts
function escapeData(text: string): string {
	return inlineText(
		text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A"),
	);
}

function fileProperty(file: string, workspace: string): string | undefined {
	const paths = /^[a-z]:[\\/]|^\\\\/i.test(workspace) ? win32 : posix;
	const relative = paths
		.relative(workspace, file.replaceAll("\\", "/"))
		.replaceAll("\\", "/");
	// Absolute paths outside the checkout cannot be linked to a source line.
	if (
		!relative ||
		relative === ".." ||
		relative.startsWith("../") ||
		win32.isAbsolute(relative)
	)
		return;
	return escapeData(relative).replaceAll(":", "%3A").replaceAll(",", "%2C");
}

export function formatGitHubAnnotations(
	results: ScanResult[],
	strictMode = false,
	workspace = process.env.GITHUB_WORKSPACE || process.cwd(),
): string[] {
	const lines: string[] = [];
	let total = 0;
	function add(
		file: string,
		level: "warning" | "error",
		message: string,
		position?: SourcePosition,
	) {
		if (++total > MAX_ANNOTATIONS) return;
		const path = fileProperty(file, workspace);
		let command = `::${level}`;
		if (path) {
			command += ` file=${path}`;
			if (position && position.line > 0 && position.column > 0) {
				command += `,line=${position.line},col=${position.column}`;
			}
		} else {
			message = `${win32.basename(file)} — ${message}`;
		}
		const short = message.length > 500 ? `${message.slice(0, 499)}…` : message;
		lines.push(`${command}::Pinsha — ${escapeData(sanitizeError(short))}`);
	}

	// Surface parser errors first, even when a large workflow fills the budget.
	for (const result of results) {
		for (const error of result.parseErrors ?? []) {
			add(result.file, "error", error, result[parseErrorPositions]?.get(error));
		}
		for (const error of result.trace?.errors ?? [])
			add(
				result.file,
				"error",
				`Local trace incomplete. ${error.message}`,
				error,
			);
	}
	for (const { file, actions, trace } of results) {
		const via = trace?.path.length
			? ` Called from ${trace.path.map((p) => `${p.file}:${p.line}`).join(" → ")}.`
			: "";
		for (const action of actions) {
			if ("baselineStatus" in action && action.baselineStatus === "existing")
				continue;
			const status = actionStatus(action);
			if (status === "Pinned" || status === "Skipped") continue;
			const message =
				status === "Unpinned (dynamic)"
					? `Review this dynamic reference manually: ${action.uses}`
					: `Pin ${action.uses} to a full 40-character commit SHA.`;
			add(file, strictMode ? "error" : "warning", message + via, action);
		}
	}
	if (total > MAX_ANNOTATIONS) {
		lines.push(
			`Pinsha showed ${MAX_ANNOTATIONS} of ${total} findings. See the full scan report for the remaining ${total - MAX_ANNOTATIONS}.`,
		);
	}
	return lines;
}
