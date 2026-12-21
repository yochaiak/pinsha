import { hash } from "node:crypto";
import { sep } from "node:path";
import {
	type GitHubAction,
	parseErrorPositions,
	type PinResult,
	type ScanResult,
	type SourcePosition,
} from "../types/index.js";
import { getRepoKey } from "../utils/repo-utils.js";
import { validationText } from "./validation-json.js";

type Outcome = "proposed" | "skipped" | "failed" | "manual";
interface Detail {
	outcome: Outcome;
	sha?: string;
	commitUrl?: string;
	code?: string;
	message?: string;
	retryAfterSeconds?: number;
}
interface Reference extends Detail, SourcePosition {
	file: string;
	uses: string;
	kind: GitHubAction["kind"];
}
interface PreviewError extends Partial<SourcePosition> {
	file: string;
	code: "input_error" | "preview_error";
	message: string;
}

const previewError = {
	code: "preview_error",
	message: "Could not safely preview this file. Review the source and retry.",
} as const;

function position({ line, column }: SourcePosition): string {
	return `${line}:${column}`;
}

/** Non-editable inputs also occur in clean files, where the pinner never runs. */
function remaining(action: GitHubAction, failed: boolean): Detail {
	if (action.kind === "docker") return { outcome: "skipped", code: "docker" };
	if (
		action.kind === "local-action" ||
		action.kind === "local-reusable-workflow"
	)
		return { outcome: "skipped", code: "local" };
	if (action.sha) return { outcome: "skipped", code: "already_pinned" };
	if (failed) return { outcome: "failed", ...previewError };
	if (action.isDynamic)
		return {
			outcome: "manual",
			code: "dynamic",
			message: "Review this dynamic reference manually.",
		};
	// An alias pointing to another uses scalar changes with its anchor. It is
	// intentionally omitted from the edit list and needs no second replacement.
	return { outcome: "skipped", code: "alias" };
}

/** Project the same edit plan used for the preview. Never include raw YAML. */
export class PinJsonReporter {
	private readonly rows: Reference[] = [];
	private readonly errors: PreviewError[] = [];
	private readonly counts = { proposed: 0, skipped: 0, failed: 0, manual: 0 };

	constructor(
		private readonly version: string,
		private readonly mode: "patch" | "dry-run",
		private readonly token?: string,
	) {}

	private file(path: string): string {
		return validationText(path.split(sep).join("/"), this.token);
	}

	add(scan: ScanResult, edits?: PinResult): void {
		const file = this.file(scan.file);
		const failed = !edits && scan.unpinnedCount > 0;
		if (failed) this.errors.push({ file, ...previewError });
		const changes = new Map<string, Detail>();
		for (const action of edits?.actionsPinned ?? []) {
			const repo = getRepoKey(action.owner, action.repo);
			changes.set(position(action), {
				outcome: "proposed",
				sha: action.sha,
				commitUrl: validationText(
					`https://github.com/${repo}/commit/${action.sha}`,
					this.token,
				),
			});
		}
		for (const {
			action,
			code,
			error,
			retryAfterSeconds,
		} of edits?.actionsFailed ?? []) {
			changes.set(position(action), {
				outcome: code ? "failed" : "manual",
				code: code ?? "unsafe_edit",
				message: validationText(error, this.token),
				...(retryAfterSeconds !== undefined && { retryAfterSeconds }),
			});
		}
		for (const action of scan.actions) {
			const detail = changes.get(position(action)) ?? remaining(action, failed);
			this.counts[detail.outcome]++;
			this.rows.push({
				file,
				line: action.line,
				column: action.column,
				uses: validationText(action.uses, this.token).replace(
					/^(docker:\/\/)[^/:@]+:[^/@]*@(?!sha256:)/i,
					"$1<redacted>@",
				),
				kind: action.kind,
				...detail,
			});
		}
	}

	generate(files: ScanResult[], patch: string): string {
		// Parse diagnostics can include source text. Keep only the location.
		const errors = [...this.errors];
		for (const input of files) {
			for (const error of input.parseErrors ?? []) {
				errors.push({
					code: "input_error",
					file: this.file(input.file),
					message: "Cannot parse workflow.",
					...input[parseErrorPositions]?.get(error),
				});
			}
		}
		const complete =
			!errors.length && !this.counts.failed && !this.counts.manual;
		this.rows.sort((a, b) =>
			a.file < b.file
				? -1
				: a.file > b.file
					? 1
					: a.line - b.line || a.column - b.column,
		);
		return JSON.stringify(
			{
				schemaVersion: "1.0.0",
				command: "pin",
				mode: this.mode,
				generator: { name: "pinsha", version: this.version },
				report: {
					complete,
					totals: {
						files: files.length,
						references: this.rows.length,
						...this.counts,
					},
					results: this.rows,
					errors,
					...(complete && patch && { patchSha256: hash("sha256", patch) }),
				},
			},
			null,
			2,
		);
	}
}
