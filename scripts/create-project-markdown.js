#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const EXCLUDE_DIRS = [
	"node_modules",
	"dist",
	".git",
	"coverage",
	".husky",
	".claude",
	".idea",
];
const EXCLUDE_FILES = [".DS_Store", "package-lock.json", "*.log"];
const OUTPUT_FILE = "project-contents.md";

function shouldExclude(filePath) {
	const basename = path.basename(filePath);

	// Check if it's in an excluded directory
	for (const dir of EXCLUDE_DIRS) {
		if (
			filePath.includes(`${path.sep}${dir}${path.sep}`) ||
			filePath.includes(`${path.sep}${dir}`)
		) {
			return true;
		}
	}

	// Check if it's an excluded file pattern
	for (const pattern of EXCLUDE_FILES) {
		if (pattern.includes("*")) {
			const ext = pattern.replace("*", "");
			if (basename.endsWith(ext)) return true;
		} else if (basename === pattern) {
			return true;
		}
	}

	// Exclude binary files and images
	const binaryExtensions = [
		".png",
		".jpg",
		".jpeg",
		".gif",
		".ico",
		".pdf",
		".zip",
		".tar",
		".gz",
	];
	if (binaryExtensions.some((ext) => basename.endsWith(ext))) {
		return true;
	}

	return false;
}

function getAllFiles(dirPath, arrayOfFiles = []) {
	const files = fs.readdirSync(dirPath);

	files.forEach((file) => {
		const fullPath = path.join(dirPath, file);

		if (shouldExclude(fullPath)) {
			return;
		}

		if (fs.statSync(fullPath).isDirectory()) {
			if (!EXCLUDE_DIRS.includes(file)) {
				getAllFiles(fullPath, arrayOfFiles);
			}
		} else {
			arrayOfFiles.push(fullPath);
		}
	});

	return arrayOfFiles;
}

function getFileExtension(filePath) {
	const ext = path.extname(filePath).toLowerCase();
	const langMap = {
		".js": "javascript",
		".ts": "typescript",
		".jsx": "jsx",
		".tsx": "tsx",
		".json": "json",
		".md": "markdown",
		".yml": "yaml",
		".yaml": "yaml",
		".css": "css",
		".scss": "scss",
		".html": "html",
		".xml": "xml",
		".sh": "bash",
		".py": "python",
		".rb": "ruby",
		".go": "go",
		".java": "java",
		".c": "c",
		".cpp": "cpp",
		".h": "c",
		".hpp": "cpp",
		".sql": "sql",
		".graphql": "graphql",
		".gql": "graphql",
		".env": "bash",
		".gitignore": "text",
		".prettierrc": "json",
		".eslintrc": "json",
	};

	return langMap[ext] || "text";
}

function createMarkdown() {
	const projectRoot = process.cwd();
	const allFiles = getAllFiles(projectRoot);

	// Sort files by path for better organization
	allFiles.sort();

	let markdown = `# Project Contents\n\n`;
	markdown += `Generated on: ${new Date().toISOString()}\n\n`;
	markdown += `Total files: ${allFiles.length}\n\n`;
	markdown += `---\n\n`;

	allFiles.forEach((filePath) => {
		const relativePath = path.relative(projectRoot, filePath);
		const fileContent = fs.readFileSync(filePath, "utf-8");
		const language = getFileExtension(filePath);

		markdown += `## ${relativePath}\n\n`;
		markdown += `\`\`\`${language}\n`;
		markdown += fileContent;
		markdown += `\n\`\`\`\n\n`;
		markdown += `---\n\n`;
	});

	fs.writeFileSync(OUTPUT_FILE, markdown);
	console.log(`✅ Created ${OUTPUT_FILE} with ${allFiles.length} files`);
	console.log(
		`📄 File size: ${(fs.statSync(OUTPUT_FILE).size / 1024 / 1024).toFixed(2)} MB`,
	);
}

// Run the script
try {
	createMarkdown();
} catch (error) {
	console.error("❌ Error creating markdown file:", error.message);
	process.exit(1);
}
