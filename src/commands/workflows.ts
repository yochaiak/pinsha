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

/** Share scope selection between the CLI and both sides of an Action comparison. */
export async function scanInputs(
	options: CLIOptions,
	scope: "selected" | "checkout" = "selected",
): Promise<ScanResult[]> {
	if (options.traceLocal) {
		const { traceLocal } = await import("../core/trace.js");
		return traceLocal(options);
	}
	// A single CLI directory can live outside the current working tree.
	// Paired checkouts always require a tree rooted at their own checkout.
	if (!options.repository && scope === "selected")
		return scanWorkflows(options);
	const { RepositoryDiscovery } = await import("../core/discovery.js");
	const discovery = new RepositoryDiscovery(options.ignoreFiles);
	const files = options.repository
		? await discovery.files(options.manifests)
		: await discovery.workflowFiles(
				options.workflowsPath ?? ".github/workflows",
			);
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
