import { jiandao, qpkr, qwerty, qwrt, shufu } from "./layouts";
import type { KeyboardCollection } from "./types";

const general = {
	colorful: false,
	label: true,
	keyInfos: qwerty,
	symbol: true,
};
const sipin = { colorful: true, label: true, keyInfos: qpkr };
const straight = { colorful: true, label: true, keyInfos: qwrt };
const landao = {
	colorful: true,
	label: true,
	keyInfos: jiandao,
	specialCharacters: "avuio",
};
const symbols = { colorful: false, label: true, keyInfos: shufu };

export const skinCatalog: {
	id: string;
	name: string;
	keyboards: KeyboardCollection;
}[] = [
	{
		id: "snow_sipin_color",
		name: "俏皮可爱・七色",
		keyboards: { pinyin: sipin, alphabetic: general },
	},
	{
		id: "snow_sipin_blank",
		name: "俏皮可爱・七色・无刻",
		keyboards: { pinyin: { ...sipin, label: false }, alphabetic: general },
	},
	{
		id: "snow_straight35",
		name: "直列 35 键",
		keyboards: { pinyin: straight, alphabetic: general },
	},
	{
		id: "snow_straight35_blank",
		name: "直列 35 键・无刻",
		keyboards: { pinyin: { ...straight, label: false }, alphabetic: general },
	},
	{
		id: "snow_jiandao35",
		name: "键道 35 键",
		keyboards: {
			pinyin: landao,
			alphabetic: general,
			numeric: symbols,
			symbolic: symbols,
		},
	},
	{
		id: "snow_jiandao35_blank",
		name: "键道 35 键・无刻",
		keyboards: {
			pinyin: { ...landao, label: false },
			alphabetic: general,
			numeric: symbols,
			symbolic: symbols,
		},
	},
	{
		id: "snow_straight45",
		name: "直列 45 键",
		keyboards: { pinyin: { ...general, symbol: false } },
	},
];
