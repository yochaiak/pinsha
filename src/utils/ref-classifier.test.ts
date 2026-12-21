import { describe, expect, it } from "vitest";
import {
	areRefsEquivalent,
	classifyRef,
	describeRef,
	shouldPin,
} from "./ref-classifier.js";

describe("ref-classifier", () => {
	describe("classifyRef", () => {
		it("should classify 40-char SHA correctly", () => {
			const result = classifyRef("b4ffde65f46336ab88eb53be808477a3936bae11");
			expect(result.type).toBe("sha");
			expect(result.isPinned).toBe(true);
			expect(result.normalized).toBe(
				"b4ffde65f46336ab88eb53be808477a3936bae11",
			);
		});

		it("should distinguish abbreviated SHAs from full pins", () => {
			const result = classifyRef("b4ffde6");
			expect(result.type).toBe("short-sha");
			expect(result.isPinned).toBe(false);
		});

		it("should classify semantic version tags", () => {
			const result = classifyRef("v1.2.3");
			expect(result.type).toBe("tag");
			expect(result.isPinned).toBe(false);
			expect(result.normalized).toBe("v1.2.3");
		});

		it("should classify branch names", () => {
			const result = classifyRef("main");
			expect(result.type).toBe("branch");
			expect(result.isPinned).toBe(false);
		});

		it("should classify SHA256 digests", () => {
			const result = classifyRef(
				"sha256:c5b1261d6d3e43071626931fc004f70149baeba2c8ec672bd4f27761f8e1ad6b",
			);
			expect(result.type).toBe("digest");
			expect(result.isPinned).toBe(true);
		});

		it("should handle refs with slashes", () => {
			const result = classifyRef("feature/new-branch");
			expect(result.type).toBe("branch");
			expect(result.isPinned).toBe(false);
		});

		it("should handle pull request refs", () => {
			const result = classifyRef("pull/123/merge");
			// Pull request refs are classified as tags since they're treated similarly
			expect(result.type).toBe("tag");
			expect(result.isPinned).toBe(false);
		});
	});

	describe("shouldPin", () => {
		it("should not need pinning for 40-char SHA", () => {
			const result = classifyRef("b4ffde65f46336ab88eb53be808477a3936bae11");
			expect(shouldPin(result)).toBe(false);
		});

		it("should need pinning for tags", () => {
			const result = classifyRef("v1.0.0");
			expect(shouldPin(result)).toBe(true);
		});

		it("should need pinning for branches", () => {
			const result = classifyRef("main");
			expect(shouldPin(result)).toBe(true);
		});

		it("should not need pinning for short SHA", () => {
			const result = classifyRef("b4ffde6");
			// Short SHAs are already considered invalid, so don't need pinning
			expect(shouldPin(result)).toBe(false);
		});

		it("should not need pinning for SHA256 digest", () => {
			const result = classifyRef(
				"sha256:c5b1261d6d3e43071626931fc004f70149baeba2c8ec672bd4f27761f8e1ad6b",
			);
			expect(shouldPin(result)).toBe(false);
		});
	});

	describe("describeRef", () => {
		it("should describe refs correctly", () => {
			expect(describeRef(classifyRef("v1.0.0"))).toContain("tag");
			expect(describeRef(classifyRef("main"))).toContain("Branch");
			expect(
				describeRef(classifyRef("b4ffde65f46336ab88eb53be808477a3936bae11")),
			).toContain("SHA");
		});
	});

	describe("areRefsEquivalent", () => {
		it("should recognize equivalent refs", () => {
			expect(areRefsEquivalent("v1.0.0", "v1.0.0")).toBe(true);
			expect(areRefsEquivalent("main", "master")).toBe(false);
		});
	});
});

describe("ref policy", () => {
	it("prioritizes explicit Git namespaces over heuristic branch and tag names", () => {
		expect(classifyRef("refs/heads/v2").type).toBe("branch");
		expect(classifyRef("refs/pull/1/merge").type).toBe("branch");
		expect(classifyRef("refs/tags/main").type).toBe("tag");
		expect(areRefsEquivalent("refs/tags/main", "refs/heads/main")).toBe(false);
		expect(areRefsEquivalent("Release", "release")).toBe(false);
		expect(areRefsEquivalent("a".repeat(40), "A".repeat(40))).toBe(true);
	});
	it.each([
		["", "unknown"],
		[" \t ", "unknown"],
		[`\${{ matrix.ref }}`, "dynamic"],
		["a".repeat(7), "short-sha"],
		["a".repeat(39), "short-sha"],
		["a".repeat(40), "sha"],
		[`sha256:${"b".repeat(64)}`, "digest"],
	])("describes %s and refuses automatic updates", (ref, type) => {
		const info = classifyRef(ref);
		expect(info.type).toBe(type);
		expect(shouldPin(info)).toBe(false);
		expect(describeRef(info).length).toBeGreaterThan(0);
	});
});
