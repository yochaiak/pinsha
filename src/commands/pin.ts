import { hash } from "node:crypto";
import { type PendingRef, pendingRefs } from "../core/pin-refs.js";
import type { ActionPinner } from "../core/pinner.js";
import type { ScannerOptions } from "../core/scanner.js";
import type { CLIOptions, PinResult, ScanResult } from "../types/index.js";
import type { PinCommandResult } from "../utils/command-result.js";
import { exitManager } from "../utils/exit-manager.js";
import { readWorkflow, writeAtomic } from "../utils/file-utils.js";
import { inlineText } from "../utils/format.js";
import { ConsoleLogger, type Logger } from "../utils/logger.js";
import { sanitizeError } from "../utils/sanitize.js";
import { patchPath, workflowPatch } from "../utils/workflow-patch.js";
import {
	checkEditPath,
	checkParseErrors,
	createPinner,
	scanInputs,
} from "./workflows.js";

export class PinCommand {
	constructor(
		private readonly options: CLIOptions,
		private readonly logger: Logger = new ConsoleLogger(options.verbose),
	) {}

	private async processWorkflow(
		pinner: ActionPinner,
		{ file, actions }: ScanResult,
		digest: string | undefined,
	): Promise<PinResult> {
		// Network lookups run before we reopen any file. A parent directory
		// could have been replaced by a symlink in the meantime.
		const selected = this.options.repository || this.options.files?.length;
		if (selected) await checkEditPath(file);
		const original = await readWorkflow(file);
		if (hash("sha256", original) !== digest)
			throw new Error(
				"Workflow changed during pinning. Review the changes and retry.",
			);
		// The pinner computes edits in memory. Patch mode needs the same
		// validated candidate as a direct pin but must never write it.
		const result = await pinner.pinActions(
			original,
			actions,
			!this.options.patch && this.options.dryRun,
			file,
		);
		if (this.options.patch) {
			if ((await readWorkflow(file)) !== original)
				throw new Error(
					"Workflow changed during pinning. Review the changes and retry.",
				);
		} else if (!this.options.dryRun && original !== result.updatedContent) {
			if (selected) await checkEditPath(file);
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
		const { patch, dryRun, verbose } = this.options;
		const patches: string[] = [];
		let pinner: ActionPinner | undefined;
		try {
			this.logger.debugOptions("Pinning workflows", this.options);
			if (patch && this.options.workflowsPath)
				patchPath(this.options.workflowsPath);
			// Retain one digest and the lookup keys per pending file. Process the
			// keys in scan order, independent of filesystem completion order.
			const inputs = new Map<string, { digest: string; refs: PendingRef[] }>();
			const scanOptions = {
				...this.options,
				onUnpinned(file, content, actions) {
					inputs.set(file, {
						digest: hash("sha256", content),
						refs: pendingRefs(actions),
					});
				},
			} satisfies ScannerOptions;
			const results = await scanInputs(scanOptions, "edit");
			checkParseErrors(results);
			if (!results.length) this.logger.warn("No workflow files found.");
			for (const scan of results) {
				const { file, actions } = scan;
				if (scan.unpinnedCount === 0) {
					data.skipped += actions.length;
					continue;
				}
				data.attempted += scan.unpinnedCount;
				if (!pinner) {
					pinner = await createPinner(this.options, this.logger);
					await pinner.prepare(
						results.flatMap(({ file }) => inputs.get(file)?.refs ?? []),
					);
				}
				let edits: PinResult;
				try {
					edits = await this.processWorkflow(
						pinner,
						scan,
						inputs.get(file)?.digest,
					);
					if (patch && edits.success)
						patches.push(
							workflowPatch(file, edits.originalContent, edits.updatedContent),
						);
				} catch (error) {
					const reason = sanitizeError(error);
					this.logger.error(`${file}: ${reason}`);
					data.failed += scan.unpinnedCount;
					result.warnings.push(reason);
					continue;
				}
				data.pinned += edits.actionsPinned.length;
				data.failed += edits.actionsFailed.length;

				for (const { uses, sha, line, versionComment } of edits.actionsPinned) {
					data.details.push({ file, action: uses, status: "pinned", sha });
					if (!patch && (dryRun || verbose)) {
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
					const unsafe = patch && reason === "dynamic";
					if (unsafe) data.failed++;
					else data.skipped++;
					data.details.push({
						file,
						action: action.uses,
						status: unsafe ? "failed" : "skipped",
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
			const label = patch || dryRun ? "[DRY RUN] Would pin" : "Pinned";
			const summary = `${label} ${data.pinned}  ·  Skipped ${data.skipped}  ·  Failed ${data.failed}`;
			if (patch) {
				this.logger.info(summary);
				// Publish only a complete preview, even when a later workflow fails.
				if (data.failed)
					this.logger.error("No patch emitted. Resolve the errors and retry.");
				else if (data.pinned) process.stdout.write(patches.join(""));
			} else console.log(summary);
			result.exitCode = exitManager.setExitCode({
				command: "pin",
				failedCount: data.failed,
				pinnedCount: patch && data.failed ? 0 : data.pinned,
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
