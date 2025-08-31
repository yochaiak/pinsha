import { describe, it, expect } from "vitest";
import { filterActions, shouldFilterAction, getFilterReason } from "./action-filter.js";
import type { GitHubAction } from "../types/index.js";

describe("action-filter", () => {
	const createAction = (owner: string, repo: string, kind = "github"): GitHubAction => ({
		uses: `${owner}/${repo}@main`,
		owner,
		repo,
		ref: "main",
		version: "",
		sha: "",
		line: 1,
		column: 1,
		raw: `${owner}/${repo}@main`,
		kind: kind as any,
		refType: "branch",
	});

	describe("filterActions", () => {
		it("should return all actions when no filters specified", () => {
			const actions = [
				createAction("actions", "checkout"),
				createAction("actions", "setup-node"),
			];

			const result = filterActions(actions, {});
			expect(result).toHaveLength(2);
		});

		it("should exclude specified actions", () => {
			const actions = [
				createAction("actions", "checkout"),
				createAction("actions", "setup-node"),
				createAction("actions", "cache"),
			];

			const result = filterActions(actions, {
				excludeActions: ["actions/checkout"],
			});

			expect(result).toHaveLength(2);
			const checkoutAction = result.find(a => a.owner === "actions" && a.repo === "checkout");
			expect(checkoutAction).toBeUndefined();
		});

		it("should include only specified actions", () => {
			const actions = [
				createAction("actions", "checkout"),
				createAction("actions", "setup-node"),
				createAction("actions", "cache"),
			];

			const result = filterActions(actions, {
				includeOnlyActions: ["actions/checkout", "actions/cache"],
			});

			expect(result).toHaveLength(2);
			const setupNodeAction = result.find(a => a.repo === "setup-node");
			expect(setupNodeAction).toBeUndefined();
		});

		it("should handle wildcard patterns", () => {
			const actions = [
				createAction("actions", "checkout"),
				createAction("hashicorp", "setup-terraform"),
				createAction("docker", "build-push-action"),
			];

			const result = filterActions(actions, {
				includeOnlyActions: ["actions/*"],
			});

			expect(result).toHaveLength(1);
			expect(result[0]?.owner).toBe("actions");
		});

		it("should handle owner wildcards", () => {
			const actions = [
				createAction("actions", "checkout"),
				createAction("octokit", "checkout"),
				createAction("my-org", "checkout"),
			];

			const result = filterActions(actions, {
				includeOnlyActions: ["*/checkout"],
			});

			expect(result).toHaveLength(3);
		});

		it("should always include local actions", () => {
			const actions = [
				createAction("actions", "checkout"),
				{ ...createAction("", "./.github/actions/local"), kind: "local" as any },
			];

			const result = filterActions(actions, {
				excludeActions: ["*/*"],
			});

			expect(result).toHaveLength(1);
			expect(result[0]?.kind).toBe("local");
		});

		it("should always include docker actions", () => {
			const actions = [
				createAction("actions", "checkout"),
				{ ...createAction("docker", "alpine"), kind: "docker" as any },
			];

			const result = filterActions(actions, {
				excludeActions: ["*/*"],
			});

			expect(result).toHaveLength(1);
			expect(result[0]?.kind).toBe("docker");
		});

		it("should apply both include and exclude filters", () => {
			const actions = [
				createAction("actions", "checkout"),
				createAction("actions", "setup-node"),
				createAction("actions", "cache"),
			];

			const result = filterActions(actions, {
				includeOnlyActions: ["actions/*"],
				excludeActions: ["actions/cache"],
			});

			expect(result).toHaveLength(2);
			const cacheAction = result.find(a => a.repo === "cache");
			expect(cacheAction).toBeUndefined();
		});
	});

	describe("shouldFilterAction", () => {
		it("should return true if action is filtered out", () => {
			const action = createAction("actions", "checkout");
			
			const result = shouldFilterAction(action, {
				excludeActions: ["actions/checkout"],
			});

			expect(result).toBe(true);
		});

		it("should return false if action is not filtered", () => {
			const action = createAction("actions", "checkout");
			
			const result = shouldFilterAction(action, {
				includeOnlyActions: ["actions/checkout"],
			});

			expect(result).toBe(false);
		});
	});

	describe("getFilterReason", () => {
		it("should return exclusion reason", () => {
			const action = createAction("actions", "checkout");
			
			const reason = getFilterReason(action, {
				excludeActions: ["actions/checkout"],
			});

			expect(reason).toContain("excluded");
		});

		it("should return inclusion reason", () => {
			const action = createAction("actions", "setup-node");
			
			const reason = getFilterReason(action, {
				includeOnlyActions: ["actions/checkout"],
			});

			expect(reason).toContain("not in include list");
		});

		it("should return null for non-filtered actions", () => {
			const action = createAction("actions", "checkout");
			
			const reason = getFilterReason(action, {
				includeOnlyActions: ["actions/checkout"],
			});

			expect(reason).toBeNull();
		});

		it("should return null for local actions", () => {
			const action = { ...createAction("", "./local"), kind: "local" as any };
			
			const reason = getFilterReason(action, {
				excludeActions: ["*/*"],
			});

			expect(reason).toBeNull();
		});
	});
});