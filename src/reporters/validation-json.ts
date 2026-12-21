import { sep } from "node:path";
import type { CheckResult } from "../core/validator.js";
import {
	type CLIOptions,
	type GitHubAction,
	type LookupFailure,
	parseErrorPositions,
	type ScanResult,
	type SourcePosition,
} from "../types/index.js";
import type { ValidateCommandResult } from "../utils/command-result.js";
import { sanitizeError } from "../utils/sanitize.js";

// Validation has a separate contract from offline scan and baseline reports.
const schemaVersion = "1.0.0";
type Outcome = "verified" | "unverified" | "unpinned" | "skipped";
interface Reference extends SourcePosition, Partial<LookupFailure> {
	file: string;
	uses: string;
	kind: GitHubAction["kind"];
	pinStatus: "pinned" | "unpinned" | "skipped";
	outcome: Outcome;
	sha?: string;
	target?: string;
}

export function validationText(value: unknown, token?: string): string {
	const text = value instanceof Error ? value.message : String(value);
	return sanitizeError(token ? text.replaceAll(token, "<redacted>") : text);
}

export class ValidationJsonReporter {
	private readonly rows: Reference[] = [];

	constructor(
		private readonly version: string,
		private readonly options: Pick<CLIOptions, "checkTargets" | "githubToken">,
	) {}

	private file(path: string): string {
		return validationText(path.split(sep).join("/"), this.options.githubToken);
	}

	add(
		file: string,
		action: GitHubAction,
		outcome: Outcome,
		check?: CheckResult,
	): void {
		const pinned = outcome === "verified" || outcome === "unverified";
		// Project only known fields. Never serialize the input document, token,
		// commit metadata or any raw response returned by the network client.
		this.rows.push({
			file: this.file(file),
			line: action.line,
			column: action.column,
			uses: validationText(action.uses, this.options.githubToken),
			kind: action.kind,
			pinStatus: pinned ? "pinned" : outcome,
			outcome,
			...(pinned && action.sha && { sha: action.sha }),
			...(check?.target && {
				target: validationText(check.target, this.options.githubToken),
			}),
			...(check &&
				"code" in check && {
					code: check.code,
					...(check.retryAfterSeconds !== undefined && {
						retryAfterSeconds: check.retryAfterSeconds,
					}),
				}),
		});
	}

	generate(
		files: ScanResult[] | undefined,
		data: ValidateCommandResult["data"],
		complete: boolean,
	): string {
		// The parser can include workflow-controlled text in diagnostics.
		// Expose positions and fixed messages, with details reserved for stderr.
		const errors: Array<
			Partial<SourcePosition> & {
				code: "input_error";
				message: string;
				file?: string;
			}
		> = [];
		for (const file of files ?? []) {
			for (const error of file.parseErrors ?? []) {
				errors.push({
					code: "input_error",
					message: "Cannot parse workflow.",
					file: this.file(file.file),
					...file[parseErrorPositions]?.get(error),
				});
			}
			for (const { line, column, message } of file.trace?.errors ?? []) {
				errors.push({
					code: "input_error",
					message: validationText(
						`Local trace incomplete. ${message}`,
						this.options.githubToken,
					),
					file: this.file(file.file),
					line,
					column,
				});
			}
		}
		if (!complete && !errors.length) {
			errors.push({
				code: "input_error",
				message: files
					? "No workflow files found."
					: "Could not read workflow inputs.",
			});
		}
		this.rows.sort((a, b) =>
			a.file < b.file
				? -1
				: a.file > b.file
					? 1
					: a.line - b.line || a.column - b.column,
		);
		return JSON.stringify(
			{
				schemaVersion,
				command: "validate",
				generator: { name: "pinsha", version: this.version },
				report: {
					complete,
					checkTargets: this.options.checkTargets ?? false,
					totals: {
						files: files?.length ?? 0,
						references: this.rows.length,
						verified: data.valid,
						unverified: data.invalid,
						unpinned: data.unpinned,
						skipped: data.skipped,
					},
					results: this.rows,
					errors,
				},
			},
			null,
			2,
		);
	}
}
