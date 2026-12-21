import { LineCounter, parseAllDocuments } from "yaml";

export function parseWorkflow(content: string) {
	const lineCounter = new LineCounter();
	// yaml's scalar ranges already include precise source positions. Retaining
	// the separate CST token tree is unnecessary for these edits.
	const docs = parseAllDocuments(content, { lineCounter, prettyErrors: false });
	const eol = content.includes("\r\n") ? ("\r\n" as const) : ("\n" as const);
	return { docs, content, eol, lineCounter };
}

export type CachedDocument = ReturnType<typeof parseWorkflow>;

/** Cache only the current workflow. Old ASTs can be collected between files. */
export class DocumentRegistry {
	private current: { path: string; parsed: CachedDocument } | undefined;

	load(filePath: string, content: string): CachedDocument {
		if (
			this.current?.path === filePath &&
			this.current.parsed.content === content
		) {
			return this.current.parsed;
		}
		const parsed = parseWorkflow(content);
		this.current = { path: filePath, parsed };
		return parsed;
	}

	clear(): void {
		this.current = undefined;
	}
}
