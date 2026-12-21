import type { ActionPinner } from "../core/pinner.js";
import { WorkflowScanner } from "../core/scanner.js";
import type { CLIOptions, ScanResult } from "../types/index.js";
import type { Logger } from "../utils/logger.js";

export function scanWorkflows(options: CLIOptions): Promise<ScanResult[]> {
	return new WorkflowScanner(
		options.workflowsPath,
		options.ignoreFiles,
		options,
	).scanWorkflows();
}

export async function scanRepository(
	options: CLIOptions,
): Promise<ScanResult[]> {
	const { RepositoryDiscovery } = await import("../core/discovery.js");
	const discovery = new RepositoryDiscovery(options.ignoreFiles);
	const files = await discovery.files(options.manifests);
	return new WorkflowScanner(undefined, undefined, options).scanFiles(files);
}

export async function createPinner(
	options: CLIOptions,
	logger: Logger,
): Promise<ActionPinner> {
	const { ActionPinner } = await import("../core/pinner.js");
	return new ActionPinner(options.githubToken, {
		...options,
		protocol: options.gitProtocol ?? "https",
		logger,
	});
}

/** Check the entire scan before starting network calls or editing any file. */
export function checkParseErrors(results: ScanResult[]): void {
	const errors = results.flatMap(({ file, parseErrors }) =>
		(parseErrors ?? []).map((error) => `${file}: ${error}`),
	);
	if (errors.length)
		throw new Error(`Cannot parse workflow: ${errors.join(" · ")}`);
}
