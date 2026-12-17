import { uppercaseSections } from "./desktop-uppercase";
import { schemaSetting } from "./desktop-shortcuts";

export const escapeXml = (text: string) =>
	text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");

// 按显示宽度换行；桌面 SVG 与移动详情页共用同一份字桶、略码数据。
export function textLines(text: string, limit: number): string[] {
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
const escape = escapeXml;
const lines = textLines;

export function keymapUppercase(schema: string, width: number, top: number) {
	const parts: string[] = [];
	let bottom = top;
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
	for (const section of uppercaseSections(schema)) {
		const start = parts.length;
		const x = 24;
		const y = bottom;
		const innerWidth = width - 48;
		const labelWidth = 82;
		const cellWidth = section.keys.length
			? (innerWidth - labelWidth - 16) / section.keys.length
			: 0;
		const fontSize = 14;
		text(x + 16, y + 28, section.title, 20, "#3f5965", "bold");
		let offset = 42;
		if (section.keys.length) {
			parts.push(
				`<rect x="${x + 8}" y="${y + offset}" width="${innerWidth - 16}" height="30" rx="4" fill="#dce7ed"/>`,
			);
			text(x + 20, y + offset + 21, "大写键", 14, "#4d6572", "bold");
			section.keys.forEach((key, i) =>
				text(
					x + labelWidth + i * cellWidth + 10,
					y + offset + 22,
					key,
					20,
					"#755437",
					"bold",
				),
			);
			offset += 30;
			for (const row of section.rows) {
				const wrapped = row.values.map((value) =>
					lines(value, (cellWidth - 16) / fontSize),
				);
				const rowHeight =
					Math.max(...wrapped.map((value) => value.length)) * 19 + 12;
				text(x + 20, y + offset + 23, row.label, 14, "#4d6572", "bold");
				wrapped.forEach((value, i) =>
					value.forEach((line, lineIndex) =>
						text(
							x + labelWidth + i * cellWidth + 10,
							y + offset + 23 + lineIndex * 19,
							line,
							fontSize,
						),
					),
				);
				offset += rowHeight;
				parts.push(
					`<path d="M ${x + 8} ${y + offset} H ${x + innerWidth - 8}" stroke="#ccd9df"/>`,
				);
			}
			for (let i = 0; i <= section.keys.length; i++) {
				const divider = x + labelWidth + i * cellWidth;
				parts.push(
					`<path d="M ${divider} ${y + 42} V ${y + offset}" stroke="#ccd9df"/>`,
				);
			}
			offset += 8;
		}
		for (const note of section.notes) {
			for (const line of lines(note, (innerWidth - 32) / 14)) {
				text(x + 16, y + offset + 18, line, 14, "#5a6e77");
				offset += 20;
			}
		}
		const content = parts.splice(start);
		parts.push(
			`<g aria-label="${escape(section.title)}" data-uppercase-kind="${section.kind}"><rect x="${x}" y="${y}" width="${innerWidth}" height="${offset + 12}" rx="10" fill="#eef3f6" stroke="#b7cbd6"/>`,
			...content,
			"</g>",
		);
		bottom += offset + 26;
	}
	return {
		svg: `<g font-family="Microsoft YaHei, PingFang SC, Noto Sans CJK SC, sans-serif">${parts.join("\n")}</g>`,
		bottom,
	};
}

export function uppercaseDetailPages(schema: string) {
	return uppercaseSections(schema)
		.filter((section) => section.keys.length)
		.map((section) => ({
			image: `${schema}_${section.kind}`,
			section,
		}));
}

export function uppercaseDetailSvg(schema: string, kind: string): string {
	const section = uppercaseDetailPages(schema).find(
		(page) => page.section.kind === kind,
	)?.section;
	if (!section) throw new Error(`没有大写详情：${schema}/${kind}`);
	const name = schemaSetting(`${schema}.schema.yaml`, "schema/name");
	const parts: string[] = [];
	const text = (
		x: number,
		y: number,
		value: string,
		size: number,
		fill = "#343d46",
	) =>
		parts.push(
			`<text x="${x}" y="${y}" font-size="${size}" fill="${fill}">${escape(value)}</text>`,
		);
	text(24, 34, `${name} · ${section.title}`, 23);
	const columns = 7,
		cellWidth = 142,
		rowHeight = section.kind === "connectors" ? 156 : 136;
	for (const [index, key] of section.keys.entries()) {
		const x = 24 + (index % columns) * cellWidth,
			y = 54 + Math.floor(index / columns) * rowHeight;
		parts.push(
			`<g data-uppercase-key="${key}"><rect x="${x}" y="${y}" width="${cellWidth - 6}" height="${rowHeight - 8}" rx="8" fill="#eef3f6" stroke="#b7cbd6"/>`,
		);
		text(x + 12, y + 30, key, 28, "#755437");
		let offset = 50;
		for (const row of section.rows) {
			text(x + 10, y + offset, row.label, 13, "#5a6e77");
			offset += 23;
			for (const line of lines(row.values[index], 5.2)) {
				text(x + 10, y + offset, line, 21);
				offset += 23;
			}
			offset += 3;
		}
		parts.push("</g>");
	}
	let y = 54 + Math.ceil(section.keys.length / columns) * rowHeight + 10;
	for (const note of section.notes)
		for (const line of lines(note, 66)) {
			text(24, y + 18, line, 15, "#5a6e77");
			y += 21;
		}
	text(24, y + 28, "下滑查看下一页 · 上滑返回中文键盘", 18, "#46675e");
	const height = Math.max(590, y + 45);
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1040 ${height}"><rect width="1040" height="${height}" rx="14" fill="#f5f2ec"/><g font-family="Microsoft YaHei, PingFang SC, Noto Sans CJK SC, sans-serif">${parts.join("\n")}</g></svg>\n`;
}
