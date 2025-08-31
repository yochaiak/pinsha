/**
 * Edit Planner - Ensures non-overlapping edits and maintains document integrity
 */

import type { SourceSlice } from "./types.js";

export interface PlannedEdit {
	range: SourceSlice;
	replacement: string;
	docIndex: number;
	preserveStyle?:
		| "plain"
		| "single"
		| "double"
		| "blockFolded"
		| "blockLiteral"
		| undefined;
}

export class EditPlanner {
	private edits: PlannedEdit[] = [];

	/**
	 * Add an edit to the plan
	 */
	addEdit(edit: PlannedEdit): void {
		this.edits.push(edit);
	}

	/**
	 * Validate that no edits overlap
	 * @throws Error if edits overlap
	 */
	validate(): void {
		// Sort edits by document index, then by start position
		const sorted = [...this.edits].sort((a, b) => {
			if (a.docIndex !== b.docIndex) {
				return a.docIndex - b.docIndex;
			}
			return a.range.start - b.range.start;
		});

		// Check for overlaps within each document
		const byDoc = new Map<number, PlannedEdit[]>();
		for (const edit of sorted) {
			if (!byDoc.has(edit.docIndex)) {
				byDoc.set(edit.docIndex, []);
			}
			byDoc.get(edit.docIndex)!.push(edit);
		}

		for (const [docIndex, docEdits] of byDoc) {
			for (let i = 0; i < docEdits.length - 1; i++) {
				const current = docEdits[i];
				const next = docEdits[i + 1];

				if (!current || !next) continue;

				// Check if current edit ends after next edit starts (overlap)
				if (current.range.end > next.range.start) {
					throw new Error(
						`Overlapping edits detected in document ${docIndex}: ` +
							`[${current.range.start}-${current.range.end}] overlaps with ` +
							`[${next.range.start}-${next.range.end}]`,
					);
				}
			}
		}
	}

	/**
	 * Merge adjacent or overlapping edits where possible
	 * This is a safety mechanism - ideally edits shouldn't overlap
	 */
	merge(): PlannedEdit[] {
		if (this.edits.length === 0) return [];

		// Sort edits
		const sorted = [...this.edits].sort((a, b) => {
			if (a.docIndex !== b.docIndex) {
				return a.docIndex - b.docIndex;
			}
			return a.range.start - b.range.start;
		});

		const merged: PlannedEdit[] = [];
		let current = sorted[0];

		if (!current) return [];

		for (let i = 1; i < sorted.length; i++) {
			const next = sorted[i];

			if (!next) continue;

			// If different document or no overlap/adjacency, add current and move on
			if (
				current.docIndex !== next.docIndex ||
				current.range.end < next.range.start
			) {
				merged.push(current);
				current = next;
			} else {
				// Merge the edits (this shouldn't happen with proper planning)
				console.warn(
					`Merging overlapping/adjacent edits at [${current.range.start}-${current.range.end}] ` +
						`and [${next.range.start}-${next.range.end}]`,
				);

				const mergedEdit: PlannedEdit = {
					range: {
						start: current.range.start,
						end: Math.max(current.range.end, next.range.end),
					},
					replacement: current.replacement + next.replacement,
					docIndex: current.docIndex,
				};

				if (current.preserveStyle || next.preserveStyle) {
					mergedEdit.preserveStyle =
						current.preserveStyle || next.preserveStyle;
				}

				current = mergedEdit;
			}
		}

		merged.push(current);
		return merged;
	}

	/**
	 * Apply edits to content
	 * @param content Original content
	 * @returns Modified content
	 */
	apply(content: string): string {
		// Validate first
		this.validate();

		// Sort edits by position (reverse order for applying)
		const sorted = [...this.edits].sort((a, b) => {
			if (a.docIndex !== b.docIndex) {
				return b.docIndex - a.docIndex;
			}
			return b.range.start - a.range.start;
		});

		// Apply edits from end to start to maintain positions
		let result = content;
		for (const edit of sorted) {
			const before = result.slice(0, edit.range.start);
			const after = result.slice(edit.range.end);

			// Apply style preservation if needed
			let replacement = edit.replacement;
			if (edit.preserveStyle) {
				replacement = this.applyStyle(replacement, edit.preserveStyle);
			}

			result = before + replacement + after;
		}

		return result;
	}

	/**
	 * Apply quoting style to a value
	 */
	private applyStyle(
		value: string,
		style: PlannedEdit["preserveStyle"],
	): string {
		switch (style) {
			case "single":
				return `'${value.replace(/'/g, "''")}'`;
			case "double":
				return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
			case "plain":
				return value;
			case "blockFolded":
				return `>-\n  ${value.replace(/\n/g, "\n  ")}`;
			case "blockLiteral":
				return `|-\n  ${value.replace(/\n/g, "\n  ")}`;
			default:
				return value;
		}
	}

	/**
	 * Get planned edits sorted by position
	 */
	getEdits(): PlannedEdit[] {
		return [...this.edits].sort((a, b) => {
			if (a.docIndex !== b.docIndex) {
				return a.docIndex - b.docIndex;
			}
			return a.range.start - b.range.start;
		});
	}

	/**
	 * Clear all planned edits
	 */
	clear(): void {
		this.edits = [];
	}
}
