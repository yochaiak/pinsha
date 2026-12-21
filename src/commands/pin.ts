import { hash } from "node:crypto";
import { fstatSync, type Stats } from "node:fs";
import { lstat, stat } from "node:fs/promises";
import { type PendingRef, pendingRefs } from "../core/pin-refs.js";
import type { ActionPinner } from "../core/pinner.js";
import type { ScannerOptions } from "../core/scanner.js";
import { PinJsonReporter } from "../reporters/pin-json.js";
import type { CLIOptions, PinResult, ScanResult } from "../types/index.js";
import type { PinCommandResult } from "../utils/command-result.js";
import { exitManager } from "../utils/exit-manager.js";
import {
	checkReportPath,
	readWorkflow,
	writeAtomic,
} from "../utils/file-utils.js";
import { inlineText } from "../utils/format.js";
import { ConsoleLogger, type Logger } from "../utils/logger.js";
import { noChangedInputs } from "../utils/report-metrics.js";
import { sanitizeError } from "../utils/sanitize.js";
import { getPackageVersion } from "../utils/version.js";
import { patchPath, workflowPatch } from "../utils/workflow-patch.js";
import {
	checkEditPath,
	checkParseErrors,
	createPinner,
	scanInputs,
} from "./workflows.js";

async function checkDestination(
	path: string,
	inputs: ScanResult[],
	options: CLIOptions,
) {
	const extra = [
		options.config,
		options.sshKeyPath,
		options.knownHostsPath,
	].filter((file): file is string => !!file);
	await checkReportPath(
		path,
		[...inputs, ...extra.map((file) => ({ file }))],
		options,
	);
	const output = await lstat(path).catch((error: NodeJS.ErrnoException) => {
		if (error.code !== "ENOENT") throw error;
	});
	if (!output) return;
	if (!output.isFile())
		throw new Error(`Expected a regular report file: ${path}`);
	// Unlike selected workflows, configuration and SSH inputs may themselves
	// be links to a file with an entirely different name.
	for (const file of extra) {
		const input = await stat(file).catch((error: NodeJS.ErrnoException) => {
			if (error.code !== "ENOENT") throw error;
		});
		if (input && input.dev === output.dev && input.ino === output.ino)
			throw new Error(
				`Cannot overwrite an input file with a Pinsha report: ${path}`,
			);
	}
	// A shell redirection opens the destination before Pinsha starts.
	for (const fd of [1, 2]) {
		let stream: Stats;
		try {
			stream = fstatSync(fd);
		} catch (error) {
			// A closed descriptor cannot refer to the report.
			if ((error as NodeJS.ErrnoException).code === "EBADF") continue;
			throw error;
		}
		if (
			stream.isFile() &&
			stream.dev === output.dev &&
			stream.ino === output.ino
		)
			throw new Error("Use a separate report path from stdout and stderr.");
	}
}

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
		const selected =
			this.options.repository ||
			this.options.files?.length ||
			this.options.changedFrom !== undefined;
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
		const { patch, dryRun, verbose, pinReportPath } = this.options;
		const patches: string[] = [];
		let pinner: ActionPinner | undefined;
		try {
			if (pinReportPath !== undefined) {
				if (!patch && !dryRun)
					throw new Error("--report-json requires --patch or --dry-run.");
				if (!pinReportPath.trim() || pinReportPath === "-")
					throw new Error("--report-json requires a separate file path.");
			}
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
			const report = pinReportPath
				? new PinJsonReporter(
						await getPackageVersion(),
						patch ? "patch" : "dry-run",
						this.options.githubToken,
					)
				: undefined;
			if (pinReportPath)
				await checkDestination(pinReportPath, results, this.options);
			const saveReport = async (text = "") => {
				if (!pinReportPath || !report) return;
				await checkDestination(pinReportPath, results, this.options);
				await writeAtomic(pinReportPath, `${report.generate(results, text)}\n`);
			};
			try {
				checkParseErrors(results);
			} catch (error) {
				await saveReport();
				throw error;
			}
			if (!results.length) {
				if (this.options.changedFrom !== undefined)
					this.logger.info(noChangedInputs);
				else this.logger.warn("No workflow files found.");
			}
			for (const scan of results) {
				const { file, actions } = scan;
				if (scan.unpinnedCount === 0) {
					data.skipped += actions.length;
					report?.add(scan);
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
					report?.add(scan);
					const reason = sanitizeError(error);
					this.logger.error(`${file}: ${reason}`);
					data.failed += scan.unpinnedCount;
					result.warnings.push(reason);
					continue;
				}
				report?.add(scan, edits);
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
			const patchText = patch && !data.failed ? patches.join("") : "";
			await saveReport(patchText);
			const label = patch || dryRun ? "[DRY RUN] Would pin" : "Pinned";
			const summary = `${label} ${data.pinned}  ·  Skipped ${data.skipped}  ·  Failed ${data.failed}`;
			if (patch) {
				this.logger.info(summary);
				// Publish only a complete preview, even when a later workflow fails.
				if (data.failed)
					this.logger.error("No patch emitted. Resolve the errors and retry.");
				else if (patchText) process.stdout.write(patchText);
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
