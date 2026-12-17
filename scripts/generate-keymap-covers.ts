import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { encodeQuantizedPng } from "./lib/png";

export type CoverFrame = "classic" | "plain" | "toned";
export type CoverBorderStyle = "double" | "solid" | "dashed";
export type CoverFamily = "sipin" | "dao" | "pin";
export type CoverBorderKey =
	| "sipin"
	| "classic"
	| "lan"
	| "he"
	| "liandao"
	| "huandao";

export interface CoverSpec {
	id: string;
	label: string;
	family: CoverFamily;
	frame: CoverFrame;
	borderStyle: CoverBorderStyle;
	borderKey: CoverBorderKey;
	toned: boolean;
	badge: string;
	tagPrefix: string;
	tagBase: string;
	seal: "形" | "调";
}

export const KEYMAP_COVERS: readonly CoverSpec[] = [
	{
		id: "snow_sipin",
		label: "四拼",
		family: "sipin",
		frame: "classic",
		borderStyle: "double",
		borderKey: "sipin",
		toned: false,
		badge: "21×5",
		tagPrefix: "经典",
		tagBase: "四拼",
		seal: "调",
	},
	{
		id: "snow_liandao",
		label: "莲道",
		family: "dao",
		frame: "toned",
		borderStyle: "dashed",
		borderKey: "liandao",
		toned: true,
		badge: "21×21·调",
		tagPrefix: "带调",
		tagBase: "兰道",
		seal: "形",
	},
	{
		id: "snow_huandao",
		label: "鹮道",
		family: "dao",
		frame: "toned",
		borderStyle: "dashed",
		borderKey: "huandao",
		toned: true,
		badge: "21×26·调",
		tagPrefix: "带调",
		tagBase: "鹤道",
		seal: "形",
	},
	{
		id: "snow_jiandao",
		label: "键道",
		family: "dao",
		frame: "classic",
		borderStyle: "double",
		borderKey: "classic",
		toned: false,
		badge: "21×21",
		tagPrefix: "经典",
		tagBase: "键道",
		seal: "形",
	},
	{
		id: "snow_landao",
		label: "兰道",
		family: "dao",
		frame: "plain",
		borderStyle: "solid",
		borderKey: "lan",
		toned: false,
		badge: "21×21",
		tagPrefix: "零飞",
		tagBase: "键道",
		seal: "形",
	},
	{
		id: "snow_hedao",
		label: "鹤道",
		family: "dao",
		frame: "plain",
		borderStyle: "solid",
		borderKey: "he",
		toned: false,
		badge: "21×26",
		tagPrefix: "无重",
		tagBase: "兰道",
		seal: "形",
	},
	{
		id: "snow_sanpin",
		label: "三拼",
		family: "pin",
		frame: "classic",
		borderStyle: "double",
		borderKey: "classic",
		toned: false,
		badge: "21×21",
		tagPrefix: "经典",
		tagBase: "三拼",
		seal: "调",
	},
	{
		id: "snow_lanpin",
		label: "兰拼",
		family: "pin",
		frame: "plain",
		borderStyle: "solid",
		borderKey: "lan",
		toned: false,
		badge: "21×21",
		tagPrefix: "零飞",
		tagBase: "三拼",
		seal: "调",
	},
	{
		id: "snow_hepin",
		label: "鹤拼",
		family: "pin",
		frame: "plain",
		borderStyle: "solid",
		borderKey: "he",
		toned: false,
		badge: "21×26",
		tagPrefix: "无重",
		tagBase: "兰拼",
		seal: "调",
	},
];

interface BorderPalette {
	main: string;
	hi: string;
	lo: string;
	badgeBg: string;
}

const DARK_BORDERS: Record<CoverBorderKey, BorderPalette> = {
	sipin: {
		main: "#86a2c6",
		hi: "#c4d6ec",
		lo: "#3e4e68",
		badgeBg: "#4c6280",
	},
	classic: {
		main: "#c2aa7e",
		hi: "#eadab8",
		lo: "#665636",
		badgeBg: "#766242",
	},
	lan: {
		main: "#7cb0a4",
		hi: "#b8dcd4",
		lo: "#385c54",
		badgeBg: "#426c64",
	},
	he: {
		main: "#d49e76",
		hi: "#f2ceb2",
		lo: "#764c30",
		badgeBg: "#926042",
	},
	liandao: {
		main: "#ce9ab2",
		hi: "#eeccdc",
		lo: "#70485c",
		badgeBg: "#86566c",
	},
	huandao: {
		main: "#d68a84",
		hi: "#f4c2bc",
		lo: "#763c38",
		badgeBg: "#944e4a",
	},
};

const LIGHT_BORDERS: Record<CoverBorderKey, BorderPalette> = {
	sipin: {
		main: "#6680a4",
		hi: "#b8cae2",
		lo: "#384862",
		badgeBg: "#4c6280",
	},
	classic: {
		main: "#9a845c",
		hi: "#dcccaa",
		lo: "#5c4c2e",
		badgeBg: "#766242",
	},
	lan: {
		main: "#5a8e84",
		hi: "#acd0c8",
		lo: "#30544c",
		badgeBg: "#426c64",
	},
	he: {
		main: "#b67e58",
		hi: "#e8c2a6",
		lo: "#70462a",
		badgeBg: "#926042",
	},
	liandao: {
		main: "#a8728c",
		hi: "#e2bcce",
		lo: "#663e52",
		badgeBg: "#86566c",
	},
	huandao: {
		main: "#b66862",
		hi: "#eab2ac",
		lo: "#703632",
		badgeBg: "#944e4a",
	},
};

const DARK_CHAR_COLORS: Record<string, string> = {
	键: "#dcc28a",
	三: "#98b8dc",
	四: "#98b8dc",
	兰: "#bcb0de",
	鹤: "#e2ac86",
	莲: "#e0a2be",
	鹮: "#e2928c",
	道: "#8ac6b8",
	拼: "#da9ab0",
};

const LIGHT_CHAR_COLORS: Record<string, string> = {
	键: "#866636",
	三: "#486892",
	四: "#486892",
	兰: "#685892",
	鹤: "#a46440",
	莲: "#9c5676",
	鹮: "#a64c48",
	道: "#387266",
	拼: "#8e4a60",
};

const FONT_FAMILY = "Microsoft YaHei UI, Noto Sans CJK SC, sans-serif";

function escapeXml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

function roundedPath(
	x: number,
	y: number,
	w: number,
	h: number,
	r: number,
): string {
	const rr = Math.max(1, r);
	return [
		`M ${x + rr} ${y}`,
		`H ${x + w - rr}`,
		`A ${rr} ${rr} 0 0 1 ${x + w} ${y + rr}`,
		`V ${y + h - rr}`,
		`A ${rr} ${rr} 0 0 1 ${x + w - rr} ${y + h}`,
		`H ${x + rr}`,
		`A ${rr} ${rr} 0 0 1 ${x} ${y + h - rr}`,
		`V ${y + rr}`,
		`A ${rr} ${rr} 0 0 1 ${x + rr} ${y}`,
		"Z",
	].join(" ");
}

function chamferPath(
	x: number,
	y: number,
	w: number,
	h: number,
	c: number,
): string {
	const cc = Math.max(2, c);
	return [
		`M ${x + cc} ${y}`,
		`L ${x + w - cc} ${y}`,
		`L ${x + w} ${y + cc}`,
		`L ${x + w} ${y + h - cc}`,
		`L ${x + w - cc} ${y + h}`,
		`L ${x + cc} ${y + h}`,
		`L ${x} ${y + h - cc}`,
		`L ${x} ${y + cc}`,
		"Z",
	].join(" ");
}

function leafPath(
	x: number,
	y: number,
	w: number,
	h: number,
	rBig: number,
	rSmall: number,
): string {
	const rb = Math.max(4, rBig);
	const rs = Math.max(2, rSmall);
	return [
		`M ${x + rb} ${y}`,
		`H ${x + w - rs}`,
		`A ${rs} ${rs} 0 0 1 ${x + w} ${y + rs}`,
		`V ${y + h - rb}`,
		`A ${rb} ${rb} 0 0 1 ${x + w - rb} ${y + h}`,
		`H ${x + rs}`,
		`A ${rs} ${rs} 0 0 1 ${x} ${y + h - rs}`,
		`V ${y + rb}`,
		`A ${rb} ${rb} 0 0 1 ${x + rb} ${y}`,
		"Z",
	].join(" ");
}

function cardShapePath(
	frame: CoverFrame,
	x: number,
	y: number,
	w: number,
	h: number,
	inset: number,
): string {
	const ix = x + inset;
	const iy = y + inset;
	const iw = w - 2 * inset;
	const ih = h - 2 * inset;
	if (frame === "classic") {
		return chamferPath(ix, iy, iw, ih, Math.max(4, 22 - inset * 0.65));
	}
	if (frame === "toned") {
		return leafPath(
			ix,
			iy,
			iw,
			ih,
			Math.max(8, 36 - inset),
			Math.max(3, 7 - inset * 0.5),
		);
	}
	return roundedPath(ix, iy, iw, ih, Math.max(4, 18 - inset));
}

function coloredCharSpans(
	text: string,
	dark: boolean,
	colored: boolean,
): string {
	const palette = dark ? DARK_CHAR_COLORS : LIGHT_CHAR_COLORS;
	const fallback = dark ? "#d8dae0" : "#585c64";
	return [...text]
		.map((ch) => {
			const fill = colored ? (palette[ch] ?? fallback) : fallback;
			return `<tspan fill="${fill}">${escapeXml(ch)}</tspan>`;
		})
		.join("");
}

export function renderCoverSvg(
	spec: CoverSpec,
	artworkDataUri: string,
	dark: boolean,
): string {
	const canvasW = 444;
	const canvasH = 260;
	const x = 4;
	const y = 2;
	const w = 436;
	const h = 244;
	const bezel = 6.5;
	const pal = (dark ? DARK_BORDERS : LIGHT_BORDERS)[spec.borderKey];
	const isClassic = spec.frame === "classic";
	const isToned = spec.frame === "toned";

	const outerD = cardShapePath(spec.frame, x, y, w, h, 0);
	const extrudeD = cardShapePath(spec.frame, x, y + 5, w, h, 0);
	const wellD = cardShapePath(spec.frame, x, y, w, h, bezel);
	const inShadowD = cardShapePath(spec.frame, x + 1.5, y + 1.8, w, h, bezel);

	const shadowLayers = [5, 4, 3, 2, 1]
		.map((step) => {
			const opacity = ((dark ? 0.16 : 0.085) * (6 - step)) / 5;
			const d = cardShapePath(
				spec.frame,
				x + step * 0.35,
				y + 3 + step * 1.35,
				w,
				h,
				0,
			);
			return `<path d="${d}" fill="#0a0c10" fill-opacity="${opacity.toFixed(3)}"/>`;
		})
		.join("");

	const bandTint = dark
		? spec.family === "dao"
			? "#1e2c2a"
			: spec.family === "pin"
				? "#34222a"
				: "#202838"
		: spec.family === "dao"
			? "#e8f0ec"
			: spec.family === "pin"
				? "#f4eaeb"
				: "#e8edf5";
	const bandOpacity = dark ? "0.90" : "0.93";

	const badgeX = isToned ? x + 24 : x + 17;
	const badgeY = y + 15;
	const badgeW = spec.badge.length * 8.6 + 18;
	const badgeH = 24;
	const badgeD = isClassic
		? chamferPath(badgeX, badgeY, badgeW, badgeH, 5)
		: roundedPath(badgeX, badgeY, badgeW, badgeH, badgeH / 2);
	const badgeRim = spec.toned ? "#eedaa8" : "#f6f4f0";
	const badgeRimOpacity = spec.toned ? "0.95" : "0.72";
	const badgeRimW = spec.toned ? "1.8" : "1.1";

	const tagW = 74;
	const tagH = 24;
	const tagX = x + w - tagW - (isClassic ? 19 : 16);
	const tagY = y + 15;
	const tagD = isClassic
		? chamferPath(tagX, tagY, tagW, tagH, 5)
		: roundedPath(tagX, tagY, tagW, tagH, 7);
	const tagBg = dark ? "#22252c" : "#f6f4f0";
	const tagBgOpacity = dark ? "0.86" : "0.92";

	const titleX = x + 20;
	const titleY = y + h - 18;
	const shadowFill = dark ? "#000000" : "#fcfaf6";
	const shadowOpacity = dark ? "0.78" : "0.82";

	const sealSize = 31;
	const sealX = x + w - sealSize - (isToned ? 25 : 19);
	const sealY = y + h - sealSize - 14;
	const sealBg =
		spec.family === "dao"
			? "#488072"
			: spec.family === "pin"
				? "#9e586c"
				: "#5c7a9e";
	const sealShape =
		spec.seal === "形"
			? `<path d="${roundedPath(sealX, sealY, sealSize, sealSize, 5)}" fill="${sealBg}" fill-opacity="0.94" stroke="#f8f6f2" stroke-opacity="0.9" stroke-width="1.5"/>`
			: `<circle cx="${sealX + sealSize / 2}" cy="${sealY + sealSize / 2}" r="${sealSize / 2}" fill="${sealBg}" fill-opacity="0.94" stroke="#f8f6f2" stroke-opacity="0.9" stroke-width="1.5"/>`;

	let borderOverlays = "";
	if (spec.borderStyle === "double") {
		borderOverlays = [
			`<path d="${cardShapePath(spec.frame, x, y, w, h, 1.1)}" fill="none" stroke="${pal.hi}" stroke-width="1.6"/>`,
			`<path d="${cardShapePath(spec.frame, x, y, w, h, 3.2)}" fill="none" stroke="${pal.lo}" stroke-width="1.6"/>`,
			`<path d="${cardShapePath(spec.frame, x, y, w, h, 5.2)}" fill="none" stroke="${pal.hi}" stroke-width="1.5"/>`,
		].join("");
	} else if (spec.borderStyle === "dashed") {
		borderOverlays = [
			`<path d="${cardShapePath(spec.frame, x, y, w, h, 1.0)}" fill="none" stroke="${pal.lo}" stroke-width="1.5"/>`,
			`<path d="${cardShapePath(spec.frame, x, y, w, h, 3.3)}" fill="none" stroke="#f8f2e8" stroke-opacity="0.96" stroke-width="2.4" stroke-dasharray="13 6 3 6" stroke-linecap="round"/>`,
		].join("");
	} else {
		borderOverlays = [
			`<path d="${cardShapePath(spec.frame, x, y, w, h, 3.0)}" fill="none" stroke="${pal.main}" stroke-width="3.2"/>`,
			`<path d="${cardShapePath(spec.frame, x, y, w, h, 1.0)}" fill="none" stroke="${pal.hi}" stroke-width="1.4"/>`,
			`<path d="${cardShapePath(spec.frame, x, y, w, h, 5.6)}" fill="none" stroke="${pal.lo}" stroke-width="1.2"/>`,
		].join("");
	}

	const uid = `${spec.id}-${dark ? "dark" : "light"}`;
	const tagSpans =
		coloredCharSpans(spec.tagPrefix, dark, false) +
		coloredCharSpans(spec.tagBase, dark, true);
	const titleSpans = coloredCharSpans(spec.label, dark, true);

	return `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasW}" height="${canvasH}" viewBox="0 0 ${canvasW} ${canvasH}">
<defs>
  <linearGradient id="bezel-${uid}" x1="0%" y1="0%" x2="35%" y2="100%">
    <stop offset="0%" stop-color="${pal.hi}"/>
    <stop offset="50%" stop-color="${pal.main}"/>
    <stop offset="100%" stop-color="${pal.lo}"/>
  </linearGradient>
  <linearGradient id="band-${uid}" x1="0%" y1="0%" x2="0%" y2="100%">
    <stop offset="0%" stop-color="${bandTint}" stop-opacity="0"/>
    <stop offset="100%" stop-color="${bandTint}" stop-opacity="${bandOpacity}"/>
  </linearGradient>
  <clipPath id="well-${uid}"><path d="${wellD}"/></clipPath>
</defs>
${shadowLayers}
<path d="${extrudeD}" fill="${pal.lo}"/>
<path d="${outerD}" fill="url(#bezel-${uid})"/>
<g clip-path="url(#well-${uid})">
  <image href="${artworkDataUri}" x="${x + bezel - 1}" y="${y + bezel - 1}" width="${w - 2 * bezel + 2}" height="${h - 2 * bezel + 2}" preserveAspectRatio="xMidYMid slice"/>
  ${dark ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#101218" fill-opacity="0.10"/>` : ""}
  <path d="${inShadowD}" fill="none" stroke="#101216" stroke-opacity="0.45" stroke-width="3"/>
  <rect x="${x}" y="${y + h - 86}" width="${w}" height="88" fill="url(#band-${uid})"/>
  <path d="${badgeD}" fill="${pal.badgeBg}" fill-opacity="0.86" stroke="${badgeRim}" stroke-opacity="${badgeRimOpacity}" stroke-width="${badgeRimW}"/>
  <text x="${badgeX + badgeW / 2}" y="${badgeY + 16.5}" text-anchor="middle" font-family="${FONT_FAMILY}" font-size="12.5" font-weight="700" fill="#faf8f4">${escapeXml(spec.badge)}</text>
  <path d="${tagD}" fill="${tagBg}" fill-opacity="${tagBgOpacity}" stroke="${pal.main}" stroke-width="1.3"/>
  <text x="${tagX + tagW / 2 + 0.8}" y="${tagY + 17.2}" text-anchor="middle" font-family="${FONT_FAMILY}" font-size="13" font-weight="700" letter-spacing="1" fill="${shadowFill}" fill-opacity="${shadowOpacity}">${escapeXml(spec.tagPrefix + spec.tagBase)}</text>
  <text x="${tagX + tagW / 2}" y="${tagY + 16.4}" text-anchor="middle" font-family="${FONT_FAMILY}" font-size="13" font-weight="700" letter-spacing="1">${tagSpans}</text>
  <text x="${titleX + 1.4}" y="${titleY + 1.4}" font-family="${FONT_FAMILY}" font-size="31" font-weight="800" letter-spacing="2" fill="${shadowFill}" fill-opacity="${shadowOpacity}">${escapeXml(spec.label)}</text>
  <text x="${titleX}" y="${titleY}" font-family="${FONT_FAMILY}" font-size="31" font-weight="800" letter-spacing="2">${titleSpans}</text>
  ${sealShape}
  <text x="${sealX + sealSize / 2}" y="${sealY + sealSize / 2 + 5.8}" text-anchor="middle" font-family="${FONT_FAMILY}" font-size="16" font-weight="700" fill="#faf8f4">${escapeXml(spec.seal)}</text>
</g>
${borderOverlays}
</svg>`;
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const coversRoot = join(root, "scripts", "data", "keymap-covers");

function main() {
	const check = process.argv.includes("--check");
	let changed = 0;
	for (const spec of KEYMAP_COVERS) {
		const rawPath = join(coversRoot, "raw", `${spec.id}.jpg`);
		if (!existsSync(rawPath)) {
			throw new Error(`缺少封面原画：${rawPath}`);
		}
		const artworkDataUri = `data:image/jpeg;base64,${readFileSync(rawPath).toString("base64")}`;
		for (const dark of [false, true]) {
			const mode = dark ? "dark" : "light";
			const outPath = join(coversRoot, mode, `${spec.id}.png`);
			if (check) {
				if (!existsSync(outPath)) {
					throw new Error(`缺少封面产物：${outPath}`);
				}
				const png = readFileSync(outPath);
				const header = [...png.subarray(0, 8)];
				if (header.join(",") !== "137,80,78,71,13,10,26,10") {
					throw new Error(`封面产物不是有效 PNG：${outPath}`);
				}
				const width = png.readUInt32BE(16);
				const height = png.readUInt32BE(20);
				if (width !== 444 || height !== 260) {
					throw new Error(
						`封面尺寸异常：${outPath} 为 ${width}x${height}，应为 444x260`,
					);
				}
				if (png[25] !== 3) {
					throw new Error(
						`封面产物未采用 256 色索引 PNG-8 压缩：${outPath}（colorType=${png[25]}）`,
					);
				}
				continue;
			}
			const svg = renderCoverSvg(spec, artworkDataUri, dark);
			const png = encodeQuantizedPng(
				new Resvg(svg, { fitTo: { mode: "width", value: 444 } }).render(),
			);
			mkdirSync(dirname(outPath), { recursive: true });
			writeFileSync(outPath, png);
			changed++;
		}
	}
	if (check) {
		console.log(`已校验 ${KEYMAP_COVERS.length * 2} 份九宫格封面 PNG`);
	} else {
		console.log(`已生成 ${changed} 份九宫格封面 PNG 到 ${coversRoot}`);
	}
}

if (import.meta.main) main();
