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
	input: CLIOptions,
	scope: "selected" | "checkout" | "edit" = "selected",
): Promise<ScanResult[]> {
	// A tracing preference must never turn a local call into an edit target.
	const editing = scope === "edit";
	const options = editing ? { ...input, traceLocal: false } : input;
	const changed = options.changedFrom !== undefined;
	if (changed && scope === "checkout")
		throw new Error("--changed-from is unavailable for checkout comparisons.");
	if (
		!changed &&
		options.files &&
		(options.repository ||
			options.manifests?.length ||
			(options.workflowsPath !== undefined &&
				options.workflowsPath !== ".github/workflows"))
	)
		throw new Error(
			"Use --file without --repository, --manifest or a custom --workflows-path.",
		);
	if (editing && !changed) {
		if (options.manifests?.length && !options.repository)
			throw new Error("--manifest requires --repository.");
		if (
			options.repository &&
			options.workflowsPath !== undefined &&
			options.workflowsPath !== ".github/workflows"
		)
			throw new Error("Use either --repository or --workflows-path.");
	}
	if (options.traceLocal) {
		const { traceLocal } = await import("../core/trace.js");
		return traceLocal(options);
	}
	// A single CLI directory can live outside the current working tree.
	// Paired checkouts always require a tree rooted at their own checkout.
	if (!options.repository && !options.files && !changed && scope !== "checkout")
		return scanWorkflows(options);
	const { RepositoryDiscovery } = await import("../core/discovery.js");
	const discovery = new RepositoryDiscovery(options.ignoreFiles);
	const files = await discovery.roots(options);
	return new WorkflowScanner(undefined, undefined, {
		...options,
		requireActionManifests: editing || options.files !== undefined || changed,
	}).scanFiles(files);
}

/** Network lookups may have left time for a selected parent directory to change. */
export async function checkEditPath(file: string): Promise<void> {
	const { RepositoryDiscovery } = await import("../core/discovery.js");
	if ((await new RepositoryDiscovery().find(file)) !== file)
		throw new Error(
			`Selected file changed during resolution: ${file}. Review the changes and retry.`,
		);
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
