// Keep workflow content in memory. No requests, telemetry, storage or URL state.
const input = document.getElementById("yaml");
if (input) {
	const status = document.getElementById("status");
	const rows = document.getElementById("findings");
	const lines = document.getElementById("lines");
	let debounce;
	let worker;
	let timeout;
	function resetWorker() {
		worker?.terminate();
		worker = undefined;
		clearTimeout(timeout);
		timeout = undefined;
	}
	function failed() {
		resetWorker();
		status.textContent =
			"The scanner couldn’t start or timed out. Try a smaller file or use the CLI.";
	}
	function show({ data }) {
		clearTimeout(timeout);
		const { pinned, unpinned, skipped, errors, rows: actions } = data;
		status.textContent =
			errors[0] ||
			(actions.length
				? `${unpinned} unpinned · ${pinned} pinned · ${skipped} skipped`
				: "No action references found.");
		for (const { line, status: state, uses } of actions.slice(0, 100)) {
			const row = document.createElement("li");
			const label = document.createElement("button");
			label.type = "button";
			label.textContent = `L${line}`;
			label.setAttribute("aria-label", `L${line} — Go to line ${line}`);
			label.addEventListener("click", () => {
				const source = input.value.split("\n");
				const start = source
					.slice(0, line - 1)
					.reduce((a, l) => a + l.length + 1, 0);
				input.focus();
				input.setSelectionRange(start, start + source[line - 1].length);
				input.scrollTop = Math.max(
					0,
					(line - 4) * parseFloat(getComputedStyle(input).lineHeight),
				);
			});
			const text = document.createElement("code");
			text.textContent = uses;
			const badge = document.createElement("span");
			badge.textContent = state;
			badge.className = state.toLowerCase();
			row.append(label, text, badge);
			rows.append(row);
		}
		if (actions.length > 100) status.textContent += " · Showing the first 100";
	}
	function scan() {
		clearTimeout(debounce);
		if (timeout) resetWorker();
		const count =
			input.value.length > 100000 ? 1 : input.value.split("\n").length;
		lines.textContent = Array.from({ length: count }, (_, i) => i + 1).join(
			"\n",
		);
		lines.scrollTop = input.scrollTop;
		rows.replaceChildren();
		if (input.value.length > 100000) {
			status.textContent =
				"This file exceeds the 100,000 character limit. Use the CLI for larger files.";
			return;
		}
		if (!input.value.trim()) {
			status.textContent = "Paste a workflow to scan it.";
			return;
		}
		status.textContent = "Scanning…";
		debounce = setTimeout(() => {
			try {
				worker ??= new Worker("worker.js");
				worker.onmessage = (event) => {
					show(event);
					timeout = undefined;
				};
				worker.onerror = failed;
				timeout = setTimeout(failed, 5000);
				worker.postMessage(input.value);
			} catch {
				failed();
			}
		}, 170);
	}
	input.addEventListener("input", scan);
	input.addEventListener("scroll", () => {
		lines.scrollTop = input.scrollTop;
	});
	document.getElementById("reset").addEventListener("click", () => {
		input.value = input.defaultValue;
		input.scrollTop = 0;
		input.scrollLeft = 0;
		scan();
	});
	scan();
}

for (const code of document.querySelectorAll(
	".steps pre > code, article pre > code",
)) {
	const holder = document.createElement("div");
	holder.className = "snippet";
	const pre = code.parentElement;
	pre.before(holder);
	const copy = document.createElement("button");
	copy.type = "button";
	copy.textContent = "Copy";
	copy.setAttribute("aria-live", "polite");
	let clear;
	copy.addEventListener("click", async () => {
		try {
			await navigator.clipboard.writeText(code.textContent);
			copy.textContent = "Copied";
		} catch {
			const selection = document.getSelection();
			selection.selectAllChildren(code);
			copy.textContent = "Selected";
		}
		clearTimeout(clear);
		clear = setTimeout(() => {
			copy.textContent = "Copy";
		}, 2000);
	});
	holder.append(pre, copy);
}
