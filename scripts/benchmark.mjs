import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WorkflowScanner } from "../dist/core/scanner.js";

// Measure file discovery, reading, YAML parsing and classification together.
// A new scanner per pass prevents cross-pass caching from skewing results.
async function benchmark(files, steps) {
	const dir = await mkdtemp(join(tmpdir(), "pinsha-bench-"));
	try {
		const uses = `      - uses: actions/checkout@v7\n      - uses: actions/setup-node@${"a".repeat(40)} # pinned\n`;
		const workflow = `name: test\non: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n${uses.repeat(steps / 2)}`;
		for (let i = 0; i < files; i++)
			await writeFile(join(dir, `check-${i}.yml`), workflow);
		const times = [];
		for (let i = 0; i < 6; i++) {
			const start = performance.now();
			const result = await new WorkflowScanner(dir).scanWorkflows();
			const elapsed = performance.now() - start;
			assert.equal(result.length, files);
			for (const report of result) {
				assert.equal(report.parseErrors, undefined);
				assert.equal(report.pinnedCount, steps / 2);
				assert.equal(report.unpinnedCount, steps / 2);
			}
			if (i > 0) times.push(elapsed);
		}
		const median = times.sort((a, b) => a - b)[2];
		console.log(
			`${files} files × ${steps} references · ${median.toFixed(1)} ms median · ${Math.round((files * steps * 1000) / median).toLocaleString("en-US")} references/s`,
		);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}
console.log(
	`Node ${process.version} on ${process.platform}/${process.arch} · 1 warm-up + 5 measured passes`,
);
await benchmark(200, 20);
await benchmark(1, 1500);
