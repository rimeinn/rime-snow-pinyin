import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { zipSync, type Zippable } from "fflate";
import { ROOT } from "./lib/paths";
import { collectRimeFiles, splitReleaseFiles } from "./lib/release-package";
import { prepareRuntimeAssets } from "./lib/runtime-assets";

const output = resolve(
	process.argv.find((arg) => arg.startsWith("--output-dir="))?.slice(13) ||
		"output/release-packages",
);
prepareRuntimeAssets(ROOT);
const packages = splitReleaseFiles(
	collectRimeFiles(ROOT, process.argv.includes("--require-helpers")),
);
mkdirSync(output, { recursive: true });
for (const [kind, files] of Object.entries(packages)) {
	const zip: Zippable = Object.fromEntries(
		Object.entries(files).map(([name, data]) => [
			name,
			[
				data,
				{
					mtime: new Date("2000-01-01T00:00:00Z"),
					...(name.startsWith("lua/snow/bin/") && !/\.(exe|dll)$/.test(name)
						? { os: 3, attrs: 0o100755 << 16 }
						: {}),
				},
			],
		]),
	);
	const path = resolve(
		output,
		kind === "main" ? "snow-pinyin.zip" : `snow-pinyin-${kind}.zip`,
	);
	writeFileSync(path, zipSync(zip, { level: 9 }));
	console.log(`${path}：${Object.keys(files).length} 个文件`);
}
