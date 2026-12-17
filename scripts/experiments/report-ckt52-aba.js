"use strict";
const fs = require("node:fs");
const root = "output/ckt52-aba";
const a = JSON.parse(fs.readFileSync(`${root}/result.json`));
const b = JSON.parse(fs.readFileSync(`${root}/ckt61-comparison.json`));
const words = ["模式", "北京", "实施", "事实", "时尚", "试试", "实时"];
const lines = [
	"# 5.2 加入 ABA 与 6.1 同口径例子对照",
	"",
	"5.2 原版逐档淘汰流程保留，仅给适用二字词增加 ABA 三码第一档，并按生产简词归属调整该档首选。外部 benchmark 源码不改。6.1 对照变体也允许将 ABA 作为最终打法；正式标准码计分合同不变。",
	"",
	"| 字词 | 原版 5.2 | 5.2＋ABA | 6.1＋可选 ABA |",
	"| --- | --- | --- | --- |",
	...words.map((text) => {
		const old = a.original.find((r) => r.text === text),
			x = a.aba.find((r) => r.text === text),
			y = b.abaSelectable.find((r) => r.text === text);
		return `| ${text} | ${old.code.toLowerCase()}／第 ${old.rank} | ${x.code.toLowerCase()}／第 ${x.rank} | ${y.bestCode}／第 ${y.bestRank} |`;
	}),
	"",
	"七个例子在两边都允许 ABA 后，最终编码与排名全部一致。模式在 mov 首选，北京在 bej 首选，实施在 viv 首选；随后试试在 vivio 首选、实时在 vivioo 首选。此前使用缺 ABA 的 5.2 与补齐中间历史的 6.1 对照，不能证明必须采用 6.1 的完整枚举。",
	"",
	"这里仍不是全库等价证明：5.2 沿用文本＋读音行，6.1 沿用分组后的任务；本次分别为 40392／40336 个目标或路径补入 ABA。逐档移除与候选后置对非首选排名、跨路径和多读音仍有不同语义，需另做统一任务上的全量差异审计，不能据七例宣称两算法完全等价。",
	"",
	"本次不报告性能倍率：使用 JavaScript 原版内核作语义实验，未将新 ABA 阶段移植到 5.2 Rust 计时程序。此前无 ABA 的 5.2 耗时不能冒充本次新算法耗时。",
	"",
	"复现：node scripts/experiments/audit-ckt52-with-aba.js；bun scripts/experiments/compare-ckt52-aba.ts；node scripts/experiments/report-ckt52-aba.js。结果均为静态模型，不是本机 librime 回放。",
	"",
];
fs.writeFileSync(`${root}/report.md`, lines.join("\n"));
console.log(lines.join("\n"));
