import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { dump, load } from "js-yaml";
import { rootPath } from "../lib/paths";
import { VERSION } from "../version";
import { qwerty, shufu } from "./layouts";
import { keymapSchemes } from "./keymaps";
import { rainbow } from "./palette";
import type { Config, KeyboardCollection } from "./types";

// 超越原生主题合同，独立于同文的 trime.yaml 与 Android 工具栏。
// https://github.com/Beyond-Input-Method/space/tree/04d95778f57efa0124742412c4022f8014ff2652/themes
export interface ChaoyueAction {
	label: string;
	send?: string;
	commit?: string;
	command?: string;
	option?: string;
	select?: string;
	functional?: boolean;
}
export interface ChaoyueKey {
	name: string;
	click: string;
	width: number;
	height?: number;
	height_land?: number;
	swipe_up?: string;
	swipe_down?: string;
	long_click?: string[];
	label?: string;
	preview?: boolean;
}
interface KeyStyle {
	key_back_color: number;
	hilited_key_back_color: number;
	key_text_color: number;
	hilited_key_text_color: number;
	key_upper_text_color: number;
	key_down_text_color: number;
	key_back_image?: string;
	hilited_key_back_image?: string;
}
interface ColorScheme extends KeyStyle {
	keyboard_back_color: number;
	candidate_back_color: number;
	candidate_text_color: number;
	comment_text_color: number;
	text_color: number;
	hilited_candidate_back_color: number;
	hilited_candidate_text_color: number;
	specified_name: Record<string, KeyStyle>;
}
export interface ChaoyueKeyboard {
	name: string;
	ascii_mode: number;
	height: number;
	height_land: number;
	horizontal_gap: number;
	vertical_gap: number;
	vertical_gap_land: number;
	round_corner: number;
	keys: ChaoyueKey[];
}
export interface ChaoyueTheme {
	style: Record<string, Record<string, string | string[]>>;
	preset_styles: Record<
		string,
		{ color_schema: string; candidate: string; font: string }
	>;
	preset_candidates: { __include: string };
	preset_fonts: { __include: string };
	preset_color_schemes: Record<string, ColorScheme>;
	preset_keys: Record<string, ChaoyueAction>;
	preset_keyboards: Record<string, ChaoyueKeyboard>;
}

const aliases: Record<string, string> = {
	pinyin: "default",
	alphabetic: "english",
	numeric: "number",
	symbolic: "symbols",
};
const boardId = (id: string) => aliases[id] ?? id;
const argb = (hex: string) =>
	Number.parseInt((hex.length === 7 ? "ff" : "") + hex.slice(1), 16);
const transparent = 0;
const publicInclude = (section: string) =>
	`./../public/${section}/default:/${section}`;
const functionAction = (
	label: string,
	command: string,
	option = "",
): ChaoyueAction => ({ label, send: "function", command, option });

function action(
	raw: string,
	symbol: boolean,
	keyboards: KeyboardCollection,
): ChaoyueAction {
	if ([...raw].length === 1) {
		if (symbol && !/^[a-zA-Z]$/.test(raw)) return { label: raw, commit: raw };
		return {
			label: raw,
			send: /^[A-Z]$/.test(raw)
				? `Shift+${raw.toLowerCase()}`
				: raw === " "
					? "space"
					: raw,
			functional: false,
		};
	}
	if (raw.startsWith("*"))
		return { label: raw.slice(1), send: raw.slice(1), functional: false };
	if (raw.startsWith("!")) {
		const target = raw.slice(1);
		if (!keyboards[target]) throw new Error(`缺少超越键盘：${target}`);
		return { label: "数符", send: "Eisu_toggle", select: boardId(target) };
	}
	const actions: Record<string, ChaoyueAction> = {
		"#空操作": { label: "" },
		space: { label: "空格", send: "space" },
		enter: { label: "↵", send: "Return" },
		backspace: { label: "⌫", send: "BackSpace" },
		shift: { label: "⇧", send: "Shift_L" },
		"#capsLocked": { label: "⇧", send: "Shift_L" },
		"#重输": { label: "清空", send: "Escape" },
		"#换行": { label: "换行", commit: "\n" },
		"#中英切换": functionAction("中/英", "rime.switches", "ascii_mode"),
		"#简繁切换": functionAction("简/繁", "rime.switches", "traditionalization"),
		"#RimeSwitcher": { label: "选单", send: "F4" },
		"#方案切换": {
			label: "方案",
			send: "Eisu_toggle",
			select: "_schema_dir_board",
		},
		"#剪切": functionAction("剪切", "keyboard.cut"),
		"#复制": functionAction("复制", "keyboard.copy"),
		"#粘贴": functionAction("粘贴", "keyboard.paste"),
		"#撤销": functionAction("撤销", "keyboard.undo"),
		"#重做": functionAction("重做", "keyboard.redo"),
	};
	if (!actions[raw]) throw new Error(`未支持的超越按键动作：${raw}`);
	return { ...actions[raw] };
}

function colorScheme(dark: boolean): ColorScheme {
	const text = argb(dark ? "#ffffff" : "#000000"),
		background = argb(dark ? "#2c2c2c" : "#d1d1d1");
	return {
		keyboard_back_color: background,
		candidate_back_color: background,
		candidate_text_color: text,
		comment_text_color: text,
		text_color: text,
		hilited_candidate_back_color: argb(dark ? "#505050" : "#bbbbbb"),
		hilited_candidate_text_color: text,
		key_back_color: argb(dark ? "#707070" : "#f7f7f7"),
		hilited_key_back_color: argb(dark ? "#4c4c4c" : "#e7e7e7"),
		key_text_color: text,
		hilited_key_text_color: text,
		key_upper_text_color: argb(dark ? "#e5e5e5" : "#575757"),
		key_down_text_color: argb(dark ? "#e5e5e5" : "#575757"),
		specified_name: {},
	};
}

export function makeChaoyueTheme(input: KeyboardCollection): ChaoyueTheme {
	if (!input.pinyin) throw new Error("超越主题必须提供 pinyin 键盘");
	const keyboards: KeyboardCollection = {
		...input,
		alphabetic: input.alphabetic ?? {
			colorful: false,
			label: true,
			symbol: true,
			keyInfos: qwerty,
		},
		numeric: input.numeric ?? { colorful: false, label: true, keyInfos: shufu },
		symbolic: input.symbolic ?? {
			colorful: false,
			label: true,
			keyInfos: shufu,
		},
		editor: {
			colorful: false,
			label: true,
			keyInfos: [
				[
					{ action: "*Home", label: "行首" },
					{ action: "*Up", label: "↑" },
					{ action: "*End", label: "行尾" },
				],
				[
					{ action: "*Left", label: "←" },
					{ action: "#重输" },
					{ action: "*Right", label: "→" },
				],
				[{ action: "#剪切" }, { action: "#复制" }, { action: "#粘贴" }],
				[
					{ action: "#撤销" },
					{ action: "*Down", label: "↓" },
					{ action: "#重做" },
				],
			],
		},
	};
	const colors = { light: colorScheme(false), dark: colorScheme(true) };
	const presetKeys: Record<string, ChaoyueAction> = {
		snow_home: { label: "中文", send: "Eisu_toggle", select: "default" },
		snow_english: { label: "ABC", send: "Eisu_toggle", select: "english" },
		snow_number: { label: "数符", send: "Eisu_toggle", select: "number" },
		snow_editor: { label: "编辑", send: "Eisu_toggle", select: "editor" },
		snow_settings: {
			label: "设置",
			send: "Eisu_toggle",
			select: "_setting_board",
		},
		snow_hide: {
			label: "收起",
			send: "Eisu_toggle",
			select: "_dismiss_keyboard",
		},
	};
	if (keyboards.keymaps)
		presetKeys.snow_keymaps = {
			label: "键位图",
			send: "Eisu_toggle",
			select: "keymaps",
		};
	const boards: Record<string, ChaoyueKeyboard> = {};
	function addAction(
		raw: string,
		config: Omit<Config, "dark">,
		label?: string,
	): string {
		const id = `snow_action_${Object.keys(presetKeys).length}`;
		presetKeys[id] = {
			...action(raw, config.symbol ?? false, keyboards),
			...(label === undefined ? {} : { label }),
		};
		return id;
	}
	for (const [id, config] of Object.entries(keyboards)) {
		const imagePage = id.startsWith("keymap_");
		const grid = id === "keymaps";
		const keys: ChaoyueKey[] = [];
		for (const [rowNumber, row] of config.keyInfos.entries()) {
			let consumed = 0;
			for (const [column, key] of row.entries()) {
				const [n, d] = (key.width ?? `1/${row.length}`).split("/").map(Number);
				const requested = (100 * n) / d;
				if (!Number.isFinite(requested) || requested <= 0 || requested > 100)
					throw new Error(`无效超越键宽：${key.width}`);
				if (
					column === row.length - 1 &&
					Math.abs(consumed + requested - 100) > 0.00001
				)
					throw new Error(`${id} 按键行宽度不是 100%`);
				const width =
					column === row.length - 1 ? 100 - consumed : (100 * n) / d;
				if (!Number.isFinite(width) || width <= 0 || width > 100)
					throw new Error(`无效超越键宽：${key.width}`);
				consumed += width;
				const top = key.stack?.[0] ?? key;
				const down = key.stack?.[1]?.action ?? key.down;
				const up =
					key.stack?.[0]?.action ??
					key.up ??
					(/^[a-z]$/.test(key.action) ? key.action.toUpperCase() : undefined);
				const textLabel =
					top.action.length === 1 ||
					top.action.startsWith("*") ||
					top.action.startsWith("!")
						? top.label
						: undefined;
				const rendered: ChaoyueKey = {
					name: `snow_${boardId(id)}_${rowNumber}_${column}`,
					width,
					click: addAction(
						imagePage ? "!keymaps" : top.action,
						config,
						imagePage ? "" : textLabel,
					),
					...(up ? { swipe_up: addAction(up, config, key.upLabel) } : {}),
					...(down
						? {
								swipe_down: addAction(
									down,
									config,
									key.downLabel ?? key.stack?.[1]?.label,
								),
							}
						: {}),
					preview: !key.image,
				};
				const hold = key.hold ? addAction(key.hold, config) : rendered.swipe_up;
				if (hold) rendered.long_click = [hold];
				keys.push(rendered);
				for (const [mode, scheme] of Object.entries(colors)) {
					const dark = mode === "dark";
					const style: KeyStyle = {
						key_back_color: scheme.key_back_color,
						hilited_key_back_color: scheme.hilited_key_back_color,
						key_text_color: scheme.key_text_color,
						hilited_key_text_color: scheme.hilited_key_text_color,
						key_upper_text_color: scheme.key_upper_text_color,
						key_down_text_color: scheme.key_down_text_color,
					};
					if (top.action.length !== 1) {
						style.key_back_color = argb(dark ? "#4c4c4c" : "#e7e7e7");
						style.hilited_key_back_color = argb(dark ? "#707070" : "#f7f7f7");
					}
					if (/^[a-z]$/.test(top.action) && config.colorful) {
						if (!rainbow[column]) throw new Error("七色键盘不能超过七列");
						const special = (config.specialCharacters ?? "aeiou").includes(
							top.action,
						);
						const color = rainbow[column];
						style.key_back_color = argb(
							dark
								? special
									? color.dark2
									: color.dark
								: special
									? color.light2
									: color.light,
						);
						style.hilited_key_back_color = argb(
							dark
								? special
									? color.dark
									: color.dark2
								: special
									? color.light
									: color.light2,
						);
					}
					if (!config.label || key.image) {
						style.key_text_color =
							style.hilited_key_text_color =
							style.key_upper_text_color =
							style.key_down_text_color =
								transparent;
					}
					if (key.image) {
						const file = key.image.startsWith("cover_")
							? `${key.image}_${mode}.png`
							: `${key.image}.png`;
						style.key_back_image = style.hilited_key_back_image = `res/${file}`;
					}
					scheme.specified_name[rendered.name] = style;
				}
			}
			if (Math.abs(consumed - 100) > 0.00001)
				throw new Error(`${id} 第 ${rowNumber + 1} 行宽度不是 100%`);
		}
		const navigation = [
			"snow_settings",
			"snow_editor",
			"snow_home",
			"snow_english",
			keyboards.keymaps ? "snow_keymaps" : "snow_number",
			"snow_hide",
		];
		for (const [index, click] of navigation.entries())
			keys.push({
				name: `snow_navigation_${index}`,
				click,
				width:
					index === navigation.length - 1
						? 100 - (100 / navigation.length) * index
						: 100 / navigation.length,
				height: 36,
				height_land: 28,
				preview: false,
			});
		boards[boardId(id)] = {
			name: boardId(id),
			ascii_mode: id === "alphabetic" ? 1 : 0,
			height: imagePage ? 200 : grid ? 72 : 256 / config.keyInfos.length,
			height_land: imagePage ? 160 : grid ? 58 : 200 / config.keyInfos.length,
			horizontal_gap: imagePage ? 0 : 4,
			vertical_gap: imagePage ? 0 : 4,
			vertical_gap_land: 3,
			round_corner: 3,
			keys,
		};
	}
	const styles = {
		light: { color_schema: "light", candidate: "default", font: "default" },
		dark: { color_schema: "dark", candidate: "default", font: "default" },
	};
	const selectors = {
		light: "light",
		dark: "dark",
		light_land: "light",
		dark_land: "dark",
		keyboards: ["default", "english", "number", "symbols"],
	};
	return {
		style: { default: selectors, hmos: { ...selectors } },
		preset_styles: { default: styles.light, ...styles },
		preset_candidates: { __include: publicInclude("preset_candidates") },
		preset_fonts: { __include: publicInclude("preset_fonts") },
		preset_color_schemes: colors,
		preset_keys: presetKeys,
		preset_keyboards: boards,
	};
}

type ThemeFiles = Record<string, Uint8Array>;

function pack(files: ThemeFiles, level: 0 | 6) {
	const entries: Zippable = Object.fromEntries(
		Object.entries(files).map(([name, bytes]) => [
			name,
			[bytes, { mtime: new Date(2000, 0, 1) }],
		]),
	);
	return zipSync(entries, { level });
}
export function validateChaoyueTheme(
	files: ThemeFiles,
	id: string,
): ChaoyueTheme {
	if (!/^snow_[a-z0-9_]+$/.test(id)) throw new Error(`无效超越主题标识：${id}`);
	const required = (name: string) => {
		const data = files[`${id}/${name}`];
		if (!data?.length) throw new Error(`超越主题缺少 ${id}/${name}`);
		return data;
	};
	const info = load(new TextDecoder().decode(required("info.yaml"))) as {
		name?: string;
		version?: string;
	};
	if (!info.name || !info.version)
		throw new Error("主题注册文件缺少名称或版本");
	const theme = load(
		new TextDecoder().decode(required("theme.yaml")),
	) as ChaoyueTheme;
	for (const [section, include] of [
		["preset_fonts", theme.preset_fonts],
		["preset_candidates", theme.preset_candidates],
	] as const)
		if (include.__include !== publicInclude(section))
			throw new Error(`主题引用了非平台公共资源：${section}`);
	for (const styles of Object.values(theme.style)) {
		for (const name of styles.keyboards as string[])
			if (!theme.preset_keyboards[name]) throw new Error(`未定义键盘：${name}`);
		for (const key of ["light", "dark", "light_land", "dark_land"])
			if (!theme.preset_styles[styles[key] as string])
				throw new Error(`未定义样式：${styles[key]}`);
	}
	for (const action of Object.values(theme.preset_keys)) {
		if (
			action.select &&
			!action.select.startsWith("_") &&
			!theme.preset_keyboards[action.select]
		)
			throw new Error(`未定义跳转目标：${action.select}`);
		if (
			["FUNCTION", "SWITCH_CHARSET", "SETTINGS", "BACK"].includes(
				action.send ?? "",
			)
		)
			throw new Error(`误用了其他前端的动作：${action.send}`);
	}
	for (const [id, board] of Object.entries(theme.preset_keyboards)) {
		if (board.name !== id) throw new Error(`键盘名称与跳转标识不一致：${id}`);
		let rowWidth = 0;
		for (const key of board.keys) {
			if (!Number.isFinite(key.width) || key.width <= 0 || key.width > 100)
				throw new Error("键宽非法");
			rowWidth += key.width;
			if (rowWidth > 100.00001)
				throw new Error(`按键行超出屏幕：${board.name}`);
			if (Math.abs(rowWidth - 100) < 0.00001) rowWidth = 0;
			for (const action of [
				key.click,
				key.swipe_up,
				key.swipe_down,
				...(key.long_click ?? []),
			])
				if (action && !theme.preset_keys[action])
					throw new Error(`未定义按键动作：${action}`);
		}
		if (rowWidth) throw new Error(`按键行未填满：${board.name}`);
	}
	for (const scheme of Object.values(theme.preset_color_schemes))
		for (const style of Object.values(scheme.specified_name))
			for (const image of [style.key_back_image, style.hilited_key_back_image])
				if (image) {
					if (!image.startsWith("res/") || posix.normalize(image) !== image)
						throw new Error(`图片路径越界：${image}`);
					const data = required(image);
					if (
						data.length < 24 ||
						data[0] !== 137 ||
						new TextDecoder().decode(data.subarray(1, 4)) !== "PNG"
					)
						throw new Error(`图片不是 PNG：${image}`);
				}
	return theme;
}

const escapeXml = (value: string) =>
	value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
const cssColor = (value: number) =>
	`#${(value >>> 0).toString(16).padStart(8, "0").slice(2)}`;

function themeYaml(theme: ChaoyueTheme): string {
	// 保留官方主题的 0x 色值形式，避免被前端当作十进制颜色文本。
	return dump(theme, { noRefs: true, lineWidth: -1 }).replace(
		/^(\s*\w+_color: )(\d+)$/gm,
		(_line, prefix: string, value: string) =>
			`${prefix}0x${Number(value).toString(16).padStart(8, "0")}`,
	);
}

// 由原生主题对象生成设计预览；预览不作为超越应用已经真机验收的证明。
export function renderChaoyuePreview(
	theme: ChaoyueTheme,
	files: ThemeFiles,
	id: string,
	mode: "light" | "dark",
	boardId = "default",
): Uint8Array {
	const board = theme.preset_keyboards[boardId],
		colors = theme.preset_color_schemes[mode];
	const width = 1080,
		scale = 3,
		rowHeight = board.height * scale;
	let x = 0,
		y = 80,
		maxY = y,
		body = "";
	const labels: Record<string, string> = {
		default: "中文",
		english: "ABC",
		number: "数字",
		symbols: "符号",
		editor: "编辑",
		keymaps: "键位图",
		...Object.fromEntries(
			keymapSchemes.map(([schema, name]) => [
				`keymap_${schema}`,
				`冰雪${name}键位图`,
			]),
		),
	};
	const info = load(new TextDecoder().decode(files[`${id}/info.yaml`])) as {
		name: string;
	};
	const title = `${info.name} · ${labels[boardId] ?? "键盘"}`;
	for (const key of board.keys) {
		const w = (width * key.width) / 100,
			h = (key.height ?? board.height) * scale;
		const style = colors.specified_name[key.name] ?? colors;
		body += `<rect x="${x + 3}" y="${y + 3}" width="${w - 6}" height="${h - 6}" rx="9" fill="${cssColor(style.key_back_color)}"/>`;
		if (style.key_back_image) {
			const data = files[`${id}/${style.key_back_image}`];
			body += `<image x="${x + 3}" y="${y + 3}" width="${w - 6}" height="${h - 6}" preserveAspectRatio="xMidYMid meet" href="data:image/png;base64,${Buffer.from(data).toString("base64")}"/>`;
		} else if (style.key_text_color !== 0) {
			const action = theme.preset_keys[key.click];
			body += `<text x="${x + w / 2}" y="${y + h / 2 + 12}" fill="${cssColor(style.key_text_color)}" font-size="${key.height ? 30 : 40}" text-anchor="middle">${escapeXml(key.label ?? action.label)}</text>`;
			for (const [target, offset, size] of [
				[key.swipe_up, 31, 23],
				[key.swipe_down, h - 15, 20],
			] as const)
				if (target)
					body += `<text x="${x + w - 12}" y="${y + offset}" fill="${cssColor(style.key_upper_text_color)}" font-size="${size}" text-anchor="end">${escapeXml(theme.preset_keys[target].label)}</text>`;
		}
		maxY = Math.max(maxY, y + h);
		x += w;
		if (Math.abs(x - width) < 0.001) {
			x = 0;
			y += h || rowHeight;
		}
	}
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${maxY + 8}"><rect width="100%" height="100%" fill="${cssColor(colors.keyboard_back_color)}"/><g font-family="Microsoft YaHei, Noto Sans CJK SC, sans-serif"><text x="24" y="52" font-size="30" fill="${cssColor(colors.key_text_color)}">${escapeXml(title)} · ${mode === "light" ? "亮色" : "暗色"}</text>${body}</g></svg>`;
	return new Resvg(svg).render().asPng();
}

export function generateChaoyueSkin(
	prefix: string,
	id: string,
	name: string,
	keyboards: KeyboardCollection,
) {
	if (!/^snow_[a-z0-9_]+$/.test(id)) throw new Error(`无效超越主题标识：${id}`);
	const theme = makeChaoyueTheme(keyboards);
	const files: ThemeFiles = {};
	const put = (name: string, content: string | Uint8Array) => {
		files[`${id}/${name}`] =
			typeof content === "string" ? strToU8(content) : content;
	};
	const images = new Set(
		Object.values(keyboards).flatMap((config) =>
			config.keyInfos.flatMap((row) =>
				row.flatMap((key) => (key.image ? [key.image] : [])),
			),
		),
	);
	for (const image of images) {
		if (!/^[a-z0-9_]+$/.test(image))
			throw new Error(`无效超越图片标识：${image}`);
		if (image.startsWith("cover_"))
			for (const mode of ["light", "dark"])
				put(
					`res/${image}_${mode}.png`,
					readFileSync(
						rootPath(
							"scripts/data/keymap-covers",
							mode,
							`${image.slice(6)}.png`,
						),
					),
				);
		else
			put(
				`res/${image}.png`,
				readFileSync(rootPath("lua/snow/keymaps", `${image}.png`)),
			);
	}
	put("theme.yaml", themeYaml(theme));
	put(
		"info.yaml",
		dump(
			{
				name,
				author: "谭淞宸；ChenZhu-Xie",
				version: VERSION,
				description: "冰雪拼音鸿蒙超越主题，含九宫格及九张键位图",
				preview: "res/demo-light.png",
				url: "https://github.com/ChenZhu-Xie/rime-snow-pinyin",
			},
			{ lineWidth: -1 },
		),
	);
	for (const mode of ["light", "dark"] as const)
		put(`res/demo-${mode}.png`, renderChaoyuePreview(theme, files, id, mode));
	mkdirSync(prefix, { recursive: true });
	for (const [name, bytes] of Object.entries(files)) {
		const path = join(prefix, name);
		mkdirSync(join(path, ".."), { recursive: true });
		writeFileSync(path, bytes);
	}
	const archive = pack(files, 6);
	validateChaoyueTheme(unzipSync(archive), id);
	writeFileSync(join(prefix, `${id}.zip`), archive);
	return { id, files, theme, archive };
}

export function writeChaoyueBundle(
	prefix: string,
	skins: ReturnType<typeof generateChaoyueSkin>[],
) {
	const archives: ThemeFiles = {};
	for (const skin of skins) {
		if (archives[`${skin.id}.zip`]) throw new Error(`重复主题：${skin.id}`);
		validateChaoyueTheme(unzipSync(skin.archive), skin.id);
		archives[`${skin.id}.zip`] = skin.archive;
	}
	if (!skins.length) throw new Error("超越皮肤合集不能为空");
	archives["使用说明.txt"] = strToU8(
		"冰雪拼音 · 鸿蒙超越皮肤合集\n\n解压本合集，选择其中一份 snow_*.zip，在超越输入法的「主题」导入入口安装并选择该主题。请按所用输入方案选择合适的布局；无刻版仅隐藏键面文字。方案需另行安装 snow-pinyin-chaoyue.zip，本合集不包含方案或词典。\n\n底部「键位图」进入九宫格；点击卡片查看单图，点击大图回到九宫格，下滑依次查看大写键详情页、返回完整图，上滑或点「中文」回到主键盘。各款均带亮暗配色、九宫格、九张完整键位图和七张大写键详情图。\n\n静态检查已覆盖七款主题的 ZIP 结构、引用、图片、导航及 Rime 按键动作；实际主题导入、图片显示、上下滑动、大小写、标点顶屏及亮暗切换仍需在鸿蒙超越真机确认。\n",
	);
	const archive = pack(archives, 0);
	const path = join(prefix, "snow-pinyin-skins-chaoyue.zip");
	writeFileSync(path, archive);
	const first = skins[0];
	for (const [file, board] of [
		["keymaps-preview.png", "keymaps"],
		["keymap-preview.png", "keymap_snow_sipin"],
	]) {
		writeFileSync(
			join(prefix, file),
			renderChaoyuePreview(first.theme, first.files, first.id, "light", board),
		);
	}
	const cards = skins
		.map((skin) => {
			const name = (
				load(new TextDecoder().decode(skin.files[`${skin.id}/info.yaml`])) as {
					name: string;
				}
			).name;
			return `<section><h2>${escapeXml(name)}</h2><a href="${skin.id}.zip">下载此主题</a><div class="pair"><img src="${skin.id}/res/demo-light.png" alt="${escapeXml(name)}亮色"><img src="${skin.id}/res/demo-dark.png" alt="${escapeXml(name)}暗色"></div></section>`;
		})
		.join("");
	writeFileSync(
		join(prefix, "preview.html"),
		`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>冰雪拼音 · 鸿蒙超越皮肤预览</title><style>body{font:16px system-ui;margin:24px auto;max-width:1150px;padding:0 16px;background:#f4f5f7;color:#263345}h1{font-size:26px}section{background:white;border-radius:16px;padding:16px;margin:20px 0}.pair{display:flex;gap:12px;flex-wrap:wrap}.pair img{width:calc(50% - 6px);height:auto;object-fit:contain;align-self:start}img{max-width:100%}a{color:#225aa0}@media(max-width:650px){.pair img{width:100%}}</style><h1>冰雪拼音 · 鸿蒙超越皮肤</h1><p>七款布局，亮暗配色，每款均含九宫格和九张键位图。此页为生成配置的设计预览，实际显示与交互仍需超越真机验收。</p><p><a href="snow-pinyin-skins-chaoyue.zip">下载全部主题</a></p><section><h2>九宫格与单图页</h2><div class="pair"><img src="keymaps-preview.png" alt="键位图九宫格"><img src="keymap-preview.png" alt="冰雪四拼键位图"></div></section>${cards}</html>`,
		"utf8",
	);
	return { path, archive };
}
