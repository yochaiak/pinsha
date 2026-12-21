import { isUtf8 } from "node:buffer";
import { constants } from "node:fs";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { CLIOptions } from "../types/index.js";

export async function readWorkflow(file: string): Promise<string> {
	const bytes = await fs.readFile(file, {
		flag: constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0),
	});
	if (!isUtf8(bytes)) throw new Error(`Workflow must use UTF-8: ${file}`);
	return bytes.toString("utf8");
}

function statIfPresent(file: string) {
	return fs.stat(file).catch((error: NodeJS.ErrnoException) => {
		if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
	});
}

// Resolve the deepest existing ancestor, even for deleted files and new
// report subdirectories reached through a symlink or Windows junction.
async function destinationPath(file: string): Promise<string> {
	const missing: string[] = [];
	let current = file;
	for (;;) {
		try {
			return path.join(await fs.realpath(current), ...missing.reverse());
		} catch (error) {
			const parent = path.dirname(current);
			if (
				(error as NodeJS.ErrnoException).code !== "ENOENT" ||
				parent === current
			)
				throw error;
			missing.push(path.basename(current));
			current = parent;
		}
	}
}

type ReportScope = Pick<CLIOptions, "changedFrom" | "config">;

/** A Git selection omits unchanged and deleted inputs. Never let an empty
 * comparison overwrite or recreate them as reports. */
async function checkComparisonReport(file: string, config?: string) {
	const { isWorkflowOrManifest } = await import("../core/discovery.js");
	function protect(root: string, destination: string, settings?: string) {
		const normalized = path.toNamespacedPath(destination);
		const relative = path.relative(path.toNamespacedPath(root), normalized);
		const inside =
			!path.isAbsolute(relative) && relative.split(path.sep)[0] !== "..";
		if (
			(settings !== undefined &&
				path.relative(path.toNamespacedPath(settings), normalized) === "") ||
			(inside && isWorkflowOrManifest(relative.split(path.sep).join("/")))
		)
			throw new Error(
				`Cannot overwrite an input file with a Pinsha report: ${file}`,
			);
	}
	const cwd = process.cwd();
	protect(cwd, path.resolve(file), config && path.resolve(config));
	// Junctions and short paths can give the same checkout different spellings.
	protect(
		await fs.realpath(cwd),
		await destinationPath(file),
		config && (await fs.realpath(config)),
	);
}

/** Protect selected inputs even when they could not be read as workflows. */
export async function checkReportPath(
	file: string,
	inputs: Array<{ file: string }>,
	scope: ReportScope = {},
): Promise<void> {
	if (scope.changedFrom !== undefined)
		await checkComparisonReport(file, scope.config);
	const name = path.basename(file).normalize().toLowerCase();
	const candidates = inputs
		.map((input) => input.file)
		.filter((input) => path.basename(input).normalize().toLowerCase() === name);
	if (!candidates.length) return;
	// Let the filesystem resolve a directory symlink before interpreting '..'.
	const target = await statIfPresent(file);
	for (const input of candidates) {
		const existing = target && (await statIfPresent(input));
		const matches = target
			? existing && existing.dev === target.dev && existing.ino === target.ino
			: path.resolve(input) === path.resolve(file);
		if (matches) {
			throw new Error(
				`Cannot overwrite an input file with a Pinsha report: ${file}`,
			);
		}
	}
}

/** Replace a file in one rename. Refuse symlink targets and preserve hard-linked originals. */
export async function writeAtomic(
	file: string,
	content: string,
	original?: string,
): Promise<void> {
	const dir = path.dirname(file);
	if (original === undefined) await fs.mkdir(dir, { recursive: true });

	const temp = await fs.mkdtemp(path.join(dir, ".pinsha-"));
	try {
		const staged = path.join(temp, "new");
		await fs.writeFile(staged, content, { flag: "wx", mode: 0o600 });
		const stat = await fs.lstat(file).catch((error: NodeJS.ErrnoException) => {
			if (error.code !== "ENOENT") throw error;
		});
		if (stat && !stat.isFile())
			throw new Error(`Expected a regular file: ${file}`);
		if (
			original !== undefined &&
			(!stat || (await readWorkflow(file)) !== original)
		) {
			throw new Error(
				`Workflow changed during pinning: ${file}. Review the changes and retry.`,
			);
		}
		if (stat) await fs.chmod(staged, stat.mode & 0o777);
		await fs.rename(staged, file);
	} finally {
		await fs.rm(temp, { force: true, recursive: true });
	}
}
