/**
 * AST/CST Type Definitions for Pinsha
 * Core types for the AST-based scanner and pinner
 */

// YAML Addressing
export type YamlPath = Array<string | number>;

export interface SourceSlice {
	start: number; // byte offset in file
	end: number; // exclusive
}

export type ScalarStyle =
	| "plain"
	| "single"
	| "double"
	| "blockFolded"
	| "blockLiteral";

export interface YamlScalarBinding {
	docIndex: number;
	path: YamlPath;
	nodeRange: SourceSlice; // includes quotes/comments
	valueRange: SourceSlice; // the scalar's raw value only
	style: ScalarStyle;
	isAlias: boolean;
	anchorName?: string; // if defined at source
	aliasTargetPath?: YamlPath; // where to edit instead
	eol: "\n" | "\r\n";
}

// Action IR (Domain Node)
export interface ActionRef {
	// Raw
	uses: string;
	kind: "step" | "reusable-workflow" | "docker" | "local" | "dynamic";

	// Parsed
	owner: string;
	repo: string;
	subpath?: string;
	ref?: string;
	version?: string;
	sha?: string;
	isDynamic?: boolean;

	// Classification
	refType: "sha" | "tag" | "branch" | "digest" | "dynamic" | "unknown";

	// Mapping back to YAML
	binding: YamlScalarBinding;

	// Position info
	line?: number;
	column?: number;

	// Additional metadata
	isAlias?: boolean;
	anchorName?: string;
	pinnedBy?: "sha" | "digest" | null;
}

export interface VisitorContext {
	filePath: string;
	content: string;
	eol: "\n" | "\r\n";
	resolutions?: ResolutionMap;
}
// Text Edit for surgical patches
export interface TextEdit {
	start: number;
	end: number;
	text: string;
}
// Resolution map
export type ResolutionMap = Map<string, string>; // "owner/repo@ref" -> SHA
