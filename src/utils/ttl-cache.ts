/**
 * Time-based LRU cache with TTL and size limits
 */

interface CacheEntry<V> {
	value: V;
	timestamp: number;
	accessCount: number;
	lastAccessed: number;
}

export interface CacheOptions {
	maxSize?: number; // Maximum number of entries
	ttl?: number; // Time to live in milliseconds
	maxAge?: number; // Max age regardless of access (milliseconds)
	onEvict?: (
		key: string,
		value: unknown,
		reason: "ttl" | "size" | "maxAge",
	) => void;
}

interface Metrics {
	hits: number;
	misses: number;
	evictions: number;
	hitRate: number;
	size: number;
	maxSize: number;
}

export class TTLCache<K extends string | number, V> {
	private cache = new Map<K, CacheEntry<V>>();
	private accessOrder: Array<K> = [];
	private readonly maxSize: number;
	private readonly ttl: number;
	private readonly maxAge: number;
	private readonly onEvict:
		| ((key: string, value: unknown, reason: "ttl" | "size" | "maxAge") => void)
		| undefined;

	// Metrics
	private hits = 0;
	private misses = 0;
	private evictions = 0;

	constructor(options: CacheOptions = {}) {
		this.maxSize = options.maxSize ?? 1000; // Default 1000 entries
		this.ttl = options.ttl ?? 5 * 60 * 1000; // Default 5 minutes
		this.maxAge = options.maxAge ?? 60 * 60 * 1000; // Default 1 hour
		this.onEvict = options.onEvict;

		// Start cleanup interval
		this.startCleanupInterval();
	}

	get(key: K): V | undefined {
		const entry = this.cache.get(key);

		if (!entry) {
			this.misses++;
			return undefined;
		}

		const now = Date.now();
		const age = now - entry.timestamp;
		const sinceLastAccess = now - entry.lastAccessed;

		// Check if expired by TTL or max age
		if (sinceLastAccess > this.ttl || age > this.maxAge) {
			this.delete(key, age > this.maxAge ? "maxAge" : "ttl");
			this.misses++;
			return undefined;
		}

		// Update access info
		entry.accessCount++;
		entry.lastAccessed = now;

		// Move to end of access order (most recently used)
		this.updateAccessOrder(key);

		this.hits++;
		return entry.value;
	}

	set(key: K, value: V): void {
		const now = Date.now();

		// Check if we need to evict entries
		if (!this.cache.has(key) && this.cache.size >= this.maxSize) {
			this.evictLRU();
		}

		const entry: CacheEntry<V> = {
			value,
			timestamp: now,
			accessCount: 1,
			lastAccessed: now,
		};

		this.cache.set(key, entry);
		this.updateAccessOrder(key);
	}

	has(key: K): boolean {
		const entry = this.cache.get(key);
		if (!entry) return false;

		const now = Date.now();
		const age = now - entry.timestamp;
		const sinceLastAccess = now - entry.lastAccessed;

		// Check if expired
		if (sinceLastAccess > this.ttl || age > this.maxAge) {
			this.delete(key, age > this.maxAge ? "maxAge" : "ttl");
			return false;
		}

		return true;
	}

	delete(key: K, reason: "ttl" | "size" | "maxAge" = "ttl"): boolean {
		const entry = this.cache.get(key);
		if (!entry) return false;

		if (this.onEvict) {
			this.onEvict(String(key), entry.value, reason);
		}

		this.cache.delete(key);
		const index = this.accessOrder.indexOf(key);
		if (index > -1) {
			this.accessOrder.splice(index, 1);
		}

		this.evictions++;
		return true;
	}

	clear(): void {
		this.cache.clear();
		this.accessOrder = [];
		this.hits = 0;
		this.misses = 0;
		this.evictions = 0;
	}

	get size(): number {
		return this.cache.size;
	}

	getMetrics(): Metrics {
		const total = this.hits + this.misses;
		return {
			hits: this.hits,
			misses: this.misses,
			evictions: this.evictions,
			hitRate: total > 0 ? this.hits / total : 0,
			size: this.cache.size,
			maxSize: this.maxSize,
		};
	}

	private updateAccessOrder(key: K): void {
		const index = this.accessOrder.indexOf(key);
		if (index > -1) {
			this.accessOrder.splice(index, 1);
		}
		this.accessOrder.push(key);
	}

	private evictLRU(): void {
		if (this.accessOrder.length === 0) return;

		// Find least recently used
		const lruKey = this.accessOrder[0];
		if (lruKey !== undefined) {
			this.delete(lruKey, "size");
		}
	}

	private cleanupExpired(): void {
		const now = Date.now();
		const keysToDelete: Array<K> = [];

		for (const [key, entry] of this.cache.entries()) {
			const age = now - entry.timestamp;
			const sinceLastAccess = now - entry.lastAccessed;

			if (sinceLastAccess > this.ttl || age > this.maxAge) {
				keysToDelete.push(key);
			}
		}

		for (const key of keysToDelete) {
			const entry = this.cache.get(key);
			if (entry) {
				const age = now - entry.timestamp;
				this.delete(key, age > this.maxAge ? "maxAge" : "ttl");
			}
		}
	}

	private cleanupInterval?: NodeJS.Timeout | undefined;

	private startCleanupInterval(): void {
		// Run cleanup every minute or TTL/10, whichever is smaller
		const interval = Math.min(60000, this.ttl / 10);

		this.cleanupInterval = setInterval(() => {
			this.cleanupExpired();
		}, interval);

		// Ensure interval doesn't prevent process from exiting
		this.cleanupInterval.unref();
	}

	destroy(): void {
		if (this.cleanupInterval) {
			clearInterval(this.cleanupInterval);
		}
		this.cleanupInterval = undefined;
		this.clear();
	}
}

/**
 * Async version of TTL cache that supports promise-based values
 */
export class AsyncTTLCache<K extends string | number, V> {
	private cache = new Map<K, Promise<V>>();
	private ttlCache: TTLCache<K, V>;

	constructor(options: CacheOptions = {}) {
		this.ttlCache = new TTLCache(options);
	}

	async get(key: K, factory: () => Promise<V>): Promise<V> {
		// Check TTL cache first
		const cached = this.ttlCache.get(key);
		if (cached !== undefined) {
			return cached;
		}

		// Check if we have a pending promise
		if (this.cache.has(key)) {
			try {
				const value = await this.cache.get(key)!;
				this.ttlCache.set(key, value);
				return value;
			} catch (error) {
				// If promise rejected, remove it and try again
				this.cache.delete(key);
				throw error;
			}
		}

		// Create new promise
		const promise = factory().then(
			(value) => {
				this.ttlCache.set(key, value);
				this.cache.delete(key); // Remove promise once resolved
				return value;
			},
			(error: unknown) => {
				this.cache.delete(key); // Remove promise on error
				throw error;
			},
		);

		this.cache.set(key, promise);
		return promise;
	}

	clear(): void {
		this.cache.clear();
		this.ttlCache.clear();
	}

	destroy(): void {
		this.clear();
		this.ttlCache.destroy();
	}
}
