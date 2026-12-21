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

/** Detect output paths that reach an input through a directory alias. */
export async function checkReportPath(
	file: string,
	inputs: Array<{ file: string }>,
): Promise<void> {
	if (!/\.ya?ml$/i.test(file)) return;
	const target = await fs.stat(file).catch((error: NodeJS.ErrnoException) => {
		if (error.code !== "ENOENT") throw error;
	});
	if (!target) return;
	const name = path.basename(file).normalize().toLowerCase();
	for (const input of inputs) {
		if (path.basename(input.file).normalize().toLowerCase() !== name) continue;
		const existing = await fs.stat(input.file);
		if (existing.dev === target.dev && existing.ino === target.ino) {
			throw new Error(
				`Cannot overwrite a workflow with a scan report: ${file}`,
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
