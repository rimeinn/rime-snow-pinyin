import { uppercaseDetailPages } from "../lib/keymap-uppercase";
import type { KeyboardCollection } from "./types";

const keymapRows = [
	[
		["snow_sipin", "四拼"],
		["snow_liandao", "莲道"],
		["snow_huandao", "鹮道"],
	],
	[
		["snow_jiandao", "键道"],
		["snow_landao", "兰道"],
		["snow_hedao", "鹤道"],
	],
	[
		["snow_sanpin", "三拼"],
		["snow_lanpin", "兰拼"],
		["snow_hepin", "鹤拼"],
	],
] as const;

export const keymapSchemes = keymapRows.flat();

export function withKeymaps(keyboards: KeyboardCollection): KeyboardCollection {
	const pages = keymapSchemes.flatMap(([id]) =>
		[id, ...uppercaseDetailPages(id).map((page) => page.image)].map(
			(image, index, images) => ({
				image,
				next:
					images.length > 1 ? images[(index + 1) % images.length] : undefined,
			}),
		),
	);

	return {
		...keyboards,
		keymaps: {
			colorful: false,
			label: true,
			keyInfos: keymapRows.map((row) =>
				row.map(([id, name]) => ({
					action: `!keymap_${id}`,
					label: name,
					image: `cover_${id}`,
					width: "1/3",
				})),
			),
		},
		...Object.fromEntries(
			pages.map(({ image: id, next }) => [
				`keymap_${id}`,
				{
					colorful: false,
					label: false,
					keyInfos: [
						[
							{
								action: "#空操作",
								name: `${id}_image`,
								image: id,
								up: "!pinyin",
								...(next
									? { down: `!keymap_${next}`, downLabel: "大写键" }
									: {}),
								hold: "#空操作",
							},
						],
					],
				},
			]),
		),
	};
}
