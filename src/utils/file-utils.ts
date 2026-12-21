import { isUtf8 } from "node:buffer";
import { constants } from "node:fs";
import * as fs from "node:fs/promises";
import * as path from "node:path";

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

/** Protect selected inputs even when they could not be read as workflows. */
export async function checkReportPath(
	file: string,
	inputs: Array<{ file: string }>,
): Promise<void> {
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
