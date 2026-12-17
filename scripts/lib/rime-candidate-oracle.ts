import { CString, dlopen, FFIType, ptr, read, type Library } from "bun:ffi";
import { spawnSync } from "node:child_process";
import {
	appendFileSync,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { copyRimeDependencies } from "./rime-dependencies";
import { ROOT } from "./paths";
import {
	queryRimeCandidates,
	RimeCandidatePreview,
} from "./rime-candidate-query";
import {
	collectCandidatePages,
	type CandidatePage,
} from "./single-candidate-pages";

const definitions = {
	RimeSetup: { args: [FFIType.ptr], returns: FFIType.void },
	RimeInitialize: { args: [FFIType.ptr], returns: FFIType.void },
	RimeFinalize: { args: [], returns: FFIType.void },
	RimeStartMaintenance: { args: [FFIType.int], returns: FFIType.int },
	RimeJoinMaintenanceThread: { args: [], returns: FFIType.void },
	RimeCreateSession: { args: [], returns: FFIType.u64 },
	RimeDestroySession: { args: [FFIType.u64], returns: FFIType.int },
	RimeProcessKey: {
		args: [FFIType.u64, FFIType.int, FFIType.int],
		returns: FFIType.int,
	},
	RimeClearComposition: { args: [FFIType.u64], returns: FFIType.void },
	RimeGetContext: { args: [FFIType.u64, FFIType.ptr], returns: FFIType.int },
	RimeFreeContext: { args: [FFIType.ptr], returns: FFIType.int },
	RimeGetCommit: { args: [FFIType.u64, FFIType.ptr], returns: FFIType.int },
	RimeFreeCommit: { args: [FFIType.ptr], returns: FFIType.void },
	RimeSelectSchema: {
		args: [FFIType.u64, FFIType.cstring],
		returns: FFIType.int,
	},
	RimeSetOption: {
		args: [FFIType.u64, FFIType.cstring, FFIType.int],
		returns: FFIType.void,
	},
} as const;

type RimeLibrary = Library<typeof definitions>;

const encoder = new TextEncoder();
const cString = (value: string) => encoder.encode(`${value}\0`);

function candidateDlls(): string[] {
	const configured = process.env.RIME_DLL;
	const result = configured ? [resolve(configured)] : [];
	if (process.platform === "win32") {
		for (const key of [
			"HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
			"HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
			"HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
		]) {
			const query = spawnSync(
				"reg",
				["query", key, "/s", "/v", "UninstallString"],
				{
					encoding: "utf8",
				},
			);
			for (const line of query.stdout.split(/\r?\n/u)) {
				const match = line.match(/REG_\w+\s+"?(.+?\\uninstall\.exe)"?\s*$/iu);
				if (match?.[1] && /(?:weasel|rime)/iu.test(match[1]))
					result.push(join(dirname(match[1]), "rime.dll"));
			}
		}
		for (const base of [
			process.env.ProgramFiles,
			process.env["ProgramFiles(x86)"],
		]) {
			if (!base) continue;
			const rime = join(base, "Rime");
			if (!existsSync(rime)) continue;
			for (const name of readdirSync(rime))
				result.push(join(rime, name, "rime.dll"));
		}
	}
	return result;
}

function findRimeDll(): string {
	const dll = candidateDlls().find(existsSync);
	if (dll) return dll;
	throw new Error(
		"benchmark 必须用空白部署的真实 Rime 候选；找不到 rime.dll。请设置 RIME_DLL 后重试。",
	);
}

function findSharedData(dll: string): string {
	const configured = process.env.RIME_SHARED_DATA;
	const candidates = [
		...(configured ? [resolve(configured)] : []),
		join(dirname(dll), "data"),
	];
	const shared = candidates.find((path) => existsSync(join(path, "essay.txt")));
	if (shared) return shared;
	throw new Error(
		"benchmark 必须用真实 Rime 部署；找不到含 essay.txt 的共享数据目录。请设置 RIME_SHARED_DATA 后重试。",
	);
}

function prepareData(
	destination: string,
	shared: string,
	schemas: string[],
	source = ROOT,
	appendCharacter?: string,
): void {
	for (const name of readdirSync(source)) {
		if (/^snow_.*\.(?:yaml|txt)$/u.test(name) && !name.endsWith(".custom.yaml"))
			cpSync(join(source, name), join(destination, name));
	}
	// 桌面键位图使用跨会话命令文件；评测副本不携带 GUI 助手，避免切换前台窗口。
	const helperDirectory = join(source, "lua", "snow", "bin");
	cpSync(join(source, "lua"), join(destination, "lua"), {
		recursive: true,
		filter: (file) => resolve(file) !== resolve(helperDirectory),
	});
	cpSync(
		join(source, "spec", "fixtures", "default.yaml"),
		join(destination, "default.yaml"),
	);
	copyRimeDependencies(source, destination);
	cpSync(join(shared, "essay.txt"), join(destination, "essay.txt"));
	const opencc = join(shared, "opencc");
	if (existsSync(opencc))
		cpSync(opencc, join(destination, "opencc"), { recursive: true });
	writeFileSync(
		join(destination, "default.custom.yaml"),
		`patch:\n  schema_list:\n${schemas.map((schema) => `    - schema: ${schema}`).join("\n")}\n`,
	);
	// 单方案预热与全量部署生成相同的只读补丁，保持缓存指纹可复用。
	for (const name of readdirSync(destination)) {
		if (name.startsWith("snow_") && name.endsWith(".schema.yaml"))
			writeReadOnlyPatch(
				destination,
				name.slice(0, -".schema.yaml".length),
				schemas.includes(name.slice(0, -".schema.yaml".length))
					? appendCharacter
					: undefined,
			);
	}
}

function writeReadOnlyPatch(
	directory: string,
	schema: string,
	appendCharacter?: string,
): void {
	// 只冻结空白评测环境的学习；音码、固顶、候选和按键规则仍使用原方案。
	writeFileSync(
		join(directory, `${schema}.custom.yaml`),
		"patch:\n" +
			[
				"translator",
				"qingyun",
				"jianpin",
				"initial_pair",
				"shenyun",
				"pinyin",
				...(["snow_hedao", "snow_hepin", "snow_huandao"].includes(schema)
					? ["shenyun_sbs"]
					: []),
			]
				.flatMap((namespace) => [
					`  ${namespace}/enable_user_dict: false`,
					`  ${namespace}/enable_schema_user_dict: false`,
				])
				.join("\n") +
			"\n" +
			(appendCharacter
				? `  punctuator/half_shape/+:\n    "/": ${appendCharacter}\n`
				: ""),
	);
}

const SBXH_SOURCE_FILES = [
	"default.yaml",
	"sbfh.yaml",
	"sbpy.dict.yaml",
	"sbpy.schema.yaml",
	"sbpy.unihan.dict.yaml",
	"sbxh.dict.yaml",
	"sbxh.schema.yaml",
	"sbxlm.ico",
	"sbxlm.yaml",
	"sbyp.schema.yaml",
] as const;

const SBXH_BUILD_PATTERN =
	/^(?:bihua|sbpy(?:\.(?:base|ext|tencent))?|sbxh(?:\.extended)?|sbxh2|sbyp|zhlf)\.(?:prism\.bin|reverse\.bin|schema\.yaml|table\.bin)$/u;

function prepareSbxhData(
	destination: string,
	shared: string,
	schemas: string[],
	source: string,
	reverseWords: readonly string[] = [],
): void {
	for (const name of SBXH_SOURCE_FILES) {
		const path = join(source, name);
		if (existsSync(path)) cpSync(path, join(destination, name));
	}
	if (!existsSync(join(destination, "default.yaml")))
		cpSync(
			join(ROOT, "spec", "fixtures", "default.yaml"),
			join(destination, "default.yaml"),
		);
	for (const directory of ["lua", "opencc"]) {
		const path = join(source, directory);
		if (existsSync(path))
			cpSync(path, join(destination, directory), { recursive: true });
	}
	const destinationBuild = join(destination, "build");
	mkdirSync(destinationBuild, { recursive: true });
	for (const name of readdirSync(join(source, "build"))) {
		if (SBXH_BUILD_PATTERN.test(name))
			cpSync(join(source, "build", name), join(destinationBuild, name));
	}
	cpSync(join(shared, "essay.txt"), join(destination, "essay.txt"));
	const sharedOpencc = join(shared, "opencc");
	if (existsSync(sharedOpencc))
		cpSync(sharedOpencc, join(destination, "opencc"), { recursive: true });
	if (reverseWords.length > 0) {
		writeFileSync(
			join(destination, "benchmark_reverse_words.tsv"),
			reverseWords
				.map((word, index) => `w${index.toString(36)}\t${word}`)
				.join("\n") + "\n",
		);
		writeFileSync(
			join(destination, "lua", "benchmark_reverse.lua"),
			`local translator = {}\n\nfunction translator.init(env)\n  env.reverse = ReverseLookup("sbxh.extended")\n  env.words = {}\n  local path = rime_api.get_user_data_dir() .. "/benchmark_reverse_words.tsv"\n  local file = io.open(path, "r")\n  if not file then return end\n  for line in file:lines() do\n    local input, word = line:match("([^\\t]+)\\t([^\\t]+)")\n    if input and word then env.words[input] = word end\n  end\n  file:close()\nend\n\nfunction translator.func(input, segment, env)\n  local word = env.words[input]\n  if not word then return end\n  for code in env.reverse:lookup(word):gmatch("[^ ]+") do\n    yield(Candidate("reverse", segment.start, segment._end, code, ""))\n  end\nend\n\nreturn translator\n`,
		);
		writeFileSync(
			join(destination, "sbxh_reverse_benchmark.schema.yaml"),
			`schema:\n  schema_id: sbxh_reverse_benchmark\n  name: 声笔小鹤反查测评\n  version: "1"\n  dependencies: [sbxh]\n\nengine:\n  processors:\n    - speller\n    - selector\n    - navigator\n    - express_editor\n  segmentors:\n    - abc_segmentor\n    - fallback_segmentor\n  translators:\n    - lua_translator@*benchmark_reverse\n\nspeller:\n  alphabet: "abcdefghijklmnopqrstuvwxyz0123456789"\n  initials: "w"\n  auto_clear: none\n\nmenu:\n  page_size: 100\n`,
		);
	}
	writeFileSync(
		join(destination, "default.custom.yaml"),
		`patch:\n  schema_list:\n${schemas.map((schema) => `    - schema: ${schema}`).join("\n")}\n`,
	);
	for (const schema of schemas) writeReadOnlyPatch(destination, schema);
}

const CACHE_FORMAT =
	"rime-candidate-oracle-v3-terminal-commit-shift-punctuation";
function dataFingerprint(dataDirectory: string, dll: string): string {
	const hash = new Bun.CryptoHasher("sha256");
	const add = (base: string, relativePath: string): void => {
		const path = join(base, relativePath);
		if (statSync(path).isDirectory()) {
			for (const name of readdirSync(path).sort())
				add(base, join(relativePath, name));
			return;
		}
		hash.update(`${relativePath.replaceAll("\\", "/")}\0`);
		hash.update(readFileSync(path));
		hash.update("\0");
	};
	hash.update(`${CACHE_FORMAT}\0`);
	// 查询实现属于缓存合同；逐键读取、修饰键或隔离规则改变后不得沿用旧记录。
	hash.update(readFileSync(import.meta.path));
	hash.update(readFileSync(join(ROOT, "scripts/lib/rime-candidate-query.ts")));
	for (const name of readdirSync(dataDirectory).sort()) {
		// 方案清单只控制部署入口，不改变被选方案的候选；忽略后可复用单方案预热结果。
		if (name === "default.custom.yaml") continue;
		add(dataDirectory, name);
	}
	add(dirname(dll), basename(dll));
	return hash.digest("hex");
}

interface PersistentCacheRecord {
	code: string;
	candidates: string[];
	commit: string;
	completed: boolean;
}

/** 空白用户目录中的真实 librime 候选与直选查询；关闭全部词典学习。 */
export class RimeCandidateOracle {
	readonly runtimeDll: string;
	private readonly library: RimeLibrary;
	private session: bigint;
	private readonly originalDirectory: string;
	private readonly dataDirectory: string;
	private readonly persistentCacheDirectory: string;
	private readonly cache = new Map<
		string,
		Omit<PersistentCacheRecord, "code">
	>();
	private readonly loadedSchemas = new Set<string>();
	private cacheHits = 0;
	private cacheMisses = 0;
	private cacheAudits = 0;
	private rejectedQueries = 0;
	private schema = "";
	private queryOptions: Record<string, boolean> = {};
	private readonly boundaryStarts = new Map<
		string,
		{ commit: string; state: string }
	>();
	private boundaryStartHits = 0;
	private readonly preview = new RimeCandidatePreview();
	private readonly reusePreviewConfirmation: boolean;

	constructor(
		schemas: string[],
		options: {
			/** 对照实验可关闭续按；正常查询默认使用已验证的真实预览。 */
			reusePreviewConfirmation?: boolean;
			/** 实验使用的冻结源码副本；默认仍读取当前仓库。 */
			sourceDirectory?: string;
			/** 仅在隔离部署中更换 / 的追加字。 */
			appendCharacter?: string;
			externalSbxhDirectory?: string;
			externalSbxhReverseWords?: readonly string[];
			/** 实验用独立缓存目录，避免多进程同时追加同一文件。 */
			cacheRoot?: string;
			/** 已部署只读快照的根目录；每进程复制到独立临时目录。 */
			compiledCacheRoot?: string;
			/** Diagnostic only: remove these filters from copied schemas, never production sources. */
			disabledFilters?: Array<"snow.length_balance" | "snow.fix">;
		} = {},
	) {
		this.reusePreviewConfirmation = options.reusePreviewConfirmation ?? true;
		const dll = findRimeDll();
		this.runtimeDll = dll;
		const shared = findSharedData(dll);
		this.dataDirectory = mkdtempSync(join(tmpdir(), "snow-benchmark-rime-"));
		if (options.externalSbxhDirectory)
			prepareSbxhData(
				this.dataDirectory,
				shared,
				schemas,
				resolve(options.externalSbxhDirectory),
				options.externalSbxhReverseWords,
			);
		else {
			if (
				options.appendCharacter &&
				!/^\p{Script=Han}$/u.test(options.appendCharacter)
			)
				throw new Error("追加字必须是一个汉字");
			prepareData(
				this.dataDirectory,
				shared,
				schemas,
				options.sourceDirectory ? resolve(options.sourceDirectory) : ROOT,
				options.appendCharacter,
			);
		}
		if (options.disabledFilters?.length) {
			for (const name of readdirSync(this.dataDirectory)) {
				if (!name.endsWith(".schema.yaml") && !name.endsWith("_common.yaml"))
					continue;
				const file = join(this.dataDirectory, name),
					content = readFileSync(file, "utf8");
				const filtered = content
					.split(/\r?\n/u)
					.filter(
						(line) =>
							!options.disabledFilters!.some(
								(filter) => line.trim() === `- lua_filter@*${filter}`,
							),
					)
					.join("\n");
				if (filtered !== content) writeFileSync(file, filtered);
			}
		}
		const fingerprint = dataFingerprint(this.dataDirectory, dll);
		this.persistentCacheDirectory = join(
			options.cacheRoot ?? join(ROOT, "output", "benchmark-rime-cache"),
			fingerprint,
		);
		const compiled = options.compiledCacheRoot
			? join(options.compiledCacheRoot, fingerprint)
			: undefined;
		if (compiled && existsSync(join(compiled, "build")))
			cpSync(join(compiled, "build"), join(this.dataDirectory, "build"), {
				recursive: true,
			});
		mkdirSync(this.persistentCacheDirectory, { recursive: true });
		this.originalDirectory = process.cwd();
		process.chdir(this.dataDirectory);
		process.env.PATH = `${dirname(dll)};${process.env.PATH ?? ""}`;
		this.library = dlopen(dll, definitions);
		const traits = new Uint8Array(96);
		const view = new DataView(traits.buffer);
		view.setInt32(0, 92, true);
		const current = cString(".");
		const app = cString("rime.snow.benchmark");
		view.setBigUint64(8, BigInt(ptr(current)), true);
		view.setBigUint64(16, BigInt(ptr(current)), true);
		view.setBigUint64(48, BigInt(ptr(app)), true);
		view.setInt32(64, 2, true);
		this.library.symbols.RimeSetup(traits);
		this.library.symbols.RimeInitialize(null);
		if (this.library.symbols.RimeStartMaintenance(1))
			this.library.symbols.RimeJoinMaintenanceThread();
		if (compiled && !existsSync(join(compiled, "build"))) {
			mkdirSync(compiled, { recursive: true });
			cpSync(join(this.dataDirectory, "build"), join(compiled, "build"), {
				recursive: true,
			});
		}
		this.session = this.library.symbols.RimeCreateSession();
		if (!this.session) throw new Error("无法建立空白 Rime benchmark 会话");
	}

	selectSchema(schema: string): void {
		this.preview.invalidate();
		if (schema === this.schema) return;
		this.boundaryStarts.clear();
		// 新会话隔离跨方案保留的选项、属性及 Lua 上下文。
		if (this.schema !== "") {
			this.library.symbols.RimeDestroySession(this.session);
			this.session = this.library.symbols.RimeCreateSession();
			if (!this.session) throw new Error("无法建立独立方案的 Rime 会话");
		}
		if (!this.library.symbols.RimeSelectSchema(this.session, cString(schema)))
			throw new Error(`空白 Rime 部署无法选择方案：${schema}`);
		this.schema = schema;
		this.loadPersistentCache(schema);
	}

	private cachePath(schema: string): string {
		const options = new Bun.CryptoHasher("sha256")
			.update(JSON.stringify(Object.entries(this.queryOptions).sort()))
			.digest("hex")
			.slice(0, 16);
		return join(this.persistentCacheDirectory, `${schema}-${options}.jsonl`);
	}

	private loadPersistentCache(schema: string): void {
		if (this.loadedSchemas.has(schema)) return;
		this.loadedSchemas.add(schema);
		const path = this.cachePath(schema);
		if (!existsSync(path)) return;
		const content = readFileSync(path, "utf8");
		for (const line of content.split(/\r?\n/u)) {
			if (!line) continue;
			try {
				const record = JSON.parse(line) as Partial<PersistentCacheRecord>;
				if (
					typeof record.code === "string" &&
					typeof record.commit === "string" &&
					typeof record.completed === "boolean" &&
					Array.isArray(record.candidates) &&
					(record.commit === "" || record.candidates.length === 0) &&
					record.candidates.every((candidate) => typeof candidate === "string")
				)
					this.cache.set(`${schema}\t${record.code}`, {
						candidates: record.candidates,
						commit: record.commit,
						completed: record.completed,
					});
			} catch {
				// 中断可能留下不完整的末行；忽略它，缺失编码会重新查询。
			}
		}
		// 防止下次追加记录与中断留下的不完整末行粘连。
		if (content !== "" && !content.endsWith("\n")) appendFileSync(path, "\n");
	}

	candidates(code: string): string[] {
		return this.query(code).candidates;
	}

	/** 实验读取完整缓存记录，保留中途上屏与完成输入的区别。 */
	observe(code: string): Omit<PersistentCacheRecord, "code"> {
		return this.query(code);
	}

	/** 只有完整输入在最后一个按键上提交才可作为直选路径。 */
	committedText(code: string): string {
		const result = this.query(code);
		return result.completed ? result.commit : "";
	}

	/** 连续回放全部按键，累计每次上屏，不在首次提交处截断。 */
	replayCommittedText(code: string): string {
		this.preview.invalidate();
		this.library.symbols.RimeClearComposition(this.session);
		if (this.takeCommit()) throw new Error("Unconsumed commit before replay");
		let committed = "";
		for (const character of code) {
			this.library.symbols.RimeProcessKey(
				this.session,
				character === "<"
					? 44
					: character === ">"
						? 46
						: character.codePointAt(0)!,
				/[A-Z<>]/u.test(character) ? 1 : 0,
			);
			this.readCandidates();
			committed += this.takeCommit();
		}
		return committed;
	}

	/** 顶屏后必须留下与后继首键独立输入相同的状态。 */
	boundaryMatches(
		input: string,
		key: string,
		word: string,
		reuseStart = true,
	): boolean {
		const state = () => {
			const context = new Uint8Array(88);
			new DataView(context.buffer).setInt32(0, 84, true);
			if (!this.library.symbols.RimeGetContext(this.session, context))
				throw Error("无法读取边界状态");
			try {
				const preedit = read.ptr(ptr(context), 24);
				return JSON.stringify([
					new DataView(context.buffer).getInt32(8, true),
					preedit ? String(new CString(preedit)) : "",
					this.readCandidates(),
				]);
			} finally {
				this.library.symbols.RimeFreeContext(context);
			}
		};
		let start = reuseStart ? this.boundaryStarts.get(key) : undefined;
		if (start) this.boundaryStartHits++;
		else {
			const observation = this.observeUncached(key);
			start = { commit: observation.commit, state: state() };
			if (reuseStart) this.boundaryStarts.set(key, start);
		}
		// 同一只读方案的起始状态应恒定；长跑仍周期性独立重查。
		if (
			reuseStart &&
			this.boundaryStartHits > 0 &&
			this.boundaryStartHits % 1000 === 0
		) {
			const fresh = this.observeUncached(key);
			if (fresh.commit !== start.commit || state() !== start.state)
				throw new Error(`后继首键状态变化：${this.schema}/${key}`);
		}
		const end = this.observeUncached(input + key);
		return (
			end.completed &&
			end.commit === word + start.commit &&
			state() === start.state
		);
	}
	private query(code: string): Omit<PersistentCacheRecord, "code"> {
		const key = `${this.schema}\t${code}`;
		const cached = this.cache.get(key);
		if (cached) {
			this.cacheHits += 1;
			return cached;
		}
		this.cacheMisses += 1;
		const records: PersistentCacheRecord[] = [];
		const result = this.observeUncached(code, false, (prefix, observation) => {
			const prefixKey = `${this.schema}\t${prefix}`;
			const previous = this.cache.get(prefixKey);
			if (previous && JSON.stringify(previous) !== JSON.stringify(observation))
				throw new Error(`前缀观测冲突：${this.schema}/${prefix}`);
			if (!previous) {
				this.cache.set(prefixKey, observation);
				records.push({ code: prefix, ...observation });
			}
		});
		if (result.commit !== "" && !result.completed) this.rejectedQueries++;
		this.cache.set(key, result);
		if (!records.some((record) => record.code === code))
			records.push({ code, ...result });
		appendFileSync(
			this.cachePath(this.schema),
			records.map((record) => JSON.stringify(record)).join("\n") + "\n",
		);
		return result;
	}

	private queryFresh(code: string): Omit<PersistentCacheRecord, "code"> {
		return this.observeUncached(code);
	}

	/** 对照实验可要求每条路径新建会话，并收集沿途前缀。 */
	observeUncached(
		code: string,
		freshSession = false,
		observePrefix?: Parameters<typeof queryRimeCandidates>[2],
	): Omit<PersistentCacheRecord, "code"> {
		if (freshSession) {
			this.preview.invalidate();
			this.library.symbols.RimeDestroySession(this.session);
			this.session = this.library.symbols.RimeCreateSession();
			if (
				!this.session ||
				!this.library.symbols.RimeSelectSchema(
					this.session,
					cString(this.schema),
				)
			)
				throw new Error("无法建立独立查询会话");
			this.setOptions(this.queryOptions);
		}
		return this.preview.query(
			code,
			{
				clearComposition: () =>
					this.library.symbols.RimeClearComposition(this.session),
				processKey: (keycode, modifier) => {
					this.library.symbols.RimeProcessKey(this.session, keycode, modifier);
				},
				readCandidates: () => this.readCandidates(),
				takeCommit: () => this.takeCommit(),
			},
			observePrefix,
			this.reusePreviewConfirmation,
		);
	}

	/** Normal-size menus, with real PageDown events; never alters page_size. */
	observePages(code: string, maxPageKeys: number) {
		const observation = this.observeUncached(code);
		this.preview.invalidate();
		if (!observation.completed || observation.commit)
			return { ...observation, pages: [] };
		const pages = collectCandidatePages(
			() => this.readCandidatePage(),
			() => {
				this.library.symbols.RimeProcessKey(this.session, 0xff56, 0);
				if (this.takeCommit())
					throw new Error("PageDown unexpectedly committed text");
			},
			maxPageKeys,
		);
		return { ...observation, pages };
	}

	/** Some schemas remap number keys before the selector; collect their actual output. */
	observePageSelections(code: string, pageKeys: number) {
		const menu = this.observePages(code, pageKeys).pages.at(-1);
		if (!menu || menu.page !== pageKeys) return [];
		const outputs: { key: string; text: string }[] = [];
		for (const key of new Set([
			" ",
			...menu.selectKeys.replaceAll("_", ""),
			..."1234567890",
		])) {
			this.observePages(code, pageKeys);
			this.library.symbols.RimeProcessKey(this.session, key.codePointAt(0)!, 0);
			this.readCandidates();
			const text = this.takeCommit();
			if (text) outputs.push({ key, text });
		}
		return outputs;
	}

	/** 实际确认首选，并检查是否完整提交、是否留下未消费的输入。 */
	observeFirstCommit(code: string): {
		observation: { candidates: string[]; commit: string; completed: boolean };
		commit: string;
		remainingLength: number;
		remainingPreedit: string;
	} {
		const observation = this.observeUncached(code, false);
		this.preview.invalidate();
		let commit = observation.commit;
		if (observation.completed && !commit && observation.candidates.length) {
			this.library.symbols.RimeProcessKey(this.session, 32, 0);
			this.readCandidates();
			commit = this.takeCommit();
		}
		const context = new Uint8Array(88);
		new DataView(context.buffer).setInt32(0, 84, true);
		if (!this.library.symbols.RimeGetContext(this.session, context))
			throw new Error(`无法读取首选提交后的输入状态：${code}`);
		let remainingLength: number, remainingPreedit: string;
		try {
			remainingLength = new DataView(context.buffer).getInt32(8, true);
			const preedit = read.ptr(ptr(context), 24);
			remainingPreedit = preedit ? String(new CString(preedit)) : "";
		} finally {
			this.library.symbols.RimeFreeContext(context);
		}
		return { observation, commit, remainingLength, remainingPreedit };
	}

	/** Validate the winning selected route, without assuming legacy selection keys. */
	verifyPageSelection(
		code: string,
		pageKeys: number,
		slot: number,
		text: string,
	): void {
		const result = this.observePages(code, pageKeys);
		const page = result.pages.at(-1);
		if (!page || page.page !== pageKeys || page.candidates[slot] !== text)
			throw new Error(
				`Selected route changed: ${code}/${pageKeys}/${slot}/${text}`,
			);
		const key = slot === 0 ? " " : page.selectKeys[slot] || String(slot + 1);
		this.library.symbols.RimeProcessKey(this.session, key.codePointAt(0)!, 0);
		this.readCandidates();
		const commit = this.takeCommit();
		if (commit !== text)
			throw new Error(
				`Selection did not commit expected text: ${code}/${key}: ${commit} != ${text}`,
			);
	}

	private readCandidatePage(): CandidatePage {
		const context = new Uint8Array(88);
		new DataView(context.buffer).setInt32(0, 84, true);
		if (!this.library.symbols.RimeGetContext(this.session, context))
			return {
				page: 0,
				pageSize: 0,
				last: true,
				candidates: [],
				selectKeys: "",
			};
		try {
			const p = ptr(context);
			const count = read.i32(p, 48),
				list = read.ptr(p, 56);
			const candidates: string[] = [];
			for (let i = 0; i < count; i++)
				candidates.push(String(new CString(read.ptr(list, i * 24))));
			const keys = read.ptr(p, 64);
			return {
				page: read.i32(p, 36),
				pageSize: read.i32(p, 32),
				last: !!read.i32(p, 40),
				candidates,
				selectKeys: keys ? String(new CString(keys)) : "",
			};
		} finally {
			this.library.symbols.RimeFreeContext(context);
		}
	}

	setOptions(options: Record<string, boolean>): void {
		this.preview.invalidate();
		this.boundaryStarts.clear();
		if (
			JSON.stringify(Object.entries(options).sort()) !==
			JSON.stringify(Object.entries(this.queryOptions).sort())
		) {
			this.cache.clear();
			this.loadedSchemas.clear();
		}
		this.queryOptions = { ...options };
		for (const [name, value] of Object.entries(options))
			this.library.symbols.RimeSetOption(
				this.session,
				cString(name),
				Number(value),
			);
		if (this.schema) this.loadPersistentCache(this.schema);
	}

	/** 命中缓存后仍独立实查首尾样本，防止稳定复现错误缓存。 */
	auditCachedQueries(extraCodes: readonly string[] = []): void {
		const prefix = `${this.schema}\t`;
		const codes = [...this.cache.keys()]
			.filter((key) => key.startsWith(prefix))
			.map((key) => key.slice(prefix.length));
		for (const code of new Set([
			...codes.slice(0, 8),
			...codes.slice(-8),
			...extraCodes,
		])) {
			const cached = this.cache.get(prefix + code);
			if (!cached) continue;
			const actual = this.queryFresh(code);
			this.cacheAudits++;
			if (JSON.stringify(actual) !== JSON.stringify(cached))
				throw new Error(
					`候选缓存与独立实查不符：${this.schema}/${code}；缓存 ${JSON.stringify(cached)}，实查 ${JSON.stringify(actual)}；请勿继续发布报告。`,
				);
		}
	}

	private takeCommit(): string {
		const commit = new Uint8Array(16);
		new DataView(commit.buffer).setInt32(0, 12, true);
		if (!this.library.symbols.RimeGetCommit(this.session, commit)) return "";
		const text = read.ptr(ptr(commit), 8);
		const result = text ? String(new CString(text)) : "";
		this.library.symbols.RimeFreeCommit(commit);
		return result;
	}

	private readCandidates(): string[] {
		const context = new Uint8Array(88);
		new DataView(context.buffer).setInt32(0, 84, true);
		const result: string[] = [];
		if (this.library.symbols.RimeGetContext(this.session, context)) {
			const contextPointer = ptr(context);
			const count = read.i32(contextPointer, 48);
			const list = read.ptr(contextPointer, 56);
			for (let index = 0; index < count; index += 1) {
				const text = read.ptr(list, index * 24);
				result.push(String(new CString(text)));
			}
			this.library.symbols.RimeFreeContext(context);
		}
		return result;
	}

	close(): void {
		this.preview.invalidate();
		this.library.symbols.RimeDestroySession(this.session);
		this.library.symbols.RimeFinalize();
		this.library.close();
		process.chdir(this.originalDirectory);
		rmSync(this.dataDirectory, { recursive: true, force: true });
	}

	description(): string {
		return `${basename(this.dataDirectory)}（空白且关闭学习，逐键读取候选，拒绝中途上屏路径）`;
	}

	cacheStats(): {
		hits: number;
		misses: number;
		audits: number;
		rejected: number;
		boundaryStartHits: number;
		previewConfirmationHits: number;
	} {
		return {
			hits: this.cacheHits,
			misses: this.cacheMisses,
			audits: this.cacheAudits,
			rejected: this.rejectedQueries,
			boundaryStartHits: this.boundaryStartHits,
			previewConfirmationHits: this.preview.hits,
		};
	}

	cacheDirectory(): string {
		return this.persistentCacheDirectory;
	}
}
