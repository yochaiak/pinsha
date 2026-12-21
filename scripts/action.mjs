import { normalize } from "node:path";
import { scanCommand } from "../src/commands/scan.ts";
import { ConsoleLogger } from "../src/utils/logger.ts";
import { sanitizeError } from "../src/utils/sanitize.ts";

function booleanInput(name) {
	const value = process.env[`INPUT_${name.toUpperCase()}`]
		?.trim()
		.toLowerCase();
	if (value === undefined || value === "true") return true;
	if (value === "false") return false;
	throw new Error(`${name} must be true or false.`);
}

function workflowDirectory() {
	const input = process.env["INPUT_WORKFLOWS-PATH"] ?? ".github/workflows";
	// Interpret both separator styles consistently. The scanner separately
	// rejects symlinks in the selected path and never follows directory links.
	const path = input.replaceAll("\\", "/");
	if (
		!path.trim() ||
		path.startsWith("/") ||
		path.split("/").some((part) => part !== "." && /[. ]$/.test(part)) ||
		/[:\p{Cc}\p{Bidi_Control}\u2028\u2029]/u.test(path)
	) {
		throw new Error(
			"workflows-path must be a directory relative to the workspace.",
		);
	}
	return normalize(path);
}

try {
	if (!process.env.GITHUB_WORKSPACE)
		throw new Error("Missing GITHUB_WORKSPACE.");
	process.chdir(process.env.GITHUB_WORKSPACE);
	// Normalize runner aliases (e.g. /var and /private/var on macOS) for
	// repository-relative annotation paths in this process only.
	process.env.GITHUB_WORKSPACE = process.cwd();

	// Keep the action read-only. Only declared inputs influence the scan,
	// regardless of checkout configuration, CLI flags or PINSHA_* variables.
	await scanCommand({
		workflowsPath: workflowDirectory(),
		strictMode: booleanInput("strict-mode"),
		githubAnnotations: booleanInput("github-annotations"),
		maxConcurrency: 5,
	});
} catch (error) {
	new ConsoleLogger().error(sanitizeError(error));
	process.exitCode = 1;
}
