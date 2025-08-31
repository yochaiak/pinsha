import chalk from "chalk";
import ora, { type Ora } from "ora";
import { ActionPinner } from "../core/pinner.js";
import { WorkflowScanner } from "../core/scanner.js";
import type { CLIOptions, GitHubAction } from "../types/index.js";
import type { ValidateCommandResult } from "../utils/command-result.js";
import { mapLimit } from "../utils/concurrency.js";
import { exitManager } from "../utils/exit-manager.js";
import { ConsoleLogger, type Logger } from "../utils/logger.js";
import { getEnvOptions, mergeOptions } from "../utils/options.js";

export class ValidateCommand {
	private logger: Logger;
	private pinner: ActionPinner;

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
			useGitResolverFirst: this.options.useGitResolverFirst ?? true,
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

		this.pinner = new ActionPinner(this.options.githubToken, pinnerOptions);

		// Log sanitized options in debug mode
		this.logger.debugOptions(
			"Validate command initialized with options",
			this.options,
		);
	}

	private isPinned(action: GitHubAction): boolean {
		// SHA means pinned (40-char hex string)
		return !!(action.sha && /^[a-f0-9]{40}$/i.test(action.sha));
	}

	private formatActionReference(action: GitHubAction): string {
		return `${action.owner}/${action.repo}@${action.ref || action.version || action.sha || "unknown"}`;
	}

	async execute(): Promise<ValidateCommandResult> {
		let spinner: Ora | undefined;
		const result: ValidateCommandResult = {
			success: false,
			warnings: [],
			data: {
				valid: 0,
				unpinned: 0,
				invalid: 0,
				offenders: [],
			},
		};

		try {
			spinner = ora("Validating workflows...").start();

			const scanner = new WorkflowScanner(
				this.options.workflowsPath ?? ".github/workflows",
				this.options.ignoreFiles ?? [],
			);

			const scanResults = await scanner.scanWorkflows();

			if (scanResults.length === 0) {
				if (spinner?.isSpinning) {
					spinner.succeed("No workflow files found.");
				} else {
					this.logger.info("No workflow files found.");
				}
				result.success = true;
				return result;
			}

			const maxConcurrency = this.options.maxConcurrency ?? 5;
			let processedCount = 0;
			const totalActions = scanResults.reduce(
				(sum, r) => sum + r.actions.length,
				0,
			);

			for (const scanResult of scanResults) {
				if (scanResult.actions.length === 0) continue;

				// Process actions with concurrency control
				await mapLimit(scanResult.actions, maxConcurrency, async (action) => {
					if (!action) return;

					processedCount++;

					if (spinner) {
						spinner.text = `Validating action ${processedCount}/${totalActions}: ${action.uses}`;
					}

					if (!this.isPinned(action)) {
						// Not pinned (using tag or branch)
						result.data.unpinned++;
						result.data.offenders.push({
							file: scanResult.file,
							action: this.formatActionReference(action),
							issue: "unpinned",
						});

						if (this.options.verbose) {
							this.logger.warn(
								`Unpinned: ${action.uses} in ${scanResult.file}:${action.line}`,
							);
						}
					} else {
						// Pinned with SHA - validate it exists
						const isValid = await this.pinner.validatePinnedAction(action);

						if (isValid) {
							result.data.valid++;
							if (this.options.verbose) {
								this.logger.success(
									`Valid: ${action.uses} in ${scanResult.file}:${action.line}`,
								);
							}
						} else {
							result.data.invalid++;
							result.data.offenders.push({
								file: scanResult.file,
								action: this.formatActionReference(action),
								issue: "invalid",
							});
							this.logger.error(
								`Invalid SHA: ${action.uses} in ${scanResult.file}:${action.line}`,
							);
						}
					}
				});
			}

			if (spinner?.isSpinning) {
				spinner.succeed("Validation completed");
			}

			// Generate summary
			const hasIssues = result.data.unpinned > 0 || result.data.invalid > 0;

			console.log("\n" + chalk.bold("Validation Summary:"));
			console.log(chalk.green(`  ✓ Valid: ${result.data.valid}`));

			if (result.data.unpinned > 0) {
				console.log(chalk.yellow(`  ⚠ Unpinned: ${result.data.unpinned}`));
			}

			if (result.data.invalid > 0) {
				console.log(chalk.red(`  ✗ Invalid: ${result.data.invalid}`));
			}

			// List offenders in non-verbose mode
			if (!this.options.verbose && result.data.offenders.length > 0) {
				console.log("\n" + chalk.bold("Issues found:"));

				// Group by file
				const byFile = new Map<
					string,
					Array<{ action: string; issue: string }>
				>();
				for (const offender of result.data.offenders) {
					if (!byFile.has(offender.file)) {
						byFile.set(offender.file, []);
					}
					byFile.get(offender.file)!.push({
						action: offender.action,
						issue: offender.issue,
					});
				}

				for (const [file, issues] of byFile) {
					console.log(chalk.gray(`\n  ${file}:`));
					for (const { action, issue } of issues) {
						const icon = issue === "unpinned" ? "⚠" : "✗";
						const color = issue === "unpinned" ? chalk.yellow : chalk.red;
						console.log(color(`    ${icon} ${action} (${issue})`));
					}
				}
			}

			if (hasIssues) {
				console.log(
					"\n" + chalk.yellow('💡 Run "pinsha pin" to fix unpinned actions'),
				);
			} else {
				console.log(
					"\n" + chalk.green("🎉 All actions are properly pinned and valid!"),
				);
			}

			// Use ExitManager for consistent exit codes
			result.exitCode = exitManager.setExitCode({
				command: "validate",
				strictMode: this.options.strictMode ?? false,
				unpinnedCount: result.data.unpinned,
				vulnerableCount: result.data.invalid, // Treat invalid SHAs as vulnerable
			});

			if (result.exitCode !== 0) {
				this.logger.debug(
					`Exit code: ${result.exitCode} - ${exitManager.getExitSummary()}`,
				);
			}

			result.success = !hasIssues || !this.options.strictMode;
		} catch (error) {
			if (spinner?.isSpinning) {
				spinner.fail("Validation failed");
			}

			result.error = error instanceof Error ? error.message : String(error);
			this.logger.error(result.error);

			result.exitCode = exitManager.setExitCode({
				command: "validate",
				error: result.error,
			});
		} finally {
			if (spinner?.isSpinning) {
				spinner.stop();
			}
		}

		return result;
	}
}

export async function validateCommand(options: CLIOptions): Promise<void> {
	const command = new ValidateCommand(options);
	await command.execute();
}
