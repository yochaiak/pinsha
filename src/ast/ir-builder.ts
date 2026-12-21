import {
	type Document,
	isAlias,
	isMap,
	isScalar,
	isSeq,
	type Scalar,
	type YAMLError,
	type YAMLMap,
} from "yaml";
import type { DocumentKind, SourcePosition } from "../types/index.js";
import { parseActionString } from "../utils/action-key.js";
import { offsetToPosition } from "../utils/position-mapper.js";
import { classifyRef } from "../utils/ref-classifier.js";
import { indexAliases } from "./alias-policy.js";
import type { CachedDocument } from "./document-registry.js";
import type { ActionRef, ScalarStyle, YamlPath } from "./types.js";

const styles: Record<Scalar.Type, ScalarStyle> = {
	PLAIN: "plain",
	QUOTE_SINGLE: "single",
	QUOTE_DOUBLE: "double",
	BLOCK_FOLDED: "blockFolded",
	BLOCK_LITERAL: "blockLiteral",
};

export function parseUses(
	uses: string,
	kind: "step" | "reusable-workflow",
): Omit<ActionRef, "binding"> | null {
	if (uses.includes("${{")) {
		return {
			uses,
			kind: "dynamic",
			owner: "dynamic",
			repo: "expression",
			isDynamic: true,
			refType: "dynamic",
		};
	}
	if (
		uses.startsWith("./") ||
		uses.startsWith("../") ||
		uses.startsWith("$/")
	) {
		return {
			uses,
			kind: "local",
			owner: "local",
			repo: uses,
			refType: "unknown",
			pinnedBy: null,
		};
	}
	if (uses.startsWith("docker://")) {
		const spec = uses.slice("docker://".length);
		const [image, digest] = spec.split("@");
		if (!image) return null;
		// A registry can include a port before the image name.
		const colon = image.lastIndexOf(":");
		const hasTag = colon > image.lastIndexOf("/");
		const pinned = digest && classifyRef(digest).type === "digest";
		return {
			uses,
			kind: "docker",
			owner: "docker",
			repo: hasTag ? image.slice(0, colon) : image,
			...(hasTag && { version: image.slice(colon + 1) }),
			...(pinned && { sha: digest }),
			refType: pinned ? "digest" : hasTag ? "tag" : "unknown",
			pinnedBy: pinned ? "digest" : null,
		};
	}
	const parts = parseActionString(uses);
	if (!parts) return null;
	const { owner, repo, subpath, ref } = parts;
	const info = classifyRef(ref);
	const base = {
		uses,
		kind,
		owner,
		repo: subpath ? `${repo}/${subpath}` : repo,
		...(subpath && { subpath }),
	};
	if (info.type === "sha") {
		return { ...base, sha: info.normalized, refType: "sha", pinnedBy: "sha" };
	}
	// Keep the literal ref for lookups, including case and any explicit namespace.
	if (info.type === "tag")
		return { ...base, version: ref, refType: "tag", pinnedBy: null };
	return {
		...base,
		ref,
		refType: info.type === "branch" ? "branch" : "unknown",
		pinnedBy: null,
	};
}

export class IRBuilder {
	build(cached: CachedDocument, traceLocal = false) {
		const actions: ActionRef[] = [];
		let kind: DocumentKind | undefined;
		const errors: string[] = [];
		const positions = new Map<string, SourcePosition>();
		// Avoid copying source lines (which can contain secrets) to CI output.
		const diagnostic = (error: YAMLError) => {
			const { line, column } = offsetToPosition(
				error.pos[0],
				cached.lineCounter,
			);
			const message = `YAML ${error.code} at line ${line}, column ${column}: ${error.message}`;
			positions.set(message, { line, column });
			return message;
		};
		if ("empty" in cached.docs)
			errors.push(...cached.docs.errors.map(diagnostic));

		cached.docs.forEach((doc, docIndex) => {
			if (doc.errors.length) {
				errors.push(...doc.errors.map(diagnostic));
				return;
			}
			try {
				const source = this.processDocument(
					doc,
					docIndex,
					cached,
					actions,
					traceLocal,
				);
				if (cached.docs.length === 1) kind = source;
			} catch (error) {
				errors.push(
					`Document ${docIndex + 1}: ${error instanceof Error ? error.message : String(error)}`,
				);
			}
		});
		return { actions, errors, positions, kind };
	}

	private processDocument(
		doc: Document.Parsed,
		docIndex: number,
		cached: CachedDocument,
		actions: ActionRef[],
		traceLocal: boolean,
	): DocumentKind | undefined {
		if (!isMap(doc.contents)) return;
		const aliases = cached.content.includes("*")
			? indexAliases(doc)
			: undefined;
		const resolve = (value: unknown) =>
			isAlias(value) ? aliases?.get(value) : value;
		/** Match workflow keys without matching user data such as with.uses or run scripts. */
		function field(map: YAMLMap, name: string): unknown {
			let result: unknown;
			for (const { key: rawKey, value } of map.items) {
				const key = resolve(rawKey);
				if (
					!isScalar(key) ||
					typeof key.value !== "string" ||
					key.value.toLowerCase() !== name
				)
					continue;
				if (result !== undefined) throw new Error(`Duplicate ${name} key`);
				result = value;
			}
			return result;
		}

		// Track node identity, never just the anchor name. Aliased collections can
		// point at each other, but each source mapping needs scanning only once.
		const seen = new Set<unknown>();
		const sources = new Map<Scalar, ActionRef>();

		function readUses(
			map: YAMLMap,
			path: YamlPath,
			kind: "step" | "reusable-workflow",
			inherited: boolean,
		) {
			const raw = field(map, "uses");
			if (raw === undefined) return;
			const scalar = resolve(raw);
			if (
				!isScalar(scalar) ||
				typeof scalar.value !== "string" ||
				!scalar.range
			) {
				throw new Error(`Expected a string at ${path.join(".")}.uses`);
			}
			const uses = scalar.value.trim();
			const parsed = parseUses(uses, kind);
			if (!parsed)
				throw new Error(
					`Invalid action reference at ${path.join(".")}.uses. Expected owner/repo@ref`,
				);

			const isAliasRef = inherited || isAlias(raw);
			const source = isAlias(raw) ? raw : scalar;
			const [start, end] = source.range ?? scalar.range;
			const usesPath = [...path, "uses"];
			const aliasTargetPath = sources.get(scalar)?.binding.path;
			if (isAlias(raw)) aliases?.delete(raw);
			const range = { start, end };

			const action: ActionRef = {
				...parsed,
				...offsetToPosition(start, cached.lineCounter),
				binding: {
					docIndex,
					path: usesPath,
					nodeRange: range,
					valueRange: range,
					style: styles[scalar.type ?? "PLAIN"],
					...(map.flow && { inFlow: true }),
					eol: cached.eol,
					isAlias: isAliasRef,
					...(aliasTargetPath && { aliasTargetPath }),
					...(scalar.anchor && { anchorName: scalar.anchor }),
				},
				isAlias: isAliasRef,
				...(scalar.anchor && { anchorName: scalar.anchor }),
			};
			if (scalar.anchor && !isAliasRef) sources.set(scalar, action);
			actions.push(action);
		}

		function readSteps(map: YAMLMap, path: YamlPath, inherited: boolean) {
			const rawSteps = field(map, "steps");
			if (rawSteps === undefined) return false;
			const steps = resolve(rawSteps);
			if (!isSeq(steps))
				throw new Error(`Expected a sequence at ${path.join(".")}.steps`);
			if (seen.has(steps)) return true;
			seen.add(steps);
			steps.items.forEach((rawStep, index) => {
				const step = resolve(rawStep);
				if (!isMap(step))
					throw new Error(
						`Expected a mapping at ${path.join(".")}.steps.${index}`,
					);
				if (seen.has(step)) return;
				seen.add(step);
				readUses(
					step,
					[...path, "steps", index],
					"step",
					inherited || isAlias(rawSteps) || isAlias(rawStep),
				);
			});
			return true;
		}

		const rawJobs = field(doc.contents, "jobs");
		if (rawJobs !== undefined) {
			const jobs = resolve(rawJobs);
			if (!isMap(jobs)) throw new Error("Expected a jobs mapping");
			for (const { key, value } of jobs.items) {
				const job = resolve(value);
				if (!isScalar(key) || !isMap(job))
					throw new Error("Expected a job mapping under jobs");
				if (seen.has(job)) continue;
				seen.add(job);
				const path = ["jobs", String(key.value)];
				const inherited = isAlias(rawJobs) || isAlias(value);
				readUses(job, path, "reusable-workflow", inherited);
				readSteps(job, path, inherited);
			}
		}
		// Composite action manifests use runs.steps instead of jobs.<id>.steps.
		const rawRuns = field(doc.contents, "runs");
		const runs = resolve(rawRuns);
		let action = false;
		if (isMap(runs)) {
			const using = resolve(field(runs, "using"));
			const mode = isScalar(using) ? String(using.value).toLowerCase() : "";
			if (mode === "composite") {
				action = readSteps(runs, ["runs"], isAlias(rawRuns));
			} else if (traceLocal && field(runs, "steps") === undefined) {
				// JavaScript and Docker manifests terminate a static uses chain.
				// Never read or execute their entry points.
				const entry =
					mode === "docker"
						? "image"
						: /^node(?:12|16|20|24)$/.test(mode)
							? "main"
							: undefined;
				const value = entry && resolve(field(runs, entry));
				action =
					isScalar(value) &&
					typeof value.value === "string" &&
					!!value.value.trim() &&
					!value.value.includes("${{");
			}
		}

		// Any remaining aliases are outside uses fields. Editing a shared
		// scalar anchor would silently change a run script, input or env value.
		if (aliases) {
			for (const target of aliases.values()) {
				if (!isScalar(target)) continue;
				const source = sources.get(target);
				if (source) source.binding.sharedOutsideUses = true;
			}
		}
		if (rawJobs !== undefined && rawRuns === undefined) return "workflow";
		if (action && rawJobs === undefined) return "action";
		return undefined;
	}
}
