import { readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";
import { marked } from "marked";

await build({
	entryPoints: ["scripts/playground.worker.js"],
	bundle: true,
	platform: "browser",
	target: "es2022",
	minify: true,
	outfile: "site/worker.js",
});

// Both guides come from the same reviewed Markdown. Reuse the site's navigation.
const home = await readFile("site/index.html", "utf8");
const source = await readFile("docs/guide.md", "utf8");
const links = [];
marked.use({
	gfm: true,
	renderer: {
		heading({ tokens, depth, text }) {
			const label = this.parser.parseInline(tokens);
			if (depth !== 2) return `<h${depth}>${label}</h${depth}>`;
			const id = text.toLowerCase().replace(/[^a-z0-9]+/g, "-");
			links.push(`<a href="#${id}">${label}</a>`);
			return `<h2 id="${id}">${label}</h2>`;
		},
		code({ text }) {
			const escaped = text
				.replaceAll("&", "&amp;")
				.replaceAll("<", "&lt;")
				.replaceAll(">", "&gt;");
			return `<pre><code>${escaped}</code></pre>`;
		},
	},
});
const article = marked.parse(source);
const docs = home
	.replace("</head>", '  <link rel="stylesheet" href="docs.css">\n</head>')
	.replace(
		/<title>.*?<\/title>/,
		"<title>Pinsha CLI guide — Setup, commands and CI</title>",
	)
	.replaceAll(
		'https://yochaiak.github.io/pinsha/"',
		'https://yochaiak.github.io/pinsha/docs.html"',
	)
	.replace(
		'<a href="docs.html">Docs',
		'<a href="docs.html" aria-current="page">Docs',
	)
	.replace(
		/<main[\s\S]*?<\/main>/,
		() => `<main id="main" class="wrap reference">
    <aside><div class="eyebrow">On this page</div>${links.join("\n")}
    <a class="edit" href="https://github.com/yochaiak/pinsha/edit/main/docs/guide.md">Edit this guide ↗</a></aside>
    <details class="mobile-index"><summary>On this page</summary><div>${links.join("\n")}</div></details>
    <article><div class="eyebrow">Documentation / CLI</div>${article}</article>
 </main>`,
	);
for (const href of (home + docs).matchAll(/href="(?:docs\.html)?#([^"]+)"/g)) {
	if (!docs.includes(`id="${href[1]}"`) && !home.includes(`id="${href[1]}"`))
		throw new Error(`Broken anchor: ${href[1]}`);
}
await writeFile("site/docs.html", docs);
