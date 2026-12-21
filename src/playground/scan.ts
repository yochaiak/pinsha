import { parseWorkflow } from "../ast/document-registry.js";
import { IRBuilder } from "../ast/ir-builder.js";
import type { ActionRef } from "../ast/types.js";
import { ScannerVisitor } from "../ast/visitor.js";
import { offsetToPosition } from "../utils/position-mapper.js";

interface ScanRow {
	uses: string;
	line: number;
	status: "Pinned" | "Unpinned" | "Skipped" | "Dynamic";
}

export interface TextScan {
	errors: string[];
	rows: ScanRow[];
	pinned: number;
	unpinned: number;
	skipped: number;
}

function failure(message: string): TextScan {
	return { errors: [message], rows: [], pinned: 0, unpinned: 0, skipped: 0 };
}

function status(action: ActionRef): ScanRow["status"] {
	if (action.kind === "local" || action.kind === "docker") return "Skipped";
	if (action.kind === "dynamic") return "Dynamic";
	return action.pinnedBy === "sha" ? "Pinned" : "Unpinned";
}

/** Run the CLI's offline scan on a single in-memory workflow. */
export function scanText(input: string): TextScan {
	if (input.length > 100_000) {
		return failure(
			"The playground accepts up to 100,000 characters. Use the CLI for larger files.",
		);
	}

	try {
		const cached = parseWorkflow(input);
		const { actions, errors } = new IRBuilder().build(cached);
		if (errors.length) {
			// Parser messages can include keys, values or snippets from a private
			// workflow. Return only a source position and a fixed diagnostic.
			const error =
				"empty" in cached.docs
					? cached.docs.errors[0]
					: cached.docs.find((doc) => doc.errors.length)?.errors[0];
			if (error) {
				const { line, column } = offsetToPosition(
					error.pos[0],
					cached.lineCounter,
				);
				const label =
					error.code === "DUPLICATE_KEY"
						? "Duplicate YAML key"
						: "Invalid YAML";
				return failure(`${label} at line ${line}, column ${column}.`);
			}
			return failure(
				"Check the workflow structure, aliases and uses fields. Remote actions require owner/repo@ref.",
			);
		}

		const { pinned, unpinned, total } = new ScannerVisitor({
			filePath: "workflow.yml",
			content: input,
			eol: cached.eol,
		}).visit(actions);
		const rows = actions.map((action) => ({
			uses: action.uses,
			line: action.line ?? 1,
			status: status(action),
		}));
		return { errors: [], rows, pinned, unpinned, skipped: rows.length - total };
	} catch {
		return failure(
			"The playground could not parse this input. Try a smaller or less deeply nested workflow.",
		);
	}
}
