// 编码先按 ../input 的教程选取，再在首次遍历时校验首页候选或上屏结果。
// 不从功能 spec 自动抽取：spec 可能遍历所有候选，而且夹杂补丁、预置词频及故意无效的编码。
export interface LatencyCase {
	id: string;
	keys: string;
	source: string;
	page?: string;
	commit?: string;
	options?: string[];
}

export const SCHEMA_NAMES: Record<string, string> = {
	snow_liandao: "冰雪莲道",
	snow_huandao: "冰雪鹮道",
	snow_sipin: "冰雪四拼",
	snow_lanpin: "冰雪兰拼",
	snow_yipin: "冰雪一拼",
	snow_landao: "冰雪兰道",
	snow_qingyun: "冰雪清韵",
	snow_hedao: "冰雪鹤道",
	snow_hepin: "冰雪鹤拼",
	snow_jiandao: "冰雪键道",
	snow_sanpin: "冰雪三拼",
};

// 一击拆成每键按下、每键松开；最后一次松开才产生完整音节反馈。
export function chord(keys: string): string {
	const names: Record<string, string> = {
		" ": "space",
		",": "comma",
		".": "period",
		";": "semicolon",
		"/": "slash",
	};
	return (
		keys + [...keys].map((key) => `{Release+${names[key] ?? key}}`).join("")
	);
}

export const LATENCY_CASES: Record<string, LatencyCase[]> = {
	snow_liandao: [
		{
			id: "single-four-aux-unknown-fallback",
			keys: "msoaao",
			page: "呣",
			source: "spec/snow_liandao.test.yaml: full_shape_unknown_fallback",
		},
		{
			id: "initial-pair-four-aux",
			keys: "rgauia",
			page: "如果",
			source: "docs/liandao.md",
		},
		{ id: "single", keys: "xlv", page: "雪", source: "docs/liandao.md" },
		{ id: "double", keys: "bmxlvo", page: "冰雪", source: "docs/liandao.md" },
		{ id: "triple", keys: "erfuav", page: "输入法", source: "docs/liandao.md" },
		{ id: "four", keys: "rgknia", page: "人工智能", source: "docs/liandao.md" },
		{
			id: "editing",
			keys: "bmxlvo{BackSpace}",
			page: "冰雪",
			source: "docs/liandao.md",
		},
		{ id: "radical", keys: "uwangyan", page: "琰", source: "docs/liandao.md" },
	],
	snow_huandao: [
		{
			id: "initial-pair-four-aux",
			keys: "bgeuue",
			page: "不管",
			source: "docs/huandao.md",
		},
		{ id: "single", keys: "bno", page: "冰", source: "docs/huandao.md" },
		{ id: "double", keys: "bnxoeo", page: "冰雪", source: "docs/huandao.md" },
		{ id: "triple", keys: "srfqeu", page: "输入法", source: "docs/huandao.md" },
		{ id: "four", keys: "rgknae", page: "人工智能", source: "docs/huandao.md" },
		{
			id: "single-initial",
			keys: "f",
			page: "方式",
			source: "lua/snow/shenyun_hints.lua",
		},
		{
			id: "vacant-paging",
			keys: "f{Page_Down}{Page_Up}",
			page: "方式",
			source: "lua/snow/shenyun_hints.lua",
		},
		{ id: "radical", keys: "uwangyan", page: "琰", source: "docs/huandao.md" },
		{
			id: "editing",
			keys: "bnxoeo{BackSpace}",
			page: "冰雪",
			source: "docs/huandao.md",
		},
	],
	snow_sipin: [
		{ id: "radical", keys: "uwangyan", page: "琰", source: "README.md" },
		{ id: "single", keys: "biu", page: "笔", source: "snow4/spelling.md" },
		{ id: "double", keys: "bxoui", page: "冰雪", source: "snow4/basic.md" },
		{ id: "triple", keys: "svm", page: "为什么", source: "snow4/basic.md" },
		{ id: "four", keys: "gtvv", page: "感同身受", source: "snow4/basic.md" },
		{
			id: "long",
			keys: "whrmGHG",
			page: "中华人民共和国",
			source: "snow4/basic.md",
		},
		{
			id: "paging",
			keys: "b{Page_Down}{Page_Up}",
			source: "snow4/spelling.md",
		},
		{
			id: "editing",
			keys: "bxouie{BackSpace}",
			page: "冰雪",
			source: "snow4/basic.md",
		},
		{
			id: "popping",
			keys: "bxouivrf",
			commit: "冰雪",
			source: "snow4/basic.md",
		},
		{
			id: "buffered",
			keys: "bxouivrf  ",
			commit: "冰雪输入法",
			options: ["buffered"],
			source: "snow4/basic.md",
		},
	],
	snow_lanpin: [
		{ id: "radical", keys: "uwangyan", page: "琰", source: "README.md" },
		{
			id: "single",
			keys: "bpi",
			page: "冰",
			source: "spec/snow_lanpin.test.yaml",
		},
		{
			id: "double",
			keys: "bpxkiu",
			page: "冰雪",
			source: "spec/snow_lanpin.test.yaml",
		},
		{
			id: "triple",
			keys: "erfaiu",
			page: "输入法",
			source: "spec/snow_lanpin.test.yaml",
		},
		{
			id: "four",
			keys: "pmxwui",
			page: "充满希望",
			source: "spec/snow_lanpin.test.yaml",
		},
		{
			id: "long",
			keys: "khrmGHG",
			page: "中华人民共和国",
			source: "spec/snow_lanpin.test.yaml",
		},
		{
			id: "paging",
			keys: "b{Page_Down}{Page_Up}",
			source: "snow3/spelling.md",
		},
		{
			id: "editing",
			keys: "bpxkiu{BackSpace}",
			page: "冰雪",
			source: "spec/snow_lanpin.test.yaml",
		},
		{
			id: "popping",
			keys: "bpxkerf",
			commit: "冰雪",
			source: "spec/snow_lanpin.test.yaml",
		},
		{
			id: "buffered",
			keys: "bpxkerf  ",
			commit: "冰雪输入法",
			options: ["buffered"],
			source: "spec/snow_lanpin.test.yaml",
		},
	],
	snow_landao: [
		{ id: "radical", keys: "uwangyan", page: "琰", source: "README.md" },
		{
			id: "dense-prefix",
			keys: "mdd",
			page: "目的地",
			source: "snow-jiandao/index.md：连续例句里的「目的地」；从实测慢事件提取",
		},
		{
			id: "single-shape",
			keys: "bpov",
			page: "冰",
			source: "spec/snow_landao.test.yaml",
		},
		{
			id: "double",
			keys: "bpxk",
			page: "冰雪",
			source: "spec/snow_landao.test.yaml",
		},
		{
			id: "triple",
			keys: "erf",
			page: "输入法",
			source: "spec/snow_landao.test.yaml",
		},
		{
			id: "four",
			keys: "pmxw",
			page: "充满希望",
			source: "spec/snow_landao.test.yaml",
		},
		{
			id: "long-shape",
			keys: "sxfkG",
			page: "科学发展观",
			source: "snow-jiandao/basic.md；逐字补形见 spec/snow_landao.test.yaml",
		},
		{
			id: "long",
			keys: "khrmGHG",
			page: "中华人民共和国",
			source: "snow-jiandao/basic.md",
		},
		{
			id: "mixed",
			keys: "eHrHfS",
			page: "输入法",
			source: "snow-jiandao/index.md；spec/snow_landao.test.yaml",
		},
		{
			id: "paging",
			keys: "b{Page_Down}{Page_Up}",
			source: "snow-jiandao/basic.md",
		},
		{
			id: "editing",
			keys: "bpxko{BackSpace}",
			page: "冰雪",
			source: "snow-jiandao/basic.md",
		},
		{
			id: "popping",
			keys: "bpovxkv",
			commit: "冰",
			source: "snow-jiandao/basic.md",
		},
		{
			id: "buffered",
			keys: "bpxkerf  ",
			commit: "冰雪输入法",
			options: ["buffered"],
			source: "snow-jiandao/basic.md",
		},
	],
	snow_qingyun: [
		// affix 前缀在 rime_api_console 的逐行请求间会被定型；反查功能由 Mira 覆盖，
		// 此处不把控制台限制误记为方案延迟或功能失败。
		{
			id: "single-shape",
			keys: "rrri",
			page: "晶",
			source: "snow-qingyun/basic.md",
		},
		{
			id: "double",
			keys: "kyi",
			page: "可以",
			source: "snow-qingyun/basic.md",
		},
		{
			id: "triple",
			keys: "wsme",
			page: "为什么",
			source: "snow-qingyun/basic.md",
		},
		{
			id: "four",
			keys: "gtss",
			page: "感同身受",
			source: "snow-qingyun/basic.md",
		},
		{
			id: "long",
			keys: "zhrmGHGO",
			page: "中华人民共和国",
			source: "snow-qingyun/basic.md",
		},
		{
			id: "append",
			keys: "kyiE",
			page: "可以",
			source: "snow-qingyun/basic.md",
		},
		{
			id: "paging",
			keys: "b{Page_Down}{Page_Up}",
			source: "snow-qingyun/basic.md",
		},
		{
			id: "editing",
			keys: "rrriI{BackSpace}",
			page: "晶",
			source: "snow-qingyun/basic.md",
		},
		{
			id: "popping",
			keys: "kyiwsme",
			commit: "可以",
			source: "snow-qingyun/basic.md",
		},
		{
			id: "buffered",
			keys: "ppjgkvnagnpabw  ",
			commit: "梦泽闲客",
			options: ["buffered"],
			source: "snow-qingyun/basic.md",
		},
	],
	snow_yipin: [
		{
			id: "single",
			keys: chord("sgi"),
			page: "冰",
			source: "snow1/spelling.md",
		},
		{
			id: "double",
			keys: chord("sgi") + chord("drm "),
			page: "冰雪",
			source: "snow1/index.md；snow1/spelling.md",
		},
		{
			id: "paging",
			keys: chord("sgi") + "{Page_Down}{Page_Up}",
			source: "snow1/spelling.md",
		},
		{
			id: "popping",
			keys: chord("sgi") + chord("drm"),
			commit: "冰",
			source: "snow1/index.md；spec/snow_yipin.test.yaml",
		},
		{
			id: "buffered",
			keys: chord("sgi") + chord("drm") + chord(" ") + chord(" "),
			commit: "冰雪",
			options: ["buffered"],
			source: "snow1/index.md；spec/snow_yipin.test.yaml",
		},
	],
};

// 单键与翻页覆盖空桶提示的首次加载和后续输出；两个 21×26 方案使用同一预算。
for (const schema of ["snow_hedao", "snow_hepin"]) {
	LATENCY_CASES[schema] = [
		{
			id: "single-initial",
			keys: "q",
			page: "这种",
			source: `spec/${schema}.test.yaml`,
		},
		{
			id: "many-vacant-buckets",
			keys: "b",
			page: "标准",
			source: "lua/snow/shenyun_hints.lua",
		},
		{
			id: "vacant-paging",
			keys: "q{Page_Down}{Page_Up}",
			page: "这种",
			source: `spec/${schema}.test.yaml`,
		},
		{
			id: "double",
			keys: "cv",
			page: "测试",
			source: `spec/${schema}.test.yaml`,
		},
	];
}

// 声声二字词从两声母逐键追加到四辅，覆盖六方案的形辅和调笔语义。
for (const [schema, keys, page] of [
	["snow_landao", "yxoaai", "也许"],
	["snow_lanpin", "yxuoua", "也许"],
	["snow_jiandao", "yxoaai", "也许"],
	["snow_sanpin", "yxuoua", "也许"],
	["snow_hedao", "cvoaaa", "测试"],
	["snow_hepin", "cveeai", "才睡"],
]) {
	LATENCY_CASES[schema] ??= [];
	LATENCY_CASES[schema].push({
		id: "initial-pair-four-aux",
		keys,
		page,
		source: `spec/${schema}.test.yaml`,
	});
}

// 同一句教程示例按各方案的实际打法输入；下划线在教程中表示空格，
// 冰雪一拼的下划线则表示该击同时带空格。
for (const [schema, keys, commit, source] of [
	[
		"snow_sipin",
		"ymxs;bveaaebiddaemdd_gneeger_lqaa.",
		"充满希望的跋涉比到达目的地更能给人乐趣。",
		"snow4/index.md",
	],
	[
		"snow_lanpin",
		"bpxkerf_pmxw_khrmGHG_.",
		"冰雪输入法充满希望中华人民共和国主席。",
		"spec/snow_lanpin.test.yaml",
	],
	[
		"snow_landao",
		"bpxkerf_pmxw_khrmGHG_.",
		"冰雪输入法充满希望中华人民共和国主席。",
		"spec/snow_landao.test.yaml",
	],
	[
		"snow_qingyun",
		"cmxwefmqgkmmhbekodzimdd_kr_y_ver.lxotzkv.",
		"充满希望的跋涉比到达目的地更能给人乐趣。",
		"snow-qingyun/index.md",
	],
]) {
	LATENCY_CASES[schema].push({
		id: "sentence",
		keys: keys.replaceAll("_", " "),
		commit,
		source,
	});
}
LATENCY_CASES.snow_yipin.push({
	id: "sentence",
	keys: "dvi cm,_ r;_ euo_ f wul sh_ sgl fkl ful_ cj xcj_ xcj_ sfjk dgy_ sfj, wr bh svj_ k"
		.split(" ")
		.map((keys) => chord(keys.replaceAll("_", " ")))
		.join(""),
	commit: "充满希望的跋涉比到达目的地更能给人乐趣。",
	source: "snow1/index.md",
});

// 四主码词长直选：在真实候选链上验证上屏，同时计入惰性菜单展开的耗时。
for (const [schema, four, preferred, commit] of [
	["snow_landao", "rgkn", "sxfk", "科学发展观"],
	["snow_lanpin", "rgkn", "sxfk", "科学发展观"],
	["snow_jiandao", "rgfn", "kxfq", "科学发展观"],
	["snow_sanpin", "rgfn", "kxfq", "科学发展观"],
	["snow_liandao", "rgkn", "sxfk", "科学发展观"],
	["snow_hedao", "rgqn", "jsji", "计算机"],
	["snow_hepin", "rgqn", "jsji", "计算机"],
	["snow_huandao", "rgkn", "srfqe", "输入法"],
]) {
	LATENCY_CASES[schema].push(
		{
			id: "select-four",
			keys: `${four}{less}`,
			commit: "人工智能",
			source: "docs/word-length-selection.md",
		},
		{
			id: "select-preferred",
			keys: `${preferred}{greater}`,
			commit,
			source: "docs/word-length-selection.md",
		},
	);
}
for (const [schema, prefix, continuation, fallback, commit] of [
	["snow_hedao", "kyfq", "kyfqG", "rlzw", "人力资源管理"],
	["snow_hepin", "kyfq", "kyfqG", "rlzw", "人力资源管理"],
	["snow_huandao", "pxfk", "pxfkG", "gfyx", "股份有限公司"],
]) {
	LATENCY_CASES[schema].push(
		{
			id: "native-long-completion",
			keys: prefix,
			page: "科学发展",
			source: "docs/word-length-selection.md",
		},
		{
			id: "explicit-long",
			keys: continuation,
			page: "科学发展观",
			source: "docs/word-length-selection.md",
		},
		{
			id: "select-long-fallback",
			keys: `${fallback}{greater}`,
			commit,
			source: "docs/word-length-selection.md",
		},
	);
}

// SBS 覆盖三码大桶、三／四字补辅与编辑；每键都进入原生混合候选链。
for (const [schema, triple, four] of [
	["snow_hedao", "vufeoa", "reqnia"],
	["snow_hepin", "vafiuu", "riqnee"],
	["snow_huandao", "sufeoa", "reknia"],
]) {
	LATENCY_CASES[schema].push(
		{ id: "sbs-prefix", keys: triple.slice(0, 3), source: "docs/sbs.md" },
		{ id: "sbs-triple", keys: triple, page: "输入法", source: "docs/sbs.md" },
		{ id: "sbs-four", keys: four, page: "人工智能", source: "docs/sbs.md" },
		{
			id: "sbs-editing",
			keys: triple + "{BackSpace}" + triple.at(-1),
			page: "输入法",
			source: "docs/sbs.md",
		},
	);
}

// 普通词路与 SBS 分开计量；退格后再次补辅，覆盖同一原生代理的复用。
for (const [schema, pair, triple, four] of [
	["snow_hedao", "beyvoe", "vrfaeu", "rgqnea"],
	["snow_hepin", "beyvui", "vrfaia", "rgqnie"],
	["snow_huandao", "bnxoeo", "srfqeu", "rgknae"],
]) {
	for (const [id, code, page] of [
		["word-query-pair", pair, "冰雪"],
		["word-query-triple", triple, "输入法"],
		["word-query-four", four, "人工智能"],
	]) {
		LATENCY_CASES[schema].push({
			id,
			keys: code + "{BackSpace}" + code.at(-1),
			page,
			source: "docs/sbs.md：普通词路复用；按当前布局和辅序推导",
		});
	}
}

// 自适应查询的声母输入覆盖最大音节分支数，沿用统一延迟预算。
for (const [schema, cases] of Object.entries(LATENCY_CASES)) {
	cases.push({
		id: "adaptive-append-shi",
		keys: schema === "snow_yipin" ? `${chord("wj")}[` : "b[",
		...([
			"snow_landao",
			"snow_lanpin",
			"snow_liandao",
			"snow_jiandao",
			"snow_sanpin",
			"snow_hedao",
			"snow_hepin",
			"snow_huandao",
		].includes(schema)
			? { page: "不是" }
			: { commit: "不是" }),
		source: "docs/adaptive-append-shi.md",
	});
}

for (const schema of [
	"snow_landao",
	"snow_lanpin",
	"snow_liandao",
	"snow_jiandao",
	"snow_sanpin",
	"snow_hedao",
	"snow_hepin",
	"snow_huandao",
]) {
	LATENCY_CASES[schema].push(
		{
			id: "bracket-editing",
			keys: "b[{BackSpace}[",
			page: "不是",
			source: "docs/adaptive-append-shi.md",
		},
		{
			id: "bracket-confirming",
			keys: "b[2b[",
			page: "不是",
			commit: "便是",
			source: "docs/adaptive-append-shi.md",
		},
	);
}

LATENCY_CASES.snow_hedao.push(
	{
		id: "pending-bracket-next",
		keys: "s[b",
		commit: "三是",
		source: "docs/connector-trial.md",
	},
	{
		id: "pending-bracket-second-bucket",
		keys: "ba[",
		page: "坝上",
		source: "docs/connector-trial.md",
	},
	{
		id: "pending-ordered-V",
		keys: "sV",
		page: "岁时",
		source: "docs/connector-trial.md",
	},
);

for (const [schema, second, word] of [
	["snow_hepin", "ba[", "坝上"],
	["snow_huandao", "bp[", "摆上"],
]) {
	LATENCY_CASES[schema].push(
		{
			id: "pending-bracket-next",
			keys: "b[b",
			commit: "不是",
			source: "docs/connector-trial.md",
		},
		{
			id: "pending-bracket-second-bucket",
			keys: second,
			page: word,
			source: "docs/connector-trial.md",
		},
		{
			id: "pending-ordered-V",
			keys: schema === "snow_huandao" ? "bS" : "bV",
			page: "不时",
			source: "docs/connector-trial.md",
		},
	);
}

// Suffix-only mixed buckets, hard fallback and auxiliary editing use the same runtime index.
for (const [schema, core, key, aux, word, mixed, mixedWord] of [
	["snow_hedao", "hxvi", "W", "eo", "还是有", "wG", "有过"],
	["snow_hepin", "hxvi", "W", "ae", "还是有", "wG", "有过"],
	["snow_huandao", "bkmo", "Y", "ao", "并没有", "mG", "每个"],
]) {
	LATENCY_CASES[schema].push(
		{
			id: "pending-mixed-suffix",
			keys: mixed,
			page: mixedWord,
			source: "docs/connector-trial.md",
		},
		{
			id: "pending-suffix-aux",
			keys: core + key + aux + "{BackSpace}",
			page: word,
			source: "docs/connector-trial.md",
		},
		{
			id: "pending-suffix-next",
			keys: core + key + "b",
			commit: word,
			source: "docs/connector-trial.md",
		},
		{
			id: "pending-default-only",
			keys: "bR",
			page: "不让",
			source: "docs/connector-trial.md",
		},
	);
}

for (const schema of [
	"snow_landao",
	"snow_lanpin",
	"snow_jiandao",
	"snow_sanpin",
	"snow_liandao",
]) {
	const code =
		schema === "snow_lanpin" || schema === "snow_sanpin" ? "bu" : "bi";
	LATENCY_CASES[schema].push(
		{ id: "shengbi", keys: code, page: "把", source: "docs/shengbi.md" },
		{
			id: "shengbi-popping",
			keys: code + "b",
			commit: "把",
			source: "docs/shengbi.md",
		},
	);
}

for (const [schema, ss, word, ssb, extended] of [
	["snow_hedao", "cv", "测试", "cvo", "措施"],
	["snow_hepin", "cv", "测试", "cva", "措施"],
	["snow_huandao", "yy", "一样", "yye", "原因"],
]) {
	LATENCY_CASES[schema].push(
		{
			id: "dedup-shortcut-ss",
			keys: ss,
			page: word,
			source: "docs/connector-shortcuts.md",
		},
		{
			id: "dedup-shortcut-ssb",
			keys: ssb,
			page: extended,
			source: "docs/connector-shortcuts.md",
		},
		{
			id: "dedup-shortcut-next",
			keys: ssb + "b",
			commit: extended,
			source: "docs/connector-shortcuts.md",
		},
	);
}

for (const [schema, code, word] of [
	["snow_hedao", "cvoa", "曾说"],
	["snow_hepin", "cvau", "促使"],
	["snow_huandao", "yyoa", "永远"],
])
	LATENCY_CASES[schema].push({
		id: "dedup-shortcut-four",
		keys: code,
		page: word,
		source: "docs/connector-shortcuts.md",
	});

for (const schema of [
	"snow_jiandao",
	"snow_landao",
	"snow_lanpin",
	"snow_liandao",
	"snow_sanpin",
]) {
	LATENCY_CASES[schema].push({
		id: "functional-character",
		keys: "yu",
		page: schema === "snow_lanpin" || schema === "snow_sanpin" ? "也" : "用",
		source: "docs/shengbi.md",
	});
}

// 逐键对比声辅与声辅辅，覆盖用户报告的 doa 空桶及第三键延迟。
for (const schema of ["snow_lanpin", "snow_sanpin"]) {
	for (const [id, keys, page] of [
		["short-aux-two", "bu", "把"],
		["short-aux-three", "juo", "精准"],
		["short-aux-neutral", "doa", "肚子"],
	]) {
		LATENCY_CASES[schema].push({
			id,
			keys,
			page,
			source: `spec/${schema}.test.yaml`,
		});
	}
}

// 道系辅键独立存储：第三键不得继续遍历声母桶；同时覆盖回删、翻页与空槽。
for (const schema of ["snow_landao", "snow_liandao", "snow_jiandao"]) {
	for (const [id, keys, page] of [
		["short-aux-two", "bi", "把"],
		["short-aux-three", "juo", "解释"],
		["short-aux-neutral", "doa", "电话"],
		[
			"short-aux-editing",
			"juo{BackSpace}",
			schema === "snow_jiandao" ? "长" : "教",
		],
		["short-aux-paging", "juo{Page_Down}{Page_Up}", "解释"],
		["short-aux-filled", "bii", schema === "snow_jiandao" ? "补偿" : "毕业"],
	] as const) {
		LATENCY_CASES[schema].push({
			id,
			keys,
			page,
			source: "config/shengbi-shortcuts.json",
		});
	}
}

// 易记入口让标准路径让位时的扫描成本；六套串行测量，词仍保留在候选页。
for (const [schema, keys] of [
	["snow_landao", "rlrl"],
	["snow_lanpin", "rlrl"],
	["snow_liandao", "rkrk"],
	["snow_hedao", "rdrd"],
	["snow_hepin", "rdrd"],
	["snow_huandao", "riri"],
]) {
	LATENCY_CASES[schema].push({
		id: "easy-shortcut-standard",
		keys,
		page: "人人",
		source: "docs/easy-shortcuts.md",
	});
}
