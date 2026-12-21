import { ActionValidator, type CheckResult } from "../core/validator.js";
import { describeFailure } from "../resolvers/lookup-failure.js";
import type { CLIOptions, GitHubAction } from "../types/index.js";
import type { ValidateCommandResult } from "../utils/command-result.js";
import { mapLimit } from "../utils/concurrency.js";
import { exitManager } from "../utils/exit-manager.js";
import { ConsoleLogger, type Logger } from "../utils/logger.js";
import { actionStatus } from "../utils/report-metrics.js";
import { sanitizeError } from "../utils/sanitize.js";
import { checkParseErrors, scanWorkflows } from "./workflows.js";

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
		try {
			this.logger.debugOptions("Validating workflows", this.options);
			const results = await scanWorkflows(this.options);
			checkParseErrors(results);
			if (!results.length) {
				if (this.options.strictMode)
					throw new Error("No workflow files found.");
				this.logger.warn("No workflow files found.");
			}

			// Count each use while verifying each distinct target only once.
			const validator = new ActionValidator(this.options);
			const targets = new Map<string, GitHubAction>();
			const entries = results.flatMap(({ file, actions }) =>
				actions.map((action) => {
					const status = actionStatus(action);
					const key = status === "Pinned" ? validator.key(action) : undefined;
					if (key) targets.set(key, action);
					return { file, action, status, key };
				}),
			);
			const checks = new Map<string, CheckResult>();
			await mapLimit(
				[...targets],
				this.options.maxConcurrency ?? 5,
				async ([key, action]) => {
					checks.set(key, await validator.check(action));
				},
			);
			for (const { file, action, status, key } of entries) {
				const location = `${file}:${action.line}  ${action.uses}`;
				const check = key ? checks.get(key) : undefined;
				if (status === "Skipped") {
					data.skipped++;
					this.logger.debug(`Skipped ${location}`);
				} else if (check && "sha" in check) {
					data.valid++;
					this.logger.debug(
						`Verified ${location}${check.target ? `  Found ${check.target}` : ""}`,
					);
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
					if (!check) {
						this.logger.warn(`${status}  ${location}`);
						continue;
					}
					const scope = check.target ? ` target ${check.target}` : "";
					const reason =
						check.target && check.code === "unresolved_ref"
							? action.kind === "reusable-workflow"
								? "Expected a regular .yml or .yaml file directly in .github/workflows. Check the path and case."
								: "Expected a regular action manifest. Check the directory and case."
							: describeFailure(check);
					this.logger.warn(
						`Could not verify${scope}  ${location}  [${check.code}] ${reason}`,
					);
				}
			}

			const label = this.options.checkTargets
				? "Commit and target existence  ·  "
				: "";
			console.log(
				`${label}Verified ${data.valid}  ·  Unpinned ${data.unpinned}  ·  Unverified ${data.invalid}  ·  Skipped ${data.skipped}`,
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
		}
		return result;
	}
}

export async function validateCommand(options: CLIOptions): Promise<void> {
	await new ValidateCommand(options).execute();
}
