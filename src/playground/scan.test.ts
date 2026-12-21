import { describe, expect, it } from "vitest";
import { scanText } from "./scan.js";

const sha = "a1".repeat(20);
const empty = { errors: [], rows: [], pinned: 0, unpinned: 0, skipped: 0 };

describe("browser workflow scan", () => {
	it("uses CLI pin counts and reports the original reference and line for each status", () => {
		const input = `jobs:
  publish:
    uses: acme/tool/.github/workflows/publish.yml@${sha}
  build:
    steps:
      - uses: "acme/tool/sub@v2" # review
      - uses: acme/setup@123abcd
      - uses: ./tools/test
      - uses: docker://alpine:latest
      - uses: \${{ matrix.action }}
      - run: 'echo "uses: ignored/tool@main"'
`;
		expect(scanText(input.replaceAll("\n", "\r\n"))).toEqual({
			errors: [],
			rows: [
				{
					uses: `acme/tool/.github/workflows/publish.yml@${sha}`,
					line: 3,
					status: "Pinned",
				},
				{ uses: "acme/tool/sub@v2", line: 6, status: "Unpinned" },
				{ uses: "acme/setup@123abcd", line: 7, status: "Unpinned" },
				{ uses: "./tools/test", line: 8, status: "Skipped" },
				{ uses: "docker://alpine:latest", line: 9, status: "Skipped" },
				{ uses: `\${{ matrix.action }}`, line: 10, status: "Dynamic" },
			],
			pinned: 1,
			unpinned: 3,
			skipped: 2,
		});
	});

	it("handles composite actions with YAML aliases and repeated scans without retaining state", () => {
		const content = `runs:
  using: composite
  steps:
    - uses: &first 'acme/tool@main'
    - uses: *first
`;
		const result = scanText(content);
		expect(result.rows).toEqual([
			{ uses: "acme/tool@main", line: 4, status: "Unpinned" },
			{ uses: "acme/tool@main", line: 5, status: "Unpinned" },
		]);
		expect(scanText("")).toEqual(empty);
		expect(scanText("jobs: {ci: {steps: [{run: echo ok}]}}")).toEqual(empty);
		expect(scanText(content)).toEqual(result);
	});

	it("accepts exactly 100,000 characters and refuses larger inputs without scanning a truncated prefix", () => {
		const input = "jobs: {ci: {steps: [{uses: acme/tool@main}]}}\n#".padEnd(
			100_000,
			"x",
		);
		expect(scanText(input).unpinned).toBe(1);
		const result = scanText(`${input}x`);
		expect(result.errors[0]).toContain("100,000");
		expect(result.rows).toEqual([]);
	});

	it("identifies duplicate keys and syntax locations without returning source snippets", () => {
		expect(scanText("jobs: {}\njobs: {secret_value: {}}")).toEqual({
			...empty,
			errors: ["Duplicate YAML key at line 2, column 1."],
		});
		expect(scanText("env: {token: secret_value}\njobs: [")).toEqual({
			...empty,
			errors: ["Invalid YAML at line 2, column 8."],
		});
	});

	it.each([
		"jobs: {secret_value: {steps: [{uses: missing-ref}]}}",
		"jobs: {test: {steps: [{uses: *secret_value}]}}",
		"%YAML secret_value",
		"jobs: {ci: {uses: acme/tool@main}}\n---\njobs: [secret_value",
	])(
		"rejects invalid workflows without disclosing user-supplied names or partial counts",
		(input) => {
			const result = scanText(input);
			expect(result.errors).toHaveLength(1);
			expect(result).toEqual({ ...empty, errors: result.errors });
			expect(JSON.stringify(result)).not.toContain("secret_value");
			expect(scanText(input)).toEqual(result);
		},
	);
});
