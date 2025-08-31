import * as fs from "node:fs/promises";
import chalk from "chalk";
import ora, { type Ora } from "ora";
import { ActionPinner } from "../core/pinner.js";
import { WorkflowScanner } from "../core/scanner.js";
import type { ResolverMetrics } from "../resolvers/resolver-interface.js";
import type { CLIOptions, GitHubAction, PinResult } from "../types/index.js";
import type { PinCommandResult } from "../utils/command-result.js";
import { exitManager } from "../utils/exit-manager.js";
import { writeFileIfChanged } from "../utils/file-utils.js";
import { ConsoleLogger, type Logger } from "../utils/logger.js";
import { getEnvOptions, mergeOptions } from "../utils/options.js";
import { sanitizeError } from "../utils/sanitize.js";

export class PinCommand {
	private logger: Logger;
	private pinner: ActionPinner;
	// Resolver metrics will be populated via callback
	private resolverMetrics?: ResolverMetrics;

	constructor(
		private options: CLIOptions,
		logger?: Logger,
	) {
		this.logger =
			logger ??
			new ConsoleLogger(options.verbose, process.env.NO_COLOR === "true");
		this.options = mergeOptions(options, {}, getEnvOptions());
		const pinnerOptions: any = {
			maxConcurrency: this.options.maxConcurrency ?? 5,
			useGitResolverFirst: this.options.useGitResolverFirst ?? true, // Use git resolver by default to avoid rate limits!
			logger: this.logger,
		};

		// Only add optional properties if they are defined
		if (this.options.gitProtocol !== undefined) {
			pinnerOptions.protocol = this.options.gitProtocol;
		}
		if (this.options.sshKeyPath !== undefined) {
			pinnerOptions.sshKeyPath = this.options.sshKeyPath;
		}
		if (this.options.knownHostsPath !== undefined) {
			pinnerOptions.knownHostsPath = this.options.knownHostsPath;
		}
		if (this.options.includePRRefs !== undefined) {
			pinnerOptions.includePRRefs = this.options.includePRRefs;
		}
		if (this.options.unsafeAllowInsecureSSL !== undefined) {
			pinnerOptions.unsafeAllowInsecureSSL =
				this.options.unsafeAllowInsecureSSL;
		}
		if (this.options.unsafeAllowInsecureSSH !== undefined) {
			pinnerOptions.unsafeAllowInsecureSSH =
				this.options.unsafeAllowInsecureSSH;
		}

		// Add filter options
		if (this.options.excludeActions?.length) {
			pinnerOptions.excludeActions = this.options.excludeActions;
		}
		if (this.options.includeOnlyActions?.length) {
			pinnerOptions.includeOnlyActions = this.options.includeOnlyActions;
		}

		// Add metrics callback to track resolver performance
		pinnerOptions.metricsCallback = (metrics: ResolverMetrics) => {
			this.resolverMetrics = metrics;
			if (this.options.verbose) {
				this.logger.debug(
					`Resolver metrics - Cache hits: ${metrics.cacheHits}, Misses: ${metrics.cacheMisses}, Failures: ${metrics.failures}`,
				);
			}
		};

		this.pinner = new ActionPinner(this.options.githubToken, pinnerOptions);

		// Log sanitized options in debug mode
		this.logger.debugOptions(
			"Pin command initialized with options",
			this.options,
		);
	}

	private generateDryRunDiff(
		file: string,
		actions: Array<{ action: GitHubAction; sha: string }>,
	): Array<string> {
		const lines: Array<string> = [`File: ${file}`];

		for (const { action, sha } of actions) {
			const before = action.uses;
			const after = action.subpath
				? `${action.owner}/${action.repo}/${action.subpath}@${sha}`
				: `${action.owner}/${action.repo}@${sha}`;

			lines.push(`  Line ${action.line}: ${before} → ${after}`);
		}

		return lines;
	}

	private async processWorkflowFile(result: {
		file: string;
		actions: Array<GitHubAction>;
	}): Promise<PinResult> {
		try {
			const fileContent = await fs.readFile(result.file, "utf-8");

			// Use the pinner's pinActions method which properly handles multiple instances
			const pinResult = await this.pinner.pinActions(
				fileContent,
				result.actions,
				this.options.dryRun ?? false,
				result.file,
			);

			// Write file if not dry run and content changed
			if (
				!this.options.dryRun &&
				pinResult.updatedContent !== pinResult.originalContent
			) {
				const changed = await writeFileIfChanged(
					result.file,
					pinResult.updatedContent,
				);
				if (!changed && pinResult.actionsPinned.length > 0) {
					this.logger.debug(
						`No changes written to ${result.file} (content unchanged)`,
					);
				}
			}

			return pinResult;
		} catch (error) {
			return {
				file: result.file,
				originalContent: "",
				updatedContent: "",
				actionsPinned: [],
				actionsSkipped: [],
				actionsFailed: [],
				success: false,
				error: sanitizeError(error),
			};
		}
	}

	async execute(): Promise<PinCommandResult> {
		let spinner: Ora | undefined;
		const result: PinCommandResult = {
			success: false,
			warnings: [],
			data: {
				attempted: 0,
				pinned: 0,
				skipped: 0,
				failed: 0,
				details: [],
			},
		};

		try {
			if (!this.options.dryRun) {
				spinner = ora("Scanning workflows...").start();
			} else {
				this.logger.info("[DRY RUN] Scanning workflows...");
			}

			const scanner = new WorkflowScanner(
				this.options.workflowsPath ?? ".github/workflows",
				this.options.ignoreFiles ?? [],
			);

			const scanResults = await scanner.scanWorkflows();
			const unpinnedWorkflows = scanResults.filter((r) => r.unpinnedCount > 0);

			if (unpinnedWorkflows.length === 0) {
				if (spinner?.isSpinning) {
					spinner.succeed("All actions are already pinned!");
				} else {
					this.logger.success("All actions are already pinned!");
				}
				result.success = true;
				return result;
			}

			const totalUnpinned = unpinnedWorkflows.reduce(
				(sum, r) => sum + r.unpinnedCount,
				0,
			);

			if (spinner) {
				spinner.text = `Found ${totalUnpinned} unpinned action(s) in ${unpinnedWorkflows.length} file(s)`;
			} else {
				this.logger.info(
					`Found ${totalUnpinned} unpinned action(s) in ${unpinnedWorkflows.length} file(s)`,
				);
			}

			// Process each workflow file
			let filesProcessed = 0;
			const totalFiles = unpinnedWorkflows.length;
			
			for (const scanResult of unpinnedWorkflows) {
				filesProcessed++;
				if (spinner) {
					const actionsCount = scanResult.actions.length;
					spinner.text = `Processing file ${filesProcessed}/${totalFiles}: ${scanResult.file} (${actionsCount} actions)...`;
				}

				const pinResult = await this.processWorkflowFile(scanResult);

				// Track results
				result.data.attempted += scanResult.actions.length;
				result.data.pinned += pinResult.actionsPinned.length;
				result.data.skipped += pinResult.actionsSkipped.length;
				result.data.failed += pinResult.actionsFailed.length;

				// Add details
				for (const action of pinResult.actionsPinned) {
					result.data.details.push({
						file: scanResult.file,
						action: action.uses,
						status: "pinned",
						sha: action.sha,
					});
				}

				for (const { action, reason } of pinResult.actionsSkipped) {
					result.data.details.push({
						file: scanResult.file,
						action: action.uses,
						status: "skipped",
						reason,
					});
				}

				for (const { action, error } of pinResult.actionsFailed) {
					result.data.details.push({
						file: scanResult.file,
						action: action.uses,
						status: "failed",
						reason: error,
					});
				}

				// Show progress in verbose mode or dry run
				if (this.options.dryRun && pinResult.actionsPinned.length > 0) {
					const diff = this.generateDryRunDiff(
						scanResult.file,
						pinResult.actionsPinned.map((a) => ({
							action: { ...a, uses: a.uses },
							sha: a.sha,
						})),
					);
					console.log(chalk.yellow("\n[DRY RUN] Would apply:"));
					diff.forEach((line) => {
						console.log(chalk.gray(line));
					});
				} else if (this.options.verbose && pinResult.actionsPinned.length > 0) {
					console.log(chalk.green(`\n✓ Pinned in ${scanResult.file}:`));
					for (const action of pinResult.actionsPinned) {
						console.log(chalk.gray(`  - ${action.uses} → ${action.sha}`));
					}
				}

				if (!pinResult.success && pinResult.error) {
					this.logger.error(
						`Failed to process ${scanResult.file}: ${pinResult.error}`,
					);
				}
			}

			if (spinner?.isSpinning) {
				spinner.succeed("Pinning completed");
			}

			// Summary output
			if (this.options.dryRun) {
				console.log(
					chalk.yellow(`\n[DRY RUN] Would pin ${result.data.pinned} action(s)`),
				);
				if (result.data.skipped > 0) {
					console.log(chalk.gray(`Skipped ${result.data.skipped} action(s)`));
				}
				if (result.data.failed > 0) {
					console.log(
						chalk.red(`Failed to resolve ${result.data.failed} action(s)`),
					);
				}
			} else {
				console.log(
					chalk.green(
						`\n✓ Successfully pinned ${result.data.pinned} action(s)`,
					),
				);
				if (result.data.skipped > 0) {
					console.log(chalk.gray(`Skipped ${result.data.skipped} action(s)`));
				}
				if (result.data.failed > 0) {
					console.log(
						chalk.red(`✗ Failed to pin ${result.data.failed} action(s)`),
					);
					result.warnings.push(
						`Failed to pin ${result.data.failed} action(s). Check verbose output for details.`,
					);
				}
			}

			// Show resolver metrics if verbose mode
			if (this.options.verbose && this.resolverMetrics) {
				const metrics = this.resolverMetrics;
				const hitRate =
					metrics.totalRequests > 0
						? ((metrics.cacheHits / metrics.totalRequests) * 100).toFixed(1)
						: "0.0";
				console.log(chalk.gray(`\nResolver performance:`));
				console.log(chalk.gray(`  Cache hit rate: ${hitRate}%`));
				console.log(
					chalk.gray(
						`  Average latency: ${metrics.averageLatencyMs.toFixed(0)}ms`,
					),
				);
				if (metrics.failures > 0) {
					console.log(chalk.gray(`  Negative cache hits: ${metrics.failures}`));
				}
			}

			// Use ExitManager for consistent exit codes
			const exitCode = exitManager.setExitCode({
				command: "pin",
				failedCount: result.data.failed,
				pinnedCount: result.data.pinned,
				strictMode: this.options.strictMode ?? false,
			});

			result.exitCode = exitCode;

			if (exitCode !== 0) {
				this.logger.debug(
					`Exit code: ${exitCode} - ${exitManager.getExitSummary()}`,
				);
			}

			result.success = result.data.failed === 0;
		} catch (error) {
			if (spinner?.isSpinning) {
				spinner.fail("Pin operation failed");
			}

			result.error = error instanceof Error ? error.message : String(error);
			this.logger.error(sanitizeError(result.error));

			const exitCode = exitManager.setExitCode({
				command: "pin",
				error: result.error,
			});
			result.exitCode = exitCode;
		} finally {
			if (spinner?.isSpinning) {
				spinner.stop();
			}
			// No longer using resolution cache directly
		}

		return result;
	}
}

export async function pinCommand(options: CLIOptions): Promise<void> {
	const command = new PinCommand(options);
	await command.execute();
}
