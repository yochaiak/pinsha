import { isAbsolute, relative, sep } from "node:path";

const context = 3;

/** Git applies the emitted paths relative to the directory where Pinsha ran. */
export function patchPath(file: string): string {
	const path = relative(process.cwd(), file);
	const parts = path.split(sep);
	if (isAbsolute(path) || parts[0] === "..") {
		throw new Error(
			"Patch paths must be inside the current directory. Run Pinsha from the project root.",
		);
	}
	if (
		parts.some(
			(part) => part.toLowerCase() === ".git" || /[\\:\p{Cc}]/u.test(part),
		)
	) {
		throw new Error(`Unsafe Git patch path: ${file}`);
	}
	return parts.join("/");
}

function quote(path: string): string {
	// Git accepts quoted UTF-8 paths, including escaped double quotes.
	return /[\s"]/.test(path) ? JSON.stringify(path) : path;
}

/**
 * Pinsha's planner changes refs in place. Matching lines by position keeps
 * repeated refs unambiguous and avoids a general-purpose quadratic diff.
 */
export function workflowPatch(
	file: string,
	original: string,
	updated: string,
): string {
	if (original === updated) return "";
	const name = patchPath(file);
	const before = original.split("\n");
	const after = updated.split("\n");
	const finalLF = original.endsWith("\n");
	if (before.length !== after.length || finalLF !== updated.endsWith("\n")) {
		throw new Error(
			"Cannot export a patch that changes the workflow's line structure.",
		);
	}
	if (finalLF) {
		before.pop();
		after.pop();
	}

	const hunks: Array<{ start: number; end: number }> = [];
	for (let i = 0; i < before.length; i++) {
		if (before[i] === after[i]) continue;
		const start = Math.max(0, i - context);
		const end = Math.min(i + context + 1, before.length);
		const last = hunks.at(-1);
		if (last && start <= last.end) last.end = end;
		else hunks.push({ start, end });
	}

	const a = quote(`a/${name}`);
	const b = quote(`b/${name}`);
	const lines = [`diff --git ${a} ${b}`, `--- ${a}`, `+++ ${b}`];
	function emit(prefix: string, i: number) {
		lines.push(prefix + (prefix === "+" ? after[i] : before[i]));
		if (!finalLF && i === before.length - 1) {
			lines.push("\\ No newline at end of file");
		}
	}
	for (const { start, end } of hunks) {
		const range = `${start + 1},${end - start}`;
		lines.push(`@@ -${range} +${range} @@`);
		let i = start;
		while (i < end) {
			if (before[i] === after[i]) {
				emit(" ", i++);
				continue;
			}
			const first = i;
			while (i < end && before[i] !== after[i]) emit("-", i++);
			for (let j = first; j < i; j++) emit("+", j);
		}
	}
	// Splitting on LF alone preserves CRLF and mixed endings byte for byte.
	return `${lines.join("\n")}\n`;
}
