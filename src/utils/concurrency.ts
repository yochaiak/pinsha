export async function mapLimit<T, R>(
	items: Array<T>,
	limit: number,
	fn: (item: T, index: number) => Promise<R>,
): Promise<Array<R>> {
	if (!Number.isSafeInteger(limit) || limit < 1) {
		throw new RangeError("maxConcurrency must be a positive integer");
	}
	const results = new Array<R>(items.length);
	let nextIndex = 0;

	const workers = Array.from(
		{ length: Math.min(limit, items.length) },
		async () => {
			while (nextIndex < items.length) {
				const currentIndex = nextIndex++;
				results[currentIndex] = await fn(
					items[currentIndex] as T,
					currentIndex,
				);
			}
		},
	);

	await Promise.all(workers);
	return results;
}
