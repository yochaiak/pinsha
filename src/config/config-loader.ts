import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import type { CLIOptions } from "../types/index.js";
import { getEnvOptions, mergeOptions } from "../utils/options.js";

const configSchema = z
	.strictObject({
		workflowsPath: z.string().min(1),
		checkTargets: z.boolean(),
		githubAnnotations: z.boolean(),
		githubToken: z.string(),
		excludeActions: z.array(z.string()),
		includeOnlyActions: z.array(z.string()),
		outputFormat: z.enum(["json", "markdown", "console", "sarif"]),
		outputFile: z.string().min(1),
		dryRun: z.boolean(),
		annotateVersion: z.boolean(),
		verbose: z.boolean(),
		ignoreFiles: z.array(z.string()),
		strictMode: z.boolean(),
		traceLocal: z.boolean(),
		maxConcurrency: z.number().int().min(1).max(32),
		gitProtocol: z.enum(["https", "ssh"]),
		sshKeyPath: z.string(),
		knownHostsPath: z.string(),
		includePRRefs: z.boolean(),
		unsafeAllowInsecureSSL: z.boolean(),
		unsafeAllowInsecureSSH: z.boolean(),
		useGitResolverFirst: z.boolean(),
	})
	.partial();

function validate(raw: unknown, source: string): CLIOptions {
	const parsed = configSchema.safeParse(raw);
	if (!parsed.success) {
		const problems = parsed.error.issues.map(
			(issue) => `${issue.path.join(".") || "config"}: ${issue.message}`,
		);
		throw new Error(`Invalid ${source}\n${problems.join("\n")}`);
	}
	// Validation doesn't coerce values. Inputs contain only supplied options.
	return parsed.data as CLIOptions;
}

async function readConfig(filename: string): Promise<CLIOptions> {
	const ext = extname(filename).toLowerCase();
	if (![".json", ".yml", ".yaml"].includes(ext))
		throw new Error("Use a .yml, .yaml or .json config file.");
	const text = await readFile(filename, "utf8");
	let raw: unknown;
	try {
		raw =
			ext === ".json" ? JSON.parse(text) : parse(text, { prettyErrors: false });
	} catch {
		// Syntax errors can include lines containing credentials.
		throw new Error(
			`Cannot parse configuration file ${filename}. Check its syntax.`,
		);
	}
	return validate(raw, filename);
}

// Only read explicitly selected data files. An untrusted checkout cannot execute
// JavaScript or redirect output by adding a configuration file.
export async function loadOptions(
	path?: string,
	flags: CLIOptions = {},
): Promise<CLIOptions> {
	const file = path ? await readConfig(path) : {};
	return validate(mergeOptions(flags, file, getEnvOptions()), "options");
}
