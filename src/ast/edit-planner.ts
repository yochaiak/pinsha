import type { SourceSlice } from "./types.js";

export interface PlannedEdit {
	range: SourceSlice;
	replacement: string;
	docIndex: number;
}

/** YAML offsets are absolute across documents, even in a multi-document stream. */
export class EditPlanner {
	private edits: PlannedEdit[] = [];

	addEdit(edit: PlannedEdit): void {
		this.edits.push(edit);
	}

	getEdits(): PlannedEdit[] {
		return [...this.edits].sort((a, b) => a.range.start - b.range.start);
	}

	validate(edits = this.getEdits(), length = Number.MAX_SAFE_INTEGER): void {
		let previousEnd = 0;
		for (const { range, docIndex } of edits) {
			const { start, end } = range;
			if (
				!Number.isSafeInteger(start) ||
				!Number.isSafeInteger(end) ||
				start < 0 ||
				start >= end ||
				end > length
			) {
				throw new Error(
					`Invalid edit range [${start}, ${end}) in document ${docIndex + 1}`,
				);
			}
			if (start < previousEnd)
				throw new Error(`Overlapping edits in document ${docIndex + 1}`);
			previousEnd = end;
		}
	}

	apply(content: string): string {
		const edits = this.getEdits();
		if (!edits.length) return content;
		this.validate(edits, content.length);
		// Join slices once. Rebuilding a whole file for each action is quadratic.
		const parts: string[] = [];
		let cursor = 0;
		for (const { range, replacement } of edits) {
			parts.push(content.slice(cursor, range.start), replacement);
			cursor = range.end;
		}
		parts.push(content.slice(cursor));
		return parts.join("");
	}

	clear(): void {
		this.edits = [];
	}
}
