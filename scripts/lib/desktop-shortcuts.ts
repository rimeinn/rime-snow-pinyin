import { readFileSync } from "node:fs";
import { join } from "node:path";
import { load } from "js-yaml";
import { ROOT } from "./paths";
import { EXTRA_SCHEMAS, MAIN_SCHEMAS } from "./release-package";

export const shortcutSchemas = [...MAIN_SCHEMAS, ...EXTRA_SCHEMAS];
export type Shortcut = { keys: string; action: string; condition?: string };
export type ShortcutGroup = { title: string; rows: Shortcut[] };
type Node = Record<string, unknown>;
const documents = new Map<string, Node>();

// 只读取仓库默认配置：展开目标节点的继承、__append 和本地 patch，不读取用户 custom。
// 不展开字典、代数等无关大节点，也不模拟任意 Rime 用户补丁。
export function schemaSetting(
	file: string,
	path: string,
	seen: string[] = [],
): unknown {
	path = path.split("/").filter(Boolean).join("/");
	const id = `${file}:${path}`;
	if (seen.includes(id)) throw new Error(`方案配置循环引用：${id}`);
	const chain = [...seen, id];
	let document = documents.get(file);
	if (!document) {
		document = load(readFileSync(join(ROOT, file), "utf8")) as Node;
		documents.set(file, document);
	}
	const reference = (value: string, suffix = "") => {
		const colon = value.indexOf(":");
		const target = colon < 0 ? file : value.slice(0, colon);
		const prefix = colon < 0 ? value : value.slice(colon + 1);
		return schemaSetting(
			target,
			[prefix, suffix].filter(Boolean).join("/"),
			chain,
		);
	};
	const expand = (value: unknown): unknown => {
		if (value && typeof value === "object" && !Array.isArray(value)) {
			const map = value as Node;
			if (typeof map.__include === "string") {
				const inherited = reference(map.__include);
				if (map.__append)
					return [...(inherited as unknown[]), ...(map.__append as unknown[])];
				return inherited;
			}
		}
		return value;
	};
	let node: unknown = document;
	for (const part of path.split("/").filter(Boolean)) {
		node = node && typeof node === "object" ? (node as Node)[part] : undefined;
	}
	let result =
		node === undefined && typeof document.__include === "string"
			? reference(document.__include, path)
			: expand(node);
	const patch = document.patch as Node | undefined;
	if (patch && Object.hasOwn(patch, path)) result = expand(patch[path]);
	if (patch && Object.hasOwn(patch, `${path}/+`)) {
		result = [
			...((result ?? []) as unknown[]),
			...(patch[`${path}/+`] as unknown[]),
		];
	}
	return result;
}

export function displayKey(key: string): string {
	const aliases: Record<string, string> = {
		Control: "Ctrl",
		grave: "`",
		asciitilde: "`",
		exclam: "1",
		at: "2",
		numbersign: "3",
		dollar: "4",
		percent: "5",
		comma: ",",
		period: ".",
		slash: "/",
		backslash: "\\",
		bracketleft: "[",
		bracketright: "]",
	};
	return key
		.split("+")
		.map(
			(part) =>
				aliases[part] ?? (part.length === 1 ? part.toUpperCase() : part),
		)
		.join("+");
}

export function shortcutGroups(schema: string): ShortcutGroup[] {
	const file = `${schema}.schema.yaml`;
	const setting = (path: string) => schemaSetting(file, path);
	const processors = setting("engine/processors") as string[];
	const translators = setting("engine/translators") as string[];
	const commandPrefix = String(setting("lua/input") ?? "o");
	const has = (module: string) =>
		processors.includes(`lua_processor@*snow.${module}`);
	const bindings = setting("key_binder/bindings") as Node[];
	const bound = (key: string) =>
		bindings.some((binding) => binding.accept === key);
	const native = ["snow_sipin", "snow_qingyun", "snow_yipin"].includes(schema);
	const dual = !native;
	const row = (keys: string, action: string, condition?: string): Shortcut => ({
		keys,
		action,
		...(condition ? { condition } : {}),
	});
	const selectKeys = setting("menu/alternative_select_keys");
	const groups: ShortcutGroup[] = [
		{
			title: "候选选择与翻页",
			rows: [
				row("Space", "确认当前高亮候选", "有候选"),
				row(
					typeof selectKeys === "string"
						? selectKeys.slice(1).split("").join(" / ")
						: "1 / 2 / 3 / 4 / 5 / 6",
					typeof selectKeys === "string"
						? "选择本页第 2～6 候选"
						: "选择本页第 1～6 候选",
					"有候选",
				),
				row("↑ / ↓ · Ctrl+K / J", "上移／下移一个候选"),
				row("Ctrl+H / L", "上移／下移两个候选"),
				row("Tab · Ctrl+, · PageDown", "下一页", "有候选"),
				row("Ctrl+M · PageUp", "上一页"),
				...(schema === "snow_qingyun"
					? []
					: [row("Shift+Tab", "上一页", "已经翻页")]),
				...(has("select_word_length")
					? [
							row("Shift+,（<）", "优先选择四字词", "四主码阶段"),
							row(
								"Shift+.（>）",
								setting("word_length/layout") === "21x26"
									? "优先三字词，五字及以上兜底"
									: "优先五字及以上，二字词兜底",
								"四主码阶段",
							),
						]
					: []),
			],
		},
		{
			title: "输入码编辑与定位",
			rows: [
				row("← / →", "光标左移／右移一位", "有编码"),
				row("Home / End · Ctrl+N / E", "移到输入码开头／末尾"),
				row("Ctrl+P", "从开头右移两位"),
				row("Ctrl+Y / O", "物理左移／右移一位，边界循环"),
				row(
					"Ctrl+U / I",
					native ? "上一个／下一个音节" : "上一个／下一个逻辑字位",
				),
				...(dual || bound("1")
					? [
							row(
								"1 / 4 / 5 / 6 / 7",
								"定位／推进第 1～4 字位／末尾",
								"多字编码",
							),
						]
					: []),
				row(
					"BackSpace",
					schema === "snow_yipin"
						? "回退一个音节"
						: "撤销选词或删除前一个输入码",
				),
				row("Ctrl+BackSpace", "回退一个音节"),
				row("Delete · Ctrl+D", "删除光标后的输入码"),
				row("Esc", "清空输入；加词过程中取消加词"),
			],
		},
		{
			title: "上屏与以词定字",
			rows: [
				row("Enter", "上屏原始输入码"),
				row("Ctrl+Enter", "上屏转换后的脚本文本"),
				row("Ctrl+Shift+Enter", "上屏当前候选注释"),
				row("单击左／右 Shift", "上屏首选并切换中／西文"),
				row("[ / ]", "多字候选取首字／末字"),
				row("]", "重复上屏单字候选", "单字候选"),
				row(
					"[",
					dual ? "单字预览「是→上」连接；可补辅撤销" : "上屏单字并追加「是」",
					dual && setting("word_length/layout") === "21x26"
						? "须开启大写连接，否则追加「是」"
						: "单字候选",
				),
			],
		},
		{
			title: "模式、开关与帮助",
			rows: [
				row(
					displayKey(String(setting("shortcuts/key"))),
					"显示／隐藏本方案快捷键表",
					"中文模式",
				),
				...(setting("keymap/key")
					? [
							row(
								String(setting("keymap/key")),
								"显示／隐藏本方案键位图",
								"中文且空输入",
							),
						]
					: []),
				row("F4 · Ctrl+`", "打开可筛选方案菜单"),
				row("Ctrl+Shift+`", "原生方案选单", "须安装 default 选单补丁"),
				row("Ctrl+B", "切换结束／缓冲"),
				row("Ctrl+Shift+1", "切换下一个方案"),
				row("Ctrl+Shift+2", "切换中／西文"),
				row("Ctrl+Shift+3", "切换半角／全角"),
				...(bound("Control+Shift+4")
					? [row("Ctrl+Shift+4", "切换简体／繁体")]
					: []),
				row("Ctrl+Shift+5", "切换中文／西文标点"),
				...(bound("Control+q")
					? [row("Ctrl+Q", "显示／隐藏 Unicode 注解")]
					: []),
				...(bound("Control+s") ? [row("Ctrl+S", "显示／隐藏拆分提示")] : []),
				...(schema === "snow_qingyun"
					? [row("Shift+Tab", "临时切换字词／单字，上屏后恢复", "有候选")]
					: []),
			],
		},
		{
			title: "历史、用户词与固定词",
			rows: [
				...(has("history")
					? [
							row(String(setting("history/input")), "打开输入历史", "空输入"),
							row("Ctrl+2 / 3 / 8 / 9 / 0", "选择历史第 2～6 项", "历史面板"),
						]
					: []),
				row("Ctrl+Delete", "删除高亮的普通 Rime 用户词"),
				...(has("user_dict")
					? [
							row("Ctrl+.", "开始手动加词；上屏文字后再按保存"),
							row("Ctrl+/", "固定／取消固定当前候选"),
							row("Ctrl+[ / ]", "已固定候选上移／下移一位"),
							row("Ctrl+\\", "重置当前编码下的固定候选"),
						]
					: []),
			],
		},
		{
			title: "方案专属入口",
			rows: [
				...(schema === "snow_yipin"
					? [
							row("jio 并击", "切换结束／缓冲"),
							row("jkl / uio / m,. 并击", "统计：本机／各设备／设备合计"),
							row("带 Space 并击", "追加音节或输入辅助码"),
						]
					: [
							...(translators.includes("lua_translator@*snow.buffered")
								? [row("o", "选择开启／关闭缓冲", "功能菜单")]
								: []),
							row(
								["tj", "tjf", "tjh"]
									.map((command) => commandPrefix + command)
									.join(" / "),
								"统计：本机／各设备／设备合计",
							),
							...(translators.includes("lua_translator@*snow.datetime")
								? [
										row(
											["rq", "sj", "rs"]
												.map((command) => commandPrefix + command)
												.join(" / "),
											"日期／时间／日期时间",
										),
									]
								: []),
							...(translators.includes("lua_translator@*snow.number")
								? [
										row(
											`${commandPrefix}123`,
											"数字转中文大小写",
											"示例，数字可替换",
										),
									]
								: []),
							...(translators.includes("lua_translator@*snow.calculator")
								? [
										row(
											`${commandPrefix}1+2`,
											"计算表达式",
											"示例，表达式可替换",
										),
									]
								: []),
							...(translators.includes(
								"lua_translator@*snow.unicode*translator",
							)
								? [
										row(
											`${commandPrefix}4e2d`,
											"按十六进制 Unicode 输入「中」",
											"示例，码点可替换",
										),
									]
								: []),
							...(setting("pinyin/prefix")
								? [
										row(
											String(setting("pinyin/prefix")),
											schema === "snow_qingyun"
												? "拼音／笔画／部件反查"
												: "全拼反查",
											"空输入入口",
										),
									]
								: []),
							...(schema !== "snow_qingyun"
								? [
										row(
											String(setting("stroke/prefix")),
											"笔画／部件反查",
											"空输入入口",
										),
									]
								: []),
							...(schema === "snow_sipin"
								? [
										row("大写字母", "结构略码；四小写主码后继续编码"),
										row("Alt+A", "实验性完整重复；仅前端传入时有效"),
									]
								: []),
							...(dual
								? [
										row(
											"大写字母",
											setting("word_length/layout") === "21x26"
												? "按开关使用结构略码／大写连接"
												: "三字及以上简拼补韵，四码后续写",
										),
									]
								: []),
						]),
			],
		},
	];
	return groups;
}
