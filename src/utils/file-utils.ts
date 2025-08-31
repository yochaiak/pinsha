import * as fs from "node:fs/promises";
import * as path from "node:path";

export async function ensureDir(dirPath: string): Promise<void> {
	await fs.mkdir(dirPath, { recursive: true });
}

export async function ensureDirFor(filePath: string): Promise<void> {
	const dir = path.dirname(filePath);
	await ensureDir(dir);
}

export async function fileExists(filePath: string): Promise<boolean> {
	try {
		await fs.access(filePath);
		return true;
	} catch {
		return false;
	}
}

export async function backupFile(
	filePath: string,
): Promise<string | undefined> {
	if (await fileExists(filePath)) {
		const backupPath = `${filePath}.bak`;
		await fs.copyFile(filePath, backupPath);
		return backupPath;
	}
	return undefined;
}

export function detectLineEnding(content: string): "\n" | "\r\n" {
	const crlfIndex = content.indexOf("\r\n");
	return crlfIndex !== -1 ? "\r\n" : "\n";
}

export function preserveLineEndings(original: string, updated: string): string {
	const originalEnding = detectLineEnding(original);
	const updatedEnding = detectLineEnding(updated);

	if (originalEnding !== updatedEnding) {
		if (originalEnding === "\r\n") {
			return updated.replace(/\n/g, "\r\n");
		} else {
			return updated.replace(/\r\n/g, "\n");
		}
	}

	return updated;
}

export async function writeFileIfChanged(
	filePath: string,
	newContent: string,
): Promise<boolean> {
	try {
		const existingContent = await fs.readFile(filePath, "utf-8");
		if (existingContent === newContent) {
			return false;
		}
	} catch {
		// File doesn't exist, proceed to write
	}

	await ensureDirFor(filePath);
	await fs.writeFile(filePath, newContent, "utf-8");
	return true;
}
