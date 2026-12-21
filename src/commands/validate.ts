import type { ActionPinner } from "../core/pinner.js";
import { describeFailure } from "../resolvers/lookup-failure.js";
import type { CLIOptions, GitHubAction, LookupResult } from "../types/index.js";
import type { ValidateCommandResult } from "../utils/command-result.js";
import { mapLimit } from "../utils/concurrency.js";
import { exitManager } from "../utils/exit-manager.js";
import { ConsoleLogger, type Logger } from "../utils/logger.js";
import { getRepoKey } from "../utils/repo-utils.js";
import { actionStatus } from "../utils/report-metrics.js";
import { sanitizeError } from "../utils/sanitize.js";
import { checkParseErrors, createPinner, scanWorkflows } from "./workflows.js";

export class ValidateCommand {
	constructor(
		private readonly options: CLIOptions,
		private readonly logger: Logger = new ConsoleLogger(options.verbose),
	) {}

	async execute(): Promise<ValidateCommandResult> {
		const result: ValidateCommandResult = {
			success: false,
			warnings: [],
			data: { valid: 0, unpinned: 0, invalid: 0, skipped: 0, offenders: [] },
		};
		const { data } = result;
		let pinner: ActionPinner | undefined;
		try {
			this.logger.debugOptions("Validating workflows", this.options);
			const results = await scanWorkflows(this.options);
			checkParseErrors(results);
			if (!results.length) {
				if (this.options.strictMode)
					throw new Error("No workflow files found.");
				this.logger.warn("No workflow files found.");
			}

			// Verify each repository + commit just once across steps and files.
			const targets = new Map<string, GitHubAction>();
			const entries = results.flatMap(({ file, actions }) =>
				actions.map((action) => {
					const status = actionStatus(action);
					const key =
						status === "Pinned"
							? `${getRepoKey(action.owner, action.repo)}@${action.sha}`.toLowerCase()
							: undefined;
					if (key) targets.set(key, action);
					return { file, action, status, key };
				}),
			);
			const checks = new Map<string, LookupResult>();
			if (targets.size) {
				const resolver = await createPinner(this.options, this.logger);
				pinner = resolver;
				await mapLimit(
					[...targets],
					this.options.maxConcurrency ?? 5,
					async ([key, action]) => {
						checks.set(key, await resolver.validatePinnedAction(action));
					},
				);
			}

			for (const { file, action, status, key } of entries) {
				const location = `${file}:${action.line}  ${action.uses}`;
				const check = key ? checks.get(key) : undefined;
				if (status === "Skipped") {
					data.skipped++;
					this.logger.debug(`Skipped ${location}`);
				} else if (check && "sha" in check) {
					data.valid++;
					this.logger.debug(`Verified ${location}`);
				} else {
					const issue = key ? "invalid" : "unpinned";
					data[issue]++;
					data.offenders.push({
						file,
						action: action.uses,
						line: action.line,
						issue,
						...check,
					});
					this.logger.warn(
						check
							? `Could not verify  ${location}  [${check.code}] ${describeFailure(check)}`
							: `${status}  ${location}`,
					);
				}
			}

			console.log(
				`Verified ${data.valid}  ·  Unpinned ${data.unpinned}  ·  Unverified ${data.invalid}  ·  Skipped ${data.skipped}`,
			);
			result.exitCode = exitManager.setExitCode({
				command: "validate",
				strictMode: this.options.strictMode ?? false,
				unpinnedCount: data.unpinned,
				invalidCount: data.invalid,
			});
			result.success = result.exitCode === 0;
		} catch (error) {
			result.error = sanitizeError(error);
			this.logger.error(result.error);
			result.exitCode = exitManager.setExitCode({
				command: "validate",
				error: result.error,
			});
		} finally {
			pinner?.destroy();
		}
		return result;
	}
}

export async function validateCommand(options: CLIOptions): Promise<void> {
	await new ValidateCommand(options).execute();
}
