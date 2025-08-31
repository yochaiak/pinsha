/**
 * AST module exports
 */

export { DocumentRegistry } from "./document-registry.js";
export { IRBuilder } from "./ir-builder.js";
export type {
	ActionRef,
	ResolutionMap,
	ScalarStyle,
	SourceSlice,
	TextEdit,
	VisitorContext,
	YamlPath,
	YamlScalarBinding,
} from "./types.js";
export {
	applyEdits,
	IRVisitor,
	type PinPlan,
	PinPlanVisitor,
	ScannerVisitor,
	type ScanStatistics,
} from "./visitor.js";
