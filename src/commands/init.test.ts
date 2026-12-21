import { writeFile } from "node:fs/promises";
import { parse } from "yaml";
import { afterEach, describe, expect, it, vi } from "vitest";
import { initCommand } from "./init.js";
vi.mock("node:fs/promises", () => ({ writeFile: vi.fn() }));
describe("creating a config file", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.clearAllMocks();
	});
	it.each(["yaml", "json"] as const)(
		"writes valid %s exclusively, without secrets",
		async (format) => {
			const log = vi.spyOn(console, "log").mockImplementation(() => {});
			await initCommand(format);
			const call = vi.mocked(writeFile).mock.calls[0];
			if (!call) throw new Error("Expected a configuration write");
			const [file, content, options] = call;
			const parsed =
				format === "json"
					? JSON.parse(String(content))
					: parse(String(content));
			expect(file).toBe(format === "json" ? ".pinsha.json" : ".pinsha.yml");
			expect(options).toEqual({ flag: "wx" });
			expect(parsed).not.toHaveProperty("githubToken");
			expect(parsed).toMatchObject({
				strictMode: false,
				ignoreFiles: [],
				excludeActions: [],
			});
			expect(log).toHaveBeenCalledWith(
				expect.stringContaining(`--config ${file}`),
			);
		},
	);
	it("distinguishes existing files from other write errors", async () => {
		vi.mocked(writeFile)
			.mockRejectedValueOnce({ code: "EEXIST" })
			.mockRejectedValueOnce(new Error("Access denied"));
		await expect(initCommand("yaml")).rejects.toThrow("already exists");
		await expect(initCommand("json")).rejects.toThrow("Access denied");
	});
});
