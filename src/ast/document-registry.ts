/**
 * DocumentRegistry - Parse once, use many times
 * Caches parsed YAML documents with CST nodes for precise editing
 */

import crypto from "node:crypto";
import { type Document, LineCounter, parseAllDocuments } from "yaml";

export interface CachedDocument {
	docs: Document.Parsed[];
	content: string;
	eol: "\n" | "\r\n";
	lineCounter: LineCounter;
	contentHash: string;
}

export class DocumentRegistry {
	private cache = new Map<string, CachedDocument>();

	/**
	 * Load and parse a YAML file, caching the result
	 */
	load(filePath: string, content: string): CachedDocument {
		// Check if already cached with same content
		const contentHash = this.hash(content);
		const cached = this.cache.get(filePath);
		if (cached && cached.contentHash === contentHash) {
			return cached;
		}

		// Detect line ending style
		const eol: "\n" | "\r\n" = /\r\n/.test(content) ? "\r\n" : "\n";

		// Parse with CST nodes for precise position tracking
		const lineCounter = new LineCounter();
		const docs = parseAllDocuments(content, {
			lineCounter,
			keepSourceTokens: true, // Essential for position tracking
			strict: false, // Allow duplicate keys and other YAML relaxations
			uniqueKeys: false, // Allow duplicate keys (common in workflows)
		});

		const cachedDoc: CachedDocument = {
			docs,
			content,
			eol,
			lineCounter,
			contentHash,
		};

		this.cache.set(filePath, cachedDoc);
		return cachedDoc;
	}

	/**
	 * Get cached document if it exists
	 */
	get(filePath: string): CachedDocument | undefined {
		return this.cache.get(filePath);
	}

	/**
	 * Clear cache for a specific file
	 */
	evict(filePath: string): void {
		this.cache.delete(filePath);
	}

	/**
	 * Clear entire cache
	 */
	clear(): void {
		this.cache.clear();
	}

	/**
	 * Get cache size
	 */
	size(): number {
		return this.cache.size;
	}

	/**
	 * Check if a file is cached
	 */
	has(filePath: string): boolean {
		return this.cache.has(filePath);
	}

	/**
	 * Get all cached file paths
	 */
	keys(): string[] {
		return Array.from(this.cache.keys());
	}

	/**
	 * Update content for a file (useful after pinning)
	 */
	update(filePath: string, newContent: string): CachedDocument {
		this.evict(filePath);
		return this.load(filePath, newContent);
	}

	/**
	 * Hash content for change detection
	 */
	private hash(content: string): string {
		return crypto.createHash("sha256").update(content).digest("hex");
	}
}
