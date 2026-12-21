import type { ActionPinner } from "../core/pinner.js";
import type { CLIOptions, PinResult, ScanResult } from "../types/index.js";
import type { PinCommandResult } from "../utils/command-result.js";
import { exitManager } from "../utils/exit-manager.js";
import { readWorkflow, writeAtomic } from "../utils/file-utils.js";
import { inlineText } from "../utils/format.js";
import { ConsoleLogger, type Logger } from "../utils/logger.js";
import { sanitizeError } from "../utils/sanitize.js";
import { checkParseErrors, createPinner, scanWorkflows } from "./workflows.js";

export class PinCommand {
	constructor(
		private readonly options: CLIOptions,
		private readonly logger: Logger = new ConsoleLogger(options.verbose),
	) {}

	private async processWorkflow(
		pinner: ActionPinner,
		{ file, actions }: ScanResult,
	): Promise<PinResult> {
		const original = await readWorkflow(file);
		const result = await pinner.pinActions(
			original,
			actions,
			this.options.dryRun ?? false,
			file,
		);
		if (!this.options.dryRun && original !== result.updatedContent) {
			await writeAtomic(file, result.updatedContent, original);
		}
		return result;
	}

	async execute(): Promise<PinCommandResult> {
		const result: PinCommandResult = {
			success: false,
			warnings: [],
			data: { attempted: 0, pinned: 0, skipped: 0, failed: 0, details: [] },
		};
		const { data } = result;
		let pinner: ActionPinner | undefined;
		try {
			this.logger.debugOptions("Pinning workflows", this.options);
			const results = await scanWorkflows(this.options);
			checkParseErrors(results);
			if (!results.length) this.logger.warn("No workflow files found.");
			for (const scan of results) {
				const { file, actions } = scan;
				if (scan.unpinnedCount === 0) {
					data.skipped += actions.length;
					continue;
				}
				data.attempted += scan.unpinnedCount;
				pinner ??= await createPinner(this.options, this.logger);
				let edits: PinResult;
				try {
					edits = await this.processWorkflow(pinner, scan);
				} catch (error) {
					const reason = sanitizeError(error);
					this.logger.error(`${file}: ${reason}`);
					data.failed += scan.unpinnedCount;
					result.warnings.push(reason);
					continue;
				}
				data.pinned += edits.actionsPinned.length;
				data.skipped += edits.actionsSkipped.length;
				data.failed += edits.actionsFailed.length;

				for (const { uses, sha, line, versionComment } of edits.actionsPinned) {
					data.details.push({ file, action: uses, status: "pinned", sha });
					if (this.options.dryRun || this.options.verbose) {
						const updated = uses.replace(/@.*/, `@${sha}`);
						const suffix =
							versionComment && "tag" in versionComment
								? ` # ${versionComment.tag}`
								: "";
						console.log(
							inlineText(`${file}:${line}  ${uses} → ${updated}${suffix}`),
						);
					}
					if (versionComment && "skipped" in versionComment) {
						this.logger.warn(
							`${file}:${line}  Skipped version comment for ${uses}: ${versionComment.skipped}`,
						);
					}
				}
				for (const { action, reason } of edits.actionsSkipped) {
					data.details.push({
						file,
						action: action.uses,
						status: "skipped",
						reason,
					});
					if (reason === "dynamic") {
						const message = `${file}:${action.line}  Review dynamic reference manually: ${action.uses}`;
						result.warnings.push(message);
						this.logger.warn(message);
					}
				}
				for (const { action, error, ...failure } of edits.actionsFailed) {
					const reason = sanitizeError(error);
					data.details.push({
						file,
						action: action.uses,
						status: "failed",
						reason,
						...failure,
					});
					const label = failure.code ? `[${failure.code}] ` : "";
					this.logger.error(
						`${file}:${action.line}  ${action.uses}  ${label}${reason}`,
					);
				}
			}
			const label = this.options.dryRun ? "[DRY RUN] Would pin" : "Pinned";
			console.log(
				`${label} ${data.pinned}  ·  Skipped ${data.skipped}  ·  Failed ${data.failed}`,
			);
			result.exitCode = exitManager.setExitCode({
				command: "pin",
				failedCount: data.failed,
				pinnedCount: data.pinned,
			});
			result.success = result.exitCode === 0;
		} catch (error) {
			result.error = sanitizeError(error);
			this.logger.error(result.error);
			result.exitCode = exitManager.setExitCode({
				command: "pin",
				error: result.error,
			});
		} finally {
			pinner?.destroy();
		}
		return result;
	}
}

export async function pinCommand(options: CLIOptions): Promise<void> {
	await new PinCommand(options).execute();
}
