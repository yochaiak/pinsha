import { readFile } from "node:fs/promises";

let metadata: Promise<{ description: string; version: string }> | undefined;

export function getPackageMetadata() {
	metadata ??= readFile(
		new URL("../../package.json", import.meta.url),
		"utf8",
	).then(JSON.parse);
	return metadata;
}
export async function getPackageVersion() {
	return (await getPackageMetadata()).version;
}
