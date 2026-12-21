import { type Alias, type Document, isAlias, type Node, visit } from "yaml";

/**
 * Index aliases in source order, without expanding YAML into objects. This
 * handles repeated anchor names and avoids a full tree walk for every alias.
 */
export function indexAliases(doc: Document.Parsed): Map<Alias, Node> {
	const anchors = new Map<string, Node>();
	const aliases = new Map<Alias, Node>();
	visit(doc, {
		Node(_, node) {
			if (isAlias(node)) {
				const target = anchors.get(node.source);
				if (!target) throw new Error(`Unresolved YAML alias *${node.source}`);
				aliases.set(node, target);
			} else if (node.anchor) {
				anchors.set(node.anchor, node);
			}
		},
	});
	return aliases;
}
