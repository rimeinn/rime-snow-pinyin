import { execFileSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	readlinkSync,
	renameSync,
	rmSync,
	symlinkSync,
	unlinkSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { Glob } from "bun";
import { ROOT } from "./lib/paths";
import { prepareRuntimeAssets } from "./lib/runtime-assets";
import { RADICAL_SUBMODULE, RIME_DEPENDENCIES } from "./lib/rime-dependencies";

function resolveUserDir(): string {
	if (process.env.RIME_USER_DIR) return resolve(process.env.RIME_USER_DIR);
	if (process.platform === "win32") {
		try {
			const output = execFileSync(
				"reg.exe",
				["query", "HKCU\\Software\\Rime\\Weasel", "/v", "RimeUserDir"],
				{ encoding: "utf8", windowsHide: true },
			);
			const match = output.match(/^\s*RimeUserDir\s+REG_\w+\s+(.+?)\s*$/mu);
			if (match?.[1]) return resolve(match[1]);
		} catch {
			// 未配置自定义目录时使用小狼毫默认目录。
		}
		return resolve(
			process.env.APPDATA || join(homedir(), "AppData", "Roaming"),
			"Rime",
		);
	}
	// fcitx5 固定读取的 Rime 用户目录。
	return join(homedir(), ".local", "share", "fcitx5", "rime");
}

const USER_DIR = resolveUserDir();

// iOS 元书输入法的 iCloud 目录。iCloud 不跟随软链，只能复制
const HAMSTER_DIR = join(
	homedir(),
	"Library",
	"Mobile Documents",
	"iCloud~com~ihsiao~apps~Hamster3",
	"Documents",
	"RimeUserData",
	"rime-snow-pinyin",
);
const HAMSTER_SYNC_DIR = join(dirname(dirname(HAMSTER_DIR)), "sync");

// 使用 glob 模式匹配文件，支持星号通配符
// * 匹配任意字符（不跨路径分隔符），** 匹配任意字符（可跨路径分隔符）
const FILE_PATTERNS = [
	"snow_*.schema.yaml",
	"snow_*.dict.yaml",
	"snow_*.fixed.txt",
	"snow_shenyun_common.yaml",
];

function isLink(path: string): boolean {
	try {
		return lstatSync(path).isSymbolicLink();
	} catch {
		return false;
	}
}

function pointsIntoRepo(path: string): boolean {
	return (
		isLink(path) &&
		resolve(dirname(path), readlinkSync(path)).startsWith(`${ROOT}${sep}`)
	);
}

// 软链的来源与目标：仓库里的一份文件 ↔ Rime 用户目录里的同名文件
function pairs(): { src: string; dest: string }[] {
	const glob = new Glob(`{${FILE_PATTERNS.join(",")}}`);
	const list: { src: string; dest: string }[] = [];
	const add = (src: string, dest: string) => {
		// Windows 可把仓库本身设为小狼毫用户目录；此时不得把源文件链接给自己。
		if (resolve(src) !== resolve(dest)) list.push({ src, dest });
	};
	for (const file of [...glob.scanSync(ROOT)].sort()) {
		add(join(ROOT, file), join(USER_DIR, file));
	}
	for (const file of RIME_DEPENDENCIES) {
		const src = join(ROOT, RADICAL_SUBMODULE, file);
		if (!existsSync(src))
			throw new Error(`找不到 ${src}，请先初始化 ${RADICAL_SUBMODULE} 子模块`);
		add(src, join(USER_DIR, file));
	}
	// lua/snow 整个目录软链，仓库里增删脚本时无需重新执行
	add(join(ROOT, "lua", "snow"), join(USER_DIR, "lua", "snow"));
	return list;
}

// 递归比较内容，用于判断用户目录里的那份是否可以安全丢弃
function same(src: string, dest: string): boolean {
	try {
		if (!lstatSync(dest).isDirectory()) {
			return readFileSync(src).equals(readFileSync(dest));
		}
		if (!lstatSync(src).isDirectory()) return false;
		const names = new Set([...readdirSync(src), ...readdirSync(dest)]);
		for (const name of names) {
			if (name === ".DS_Store") continue;
			const a = join(src, name);
			const b = join(dest, name);
			if (!existsSync(a) || !existsSync(b) || !same(a, b)) return false;
		}
		return true;
	} catch {
		return false;
	}
}

function link(force: boolean) {
	const list = pairs();
	const conflicts = list.filter(({ src, dest }) =>
		isLink(dest) ? !pointsIntoRepo(dest) : existsSync(dest) && !same(src, dest),
	);
	if (conflicts.length > 0 && !force) {
		console.error("以下文件与仓库内容不一致，软链会丢弃用户目录里的版本：");
		for (const { dest } of conflicts) console.error(`  ${dest}`);
		console.error(
			"\n先把需要的改动拷回仓库，或确认仓库版本正确后用 `link --force`。",
		);
		process.exit(1);
	}
	for (const { src, dest } of list) {
		if (isLink(dest) || existsSync(dest)) {
			rmSync(dest, { recursive: true, force: true });
		}
		mkdirSync(dirname(dest), { recursive: true });
		symlinkSync(src, dest);
	}
	// 清理指向仓库、但源文件已经删除的残留软链
	for (const name of readdirSync(USER_DIR)) {
		const dest = join(USER_DIR, name);
		if (!pointsIntoRepo(dest) || existsSync(readlinkSync(dest))) continue;
		unlinkSync(dest);
		console.log(`清理 ${name}（仓库里已删除）`);
	}
	console.log(`已软链 ${list.length} 项到 ${USER_DIR}`);
}

function unlink() {
	let count = 0;
	for (const { src, dest } of pairs()) {
		if (!pointsIntoRepo(dest)) continue;
		unlinkSync(dest);
		cpSync(src, dest, { recursive: true });
		count++;
	}
	console.log(`已把 ${count} 项还原成独立副本`);
}

// 单向镜像到 iOS 元书输入法的 iCloud 目录：仓库为准，只复制内容有变化的文件
function sync() {
	if (!existsSync(dirname(HAMSTER_DIR))) {
		console.error(
			`找不到 ${dirname(HAMSTER_DIR)}，先在 iOS 设备上打开元书输入法的 iCloud 同步`,
		);
		process.exit(1);
	}
	// Bun 的花括号里不能带路径分隔符，lua/snow 单独一个 glob
	const managed = [
		new Glob(`{${FILE_PATTERNS.join(",")}}`),
		new Glob("lua/snow/**"),
	];
	const scan = (dir: string) =>
		managed.flatMap((glob) => [...glob.scanSync(dir)]);
	// 目标目录里的相对路径 → 仓库里的源文件
	const files = new Map<string, string>();
	for (const file of scan(ROOT)) files.set(file, join(ROOT, file));
	for (const file of RIME_DEPENDENCIES)
		files.set(file, join(ROOT, RADICAL_SUBMODULE, file));
	let copied = 0;
	for (const [file, src] of [...files].sort()) {
		const dest = join(HAMSTER_DIR, file);
		if (same(src, dest)) continue;
		mkdirSync(dirname(dest), { recursive: true });
		cpSync(src, dest);
		console.log(`更新 ${file}`);
		copied++;
	}
	// 清理仓库里已经删除的文件，只动本脚本管理的那些
	let removed = 0;
	if (existsSync(HAMSTER_DIR)) {
		for (const file of scan(HAMSTER_DIR)) {
			if (files.has(file)) continue;
			rmSync(join(HAMSTER_DIR, file));
			console.log(`清理 ${file}（仓库里已删除）`);
			removed++;
		}
	}
	console.log(
		`已同步到 ${HAMSTER_DIR}：更新 ${copied} 项，清理 ${removed} 项，共 ${files.size} 项`,
	);
	// 每次新建压缩包，避免旧包残留已删除的文件；成功后再替换。
	mkdirSync(HAMSTER_SYNC_DIR, { recursive: true });
	const temporary = mkdtempSync(join(HAMSTER_SYNC_DIR, ".snow-"));
	const archive = join(HAMSTER_SYNC_DIR, "rime-snow-pinyin.zip");
	try {
		const output = join(temporary, "rime-snow-pinyin.zip");
		execFileSync("zip", ["-qX", output, ...[...files.keys()].sort()], {
			cwd: HAMSTER_DIR,
			stdio: "pipe",
		});
		renameSync(output, archive);
	} finally {
		rmSync(temporary, { recursive: true, force: true });
	}
	console.log(`已生成压缩包 ${archive}`);
}

const args = process.argv.slice(2);
const command = args.find((arg) => !arg.startsWith("-"));

if (command === "link") {
	prepareRuntimeAssets(ROOT);
	link(args.includes("--force"));
} else if (command === "unlink") {
	unlink();
} else if (command === "sync") {
	prepareRuntimeAssets(ROOT);
	sync();
} else {
	throw new Error(`Unknown command: ${command}`);
}
