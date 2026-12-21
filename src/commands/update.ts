import { isExactVersion } from "../ast/version-comment.js";
import { matchesPin } from "../core/pinner.js";
import { ActionValidator } from "../core/validator.js";
import { describeFailure } from "../resolvers/lookup-failure.js";
import type {
	CLIOptions,
	GitHubAction,
	PinUpdate,
	ScanResult,
} from "../types/index.js";
import { isRepository } from "../utils/action-key.js";
import { ExitCode } from "../utils/exit-manager.js";
import { readWorkflow } from "../utils/file-utils.js";
import { escapeRunnerLog, inlineText } from "../utils/format.js";
import { ConsoleLogger, type Logger } from "../utils/logger.js";
import { noChangedInputs } from "../utils/report-metrics.js";
import { sanitizeError } from "../utils/sanitize.js";
import { patchPath, workflowPatch } from "../utils/workflow-patch.js";
import { verificationError } from "./validate.js";
import {
	checkEditPath,
	checkParseErrors,
	createPinner,
	scanInputs,
} from "./workflows.js";

const fullSha = /^[a-f0-9]{40}$/i;
interface Request {
	repository: string;
	from: string;
	to: string;
}

interface Input extends ScanResult {
	selected: GitHubAction[];
	original: string;
}

async function readInputs(
	request: Request,
	options: CLIOptions,
): Promise<{ inputs: Input[]; files: number }> {
	if (options.workflowsPath) patchPath(options.workflowsPath);
	const scans = await scanInputs(options, "edit");
	checkParseErrors(scans);
	const inputs: Input[] = [];
	for (const scan of scans) {
		const selected = scan.actions.filter((action) =>
			matchesPin(action, request),
		);
		if (!selected.length) continue;
		patchPath(scan.file);
		inputs.push({ ...scan, selected, original: await readWorkflow(scan.file) });
	}
	return { inputs, files: scans.length };
}

async function verifyTargets(
	inputs: Input[],
	update: PinUpdate,
	options: CLIOptions,
	logger: Logger,
) {
	const validator = new ActionValidator({ ...options, checkTargets: true });
	const targets = new Map<string, GitHubAction>();
	const entries = inputs.flatMap(({ file, selected }) =>
		selected.map((old) => {
			const action = { ...old, sha: update.sha };
			const key = validator.key(action);
			targets.set(key, action);
			return { action, key, file };
		}),
	);
	const checks = await validator.checkAll(targets);
	let valid = true;
	for (const { action, key, file } of entries) {
		const result = checks.get(key);
		if (!result || "code" in result) {
			const location = `${file}:${action.line}  ${action.owner}/${action.repo}@${update.sha}`;
			logger.error(
				verificationError(
					action,
					location,
					result ?? { code: "unresolved_ref" },
				),
			);
			valid = false;
		}
	}
	return valid;
}

/** Emit one self-contained patch only after all destinations and edits are verified. */
async function preview(
	request: Request,
	options: CLIOptions,
	logger: Logger,
): Promise<ExitCode> {
	const { repository, from, to } = request;
	const [owner, repo, extra] = repository.split("/");
	if (!owner || !repo || extra !== undefined || !isRepository(owner, repo))
		throw new Error("Specify exactly one GitHub repository as owner/repo.");
	if (!fullSha.test(from))
		throw new Error("--from requires a full 40-character commit SHA.");
	const tag = isExactVersion(to) ? to : undefined;
	if (!tag && !fullSha.test(to))
		throw new Error(
			"--to requires an exact SemVer tag such as v1.2.3 or a full 40-character commit SHA.",
		);

	const { inputs, files } = await readInputs(request, options);
	if (!files && options.changedFrom !== undefined) {
		logger.info(noChangedInputs);
		return ExitCode.SUCCESS;
	}
	if (!inputs.length) {
		const scope =
			options.changedFrom !== undefined
				? "the --changed-from selection"
				: options.files
					? "the --file selection"
					: "the workflow path";
		logger.error(
			`No matching pins for ${repository}@${from}. Check ${scope} and filters.`,
		);
		return ExitCode.COMMAND_ERROR;
	}
	const pinner = await createPinner(options, logger);
	try {
		const resolved = tag
			? await pinner.resolveTag(owner, repo, tag)
			: { sha: to };
		if ("code" in resolved) {
			logger.error(
				`${repository}@${to}  [${resolved.code}] ${describeFailure(resolved)}`,
			);
			return ExitCode.COMMAND_ERROR;
		}
		const sha = resolved.sha.toLowerCase();
		if (sha === from) {
			logger.info(
				`No changes. ${repository}@${to} already identifies ${from}.`,
			);
			return ExitCode.SUCCESS;
		}

		const update: PinUpdate = {
			repository,
			from,
			sha,
			...(tag && { tag, kind: "tag" }),
		};
		if (!(await verifyTargets(inputs, update, options, logger)))
			return ExitCode.COMMAND_ERROR;
		const patches: string[] = [];
		const locations: string[] = [];
		for (const { file, actions, original, selected } of inputs) {
			const result = await pinner.pinActions(
				original,
				actions,
				false,
				file,
				update,
			);
			for (const { action, error } of result.actionsFailed)
				logger.error(`${file}:${action.line}  ${action.uses}  ${error}`);
			if (!result.success || !result.actionsPinned.length)
				return ExitCode.COMMAND_ERROR;
			for (const { line, versionComment } of result.actionsPinned) {
				if (versionComment && "skipped" in versionComment)
					logger.warn(
						`${file}:${line}  Skipped version comment. ${versionComment.skipped}`,
					);
			}
			for (const action of selected)
				locations.push(
					`${file}:${action.line}  ${action.owner}/${action.repo}`,
				);
			patches.push(workflowPatch(file, original, result.updatedContent));
		}
		for (const { file, original } of inputs) {
			if (
				options.repository ||
				options.files?.length ||
				options.changedFrom !== undefined
			)
				await checkEditPath(file);
			if ((await readWorkflow(file)) !== original)
				throw new Error(
					`Workflow changed during preview. Review ${file} and retry.`,
				);
		}
		logger.info(`${repository}  ${from} → ${sha}${tag ? ` (${tag})` : ""}`);
		logger.info(`https://github.com/${repository}/compare/${from}...${sha}`);
		for (const location of locations)
			logger.info(escapeRunnerLog(inlineText(location)));
		logger.info(
			`Would update ${locations.length} reference${locations.length === 1 ? "" : "s"} in ${inputs.length} file${inputs.length === 1 ? "" : "s"}. Existing comments are preserved. Review any old version labels.`,
		);
		process.stdout.write(patches.join(""));
		return ExitCode.SUCCESS;
	} finally {
		pinner.destroy();
	}
}

export async function updateCommand(
	request: Request,
	options: CLIOptions,
): Promise<void> {
	const logger = new ConsoleLogger(options.verbose);
	try {
		process.exitCode = await preview(
			{ ...request, from: request.from.toLowerCase() },
			options,
			logger,
		);
	} catch (error) {
		logger.error(sanitizeError(error));
		process.exitCode = ExitCode.GENERAL_ERROR;
	}
	if (process.exitCode !== ExitCode.SUCCESS) logger.error("No patch emitted.");
}
