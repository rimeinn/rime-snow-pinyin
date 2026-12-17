/** 输出小型隔离覆盖层；不部署、不触碰当前用户目录。 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import {
	BASELINE_SCHEMAS,
	neutralFixed,
	neutralOwnership,
} from "../lib/connector-baseline-overlay";
import { rootPath } from "../lib/paths";

const target = resolve(
	process.argv[2] ?? rootPath("output/connector-stage-baseline-overlay"),
);
const inside = relative(rootPath("output"), target);
if (
	!inside ||
	inside.startsWith("..") ||
	isAbsolute(inside) ||
	existsSync(target)
)
	throw new Error("输出必须是本工作树 output 内尚不存在的子目录");
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const files: Array<{
	path: string;
	sourceSha256: string;
	overlaySha256: string;
	content: string;
}> = [];
const stats = [];
function add(path: string, source: string, content: string) {
	files.push({
		path,
		sourceSha256: hash(source),
		overlaySha256: hash(content),
		content,
	});
}
for (const schema of BASELINE_SCHEMAS) {
	const fixedPath = `${schema}.fixed.txt`;
	const ownerPath = `lua/snow/shortcut_owners/${schema}.txt`;
	const easyPath = `lua/snow/easy_shortcuts/${schema}.txt`;
	const fixedSource = readFileSync(rootPath(fixedPath), "utf8");
	const ownerSource = readFileSync(rootPath(ownerPath), "utf8");
	const easySource = readFileSync(rootPath(easyPath), "utf8");
	const fixed = neutralFixed(fixedSource);
	const ownership = neutralOwnership(ownerSource, easySource);
	add(fixedPath, fixedSource, fixed.text);
	add(ownerPath, ownerSource, ownership.owners);
	add(easyPath, easySource, ownership.easy);
	stats.push({
		schema,
		removedRows: fixed.removed,
		unpinnedSymbols: fixed.unpinned,
	});
}
// 所有输入校验成功后才落盘；只创建新目录，不覆盖已有实验。
for (const file of files) {
	const destination = resolve(target, file.path);
	mkdirSync(dirname(destination), { recursive: true });
	writeFileSync(destination, file.content);
}
const manifest = {
	contract: "connector-neutral-overlay-v1",
	status: "prepared-not-observed",
	bracket: "unchanged-runtime-requires-fresh-observation-before-reserving",
	stats,
	files: files.map(({ content, ...entry }) => entry),
};
writeFileSync(
	resolve(target, "manifest.json"),
	JSON.stringify(manifest, null, 2) + "\n",
);
console.log(JSON.stringify({ target, ...manifest }, null, 2));
