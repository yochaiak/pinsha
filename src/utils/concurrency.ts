export async function mapLimit<T, R>(
	items: Array<T>,
	limit: number,
	fn: (item: T | undefined, index: number) => Promise<R>,
): Promise<Array<R>> {
	const results = new Array<R>(items.length);
	let nextIndex = 0;

	const workers = Array.from(
		{ length: Math.min(limit, items.length) },
		async () => {
			while (nextIndex < items.length) {
				const currentIndex = nextIndex++;
				if (currentIndex >= items.length) break;
				results[currentIndex] = await fn(items[currentIndex], currentIndex);
			}
		},
	);

	await Promise.all(workers);
	return results;
}
