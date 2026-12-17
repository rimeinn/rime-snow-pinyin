import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { load } from "js-yaml";
import { applyAlgebra, parseAlgebraRules } from "../algebra";
import { makeMiraDefaultCustomization } from "../../lib/mira-default-custom";
import { SYLLABLE_PATTERNS } from "../../lib/pinyin-validation";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

test("部件辅助码显式依赖其反查字典，单方案部署也能生成", () => {
	for (const file of [
		"snow_lanpin.schema.yaml",
		"snow_sanpin.schema.yaml",
		"snow_hepin.schema.yaml",
	]) {
		const document = load(read(file)) as {
			schema: { dependencies: string[] };
			patch: Record<string, unknown>;
		};
		assert.equal(
			document.patch["translator/shape_elements"],
			"snow_bushou",
			file,
		);
		assert.ok(document.schema.dependencies.includes("snow_bushou"), file);
	}
});

test("八套双拼方案在顶功前接入四主码词长直选，其他方案保持原有标点", () => {
	for (const [file, layout] of [
		["snow_landao.schema.yaml", "21x21"],
		["snow_lanpin.schema.yaml", "21x21"],
		["snow_jiandao.schema.yaml", "21x21"],
		["snow_sanpin.schema.yaml", "21x21"],
		["snow_shenyun_common.yaml", "21x26"],
	]) {
		const schema = load(read(file)) as {
			engine: { processors: string[] };
			word_length?: { layout: string };
		};
		const processors = schema.engine.processors;
		const selection = processors.indexOf(
			"lua_processor@*snow.select_word_length",
		);
		assert.ok(
			selection >= 0 &&
				selection < processors.indexOf("lua_processor@*snow.popping"),
			file,
		);
		assert.ok(selection > processors.indexOf("ascii_composer"), file);
		assert.equal(schema.word_length?.layout, layout, file);
	}
	for (const file of [
		"snow_sipin.schema.yaml",
		"snow_yipin.schema.yaml",
		"snow_qingyun.schema.yaml",
		"snow_yingpin.schema.yaml",
		"snow_pinyin.schema.yaml",
	])
		assert.doesNotMatch(read(file), /snow\.select_word_length/u, file);
	assert.match(
		read("snow_liandao.schema.yaml"),
		/__include: snow_landao\.schema\.yaml:\//u,
	);
	for (const schema of ["snow_hedao", "snow_hepin", "snow_huandao"])
		assert.match(
			read(`${schema}.schema.yaml`),
			/__include: snow_shenyun_common\.yaml:\//u,
		);
});

test("double-pinyin schemes isolate fixed-code databases while sharing snow_pinyin learning", () => {
	const fixedDatabases = new Map([
		["snow_landao.schema.yaml", "snow_landao_10aaf1dda23f_sb1"],
		["snow_lanpin.schema.yaml", "snow_lanpin_10aaf1dda23f_sb1"],
		["snow_hedao.schema.yaml", "snow_shenyun_shape_final_m2_d2_cgx"],
		["snow_hepin.schema.yaml", "snow_shenyun_tone_final_m2_d2_cgx"],
		["snow_jiandao.schema.yaml", "snow_jiandao_classic_sb1"],
		["snow_sanpin.schema.yaml", "snow_sanpin_classic_sb1"],
		["snow_liandao.schema.yaml", "snow_liandao_wsx4_nv_qr_sb1"],
	]);
	assert.equal(new Set(fixedDatabases.values()).size, fixedDatabases.size);
	for (const [file, database] of fixedDatabases) {
		assert.match(
			read(file),
			new RegExp(`translator/user_dict_name: ${database}(?:\\r?\\n|$)`, "u"),
			file,
		);
	}
	for (const file of [
		"snow_landao.schema.yaml",
		"snow_lanpin.schema.yaml",
		"snow_jiandao.schema.yaml",
		"snow_sanpin.schema.yaml",
		"snow_liandao.schema.yaml",
	]) {
		assert.match(read(file), /dictionary: snow_pinyin/u, file);
	}
	for (const file of ["snow_shenyun_common.yaml"]) {
		assert.match(read(file), /__include: snow_pinyin\.schema\.yaml:\//u, file);
	}
});

test("active 21x21 mapping is 10aaf1dda23f with QZ and ZQ vacant", () => {
	const mapping = JSON.parse(read("config/shenyun-21x21-mapping.json")) as {
		id: string;
		sourceBranch: string;
		sourceCommit: string;
		capacity: [number, number];
		commonSyllables: number;
		uniqueCommonCodes: number;
		collisionBuckets: number;
		affectedSyllables: number;
		vacantCodes: number;
		memory: number;
		ordinaryInitialDisplacements: number;
		vowelDisplacements: number;
		shapeKeysByMeaning: string;
		toneKeysByTone: string;
		shapeAuxiliaryOrder: string;
		toneAuxiliaryOrder: string;
		requiredVacantCodes: string[];
		cktV51: number;
		initialMap: Record<string, string>;
		finalMap: Record<string, string>;
	};
	assert.equal(mapping.id, "10aaf1dda23f");
	assert.equal(mapping.sourceBranch, "main");
	assert.equal(
		mapping.sourceCommit,
		"4741e73ee92fe7ec90a6556182afd9d8497c9440",
	);
	assert.deepEqual(mapping.capacity, [21, 21]);
	assert.equal(mapping.commonSyllables, 399);
	assert.equal(mapping.uniqueCommonCodes, 355);
	assert.equal(mapping.collisionBuckets, 43);
	assert.equal(mapping.affectedSyllables, 87);
	assert.equal(mapping.vacantCodes, 86);
	assert.equal(mapping.memory, 41);
	assert.equal(mapping.ordinaryInitialDisplacements, 2);
	assert.equal(mapping.vowelDisplacements, 5);
	assert.equal(mapping.shapeKeysByMeaning, "AVUIO");
	assert.equal(mapping.toneKeysByTone, "IVUAO");
	assert.equal(mapping.shapeAuxiliaryOrder, "12/231/23");
	assert.equal(mapping.toneAuxiliaryOrder, "12/213/21");
	assert.deepEqual(mapping.requiredVacantCodes, ["qz", "zq"]);
	assert.equal(mapping.cktV51, 9.578674234023433);
	assert.deepEqual(mapping.initialMap, {
		b: "B",
		p: "C",
		m: "M",
		f: "F",
		d: "D",
		t: "T",
		n: "N",
		l: "L",
		g: "G",
		k: "S",
		h: "H",
		j: "J",
		q: "Q",
		x: "X",
		zh: "K",
		ch: "P",
		sh: "E",
		r: "R",
		z: "Z",
		c: "C",
		s: "S",
		A: "R",
		E: "R",
		O: "R",
		W: "W",
		Y: "Y",
		YU: "Y",
	});
	assert.deepEqual(mapping.finalMap, {
		a: "S",
		ai: "K",
		an: "N",
		ang: "M",
		ao: "Z",
		e: "D",
		ei: "Y",
		en: "L",
		eng: "T",
		er: "Y",
		i: "F",
		ia: "D",
		ian: "L",
		iang: "M",
		iao: "Q",
		ie: "C",
		in: "B",
		ing: "P",
		iong: "E",
		iu: "G",
		o: "G",
		ong: "E",
		ou: "W",
		u: "H",
		ua: "C",
		uai: "P",
		uan: "B",
		uang: "Q",
		ui: "R",
		un: "X",
		uo: "J",
		v: "R",
		van: "T",
		ve: "K",
		vn: "H",
	});
});

test("可筛选方案菜单覆盖全部发布方案及其实际名称", () => {
	const entries = [
		...read("lua/snow/schema_menu.lua").matchAll(
			/schema_id = "(snow_[a-z_]+)",\s+name = "([^"]+)"/gu,
		),
	].map(([, schema, name]) => ({ schema, name }));
	assert.equal(
		new Set(entries.map((entry) => entry.schema)).size,
		entries.length,
	);
	assert.deepEqual(
		entries.map((entry) => entry.schema).sort(),
		SYLLABLE_PATTERNS.map((entry) => entry.schema).sort(),
	);
	for (const entry of entries) {
		const schema = load(read(`${entry.schema}.schema.yaml`)) as {
			schema: { name: string };
		};
		assert.equal(entry.name, schema.schema.name, entry.schema);
	}
});

test("the searchable schema menu owns F4 and Ctrl+grave in every released scheme", () => {
	for (const source of [
		read("snow_schema_menu_default_patch.yaml"),
		makeMiraDefaultCustomization("snow_yipin"),
	]) {
		const customization = load(source) as {
			patch: Record<string, unknown>;
		};
		assert.deepEqual(customization.patch["switcher/hotkeys"], [
			"Control+Shift+grave",
			"Control+Shift+asciitilde",
		]);
	}

	const shared = load(read("snow_pinyin.schema.yaml")) as {
		recognizer: { patterns: Record<string, string> };
		schema_menu: { tag: string; prefix: string; tips: string };
	};
	assert.equal(shared.recognizer.patterns.schema_menu, "^~~'[a-z]*$");
	assert.deepEqual(shared.schema_menu, {
		tag: "schema_menu",
		prefix: "~~",
		sentinel: "'",
		tips: "〔方案〕",
	});

	for (const schema of [
		"snow_sipin.schema.yaml",
		"snow_lanpin.schema.yaml",
		"snow_yipin.schema.yaml",
		"snow_landao.schema.yaml",
		"snow_qingyun.schema.yaml",
		"snow_shenyun_common.yaml",
		"snow_jiandao.schema.yaml",
		"snow_sanpin.schema.yaml",
	]) {
		const content = load(read(schema)) as {
			engine: {
				processors: string[];
				segmentors: string[];
				translators: string[];
			};
		};
		const processors = content.engine.processors;
		const menuProcessor = "lua_processor@*snow.schema_menu*processor";
		if (schema === "snow_yipin.schema.yaml") {
			assert.ok(
				processors.indexOf("ascii_composer") <
					processors.indexOf(menuProcessor),
				schema,
			);
			assert.ok(
				processors.indexOf(menuProcessor) <
					processors.indexOf("chord_composer"),
				schema,
			);
		} else {
			assert.ok(
				processors.indexOf("recognizer") < processors.indexOf(menuProcessor),
				schema,
			);
		}
		assert.ok(
			processors.indexOf(menuProcessor) < processors.indexOf("key_binder"),
			schema,
		);
		assert.ok(
			content.engine.segmentors.includes("affix_segmentor@schema_menu"),
			schema,
		);
		assert.ok(
			content.engine.translators.includes(
				"lua_translator@*snow.schema_menu*translator",
			),
			schema,
		);
	}
});

test("every schema guards key_binder shortcuts and schema menu in ascii_mode", () => {
	const guardProcessor = "lua_processor@*snow.ascii_guard";
	for (const schema of [
		"snow_pinyin.schema.yaml",
		"snow_sipin.schema.yaml",
		"snow_lanpin.schema.yaml",
		"snow_yipin.schema.yaml",
		"snow_landao.schema.yaml",
		"snow_qingyun.schema.yaml",
		"snow_shenyun_common.yaml",
		"snow_jiandao.schema.yaml",
		"snow_sanpin.schema.yaml",
		"snow_yingpin.schema.yaml",
		"snow_bihua.schema.yaml",
	]) {
		const content = load(read(schema)) as {
			engine: { processors: string[] };
		};
		const processors = content.engine.processors;
		const guardIndex = processors.indexOf(guardProcessor);
		const keyBinderIndex = processors.indexOf("key_binder");
		assert.ok(guardIndex >= 0, `${schema} must include ${guardProcessor}`);
		assert.equal(
			guardIndex + 1,
			keyBinderIndex,
			`${schema} must place ${guardProcessor} immediately before key_binder`,
		);
		const userDictIndex = processors.indexOf("lua_processor@*snow.user_dict");
		if (userDictIndex >= 0) {
			assert.ok(
				userDictIndex < guardIndex,
				`${schema} must keep user_dict before ${guardProcessor}`,
			);
		}
	}

	const schemaMenu = read("lua/snow/schema_menu.lua");
	assert.match(
		schemaMenu,
		/if not active and context:get_option\("ascii_mode"\) then/u,
	);
});

test("the shared key binder does not alias Ctrl+F to an arrow key", () => {
	const schema = load(read("snow_pinyin.schema.yaml")) as {
		key_binder: {
			bindings?:
				| Array<{ accept?: string }>
				| { __append?: Array<{ accept?: string }> };
			bindings_common?: Array<{ accept?: string }>;
		};
	};
	const rawBindings = schema.key_binder.bindings;
	const bindings = Array.isArray(rawBindings)
		? rawBindings
		: [
				...(schema.key_binder.bindings_common ?? []),
				...((rawBindings as { __append?: Array<{ accept?: string }> })
					?.__append ?? []),
			];
	const acceptedKeys = bindings.flatMap((binding) =>
		binding.accept ? [binding.accept] : [],
	);
	assert.ok(!acceptedKeys.includes("Control+f"));
});

test("the shared key binder uses the current navigation shortcuts", () => {
	const schema = read("snow_pinyin.schema.yaml");
	assert.match(schema, /accept: "Control\+b", toggle: buffered/u);
	assert.match(schema, /accept: "Control\+n", send: Home/u);
	assert.match(schema, /accept: "Control\+m", send: Page_Up/u);
	assert.match(schema, /accept: "Control\+comma", send: Page_Down/u);
	for (const removed of [
		"Control+a",
		"Control+g",
		"Control+bracketleft",
		"Control+v",
		"Alt+v",
	]) {
		assert.ok(!schema.includes(`accept: "${removed}"`));
	}
});

test("history selection only accepts Ctrl-number shortcuts", () => {
	const processor = read("lua/snow/history.lua");
	assert.match(processor, /if key:ctrl\(\) then/u);
	assert.doesNotMatch(processor, /key:ctrl\(\) or key:alt\(\)/u);
});

test("serial schemes expose o while all schemes inherit Ctrl+B", () => {
	for (const schema of [
		"snow_sipin.schema.yaml",
		"snow_lanpin.schema.yaml",
		"snow_landao.schema.yaml",
		"snow_shenyun_common.yaml",
	]) {
		assert.match(read(schema), /lua_translator@\*snow\.buffered/u);
	}
	for (const schema of ["snow_yipin.schema.yaml", "snow_qingyun.schema.yaml"]) {
		assert.doesNotMatch(read(schema), /lua_translator@\*snow\.buffered/u);
	}
	const combined = [
		"snow_sipin.schema.yaml",
		"snow_lanpin.schema.yaml",
		"snow_yipin.schema.yaml",
		"snow_landao.schema.yaml",
		"snow_qingyun.schema.yaml",
	]
		.map(read)
		.join("\n");
	assert.doesNotMatch(combined, /(?:toggle|set_option): buffered/u);
	assert.match(
		read("snow_yipin.schema.yaml"),
		/xform\/\^jio\$\/\{Control\+b\}\//u,
	);
	const translator = read("lua/snow/buffered.lua");
	assert.match(translator, /env\.target = not ctx:get_option\("buffered"\)/u);
});

test("all released schemes expose manual word addition with a visible state", () => {
	for (const schema of [
		"snow_sipin.schema.yaml",
		"snow_lanpin.schema.yaml",
		"snow_yipin.schema.yaml",
		"snow_landao.schema.yaml",
		"snow_qingyun.schema.yaml",
		"snow_shenyun_common.yaml",
	]) {
		const content = read(schema);
		assert.match(content, /name: add\s+states: \[\s*结束,\s*加词中\s*\]/u);
	}
	for (const schema of [
		"snow_sipin.schema.yaml",
		"snow_lanpin.schema.yaml",
		"snow_yipin.schema.yaml",
		"snow_landao.schema.yaml",
		"snow_qingyun.schema.yaml",
		"snow_shenyun_common.yaml",
	]) {
		const content = read(schema);
		assert.match(content, /lua_processor@\*snow\.user_dict/u);
		assert.match(content, /enable_schema_user_dict: true/u);
	}
});

test("all released schemes with Unicode components expose the shared toggle", () => {
	for (const schema of [
		"snow_sipin.schema.yaml",
		"snow_lanpin.schema.yaml",
		"snow_sanpin.schema.yaml",
		"snow_yipin.schema.yaml",
		"snow_landao.schema.yaml",
		"snow_jiandao.schema.yaml",
		"snow_qingyun.schema.yaml",
	]) {
		const content = read(schema);
		assert.match(content, /lua_filter@\*snow\.unicode\*filter/u, schema);
		assert.match(
			content,
			/name: unicode\s+states: \[\s*隐藏,\s*注解\s*\]/u,
			schema,
		);
		assert.match(content, /accept: "Control\+q", toggle: unicode/u, schema);
	}
	for (const schema of [
		"snow_landao.schema.yaml",
		"snow_jiandao.schema.yaml",
		"snow_qingyun.schema.yaml",
	])
		assert.match(
			read(schema),
			/accept: "Control\+s", toggle: chaifen/u,
			schema,
		);
});

test("fixed-candidate filtering streams through codes without custom entries", () => {
	const filter = read("lua/snow/fix.lua");
	assert.match(filter, /if #fixed_phrases == 0 then/u);
	assert.match(
		filter,
		/if unresolved_fixed == 0\s+and #free_candidates >= placeholder_count then\s+filter\.finalize/u,
	);
	assert.doesNotMatch(filter, /collectgarbage\(\)/u);
});

test("Clear Rhyme stops ordinary short codes while preserving buffered readings", () => {
	const filter = read("lua/snow/qingyun.lua");
	assert.match(
		filter,
		/yield\(c\)\s+if not buffered then\s+return\s+end\s+goto continue/u,
	);
	assert.match(filter, /if is_short_code and not buffered then\s+return/u);
	assert.match(filter, /env\.chaifen_cache\[candidate\.text\]/u);
});

test("postponement streams the first code when no earlier choice can move", () => {
	assert.match(
		read("lua/snow/postpone.lua"),
		/if next\(env\.known_candidates\) == nil then[\s\S]+yield\(candidate\)[\s\S]+return/u,
	);
});

test("Shenyun merges translator routes lazily with their iterator state", () => {
	const translator = read("lua/snow/shenyun.lua");
	assert.match(translator, /stream\.iterator\(stream\.translation\)/u);
	assert.match(
		translator,
		/candidate = snow\.prepare\(candidate, stream\.route\.proxy\)/u,
	);
	assert.match(
		translator,
		/candidate\._end - candidate\._start < stream\.route\.proxy:len\(\)/u,
	);
	assert.match(translator, /add_route\(routes, "AA"/u);
	assert.match(translator, /vacancy\.is_empty\(first_pair/u);
	assert.match(translator, /not first_vacant and all_in\(input, 3, B\)/u);
	assert.match(translator, /if first_vacant and n <= 6 and all_in/u);
	assert.match(translator, /add_route\(routes, "AAA\+B"/u);
	assert.match(
		translator,
		/stream\.route\.family == "AA"[\s\S]+goto continue/u,
	);
	assert.doesNotMatch(translator, /table\.sort\(found/u);
});

test("statistics falls back when librime-lua lacks get_time_ms", () => {
	assert.match(read("lua/snow/define.lua"), /get_time_ms\?/u);
	assert.match(
		read("lua/snow/statistics.lua"),
		/rime_api\.get_time_ms and rime_api\.get_time_ms\(\) or os\.time\(\) \* 1000/u,
	);
});

test("Three-Code and KeyTao share the Four-Code 23890 selection layout", () => {
	for (const schema of ["snow_lanpin.schema.yaml", "snow_landao.schema.yaml"]) {
		assert.match(read(schema), /menu\/alternative_select_keys: "_23890"/u);
	}
	const history = read("lua/snow/history.lua");
	assert.doesNotMatch(history, /char == "[456]"/u);
	for (const key of ["2", "3", "8", "9", "0"])
		assert.match(history, new RegExp(`char == "${key}"`, "u"));
});

test("Three-Code derives stroke assist codes from AVUIO shape meanings", () => {
	const filter = read("lua/snow/shape_filter.lua");
	assert.match(filter, /sanpin_semantics = auxiliary_semantics\["21x21"\]/u);
	assert.match(
		filter,
		/elseif state\.id == "snow_lanpin"[\s\S]+stroke_match\(text, shape_input, env, sanpin_reverse_stroke_map, sanpin_direct_stroke_map, true\)/u,
	);
	const semantics = read("lua/snow/auxiliary_semantics.lua");
	assert.match(semantics, /stroke_keys_by_stroke = "viuoa"/u);
	assert.equal("hshh".replaceAll("h", "v").replaceAll("s", "i"), "vivv");
});

test("all released schemes run word selection before popping", () => {
	const processor = read("lua/snow/select_character.lua");
	assert.match(processor, /or "bracketleft"/u);
	assert.match(processor, /or "bracketright"/u);
	for (const [schema, processorSource, poppingName] of [
		["snow_sipin.schema.yaml", "snow_sipin.schema.yaml", "popping"],
		["snow_lanpin.schema.yaml", "snow_lanpin.schema.yaml", "popping"],
		["snow_yipin.schema.yaml", "snow_yipin.schema.yaml", "combo_popping"],
		["snow_landao.schema.yaml", "snow_landao.schema.yaml", "popping"],
		["snow_qingyun.schema.yaml", "snow_qingyun.schema.yaml", "popping"],
		["snow_hedao.schema.yaml", "snow_shenyun_common.yaml", "popping"],
		["snow_hepin.schema.yaml", "snow_shenyun_common.yaml", "popping"],
		["snow_jiandao.schema.yaml", "snow_jiandao.schema.yaml", "popping"],
		["snow_sanpin.schema.yaml", "snow_sanpin.schema.yaml", "popping"],
	] as const) {
		const source = read(processorSource);
		const selectCharacter = source.indexOf(
			"lua_processor@*snow.select_character",
		);
		const popping = source.indexOf(`lua_processor@*snow.${poppingName}`);
		assert.ok(selectCharacter >= 0, `${schema} 缺少以词定字处理器`);
		assert.ok(popping > selectCharacter, `${schema} 的顶功处理过早`);
	}
});

test("simplified preference source is retained but schema loading is suspended", () => {
	assert.match(read("lua/snow/simplified.lua"), /Opencc\("t2s\.json"\)/u);
	assert.match(
		read("lua/snow/simplified.lua"),
		/table\.insert\(postponed, candidate\)/u,
	);
	for (const schema of [
		"snow_pinyin.schema.yaml",
		"snow_lanpin.schema.yaml",
		"snow_landao.schema.yaml",
		"snow_jiandao.schema.yaml",
		"snow_sanpin.schema.yaml",
		"snow_shenyun_common.yaml",
	]) {
		const source = read(schema);
		assert.doesNotMatch(source, /^\s*- lua_filter@\*snow\.simplified\s*$/mu);
		assert.match(source, /^\s*# - lua_filter@\*snow\.simplified\s*$/mu);
		const simplifier = source.indexOf("    - simplifier");
		const uniquifier = source.indexOf("    - uniquifier", simplifier);
		assert.ok(simplifier >= 0 && uniquifier > simplifier);
		if (schema === "snow_pinyin.schema.yaml") continue;
		const fixed = source.indexOf("lua_filter@*snow.fix");
		const learned = source.indexOf("lua_filter@*snow.learned_priority");
		const postpone = source.indexOf("lua_filter@*snow.postpone");
		assert.ok(fixed >= 0 && learned > fixed && postpone > learned);
		assert.ok(simplifier > postpone && uniquifier > simplifier);
	}
});

test("reported phrase codes follow the active 10aaf1dda23f mapping", () => {
	const fixture = JSON.parse(
		read("docs/shenyun-10aaf1dda23f-mapping.json"),
	) as {
		scheme: string;
		payloadCodes: Record<string, string | null>;
		codes: Record<string, string>;
	};
	assert.equal(fixture.scheme, "10aaf1dda23f");
	assert.equal(fixture.codes.na + fixture.codes.yang, "nsym");
	assert.equal(fixture.codes.ben, "bl");
	assert.equal(fixture.codes.bo, "bg");
	assert.equal(fixture.codes.duan, "db");
	assert.equal(fixture.codes.jun, "jh");
	assert.equal(fixture.codes.yun, "yh");
	assert.equal(fixture.codes.yo, "yg");
	assert.equal(fixture.codes.ju, "jr");
	assert.equal(fixture.codes.jue, "jk");
	assert.equal(fixture.codes.lv, "lr");
	assert.equal(fixture.codes.lve, "lk");
	const rules = parseAlgebraRules(
		read("snow_lanpin.schema.yaml"),
		"sanpin_algebra",
	);
	for (const syllable of [
		"na",
		"yang",
		"ben",
		"bo",
		"duan",
		"jun",
		"yun",
		"yo",
		"ju",
		"jue",
		"lv",
		"lve",
	]) {
		assert.equal(
			applyAlgebra(`${syllable}1`, rules).canonical,
			`${fixture.codes[syllable]}i`,
			syllable,
		);
	}

	const summarize = (values: Array<string | null>) => {
		const codes = values.filter((code): code is string => code !== null);
		const unique = new Set(codes).size;
		const collisionBuckets = new Map<string, number>();
		for (const code of codes)
			collisionBuckets.set(code, (collisionBuckets.get(code) ?? 0) + 1);
		return {
			encoded: codes.length,
			unique,
			collisionBuckets: [...collisionBuckets.values()].filter(
				(count) => count > 1,
			).length,
			vacant: 21 * 21 - unique,
		};
	};
	const expectedQzSpace = {
		common: { encoded: 399, unique: 355, collisionBuckets: 43, vacant: 86 },
		extended: { encoded: 416, unique: 364, collisionBuckets: 51, vacant: 77 },
	};
	assert.deepEqual(
		summarize(Object.values(fixture.payloadCodes)),
		expectedQzSpace.common,
	);
	assert.deepEqual(
		summarize(Object.values(fixture.codes)),
		expectedQzSpace.extended,
	);
	assert.ok(!Object.values(fixture.codes).includes("qz"));
	assert.ok(!Object.values(fixture.codes).includes("zq"));
});

test("all current schemes keep the legacy two-position jump on Ctrl+P", () => {
	assert.match(
		read("snow_pinyin.schema.yaml"),
		/\{ accept: "Control\+p", send_sequence: "\{Home\}\{Right\}\{Right\}", when: composing \}/u,
	);
	for (const schema of [
		"snow_landao.schema.yaml",
		"snow_lanpin.schema.yaml",
		"snow_sipin.schema.yaml",
		"snow_qingyun.schema.yaml",
	]) {
		assert.match(read(schema), /__include: snow_pinyin\.schema\.yaml:\//u);
	}
});

test("Clear Rhyme shares code navigation and frees Ctrl+U for it", () => {
	const schema = read("snow_qingyun.schema.yaml");
	assert.match(schema, /lua_processor@\*snow\.code_navigator/u);
	assert.match(
		schema,
		/\{ when: always, accept: "Control\+q", toggle: unicode \}/u,
	);
	assert.doesNotMatch(schema, /accept: "Control\+u", toggle: unicode/u);
	const navigator = read("lua/snow/code_navigator.lua");
	assert.match(
		navigator,
		/schema_id == "snow_sipin" or schema_id == "snow_qingyun"/u,
	);
});

test("Three-Code supports the shared fixed-candidate controls", () => {
	const schema = read("snow_lanpin.schema.yaml");
	assert.match(schema, /lua_processor@\*snow\.user_dict/u);
	assert.match(schema, /translator\/enable_schema_user_dict: true/u);
	const processor = read("lua/snow/user_dict.lua");
	for (const key of [
		"Control+slash",
		"Control+period",
		"Control+bracketleft",
		"Control+bracketright",
		"Control+backslash",
	]) {
		assert.ok(processor.includes(`KeyEvent("${key}")`));
	}
});

test("Clear Rhyme keeps history separate from the double-backtick Lua trigger", () => {
	const schema = read("snow_qingyun.schema.yaml");
	assert.match(schema, /history\/input: "`"/u);
	assert.match(schema, /history\/initial_quality: 100/u);
	assert.match(schema, /lua\/input: "``"/u);
	assert.match(schema, /recognizer\/patterns\/history: "\^`\$"/u);
	assert.match(schema, /menu\/alternative_select_keys: "_23890"/u);
	assert.match(schema, /menu\/page_size: 6/u);
	assert.match(schema, /lua_processor@\*snow\.history/u);
	assert.match(schema, /lua_translator@\*snow\.history/u);
	assert.match(
		read("lua/snow/qingyun.lua"),
		/if candidate\.type == "history" then[\s\S]+yield\(candidate\)[\s\S]+goto continue/u,
	);
});

test("Three-Code keeps two-syllable full codes ahead of colliding initial abbreviations", () => {
	const schema = read("snow_lanpin.schema.yaml");
	assert.match(schema, /translator\/t12_preserve_proxy_quality: true/u);
	const translator = read("lua/snow/table_like.lua");
	assert.match(
		translator,
		/get_bool\("translator\/t12_preserve_proxy_quality"\)/u,
	);
	assert.match(
		translator,
		/candidate\.quality = candidate\.quality \+ proxy_bonus/u,
	);
});

test("OC21 KeyTao letter and number candidates follow the active schema", () => {
	const lines = new Map(
		read("snow_landao.fixed.txt")
			.split(/\r?\n/u)
			.filter((line) => line.includes("\t"))
			.map((line) => line.split("\t", 2) as [string, string]),
	);
	for (const key of "bpmfdtnlgkhjqxzcsrywe") {
		assert.deepEqual(lines.get(`${key}c`)?.split(" ").slice(1), [
			key.toUpperCase(),
			key,
		]);
	}
	for (const [key, code] of Object.entries({
		a: "xw",
		i: "xl",
		o: "xd",
		u: "xh",
		v: "xg",
	})) {
		const aliases = lines.get(code)?.split(" ") ?? [];
		assert.ok(
			aliases.includes(key.toUpperCase()) && aliases.includes(key),
			`${key}: ${code}`,
		);
	}
	for (let digit = 0; digit <= 10; digit++) {
		assert.equal(
			[...lines.values()].filter((text) =>
				text.split(" ").includes(String(digit)),
			).length,
			1,
			`${digit}`,
		);
	}

	assert.ok(lines.get("xh")?.split(" ").includes("U"));
});

test("冰雪兰拼保留 105 个声笔字、调辅二字词及明确的调笔单字例外", () => {
	const fixed = read("snow_lanpin.fixed.txt");
	const section = fixed.split(/^# 630\r?$/mu)[1]?.split(/^#/mu)[0];
	assert.ok(section);
	const rows = section
		.split(/\r?\n/u)
		.filter(Boolean)
		.map((line) => line.split("\t"));
	const codes = rows.map(([code]) => code);
	const words = rows.map(([, word]) => word);
	const expectedCodes = [..."bpmfdtnlgkhjqxzcsrwye"].flatMap((initial) => [
		...[..."ivuao"].map((tone) => initial + tone),
		...[..."ivuao"].flatMap((secondTone) =>
			[..."ivuao"].map((targetTone) => initial + secondTone + targetTone),
		),
	]);
	assert.equal(codes.filter((code) => code.length === 2).length, 105);
	assert.ok(rows.length > 105 && rows.length <= 630);
	assert.ok(codes.every((code) => expectedCodes.includes(code)));
	assert.equal(new Set(words).size, rows.length);
	assert.ok(
		rows.every(
			([code, word]) =>
				(code === "juo" && word === "讲") ||
				(code.length === 2
					? [...word].length === 1
					: [...word].length >= 2 &&
						[...word].length <= 4 &&
						!/[的了]$/u.test(word)),
		),
	);
});

test("冰雪兰道的声笔字完整、声辅辅码合法且去重，通用词不足时留空", () => {
	const section = read("snow_landao.fixed.txt")
		.split(/^# 630\r?$/mu)[1]
		?.split(/^#/mu)[0];
	assert.ok(section);
	const codes = section
		.split(/\r?\n/u)
		.filter((line) => line.includes("\t"))
		.map((line) => line.split("\t", 1)[0]);
	const expected = [..."bpmfdtnlgkhjqxzcsrwye"].flatMap((initial) => [
		...[..."ivuao"].map((auxiliary) => initial + auxiliary),
		...[..."ivuao"].flatMap((secondAuxiliary) =>
			[..."ivuao"].map(
				(targetAuxiliary) => initial + secondAuxiliary + targetAuxiliary,
			),
		),
	]);
	assert.equal(codes.filter((code) => code.length === 2).length, 105);
	assert.ok(codes.length <= 630);
	assert.equal(new Set(codes).size, codes.length);
	assert.ok(codes.every((code) => expected.includes(code)));
});

test("OC21 KeyTao and Three-Code keep letters and numbers on semantic codes", () => {
	const jiandao = read("snow_landao.schema.yaml");
	const sanpin = read("snow_lanpin.schema.yaml");
	assert.match(jiandao, /prism: snow_landao_jianpin/u);
	assert.match(sanpin, /prism: snow_landao_jianpin/u);
	assert.match(
		jiandao,
		/xform\/~\{1,2\}\(\[bpmfdtnlgkhjqxzcsrywe\]\)\/\$1c\//u,
	);
	assert.match(
		sanpin,
		/xform\/~\{1,2\}\(\[bpmfdtnlgkhjqxzcsrywe\]\)\/\$1co\//u,
	);
	const prism = read("snow_landao_jianpin.schema.yaml");
	assert.match(prism, /xform\/~\{1,2\}a\/xw\//u);

	const initials = [..."bpmfdtnlgkhjqxzcsrwye"];
	const vowelBases = ["xg", "xl", "xh", "xd", "xw"];
	const letterBaseCodes = [
		...initials.map((initial) => `${initial}c`),
		...vowelBases,
	];
	const letterFullCodes = [
		...initials.map((initial) => `${initial}co`),
		...vowelBases.map((base) => `${base}o`),
	];
	assert.equal(new Set(letterBaseCodes).size, 26);
	assert.equal(new Set(letterFullCodes).size, 26);
	const mapping = JSON.parse(
		read("docs/shenyun-10aaf1dda23f-mapping.json"),
	) as {
		codes: Record<string, string>;
	};
	const occupiedBaseCodes = new Set(Object.values(mapping.codes));
	assert.deepEqual(
		letterBaseCodes.filter((code) => !occupiedBaseCodes.has(code)),
		["fc", "zc", "wc", "yc", "xw"],
	);
	const toneKeys: Record<string, string> = {
		"1": "i",
		"2": "v",
		"3": "u",
		"4": "a",
		"5": "o",
	};
	const occupiedFullCodes = new Set<string>();
	// 全量词库重复出现相同音节，按音节去重后仍覆盖全部读音与字母碰撞。
	const checkedSyllables = new Set<string>();
	for (const dictionary of [
		"snow_pinyin.dict.yaml",
		"snow_pinyin.base.dict.yaml",
		"snow_pinyin.ext.dict.yaml",
		"snow_pinyin.tencent.dict.yaml",
		"snow_pinyin.user.dict.yaml",
	]) {
		for (const row of read(dictionary).matchAll(
			/^(?!#)[^\t\r\n]*\t([^\t\r\n]*)/gmu,
		)) {
			for (const syllable of row[1].split(" ")) {
				if (checkedSyllables.has(syllable)) continue;
				checkedSyllables.add(syllable);
				const matched = syllable.match(/^([a-z]+)([1-5])$/u);
				if (!matched) continue;
				const base = mapping.codes[matched[1]];
				const tone = toneKeys[matched[2]];
				if (base && tone) occupiedFullCodes.add(base + tone);
			}
		}
	}
	assert.deepEqual(
		letterFullCodes.filter((code) => occupiedFullCodes.has(code)),
		["mco", "lco", "hco", "jco", "xco", "cco", "xlo", "xho", "xdo"],
	);
	const sanpinCore = read("snow_lanpin.fixed.txt").split("# 字母")[0];
	for (const code of letterFullCodes) {
		assert.doesNotMatch(sanpinCore, new RegExp(`^${code}\\t`, "mu"));
	}
	const jiandaoCore = read("snow_landao.fixed.txt");
	const letters = [...initials, "v", "i", "u", "o", "a"];
	for (const [index, code] of letterBaseCodes.entries()) {
		const match = jiandaoCore.match(new RegExp(`^${code}\\t(.+)$`, "mu"));
		assert.ok(match, code);
		assert.deepEqual(
			match[1].split(" ").slice(-2),
			[letters[index].toUpperCase(), letters[index]],
			code,
		);
	}

	const sanpinFixed = read("snow_lanpin.fixed.txt");
	for (const [index, code] of letterFullCodes.entries()) {
		assert.match(
			sanpinFixed,
			new RegExp(
				`^${code}\\t${letters[index].toUpperCase()} ${letters[index]}$`,
				"mu",
			),
		);
	}
	for (const content of [jiandaoCore, sanpinFixed]) {
		const rows = content
			.split(/\r?\n/u)
			.filter((line) => line.includes("\t") && !line.startsWith("#"));
		for (let digit = 0; digit <= 10; digit++)
			assert.equal(
				rows.filter((line) =>
					line.split("\t")[1].split(" ").includes(String(digit)),
				).length,
				1,
				String(digit),
			);
	}

	for (const stale of ["qj\\t强 2", "s\\t我 3", "sk\\t外 4"])
		assert.doesNotMatch(sanpinFixed, new RegExp(`^${stale}$`, "mu"));
});

test("OC21 KeyTao and Three-Code keep their processors in a compatible order", () => {
	for (const file of ["snow_landao.schema.yaml", "snow_lanpin.schema.yaml"]) {
		const schema = load(read(file)) as { engine: { processors: string[] } };
		const processors = schema.engine.processors;
		const position = (name: string) =>
			processors.indexOf(`lua_processor@*snow.${name}`);
		for (const name of [
			"shape_processor",
			"select_character",
			"popping",
			"code_navigator",
			"user_dict",
			"history",
		]) {
			assert.ok(position(name) >= 0, `${file}: ${name}`);
		}
		assert.equal(position("abbreviation"), -1, file);
		assert.ok(position("select_character") < position("popping"), file);
		assert.ok(position("code_navigator") < position("user_dict"), file);
	}
});

test("vacant AA codes use runtime vacancy and bounded scheme-specific auxiliaries", () => {
	const fixture = JSON.parse(
		read("docs/shenyun-10aaf1dda23f-mapping.json"),
	) as {
		codes: Record<string, string | null>;
	};
	const keys = [..."bpmfdtnlgkhjqxzcsrwye"];
	const occupied = new Set(Object.values(fixture.codes));
	const vacant = keys
		.flatMap((first) => keys.map((second) => first + second))
		.filter((code) => !occupied.has(code));
	assert.equal(vacant.length, 77);
	const sanpinRules = parseAlgebraRules(
		read("snow_lanpin.schema.yaml"),
		"sanpin_algebra",
	);
	const runtimeOccupied = new Set<string>();
	for (const line of read("snow_pinyin.dict.yaml").split(/\r?\n/u)) {
		const [word, spelling, rawWeight] = line.split("\t");
		if ([...(word ?? "")].length !== 1 || !spelling || Number(rawWeight) <= 1)
			continue;
		const code = applyAlgebra(spelling, sanpinRules).canonical?.replace(
			/[ivuao]$/u,
			"",
		);
		if (code?.length === 2) runtimeOccupied.add(code);
	}
	const runtimeVacant = keys
		.flatMap((first) => keys.map((second) => first + second))
		.filter((code) => !runtimeOccupied.has(code));
	assert.equal(runtimeVacant.length, 83);
	assert.equal(runtimeVacant.includes("qz"), true);
	assert.equal(runtimeVacant.includes("zq"), true);
	for (const file of ["snow_lanpin.schema.yaml", "snow_landao.schema.yaml"]) {
		const schema = load(read(file)) as {
			vacancy: { enable_user_dict: boolean };
		};
		assert.equal(schema.vacancy.enable_user_dict, false, file);
		assert.doesNotMatch(read(file), /vacant_initial_pattern/u);
		assert.match(
			read(file),
			/vacant: true[\s\S]+match_shape: "\^\.\{0,3\}\$"[\s\S]+block: true/u,
		);
		assert.match(read(file), /status: initial_pair/u);
	}
	const vacancySource = read("lua/snow/vacancy.lua");
	assert.match(vacancySource, /translator:query\(input, segment\)/u);
	assert.match(vacancySource, /memory:decode\(entry\.code\)/u);
	assert.match(vacancySource, /spelling:sub\(1, 1\) ~= "~"/u);
	assert.match(
		vacancySource,
		/projection:apply\(spelling\):sub\(1, input:len\(\)\) == input/u,
	);
	assert.doesNotMatch(vacancySource, /entry\.weight/u);
	const shapeProcessor = read("lua/snow/shape_processor.lua");
	assert.match(shapeProcessor, /input:len\(\) ~= 2/u);
	assert.doesNotMatch(shapeProcessor, /has_candidate/u);
	for (const file of ["snow_lanpin.schema.yaml", "snow_landao.schema.yaml"]) {
		assert.match(
			read(file),
			/vacant: true\r?\n      match: "\^\[bpmfdtnlgkhjqxzcsrwye\]\{2\}\$"/u,
			file,
		);
		assert.match(read(file), /canonical_format:\r?\n    __include: /u, file);
	}
	const sanpin = load(read("snow_lanpin.schema.yaml")) as {
		patch: { "translator/reserved_letter_pattern": string };
	};
	const reservedLetters = new RegExp(
		sanpin.patch["translator/reserved_letter_pattern"],
		"u",
	);
	assert.deepEqual(
		["pco", "fco", "zco", "rco", "wco", "yco", "xwo"].filter((code) =>
			reservedLetters.test(code),
		),
		["pco", "fco", "zco", "rco", "wco", "yco", "xwo"],
	);
	assert.doesNotMatch(
		read("lua/snow/fix.lua"),
		/shape_status ~= "initial_pair"/u,
	);
	assert.match(
		read("snow_landao.schema.yaml"),
		/lua_translator@\*snow\.table_like\*initial_pair/u,
	);
	assert.match(read("lua/snow/table_like.lua"), /local initial_pair = \{\}/u);
	assert.match(
		read("lua/snow/table_like.lua"),
		/candidate\.type = "initial_pair"/u,
	);
	assert.match(
		read("lua/snow/table_like.lua"),
		/translate\(input, segment, env, false/u,
	);
	assert.match(read("lua/snow/table_like.lua"), /if input:len\(\) ~= 2/u);
	assert.match(
		read("lua/snow/table_like.lua"),
		/Component\.Translator\(env\.engine, "initial_pair", "script_translator"\)/u,
	);
	assert.match(
		read("snow_landao.schema.yaml"),
		/initial_pair:\r?\n  __include: \/jianpin\r?\n  tag: abc/u,
	);
	assert.match(
		read("snow_landao.schema.yaml"),
		/translator\/reserved_initial_pair_pattern: "\^\$"/u,
	);
	const enforce = read("lua/snow/enforce.lua");
	assert.match(
		enforce,
		/candidate\.type == "initial_pair"[\s\S]+is_normal_spelling = true/u,
	);
	assert.doesNotMatch(enforce, /vacant_initial_pattern/u);
	const shapeFilter = read("lua/snow/shape_filter.lua");
	assert.match(shapeFilter, /initial_pair_match/u);
	assert.match(shapeFilter, /initial_pair_aux\.codes\(options, order\)/u);
});

test("Three-Code and KeyTao reserve uppercase finals for three-or-more-character jianpin", () => {
	for (const file of ["snow_lanpin.schema.yaml", "snow_landao.schema.yaml"]) {
		const source = read(file);
		assert.doesNotMatch(source, /lua_processor@\*snow\.abbreviation/u);
		assert.match(source, /strategy: append_raw/u);
		assert.match(source, /\[bpmfdtnlgkhjqxzcsrywe\]\[A-Z\]\?/u);
	}
	const translator = read("lua/snow/table_like.lua");
	assert.match(
		translator,
		/sound_input:gmatch\("\[bpmfdtnlgkhjqxzcsrywe\]\[A-Z\]\?"\)/u,
	);
	assert.match(translator, /local initial_count = #groups/u);
});

test("KeyTao keeps three-initial jianpin on the abc segment", () => {
	const schema = read("snow_landao.schema.yaml");
	assert.match(schema, /lua_translator@\*snow\.table_like\*jianpin/u);
	assert.match(schema, /translator\/jianpin_pattern:/u);
	assert.doesNotMatch(schema, /affix_segmentor@jianpin/u);
	assert.doesNotMatch(schema, /script_translator@jianpin/u);
	assert.doesNotMatch(schema, /recognizer\/patterns\/jianpin/u);
	assert.match(read("lua/snow/shape_filter.lua"), /jiandao_shape_cache/u);
});

test("OC21 three-character words allow a third auxiliary but four-character words stop at two", () => {
	const keytao = read("snow_landao.schema.yaml");
	assert.match(keytao, /\{3\}"\r?\n\s+match_shape: "\^\.\{0,2\}\$"/u);
	assert.match(keytao, /\{4,\}"\r?\n\s+match_shape: "\^\.\{0,1\}\$"/u);
	assert.match(read("lua/snow/shape_filter.lua"), /three_word_order or "231"/u);

	const sanpin = read("snow_lanpin.schema.yaml");
	assert.match(sanpin, /\{3\}\[ivuao\]\{0,3\}/u);
	assert.match(sanpin, /\{4,\}\[ivuao\]\{0,2\}/u);
	assert.match(sanpin, /translator\/four_word_auxiliary_order: "21"/u);
	assert.match(
		read("lua/snow/table_like.lua"),
		/four_word_auxiliary_order"\) or "23"/u,
	);
});

test("split translators preserve native user phrase priority across routes", () => {
	const priority = read("lua/snow/candidate_priority.lua");
	assert.match(priority, /genuine\.type == "user_phrase"/u);
	assert.match(priority, /memory\.user_dict:lookup_words\(code, false, 0\)/u);
	assert.match(
		priority,
		/local cache_key = code \.\. "\\t" \.\. candidate\.text/u,
	);
	assert.match(priority, /local key = code \.\. "\\t" \.\. entry\.text/u);
	assert.match(priority, /local weight = cache\[cache_key\]/u);
	assert.match(priority, /function priority\.consumes_input/u);
	assert.match(
		priority,
		/candidate\._end - candidate\._start == expected_length/u,
	);
	assert.match(priority, /user_phrase_bonus/u);
	assert.match(priority, /candidate_weight > current_weight/u);

	const tableLike = read("lua/snow/table_like.lua");
	assert.match(tableLike, /require "snow\.candidate_priority"/u);
	assert.match(
		tableLike,
		/promote_exact_user_phrase\(candidate, real_input_length\)/u,
	);
	assert.match(tableLike, /main = main/u);
	const learnedPriority = read("lua/snow/learned_priority.lua");
	assert.match(learnedPriority, /candidate_priority\.user_phrase_weight/u);
	assert.match(learnedPriority, /candidate\.type == "fixed"/u);
	assert.match(learnedPriority, /comment:match\("📌"\)/u);
	assert.match(learnedPriority, /commit_notifier:connect/u);
	assert.match(learnedPriority, /not ctx:get_option\("buffered"\)/u);
	assert.match(learnedPriority, /not context:get_option\("buffered"\)/u);
	assert.match(learnedPriority, /memory:update_candidate\(candidate, 1\)/u);
	assert.match(learnedPriority, /regex_match\(input, "\^\[a-z\]\+\$"\)/u);
	assert.match(learnedPriority, /env\.cache = \{\}/u);
	for (const schema of [
		"snow_landao.schema.yaml",
		"snow_jiandao.schema.yaml",
	]) {
		const source = read(schema);
		assert.match(
			source,
			/lua_translator@\*snow\.table_like\*main/u,
			`${schema} 的主翻译路径也必须在引擎合流前恢复用户词优先级`,
		);
		assert.match(source, /lua_filter@\*snow\.learned_priority/u);
		assert.ok(
			source.indexOf("lua_filter@*snow.learned_priority") <
				source.indexOf("lua_filter@*snow.postpone"),
			`${schema} 必须先恢复学习排序，再记录并后置真实首选`,
		);
	}
	for (const schema of ["snow_lanpin.schema.yaml", "snow_sanpin.schema.yaml"]) {
		const source = read(schema);
		assert.match(source, /lua_filter@\*snow\.learned_priority/u);
		assert.ok(
			source.indexOf("lua_filter@*snow.learned_priority") <
				source.indexOf("lua_filter@*snow.postpone"),
			`${schema} 必须先恢复学习排序，再记录并后置真实首选`,
		);
		assert.match(source, /lua_translator@\*snow\.table_like\*t12/u);
		assert.match(source, /lua_translator@\*snow\.table_like\*jianpin/u);
	}

	const shenyun = read("lua/snow/shenyun.lua");
	assert.match(shenyun, /require "snow\.candidate_priority"/u);
	assert.match(
		shenyun,
		/candidate_priority\.better_across_routes\([\s\S]*candidate, best, env\.memory, learned_cache\)/u,
	);
});

test("latency cases follow the active QZ layout and repository fixture", () => {
	const cases = read("scripts/data/latency-cases.ts");
	for (const code of ["bpxkiu", "erfaiu", "pmxwui", "bpov", "sxfkG", "khrmGHG"])
		assert.ok(cases.includes(`keys: "${code}"`), `缺少当前 QZ 用例 ${code}`);
	const qingyun = read("snow_qingyun.schema.yaml");
	assert.match(qingyun, /"punctuator\/full_shape\/`": null/u);
	assert.match(qingyun, /"punctuator\/half_shape\/`": null/u);
	for (const obsolete of [
		"bgxkiu",
		"krfaiu",
		"smxwui",
		"bgov",
		"pxfeG",
		"ehrmGHG",
	])
		assert.ok(
			!cases.includes(`keys: "${obsolete}"`),
			`仍有旧布局用例 ${obsolete}`,
		);
	assert.match(
		read("scripts/benchmark-latency.ts"),
		/join\(source, "spec", "fixtures", "default\.yaml"\)/u,
	);
});
