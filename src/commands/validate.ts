import { ActionValidator } from "../core/validator.js";
import {
	ValidationJsonReporter,
	validationText,
} from "../reporters/validation-json.js";
import { describeFailure } from "../resolvers/lookup-failure.js";
import type {
	CLIOptions,
	GitHubAction,
	LookupFailure,
	ScanResult,
} from "../types/index.js";
import type { ValidateCommandResult } from "../utils/command-result.js";
import { exitManager } from "../utils/exit-manager.js";
import { checkReportPath, writeAtomic } from "../utils/file-utils.js";
import { escapeRunnerLog } from "../utils/format.js";
import { ConsoleLogger, type Logger } from "../utils/logger.js";
import { actionStatus, noChangedInputs } from "../utils/report-metrics.js";
import { getPackageVersion } from "../utils/version.js";
import { checkParseErrors, scanInputs } from "./workflows.js";

export function verificationError(
	action: GitHubAction,
	location: string,
	check: LookupFailure & { target?: string },
): string {
	const scope = check.target ? ` target ${check.target}` : "";
	const reason =
		check.target && check.code === "unresolved_ref"
			? action.kind === "reusable-workflow"
				? "Expected a regular .yml or .yaml file directly in .github/workflows. Check the path and case."
				: "Expected a regular action manifest. Check the directory and case."
			: describeFailure(check);
	return `Could not verify${scope}  ${location}  [${check.code}] ${reason}`;
}

export class ValidateCommand {
	constructor(
		private readonly options: CLIOptions,
		private readonly logger: Logger = new ConsoleLogger(options.verbose),
	) {}

	private async emit(
		output: string,
		files: ScanResult[] | undefined,
	): Promise<void> {
		const { outputFile } = this.options;
		if (!outputFile) {
			console.log(escapeRunnerLog(output));
			return;
		}
		// A failed read leaves us without a complete list of input identities.
		if (!files && /\.ya?ml$/i.test(outputFile)) {
			throw new Error(
				"Cannot safely write a report to a YAML path after an input read failure.",
			);
		}
		await checkReportPath(
			outputFile,
			files ?? (this.options.files ?? []).map((file) => ({ file })),
			this.options,
		);
		await writeAtomic(outputFile, `${output}\n`);
		this.logger.success(
			validationText(`Report saved to ${outputFile}`, this.options.githubToken),
		);
	}

	async execute(): Promise<ValidateCommandResult> {
		const result: ValidateCommandResult = {
			success: false,
			warnings: [],
			data: { valid: 0, unpinned: 0, invalid: 0, skipped: 0, offenders: [] },
		};
		const { data } = result;
		const redact = (value: unknown) =>
			validationText(value, this.options.githubToken);
		try {
			this.logger.debugOptions("Validating workflows", this.options);
			const json =
				this.options.outputFormat === "json"
					? new ValidationJsonReporter(await getPackageVersion(), this.options)
					: undefined;
			let results: ScanResult[] | undefined;
			try {
				results = await scanInputs(this.options);
				checkParseErrors(results);
				for (const { file, trace } of results) {
					const first = trace?.errors[0];
					if (first)
						throw new Error(
							`Local trace incomplete at ${file}:${first.line}:${first.column}. ${first.message}`,
						);
				}
				if (!results.length) {
					if (this.options.changedFrom !== undefined)
						this.logger.info(noChangedInputs);
					else if (this.options.strictMode)
						throw new Error("No workflow files found.");
					else this.logger.warn("No workflow files found.");
				}
			} catch (error) {
				if (json) await this.emit(json.generate(results, data, false), results);
				throw error;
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
			const checks = await validator.checkAll(targets);
			for (const { file, action, status, key } of entries) {
				const location = `${file}:${action.line}  ${action.uses}`;
				const check = key ? checks.get(key) : undefined;
				if (status === "Skipped") {
					data.skipped++;
					json?.add(file, action, "skipped");
					this.logger.debug(redact(`Skipped ${location}`));
				} else if (check && "sha" in check) {
					data.valid++;
					json?.add(file, action, "verified", check);
					this.logger.debug(
						redact(
							`Verified ${location}${check.target ? `  Found ${check.target}` : ""}`,
						),
					);
				} else {
					const issue = key ? "invalid" : "unpinned";
					data[issue]++;
					json?.add(file, action, key ? "unverified" : "unpinned", check);
					data.offenders.push({
						file,
						action: action.uses,
						line: action.line,
						issue,
						...check,
					});
					if (!check) {
						this.logger.warn(redact(`${status}  ${location}`));
						continue;
					}
					this.logger.warn(redact(verificationError(action, location, check)));
				}
			}

			const label = this.options.checkTargets
				? "Commit and target existence  ·  "
				: "";
			const summary = `${label}Verified ${data.valid}  ·  Unpinned ${data.unpinned}  ·  Unverified ${data.invalid}  ·  Skipped ${data.skipped}`;
			await this.emit(json?.generate(results, data, true) ?? summary, results);
			result.exitCode = exitManager.setExitCode({
				command: "validate",
				strictMode: this.options.strictMode ?? false,
				unpinnedCount: data.unpinned,
				invalidCount: data.invalid,
			});
			result.success = result.exitCode === 0;
		} catch (error) {
			result.error = redact(error);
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
