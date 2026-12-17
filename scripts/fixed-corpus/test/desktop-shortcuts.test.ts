import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { Resvg } from "@resvg/resvg-js";
import { shortcutSvg } from "../../generate-desktop-shortcuts";
import {
	schemaSetting,
	shortcutGroups,
	shortcutSchemas,
} from "../../lib/desktop-shortcuts";
import { ROOT } from "../../lib/paths";
import { uppercaseSections } from "../../lib/desktop-uppercase";

const all = (schema: string) =>
	shortcutGroups(schema).flatMap((group) => group.rows);
test("全部十一套方案启用 Ctrl+F，统计在首位，帮助早于并击和编码处理", () => {
	assert.equal(shortcutSchemas.length, 11);
	for (const schema of shortcutSchemas) {
		const file = `${schema}.schema.yaml`;
		assert.equal(schemaSetting(file, "shortcuts/key"), "Control+f", schema);
		assert.equal(
			schemaSetting(file, "menu/alternative_select_keys"),
			"_23890",
			schema,
		);
		const processors = schemaSetting(file, "engine/processors") as string[];
		assert.equal(processors[0], "lua_processor@*snow.statistics*processor");
		const index = processors.indexOf("lua_processor@*snow.keymap*shortcuts");
		assert.equal(
			processors.filter(
				(name) => name === "lua_processor@*snow.keymap*shortcuts",
			).length,
			1,
		);
		assert.ok(index > processors.indexOf("ascii_composer"));
		for (const later of ["chord_composer", "speller", "key_binder"]) {
			if (processors.includes(later))
				assert.ok(index < processors.indexOf(later));
		}
		assert.ok(all(schema).some((row) => row.keys === "Ctrl+F"));
		const bindings = schemaSetting(file, "key_binder/bindings") as {
			accept: string;
		}[];
		assert.ok(
			!bindings.some((binding) => binding.accept === "Control+f"),
			"帮助键不能覆盖现有方案绑定",
		);
	}
});

test("快捷键表按方案真实模块和绑定筛选，不向一拼、清韵展示不适用功能", () => {
	const yipin = all("snow_yipin");
	const processors = schemaSetting(
		"snow_yipin.schema.yaml",
		"engine/processors",
	) as string[];
	assert.ok(
		processors.indexOf("selector") < processors.indexOf("chord_composer"),
	);
	assert.ok(yipin.some((row) => row.keys === "jio 并击"));
	assert.ok(!yipin.some((row) => /打开输入历史|键位图|反查/.test(row.action)));
	assert.ok(yipin.some((row) => row.keys === "2 / 3 / 8 / 9 / 0"));
	assert.ok(!yipin.some((row) => row.keys === "1 / 2 / 3 / 4 / 5 / 6"));
	for (const schema of shortcutSchemas) {
		assert.ok(
			all(schema).some((row) => row.action === "统计：本机／各设备／设备合计"),
			schema,
		);
	}
	const qingyun = all("snow_qingyun");
	assert.ok(
		qingyun.some((row) => row.keys === "`" && row.action === "打开输入历史"),
	);
	assert.ok(qingyun.some((row) => row.keys === "``tj / ``tjf / ``tjh"));
	assert.ok(!qingyun.some((row) => row.keys === "otj / otjf / otjh"));
	assert.ok(!qingyun.some((row) => row.keys === "Ctrl+Shift+4"));
	assert.equal(qingyun.filter((row) => row.keys === "Shift+Tab").length, 1);
	assert.match(
		qingyun.find((row) => row.keys === "Shift+Tab")!.action,
		/临时切换/,
	);
	assert.ok(all("snow_landao").some((row) => row.keys === "Ctrl+S"));
	assert.ok(!all("snow_lanpin").some((row) => row.keys === "Ctrl+S"));
	assert.ok(
		all("snow_hedao").some(
			(row) => row.action === "优先三字词，五字及以上兜底",
		),
	);
	assert.ok(
		all("snow_liandao").some(
			(row) => row.action === "优先五字及以上，二字词兜底",
		),
	);
});

test("三套大写连字横表保留各自的字桶、回退顺序与兜底字", () => {
	const fixtures = {
		snow_hedao: {
			b: "别/不",
			c: "—/从",
			d: "多/地",
			f: "且前非/去",
			g: "该过/过",
			h: "后/后",
			j: "较而/就",
			k: "—/可",
			l: "来/来",
			m: "—/们",
			n: "能/内",
			p: "—/凭",
			q: "中/中",
			r: "—/让",
			s: "—/所",
			t: "他/他",
			v: "时→是/时",
			w: "愿有→要/有",
			x: "除/超",
			y: "外未些先→为/我",
			z: "最/再",
		},
		snow_hepin: {
			b: "便别/不",
			c: "—/从",
			d: "多/到",
			f: "且前非/去",
			g: "该过/过",
			h: "后/后",
			j: "较而/就",
			k: "—/可",
			l: "来/来",
			m: "们→没/吗",
			n: "能/内",
			p: "—/凭",
			q: "中这/中",
			r: "—/让",
			s: "—/所",
			t: "挺→他/他",
			v: "时→是/时",
			w: "有要/有",
			x: "除/超",
			y: "外未些想/我",
			z: "最/再",
		},
		snow_huandao: {
			b: "不别/不",
			c: "—/从",
			d: "多/到",
			f: "非/非",
			g: "个过/过",
			h: "后/后",
			j: "经较/就",
			k: "这/中",
			l: "来/来",
			m: "们→没/们",
			n: "能/内",
			p: "—/可",
			q: "且前/去",
			r: "而/让",
			s: "时→是/时",
			t: "挺/他",
			v: "除/出",
			w: "为未→我/外",
			x: "些先须/想",
			y: "有由要/由",
			z: "再在/在",
		},
	};
	for (const [schema, expected] of Object.entries(fixtures)) {
		const section = uppercaseSections(schema).find(
			(row) => row.kind === "connectors",
		)!;
		assert.match(section.title, /开启「大写连接」/);
		assert.equal(section.keys.length, 21);
		assert.ok(!section.keys.includes("["));
		assert.deepEqual(
			section.rows.map((row) => row.label),
			["匹配字桶", "兜底追加"],
		);
		assert.deepEqual(
			Object.fromEntries(
				section.keys.map((key, i) => [
					key.toLowerCase(),
					`${section.rows[0].values[i]}/${section.rows[1].values[i]}`,
				]),
			),
			expected,
			schema,
		);
	}
});

test("结构略码横表区分开关模式，其他方案不显示固定连字", () => {
	const expected = {
		A: "词词",
		D: "词的词",
		L: "词了词",
		B: "词不词",
		F: "词一词",
		R: "词啊词",
		U: "词呀词",
		K: "词了一词",
		J: "首了词",
		P: "首不词",
		N: "首里词",
		G: "字个／首个余",
		E: "首词",
		T: "末词",
		Y: "词首",
		I: "词末",
		O: "首词末",
		W: "词着词着",
		Q: "词来词去",
	};
	for (const schema of shortcutSchemas) {
		const sections = uppercaseSections(schema);
		const abbreviations = sections.find(
			(section) => section.kind === "abbreviations",
		);
		if (
			["snow_sipin", "snow_hedao", "snow_hepin", "snow_huandao"].includes(
				schema,
			)
		) {
			assert.ok(abbreviations);
			assert.deepEqual(
				Object.fromEntries(
					abbreviations.keys.map((key, i) => [
						key,
						abbreviations.rows[0].values[i],
					]),
				),
				expected,
				schema,
			);
			assert.match(
				abbreviations.title,
				schema === "snow_sipin" ? /即时上屏/ : /关闭「大写连接」/,
			);
		} else {
			assert.equal(abbreviations, undefined);
			assert.deepEqual(
				sections.map((section) => section.kind),
				["coding"],
			);
			assert.match(sections[0].notes[0], /没有固定的大写后[接置]/);
		}
	}
});

test("每个分组只出现一次，快捷键表不含大写横表，十一份 SVG 与生成器一致且可实际栅格化", () => {
	for (const schema of shortcutSchemas) {
		const groups = shortcutGroups(schema);
		assert.equal(groups.length, 6);
		assert.equal(new Set(groups.map((group) => group.title)).size, 6);
		const svg = shortcutSvg(schema);
		assert.doesNotMatch(svg, /data-uppercase-kind=/);
		assert.equal(
			readFileSync(join(ROOT, "lua/snow/shortcuts", `${schema}.svg`), "utf8"),
			svg,
		);
		const image = new Resvg(svg, {
			font: { loadSystemFonts: false },
			fitTo: { mode: "width", value: 1400 },
		}).render();
		assert.equal(image.width, 1400);
		assert.ok(image.height > 600 && image.height < 1500);
		assert.ok(image.asPng().length > 1000);
	}
});
