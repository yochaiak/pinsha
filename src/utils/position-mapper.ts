/**
 * Position mapping utilities for converting byte offsets to line/column
 */

import type { LineCounter } from "yaml";

export interface Position {
	line: number;
	column: number;
}

/**
 * Convert byte offset to line/column position using YAML LineCounter
 * @param offset - Byte offset in the document
 * @param lineCounter - YAML LineCounter instance
 * @returns Position with 1-based line and column numbers
 */
export function offsetToPosition(offset: number, lineCounter: LineCounter): Position {
	const pos = lineCounter.linePos(offset);
	return {
		line: pos.line,
		column: pos.col,
	};
}

/**
 * Convert byte offset to line/column position by walking the string
 * Fallback for when LineCounter is not available
 * @param offset - Byte offset in the document
 * @param content - Full document content
 * @returns Position with 1-based line and column numbers
 */
export function offsetToPositionFallback(offset: number, content: string): Position {
	let line = 1;
	let column = 1;
	
	for (let i = 0; i < Math.min(offset, content.length); i++) {
		if (content[i] === '\n') {
			line++;
			column = 1;
		} else {
			column++;
		}
	}
	
	return { line, column };
}