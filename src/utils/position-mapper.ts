import type { LineCounter } from "yaml";

/** YAML ranges and JavaScript string indices are UTF-16 code unit offsets. */
export function offsetToPosition(offset: number, lineCounter: LineCounter) {
	const { line, col } = lineCounter.linePos(offset);
	return { line, column: col };
}
