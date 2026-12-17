import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	schemaSetting,
	shortcutGroups,
	shortcutSchemas,
	type ShortcutGroup,
} from "./lib/desktop-shortcuts";
import { ROOT } from "./lib/paths";

const escape = (text: string) =>
	text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
// 按中英文显示宽度换行，不依赖各平台字体的测量差异。
function lines(text: string, limit: number): string[] {
	const result = [""];
	let width = 0;
	for (const char of text.match(/[A-Za-z][A-Za-z0-9+]*|./gu) ?? []) {
		const step = [...char].reduce(
			(sum, unit) => sum + (/[\u0000-\u007f]/u.test(unit) ? 0.57 : 1),
			0,
		);
		if (width + step > limit) {
			result.push("");
			width = 0;
		}
		result[result.length - 1] += char;
		width += step;
	}
	return result;
}

export function shortcutSvg(schema: string): string {
	const width = 1800;
	const cardWidth = (width - 80) / 3;
	const actionX = 225;
	const name = schemaSetting(`${schema}.schema.yaml`, "schema/name") as string;
	const groups = shortcutGroups(schema);
	const parts: string[] = [];
	const text = (
		x: number,
		y: number,
		value: string,
		size = 16,
		color = "#343d46",
		weight = "normal",
	) => {
		parts.push(
			`<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${weight}">${escape(value)}</text>`,
		);
	};
	const card = (group: ShortcutGroup, x: number, y: number): number => {
		const content: string[] = [];
		const start = parts.length;
		text(x + 16, y + 28, group.title, 19, "#46675e", "bold");
		let offset = 46;
		for (const [index, row] of group.rows.entries()) {
			const keys = lines(row.keys, 11);
			const actions = lines(
				row.action,
				Math.floor((cardWidth - actionX - 18) / 16),
			);
			const conditions = row.condition
				? lines(row.condition, Math.floor((cardWidth - actionX - 18) / 13))
				: [];
			const height =
				Math.max(keys.length, actions.length) * 22 +
				(conditions.length ? conditions.length * 16 + 3 : 0) +
				12;
			parts.push(
				`<rect x="${x + 8}" y="${y + offset}" width="${cardWidth - 16}" height="${height}" rx="5" fill="${index % 2 ? "#f9f8f5" : "#eeefeb"}"/>`,
			);
			keys.forEach((line, i) =>
				text(x + 18, y + offset + 23 + i * 22, line, 16, "#755437", "600"),
			);
			actions.forEach((line, i) =>
				text(x + actionX, y + offset + 23 + i * 22, line),
			);
			conditions.forEach((line, i) =>
				text(
					x + actionX,
					y + offset + Math.max(keys.length, actions.length) * 22 + 23 + i * 16,
					line,
					13,
					"#737d84",
				),
			);
			offset += height;
		}
		content.push(...parts.splice(start));
		parts.push(
			`<g aria-label="${escape(group.title)}"><rect x="${x}" y="${y}" width="${cardWidth}" height="${offset + 10}" rx="10" fill="#ffffff" stroke="#d8dfd8"/>`,
			...content,
			"</g>",
		);
		return y + offset + 26;
	};
	const columns = [
		[groups[0], groups[5]],
		[groups[1], groups[4]],
		[groups[3], groups[2]],
	];
	const bottoms = columns.map((column, index) =>
		column.reduce(
			(y, group) => card(group, 24 + index * (cardWidth + 16), y),
			104,
		),
	);
	let bottom = Math.max(...bottoms);

	const height = bottom + 51;
	const title = `${name} · 快捷键`;
	text(28, 40, title, 27, "#343d46", "bold");
	text(
		28,
		73,
		"中文模式可随时查看 · 分组列出本方案默认功能 · 灰字为使用条件",
		16,
		"#68766f",
	);
	text(
		28,
		height - 36,
		"再次按唤起键隐藏 · 浮窗获得焦点后 Esc / 右键关闭 · 左键拖动 · 滚轮缩放",
		14,
		"#68766f",
	);
	text(
		28,
		height - 14,
		"macOS 的 Ctrl 指 Control（⌃）；本表为仓库默认值，用户自定义绑定以实际配置为准。",
		14,
		"#68766f",
	);
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title"><title id="title">${escape(title)}</title><rect width="${width}" height="${height}" rx="14" fill="#f5f2ec"/><g font-family="Microsoft YaHei, PingFang SC, Noto Sans CJK SC, WenQuanYi Micro Hei, sans-serif">${parts.join("\n")}</g></svg>\n`;
}

if (import.meta.main) {
	const directory = join(ROOT, "lua/snow/shortcuts");
	const check = process.argv.includes("--check");
	if (!check) mkdirSync(directory, { recursive: true });
	for (const schema of shortcutSchemas) {
		const path = join(directory, `${schema}.svg`);
		const svg = shortcutSvg(schema);
		if (check) {
			if (!existsSync(path) || readFileSync(path, "utf8") !== svg)
				throw new Error(`快捷键表已过期：${path}`);
		} else writeFileSync(path, svg);
	}
	console.log(
		`${shortcutSchemas.length} 份桌面快捷键表${check ? "均为最新" : "已生成"}。`,
	);
}
