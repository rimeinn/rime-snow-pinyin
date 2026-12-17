"use strict";
const fs = require("node:fs"),
	path = require("node:path");
const out = path.resolve("output/ckt61-current"),
	r = JSON.parse(fs.readFileSync(path.join(out, "scores-profile.json")));
const median = (values) =>
		[...values].sort((a, b) => a - b)[Math.floor(values.length / 2)],
	fmt = (v) => v.toFixed(2);
const labels = ["单字", "二字词", "三字词", "四字词", "五字以上"];
const text = [
	"# CKT 6.1 与 5.2 分项耗时对照",
	"",
	"同一生产鹤系 21×26 无调声韵布局；形辅成员与形辅成员、调辅成员与调辅成员对照。6.1 为 base＋99% 新合同，5.2 为其冻结模板。总耗时用三次普通运行中位数；细分来自单独剖析，含计时点开销，不用剖析总时长冒充普通吞吐。",
	"",
	`5.2 双成员普通中位数：${fmt(median(r.native.plain.samples.map((s) => s.seconds)) * 1000)} ms。`,
];
for (const [id, mode, mi, title] of [
	["rc26-shape", "keytao", 0, "冰雪鹤道"],
	["rc26-tone", "sanpin", 1, "冰雪鹤拼"],
]) {
	const v = JSON.parse(fs.readFileSync(path.join(out, id + ".json"))),
		p = v.profile.profile,
		n = r.native.profile.samples;
	const nm = (key) => median(n.map((s) => s.profile[mi][key]));
	text.push(
		"",
		`## ${title}`,
		"",
		`6.1 普通中位数 ${fmt(v.seconds * 1000)} ms；剖析共享编码／初始建桶 ${fmt(p.buildMs)} ms，选路准备 ${fmt(p.preparedMs)} ms。6.1 候选菜单按需计算，计入首次请求它的词长；同一菜单不重复计时。`,
		"",
		"| 词长 | 6.1 任务数 | 6.1 本轨总 ms | 其中菜单 ms | 其中运动查表 ms | 5.2 任务数 | 5.2 选路／运动 ms |",
		"| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
	);
	const nt = r.native.plain.samples[0].modes[mode],
		keys = ["character", "word2", "word3", "word4"];
	for (let i = 0; i < 5; i++) {
		const t = p.tracks[i];
		text.push(
			`| ${labels[i]} | ${v.profile.tracks[i].tasks} | ${fmt(t.totalMs)} | ${fmt(t.menuMs)} | ${fmt(t.motorMs)} | ${i < 4 ? nt[keys[i]].count : "不计"} | ${i < 4 ? fmt(median(n.map((s) => s.profile[mi].routeMsByLength[i]))) : "—"} |`,
		);
	}
	text.push(
		"",
		`5.2 共享编码生成 ${fmt(nm("codeMs"))} ms，共享建桶 ${fmt(nm("bucketBuildMs"))} ms；单字桶排名 ${fmt(median(n.map((s) => s.profile[mi].rankMsCharWords[0])))} ms，多字共享桶排名 ${fmt(median(n.map((s) => s.profile[mi].rankMsCharWords[1])))} ms，分项汇总 ${fmt(nm("aggregateMs"))} ms。不能把共享建桶均摊后冒充单字或二字词的独立耗时。`,
		"",
		"| 词长 | 6.1 平均运动当量 ms/目标 | 6.1 认知当量 | 5.2 平均运动当量 | 5.2 认知当量 |",
		"| --- | ---: | ---: | ---: | ---: |",
	);
	for (let i = 0; i < 5; i++) {
		const t = v.profile.tracks[i],
			a = i < 4 ? nt[keys[i]] : null;
		text.push(
			`| ${labels[i]} | ${fmt(t.motor / t.mass)} | ${fmt(t.cognitive / t.mass)} | ${a ? fmt(a.motorUpperMs) : "—"} | ${a ? fmt(a.effectiveMs - a.motorUpperMs) : "—"} |`,
		);
	}
	text.push(
		"",
		"上表是模型中的输入成本，不是程序运行耗时。6.1 另计首键 120 ms、选重／翻页物理动作，纳入一简和不同读音分组；5.2 剔除一简、字词准入和候选路由也不同，因此不能把分项成本之差直接归为布局变化。",
	);
}
text.push(
	"",
	"共享竞争与懒计算意味着上述逐词长耗时依赖当前任务顺序（单、二、三、四、长）。balanceMs 是 menuMs 的子集，不能重复相加。运动查表只计缓存未命中的原生标量计算；包含缓存命中查找的其余工作位于本轨总耗时。",
);
fs.writeFileSync(path.join(out, "profile.md"), text.join("\n") + "\n");
console.log(text.join("\n"));
