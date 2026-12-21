import { lstat, stat } from "node:fs/promises";
import * as path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { parseUses } from "../ast/ir-builder.js";
import { SCAN_SCHEMA_VERSION } from "../reporters/json-reporter.js";
import type { GitHubAction, ScanReport, ScanResult } from "../types/index.js";
import { readWorkflow } from "../utils/file-utils.js";
import { getRepoKey } from "../utils/repo-utils.js";
import { actionStatus, getMetrics } from "../utils/report-metrics.js";
import { reportAction } from "./scanner.js";

// Reconstruct the entire ordinary report row with the same parser as scan.
// Trusting only the "uses" or "sha" field would accept contradictory findings.
const actionSchema = z.custom<GitHubAction>((value) => {
	if (!value || typeof value !== "object") return false;
	const { uses, kind, line, column } = value as Partial<GitHubAction>;
	if (
		typeof uses !== "string" ||
		uses !== uses.trim() ||
		!line ||
		line < 1 ||
		!Number.isSafeInteger(line) ||
		!column ||
		column < 1 ||
		!Number.isSafeInteger(column)
	)
		return false;
	const job =
		kind === "reusable-workflow" || kind === "local-reusable-workflow";
	const parsed = parseUses(uses, job ? "reusable-workflow" : "step");
	return (
		!!parsed &&
		isDeepStrictEqual(value, reportAction({ ...parsed, line, column }, job))
	);
});

const count = z.int().nonnegative();
const caller = z.strictObject({
	file: z.string().min(1),
	line: z.int().positive(),
	column: z.int().positive(),
});
const summary = z.strictObject({
	pinCoverage: z.number().min(0).max(100).nullable(),
	recommendations: z.array(z.string()),
});
const baselineSchema = z.strictObject({
	schemaVersion: z.literal(SCAN_SCHEMA_VERSION),
	generator: z.strictObject({
		name: z.literal("pinsha"),
		version: z.string().regex(/^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/),
	}),
	metadata: summary.extend({ timestamp: z.iso.datetime() }),
	report: z.strictObject({
		timestamp: z.iso.datetime(),
		totalFiles: count,
		totalActions: count,
		totalPinned: count,
		totalUnpinned: count,
		summary,
		results: z
			.array(
				z.strictObject({
					file: z.string(),
					actions: z.array(actionSchema),
					pinnedCount: count,
					unpinnedCount: count,
					parseErrors: z.array(z.string()).max(0).optional(),
					trace: z
						.strictObject({
							callers: z.array(caller),
							path: z.array(caller),
							errors: z.array(z.never()).max(0),
						})
						.optional(),
				}),
			)
			.min(1),
	}),
});

function repositoryPath(file: string, current = false): string {
	// Never infer a repository from a common suffix across two checkouts.
	// Only the current scan can safely relativize absolute paths against cwd.
	const relative =
		current && path.isAbsolute(file)
			? path.relative(process.cwd(), file)
			: file;
	const portable = path.posix.normalize(relative.replaceAll("\\", "/"));
	if (
		path.win32.parse(portable).root ||
		relative.split(/[\\/]/).includes("..") ||
		!/[.]ya?ml$/i.test(portable) ||
		/\p{Cc}/u.test(portable) ||
		(current && path.sep === "/" && relative.includes("\\"))
	) {
		throw new Error(
			"Baseline comparison requires repository-relative YAML paths. Run both scans from their repository roots.",
		);
	}
	return portable;
}

function findingKey(file: string, action: GitHubAction): string {
	// Line numbers and YAML quoting are presentation details. Only the
	// repository is case-insensitive. Subpaths, refs and expressions are exact.
	return JSON.stringify(
		action.isDynamic
			? [file, "dynamic", action.uses]
			: [
					file,
					action.kind,
					getRepoKey(action.owner, action.repo).toLowerCase(),
					action.subpath,
					action.ref || action.version,
				],
	);
}

type BaselineFile = Pick<
	ScanResult,
	"file" | "actions" | "pinnedCount" | "unpinnedCount"
>;

/** The CLI validates a JSON report first. The Action passes scanner rows directly. */
function indexFindings(results: BaselineFile[]) {
	const files = new Set<string>();
	const remaining = new Map<string, number>();
	let totalActions = 0;
	let totalPinned = 0;
	let totalUnpinned = 0;
	for (const result of results) {
		const file = repositoryPath(result.file);
		if (files.has(file))
			throw new Error("Invalid baseline. Duplicate workflow path.");
		files.add(file);
		let pinned = 0;
		let unpinned = 0;
		const locations = new Set<string>();
		for (const action of result.actions) {
			const location = `${action.line}:${action.column}`;
			if (locations.has(location))
				throw new Error("Invalid baseline. Duplicate action location.");
			locations.add(location);
			const status = actionStatus(action);
			if (status === "Skipped") continue;
			if (status === "Pinned") {
				pinned++;
				continue;
			}
			unpinned++;
			const key = findingKey(file, action);
			remaining.set(key, (remaining.get(key) ?? 0) + 1);
		}
		if (pinned !== result.pinnedCount || unpinned !== result.unpinnedCount)
			throw new Error(
				"Invalid baseline. File counts disagree with its references.",
			);
		totalActions += result.actions.length;
		totalPinned += pinned;
		totalUnpinned += unpinned;
	}
	return { remaining, totalUnpinned, totalPinned, totalActions };
}

function indexBaseline(raw: unknown) {
	const parsed = baselineSchema.safeParse(raw);
	if (!parsed.success) {
		throw new Error(
			`Invalid baseline. Provide a complete Pinsha scan -o json report (schema ${SCAN_SCHEMA_VERSION}) without --baseline, with at least one workflow and no parse errors.`,
		);
	}
	const { metadata, report } = parsed.data;
	const { remaining, totalUnpinned, totalPinned, totalActions } = indexFindings(
		report.results,
	);
	const coverage = getMetrics({
		totalPinned,
		totalUnpinned,
		results: [],
	}).pinCoverage;
	if (
		report.totalFiles !== report.results.length ||
		report.totalActions !== totalActions ||
		report.totalPinned !== totalPinned ||
		report.totalUnpinned !== totalUnpinned ||
		report.summary.pinCoverage !== coverage ||
		!isDeepStrictEqual(metadata, {
			timestamp: report.timestamp,
			...report.summary,
		})
	) {
		throw new Error(
			"Invalid baseline. Report totals or metadata are inconsistent.",
		);
	}
	return { remaining, totalUnpinned };
}

async function readBaseline(filename: string, outputFile?: string) {
	const source = await lstat(filename).catch(() => undefined);
	if (!source?.isFile())
		throw new Error(
			"Cannot read baseline. Provide a regular JSON file from the trusted base revision.",
		);
	if (outputFile) {
		const target = await stat(outputFile).catch(
			(error: NodeJS.ErrnoException) => {
				if (error.code !== "ENOENT") throw error;
			},
		);
		if (source.dev === target?.dev && source.ino === target.ino) {
			throw new Error("Cannot overwrite the baseline with a scan report.");
		}
	}
	let raw: unknown;
	try {
		raw = JSON.parse(await readWorkflow(filename));
	} catch {
		throw new Error(
			"Cannot read baseline. Expected valid UTF-8 JSON from pinsha scan -o json.",
		);
	}
	return indexBaseline(raw);
}

/** Decorate current findings without removing existing ones from totals or reports. */
export async function compareBaseline(
	source: string | ScanResult[],
	report: ScanReport,
	outputFile?: string,
): Promise<void> {
	if (Array.isArray(source)) {
		if (!source.length)
			throw new Error(
				"Invalid baseline. No workflow files found in the trusted checkout.",
			);
		for (const { file, parseErrors, trace } of source) {
			if (parseErrors?.length)
				throw new Error(
					`Invalid baseline. Cannot parse workflow in the trusted checkout: ${file}`,
				);
			const failure = trace?.errors[0];
			if (failure)
				throw new Error(
					`Invalid baseline. Local trace incomplete in the trusted checkout at ${file}:${failure.line}. ${failure.message}`,
				);
		}
	}
	const { remaining, totalUnpinned } =
		typeof source === "string"
			? await readBaseline(source, outputFile)
			: indexFindings(source);
	// The command emits its usual diagnostics and returns an input error.
	// Never report a missing or malformed workflow as resolved.
	if (
		!report.results.length ||
		report.results.some(
			(file) => file.parseErrors?.length || file.trace?.errors.length,
		)
	)
		return;

	let existing = 0;
	for (const result of report.results) {
		const file = repositoryPath(result.file, true);
		for (const action of result.actions) {
			const status = actionStatus(action);
			if (status === "Skipped" || status === "Pinned") continue;
			const key = findingKey(file, action);
			const left = remaining.get(key) ?? 0;
			if (left) {
				remaining.set(key, left - 1);
				existing++;
				action.baselineStatus = "existing";
			} else {
				action.baselineStatus = "new";
			}
		}
	}
	report.baseline = {
		new: report.totalUnpinned - existing,
		existing,
		resolved: totalUnpinned - existing,
	};
}
