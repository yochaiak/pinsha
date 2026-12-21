/**
 * AST/CST Type Definitions for Pinsha
 * Core types for the AST-based scanner and pinner
 */

import type { LookupResult, PinUpdate } from "../types/index.js";

// YAML Addressing
export type YamlPath = Array<string | number>;

export interface SourceSlice {
	start: number; // UTF-16 code unit offset in source
	end: number; // exclusive
}

export type ScalarStyle =
	"plain" | "single" | "double" | "blockFolded" | "blockLiteral";

export interface YamlScalarBinding {
	docIndex: number;
	path: YamlPath;
	nodeRange: SourceSlice; // scalar or alias, including quotes
	valueRange: SourceSlice; // source span, excluding trailing comments
	style: ScalarStyle;
	inFlow?: boolean;
	isAlias: boolean;
	anchorName?: string; // if defined at source
	sharedOutsideUses?: boolean;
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
	annotateVersion?: boolean;
	filePath: string;
	content: string;
	eol: "\n" | "\r\n";
	resolutions?: ResolutionMap;
	update?: PinUpdate;
}
// Text Edit for surgical patches
export interface TextEdit {
	start: number;
	end: number;
	text: string;
}
// Resolution map
export type ResolutionMap = Map<string, LookupResult>; // "owner/repo@ref" -> commit or failure
